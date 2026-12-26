// server.js — Mhyasi Store (sql.js version) — works in Termux & Render
const express = require('express');
const bodyParser = require('body-parser');
const fs = require('fs');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const path = require('path');
const crypto = require('crypto');
const initSqlJs = require('sql.js');

const PORT = process.env.PORT || 4000;
const JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');
if (!process.env.JWT_SECRET) console.warn('WARNING: JWT_SECRET is temporary for this process. Set a persistent secret in production.');
const DB_FILE = path.join(__dirname, 'data.sqlite');
const UPLOAD_DIR = path.join(__dirname, 'uploads');
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR);

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => cb(null, Date.now() + path.extname(file.originalname))
});
const upload = multer({
  storage,
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.mimetype)) {
      return cb(new Error('Only PNG, JPEG and WebP logos are allowed.'));
    }
    cb(null, true);
  }
});

let db, SQL;

// Helper functions
function saveDb() {
  const data = db.export();
  fs.writeFileSync(DB_FILE, Buffer.from(data));
}
function run(sql, params = []) {
  db.run(sql, params);
  saveDb();
}
function all(sql, params = []) {
  const stmt = db.prepare(sql, params);
  const rows = [];
  while (stmt.step()) rows.push(stmt.getAsObject());
  stmt.free();
  return rows;
}
function get(sql, params = []) {
  const stmt = db.prepare(sql, params);
  const row = stmt.step() ? stmt.getAsObject() : null;
  stmt.free();
  return row;
}
function auth(req, res, next) {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Missing token' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'Invalid token' });
  }
}

