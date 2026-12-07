<?php
/* En-tête commun des pages de partie : nom du site (retour à l'accueil, carte du jeu présélectionnée), nom court du
   jeu, boutons de partage (« Spectateur », « Organiser » : voir partage.php ; pas dans la vue spectateur), bouton de
   langue (si le jeu est traduit). Variables : $variante, $spectateur (facultatives). */
if (!defined('VIEW_OK')) {
    http_response_code(403);
    exit;
}
$variante = $variante ?? '';
$autre = current_lang() === 'fr' ? 'en' : 'fr';
$choix = cfg('id') . ($variante !== '' ? '.' . $variante : '');
?>
<div class="entete-haut">
  <span class="site-ligne"><a class="site" href="/?jeu=<?= e($choix) ?>" title="<?= e(t('retour')) ?>"><?= e(t('cartes')) ?></a><span class="site-sep"> · </span><?php if (empty($spectateur)): ?><button type="button" class="site-jeu jeu-choix" data-mes-parties aria-haspopup="dialog" aria-expanded="false" title="<?= e(t('parties.titre_btn')) ?>"><?= e(tr('court', $variante)) ?><svg class="jeu-choix-fleche" viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M3 4.5l3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button><?php else: ?><span class="site-jeu"><?= e(tr('court', $variante)) ?></span><?php endif; ?></span>
  <span class="entete-liens">
  <?php if (empty($spectateur)): ?>
  <button type="button" class="langue lien-partage" data-regles title="<?= e(t('regles.titre')) ?>" aria-label="<?= e(t('regles.lien')) ?>"><?= icone_bouton('regles') ?></button>
  <?php endif; ?>
  <?php if (empty($spectateur)) { $quoi = 'boutons'; $classe = 'langue lien-partage'; require __DIR__ . '/partage.php'; } ?>
  <?php if (in_array($autre, cfg('langues', LANGS), true)): ?>
  <button type="button" class="langue" data-langue="<?= e($autre) ?>" title="<?= e(t('autre_langue')) ?> · <?= e(t('autre_langue_titre')) ?>" aria-label="<?= e(t('autre_langue')) ?>"><?= icone_bouton('langue') ?></button>
  <?php endif; ?>
  </span>
</div>
