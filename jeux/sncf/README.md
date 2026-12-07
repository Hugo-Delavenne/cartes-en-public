# SNCF en commun

> **Dans Cartes en commun** (octobre 2026) : ce jeu est le dossier `jeux/sncf` ;
> l'installation, les adresses et l'administration (`/admin/CLE/sncf`) sont décrites dans le `README.md` à la racine du
> site. Le serveur et l'interface sont ceux du moteur commun (`noyau/moteur.php`, `commun/partie.js`) ; restent propres au
> jeu : `jeu.php` (réglages qui remplacent ceux de `functions.php` : `limite.jour`, `limite.nuit`, `limite.plafond`,
> `limite.creuses` pour `LIMIT_PER_HOUR`, `LIMIT_NIGHT`, `LIMIT_CAP`, `NIGHT_*` ; `version` pour `$assetVersion`),
> `serveur.php` (référentiel), `assets/jeu.js` (lignes, départements, régions, familles, quêtes), `assets/carte.js`,
> `lang/`. Les sections « Installation » et « Réglages » ci-dessous ne valent plus ; la réserve, les données et les règles
> des noms, si (`name_credit()` est dans `noyau/moteur.php`, `reserve()` dans `commun/partie.js`).

Quiz collaboratif : nommer à plusieurs toutes les gares SNCF de France où s'arrêtent TER, Intercités et TGV, sur une
carte partagée. Interface et serveur repris de Stations en commun, fond de carte
tiré des contours de Communes en commun.

PHP 7.3+ (aucune syntaxe PHP 8), mysqli avec `mysqlnd` et `mbstring`, MySQL 5.7+ ou MariaDB 10.2+ (InnoDB),
Apache avec `mod_rewrite`. Aucune bibliothèque JavaScript externe.

## Installation

1. **Base** : créer la base `sncf_en_commun`, comme pour les autres sites :
   `CREATE DATABASE sncf_en_commun CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`
   Elle doit être connue de `db.php` (le site l'ouvre par `db('sncf_en_commun')`).
   Autre nom : changer `DB_NAME` en haut de `functions.php`.
2. **Tables** : dans phpMyAdmin, base sélectionnée, onglet **Importer** : `sql/setup.sql`, puis `sql/noms.sql`.
   Base créée avant la mise à jour 5 : importer une fois `sql/maj-reserve.sql` (colonne `limit_cap`) ; avant la
   mise à jour 6 : `sql/maj-nuit.sql` (colonne `limit_night`), dans cet ordre.
   Pas de copier-coller dans l'onglet SQL : les retours à la ligne s'y perdent et les commentaires `--` avalent la
   requête. Vérification : `SELECT COUNT(*) FROM noms;` donne 2416.
3. **Clé d'administration** : remplacer `ADMIN_KEY` en haut de `functions.php` (clé générée pour l'archive) par la
   sienne, 16 caractères au moins.
4. **Fichiers** : copier tout le contenu de l'archive à la racine du vhost, `.htaccess` compris (fichier caché).
   Apache doit autoriser les `.htaccess` (`AllowOverride All`). Les dossiers `outils/`, `manuel/` et `sql/` peuvent
   rester sur le serveur : le `.htaccess` les interdit.
5. **Tests rapides** :
   - `/functions.php` et `/lang/fr.php` doivent renvoyer 403 (le `.htaccess` est lu) ;
   - `/nimportequoi` doit afficher la page « Partie introuvable » du site ;

## Réglages (`functions.php`)

