<?php
/*
 * Page d'organisateur d'une partie (/JETON/orga/SECRET), la même pour tous les jeux : titre, limite de noms (mêmes
 * champs qu'à la création), ouverture (partie encore fermée : changer la date, ouvrir tout de suite), liens de la partie (jeu, spectateur,
 * organisateur). Variables : $game
 * (ligne de games, jeu actif), $erreur, $saisi (champs envoyés, après une erreur).
 */
if (!defined('VIEW_OK')) {
    http_response_code(403);
    exit;
}
$liens = partie_liens($game);
$titre = (string) ($game['title'] ?? '');
$l = limite_jeu();
$r = limite_partie($game);
$saisi = $saisi ?? null;
if ($saisi !== null) {
    $lit = function (string $k, string $defaut) use ($saisi): string {
        return is_string($saisi[$k] ?? null) && strlen($saisi[$k]) <= 12 ? $saisi[$k] : $defaut;
    };
    $v = ['limiter' => ($saisi['limiter'] ?? '1') !== '0', 'reserve' => isset($saisi['reserve']),
        'limite' => $lit('limite', (string) $r[0]), 'nuit' => $lit('nuit', (string) $r[1]),
        'plafond' => $lit('plafond', (string) $r[2])];
    $titre = is_string($saisi['titre'] ?? null) ? $saisi['titre'] : $titre;
} elseif ($r[0] > 0) {
    $v = ['limiter' => true, 'reserve' => $r[3], 'limite' => (string) $r[0], 'nuit' => (string) $r[1],
        'plafond' => (string) $r[2]];
} else {   // pas de limite : la case est décochée, les champs gardent les valeurs du jeu
    $v = ['limiter' => false, 'reserve' => (bool) $l['reserve_cochee'], 'limite' => (string) $l['jour'],
        'nuit' => (string) $l['nuit'], 'plafond' => (string) $l['plafond']];
}
$fait = is_string($_GET['fait'] ?? null) && in_array($_GET['fait'], ['regler', 'ouverture', 'ouvrir'], true) ? $_GET['fait'] : '';
$ouverture = partie_ouverture($game);
$moi = '/' . $game['token'] . '/orga/' . $liens['orga'];
$lien = function (string $cle, string $url, string $aide): void { ?>
      <div class="orga-lien">
        <div class="orga-lien-tete"><strong><?= e(t('orga.lien_' . $cle)) ?></strong>
          <button type="button" class="petit-bouton" data-copier="<?= e($url) ?>" data-copie="<?= e(t('partage.copie')) ?>"><?= e(t('partage.copier')) ?></button></div>
        <input type="text" readonly value="<?= e($url) ?>" aria-label="<?= e(t('orga.lien_' . $cle)) ?>">
        <p class="petit"><?= e($aide) ?></p>
      </div>
<?php };
?><!doctype html>
<html lang="<?= e(current_lang()) ?>">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="robots" content="noindex">
<meta name="referrer" content="no-referrer">
<title><?= e(t('orga.titre') . ' · ' . ($titre !== '' ? $titre : t('court'))) ?></title>
<?= favicon_lien() ?>
<link rel="stylesheet" href="<?= e(commun_url('polices.css')) ?>">
<link rel="stylesheet" href="<?= e(commun_url('style.css')) ?>">
</head>
<body class="accueil orga">
<main class="accueil-carte">
  <div class="entete-haut">
    <a class="site" href="/?jeu=<?= e(cfg('id')) ?>"><?= e(t('cartes')) ?><span class="site-jeu"> · <?= e(t('court')) ?></span></a>
    <a class="petit-bouton" href="/<?= e($game['token']) ?>"><?= e(t('orga.retour')) ?></a>
  </div>
  <h1><?= e(t('orga.titre')) ?></h1>
  <p><?= e(t('orga.intro')) ?></p>
  <?php if ($erreur !== null): ?>
  <p class="erreur" role="alert"><?= e($erreur) ?></p>
  <?php elseif ($fait !== ''): ?>
  <p class="succes" role="status"><?= e(t('orga.fait.' . $fait)) ?></p>
  <?php endif; ?>

  <form method="post" action="<?= e($moi) ?>" class="orga-reglages">
    <input type="hidden" name="action" value="regler">
    <label class="reglage reglage-titre">
      <span><?= e(t('orga.titre_partie')) ?></span>
      <input type="text" name="titre" value="<?= e($titre) ?>" maxlength="80" placeholder="<?= e(t('sans_titre')) ?>">
    </label>
    <?php
    $p = '';
    $legende = e(t('orga.limite'));
    $attrs = '';
    require __DIR__ . '/reglages.php';
    ?>
    <p class="petit"><?= e(t('orga.limite_note')) ?></p>
    <button type="submit" class="bouton-principal"><?= e(t('orga.enregistrer')) ?></button>
  </form>

  <?php if ($ouverture !== null):
      $paris = (new DateTime('@' . $ouverture))->setTimezone(new DateTimeZone(OUVERTURE_FUSEAU)); ?>
  <section class="orga-ouverture">
    <h2><?= e(t('ouverture.legende')) ?></h2>
    <p><?= str_replace('{date}', '<time data-ouverture="' . $ouverture . '">' . e($paris->format('d/m/Y H:i') . ' (' . t('attente.paris') . ')') . '</time>', e(t('attente.ouvre'))) ?></p>
    <form method="post" action="<?= e($moi) ?>" class="orga-ouverture-changer">
      <input type="hidden" name="action" value="ouverture">
      <label class="reglage">
        <span><?= e(t('ouverture.quand')) ?></span>
        <input type="datetime-local" name="ouverture" value="<?= e($paris->format('Y-m-d\TH:i')) ?>" data-ts="<?= $ouverture ?>" required>
      </label>
      <input type="hidden" name="ouverture_ts" value="">
      <button type="submit" class="petit-bouton"><?= e(t('ouverture.changer')) ?></button>
    </form>
    <form method="post" action="<?= e($moi) ?>">
      <input type="hidden" name="action" value="ouvrir">
      <button type="submit" class="petit-bouton"><?= e(t('ouverture.maintenant')) ?></button>
    </form>
  </section>
  <?php endif; ?>

  <section class="orga-liens">
    <h2><?= e(t('orga.liens')) ?></h2>
    <?php
    $lien('jeu', SITE_URL . '/' . $game['token'], t('orga.lien_jeu_aide'));
    $lien('spectateur', partie_url_spectateur($liens), t('orga.lien_spectateur_aide'));
    $lien('orga', partie_url_orga($game, $liens), t('orga.lien_orga_aide'));
    ?>
    <p class="petit"><?= e(t('orga.reserve_admin')) ?></p>
  </section>
</main>
<script src="<?= e(commun_url('accueil.js')) ?>"></script>
<script src="<?= e(commun_url('partage.js')) ?>"></script>
<?php if ($ouverture !== null): ?><script src="<?= e(commun_url('attente.js')) ?>"></script><?php endif; ?>
</body>
</html>
