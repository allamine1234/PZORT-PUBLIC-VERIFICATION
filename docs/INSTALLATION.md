# Installation et déploiement

Rien n'est déployé automatiquement : chaque étape ci-dessous est faite par le propriétaire du compte Cloudflare.

## 0. Prérequis

- Un compte Cloudflare. Les offres gratuites de Workers et de D1 suffisent pour un volume modéré : vérifiez les limites
  actuelles sur le site de Cloudflare.
- Node.js 22 sur le poste qui déploie, et l'outil Cloudflare `wrangler` : `npx wrangler --version`. Il se télécharge au premier
  usage.
- Un domaine, de préférence un sous-domaine de l'entreprise, par exemple `verification.<domaine>`.

## 1. Essais locaux (sans Cloudflare)

```sh
node --test test/api.test.mjs        # essais de l'API sur une base SQLite réelle
node scripts/verifier-depot.mjs      # fichiers présents, syntaxe, absence de données réelles et de secrets
node test/serveur-local.mjs 8787     # portail sur http://localhost:8787 (base en mémoire)
```

Essai complet dans un navigateur avec un véritable export de PZORT (Playwright requis) :
`node test/e2e-navigateur.mjs <dossier exporté> <références.json>`.

## 2. Base de données D1

```sh
npx wrangler login
npx wrangler d1 create pzort-verification          # reporter l'identifiant affiché dans wrangler.toml (database_id)
npx wrangler d1 migrations apply pzort-verification --remote
```

## 3. Clé publique de l'émetteur

Dans PZORT : Administration › Authenticité › Publier. Puis, sur ce poste :

```sh
node scripts/extraire-cle.mjs <dossier exporté>/index.html
```

1. Comparez l'empreinte affichée avec celle que montre PZORT.
2. Déclarez la valeur affichée : `npx wrangler secret put PZORT_CLE_PUBLIQUE` (collez la clé publique en JSON). La clé est
   publique, mais elle se déclare comme secret : un secret est conservé d'un déploiement à l'autre. Ne l'écrivez pas dans ce
   dépôt public.

## 4. Jeton d'administration

```sh
node scripts/creer-jeton-admin.mjs
npx wrangler secret put ADMIN_JETON_SHA256     # coller l'EMPREINTE affichée
```

Conservez le **jeton** dans un gestionnaire de mots de passe : il sert à publier et à révoquer. Pour le changer, il suffit de
recommencer cette étape.

## 5. Déploiement (avec l'accord du propriétaire)

- **Cloudflare Workers (recommandé)** : `npx wrangler deploy`, puis rattachez le domaine au Worker (Worker › Paramètres ›
  Domaines).
- **Cloudflare Pages (variante)** : projet Pages relié à ce dépôt, sans commande de construction, avec `public` comme dossier de
  sortie. Ajoutez la liaison D1 `DB` et les variables `PZORT_CLE_PUBLIQUE` et `ADMIN_JETON_SHA256` dans les paramètres du
  projet. Les Pages Functions du dossier `functions/` servent alors l'API.

Contrôle après déploiement : ouvrez `https://<portail>/api/v1/etat`. Le résultat doit être `{"registre":null,...}` avec la clé
configurée.

## 6. Première publication et mises à jour

```sh
PZORT_ADMIN_JETON='<jeton>' node scripts/publier-registre.mjs https://<portail> <dossier exporté par PZORT>
```

1. Le script vérifie le registre localement avant de l'envoyer. Le portail le vérifie à nouveau à la réception.
2. Republiez après chaque approbation, révocation, suspension ou remplacement dans PZORT. Un avertissement s'affiche si le registre
   a plus de 30 jours (`ANCIENNETE_MAX_JOURS`).
3. Dans PZORT, renseignez l'adresse `https://<portail>/verifier/` (Administration › Authenticité) : les QR codes émis ensuite
   ouvriront directement la vérification. Les codes déjà imprimés sans adresse restent vérifiables par leur référence.

## 7. Sécurité recommandée sur Cloudflare

- Une règle de limitation de débit (WAF › Rate limiting) sur `/api/v1/verifier/*`, par exemple 60 requêtes par minute et par
  adresse.
- Un accès restreint sur `/api/v1/admin/*` (Cloudflare Access ou liste d'adresses IP), en plus du jeton.
- La journalisation Cloudflare (Logpush) conserve des adresses IP : à paramétrer selon votre politique de protection des données.
