<?php
/* Communes du Japon : textes de l'accueil, de l'administration et de la page de partie (moteur « territoires »). */
if (!defined('LANG_OK')) {
    http_response_code(403);
    exit;
}
return [
    'site' => 'Communes du Japon',
    'court' => 'Japon',
    'carte.desc' => 'Les 1 741 communes du Japon, Okinawa et Ogasawara compris. Chaque commune trouvée se colore sur la carte.',
    'regles.but' => 'Le but : retrouver ensemble, de mémoire, les noms des 1 741 communes du Japon : villes, bourgs, villages et les 23 arrondissements de Tōkyō.',
    'regles.saisie' => 'Tapez un nom en kanji, en kana ou en romaji (Tōkyō, Tokyo ou Toukyou, avec ou sans « -shi », « -machi »…) et validez : toutes les communes de ce nom s’ajoutent d’un coup, et ne comptent que pour un nom. En romaji, les voyelles longues ne comptent pas (ō, ou, oo et o se valent), et un même romaji ajoute tous les noms qui se lisent ainsi.',
    'err.limite_choix_heure' => 'La limite doit être un nombre entier de 0 à {max} (0 = pas de limite).',
    // moteur « territoires » : textes propres au pays, dans la page de partie
    'territoire.de_pays' => 'du Japon',
    'territoire.tout' => 'tout le Japon',
    'territoire.de_surface' => 'du Japon',
    'territoire.surface_detail' => 'Japon entier',
    'territoire.hors_surface' => '',
    'territoire.classement_surface' => 'Part du territoire',
    'territoire.carte' => 'Carte du Japon avec les communes trouvées',
    'territoire.sources' => 'Données : ministère de l’Intérieur (総務省), codes des collectivités (2024) ; recensement de 2020 (令和２年国勢調査). Contours et surfaces : ministère du Territoire (国土交通省), limites administratives N03 au 1er janvier 2026. Sans les Kouriles du Sud ni Takeshima.',
    'territoire.sources_pdf' => 'Données : ministère de l’Intérieur, codes des collectivités 2024 ; recensement de 2020. Contours et surfaces : ministère du Territoire, limites administratives N03 au 1er janvier 2026 (surfaces calculées sur ces contours). ',
];
