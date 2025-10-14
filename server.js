// server.js — Mhyasi Store (sql.js version) — works in Termux & Render
const express = require('express');
const bodyParser = require('body-parser');
const fs = require('fs');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const path = require('path');
const initSqlJs = require('sql.js');

const PORT = process.env.PORT || 4000;
const JWT_SECRET = process.env.JWT_SECRET || 'mhyasi_secret_key';
const DB_FILE = path.join(__dirname, 'data.sqlite');
const UPLOAD_DIR = path.join(__dirname, 'uploads');
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR);

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => cb(null, Date.now() + path.extname(file.originalname))
});
const upload = multer({ storage });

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
    const pass = bcrypt.hashSync('admin123', 10);
    db.run(`INSERT INTO users (username,password,role) VALUES (?,?,?)`, ['admin', pass, 'admin']);
    saveDb();
    console.log("✅ Database created with default admin: admin / admin123");
  }

  const app = express();
  app.use(cors());
  app.use(bodyParser.json());
  app.use('/uploads', express.static(UPLOAD_DIR));

  // Register
  app.post('/api/register', (req, res) => {
    const { username, password, shop_name, shop_address } = req.body;
    if (!username || !password) return res.json({ error: 'Missing fields' });
    const exists = get(`SELECT * FROM users WHERE username=?`, [username]);
    if (exists) return res.json({ error: 'User exists' });
    const hash = bcrypt.hashSync(password, 10);
    run(`INSERT INTO users (username,password,shop_name,shop_address) VALUES (?,?,?,?)`,
      [username, hash, shop_name || '', shop_address || '']);
    res.json({ ok: true });
  });

  // Login
  app.post('/api/login', (req, res) => {
    const { username, password } = req.body;
    const user = get(`SELECT * FROM users WHERE username=?`, [username]);
    if (!user) return res.json({ error: 'Invalid user' });
    if (!bcrypt.compareSync(password, user.password)) return res.json({ error: 'Wrong password' });
    const token = jwt.sign({ id: user.id, username: user.username, role: user.role }, JWT_SECRET, { expiresIn: '30d' });
    res.json({ ok: true, token, user });
  });

  // Upload logo
  app.post('/api/profile/logo', auth, upload.single('logo'), (req, res) => {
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
    const { name, price, qty } = req.body;
    run(`INSERT INTO products (user_id,name,price,qty) VALUES (?,?,?,?)`, [req.user.id, name, price, qty]);
    res.json({ ok: true });
  });

  app.get('/api/products', auth, (req, res) => {
    res.json({ ok: true, products: all(`SELECT * FROM products WHERE user_id=?`, [req.user.id]) });
  });

  app.delete('/api/products/:id', auth, (req, res) => {
    run(`DELETE FROM products WHERE id=? AND user_id=?`, [req.params.id, req.user.id]);
    res.json({ ok: true });
  });

  // Sales / Invoices
  app.post('/api/invoices', auth, (req, res) => {
    const { invoice_id, customer, items, total } = req.body;
    const user = get(`SELECT * FROM users WHERE id=?`, [req.user.id]);
    const now = Date.now();
    if (!user.unlocked_until || user.unlocked_until < now)
      return res.status(403).json({ error: 'Account locked. Request unlock' });
    run(`INSERT INTO invoices (user_id,invoice_id,customer,items,total,created_at) VALUES (?,?,?,?,?,?)`,
      [req.user.id, invoice_id, customer, JSON.stringify(items), total, Math.floor(now / 1000)]);
    res.json({ ok: true });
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
    const code = "UNLK-" + Math.random().toString(36).substr(2, 8).toUpperCase();
    run(`INSERT INTO unlock_codes (code,for_username,until) VALUES (?,?,?)`, [code, r.username, until * 1000]);
    run(`UPDATE requests SET status='approved' WHERE id=?`, [requestId]);
    res.json({ ok: true, code });
  });

  app.post('/api/redeem', auth, (req, res) => {
    const { code } = req.body;
    const c = get(`SELECT * FROM unlock_codes WHERE code=?`, [code]);
    if (!c) return res.json({ error: 'Invalid code' });
    if (c.used) return res.json({ error: 'Code already used' });
    run(`UPDATE unlock_codes SET used=1 WHERE id=?`, [c.id]);
    run(`UPDATE users SET unlocked_until=? WHERE username=?`, [c.until, c.for_username]);
    res.json({ ok: true, msg: 'Account unlocked' });
  });

  app.listen(PORT, () => console.log(`✅ Mhyasi Store running on port ${PORT}`));
})();

