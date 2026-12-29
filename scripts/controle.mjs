// Contrôles communs du portail de vérification : signature du registre, données autorisées, fichiers publiés.
// Aucune dépendance : Node.js 18 ou plus récent (WebCrypto intégré).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const subtle = globalThis.crypto?.subtle ?? crypto.webcrypto.subtle;
const sha256 = b => crypto.createHash('sha256').update(b).digest('hex');
const b64 = s => Uint8Array.from(Buffer.from(s, 'base64'));

// Champs autorisés dans le registre publié (voir README, « Données publiées »).
export const CHAMPS = {
  racine: ['payload', 'sig', 'kid'],
  payload: ['issuer', 'generated', 'count', 'entries'],
  emetteur: ['name', 'address', 'ident', 'site'],
  base: ['id', 'st', 'app', 'type', 'issued', 'version', 'lvl', 'th'],
  public: ['ref', 'title', 'code', 'docCode', 'dept', 'product', 'lot', 'issued', 'effective', 'lastRev', 'validated', 'expires', 'version',
    'approver', 'approverFn', 'esig', 'suspended', 'replacedBy', 'sha', 'revoked', 'replaced', 'dl'],
};
export const STATUTS = ['VALIDE', 'EXPIRÉ', 'ARCHIVÉ', 'OBSOLÈTE', 'REMPLACÉ', 'SUSPENDU', 'RÉVOQUÉ'];
const NIVEAUX = { public: 'd', partenaires: 'e', interne: 'shah' };
// fichiers que le portail peut publier ; tout autre fichier est refusé (protection contre une fuite par erreur)
const PERMIS = f => ['index.html', 'registre-authenticite.json', '_headers'].includes(f) || /^documents\/AUTH-\d{4}-\d{6}\.pdf$/.test(f);

/* clé publique et empreinte contenues dans la page générée par le logiciel */
export function clePage(html) {
  const m = /const PUB=(\{[^;]*?\}),FP=("[0-9a-f]{16}")/.exec(html);
  if (!m) return null;
  return { pub: JSON.parse(m[1]), fp: JSON.parse(m[2]) };
}

function inconnus(obj, permis) { return Object.keys(obj || {}).filter(k => !permis.includes(k)); }

