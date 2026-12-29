// Point d'entrée Cloudflare Workers : l'API répond sous /api/, les pages statiques (dossier public/) sont servies par les
// « Static Assets » du Worker.
import { handle } from './api.js';
export default {
  async fetch(request, env) {
    const r = await handle(request, env);
    if (r) return r;
    return env.ASSETS.fetch(request);
  },
};
