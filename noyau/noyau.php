<?php
/**
 * Cartes en commun : noyau du serveur, commun au portail et à tous les jeux.
 *
 * PHP 7.3+ (aucune syntaxe PHP 7.4 ou 8 : ni fn, ni ??=, ni propriétés typées, ni match). mysqli avec mysqlnd et
 * mbstring. Chaque base est ouverte par db(NOM), défini dans db.php à la racine.
 *
 * Contenu : jeux (déclarations jeux/<jeu>/jeu.php, jeu actif), langue, bases, réponses HTTP, vues.
 */

if (!defined('CARTES')) {
    http_response_code(403);
    exit;
}

const RACINE = __DIR__ . '/..';
const TOKEN_REGEX = '/^[A-Za-z0-9_-]{8}$/';
const LANGS = ['fr', 'en'];
const LANG_COOKIE = 'cartes_lang';

/**
 * Exception dont le message peut être montré à l'utilisateur ; $extra est ajouté à la réponse JSON.
 * Toute autre exception est journalisée et remplacée par un message générique.
 */
class UserError extends RuntimeException
{
    /** @var int */
    public $status;
    /** @var array */
    public $extra;

    public function __construct(string $message, int $status = 400, array $extra = [])
    {
        parent::__construct($message);
        $this->status = $status;
        $this->extra = $extra;
    }
}

/* -------------------------------------------------------------------------
 * Jeux
 *
 * Un jeu = un dossier jeux/<jeu>/ avec :
 *   jeu.php      sa déclaration (tableau de réglages, sans fonction : lue aussi par l'accueil) ;
 *   serveur.php  son code serveur, chargé quand le jeu est actif (voir jeu_activer) ;
 *   lang/fr.php, lang/en.php, assets/, data/ et, pour la construction des données, outils/, manuel/, sql/.
 * ---------------------------------------------------------------------- */

/** Déclarations de tous les jeux de JEUX (config.php), dans l'ordre : id => réglages. */
function jeux(): array
{
    static $jeux = null;
    if ($jeux === null) {
        $jeux = [];
        foreach (JEUX as $id) {
            $f = RACINE . '/jeux/' . $id . '/jeu.php';
            if (preg_match('/^[a-z0-9]{1,20}$/', $id) && is_file($f)) {
                $c = require $f;
                $c['id'] = $id;
                $jeux[$id] = $c;
            }
        }
    }
    return $jeux;
}

/** Jeu actif (null avant jeu_activer : accueil, administration générale). */
function jeu(): ?array
{
    return $GLOBALS['cartes_jeu'] ?? null;
}

/** Réglage du jeu actif ; « a.b » lit $jeu['a']['b']. */
function cfg(string $cle, $defaut = null)
{
    $v = jeu();
    foreach (explode('.', $cle) as $k) {
        if (!is_array($v) || !array_key_exists($k, $v)) {
            return $defaut;
        }
        $v = $v[$k];
    }
    return $v;
}

/**
 * Rend un jeu actif : sa base devient la base courante, ses textes s'ajoutent aux textes communs, et son code serveur
 * est chargé. Moteur « noms » (Stations, SNCF, Sommets…) : noyau/moteur.php, puis serveur.php du jeu (référentiel).
 * Moteur « territoires » (Communes, Japon) : noyau/territoires.php seul. Moteur « propre » : serveur.php du jeu seul,
 * qui fournit les fonctions module_* (voir index.php).
 */
function jeu_activer(string $id): array
{
    $jeux = jeux();
    if (!isset($jeux[$id])) {
        throw new RuntimeException('Jeu inconnu : ' . $id);
    }
    if (jeu() !== null) {
        if (jeu()['id'] === $id) {
            return jeu();
        }
        throw new RuntimeException('Un seul jeu par requête.');
    }
    $GLOBALS['cartes_jeu'] = $jeux[$id];
    base_utiliser($jeux[$id]['base']);
    $moteur = $jeux[$id]['moteur'] ?? '';
    if ($moteur === 'territoires') {
        require_once __DIR__ . '/territoires.php';     // tout le code serveur du jeu
        return $jeux[$id];
    }
    if ($moteur === 'noms') {
        require_once __DIR__ . '/moteur.php';
    }
    $f = RACINE . '/jeux/' . $id . '/serveur.php';
    if (is_file($f)) {
        require_once $f;
    }
    return $jeux[$id];
}

/** Chemin d'un fichier du jeu actif sur le disque. */
function jeu_fichier(string $chemin): string
{
    return RACINE . '/jeux/' . jeu()['id'] . '/' . $chemin;
}

/** Adresse d'un fichier servi du jeu actif (assets/, data/), avec sa version : /jeux/<jeu>/assets/app.js?v=3. */
function jeu_url(string $chemin, bool $version = true): string
{
    return '/jeux/' . jeu()['id'] . '/' . $chemin . ($version ? '?v=' . (int) cfg('version', 1) : '');
}

/** Adresse d'un fichier commun (commun/), avec sa version. */
function commun_url(string $chemin): string
{
    return '/commun/' . $chemin . '?v=' . (int) VERSION_COMMUN;
}

