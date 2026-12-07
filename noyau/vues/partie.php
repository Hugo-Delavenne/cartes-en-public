<?php
/*
 * Page d'une partie des jeux à moteur « noms », et sa vue spectateur ($spectateur : sans saisie, sans joueur, sans
 * liste des noms ni rejeu ; voir « Partage d'une partie » dans noyau.php). Ce qui change d'un jeu à l'autre vient de son réglage « page »
 * (jeu.php) : compteurs, tris, filtres de la liste, colonnes du classement, filtre des quêtes, option de l'annonce
 * épique, style du champ de saisie, nombre de sources ; les textes, de ses fichiers lang/.
 */
if (!defined('VIEW_OK')) {
    http_response_code(403);
    exit;
}
/** @var array $game */
$spectateur = !empty($spectateur);
$liensPartage = partie_liens($game);
$page = cfg('page');
$variante = game_variante($game);
$site = tr('site', $variante);
$config = [
    'jeu' => cfg('id'),
    'jeton' => $spectateur ? '' : $game['token'],
    'spectateur' => $spectateur ? $liensPartage['spectateur'] : null,
    'versionPage' => version_page(),
    'variante' => $variante,
    'base' => '/jeux/' . cfg('id') . '/',
    'donnees' => variante_donnees($variante),
    'version' => (int) cfg('version', 1),
    'langue' => current_lang(),
    'locale' => t('locale'),
    'site' => $site,
    'sansTitre' => t('sans_titre'),
    't' => texts()['js'],
];
$titre = $game['title'];
$compteurs = $page['compteurs'];
?><!doctype html>
<html lang="<?= e(current_lang()) ?>">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<title><?= e(($titre !== '' ? $titre . ' — ' . $site : $site) . ($spectateur ? ' · ' . t('spectateur.court') : '')) ?></title>
<?= favicon_lien() ?>
<?= meta_apercu($titre !== '' ? $titre : t('sans_titre'), score_texte(game_score($game), $variante),
    $spectateur ? '/s/' . $liensPartage['spectateur'] : '/' . $game['token'], $site) ?>
<?php if ($spectateur): ?><meta name="robots" content="noindex"><?php endif; ?>
<link rel="stylesheet" href="<?= e(commun_url('polices.css')) ?>">
<link rel="stylesheet" href="<?= e(commun_url('style.css')) ?>">
<link rel="stylesheet" href="<?= e(commun_url('partage.css')) ?>">
<?php if (is_file(jeu_fichier('assets/style.css'))): ?>
<link rel="stylesheet" href="<?= e(jeu_url('assets/style.css')) ?>">
<?php endif; ?>
</head>
<body class="partie jeu-<?= e(cfg('id')) ?><?= $spectateur ? ' vue-spectateur' : '' ?>">
<?php if (!$spectateur) { $quoi = 'bandeau'; require __DIR__ . '/partage.php'; require __DIR__ . '/regles.php'; require __DIR__ . '/parties.php'; } ?>
<script type="application/json" id="config"><?= json_encode($config, JSON_HEX_TAG | JSON_HEX_AMP | JSON_UNESCAPED_UNICODE) ?></script>

