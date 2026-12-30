// Crée un jeton d'administration aléatoire (256 bits) et son empreinte SHA-256.
//   node scripts/creer-jeton-admin.mjs
// - le JETON se garde hors du dépôt (gestionnaire de mots de passe) : il sert à publier le registre et à révoquer ;
// - l'EMPREINTE se déclare comme secret du Worker : npx wrangler secret put ADMIN_JETON_SHA256
import crypto from 'node:crypto';
const jeton = crypto.randomBytes(32).toString('base64url');
console.log('Jeton d\'administration (à conserver en lieu sûr, jamais dans le dépôt) :\n' + jeton +
  '\n\nEmpreinte SHA-256 (secret ADMIN_JETON_SHA256 du Worker) :\n' + crypto.createHash('sha256').update(jeton).digest('hex'));