/** Variante (réseau…) d'une partie, ou du jeu actif s'il n'en a qu'une. */
function jeu_variantes(?array $jeu = null): array
{
    $jeu = $jeu ?? jeu();
    return array_keys($jeu['variantes'] ?? ['' => []]);
}

/* -------------------------------------------------------------------------
 * Langue : cookie cartes_lang (fr ou en), posé par le bouton de langue ; français par défaut.
 * Textes : noyau/lang/<langue>.php, puis ceux du jeu actif (jeux/<jeu>/lang/<langue>.php), qui l'emportent.
 * Une clé « cle@variante » remplace « cle » pour les parties de cette variante (voir tr()).
 * ---------------------------------------------------------------------- */

function current_lang(): string
{
    $l = $_COOKIE[LANG_COOKIE] ?? '';
    if (!is_string($l) || !in_array($l, LANGS, true)) {
        return 'fr';
    }
    // jeu actif pas traduit dans cette langue (Japon) : français
    $jeu = jeu();
    if ($jeu !== null && !in_array($l, $jeu['langues'] ?? LANGS, true)) {
        return 'fr';
    }
    return $l;
}

/** Textes d'un fichier de langue (tableau vide s'il n'existe pas). */
function lire_textes(string $fichier): array
{
    if (!defined('LANG_OK')) {
        define('LANG_OK', true);
    }
    if (!is_file($fichier)) {
        return [];
    }
    $t = require $fichier;
    return is_array($t) ? $t : [];
}

/** Textes communs et textes du jeu actif ; la clé « js » (textes du navigateur) est fusionnée elle aussi. */
function texts(): array
{
    static $cache = [];
    $id = jeu() === null ? '' : jeu()['id'];
    if (!isset($cache[$id])) {
        $t = lire_textes(__DIR__ . '/lang/' . current_lang() . '.php');
        if ($id !== '') {
            $j = textes_jeu($id);
            $js = array_merge($t['js'] ?? [], $j['js'] ?? []);
            $t = array_merge($t, $j);
            $t['js'] = $js;
        }
        $cache[$id] = $t;
    }
    return $cache[$id];
}

/** Textes propres à un jeu (pour l'accueil, qui présente tous les jeux). */
function textes_jeu(string $id): array
{
    static $cache = [];
    if (!isset($cache[$id])) {
        $cache[$id] = preg_match('/^[a-z0-9]{1,20}$/', $id)
            ? lire_textes(RACINE . '/jeux/' . $id . '/lang/' . current_lang() . '.php') : [];
    }
    return $cache[$id];
}

/** Texte traduit ; {x} est remplacé par $params['x']. */
function t(string $key, array $params = []): string
{
    $s = texts()[$key] ?? $key;
    foreach ($params as $k => $v) {
        $s = str_replace('{' . $k . '}', (string) $v, $s);
    }
    return $s;
}

/** Texte propre à une variante : la clé « cle@variante » si elle existe, sinon « cle ». */
function tr(string $key, string $variante, array $params = []): string
{
    return t($variante !== '' && array_key_exists($key . '@' . $variante, texts()) ? $key . '@' . $variante : $key, $params);
}

/** Première lettre en capitale (UTF-8). */
function majuscule(string $s): string
{
    return mb_strtoupper(mb_substr($s, 0, 1, 'UTF-8'), 'UTF-8') . mb_substr($s, 1, null, 'UTF-8');
}

/** Texte d'un jeu quelconque (accueil) ; « cle@variante » d'abord, puis « cle », puis les textes communs. */
function tj(string $jeu, string $key, string $variante = '', array $params = []): string
{
    $t = textes_jeu($jeu);
    if ($variante !== '' && isset($t[$key . '@' . $variante])) {
        $s = $t[$key . '@' . $variante];
    } else {
        $s = $t[$key] ?? t($key);
    }
    foreach ($params as $k => $v) {
        $s = str_replace('{' . $k . '}', (string) $v, $s);
    }
    return $s;
}

function format_nombre(int $n): string
{
    return current_lang() === 'fr' ? number_format($n, 0, ',', "\u{00A0}") : number_format($n);
}

/* -------------------------------------------------------------------------
 * Bases de données : une connexion par base (base()), et une base courante pour db_all, db_one, db_exec et
 * db_transaction, celle du jeu actif. Le portail passe explicitement sa connexion (db_all_sur…).
 * ---------------------------------------------------------------------- */

/** Connexion à la base $nom (gardée pour la requête). Lève une exception si elle est impossible. */
function base(string $nom): mysqli
{
    static $connexions = [];
    if (isset($connexions[$nom])) {
        return $connexions[$nom];
    }
    // mysqli lève des exceptions (par défaut depuis PHP 8.1, pas en PHP 7).
    mysqli_report(MYSQLI_REPORT_ERROR | MYSQLI_REPORT_STRICT);
    include_once __DIR__ . '/../db.php';             // identifiants MySQL (db.php, à la racine)
    $db = db($nom);
    if (!($db instanceof mysqli) || $db->connect_error) {
        throw new RuntimeException('Database connection failed: ' . $nom);
    }
    $db->set_charset('utf8mb4');
    // Toutes les dates sont stockées et lues en UTC.
    $db->query("SET time_zone = '+00:00'");
    $connexions[$nom] = $db;
    return $db;
}

