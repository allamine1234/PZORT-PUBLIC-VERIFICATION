/* Fonctions communes du portail : empreintes, lecture du contenu d'un QR code, état du registre. */
'use strict';
const PZ = {
  enc: new TextEncoder(),
  async sha256(s) { const b = await crypto.subtle.digest('SHA-256', typeof s === 'string' ? PZ.enc.encode(s) : s); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); },
  esc: s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
  date: d => (d && /^\d{4}-\d{2}-\d{2}/.test(d)) ? d.slice(0, 10).split('-').reverse().join('/') : '',
  /* contenu d'un QR code PZORT : adresse « …?r=AUTH-…&k=… » ou forme hors ligne « PZORT-AUTH:AUTH-…:jeton » */
  lireCode(t) {
    t = String(t || '').trim(); let m;
    if ((m = /^PZORT-AUTH:([A-Z0-9-]+):([\w-]+)$/i.exec(t))) return { r: m[1].toUpperCase(), k: m[2] };
    try { const u = new URL(t); const r = u.searchParams.get('r'); if (r) return { r: r.trim().toUpperCase(), k: u.searchParams.get('k') || '' }; } catch {}
    if (/^AUTH-\d{4}-\d{6}$/i.test(t)) return { r: t.toUpperCase(), k: '' };
    return null;
  },
  async etat() { const r = await fetch('/api/v1/etat', { cache: 'no-store' }); if (!r.ok) throw new Error('service indisponible'); return r.json(); },
  /* lecture du QR code par la caméra, quand le navigateur sait le faire (BarcodeDetector) */
  cameraDisponible: () => 'BarcodeDetector' in window && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia),
  async camera(video, surCode) {
    const det = new BarcodeDetector({ formats: ['qr_code'] });
    const flux = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    video.srcObject = flux; video.hidden = false; await video.play(); let fini = false;
    const arret = () => { fini = true; flux.getTracks().forEach(t => t.stop()); video.hidden = true; };
    const boucle = async () => { if (fini) return; try { for (const c of await det.detect(video)) { const x = PZ.lireCode(c.rawValue); if (x) { arret(); surCode(x); return; } } } catch {} setTimeout(boucle, 200); };
    boucle(); return arret;
  },
};
