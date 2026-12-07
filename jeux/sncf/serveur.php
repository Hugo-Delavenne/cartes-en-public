<?php
/** SNCF en commun : référentiel du jeu pour le moteur « noms » (score de l'aperçu des liens, administration). */
if (!defined('CARTES')) {
    http_response_code(403);
    exit;
}

/**
 * data/gares.json : identifiants des noms et nombre de gares de chacun (un nom porté par plusieurs gares les valide
 * toutes) ; compteurs : gares trouvées, départements complets, lignes complètes.
 */
function jeu_referentiel(string $variante): array
{
    $d = lire_donnees('gares.json');
    $ids = [];
    $gares = [];
    foreach ($d['noms'] ?? [] as $n) {
        $ids[(int) $n['i']] = true;
        $gares[(int) $n['i']] = count($n['p']);
    }
    return ['ids' => $ids, 'compteurs' => [
        ['cle' => 'gares', 'poids' => $gares],
        ['cle' => 'deps', 'groupes' => groupes_de($d['deps'] ?? [])],
        ['cle' => 'lignes', 'groupes' => groupes_de($d['lignes'] ?? [])],
    ]];
}