function base_utiliser(string $nom): void
{
    $GLOBALS['cartes_base'] = $nom;
}

/** Connexion à la base courante (celle du jeu actif). */
function get_db(): mysqli
{
    if (!isset($GLOBALS['cartes_base'])) {
        throw new RuntimeException('Aucune base courante.');
    }
    return base($GLOBALS['cartes_base']);
}

/** Exécute une requête préparée sur $db et renvoie toutes les lignes. */
function db_all_sur(mysqli $db, string $sql, string $types = '', array $params = []): array
{
    $stmt = $db->prepare($sql);
    if ($types !== '') {
        $stmt->bind_param($types, ...$params);
    }
    $stmt->execute();
    $result = $stmt->get_result();
    $rows = $result->fetch_all(MYSQLI_ASSOC);
    $stmt->close();
    return $rows;
}

/** Exécute un INSERT / UPDATE préparé sur $db et renvoie l'id inséré. */
function db_exec_sur(mysqli $db, string $sql, string $types = '', array $params = []): int
{
    $stmt = $db->prepare($sql);
    if ($types !== '') {
        $stmt->bind_param($types, ...$params);
    }
    $stmt->execute();
    $id = (int) $stmt->insert_id;
    $stmt->close();
    return $id;
}

function db_all(string $sql, string $types = '', array $params = []): array
{
    return db_all_sur(get_db(), $sql, $types, $params);
}

function db_one(string $sql, string $types = '', array $params = []): ?array
{
    $rows = db_all($sql, $types, $params);
    return $rows[0] ?? null;
}

function db_exec(string $sql, string $types = '', array $params = []): int
{
    return db_exec_sur(get_db(), $sql, $types, $params);
}

/** Exécute $callback dans une transaction de la base courante, annulée en cas d'exception. */
function db_transaction(callable $callback)
{
    $db = get_db();
    $db->begin_transaction();
    try {
        $result = $callback();
        $db->commit();
        return $result;
    } catch (Throwable $e) {
        $db->rollback();
        throw $e;
    }
}

function is_duplicate_key(Throwable $e): bool
{
    return $e instanceof mysqli_sql_exception && (int) $e->getCode() === 1062;
}

function now_utc(): string
{
    return gmdate('Y-m-d H:i:s');
}

/** Début de l'heure pleine en cours (UTC ; les fuseaux français sont décalés d'heures entières). */
function hour_start(): string
{
    return gmdate('Y-m-d H:00:00');
}

function to_unix(string $datetime): int
{
    return (int) strtotime($datetime . ' UTC');
}

/* -------------------------------------------------------------------------
 * Réponses HTTP
 * ---------------------------------------------------------------------- */


/**
 * Icône des petits boutons de l'en-tête (grille 24, trait 2, couleur du texte), dessinée pour le site. Le texte du
 * bouton passe en title et aria-label.
 */
