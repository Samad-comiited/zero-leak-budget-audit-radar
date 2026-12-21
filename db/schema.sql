CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS transactions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  claim_date DATE NOT NULL,
  merchant TEXT NOT NULL,
  category TEXT NOT NULL,
  reference TEXT NOT NULL,
  amount_paise BIGINT NOT NULL,
  receipt_date DATE,
  receipt_amount_paise BIGINT,
  status TEXT NOT NULL CHECK (status IN ('approved', 'disputed')),
  audit_reasons JSONB NOT NULL DEFAULT '[]',
  risk_score INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS budget_paise BIGINT NOT NULL DEFAULT 65000000;
ALTER TABLE users ADD COLUMN IF NOT EXISTS category_settings JSONB NOT NULL DEFAULT '{}';
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS note TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS transactions_user_created_idx ON transactions(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS request_limits (
  bucket text PRIMARY KEY,
  ends_at timestamptz NOT NULL,
  hits integer NOT NULL
);
CREATE INDEX IF NOT EXISTS request_limits_expiry ON request_limits (ends_at);
