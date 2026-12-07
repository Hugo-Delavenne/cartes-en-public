<?php
/* Moteur « territoires » : page d'une partie (commun/territoires.js), dans l'enveloppe commune du site : en-tête
   (Cartes en commun · Communes), polices, boutons de carte, aperçu des liens. Ce qui est propre au pays vient du jeu :
   textes territoire.* de lang/, réglage territoire de jeu.php (envoyé à la page dans #territoire), quêtes dans
   assets/pays.js, données dans data/. Variables : $game, $spectateur (vue spectateur : ni saisie, ni joueur, ni liste
   des communes, rejeu ou PDF ; aucun nom de commune affiché ; le palmarès reste). Les requêtes de la partie vont à
   /JETON/… (portail), celles de la vue spectateur à /s/SPECTATEUR/etat. */
if (!defined('VIEW_OK')) {
    http_response_code(403);
    exit;
}
$spectateur = !empty($spectateur);
$liensPartage = partie_liens($game);
$sansChiffres = (bool) cfg('territoire.sans_chiffres', false);
$site = t('site');
$pageTitle = ($game['title'] !== null ? $game['title'] . ' · ' : '') . $site . ($spectateur ? ' · ' . t('ter.spectateur') : '');
$n = db_one('SELECT COUNT(*) AS n FROM game_communes WHERE game_id = ? AND removed_event_id IS NULL', 'i', [$game['id']]);
$n = (int) ($n['n'] ?? 0);
// réglages du pays pour commun/territoires.js (l'ordre des abréviations compte : celui de jeu.php)
$abreviations = [];
foreach (cfg('territoire.abreviations', []) as $court => $long) {
    $abreviations[] = [$court, $long];
}
$territoire = [
    'jeu' => cfg('id'),
    'site' => $site,
    'abreviations' => $abreviations,
    'horsSurface' => cfg('territoire.hors_surface', []),
    'kmParUnite' => (float) cfg('territoire.km_par_unite', 1),
    'codesDeps' => (bool) cfg('territoire.codes_deps', true),
    'pdfQr' => cfg('territoire.pdf_qr'),
    'pdfRegles' => cfg('territoire.pdf_regles'),
    'sansChiffres' => $sansChiffres,
    'langue' => current_lang(),
    'locale' => t('locale'),
    't' => texts()['territoires'] ?? [],
    'textes' => [
        'tout' => t('territoire.tout'),
        'deSurface' => t('territoire.de_surface'),
        'surfaceDetail' => t('territoire.surface_detail'),
        'horsSurface' => t('territoire.hors_surface'),
        'sourcesPdf' => t('territoire.sources_pdf'),
    ],
];
?><!doctype html>
<html lang="<?= e(current_lang()) ?>">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="referrer" content="no-referrer">
<title><?= e($pageTitle) ?></title>
<?= favicon_lien() ?>
<?= meta_apercu($game['title'] !== null ? $game['title'] : t('ter.sans_titre'),
    str_replace(['{n}', '{total}'], [format_nombre($n), format_nombre(nombre_communes())],
        (texts()['ter.apercu'] ?? ['', ''])[current_lang() === 'en' ? ($n === 1 ? 0 : 1) : ($n > 1 ? 1 : 0)]),
    $spectateur ? '/s/' . $liensPartage['spectateur'] : '/' . $game['token'], $site) ?>
<?php if ($spectateur): ?><meta name="robots" content="noindex"><?php endif; ?>
<link rel="stylesheet" href="<?= e(commun_url('polices.css')) ?>">
<link rel="stylesheet" href="<?= e(commun_url('territoires.css')) ?>">
<link rel="stylesheet" href="<?= e(commun_url('partage.css')) ?>">
</head>
<body class="page-game<?= $spectateur ? ' vue-spectateur' : '' ?>"
      data-token="<?= e($spectateur ? '' : $game['token']) ?>"
      data-spectateur="<?= e($spectateur ? $liensPartage['spectateur'] : '') ?>"
      data-vpage="<?= e(version_page()) ?>"
      data-base="<?= e('/jeux/' . cfg('id')) ?>"
      data-libs="/commun/lib"
      data-vlibs="<?= (int) VERSION_COMMUN ?>"
      data-v="<?= (int) cfg('version', 1) ?>"
      data-palette="<?= (int) PALETTE_SIZE ?>">
