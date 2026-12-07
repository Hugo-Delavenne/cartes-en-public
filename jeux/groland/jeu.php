<?php
/**
 * Communes du Groland : déclaration du jeu (lue par l'accueil). Les 109 communes de la carte du Groland (livre de
 * Groland), sur le moteur « territoires » (noyau/territoires.php, commun/territoires.js), sans population ni surface :
 * le livre n'en donne pas (réglage sans_chiffres). Données construites par outils/build.py depuis la photo de la carte.
 */
if (!defined('CARTES')) {
    http_response_code(403);
    exit;
}
return [
    'moteur' => 'territoires',
    'base' => 'groland_en_commun',
    'groupe' => 'communes',             // accueil : cartes regroupées sous un même titre (accueil.groupe.communes)
    'version' => 10,                     // à incrémenter après une modification de assets/ ou data/
    'langues' => ['fr'],
    'api_erreur' => 'error',
    'parties_par_heure' => 10,
    'limite' => ['mode' => 'reserve', 'jour' => 5, 'nuit' => 2, 'plafond' => 15, 'creuses' => [22, 8, 'Europe/Paris'],
        'max_jour' => 999, 'max_plafond' => 10000],
    /* Pays (moteur « territoires ») : codes GR001 à GR109 (outils/build.py) ; abréviations comme en France ; régions
       sans code affiché ; sans_chiffres : ni population ni surface nulle part (statistiques, liste, classement, PDF,
       palmarès), pas d'échelle. */
    'territoire' => [
        'code' => '/^GR[0-9]{3}$/',
        'abreviations' => ['ste' => 'sainte', 'st' => 'saint'],
        'hors_surface' => [],
        'km_par_unite' => 1,
        'codes_deps' => false,
        'sans_chiffres' => true,
        'pdf_qr' => 'bas',                  // QR code et règles du PDF : sous la carte, à droite des chiffres (la carte est pleine)
    ],
];
