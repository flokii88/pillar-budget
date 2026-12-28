<div align="center">
  <h1><b>Pillar Budget 💳🌊</b></h1>
  <p>
    <strong>Self-hosted family &amp; personal budget PWA — 1 container, embedded SQLite, zero external database.</strong>
  </p>
  <p>
    <a href="./README.md">🇬🇧 English</a> &nbsp;|&nbsp; <a href="./README.fr.md">🇫🇷 Lire en Français</a>
  </p>
  <p>
    <img src="https://img.shields.io/badge/Docker-1%20Container-2496ED?style=flat-square&logo=docker&logoColor=white" alt="Docker 1 Container" />
    <img src="https://img.shields.io/badge/Database-Embedded%20SQLite-003B57?style=flat-square&logo=sqlite&logoColor=white" alt="Embedded SQLite" />
    <img src="https://img.shields.io/badge/Backend-Node.js%2022%20%2F%20Fastify-000000?style=flat-square&logo=fastify&logoColor=white" alt="Fastify" />
    <img src="https://img.shields.io/badge/Frontend-React%2018%20%2F%20Vite%20PWA-61DAFB?style=flat-square&logo=react&logoColor=black" alt="React PWA" />
    <img src="https://img.shields.io/badge/License-MIT-10b981?style=flat-square" alt="MIT License" />
  </p>
  <br />
  <p>
    <img src="./docs/dashboard-preview.jpg" alt="Pillar Budget Dashboard Preview" width="100%" />
  </p>
</div>

**Pillar Budget** is a self-hostable Progressive Web App (PWA) for family and personal budget management, built around the **50 / 30 / 20** budgeting philosophy (defaulting to a customizable **55 / 25 / 20** split for Essential, Leisure, and Savings). It runs as a **single all-in-one Docker container** with an **embedded SQLite database**, automatic daily backups, multi-user household access, CSV imports, and optional read-only Open Banking synchronization.

---

> [!NOTE]
> **🤖 Disclaimer — AI-Assisted Development**  
> This application was developed with the assistance of AI coding agents. Product architecture, user experience (UX/UI), and business logic were designed and directed by a human, while code implementation (React, TypeScript, Tailwind CSS, Fastify, SQLite) was built in pair-programming with AI.

---

## 💡 Why I Created This Project

Working in the **finance sector in France** gave me a firsthand look at a surprisingly common paradox: almost everyone knows they *should* save money, yet very few people actually know *how* to go about it in practice — how much to set aside, where their money really goes each month, or how to build a sustainable routine without feeling restricted.

That observation is what drew me to the **50 / 30 / 20** method (adapted here with fully customizable pillars such as **55 / 25 / 20**): a simple, clear framework that empowers anyone — regardless of their financial background — to take control of their budget and turn saving into a concrete monthly habit.

Over the years, I tried countless budgeting apps, yet I never found one that brought all the right tools together in one place. **Excel** did the job for a long time thanks to its flexibility, but it quickly showed its limits in daily life (tedious manual entry, repetitive CSV imports, poor mobile ergonomics). As a **Product Designer** by trade, the rise of **AI coding agents** finally opened the door to build the exact tool I had envisioned: clear, fast, self-hosted, and designed for real-world everyday use.

---

## ✨ What's New — Unified Single-Container SQLite Architecture

Pillar Budget previously required deploying and configuring **3 separate services** (PocketBase + Nginx frontend + Open Banking sidecar), creating a superuser account, and importing a schema manually.

Everything is now unified into **1 single container** (`1 image · 1 port · 1 volume`):

| | Before (PocketBase stack) | Now (Unified SQLite) |
|---|---|---|
| **Containers** | 3 (`pocketbase` + `pillar-budget` + `banking-sidecar`) | **1 (`pillar-budget`)** |
| **Manual DB setup** | Admin UI `:8090/_/`, superuser, `pb_schema.json` | **Zero setup** (auto-migrated SQLite on startup) |
| **Ports** | `3000` + `8090` | **`3000` only** |
| **Auth & Sessions** | `localStorage` JWT | **`HttpOnly` cookie + SQLite sessions + `scrypt`** |
| **Backups** | Manual PocketBase backups | **Automatic daily WAL-safe snapshots (7-day retention) + 1-click UI `.db` download** |
| **Open Banking** | Separate sidecar + superuser credentials | **Built-in conditional module** (`BANKING_ENABLED=false` by default) |

