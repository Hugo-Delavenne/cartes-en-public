<?php
/** Stations en commun : référentiel du jeu pour le moteur « noms » (score de l'aperçu des liens, administration). */
if (!defined('CARTES')) {
    http_response_code(403);
    exit;
}

/**
 * data/gares.json (Paris) ou data/gares-marseille.json : identifiants des noms (un ancien nom fondu dans un autre,
 * voir sql/maj17.sql, peut encore avoir des événements : il est ignoré) ; compteurs : noms trouvés, lignes complètes.
 */
function jeu_referentiel(string $variante): array
{
    $d = lire_donnees(variante_donnees($variante)[0]);
    $ids = [];
    foreach ($d['noms'] ?? [] as $n) {
        $ids[(int) $n['i']] = true;
    }
    return ['ids' => $ids, 'compteurs' => [
        ['cle' => 'stations'],
        ['cle' => 'lignes', 'groupes' => groupes_de($d['lignes'] ?? [])],
    ]];
}
