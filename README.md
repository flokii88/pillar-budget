<div align="center">
  <h1><b>Pillar Budget 💳🌊</b></h1>
  <p>
    <a href="./README.md">🇬🇧 English</a> &nbsp;|&nbsp; <a href="./README.fr.md">🇫🇷 Lire en Français</a>
  </p>
  <br />
  <p>
    <img src="./docs/dashboard-preview.jpg" alt="Pillar Budget Dashboard Preview" width="100%" />
  </p>
</div>

**Pillar Budget** is a self-hostable Progressive Web App (PWA) for family and personal budget management, built around the **55 / 25 / 20** budgeting method (Essential, Leisure, Savings) and powered by an **embedded SQLite database in a single Docker container** for complete ownership of your financial data.

---

> [!NOTE]
> **🤖 Disclaimer — AI-Assisted Development**  
> This application was developed entirely with the assistance of AI coding agents. Product architecture, user experience (UX/UI), and business logic were designed and directed by a human, while code implementation (React, TypeScript, Tailwind CSS, PocketBase) was built in pair-programming with AI.

---

## 💡 Why I Created This Project

I have tried countless budgeting apps over the years, yet I could never find all the features I needed in one single place.

**Excel** did the job for a long time — thanks to its custom formulas and flexibility — but it quickly showed its limits in day-to-day use (tedious manual entry, repetitive CSV imports, poor mobile ergonomics). With the rise of **AI coding agents**, the door finally opened for me as a **Product Designer** by trade: I was able to design and bring to life the exact tool I had in mind, crafted for real-world daily use, fast workflows, and zero compromise on user experience.

---

## 📋 Prerequisites (Docker Installation)

To deploy **Pillar Budget** using Docker, you only need:

- **Docker Engine** (v20.10+) and **Docker Compose** (v2+) installed on your machine, NAS, or server.
- One available port on your host (default: `3000`).

*(Optional: Node.js 20+ and Git are only required if you want to run or build the project locally from source).*

---

## 🚀 Installation Guide (1 Container, Zero Setup)

Pillar Budget runs as a **single all-in-one container** serving the web UI, REST API, embedded SQLite database (`/data/pillar.db`), daily automatic backups (`/data/backups/`, 7-day retention), and optional Open Banking module.

### Step 1: Launch Pillar Budget with Docker Compose

Use the repository's [`docker-compose.yml`](./docker-compose.yml):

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

volumes:
  pillar_data:
```

Start the container:
```bash
docker compose up -d
```

Open **`http://<YOUR-SERVER-IP>:3000`** (or `http://localhost:3000`) and create your first household account — or import your existing PocketBase `pb_data/data.db` directly from the welcome screen!

### Migrating from PocketBase
- **From the UI (recommended)**: on first launch (empty database), click **« Importer pb_data/data.db »** and select your PocketBase `data.db` file. Your accounts, passwords, recovery keys, transactions, rules, and bank connections are migrated automatically.
- **From the CLI**:
  ```bash
  docker compose run --rm -v /path/to/pb_data:/import:ro pillar-budget \
    node dist/cli.js migrate-from-pocketbase /import/data.db
  ```

### Backups, Restore & Password Recovery CLI
- **Automatic daily snapshots**: clean WAL-safe SQLite snapshots are created daily in `/data/backups/` (7-day retention, configurable via `BACKUP_RETENTION_DAYS`).
- **Manual download**: go to **Settings → Data** and click **Download (.db)**.
- **Restore**: stop the container, then run:
  ```bash
  docker compose run --rm -v /path/to/backup:/backup:ro pillar-budget \
    node dist/cli.js restore /backup/pillar-2026-12-28.db
  ```
- **Last-resort password reset** (if both password and `BF-...` recovery key are lost):
  ```bash
  docker compose exec pillar-budget node dist/cli.js reset-password your@email.com
  ```
       security_opt:
         - no-new-privileges:true
       read_only: true
       tmpfs:
         - /tmp
   ```
   *(If you don't plan to use bank sync, no `.env.banking` file is needed: `banking-sidecar` starts idle with `BANKING_ENABLED=false`.)*

2. **Start the containers**:
   ```bash
   docker compose pull
   docker compose up -d
   ```

3. **Access the application**:
   - Open **`http://localhost:3000`** (or `http://<YOUR-SERVER-IP>:3000`).
   - Connect your PocketBase instance URL (`http://<YOUR-SERVER-IP>:8090`) directly from the login screen if needed.
   - On first launch, create the **first household account**. A **Personal Recovery Key** (`BF-...`) will be generated so you can reset your password anytime without needing an email server (SMTP).
   - Follow the **step-by-step setup wizard**!

---

## ✨ Key Features

