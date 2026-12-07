<?php
/*
 * Accueil de Cartes en commun : choix de la carte (un jeu, ou une variante d'un jeu), réglage de la limite de noms
 * (le même pour tous les jeux : case Limiter, noms par heure, case Réserve ; valeurs par défaut propres à chaque jeu),
 * ouverture programmée (case « Ouvrir plus tard », date et heure), création de la partie. Variables : $erreur, $prochaine (429), $choix (carte présélectionnée,
 * « jeu » ou « jeu.variante »), $saisi (champs envoyés, pour les garder après une erreur).
 */
if (!defined('VIEW_OK')) {
    http_response_code(403);
    exit;
}
$erreur = $erreur ?? null;
$prochaine = $prochaine ?? null;
$saisi = $saisi ?? [];
$autre = current_lang() === 'fr' ? 'en' : 'fr';
$cartes = portail_cartes(false, (string) $choix);
// carte cochée : celle demandée (?jeu=sncf, ?jeu=stations.marseille, ou le jeu seul : sa première variante)
$coche = null;
foreach ($cartes as $val => $c) {
    if ($val === $choix || ($coche === null && $c['jeu'] === $choix)) {
        $coche = $val;
    }
}
$coche = $coche ?? array_keys($cartes)[0];
// cartes regroupées (réglage groupe de jeu.php : Communes de France et du Japon ; Stations et SNCF), dans l'ordre de
// leur premier jeu ; dans un groupe, nom court propre au groupe (court_groupe) s'il existe
$groupes = [];
foreach ($cartes as $val => $c) {
    $groupes[jeux()[$c['jeu']]['groupe'] ?? $c['jeu']][$val] = $c;
}
$nom_carte = function (array $c, bool $groupe): string {
    $t = textes_jeu($c['jeu']);
    $v = $c['variante'];
    if ($groupe && (isset($t['court_groupe']) || ($v !== '' && isset($t['court_groupe@' . $v])))) {
        return tj($c['jeu'], 'court_groupe', $v);
    }
    return tj($c['jeu'], 'court', $v);
};
$valeur = function (string $nom, int $defaut) use ($saisi): string {
    $v = $saisi[$nom] ?? null;
    return is_string($v) && strlen($v) <= 12 ? $v : (string) $defaut;
};
?><!doctype html>
<html lang="<?= e(current_lang()) ?>">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title><?= e(t('cartes')) ?></title>
<?= favicon_lien(true) ?>
<?= meta_apercu(t('cartes'), t('accueil.intro1'), '/', t('cartes')) ?>
<link rel="stylesheet" href="<?= e(commun_url('polices.css')) ?>">
<link rel="stylesheet" href="<?= e(commun_url('style.css')) ?>">
</head>
<body class="accueil">
<main class="accueil-carte">
  <div class="entete-haut">
    <h1><?= e(t('cartes')) ?></h1>
    <button type="button" class="langue" data-langue="<?= e($autre) ?>" title="<?= e(t('autre_langue_titre')) ?>"><?= e(t('autre_langue')) ?></button>
  </div>
  <p><?= e(t('accueil.intro1')) ?></p>
  <p><?= e(t('accueil.intro2')) ?></p>
  <?php if ($erreur !== null): ?>
    <p class="erreur" role="alert"><?= e($erreur) ?>
      <?php if ($prochaine !== null): ?>
        <?= str_replace('{heure}', '<time data-heure="' . (int) $prochaine . '">' . e(gmdate('H:i', (int) $prochaine)) . ' UTC</time>', e(t('home.reessayer'))) ?>
      <?php endif; ?>
    </p>
  <?php endif; ?>
  <form method="post" action="/" class="creation">
    <fieldset class="choix-carte">
      <legend><?= e(t('accueil.choix')) ?></legend>
      <?php foreach ($groupes as $g => $liste): $titre = count($liste) > 1; ?>
      <?php if ($titre): ?><div class="carte-groupe" role="group" aria-labelledby="groupe-<?= e($g) ?>">
        <p class="carte-groupe-titre" id="groupe-<?= e($g) ?>"><?= e(t('accueil.groupe.' . $g)) ?></p><?php endif; ?>
      <?php foreach ($liste as $val => $c): ?>
      <label class="carte-option">
        <input type="radio" name="carte" value="<?= e($val) ?>" data-jeu="<?= e($c['jeu']) ?>"<?= $val === $coche ? ' checked' : '' ?>>
        <span class="carte-nom"><?= e($nom_carte($c, $titre)) ?></span>
        <span class="carte-detail"><?= e(tj($c['jeu'], 'carte.desc', $c['variante'])) ?></span>
      </label>
      <?php endforeach; ?>
      <?php if ($titre): ?></div><?php endif; ?>
      <?php endforeach; ?>
    </fieldset>

    <?php foreach (jeux() as $id => $j):
        $l = limite_jeu($j);
        $p = $id . '-';
        // cases Limiter et Réserve : cochées par défaut, ou ce qui a été envoyé (formulaire renvoyé après une erreur)
        $envoye = isset($saisi[$p . 'limite']) || isset($saisi[$p . 'limiter']);
        $v = [
            'limiter' => $envoye ? ($saisi[$p . 'limiter'] ?? '1') !== '0' : (bool) $l['limiter_coche'],
            'reserve' => $envoye ? isset($saisi[$p . 'reserve']) : (bool) $l['reserve_cochee'],
            'limite' => $valeur($p . 'limite', (int) $l['jour']),
            'nuit' => $valeur($p . 'nuit', (int) $l['nuit']),
            'plafond' => $valeur($p . 'plafond', (int) $l['plafond']),
        ];
        $legende = e(t('accueil.reglages')) . ' <span class="reglages-jeu">· ' . e(tj($id, 'court')) . '</span>';
        $attrs = ' data-jeu="' . e($id) . '"';
        require __DIR__ . '/reglages.php';
    endforeach; ?>
    <?php $plusTard = ($saisi['ouvrir_plus_tard'] ?? '') === '1';
    $quand = is_string($saisi['ouverture'] ?? null) && strlen($saisi['ouverture']) <= 19 ? $saisi['ouverture'] : ''; ?>
    <fieldset class="ouverture">
      <legend><?= e(t('ouverture.legende')) ?></legend>
      <label class="reglage-case">
        <input type="checkbox" name="ouvrir_plus_tard" value="1"<?= $plusTard ? ' checked' : '' ?>>
        <span><?= e(t('ouverture.plus_tard')) ?></span>
      </label>
      <div class="reglages-ouverture"<?= $plusTard ? '' : ' hidden' ?>>
        <label class="reglage">
          <span><?= e(t('ouverture.quand')) ?></span>
          <input type="datetime-local" name="ouverture" value="<?= e($quand) ?>" required<?= $plusTard ? '' : ' disabled' ?>>
        </label>
        <input type="hidden" name="ouverture_ts" value=""<?= $plusTard ? '' : ' disabled' ?>>
        <p class="petit"><?= e(t('ouverture.aide')) ?></p>
      </div>
    </fieldset>
    <button type="submit" class="bouton-principal"><?= e(t('home.creer')) ?></button>
  </form>
</main>
<script src="<?= e(commun_url('accueil.js')) ?>"></script>
</body>
</html>