<script type="application/json" id="territoire"><?= json_encode($territoire, JSON_HEX_TAG | JSON_HEX_AMP | JSON_UNESCAPED_UNICODE) ?></script>
<?php if (!$spectateur) {
    $quoi = 'bandeau';
    require __DIR__ . '/partage.php';
    $variante = '';
    require __DIR__ . '/regles.php';
    require __DIR__ . '/parties.php';
} ?>
<div class="app">
  <button type="button" class="haut-btn" id="haut-btn" hidden title="<?= e(t('ter.haut')) ?>" aria-label="<?= e(t('ter.haut')) ?>">
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
  </button>
  <section class="controls" aria-label="<?= e(t('ter.saisie_aria')) ?>">
    <div class="masthead">
      <span class="site-ligne"><a class="brand" href="/?jeu=<?= e(cfg('id')) ?>" title="<?= e(t('retour')) ?>"><?= e(t('cartes')) ?></a><span class="site-sep"> · </span><?php if (!$spectateur): ?><button type="button" class="site-jeu jeu-choix" data-mes-parties aria-haspopup="dialog" aria-expanded="false" title="<?= e(t('parties.titre_btn')) ?>"><?= e(t('court')) ?><svg class="jeu-choix-fleche" viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M3 4.5l3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button><?php else: ?><span class="site-jeu"><?= e(t('court')) ?></span><?php endif; ?></span>
      <span class="net" id="net" hidden><?= e(t('ter.connexion')) ?></span>
      <span class="masthead-actions">
        <?php if ($spectateur): ?>
        <span class="chip-btn chip-spectateur"><?= e(t('ter.spectateur')) ?></span>
        <?php else: ?>
        <button type="button" class="chip-btn" id="noms-mode" hidden><?= icone_bouton('ecriture') ?></button>
        <button type="button" class="chip-btn" data-regles title="<?= e(t('regles.titre')) ?>" aria-label="<?= e(t('regles.lien')) ?>"><?= icone_bouton('regles') ?></button>
        <?php $quoi = 'boutons'; $classe = 'chip-btn'; require __DIR__ . '/partage.php'; endif; ?>
        <?php $autre = current_lang() === 'fr' ? 'en' : 'fr'; if (in_array($autre, cfg('langues', ['fr']), true)): ?>
        <button type="button" class="chip-btn langue" data-langue="<?= e($autre) ?>" title="<?= e(t('autre_langue')) ?> · <?= e(t('autre_langue_titre')) ?>" aria-label="<?= e(t('autre_langue')) ?>"><?= icone_bouton('langue') ?></button>
        <?php endif; ?>
        <button type="button" class="chip-btn" id="export-pdf" title="<?= e(t('ter.pdf_titre')) ?>" aria-label="<?= e(t('ter.pdf_menu')) ?>"<?= $spectateur ? ' hidden' : '' ?>><?= icone_bouton('pdf') ?></button>
        <button type="button" class="chip-btn" id="share" title="<?= e(t('ter.copier')) ?>" aria-label="<?= e(t('ter.copier')) ?>"<?= $spectateur ? ' hidden' : '' ?>><?= icone_bouton('lien') ?></button>
        </span>
      </span>
    </div>

    <input id="game-title" class="title-input" type="text" maxlength="<?= (int) MAX_TITLE ?>"
           placeholder="<?= e(t('ter.sans_titre')) ?>" aria-label="<?= e(t('ter.titre_aria')) ?>" autocomplete="off"
           value="<?= e($game['title'] ?? '') ?>"<?= $spectateur ? ' readonly tabindex="-1"' : '' ?>>

    <div class="me"<?= $spectateur ? ' hidden' : '' ?>>
      <button type="button" class="swatch-btn" id="me-color" aria-haspopup="true" aria-expanded="false" aria-controls="palette" aria-label="<?= e(t('ter.couleur')) ?>">
        <span class="swatch" id="me-swatch"></span>
      </button>
      <input id="me-pseudo" class="pseudo-input" type="text" maxlength="<?= (int) MAX_PSEUDO ?>"
             placeholder="<?= e(t('ter.pseudo')) ?>" aria-label="<?= e(t('ter.pseudo')) ?>" autocomplete="off" spellcheck="false">
      <button type="button" class="link-btn" id="device-btn" aria-expanded="false" aria-controls="device"><?= e(t('ter.appareil')) ?></button>
      <span class="me-note" id="me-note"><?= e(t('ter.rejoindre')) ?></span>
    </div>
    <div class="palette" id="palette" hidden role="group" aria-label="<?= e(t('ter.couleurs')) ?>"></div>
    <div class="device" id="device" hidden>
      <div class="device-mine" id="device-mine" hidden>
        <span class="device-label"><?= e(t('ter.code')) ?></span>
        <span class="device-code" id="device-code">····-····</span>
        <span class="device-help"><?= e(t('ter.code_aide')) ?></span>
        <label class="device-label" for="device-link"><?= e(t('ter.lien')) ?></label>
        <input class="device-link" id="device-link" type="text" readonly value="" aria-describedby="device-link-help">
        <span class="device-help" id="device-link-help"><?= e(t('ter.lien_aide')) ?></span>
      </div>
      <form class="device-claim" id="device-form" autocomplete="off">
        <label for="device-input"><?= e(t('ter.deja_joue')) ?></label>
        <div class="device-row">
          <input id="device-input" type="text" maxlength="12" placeholder="K7M2-PQ9X" autocapitalize="characters" autocomplete="off" spellcheck="false">
          <button type="submit"><?= e(t('ter.valider')) ?></button>
        </div>
      </form>
    </div>

    <form class="sign-form" id="sign-form" autocomplete="off"<?= $spectateur ? ' hidden' : '' ?>>
      <div class="sign<?= cfg('territoire.panneau') ? ' sign-' . e((string) cfg('territoire.panneau')) : '' ?>" id="sign">
        <input id="commune-input" type="text" placeholder="<?= e(t('ter.chargement')) ?>" disabled
               aria-label="<?= e(t('ter.nom_aria')) ?>" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done">
      </div>
      <p class="hint" id="hint"><?= e(t('ter.aide')) ?></p>
    </form>

    <p class="feedback" id="feedback" aria-live="polite"></p>

    <div class="stats">
      <div class="stat">
        <span class="label" title="<?= e(t('ter.noms_titre')) ?>"><?= e(t('ter.noms')) ?></span>
        <span class="value" id="stat-n">0</span>
        <span class="sub" id="stat-n-sub"><?= e(t('ter.zero_commune')) ?></span>
      </div>
      <?php if ($sansChiffres): /* territoire.sans_chiffres : communes trouvées, puis restantes */ ?>
      <div class="stat">
        <span class="label"><?= e(t('ter.stat_communes')) ?></span>
        <span class="value" id="stat-pop">0</span>
        <span class="sub" id="stat-pop-sub"><?= e(t('ter.zero_part')) ?></span>
      </div>
      <div class="stat">
        <span class="label"><?= e(t('ter.stat_reste')) ?></span>
        <span class="value" id="stat-area">0</span>
        <span class="sub" id="stat-area-sub"></span>
      </div>
      <?php else: ?>
      <div class="stat">
        <span class="label"><?= e(t('ter.habitants')) ?></span>
        <span class="value" id="stat-pop">0</span>
        <span class="sub" id="stat-pop-sub"><?= e(t('ter.zero_pop')) ?></span>
      </div>
      <div class="stat">
        <span class="label" title="<?= e(majuscule(t('territoire.surface_detail'))) ?>"><?= e(t('ter.surface')) ?></span>
        <span class="value" id="stat-area">0</span>
        <span class="sub" id="stat-area-sub"><?= e(t('ter.zero_pct')) ?> <?= e(t('territoire.de_surface')) ?></span>
      </div>
      <?php endif; ?>
      <div class="share-bar" aria-hidden="true"><span id="share-bar"></span></div>
      <p class="stat-hint" id="stat-hint" aria-live="polite"></p>
    </div>
  </section>

  <section class="map-pane" aria-label="<?= e(t('ter.carte_aria')) ?>">
    <canvas id="map" role="img" aria-label="<?= e(t('territoire.carte')) ?>"></canvas>
    <span class="map-status" id="map-status" hidden></span>
    <div class="map-filter" id="map-filter" hidden aria-live="polite">
      <span class="swatch" id="map-filter-swatch"></span>
      <span><?= e(t('ter.seulement')) ?> <b id="map-filter-name"></b></span>
      <button type="button" class="map-filter-clear" id="map-filter-clear" aria-label="<?= e(t('ter.tous_aria')) ?>" title="<?= e(t('ter.tous_aria')) ?>">×</button>
    </div>
    <div class="tip" id="tip" hidden></div>
    <div class="zoom-ctl">
      <button type="button" id="zoom-in" title="<?= e(t('ter.zoomer')) ?>" aria-label="<?= e(t('ter.zoomer')) ?>"><?= icone('plus') ?></button>
      <button type="button" id="zoom-out" title="<?= e(t('ter.dezoomer')) ?>" aria-label="<?= e(t('ter.dezoomer')) ?>"><?= icone('moins') ?></button>
      <button type="button" id="zoom-reset" title="<?= e(t('ter.ensemble')) ?>" aria-label="<?= e(t('ter.ensemble')) ?>"><?= icone('ensemble') ?></button>
      <button type="button" id="fullscreen" title="<?= e(t('ter.plein_ecran')) ?>" aria-label="<?= e(t('ter.plein_ecran_aria')) ?>" aria-pressed="false"><?= icone('entrer', 'fs-in') ?><?= icone('sortir', 'fs-out') ?></button>
      <button type="button" id="replay"<?= $spectateur ? ' hidden' : '' ?> title="<?= e(t('ter.rejeu')) ?>" aria-label="<?= e(t('ter.rejeu')) ?>"><?= icone('jouer', 'i-jouer') ?><?= icone('arret', 'i-arret') ?></button>
    </div>
    <div class="replay-pill" id="replay-bar" hidden aria-live="off">
      <span class="replay-date" id="replay-date"></span>
      <span class="replay-count" id="replay-count"></span>
    </div>
    <div class="replay-track" id="replay-track" hidden><span id="replay-progress"></span></div>
    <div class="map-scale" id="map-scale" hidden aria-hidden="true"><span id="map-scale-label"></span><i id="map-scale-bar"></i></div>
    <div class="toasts" id="toasts" aria-live="polite"></div>
  </section>

  <section class="list-pane" aria-label="<?= e(t('ter.liste_aria')) ?>">
    <div class="tabs" role="tablist">
      <button type="button" role="tab" id="tab-communes" aria-selected="<?= $spectateur ? 'false' : 'true' ?>" aria-controls="panel-communes"<?= $spectateur ? ' hidden' : '' ?>><?= e(t('ter.onglet_communes')) ?> <span id="tab-communes-n">0</span></button>
      <button type="button" role="tab" id="tab-players" aria-selected="<?= $spectateur ? 'true' : 'false' ?>" aria-controls="panel-players"><?= e(t('ter.onglet_joueurs')) ?> <span id="tab-players-n">0</span></button>
      <button type="button" role="tab" id="tab-quests" aria-selected="false" aria-controls="panel-quests"><?= e(t('ter.onglet_quetes')) ?> <span id="tab-quests-n"></span></button>
    </div>

    <div class="panel" id="panel-communes" role="tabpanel" aria-labelledby="tab-communes"<?= $spectateur ? ' hidden' : '' ?>>
      <div class="list-head list-filters">
        <label class="dep-filter" for="sort"><span class="visually-hidden"><?= e(t('ter.trier')) ?></span>
          <select id="sort" autocomplete="off">
            <option value="recent" selected><?= e(t('ter.tri.recent')) ?></option>
            <option value="old"><?= e(t('ter.tri.old')) ?></option>
            <?php if (!$sansChiffres): ?>
            <option value="desc"><?= e(t('ter.tri.desc')) ?></option>
            <option value="asc"><?= e(t('ter.tri.asc')) ?></option>
            <option value="large"><?= e(t('ter.tri.large')) ?></option>
            <option value="small"><?= e(t('ter.tri.small')) ?></option>
            <?php endif; ?>
            <option value="long"><?= e(t('ter.tri.long')) ?></option>
            <option value="short"><?= e(t('ter.tri.short')) ?></option>
          </select>
        </label>
        <label class="dep-filter" for="list-reg"><span class="visually-hidden"><?= e(t('ter.region')) ?></span>
          <select id="list-reg" autocomplete="off">
            <option value=""><?= e(majuscule(t('territoire.tout'))) ?></option>
          </select>
        </label>
        <label class="dep-filter" for="list-player"><span class="visually-hidden"><?= e(t('ter.joueur')) ?></span>
          <select id="list-player" autocomplete="off">
            <option value=""><?= e(t('ter.tous_joueurs')) ?></option>
          </select>
        </label>
      </div>
      <div class="list-scroll" id="list-scroll">
        <p class="empty" id="empty"><?= t('ter.vide') ?></p>
        <ol class="list" id="list"></ol>
      </div>
    </div>

    <div class="panel" id="panel-players" role="tabpanel" aria-labelledby="tab-players"<?= $spectateur ? '' : ' hidden' ?>>
      <div class="list-head">
        <label class="dep-filter" for="dep-filter"><?= e(t('ter.classement')) ?>
          <select id="dep-filter" autocomplete="off">
            <option value=""><?= e(majuscule(t('territoire.tout'))) ?></option>
          </select>
        </label>
      </div>
      <div class="list-scroll">
        <p class="empty" id="players-empty"><?= t('ter.personne') ?></p>
        <table class="ranking" id="ranking" hidden>
          <thead>
            <tr>
              <th scope="col"><?= e(t('ter.joueur')) ?></th>
              <th scope="col" class="num" data-rank="names" aria-sort="descending"><button type="button"><?= e(t('ter.noms')) ?></button></th>
              <th scope="col" class="num" data-rank="n" aria-sort="none" title="<?= e(t('ter.col_communes')) ?>"><button type="button"><?= e(t('ter.col_com')) ?></button></th>
              <?php if (!$sansChiffres): ?>
              <th scope="col" class="num" data-rank="pop" aria-sort="none" title="<?= e(t('ter.col_pop_titre', ['pays' => t('territoire.de_pays')])) ?>"><button type="button"><?= e(t('ter.col_pop')) ?></button></th>
              <th scope="col" class="num" data-rank="area" aria-sort="none" title="<?= e(t('ter.col_terr_titre', ['surface' => t('territoire.classement_surface')])) ?>"><button type="button"><?= e(t('ter.col_terr')) ?></button></th>
              <?php endif; ?>
            </tr>
          </thead>
          <tbody id="ranking-body"></tbody>
        </table>
      </div>
    </div>

    <div class="panel" id="panel-quests" role="tabpanel" aria-labelledby="tab-quests" hidden>
      <div class="list-head">
        <div class="segmented" role="radiogroup" aria-label="<?= e(t('ter.affichage')) ?>">
          <input type="radio" name="quest-view" id="qv-quests" value="quests" checked autocomplete="off"><label for="qv-quests"><?= e(t('ter.quetes')) ?></label>
          <input type="radio" name="quest-view" id="qv-awards" value="awards" autocomplete="off"><label for="qv-awards"><?= e(t('ter.palmares')) ?></label>
          <input type="radio" name="quest-view" id="qv-zones" value="zones" autocomplete="off"><label for="qv-zones"><?= e(t('ter.zones')) ?></label>
        </div>
        <select id="zones-joueur" class="zones-joueur" aria-label="<?= e(t('ter.zones_joueur')) ?>" hidden></select>
      </div>
      <div class="list-scroll">
        <div id="quests" class="quests"></div>
        <div id="awards" class="awards" hidden></div>
        <div id="zones" class="zones" hidden></div>
      </div>
    </div>

    <div class="sources">
      <button type="button" class="link-btn sources-btn" id="sources-btn" aria-expanded="false" aria-controls="sources-panel">
        <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><circle cx="8" cy="8" r="6.6" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 7.2v4.1" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="8" cy="4.9" r="0.95" fill="currentColor"/></svg>
        <?= e(t('ter.sources')) ?>
      </button>
      <div class="sources-panel" id="sources-panel" hidden>
        <p class="credits"><?= e(t('territoire.sources')) ?></p>
      </div>
    </div>
  </section>
</div>
<script src="<?= e(commun_url('partage.js')) ?>"></script>
<script src="<?= e(commun_url('favicon.js')) ?>"></script>
<script src="<?= e(commun_url('lib/d3.min.js')) ?>"></script>
<script src="<?= e(jeu_url('assets/pays.js')) ?>"></script>
<script src="<?= e(commun_url('territoires.js')) ?>"></script>
</body>
</html>
