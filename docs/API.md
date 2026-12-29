# API du portail

Toutes les réponses sont en JSON, avec `Cache-Control: no-store`.

## Public

### `GET /api/v1/etat`
Renvoie le registre en service : date de génération, empreinte de la clé, nombre de documents, date d'import, ancienneté.
Renvoie aussi l'émetteur et l'empreinte de la clé configurée. Si rien n'est publié : `{"registre": null}`.

### `GET /api/v1/verifier/<id>?th=<th>`
- `id` : SHA-256 hexadécimal de `"ref|" + référence` (par exemple `ref|AUTH-2026-000001`), 64 caractères.
- `th` (facultatif) : 32 premiers caractères de SHA-256 de `"tok|" + jeton du QR code`.

Réponse : `statut`, `applicable`, `controle` (`qr` ou `reference`), `document` {type, version, emission, niveau}, `details`
(documents « public »), `chiffre` (documents « partenaires », seulement avec un `th` correct), `restriction`, `registre`,
`emetteur`. Valeurs de `statut` : voir `ARCHITECTURE.md`.

Erreur 400 si l'identifiant est mal formé.

### `GET /api/v1/registre`
Dernier registre signé, tel que reçu (`payload`, `sig`, `kid`), pour une vérification indépendante de la signature avec la clé
publique de l'émetteur.

## Administration

En-tête obligatoire : `Authorization: Bearer <jeton d'administration>`. Le Worker ne connaît que l'empreinte du jeton
(`ADMIN_JETON_SHA256`).

| Requête | Corps | Effet |
|---|---|---|
| `POST /api/v1/admin/registre` | registre exporté par PZORT | Contrôle, puis import. Codes 422 (refusé, avec le détail des erreurs) et 409 (déjà importé ou plus ancien) |
| `POST /api/v1/admin/restriction` | `{"ref": "AUTH-…", "statut": "RÉVOQUÉ" ou "SUSPENDU", "motif": "…"}` | Restriction d'urgence |
| `POST /api/v1/admin/restriction/levee` | `{"restriction": <n°>, "motif": "…"}` | Levée d'une restriction |
| `GET /api/v1/admin/journal` | — | Les 500 dernières opérations |

Exemple de révocation d'urgence, à reporter ensuite dans PZORT puis à republier :

```sh
curl -X POST https://<portail>/api/v1/admin/restriction \
  -H "Authorization: Bearer $PZORT_ADMIN_JETON" -H "Content-Type: application/json" \
  -d '{"ref":"AUTH-2026-000123","statut":"RÉVOQUÉ","motif":"Document diffusé par erreur"}'
```
