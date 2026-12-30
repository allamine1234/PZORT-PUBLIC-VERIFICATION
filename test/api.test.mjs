// Essais de l'API (node --test test/) : base SQLite réelle par l'adaptateur D1, signatures ECDSA réelles avec une clé d'essai éphémère.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import crypto from 'node:crypto';
import { handle } from '../src/api.js';
import { d1 } from './d1-node.mjs';
import { cle, jeton, registre, sha } from './fabrique.mjs';

const MIG = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../migrations');
const ADMIN = crypto.randomBytes(32).toString('base64url');
const env0 = async (K, extra = {}) => ({ DB: d1(':memory:', MIG), PZORT_CLE_PUBLIQUE: JSON.stringify(K.pub), ADMIN_JETON_SHA256: crypto.createHash('sha256').update(ADMIN).digest('hex'), ...extra });
const appel = async (env, m, p, corps, jet = ADMIN) => { const r = await handle(new Request('https://portail.test' + p, { method: m, headers: { 'Content-Type': 'application/json', ...(jet ? { Authorization: 'Bearer ' + jet } : {}) }, body: corps ? JSON.stringify(corps) : undefined }), env); return { s: r.status, j: await r.json(), h: r.headers }; };
const ver = async (env, ref, tok) => appel(env, 'GET', `/api/v1/verifier/${await sha('ref|' + ref)}${tok ? '?th=' + (await sha('tok|' + tok)).slice(0, 32) : ''}`);
const jour = n => new Date(Date.now() + n * 864e5).toISOString();

test('sans registre : aucune confirmation possible', async () => {
  const K = await cle(), env = await env0(K);
  assert.equal((await appel(env, 'GET', '/api/v1/etat')).j.registre, null);
  const v = await ver(env, 'AUTH-2026-000001', 'x');
  assert.equal(v.j.statut, 'REGISTRE_INDISPONIBLE'); assert.equal(v.j.applicable, false);
});

test('administration : désactivée sans empreinte, refusée avec un mauvais jeton', async () => {
  const K = await cle();
  assert.equal((await appel(await env0(K, { ADMIN_JETON_SHA256: '' }), 'POST', '/api/v1/admin/registre', {})).s, 503);
  assert.equal((await appel(await env0(K), 'POST', '/api/v1/admin/registre', {}, 'x'.repeat(40))).s, 401);
  assert.equal((await appel(await env0(K), 'POST', '/api/v1/admin/registre', {}, null)).s, 401);
});

test('import : signature, clé, champs, jeton en clair, doublon, retour en arrière', async () => {
  const K = await cle(), K2 = await cle(), env = await env0(K), t = jeton();
  const docs = [{ ref: 'AUTH-2026-000001', token: t, lvl: 'public' }];
  const R1 = await registre(K, docs, { generated: jour(-2) });
  let r = await appel(env, 'POST', '/api/v1/admin/registre', R1); assert.equal(r.s, 200, JSON.stringify(r.j)); assert.equal(r.j.documents, 1);
  assert.equal((await appel(env, 'POST', '/api/v1/admin/registre', R1)).s, 409, 'même registre importé deux fois');
  assert.equal((await appel(env, 'POST', '/api/v1/admin/registre', await registre(K, docs, { generated: jour(-5) }))).s, 409, 'registre plus ancien');
  const loc = new Date(Date.now() - 3 * 864e5).toISOString().replace('Z', '+01:00');
  assert.equal((await appel(env, 'POST', '/api/v1/admin/registre', await registre(K, docs, { generated: loc }))).s, 409, 'date avec fuseau horaire, plus ancienne');
  assert.equal((await appel(env, 'POST', '/api/v1/admin/registre', await registre(K, docs, { generated: jour(10) }))).s, 422, 'date dans le futur');
  r = await appel(env, 'POST', '/api/v1/admin/registre', await registre(K, docs, { generated: jour(-1), modifier: p => p.replace('"VALIDE"', '"RÉVOQUÉ"') }));
  assert.equal(r.s, 422); assert.match(r.j.detail.join(), /signature invalide/);
  r = await appel(env, 'POST', '/api/v1/admin/registre', await registre(K2, docs, { generated: jour(-1) })); assert.equal(r.s, 422); assert.match(r.j.detail.join(), /clé|signature/);
  const avecChamp = await registre(K, docs, { generated: jour(-1) }); const P = JSON.parse(avecChamp.payload); P.entries[0].patient = 'x';
  const t2 = JSON.stringify(P); const sig = Buffer.from(new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, K.priv, new TextEncoder().encode(t2)))).toString('base64');
  r = await appel(env, 'POST', '/api/v1/admin/registre', { payload: t2, sig, kid: K.fp }); assert.equal(r.s, 422); assert.match(r.j.detail.join(), /champ non autorisé « patient »/);
  r = await appel(env, 'POST', '/api/v1/admin/registre', await registre(K, [{ ...docs[0], title: 'lien ?r=AUTH-2026-000001&k=secret' }], { generated: jour(-1) })); assert.equal(r.s, 422); assert.match(r.j.detail.join(), /jeton/);
  const j = await appel(env, 'GET', '/api/v1/admin/journal'); assert.equal(j.j.journal.length, 1, 'seul l\'import accepté est journalisé');
});