---

## ✨ Key Features

### 🧭 1. Step-by-Step Onboarding Wizard (7 Steps)
- **Language & Currency** (`€`, `$`, `£`, `CHF`, `¥`, etc.) and target household **income** (simple or detailed mode).
- Custom **Essential / Leisure / Savings** ratios (inspired by **50 / 30 / 20**, defaulting to **55 / 25 / 20**).
- **Savings buckets** (fixed amounts or percentages), **Categories & Types**, and recurring **Fixed Expenses**.

### 📊 2. Analytical Dashboard & Pillar Gauges
- **Monthly KPI Cards**: Actual Income, Total Expenses, Monthly Balance, and Actual Savings.
- **Budget Pillar Gauges**: visual progress bars with instant under/over-budget indicators.
- **Smart Fixed Expenses Tracker**: cleared vs pending bills with automatic matching (keyword + amount tolerance) or one-click reconciliation.
- **Savings Allocation & 6-Month Cashflow Chart**.

### ⚡ 3. Monthly Transactions & Bank Reconciliation
- **Fast Inline Editing**: edit dates, labels, amounts, types, and categories directly in the table.
- **One-Click Exclusion**: ignore internal transfers or exceptional reimbursements without skewing monthly KPIs.
- **Bank Reconciliation**: compare calculated vs real bank balance to spot discrepancies immediately.

### 🏊‍♂️ 4. CSV Import & Automated Swimlanes Categorization
- **Universal CSV Mapping** with smart duplicate detection before import.
- **Keyword Rule Engine** (`NETFLIX`, `CARREFOUR`, `EDF`, …) with one-click retroactive application.
- **Kanban Swimlanes View** to visually sort and categorize remaining transactions.

### 🔐 5. Multi-User Household & Hardened Security
- **Shared Household Accounts**: invite members with forced password change on first login, zero-SMTP recovery via hashed `BF-...` keys.
- **Security by Design**: `HttpOnly; SameSite=Lax` cookies (`Secure` auto-enabled on HTTPS), `scrypt` password & recovery-key hashing, `Origin`/`Sec-Fetch-Site` CSRF guard, `Cache-Control: no-store` on `/api/*`, Pino log redaction, CSP headers, non-root `read_only` Docker container.
- **Bilingual & PWA**: English and French UI, Light/Dark mode, installable on mobile and desktop.

### 🏦 6. Optional Open Banking Synchronization
- **Read-Only Automated Sync** via **Enable Banking** (licensed AISP), twice-daily background sync (`BANKING_SYNC_INTERVAL_HOURS=12`), manual sync, and TopBar status badge with last sync timestamp.
- **CSV ↔ Bank Deduplication**: automatically flags potential duplicates when switching from CSV to bank sync.
- **Fail-Fast & Encrypted**: disabled by default (`BANKING_ENABLED=false`); refuses to start if enabled without HTTPS (`PUBLIC_BASE_URL`), a 256-bit `BANKING_ENCRYPTION_KEY` (AES-256-GCM), and valid Enable Banking credentials.

---

## 🚀 Quick Start (Docker Compose)

### Prerequisites
- **Docker Engine** (v20.10+) and **Docker Compose** (v2+) on your machine, NAS (Synology, Unraid, TrueNAS), Raspberry Pi, or server.
- One available port (default: `3000`).

### 1. Create your `docker-compose.yml`

```yaml
services:
  pillar-budget:
    image: ghcr.io/flokii88/pillar-budget:latest
    container_name: pillar-budget
    restart: unless-stopped
    ports:
      - "${PILLAR_BUDGET_PORT:-3000}:3000"
    volumes:
      - pillar_data:/data
    security_opt:
      - no-new-privileges:true
    read_only: true
    tmpfs:
      - /tmp

volumes:
  pillar_data:
```

### 2. Launch

```bash
docker compose pull
docker compose up -d
```