### 🧭 1. Step-by-Step Onboarding Wizard (7 Steps)
A guided walkthrough on first launch (which can be relaunched anytime from Settings) to set up your budget in minutes:
- Live connection and health check for your **PocketBase** server.
- Household **target income** definition (simple or detailed mode) and **currency** selection (`€`, `$`, `£`, `CHF`, `¥`, etc.).
- Custom **Essential / Leisure / Savings** ratios (**55 / 25 / 20** method by default).
- **Savings buckets** configuration (fixed amounts or percentage allocations).
- **Categories & Types** structuring and recurring **Fixed Expenses** setup.

### 📊 2. Analytical Dashboard & 55 / 25 / 20 Method
- **Monthly KPI Cards**: Actual Income, Total Expenses, Monthly Balance, and Actual Savings.
- **55 / 25 / 20 Budget Gauges**: visual progress bars with instant under-budget or over-budget indicators for each pillar.
- **Smart Fixed Expenses Tracker**: monthly view of **cleared** vs **pending** recurring bills, featuring automatic matching (by keyword and amount tolerance) or one-click manual reconciliation.
- **Savings Allocation & 6-Month Chart**: dynamic distribution across your savings buckets and a 6-month cashflow trend chart.

### ⚡ 3. Monthly Transactions & Bank Reconciliation
- **Fast Inline Editing**: edit dates, labels, amounts, types, and categories directly inside the table without modal dialogs.
- **Contextual Filtering**: selecting a Type automatically filters the available Categories.
- **One-Click Exclusion**: ignore specific transactions (internal transfers, exceptional reimbursements) so they don't skew your monthly statistics.
- **Bank Reconciliation**: compare your calculated balance against your real bank account balance to immediately spot any discrepancy.

### 🏊‍♂️ 4. CSV Import & Automated Swimlanes Categorization
- **Universal CSV Mapping**: easily map columns from any bank export (Date, Label, Amount, or Debit/Credit).
- **Smart Duplicate Detection**: automatically flags existing transactions (same date + amount) with interactive resolution before importing.
- **Keyword Rule Engine**: automatically assign bank labels (e.g., `NETFLIX`, `CARREFOUR`, `EDF`) to a Type and Category, with one-click retroactive application across your entire history.
- **Kanban Swimlanes View**: visually sort and categorize remaining imported transactions across columns.

### 🔐 5. Multi-User Household, Security & Backups
- **Zero-SMTP Household Management**: invite household members with a temporary password and reset access anytime using your **Personal Recovery Key**.
- **Full Backup & Restore**: export and re-import your entire database (JSON) or monthly transactions (CSV), complete with deduplication and targeted reset tools.
- **Modern & Bilingual UI**: available in **English** and **French**, with **Light / Dark** mode and full **PWA** support (installable on mobile and desktop).

### 🏦 6. Open Banking Synchronization (Optional)
- **Read-Only Automated Sync**: connect your bank accounts via **Enable Banking** (licensed AISP) with background sync running twice a day (`BANKING_SYNC_INTERVAL_HOURS=12`) and on-demand manual sync.
- **CSV Reconciliation**: automatically detects and reconciles transactions previously imported via CSV to prevent duplicates.
- **Security First**: AES-256-GCM encryption at rest for banking sessions, mandatory HTTPS, automatic consent expiry banner (14 days before DSP2 expiry), and built-in `npm run doctor` diagnostic tool.

---

## 🏦 Bank Synchronization (Optional)

Pillar Budget can optionally import your booked transactions automatically via the API of a licensed provider (Enable Banking). This feature is **disabled by default**.

- Pillar Budget is **neither a financial institution nor a payment service provider**, and is **not affiliated** with Enable Banking or your bank.
- Account access is provided by Enable Banking, a licensed AISP. Pillar Budget **never** sees your banking credentials and operates in **read-only** mode.
- The application is **self-hosted**: your data stays on your own server. The project hosts no service, has no access to your data, and includes no telemetry.
- You create and keep **your own keys** with the provider. Never share or commit them.
- You are responsible for securing your instance (HTTPS mandatory, updates, backups, access control).
- The software is provided "as is", without warranty, under the MIT license.
- You use Enable Banking's services under **their** terms and conditions.

Enable Banking setup guide: [`docs/banking/ENABLE_BANKING.md`](docs/banking/ENABLE_BANKING.md) · Changelog: [`CHANGELOG.md`](CHANGELOG.md) · Security policy: [`SECURITY.md`](SECURITY.md).

---

## ☕ Support the Project

If **Pillar Budget** helps you take back control of your finances and replace your old Excel spreadsheets, you can support my work and buy me a coffee:

[![Buy Me A Coffee](https://img.shields.io/badge/Buy%20Me%20A%20Coffee-flokii88-FFDD00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black)](https://buymeacoffee.com/flokii88)

👉 **[buymeacoffee.com/flokii88](https://buymeacoffee.com/flokii88)**
