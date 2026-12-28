import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { openDatabase, type SqliteDatabase } from './db/connection.js'
import { runMigrations } from './db/migrations.js'
import { hashSecret } from './auth/password.js'
import { revokeAllUserSessions } from './auth/sessions.js'
import { restoreBackupFile } from './backup/backupService.js'
import { migrateFromPocketBaseFile } from './migrate/pocketbase.js'

export async function resetUserPasswordCli(
  db: SqliteDatabase,
  email: string,
  newPassword?: string,
): Promise<{ email: string; temporaryPassword: string }> {
  const cleanEmail = email.trim().toLowerCase()
  const row = db.prepare('SELECT id, email FROM users WHERE email = ?').get(cleanEmail) as
    | { id: string; email: string }
    | undefined
  if (!row) {
    throw new Error(`User not found: ${cleanEmail}`)
  }

  const password = newPassword ?? crypto.randomBytes(12).toString('base64url')
  if (password.length < 8) {
    throw new Error('Password must be at least 8 characters')
  }

  const hash = await hashSecret(password)
  db.prepare(
    'UPDATE users SET password_hash = ?, must_change_password = 1, updated = ? WHERE id = ?',
  ).run(hash, new Date().toISOString(), row.id)
  revokeAllUserSessions(db, row.id)

  return { email: row.email, temporaryPassword: password }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2)
  const command = args[0]
  const dbPath = process.env['DATABASE_PATH'] ?? '/data/pillar.db'

  if (command === 'reset-password') {
    const email = args[1]
    const password = args[2]
    if (!email) {
      process.stderr.write('Usage: node dist/cli.js reset-password <email> [temporary-password]\n')
      process.exit(1)
    }
    const db = openDatabase(dbPath)
    try {
      runMigrations(db)
      const result = await resetUserPasswordCli(db, email, password)
      process.stdout.write(
        `Password reset for ${result.email}.\nTemporary password (must be changed on next login): ${result.temporaryPassword}\n`,
      )
    } finally {
      db.close()
    }
    return
  }

  if (command === 'restore') {
    const backupPath = args[1]
    if (!backupPath) {
      process.stderr.write('Usage: node dist/cli.js restore <backup-file.db>\n')
      process.exit(1)
    }
    restoreBackupFile(backupPath, dbPath)
    process.stdout.write(`Database restored from ${backupPath} to ${dbPath}.\n`)
    return
  }

  if (command === 'migrate-from-pocketbase') {
    const pbPath = args[1]
    if (!pbPath) {
      process.stderr.write('Usage: node dist/cli.js migrate-from-pocketbase <path-to-pb-data.db>\n')
      process.exit(1)
    }
    const db = openDatabase(dbPath)
    try {
      runMigrations(db)
      const result = await migrateFromPocketBaseFile(db, pbPath)
      process.stdout.write(`Migration completed: ${JSON.stringify(result.counts)}\n`)
    } finally {
      db.close()
    }
    return
  }

  process.stderr.write(
    'Available commands:\n  reset-password <email> [temporary-password]\n  restore <backup-file.db>\n  migrate-from-pocketbase <path-to-pb-data.db>\n',
  )
  process.exit(1)
}

const isDirectExecution =
  process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]

if (isDirectExecution) {
  main().catch((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err)
    process.stderr.write(`Error: ${message}\n`)
    process.exit(1)
  })
}