### 3. Open and Configure
- Open **`http://localhost:3000`** (or `http://<YOUR-SERVER-IP>:3000`).
- **New user**: create the first household account, save your **Personal Recovery Key (`BF-...`)**, and complete the **7-step setup wizard**.
- **Existing PocketBase user**: click **« Import `pb_data/data.db` »** directly on the welcome screen (see below).

---

## 🔄 Migrating from PocketBase

If you already used Pillar Budget with PocketBase, a built-in atomic migration engine imports **all your data** (`users`, `transactions`, `fixed_expenses`, `budget_rules`, `categories`, `budget_types`, `categorization_rules`, `bank_connections`, and `bank_accounts`) while preserving all record IDs, recovery keys, and existing passwords (transparent `bcrypt → scrypt` upgrade on first login).

### Option A — 1-Click UI Import (Recommended)
1. In your old PocketBase Admin UI (`:8090/_/`), go to **Settings → Backups → Create new backup**, download the `.zip`, and extract **`data.db`**.
2. Start the new Pillar Budget container with an empty `/data` volume and open `http://<YOUR-SERVER-IP>:3000`.
3. Click **« Import `pb_data/data.db` »** and select your extracted `data.db`.
4. Sign in with your usual email and password.

*(For security, the HTTP migration endpoint is strictly locked and returns `409 Conflict` as soon as the database contains at least one user.)*

### Option B — CLI Migration
```bash
docker compose run --rm -v /path/to/pb_data:/import:ro pillar-budget \
  node dist/cli.js migrate-from-pocketbase /import/data.db
```

---

## 💾 Backups, Restore & Admin CLI

Your data lives in `/data/pillar.db` (SQLite WAL mode), shared seamlessly across all household devices (desktop & mobile PWA).

- **Automatic daily snapshots**: clean, WAL-safe `.db` snapshots are created every day in `/data/backups/pillar-YYYY-MM-DD.db` with a **7-day rolling retention** (configurable via `BACKUP_RETENTION_DAYS`). You can safely back up `/data/backups/` with Synology HyperBackup, restic, Borg, or rsync without stopping the container.
- **1-click manual download**: go to **Settings → Data → Download (.db)** anytime.
- **Restore a backup (cold restore)**:
  ```bash
  docker compose stop pillar-budget
  docker compose run --rm -v /path/to/backup:/backup:ro pillar-budget \
    node dist/cli.js restore /backup/pillar-2026-12-28.db
  docker compose start pillar-budget
  ```
- **Last-resort password reset** (if both password and `BF-...` recovery key are lost):
  ```bash
  docker compose exec pillar-budget node dist/cli.js reset-password user@example.com
  ```

---

## 🏦 Open Banking Setup & Legal Notice (Optional)

To enable Open Banking, add an `.env.banking` file (based on [`server/.env.example`](server/.env.example)) and mount your Enable Banking RSA private key read-only into the same single container. Full guide: [`docs/banking/ENABLE_BANKING.md`](docs/banking/ENABLE_BANKING.md).

- Pillar Budget is **neither a financial institution nor a payment service provider**, and is **not affiliated** with Enable Banking or your bank.
- Account access is provided by Enable Banking, a licensed AISP. Pillar Budget **never** sees your banking credentials and operates strictly in **read-only** mode.
- The application is **self-hosted**: your data stays on your own server. The project hosts no service, has no access to your data, and includes no telemetry.
- You create and keep **your own keys** with the provider. Never share or commit them.
- You are responsible for securing your instance (HTTPS mandatory for Open Banking, updates, backups, access control).
- The software is provided "as is", without warranty, under the MIT license. You use Enable Banking's services under **their** terms and conditions.

Changelog: [`CHANGELOG.md`](CHANGELOG.md) · Security policy: [`SECURITY.md`](SECURITY.md) · Architecture decisions: [`docs/banking/DECISIONS.md`](docs/banking/DECISIONS.md).

---

## ☕ Support the Project

If **Pillar Budget** helps you take back control of your finances and replace your old Excel spreadsheets, you can support my work and buy me a coffee:

[![Buy Me A Coffee](https://img.shields.io/badge/Buy%20Me%20A%20Coffee-flokii88-FFDD00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black)](https://buymeacoffee.com/flokii88)

👉 **[buymeacoffee.com/flokii88](https://buymeacoffee.com/flokii88)**
