-- Communes du Japon : schéma MySQL 5.7+ / MariaDB 10.2+
-- Base en utf8mb4 / utf8mb4_unicode_ci, sélectionnée avant d'exécuter ce script.
-- Dates en UTC. Aucune requête DELETE dans l'application : tout l'historique est conservé.
-- Ensuite : importer communes.sql (référentiel des 1 741 communes, avec leurs clés de saisie).

CREATE TABLE communes (
  code CHAR(5) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  nom  VARCHAR(100) NOT NULL,
  dep  VARCHAR(3) CHARACTER SET ascii NOT NULL,
  pop  INT UNSIGNED NOT NULL,
  cles VARCHAR(255) NOT NULL,                -- clés de saisie (nom en kanji, lecture en romaji), séparées par une espace
  PRIMARY KEY (code),
  KEY communes_dep (dep)
) ENGINE=InnoDB;

CREATE TABLE games (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  token      CHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  title      VARCHAR(80) NULL,
  limit_per_hour SMALLINT UNSIGNED NULL,  -- noms gagnés par heure (NULL = limite de jeu.php, 0 = aucune)
  limit_night SMALLINT UNSIGNED NULL,     -- gain des heures creuses (sans réserve : = limit_per_hour)
  limit_cap   SMALLINT UNSIGNED NULL,     -- réserve maximale (sans réserve : = limit_per_hour)
  orga        CHAR(22) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT NULL,  -- secret du lien d'organisateur
  spectateur  CHAR(10) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT NULL,  -- jeton du lien spectateur
  opens_at    DATETIME NULL DEFAULT NULL,  -- ouverture programmée (UTC) ; NULL : ouverte dès sa création
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY games_token (token),
  UNIQUE KEY games_spectateur (spectateur)
) ENGINE=InnoDB;

CREATE TABLE players (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  game_id    INT UNSIGNED NOT NULL,
  secret     CHAR(22) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  color      TINYINT UNSIGNED NULL,      -- NULL : couleur reprise par un autre pendant que le joueur était masqué
  pseudo     VARCHAR(30) NULL,
  merged_into INT UNSIGNED NULL,          -- joueur qui a reçu celui-ci (« Autre appareil »)
  created_at DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY players_secret (secret),
  UNIQUE KEY players_color  (game_id, color),
  UNIQUE KEY players_pseudo (game_id, pseudo),
  CONSTRAINT players_game_fk   FOREIGN KEY (game_id)     REFERENCES games (id),
  CONSTRAINT players_merged_fk FOREIGN KEY (merged_into) REFERENCES players (id)
) ENGINE=InnoDB;

CREATE TABLE game_events (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  game_id    INT UNSIGNED NOT NULL,
  kind       ENUM('add','remove','player','title') NOT NULL,
  player_id  INT UNSIGNED NULL,
  code       CHAR(5) CHARACTER SET ascii COLLATE ascii_bin NULL,
  created_at DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  KEY events_sync (game_id, id),
  CONSTRAINT events_game_fk   FOREIGN KEY (game_id)   REFERENCES games (id),
  CONSTRAINT events_player_fk FOREIGN KEY (player_id) REFERENCES players (id),
  CONSTRAINT events_code_fk   FOREIGN KEY (code)      REFERENCES communes (code)
) ENGINE=InnoDB;

CREATE TABLE game_communes (
  game_id          INT UNSIGNED NOT NULL,
  code             CHAR(5) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  added_event_id   BIGINT UNSIGNED NOT NULL,
  removed_event_id BIGINT UNSIGNED NULL,
  PRIMARY KEY (game_id, code),
  CONSTRAINT gc_game_fk    FOREIGN KEY (game_id)          REFERENCES games (id),
  CONSTRAINT gc_code_fk    FOREIGN KEY (code)             REFERENCES communes (code),
  CONSTRAINT gc_added_fk   FOREIGN KEY (added_event_id)   REFERENCES game_events (id),
  CONSTRAINT gc_removed_fk FOREIGN KEY (removed_event_id) REFERENCES game_events (id)
) ENGINE=InnoDB;
