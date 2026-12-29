// Contrôle du dépôt : fichiers attendus présents, syntaxe des scripts, aucune donnée réelle ni secret, schéma de base valide.
//   node scripts/verifier-depot.mjs
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const R = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const ATTENDUS = ['README.md', 'wrangler.toml', 'package.json', 'migrations/0001_initial.sql', 'src/worker.js', 'src/api.js', 'src/registre.js', 'functions/api/[[route]].js',
  'public/index.html', 'public/verifier/index.html', 'public/confidentialite/index.html', 'public/404.html', 'public/_headers', 'public/assets/style.css', 'public/assets/commun.js',
  'public/assets/accueil.js', 'public/assets/verifier.js', 'public/assets/pzort.svg', 'scripts/extraire-cle.mjs', 'scripts/creer-jeton-admin.mjs', 'scripts/publier-registre.mjs',
  'docs/INSTALLATION.md', 'docs/ARCHITECTURE.md', 'docs/API.md', 'test/d1-node.mjs', 'test/api.test.mjs', 'test/serveur-local.mjs'];
const err = [], ok = [];
for (const f of ATTENDUS) (fs.existsSync(path.join(R, f)) ? ok : err).push(f);
if (err.length) err.splice(0, err.length, ...err.map(f => 'fichier manquant : ' + f));
const tous = (d, p = '') => fs.readdirSync(path.join(R, d), { withFileTypes: true }).flatMap(e => e.name === '.git' || e.name === 'node_modules' ? [] : e.isDirectory() ? tous(path.join(d, e.name), p + e.name + '/') : [path.join(d, e.name)]);
const F = tous('.');
for (const f of F.filter(f => /\.(m?js)$/.test(f))) { try { execFileSync(process.execPath, ['--check', path.join(R, f)], { stdio: 'pipe' }); } catch (e) { err.push('syntaxe : ' + f + ' - ' + String(e.stderr).split('\n')[0]); } }
/* rien de réel ou de secret dans le dépôt public */
for (const f of F) {
  if (/registre-authenticite\.json$|\.bpfbak$|\.sqlite$|\.db$|\.pdf$|\.dev\.vars$/.test(f)) err.push('fichier de données interdit dans le dépôt : ' + f);
  if (!/\.(png|ico)$/.test(f)) { const t = fs.readFileSync(path.join(R, f), 'utf8');
    if (/"d"\s*:\s*"[A-Za-z0-9_-]{40,}"/.test(t)) err.push('clé privée possible dans ' + f);
    if (/ADMIN_JETON_SHA256\s*=\s*"?[0-9a-f]{64}/.test(t)) err.push('empreinte du jeton d\'administration écrite dans ' + f);
    if (/PZORT_CLE_PUBLIQUE\s*=\s*"\{/.test(t)) err.push('clé publique de l\'entreprise écrite dans ' + f + ' (à renseigner au déploiement)');
    if (/<script(?![^>]*\bsrc=)[^>]*>\s*\S/i.test(t) && f.startsWith('public/')) err.push('script en ligne dans ' + f + ' (interdit par la politique de sécurité)'); } }
/* le schéma s'applique sur une base vierge */
try { const { DatabaseSync } = await import('node:sqlite'); const db = new DatabaseSync(':memory:'); db.exec(fs.readFileSync(path.join(R, 'migrations/0001_initial.sql'), 'utf8')); ok.push('schéma SQL appliqué sur une base vierge'); }
catch (e) { err.push('schéma SQL : ' + e.message); }
console.log(`${ok.length} contrôle(s) conforme(s), ${F.length} fichier(s) examiné(s).`);
for (const e of err) console.log('  ERREUR ' + e);
console.log(err.length ? 'RÉSULTAT : non conforme' : 'RÉSULTAT : conforme');
process.exit(err.length ? 1 : 0);
