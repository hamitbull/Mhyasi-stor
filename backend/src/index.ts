export interface Env { DB: D1Database }

const headers = {
  "content-type": "application/json; charset=utf-8",
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET,POST,OPTIONS",
  "access-control-allow-headers": "content-type,authorization",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers });
}

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const value: unknown = await request.json();
    return value && typeof value === "object" && !Array.isArray(value)
      ? value as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

function clean(value: unknown, max = 160): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

type CartLine = { product_id: number; quantity: number };
type CheckoutProduct = {
  id: number; name: string; price: number; stock_quantity: number;
  vendor_id: number | null; shop_name: string | null;
};

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { headers });

    if (url.pathname === "/api/health" && request.method === "GET") {
      return json({ ok: true, service: "mhyasi-store-api", version: "2.2.0", marketplace: "multi-vendor" });
    }

    if (url.pathname === "/api/products" && request.method === "GET") {
      try {
        const category = clean(url.searchParams.get("category"), 80);
        const search = clean(url.searchParams.get("q"), 100);
        const rows = await env.DB.prepare(`
          SELECT p.id, p.name, p.description, p.price, p.category, p.emoji,
                 p.image_url, p.stock_quantity, v.id AS vendor_id, v.shop_name
          FROM products p
          LEFT JOIN vendors v ON v.id = p.vendor_id
          WHERE p.active = 1 AND p.stock_quantity > 0
            AND (p.vendor_id IS NULL OR (p.approved = 1 AND v.status = 'approved'))
            AND (? = '' OR p.category = ?)
            AND (? = '' OR p.name LIKE '%' || ? || '%' OR p.description LIKE '%' || ? || '%')
          ORDER BY p.created_at DESC LIMIT 100
        `).bind(category, category, search, search, search).all();
        return json(rows.results);
      } catch {
        return json({ error: "Catalogue database is not ready. Apply all D1 migrations." }, 503);
      }
    }

    if (url.pathname === "/api/vendors/apply" && request.method === "POST") {
      const body = await readJson(request);
      if (!body) return json({ error: "A valid JSON body is required." }, 400);
      const shopName = clean(body.shop_name, 100);
      const ownerName = clean(body.owner_name, 100);
      const phone = clean(body.phone, 30);
      const email = clean(body.email, 120);
      const location = clean(body.location, 120);
      const description = clean(body.description, 500);
      if (shopName.length < 2 || ownerName.length < 2 || phone.length < 7 || location.length < 2) {
        return json({ error: "Shop name, owner name, valid phone number and location are required." }, 400);
      }
      try {
        const result = await env.DB.prepare(
          "INSERT INTO vendors (shop_name, owner_name, phone, email, location, description) VALUES (?, ?, ?, ?, ?, ?)"
        ).bind(shopName, ownerName, phone, email, location, description).run();
        return json({ ok: true, vendor_id: result.meta.last_row_id, status: "pending", message: "Application received. Admin approval is required before selling." }, 201);
      } catch {
        return json({ error: "Could not submit vendor application." }, 500);
      }
    }

    if (url.pathname === "/api/orders" && request.method === "POST") {
      const body = await readJson(request);
      if (!body) return json({ error: "A valid JSON body is required." }, 400);
      const customerName = clean(body.customer_name, 100);
      const phone = clean(body.phone, 30);
      const address = clean(body.delivery_address, 300);
      const email = clean(body.email, 120);
      const rawItems = Array.isArray(body.items) ? body.items : [];
      if (customerName.length < 2 || phone.length < 7 || address.length < 8 || rawItems.length < 1 || rawItems.length > 30) {
        return json({ error: "Enter your name, valid phone, delivery address and 1–30 cart items." }, 400);
      }

      const quantities = new Map<number, number>();
      for (const raw of rawItems) {
        if (!raw || typeof raw !== "object") return json({ error: "Invalid cart item." }, 400);
        const item = raw as Record<string, unknown>;
        const productId = Number(item.product_id);
        const quantity = Number(item.quantity);
        if (!Number.isSafeInteger(productId) || productId < 1 || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 20) {
          return json({ error: "Each item must have a valid product and quantity from 1 to 20." }, 400);
        }
        quantities.set(productId, (quantities.get(productId) ?? 0) + quantity);
      }
      if ([...quantities.values()].some(q => q > 20)) return json({ error: "Maximum quantity per product is 20." }, 400);

      const products: CheckoutProduct[] = [];
      for (const [id, quantity] of quantities) {
        const product = await env.DB.prepare(`
          SELECT p.id, p.name, p.price, p.stock_quantity, p.vendor_id, v.shop_name
          FROM products p LEFT JOIN vendors v ON v.id = p.vendor_id
          WHERE p.id = ? AND p.active = 1
            AND (p.vendor_id IS NULL OR (p.approved = 1 AND v.status = 'approved'))
        `).bind(id).first<CheckoutProduct>();
        if (!product) return json({ error: "One or more products are no longer available." }, 409);
        if (product.stock_quantity < quantity) return json({ error: product.name + " does not have enough stock." }, 409);
        products.push(product);
      }

      const total = products.reduce((sum, p) => sum + p.price * (quantities.get(p.id) ?? 0), 0);
      if (!Number.isSafeInteger(total) || total <= 0) return json({ error: "Invalid order total." }, 400);
      const orderNumber = "MHY-" + crypto.randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase();
      const commissionRate = await env.DB.prepare(
        "SELECT setting_value FROM platform_settings WHERE setting_key = 'marketplace_commission_bps'"
      ).first<{ setting_value: string }>();
      const rateBps = Math.max(0, Math.min(10000, Number(commissionRate?.setting_value ?? 500) || 0));

      const reserved: Array<{ id: number; quantity: number }> = [];
      try {
        for (const p of products) {
          const quantity = quantities.get(p.id)!;
          const result = await env.DB.prepare(`
            UPDATE products SET stock_quantity = stock_quantity - ?
            WHERE id = ? AND active = 1 AND stock_quantity >= ?
          `).bind(quantity, p.id, quantity).run();
          if (result.meta.changes !== 1) throw new Error("STOCK_CHANGED");
          reserved.push({ id: p.id, quantity });
        }

        await env.DB.prepare(`
          INSERT INTO orders (order_number, customer_name, phone, delivery_address, total_amount, commission_rate_bps)
          VALUES (?, ?, ?, ?, ?, ?)
        `).bind(orderNumber, customerName, phone, address, total, rateBps).run();
        const order = await env.DB.prepare("SELECT id FROM orders WHERE order_number = ?")
          .bind(orderNumber).first<{ id: number }>();
        if (!order) throw new Error("ORDER_CREATE_FAILED");

        const statements = products.map(p => env.DB.prepare(`
          INSERT INTO order_items (order_id, product_id, vendor_id, product_name, quantity, unit_price)
          VALUES (?, ?, ?, ?, ?, ?)
        `).bind(order.id, p.id, p.vendor_id, p.name, quantities.get(p.id)!, p.price));

        const vendorTotals = new Map<number, number>();
        for (const p of products) {
          if (p.vendor_id !== null) {
            const gross = p.price * quantities.get(p.id)!;
            vendorTotals.set(p.vendor_id, (vendorTotals.get(p.vendor_id) ?? 0) + gross);
          }
        }
        for (const [vendorId, gross] of vendorTotals) {
          const commission = Math.floor(gross * rateBps / 10000);
          statements.push(env.DB.prepare(`
            INSERT INTO vendor_settlements
              (vendor_id, order_id, gross_amount, platform_commission, vendor_net_amount, commission_rate_bps)
            VALUES (?, ?, ?, ?, ?, ?)
          `).bind(vendorId, order.id, gross, commission, gross - commission, rateBps));
        }
        await env.DB.batch(statements);
        await env.DB.prepare(`
          INSERT INTO customers (full_name, phone, email)
          VALUES (?, ?, ?)
          ON CONFLICT(phone) DO UPDATE SET full_name = excluded.full_name, email = excluded.email
        `).bind(customerName, phone, email).run();

        return json({
          ok: true, order_id: order.id, order_number: orderNumber,
          total_amount: total, currency: "NGN", payment_status: "unpaid",
          order_status: "pending",
          message: "Order created. Payment is not collected yet; choose a payment method when checkout payments are enabled."
        }, 201);
      } catch (error) {
        for (const item of reserved) {
          await env.DB.prepare("UPDATE products SET stock_quantity = stock_quantity + ? WHERE id = ?")
            .bind(item.quantity, item.id).run();
        }
        await env.DB.prepare("DELETE FROM orders WHERE order_number = ?").bind(orderNumber).run();
        const reason = error instanceof Error ? error.message : "";
        if (reason === "STOCK_CHANGED" || reason.includes("INSUFFICIENT_STOCK")) {
          return json({ error: "Stock changed while checking out. Refresh your cart and try again." }, 409);
        }
        return json({ error: "Could not create the order. Please try again." }, 500);
      }
    }

    return json({ error: "Not found" }, 404);
  },
};
