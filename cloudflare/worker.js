import bcrypt from 'bcryptjs';

const enc = new TextEncoder();
const dec = new TextDecoder();
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', ...headers }
});
const fail = (error, status = 400, headers = {}) => json({ ok: false, error }, status, headers);
const b64u = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
const fromB64u = (value) => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4)), c => c.charCodeAt(0));
const randomHex = (n = 16) => Array.from(crypto.getRandomValues(new Uint8Array(n)), x => x.toString(16).padStart(2, '0')).join('');
async function signToken(payload, secret) {
  const head = b64u(enc.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const body = b64u(enc.encode(JSON.stringify(payload)));
  const data = head + '.' + body;
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return data + '.' + b64u(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
}
async function verifyToken(token, secret) {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('Invalid token');
  const data = parts[0] + '.' + parts[1];
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  if (!await crypto.subtle.verify('HMAC', key, fromB64u(parts[2]), enc.encode(data))) throw new Error('Invalid token');
  const payload = JSON.parse(dec.decode(fromB64u(parts[1])));
  if (!payload.exp || payload.exp <= Math.floor(Date.now() / 1000)) throw new Error('Expired token');
  return payload;
}
const safeUser = ({ password, ...user }) => user;
function corsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '*';
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map(x => x.trim()).filter(Boolean);
  const allow = !allowed.length || allowed.includes(origin) ? origin : 'null';
  return {
    'access-control-allow-origin': allow,
    'access-control-allow-methods': 'GET,POST,PUT,DELETE,OPTIONS',
    'access-control-allow-headers': 'Content-Type,Authorization',
    'access-control-max-age': '86400',
    'vary': 'Origin'
  };
}
async function bodyJson(request) {
  try { return await request.json(); } catch { return {}; }
}
async function authenticate(request, env) {
  const header = request.headers.get('Authorization') || '';
  if (!header.startsWith('Bearer ')) throw new Response(JSON.stringify({ ok: false, error: 'Missing token' }), { status: 401, headers: { 'content-type': 'application/json' } });
  try { return await verifyToken(header.slice(7), env.JWT_SECRET); }
  catch { throw new Response(JSON.stringify({ ok: false, error: 'Session expired. Please login again.' }), { status: 401, headers: { 'content-type': 'application/json' } }); }
}
async function getUser(env, id) {
  return env.DB.prepare('SELECT * FROM users WHERE id=?').bind(id).first();
}
function isAdmin(user) { return user?.role === 'admin'; }

export default {
  async fetch(request, env) {
    const cors = corsHeaders(request, env);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (!env.DB || !env.JWT_SECRET || env.JWT_SECRET.length < 32) return json({ ok: false, error: 'Backend configuration incomplete.' }, 500, cors);
    const url = new URL(request.url);
    const path = url.pathname;
    try {
      if (request.method === 'GET' && path === '/api/health') return json({ ok: true, service: 'mhyasi-store-cloudflare' }, 200, cors);

      if (request.method === 'GET' && path.startsWith('/uploads/')) {
        const id = path.slice('/uploads/'.length);
        const file = await env.DB.prepare('SELECT content_type,data FROM logo_files WHERE id=?').bind(id).first();
        if (!file) return new Response('Not found', { status: 404, headers: cors });
        return new Response(file.data, { headers: { ...cors, 'content-type': file.content_type, 'cache-control': 'public, max-age=86400' } });
      }

      if (request.method === 'POST' && path === '/api/register') {
        const b = await bodyJson(request);
        const username = String(b.username || '').trim().toLowerCase();
        const password = String(b.password || '');
        if (!/^[a-z0-9_]{3,32}$/.test(username) || password.length < 8 || password.length > 128)
          return fail('Username must be 3–32 letters/numbers/underscore and password at least 8 characters.', 400, cors);
        const hash = bcrypt.hashSync(password, 12);
        try {
          await env.DB.prepare('INSERT INTO users (username,password,shop_name,shop_address) VALUES (?,?,?,?)')
            .bind(username, hash, String(b.shop_name || '').slice(0,120), String(b.shop_address || '').slice(0,240)).run();
        } catch { return fail('User exists or account could not be created.', 409, cors); }
        return json({ ok: true }, 200, cors);
      }

      if (request.method === 'POST' && path === '/api/login') {
        const b = await bodyJson(request);
        const user = await env.DB.prepare('SELECT * FROM users WHERE username=?').bind(String(b.username || '').trim().toLowerCase()).first();
        if (!user || !bcrypt.compareSync(String(b.password || ''), user.password)) return fail('Invalid username or password', 401, cors);
        const now = Math.floor(Date.now() / 1000);
        const token = await signToken({ id: user.id, username: user.username, role: user.role, iat: now, exp: now + 43200 }, env.JWT_SECRET);
        return json({ ok: true, token, user: safeUser(user) }, 200, cors);
      }

      const publicUser = await authenticate(request, env);
      const user = await getUser(env, publicUser.id);
      if (!user) return fail('User not found', 404, cors);

      if (request.method === 'GET' && path === '/api/me') return json({ ok: true, user: safeUser(user) }, 200, cors);
      if (request.method === 'POST' && path === '/api/profile') {
        const b = await bodyJson(request);
        await env.DB.prepare('UPDATE users SET shop_name=?,shop_address=? WHERE id=?')
          .bind(String(b.shop_name || '').slice(0,120), String(b.shop_address || '').slice(0,240), user.id).run();
        return json({ ok: true }, 200, cors);
      }
      if (request.method === 'POST' && path === '/api/profile/logo') {
        const form = await request.formData();
        const file = form.get('logo');
        if (!(file instanceof File)) return fail('Choose a logo image.', 400, cors);
        if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 2 * 1024 * 1024) return fail('Logo must be PNG, JPEG or WebP and no larger than 2MB.', 400, cors);
        const id = randomHex(16), logoPath = '/uploads/' + id;
        await env.DB.prepare('INSERT INTO logo_files (id,content_type,data,created_at) VALUES (?,?,?,?)')
          .bind(id, file.type, await file.arrayBuffer(), Date.now()).run();
        await env.DB.prepare('UPDATE users SET logo_path=? WHERE id=?').bind(logoPath, user.id).run();
        return json({ ok: true, logo_path: logoPath }, 200, cors);
      }

      if (request.method === 'POST' && path === '/api/products') {
        const b = await bodyJson(request);
        const name = String(b.name || '').trim(), price = Number(b.price), qty = Number(b.qty);
        if (!name || name.length > 120 || !Number.isFinite(price) || price < 0 || !Number.isInteger(qty) || qty < 0) return fail('Enter a valid product name, price and quantity.', 400, cors);
        await env.DB.prepare('INSERT INTO products (user_id,name,price,qty) VALUES (?,?,?,?)').bind(user.id,name,price,qty).run();
        return json({ ok: true }, 200, cors);
      }
      if (request.method === 'GET' && path === '/api/products') {
        const rows = await env.DB.prepare('SELECT * FROM products WHERE user_id=? ORDER BY id DESC').bind(user.id).all();
        return json({ ok: true, products: rows.results }, 200, cors);
      }
      const productMatch = path.match(/^\/api\/products\/(\d+)$/);
      if (productMatch && request.method === 'PUT') {
        const b = await bodyJson(request), id = Number(productMatch[1]);
        const name = String(b.name || '').trim(), price = Number(b.price), qty = Number(b.qty);
        if (!name || name.length > 120 || !Number.isFinite(price) || price < 0 || !Number.isInteger(qty) || qty < 0) return fail('Invalid product details.', 400, cors);
        const result = await env.DB.prepare('UPDATE products SET name=?,price=?,qty=? WHERE id=? AND user_id=?').bind(name,price,qty,id,user.id).run();
        return result.meta.changes ? json({ ok: true }, 200, cors) : fail('Product not found.', 404, cors);
      }
      if (productMatch && request.method === 'DELETE') {
        await env.DB.prepare('DELETE FROM products WHERE id=? AND user_id=?').bind(Number(productMatch[1]),user.id).run();
        return json({ ok: true }, 200, cors);
      }

      if (request.method === 'POST' && path === '/api/invoices') {
        if (!user.unlocked_until || user.unlocked_until < Date.now()) return fail('Account locked. Request unlock', 403, cors);
        const b = await bodyJson(request), raw = Array.isArray(b.items) ? b.items : [];
        if (!raw.length || raw.length > 100) return fail('Cart is empty or too large.', 400, cors);
        const items = [];
        for (const item of raw) {
          const id = Number(item.product_id ?? item.id), qty = Number(item.qty);
          if (!Number.isInteger(id) || id < 1 || !Number.isInteger(qty) || qty < 1) return fail('Invalid cart item.', 400, cors);
          const p = await env.DB.prepare('SELECT id,name,price FROM products WHERE id=? AND user_id=?').bind(id,user.id).first();
          if (!p) return fail('A product in the cart no longer exists.', 400, cors);
          items.push({ product_id:p.id, name:p.name, qty, price:Number(p.price) });
        }
        const total = items.reduce((sum,x)=>sum+x.qty*x.price,0);
        const invoiceId = String(b.invoice_id || ('INV-' + randomHex(5).toUpperCase())).slice(0,64);
        try {
          await env.DB.prepare('INSERT INTO invoices (user_id,invoice_id,customer,items,total,created_at) VALUES (?,?,?,?,?,?)')
            .bind(user.id,invoiceId,String(b.customer || '').slice(0,120),JSON.stringify(items),total,Math.floor(Date.now()/1000)).run();
        } catch (e) {
          if (String(e.message || e).includes('INSUFFICIENT_STOCK')) return fail('Insufficient stock. Refresh products and try again.',409,cors);
          throw e;
        }
        return json({ ok:true, invoice_id:invoiceId, total },200,cors);
      }
      if (request.method === 'GET' && path === '/api/invoices') {
        const rows = await env.DB.prepare('SELECT * FROM invoices WHERE user_id=? ORDER BY id DESC').bind(user.id).all();
        for (const row of rows.results) { try { row.items = JSON.parse(row.items || '[]'); } catch { row.items = []; } }
        return json({ ok:true, invoices:rows.results },200,cors);
      }

      if (request.method === 'POST' && path === '/api/request') {
        const b = await bodyJson(request), amount = Number(b.amount);
        if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000000) return fail('Enter a valid amount.',400,cors);
        await env.DB.prepare('INSERT INTO requests (user_id,amount,details) VALUES (?,?,?)').bind(user.id,Math.round(amount),String(b.details || '').slice(0,1000)).run();
        return json({ok:true},200,cors);
      }
      if (request.method === 'GET' && path === '/api/requests') {
        if (!isAdmin(user)) return fail('Admin only',403,cors);
        const rows = await env.DB.prepare('SELECT r.*,u.username FROM requests r JOIN users u ON r.user_id=u.id ORDER BY r.id DESC').all();
        return json({ok:true,requests:rows.results},200,cors);
      }
      if (request.method === 'GET' && path === '/api/codes') {
        if (!isAdmin(user)) return fail('Admin only',403,cors);
        const rows = await env.DB.prepare('SELECT id,code,for_username,until,used FROM unlock_codes ORDER BY id DESC').all();
        return json({ok:true,codes:rows.results},200,cors);
      }
      if (request.method === 'POST' && path === '/api/approve') {
        if (!isAdmin(user)) return fail('Admin only',403,cors);
        const b = await bodyJson(request), reqId = Number(b.requestId), duration = Number(b.duration || 30), unit = b.unit || 'days';
        const req = await env.DB.prepare('SELECT r.*,u.username FROM requests r JOIN users u ON u.id=r.user_id WHERE r.id=?').bind(reqId).first();
        if (!req) return fail('Request not found',404,cors);
        if (req.status !== 'pending') return fail('Request already processed.',409,cors);
        if (!Number.isInteger(duration) || duration < 1 || duration > 3650 || !['days','months','years'].includes(unit)) return fail('Invalid duration.',400,cors);
        const days = duration * (unit === 'years' ? 365 : unit === 'months' ? 30 : 1);
        const until = Date.now() + days * 86400000, code = 'UNLK-' + randomHex(6).toUpperCase();
        await env.DB.batch([
          env.DB.prepare('INSERT INTO unlock_codes (code,for_username,until) VALUES (?,?,?)').bind(code,req.username,until),
          env.DB.prepare("UPDATE requests SET status='approved' WHERE id=? AND status='pending'").bind(reqId)
        ]);
        return json({ok:true,code},200,cors);
      }
      if (request.method === 'POST' && path === '/api/decline') {
        if (!isAdmin(user)) return fail('Admin only',403,cors);
        const b = await bodyJson(request), id = Number(b.requestId);
        const result = await env.DB.prepare("UPDATE requests SET status='declined' WHERE id=? AND status='pending'").bind(id).run();
        return result.meta.changes ? json({ok:true},200,cors) : fail('Pending request not found.',404,cors);
      }
      if (request.method === 'POST' && path === '/api/redeem') {
        const b = await bodyJson(request), code = String(b.code || '').trim().toUpperCase();
        const record = await env.DB.prepare('SELECT * FROM unlock_codes WHERE code=?').bind(code).first();
        if (!record || record.used || record.until < Date.now() || record.for_username !== user.username) return fail('Invalid, expired, or already used code.',400,cors);
        const result = await env.DB.prepare('UPDATE unlock_codes SET used=1 WHERE id=? AND used=0').bind(record.id).run();
        if (!result.meta.changes) return fail('Code already used.',409,cors);
        await env.DB.prepare('UPDATE users SET unlocked_until=? WHERE id=?').bind(record.until,user.id).run();
        return json({ok:true,msg:'Account unlocked'},200,cors);
      }
      return fail('Not found',404,cors);
    } catch (error) {
      if (error instanceof Response) return new Response(error.body, { status:error.status, headers:{ ...cors, 'content-type':'application/json' } });
      console.error('Mhyasi Worker error:',error);
      return fail('Server error',500,cors);
    }
  }
};
