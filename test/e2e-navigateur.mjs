// Essai d'interopérabilité dans un navigateur (Chromium, Playwright) avec un VRAI export de PZORT :
//   node test/e2e-navigateur.mjs <dossier exporté par PZORT> <références.json : [{ref, token, lvl}]> [<pdf public>]
// Le dossier exporté et les références viennent d'une base d'essai de PZORT ; ils ne sont jamais copiés dans ce dépôt.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, execFile } from 'node:child_process';
import { promisify } from 'node:util';
const run = promisify(execFile);
import { demarrer } from './serveur-local.mjs';
const { chromium } = await import(process.env.PLAYWRIGHT || '/opt/npm-tools/node_modules/playwright/index.mjs');
const [dir, refsF] = process.argv.slice(2);
const R = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const A = JSON.parse(fs.readFileSync(refsF, 'utf8'));
const bad = []; let n = 0; const ok = (c, m) => { if (!c) bad.push(m); else n++; console.log('  ' + (c ? 'OK ' : 'ÉCHEC ') + m); };
const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
const cle = execFileSync(process.execPath, [path.join(R, 'scripts/extraire-cle.mjs'), path.join(dir, 'index.html')]).toString();
const jwk = cle.trim().split('\n').pop().trim(), fp = /Empreinte de la clé : ([0-9a-f]{16})/.exec(cle)[1];
ok(!!jwk && /"kty":"EC"/.test(jwk), 'clé publique extraite de la page exportée par PZORT (empreinte ' + fp + ')');
const ADMIN = crypto.randomBytes(32).toString('base64url');
const S = await demarrer({ port: 8799, env: { PZORT_CLE_PUBLIQUE: jwk, ADMIN_JETON_SHA256: crypto.createHash('sha256').update(ADMIN).digest('hex') } });
const b = await chromium.launch(); const p = await b.newPage(); const err = []; p.on('pageerror', e => err.push(e.message)); p.on('console', m => { if (m.type() === 'error') err.push(m.text()); });
await p.goto(S.url + '/'); await p.waitForTimeout(800);
ok(/Aucun registre n'est encore publié/.test(await p.textContent('#etat')), 'accueil avant publication : aucune vérification possible annoncée');
await p.goto(S.url + `/verifier/?r=${A[0].ref}&k=${A[0].token}`); await p.waitForTimeout(1200);
ok(/VÉRIFICATION IMPOSSIBLE/.test(await p.textContent('#out')), 'avant publication : jamais « authentique », vérification impossible');
const pub = (await run(process.execPath, [path.join(R, 'scripts/publier-registre.mjs'), S.url, dir], { env: { ...process.env, PZORT_ADMIN_JETON: ADMIN } })).stdout;
ok(/Publié : registre n° 1/.test(pub), 'registre réel de PZORT publié par le script (contrôle local puis API)');
await p.goto(S.url + '/'); await p.waitForTimeout(900); ok(/Registre signé généré le/.test(await p.textContent('#etat')) && (await p.textContent('#etat')).includes(fp), 'accueil : registre en service, émetteur et clé affichés');
await p.screenshot({ path: '/tmp/portail-accueil.png', fullPage: true });
const t = async (q, re, nom) => { await p.goto(S.url + '/verifier/' + q); await p.waitForTimeout(1300); const x = (await p.textContent('#out')).replace(/\s+/g, ' '); ok(re.test(x), nom + ' → ' + x.slice(0, 70)); return x; };
const pubA = A.find(a => a.lvl === 'public'), part = A.find(a => a.lvl === 'partenaires'), int = A.find(a => a.lvl === 'interne');
const x1 = await t(`?r=${pubA.ref}&k=${pubA.token}`, /DOCUMENT AUTHENTIQUE ET EN VIGUEUR/, 'document public, QR code d\'origine');
ok(/Document d'essai 1/.test(x1) && !/Vérification par la référence seule/.test(x1), 'détails publics affichés (titre), contrôle du QR effectué');
await p.screenshot({ path: '/tmp/portail-verification.png', fullPage: true });
await t(`?r=${pubA.ref}`, /DOCUMENT AUTHENTIQUE ET EN VIGUEUR.*référence seule/, 'référence saisie sans QR code : statut confirmé, exemplaire non contrôlé signalé');
await t(`?r=${pubA.ref}&k=jeton-falsifie`, /DOCUMENT NON AUTHENTIFIÉ/, 'QR code falsifié (jeton modifié)');
const x2 = await t(`?r=${part.ref}&k=${part.token}`, /DOCUMENT AUTHENTIQUE ET EN VIGUEUR/, 'document partenaires avec le QR code');
ok(/Document d'essai 2/.test(x2), 'détails partenaires déchiffrés dans le navigateur avec le jeton du QR code');
const x3 = await t(`?r=${part.ref}`, /AUTHENTIQUE/, 'document partenaires sans le QR code'); ok(/réservés aux détenteurs du QR code/.test(x3) && !/Document d'essai 2/.test(x3), 'sans le QR code : détails partenaires non affichés');
const x4 = await t(`?r=${int.ref}&k=${int.token}`, /AUTHENTIQUE/, 'document interne'); ok(/statut seulement/.test(x4) && !/Document d'essai 3/.test(x4), 'document interne : statut seul');
await t(`?r=${A[3].ref}&k=${A[3].token}`, /DOCUMENT RÉVOQUÉ/, 'document révoqué dans PZORT');
await t(`?r=${A[4].ref}&k=${A[4].token}`, /VALIDITÉ EXPIRÉE/, 'document expiré');
await t('?r=AUTH-2026-999999', /DOCUMENT INTROUVABLE/, 'référence inconnue');
await t('?r=n-importe-quoi', /RÉFÉRENCE NON RECONNUE/, 'saisie mal formée');
await p.goto(S.url + `/?r=${pubA.ref}&k=${pubA.token}`); await p.waitForTimeout(1500); ok(p.url().includes('/verifier/') && /AUTHENTIQUE/.test(await p.textContent('#out')), 'QR code pointant vers l\'accueil : redirigé vers la vérification');
/* comparaison d'une copie PDF (calcul dans le navigateur) */
const pdf = fs.readdirSync(dir).find(f => /^document-AUTH.*\.pdf$/.test(f));
if (pdf) { await p.goto(S.url + `/verifier/?r=${pubA.ref}&k=${pubA.token}`); await p.waitForTimeout(1300);
  const buf = fs.readFileSync(path.join(dir, pdf)); await p.setInputFiles('#pdf', { name: 'copie.pdf', mimeType: 'application/pdf', buffer: buf }); await p.waitForTimeout(600); ok(/Copie identique/.test(await p.textContent('#pdfr')), 'copie PDF officielle : identique');
  const alt = Buffer.from(buf); alt[alt.length - 20] ^= 1; await p.setInputFiles('#pdf', { name: 'copie2.pdf', mimeType: 'application/pdf', buffer: alt }); await p.waitForTimeout(600); ok(/différent de la copie officielle/.test(await p.textContent('#pdfr')), 'copie PDF modifiée d\'un octet : détectée'); }
/* révocation d'urgence par l'API */
const rv = await fetch(S.url + '/api/v1/admin/restriction', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + ADMIN }, body: JSON.stringify({ ref: pubA.ref, statut: 'SUSPENDU', motif: 'Essai de suspension d\'urgence' }) });
ok(rv.ok, 'suspension d\'urgence enregistrée par l\'API'); await t(`?r=${pubA.ref}&k=${pubA.token}`, /DOCUMENT SUSPENDU/, 'document suspendu affiché immédiatement');
/* en-têtes de sécurité et absence de requêtes externes */
const h = (await fetch(S.url + '/verifier/')).headers; ok(/script-src 'self'/.test(h.get('content-security-policy') || '') && h.get('x-frame-options') === 'DENY', 'en-têtes de sécurité servis (CSP stricte, pas d\'intégration en cadre)');
const ext = []; p.on('request', q => { if (!q.url().startsWith(S.url)) ext.push(q.url()); }); await p.goto(S.url + `/verifier/?r=${pubA.ref}&k=${pubA.token}`); await p.waitForTimeout(1200); ok(!ext.length, 'aucune requête vers un autre site');
const reqs = []; p.on('request', q => reqs.push(q.url())); await p.reload(); await p.waitForTimeout(1200); ok(!reqs.some(u => u.includes(pubA.token) && u.includes('/api/')) && !reqs.some(u => u.includes('/api/') && u.includes(pubA.ref)), 'ni la référence ni le jeton ne sont envoyés à l\'API (empreintes seulement)');
ok(!err.length, 'aucune erreur JavaScript ni violation de la politique de sécurité' + (err.length ? ' : ' + err.slice(0, 3).join(' | ') : ''));
await b.close(); S.srv.close(); console.log(`\n${n} contrôle(s) réussi(s), ${bad.length} échec(s)`); process.exit(bad.length ? 1 : 0);
