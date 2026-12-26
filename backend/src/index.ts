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

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { headers });

    if (url.pathname === "/api/health" && request.method === "GET") {
      return json({ ok: true, service: "mhyasi-store-api", version: "2.1.0", marketplace: "multi-vendor" });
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
          WHERE p.active = 1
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

    return json({ error: "Not found" }, 404);
  },
};
