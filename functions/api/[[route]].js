// Variante Cloudflare Pages : les Pages Functions servent la même API sous /api/ (liaison D1 « DB » à déclarer dans Pages).
import { handle } from '../../src/api.js';
export async function onRequest(context) {
  const r = await handle(context.request, context.env);
  return r || context.next();
}
