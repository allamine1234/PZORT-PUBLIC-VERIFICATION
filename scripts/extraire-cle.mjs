// Extrait la clé PUBLIQUE de l'émetteur de la page de vérification exportée par PZORT (Administration › Authenticité › Publier).
//   node scripts/extraire-cle.mjs <dossier exporté>/index.html
// Affiche la JWK à renseigner dans la variable PZORT_CLE_PUBLIQUE et son empreinte, à comparer avec celle affichée par PZORT.
import fs from 'node:fs';
import { lireCle, empreinte } from '../src/registre.js';
const f = process.argv[2];
if (!f) { console.error('Usage : node scripts/extraire-cle.mjs <index.html exporté par PZORT>'); process.exit(2); }
const m = /const PUB=(\{[^;]*?\}),FP=("[0-9a-f]{16}")/.exec(fs.readFileSync(f, 'utf8'));
if (!m) { console.error('Clé publique introuvable : ce fichier n\'est pas la page de vérification exportée par PZORT.'); process.exit(1); }
const cle = lireCle(m[1]), fp = await empreinte(cle);
if (fp !== JSON.parse(m[2])) { console.error('Empreinte incohérente avec celle de la page : fichier altéré ?'); process.exit(1); }
console.log('Empreinte de la clé : ' + fp + '\n\nValeur de PZORT_CLE_PUBLIQUE :\n' + JSON.stringify(cle));
