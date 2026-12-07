# Communes en commun

> **Dans Cartes en commun** (octobre 2026) : ce jeu est le dossier `jeux/communes` ;
> l'installation, les adresses et l'administration sont décrites dans le `README.md` à la racine du site. Correspondances :
> `functions.php` → `serveur.php` (moteur propre du jeu ; bases, réponses et vues : `noyau/noyau.php`) ; réglages
> `LIMIT_PER_HOUR`, `MAX_GAMES_PER_HOUR`, `MAX_LIMIT_CHOICE` → `jeu.php` (`limite.jour`, `parties_par_heure`,
> `limite.max_jour`) ; `$assetVersion` → `version` dans `jeu.php` ; `views/` → `vues/` ; fichiers servis sous
> `/jeux/communes/assets/` et `/jeux/communes/data/` ; requêtes de la partie toujours sur `/JETON/…`. La limite est choisie
> sur l'accueil du site (champ « Noms par joueur et par heure » et case « Réserve », comme pour les autres jeux : voir
> « Limite de noms » dans le `README.md` à la racine ; la limite par heure décrite ci-dessous est le cas sans réserve). Les codes et liens personnels des
> joueurs, la limite d'une partie et la fusion de joueurs se gèrent dans `/admin/CLE/communes` (plus besoin du fichier
> temporaire ni des requêtes SQL ci-dessous). Polices : Barlow servie par le site (`commun/polices/`), plus Google Fonts.
>
> **Moteur « territoires »** (novembre 2026) : le jeu tourne sur le moteur généralisé du site (`noyau/territoires.php`,
> `commun/territoires.js`), qui sert aussi aux Communes du Japon. L'ancien `serveur.php`, `vues/` et `assets/app.js`
> ont été retirés. Ce qui est propre à la France : `territoire` dans `jeu.php` (codes INSEE, « St »/« Ste »,
> outre-mer hors surface, échelle), textes `territoire.*` de `lang/`, quêtes (fromages, eaux, vins…) et familles de
> noms du palmarès dans `assets/pays.js`. Ce qui suit sur `app.js` et `functions.php` décrit l'ancien site.

Quiz collaboratif : nommer à plusieurs les 34 875 communes de France (outre-mer compris) sur une carte partagée.

PHP 7.3+ (aucune syntaxe PHP 8), mysqli avec `mysqlnd` et `mbstring`, MySQL 5.7+ ou MariaDB 10.2+ (InnoDB), Apache avec `mod_rewrite`.

## Installation

1. **Base** : nouvelle installation : `sql/setup.sql`, puis importer une fois `sql/communes.sql`
   (phpMyAdmin, base sélectionnée, onglet **Importer**). Vérification : `SELECT COUNT(*) FROM communes;` donne 34875.
   Base créée avant la fusion des joueurs : exécuter une fois `sql/maj-fusion.sql` (onglet **SQL**) ;
   avant la limite par partie : `sql/maj-limite.sql`.
2. **Connexion** : la base `communes_en_commun` doit être connue de `db.php`.
   Autre nom : changer `DB_NAME` en haut de `functions.php`.
3. **Fichiers** : copier tout le dossier dans celui du vhost, `.htaccess` compris (fichier caché).
   Apache doit autoriser les `.htaccess` (`AllowOverride All`).
4. **Tests rapides** :
   - `/functions.php` doit renvoyer 403 (le `.htaccess` est lu) ;
   - `/nimportequoi` doit afficher la page « Partie introuvable » du site.

## Réglages (`functions.php`)

| Constante | Défaut | Rôle |
|---|---|---|
| `LIMIT_PER_HOUR` | `20` | noms validés par joueur entre xx:00 et xx:59 : valeur proposée à la création et valeur des parties sans réglage propre (créées avant ce choix) ; `0` = pas de limite |
| `MAX_GAMES_PER_HOUR` | `10` | parties créées sur tout le site entre xx:00 et xx:59 ; au-delà, l'accueil dit à quelle heure réessayer ; `0` = pas de limite |
| `PALETTE_SIZE` | `32` | nombre de couleurs, donc de joueurs par partie (couleurs dans `assets/style.css`) |
| `MAX_PSEUDO`, `MAX_TITLE` | `30`, `80` | longueurs maximales |

Limite choisie à la création : champ « Noms par heure et par joueur » de l'accueil, prérempli avec `LIMIT_PER_HOUR`,
entier de 0 (pas de limite) à 999 (`MAX_LIMIT_CHOICE`) ; vide = `LIMIT_PER_HOUR`. La valeur est enregistrée dans la partie :
changer `LIMIT_PER_HOUR` ensuite ne la modifie pas.

