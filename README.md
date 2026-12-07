# Cartes en commun

Quiz collaboratifs sur carte, réunis sur un seul site. Sur l'accueil, on choisit une carte et on règle la limite de noms, puis on crée une partie et on envoie son adresse aux autres joueurs : chacun tape des noms (communes, stations, gares, restaurants…) qui se colorent sur la carte commune.

| Carte | Dossier | Base MySQL |
|---|---|---|
| Communes (France) | `jeux/communes` | `communes_en_commun` |
| Stations · Île-de-France, Stations · Marseille | `jeux/stations` | `gares_en_commun` |
| SNCF | `jeux/sncf` | `sncf_en_commun` |
| Japon | `jeux/japon` | `japon_en_commun` |
| Groland | `jeux/groland` | `groland_en_commun` |
| Restaurants (Paris) | `jeux/restaurants` | `restaurants_en_commun` |

Les données de chaque jeu sont déjà construites dans `jeux/<jeu>/data/` et `jeux/<jeu>/sql/` : il n'y a rien à télécharger pour faire tourner le site. Les scripts qui les ont produites sont dans `jeux/<jeu>/outils/`, avec leurs sources décrites dans le `README.md` de chaque jeu (les grosses données brutes, INSEE, OpenStreetMap…, ne sont pas dans le dépôt).

Configuration requise : PHP 7.3+, mysqli avec `mysqlnd` et `mbstring`, MySQL 5.7+ ou MariaDB 10.2+ (InnoDB), Apache avec `mod_rewrite`. Le site ne charge aucune bibliothèque JavaScript ni aucune police externe (d3 et jsPDF sont dans `commun/lib/`).

## Installer chez soi

1. **Fichiers** : cloner le dépôt dans le dossier du site (par exemple `/var/www/cartes`). Apache doit autoriser les `.htaccess` (`AllowOverride All`) : le `.htaccess` sert les fichiers publics, interdit le reste (dont `config.php` et `.git/`) et envoie toutes les adresses vers `index.php`.
2. **Bases** : créer une base par jeu (noms dans le tableau ci-dessus, dans `jeu.php` de chaque jeu), plus `cartes_en_commun` pour le portail (facultative), toutes en `utf8mb4` / `utf8mb4_unicode_ci` :
   `CREATE DATABASE communes_en_commun CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`
   Puis importer dans chacune `jeux/<jeu>/sql/setup.sql` et le fichier des noms du jeu (`communes.sql` ou `noms.sql`, plus `noms-marseille.sql` pour Stations), et `sql/portail.sql` dans la base du portail. Les fichiers `maj-*.sql` ne servent qu'à mettre à jour d'anciennes bases : inutiles pour une installation neuve.