<div class="cadre">
  <button type="button" class="haut-btn" id="haut-btn" hidden title="<?= e(t('ter.haut')) ?>" aria-label="<?= e(t('ter.haut')) ?>">
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
  </button>
  <section class="commandes">
    <header class="entete">
      <?php require __DIR__ . '/entete.php'; ?>
      <h1 id="titre"<?= $spectateur ? '' : ' tabindex="0" title="' . e(t('titre.renommer')) . '"' ?><?= $titre === '' ? ' class="sans-titre"' : '' ?>><?= e($titre !== '' ? $titre : t('sans_titre')) ?></h1>
      <?php if ($spectateur): ?>
      <p class="spectateur-note"><span class="spectateur-pastille"><?= e(t('spectateur.court')) ?></span></p>
      <?php endif; ?>
      <form id="titre-form" hidden>
        <input id="titre-champ" maxlength="<?= (int) MAX_TITLE ?>" aria-label="<?= e(t('titre.aria')) ?>">
      </form>
      <div class="moi-barre"<?= $spectateur ? ' hidden' : '' ?>>
        <button type="button" id="ma-couleur" class="ma-couleur" title="<?= e(t('couleur')) ?>" aria-label="<?= e(t('couleur')) ?>" aria-expanded="false"></button>
        <input id="pseudo" maxlength="<?= (int) MAX_PSEUDO ?>" aria-label="<?= e(t('pseudo')) ?>" placeholder="<?= e(t('pseudo')) ?>">
        <button type="button" id="bouton-appareil" class="bouton-appareil" aria-expanded="false"><?= e(t('appareil')) ?></button>
      </div>
      <div class="nuancier" id="nuancier" role="radiogroup" aria-label="<?= e(t('couleur')) ?>" hidden></div>
      <div class="appareil" id="appareil" hidden>
        <p><?= e(t('appareil.texte')) ?></p>
        <p class="code" id="mon-code">—</p>
        <p class="petit"><?= e(t('appareil.lien')) ?> <a id="mon-lien" href="#">—</a></p>
        <p class="petit"><?= e(t('appareil.attention')) ?></p>
        <form id="code-form" class="code-form">
          <input id="code-champ" placeholder="<?= e(t('appareil.champ')) ?>" maxlength="9" aria-label="<?= e(t('appareil.champ')) ?>">
          <button type="submit"><?= e(t('appareil.reprendre')) ?></button>
        </form>
      </div>
    </header>

    <form id="saisie"<?= $spectateur ? ' hidden' : '' ?> class="saisie saisie-<?= e($page['saisie'] ?? 'plaque') ?>" autocomplete="off">
      <input id="champ" type="text" placeholder="<?= e(tr('saisie.placeholder', $variante)) ?>" aria-label="<?= e(tr('saisie.placeholder', $variante)) ?>"
             autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="send">
    </form>
    <div class="message" id="message" role="status" aria-live="polite"></div>
    <div class="quota" id="quota"<?= $spectateur ? ' hidden' : '' ?>></div>
    <div class="compteurs compteurs-<?= count($compteurs) ?>" aria-live="polite">
      <?php foreach ($compteurs as $i => $c): ?>
      <div class="stat<?= $i === 0 ? ' stat-principale' : '' ?>">
        <div class="stat-libelle"><?= e(tr('stat.' . $c, $variante)) ?></div>
        <div class="stat-valeur"><span id="nb-<?= e($c) ?>">0</span><span class="stat-total"> / <span id="nb-<?= e($c) ?>-total">…</span></span></div>
      </div>
      <?php endforeach; ?>
    </div>
  </section>

  <section class="zone-carte" aria-label="<?= e(t('carte')) ?>">
    <canvas id="carte"></canvas>
    <div class="carte-boutons">
      <button type="button" id="zoom-plus" title="<?= e(t('zoom.plus')) ?>" aria-label="<?= e(t('zoom.plus')) ?>"><?= icone('plus') ?></button>
      <button type="button" id="zoom-moins" title="<?= e(t('zoom.moins')) ?>" aria-label="<?= e(t('zoom.moins')) ?>"><?= icone('moins') ?></button>
      <button type="button" id="zoom-tout" title="<?= e(t('zoom.tout')) ?>" aria-label="<?= e(t('zoom.tout')) ?>"><?= icone('ensemble') ?></button>
      <button type="button" id="plein-ecran" title="<?= e(t('plein_ecran')) ?>" aria-label="<?= e(t('plein_ecran')) ?>" aria-pressed="false"><?= icone('entrer', 'i-entrer') ?><?= icone('sortir', 'i-sortir') ?></button>
      <button type="button" id="rejeu"<?= $spectateur ? ' hidden' : '' ?> title="<?= e(t('rejeu')) ?>" aria-label="<?= e(t('rejeu')) ?>"><?= icone('jouer', 'i-jouer') ?><?= icone('arret', 'i-arret') ?></button>
    </div>
    <div class="pastilles">
      <div class="pastille-filtre" id="pastille-filtre" hidden>
        <span class="puce" id="pastille-puce"></span><span id="pastille-texte"></span>
        <button type="button" id="pastille-fermer" aria-label="×">×</button>
      </div>
      <div class="pastille-filtre" id="pastille-quete" hidden>
        <span class="pastille-quete-tete" id="pastille-quete-tete"></span>
        <button type="button" id="pastille-quete-fermer" aria-label="<?= e(t('quete.fermer')) ?>" title="<?= e(t('quete.fermer')) ?>">×</button>
      </div>
    </div>
    <div class="pastille-rejeu" id="pastille-rejeu" hidden></div>
    <div class="barre-rejeu" id="barre-rejeu" hidden><div id="barre-rejeu-avance"></div></div>
    <div class="infobulle" id="infobulle" hidden></div>
    <div class="chargement" id="chargement"><?= e(t('chargement')) ?></div>
  </section>

  <section class="volets">
    <nav class="onglets" role="tablist">
      <button type="button" role="tab" data-onglet="liste" aria-selected="<?= $spectateur ? 'false' : 'true' ?>"<?= $spectateur ? ' hidden' : '' ?>><?= e(tr('onglet.liste', $variante)) ?> <span id="nb-onglet-liste"></span></button>
      <button type="button" role="tab" data-onglet="joueurs" aria-selected="<?= $spectateur ? 'true' : 'false' ?>"><?= e(t('onglet.joueurs')) ?> <span id="nb-onglet-joueurs"></span></button>
      <button type="button" role="tab" data-onglet="quetes" aria-selected="false"><?= e(t('onglet.quetes')) ?> <span id="nb-quetes"></span></button>
    </nav>

    <section class="panneau" id="panneau-liste" role="tabpanel"<?= $spectateur ? ' hidden' : '' ?>>
      <div class="outils-liste">
        <select id="tri" aria-label="<?= e(t('tri')) ?>">
          <?php foreach ($page['tris'] as $x): ?>
          <option value="<?= e($x) ?>"><?= e(tr('tri.' . $x, $variante)) ?></option>
          <?php endforeach; ?>
        </select>
        <?php foreach ($page['filtres'] as $x): ?>
        <select id="filtre-<?= e($x) ?>" aria-label="<?= e(tr('filtre.' . $x, $variante)) ?>"></select>
        <?php endforeach; ?>
        <select id="filtre-joueur" aria-label="<?= e(t('filtre.joueur')) ?>"></select>
      </div>
      <ol class="liste" id="liste"></ol>
      <p class="vide" id="liste-vide"></p>
    </section>

    <section class="panneau" id="panneau-joueurs" role="tabpanel"<?= $spectateur ? '' : ' hidden' ?>>
      <table class="classement">
        <thead>
          <tr><th></th><th><?= e(t('classement.joueur')) ?></th>
            <?php foreach ($page['classement'] as $i => $x): ?>
            <th><button type="button" data-tri="<?= e($x) ?>"<?= $i === 0 ? ' class="actif"' : '' ?>><?= e(tr('classement.' . $x, $variante)) ?></button></th>
            <?php endforeach; ?></tr>
        </thead>
        <tbody id="classement"></tbody>
      </table>
      <p class="petit"><?= e(tr('classement.aide', $variante)) ?></p>
    </section>

    <section class="panneau" id="panneau-quetes" role="tabpanel" hidden>
      <?php if (!empty($page['palmares'])): ?>
      <div class="vues-quetes" role="radiogroup" aria-label="<?= e(t('quetes.vue')) ?>">
        <input type="radio" name="vue-quetes" id="vq-quetes" value="quetes" checked autocomplete="off"><label for="vq-quetes"><?= e(t('quetes.vue.quetes')) ?></label>
        <input type="radio" name="vue-quetes" id="vq-palmares" value="palmares" autocomplete="off"><label for="vq-palmares"><?= e(t('quetes.vue.palmares')) ?></label>
      </div>
      <div id="palmares" hidden></div>
      <?php endif; ?>
      <?php if (!empty($page['filtre_quetes'])): ?>
      <select id="quetes-filtre" class="quetes-filtre" aria-label="<?= e(tr('quetes.filtre', $variante)) ?>"></select>
      <?php endif; ?>
      <div id="quetes"></div>
      <?php if (($page['epique'] ?? '') === 'option'): ?>
      <label class="option-epique"><input type="checkbox" id="opt-epique" checked> <?= e(tr('epique.option', $variante)) ?></label>
      <?php endif; ?>
    </section>

    <details class="sources">
      <summary><?= e(t('sources')) ?></summary>
      <ul>
        <?php for ($k = 1; $k <= (int) ($page['sources'] ?? 6); $k++): if (tr('sources.' . $k, $variante) !== 'sources.' . $k): ?>
        <li><?= e(tr('sources.' . $k, $variante)) ?></li>
        <?php endif; endfor; ?>
      </ul>
    </details>
  </section>
</div>
<div class="notifications" id="notifications" aria-live="polite"></div>
<div class="epique" id="epique" hidden aria-hidden="true">
  <div class="epique-bande">
    <div class="epique-titre"><span class="epique-halo" id="epique-halo"></span><span class="epique-texte" id="epique-texte"></span></div>
    <div class="epique-sous" id="epique-sous"></div>
  </div>
</div>
<script src="<?= e(jeu_url('assets/carte.js')) ?>"></script>
<script src="<?= e(commun_url('partage.js')) ?>"></script>
<script src="<?= e(commun_url('favicon.js')) ?>"></script>
<script src="<?= e(commun_url('partie.js')) ?>"></script>
<script src="<?= e(jeu_url('assets/jeu.js')) ?>"></script>
</body>
</html>
