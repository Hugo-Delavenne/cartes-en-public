<?php
/*
 * Réglages de la limite de noms (accueil et page d'organisateur) : case Limiter, noms par heure, case Réserve, gain
 * de nuit, réserve maximale ; accueil.js montre et cache les champs selon les cases. Variables : $l (limite_jeu()),
 * $p (préfixe des champs : « sncf- », ou '' sur la page d'organisateur), $v (valeurs : limiter, reserve (bool),
 * limite, nuit, plafond (chaînes)), $legende (HTML déjà échappé), $attrs (attributs du fieldset, déjà échappés).
 */
if (!defined('VIEW_OK')) {
    http_response_code(403);
    exit;
}
$c = $l['creuses'];
$maxJour = (int) $l['max_jour'];
$modele = t('reglage.reserve_aide', ['debut' => $c[0], 'fin' => $c[1]]);
?>
    <fieldset class="reglages"<?= $attrs ?? '' ?>>
      <legend><?= $legende ?></legend>
      <input type="hidden" name="<?= e($p) ?>limiter" value="0">
      <label class="reglage-case">
        <input type="checkbox" name="<?= e($p) ?>limiter" value="1"<?= $v['limiter'] ? ' checked' : '' ?>>
        <span><?= e(t('reglage.limiter')) ?></span>
      </label>
      <div class="reglages-limite">
        <label class="reglage">
          <span><?= e(t('reglage.heure')) ?></span>
          <input type="number" name="<?= e($p) ?>limite" value="<?= e($v['limite']) ?>" min="0" max="<?= $maxJour ?>"
                 step="1" inputmode="numeric" required>
        </label>
        <label class="reglage-case">
          <input type="checkbox" name="<?= e($p) ?>reserve" value="1"<?= $v['reserve'] ? ' checked' : '' ?>>
          <span><?= e(t('reglage.reserve')) ?></span>
        </label>
        <div class="reglages-reserve">
          <label class="reglage">
            <span><?= e(t('reglage.nuit', ['debut' => $c[0], 'fin' => $c[1]])) ?></span>
            <input type="number" name="<?= e($p) ?>nuit" value="<?= e($v['nuit']) ?>" min="0" max="<?= $maxJour ?>"
                   step="1" inputmode="numeric" required>
          </label>
          <label class="reglage">
            <span><?= e(t('reglage.plafond')) ?></span>
            <input type="number" name="<?= e($p) ?>plafond" value="<?= e($v['plafond']) ?>" min="0"
                   max="<?= (int) $l['max_plafond'] ?>" step="1" inputmode="numeric" required>
          </label>
        </div>
      </div>
      <p class="petit aide-limite" data-reserve="<?= e($modele) ?>" data-heure="<?= e(t('reglage.heure_aide')) ?>"
         data-sans="<?= e(t('reglage.sans_limite')) ?>"><?= e(!$v['limiter'] ? t('reglage.sans_limite') : ($v['reserve']
          ? str_replace(['{jour}', '{nuit}', '{plafond}'], [$v['limite'], $v['nuit'], $v['plafond']], $modele)
          : t('reglage.heure_aide'))) ?></p>
    </fieldset>
