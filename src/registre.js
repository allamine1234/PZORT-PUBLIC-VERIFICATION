// Registre d'authenticité exporté par PZORT : contrôle de la signature et des données publiables.
// Format produit par PZORT (DocAuth.bundle) : { payload: "<JSON>", sig: "<base64 ECDSA P-256 SHA-256, format brut r||s>", kid: "<16 hex>" }
// payload = { issuer:{name,address,ident,site}, generated:"<ISO 8601>", count, entries:[…] }
// Ce module ne dépend que des API Web (crypto.subtle, TextEncoder) : il fonctionne dans Cloudflare Workers et dans Node.js 18+.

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

const enc = new TextEncoder();
export const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
export const sha256 = async s => hex(await crypto.subtle.digest('SHA-256', typeof s === 'string' ? enc.encode(s) : s));
const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

/** Empreinte de la clé publique, calculée comme dans PZORT : SHA-256(JSON {x,y}) tronquée à 16 caractères. */
export async function empreinte(jwk) { return (await sha256(JSON.stringify({ x: jwk.x, y: jwk.y }))).slice(0, 16); }

export function lireCle(texte) {
  let k; try { k = typeof texte === 'string' ? JSON.parse(texte) : texte; } catch { throw new Error('clé publique illisible (JSON Web Key attendu)'); }
  if (!k || k.kty !== 'EC' || k.crv !== 'P-256' || !k.x || !k.y) throw new Error('clé publique : JWK EC P-256 attendue');
  if (k.d) throw new Error('la clé fournie contient la partie privée : n\'utilisez que la clé publique');
  return { kty: 'EC', crv: 'P-256', x: k.x, y: k.y };
}

const inconnus = (o, permis) => Object.keys(o || {}).filter(k => !permis.includes(k));

/**
 * Contrôle complet d'un registre : forme, signature avec la clé publique de l'émetteur, données autorisées.
 * Retourne { ok, erreurs, payload, kid }. Aucune entrée n'est acceptée si une seule erreur est trouvée.
 */
export async function controler(reg, jwk) {
  const erreurs = [];
  if (!reg || typeof reg !== 'object') return { ok: false, erreurs: ['registre illisible'] };
  for (const k of inconnus(reg, CHAMPS.racine)) erreurs.push(`champ non autorisé « ${k} »`);
  if (typeof reg.payload !== 'string' || typeof reg.sig !== 'string') return { ok: false, erreurs: [...erreurs, 'registre incomplet (payload, sig)'] };
  const fp = await empreinte(jwk);
  if (reg.kid !== fp) erreurs.push(`registre signé par la clé ${reg.kid}, alors que la clé configurée est ${fp}`);
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  let sigOk = false;
  try { sigOk = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, b64(reg.sig), enc.encode(reg.payload)); } catch { sigOk = false; }
  if (!sigOk) return { ok: false, erreurs: [...erreurs, 'signature invalide : registre modifié ou signé par une autre clé'] };
  let P; try { P = JSON.parse(reg.payload); } catch { return { ok: false, erreurs: [...erreurs, 'contenu signé illisible'] }; }
  for (const k of inconnus(P, CHAMPS.payload)) erreurs.push(`champ non autorisé « ${k} »`);
  for (const k of inconnus(P.issuer, CHAMPS.emetteur)) erreurs.push(`émetteur : champ non autorisé « ${k} »`);
  if (!/^\d{4}-\d{2}-\d{2}T/.test(P.generated || '')) erreurs.push('date de génération absente');
  if (!Array.isArray(P.entries) || P.entries.length !== P.count) erreurs.push('nombre d\'entrées incohérent');
  if (/"token"|PZORT-AUTH:|[?&]k=/.test(reg.payload)) erreurs.push('un jeton de QR code apparaît en clair dans le registre');
  const vus = new Set();
  for (const [i, x] of (P.entries || []).entries()) {
    const où = `entrée ${i + 1}`, champ = NIVEAUX[x.lvl];
    if (!champ) { erreurs.push(`${où} : niveau de diffusion inconnu`); continue; }
    for (const k of inconnus(x, [...CHAMPS.base, champ])) erreurs.push(`${où} : champ non autorisé « ${k} »`);
    if (!/^[0-9a-f]{64}$/.test(x.id || '')) erreurs.push(`${où} : identifiant non haché`);
    else if (vus.has(x.id)) erreurs.push(`${où} : identifiant en double`); else vus.add(x.id);
    if (!/^[0-9a-f]{32}$/.test(x.th || '')) erreurs.push(`${où} : empreinte du jeton absente`);
    if (!STATUTS.includes(x.st)) erreurs.push(`${où} : statut inconnu`);
    if (x.lvl === 'public') for (const k of inconnus(x.d, CHAMPS.public)) erreurs.push(`${où} : détail non autorisé « ${k} »`);
    if (x.lvl === 'partenaires' && !(x.e && typeof x.e.iv === 'string' && typeof x.e.ct === 'string' && Object.keys(x.e).length === 2)) erreurs.push(`${où} : détails partenaires non chiffrés`);
  }
  return { ok: !erreurs.length, erreurs, payload: P, kid: reg.kid };
}
