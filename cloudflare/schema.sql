CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',
  shop_name TEXT DEFAULT '',
  shop_address TEXT DEFAULT '',
  logo_path TEXT,
  unlocked_until INTEGER
);
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  price REAL NOT NULL DEFAULT 0,
  qty INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY(user_id) REFERENCES users(id)
);
CREATE TABLE IF NOT EXISTS invoices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  invoice_id TEXT NOT NULL,
  customer TEXT DEFAULT '',
  items TEXT NOT NULL,
  total REAL NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(user_id) REFERENCES users(id)
);
CREATE TABLE IF NOT EXISTS requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  amount INTEGER NOT NULL,
  details TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  FOREIGN KEY(user_id) REFERENCES users(id)
);
CREATE TABLE IF NOT EXISTS unlock_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  for_username TEXT NOT NULL,
  until INTEGER NOT NULL,
  used INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS logo_files (
  id TEXT PRIMARY KEY,
  content_type TEXT NOT NULL,
  data BLOB NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_products_user ON products(user_id);
CREATE INDEX IF NOT EXISTS idx_invoices_user ON invoices(user_id, id);
CREATE INDEX IF NOT EXISTS idx_requests_user ON requests(user_id, id);
CREATE TRIGGER IF NOT EXISTS invoice_stock_check
BEFORE INSERT ON invoices
BEGIN
  SELECT CASE WHEN EXISTS (
    SELECT 1
    FROM (
      SELECT CAST(json_extract(value, '$.product_id') AS INTEGER) AS product_id,
             SUM(CAST(json_extract(value, '$.qty') AS INTEGER)) AS requested
      FROM json_each(NEW.items)
      GROUP BY CAST(json_extract(value, '$.product_id') AS INTEGER)
    ) wanted
    LEFT JOIN products p ON p.id = wanted.product_id AND p.user_id = NEW.user_id
    WHERE p.id IS NULL OR p.qty < wanted.requested
  ) THEN RAISE(ABORT, 'INSUFFICIENT_STOCK') END;
END;
CREATE TRIGGER IF NOT EXISTS invoice_stock_decrement
AFTER INSERT ON invoices
BEGIN
  UPDATE products
  SET qty = qty - (
    SELECT SUM(CAST(json_extract(value, '$.qty') AS INTEGER))
    FROM json_each(NEW.items)
    WHERE CAST(json_extract(value, '$.product_id') AS INTEGER) = products.id
  )
  WHERE user_id = NEW.user_id
    AND id IN (SELECT CAST(json_extract(value, '$.product_id') AS INTEGER) FROM json_each(NEW.items));
END;
