<?php
/*
 * Règles du jeu, dans la page d'une partie (tous les jeux) : fenêtre qui s'ouvre d'elle-même pour qui arrive sur ce
 * jeu pour la première fois (pas de joueur dans cette partie sur l'appareil, et pas de cookie cartes_regles_<jeu>,
 * posé quand on la ferme), et par le bouton « Règles ». Un joueur déjà connu de la partie reçoit le cookie sans voir la
 * fenêtre (data-marquer). Texte : regles.but et regles.saisie du jeu (variante comprise), règles communes, limite de
 * la partie. Variables : $game, $variante (facultative).
 */
if (!defined('VIEW_OK')) {
    http_response_code(403);
    exit;
}
$variante = $variante ?? '';
$cookieRegles = 'cartes_regles_' . cfg('id');
$connu = module_code($game) !== null;
$ouvrir = !$connu && !isset($_COOKIE[$cookieRegles]);
list($gain, $nuit, $cap, $avecReserve) = limite_partie($game);
$creuses = limite_creuses();
if ($gain <= 0) {
    $limite = t('regles.sans_limite');
} elseif ($avecReserve && ($nuit === $gain || $creuses[0] === $creuses[1])) {
    $limite = t('regles.reserve_simple', ['n' => $gain, 'plafond' => $cap]);
} elseif ($avecReserve) {
    $limite = t('regles.reserve', ['n' => $gain, 'nuit' => $nuit, 'plafond' => $cap, 'debut' => $creuses[0], 'fin' => $creuses[1]]);
} else {
    $limite = t('regles.heure', ['n' => $gain]);
}
$points = [tr('regles.but', $variante), t('regles.memoire'), tr('regles.saisie', $variante), $limite, t('regles.ensemble'),
    t('regles.appareil')];
?>
<div class="regles-fond" id="regles"<?= $ouvrir ? '' : ' hidden' ?> role="dialog" aria-modal="true" aria-labelledby="regles-titre"
     data-cookie="<?= e($cookieRegles) ?>"<?= $connu ? ' data-marquer="1"' : '' ?>>
  <div class="regles-carte">
    <h2 id="regles-titre"><?= e(t('regles.titre')) ?></h2>
    <ul>
      <?php foreach ($points as $k => $p): ?>
      <li<?= $k === 1 ? ' class="regles-fort"' : '' ?>><?= e($p) ?></li>
      <?php endforeach; ?>
    </ul>
    <button type="button" class="regles-ok" data-regles-ok><?= e(t('regles.ok')) ?></button>
  </div>
</div>
