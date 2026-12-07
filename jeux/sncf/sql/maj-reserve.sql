-- SNCF en commun, mise à jour 5 (réserve de noms cumulative) : à importer une fois dans la base sncf_en_commun,
-- par l'onglet « Importer » ou « SQL » de phpMyAdmin. Les parties existantes prennent la réserve maximale du site
-- (LIMIT_CAP, 50) ; pour garder une limite par heure simple, mettre dans l'administration réserve = gain par heure.
ALTER TABLE games ADD COLUMN limit_cap SMALLINT UNSIGNED NULL DEFAULT NULL AFTER limit_per_hour;
