-- Base de données du portail de vérification (Cloudflare D1, SQLite).
-- Elle ne contient que des données publiables : identifiants hachés, statuts, détails des documents « public »,
-- détails chiffrés des documents « partenaires ». Aucune référence en clair, aucun jeton, aucune adresse IP.

-- registres signés importés depuis PZORT (historique complet, le plus récent fait foi)
CREATE TABLE IF NOT EXISTS registres (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  genere      TEXT NOT NULL,          -- date de génération indiquée dans le registre signé
  cle         TEXT NOT NULL,          -- empreinte de la clé publique qui a signé
  empreinte   TEXT NOT NULL UNIQUE,   -- SHA-256 du contenu signé (un même registre ne s'importe qu'une fois)
  documents   INTEGER NOT NULL,
  importe     TEXT NOT NULL,          -- date d'import sur le portail
  payload     TEXT NOT NULL,          -- contenu signé, tel que reçu
  sig         TEXT NOT NULL           -- signature, telle que reçue
);

-- état courant de chaque document, issu du dernier registre importé
CREATE TABLE IF NOT EXISTS documents (
  id          TEXT PRIMARY KEY,       -- SHA-256 de « ref|AUTH-AAAA-000000 »
  statut      TEXT NOT NULL,
  type        TEXT,
  version     TEXT,
  emission    TEXT,
  niveau      TEXT NOT NULL CHECK (niveau IN ('public','partenaires','interne')),
  th          TEXT NOT NULL,          -- empreinte du jeton du QR code (32 caractères)
  details     TEXT,                   -- JSON, documents « public » seulement
  chiffre     TEXT,                   -- JSON {iv,ct}, documents « partenaires » seulement
  expire      TEXT,                   -- date d'expiration (documents « public »)
  registre_id INTEGER NOT NULL REFERENCES registres(id),
  retire      INTEGER NOT NULL DEFAULT 0  -- 1 : absent du dernier registre importé
);

-- révocations et suspensions faites en urgence sur le portail ; elles ne peuvent que restreindre un statut
CREATE TABLE IF NOT EXISTS restrictions (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  document_id TEXT NOT NULL,
  statut      TEXT NOT NULL CHECK (statut IN ('RÉVOQUÉ','SUSPENDU')),
  motif       TEXT NOT NULL,
  pose_le     TEXT NOT NULL,
  leve_le     TEXT,
  motif_levee TEXT
);
CREATE INDEX IF NOT EXISTS restrictions_doc ON restrictions(document_id);

-- journal des opérations d'administration (imports, révocations, levées) : non modifiable par l'API
CREATE TABLE IF NOT EXISTS journal (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  le          TEXT NOT NULL,
  action      TEXT NOT NULL,
  detail      TEXT
);

-- statistiques anonymes de vérification (par jour et par résultat, sans identifiant de document ni adresse IP)
CREATE TABLE IF NOT EXISTS statistiques (
  jour        TEXT NOT NULL,
  resultat    TEXT NOT NULL,
  nombre      INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (jour, resultat)
);
