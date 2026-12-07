<?php
/*
 * « Parties » : fenêtre listant les parties de tous les jeux ouvertes sur cet appareil, la plus récente d'abord
 * (menu ouvert par le nom du jeu dans l'en-tête, [data-mes-parties]). La liste vit dans le navigateur (localStorage cartes_parties, même site
 * pour tous les jeux) : partage.js y inscrit la partie à chaque ouverture et la remplit à l'ouverture de la fenêtre.
 * Variables : $variante (facultative).
 */
if (!defined('VIEW_OK')) {
    http_response_code(403);
    exit;
}
$variante = $variante ?? '';
?>
<div class="parties-menu" id="mes-parties" hidden role="dialog" aria-labelledby="mes-parties-titre"
     data-jeu="<?= e(tr('court', $variante)) ?>" data-vide="<?= e(t('parties.vide')) ?>"
     data-sans-titre="<?= e(t('sans_titre')) ?>" data-oublier="<?= e(t('parties.oublier')) ?>">
  <h2 class="parties-titre" id="mes-parties-titre"><?= e(t('parties.titre')) ?></h2>
  <ol class="parties-liste" id="mes-parties-liste"></ol>
  <a class="parties-nouvelle" href="/?jeu=<?= e(cfg('id') . ($variante !== '' ? '.' . $variante : '')) ?>"><?= e(t('parties.nouvelle')) ?></a>
</div>
