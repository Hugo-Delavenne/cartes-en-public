<?php
/**
 * Restaurants en commun : déclaration du jeu (lue par l'accueil et par le moteur). Restaurants, cafés, bars,
 * boulangeries, pâtisseries, glaciers et chocolatiers de Paris (OpenStreetMap). Moteur « noms » (noyau/moteur.php) ; référentiel :
 * serveur.php ; interface : assets/jeu.js ; carte : assets/carte.js (îlots tirés du cadastre) ; données :
 * outils/build.py (voir README.md).
 */
if (!defined('CARTES')) {
    http_response_code(403);
    exit;
}
return [
    'moteur' => 'noms',
    'base' => 'restaurants_en_commun',          // base MySQL, connue de db.php
    'cookie' => 'resto_',                       // cookie du joueur : resto_JETON
    'sel_code' => 'restaurants-en-commun/code/', // codes « Autre appareil » : ne pas changer une fois des codes donnés
    'version' => 23,                             // à incrémenter après une modification de assets/ ou data/
    'donnees' => ['restaurants.json', 'carte.json'],  // data/ : référentiel, fond de carte
    'langues' => ['fr', 'en'],
    'parties_par_heure' => 10,                  // parties créées dans ce jeu par heure pleine ; 0 = pas de limite
    /* Limite de noms : voir jeux/sncf/jeu.php. */
    'limite' => ['mode' => 'reserve', 'jour' => 20, 'nuit' => 5, 'plafond' => 60, 'creuses' => [22, 8, 'Europe/Paris'],
        'max_jour' => 1000, 'max_plafond' => 10000],
    'page' => [
        'saisie' => 'plaque',
        'compteurs' => ['lieux', 'noms', 'chaines'],
        'tris' => ['recentes', 'anciennes', 'alpha', 'lieux', 'longueur'],
        'filtres' => ['arr', 'type'],
        'classement' => ['noms', 'lieux'],
        'filtre_quetes' => false,
        'palmares' => true,   // onglet Quêtes : vue Palmarès (J.palmares dans assets/jeu.js)
        'epique' => 'toujours',
        'sources' => 5,
    ],
];
