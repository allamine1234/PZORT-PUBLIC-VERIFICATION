# Architecture du portail de vérification

```
 PZORT (poste de l'émetteur, hors ligne)                    Cloudflare
 ┌──────────────────────────────────────┐                   ┌──────────────────────────────────────────────┐
 │ Document approuvé → référence AUTH-…  │  export signé     │ Worker « pzort-verification »                │
 │ + jeton secret → QR code imprimé      │ ───────────────▶  │  /api/v1/…   API (src/api.js)                │
 │ Clé privée ECDSA P-256 (reste ici)    │ publier-registre  │  /…          pages statiques (public/)       │
 └──────────────────────────────────────┘   (jeton admin)   │ Base D1 : registres, documents, restrictions,│
                                                            │           journal, statistiques anonymes     │
 Visiteur (navigateur)                                      └──────────────────────────────────────────────┘
 QR code → /verifier/?r=AUTH-…&k=jeton                                     ▲
 le navigateur calcule SHA-256("ref|"+r) et SHA-256("tok|"+k)              │ GET /api/v1/verifier/<empreinte>?th=<empreinte>
 ──────────────────────────────────────────────────────────────────────────┘
```

## Principes

1. **Source unique.** PZORT est la seule source des statuts. Le portail ne crée aucun document et ne déclare jamais un
   document valide de lui-même.
2. **Signature.** Un registre n'est importé que si sa signature ECDSA P-256 est valide avec la clé publique configurée
   (`PZORT_CLE_PUBLIQUE`), si son empreinte de clé correspond, et si ses champs sont tous dans la liste autorisée. Sinon, rien
   n'est importé.
3. **Pas de retour en arrière.** Un registre plus ancien que celui en service, ou déjà importé, est refusé. On ne peut donc pas
   réimporter un ancien registre où un document révoqué était encore valide.
4. **Restriction seulement.** L'API d'administration peut révoquer ou suspendre un document en urgence, jamais le rendre
   valide. La restriction est conservée lors des imports suivants, jusqu'à sa levée motivée, et tout est journalisé.
5. **Minimisation.**
   - La base ne contient que des identifiants hachés, des statuts, les détails des documents « public », les détails chiffrés des
     documents « partenaires » et un compteur anonyme des vérifications.
   - Elle ne contient ni référence en clair, ni jeton, ni adresse IP.
   - Le navigateur du visiteur n'envoie que des empreintes. Les détails « partenaires » sont déchiffrés dans le navigateur, avec le
     jeton du QR code.
6. **Prudence d'affichage.** Sans registre publié, ou si le service ne répond pas, la page affiche « Vérification impossible »,
   jamais « authentique ». Une vérification par la seule référence est signalée comme telle. Un registre ancien fait l'objet d'un
   avertissement.

## Statuts

| Statut | Origine |
|---|---|
| `VALIDE` | Registre signé ; document en vigueur et non expiré |
| `EXPIRÉ` | Date de fin dépassée. Elle est calculée par l'API (documents « public ») ou par le navigateur après déchiffrement (« partenaires ») |
| `REMPLACÉ`, `ARCHIVÉ`, `OBSOLÈTE`, `SUSPENDU`, `RÉVOQUÉ` | Registre signé ; `SUSPENDU` et `RÉVOQUÉ` peuvent aussi venir d'une restriction d'urgence |
| `NON_AUTHENTIFIE` | La référence existe, mais l'empreinte du jeton ne correspond pas |
| `INTROUVABLE` | Référence absente du registre en service |
| `REGISTRE_INDISPONIBLE` | Aucun registre importé |

## Dépendance avec le logiciel principal

Le portail ne contient aucun code de PZORT et PZORT n'est pas modifié. Le lien passe par trois éléments :

- l'**export** de PZORT (Administration › Authenticité › Publier) : `registre-authenticite.json` et `index.html`, qui contient la
  clé publique ;
- l'**adresse du portail**, à renseigner dans PZORT, qui l'inscrit dans les QR codes : `https://<portail>/verifier/` ;
- le **format du registre**. Le contrôle des champs (`src/registre.js`) doit suivre toute évolution de `DocAuth.bundle` dans PZORT.

## Fichiers

| Chemin | Rôle |
|---|---|
| `src/worker.js` | Point d'entrée Cloudflare Workers (API, puis pages statiques) |
| `functions/api/[[route]].js` | Même API servie par Cloudflare Pages Functions |
| `src/api.js` | API : vérification, import, restrictions, journal |
| `src/registre.js` | Contrôle de signature et des champs (commun au Worker et aux scripts) |
| `migrations/0001_initial.sql` | Schéma de la base D1 |
| `public/` | Pages : accueil, vérification, confidentialité, page 404, styles, scripts, logo, en-têtes de sécurité |
| `scripts/` | Extraction de la clé publique, création du jeton d'administration, publication du registre, contrôle du dépôt |
| `test/` | Essais de l'API, adaptateur D1 sur SQLite, serveur local, essai dans un navigateur |
