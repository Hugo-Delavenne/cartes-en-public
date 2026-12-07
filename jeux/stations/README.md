# Stations en commun

> **Dans Cartes en commun** (octobre 2026) : ce jeu est le dossier `jeux/stations`
> (cartes « Stations · Île-de-France » et « Stations · Marseille » de l'accueil) ; l'installation, les adresses et
> l'administration (`/admin/CLE/stations`) sont décrites dans le `README.md` à la racine du site. Le serveur et l'interface
> sont ceux du moteur commun (`noyau/moteur.php`, `commun/partie.js`) ; restent propres au jeu : `jeu.php` (réglages qui
> remplacent ceux de `functions.php` : `limite.jour` pour `LIMIT_PER_HOUR`, `variantes` pour `RESEAUX`, `version` pour
> `$assetVersion`), `serveur.php` (référentiel), `assets/jeu.js` (lignes, familles, quêtes), `assets/carte.js`,
> `assets/style.css`, `lang/`. Les textes d'un réseau restent des clés `cle@marseille`. Les sections du chapitre
> « Installation » et « Réglages » ci-dessous ne valent plus ; les données et les règles des noms, si. Limite de noms : avec
> ou sans réserve depuis novembre 2026, comme les autres jeux (« Limite de noms » dans le `README.md` à la racine).

Le site s'appelle « Stations en commun » ; la base de données et les fichiers gardent le nom `gares_en_commun`.

Quiz collaboratif : nommer à plusieurs les gares et stations d'un réseau sur une carte partagée. Deux réseaux, choisis à
la création de la partie (même site, mêmes adresses `/JETON`) :

- **Paris et l'Île-de-France** : 1 019 noms (métro, RER, Transilien, tramway, CDGVAL, Orlyval, funiculaire, câble C1,
  plus les gares en chantier du Grand Paris Express et des prolongements du T1 et du T13) ;
