import fs from 'node:fs'
import path from 'node:path'
import Database from 'better-sqlite3'

export type SqliteDatabase = Database.Database

/**
 * Opens (or creates) a SQLite database with safe production pragmas:
 * - WAL journal mode (concurrent reads + safe online backups via .backup())
 * - foreign_keys = ON
 * - busy_timeout = 5000 ms
 * - synchronous = NORMAL (safe with WAL)
 */
export function openDatabase(dbPath: string, options?: { readonly?: boolean }): SqliteDatabase {
  const readonly = options?.readonly ?? false

  if (!readonly && dbPath !== ':memory:') {
    const dir = path.dirname(dbPath)
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    fs.mkdirSync(dir, { recursive: true })
  }

  const db = new Database(dbPath, { readonly })

  if (!readonly) {
    db.pragma('journal_mode = WAL')
    db.pragma('synchronous = NORMAL')
    db.pragma('foreign_keys = ON')
    db.pragma('busy_timeout = 5000')
  }

  return db
}
