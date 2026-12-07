<?php
/**
 * Stations en commun : déclaration du jeu (lue par l'accueil et par le moteur). Gares et stations d'un réseau de
 * transport, deux variantes choisies à la création : Paris et l'Île-de-France, Marseille et sa métropole.
 * Moteur « noms » (noyau/moteur.php) ; référentiel : serveur.php ; interface : assets/jeu.js ; carte : assets/carte.js ;
 * données : outils/build.py et outils/build_marseille.py (voir README.md). La base garde le nom gares_en_commun.
 */
if (!defined('CARTES')) {
    http_response_code(403);
    exit;
}
return [
    'moteur' => 'noms',
    'base' => 'gares_en_commun',
    'groupe' => 'transports',             // accueil : cartes regroupées sous un même titre (accueil.groupe.transports)
    'cookie' => 'gec_',
    'sel_code' => 'gares-en-commun/code/',
    'version' => 23,
    // variantes : réseau choisi à la création (colonne games.reseau), avec ses fichiers de data/ (référentiel, fond)
    'colonne_variante' => 'reseau',
    'variantes' => [
        'paris' => ['donnees' => ['gares.json', 'carte.json']],
        'marseille' => ['donnees' => ['gares-marseille.json', 'carte-marseille.json']],
    ],
    'langues' => ['fr', 'en'],
    'parties_par_heure' => 10,
    /* Limite de noms (la même pour tous les jeux, voir noyau.php) : « jour » noms par joueur et par heure pleine ; avec
       réserve, chaque joueur part de « jour » noms, en regagne « jour » à chaque heure pleine, « nuit » seulement de
       creuses[0] h à creuses[1] h (heure de creuses[2]), sans dépasser « plafond ». À la création, cases
       « Limiter » et « Réserve » cochées par défaut (limiter_coche, reserve_cochee : false pour les décocher) ; valeurs
       proposées : jour, nuit, plafond. mode : avec ('reserve') ou sans ('heure') réserve pour les parties d'avant ces
       réglages (colonnes vides), qui prennent aussi ces valeurs ; jour = 0 : pas de limite. */
    'limite' => ['mode' => 'heure', 'jour' => 10, 'nuit' => 3, 'plafond' => 30, 'creuses' => [22, 8, 'Europe/Paris'],
        'max_jour' => 1000, 'max_plafond' => 10000],
    'page' => [
        'saisie' => 'plaque',
        'compteurs' => ['stations', 'lignes'],
        'tris' => ['recentes', 'anciennes', 'alpha', 'lignes', 'longueur'],
        'filtres' => ['ligne'],
        'classement' => ['noms', 'arrets'],
        'filtre_quetes' => false,
        'epique' => 'option',
        'sources' => 5,
    ],
];
