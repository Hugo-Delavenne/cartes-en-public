# Communes du Groland

Les 109 communes de la carte du Groland (livre de Groland, Canal+), sur le moteur « territoires » de Communes et du
Japon. Sur l'accueil avec les autres jeux de communes.

## Particularités

- **Ni population ni surface** (`territoire.sans_chiffres` de `jeu.php`) : le livre n'en donne pas. Le moteur montre
  alors Noms / Communes / À trouver au lieu de Noms / Habitants / Surface, pas de tri par population ou surface, pas de
  colonnes % pop. et % terr. dans le classement ni dans le PDF, pas d'échelle, et pas de palmarès Ruraliste ni Petit
  poucet ; « D'un seul tenant » compte les communes.
- **Fond de carte** : les pays voisins de la carte du livre (en gris, avec leurs noms) et l'encart des Isles Coufouë
  (îles sans communes), dans `data/carte.json` (`fond`), dessinés sous le Groland, sur le site et dans le PDF.
- **Quêtes** (`assets/pays.js`) : les quatre régions (pas Groville, région d'une seule commune), et trois familles de noms (Saint-, -sur-, article au milieu).

## Données

`python3 jeux/groland/outils/build.py` reconstruit `data/` et `sql/communes.sql` depuis `outils/source/` :

- `carte-du-livre.jpg` : photo de la carte du livre (redressée par le script, coins du cadre en dur). **Absente de ce dépôt** (page d'un livre protégé) : sans elle, le script ne tourne pas, mais `data/` et `sql/` sont déjà construits ;
- `villes.py` : les communes relevées à la main (place du point rouge ou du pictogramme, à défaut du nom ; taille du
  point), les pointillés qui séparent les quatre régions (relevés point par point) et les inscriptions en filigrane qui
  nomment les régions.

Les limites des communes ne sont pas dans le livre. Dans chaque région (les communes ne traversent pas les
pointillés) : distance au repère le plus proche divisée par un poids, la hauteur des lettres du nom sur la carte
(petit, moyen, grand) à la puissance 1,5 : plus le nom est écrit gros, plus la commune est grande ; sur un plan déformé par un bruit
fractal (grandes courbes, sinuosités, petits crochets), puis partage des eaux sur ce relief où les rivières et lacs de la
carte font des crêtes, pour que les limites les suivent comme souvent en France. Groville est la ville dessinée sur la
carte (tache rose au carrefour des pointillés), et sa propre région. Graine du bruit fixe : même résultat à chaque construction.
Codes GR001 à GR109 dans l'ordre de `villes.py` : ne pas réordonner la liste une fois des parties commencées (ajouter
à la fin).

## Installation

1. Créer la base `groland_en_commun` (utf8mb4_unicode_ci) et la déclarer dans `db.php`.
2. phpMyAdmin, base `groland_en_commun`, onglet Importer : `sql/setup.sql`, puis `sql/communes.sql`.
