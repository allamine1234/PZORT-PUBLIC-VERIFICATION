# PZORT-PUBLIC-VERIFICATION
Portail public de vérification et d'authentification des documents ZORT par QR code.

Portail public de vérification des documents émis par le logiciel ZORT (PZORT). Une personne qui reçoit un document
scanne son QR code, ou saisit sa référence `AUTH-AAAA-000000`. Le portail indique alors si le document est
**authentique et en vigueur**, **expiré**, **révoqué**, **suspendu**, **remplacé**, **archivé ou obsolète**,
**non authentifié** (QR code ne correspondant pas au registre) ou **introuvable**.

Ce dépôt ne contient **aucun code du logiciel, aucune base de données, aucune clé privée**. Il ne contient que les fichiers
publiés par ZORT et les contrôles qui empêchent d'en publier d'autres.

## Contenu

| Chemin | Rôle |
|---|---|
| `public/` | Site publié (dossier de sortie de Cloudflare Pages). |
| `public/index.html` | Page de vérification générée par ZORT (contient la clé **publique** de l'émetteur). Avant la première publication : page d'attente, sans aucune donnée. |
| `public/registre-authenticite.json` | Registre signé (ECDSA P-256) exporté par ZORT. Absent tant que rien n'est publié. |
| `public/documents/AUTH-….pdf` | Copies officielles des seuls documents publics dont le téléchargement a été autorisé dans ZORT. |
| `public/_headers` | En-têtes de sécurité (CSP, HSTS, pas d'intégration dans un cadre) et registre jamais mis en cache. |
| `scripts/preparer-publication.mjs` | Reprend le dossier exporté par ZORT, range les PDF dans `documents/`, contrôle, puis met à jour `public/`. |
| `scripts/verifier-publication.mjs` | Contrôle `public/` ; sert de commande de construction sur Cloudflare Pages (un registre non conforme bloque le déploiement). |
| `scripts/controle.mjs` | Règles de contrôle communes. |
| `.github/workflows/controle.yml` | Même contrôle à chaque envoi sur GitHub (aucun déploiement). |

Aucune dépendance : Node.js 18 ou plus récent.

## Fonctionnement

1. Dans ZORT, un document approuvé est publié comme document officiel. ZORT lui attribue une référence `AUTH-…` et un
   jeton aléatoire, et imprime un QR code qui pointe vers ce portail : `https://<portail>/?r=AUTH-…&k=<jeton>`.
2. ZORT exporte le registre (Administration › Authenticité › Publier) : `index.html`, `registre-authenticite.json`
   et les PDF publics. Le registre est signé avec une clé privée qui ne quitte jamais le poste ZORT.
3. `node scripts/preparer-publication.mjs <dossier exporté>` contrôle l'export puis met à jour `public/`.
4. `git commit` puis `git push` : Cloudflare Pages redéploie après le même contrôle.
5. Le navigateur du visiteur vérifie la signature du registre avec la clé publique, puis cherche la référence et contrôle
   le jeton. Un registre modifié, même d'un caractère, est rejeté.

## Données publiées

Chaque document a un niveau de diffusion choisi dans ZORT :

| Niveau | Ce que le portail montre |
|---|---|
| `public` | Statut, type, version, dates, titre, références, département, produit et lot éventuels. Le nom de l'approbateur n'apparaît que si ZORT l'autorise. |
| `partenaires` | Statut, type, version, date d'émission. Les détails sont chiffrés (AES-GCM) et lisibles seulement avec le jeton du QR code imprimé. |
| `interne` | Statut, type, version, date d'émission uniquement. |

La référence n'apparaît dans le registre que sous forme hachée (SHA-256), et le jeton seulement sous forme d'empreinte.
La liste des documents ne peut donc pas être parcourue. Le contrôle refuse :

- tout champ qui ne figure pas dans la liste autorisée (`scripts/controle.mjs`) ;
- tout jeton en clair ;
- un registre non signé ou signé par une autre clé que celle de la page ;
- un PDF non autorisé ou dont l'empreinte diffère de la copie officielle ;
- tout autre fichier dans `public/`.

## Déploiement sur Cloudflare Pages (à faire seulement avec l'accord du propriétaire)

- Projet Pages relié à ce dépôt uniquement, branche de production `main`.
- Préréglage : aucun. Commande de construction : `node scripts/verifier-publication.mjs public`. Dossier de sortie : `public`.
- Variable d'environnement : `NODE_VERSION` = `22`.
- Domaine : de préférence un sous-domaine de l'entreprise, par exemple `verification.<domaine>`, avec HTTPS.
- Dans ZORT, renseigner ensuite cette adresse dans Administration › Authenticité (« Adresse de la page publique de
  vérification »). Les QR codes émis **avant** ce réglage ne contiennent pas l'adresse : ils se vérifient en saisissant
  la référence sur le portail.

## Limites

- Le statut d'un document est celui du dernier registre publié : une révocation n'est visible qu'après la publication
  suivante. Publiez sans délai après une révocation ou une suspension.
- L'expiration est recalculée par le navigateur pour les documents `public` et `partenaires` (avec le jeton). Pour un
  document `interne`, le statut est celui calculé à la date de génération du registre.
- La clé de signature est propre au poste ZORT qui l'a créée. Si elle est perdue ou changée, il faut republier la page et
  le registre ensemble ; les anciens QR codes restent vérifiables par leur référence.
- Ce portail atteste qu'un document figure dans le registre signé de l'émetteur. Il ne constitue ni une certification
  réglementaire, ni une preuve d'autorisation de l'émetteur.
