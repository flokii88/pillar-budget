export interface SqlMigration {
  version: number
  name: string
  sql: string
}

export const migration001InitialSchema: SqlMigration = {
  version: 1,
  name: '001_initial_schema',
  sql: `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  recovery_key_hash TEXT NOT NULL DEFAULT '',
  must_change_password INTEGER NOT NULL DEFAULT 0,
  created TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions (user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions (expires_at);

CREATE TABLE IF NOT EXISTS bank_connections (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('enablebanking')),
  institution_id TEXT NOT NULL,
  institution_name TEXT NOT NULL,
  session_ref TEXT NOT NULL UNIQUE,
  secret_enc TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'expiring', 'expired', 'error', 'revoked')),
  consent_expires_at TEXT,
  last_sync_at TEXT,
  last_error TEXT NOT NULL DEFAULT '',
  created TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS bank_accounts (
  id TEXT PRIMARY KEY,
  connection TEXT NOT NULL REFERENCES bank_connections(id) ON DELETE CASCADE,
  identification_hash TEXT NOT NULL,
  account_uid TEXT NOT NULL,
  iban_masked TEXT NOT NULL DEFAULT '',
  label TEXT NOT NULL,
  currency TEXT NOT NULL,
  sync_enabled INTEGER NOT NULL DEFAULT 1,
  import_from TEXT,
  balance REAL,
  balance_at TEXT,
  created TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_bank_accounts_conn_idhash
  ON bank_accounts (connection, identification_hash);

CREATE TABLE IF NOT EXISTS transactions (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  mois TEXT NOT NULL,
  libelle_simplifie TEXT NOT NULL DEFAULT '',
  libelle_operation TEXT NOT NULL DEFAULT '',
  categorie TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL DEFAULT '',
  debit REAL NOT NULL DEFAULT 0,
  credit REAL NOT NULL DEFAULT 0,
  ignore_dashboard INTEGER NOT NULL DEFAULT 0,
  fixed_expense_id TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT '' CHECK (source IN ('', 'csv', 'manual', 'bank')),
  external_id TEXT NOT NULL DEFAULT '',
  bank_account TEXT NOT NULL DEFAULT '',
  booking_date TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT '' CHECK (status IN ('', 'booked', 'pending')),
  raw_hash TEXT NOT NULL DEFAULT '',
  dedup_state TEXT NOT NULL DEFAULT '' CHECK (dedup_state IN ('', 'none', 'suggested', 'merged')),
  created TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_tx_mois ON transactions (mois);
CREATE INDEX IF NOT EXISTS idx_tx_date ON transactions (date);
CREATE UNIQUE INDEX IF NOT EXISTS idx_tx_bank_account_external_id
  ON transactions (bank_account, external_id) WHERE external_id != '';

CREATE TABLE IF NOT EXISTS fixed_expenses (
  id TEXT PRIMARY KEY,
  libelle TEXT NOT NULL,
  pattern TEXT NOT NULL DEFAULT '',
  categorie TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL DEFAULT '',
  montant REAL NOT NULL,
  actif INTEGER NOT NULL DEFAULT 1,
  ordre INTEGER NOT NULL DEFAULT 0,
  created TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS budget_rules (
  id TEXT PRIMARY KEY,
  revenus_theoriques REAL NOT NULL DEFAULT 0,
  taux_essentielle REAL NOT NULL DEFAULT 50,
  taux_loisirs REAL NOT NULL DEFAULT 30,
  taux_epargne REAL NOT NULL DEFAULT 20,
  ventilation_epargne TEXT NOT NULL DEFAULT '[]',
  fixed_match_tolerance REAL NOT NULL DEFAULT 5,
  devise TEXT NOT NULL DEFAULT 'EUR',
  created TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  nom TEXT NOT NULL UNIQUE,
  types TEXT NOT NULL DEFAULT '[]',
  couleur TEXT NOT NULL DEFAULT '',
  created TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS budget_types (
  id TEXT PRIMARY KEY,
  nom TEXT NOT NULL UNIQUE,
  couleur TEXT NOT NULL DEFAULT '',
  isSystem INTEGER NOT NULL DEFAULT 0,
  created TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS categorization_rules (
  id TEXT PRIMARY KEY,
  pattern TEXT NOT NULL UNIQUE,
  categorie TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT '',
  created TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
`,
}
