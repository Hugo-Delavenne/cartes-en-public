<?php
/* Communes en commun : textes de l'accueil, de l'administration et du pays (territoire.*) ; le reste de la page de
   partie est en français dans noyau/vues/territoires.php et commun/territoires.js. */
if (!defined('LANG_OK')) {
    http_response_code(403);
    exit;
}
return [
    'regles.but' => 'Le but : retrouver ensemble, de mémoire, les noms des 34 875 communes de France, outre-mer compris.',
    'regles.saisie' => 'Tapez un nom de commune et validez : toutes les communes qui portent ce nom s’ajoutent d’un coup, et ne comptent que pour un nom. Accents, tirets et majuscules ne comptent pas ; « St » vaut « Saint ».',
    'site' => 'Communes en commun',
    'court' => 'Communes',
    'court_groupe' => 'France',
    'carte.desc' => 'Les 34 875 communes de France, outre-mer compris. Chaque commune trouvée se colore sur la carte.',
    'err.limite_choix_heure' => 'La limite doit être un nombre entier de 0 à {max} (0 = pas de limite).',
    // moteur « territoires » : textes propres au pays, dans la page de partie (noyau/vues/territoires.php,
    // commun/territoires.js)
    'territoire.de_pays' => 'de la France',
    'territoire.tout' => 'toute la France',
    'territoire.de_surface' => 'de la métropole',
    'territoire.surface_detail' => 'métropole, Corse comprise',
    'territoire.hors_surface' => 'outre-mer',
    'territoire.classement_surface' => 'Part du territoire métropolitain, Corse comprise',
    'territoire.carte' => 'Carte de France avec les communes trouvées',
    'territoire.sources' => 'Données : INSEE, Code officiel géographique 2026 et populations de référence 2023 (Mayotte : 2017). Positions : centres-villes GeoNames (CC BY 4.0), sinon IGN Admin Express 2018. Fond de carte et surfaces : IGN Admin Express 2018.',
    'territoire.sources_pdf' => 'Données : INSEE, Code officiel géographique 2026 et populations de référence 2023 (Mayotte : 2017). Positions : GeoNames (CC BY 4.0), sinon IGN Admin Express 2018. Fond de carte : IGN Admin Express 2018. Surfaces : métropole, Corse comprise, calculées sur ces contours (à environ 2 % près). ',
];
