-- MHYASI STORE payment ledger foundation.
-- Never mark an order paid from a client callback alone. Verify Paystack server-side
-- or reconcile a manual bank transfer before changing order status.

CREATE TABLE IF NOT EXISTS payment_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  method TEXT NOT NULL CHECK (method IN ('paystack','manual_bank_transfer')),
  provider_reference TEXT UNIQUE,
  amount INTEGER NOT NULL CHECK (amount > 0),
  currency TEXT NOT NULL DEFAULT 'NGN',
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','successful','failed','under_review','reversed')),
  provider_response TEXT NOT NULL DEFAULT '',
  verified_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_payment_attempts_order ON payment_attempts(order_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payment_attempts_status ON payment_attempts(status, created_at DESC);

CREATE TABLE IF NOT EXISTS manual_transfer_submissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  payment_attempt_id INTEGER NOT NULL UNIQUE REFERENCES payment_attempts(id),
  sender_name TEXT NOT NULL,
  sender_bank TEXT NOT NULL DEFAULT '',
  transfer_reference TEXT NOT NULL DEFAULT '',
  evidence_url TEXT NOT NULL DEFAULT '',
  review_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (review_status IN ('pending','approved','rejected')),
  reviewed_by TEXT NOT NULL DEFAULT '',
  reviewed_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS vendor_settlements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  vendor_id INTEGER NOT NULL REFERENCES vendors(id),
  order_id INTEGER NOT NULL REFERENCES orders(id),
  gross_amount INTEGER NOT NULL CHECK (gross_amount >= 0),
  platform_commission INTEGER NOT NULL CHECK (platform_commission >= 0),
  vendor_net_amount INTEGER NOT NULL CHECK (vendor_net_amount >= 0),
  payout_method TEXT NOT NULL DEFAULT 'manual'
    CHECK (payout_method IN ('manual','paystack_subaccount')),
  payout_reference TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','paid','failed','reversed')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  paid_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_vendor_settlements_vendor ON vendor_settlements(vendor_id, status, created_at DESC);
