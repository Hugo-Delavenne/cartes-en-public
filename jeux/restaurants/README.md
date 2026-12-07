# Restaurants en commun

Nommer à plusieurs, de mémoire, les restaurants, fast-foods, cafés, bars, boulangeries, pâtisseries, glaciers et chocolatiers de
Paris : 17 949 lieux, 15 022 noms (OpenStreetMap, juin et juillet 2026).

Le jeu tourne sur le moteur « noms » du site (`noyau/moteur.php`, `commun/partie.js`), comme Stations, SNCF et
Sommets. Ce dossier ne contient que ce qui lui est propre :

- `jeu.php` : réglages (base `restaurants_en_commun`, limite de 20 noms par heure, réserve de 60) ;
- `serveur.php` : référentiel pour le score (lieux, noms, chaînes) ;
- `assets/jeu.js` : saisie, quêtes, filtres, textes de la liste ; `assets/carte.js` : carte ;
- `lang/` : textes ;
- `data/` : référentiel et carte, `sql/` : schéma (celui de Sommets) et noms, `manuel/rapport.md` : rapport de
  construction ; tout est produit par `outils/build.py`.

## Installation

1. Créer la base `restaurants_en_commun` (utf8mb4, `utf8mb4_unicode_ci`) et la déclarer dans `db.php`.
2. Y importer `sql/setup.sql`, puis `sql/noms.sql`.

## Règles des noms

- Lieux : `amenity` = restaurant, fast_food, cafe, bar, pub, biergarten, ice_cream et `shop` = bakery, pastry, à
  l'intérieur des 20 arrondissements (bois compris). Lieux sans nom écartés (359). Tous les autres noms sont gardés,
  même génériques (« Boulangerie »).
- **Un nom = tous les lieux qu'une même saisie trouve**, comme les homonymes de Communes : « McDonald's » valide ses
  76 adresses. Le compteur « Noms » compte les noms, « Lieux » les lieux.
- Saisie : `normaliser()` de `commun/partie.js` (casse, accents, tirets, apostrophes, points ; « St » = « Saint »),
  puis `cle()` de `assets/jeu.js` : « & » = « et », tout ce qui n'est ni lettre ni chiffre est ignoré. L'article du
  début (le, la, les, l') est facultatif. L'apostrophe peut être omise ou tapée comme une espace : chaque lieu a pour
  clés son nom avec l'apostrophe en espace (« l escargot ») et sans apostrophe (« lescargot »), avec et sans article.
  Deux graphies qui partagent une clé forment un seul nom (« La Boul'Ange » et « La Boulange », « Le Comptoir » et
  « Comptoir ») : 193 cas, listés dans `manuel/rapport.md`. Le nom affiché est la graphie la plus fréquente.
- `node outils/verifier_saisie.js` vérifie que chaque nom se trouve par toutes ces saisies (36 674 essais).

## Quêtes et palmarès

L'onglet Quêtes a deux vues (bascule Quêtes | Palmarès, réglage `page.palmares` de `jeu.php`).

- **Quêtes** (à remplir en entier ; la carte ne bouge pas) :
  - Chaînes : les enseignes d'au moins 5 adresses (83) et les 30 qui en ont le plus. Les noms d'au moins 5 lieux qui
    ne sont pas des enseignes (« Boulangerie », « Le Rallye », « Sakura »…) sont écartés à la main : `PAS_CHAINES`
    dans `outils/build.py`, vérifié nom par nom.
  - Adresses : les bouillons (noms qui commencent par Bouillon), les boutiques de Meilleurs ouvriers de France et les étoilés du Guide Michelin 2026, une quête par
    nombre d'étoiles (`QUETES` dans `outils/build.py` : noms exacts du jeu, sources et étoilés absents d'OSM en
    commentaire). À mettre à jour à chaque nouveau guide (mars).
- **Palmarès** (les 5 joueurs qui ont le plus de points, `palmares` dans `assets/jeu.js`) : lieux trouvés par
  arrondissement, par type (restaurants, fast-foods, cafés et salons de thé, bars et pubs, boulangeries, pâtisseries,
  glaciers, chocolatiers) et par cuisine (cuisine du lieu dans OSM, regroupée : `CUISINES`) ; noms trouvés par famille de noms
  (`FAMILLES` : Café…, Chez + prénom, villes étrangères, animaux, membres de la famille ; listes de mots et
  exclusions dans le script ; précision courte sous chaque titre, textes `fam.<id>.s`).

## Données

```
python3 outils/build.py OSM CADASTRE FOND VERTS
node outils/verifier_saisie.js
```

