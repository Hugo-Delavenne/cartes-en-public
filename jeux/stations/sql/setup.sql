-- Gares en commun : tables (MySQL 5.7+ ou MariaDB 10.2+, InnoDB).
-- Base à créer avant : gares_en_commun, interclassement utf8mb4_unicode_ci.
-- Ensuite, importer sql/noms.sql (noms de la version francilienne) et sql/noms-marseille.sql (version marseillaise).
-- Toutes les dates sont en UTC.

CREATE TABLE IF NOT EXISTS games (
  id             INT UNSIGNED NOT NULL AUTO_INCREMENT,
  token          CHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  title          VARCHAR(80) NOT NULL DEFAULT '',
  reseau         VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'paris',  -- RESEAUX de functions.php
  limit_per_hour SMALLINT UNSIGNED NULL DEFAULT NULL,  -- noms gagnés par heure ; NULL : limite de jeu.php ; 0 : aucune limite
  limit_night    SMALLINT UNSIGNED NULL DEFAULT NULL,  -- gain des heures creuses (sans réserve : = limit_per_hour)
  limit_cap      SMALLINT UNSIGNED NULL DEFAULT NULL,  -- réserve maximale (sans réserve : = limit_per_hour)
  orga        CHAR(22) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT NULL,  -- secret du lien d'organisateur
  spectateur  CHAR(10) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT NULL,  -- jeton du lien spectateur
  opens_at    DATETIME NULL DEFAULT NULL,  -- ouverture programmée (UTC) ; NULL : ouverte dès sa création
  created_at     DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY games_token (token),
  UNIQUE KEY games_spectateur (spectateur),
  KEY games_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS players (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  game_id     INT UNSIGNED NOT NULL,
  secret      CHAR(22) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  color       TINYINT UNSIGNED NULL DEFAULT NULL,
  pseudo      VARCHAR(30) NULL DEFAULT NULL,
  merged_into INT UNSIGNED NULL DEFAULT NULL,  -- joueur repris depuis un autre appareil
  created_at  DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY players_secret (secret),
  KEY players_game (game_id),
  CONSTRAINT players_game_fk FOREIGN KEY (game_id) REFERENCES games (id) ON DELETE CASCADE,
  CONSTRAINT players_merged_fk FOREIGN KEY (merged_into) REFERENCES players (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS noms (
  id  SMALLINT UNSIGNED NOT NULL,
  nom VARCHAR(150) NOT NULL,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Rien n'est jamais supprimé : un retrait est un événement de plus (kind = 2, sans joueur).
-- L'état d'un nom dans une partie est donné par son dernier événement.
CREATE TABLE IF NOT EXISTS events (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  game_id    INT UNSIGNED NOT NULL,
  kind       TINYINT UNSIGNED NOT NULL,         -- 1 : ajout, 2 : retrait
  nom_id     SMALLINT UNSIGNED NOT NULL,
  player_id  INT UNSIGNED NULL DEFAULT NULL,    -- joueur qui a trouvé le nom (NULL pour un retrait)
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY events_game (game_id, id),
  KEY events_game_nom (game_id, nom_id, id),
  KEY events_player (player_id, created_at),
  CONSTRAINT events_game_fk FOREIGN KEY (game_id) REFERENCES games (id) ON DELETE CASCADE,
  CONSTRAINT events_nom_fk FOREIGN KEY (nom_id) REFERENCES noms (id),
  CONSTRAINT events_player_fk FOREIGN KEY (player_id) REFERENCES players (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
