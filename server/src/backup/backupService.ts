import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'
import type { SqliteDatabase } from '../db/connection.js'

const SNAPSHOT_FILE_PATTERN = /^pillar-(\d{4}-\d{2}-\d{2})\.db$/
const DEFAULT_RETENTION_DAYS = 7
const ONE_DAY_MS = 24 * 60 * 60 * 1000

function formatDateYmd(date: Date): string {
  const yyyy = date.getUTCFullYear()
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(date.getUTCDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

function restrictFilePermissions(filePath: string): void {
  try {
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    fs.chmodSync(filePath, 0o600)
  } catch {
    // Best-effort on platforms where POSIX chmod is not enforced (e.g. Windows)
  }
}

export async function createBackupSnapshot(
  db: SqliteDatabase,
  backupDir: string,
  options?: { retentionDays?: number; now?: Date },
): Promise<{ filePath: string; pruned: string[] }> {
  const retentionDays = Math.max(1, options?.retentionDays ?? DEFAULT_RETENTION_DAYS)
  const now = options?.now ?? new Date()

  // eslint-disable-next-line security/detect-non-literal-fs-filename
  fs.mkdirSync(backupDir, { recursive: true })

  const fileName = `pillar-${formatDateYmd(now)}.db`
  const targetPath = path.join(backupDir, fileName)
  const tmpPath = path.join(backupDir, `.${fileName}.${crypto.randomBytes(6).toString('hex')}.tmp`)

  try {
    await db.backup(tmpPath)
    restrictFilePermissions(tmpPath)
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    fs.renameSync(tmpPath, targetPath)
  } catch (err) {
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    if (fs.existsSync(tmpPath)) {
      // eslint-disable-next-line security/detect-non-literal-fs-filename
      fs.unlinkSync(tmpPath)
    }
    throw err
  }

  // eslint-disable-next-line security/detect-non-literal-fs-filename
  const existing = fs
    .readdirSync(backupDir)
    .filter((f) => SNAPSHOT_FILE_PATTERN.test(f))
    .sort()

  const pruned: string[] = []
  while (existing.length > retentionDays) {
    const oldest = existing.shift()
    if (oldest) {
      // eslint-disable-next-line security/detect-non-literal-fs-filename
      fs.unlinkSync(path.join(backupDir, oldest))
      pruned.push(oldest)
    }
  }

  return { filePath: targetPath, pruned }
}

export async function createTempBackupFile(db: SqliteDatabase): Promise<string> {
  const tmpPath = path.join(
    os.tmpdir(),
    `pillar-download-${crypto.randomBytes(8).toString('hex')}.db`,
  )
  await db.backup(tmpPath)
  restrictFilePermissions(tmpPath)
  return tmpPath
}

export function restoreBackupFile(sourcePath: string, targetDbPath: string): void {
  // eslint-disable-next-line security/detect-non-literal-fs-filename
  if (!fs.existsSync(sourcePath)) {
    throw new Error(`Backup file not found: ${sourcePath}`)
  }

  // Validate source SQLite integrity before touching target
  let checkDb: Database.Database | null = null
  try {
    checkDb = new Database(sourcePath, { readonly: true, fileMustExist: true })
    const integrity = checkDb.pragma('integrity_check', { simple: true })
    if (integrity !== 'ok') {
      throw new Error(`Backup integrity check failed: ${String(integrity)}`)
    }
  } finally {
    checkDb?.close()
  }

  // eslint-disable-next-line security/detect-non-literal-fs-filename
  fs.mkdirSync(path.dirname(targetDbPath), { recursive: true })

  // Remove stale WAL/SHM files next to target before replacing
  for (const suffix of ['-wal', '-shm']) {
    const sideFile = `${targetDbPath}${suffix}`
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    if (fs.existsSync(sideFile)) {
      // eslint-disable-next-line security/detect-non-literal-fs-filename
      fs.unlinkSync(sideFile)
    }
  }

  const tmpTarget = `${targetDbPath}.restore-${crypto.randomBytes(6).toString('hex')}.tmp`
  fs.copyFileSync(sourcePath, tmpTarget)
  // eslint-disable-next-line security/detect-non-literal-fs-filename
  fs.renameSync(tmpTarget, targetDbPath)
}

export interface BackupSchedulerHandle {
  stop: () => void
}

export function startBackupScheduler(
  db: SqliteDatabase,
  backupDir: string,
  options?: {
    retentionDays?: number
    intervalMs?: number
    onError?: (err: unknown) => void
  },
): BackupSchedulerHandle {
  const retentionDays = options?.retentionDays ?? DEFAULT_RETENTION_DAYS
  const intervalMs = options?.intervalMs ?? ONE_DAY_MS

  const run = async (): Promise<void> => {
    try {
      await createBackupSnapshot(db, backupDir, { retentionDays })
    } catch (err) {
      options?.onError?.(err)
    }
  }

  // Run once on startup if today's snapshot does not exist yet
  const todayFile = path.join(backupDir, `pillar-${formatDateYmd(new Date())}.db`)
  // eslint-disable-next-line security/detect-non-literal-fs-filename
  if (!fs.existsSync(todayFile)) {
    void run()
  }

  const timer = setInterval(() => {
    void run()
  }, intervalMs)
  timer.unref()

  return {
    stop: () => clearInterval(timer),
  }
}
