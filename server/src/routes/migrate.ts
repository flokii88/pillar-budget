import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import type { FastifyInstance } from 'fastify'
import type { SqliteDatabase } from '../db/connection.js'
import { migrateFromPocketBaseFile } from '../migrate/pocketbase.js'

export interface MigrateRoutesDeps {
  db: SqliteDatabase
}

export async function registerMigrateRoutes(
  app: FastifyInstance,
  deps: MigrateRoutesDeps,
): Promise<void> {
  const { db } = deps

  app.post(
    '/api/migrate/pocketbase',
    { config: { rateLimit: { max: 5, timeWindow: '15 minutes' } } },
    async (req, reply) => {
      const existing = db.prepare('SELECT COUNT(id) AS c FROM users').get() as { c: number }
      if (existing.c > 0) {
        return reply.code(409).send({
          error: 'TARGET_DB_NOT_EMPTY',
          message: 'Migration is only allowed on an empty database (no users yet).',
        })
      }

      const filePart = await req.file()
      if (!filePart) {
        return reply.code(400).send({ error: 'Missing PocketBase data.db file' })
      }

      const tmpPath = path.join(
        os.tmpdir(),
        `pillar-pb-upload-${crypto.randomBytes(8).toString('hex')}.db`,
      )

      try {
        // eslint-disable-next-line security/detect-non-literal-fs-filename
        await pipeline(filePart.file, fs.createWriteStream(tmpPath))
        const result = await migrateFromPocketBaseFile(db, tmpPath)
        return reply.code(200).send({ ok: true, counts: result.counts })
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Migration failed'
        const status = message.includes('TARGET_DB_NOT_EMPTY') ? 409 : 400
        return reply.code(status).send({ error: message })
      } finally {
        // eslint-disable-next-line security/detect-non-literal-fs-filename
        if (fs.existsSync(tmpPath)) {
          // eslint-disable-next-line security/detect-non-literal-fs-filename
          fs.unlinkSync(tmpPath)
        }
      }
    },
  )
}
