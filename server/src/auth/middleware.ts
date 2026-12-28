import type { FastifyReply, FastifyRequest } from 'fastify'
import type { SqliteDatabase } from '../db/connection.js'
import { validateSession, type PublicAuthUser } from './sessions.js'

export const SESSION_COOKIE_NAME = 'pillar_session'

declare module 'fastify' {
  interface FastifyRequest {
    authUser?: PublicAuthUser
  }
}

export function isSecureRequest(req: FastifyRequest): boolean {
  if (req.protocol === 'https') return true
  const forwarded = req.headers['x-forwarded-proto']
  if (typeof forwarded === 'string') {
    const first = forwarded.split(',')[0]?.trim().toLowerCase()
    if (first === 'https') return true
  }
  return false
}

export function setSessionCookie(
  reply: FastifyReply,
  req: FastifyRequest,
  token: string,
  maxAgeSeconds: number,
): void {
  reply.setCookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureRequest(req),
    path: '/',
    maxAge: maxAgeSeconds,
  })
}

export function clearSessionCookie(reply: FastifyReply, req: FastifyRequest): void {
  reply.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureRequest(req),
    path: '/',
  })
}

export function getOptionalAuthUser(db: SqliteDatabase, req: FastifyRequest): PublicAuthUser | null {
  const rawToken = req.cookies[SESSION_COOKIE_NAME]
  if (!rawToken) return null
  return validateSession(db, rawToken)
}

export function createRequireAuth(db: SqliteDatabase) {
  return async function requireAuth(req: FastifyRequest, reply: FastifyReply): Promise<void> {
    const user = getOptionalAuthUser(db, req)
    if (!user) {
      await reply.code(401).send({ error: 'Unauthorized' })
      return
    }
    req.authUser = user
  }
}