- Rues : `FOND/rues.geojson` (facultatif), export overpass-turbo des voies (`way["highway"~"^(motorway|…|residential|living_street|pedestrian)$"]`, même rectangle, `out geom tags;`, novembre 2026). Chaque rue est creusée dans les îlots sur `RUE_L` = 7 m (tunnels, voies couvertes ou souterraines exclus ; places piétonnes creusées entières), pour qu'on voie toutes les rues, même celles que la fermeture avait comblées.
- Corrections à la main : `manuel/ajouts-osm.json` (éléments OSM sous forme d'export Overpass, qui remplacent celui de
  même identifiant) pour un lieu absent ou périmé dans les exports (ex. Baguette éclair, renommée après l'export).
- Identifiants des noms stables : `manuel/ids.json` (clé du nom → identifiant), lu et complété à chaque construction ;
  un nom nouveau prend le premier identifiant libre, un nom disparu garde le sien. Les parties en cours y font
  référence : ne jamais supprimer ce fichier. Après une construction qui ajoute des noms, réimporter `sql/noms.sql`.
- `OSM` : exports Overpass en JSON brut (rectangle 48,815–48,903 N, 2,224–2,47 E, en 4 bandes de longitude), requête :
  `nwr["amenity"~"^(bar|pub|cafe|restaurant|fast_food|biergarten|ice_cream)$"]; nwr["shop"~"^(bakery|pastry)$"];
  out center tags;`. Doublons retirés par identifiant OSM ; position : le nœud, ou le centre d'un bâtiment.
  Chocolatiers : export à part (`nwr["shop"="chocolate"]`, même rectangle, `out center tags;`), au format
  GeoJSON d'overpass-turbo (`*.geojson`, lu aussi par le script) ; novembre 2026.
- `CADASTRE` : bâtiments du cadastre Etalab, un fichier par arrondissement,
  https://cadastre.data.gouv.fr/data/etalab-cadastre/latest/geojson/communes/75/751NN/cadastre-751NN-batiments.json.gz.
- `FOND` : Ville de Paris (opendata.paris.fr), exports GeoJSON de `arrondissements` et `plan-de-voirie-voies-deau`.
- `VERTS` : exports Overpass (`out geom`, même rectangle en morceaux) de `leisure` = park, garden ; `landuse` = forest,
  grass, cemetery, recreation_ground, village_green, meadow ; `natural` = wood, scrub, grassland, water. Parcs et
  jardins de la Ville comme de l'État (Luxembourg, Tuileries…), bois, cimetières ; lacs et bassins (plus de 500 m²).
  Polygones des relations reconstitués (membres raboutés). Gardés si leur centre est dans Paris.

Carte : projection équirectangulaire locale en mètres (coin nord-ouest 48,9022 N, 2,2241 E ; écart inférieur à 0,1 %).
Précision volontairement grossière (fond de repère, pas un plan cadastral) : pas de bâtiments un par un, seulement
les îlots ; contours simplifiés (Douglas-Peucker) à 3 m pour l'eau et les espaces verts, 1 m pour les limites
d'arrondissements. Deux niveaux selon la finesse de l'écran (pixels de l'écran par mètre) :

1. vue d'ensemble : îlots simplifiés (`ilots_loin`, 10 m, plus de 1 000 m²), espaces verts et eau, peints une fois
   dans une image de 7,5 m par pixel (refaite au changement de thème) ;
2. de plus près : îlots à 5 m, par case d'un kilomètre (`ilots` de `data/carte.json`).

Espaces verts : plus de 500 m². Îlots = ce qui est entre les rues : bâtiments du cadastre de l'arrondissement dessinés
à 1 m par pixel, fermeture morphologique (disque de 4 m : les écarts de moins de 8 m entre bâtiments sont comblés, pas
les rues), trous bouchés, contours (contourpy), îlots de moins de 400 m² retirés. `data/carte.json` : 0,96 Mo
(357 Ko compressé), seul fichier du fond.

Dessin (`assets/carte.js`) : la scène est peinte dans un cache (canvas hors écran, 20 % de marge autour de la vue)
quand elle change ou au repos ; pendant un geste ou une animation, la page ne fait que déplacer et agrandir ce cache.
Cache, vue d'ensemble et pastilles : OffscreenCanvas figées en ImageBitmap (`figer()`), que le navigateur copie sans
redessiner ni relire. Lieux pas trouvés cachés au-delà de 8 m par pixel CSS (vue d'ensemble), carrés puis pastilles
en zoomant. Résolution limitée à
2 pixels par pixel CSS. Mesure sur téléphone simulé (390 × 844, processeur ralenti 6×) : image d'un geste de 200 à
700 ms au départ, 7 à 30 ms maintenant ; image au repos de 200 à 1 400 ms au départ, 105 à 430 ms maintenant (105 et
145 ms dézoomé). Bureau (1400 × 900, molette et glissés) : images à 16,7 ms, deux tâches longues (chargement de
cases).
