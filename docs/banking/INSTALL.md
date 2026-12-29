# Installation & Operations Guide — Open Banking (Pillar Budget)

> [!TIP]
> For the complete step-by-step **Enable Banking** setup walkthrough (architecture diagram, application creation, Docker Compose, troubleshooting), see [`ENABLE_BANKING.md`](./ENABLE_BANKING.md).

Bank synchronization is an **optional** feature and is **disabled by default** (`BANKING_ENABLED=false`). CSV import always remains available as the primary reference workflow.

---

## 1. Prerequisites

- A **Pillar Budget** (v3.0.0+) single-container instance exposed over **HTTPS** behind a reverse proxy (mandatory; the server refuses to start with `BANKING_ENABLED=true` if `PUBLIC_BASE_URL` is not `https://`).
- **No external database or manual schema setup**: Pillar Budget uses an embedded **SQLite** database (`/data/pillar.db`, WAL mode) and runs versioned migrations automatically on startup (`bank_connections`, `bank_accounts`, and banking columns on `transactions`).
- A free developer account on the **Enable Banking** Control Panel ([https://enablebanking.com/cp/](https://enablebanking.com/cp/)).
- **Multi-household isolation (T13)**: each household must run its **own dedicated instance** (separate `/data` volume, `pillar-budget` container, `BANKING_ENCRYPTION_KEY`, and Enable Banking keys). Pillar Budget does not provide a shared multi-tenant mode.

---

## 2. Creating the Enable Banking Application (Option A — Household-Owned Keys)

### `SANDBOX` Environment (testing without real data)
1. Sign in to [https://enablebanking.com/cp/](https://enablebanking.com/cp/).
2. Create a `SANDBOX` application, generate or upload a 4096-bit RSA key pair/certificate, and set your callback URL to: `https://<your-domain>/api/banking/callback`.
3. Store the private key `.pem` file **outside** your Git repository and **outside** the `/data` volume (e.g. `/etc/pillar-budget/secrets/enable_banking.pem`, permissions `chmod 600` or readable by the container's `node` user).

### `PRODUCTION` Environment (real bank accounts)
1. A `SANDBOX` application cannot be converted to `PRODUCTION`: create a **second application** in the `PRODUCTION` environment.
2. Fill in the required fields: `description`, `gdpr_email`, `privacy_url` (e.g. `https://<your-domain>/legal/privacy`), `terms_url` (e.g. `https://<your-domain>/legal/terms`), and `redirect_urls` over **HTTPS**.
   - Editable templates are provided in [`templates/privacy.md`](./templates/privacy.md) and [`templates/terms.md`](./templates/terms.md), and static pages are already built into Pillar Budget at `/legal/privacy` and `/legal/terms`.
3. **Whitelist your own bank accounts** in the Enable Banking Control Panel (restricted production mode — no B2B contract required for personal use).

---

## 3. Secrets Configuration & Docker Startup

1. Generate a 256-bit AES-256-GCM encryption key (64 hexadecimal characters):
   ```bash
   openssl rand -hex 32
   ```
2. Copy [`server/.env.example`](../../server/.env.example) to `.env.banking` next to your [`docker-compose.yml`](../../docker-compose.yml) (this file is ignored by Git — never commit it) and set:
   - `BANKING_ENABLED=true`
   - `PUBLIC_BASE_URL=https://<your-domain>`
   - `BANKING_ENCRYPTION_KEY=<64-hex-char key>`
   - `ENABLE_BANKING_ENV=SANDBOX` or `PRODUCTION`
   - `ENABLE_BANKING_APP_ID=<kid>`
   - `ENABLE_BANKING_PRIVATE_KEY_PATH=/run/secrets/enable_banking_private.pem`
   - *(Optional)* `BANKING_SYNC_INTERVAL_HOURS=12` (default: twice daily, range `1`–`168`)
3. Point `ENABLE_BANKING_PRIVATE_KEY_HOST_PATH` to your `.pem` file on the host (in a `.env` file next to `docker-compose.yml` or in your shell):
   ```env
   ENABLE_BANKING_PRIVATE_KEY_HOST_PATH=/etc/pillar-budget/secrets/enable_banking.pem
   ```
4. Validate your configuration with the built-in **doctor** CLI:
   ```bash
   docker compose run --rm pillar-budget node dist/doctor.js
   ```
5. Start the container:
   ```bash
   docker compose pull
   docker compose up -d
   ```

---

## 4. Known Limits & Compliance

- **Aggregator role**: Pillar Budget is neither a financial institution nor a payment service provider (AISP). Read-only account access is operated by Enable Banking (Enable Banking Oy, Finland).
- **Consent expiration**: depending on the bank (PSD2), consent expires after **90 to 180 days** (`maximum_consent_validity`). An in-app warning banner is displayed 14 days before expiration.
- **Rate quotas**: banks typically limit unattended background access to ~4 requests/day/account (hence the default 12-hour sync interval).
- **Pending transactions (`pending`)**: excluded from synchronization; only booked (`BOOK`) transactions are imported (typical bank clearing delay of 1 to 3 days).
- **GDPR**: when self-hosting, you are the data controller for your instance. Clicking **Disconnect** revokes the session at Enable Banking (when supported by the bank) and offers to purge all `source=bank` transactions.

---

## 5. Rotating the Encryption Key (`BANKING_ENCRYPTION_KEY`)

1. Back up your SQLite database (download `.db` from **Settings → Data** or copy the latest snapshot from `/data/backups/`).
2. Disconnect your banks in Pillar Budget (**Settings → Bank accounts → Disconnect** — you can choose to keep your existing transactions).
3. Generate a new key:
   ```bash
   openssl rand -hex 32
   ```
4. Update `BANKING_ENCRYPTION_KEY` in `.env.banking` and restart the container:
   ```bash
   docker compose up -d --force-recreate pillar-budget
   ```
5. Reconnect your banks in Pillar Budget: existing accounts are automatically re-linked via `identification_hash` with no duplicates.