- **Marseille et sa métropole** : 122 noms (métro M1 et M2, tramway T1 à T3, tram d'Aubagne, gares TER de la Métropole
  Aix-Marseille-Provence, plus les 11 stations en chantier du Val'Tram). Voir « Version marseillaise » plus bas.

PHP 7.3+ (aucune syntaxe PHP 8), mysqli avec `mysqlnd` et `mbstring`, MySQL 5.7+ ou MariaDB 10.2+ (InnoDB),
Apache avec `mod_rewrite`. Aucune bibliothèque JavaScript externe.

## Installation

1. **Base** : créer la base `gares_en_commun`, comme pour les autres sites :
   `CREATE DATABASE gares_en_commun CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`
   Elle doit être connue de `db.php` (le site l'ouvre par `db('gares_en_commun')`).
   Autre nom : changer `DB_NAME` en haut de `functions.php`.
2. **Tables** : dans phpMyAdmin, base sélectionnée, onglet **SQL** : coller `sql/setup.sql` et exécuter.
   Puis onglet **Importer** : `sql/noms.sql`, puis `sql/noms-marseille.sql`. Vérification : `SELECT COUNT(*) FROM noms;`
   donne 1141 sur une installation neuve (1019 + 122) ; davantage sur une base plus ancienne, où les noms fondus dans d'autres restent dans la table.
3. **Fichiers** : copier tout le contenu de l'archive à la racine du vhost, `.htaccess` compris (fichier caché).
   Apache doit autoriser les `.htaccess` (`AllowOverride All`).
4. **Tests rapides** :
   - `/functions.php` et `/lang/fr.php` doivent renvoyer 403 (le `.htaccess` est lu) ;
   - `/nimportequoi` doit afficher la page « Partie introuvable » du site.

## Réglages (`functions.php`)

| Constante | Défaut | Rôle |
|---|---|---|
| `LIMIT_PER_HOUR` | `10` | noms validés par joueur entre xx:00 et xx:59 : valeur proposée à la création d'une partie, et limite des parties sans réglage propre ; `0` = pas de limite |
| `MAX_LIMIT_CHOICE` | `1000` | plus grande limite par heure qu'on peut choisir à la création (`0`, pas de limite, reste possible) |
| `MAX_GAMES_PER_HOUR` | `10` | parties créées sur tout le site entre xx:00 et xx:59 ; `0` = pas de limite |
| `PALETTE_SIZE` | `32` | nombre de couleurs, donc de joueurs par partie (couleurs dans `PALETTE`, `assets/app.js`) |
| `MAX_PSEUDO`, `MAX_TITLE` | `30`, `80` | longueurs maximales |

La limite d'une partie est choisie à sa création (champ de l'accueil) et enregistrée dans la partie. Pour la changer
ensuite : dans phpMyAdmin, table `games`, colonne `limit_per_hour` de la ligne de la partie
(repérée par son `token`) : vide (NULL) = `LIMIT_PER_HOUR`, `0` = aucune limite, sinon ce nombre. Le changement vaut
dès la saisie suivante.

Après une modification de `assets/` ou `data/`, incrémenter `$assetVersion` dans `index.php` (cache navigateur).

## Base de données

| Table | Rôle |
|---|---|
| `games` | une partie : jeton de 8 caractères, titre, limite propre, date de création |
| `players` | un joueur d'une partie : secret (cookie), couleur, pseudo, `merged_into` (repris depuis un autre appareil) |
| `noms` | référentiel des noms (identifiant stable, nom), importé depuis `sql/noms.sql` |
| `events` | ajouts (`kind` = 1, avec le joueur) et retraits (`kind` = 2, sans joueur) ; rien n'est jamais supprimé, l'état d'un nom est donné par son dernier événement |

Supprimer une ligne de `games` supprime ses joueurs et ses événements (clés étrangères en cascade).

## Fonctionnement

- `POST /` crée une partie (jeton `[A-Za-z0-9_-]{8}`, `random_bytes(6)`) avec la limite par heure choisie (champ
  `limite`, entier de 0 à `MAX_LIMIT_CHOICE` ; absent : `LIMIT_PER_HOUR`) et redirige vers `/JETON`.
  Au plus `MAX_GAMES_PER_HOUR` créations par heure pleine sur tout le site (verrou nommé `GET_LOCK`).
- Un joueur = un cookie `gec_JETON` (HttpOnly, limité au chemin de la partie), créé au premier nom, au premier pseudo
  ou au premier choix de couleur. Couleur et pseudo sont uniques dans une partie (pseudo comparé sans casse ni accents).
  Un joueur sans aucun nom ne garde ni sa couleur ni son pseudo : un autre peut les prendre.
- **Saisie** : le navigateur garde le référentiel (`data/gares.json`) et transforme ce qui est tapé en identifiant.
  Il faut le nom exact, mais la casse, les accents, les tirets, les espaces, les apostrophes, les points et les
  parenthèses sont ignorés, et « St » / « Ste » valent « Saint » / « Sainte » (« montparnasse bienvenue » marche,
  « Montparnasse » non). Le sous-titre entre parenthèses est facultatif et jamais affiché.
- **Un nom = toutes les gares qui portent ce nom** : « Gare du Nord » valide d'un coup les lignes 4, 5, B, D, H et K ;
  les homonymes éloignés (Malesherbes, Saint-Fargeau) comptent pour un nom. Quand deux lignes donnent des noms
  différents au même pôle (Saint-Lazare, Gare Saint-Lazare, Haussmann Saint-Lazare), ce sont des noms distincts.
- Compteurs sous la saisie, en grand et centrés : stations trouvées et lignes complètes. Les onglets Stations,
  Joueurs et Quêtes affichent le nombre de noms, de joueurs du classement et de quêtes accomplies.
- Champ de saisie en plaque de station émaillée, texte centré ; quand la limite horaire est atteinte, il est grisé et désactivé
  jusqu'à l'heure suivante (il affiche l'heure du prochain nom).
- Nom déjà trouvé : le message dit par qui et quand, et la carte le montre.
- Retrait : seul le joueur qui a trouvé un nom (ou celui qui l'a reçu par fusion) peut le retirer (bouton ×).
  Un retrait ne rend pas la saisie à la limite horaire.
- **Stations** (liste) : tris (récentes, anciennes, A → Z, nombre de lignes, longueur), filtres par ligne et par joueur.
  Survol = la gare est entourée sur la carte ; clic = la carte va dessus.
- **Joueurs** : pseudo, couleur, classement par noms ou par arrêts. Survol d'un joueur = la carte ne
  montre que ses gares ; clic = filtre gardé, avec une pastille « Seulement … » sur la carte.
- **Autre appareil** : chaque joueur a un code de 8 caractères (dérivé de son secret) et un lien personnel
  `/JETON?code=XXXX-XXXX`. Entrer le code d'un joueur sur un autre appareil y reprend ce joueur ; le joueur qui
  jouait sur cet appareil lui est fusionné (ses noms passent au joueur repris, ses saisies de l'heure s'ajoutent à la
  limite, sa couleur et son pseudo sont libérés). La page retire le code de la barre d'adresse.
- **Quêtes** : une par ligne (53, rangées par mode), plus des familles de noms (Portes — sauf les stations sans rapport avec les portes de Paris : Porte de Rungis et Porte de l'Essonne, voir `PORTES_HORS_PARIS` dans `assets/app.js` —, Gares, Mairies,
  Aéroports, Hors Île-de-France, Futures gares). Une quête accomplie s'annonce par une notification. Clic sur une
  quête : liste des noms trouvés qui la valident. Pour une quête de ligne, la carte se cadre en plus sur la ligne ; les
  autres lignes passent en retrait et seules les gares de la ligne restent affichées (pas pour les familles : ce
  serait donner les réponses). Une seule quête ouverte à la fois ; elle se ferme par un
  second clic, par la pastille × en haut à gauche de la carte, ou en changeant d'onglet.
  Pour un nom porté par plusieurs gares éloignées (Malesherbes, Saint-Fargeau, Aéroport d'Orly), seule la gare de la
  ligne de la quête compte (champ `pl` de `data/gares.json` : lignes de chaque endroit).
  Option « Annonce épique » (case en bas de l'onglet Quêtes, gardée dans le navigateur, cochée par défaut, la décocher est retenu) : quand
  une ligne est remplie (pas les familles), par n'importe quel joueur, une bande sombre traverse l'écran et « LIGNE
  REMPLIE » s'affiche en grand, doré, avec le nom de la ligne, à la manière de la mort d'un boss dans Dark Souls (5,6 s ;
  plusieurs lignes à la suite si besoin ; cocher la case montre un aperçu).
- **Carte** (`assets/carte.js`, `<canvas>`) : lignes aux couleurs officielles, gares trouvées en grosses pastilles à la
  couleur du joueur (avec un halo), gares non trouvées en petits points blancs, chantiers en pointillés.
  Les noms des gares trouvées s'écrivent au zoom quand ils ne se chevauchent pas. Zoom à la molette, au pincement,
  par double-clic ou avec les boutons ; rejeu (▶) ; plein écran (⤢). Survol d'une gare trouvée : son nom, ses lignes,
  qui l'a trouvée. Nouveau nom (le sien ou celui d'un autre) : la pastille surgit, trois ondes partent et le nom
  s'affiche 3 s dans une étiquette à la couleur du joueur. La caméra ne peut pas sortir du cadre des gares et on ne
  peut pas dézoomer au-delà de la vue d'ensemble. Sur téléphone, carte dézoomée, un glissement vertical fait défiler
  la page (`touch-action: pan-y`) ; dès qu'on a zoomé, il déplace la carte.
- **Voies partagées** (`outils/faisceaux.py`) : quand plusieurs lignes empruntent les mêmes voies (tracés IDFM à moins
  de 30 m et parallèles sur au moins 300 m : E et P, D et R, B et K, A et L, B/D/H/K vers Gare du Nord…), elles sont
  dessinées côte à côte. Le couloir fait la largeur de sa ligne la plus large × (1 + 0,3 (n − 1)), plafonnée à × 2,2,
  et chacune des n lignes en prend 1/n. Ordre dans le couloir : ordre fixe des lignes, de gauche à droite dans le sens
  de la première ligne du couloir orientée vers l'extérieur de Paris (ou dans le sens inverse des aiguilles d'une
  montre si elle tourne autour de Paris). Les décalages sont en pixels : ils restent lisibles à tous les zooms.
- **Loupe** : la carte est déformée autour du centre de Paris (`outils/loupe.py`) : les directions vues du centre sont
  exactes, les distances non. f(r) = r / (1 + (r/4 km)²)^0,29, normalisée : linéaire dans Paris, puis comme r^0,42.
- Synchronisation : `GET /JETON/etat?apres=N` toutes les 2 s (en pause quand l'onglet est caché).
- Écritures : `POST /JETON/ajouter`, `/retirer`, `/joueur`, `/titre`, `/code`, en JSON uniquement (une requête d'un
  autre site déclencherait un preflight CORS et serait bloquée). Chaque écriture se fait dans une transaction qui
  verrouille la partie (`SELECT … FOR UPDATE`) : deux joueurs qui tapent le même nom au même moment ne créent qu'un ajout.
- Sécurité : requêtes préparées partout, identifiants vérifiés contre la partie, textes nettoyés (UTF-8, caractères de
  contrôle), en-tête `Content-Security-Policy` strict (aucun script ni style en ligne), `noindex`.
- **Langue** : français par défaut, anglais au choix (bouton en haut du menu, cookie `gec_lang`). Tous les textes
  sont dans `lang/fr.php` et `lang/en.php` ; les clés `js` sont envoyées au navigateur. Les noms de stations restent
  en français.
- **Thème** : clair ou sombre selon le réglage du système, carte comprise. Mêmes tons que le site des communes
  (gris bleutés, rouge de signalisation, bleu de plaque ; polices Barlow si elles sont installées, sinon proches).
- **Mise en page** : sur ordinateur, menu à gauche et carte à droite ; sur téléphone, de haut en bas : nom de la
  partie, compteurs et saisie, puis la carte, puis la liste, les joueurs et les quêtes. Pseudo, couleur
  et « Autre appareil » sont sous le nom de la partie.
- **Aperçu des liens** (Discord, WhatsApp, Telegram, Slack, Signal, Messenger, iMessage, X, Mastodon…) : balises
  Open Graph et Twitter dans la page (`meta_apercu()` dans `functions.php`). Titre de la partie, et le score en
  description : « 12 stations sur 1 019 · 3 lignes complètes sur 53 », compté par le serveur comme dans la page
  (`game_score()`). Aucun joueur n'y figure. Pas d'image ; liseré rouge sur Discord (`theme-color`). Les messageries gardent l'aperçu en cache : il montre
  le score du moment où le lien a été collé. Les robots n'ont pas de cookie, l'aperçu est donc en français.
- Pas d'export PDF pour l'instant.

## Administration

Page `https://SITE/admin/CLE`, avec `CLE` = `ADMIN_KEY` de `functions.php`. Toutes les parties,
de la plus récente à la plus ancienne (titre, lien, date, limite, score), et pour chaque joueur : nom (pseudo ou
« Joueur N » comme dans la page), stations, date d'arrivée, code « Autre appareil » et lien personnel
`/JETON?code=XXXX-XXXX` (ouvre la partie sous ce joueur). Un joueur fusionné est grisé : son code mène au joueur qui
l'a reçu. Deux modifications possibles. Fusion de joueurs : « Fusionner X dans Y » (case de confirmation), comme
« Autre appareil » : les noms de X comptent pour Y, le code et les appareils de X mènent à Y, son pseudo et sa
couleur sont libérés ; pas d'annulation depuis la page. Limite horaire de chaque partie (champ « Limite par heure », 0 à
`MAX_LIMIT_CHOICE`, 0 = pas de limite), prise en compte par les joueurs au rafraîchissement suivant (quelques
secondes). Une partie sans réglage propre suit `LIMIT_PER_HOUR` ; l'enregistrer fixe sa valeur. Sans la bonne clé, la page répond 404 comme une adresse inconnue. Changer `ADMIN_KEY` coupe l'ancien
accès ; chaîne vide : page désactivée. Quiconque a l'adresse complète peut jouer à la place de n'importe quel joueur.

## Version marseillaise

Choisie à la création (`reseau` = `marseille`, colonne `games.reseau`, fixée ensuite). Fichiers : `data/gares-marseille.json`,
`data/carte-marseille.json`, noms n° 20001 et suivants dans la même table `noms` (`sql/noms-marseille.sql`). Une partie
n'accepte que les noms de son réseau. Textes propres à un réseau : clé `cle@marseille` dans `lang/*.php` (côté serveur
`tr()`, côté navigateur `T()`) ; familles de noms : `FAMILLES_MARSEILLE` dans `assets/app.js` (Saints, Hors de Marseille,
Val'Tram).

Régénération : `python3 outils/build_marseille.py <sources> .`, avec dans `<sources>` :

| Fichier | Origine |
|---|---|
| `gtfs/` | GTFS « Référentiel complet (tous les réseaux) » de la Métropole Aix-Marseille-Provence (transport.data.gouv.fr), décompressé |
| `gares-sncf.csv` | SNCF, « Gares de voyageurs » (data.sncf.com, export CSV) |
| `osm.geojson` | overpass-turbo : étang de Berre, chantiers, gares et arrêts de tram (requête ci-dessous) |
| `dep-13.json` | contours des communes des Bouches-du-Rhône (site des communes) |

```
[out:json][timeout:120][bbox:43.20,4.90,43.60,5.70];
(
  relation["natural"="water"]["name"="Étang de Berre"];
  way["railway"="construction"];
  way["construction:railway"];
  node["railway"~"^(station|halt|tram_stop)$"];
);
out geom;
```

Règles :

- **Lignes** (`manuel/marseille/lignes.json`) : M1, M2, T1, T2, T3 lus dans le GTFS (noms, couleurs, tracés de la RTM) ;
  tram d'Aubagne tenu à la main (ligne sans aucune course dans le GTFS d'octobre 2026 : stations de Wikipédia, positions
  OpenStreetMap, tracé lissé par les stations) ; cinq axes TER coupés à la limite de la Métropole (gares dans l'ordre,
  tracés pris dans les formes GTFS des courses TER entre gares consécutives). Les noms courts (Aix, Ciotat, Côte Bleue,
  Miramas, Aix TGV) et les couleurs des axes TER sont choisis pour le jeu : le TER Zou ! ne numérote pas ses lignes et le
  GTFS leur donne la même couleur.
- **Noms** : RTM (GTFS) pour le métro et le tram ; SNCF (« Gares de voyageurs ») pour les gares TER, les noms TER du GTFS
  étant tronqués (« TGV », « Salon », « Aéroport Marseille P »…). Même nom = même station, comme à Paris : Arenc
  Euroméditerranée (tram et TER), Aubagne (gare SNCF et tram, qui accepte aussi « Gare d'Aubagne »).
- **Périmètre** : gares des 92 communes de la Métropole (Arles, Tarascon, Saint-Martin-de-Crau, Orgon exclues).
- **À venir** (`manuel/marseille/futur.json`) : Val'Tram, prolongement du tram d'Aubagne vers La Bouilladisse, 11 stations
  aux noms provisoires d'OpenStreetMap (à confirmer à l'ouverture, annoncée début 2027). Pas d'autre projet : aucun nom
  de station publié pour le T3 vers La Castellane et La Rouvière ni pour le prolongement du M2.
- **Carte** : loupe centrée sur le Vieux-Port ; communes des Bouches-du-Rhône (celles de la Métropole en clair) ; étang
  de Berre. Les contours de `dep-13.json` sont recalés par une transformation propre (`AFF13` dans
  `outils/build_marseille.py`), ajustée sur les gares SNCF du département ; celle de `outils/build.py` est fausse de
  plusieurs kilomètres à Marseille. Le fichier SNCF place La Barasse en 13011 au lieu de 13211 : corrigé dans le script.
- Compte rendu : `manuel/marseille/rapport.md`. Identifiants stables : `manuel/marseille/ids.json`.

## Données (`outils/`, `manuel/`)

Tout est régénéré par `python3 outils/build.py <dossier des sources> .` (Python 3, `numpy` et `scipy`), lancé à la racine du
site. Il écrit `data/gares.json`, `data/carte.json`, `sql/noms.sql`, complète `manuel/ids.json` et écrit
`manuel/rapport.md` (comptes, homonymes, pôles à plusieurs noms, noms à vérifier). Ensuite : réimporter
`sql/noms.sql` (met à jour les noms et ajoute les nouveaux ; rien n'est supprimé) et incrémenter `$assetVersion`.

Noms acceptés : tous les noms officiels d'une gare, quelle que soit la source, et rien d'autre. Pour chaque arrêt :
le nom d'« Arrêts et lignes » ; dans « Emplacement des gares », le nom de la gare (`nom_gares`, avec son sous-titre
`nom_so_gar`, facultatif : « Denfert-Rochereau (Colonel Rol Tanguy) »), le nom de la zone d'arrêt (`nom_zda`) et celui
de la zone de correspondance (`nom_zdc`). Pas les noms des arrêts de bus voisins. Écartés : un nom qui est déjà celui
d'une autre gare, et un nom que plusieurs gares revendiquent (nom d'un pôle), sauf si une seule a un nom qui commence
par lui. Dans `manuel/noms.json` : `refuser` liste les noms périmés (« Porte de Thiais » pour Chevilly-Larue, « Porte
d'Asnières » pour Marguerite Long ; refusés sous toutes leurs formes), `renommer` remplace un nom affiché par le nom
de la gare (« Gare de Bellevue » → « Bellevue », « Aéroport CDG 1 (Terminal 3) - RER » → « Aéroport Charles de Gaulle
1 » ; l'ancien reste accepté). Tout est listé dans `manuel/rapport.md` (« Autres noms officiels », avec la source de
chaque nom). Sous-titres officiels : un nom d'arrêt fait du nom de la gare suivi de son sous-titre (champ `nom_so_gar` d'« Emplacement
des gares », au même pôle) prend le sous-titre entre parenthèses, donc facultatif et jamais affiché : « Porte de Clichy -
Tribunal de Paris » (T3b) est « Porte de Clichy », comme le métro ; « Champ de Mars Tour Eiffel » s'affiche « Champ de
Mars ». Voir `sous_titre_officiel()` dans `outils/build_gares.py` et `sql/maj21.sql`. Un nom renommé garde son identifiant : ajouter la nouvelle clé dans `manuel/ids.json` avec le même numéro.
Un nom qui disparaît en se fondant dans un autre (deux gares qui prennent le même nom) demande une migration des
parties : voir `sql/maj17.sql` (n° 9 « Aéroport Charles de Gaulle 2 TGV » fondu dans le n° 8) ; en attendant, la page
et le score ignorent ses événements.

Sources attendues dans le dossier des sources :

| Fichier | Origine |
|---|---|
| `arrets-lignes.csv` | IDFM, « Arrêts et lignes associées » (data.gouv.fr) |
| `emplacement-des-gares-idf.geojson` | IDFM, « Emplacement des gares IdF » (PRIM) |
| `traces-du-reseau-ferre-idf.geojson` | IDFM, « Tracés du réseau de transport ferré d'Île-de-France », Licence Ouverte 2.0 |
| `export-1.geojson` | OpenStreetMap (ODbL) via overpass-turbo : gares et lignes en chantier |
| `export-2.geojson` | OpenStreetMap (ODbL) via overpass-turbo : Seine, Marne, Oise |
| `dep-XX.json` (75, 77, 78, 91–95, 02, 27, 28, 45, 60) | contours IGN Admin Express 2018, repris de `data/formes/` du site des communes |

- Bus, T Zen et TER sont exclus ; les gares hors Île-de-France desservies par les lignes IDFM sont gardées.
- `manuel/futur.json` : gares pas encore ouvertes (lignes 15 à 18, prolongements du T1 vers Colombes et du T13 vers
  Achères), avec leurs sources. Positions : point OpenStreetMap, gare existante, ou estimation (marquée `estime`).
  Noms à confirmer marqués `verifier`. Une gare qui apparaît dans `arrets-lignes.csv` est traitée comme ouverte ;
  une ligne entièrement ouverte peut être retirée du fichier.
- `manuel/ids.json` : identifiant stable de chaque nom (clé normalisée → numéro). Ne jamais renuméroter : les parties
  en cours y font référence. Si un nom change officiellement, remplacer l'ancienne clé par la nouvelle en gardant
  le numéro.
- Couleurs des lignes : `colourweb_hexa` des tracés IDFM ; lignes 15 à 18 : `manuel/futur.json`.
- Projection : Lambert-93 (EPSG:2154), formules de J. P. Snyder, *Map Projections — A Working Manual*,
  USGS PP 1395, 1987, https://doi.org/10.3133/pp1395, puis la loupe. Les contours du site des communes sont
  ramenés en Lambert-93 par une transformation affine ajustée sur les communes qui contiennent des gares
  (94 % des gares tombent dans leur commune ; les autres sont sur une limite).
- Idée de la loupe : M. Sarkar, M. H. Brown, « Graphical Fisheye Views of Graphs », CHI 1992 ; ici elle est fixe.
