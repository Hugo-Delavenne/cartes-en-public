<?php
/** Restaurants en commun : référentiel du jeu pour le moteur « noms » (score de l'aperçu des liens, administration). */
if (!defined('CARTES')) {
    http_response_code(403);
    exit;
}

/**
 * data/restaurants.json : identifiants des noms et nombre de lieux de chacun (un nom porté par plusieurs lieux les
 * valide tous) ; compteurs : lieux trouvés, noms trouvés, chaînes trouvées (data/restaurants.json, champ chaines).
 */
function jeu_referentiel(string $variante): array
{
    $d = lire_donnees('restaurants.json');
    $ids = [];
    $lieux = [];
    $chaines = [];
    foreach ($d['noms'] ?? [] as $n) {
        $i = (int) $n['i'];
        $ids[$i] = true;
        $lieux[$i] = count($n['p']);
    }
    foreach ($d['chaines'] ?? [] as $i) {
        $chaines[(int) $i] = 1;
    }
    return ['ids' => $ids, 'compteurs' => [
        ['cle' => 'lieux', 'poids' => $lieux],
        ['cle' => 'noms'],
        ['cle' => 'chaines', 'poids' => $chaines],
    ]];
}
