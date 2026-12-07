<?php
/**
 * Communes en commun : déclaration du jeu (lue par l'accueil). Les 34 875 communes de France, outre-mer compris.
 * Moteur « territoires » (noyau/territoires.php, commun/territoires.js : base avec codes INSEE, table game_communes,
 * carte d3, export PDF, palmarès) ; ce qui est propre à la France : réglage territoire ci-dessous, textes territoire.*
 * de lang/, quêtes dans assets/pays.js.
 */
if (!defined('CARTES')) {
    http_response_code(403);
    exit;
}
return [
    'moteur' => 'territoires',        // noyau/territoires.php, commun/territoires.js
    /* Pays (moteur « territoires ») : format des codes des communes (INSEE, Corse comprise) ; abréviations développées
       dans les noms, dans cet ordre (« Ste » = « Sainte ») ; départements dont la surface ne compte pas (outre-mer :
       quêtes de territoire, colonne « % terr. », palmarès) ; kilomètres par unité de carte pour l'échelle (projection de
       Lambert de outils/build_data.py, ajustée sur 13 villes de métropole). Le reste est dans lang/ (textes
       territoire.*), assets/pays.js (quêtes, familles de noms du palmarès) et data/. */
    'territoire' => [
        'code' => '/^(?:[0-9]{2}|2A|2B)[0-9]{3}$/',
        'abreviations' => ['ste' => 'sainte', 'st' => 'saint'],
        'hors_surface' => ['971', '972', '973', '974', '976'],
        'km_par_unite' => 1.3636,
    ],
    'base' => 'communes_en_commun',
    'groupe' => 'communes',             // accueil : cartes regroupées sous un même titre (accueil.groupe.communes)
    'version' => 46,                 // à incrémenter après une modification de assets/ ou data/
    'langues' => ['fr', 'en'],
    'api_erreur' => 'error',         // clé du message d'erreur des réponses JSON (commun/territoires.js)
    'parties_par_heure' => 10,
    /* Limite de noms (la même pour tous les jeux, voir noyau.php) : « jour » noms par joueur et par heure pleine ; avec
       réserve, chaque joueur part de « jour » noms, en regagne « jour » à chaque heure pleine, « nuit » seulement de
       creuses[0] h à creuses[1] h (heure de creuses[2]), sans dépasser « plafond » ; un nom porté par plusieurs communes compte pour un. À la création, cases
       « Limiter » et « Réserve » cochées par défaut (limiter_coche, reserve_cochee : false pour les décocher) ; valeurs
       proposées : jour, nuit, plafond. mode : avec ('reserve') ou sans ('heure') réserve pour les parties d'avant ces
       réglages (colonnes vides), qui prennent aussi ces valeurs ; jour = 0 : pas de limite. */
    'limite' => ['mode' => 'heure', 'jour' => 20, 'nuit' => 5, 'plafond' => 60, 'creuses' => [22, 8, 'Europe/Paris'],
        'max_jour' => 999, 'max_plafond' => 10000],
];
