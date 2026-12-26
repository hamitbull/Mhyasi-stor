// Export the repository's SQLite snapshot into D1-compatible INSERT statements.
// Use only after replacing data.sqlite with a fresh, verified backup of the live database.
const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');

function sqlValue(value) {
  if (value === null || value === undefined) return 'NULL';
  if (value instanceof Uint8Array) return "X'" + Buffer.from(value).toString('hex') + "'";
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'NULL';
  if (typeof value === 'boolean') return value ? '1' : '0';
  return "'" + String(value).replace(/'/g, "''") + "'";
}

(async () => {
  const input = process.argv[2] || path.join(__dirname, '..', 'data.sqlite');
  const output = process.argv[3] || path.join(__dirname, '..', 'cloudflare', 'import-existing-data.sql');
  if (!fs.existsSync(input)) throw new Error('SQLite backup not found: ' + input);
  const SQL = await initSqlJs();
  const db = new SQL.Database(fs.readFileSync(input));
  const tables = ['users', 'products', 'invoices', 'requests', 'unlock_codes'];
  const statements = [
    '-- Generated from: ' + path.basename(input),
    '-- Review this export and take a second backup before importing into D1.',
    'PRAGMA foreign_keys=OFF;',
    'BEGIN TRANSACTION;'
  ];
  for (const table of tables) {
    const exists = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?");
    exists.bind([table]);
    const hasTable = exists.step();
    exists.free();
    if (!hasTable) continue;
    const stmt = db.prepare('SELECT * FROM "' + table + '"');
    while (stmt.step()) {
      const row = stmt.getAsObject();
      const columns = Object.keys(row);
      statements.push('INSERT OR REPLACE INTO "' + table + '" (' +
        columns.map(c => '"' + c.replace(/"/g, '""') + '"').join(',') + ') VALUES (' +
        columns.map(c => sqlValue(row[c])).join(',') + ');');
    }
    stmt.free();
  }
  statements.push('COMMIT;');
  fs.writeFileSync(output, statements.join('\n') + '\n');
  console.log('Export created at ' + output);
  console.log('Import with: npx wrangler d1 execute mhyasi-store-legacy --remote --file=' + output);
})().catch(err => { console.error(err); process.exit(1); });
