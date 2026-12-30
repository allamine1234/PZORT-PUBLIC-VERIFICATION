// API du portail de vérification PZORT (Cloudflare Workers ou Pages Functions, base Cloudflare D1).
//
// Public (aucune authentification) :
//   GET  /api/v1/etat                         état du registre en service (date, clé, nombre de documents) et émetteur
//   GET  /api/v1/verifier/<id>?th=<empreinte> statut d'un document ; id = SHA-256("ref|"+référence), th = 32 premiers
//                                             caractères de SHA-256("tok|"+jeton du QR code). Le navigateur du visiteur calcule
//                                             ces empreintes : ni la référence ni le jeton ne sont transmis au serveur.
//   GET  /api/v1/registre                     dernier registre signé, pour une vérification indépendante de la signature
// Administration (en-tête « Authorization: Bearer <jeton d'administration> ») :
//   POST /api/v1/admin/registre               import d'un registre signé exporté par PZORT
//   POST /api/v1/admin/restriction            révocation ou suspension d'urgence {ref|id, statut, motif}
//   POST /api/v1/admin/restriction/levee      levée d'une restriction {restriction, motif}
//   GET  /api/v1/admin/journal                journal des opérations d'administration
//
// Variables (Cloudflare) : PZORT_CLE_PUBLIQUE (JWK publique de l'émetteur, non secrète), ADMIN_JETON_SHA256 (secret : SHA-256
// hexadécimal du jeton d'administration), ANCIENNETE_MAX_JOURS (facultatif, 30 par défaut).
import { controler, lireCle, empreinte, sha256, CHAMPS } from './registre.js';

const ENTETES = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
};
const json = (corps, statut = 200) => new Response(JSON.stringify(corps), { status: statut, headers: ENTETES });
const erreur = (statut, message, detail) => json({ erreur: message, ...(detail ? { detail } : {}) }, statut);
const maintenant = () => new Date().toISOString();
const aujourdhui = () => new Date().toISOString().slice(0, 10);
const TAILLE_MAX = 8 * 1024 * 1024;

async function egal(a, b) { // comparaison à durée constante de deux empreintes
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0;
}
async function admin(request, env) {
  const attendu = String(env.ADMIN_JETON_SHA256 || '').trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(attendu)) return erreur(503, 'administration désactivée : ADMIN_JETON_SHA256 non configuré');
  const m = /^Bearer\s+(\S{32,})$/.exec(request.headers.get('Authorization') || '');
  if (!m || !(await egal(await sha256(m[1]), attendu))) return erreur(401, 'jeton d\'administration invalide');
  return null;
}
async function corpsJson(request) {
  const n = +(request.headers.get('Content-Length') || 0);
  if (n > TAILLE_MAX) throw Object.assign(new Error('contenu trop volumineux'), { statut: 413 });
  const t = await request.text();
  if (t.length > TAILLE_MAX) throw Object.assign(new Error('contenu trop volumineux'), { statut: 413 });
  try { return JSON.parse(t); } catch { throw Object.assign(new Error('JSON invalide'), { statut: 400 }); }
}
const journal = (db, action, detail) => db.prepare('INSERT INTO journal (le, action, detail) VALUES (?, ?, ?)').bind(maintenant(), action, detail || null);

async function dernier(db) { return db.prepare('SELECT id, genere, cle, documents, importe, payload FROM registres ORDER BY id DESC LIMIT 1').first(); }
function emetteurDe(reg) { try { const P = JSON.parse(reg.payload); const I = P.issuer || {}; return { nom: I.name || '', adresse: I.address || '', identification: I.ident || '', site: I.site || '' }; } catch { return null; } }
function anciennete(reg, env) { const j = Math.floor((Date.now() - Date.parse(reg.genere)) / 864e5); const max = +(env.ANCIENNETE_MAX_JOURS || 30); return { jours: j, ancien: j > max, max }; }

