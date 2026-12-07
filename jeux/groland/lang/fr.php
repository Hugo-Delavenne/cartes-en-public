<?php
/* Communes du Groland : textes de l'accueil, de l'administration et de la page de partie (moteur « territoires »). */
if (!defined('LANG_OK')) {
    http_response_code(403);
    exit;
}
return [
    'site' => 'Communes du Groland',
    'court' => 'Groland',
    'carte.desc' => 'Les 110 communes de la Présipauté et des territoires extramarins.',
    'regles.but' => 'Le but : retrouver ensemble, de mémoire, les noms des 109 communes du Groland.',
    'regles.saisie' => 'Tapez un nom de commune et validez : la commune s’ajoute sur la carte. Majuscules, accents et tirets ne comptent pas.',
    'err.limite_choix_heure' => 'La limite doit être un nombre entier de 0 à {max} (0 = pas de limite).',
    // moteur « territoires » : textes propres au pays, dans la page de partie
    'territoire.de_pays' => 'du Groland',
    'territoire.tout' => 'tout le Groland',
    'territoire.de_surface' => 'du Groland',
    'territoire.surface_detail' => 'Groland',
    'territoire.hors_surface' => '',
    'territoire.classement_surface' => 'Part du territoire',
    'territoire.carte' => 'Carte du Groland avec les communes trouvées',
    'territoire.sources' => 'Noms et places des communes : carte du Groland du livre de Groland (Canal+). Limites des communes et des régions : imaginées d’après cette carte.',
    'territoire.sources_pdf' => 'Noms et places des communes : carte du Groland (livre de Groland, Canal+). Limites des communes et des régions imaginées d’après cette carte. ',
];
