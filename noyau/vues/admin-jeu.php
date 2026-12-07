<?php
/* Administration d'un jeu à moteur « noms » : parties, joueurs, codes, liens personnels ; limite d'une partie ; fusion. */
if (!defined('VIEW_OK')) {
    http_response_code(403);
    exit;
}
/** @var string $url */
/** @var array $parties */
/** @var string $modifie */
/** @var string $erreurJeton */
/** @var string $quoi */
/** @var string $raison */
$raisons = [
    'confirmer' => 'cocher la case de confirmation.',
    'joueur' => 'joueur inconnu ou déjà fusionné (la page avait peut-être changé).',
    'meme' => 'choisir deux joueurs différents.',
];
$base = base_url();
$creuses = limite_creuses();
$maxJour = (int) limite_jeu()['max_jour'];
$maxPlafond = (int) limite_jeu()['max_plafond'];
$nbJoueurs = 0;
foreach ($parties as $p) {
    $nbJoueurs += count($p['joueurs']);
}
$variantes = count(jeu_variantes()) > 1;
$racine = substr($url, 0, strrpos($url, '/'));
$vides = admin_vides($parties, $modifie, $erreurJeton);
?><!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="robots" content="noindex, nofollow">
<title>Administration — <?= e(t('site')) ?></title>
<?= favicon_lien() ?>
<link rel="stylesheet" href="<?= e(commun_url('polices.css')) ?>">
<link rel="stylesheet" href="<?= e(commun_url('style.css')) ?>">
</head>
<body class="admin">
<main>
  <p class="admin-fil"><a href="<?= e($racine) ?>">Administration</a> · <?= e(t('site')) ?></p>
  <h1><?= e(t('site')) ?></h1>
  <p class="petit"><?= count($parties) ?> partie<?= count($parties) > 1 ? 's' : '' ?>, <?= $nbJoueurs ?> joueur<?= $nbJoueurs > 1 ? 's' : '' ?>.
    Dates en UTC.
    La limite de noms (gain par heure, 0 = pas de limite ; sans réserve, limite par heure pleine, de xx:00 à xx:59 ;
    avec réserve, chaque joueur part du gain par heure, en regagne autant à chaque heure pleine, seulement le gain de
    nuit entre <?= (int) $creuses[0] ?> h et <?= (int) $creuses[1] ?> h, heure de Paris, sans dépasser la réserve
    maximale ; recalculée depuis la création de la partie)
    et la fusion des joueurs se font ici et s'appliquent tout de suite. Un lien personnel permet de jouer à la place du joueur : ne l'envoyer qu'à lui.</p>
  <?php if ($vides): ?>
  <input type="checkbox" id="voir-vides" class="voir-vides" autocomplete="off">
  <label for="voir-vides" class="voir-vides-label petit">Afficher aussi <?= count($vides) === 1 ? 'la partie vide' : 'les ' . count($vides) . ' parties vides' ?> (sans titre, sans nom ni joueur)</label>
  <?php endif; ?>
  <?php foreach ($parties as $p): ?>
  <section class="admin-partie<?= isset($vides[$p['jeton']]) ? ' admin-vide' : '' ?>" id="p-<?= e($p['jeton']) ?>">
    <h2><a href="<?= e($base . '/' . $p['jeton']) ?>"><?= e($p['titre'] !== '' ? $p['titre'] : t('sans_titre')) ?></a>
      <span class="petit"><?= e($p['jeton']) ?></span></h2>
    <p class="petit"><?= $variantes ? e(tr('court', $p['variante'])) . ' · ' : '' ?>créée le <?= e(substr($p['cree'], 0, 16)) ?> ·
      <?= e($p['score']) ?> (<?= (int) $p['noms'] ?> noms)</p>
    <p class="petit admin-liens">Organisateur : <a href="<?= e(partie_url_orga($p['game'], $p['liens'])) ?>"><?= e(partie_url_orga($p['game'], $p['liens'])) ?></a><br>
      Spectateur : <a href="<?= e(partie_url_spectateur($p['liens'])) ?>"><?= e(partie_url_spectateur($p['liens'])) ?></a></p>
    <form class="admin-limite" method="post" action="<?= e($url) ?>">
      <input type="hidden" name="jeton" value="<?= e($p['jeton']) ?>">
      <label>Gain par heure
        <input type="number" name="limite" value="<?= (int) $p['limite'] ?>" min="0" max="<?= $maxJour ?>" step="1" required inputmode="numeric"></label>
      <label><input type="checkbox" name="reserve" value="1"<?= $p['reserve'] ? ' checked' : '' ?>> Réserve</label>
      <label>Gain de nuit
        <input type="number" name="nuit" value="<?= (int) $p['nuit'] ?>" min="0" max="<?= $maxJour ?>" step="1" required inputmode="numeric"></label>
      <label>Réserve maximale
        <input type="number" name="plafond" value="<?= (int) $p['plafond'] ?>" min="0" max="<?= $maxPlafond ?>" step="1" required inputmode="numeric"></label>
      <button type="submit">Enregistrer</button>
      <span class="petit"><?php
        if ($p['limite'] <= 0) {
            echo 'pas de limite';
        } elseif ($p['reserve']) {
            echo '+' . (int) $p['limite'] . ' noms par heure, +' . (int) $p['nuit'] . ' la nuit, réserve de ' . (int) $p['plafond'] . ' au plus';
        } else {
            echo (int) $p['limite'] . ' noms par joueur et par heure, sans réserve (gain de nuit et réserve maximale ignorés)';
        }
        echo $p['limite_defaut'] ? ' (valeurs par défaut du jeu)' : ''; ?></span>
      <?php if ($quoi === 'limite' && $modifie === $p['jeton']): ?><span class="admin-ok" role="status">Enregistré.</span><?php endif; ?>
      <?php if ($quoi === 'limite' && $erreurJeton === $p['jeton']): ?><span class="admin-err" role="alert">Refusé : gains entiers de 0 à <?= $maxJour ?>, réserve entière du gain à <?= $maxPlafond ?>.</span><?php endif; ?>
    </form>
    <?php if (!$p['joueurs']): ?>
      <p class="petit">Aucun joueur.</p>
    <?php else: ?>
    <div class="admin-defile">
    <table class="admin-table">
      <thead><tr><th>Joueur</th><th><?= e(tr('stat.' . cfg('page.compteurs')[0], $p['variante'])) ?></th><th>Créé le</th><th>Code</th><th>Lien personnel</th></tr></thead>
      <tbody>
      <?php foreach ($p['joueurs'] as $j): $lien = $base . '/' . $p['jeton'] . '?code=' . $j['code']; ?>
        <tr<?= $j['fusionne'] !== null ? ' class="admin-fusionne"' : '' ?>>
          <td><?= e($j['nom']) ?><?= $j['pseudo'] ? '' : ' <span class="petit">(sans pseudo)</span>' ?>
            <?php if ($j['fusionne'] !== null): ?><br><span class="petit">fusionné dans <?= e($j['fusionne_nom']) ?> : son code mène à ce joueur</span><?php endif; ?></td>
          <td class="nb"><?= $j['fusionne'] !== null ? '—' : (int) $j['score'] ?></td>
          <td><?= e(substr($j['cree'], 0, 16)) ?></td>
          <td><code><?= e($j['code']) ?></code></td>
          <td><a href="<?= e($lien) ?>"><?= e($lien) ?></a></td>
        </tr>
      <?php endforeach; ?>
      </tbody>
    </table>
    </div>
    <?php $actifs = array_values(array_filter($p['joueurs'], function ($j) { return $j['fusionne'] === null; })); ?>
    <?php if (count($actifs) >= 2): ?>
    <form class="admin-fusion" method="post" action="<?= e($url) ?>">
      <input type="hidden" name="action" value="fusion">
      <input type="hidden" name="jeton" value="<?= e($p['jeton']) ?>">
      <label>Fusionner
        <select name="source" required>
          <option value="">joueur…</option>
          <?php foreach ($actifs as $j): ?><option value="<?= (int) $j['id'] ?>"><?= e($j['nom']) ?> (<?= (int) $j['score'] ?>)</option><?php endforeach; ?>
        </select></label>
      <label>dans
        <select name="cible" required>
          <option value="">joueur…</option>
          <?php foreach ($actifs as $j): ?><option value="<?= (int) $j['id'] ?>"><?= e($j['nom']) ?> (<?= (int) $j['score'] ?>)</option><?php endforeach; ?>
        </select></label>
      <label class="admin-confirme"><input type="checkbox" name="confirme" value="1" required> je confirme (sans retour possible)</label>
      <button type="submit">Fusionner</button>
      <?php if ($quoi === 'fusion' && $modifie === $p['jeton']): ?><span class="admin-ok" role="status">Fusionné.</span><?php endif; ?>
      <?php if ($quoi === 'fusion' && $erreurJeton === $p['jeton']): ?><span class="admin-err" role="alert">Refusé : <?= e($raisons[$raison] ?? 'partie inconnue.') ?></span><?php endif; ?>
      <p class="petit">Le premier joueur disparaît dans le second : ses noms comptent pour lui, son code et ses appareils mènent à lui, son pseudo et sa couleur sont libérés.</p>
    </form>
    <?php endif; ?>
    <?php endif; ?>
  </section>
  <?php endforeach; ?>
</main>
</body>
</html>