/* ---------------------------------------------------------------- import d'un registre signé */
async function importer(request, env) {
  const refus = await admin(request, env); if (refus) return refus;
  let cle; try { cle = lireCle(env.PZORT_CLE_PUBLIQUE); } catch (e) { return erreur(503, 'portail non configuré : ' + e.message); }
  const reg = await corpsJson(request);
  const C = await controler(reg, cle);
  if (!C.ok) return erreur(422, 'registre refusé', C.erreurs);
  const db = env.DB, P = C.payload, emp = await sha256(reg.payload);
  if (await db.prepare('SELECT id FROM registres WHERE empreinte = ?').bind(emp).first()) return erreur(409, 'ce registre a déjà été importé');
  if (isNaN(Date.parse(P.generated)) || Date.parse(P.generated) > Date.now() + 864e5) return erreur(422, 'date de génération du registre invalide ou située dans le futur');
  const prec = await dernier(db);
  if (prec && !(Date.parse(P.generated) > Date.parse(prec.genere))) return erreur(409, `registre généré le ${P.generated}, pas plus récent que celui en service (${prec.genere}) : refusé pour empêcher un retour à un état antérieur`);
  const ins = await db.prepare('INSERT INTO registres (genere, cle, empreinte, documents, importe, payload, sig) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(P.generated, C.kid, emp, P.entries.length, maintenant(), reg.payload, reg.sig).run();
  const rid = ins.meta.last_row_id;
  const up = db.prepare(`INSERT INTO documents (id, statut, type, version, emission, niveau, th, details, chiffre, expire, registre_id, retire)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
    ON CONFLICT(id) DO UPDATE SET statut=excluded.statut, type=excluded.type, version=excluded.version, emission=excluded.emission, niveau=excluded.niveau,
      th=excluded.th, details=excluded.details, chiffre=excluded.chiffre, expire=excluded.expire, registre_id=excluded.registre_id, retire=0`);
  const st = [db.prepare('UPDATE documents SET retire = 1')];
  for (const x of P.entries) {
    const d = x.lvl === 'public' && x.d ? Object.fromEntries(Object.entries(x.d).filter(([k]) => CHAMPS.public.includes(k))) : null;
    st.push(up.bind(x.id, x.st, x.type || null, x.version || null, x.issued || null, x.lvl, x.th, d ? JSON.stringify(d) : null,
      x.lvl === 'partenaires' ? JSON.stringify(x.e) : null, d && /^\d{4}-\d{2}-\d{2}$/.test(d.expires || '') ? d.expires : null, rid));
  }
  st.push(journal(db, 'Import du registre', `registre n° ${rid} généré le ${P.generated}, clé ${C.kid}, ${P.entries.length} document(s)`));
  try { await db.batch(st); }
  catch (e) { await db.prepare('DELETE FROM registres WHERE id = ?').bind(rid).run(); return erreur(500, 'import interrompu, aucune donnée modifiée', e.message); }
  return json({ importe: true, registre: rid, genere: P.generated, cle: C.kid, documents: P.entries.length });
}

/* ---------------------------------------------------------------- vérification publique */
async function verifier(id, url, env) {
  const th = url.searchParams.get('th') || '';
  if (!/^[0-9a-f]{64}$/.test(id) || (th && !/^[0-9a-f]{32}$/.test(th))) return erreur(400, 'identifiant de vérification mal formé');
  const db = env.DB;
  const reg = await dernier(db);
  if (!reg) return json({ statut: 'REGISTRE_INDISPONIBLE', applicable: false });
  const age = anciennete(reg, env), info = { genere: reg.genere, cle: reg.cle, anciennete_jours: age.jours, ancien: age.ancien };
  const doc = await db.prepare('SELECT * FROM documents WHERE id = ?').bind(id).first();
  let res;
  if (!doc || doc.retire) res = { statut: 'INTROUVABLE', applicable: false, registre: info, emetteur: emetteurDe(reg) };
  else if (th && !(await egal(th, doc.th))) res = { statut: 'NON_AUTHENTIFIE', applicable: false, registre: info, emetteur: emetteurDe(reg) };
  else {
    const r = await db.prepare('SELECT statut, pose_le FROM restrictions WHERE document_id = ? AND leve_le IS NULL ORDER BY id DESC LIMIT 1').bind(id).first();
    let statut = r ? r.statut : doc.statut;
    if (statut === 'VALIDE' && doc.expire && doc.expire < aujourdhui()) statut = 'EXPIRÉ';
    res = {
      statut, applicable: statut === 'VALIDE', controle: th ? 'qr' : 'reference',
      document: { type: doc.type, version: doc.version, emission: doc.emission, niveau: doc.niveau },
      details: doc.niveau === 'public' && doc.details ? JSON.parse(doc.details) : null,
      chiffre: doc.niveau === 'partenaires' && th && doc.chiffre ? JSON.parse(doc.chiffre) : null,
      restriction: r ? { statut: r.statut, le: r.pose_le.slice(0, 10), par: 'émetteur, sur le portail' } : null,
      registre: info, emetteur: emetteurDe(reg),
    };
  }
  try { await db.prepare('INSERT INTO statistiques (jour, resultat, nombre) VALUES (?, ?, 1) ON CONFLICT(jour, resultat) DO UPDATE SET nombre = nombre + 1').bind(aujourdhui(), res.statut).run(); } catch { /* sans effet sur la réponse */ }
  return json(res);
}

/* ---------------------------------------------------------------- restrictions d'urgence */
async function restreindre(request, env) {
  const refus = await admin(request, env); if (refus) return refus;
  const b = await corpsJson(request);
  const id = b.id || (b.ref ? await sha256('ref|' + String(b.ref).trim().toUpperCase()) : '');
  if (!/^[0-9a-f]{64}$/.test(id)) return erreur(400, 'document à restreindre : référence ou identifiant requis');
  if (!['RÉVOQUÉ', 'SUSPENDU'].includes(b.statut)) return erreur(400, 'statut : RÉVOQUÉ ou SUSPENDU (une restriction ne peut jamais rendre un document valide)');
  if (!b.motif || String(b.motif).trim().length < 5) return erreur(400, 'motif obligatoire');
  const doc = await env.DB.prepare('SELECT id FROM documents WHERE id = ? AND retire = 0').bind(id).first();
  if (!doc) return erreur(404, 'document introuvable dans le registre en service');
  const r = await env.DB.prepare('INSERT INTO restrictions (document_id, statut, motif, pose_le) VALUES (?, ?, ?, ?)').bind(id, b.statut, String(b.motif).slice(0, 500), maintenant()).run();
  await journal(env.DB, 'Restriction ' + b.statut, `restriction n° ${r.meta.last_row_id}, document ${id.slice(0, 12)}…, motif : ${String(b.motif).slice(0, 500)}`).run();
  return json({ restriction: r.meta.last_row_id, statut: b.statut, rappel: 'À reporter aussi dans PZORT, puis à republier : le registre signé reste la référence.' });
}
async function lever(request, env) {
  const refus = await admin(request, env); if (refus) return refus;
  const b = await corpsJson(request);
  if (!b.motif || String(b.motif).trim().length < 5) return erreur(400, 'motif obligatoire');
  const r = await env.DB.prepare('SELECT id FROM restrictions WHERE id = ? AND leve_le IS NULL').bind(+b.restriction || 0).first();
  if (!r) return erreur(404, 'restriction active introuvable');
  await env.DB.batch([env.DB.prepare('UPDATE restrictions SET leve_le = ?, motif_levee = ? WHERE id = ?').bind(maintenant(), String(b.motif).slice(0, 500), r.id),
    journal(env.DB, 'Levée de restriction', `restriction n° ${r.id}, motif : ${String(b.motif).slice(0, 500)}`)]);
  return json({ levee: r.id });
}

/* ---------------------------------------------------------------- aiguillage */
export async function handle(request, env) {
  const url = new URL(request.url), p = url.pathname.replace(/\/+$/, ''), m = request.method;
  if (!env || !env.DB) return erreur(503, 'base de données non reliée (liaison D1 « DB » absente)');
  try {
    if (m === 'GET' && p === '/api/v1/etat') {
      const reg = await dernier(env.DB);
      if (!reg) return json({ registre: null, configure: !!env.PZORT_CLE_PUBLIQUE });
      let cle = null; try { cle = await empreinte(lireCle(env.PZORT_CLE_PUBLIQUE)); } catch {}
      return json({ registre: { genere: reg.genere, cle: reg.cle, documents: reg.documents, importe: reg.importe, ...anciennete(reg, env) }, cle_configuree: cle, emetteur: emetteurDe(reg) });
    }
    let x;
    if (m === 'GET' && (x = /^\/api\/v1\/verifier\/([0-9a-zA-Z]+)$/.exec(p))) return await verifier(x[1].toLowerCase(), url, env);
    if (m === 'GET' && p === '/api/v1/registre') {
      const r = await env.DB.prepare('SELECT payload, sig, cle, genere FROM registres ORDER BY id DESC LIMIT 1').first();
      return r ? json({ payload: r.payload, sig: r.sig, kid: r.cle, genere: r.genere }) : erreur(404, 'aucun registre publié');
    }
    if (m === 'POST' && p === '/api/v1/admin/registre') return await importer(request, env);
    if (m === 'POST' && p === '/api/v1/admin/restriction') return await restreindre(request, env);
    if (m === 'POST' && p === '/api/v1/admin/restriction/levee') return await lever(request, env);
    if (m === 'GET' && p === '/api/v1/admin/journal') {
      const refus = await admin(request, env); if (refus) return refus;
      const r = await env.DB.prepare('SELECT le, action, detail FROM journal ORDER BY id DESC LIMIT 500').all();
      return json({ journal: r.results });
    }
    if (p.startsWith('/api/')) return erreur(m === 'GET' || m === 'POST' ? 404 : 405, 'ressource inconnue');
    return null;
  } catch (e) { return erreur(e.statut || 500, e.statut ? e.message : 'erreur interne'); }
}