| Constante | Défaut | Rôle |
|---|---|---|
| `LIMIT_PER_HOUR` | `15` | noms regagnés par joueur à chaque heure pleine (et réserve de départ) : valeur proposée à la création d'une partie, et réglage des parties sans valeur propre ; `0` = pas de limite |
| `LIMIT_NIGHT` | `5` | noms regagnés aux heures pleines des heures creuses, même rôle |
| `NIGHT_START`, `NIGHT_END`, `NIGHT_TZ` | `22`, `8`, `Europe/Paris` | heures creuses : heures pleines de 22:00 à 07:00, heure de Paris (changements d'heure compris) |
| `LIMIT_CAP` | `50` | réserve maximale de noms par joueur, même rôle ; jamais moins que `LIMIT_PER_HOUR` |
| `MAX_LIMIT_CHOICE`, `MAX_CAP_CHOICE` | `1000`, `10000` | plus grands gains par heure et réserve qu'on peut choisir |
| `MAX_GAMES_PER_HOUR` | `10` | parties créées sur tout le site entre xx:00 et xx:59 ; `0` = pas de limite |
| `ADMIN_KEY` | (générée) | clé de la page d'administration ; chaîne vide : page désactivée |
| `PALETTE_SIZE` | `32` | nombre de couleurs, donc de joueurs par partie (couleurs dans `PALETTE`, `assets/app.js`) |
| `MAX_PSEUDO`, `MAX_TITLE` | `30`, `80` | longueurs maximales |

**Réserve de noms.** Chaque joueur part avec `gain` noms à la création de la partie (pas à son arrivée : qui arrive
tard trouve déjà une réserve remplie), en regagne `gain` à chaque heure pleine, seulement le gain de nuit aux heures
pleines de 22:00 à 07:00 (heure de Paris), et n'en garde jamais plus que la réserve maximale. Chaque nom validé en retire un ; un retrait ne le rend pas.
Les noms des joueurs fusionnés comptent pour le joueur repris. Réserve maximale = gain : limite par heure simple.
La réserve n'est pas stockée : `name_credit()` (`functions.php`) la recalcule depuis les événements, et `reserve()`
(`assets/app.js`) fait le même calcul dans la page. Les trois réglages sont choisis à la création et se changent dans
l'administration, qui recalcule alors les réserves comme si les nouveaux réglages avaient toujours valu (ou dans
phpMyAdmin, table `games`, colonnes `limit_per_hour`, `limit_night` et `limit_cap` : vide = valeur du site, `0` par
heure = aucune limite).

Après une modification de `assets/` ou `data/`, incrémenter `$assetVersion` dans `index.php` (cache navigateur).

## Base de données

| Table | Rôle |
|---|---|
| `games` | une partie : jeton de 8 caractères, titre, gain par heure et réserve maximale propres, date de création |
| `players` | un joueur d'une partie : secret (cookie), couleur, pseudo, `merged_into` (repris depuis un autre appareil) |
| `noms` | référentiel des noms (identifiant stable, nom), importé depuis `sql/noms.sql`, jamais vidé |
| `events` | ajouts (`kind` = 1, avec le joueur) et retraits (`kind` = 2, sans joueur) ; rien n'est jamais supprimé, l'état d'un nom est donné par son dernier événement |

Toutes les dates en UTC. Supprimer une ligne de `games` supprime ses joueurs et ses événements (clés étrangères).

## Fonctionnement

Routes, joueurs, codes « Autre appareil », fusion, réserve de noms, synchronisation (`GET /JETON/etat` toutes les 2 s),
écritures en JSON dans une transaction qui verrouille la partie, sécurité (CSP stricte, requêtes préparées, `noindex`) :
comme Stations en commun (commentaire en tête de `index.php` et de `functions.php`). Cookies : `sncf_JETON` (joueur,
limité au chemin de la partie) et `sncf_lang` (langue).

- **Saisie** : le navigateur garde le référentiel (`data/gares.json`) et transforme ce qui est tapé en identifiant.
  Il faut le nom exact, mais la casse, les accents, les tirets, les espaces, les apostrophes, les points et les
  parenthèses sont ignorés, et « St » / « Ste » valent « Saint » / « Sainte ». Pas de forme courte, sauf si une
  source officielle la donne (voir « Noms »).
- **Un nom = toutes les gares qui portent ce nom** : il les valide toutes, et le compteur de gares monte d'autant.
- **Compteurs** : gares trouvées (une gare par endroit), départements complets, lignes complètes. Aperçu des liens
  (Discord…) : « 12 gares sur 2 416 · 3 départements complets sur 92 · 1 ligne complète sur 159 », sans image.
- **Gares** (liste) : tris (récentes, anciennes, A → Z, nombre de lignes, longueur), filtres par région ou
  département, par ligne et par joueur ; sous chaque nom, son département et ses lignes.
- **Joueurs** : classement par gares ou par départements (ceux où le joueur a trouvé au moins une gare). Survol =
  la carte ne montre que ses gares ; clic = filtre gardé, pastille « Seulement … ».
- **Quêtes** : une par région, par département, par ligne du réseau ferré national (au moins 5 noms du jeu) et par
  famille (gares TGV hors des villes, aéroports). Sections repliables et filtre par région en haut de l'onglet. Une
  seule quête ouverte à la fois ; ouverte, elle liste les noms trouvés qui la valident. Quête de région, de
  département ou de ligne : la carte ne garde que ses gares, met les voies en retrait (la ligne de la quête en
  couleur, le département ou la région entourés) et se cadre dessus. Les familles ne touchent pas à la carte.
