-- Mise à jour 21 : les sous-titres officiels deviennent facultatifs (« Porte de Clichy - Tribunal de Paris » est la gare
-- « Porte de Clichy », sous-titre « Tribunal de Paris »). Six noms se fondent dans celui de la gare sans sous-titre :
--   n° 759 « Pont du Garigliano - Hôpital Européen G. Pompidou » → n° 758 « Pont du Garigliano »
--   n° 779 « Porte de Clichy - Tribunal de Paris » → n° 778 « Porte de Clichy »
--   n° 786 « Porte de Pantin - Parc de la Villette » → n° 785 « Porte de Pantin »
--   n° 792 « Porte de Versailles - Parc des Expositions » → n° 791 « Porte de Versailles »
--   n° 797 « Porte Maillot - Palais des Congrès » → n° 796 « Porte Maillot »
--   n° 874 « Saint-Michel Notre-Dame » → n° 873 « Saint-Michel »
--
-- À lancer une fois, après avoir importé sql/noms.sql. Rien n'est supprimé : dans chaque partie où l'ancien nom est
-- trouvé, on ajoute le nouveau au nom du même joueur et à la même heure (s'il n'y est pas déjà), puis un retrait de
-- l'ancien. Relancer ne fait rien de plus. (MySQL refuse une sous-requête sur la table où l'on insère, mais accepte
-- les tables dérivées : d'où les jointures.)

-- Pont du Garigliano - Hôpital Européen G. Pompidou → Pont du Garigliano
INSERT INTO events (game_id, kind, nom_id, player_id, created_at)
SELECT e.game_id, 1, 758, e.player_id, e.created_at
FROM events e
JOIN (SELECT game_id, MAX(id) AS last_id FROM events WHERE nom_id = 759 GROUP BY game_id) x ON x.last_id = e.id
LEFT JOIN (SELECT f.game_id FROM events f
           JOIN (SELECT game_id, MAX(id) AS last_id FROM events WHERE nom_id = 758 GROUP BY game_id) y ON y.last_id = f.id
           WHERE f.kind = 1) deja ON deja.game_id = e.game_id
WHERE e.kind = 1 AND deja.game_id IS NULL;

INSERT INTO events (game_id, kind, nom_id, player_id, created_at)
SELECT e.game_id, 2, 759, NULL, UTC_TIMESTAMP()
FROM events e
JOIN (SELECT game_id, MAX(id) AS last_id FROM events WHERE nom_id = 759 GROUP BY game_id) x ON x.last_id = e.id
WHERE e.kind = 1;

-- Porte de Clichy - Tribunal de Paris → Porte de Clichy
INSERT INTO events (game_id, kind, nom_id, player_id, created_at)
SELECT e.game_id, 1, 778, e.player_id, e.created_at
FROM events e
JOIN (SELECT game_id, MAX(id) AS last_id FROM events WHERE nom_id = 779 GROUP BY game_id) x ON x.last_id = e.id
LEFT JOIN (SELECT f.game_id FROM events f
           JOIN (SELECT game_id, MAX(id) AS last_id FROM events WHERE nom_id = 778 GROUP BY game_id) y ON y.last_id = f.id
           WHERE f.kind = 1) deja ON deja.game_id = e.game_id
WHERE e.kind = 1 AND deja.game_id IS NULL;

INSERT INTO events (game_id, kind, nom_id, player_id, created_at)
SELECT e.game_id, 2, 779, NULL, UTC_TIMESTAMP()
FROM events e
JOIN (SELECT game_id, MAX(id) AS last_id FROM events WHERE nom_id = 779 GROUP BY game_id) x ON x.last_id = e.id
WHERE e.kind = 1;

-- Porte de Pantin - Parc de la Villette → Porte de Pantin
INSERT INTO events (game_id, kind, nom_id, player_id, created_at)
SELECT e.game_id, 1, 785, e.player_id, e.created_at
FROM events e
JOIN (SELECT game_id, MAX(id) AS last_id FROM events WHERE nom_id = 786 GROUP BY game_id) x ON x.last_id = e.id
LEFT JOIN (SELECT f.game_id FROM events f
           JOIN (SELECT game_id, MAX(id) AS last_id FROM events WHERE nom_id = 785 GROUP BY game_id) y ON y.last_id = f.id
           WHERE f.kind = 1) deja ON deja.game_id = e.game_id
