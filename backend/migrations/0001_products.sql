CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price INTEGER NOT NULL CHECK (price >= 0),
  category TEXT NOT NULL DEFAULT 'General',
  emoji TEXT NOT NULL DEFAULT '🛍️',
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_products_active_created ON products(active, created_at DESC);

INSERT INTO products (name, description, price, category, emoji) VALUES
('Wireless Headphones', 'Demo catalogue item', 18500, 'Electronics', '🎧'),
('Classic Wrist Watch', 'Demo catalogue item', 12500, 'Fashion', '⌚'),
('Everyday Backpack', 'Demo catalogue item', 9800, 'Accessories', '🎒'),
('Smart Phone', 'Demo catalogue item', 145000, 'Electronics', '📱');
