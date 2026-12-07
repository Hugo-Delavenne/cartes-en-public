-- SNCF en commun, mise à jour 6 (heures creuses) : à importer une fois dans la base sncf_en_commun, par l'onglet
-- « Importer » de phpMyAdmin, APRÈS sql/maj-reserve.sql (mise à jour 5) si celui-ci n'a pas encore été importé.
-- Les parties existantes prennent le gain de nuit du site (LIMIT_NIGHT, 5) ; il se change dans l'administration.
ALTER TABLE games ADD COLUMN limit_night SMALLINT UNSIGNED NULL DEFAULT NULL AFTER limit_per_hour;
