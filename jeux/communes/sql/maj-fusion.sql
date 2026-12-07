-- Mise à jour d'une base existante : fusion des joueurs (« Autre appareil ») et joueurs masqués.
-- À exécuter une seule fois dans phpMyAdmin (base communes_en_commun, onglet SQL).
ALTER TABLE players
  MODIFY color TINYINT UNSIGNED NULL,
  ADD COLUMN merged_into INT UNSIGNED NULL AFTER pseudo,
  ADD CONSTRAINT players_merged_fk FOREIGN KEY (merged_into) REFERENCES players (id);