WHERE e.kind = 1 AND deja.game_id IS NULL;

INSERT INTO events (game_id, kind, nom_id, player_id, created_at)
SELECT e.game_id, 2, 786, NULL, UTC_TIMESTAMP()
FROM events e
JOIN (SELECT game_id, MAX(id) AS last_id FROM events WHERE nom_id = 786 GROUP BY game_id) x ON x.last_id = e.id
WHERE e.kind = 1;

-- Porte de Versailles - Parc des Expositions → Porte de Versailles
INSERT INTO events (game_id, kind, nom_id, player_id, created_at)
SELECT e.game_id, 1, 791, e.player_id, e.created_at
FROM events e
JOIN (SELECT game_id, MAX(id) AS last_id FROM events WHERE nom_id = 792 GROUP BY game_id) x ON x.last_id = e.id
LEFT JOIN (SELECT f.game_id FROM events f
           JOIN (SELECT game_id, MAX(id) AS last_id FROM events WHERE nom_id = 791 GROUP BY game_id) y ON y.last_id = f.id
           WHERE f.kind = 1) deja ON deja.game_id = e.game_id
WHERE e.kind = 1 AND deja.game_id IS NULL;

INSERT INTO events (game_id, kind, nom_id, player_id, created_at)
SELECT e.game_id, 2, 792, NULL, UTC_TIMESTAMP()
FROM events e
JOIN (SELECT game_id, MAX(id) AS last_id FROM events WHERE nom_id = 792 GROUP BY game_id) x ON x.last_id = e.id
WHERE e.kind = 1;

-- Porte Maillot - Palais des Congrès → Porte Maillot
INSERT INTO events (game_id, kind, nom_id, player_id, created_at)
SELECT e.game_id, 1, 796, e.player_id, e.created_at
FROM events e
JOIN (SELECT game_id, MAX(id) AS last_id FROM events WHERE nom_id = 797 GROUP BY game_id) x ON x.last_id = e.id
LEFT JOIN (SELECT f.game_id FROM events f
           JOIN (SELECT game_id, MAX(id) AS last_id FROM events WHERE nom_id = 796 GROUP BY game_id) y ON y.last_id = f.id
           WHERE f.kind = 1) deja ON deja.game_id = e.game_id
WHERE e.kind = 1 AND deja.game_id IS NULL;

INSERT INTO events (game_id, kind, nom_id, player_id, created_at)
SELECT e.game_id, 2, 797, NULL, UTC_TIMESTAMP()
FROM events e
JOIN (SELECT game_id, MAX(id) AS last_id FROM events WHERE nom_id = 797 GROUP BY game_id) x ON x.last_id = e.id
WHERE e.kind = 1;

-- Saint-Michel Notre-Dame → Saint-Michel
INSERT INTO events (game_id, kind, nom_id, player_id, created_at)
SELECT e.game_id, 1, 873, e.player_id, e.created_at
FROM events e
JOIN (SELECT game_id, MAX(id) AS last_id FROM events WHERE nom_id = 874 GROUP BY game_id) x ON x.last_id = e.id
LEFT JOIN (SELECT f.game_id FROM events f
           JOIN (SELECT game_id, MAX(id) AS last_id FROM events WHERE nom_id = 873 GROUP BY game_id) y ON y.last_id = f.id
           WHERE f.kind = 1) deja ON deja.game_id = e.game_id
WHERE e.kind = 1 AND deja.game_id IS NULL;

INSERT INTO events (game_id, kind, nom_id, player_id, created_at)
SELECT e.game_id, 2, 874, NULL, UTC_TIMESTAMP()
FROM events e
JOIN (SELECT game_id, MAX(id) AS last_id FROM events WHERE nom_id = 874 GROUP BY game_id) x ON x.last_id = e.id
WHERE e.kind = 1;
