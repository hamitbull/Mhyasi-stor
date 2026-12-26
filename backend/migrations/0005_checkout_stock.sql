-- MHYASI STORE checkout stock protection.
-- Triggers are intentionally used so order item inserts cannot oversell stock.
-- Give the built-in catalogue demo items a usable demo inventory.
UPDATE products SET stock_quantity = 25 WHERE vendor_id IS NULL AND stock_quantity = 0;

CREATE TRIGGER IF NOT EXISTS order_items_require_stock
BEFORE INSERT ON order_items
WHEN (SELECT stock_quantity FROM products WHERE id = NEW.product_id) IS NULL
  OR (SELECT stock_quantity FROM products WHERE id = NEW.product_id) < NEW.quantity
BEGIN
  SELECT RAISE(ABORT, 'INSUFFICIENT_STOCK');
END;

CREATE TRIGGER IF NOT EXISTS order_items_decrement_stock
AFTER INSERT ON order_items
BEGIN
  UPDATE products
  SET stock_quantity = stock_quantity - NEW.quantity
  WHERE id = NEW.product_id;
END;
