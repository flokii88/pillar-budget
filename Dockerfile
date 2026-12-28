# Stage 1: Build Vite / React SPA
FROM node:22-alpine AS frontend-builder

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm install --no-audit --no-fund

COPY index.html vite.config.ts tsconfig.json tsconfig.node.json tailwind.config.js postcss.config.js ./
COPY public ./public
COPY src ./src
RUN npm run build

# Stage 2: Build unified Node.js / Fastify + SQLite server
FROM node:22-alpine AS server-builder

RUN apk add --no-cache python3 make g++

WORKDIR /app/server

COPY server/package.json server/package-lock.json* ./
RUN npm ci

COPY server/tsconfig.json ./
COPY server/src ./src
RUN npm run build && npm prune --omit=dev

# Stage 3: Single production runtime container (non-root)
FROM node:22-alpine AS runner

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    DATABASE_PATH=/data/pillar.db \
    BACKUP_DIR=/data/backups \
    BACKUP_RETENTION_DAYS=7 \
    STATIC_DIR=/app/public

WORKDIR /app

RUN mkdir -p /data /data/backups && chown -R node:node /data /app

COPY --from=server-builder --chown=node:node /app/server/package.json ./package.json
COPY --from=server-builder --chown=node:node /app/server/node_modules ./node_modules
COPY --from=server-builder --chown=node:node /app/server/dist ./dist
COPY --from=frontend-builder --chown=node:node /app/dist ./public
COPY --chown=node:node server/LICENSE ./LICENSE

USER node

# Verify native better-sqlite3 addon loads cleanly on target Node ABI
RUN node -e "import('better-sqlite3').then((m) => { const db = new m.default(':memory:'); db.close(); })"

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist/index.js"]
