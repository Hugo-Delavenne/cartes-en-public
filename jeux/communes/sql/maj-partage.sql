-- Liens de partage d'une partie (organisateur et spectateur) et réserve de noms. Le site ajoute ces colonnes tout
-- seul la première fois qu'il en a besoin, si l'utilisateur MySQL du site a le droit ALTER ; sinon, importer ce
-- fichier une fois dans la base communes_en_commun (phpMyAdmin, onglet « Importer » ou « SQL »), en sautant les lignes des
-- colonnes déjà présentes (limit_night et limit_cap existent déjà dans les bases de SNCF et de Sommets).
ALTER TABLE games ADD COLUMN limit_night SMALLINT UNSIGNED NULL DEFAULT NULL AFTER limit_per_hour;
ALTER TABLE games ADD COLUMN limit_cap SMALLINT UNSIGNED NULL DEFAULT NULL AFTER limit_night;
ALTER TABLE games ADD COLUMN orga CHAR(22) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT NULL;
ALTER TABLE games ADD COLUMN spectateur CHAR(10) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT NULL;
ALTER TABLE games ADD UNIQUE KEY games_spectateur (spectateur);