test('vérification : authentique, référence seule, jeton faux, introuvable, mal formé', async () => {
  const K = await cle(), env = await env0(K), t = jeton();
  await appel(env, 'POST', '/api/v1/admin/registre', await registre(K, [{ ref: 'AUTH-2026-000001', token: t, lvl: 'public', title: 'Procédure de nettoyage' }]));
  let v = await ver(env, 'AUTH-2026-000001', t); assert.equal(v.j.statut, 'VALIDE'); assert.equal(v.j.applicable, true); assert.equal(v.j.controle, 'qr'); assert.equal(v.j.details.title, 'Procédure de nettoyage'); assert.equal(v.j.emetteur.nom, 'Entreprise d\'essai (fictive)');
  assert.equal(v.h.get('cache-control'), 'no-store');
  v = await ver(env, 'AUTH-2026-000001'); assert.equal(v.j.statut, 'VALIDE'); assert.equal(v.j.controle, 'reference');
  v = await ver(env, 'AUTH-2026-000001', 'jeton-faux'); assert.equal(v.j.statut, 'NON_AUTHENTIFIE'); assert.equal(v.j.details, undefined); assert.equal(v.j.document, undefined);
  v = await ver(env, 'AUTH-2026-999999', t); assert.equal(v.j.statut, 'INTROUVABLE');
  assert.equal((await appel(env, 'GET', '/api/v1/verifier/abc')).s, 400);
  assert.equal((await appel(env, 'GET', '/api/v1/verifier/' + 'a'.repeat(64) + '?th=zz')).s, 400);
});

test('statuts : expiré, révoqué, partenaires chiffré, interne sans détail', async () => {
  const K = await cle(), env = await env0(K), T = [jeton(), jeton(), jeton(), jeton()];
  await appel(env, 'POST', '/api/v1/admin/registre', await registre(K, [
    { ref: 'AUTH-2026-000010', token: T[0], lvl: 'public', expires: '2026-01-31' }, { ref: 'AUTH-2026-000011', token: T[1], lvl: 'public', st: 'RÉVOQUÉ' },
    { ref: 'AUTH-2026-000012', token: T[2], lvl: 'partenaires' }, { ref: 'AUTH-2026-000013', token: T[3], lvl: 'interne' }]));
  assert.equal((await ver(env, 'AUTH-2026-000010', T[0])).j.statut, 'EXPIRÉ');
  const rv = await ver(env, 'AUTH-2026-000011', T[1]); assert.equal(rv.j.statut, 'RÉVOQUÉ'); assert.equal(rv.j.applicable, false);
  const p1 = await ver(env, 'AUTH-2026-000012', T[2]); assert.ok(p1.j.chiffre && p1.j.chiffre.ct); assert.equal(p1.j.details, null);
  const p2 = await ver(env, 'AUTH-2026-000012'); assert.equal(p2.j.chiffre, null, 'sans le jeton, rien n\'est transmis');
  const i = await ver(env, 'AUTH-2026-000013', T[3]); assert.equal(i.j.statut, 'VALIDE'); assert.equal(i.j.details, null); assert.equal(i.j.chiffre, null);
});

