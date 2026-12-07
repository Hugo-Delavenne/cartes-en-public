<?php
/**
 * Communes du Japon : déclaration du jeu (lue par l'accueil). Les 1 741 communes du Japon (municipalités et
 * arrondissements spéciaux de Tōkyō), sur le moteur « territoires » (noyau/territoires.php, commun/territoires.js).
 */
if (!defined('CARTES')) {
    http_response_code(403);
    exit;
}
return [
    'moteur' => 'territoires',
    'base' => 'japon_en_commun',
    'groupe' => 'communes',             // accueil : cartes regroupées sous un même titre (accueil.groupe.communes)
    'version' => 10,                  // à incrémenter après une modification de assets/ ou data/
    'langues' => ['fr'],             // la page est en français
    'api_erreur' => 'error',
    'parties_par_heure' => 10,
    'limite' => ['mode' => 'reserve', 'jour' => 10, 'nuit' => 3, 'plafond' => 30, 'creuses' => [22, 8, 'Europe/Paris'],
        'max_jour' => 999, 'max_plafond' => 10000],
    /* Pays (moteur « territoires ») : codes des communes (code des collectivités sans la clé de contrôle) ; pas
       d'abréviations ; toute la surface compte ; échelle de outils/build_data.py ; clés de saisie en base (colonne
       cles : nom en kanji et lecture, voir assets/pays.js) ; préfectures affichées sans leur code ; place du QR code
       dans le PDF. */
    'territoire' => [
        'code' => '/^[0-9]{5}$/',
        'abreviations' => [],
        'hors_surface' => [],
        'km_par_unite' => 1.549,
        'cles' => true,
        'codes_deps' => false,
        'panneau' => 'japon',          // champ de saisie : panneau bleu des communes japonaises (commun/territoires.css)
        'pdf_qr' => [860, 262, 'droite'],   // QR code du PDF : dans le Pacifique, à l'est du Tōhoku (le coin nord-est est Hokkaidō)
        'pdf_regles' => [6, 520],           // règles du PDF : mer du Japon, sous les encarts (sous le QR code, elles touchaient Ogasawara)
    ],
];
