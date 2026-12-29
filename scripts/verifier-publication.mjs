// Vérifie le contenu de public/ avant déploiement. Utilisé comme commande de construction de Cloudflare Pages :
// si le registre n'est pas correctement signé ou contient des données non autorisées, le déploiement échoue.
//   node scripts/verifier-publication.mjs [dossier]   (par défaut : public)
import path from 'node:path';
import { controler, rapport } from './controle.mjs';

const dir = path.resolve(process.argv[2] || 'public');
console.log('Vérification du portail : ' + dir);
process.exit(rapport(await controler(dir)));
