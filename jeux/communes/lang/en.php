<?php
/* Communes en commun: English texts (home page, game page; commune names stay in French). */
if (!defined('LANG_OK')) {
    http_response_code(403);
    exit;
}
return [
    'regles.but' => 'The goal: together, from memory, name the 34,875 communes of France, overseas included.',
    'regles.saisie' => 'Type the name of a commune and press Enter: every commune with that name is added at once, and counts as one name. Accents, hyphens and capitals don’t matter; “St” stands for “Saint”.',
    'site' => 'Communes en commun',
    'court' => 'Communes',
    'court_groupe' => 'France',
    'carte.desc' => 'The 34,875 communes of France, overseas included. Each commune found is coloured on the map.',
    'err.limite_choix_heure' => 'The limit must be a whole number from 0 to {max} (0 = no limit).',
    // "territoires" engine: country-specific texts of the game page (noyau/vues/territoires.php, commun/territoires.js)
    'territoire.de_pays' => 'of France',
    'territoire.tout' => 'all of France',
    'territoire.de_surface' => 'of mainland France',
    'territoire.surface_detail' => 'mainland France, Corsica included',
    'territoire.hors_surface' => 'overseas',
    'territoire.classement_surface' => 'Share of the mainland land area, Corsica included',
    'territoire.carte' => 'Map of France with the communes found',
    'territoire.sources' => 'Data: INSEE, Code officiel géographique 2026 and reference populations 2023 (Mayotte: 2017). Positions: GeoNames town centres (CC BY 4.0), otherwise IGN Admin Express 2018. Base map and areas: IGN Admin Express 2018.',
    'territoire.sources_pdf' => 'Data: INSEE, Code officiel géographique 2026 and reference populations 2023 (Mayotte: 2017). Positions: GeoNames (CC BY 4.0), otherwise IGN Admin Express 2018. Base map: IGN Admin Express 2018. Areas: mainland France, Corsica included, computed from these outlines (to within about 2%). ',
];
