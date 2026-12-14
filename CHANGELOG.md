# Changelog

All notable changes to **Pillar Budget** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [2.0.2] - 2026-12-14

### Changed
- Removed the duplicate "Quick add" button from the Transactions filter bar (keeping the primary header CTA).
- Removed redundant month selectors from the Transactions and Dashboard page headers in favor of the top bar selector.
- Added a subtle `1px solid #b6b6b6` border to `.btn-secondary` buttons.
- Widened the Category column in `TransactionTable` from `w-48` to `w-64`.
- Increased the Settings page container max-width from `max-w-4xl` to `max-w-7xl` (`80rem`).
- Sized Accounts & Security CTAs to `w-fit`, centered button labels, and right-aligned them within their containers.

## [2.0.1] - 2026-12-09

### Added
- Dedicated pure integer-cent monetary module (`src/lib/money.ts`) with exact arithmetic, half-up decimal parsing, and largest-remainder pro-rata allocation.
- Five new frontend unit test suites (`money`, `computeDashboard`, `fixedExpensesMatching`, `utils`, `transactionTableLogic`), bringing frontend test coverage from 16 to 54 tests.
- ESLint guardrail banning `parseFloat` and `Number.parseFloat` across `src/`.
- Client-side pagination (`50 / 100 / All`) in `TransactionTable` and month-scoped PocketBase queries (`fetchTransactionsByMonth`, `fetchAvailableMonthsPB`, `useMonthTransactions`).

### Changed
- Migrated all frontend financial calculations (`computeDashboard`, `computeFixedExpensesStatus`, `parseCSVAmount`, `Dashboard` balance, and all 7 UI forms/editors) from floating-point `parseFloat` to exact integer cents.
- Split the 1,000-line `TransactionTable.tsx` into a 225-line orchestrator, pure logic module (`transactionTableLogic.ts`), and 8 modular subcomponents under `src/components/transactions/table/`.
- Clarified the monthly net cashflow KPI card label on the dashboard (`Flux net du mois` / `Monthly net cashflow` with `Après dépenses & épargne` / `After expenses & savings`).

## [2.0.0] - 2026-12-06

### Added
- **Open Banking synchronization (optional, disabled by default)** via a licensed AISP aggregator (**Enable Banking**, read-only, self-hosted Option A with household-owned keys):
  - New `banking-sidecar/` service (Node.js 20, TypeScript strict, Fastify, Zod, Pino) proxied by Nginx under `/api/banking/*`.
  - AES-256-GCM encryption at rest for banking session tokens (`BANKING_ENCRYPTION_KEY`, kept outside `pb_data`).
  - Automatic PocketBase schema migration on sidecar startup (`bank_connections`, `bank_accounts`, and additive banking fields on `transactions`).
  - Idempotent transaction sync (`booked` operations only) with exact integer-cent amount parsing, `fast-check` property-based invariants, and automatic deduplication/reconciliation against existing CSV imports.
  - Background auto-sync scheduler running twice a day by default (`BANKING_SYNC_INTERVAL_HOURS=12`), plus manual sync per linked account.
  - Frontend **Bank Synchronization** settings panel (`BankingSettingsManager`), consent expiry warning banner (`ConsentExpiryBanner`, 14 days before DSP2 expiry), and full FR/EN translations.
  - Static legal pages (`/legal/privacy` and `/legal/terms`) required for Enable Banking production applications.
  - Diagnostic CLI (`npm run doctor`) to validate environment configuration, HTTPS URL, encryption key, RSA private key, and PocketBase connectivity.
- **Docker & CI**:
  - Updated `docker-compose.yml` to run `pillar-budget` together with `banking-sidecar` (hardened read-only container, `no-new-privileges`, disabled by default until `.env.banking` is configured).
  - Updated `.github/workflows/docker-publish.yml` to publish both `ghcr.io/flokii88/pillar-budget` and `ghcr.io/flokii88/pillar-budget-banking-sidecar` images on `main` and `v*.*.*` tags.
  - Added CI workflow (`.github/workflows/ci.yml`) running tests, linting, typecheck, and secret scanning (`gitleaks`).
- **Documentation & Security**:
  - Dedicated Enable Banking setup guide ([`docs/banking/ENABLE_BANKING.md`](docs/banking/ENABLE_BANKING.md)), architectural decisions log ([`docs/banking/DECISIONS.md`](docs/banking/DECISIONS.md)), and security policy ([`SECURITY.md`](SECURITY.md)).
  - Security headers in Nginx (HSTS, CSP, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`) and automated security test suite (T1–T13).

### Changed
- Renamed application and Docker images from **Budget Flow** (`budget-flow`) to **Pillar Budget** (`pillar-budget`) to avoid naming collisions.

### Fixed
- Automatically refresh expired PocketBase superuser tokens in `banking-sidecar` on `403` responses and before JWT `exp`.
- Accept nullable fields in Enable Banking API responses and normalize `date_from` to `YYYY-MM-DD`.
- Exclude `/api/` and `/legal/` paths from the PWA Workbox `navigateFallback` so OAuth callbacks and legal pages are served directly by Nginx.

## [1.0.0] - 2026-03-01

### Added
- Initial release of **Pillar Budget**, a self-hostable PWA built around the **55 / 25 / 20** budgeting method and powered by PocketBase.
- 7-step onboarding wizard (PocketBase connection check, income, currency, 55/25/20 ratios, savings buckets, categories/types, fixed expenses).
- Analytical dashboard with monthly KPI cards, 55/25/20 gauges, smart fixed-expense tracker, savings allocation, and 6-month cashflow chart.
- Inline transaction editor, contextual category filtering, one-click exclusion, and bank balance reconciliation.
- Universal CSV importer with duplicate detection, keyword categorization rules, and Kanban swimlanes view.
- Multi-user household support with Personal Recovery Key (zero SMTP), full JSON/CSV backup & restore, Light/Dark mode, and FR/EN localization.
- MIT License.

### Fixed
- Sidebar height not matching viewport height.
