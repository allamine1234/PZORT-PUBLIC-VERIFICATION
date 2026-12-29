// Adaptateur d'essai : interface de Cloudflare D1 (prepare / bind / first / all / run / batch) sur SQLite (node:sqlite).
// Sert aux essais et au serveur local ; en production, Cloudflare fournit la vraie liaison D1.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
export function d1(fichier = ':memory:', migrations) {
  const db = new DatabaseSync(fichier);
  if (migrations) for (const f of fs.readdirSync(migrations).filter(f => f.endsWith('.sql')).sort()) db.exec(fs.readFileSync(migrations + '/' + f, 'utf8'));
  const stmt = (sql, args = []) => ({
    sql, args,
    bind: (...a) => stmt(sql, a),
    async first() { return db.prepare(sql).get(...args) ?? null; },
    async all() { return { results: db.prepare(sql).all(...args), success: true }; },
    async run() { const r = db.prepare(sql).run(...args); return { success: true, meta: { last_row_id: Number(r.lastInsertRowid), changes: r.changes } }; },
  });
  return {
    prepare: sql => stmt(sql),
    async batch(L) { db.exec('BEGIN'); try { const out = []; for (const s of L) out.push(await s.run()); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; } },
    _db: db,
  };
}