3. **Connexion aux bases** : mettre l'hôte, l'utilisateur et le mot de passe MySQL dans `db.php`, à la racine (le `.htaccess` en interdit l'accès). Une fois rempli, ne pas le pousser sur un dépôt public : `git update-index --skip-worktree db.php` fait que git ignore ses modifications locales.
4. **`config.php`** : mettre l'adresse du site dans `SITE_URL` et, pour l'administration (`/admin/CLE`), une clé aléatoire dans `CLE_ADMIN` (vide : administration désactivée). Retirer de `JEUX` les jeux qu'on ne veut pas proposer.
5. **Apache** : un vhost ordinaire sur ce dossier, avec son certificat.
6. **Tests rapides** : `/config.php` et `/noyau/noyau.php` renvoient 403 ; `/nimportequoi` affiche « Partie introuvable » ; l'accueil crée une partie de chaque jeu.

Pour essayer sans Apache : `php -S 127.0.0.1:8000 index.php` dans le dossier du site (avec les bases MySQL et `db.php` en place).

## Adresses

- `/` : accueil (choix de la carte, réglages, création). `/?jeu=sncf` ou `/?jeu=stations.marseille` présélectionne une carte.
- `/JETON` : une partie, quel que soit son jeu. Un jeton (8 caractères) est unique sur tout le site.
- `/JETON/etat`, `/JETON/ajouter`… : requêtes de la page de partie, propres au moteur du jeu.
- `/JETON/orga/SECRET` : page d'organisateur de la partie (titre, limite, liens) ; voir « Partage d'une partie ».
- `/s/SPECTATEUR` : vue spectateur de la partie ; `/s/SPECTATEUR/etat` : son état.
- `/admin/CLE` : administration (liste des jeux) ; `/admin/CLE/<jeu>` : parties, joueurs, codes, liens personnels, liens d'organisateur et spectateur, limite, fusion de joueurs, pour un jeu.
- `/commun/…` : fichiers communs (style, polices, interface du moteur commun) ; `/jeux/<jeu>/assets/…` et `/jeux/<jeu>/data/…` : fichiers d'un jeu.

Le code garde la prise en charge d'« anciens domaines » (`ANCIENS_DOMAINES` dans `config.php`, `ancien_domaine` dans `jeu.php`, `noyau/portail.php`) : des domaines alias qui redirigent leurs parties vers `SITE_URL`. Sans `ancien_domaine` dans les `jeu.php`, elle ne fait rien.

## Licences des données

Les données des jeux viennent de sources ouvertes, dont les licences demandent de citer la source (le site les affiche dans « Sources des données », et le `README.md` de chaque jeu les détaille) :

- Communes : INSEE (via etalab/decoupage-administratif), contours IGN Admin Express, positions GeoNames (CC BY 4.0) ;
- Japon : 国土数値情報 (limites administratives N03) et populations du recensement ;
- Restaurants : OpenStreetMap (ODbL : attribution, et partage à l'identique des données dérivées) ;
- Stations, SNCF : sources propres à chaque jeu, en partie OpenStreetMap.

Le Groland est un pays imaginaire (Canal+) : la carte du jeu est redessinée d'après celle d'un livre, dont la photo n'est pas dans ce dépôt.

## Structure

```
index.php            routeur unique (anciens domaines, accueil, création, administration, parties)
config.php           réglages du site : adresse, base du portail, jeux proposés, anciens domaines, clé d'administration
.htaccess            fichiers servis (commun/, jeux/*/assets/, jeux/*/data/), fichiers interdits, le reste → index.php
sql/portail.sql      table parties de la base du portail
noyau/
  noyau.php          commun à tout : jeux (déclarations, jeu actif), langue, bases, réponses HTTP, vues, icônes
  portail.php        jetons : recherche du jeu d'une partie, enregistrement, nouveau jeton unique, anciens domaines
  moteur.php         moteur « noms » (Stations, SNCF, Restaurants) : parties, joueurs, codes, fusion, limite, état, admin
  territoires.php    moteur « territoires » (Communes, Japon) : la même chose pour les communes d'un pays
  lang/fr.php, en.php   textes communs (le jeu actif ajoute les siens)
  vues/              accueil, introuvable, administration ; partie et admin-jeu (moteur « noms ») ; territoires et
                     territoires-admin (moteur « territoires ») ; entete (en-tête commun) ; orga (page d'organisateur),
                     reglages (champs de la limite), partage (boutons et bandeau des liens), regles (fenêtre des règles)
commun/
  polices.css, polices/   Barlow et Barlow Condensed (OFL), servies par le site
  style.css          charte commune : accueil, colonne, onglets, listes, quêtes, boutons de carte, annonce épique, admin,
                     formes de champ de saisie « plaque » (Stations, SNCF) et « lame »
  partie.js          interface commune des jeux à moteur « noms » (voir son en-tête), vue spectateur comprise
  territoires.js, .css   interface du moteur « territoires » (carte d3, liste, quêtes, palmarès, PDF, rejeu)
  lib/               d3, jsPDF, QR code et polices TTF du PDF (moteur « territoires »)
  partage.js, .css   boutons « Copier », bandeaux du lien d'organisateur et de nouvelle version (tous les jeux)
  accueil.js         accueil : réglages du jeu choisi, langue
jeux/<jeu>/
  jeu.php            déclaration du jeu (réglages, voir plus bas)
  serveur.php        référentiel (moteur « noms ») ; un jeu à moteur « propre » y mettrait tout son code serveur
  lang/              textes propres au jeu
  assets/            carte.js (carte du jeu), jeu.js (ce qui est propre au jeu dans la page), style.css (ajouts) ;
                     pays.js (moteur « territoires » : quêtes et familles de noms du pays)
  data/              données servies (référentiel, fond de carte…)
  sql/, outils/, manuel/, README.md   construction des données et documentation du jeu (interdits au navigateur)
```

### Deux moteurs (et les jeux à moteur propre)

- **Moteur « noms »** (`noyau/moteur.php` et `commun/partie.js`) : Stations, SNCF et Restaurants. Les premiers jeux partageaient déjà le même serveur et la même interface, copiés de site en site. Le moteur réunit ce code commun. Chaque jeu ne fournit plus que :
  - sa déclaration `jeu.php` ;
  - son référentiel `serveur.php`, une fonction de 20 lignes qui donne les identifiants et les compteurs du score ;
  - `assets/jeu.js` : compteurs, filtres et tris de la liste, colonnes du classement, quêtes, messages ;
  - sa carte `assets/carte.js`, qui suit le contrat décrit en tête de `commun/partie.js` ;
  - ses textes et ses données.
- **Moteur « territoires »** (`noyau/territoires.php`, `commun/territoires.js` et `.css`, vues `territoires` et `territoires-admin`) : Communes en commun et Communes du Japon. Base à codes de communes (table `game_communes`), carte d3 avec formes, export PDF, palmarès. Ce qui est propre au pays est dans le jeu : réglage `territoire` de `jeu.php`, textes `territoire.*` de `lang/`, quêtes, familles de noms du palmarès et, s'il le faut, saisie et affichage propres dans `assets/pays.js`, données dans `data/`. Il remplace depuis novembre 2026 l'ancien moteur propre de Communes (`serveur.php`, `assets/app.js`), dont il reprend tout le comportement (vérifié page par page, carte, PDF et performances compris).
- **Moteur « propre »** : encore possible (`'moteur' => 'propre'`, tout le code serveur dans le `serveur.php` du jeu, fonctions `module_*` du contrat en tête de `index.php`), plus utilisé.

### Réglages d'un jeu (`jeu.php`)

Ils remplacent les constantes de l'ancien `functions.php` de chaque site.

| Clé | Rôle |
|---|---|
| `moteur` | `'noms'` (moteur commun), `'territoires'` (communes d'un pays) ou `'propre'` (le `serveur.php` du jeu fournit les fonctions `module_*`) |
| `territoire` | moteur « territoires » : `code` (expression des codes de communes), `abreviations` (développées dans les noms, dans l'ordre), `hors_surface` (départements dont la surface ne compte pas), `km_par_unite` (échelle de la carte), `cles` (clés de saisie dans la colonne `cles` de la base : Japon), `codes_deps` (`false` : départements affichés sans leur code), `pdf_qr` (place du QR code dans le PDF, en unités de carte, si le coin nord-est n'est pas vide) |
| `cache` | `true` : jeu absent de l'accueil, sauf avec `?jeu=<jeu>` ; ses parties marchent normalement |
| `groupe` | accueil : cartes des jeux de même groupe sous un titre (`accueil.groupe.<groupe>` de `noyau/lang/`), chacune sous son nom `court_groupe` s'il existe (Communes : France, Japon ; Gares et stations : Île-de-France, Marseille, SNCF) |
| `base` | base MySQL du jeu, connue de `db.php` |
| `ancien_domaine` | domaine (ou liste) de l'ancien site, servi en alias |
| `cookie`, `sel_code` | préfixe du cookie de joueur et sel des codes « Autre appareil » : ceux de l'ancien site, à ne pas changer (cookies et codes déjà donnés) |
| `version` | à incrémenter après une modification de `assets/` ou `data/` du jeu (cache des navigateurs) ; `VERSION_COMMUN` de `config.php` pour `commun/` |
| `donnees` ou `variantes` | fichiers de `data/` : référentiel et fond de carte ; ou, pour un jeu à variantes (Stations), un jeu de fichiers par variante, et `colonne_variante` (colonne de `games`) |
| `langues` | langues de la page (Japon : français seulement ; les textes du moteur « territoires » sont sous `territoires` et `ter.*` dans noyau/lang) |
| `parties_par_heure` | parties créées dans ce jeu par heure pleine ; 0 = pas de limite |
| `limite` | valeurs proposées à la création : `jour` (noms par heure), `nuit`, `plafond`, `creuses` (réserve) ; `limiter_coche`, `reserve_cochee` : cases cochées par défaut (`true` si absents) ; `mode` : avec (`'reserve'`) ou sans (`'heure'`) réserve pour les parties d'avant ces réglages ; `max_jour`, `max_plafond` : plus grandes valeurs qu'on peut choisir |
| `page` | moteur « noms » : forme du champ (`saisie`), compteurs, tris, filtres, colonnes du classement, filtre des quêtes, annonce épique (`'toujours'` ou `'option'`), nombre de sources |

Les valeurs par défaut sont celles des anciens sites : Stations 10 noms par heure ; SNCF et Sommets, réserve de 15 par heure, 5 la nuit, 50 au plus ; Communes 20 noms par heure. Stations (3 la nuit, 30 au plus) et Communes (5 la nuit, 60 au plus) ont en plus des valeurs de réserve.

### Limite de noms

La même pour tous les jeux (`noyau/noyau.php`, section « Limite de noms ») : à la création, une case « Limiter le nombre de noms » (décochée : pas de limite, comme 0), puis « Noms par joueur et par heure » et une case « Réserve », toutes deux cochées par défaut pour tous les jeux.

- **Sans réserve** : limite par heure pleine, de xx:00 à xx:59.
- **Avec réserve** : chaque joueur part de ce nombre de noms, en regagne autant à chaque heure pleine (le gain de nuit seulement aux heures creuses, de 22 h à 8 h, heure de Paris) et n'en garde jamais plus que la réserve maximale.

Une partie enregistre trois colonnes de `games` : `limit_per_hour`, `limit_night`, `limit_cap` ; sans réserve, les deux dernières valent la première, ce qui revient à une limite par heure. Colonnes vides (parties d'avant ces réglages) : valeurs du jeu, avec ou sans réserve selon son `mode` (sans pour Stations et Communes, avec pour SNCF et Sommets). La réserve n'est pas stockée : elle est recalculée depuis la création de la partie (`limite_reserve()`, et `reserve()` dans `commun/partie.js`). Dans Communes, une saisie (un nom et toutes ses homonymes) compte pour un nom. L'administration de chaque jeu a la même case et les mêmes champs.

### Partage d'une partie

Chaque partie a deux liens en plus du sien (section « Partage d'une partie » de `noyau/noyau.php`, colonnes `orga` et `spectateur` de `games`, créées au besoin pour les parties d'avant) :

- **Lien d'organisateur** `/JETON/orga/SECRET` (page `noyau/vues/orga.php`, la même pour tous les jeux) : titre et limite de noms de la partie (mêmes champs qu'à la création, `noyau/vues/reglages.php`), lien de la partie, lien spectateur, et un nouveau lien spectateur ou d'organisateur (l'ancien cesse de marcher). Le créateur le reçoit dans un bandeau juste après la création (`?orga=1`), et le cookie `cartes_orga` (chemin `/JETON`) lui montre un bouton « Organiser » dans la page de la partie. Les codes et liens personnels des joueurs et la fusion restent à l'administration du site, qui montre les deux liens de chaque partie.
- **Lien spectateur** `/s/SPECTATEUR` (10 caractères) : bouton « Spectateur » de chaque page de partie, qui copie le lien. La page de la partie sans saisie ni joueur, sans liste des noms, rejeu ni PDF, et sans aucun nom de lieu (étiquettes de la carte, infobulle, quêtes) : la carte colorée par joueur, les pseudos, les compteurs et le classement, en direct. Moteur « noms » : son état (`module_etat_spectateur()`) ne contient que les lieux trouvés et leur joueur, sans dates ni ordre. Communes : l'état contient les évènements (codes INSEE, joueur, date), pour que le palmarès s'affiche ; aucun de ses prix ne nomme une commune, et les dates ne sont pas un secret. Aucune écriture possible.

### Ouverture programmée

- À la création, la case « Ouvrir plus tard » (`noyau/vues/accueil.php`, `commun/accueil.js`) donne une date et une heure d'ouverture, saisies à l'heure de l'appareil et envoyées en secondes unix (`ouverture_ts`) ; sans JavaScript, la date seule est lue à l'heure de Paris. Date passée ou à plus de 366 jours : refusée, rien n'est créé. Elle est rangée dans `games.opens_at` (UTC), colonne ajoutée par le site à la première partie programmée de chaque jeu (sans droit `ALTER` : importer `sql/maj-ouverture.sql` dans chaque base de jeu).
- Tant que la partie est fermée (`partie_ouverture()`, `noyau/noyau.php`), sa page et la vue spectateur s'affichent normalement : carte, joueurs, pseudo, couleur, titre. Seule la saisie des noms est fermée : `/JETON/ajouter` et `/JETON/retirer` répondent 403 (`index.php`), et le champ est désactivé avec « Ouverture à 14:00 » et un compte à rebours, qui s'ouvre seul à l'heure dite (heure du serveur). État : `ouverture` (unix) du moteur « noms » (`commun/partie.js`, `avantOuverture()`), `opens` (ms) du moteur « territoires » (`commun/territoires.js`, `updateQuota()`).
- Page d'organisateur, tant que la partie est fermée : changer la date, ou « Ouvrir maintenant » (la date devient l'instant présent).
- La réserve de noms part de l'heure de l'ouverture, pas de la création (`partie_debut()`, `game_first_hour()` des deux moteurs).

### Favicons

Une punaise de carte par jeu, avec un dessin dans la tête (France et Japon : vraies formes tirées des cartes des jeux ; Stations : une ligne et ses stations ; SNCF : une voie ; Restaurants : des couverts), et celle du site (trois points reliés). Fichiers `commun/favicon.svg` et `jeux/<jeu>/assets/favicon.svg`, faits par `python3 outils/favicons.py` (couleurs par défaut et dessins dans ce script ; à relancer après un changement de carte) ; lien posé par `favicon_lien()` (`noyau/noyau.php`) dans toutes les pages. Dans une page de partie, dès que le joueur de l'appareil a une couleur, `commun/favicon.js` (`window.cartesFavicon()`, appelée par `commun/partie.js` et `commun/territoires.js`) recolore la punaise à sa couleur (le SVG n'a qu'une couleur, donnée par son attribut `data-couleur`). Safari n'affiche pas les favicons SVG.

### Règles du jeu

`noyau/vues/regles.php`, dans la page de partie de tous les jeux (pas dans la vue spectateur) : une fenêtre qui rappelle le but du jeu et ce qu'on peut taper (`regles.but` et `regles.saisie` dans `lang/` du jeu, par variante au besoin), le jeu de mémoire (pas de carte, de liste ni de recherche), la limite de la partie (calculée par `limite_partie()`), la carte commune et « Autre appareil ». Elle s'ouvre d'elle-même pour qui arrive sur le jeu pour la première fois : pas de joueur dans cette partie sur l'appareil, et pas de cookie `cartes_regles_<jeu>` (chemin `/`, 400 jours), posé quand on la ferme ; un joueur déjà connu reçoit le cookie sans la voir. Le bouton « Règles » de l'en-tête la rouvre. Un joueur venu d'avant ce cookie la voit donc une fois en ouvrant une autre partie du même jeu.

### Écrans

- **Écran large mais bas** (plus de 820 px de large, 860 dans Communes, et moins de 900 px de haut) : c'est la page entière qui défile, champ de saisie compris, et la carte reste fixe à droite (`position: sticky`). Au-dessus de 900 px, seule la colonne de gauche défile, comme avant. Sur la carte, la molette ne sert qu'au zoom, même au zoom minimal : elle ne fait jamais défiler la page (Communes : écouteur `wheel` qui l'empêche ; les autres jeux le faisaient déjà).
- **Longues listes** : chaque ligne de la liste des noms a `content-visibility: auto`, qui laisse le navigateur sauter la mise en page et le dessin des lignes hors de l'écran. Rien ne change à l'affichage ; les appareils lents ne lagguent plus sur l'onglet de la liste avec des milliers de noms.

Chaque état envoyé aux pages contient aussi la version du site (`version_page()` : `VERSION_COMMUN` et la `version` du jeu). Une page ouverte plus ancienne se recharge d'elle-même quand rien n'est en cours de saisie, sinon elle affiche un bandeau « Recharger ». Il suffit donc d'augmenter ces numéros à chaque mise à jour.

### Ajouter un jeu

1. Créer `jeux/<jeu>/` en partant du jeu le plus proche (SNCF ou Restaurants pour un jeu de lieux nommés), avec sa base (`sql/setup.sql` du jeu, et `sql/noms.sql` pour le référentiel).
2. Écrire `jeu.php`, `serveur.php` (`jeu_referentiel()`), `lang/fr.php` et `lang/en.php` (au moins `site`, `court`, `carte.desc`, `saisie.placeholder`, les libellés des compteurs, tris, filtres, colonnes et sections, `msg.inconnu`, `rejeu.compte`, les textes `apercu.*` du score), `assets/jeu.js` et `assets/carte.js`.
3. Ajouter le dossier à `JEUX` dans `config.php`. Le jeu apparaît sur l'accueil et dans l'administration. Un jeu à moteur propre fournit aussi `module_titre()`, `module_page_spectateur()` et `module_etat_spectateur()` (voir l'en-tête de `index.php` et Communes).

Communes d'un autre pays (moteur « territoires ») : partir de `jeux/japon` (`jeu.php` avec `'moteur' => 'territoires'` et le réglage `territoire`, `lang/` avec les textes `territoire.*`, `assets/pays.js`, `sql/setup.sql` de Communes, et un `outils/build_data.py` qui produit `data/` au même format) ; pas de `serveur.php`.

## Banc d'essai

Testé avant livraison avec le serveur PHP intégré, un faux mysqli sur SQLite (une base SQLite par base MySQL) et Playwright avec Chromium :

- création d'une partie de chaque carte depuis l'accueil, saisie, limite (fermeture de la saisie) ;
- quêtes et cadrage de la carte, retrait d'un nom, rejeu, anglais ;
- administration de chaque jeu (limite, fusion), export PDF et palmarès de Communes ;
- fichiers interdits, téléphone en 390 px sans débordement.
- limite (case Limiter, réserve) à la création, en jeu et dans l'administration, colonnes ajoutées aux anciennes bases ;
- lien d'organisateur (bandeau, bouton, titre et limite, nouveaux liens), vue spectateur (aucun nom affiché, en direct, aucune écriture, palmarès de Communes) et rechargement à la nouvelle version, pour SNCF et Communes ;
- fenêtre des règles (première visite, joueur connu, bouton « Règles ») et défilement de la page entière sur un écran bas ;
- moteur « territoires » comparé au moteur de Communes sur les mêmes parties (voir « Essai du moteur « territoires » ») ; parties vides masquées dans les administrations ;
- Communes du Japon : accueil caché, saisie en kanji, kana et romaji (et `jeux/japon/outils/verifier_saisie.js` sur toutes les communes), quêtes, palmarès, carte zoomée, PDF, spectateur, administration, refus d'une saisie mêlant deux noms ; molette sur la carte d'un écran bas (la page ne défile pas, la colonne si).
- Restaurants en commun : saisie (apostrophe omise ou en espace, article facultatif, « & » = « et » ; et `jeux/restaurants/outils/verifier_saisie.js` sur tous les noms), carte (bâtiments chargés par arrondissement), quêtes, spectateur, administration, téléphone en thème sombre.

Les données de chaque jeu, leur construction et leurs règles sont décrites dans le `README.md` du jeu.