function icone_bouton(string $nom): string
{
    static $traces = [
        'regles' => '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7v.5"/><path d="M12 17.5v.01" stroke-width="2.6"/>',
        'spectateur' => '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
        'organiser' => '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
        'langue' => '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3z"/>',
        'pdf' => '<path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M6 14h12v7H6z"/>',
        'lien' => '<path d="M10 14a4 4 0 0 0 5.7 0l3.6-3.6a4 4 0 0 0-5.7-5.7L12 6.3"/><path d="M14 10a4 4 0 0 0-5.7 0l-3.6 3.6a4 4 0 0 0 5.7 5.7L12 17.7"/>',
        'ecriture' => '<path d="M7 3v2M3 6h8M9 6c-.8 4-2.8 6.8-6 8.5M5 6c.8 4 2.8 6.8 6 8.5"/><path d="M13 21l4-10 4 10M14.6 17.5h4.8"/>',
    ];
    return '<svg class="icone-bouton" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false" '
        . 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'
        . $traces[$nom] . '</svg>';
}
function e($s): string
{
    return htmlspecialchars((string) $s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

function send_security_headers(): void
{
    header("Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; "
        . "connect-src 'self'; font-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: DENY');
    header('Referrer-Policy: no-referrer');
    header('X-Robots-Tag: noindex, nofollow');
}

function json_response(array $data, int $status = 200): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
}

/** Corps JSON d'une requête d'écriture. Le type JSON impose un preflight CORS à toute requête d'un autre site. */
function read_json_body(): array
{
    $type = $_SERVER['CONTENT_TYPE'] ?? '';
    if (stripos($type, 'application/json') !== 0) {
        throw new UserError(t('err.requete'), 415);
    }
    $raw = file_get_contents('php://input', false, null, 0, 65536);
    $data = json_decode((string) $raw, true);
    if (!is_array($data)) {
        throw new UserError(t('err.requete'));
    }
    return $data;
}

function est_https(): bool
{
    return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
}

/** Hôte de la requête, en minuscules, sans le port ('' s'il est invalide). */
function hote(): string
{
    $h = $_SERVER['HTTP_HOST'] ?? '';
    if (!is_string($h) || !preg_match('/^([A-Za-z0-9.-]+)(:[0-9]{1,5})?$/', $h, $m)) {
        return '';
    }
    return strtolower($m[1]);
}

/** Adresse du site (schéma et hôte de la requête), pour les URL absolues des balises et des liens personnels. */
function base_url(): string
{
    $h = $_SERVER['HTTP_HOST'] ?? '';
    if (!is_string($h) || !preg_match('/^[A-Za-z0-9.-]+(:[0-9]{1,5})?$/', $h)) {
        $h = 'localhost';
    }
    return (est_https() ? 'https' : 'http') . '://' . $h;
}

/**
 * Partie vide, pour l'administration : sans titre, sans nom trouvé et sans joueur ($p : une partie de admin_games() ou
 * de admin_parties()). L'administration les masque, sauf si on coche « Afficher aussi les parties vides ».
 */
function admin_partie_vide(array $p): bool
{
    return trim((string) ($p['titre'] ?? '')) === '' && empty($p['joueurs']) && (int) ($p['noms'] ?? 0) === 0;
}

/**
 * Parties vides à masquer dans la page d'administration : jetons => true. Celle qu'on vient de modifier (ou de refuser)
 * reste affichée.
 */
function admin_vides(array $parties, string $modifie, string $erreur): array
{
    $vides = [];
    foreach ($parties as $p) {
        if (admin_partie_vide($p) && $p['jeton'] !== $modifie && $p['jeton'] !== $erreur) {
            $vides[$p['jeton']] = true;
        }
    }
    return $vides;
}

/** Affiche une vue : noyau/vues/<vue>.php, ou jeux/<jeu>/vues/<vue>.php si $dossier est donné. */
function render(string $vue, array $vars = [], ?string $dossier = null): void
{
    header('Content-Type: text/html; charset=utf-8');
    if (!defined('VIEW_OK')) {
        define('VIEW_OK', true);
    }
    extract($vars, EXTR_SKIP);
    require ($dossier ?? __DIR__ . '/vues') . '/' . $vue . '.php';
}

/**
 * Favicon : la punaise du jeu actif (jeux/<jeu>/assets/favicon.svg), sinon celle du site (commun/favicon.svg).
 * $site : celle du site même si un jeu est actif. Dessins faits par outils/favicons.py ; dans les pages de partie,
 * commun/favicon.js la recolore à la couleur du joueur de l'appareil.
 */
function favicon_lien(bool $site = false): string
{
    $jeu = $site ? null : jeu();
    $url = $jeu !== null && is_file(jeu_fichier('assets/favicon.svg')) ? jeu_url('assets/favicon.svg') : commun_url('favicon.svg');
    return '<link rel="icon" type="image/svg+xml" href="' . e($url) . '">';
}

/** Page « introuvable » du site (adresse inconnue, partie inexistante, mauvaise clé d'administration). */
function page_introuvable(): void
{
    http_response_code(404);
    render('introuvable');
}

/**
 * Balises d'aperçu des liens (Discord, WhatsApp, Telegram, Slack, Signal, Messenger, iMessage, X, Mastodon…) :
 * Open Graph et Twitter, lues par les robots des messageries quand on colle une adresse. Pas d'image (choix fait).
 */
function meta_apercu(string $titre, string $description, string $chemin, string $site): string
{
    $m = [
        ['name', 'description', $description],
        ['property', 'og:type', 'website'],
        ['property', 'og:site_name', $site],
        ['property', 'og:title', $titre],
        ['property', 'og:description', $description],
        ['property', 'og:url', base_url() . $chemin],
        ['property', 'og:locale', t('og_locale')],
        ['name', 'twitter:card', 'summary'],
        ['name', 'twitter:title', $titre],
        ['name', 'twitter:description', $description],
        ['name', 'theme-color', '#c8102e'],  // couleur du liseré de l'aperçu sur Discord
    ];
    $html = '';
    foreach ($m as $x) {
        $html .= '<meta ' . $x[0] . '="' . e($x[1]) . '" content="' . e($x[2]) . "\">\n";
    }
    return $html;
}

/**
 * Icône des boutons de carte (SVG en ligne, 16 × 16, couleur du texte) : plus, moins, ensemble, entrer, sortir
 * (plein écran), jouer, arret (rejeu). Les mêmes dans tous les jeux.
 */
function icone(string $nom, string $classe = ''): string
{
    $traits = [
        'plus' => '<path d="M8 3v10M3 8h10" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
        'moins' => '<path d="M3 8h10" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
        'ensemble' => '<path d="M2.5 8.2 8 3.2l5.5 5M4.5 6.6V13h7V6.6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
        'entrer' => '<path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
        'sortir' => '<path d="M6 2v4H2M14 6h-4V2M10 14v-4h4M2 10h4v4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
        'jouer' => '<path d="M4.5 2.8v10.4L13 8z" fill="currentColor"/>',
        'arret' => '<rect x="3.8" y="3.8" width="8.4" height="8.4" rx="1" fill="currentColor"/>',
    ];
    return '<svg' . ($classe !== '' ? ' class="' . e($classe) . '"' : '') . ' viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">'
        . ($traits[$nom] ?? '') . '</svg>';
}

/** Clé d'administration correcte ? (comparaison en temps constant ; clé trop courte : administration fermée). */
function admin_key_ok(string $key): bool
{
    return strlen(CLE_ADMIN) >= 16 && hash_equals(CLE_ADMIN, $key);
}

/* -------------------------------------------------------------------------
 * Limite de noms, la même pour tous les jeux
 *
 * Chaque partie a trois réglages (colonnes de games) : limit_per_hour (noms gagnés par heure pleine ; 0 = pas de
 * limite), limit_night (gain des heures pleines creuses) et limit_cap (réserve maximale). Une partie « sans réserve »
 * (case décochée à la création) a gain de nuit = réserve maximale = gain : sa réserve revient au gain à chaque heure
 * pleine, soit une limite par heure simple. Colonnes vides (parties d'avant ces réglages) : valeurs du jeu, avec ou
 * sans réserve selon son réglage limite.mode ('reserve' ou 'heure'). À la création, les cases « Limiter » et
 * « Réserve » sont cochées par défaut (limite.limiter_coche, limite.reserve_cochee : true).
 * ---------------------------------------------------------------------- */

/** Réglages de limite d'un jeu (celui des déclarations de jeux(), ou le jeu actif), complétés par les valeurs par défaut. */
function limite_jeu(?array $jeu = null): array
{
    $l = ($jeu ?? jeu())['limite'] ?? [];
    return $l + ['mode' => 'heure', 'jour' => 10, 'nuit' => 5, 'plafond' => 50, 'creuses' => [22, 8, 'Europe/Paris'],
        'max_jour' => 1000, 'max_plafond' => 10000, 'limiter_coche' => true, 'reserve_cochee' => true];
}

/**
 * Réglages d'une partie (ligne de games) : [gain par heure, gain des heures creuses, réserve maximale, avec réserve ?].
 * La réserve maximale n'est jamais plus petite que le gain par heure.
 */
function limite_partie(array $game): array
{
    $l = limite_jeu();
    $reserveJeu = $l['mode'] === 'reserve';
    $gain = ($game['limit_per_hour'] ?? null) === null ? (int) $l['jour'] : max(0, (int) $game['limit_per_hour']);
    $nuit = $game['limit_night'] ?? null;
    $nuit = $nuit === null ? ($reserveJeu ? min((int) $l['nuit'], $gain) : $gain) : (int) $nuit;
    $cap = $game['limit_cap'] ?? null;
    $cap = max($gain, $cap === null ? ($reserveJeu ? (int) $l['plafond'] : $gain) : (int) $cap);
    return [$gain, $nuit, $cap, $gain > 0 && ($nuit !== $gain || $cap !== $gain)];
}

/**
 * Réglages choisis dans le formulaire de création ou d'administration : gain par heure, entier de 0 (pas de limite)
 * à limite.max_jour ; avec réserve, gain des heures creuses (entier de 0 à limite.max_jour) et réserve maximale
 * (entier du gain à limite.max_plafond) ; sans réserve, les deux valent le gain. Champ du gain absent : valeurs du jeu.
 * @return array{0: ?int, 1: ?int, 2: ?int} gain par heure, gain des heures creuses, réserve maximale (null : du jeu)
 */
function limite_lire($rawLimit, bool $reserve, $rawNight = null, $rawCap = null): array
{
    if ($rawLimit === null) {
        return [null, null, null];
    }
    $l = limite_jeu();
    $maxJour = (int) $l['max_jour'];
    $maxPlafond = (int) $l['max_plafond'];
    $entier = function ($raw, int $min, int $max) {
        $raw = is_string($raw) ? trim($raw) : '';
        return preg_match('/^[0-9]{1,5}$/', $raw) && (int) $raw >= $min && (int) $raw <= $max ? (int) $raw : null;
    };
    $gain = $entier($rawLimit, 0, $maxJour);
    if ($gain === null) {
        throw new UserError(t($reserve ? 'err.limite_choix' : 'err.limite_choix_heure', ['max' => $maxJour]));
    }
    if (!$reserve || $gain === 0) {
        return [$gain, $gain, $gain];
    }
    $nuit = $rawNight === null ? min((int) $l['nuit'], $gain) : $entier($rawNight, 0, $maxJour);
    if ($nuit === null) {
        throw new UserError(t('err.nuit_choix', ['max' => $maxJour]));
    }
    $cap = $rawCap === null ? max((int) $l['plafond'], $gain) : $entier($rawCap, $gain, $maxPlafond);
    if ($cap === null) {
        throw new UserError(t('err.plafond_choix', ['min' => $gain, 'max' => $maxPlafond]));
    }
    return [$gain, $nuit, $cap];
}

/**
 * Réglages du formulaire de création, champs préfixés par $p (« sncf- ») : case « Limiter » (<p>limiter : un champ
 * caché 0 puis la case 1 ; absent, formulaire d'avant la case : limité), puis limite_lire(). Sans limite : 0 partout.
 */
function limite_formulaire(array $post, string $p): array
{
    if (($post[$p . 'limiter'] ?? '1') === '0') {
        return [0, 0, 0];
    }
    return limite_lire($post[$p . 'limite'] ?? null, isset($post[$p . 'reserve']), $post[$p . 'nuit'] ?? null,
        $post[$p . 'plafond'] ?? null);
}

/**
 * Ajoute à la table games de la base du jeu actif les colonnes qui lui manquent (bases d'avant ces réglages) :
 * limit_night et limit_cap (réserve, bases de Stations et de Communes), orga (secret du lien d'organisateur) et
 * spectateur (jeton du lien spectateur, unique), opens_at (date d'ouverture, voir partie_ouverture()). Appelée avant d'en avoir besoin, hors transaction (ALTER TABLE
 * valide la transaction en cours). Si l'utilisateur MySQL n'a pas le droit ALTER : importer sql/maj-partage.sql.
 */
function colonnes_games(): void
{
    static $faites = [];
    $id = (string) cfg('id');
    if (isset($faites[$id])) {
        return;
    }
    $cols = [];
    foreach (db_all("SELECT COLUMN_NAME AS c FROM information_schema.COLUMNS
                      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'games'") as $r) {
        $cols[$r['c']] = true;
    }
    $ajouts = [
        // ajoutées juste après limit_per_hour : night, puis cap
        'limit_cap' => 'ALTER TABLE games ADD COLUMN limit_cap SMALLINT UNSIGNED NULL DEFAULT NULL AFTER limit_per_hour',
        'limit_night' => 'ALTER TABLE games ADD COLUMN limit_night SMALLINT UNSIGNED NULL DEFAULT NULL AFTER limit_per_hour',
        'orga' => 'ALTER TABLE games ADD COLUMN orga CHAR(22) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT NULL',
        'spectateur' => 'ALTER TABLE games ADD COLUMN spectateur CHAR(10) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT NULL',
        'opens_at' => 'ALTER TABLE games ADD COLUMN opens_at DATETIME NULL DEFAULT NULL',
    ];
    try {
        foreach ($ajouts as $c => $sql) {
            if (!isset($cols[$c])) {
                db_exec($sql);
                if ($c === 'spectateur') {
                    db_exec('ALTER TABLE games ADD UNIQUE KEY games_spectateur (spectateur)');
                }
            }
        }
    } catch (Throwable $e) {
        error_log('colonnes_games (' . $id . ') : ' . $e->getMessage());
        throw new UserError(t('err.base_colonnes'), 500);
    }
    $faites[$id] = true;
}

/** Heures creuses du jeu actif : [début, fin, fuseau] ; début = fin : pas d'heures creuses. */
function limite_creuses(): array
{
    return limite_jeu()['creuses'];
}

/**
 * L'heure pleine qui commence à $t (unix) est-elle une heure creuse ? Heure du fuseau des heures creuses,
 * changements d'heure compris : décalages UTC lus une fois dans la base des fuseaux (getTransitions), puis
 * recherche par dichotomie.
 */
function limite_heure_creuse(int $t): bool
{
    static $cache = [];
    list($debut, $fin, $fuseau) = limite_creuses();
    if ($debut === $fin) {
        return false;
    }
    if (!isset($cache[$fuseau])) {
        $ts = [];
        $off = [];
        foreach ((new DateTimeZone($fuseau))->getTransitions(time() - 30 * 366 * 86400, time() + 5 * 366 * 86400) as $x) {
            $ts[] = (int) $x['ts'];
            $off[] = (int) $x['offset'];
        }
        $cache[$fuseau] = [$ts, $off];
    }
    list($ts, $off) = $cache[$fuseau];
    $lo = 0;
    $hi = count($ts) - 1;
    while ($lo < $hi) {
        $mid = ($lo + $hi + 1) >> 1;
        if ($ts[$mid] <= $t) {
            $lo = $mid;
        } else {
            $hi = $mid - 1;
        }
    }
    $h = intdiv($t + $off[$lo], 3600) % 24;
    return $debut > $fin ? ($h >= $debut || $h < $fin) : ($h >= $debut && $h < $fin);
}

/** Noms regagnés à l'heure pleine $t (unix) avec les réglages $r de limite_partie(). */
function limite_gain_a(array $r, int $t): int
{
    return limite_heure_creuse($t) ? $r[1] : $r[0];
}

/**
 * Réserve actuelle d'un joueur (null : pas de limite). Rejoue l'histoire depuis $first, début de l'heure pleine où
 * la partie a été créée : réserve = gain par heure la première heure, puis à chaque heure pleine min(réserve maximale,
 * reste + gain de cette heure). $parHeure : début d'heure (unix) => noms (ou saisies) du joueur dans cette heure ;
 * chacun en retire un, jamais en dessous de 0. Même calcul dans commun/partie.js (reserve()) et dans Communes.
 */
function limite_reserve(array $r, int $first, array $parHeure): ?int
{
    list($gain, , $cap) = $r;
    if ($gain <= 0) {
        return null;
    }
    $now = time() - time() % 3600;
    // heures pleines de $from (exclue) à $to (incluse) ; réserve pleine : les heures suivantes n'y changent rien
    $avancer = function (int $credit, int $from, int $to) use ($r, $cap): int {
        for ($t = $from + 3600; $t <= $to && $credit < $cap; $t += 3600) {
            $credit = min($cap, $credit + limite_gain_a($r, $t));
        }
        return $credit;
    };
    ksort($parHeure);
    $credit = min($cap, $gain);
    $cur = $first;
    foreach ($parHeure as $h => $n) {
        $h = max($first, (int) $h);
        $credit = max(0, $avancer($credit, $cur, $h) - $n);
        $cur = $h;
    }
    return $avancer($credit, $cur, $now);
}

/** Prochaine heure pleine qui rapporte des noms, et ce que la réserve $reste y gagnera vraiment : [unix, gain]. */
function limite_recharge(array $r, int $reste): array
{
    $t = time() - time() % 3600 + 3600;
    for ($k = 0; $k < 48 && limite_gain_a($r, $t) <= 0; $k++) {
        $t += 3600;
    }
    return [$t, min($r[2], $reste + limite_gain_a($r, $t)) - $reste];
}

/* -------------------------------------------------------------------------
 * Partage d'une partie : version des pages, lien d'organisateur, lien spectateur
 *
 * Chaque partie a deux secrets, créés à la création ou à la première occasion (parties d'avant) : orga (22
 * caractères, lien SITE_URL/JETON/orga/SECRET : titre et limite de la partie, nouveaux liens) et spectateur
 * (10 caractères, lien SITE_URL/s/SPECTATEUR : la carte et les joueurs en direct, sans saisie, sans les noms
 * trouvés ni l'historique). Le créateur reçoit le lien d'organisateur ; le cookie cartes_orga (chemin /JETON)
 * fait apparaître « Organiser » dans la page de la partie. L'administration du site montre les deux liens.
 * ---------------------------------------------------------------------- */

const COOKIE_ORGA = 'cartes_orga';
const SPECTATEUR_REGEX = '/^[A-Za-z0-9]{10}$/';
const ORGA_REGEX = '/^[A-Za-z0-9_-]{22}$/';

/** Version des fichiers d'une page de partie : fichiers communs et fichiers du jeu. Une page ouverte dont la
    version diffère de celle que donne le serveur se recharge (voir commun/partie.js et commun/territoires.js). */
function version_page(): string
{
    return VERSION_COMMUN . '.' . (int) cfg('version', 1);
}

function secret_orga(): string
{
    return rtrim(strtr(base64_encode(random_bytes(16)), '+/', '-_'), '=');
}

function jeton_spectateur(): string
{
    $a = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    $s = '';
    foreach (str_split(random_bytes(10)) as $o) {
        $s .= $a[ord($o) % 62];
    }
    return $s;
}

/**
 * Liens de la partie (ligne de games, jeu actif) : ['orga' => secret, 'spectateur' => jeton], créés s'il le faut.
 * Ils ne changent jamais (plus de bouton « nouveau lien »).
 */
function partie_liens(array $game): array
{
    $orga = $game['orga'] ?? null;
    $spec = $game['spectateur'] ?? null;
    if ($orga !== null && $spec !== null) {
        return ['orga' => $orga, 'spectateur' => $spec];
    }
    colonnes_games();
    $id = (int) $game['id'];
    db_exec('UPDATE games SET orga = ? WHERE id = ? AND orga IS NULL', 'si', [secret_orga(), $id]);
    for ($essai = 0; $essai < 5; $essai++) {
        try {
            db_exec('UPDATE games SET spectateur = ? WHERE id = ? AND spectateur IS NULL', 'si', [jeton_spectateur(), $id]);
            break;
        } catch (mysqli_sql_exception $e) {
            if ($e->getCode() !== 1062 || $essai === 4) {
                throw $e;
            }
        }
    }
    $row = db_one('SELECT orga, spectateur FROM games WHERE id = ?', 'i', [$id]);
    return ['orga' => (string) $row['orga'], 'spectateur' => (string) $row['spectateur']];
}

function partie_url_orga(array $game, array $liens): string
{
    return SITE_URL . '/' . $game['token'] . '/orga/' . $liens['orga'];
}

function partie_url_spectateur(array $liens): string
{
    return SITE_URL . '/s/' . $liens['spectateur'];
}

/** Ce navigateur a-t-il le lien d'organisateur de la partie (cookie cartes_orga) ? */
function partie_est_orga(array $game): bool
{
    $c = $_COOKIE[COOKIE_ORGA] ?? null;
    return is_string($c) && ($game['orga'] ?? null) !== null && hash_equals((string) $game['orga'], $c);
}

function partie_orga_cookie(string $jeton, string $secret): void
{
    setcookie(COOKIE_ORGA, $secret, [
        'expires' => time() + 400 * 86400,
        'path' => '/' . $jeton,
        'secure' => est_https(),
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
}

/**
 * Formulaire de la page d'organisateur (POST) : action 'regler' (titre, limite : mêmes champs qu'à la création,
 * sans préfixe), 'ouverture' (changer la date) ou 'ouvrir' (tout de suite). Renvoie l'adresse où aller ensuite.
 */
function partie_orga_action(array $game, array $post): string
{
    $action = is_string($post['action'] ?? null) ? $post['action'] : '';
    if ($action === 'regler') {
        $titre = is_string($post['titre'] ?? null) ? trim(preg_replace('/\s+/u', ' ', $post['titre'])) : '';
        if ($titre !== (string) ($game['title'] ?? '')) {
            module_titre($game, $titre);
        }
        list($limit, $night, $cap) = limite_formulaire($post, '');
        if ($limit === null) {
            throw new UserError(t('err.limite_choix', ['max' => limite_jeu()['max_jour']]));
        }
        colonnes_games();
        db_exec('UPDATE games SET limit_per_hour = ?, limit_night = ?, limit_cap = ? WHERE id = ?', 'iiii',
            [$limit, $night, $cap, (int) $game['id']]);
        return '/' . $game['token'] . '/orga/' . $game['orga'] . '?fait=regler';
    }
    if ($action === 'ouverture' || $action === 'ouvrir') {
        if (partie_ouverture($game) === null) {
            throw new UserError(t('err.deja_ouverte'));
        }
        // ouvrir maintenant : la date devient l'instant présent (début de la réserve), la partie est ouverte
        $t = $action === 'ouvrir' ? time() : ouverture_formulaire($post);
        if ($t === null) {
            throw new UserError(t('err.ouverture'));
        }
        partie_ouverture_regler($game, $t);
        return '/' . $game['token'] . '/orga/' . $game['orga'] . '?fait=' . $action;
    }
    throw new UserError(t('err.action'), 400);
}

/* -------------------------------------------------------------------------
 * Ouverture programmée : une partie peut être créée fermée, avec une date d'ouverture (colonne opens_at de games,
 * UTC). Avant cette date, la page de la partie s'affiche normalement (carte, pseudo, couleur) mais on ne peut pas
 * entrer de noms : le serveur refuse ajouter et retirer (index.php), le champ de saisie est fermé avec un compte à
 * rebours (état : « ouverture » du moteur « noms », « opens » du moteur « territoires »). L'organisateur peut changer la date ou
 * ouvrir tout de suite. La réserve de noms part de l'ouverture (game_first_hour() des moteurs).
 * ---------------------------------------------------------------------- */

const OUVERTURE_FUSEAU = 'Europe/Paris';   // fuseau d'une date saisie sans JavaScript
const OUVERTURE_MAX_JOURS = 366;

/**
 * Date d'ouverture lue dans un formulaire (accueil : préfixe « ouverture », page d'organisateur : idem) : case
 * ouvrir_plus_tard cochée (accueil seulement ; absente sur la page d'organisateur), champ ouverture_ts (secondes unix,
 * calculées par accueil.js depuis l'heure locale du navigateur), sinon champ ouverture (datetime-local, heure de
 * Paris). Renvoie null pour une ouverture immédiate ; UserError si la date est invalide, passée ou trop lointaine.
 */
function ouverture_formulaire(array $post, bool $case = false): ?int
{
    if ($case && ($post['ouvrir_plus_tard'] ?? '') !== '1') {
        return null;
    }
    $ts = $post['ouverture_ts'] ?? null;
    $brut = $post['ouverture'] ?? null;
    $t = null;
    if (is_string($ts) && preg_match('/^[0-9]{9,11}$/', $ts)) {
        $t = (int) $ts;
    } elseif (is_string($brut) && preg_match('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/', $brut)) {
        $d = DateTime::createFromFormat(strlen($brut) === 16 ? 'Y-m-d\TH:i' : 'Y-m-d\TH:i:s', $brut,
            new DateTimeZone(OUVERTURE_FUSEAU));
        $t = $d === false ? null : $d->getTimestamp();
    }
    if ($t === null) {
        throw new UserError(t('err.ouverture'));
    }
    if ($t <= time()) {
        throw new UserError(t('err.ouverture_passee'));
    }
    if ($t > time() + OUVERTURE_MAX_JOURS * 86400) {
        throw new UserError(t('err.ouverture_loin', ['n' => OUVERTURE_MAX_JOURS]));
    }
    return $t;
}

/** Date d'ouverture (unix) d'une partie encore fermée, ou null si elle est ouverte. */
function partie_ouverture(array $game): ?int
{
    $o = $game['opens_at'] ?? null;
    if (!is_string($o) || $o === '') {
        return null;
    }
    $t = to_unix($o);
    return $t > time() ? $t : null;
}

/** Début effectif de la partie (unix) : sa création, ou son ouverture si elle a été programmée plus tard. */
function partie_debut(array $game, int $cree): int
{
    $o = $game['opens_at'] ?? null;
    return is_string($o) && $o !== '' ? max($cree, to_unix($o)) : $cree;
}

/** Règle la date d'ouverture (unix) d'une partie du jeu actif. */
function partie_ouverture_regler(array $game, int $t): void
{
    colonnes_games();
    db_exec('UPDATE games SET opens_at = ? WHERE id = ?', 'si', [gmdate('Y-m-d H:i:s', $t), (int) $game['id']]);
}

