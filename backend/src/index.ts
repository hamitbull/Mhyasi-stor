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

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { headers });
    if (url.pathname === "/api/health") return json({ ok: true, service: "mhyasi-store-api", version: "2.0.0" });
    if (url.pathname === "/api/products" && request.method === "GET") {
      try {
        const { results } = await env.DB.prepare(
          "SELECT id, name, description, price, category, emoji FROM products WHERE active = 1 ORDER BY created_at DESC LIMIT 100"
        ).all();
        return json(results);
      } catch {
        return json({ error: "Product catalogue is not ready. Apply the D1 migration first." }, 503);
      }
    }
    return json({ error: "Not found" }, 404);
  },
};
