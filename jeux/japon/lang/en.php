<?php
/* Communes du Japon: home page and administration texts; the game page itself is in French only (territoire.*). */
if (!defined('LANG_OK')) {
    http_response_code(403);
    exit;
}
return [
    'site' => 'Communes du Japon',
    'court' => 'Japan',
    'carte.desc' => 'The 1,741 municipalities of Japan, Okinawa and Ogasawara included. Each one found is coloured on the map (game in French).',
    'regles.but' => 'The goal: together, from memory, name the 1,741 municipalities of Japan: cities, towns, villages and the 23 special wards of Tōkyō.',
    'regles.saisie' => 'Type a name in kanji, kana or romaji (with or without “-shi”, “-machi”…) and press Enter: every municipality with that name is added at once, and counts as one name. In romaji, long vowels don’t matter (ō, ou, oo and o are the same), and one romaji adds every name read that way.',
    'err.limite_choix_heure' => 'The limit must be a whole number from 0 to {max} (0 = no limit).',
    // page de partie (en français seulement)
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
