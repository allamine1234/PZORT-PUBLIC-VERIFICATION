// Serveur local : pages du dossier public/ (avec les en-têtes de public/_headers) et API, comme le Worker en production.
//   node test/serveur-local.mjs [port]      variables : PZORT_CLE_PUBLIQUE, ADMIN_JETON_SHA256, BASE (fichier SQLite, défaut : mémoire)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { handle } from '../src/api.js';
import { d1 } from './d1-node.mjs';
const R = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };
function entetes() { const h = {}; let cur = null; for (const l of fs.readFileSync(path.join(R, 'public/_headers'), 'utf8').split('\n')) { if (/^\S/.test(l)) cur = l.trim(); else if (cur === '/*' && l.includes(':')) { const i = l.indexOf(':'); h[l.slice(0, i).trim()] = l.slice(i + 1).trim(); } } return h; }
export function demarrer({ port = 8787, env = {} } = {}) {
  const E = { DB: env.DB || d1(process.env.BASE || ':memory:', path.join(R, 'migrations')), PZORT_CLE_PUBLIQUE: env.PZORT_CLE_PUBLIQUE ?? process.env.PZORT_CLE_PUBLIQUE ?? '', ADMIN_JETON_SHA256: env.ADMIN_JETON_SHA256 ?? process.env.ADMIN_JETON_SHA256 ?? '', ANCIENNETE_MAX_JOURS: env.ANCIENNETE_MAX_JOURS ?? '30' };
  const H = entetes();
  const srv = http.createServer(async (req, res) => {
    const url = 'http://localhost:' + port + req.url;
    if (req.url.startsWith('/api/')) {
      const ch = []; for await (const c of req) ch.push(c);
      const r = await handle(new Request(url, { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(ch) }), E);
      res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer())); return;
    }
    let p = decodeURIComponent(new URL(url).pathname); if (p.endsWith('/')) p += 'index.html';
    let f = path.join(R, 'public', path.normalize(p)); if (!f.startsWith(path.join(R, 'public'))) f = '';
    if (!f || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { if (f && fs.existsSync(path.join(f, 'index.html'))) { res.writeHead(308, { Location: p + '/' }); res.end(); return; } res.writeHead(404, { ...H, 'Content-Type': TYPES['.html'] }); res.end(fs.readFileSync(path.join(R, 'public/404.html'))); return; }
    res.writeHead(200, { ...H, 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); res.end(fs.readFileSync(f));
  });
  return new Promise(ok => srv.listen(port, () => ok({ srv, env: E, url: 'http://localhost:' + port })));
}
if (import.meta.url === 'file://' + process.argv[1]) { const s = await demarrer({ port: +(process.argv[2] || 8787) }); console.log('Portail local : ' + s.url + ' (Ctrl+C pour arrêter)'); }
