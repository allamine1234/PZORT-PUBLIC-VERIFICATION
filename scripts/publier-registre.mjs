// Publie sur le portail le registre signé exporté par PZORT, après un contrôle local identique à celui du portail.
//   PZORT_ADMIN_JETON=<jeton> node scripts/publier-registre.mjs <adresse du portail> <dossier exporté par PZORT>
// Exemple : PZORT_ADMIN_JETON=… node scripts/publier-registre.mjs https://verification.exemple.fr ./Publication-verification
// Le jeton est lu dans une variable d'environnement : il n'est jamais écrit sur le disque ni dans le dépôt.
import fs from 'node:fs';
import path from 'node:path';
import { controler, lireCle } from '../src/registre.js';
const [base, dir] = process.argv.slice(2);
const jeton = process.env.PZORT_ADMIN_JETON || '';
if (!base || !dir) { console.error('Usage : PZORT_ADMIN_JETON=<jeton> node scripts/publier-registre.mjs <adresse du portail> <dossier exporté>'); process.exit(2); }
if (!/^https:\/\//.test(base) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?/.test(base)) { console.error('Adresse du portail : https:// obligatoire.'); process.exit(2); }
const reg = JSON.parse(fs.readFileSync(path.join(dir, 'registre-authenticite.json'), 'utf8'));
const m = /const PUB=(\{[^;]*?\}),FP=/.exec(fs.readFileSync(path.join(dir, 'index.html'), 'utf8'));
if (!m) { console.error('index.html de l\'export introuvable ou incomplet.'); process.exit(1); }
const C = await controler(reg, lireCle(m[1]));
if (!C.ok) { console.error('Registre refusé avant envoi :\n - ' + C.erreurs.join('\n - ')); process.exit(1); }
console.log(`Contrôle local : signature valide, ${C.payload.entries.length} document(s), généré le ${C.payload.generated}.`);
if (!jeton) { console.error('Variable PZORT_ADMIN_JETON absente : rien n\'a été envoyé.'); process.exit(2); }
const r = await fetch(base.replace(/\/$/, '') + '/api/v1/admin/registre', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + jeton }, body: JSON.stringify(reg) });
const t = await r.json().catch(() => ({}));
if (!r.ok) { console.error(`Refusé par le portail (HTTP ${r.status}) : ${t.erreur || ''}${t.detail ? '\n - ' + [].concat(t.detail).join('\n - ') : ''}`); process.exit(1); }
console.log(`Publié : registre n° ${t.registre}, ${t.documents} document(s), clé ${t.cle}.`);
