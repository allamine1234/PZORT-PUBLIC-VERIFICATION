'use strict';
document.addEventListener('DOMContentLoaded', async () => {
  /* QR code configuré avec l'adresse de la page d'accueil : la vérification s'ouvre directement */
  const q = new URLSearchParams(location.search);
  if (q.get('r')) { location.replace('/verifier/' + location.search); return; }
  const cam = document.getElementById('cam'), v = document.getElementById('v');
  if (PZ.cameraDisponible()) {
    cam.hidden = false; let arret = null;
    cam.onclick = async () => {
      if (arret) { arret(); arret = null; cam.textContent = 'Scanner le QR code'; return; }
      try { cam.textContent = 'Arrêter la caméra'; arret = await PZ.camera(v, x => { location.href = '/verifier/?r=' + encodeURIComponent(x.r) + (x.k ? '&k=' + encodeURIComponent(x.k) : ''); }); }
      catch (e) { cam.textContent = 'Scanner le QR code'; document.querySelector('.hero .note').textContent = 'Caméra indisponible : ' + e.message; }
    };
  }
  const el = document.getElementById('etat');
  try {
    const e = await PZ.etat();
    if (!e.registre) { el.textContent = 'Aucun registre n\'est encore publié sur ce portail : aucune vérification n\'est possible pour le moment.'; return; }
    const R = e.registre, I = e.emetteur || {};
    el.innerHTML = `Émetteur : <b>${PZ.esc(I.nom || 'non indiqué')}</b>${I.site ? ' - ' + PZ.esc(I.site) : ''}. Registre signé généré le <b>${PZ.date(R.genere)}</b> (${R.documents} document(s)), clé de signature <span class="mono">${PZ.esc(R.cle)}</span>.` +
      (R.ancien ? ` <b>Attention :</b> ce registre a plus de ${R.max} jours ; les décisions les plus récentes de l'émetteur peuvent ne pas y figurer.` : '');
  } catch { el.textContent = 'Le service de vérification ne répond pas pour le moment.'; }
});
