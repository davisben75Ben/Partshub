-- PartsHub Professional shop accounts and membership billing.
-- Apply only after creating the PARTSHUB_DB D1 database.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS professional_shops (
  id TEXT PRIMARY KEY,
  shop_name TEXT NOT NULL,
  legal_name TEXT,
  address_line1 TEXT NOT NULL,
  city TEXT NOT NULL,
  region TEXT NOT NULL,
  postal_code TEXT NOT NULL,
  country TEXT NOT NULL DEFAULT 'US',
  owner_email TEXT NOT NULL,
  membership_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (membership_status IN ('pending','active','trialing','past_due','canceled','incomplete')),
  membership_plan TEXT
    CHECK (membership_plan IS NULL OR membership_plan IN ('monthly','annual')),
  stripe_customer_id TEXT,
  stripe_subscription_id TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_professional_shops_owner ON professional_shops(owner_email);
CREATE INDEX IF NOT EXISTS idx_professional_shops_subscription ON professional_shops(stripe_subscription_id);

CREATE TABLE IF NOT EXISTS professional_members (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES professional_shops(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner','admin','employee')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','invited','disabled')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(shop_id,email)
);
CREATE INDEX IF NOT EXISTS idx_professional_members_email ON professional_members(email);
CREATE INDEX IF NOT EXISTS idx_professional_members_shop ON professional_members(shop_id);

CREATE TABLE IF NOT EXISTS professional_invites (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES professional_shops(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL DEFAULT 'employee' CHECK (role IN ('admin','employee')),
  expires_at TEXT NOT NULL,
  accepted_at TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_professional_invites_shop ON professional_invites(shop_id);

CREATE TABLE IF NOT EXISTS professional_webhook_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  received_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
