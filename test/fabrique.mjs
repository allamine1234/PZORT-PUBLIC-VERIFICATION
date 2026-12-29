// Fabrique de registres POUR LES ESSAIS UNIQUEMENT : clé de signature éphémère créée à chaque exécution, documents d'essai.
// Le format reproduit celui de PZORT (DocAuth.bundle) ; l'essai d'interopérabilité (test/e2e-navigateur.mjs) utilise en plus
// un véritable export produit par PZORT. Rien de ce qui est fabriqué ici n'est écrit dans le dépôt.
const enc = new TextEncoder();
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const sha = async s => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
const b64 = u8 => Buffer.from(u8).toString('base64');
export async function cle() {
  const p = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const pub = await crypto.subtle.exportKey('jwk', p.publicKey);
  return { priv: p.privateKey, pub: { kty: 'EC', crv: 'P-256', x: pub.x, y: pub.y }, fp: (await sha(JSON.stringify({ x: pub.x, y: pub.y }))).slice(0, 16) };
}
export const jeton = () => Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64url');
async function chiffrer(obj, k) {
  const kb = await crypto.subtle.digest('SHA-256', enc.encode('pzort-auth|' + k));
  const key = await crypto.subtle.importKey('raw', kb, 'AES-GCM', false, ['encrypt']); const iv = crypto.getRandomValues(new Uint8Array(12));
  return { iv: b64(iv), ct: b64(new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(obj))))) };
}
/** docs : [{ref, token, lvl, st, expires?, title?}] → registre signé {payload, sig, kid} */
export async function registre(K, docs, { generated = new Date().toISOString(), issuer = { name: 'Entreprise d\'essai (fictive)', address: '', ident: '', site: '' }, modifier } = {}) {
  const entries = [];
  for (const a of docs) {
    const base = { id: await sha('ref|' + a.ref), st: a.st || 'VALIDE', app: (a.st || 'VALIDE') === 'VALIDE', type: 'Procédure', issued: '2026-12-01', version: '1', lvl: a.lvl, th: (await sha('tok|' + a.token)).slice(0, 32) };
    const det = { ref: a.ref, title: a.title || 'Document d\'essai', code: 'DOC-ESSAI', docCode: 'AQ-PR-000', dept: 'Assurance qualité', product: '', lot: '', issued: '2026-12-01', effective: '2026-12-01', lastRev: '2026-12-01', validated: '2026-12-01',
      expires: a.expires || '', version: '1', approver: '', approverFn: 'Responsable', esig: 'Approbation par signature électronique nominative', suspended: null, replacedBy: '', sha: 'a'.repeat(64), revoked: a.st === 'RÉVOQUÉ' ? { date: '2026-12-20', why: 'Erreur de version' } : null, replaced: false, dl: '' };
    if (a.lvl === 'public') entries.push({ ...base, d: det }); else if (a.lvl === 'partenaires') entries.push({ ...base, e: await chiffrer(det, a.token) }); else entries.push({ ...base, shah: 'b'.repeat(32) });
  }
  let payload = JSON.stringify({ issuer, generated, count: entries.length, entries });
  const sig = b64(new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, K.priv, enc.encode(payload))));
  if (modifier) payload = modifier(payload);
  return { payload, sig, kid: K.fp };
}
export { sha };
