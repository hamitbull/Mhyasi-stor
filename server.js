// Mhyasi Store legacy API — repaired without changing the original app's workflow.
const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const initSqlJs = require('sql.js');

const PORT = Number(process.env.PORT || 4000);
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET || JWT_SECRET.length < 32) {
  throw new Error('Set JWT_SECRET to a random secret of at least 32 characters.');
}
const DB_FILE = path.join(__dirname, 'data.sqlite');
const UPLOAD_DIR = path.join(__dirname, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => cb(null, crypto.randomBytes(16).toString('hex') + path.extname(file.originalname).toLowerCase())
});
const upload = multer({
  storage,
  limits: { fileSize: 2 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    const allowed = new Set(['image/png', 'image/jpeg', 'image/webp']);
    cb(allowed.has(file.mimetype) ? null : new Error('Only PNG, JPEG or WebP logos are allowed.'), allowed.has(file.mimetype));
  }
});

let db;
function saveDb() {
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, Buffer.from(db.export()));
  fs.renameSync(tmp, DB_FILE);
}
function all(sql, params = []) {
  const stmt = db.prepare(sql, params), rows = [];
  try { while (stmt.step()) rows.push(stmt.getAsObject()); } finally { stmt.free(); }
  return rows;
}
function get(sql, params = []) {
  const stmt = db.prepare(sql, params);
  try { return stmt.step() ? stmt.getAsObject() : null; } finally { stmt.free(); }
}
function run(sql, params = []) {
  db.run(sql, params);
  saveDb();
}
function cleanUser(user) {
  if (!user) return null;
  const { password, ...safe } = user;
  return safe;
}
function auth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) return res.status(401).json({ ok: false, error: 'Missing token' });
  try { req.user = jwt.verify(token, JWT_SECRET); return next(); }
  catch { return res.status(401).json({ ok: false, error: 'Session expired. Please login again.' }); }
}
function adminOnly(req, res, next) {
  if (req.user?.role !== 'admin') return res.status(403).json({ ok: false, error: 'Admin only' });
  next();
}
function validText(v, max = 120) { return typeof v === 'string' && v.trim().length > 0 && v.trim().length <= max; }
function positiveNumber(v) { return Number.isFinite(Number(v)) && Number(v) > 0; }

