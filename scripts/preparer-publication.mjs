// Prépare une publication à partir du dossier exporté par le logiciel (Administration › Authenticité › Publier),
// puis la contrôle. Rien n'est copié si le contrôle échoue.
//   node scripts/preparer-publication.mjs <dossier exporté>
// Le dossier exporté contient index.html, registre-authenticite.json et éventuellement document-AUTH-….pdf.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { controler, rapport } from './controle.mjs';

const src = process.argv[2];
if (!src || !fs.existsSync(src)) { console.error('Usage : node scripts/preparer-publication.mjs <dossier exporté par le logiciel>'); process.exit(2); }
const racine = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const pub = path.join(racine, 'public');

// assemblage dans un dossier temporaire : les PDF exportés « document-AUTH-….pdf » vont dans documents/AUTH-….pdf
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zort-pub-'));
fs.mkdirSync(path.join(tmp, 'documents'));
for (const f of ['index.html', 'registre-authenticite.json']) {
  if (!fs.existsSync(path.join(src, f))) { console.error(`${f} absent du dossier exporté.`); process.exit(2); }
  fs.copyFileSync(path.join(src, f), path.join(tmp, f));
}
fs.copyFileSync(path.join(pub, '_headers'), path.join(tmp, '_headers'));
const ignores = [];
for (const f of fs.readdirSync(src)) {
  const m = /^document-(AUTH-\d{4}-\d{6})\.pdf$/.exec(f);
  if (m) fs.copyFileSync(path.join(src, f), path.join(tmp, 'documents', m[1] + '.pdf'));
  else if (!['index.html', 'registre-authenticite.json'].includes(f)) ignores.push(f);
}
if (!fs.readdirSync(path.join(tmp, 'documents')).length) fs.rmdirSync(path.join(tmp, 'documents'));
if (ignores.length) console.log('  Fichiers du dossier exporté non repris : ' + ignores.join(', '));

console.log('Contrôle de la publication préparée :');
const r = await controler(tmp);
const code = rapport(r);
if (code) { console.log('\nAucun fichier n\'a été modifié dans public/.'); process.exit(code); }

// remplacement de public/ (le contenu précédent reste dans l'historique Git)
for (const f of ['index.html', 'registre-authenticite.json']) fs.copyFileSync(path.join(tmp, f), path.join(pub, f));
fs.rmSync(path.join(pub, 'documents'), { recursive: true, force: true });
if (fs.existsSync(path.join(tmp, 'documents'))) fs.cpSync(path.join(tmp, 'documents'), path.join(pub, 'documents'), { recursive: true });
console.log('\npublic/ mis à jour. Vérifiez puis validez :  git add public && git commit -m "Publication du registre"');