test('restriction d\'urgence : restreint seulement, levée tracée', async () => {
  const K = await cle(), env = await env0(K), t = jeton();
  await appel(env, 'POST', '/api/v1/admin/registre', await registre(K, [{ ref: 'AUTH-2026-000020', token: t, lvl: 'public' }]));
  assert.equal((await appel(env, 'POST', '/api/v1/admin/restriction', { ref: 'AUTH-2026-000020', statut: 'VALIDE', motif: 'essai de validation' })).s, 400);
  assert.equal((await appel(env, 'POST', '/api/v1/admin/restriction', { ref: 'AUTH-2026-000020', statut: 'RÉVOQUÉ', motif: '' })).s, 400);
  assert.equal((await appel(env, 'POST', '/api/v1/admin/restriction', { ref: 'AUTH-2026-999999', statut: 'RÉVOQUÉ', motif: 'document inconnu' })).s, 404);
  const r = await appel(env, 'POST', '/api/v1/admin/restriction', { ref: 'auth-2026-000020', statut: 'RÉVOQUÉ', motif: 'Document diffusé par erreur' }); assert.equal(r.s, 200);
  let v = await ver(env, 'AUTH-2026-000020', t); assert.equal(v.j.statut, 'RÉVOQUÉ'); assert.ok(v.j.restriction); assert.equal(v.j.restriction.motif, undefined, 'le motif reste interne');
  await appel(env, 'POST', '/api/v1/admin/registre', await registre(K, [{ ref: 'AUTH-2026-000020', token: t, lvl: 'public' }], { generated: jour(1) }));
  assert.equal((await ver(env, 'AUTH-2026-000020', t)).j.statut, 'RÉVOQUÉ', 'la restriction survit à un nouvel import');
  assert.equal((await appel(env, 'POST', '/api/v1/admin/restriction/levee', { restriction: r.j.restriction, motif: 'Erreur de saisie corrigée' })).s, 200);
  v = await ver(env, 'AUTH-2026-000020', t); assert.equal(v.j.statut, 'VALIDE');
  const J = (await appel(env, 'GET', '/api/v1/admin/journal')).j.journal.map(x => x.action); assert.deepEqual(J.slice(0, 3), ['Levée de restriction', 'Import du registre', 'Restriction RÉVOQUÉ']);
});

test('document retiré du registre, ancienneté, registre signé public, statistiques anonymes', async () => {
  const K = await cle(), env = await env0(K, { ANCIENNETE_MAX_JOURS: '30' }), t = jeton();
  await appel(env, 'POST', '/api/v1/admin/registre', await registre(K, [{ ref: 'AUTH-2026-000030', token: t, lvl: 'public' }, { ref: 'AUTH-2026-000031', token: t, lvl: 'public' }], { generated: jour(-60) }));
  let v = await ver(env, 'AUTH-2026-000031', t); assert.equal(v.j.registre.ancien, true);
  await appel(env, 'POST', '/api/v1/admin/registre', await registre(K, [{ ref: 'AUTH-2026-000030', token: t, lvl: 'public' }], { generated: jour(0) }));
  assert.equal((await ver(env, 'AUTH-2026-000031', t)).j.statut, 'INTROUVABLE', 'absent du dernier registre');
  const g = await appel(env, 'GET', '/api/v1/registre'); const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, await crypto.subtle.importKey('jwk', K.pub, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']), Buffer.from(g.j.sig, 'base64'), new TextEncoder().encode(g.j.payload));
  assert.ok(ok, 'le registre servi est vérifiable indépendamment');
  const S = env.DB._db.prepare('SELECT * FROM statistiques').all(); assert.ok(S.length >= 2); assert.deepEqual(Object.keys(S[0]).sort(), ['jour', 'nombre', 'resultat']);
  assert.equal((await appel(env, 'DELETE', '/api/v1/admin/journal')).s, 405);
});
