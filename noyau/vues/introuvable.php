<?php
/* Page « introuvable » (ou erreur) du site. Variables facultatives : $titre, $message. */
if (!defined('VIEW_OK')) {
    http_response_code(403);
    exit;
}
$autre = current_lang() === 'fr' ? 'en' : 'fr';
$titre = $titre ?? t('notfound.titre');
$message = $message ?? t('notfound.texte');
?><!doctype html>
<html lang="<?= e(current_lang()) ?>">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title><?= e($titre) ?> — <?= e(t('cartes')) ?></title>
<?= favicon_lien(true) ?>
<link rel="stylesheet" href="<?= e(commun_url('polices.css')) ?>">
<link rel="stylesheet" href="<?= e(commun_url('style.css')) ?>">
</head>
<body class="accueil">
<main class="accueil-carte">
  <div class="entete-haut">
    <h1><?= e($titre) ?></h1>
    <button type="button" class="langue" data-langue="<?= e($autre) ?>" title="<?= e(t('autre_langue_titre')) ?>"><?= e(t('autre_langue')) ?></button>
  </div>
  <p><?= e($message) ?></p>
  <p><a class="bouton-principal" href="/"><?= e(t('notfound.retour')) ?></a></p>
</main>
<script src="<?= e(commun_url('accueil.js')) ?>"></script>
</body>
</html>
