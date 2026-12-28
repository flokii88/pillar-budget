import type { SqliteDatabase } from './connection.js'
import { migration001InitialSchema, type SqlMigration } from './migrations/001_initial_schema.js'

const MIGRATIONS: readonly SqlMigration[] = [migration001InitialSchema]

export interface MigrationResult {
  applied: string[]
  currentVersion: number
}

/**
 * Runs all pending versioned SQL migrations inside individual transactions.
 * Idempotent: safe to invoke on every server startup.
 */
export function runMigrations(db: SqliteDatabase): MigrationResult {
  db.exec(`
    CREATE TABLE IF NOT EXISTS _migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    )
  `)

  const rows = db.prepare('SELECT version FROM _migrations ORDER BY version ASC').all() as Array<{
    version: number
  }>
  const appliedVersions = new Set(rows.map((r) => r.version))

  const insertMigration = db.prepare(
    'INSERT INTO _migrations (version, name, applied_at) VALUES (?, ?, ?)',
  )

  const applied: string[] = []
  const ordered = [...MIGRATIONS].sort((a, b) => a.version - b.version)

  for (const migration of ordered) {
    if (appliedVersions.has(migration.version)) {
      continue
    }
    const applyOne = db.transaction(() => {
      db.exec(migration.sql)
      insertMigration.run(migration.version, migration.name, new Date().toISOString())
    })
    applyOne()
    applied.push(migration.name)
    appliedVersions.add(migration.version)
  }

  let currentVersion = 0
  for (const v of appliedVersions) {
    if (v > currentVersion) {
      currentVersion = v
    }
  }

  return { applied, currentVersion }
}
