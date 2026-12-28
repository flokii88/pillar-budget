import fs from 'node:fs'
import { parseConfig, ConfigError } from './config.js'
import { buildServer } from './server.js'
import { openDatabase } from './db/connection.js'
import { runMigrations } from './db/migrations.js'
import { pruneExpiredSessions } from './auth/sessions.js'
import { SqliteBankingRepository } from './db/sqliteBankingRepository.js'
import { startBackupScheduler } from './backup/backupService.js'
import { EnableBankingProvider } from './providers/enableBanking.js'
import { AccountQuotaTracker, ConnectionCircuitBreaker } from './sync/transactionSync.js'
import { SyncScheduler } from './sync/scheduler.js'
import { syncAllConnections } from './sync/syncAll.js'

async function main(): Promise<void> {
  let config
  try {
    config = parseConfig(process.env)
  } catch (err) {
    if (err instanceof ConfigError) {
      process.stderr.write(`${err.message}\n`)
      process.exit(1)
    }
    throw err
  }

  const db = openDatabase(config.databasePath)
  runMigrations(db)
  pruneExpiredSessions(db)

  let provider: EnableBankingProvider | undefined
  const bankingRepo = new SqliteBankingRepository(db)

  if (config.bankingEnabled) {
    let privateKeyPem: string
    try {
      privateKeyPem = fs.readFileSync(config.enableBankingPrivateKeyPath, 'utf8')
    } catch {
      process.stderr.write(
        `Unable to read Enable Banking private key at ${config.enableBankingPrivateKeyPath}\n`,
      )
      db.close()
      process.exit(1)
    }

    provider = new EnableBankingProvider({
      appId: config.enableBankingAppId,
      privateKeyPem,
      environment: config.enableBankingEnv,
    })
  }

  const quotaTracker = new AccountQuotaTracker(4)
  const circuitBreaker = new ConnectionCircuitBreaker()

  const app = buildServer(config, {
    db,
    provider,
    pbClient: bankingRepo,
    quotaTracker,
    circuitBreaker,
  })

  const backupScheduler = startBackupScheduler(db, config.backupDir, {
    retentionDays: config.backupRetentionDays,
    onError: (err) => {
      app.log.error(err, 'Scheduled SQLite backup failed')
    },
  })

  let syncScheduler: SyncScheduler | undefined
  if (config.bankingEnabled && provider) {
    const activeProvider = provider
    const intervalMs = config.syncIntervalHours * 60 * 60 * 1000
    syncScheduler = new SyncScheduler({
      intervalMs,
      onTick: async () => {
        const result = await syncAllConnections({
          provider: activeProvider,
          pbClient: bankingRepo,
          quotaTracker,
          circuitBreaker,
        })
        app.log.info(
          {
            inserted: result.inserted,
            suggestedDuplicates: result.suggestedDuplicates,
            errorsCount: result.errors.length,
          },
          'Scheduled banking sync completed',
        )
      },
      onError: (err) => {
        app.log.error(err, 'Scheduled banking sync failed')
      },
    })
  }

  app.addHook('onClose', async () => {
    backupScheduler.stop()
    syncScheduler?.stop()
    db.close()
  })

  try {
    await app.listen({ host: config.host, port: config.port })
    if (syncScheduler && config.bankingEnabled) {
      syncScheduler.start()
      app.log.info(
        { intervalHours: config.syncIntervalHours },
        'Banking automatic sync scheduler started',
      )
    }
  } catch (err) {
    backupScheduler.stop()
    syncScheduler?.stop()
    db.close()
    app.log.error(err, 'Failed to start Pillar Budget server')
    process.exit(1)
  }
}

void main()
