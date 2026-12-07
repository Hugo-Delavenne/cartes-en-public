<?php
/*
 * Partage d'une partie, dans sa page (tous les jeux). $quoi = 'boutons' : « Spectateur » (copie le lien spectateur)
 * et, pour l'organisateur (cookie cartes_orga), « Organiser » ; classe CSS des boutons : $classe. $quoi = 'bandeau' :
 * après la création (?orga=1), le lien d'organisateur, à garder. Variable : $game (ligne de games, jeu actif).
 */
if (!defined('VIEW_OK')) {
    http_response_code(403);
    exit;
}
$liensPartage = $liensPartage ?? partie_liens($game);
$orgaPartage = partie_est_orga(array_merge($game, ['orga' => $liensPartage['orga']]));
if (($quoi ?? 'boutons') === 'boutons'): ?>
<button type="button" class="<?= e($classe ?? '') ?>" data-copier="<?= e(partie_url_spectateur($liensPartage)) ?>"
        data-copie="<?= e(t('partage.copie')) ?>" title="<?= e(t('partage.spectateur_titre')) ?>" aria-label="<?= e(t('partage.spectateur')) ?>"><?= icone_bouton('spectateur') ?></button>
<?php if ($orgaPartage): ?>
<a class="<?= e($classe ?? '') ?>" href="<?= e('/' . $game['token'] . '/orga/' . $liensPartage['orga']) ?>" title="<?= e(t('partage.organiser_titre')) ?>" aria-label="<?= e(t('partage.organiser')) ?>"><?= icone_bouton('organiser') ?></a>
<?php endif;
elseif ($orgaPartage && isset($_GET['orga'])):
    $urlOrga = partie_url_orga($game, $liensPartage); ?>
<div class="bandeau-orga" id="bandeau-orga" role="status">
  <button type="button" class="bandeau-fermer" data-fermer="bandeau-orga" aria-label="<?= e(t('bandeau.fermer')) ?>" title="<?= e(t('bandeau.fermer')) ?>">×</button>
  <p><strong><?= e(t('bandeau.titre')) ?></strong> <?= e(t('bandeau.texte')) ?></p>
  <div class="bandeau-lien">
    <input type="text" readonly value="<?= e($urlOrga) ?>" aria-label="<?= e(t('orga.lien_orga')) ?>">
    <button type="button" data-copier="<?= e($urlOrga) ?>" data-copie="<?= e(t('partage.copie')) ?>"><?= e(t('partage.copier')) ?></button>
  </div>
  <p class="bandeau-petit"><?= e(t('bandeau.aide')) ?></p>
</div>
<?php endif;