(async () => {
  const SQL = await initSqlJs();
  db = fs.existsSync(DB_FILE) ? new SQL.Database(fs.readFileSync(DB_FILE)) : new SQL.Database();
  db.run(\`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE, password TEXT,
      role TEXT DEFAULT 'user', shop_name TEXT, shop_address TEXT, logo_path TEXT, unlocked_until INTEGER
    );
    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, name TEXT, price REAL, qty INTEGER
    );
    CREATE TABLE IF NOT EXISTS invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, invoice_id TEXT, customer TEXT,
      items TEXT, total REAL, created_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, amount INTEGER, details TEXT, status TEXT DEFAULT 'pending'
    );
    CREATE TABLE IF NOT EXISTS unlock_codes (
      id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT UNIQUE, for_username TEXT, until INTEGER, used INTEGER DEFAULT 0
    );
  \`);
  saveDb();

  const app = express();
  app.disable('x-powered-by');
  app.use(cors({
    origin: (process.env.ALLOWED_ORIGINS || '').split(',').map(x => x.trim()).filter(Boolean).length
      ? (process.env.ALLOWED_ORIGINS || '').split(',').map(x => x.trim()).filter(Boolean)
      : true
  }));
  app.use(express.json({ limit: '1mb' }));
  app.use('/uploads', express.static(UPLOAD_DIR, { fallthrough: false, maxAge: '1d' }));
  app.get('/api/health', (_req, res) => res.json({ ok: true, service: 'mhyasi-store-api' }));

  app.post('/api/register', (req, res) => {
    const username = String(req.body.username || '').trim().toLowerCase();
    const password = req.body.password;
    if (!/^[a-z0-9_]{3,32}$/.test(username) || typeof password !== 'string' || password.length < 8 || password.length > 128)
      return res.status(400).json({ ok: false, error: 'Username must be 3–32 letters/numbers/underscore and password at least 8 characters.' });
    if (get('SELECT id FROM users WHERE username=?', [username]))
      return res.status(409).json({ ok: false, error: 'User exists' });
    try {
      run('INSERT INTO users (username,password,shop_name,shop_address) VALUES (?,?,?,?)',
        [username, bcrypt.hashSync(password, 12), String(req.body.shop_name || '').slice(0,120), String(req.body.shop_address || '').slice(0,240)]);
      return res.json({ ok: true });
    } catch { return res.status(500).json({ ok: false, error: 'Could not create account.' }); }
  });

  app.post('/api/login', (req, res) => {
    const username = String(req.body.username || '').trim().toLowerCase();
    const user = get('SELECT * FROM users WHERE username=?', [username]);
    if (!user || !bcrypt.compareSync(String(req.body.password || ''), user.password))
      return res.status(401).json({ ok: false, error: 'Invalid username or password' });
    const token = jwt.sign({ id: user.id, username: user.username, role: user.role }, JWT_SECRET, { expiresIn: '12h' });
    return res.json({ ok: true, token, user: cleanUser(user) });
  });

  app.get('/api/me', auth, (req, res) => {
    const user = get('SELECT * FROM users WHERE id=?', [req.user.id]);
    if (!user) return res.status(404).json({ ok: false, error: 'User not found' });
    res.json({ ok: true, user: cleanUser(user) });
  });

  app.post('/api/profile', auth, (req, res) => {
    const shop_name = String(req.body.shop_name || '').slice(0,120);
    const shop_address = String(req.body.shop_address || '').slice(0,240);
    run('UPDATE users SET shop_name=?, shop_address=? WHERE id=?', [shop_name, shop_address, req.user.id]);
    res.json({ ok: true });
  });
  app.post('/api/profile/logo', auth, upload.single('logo'), (req, res) => {
    if (!req.file) return res.status(400).json({ ok: false, error: 'Choose a logo image.' });
    const old = get('SELECT logo_path FROM users WHERE id=?', [req.user.id])?.logo_path;
    const logo_path = '/uploads/' + req.file.filename;
    run('UPDATE users SET logo_path=? WHERE id=?', [logo_path, req.user.id]);
    if (old && old.startsWith('/uploads/')) fs.promises.unlink(path.join(UPLOAD_DIR, path.basename(old))).catch(() => {});
    res.json({ ok: true, logo_path });
  });

  app.post('/api/products', auth, (req, res) => {
    const { name, price, qty } = req.body;
    if (!validText(name, 120) || !Number.isFinite(Number(price)) || Number(price) < 0 ||
        !Number.isInteger(Number(qty)) || Number(qty) < 0)
      return res.status(400).json({ ok: false, error: 'Enter a valid product name, price and quantity.' });
    run('INSERT INTO products (user_id,name,price,qty) VALUES (?,?,?,?)',
      [req.user.id, name.trim(), Number(price), Number(qty)]);
    res.json({ ok: true });
  });
  app.get('/api/products', auth, (req, res) => {
    res.json({ ok: true, products: all('SELECT * FROM products WHERE user_id=? ORDER BY id DESC', [req.user.id]) });
  });
  app.put('/api/products/:id', auth, (req, res) => {
    const id = Number(req.params.id), { name, price, qty } = req.body;
    if (!Number.isInteger(id) || !validText(name, 120) || !Number.isFinite(Number(price)) ||
        Number(price) < 0 || !Number.isInteger(Number(qty)) || Number(qty) < 0)
      return res.status(400).json({ ok: false, error: 'Invalid product details.' });
    const product = get('SELECT id FROM products WHERE id=? AND user_id=?', [id, req.user.id]);
    if (!product) return res.status(404).json({ ok: false, error: 'Product not found.' });
    run('UPDATE products SET name=?,price=?,qty=? WHERE id=? AND user_id=?',
      [name.trim(), Number(price), Number(qty), id, req.user.id]);
    res.json({ ok: true });
  });
  app.delete('/api/products/:id', auth, (req, res) => {
    run('DELETE FROM products WHERE id=? AND user_id=?', [Number(req.params.id), req.user.id]);
    res.json({ ok: true });
  });

  app.post('/api/invoices', auth, (req, res) => {
    const user = get('SELECT unlocked_until FROM users WHERE id=?', [req.user.id]);
    if (!user || !user.unlocked_until || user.unlocked_until < Date.now())
      return res.status(403).json({ ok: false, error: 'Account locked. Request unlock' });
    const rawItems = Array.isArray(req.body.items) ? req.body.items : [];
    if (!rawItems.length || rawItems.length > 100)
      return res.status(400).json({ ok: false, error: 'Cart is empty or too large.' });
    const items = [];
    for (const item of rawItems) {
      const id = Number(item.product_id ?? item.id);
      const qty = Number(item.qty);
      if (!Number.isInteger(id) || id < 1 || !Number.isInteger(qty) || qty < 1)
        return res.status(400).json({ ok: false, error: 'Invalid cart item.' });
      const product = get('SELECT id,name,price,qty FROM products WHERE id=? AND user_id=?', [id, req.user.id]);
      if (!product) return res.status(400).json({ ok: false, error: 'A product in the cart no longer exists.' });
      if (product.qty < qty) return res.status(409).json({ ok: false, error: 'Insufficient stock for ' + product.name });
      items.push({ product_id: product.id, name: product.name, qty, price: Number(product.price) });
    }
    const total = items.reduce((sum, item) => sum + item.qty * item.price, 0);
    const invoice_id = validText(req.body.invoice_id, 64) ? req.body.invoice_id.trim() : 'INV-' + crypto.randomBytes(5).toString('hex').toUpperCase();
    const now = Date.now();
    try {
      db.run('BEGIN IMMEDIATE');
      for (const item of items) db.run('UPDATE products SET qty=qty-? WHERE id=? AND user_id=?', [item.qty, item.product_id, req.user.id]);
      db.run('INSERT INTO invoices (user_id,invoice_id,customer,items,total,created_at) VALUES (?,?,?,?,?,?)',
        [req.user.id, invoice_id, String(req.body.customer || '').slice(0,120), JSON.stringify(items), total, Math.floor(now / 1000)]);
      db.run('COMMIT');
      saveDb();
    } catch (err) {
      try { db.run('ROLLBACK'); } catch {}
      console.error('Invoice transaction failed:', err);
      return res.status(500).json({ ok: false, error: 'Sale could not be saved.' });
    }
    res.json({ ok: true, invoice_id, total });
  });
  app.get('/api/invoices', auth, (req, res) => {
    const invoices = all('SELECT * FROM invoices WHERE user_id=? ORDER BY id DESC', [req.user.id]);
    for (const invoice of invoices) { try { invoice.items = JSON.parse(invoice.items || '[]'); } catch { invoice.items = []; } }
    res.json({ ok: true, invoices });
  });

  app.post('/api/request', auth, (req, res) => {
    const amount = Number(req.body.amount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000000)
      return res.status(400).json({ ok: false, error: 'Enter a valid amount.' });
    run('INSERT INTO requests (user_id,amount,details) VALUES (?,?,?)',
      [req.user.id, Math.round(amount), String(req.body.details || '').slice(0,1000)]);
    res.json({ ok: true });
  });
  app.get('/api/requests', auth, adminOnly, (req, res) => {
    res.json({ ok: true, requests: all('SELECT r.*,u.username FROM requests r JOIN users u ON r.user_id=u.id ORDER BY r.id DESC') });
  });
  app.get('/api/codes', auth, adminOnly, (req, res) => {
    res.json({ ok: true, codes: all('SELECT id,code,for_username,until,used FROM unlock_codes ORDER BY id DESC') });
  });
  app.post('/api/approve', auth, adminOnly, (req, res) => {
    const requestId = Number(req.body.requestId), duration = Number(req.body.duration || 30), unit = req.body.unit || 'days';
    const request = get('SELECT r.*,u.username FROM requests r JOIN users u ON u.id=r.user_id WHERE r.id=?', [requestId]);
    if (!request) return res.status(404).json({ ok: false, error: 'Request not found' });
    if (request.status !== 'pending') return res.status(409).json({ ok: false, error: 'Request already processed.' });
    if (!Number.isInteger(duration) || duration < 1 || duration > 3650 || !['days','months','years'].includes(unit))
      return res.status(400).json({ ok: false, error: 'Invalid duration.' });
    const multiplier = unit === 'years' ? 365 : unit === 'months' ? 30 : 1;
    const until = Date.now() + duration * multiplier * 86400000;
    const code = 'UNLK-' + crypto.randomBytes(6).toString('hex').toUpperCase();
    try {
      db.run('BEGIN IMMEDIATE');
      db.run('INSERT INTO unlock_codes (code,for_username,until) VALUES (?,?,?)', [code, request.username, until]);
      db.run("UPDATE requests SET status='approved' WHERE id=?", [requestId]);
      db.run('COMMIT'); saveDb();
    } catch (err) { try { db.run('ROLLBACK'); } catch {} throw err; }
    res.json({ ok: true, code });
  });
  app.post('/api/decline', auth, adminOnly, (req, res) => {
    const id = Number(req.body.requestId);
    const request = get('SELECT id,status FROM requests WHERE id=?', [id]);
    if (!request) return res.status(404).json({ ok: false, error: 'Request not found' });
    if (request.status !== 'pending') return res.status(409).json({ ok: false, error: 'Request already processed.' });
    run("UPDATE requests SET status='declined' WHERE id=?", [id]);
    res.json({ ok: true });
  });
  app.post('/api/redeem', auth, (req, res) => {
    const code = String(req.body.code || '').trim().toUpperCase();
    const record = get('SELECT * FROM unlock_codes WHERE code=?', [code]);
    if (!record || record.used || record.until < Date.now() || record.for_username !== req.user.username)
      return res.status(400).json({ ok: false, error: 'Invalid, expired, or already used code.' });
    try {
      db.run('BEGIN IMMEDIATE');
      db.run('UPDATE unlock_codes SET used=1 WHERE id=? AND used=0', [record.id]);
      db.run('UPDATE users SET unlocked_until=? WHERE id=?', [record.until, req.user.id]);
      db.run('COMMIT'); saveDb();
    } catch (err) { try { db.run('ROLLBACK'); } catch {} throw err; }
    res.json({ ok: true, msg: 'Account unlocked' });
  });

  app.use((err, _req, res, _next) => {
    console.error(err);
    if (err instanceof multer.MulterError) return res.status(400).json({ ok: false, error: 'Logo upload failed: ' + err.message });
    res.status(500).json({ ok: false, error: 'Server error' });
  });
  app.listen(PORT, () => console.log('Mhyasi Store API listening on ' + PORT));
})().catch(err => { console.error('Startup failed:', err); process.exit(1); });
