-- Mise à jour 17 : la gare de la ligne 17 à Roissy prend son nom officiel (fiche projet IDFM),
-- « Aéroport Charles de Gaulle 2 (Terminal 2) », celui de la gare du RER B. Les deux ne font plus qu'un nom :
-- l'ancien nom n° 9 « Aéroport Charles de Gaulle 2 TGV » est fondu dans le n° 8 « Aéroport Charles de Gaulle 2 ».
--
-- À lancer une fois, après avoir importé sql/noms.sql. Rien n'est supprimé : dans chaque partie où le n° 9 est
-- trouvé, on ajoute le n° 8 au nom du même joueur et à la même heure (s'il n'y est pas déjà), puis un retrait du n° 9.
-- Relancer ne fait rien de plus.

-- (MySQL refuse une sous-requête sur la table où l'on insère, mais accepte les tables dérivées : d'où les jointures.)
INSERT INTO events (game_id, kind, nom_id, player_id, created_at)
SELECT e.game_id, 1, 8, e.player_id, e.created_at
FROM events e
JOIN (SELECT game_id, MAX(id) AS last_id FROM events WHERE nom_id = 9 GROUP BY game_id) x ON x.last_id = e.id
LEFT JOIN (SELECT f.game_id FROM events f
           JOIN (SELECT game_id, MAX(id) AS last_id FROM events WHERE nom_id = 8 GROUP BY game_id) y ON y.last_id = f.id
           WHERE f.kind = 1) deja ON deja.game_id = e.game_id
WHERE e.kind = 1 AND deja.game_id IS NULL;

INSERT INTO events (game_id, kind, nom_id, player_id, created_at)
SELECT e.game_id, 2, 9, NULL, UTC_TIMESTAMP()
FROM events e
JOIN (SELECT game_id, MAX(id) AS last_id FROM events WHERE nom_id = 9 GROUP BY game_id) x ON x.last_id = e.id
WHERE e.kind = 1;
