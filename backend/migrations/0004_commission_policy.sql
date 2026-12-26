-- MHYASI STORE marketplace commission policy.
-- 500 basis points = 5.00%. Store the rate on each order as an immutable
-- snapshot so later admin changes do not rewrite historical transactions.

CREATE TABLE IF NOT EXISTS platform_settings (
  setting_key TEXT PRIMARY KEY,
  setting_value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT OR IGNORE INTO platform_settings (setting_key, setting_value)
VALUES ('marketplace_commission_bps', '500');

ALTER TABLE orders
  ADD COLUMN commission_rate_bps INTEGER NOT NULL DEFAULT 500
  CHECK (commission_rate_bps >= 0 AND commission_rate_bps <= 10000);

ALTER TABLE vendor_settlements
  ADD COLUMN commission_rate_bps INTEGER NOT NULL DEFAULT 500
  CHECK (commission_rate_bps >= 0 AND commission_rate_bps <= 10000);