Changer la limite d'une partie existante : dans phpMyAdmin, table `games`, colonne `limit_per_hour` de la ligne de la partie
(repérée par son `token`) : vide (NULL) = `LIMIT_PER_HOUR`, `0` = aucune limite, sinon ce nombre. Le changement vaut
dès la saisie suivante ; le compteur de la page se met à jour au rafraîchissement suivant (2 s).

Après une modification de `assets/` ou `data/`, incrémenter `$assetVersion` dans `index.php` (cache navigateur).

## Fonctionnement

- `POST /` crée une partie (jeton de 8 caractères `[A-Za-z0-9_-]`, `random_bytes(6)`) et redirige vers `/JETON`.
  Au plus `MAX_GAMES_PER_HOUR` créations par heure pleine sur tout le site (comptées sur `games.created_at`,
  sous un verrou nommé `GET_LOCK` pour que deux créations simultanées ne dépassent pas la limite).
- Un joueur = un cookie `cec_JETON` (HttpOnly, limité au chemin de la partie), créé à la première commune,
  au premier pseudo ou au premier choix de couleur. Couleur et pseudo sont uniques dans une partie
  (pseudo comparé sans casse ni accents).
- Compteur principal et classement en noms : un nom porté par plusieurs communes compte pour un (12 Sainte-Colombe
  = 1 nom), le nombre de communes reste affiché à côté.
