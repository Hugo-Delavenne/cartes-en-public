-- Ouverture programmée des parties (24 novembre 2026) : colonne opens_at de la table games de chaque jeu.
-- Le site l'ajoute tout seul la première fois qu'une partie est créée avec une date d'ouverture, si l'utilisateur
-- MySQL du site a le droit ALTER. Sinon, importer ce fichier une fois dans CHAQUE base de jeu (communes_en_commun,
-- japon_en_commun, gares_en_commun, sncf_en_commun, sommets_en_commun, restaurants_en_commun), base
-- sélectionnée, onglet « Importer » de phpMyAdmin.
ALTER TABLE games ADD COLUMN opens_at DATETIME NULL DEFAULT NULL;
