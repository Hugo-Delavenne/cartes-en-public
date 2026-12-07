<?php
/**
 * SNCF en commun : déclaration du jeu (lue par l'accueil et par le moteur). Gares SNCF de France où s'arrêtent TER,
 * Intercités et TGV. Moteur « noms » (noyau/moteur.php) ; référentiel : serveur.php ; interface : assets/jeu.js ;
 * carte : assets/carte.js ; données : outils/build.py (voir README.md).
 */
if (!defined('CARTES')) {
    http_response_code(403);
    exit;
}
return [
    'moteur' => 'noms',
    'base' => 'sncf_en_commun',                 // base MySQL, connue de db.php
    'groupe' => 'transports',             // accueil : cartes regroupées sous un même titre (accueil.groupe.transports)
    'cookie' => 'sncf_',                        // cookie du joueur : sncf_JETON (celui de l'ancien site)
    'sel_code' => 'sncf-en-commun/code/',       // codes « Autre appareil » : ne pas changer (codes déjà donnés)
    'version' => 10,                            // à incrémenter après une modification de assets/ ou data/
    'donnees' => ['gares.json', 'carte.json'],  // data/ : référentiel, fond de carte
    'langues' => ['fr', 'en'],
    'parties_par_heure' => 10,                  // parties créées dans ce jeu par heure pleine ; 0 = pas de limite
    /* Limite de noms (la même pour tous les jeux, voir noyau.php) : « jour » noms par joueur et par heure pleine ; avec
       réserve, chaque joueur part de « jour » noms, en regagne « jour » à chaque heure pleine, « nuit » seulement de
       creuses[0] h à creuses[1] h (heure de creuses[2]), sans dépasser « plafond ». À la création, cases
       « Limiter » et « Réserve » cochées par défaut (limiter_coche, reserve_cochee : false pour les décocher) ; valeurs
       proposées : jour, nuit, plafond. mode : avec ('reserve') ou sans ('heure') réserve pour les parties d'avant ces
       réglages (colonnes vides), qui prennent aussi ces valeurs ; jour = 0 : pas de limite. */
    'limite' => ['mode' => 'reserve', 'jour' => 15, 'nuit' => 5, 'plafond' => 50, 'creuses' => [22, 8, 'Europe/Paris'],
        'max_jour' => 1000, 'max_plafond' => 10000],
    'page' => [
        'saisie' => 'plaque',
        'compteurs' => ['gares', 'deps', 'lignes'],
        'tris' => ['recentes', 'anciennes', 'alpha', 'lignes', 'longueur'],
        'filtres' => ['zone', 'ligne'],
        'classement' => ['gares', 'deps'],
        'filtre_quetes' => true,
        'epique' => 'toujours',
        'sources' => 5,
    ],
];
