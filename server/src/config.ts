import { z } from 'zod'

const HEX_256_BIT_REGEX = /^[0-9a-fA-F]{64}$/

const baseEnvSchema = z.object({
  BANKING_ENABLED: z.enum(['true', 'false']).default('false'),
  HOST: z.string().min(1).default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),
  DATABASE_PATH: z.string().min(1).default('/data/pillar.db'),
  BACKUP_DIR: z.string().min(1).default('/data/backups'),
  BACKUP_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(7),
  STATIC_DIR: z.string().min(1).optional(),
})

const enabledEnvSchema = baseEnvSchema.extend({
  BANKING_ENABLED: z.literal('true'),
  PUBLIC_BASE_URL: z
    .string()
    .url()
    .refine((val) => val.startsWith('https://'), {
      message: 'PUBLIC_BASE_URL must use HTTPS when BANKING_ENABLED=true',
    }),
  BANKING_ENCRYPTION_KEY: z
    .string()
    .regex(
      HEX_256_BIT_REGEX,
      'BANKING_ENCRYPTION_KEY must be a 64-character hex string (256 bits)',
    ),
  ENABLE_BANKING_ENV: z.enum(['SANDBOX', 'PRODUCTION']),
  ENABLE_BANKING_APP_ID: z.string().min(1),
  ENABLE_BANKING_PRIVATE_KEY_PATH: z.string().min(1),
  BANKING_SYNC_INTERVAL_HOURS: z.coerce.number().int().min(1).max(168).default(12),
})

export interface BaseServerConfig {
  readonly host: string
  readonly port: number
  readonly logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent'
  readonly databasePath: string
  readonly backupDir: string
  readonly backupRetentionDays: number
  readonly staticDir?: string
}

export interface DisabledBankingConfig extends BaseServerConfig {
  readonly bankingEnabled: false
}

export interface EnabledBankingConfig extends BaseServerConfig {
  readonly bankingEnabled: true
  readonly publicBaseUrl: string
  readonly bankingEncryptionKey: string
  readonly enableBankingEnv: 'SANDBOX' | 'PRODUCTION'
  readonly enableBankingAppId: string
  readonly enableBankingPrivateKeyPath: string
  readonly syncIntervalHours: number
}

export type SidecarConfig = DisabledBankingConfig | EnabledBankingConfig

export class ConfigError extends Error {
  public readonly issues: readonly string[]

  constructor(issues: readonly string[]) {
    super(`Invalid server configuration:\n- ${issues.join('\n- ')}`)
    this.name = 'ConfigError'
    this.issues = issues
  }
}

function formatZodIssues(error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const field = issue.path.length > 0 ? issue.path.join('.') : 'env'
    return `${field}: ${issue.message}`
  })
}

export function parseConfig(env: Record<string, string | undefined>): SidecarConfig {
  const baseResult = baseEnvSchema.safeParse(env)
  if (!baseResult.success) {
    throw new ConfigError(formatZodIssues(baseResult.error))
  }

  if (baseResult.data.BANKING_ENABLED === 'false') {
    return {
      bankingEnabled: false,
      host: baseResult.data.HOST,
      port: baseResult.data.PORT,
      logLevel: baseResult.data.LOG_LEVEL,
      databasePath: baseResult.data.DATABASE_PATH,
      backupDir: baseResult.data.BACKUP_DIR,
      backupRetentionDays: baseResult.data.BACKUP_RETENTION_DAYS,
      staticDir: baseResult.data.STATIC_DIR,
    }
  }

  const enabledResult = enabledEnvSchema.safeParse(env)
  if (!enabledResult.success) {
    throw new ConfigError(formatZodIssues(enabledResult.error))
  }

  const data = enabledResult.data
  return {
    bankingEnabled: true,
    host: data.HOST,
    port: data.PORT,
    logLevel: data.LOG_LEVEL,
    databasePath: data.DATABASE_PATH,
    backupDir: data.BACKUP_DIR,
    backupRetentionDays: data.BACKUP_RETENTION_DAYS,
    staticDir: data.STATIC_DIR,
    publicBaseUrl: data.PUBLIC_BASE_URL.replace(/\/+$/, ''),
    bankingEncryptionKey: data.BANKING_ENCRYPTION_KEY,
    enableBankingEnv: data.ENABLE_BANKING_ENV,
    enableBankingAppId: data.ENABLE_BANKING_APP_ID,
    enableBankingPrivateKeyPath: data.ENABLE_BANKING_PRIVATE_KEY_PATH,
    syncIntervalHours: data.BANKING_SYNC_INTERVAL_HOURS,
  }
}
