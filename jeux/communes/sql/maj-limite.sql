-- Limite horaire réglable par partie. À exécuter une seule fois dans phpMyAdmin (base communes_en_commun), seulement
-- sur une base créée avant cette colonne (setup.sql la contient déjà).
-- Ensuite, dans la table games : limit_per_hour vide (NULL) = limite par défaut du jeu (jeu.php), 0 = aucune limite,
-- un autre nombre = ce nombre de noms par heure et par joueur pour cette partie.
ALTER TABLE games ADD COLUMN limit_per_hour SMALLINT UNSIGNED NULL AFTER title;