/** Contrôle complet d'un dossier prêt à publier. Retourne { erreurs, avert, info }. */
export async function controler(dir) {
  const erreurs = [], avert = [], info = [];
  const lister = (d, p = '') => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? lister(path.join(d, e.name), p + e.name + '/') : [p + e.name]);
  const fichiers = lister(dir);
  for (const f of fichiers) if (!PERMIS(f)) erreurs.push(`fichier non autorisé dans le portail : ${f}`);
  const pIndex = path.join(dir, 'index.html'), pReg = path.join(dir, 'registre-authenticite.json');
  if (!fs.existsSync(pIndex)) { erreurs.push('index.html absent'); return { erreurs, avert, info }; }
  if (!fs.existsSync(pReg)) { info.push('registre non publié : le portail affiche la page d\'attente'); if (clePage(fs.readFileSync(pIndex, 'utf8'))) erreurs.push('page de vérification présente sans registre'); return { erreurs, avert, info }; }

  const cle = clePage(fs.readFileSync(pIndex, 'utf8'));
  if (!cle) { erreurs.push('index.html n\'est pas la page de vérification générée par le logiciel (clé publique introuvable)'); return { erreurs, avert, info }; }
  let R;
  try { R = JSON.parse(fs.readFileSync(pReg, 'utf8')); } catch (e) { erreurs.push('registre illisible : ' + e.message); return { erreurs, avert, info }; }
  for (const k of inconnus(R, CHAMPS.racine)) erreurs.push(`registre : champ non autorisé « ${k} »`);
  if (R.kid !== cle.fp) erreurs.push(`la clé du registre (${R.kid}) n'est pas celle de la page (${cle.fp}) : publiez ensemble la page et le registre du même export`);
  const key = await subtle.importKey('jwk', cle.pub, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  const okSig = await subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, b64(R.sig || ''), new TextEncoder().encode(R.payload || ''));
  if (!okSig) { erreurs.push('signature du registre invalide : registre modifié ou clé différente'); return { erreurs, avert, info }; }
  info.push(`signature du registre vérifiée (ECDSA P-256, clé ${cle.fp})`);
  const P = JSON.parse(R.payload);
  for (const k of inconnus(P, CHAMPS.payload)) erreurs.push(`registre : champ non autorisé « ${k} »`);
  for (const k of inconnus(P.issuer, CHAMPS.emetteur)) erreurs.push(`émetteur : champ non autorisé « ${k} »`);
  if (!Array.isArray(P.entries) || P.entries.length !== P.count) erreurs.push('nombre d\'entrées incohérent');
  if (/"token"|PZORT-AUTH:|[?&]k=/.test(R.payload)) erreurs.push('un jeton de QR code apparaît dans le registre : publication refusée');
  const dl = new Set(), compte = { public: 0, partenaires: 0, interne: 0 };
  for (const [i, x] of (P.entries || []).entries()) {
    const où = `entrée ${i + 1}`;
    const champ = NIVEAUX[x.lvl];
    if (!champ) { erreurs.push(`${où} : niveau de diffusion inconnu « ${x.lvl} »`); continue; }
    compte[x.lvl]++;
    for (const k of inconnus(x, [...CHAMPS.base, champ])) erreurs.push(`${où} (${x.lvl}) : champ non autorisé « ${k} »`);
    if (!/^[0-9a-f]{64}$/.test(x.id || '')) erreurs.push(`${où} : identifiant non haché`);
    if (!/^[0-9a-f]{32}$/.test(x.th || '')) erreurs.push(`${où} : empreinte du jeton absente`);
    if (!STATUTS.includes(x.st)) erreurs.push(`${où} : statut inconnu « ${x.st} »`);
    if (x.lvl === 'public') {
      for (const k of inconnus(x.d, CHAMPS.public)) erreurs.push(`${où} : détail non autorisé « ${k} »`);
      if (x.d && x.d.dl) { if (x.d.dl !== `documents/${x.d.ref}.pdf`) erreurs.push(`${où} : chemin de téléchargement inattendu`); else dl.add(x.d.dl); }
    }
    if (x.lvl === 'partenaires' && !(x.e && x.e.iv && x.e.ct && Object.keys(x.e).length === 2)) erreurs.push(`${où} : détails partenaires non chiffrés`);
  }
  info.push(`${P.entries.length} document(s) : ${compte.public} public(s), ${compte.partenaires} partenaires (chiffrés), ${compte.interne} interne(s) (statut seul)`);
  const pdfs = fichiers.filter(f => f.startsWith('documents/'));
  for (const f of pdfs) if (!dl.has(f)) erreurs.push(`${f} n'est pas un document public proposé au téléchargement : retirez-le`);
  for (const f of dl) {
    const p = path.join(dir, f);
    if (!fs.existsSync(p)) { avert.push(`${f} manquant : le lien de téléchargement ne fonctionnera pas`); continue; }
    const e = P.entries.find(x => x.d && x.d.dl === f);
    if (e.d.sha && sha256(fs.readFileSync(p)) !== e.d.sha) erreurs.push(`${f} : empreinte SHA-256 différente de la copie officielle enregistrée`);
  }
  const age = Math.round((Date.now() - Date.parse(P.generated)) / 864e5);
  info.push(`registre généré le ${String(P.generated).slice(0, 10)}${age > 0 ? ` (il y a ${age} j)` : ''}`);
  if (age > 30) avert.push('registre généré il y a plus de 30 jours : les révocations récentes n\'y figurent peut-être pas');
  return { erreurs, avert, info };
}

export function rapport({ erreurs, avert, info }) {
  for (const l of info) console.log('  ' + l);
  for (const l of avert) console.log('  ATTENTION ' + l);
  for (const l of erreurs) console.log('  ERREUR ' + l);
  console.log(erreurs.length ? `\nRÉSULTAT : refusé (${erreurs.length} erreur(s))` : '\nRÉSULTAT : conforme');
  return erreurs.length ? 1 : 0;
}
