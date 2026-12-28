import fs from 'node:fs'
import path from 'node:path'
import Fastify, { type FastifyInstance } from 'fastify'
import cookie from '@fastify/cookie'
import multipart from '@fastify/multipart'
import rateLimit from '@fastify/rate-limit'
import fastifyStatic from '@fastify/static'
import type { Writable } from 'node:stream'
import type { SidecarConfig } from './config.js'
import type { SqliteDatabase } from './db/connection.js'
import { SqliteBankingRepository } from './db/sqliteBankingRepository.js'
import { isSecureRequest } from './auth/middleware.js'
import { createLoggerOptions } from './logger.js'
import { OAuthStateStore } from './oauthStateStore.js'
import type { PocketBaseServiceClient } from './pocketbaseClient.js'
import type { BankProvider } from './providers/bankProvider.js'
import { registerAuthRoutes } from './routes/auth.js'
import { registerBudgetRoutes } from './routes/budget.js'
import { registerBankingRoutes } from './routes/banking.js'
import { registerMigrateRoutes } from './routes/migrate.js'
import type { AccountQuotaTracker, ConnectionCircuitBreaker } from './sync/transactionSync.js'

export interface BuildServerDependencies {
  readonly db?: SqliteDatabase
  readonly provider?: BankProvider
  readonly pbClient?: PocketBaseServiceClient
  readonly stateStore?: OAuthStateStore
  readonly quotaTracker?: AccountQuotaTracker
  readonly circuitBreaker?: ConnectionCircuitBreaker
  readonly logStream?: Writable
  readonly rateLimitMax?: number
  readonly rateLimitTimeWindowMs?: number
}

const CSP_HEADER =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' http: https:; frame-ancestors 'self'; base-uri 'self'; form-action 'self';"

export function buildServer(
  config: SidecarConfig,
  deps: BuildServerDependencies = {},
): FastifyInstance {
  const loggerOptions = createLoggerOptions(config.logLevel)
  const app = Fastify({
    logger: deps.logStream ? { ...loggerOptions, stream: deps.logStream } : loggerOptions,
    trustProxy: true,
  })

  // CSRF defense-in-depth on state-changing /api/* requests (protects HttpOnly cookie sessions)
  app.addHook('onRequest', async (req, reply) => {
    if (!req.url.startsWith('/api/')) return
    const method = req.method.toUpperCase()
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return

    const secFetchSite = req.headers['sec-fetch-site']
    if (typeof secFetchSite === 'string' && secFetchSite.toLowerCase() === 'cross-site') {
      return reply.code(403).send({ error: 'Cross-site request blocked (CSRF)' })
    }

    const origin = req.headers.origin
    if (typeof origin === 'string' && origin.length > 0) {
      const forwardedHost = req.headers['x-forwarded-host']
      const expectedHost = (
        typeof forwardedHost === 'string' ? forwardedHost.split(',')[0]?.trim() : req.headers.host
      )?.toLowerCase()
      try {
        const originHost = new URL(origin).host.toLowerCase()
        if (expectedHost && originHost !== expectedHost) {
          return reply.code(403).send({ error: 'Origin mismatch (CSRF)' })
        }
      } catch {
        return reply.code(403).send({ error: 'Invalid Origin header (CSRF)' })
      }
    }
  })

  // Security headers (replacing nginx.conf) & no-store on financial /api/* responses
  app.addHook('onSend', async (req, reply, payload) => {
    reply.header('X-Frame-Options', 'SAMEORIGIN')
    reply.header('X-Content-Type-Options', 'nosniff')
    reply.header('Referrer-Policy', 'strict-origin-when-cross-origin')
    reply.header('Permissions-Policy', 'geolocation=(), microphone=(), camera=()')
    reply.header('Content-Security-Policy', CSP_HEADER)
    if (req.url.startsWith('/api/')) {
      reply.header('Cache-Control', 'no-store, private')
      reply.header('Pragma', 'no-cache')
    }
    if (isSecureRequest(req)) {
      reply.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
    }
    return payload
  })

  void app.register(cookie)
  void app.register(multipart, {
    limits: {
      fileSize: 200 * 1024 * 1024, // 200 MB max for PocketBase data.db migration
      files: 1,
    },
  })

  void app.register(rateLimit, {
    max: deps.rateLimitMax ?? 120,
    timeWindow: deps.rateLimitTimeWindowMs ?? 60_000,
    allowList: (req) => req.url === '/health' || req.url === '/api/health',
  })

  app.get('/health', async () => {
    const base = {
      status: 'ok' as const,
      bankingEnabled: config.bankingEnabled,
      timestamp: new Date().toISOString(),
    }

    if (config.bankingEnabled) {
      return {
        ...base,
        environment: config.enableBankingEnv,
      }
    }

    return base
  })

  if (deps.db) {
    const db = deps.db
    void app.register(async (scopedApp) => {
      await registerAuthRoutes(scopedApp, { db })
      await registerBudgetRoutes(scopedApp, { db })
      await registerMigrateRoutes(scopedApp, { db })
    })
  }

  const bankingClient =
    deps.pbClient ?? (deps.db ? new SqliteBankingRepository(deps.db) : undefined)

  if (config.bankingEnabled && deps.provider && bankingClient) {
    const provider = deps.provider
    const stateStore = deps.stateStore ?? new OAuthStateStore()
    void app.register(async (scopedApp) => {
      registerBankingRoutes(scopedApp, {
        config,
        provider,
        pbClient: bankingClient,
        stateStore,
        quotaTracker: deps.quotaTracker,
        circuitBreaker: deps.circuitBreaker,
      })
    })
  } else {
    app.get('/api/banking/status', async () => ({
      enabled: false,
    }))
  }

  // Static Vite SPA serving (production single-container mode)
  // eslint-disable-next-line security/detect-non-literal-fs-filename
  if (config.staticDir && fs.existsSync(config.staticDir)) {
    const staticRoot = path.resolve(config.staticDir)
    void app.register(fastifyStatic, {
      root: staticRoot,
      wildcard: false,
      setHeaders: (res, filePath) => {
        const base = path.basename(filePath)
        if (base === 'index.html' || base === 'sw.js' || base === 'registerSW.js') {
          res.header('Cache-Control', 'no-store, no-cache, must-revalidate')
        } else if (/\.(css|js|woff2?|svg|png|jpe?g|gif|ico|webp)$/i.test(base)) {
          res.header('Cache-Control', 'public, max-age=31536000, immutable')
        }
      },
    })

    app.get('/legal/privacy', async (_req, reply) => reply.sendFile('legal/privacy.html'))
    app.get('/legal/terms', async (_req, reply) => reply.sendFile('legal/terms.html'))

    app.setNotFoundHandler(async (req, reply) => {
      if (req.url.startsWith('/api/') || req.method !== 'GET') {
        return reply.code(404).send({ error: 'Not found' })
      }
      return reply.sendFile('index.html')
    })
  }

  return app
}
