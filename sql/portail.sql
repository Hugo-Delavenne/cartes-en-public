-- Cartes en commun : base du portail (MySQL 5.7+ ou MariaDB 10.2+, InnoDB).
-- Créer la base avant : CREATE DATABASE cartes_en_commun CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
-- puis la déclarer dans /var/www/db.php, et importer ce fichier (phpMyAdmin, base sélectionnée, onglet « Importer »).
-- Une ligne par partie : à quel jeu appartient chaque jeton. Les parties créées avant le portail s'y ajoutent seules
-- à leur première visite. Toutes les dates sont en UTC.

CREATE TABLE IF NOT EXISTS parties (
  jeton      CHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  jeu        VARCHAR(20) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,  -- dossier du jeu (jeux/<jeu>)
  created_at DATETIME NOT NULL,
  PRIMARY KEY (jeton),
  KEY parties_jeu (jeu)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
