/* Page de vérification : le navigateur calcule les empreintes de la référence et du jeton du QR code, interroge l'API,
   déchiffre localement les détails des documents « partenaires » et ne déclare un document authentique que si l'API le confirme. */
'use strict';
const L = {
  VALIDE: ['DOCUMENT AUTHENTIQUE ET EN VIGUEUR', 'ok', 'Ce document figure dans le registre signé de l\'émetteur et il est actuellement applicable.'],
  'EXPIRÉ': ['DOCUMENT AUTHENTIQUE - VALIDITÉ EXPIRÉE', 'warn', 'Ce document est authentique mais sa période de validité est terminée : il ne doit plus être utilisé.'],
  'ARCHIVÉ': ['DOCUMENT ARCHIVÉ', 'warn', 'Ce document est authentique mais archivé : il n\'est plus applicable.'],
  'OBSOLÈTE': ['DOCUMENT OBSOLÈTE', 'warn', 'Ce document est authentique mais obsolète : il ne doit plus être utilisé.'],
  'REMPLACÉ': ['DOCUMENT REMPLACÉ PAR UNE NOUVELLE VERSION', 'warn', 'Ce document est authentique, mais une nouvelle version le remplace : seule la nouvelle version est applicable.'],
  SUSPENDU: ['DOCUMENT SUSPENDU', 'bad', 'L\'émetteur a suspendu ce document : il ne doit pas être utilisé jusqu\'à nouvel ordre.'],
  'RÉVOQUÉ': ['DOCUMENT RÉVOQUÉ', 'bad', 'L\'émetteur a révoqué ce document : il n\'a plus de valeur.'],
  NON_AUTHENTIFIE: ['DOCUMENT NON AUTHENTIFIÉ', 'bad', 'La référence existe, mais le code du QR ne correspond pas aux données officielles de l\'émetteur : l\'exemplaire présenté a pu être falsifié ou altéré. Ne l\'utilisez pas et contactez l\'émetteur.'],
  INTROUVABLE: ['DOCUMENT INTROUVABLE', 'bad', 'Aucun document officiel ne correspond à cette référence dans le registre de l\'émetteur. Vérifiez la saisie ; si elle est exacte, ne vous fiez pas à ce document.'],
  REGISTRE_INDISPONIBLE: ['VÉRIFICATION IMPOSSIBLE', 'neutre', 'Aucun registre n\'est publié sur ce portail : l\'authenticité de ce document ne peut pas être confirmée pour le moment.'],
  HORS_SERVICE: ['VÉRIFICATION IMPOSSIBLE', 'neutre', 'Le service de vérification ne répond pas : l\'authenticité de ce document ne peut pas être confirmée pour le moment. Réessayez plus tard.'],
  FORMAT: ['RÉFÉRENCE NON RECONNUE', 'neutre', 'La référence doit avoir la forme AUTH-AAAA-000000.'],
};
const $ = s => document.querySelector(s);
async function dechiffrer(e, k) {
  const kb = await crypto.subtle.digest('SHA-256', PZ.enc.encode('pzort-auth|' + k));
  const key = await crypto.subtle.importKey('raw', kb, 'AES-GCM', false, ['decrypt']);
  const b = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b(e.iv) }, key, b(e.ct))));
}
function ligne(l, v, cls) { return v ? `<dt>${PZ.esc(l)}</dt><dd${cls ? ` class="${cls}"` : ''}>${PZ.esc(v)}</dd>` : ''; }
function rendre(ref, res, d) {
  const S = L[res.statut] || L.HORS_SERVICE; const I = res.emetteur || {};
  let h = `<div class="carte"><div class="resultat r-${S[1]}">${S[0]}</div><p class="message m-${S[1] === 'ok' ? 'ok' : S[1] === 'warn' ? 'warn' : 'bad'}">${PZ.esc(S[2])}</p>`;
  if (res.controle === 'reference') h += '<p class="message m-warn">Vérification par la référence seule : le statut du document est confirmé, mais le QR code de l\'exemplaire présenté n\'a pas été contrôlé. Scannez le QR code pour vérifier l\'exemplaire.</p>';
  if (res.registre && res.registre.ancien) h += `<p class="message m-warn">Le registre en service a été généré il y a ${res.registre.anciennete_jours} jours : une décision récente de l'émetteur peut ne pas y figurer.</p>`;
  if (res.restriction) h += `<p class="message m-bad">Statut ${PZ.esc(res.restriction.statut.toLowerCase())} le ${PZ.date(res.restriction.le)} par l'émetteur.</p>`;
  const conf = res.document && ['VALIDE', 'EXPIRÉ', 'ARCHIVÉ', 'OBSOLÈTE', 'REMPLACÉ', 'SUSPENDU', 'RÉVOQUÉ'].includes(res.statut);
  if (conf) {
    const D = res.document;
    h += '<dl class="infos">' + ligne('Entreprise émettrice', I.nom) + ligne('Adresse', I.adresse) + ligne('Identification', I.identification) + ligne('Référence de vérification', ref) +
      ligne('Type de document', D.type) + ligne('Version', D.version) + ligne('Date d\'émission', PZ.date(D.emission));
    if (d) {
      h += ligne('Titre', d.title) + ligne('Référence documentaire', d.code || d.docCode) + ligne('Département émetteur', d.dept) + ligne('Produit', d.product) + ligne('Lot', d.lot) +
        ligne('Entrée en vigueur', PZ.date(d.effective)) + ligne('Dernière révision', PZ.date(d.lastRev)) + ligne('Validation', PZ.date(d.validated)) + ligne('Fin de validité', d.expires ? PZ.date(d.expires) : 'sans date de fin') +
        ligne('Approbation', d.approver ? d.approver : d.approverFn ? 'par la fonction : ' + d.approverFn : '') + ligne('Signature', d.esig) +
        (d.revoked ? ligne('Révocation', PZ.date(d.revoked.date) + (d.revoked.why ? ' - ' + d.revoked.why : '')) : '') + (d.suspended ? ligne('Suspension', PZ.date(d.suspended.date) + (d.suspended.why ? ' - ' + d.suspended.why : '')) : '') +
        ligne('Remplacé par', d.replacedBy) + ligne('Empreinte SHA-256 de la copie officielle', d.sha, 'mono');
    } else if (D.niveau === 'partenaires') h += ligne('Détails', 'réservés aux détenteurs du QR code d\'origine');
    else if (D.niveau === 'interne') h += ligne('Détails', 'non publiés par l\'émetteur (statut seulement)');
    h += ligne('Registre signé', res.registre ? `généré le ${PZ.date(res.registre.genere)}, clé ${res.registre.cle}` : '', 'mono') + '</dl>';
    if (d && /^[0-9a-f]{64}$/.test(d.sha || '')) h += `<div class="pdf"><h3>Comparer une copie PDF</h3><p class="note">Choisissez le fichier PDF reçu : son empreinte est calculée dans votre navigateur (le fichier n'est pas envoyé) et comparée à celle de la copie officielle.</p><input type="file" id="pdf" accept="application/pdf"><p id="pdfr" class="message" hidden></p></div>`;
  } else if (res.statut === 'NON_AUTHENTIFIE' || res.statut === 'INTROUVABLE') h += '<dl class="infos">' + ligne('Référence vérifiée', ref) + ligne('Registre consulté', res.registre ? `généré le ${PZ.date(res.registre.genere)}, clé ${res.registre.cle}` : '', 'mono') + '</dl>';
  $('#out').innerHTML = h + '</div>';
  const f = $('#pdf'); if (f) f.onchange = async () => { const x = f.files[0]; if (!x) return; const s = await PZ.sha256(await x.arrayBuffer()); const p = $('#pdfr'); p.hidden = false;
    p.className = 'message ' + (s === d.sha ? 'm-ok' : 'm-bad'); p.textContent = s === d.sha ? 'Copie identique à la copie officielle enregistrée par l\'émetteur.' : 'Ce fichier est différent de la copie officielle : il a été modifié ou il ne s\'agit pas du même document.'; };
}
async function verifier(r, k) {
  r = String(r || '').trim().toUpperCase(); $('#r').value = r;
  if (!/^AUTH-\d{4}-\d{6}$/.test(r)) return rendre(r, { statut: 'FORMAT' });
  $('#out').innerHTML = '<div class="carte">Vérification en cours…</div>';
  let res;
  try {
    const id = await PZ.sha256('ref|' + r), th = k ? (await PZ.sha256('tok|' + k)).slice(0, 32) : '';
    const rep = await fetch('/api/v1/verifier/' + id + (th ? '?th=' + th : ''), { cache: 'no-store', referrerPolicy: 'no-referrer' });
    if (!rep.ok) throw new Error('HTTP ' + rep.status);
    res = await rep.json();
  } catch { return rendre(r, { statut: 'HORS_SERVICE' }); }
  let d = res.details || null;
  if (res.chiffre && k) { try { d = await dechiffrer(res.chiffre, k); } catch { res = { ...res, statut: 'NON_AUTHENTIFIE', document: null }; d = null; } }
  if (d && res.statut === 'VALIDE' && d.expires && d.expires < new Date().toISOString().slice(0, 10)) res = { ...res, statut: 'EXPIRÉ', applicable: false };
  rendre(r, res, d);
}
document.addEventListener('DOMContentLoaded', () => {
  const q = new URLSearchParams(location.search);
  $('#f').onsubmit = ev => { ev.preventDefault(); const x = PZ.lireCode($('#r').value) || { r: $('#r').value, k: '' }; history.replaceState(null, '', '/verifier/?r=' + encodeURIComponent(String(x.r).toUpperCase())); verifier(x.r, x.k); };
  const cam = $('#cam'); if (PZ.cameraDisponible()) { cam.hidden = false; let arret = null;
    cam.onclick = async () => { if (arret) { arret(); arret = null; cam.textContent = 'Scanner le QR code'; return; }
      try { cam.textContent = 'Arrêter la caméra'; arret = await PZ.camera($('#v'), x => { arret = null; cam.textContent = 'Scanner le QR code'; history.replaceState(null, '', '/verifier/?r=' + encodeURIComponent(x.r) + (x.k ? '&k=' + encodeURIComponent(x.k) : '')); verifier(x.r, x.k); }); }
      catch (e) { cam.textContent = 'Scanner le QR code'; $('#aide').textContent = 'Caméra indisponible : ' + e.message; } }; }
  if (q.get('r')) verifier(q.get('r'), q.get('k') || '');
});