(async () => {
  SQL = await initSqlJs();
  if (fs.existsSync(DB_FILE)) {
    const file = fs.readFileSync(DB_FILE);
    db = new SQL.Database(file);
  } else {
    db = new SQL.Database();
    db.run(`
      CREATE TABLE users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT UNIQUE,
        password TEXT,
        role TEXT DEFAULT 'user',
        shop_name TEXT,
        shop_address TEXT,
        logo_path TEXT,
        unlocked_until INTEGER
      );
      CREATE TABLE products (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER,
        name TEXT,
        price REAL,
        qty INTEGER
      );
      CREATE TABLE invoices (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER,
        invoice_id TEXT,
        customer TEXT,
        items TEXT,
        total REAL,
        created_at INTEGER
      );
      CREATE TABLE requests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER,
        amount INTEGER,
        details TEXT,
        status TEXT DEFAULT 'pending'
      );
      CREATE TABLE unlock_codes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT UNIQUE,
        for_username TEXT,
        until INTEGER,
        used INTEGER DEFAULT 0
      );
    `);
    const adminUsername = process.env.ADMIN_USERNAME;
    const adminPassword = process.env.ADMIN_PASSWORD;
    if (!adminUsername || !adminPassword || adminPassword.length < 12) {
      throw new Error('For a new database, set ADMIN_USERNAME and ADMIN_PASSWORD (at least 12 characters) before starting.');
    }
    const pass = bcrypt.hashSync(adminPassword, 12);
    db.run(`INSERT INTO users (username,password,role) VALUES (?,?,?)`, [adminUsername, pass, 'admin']);
    saveDb();
    console.log('Database created with the configured administrator account.');
  }

  const app = express();
  app.use(cors());
  app.use(bodyParser.json());
  app.use('/uploads', express.static(UPLOAD_DIR));

  // Register
  app.post('/api/register', (req, res) => {
    const { username, password, shop_name, shop_address } = req.body;
    const cleanUsername = String(username || '').trim().toLowerCase();
    if (!/^[a-z0-9_]{3,30}$/.test(cleanUsername) || typeof password !== 'string' || password.length < 10 || password.length > 128) {
      return res.status(400).json({ error: 'Username must be 3–30 letters/numbers/underscores and password must be 10–128 characters.' });
    }
    const exists = get(`SELECT id FROM users WHERE username=?`, [cleanUsername]);
    if (exists) return res.status(409).json({ error: 'User exists' });
    const hash = bcrypt.hashSync(password, 10);
    run(`INSERT INTO users (username,password,shop_name,shop_address) VALUES (?,?,?,?)`,
      [cleanUsername, hash, String(shop_name || '').slice(0, 100), String(shop_address || '').slice(0, 200)]);
    res.status(201).json({ ok: true });
  });

  // Login
  app.post('/api/login', (req, res) => {
    const { username, password } = req.body;
    const user = get(`SELECT * FROM users WHERE username=?`, [username]);
    if (!user || typeof password !== 'string' || !bcrypt.compareSync(password, user.password)) {
      return res.status(401).json({ error: 'Invalid username or password' });
    }
    const token = jwt.sign({ id: user.id, username: user.username, role: user.role }, JWT_SECRET, { expiresIn: '12h' });
    const safeUser = { id: user.id, username: user.username, role: user.role, shop_name: user.shop_name, shop_address: user.shop_address, logo_path: user.logo_path, unlocked_until: user.unlocked_until };
    res.json({ ok: true, token, user: safeUser });
  });

  // Current account profile (the original web client calls this after profile edits).
  app.get('/api/me', auth, (req, res) => {
    const user = get('SELECT id,username,role,shop_name,shop_address,logo_path,unlocked_until FROM users WHERE id=?', [req.user.id]);
    if (!user) return res.status(404).json({ error: 'Account not found' });
    res.json({ ok: true, user });
  });

  // Upload logo
  app.post('/api/profile/logo', auth, upload.single('logo'), (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'Choose a PNG, JPEG or WebP logo (maximum 2 MB).' });
    const logo_path = `/uploads/${req.file.filename}`;
    run(`UPDATE users SET logo_path=? WHERE id=?`, [logo_path, req.user.id]);
    res.json({ ok: true, logo_path });
  });

  // Update shop info
  app.post('/api/profile', auth, (req, res) => {
    const { shop_name, shop_address } = req.body;
    run(`UPDATE users SET shop_name=?, shop_address=? WHERE id=?`, [shop_name, shop_address, req.user.id]);
    res.json({ ok: true });
  });

  // CRUD Products
  app.post('/api/products', auth, (req, res) => {
    const { name, price, qty } = req.body || {};
    const cleanName = String(name || '').trim();
    const cleanPrice = Number(price);
    const cleanQty = Number(qty);
    if (!cleanName || cleanName.length > 120 || !Number.isFinite(cleanPrice) || cleanPrice < 0 ||
        cleanPrice > 1000000000 || !Number.isSafeInteger(cleanQty) || cleanQty < 0 || cleanQty > 1000000) {
      return res.status(400).json({ error: 'Enter a valid product name, price and stock quantity.' });
    }
    run(`INSERT INTO products (user_id,name,price,qty) VALUES (?,?,?,?)`, [req.user.id, cleanName, cleanPrice, cleanQty]);
    res.status(201).json({ ok: true });
  });

  app.get('/api/products', auth, (req, res) => {
    res.json({ ok: true, products: all(`SELECT id,name,price,qty FROM products WHERE user_id=? ORDER BY id DESC`, [req.user.id]) });
  });

  app.put('/api/products/:id', auth, (req, res) => {
    const { name, price, qty } = req.body || {};
    const productId = Number(req.params.id);
    const cleanName = String(name || '').trim();
    const cleanPrice = Number(price);
    const cleanQty = Number(qty);
    if (!Number.isSafeInteger(productId) || productId < 1 || !cleanName || cleanName.length > 120 ||
        !Number.isFinite(cleanPrice) || cleanPrice < 0 || cleanPrice > 1000000000 ||
        !Number.isSafeInteger(cleanQty) || cleanQty < 0 || cleanQty > 1000000) {
      return res.status(400).json({ error: 'Enter a valid product name, price and stock quantity.' });
    }
    const result = db.exec('UPDATE products SET name=?,price=?,qty=? WHERE id=? AND user_id=?', [cleanName, cleanPrice, cleanQty, productId, req.user.id]);
    saveDb();
    const updated = get('SELECT changes() AS count');
    if (!updated || updated.count === 0) return res.status(404).json({ error: 'Product not found.' });
    res.json({ ok: true });
  });

  app.delete('/api/products/:id', auth, (req, res) => {
    run(`DELETE FROM products WHERE id=? AND user_id=?`, [req.params.id, req.user.id]);
    res.json({ ok: true });
  });

  // Sales / Invoices
  app.post('/api/invoices', auth, (req, res) => {
    const { invoice_id, customer, items } = req.body || {};
    const user = get('SELECT unlocked_until FROM users WHERE id=?', [req.user.id]);
    const now = Date.now();
    if (!user || !user.unlocked_until || user.unlocked_until < now) {
      return res.status(403).json({ error: 'Account locked. Request unlock' });
    }
    const cleanInvoiceId = String(invoice_id || '').trim().slice(0, 60);
    if (!cleanInvoiceId || !Array.isArray(items) || items.length < 1 || items.length > 50) {
      return res.status(400).json({ error: 'Invoice ID and 1–50 valid items are required.' });
    }

    const quantities = new Map();
    for (const item of items) {
      const productId = Number(item && item.product_id);
      const qty = Number(item && item.qty);
      if (!Number.isSafeInteger(productId) || productId < 1 || !Number.isSafeInteger(qty) || qty < 1 || qty > 1000) {
        return res.status(400).json({ error: 'Each invoice item needs a valid product and quantity.' });
      }
      quantities.set(productId, (quantities.get(productId) || 0) + qty);
    }

    const verifiedItems = [];
    for (const [productId, qty] of quantities) {
      const product = get('SELECT id,name,price,qty FROM products WHERE id=? AND user_id=?', [productId, req.user.id]);
      if (!product) return res.status(404).json({ error: 'A product in this sale was not found.' });
      if (product.qty < qty) return res.status(409).json({ error: product.name + ' does not have enough stock.' });
      verifiedItems.push({ product_id: product.id, name: product.name, qty, price: Number(product.price) });
    }
    const total = verifiedItems.reduce((sum, item) => sum + item.qty * item.price, 0);
    if (!Number.isFinite(total) || total < 0) return res.status(400).json({ error: 'Invalid invoice total.' });

    try {
      db.run('BEGIN IMMEDIATE');
      for (const item of verifiedItems) {
        db.run('UPDATE products SET qty=qty-? WHERE id=? AND user_id=? AND qty>=?', [item.qty, item.product_id, req.user.id, item.qty]);
        if (db.getRowsModified() !== 1) throw new Error('STOCK_CHANGED');
      }
      db.run('INSERT INTO invoices (user_id,invoice_id,customer,items,total,created_at) VALUES (?,?,?,?,?,?)',
        [req.user.id, cleanInvoiceId, String(customer || '').slice(0, 120), JSON.stringify(verifiedItems), total, Math.floor(now / 1000)]);
      db.run('COMMIT');
      saveDb();
      res.status(201).json({ ok: true, total });
    } catch (error) {
      try { db.run('ROLLBACK'); } catch (_) {}
      if (error && error.message === 'STOCK_CHANGED') return res.status(409).json({ error: 'Stock changed. Refresh products and try again.' });
      res.status(500).json({ error: 'Could not complete sale.' });
    }
  });

  app.get('/api/invoices', auth, (req, res) => {
    const rows = all(`SELECT * FROM invoices WHERE user_id=? ORDER BY id DESC`, [req.user.id]);
    rows.forEach(r => r.items = JSON.parse(r.items || '[]'));
    res.json({ ok: true, invoices: rows });
  });

  // Unlock request
  app.post('/api/request', auth, (req, res) => {
    const { amount, details } = req.body;
    run(`INSERT INTO requests (user_id,amount,details) VALUES (?,?,?)`, [req.user.id, amount, details]);
    res.json({ ok: true });
  });

  // Admin routes
  app.get('/api/requests', auth, (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin only' });
    const rows = all(`SELECT r.*, u.username FROM requests r JOIN users u ON r.user_id=u.id`);
    res.json({ ok: true, requests: rows });
  });

  app.post('/api/approve', auth, (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin only' });
    const { requestId, duration, unit } = req.body;
    const r = get(`SELECT r.*, u.username FROM requests r JOIN users u ON u.id=r.user_id WHERE r.id=?`, [requestId]);
    if (!r) return res.json({ error: 'Request not found' });
    const now = Math.floor(Date.now() / 1000);
    let until = now + (duration || 30) * 86400;
    if (unit === 'months') until = now + (duration || 1) * 30 * 86400;
    if (unit === 'years') until = now + (duration || 1) * 365 * 86400;
    const code = 'UNLK-' + crypto.randomBytes(5).toString('hex').toUpperCase();
    run(`INSERT INTO unlock_codes (code,for_username,until) VALUES (?,?,?)`, [code, r.username, until * 1000]);
    run(`UPDATE requests SET status='approved' WHERE id=?`, [requestId]);
    res.json({ ok: true, code });
  });

  app.get('/api/codes', auth, (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin only' });
    res.json({ ok: true, codes: all('SELECT id,code,for_username,until,used FROM unlock_codes ORDER BY id DESC LIMIT 200') });
  });

  app.post('/api/decline', auth, (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin only' });
    const requestId = Number(req.body?.requestId);
    if (!Number.isSafeInteger(requestId) || requestId < 1) return res.status(400).json({ error: 'Invalid request ID' });
    const row = get('SELECT id FROM requests WHERE id=?', [requestId]);
    if (!row) return res.status(404).json({ error: 'Request not found' });
    run(`UPDATE requests SET status='declined' WHERE id=?`, [requestId]);
    res.json({ ok: true });
  });

  app.post('/api/redeem', auth, (req, res) => {
    const code = String(req.body?.code || '').trim().toUpperCase();
    const c = get('SELECT * FROM unlock_codes WHERE code=?', [code]);
    if (!c || c.for_username !== req.user.username) return res.status(400).json({ error: 'Invalid code for this account' });
    if (c.used) return res.status(409).json({ error: 'Code already used' });
    if (!Number.isFinite(Number(c.until)) || Number(c.until) <= Date.now()) return res.status(400).json({ error: 'This code has expired' });
    run('UPDATE unlock_codes SET used=1 WHERE id=? AND used=0', [c.id]);
    run('UPDATE users SET unlocked_until=? WHERE id=?', [c.until, req.user.id]);
    res.json({ ok: true, msg: 'Account unlocked' });
  });

  app.listen(PORT, () => console.log(`✅ Mhyasi Store running on port ${PORT}`));
})();

