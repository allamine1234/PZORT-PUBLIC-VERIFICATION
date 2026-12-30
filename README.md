# PZORT-PUBLIC-VERIFICATION
Portail public de vérification et d'authentification des documents ZORT par QR code.

Portail web indépendant, déployable sur Cloudflare Workers, ou sur Pages avec ses Functions, et une base Cloudflare D1. Une
personne qui reçoit un document émis avec PZORT scanne son QR code ou saisit sa référence `AUTH-AAAA-000000`. Le portail indique
alors si le document est **authentique et en vigueur**, **expiré**, **remplacé, archivé ou obsolète**, **suspendu**,
**révoqué**, **non authentifié** (QR code ne correspondant pas) ou **introuvable**.

Le portail ne déclare jamais un document authentique de lui-même. Il ne fait que restituer le registre **signé
électroniquement par PZORT** (ECDSA P-256), après en avoir vérifié la signature avec la clé publique de l'émetteur. Sans registre
publié, il répond « vérification impossible ».

Ce dépôt est public. Il ne contient **ni code de PZORT, ni donnée réelle, ni secret, ni clé** : la clé publique de l'émetteur et
l'empreinte du jeton d'administration se déclarent au déploiement.

| Document | Contenu |
|---|---|
| [docs/INSTALLATION.md](docs/INSTALLATION.md) | Essais locaux, base D1, clé publique, jeton d'administration, déploiement, publication, sécurité |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Principes de sécurité, statuts, lien avec PZORT, rôle de chaque fichier |
| [docs/API.md](docs/API.md) | Points d'accès publics et d'administration |

## Démarrage rapide (local)

```sh
node --test test/api.test.mjs      # essais de l'API (Node.js 22.5 ou plus récent)
node scripts/verifier-depot.mjs    # contrôle du dépôt
node test/serveur-local.mjs        # http://localhost:8787
```

## Limites

- Le statut affiché est celui du dernier registre publié, sauf restriction d'urgence posée sur le portail. Publiez donc sans
  délai après une décision dans PZORT.
- Pour un document « interne », l'expiration n'est pas recalculée par le portail : le statut est celui du registre.
- Le scan par la caméra repose sur la fonction BarcodeDetector du navigateur (Chrome sous Android et macOS, notamment). Ailleurs,
  le QR code s'ouvre avec l'appareil photo du téléphone, ou la référence se saisit à la main.
- Le portail atteste qu'un document figure dans le registre signé de l'émetteur. Il ne constitue ni une certification
  réglementaire, ni une preuve d'autorisation de l'émetteur.
