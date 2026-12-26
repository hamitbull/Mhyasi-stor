-- MHYASI STORE checkout stock protection.
-- Triggers are intentionally used so order item inserts cannot oversell stock.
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