- **Titre des quêtes de ligne** : aucun nom de gare tant qu'elle n'est pas remplie. Badge (numéro), « ??? → ??? »
  dont chaque bout se dévoile quand sa gare extrême est trouvée, et les régions traversées dans l'ordre. Ligne
  remplie : son nom complet (officiel avec `lignes.csv`, sinon ses gares extrêmes), aussi en sous-titre de
  l'annonce. Filtre « Ligne » et infobulles : numéro et régions seulement.
- **Annonce épique**, pour tout le monde (pas d'option) : pour tout défi rempli, par n'importe quel joueur (« Ligne remplie », « Département rempli », « Région remplie », « Famille
  remplie »), à la manière de la mort d'un boss dans Dark Souls ; plusieurs défis à la suite si besoin.
- **Carte** (`assets/carte.js`, `<canvas>`) : départements, limites de régions, côtes et frontières ; voies exploitées
  du réseau ferré national ; barre d'échelle. Pas de contours des communes (retirés à la mise à jour 6). Gares pas trouvées en petits points (plus gros pour les grandes gares), gares trouvées en
  pastilles à la couleur du joueur, noms écrits au zoom quand ils tiennent. Zoom à la molette, au pincement, par
  double-clic ou avec les boutons ; vue d'ensemble ; plein écran ; rejeu. Nouveau nom : la pastille surgit, des
  ondes partent et le nom s'affiche 3 s. Sur téléphone, carte dézoomée, un glissement vertical fait défiler la page.
- **Langue** : français par défaut, anglais au choix (`lang/fr.php`, `lang/en.php`) ; les noms de gares restent en
  français. **Thème** clair ou sombre selon le système.

## Administration

Page `https://SITE/admin/CLE` (`CLE` = `ADMIN_KEY`) : toutes les parties (titre, lien, date, score), et pour chaque
joueur ses gares, son code et son lien personnel `/JETON?code=XXXX-XXXX`. Gain par heure et réserve maximale modifiables par partie ;
fusion de deux joueurs (case de confirmation, sans retour). Sans la bonne clé : 404 comme une adresse inconnue.

## Données (`outils/`, `manuel/`)

Tout est régénéré par `python3 outils/build.py <dossier des sources> .` (Python 3, numpy et scipy), lancé à la racine du
site. Il écrit `data/gares.json`, `data/carte.json`, `sql/noms.sql`, complète `manuel/ids.json` et
écrit `manuel/rapport.md` (comptes, périmètre, noms acceptés et écartés, lignes, positions à vérifier). Ensuite :
réimporter `sql/noms.sql` (met à jour les noms et ajoute les nouveaux ; rien n'est supprimé) et incrémenter
`$assetVersion`.

| Fichier du dossier des sources | Origine |
|---|---|
| `gares-de-voyageurs.csv` | SNCF, « Gares de voyageurs », export CSV (https://ressources.data.sncf.com/explore/dataset/gares-de-voyageurs/) |
| `liste-des-gares.csv` | SNCF Réseau, « Liste des gares », export CSV (https://ressources.data.sncf.com/explore/dataset/liste-des-gares/) |
| `formes-des-lignes-du-rfn.csv` | SNCF Réseau, « Fichier de formes des lignes du RFN », export CSV (https://ressources.data.sncf.com/explore/dataset/formes-des-lignes-du-rfn/) |
| `gtfs/` | SNCF Voyageurs, « Horaires SNCF », GTFS décompressé (https://www.data.gouv.fr/datasets/horaires-sncf), ODbL |
| `formes/` | `communes.json` et `dep-XX.json` du site Communes en commun (IGN Admin Express) : fond des départements, calage et vérification des positions (plus affichés commune par commune) |
| `lignes.csv` (facultatif) | noms officiels des lignes : colonnes `CODE_LIGNE` et `LIB_LIGNE` |

Règles (décisions de l'utilisateur, octobre 2026) :

- **Périmètre** : une gare du fichier « Gares de voyageurs » est gardée si au moins un train (TER, Intercités, TGV,
  OUIGO, ICE, Lyria, tram-train…) s'y arrête pendant la période du GTFS. Le GTFS n'a ni le Transilien ni le RER : les
  gares qu'ils sont seuls à desservir sortent. Les arrêts du GTFS desservis par un train, absents du fichier SNCF,
  en France et à plus de 300 m de toute gare de ce fichier, sont ajoutés (ligne de Cerdagne, Montréjeau–Luchon…),
  sauf ceux du seul tram-train urbain de Mulhouse. Une gare hors Île-de-France sans train pendant la période (car
  seulement, ou rien) est gardée quand elle est en bout de ligne tracé : en partant d'une extrémité libre des voies
  dessinées et en suivant la voie tant qu'elle ne se divise pas, c'est la première gare rencontrée (Chinon,
  Malesherbes, Pointe de Grave, Viévola) ; au milieu d'une ligne (Gisors, Bellac…) ou loin des voies (Sarre-Union),
  elle reste dehors (`bouts_de_ligne()` dans `outils/build.py`). Exceptions dans `manuel/perimetre.json`
  (`ajouter` : lignes d'été Auray–Quiberon et Côte Fleurie, Monte-Carlo Country Club ; `retirer` : Monaco,
  Le Pont-de-Claix, remplacée par Pont-de-Claix l'Étoile).
- **Noms** : le nom affiché est celui du fichier SNCF, sans ce qui est entre parenthèses (« Cernay (Haut-Rhin) »
  s'affiche « Cernay » ; si deux gares gardées ont alors le même nom, il les valide toutes les deux). Sont aussi
  acceptés tous les noms des sources officielles : ceux du GTFS (noms des applis SNCF, formes courtes comprises :
  « Salon », « Nice-Ville ») et ceux de la liste des gares de SNCF Réseau (« Dijon-Ville », « Paris-Nord »). Sont
  écartés : les noms abrégés ou coupés par la longueur du champ (« Paris Bercy Bourg. Pays d'Auv. »,
  « Vitrolles Aéroport Marseille P »), un nom qui est celui d'une autre gare, un nom revendiqué par plusieurs gares,
  et les noms de `manuel/noms.json` (`refuser`). Tout est listé dans `manuel/rapport.md`.
- **Identifiants** : `manuel/ids.json` (nom affiché normalisé → numéro). Ne jamais renuméroter. Une gare renommée
  garde son numéro : remplacer l'ancienne clé par la nouvelle avec le même numéro. Un nom qui disparaît des données
  reste dans la table `noms` ; la page et le score ignorent ses événements.
- **Lignes** : les lignes du réseau ferré national (code à 6 chiffres) qui portent au moins 5 noms du jeu, d'après la
  liste des gares de SNCF Réseau (une gare sur plusieurs lignes compte pour chacune). Badge : les 3 premiers chiffres.
  Nom (montré seulement une fois la ligne remplie) : celui de `lignes.csv` s'il est fourni, sinon les gares extrêmes
  de la ligne par point kilométrique. Champs `a` et `b` de `data/gares.json` : gares extrêmes ; `rt` : régions
  traversées. Couleurs
  choisies pour le jeu (le réseau n'en a pas d'officielles). Région d'une ligne : celle où sont la plupart de ses gares.
- **Voies** : seules les voies parcourues par des trains de voyageurs sont dessinées (`reseau_voyageurs()` dans
  `outils/build.py`). Pour chaque couple d'arrêts consécutifs d'une course du GTFS, le plus court chemin entre les
  deux gares le long des sections « EXPLOITE » du fichier de formes (lignes et raccordements, densifiées tous les
  70 m ; deux voies qui se touchent ou qui passent à une même gare se rejoignent ; un bout de voie isolé est relié à la
  voie la plus proche à moins de 1,1 km). Là où le fichier de formes a un trou, le chemin peut suivre la chaîne des
  points de la ligne dans la liste des gares (deux fois plus coûteuse) ; en dernier recours, deux arrêts consécutifs
  sont joints tout droit (ligne d'Arcachon, Douai – Somain – Valenciennes). Les gares étrangères sont reliées à
  l'extrémité de voie française qui y mène ; une gare gardée sans train est reliée à ses deux gares gardées les plus
  proches. Voies absentes du fichier de formes, tracées à la main en quelques points : `manuel/voies.json` (LGV
  Interconnexion Est). Le rapport donne les longueurs, les tronçons tout droit, les trajets longs à vérifier et les
  extrémités du réseau dessiné (aucune hors d'une gare ou de la frontière). Fret, voies de service et antennes sans
  gare ne sont pas dessinés.
- **Familles** : `manuel/familles.json` (noms des gares), titres dans `lang/*.php`.
- **Départements et régions** : code de commune du fichier SNCF (arrondissements de Paris, Lyon et Marseille compris),
  noms du Code officiel géographique 2025 (`outils/build.py`).
- **Positions** : Lambert-93 (EPSG:2154 ; J. P. Snyder, *Map Projections — A Working Manual*, USGS PP 1395, 1987,
  § 15, https://doi.org/10.3133/pp1395), puis une transformation affine vers les unités de la carte des communes
  (≈ 1,365 km), ajustée sur toutes les gares du fichier SNCF : 95,3 % tombent dans leur commune, les autres sont sur
  une limite ou portent le nom d'une commune voisine (liste dans le rapport). Les erreurs des fichiers officiels sont
  corrigées dans `manuel/corrections.json` (La Barasse : 13211, pas 13011).
