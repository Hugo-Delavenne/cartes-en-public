<?php
/* Administration du site : les jeux, leur nombre de parties, lien vers l'administration de chacun. */
if (!defined('VIEW_OK')) {
    http_response_code(403);
    exit;
}
/** @var string $racineAdmin */
/** @var array $comptes */
/** @var bool $portail */
?><!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="robots" content="noindex, nofollow">
<title>Administration — <?= e(t('cartes')) ?></title>
<?= favicon_lien(true) ?>
<link rel="stylesheet" href="<?= e(commun_url('polices.css')) ?>">
<link rel="stylesheet" href="<?= e(commun_url('style.css')) ?>">
</head>
<body class="admin">
<main>
  <h1>Administration</h1>
  <p class="petit">Cartes en commun · <?= e(SITE_URL) ?> · anciens domaines : <?= ANCIENS_DOMAINES === 'rediriger'
      ? 'redirigés vers ce site (avec le joueur)' : 'servis tels quels' ?>.</p>
  <table class="admin-table admin-jeux">
    <thead><tr><th>Jeu</th><th>Base</th><th>Ancien domaine</th><th>Parties</th></tr></thead>
    <tbody>
    <?php foreach (jeux() as $id => $j): ?>
      <tr>
        <td><a href="<?= e($racineAdmin . '/' . $id) ?>"><?= e(tj($id, 'site')) ?></a></td>
        <td><code><?= e($j['base']) ?></code></td>
        <td><?= e(implode(', ', (array) ($j['ancien_domaine'] ?? []))) ?></td>
        <td class="nb"><?= $comptes[$id] === null ? '<span class="admin-err">base inaccessible</span>' : (int) $comptes[$id] ?></td>
      </tr>
    <?php endforeach; ?>
    </tbody>
  </table>
  <p class="petit">Base du portail (<code><?= e(BASE_PORTAIL) ?></code>, jeton → jeu) :
    <?= $portail ? 'présente.' : '<span class="admin-err">absente</span> : chaque jeton est cherché dans les bases des jeux. Voir sql/portail.sql et le README.' ?></p>
</main>
</body>
</html>