- Classement des joueurs (onglet Joueurs) : par noms (défaut), communes, habitants ou surface (clic sur l'en-tête
  de colonne), filtrable par région. Population et surface y sont en pourcentages : part de la population
  et du territoire métropolitain (Corse comprise), ou de la région choisie (valeurs exactes au survol). La surface
  a une décimale de plus que la population (sinon trop d'égalités) : 2 décimales au-dessus de 1 %, 3 en dessous.
  Le PDF reprend le critère choisi, en pourcentages de la France entière et de la métropole.
- Filtre de carte par joueur : survol d'une ligne du classement = la carte n'affiche que les communes de ce joueur,
  le temps du survol ; clic (ou Entrée) = filtre gardé, même hors de l'onglet, avec une pastille « Seulement … » en haut
  à gauche de la carte ; second clic ou × de la pastille pour revenir à tous les joueurs. Le PDF n'est pas filtré.
- Onglet Quêtes, deux vues :
  - **Quêtes** collectives (toutes les communes trouvées comptent, quel que soit le joueur), par groupe.
    Population et territoire se comptent en communes, les familles de noms en noms (homonymes = un nom) :
    Population — sans habitants (6), 10 habitants ou moins (30), plus de 100 000 (42) et de 50 000 habitants (134),
    25 %, 50 % et 67 % de la population ; Territoire (métropole, Corse comprise) — confettis (< 1 km², 66), géantes
    (> 100 km², 206), 10 %, 15 %, 20 %, 25 % et 30 % du territoire ; Noms — une ou deux lettres (14), Saint-/Sainte- suivi d'un seul mot (864),
    Château… (78), -les-Bains (60) ; Au bord de l'eau — -sur-Mer, -sur-Seine, -sur-Loire, -sur-Garonne, -sur-Rhône,
    -sur-Marne, -sur-Meuse, -sur-Saône, -sur-Somme ; Terroir — fromages (42), eaux minérales dont la marque est dans
    le nom de la commune (16) ; Vins — Bourgogne (72), Bordelais (29), Rhône (39), Loire (44), Beaujolais (37),
    Languedoc-Roussillon (40), Sud-Ouest (19), Champagne (15 villages grands crus + Les Riceys), Alsace (12),
    Jura-Savoie avec le Bugey (19), Provence (8), Corse (6) ; une commune y figure si son nom est dans celui d'une AOC
    de vin (ou l'inverse : Tain-l'Hermitage) et qu'elle est dans l'aire de cette AOC (fichier INAO des aires
    géographiques, 2025), hors IGP, lieux-dits (climats, grands crus d'Alsace sauf ceux qui portent un nom de commune)
    et noms de région (Médoc, Touraine, Corbières…). Terroir et vins sont des listes faites à la main (`FROMAGES`, `EAUX`, `VINS`) : une commune
    disparue dans une fusion n'y reste que si son nom survit dans celui de la commune actuelle (Livarot-Pays-d'Auge,
    Aÿ-Champagne) ; les homonymes comptent. Une quête accomplie s'annonce par
    une notification, sans dire qui l'a validée ; l'onglet affiche le nombre de quêtes accomplies.
    Clic sur une quête (sauf celles en pourcentage) : la liste des communes trouvées qui la valident s'affiche dessous,
    par ordre alphabétique, avec la couleur du joueur (×N pour un nom à homonymes) ; survol = contour sur la carte,
    clic = la carte va dessus. Définitions dans `assets/pays.js`.
  - **Palmarès** (top 3, sur le site seulement) : surface continue (plus grand territoire d'un seul tenant, métropole
    et Corse, voisinage de `data/voisins.json`), série (le plus de noms d'affilée sans personne entre deux, depuis le
    début de la partie), assidu (heures pleines consécutives avec au moins un nom), plein tarif (heures où la
    limite horaire est atteinte), rapide (limite atteinte le plus vite dans une même heure), ruraliste (population
    médiane de ses communes la plus basse, à partir de 20 noms), petit poucet (communes de 100 habitants ou moins), et
    collectionneurs : Saint-/Sainte-, -sur-, -sous-, -en-, -ville, -court, -heim, et Plou-/Pleu-/Plé- (paroisses
    bretonnes : noms en Plo-, Ploë-, Plou-, Pleu- ou Plé- des Côtes-d'Armor, du Finistère, d'Ille-et-Vilaine, de
    Loire-Atlantique et du Morbihan, soit 116 noms) (comptés en noms).
    À égalité, le premier arrivé passe devant. Plein tarif et rapide disparaissent si la partie n'a pas de limite.
- Indice sous les compteurs : population de la plus peuplée des communes pas encore trouvées.
- Nom déjà dans la liste : le message dit qui l'a trouvé (et quand, pour une seule commune), et la carte va
  dessus comme pour un clic dans la liste (sans compter dans la limite par heure).
- Clic sur une commune de la liste, nom qu'on vient d'entrer ou nom déjà trouvé (la plus peuplée s'il y a des homonymes) :
  si la commune est hors de la vue, la carte se déplace pour la centrer, sans changer le zoom.
- Joueur masqué : un joueur sans aucune commune n'apparaît ni au classement ni dans le PDF (il se voit lui-même).
  Sa couleur et son pseudo sont libres : un autre peut les prendre (colonne remise à NULL). S'il revient,
  il reçoit une couleur libre à sa première commune, et redevient « Joueur n » si son pseudo a été pris.
- « Autre appareil » : chaque joueur a un code de 8 caractères (dérivé de son secret). Entrer le code d'un autre
  joueur fusionne le joueur de cet appareil dans celui-ci (`players.merged_into`, l'historique n'est pas réécrit) :
  ses communes passent au joueur repris, ses saisies de l'heure s'ajoutent aux siennes pour la limite (au-delà,
  bloqué jusqu'à l'heure suivante), et sa couleur et son pseudo sont libérés. Le code et le cookie d'un joueur
  fusionné mènent au joueur qui l'a reçu.
- Lien personnel `/JETON?code=XXXX-XXXX` (affiché sous le code, dans « Autre appareil ») : pour qui n'a pas de cookies
  durables, à mettre en favori. La page retire aussitôt le code de la barre d'adresse, puis reprend ce joueur ;
  si l'appareil joue déjà sous un autre joueur qui a des communes, elle demande d'abord confirmation (comme le
  formulaire). Le serveur ne fait rien sur un simple GET : la reprise passe par `POST /JETON/code`.
  Pour un joueur qui a perdu son cookie, l'administrateur peut retrouver son code depuis `players.secret` :
  `php -r '$s="SECRET"; $h=hash("sha256","communes-en-commun/code/".$s,true); $a="23456789ABCDEFGHJKMNPQRSTUVWXYZ"; $c=""; for($i=0;$i<8;$i++) $c.=$a[ord($h[$i])%31]; echo substr($c,0,4),"-",substr($c,4),"\n";'`
  et fusionner à la main ses autres joueurs : `UPDATE players SET merged_into = A, color = NULL, pseudo = NULL WHERE id IN (B, C);`
  puis `UPDATE players SET merged_into = A WHERE merged_into IN (B, C);`.
- Le navigateur garde le référentiel (`data/communes.json`) et transforme un nom en codes INSEE ;
  un nom à homonymes envoie toutes ses communes d'un coup et compte pour une seule saisie.
- Liste : tris par date, population, surface ou longueur du nom, filtres par région et par joueur (menus
  au-dessus de la liste, premières lignes « Toute la France » et « Tous les joueurs » ; les compteurs et la carte restent sur toute la partie). En tri par surface,
  la colonne de droite donne les km² au lieu des habitants. En tri par date (récentes, anciennes), les communes de même nom forment un bloc repliable
  (« 9 sur 10 communes » s'il en manque), placé à la date de son dernier ou de son premier ajout ;
  en tri par population, une ligne par commune. Survoler une ligne ou un bloc entoure ses communes sur la carte.
- Synchronisation : `GET /JETON/etat?apres=N` toutes les 2 s (en pause quand l'onglet est caché).
- Carte : dessinée dans un `<canvas>`. Chaque commune trouvée est remplie avec son vrai contour (simplifié) ; deux communes voisines
  partagent exactement la même frontière, donc une zone complète se remplit sans trou et un manque se voit.
  Vue d'ensemble : `data/formes/communes.json`, chargé une fois. En zoomant sur un département, son détail
  (`data/formes/dep-XX.json`) est chargé à la demande. Les communes rétablies depuis 2018 ont une forme découpée par `outils/defusion.py`.
  Pendant un geste de zoom, l'image déjà calculée est seulement agrandie ; le vrai rendu est refait à l'arrêt du geste.
  Tant que les formes ne sont pas chargées (ou si elles manquent), les communes sont des points.
  Quand on zoome, le nom des communes trouvées s'écrit dans leur forme s'il y tient entièrement (et dans l'écran) ;
  sinon rien. Sur le site seulement, pas dans le PDF.
- Rejeu : petite pastille date / compteur en bas de la carte (au-dessus de la Méditerranée), progression en trait
  fin au bas de la carte.
- Bouton plein écran (sous ⤢) : masque tout sauf la carte et demande le plein écran du navigateur quand il existe
  (sur iPhone, la carte occupe simplement toute la fenêtre) ; Échap ou le même bouton pour revenir.
- Échelle en bas à gauche de la métropole (pas sur le PDF) : longueur ronde (1, 2 ou 5 × 10ⁿ km) qui suit le zoom,
  barre de 36 à 110 px ; valable pour la métropole seulement (1 unité de carte ≈ 1,364 km, ajusté sur 13 villes).
- Bouton « PDF » : le navigateur génère un PDF vectoriel A3 portrait (carte sur fond blanc, communes aux couleurs
  des joueurs, classement des joueurs ayant au moins une commune, chiffres clés). En haut à droite, un QR code mène
  à la partie (adresse de la page, `https://domaine/JETON`, rien n'est écrit en dur), suivi de trois règles ;
  la limite horaire affichée est celle de `LIMIT_PER_HOUR`. Rien n'est calculé côté serveur.
- Écritures : `POST /JETON/ajouter`, `/retirer`, `/joueur`, `/titre`, en JSON uniquement
  (une requête d'un autre site déclencherait un preflight CORS et serait bloquée).
- Chaque écriture se fait dans une transaction qui verrouille la partie (`SELECT … FOR UPDATE`) :
  deux joueurs qui tapent la même commune au même moment ne créent qu'un ajout.
- Retrait : seul le joueur qui a trouvé la commune (ou celui qui l'a reçue par fusion) peut la retirer ; le
  bouton × n'apparaît que sur ses lignes, et le serveur refuse les autres (403).
- Rien n'est supprimé : un retrait renseigne `game_communes.removed_event_id` et ajoute un événement
  `remove` sans joueur. Les événements d'une même saisie partagent leur horodatage, ce qui sert au
  comptage de la limite horaire.

## Données

- Communes et populations : INSEE, Code officiel géographique 2026 et populations de référence 2023
  (Mayotte : 2017), via [etalab/decoupage-administratif](https://github.com/etalab/decoupage-administratif).
- Positions : centres-villes [GeoNames](https://www.geonames.org) (CC BY 4.0, villes de plus de 1 000 habitants, via
  [lutangar/cities.json](https://github.com/lutangar/cities.json)), gardés seulement s'ils tombent dans le contour de la commune ;
  sinon centre du contour IGN Admin Express 2018.
- Fond de carte : IGN Admin Express 2018, via [gregoiredavid/france-geojson](https://github.com/gregoiredavid/france-geojson).
- Surfaces : calculées par `outils/surfaces.py` sur ces contours (projection azimutale équivalente de Lambert sur
  l'ellipsoïde GRS80, J. P. Snyder, *Map Projections — A Working Manual*, USGS PP 1395, 1987,
  https://doi.org/10.3133/pp1395), en hectares, 7ᵉ champ de chaque commune dans `data/communes.json`.
  Écart de l'ordre de 1 à 3 % avec les surfaces officielles (contours simplifiés).
  Dans le jeu (compteur, classement, PDF, tri par surface), seule la métropole compte, Corse comprise :
  les communes d'outre-mer valent 0 et passent en fin de tri. Le pourcentage est rapporté à la surface
  de toutes les communes de métropole (environ 549 000 km² avec ces contours). Les communes rétablies
  depuis 2018 n'ont pas de contour 2018 : surface et forme données par `outils/defusion.py` (voir plus bas) ;
  sans lui, surface inconnue (`null`), comptée 0.
- Formes des communes (`data/formes/`, 102 fichiers, 11 Mo, 2,4 Mo compressés) : contours IGN Admin Express 2018
  convertis en topologie (arcs partagés entre voisines, simplifiés une seule fois, Douglas-Peucker) par `outils/formes.py`.
  Vue d'ensemble : tolérance 0,3 unité de carte (4,3 Mo, 1,45 Mo compressé) ; détail par département : 0,06 (54 ko compressés au plus).
  Les arcs d'une commune qui perdrait plus de 30 % de sa surface sont affinés. Les communes fusionnées depuis 2018
  sont regroupées sous leur code 2026.
- `assets/d3.min.js` : d3 7.9.0 (licence ISC, `assets/d3-LICENSE.txt`), servi localement pour le zoom.
- Saisie : une frappe au clavier hors de tout champ (après un clic sur la carte, un onglet…) va dans le champ
  de la commune ; les autres champs, les raccourcis (Ctrl, Alt, Cmd) et Espace/Entrée sur un bouton ne sont pas
  détournés. Après un ajout, la carte ne bouge pas si l'une des communes ajoutées est déjà nettement dans le
  cadre ; sinon elle va sur la plus peuplée.
- Sources et licences : repliées derrière le bouton « Sources des données » en bas de la colonne.
- Export PDF : `assets/jspdf.umd.min.js` (jsPDF 4.2.1, licence MIT, `assets/jspdf-LICENSE.txt`) et polices
  Barlow / Barlow Condensed (`assets/fonts/`, licence OFL), chargés seulement au premier export.
  QR code : `assets/qrcodegen.js`, bibliothèque de Project Nayuki (licence MIT, en-tête du fichier),
  compilée depuis https://github.com/nayuki/QR-Code-generator ; correction d'erreur niveau M (ISO/IEC 18004).
  `data/carte-pdf.json` contient les traits de la carte imprimée (contour du pays, limites de régions et de départements).
- Voisinage (`data/voisins.json`, 300 ko, 160 ko compressés) : `outils/voisins.py`. Deux communes de métropole sont
  voisines si leurs contours 2018 partagent au moins un segment (les contours, simplifiés par Mapshaper en gardant la
  topologie, ont des frontières communes identiques) ; un simple point de contact ne compte pas. 101 772 paires ;
  sans voisine : les îles. Chargé à la première ouverture du palmarès.

Mise à jour annuelle (nouvelles populations en décembre) :
`python3 outils/build_data.py data <decoupage-administratif/sources> <france-geojson> <cities.json>`
(voir son en-tête) régénère `data/communes.json`, `data/carte.json`, `data/carte-pdf.json`, `data/formes/`
et `data/voisins.json`, puis `python3 outils/communes_sql.py data/communes.json sql/communes.sql`
régénère le référentiel. Ensuite, pour chaque département où des communes ont été rétablies depuis 2018,
`python3 outils/defusion.py data <communes-du-département.geojson> <codes>` (voir son en-tête) leur donne une forme
en découpant la commune 2018 qui les contenait. Fait le 16 novembre 2026 pour les 7 communes concernées, avec les
GeoJSON de geo.api.gouv.fr :
- Vendée : `python3 outils/defusion.py data communes-85.json 85165 85212` (L'Oie, Sainte-Florence ;
  Essarts-en-Bocage découpée) ;
- Calvados : `python3 outils/defusion.py data communes-14.json 14666` (Sannerville ; Troarn découpée) ;
- Cantal : `python3 outils/defusion.py data communes-15.json 15031 15035 15047 15171` (Celles, Chalinargues,
  Chavagnac, Sainte-Anastasie ; Neussargues-Moissac découpée).

Réimporter `communes.sql` met à jour les communes existantes et ajoute les nouvelles ;
les communes disparues restent dans la table, car l'historique des parties y fait référence.
