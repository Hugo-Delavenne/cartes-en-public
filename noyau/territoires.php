<?php
/**
 * Moteur « territoires » : jeux où l'on nomme toutes les communes d'un pays (Communes en commun pour la France). Accès
 * aux données, règles, et fonctions module_* du contrat des jeux (voir index.php). Les fonctions communes (bases,
 * db_all, db_one, db_exec, db_transaction, e, render, UserError) sont dans noyau/noyau.php. Base : cfg('base').
 *
 * Ce qui est propre au pays est dans le jeu : réglage « territoire » de jeu.php (format des codes des communes,
 * abréviations des noms, territoires dont la surface ne compte pas, échelle de la carte), textes territoire.* de
 * lang/, quêtes et familles de noms dans assets/pays.js, données dans data/. Page : noyau/vues/territoires.php et
 * commun/territoires.js ; administration : noyau/vues/territoires-admin.php. Base : tables communes, games, players,
 * game_events, game_communes (jeux/communes/sql/setup.sql).
 *
 * Compatible PHP 7.3+ (aucune syntaxe PHP 8).
 *
 * Règles suivies partout dans ce fichier :
 *  - toute requête SQL est préparée, aucune valeur n'est concaténée dans du SQL ;
 *  - toute écriture se fait dans une transaction qui verrouille d'abord la
 *    partie (SELECT ... FOR UPDATE) : les écritures d'une même partie passent
 *    l'une après l'autre, et les id d'événements arrivent dans l'ordre ;
 *  - aucune requête DELETE : l'historique est conservé.
 */

if (!defined('CARTES')) {
    http_response_code(403);
    exit;
}

/*
 * Limite de noms : la même que dans les autres jeux (« Limite de noms » dans noyau/noyau.php), réglages limite de
 * jeu.php. Chaque partie a ses réglages dans games (limit_per_hour, limit_night, limit_cap ; vides : ceux du jeu),
 * avec ou sans réserve. Ici, une « saisie » (un nom tapé, toutes ses homonymes) compte pour un nom.
 */

/** Plus grand gain par heure qu'on peut choisir (au-delà, autant mettre 0). */
define('MAX_LIMIT_CHOICE', (int) limite_jeu()['max_jour']);

/**
 * Nombre maximum de parties créées par heure pleine sur tout le serveur (tous visiteurs confondus).
 * Protège la base, où rien n'est jamais supprimé. 0 = pas de limite.
 * Réglage parties_par_heure de jeu.php.
 */
define('MAX_GAMES_PER_HOUR', (int) cfg('parties_par_heure', 10));

const SECRET_REGEX = '/^[A-Za-z0-9_-]{22}$/';
/** Code d'une commune (INSEE pour la France) : réglage territoire.code de jeu.php. */
define('CODE_REGEX', (string) cfg('territoire.code'));

const PALETTE_SIZE = 32;      // doit correspondre aux couleurs --p0 ... --p31 de style.css
const MAX_CODES_PER_ENTRY = 20; // en France, le plus grand groupe d'homonymes en compte 12
const MAX_PSEUDO = 30;
const MAX_TITLE = 80;
const EVENTS_PAGE = 5000;

/** Liste de « ?, ?, ? » pour un IN (...). */
function placeholders(int $n): string
{
    return implode(', ', array_fill(0, $n, '?'));
}

/* -------------------------------------------------------------------------
 * Utilitaires
 * ---------------------------------------------------------------------- */

function base64url(string $bytes): string
{
    return rtrim(strtr(base64_encode($bytes), '+/', '-_'), '=');
}

/** Instant présent en UTC, au format DATETIME(3). */
function utc_now(): string
{
    $now = DateTime::createFromFormat('U.u', sprintf('%.6F', microtime(true)), new DateTimeZone('UTC'));
    return $now->format('Y-m-d H:i:s.v');
}

/** DATETIME UTC (avec ou sans millièmes) vers millisecondes depuis l'epoch. */
function utc_to_ms(string $datetime): int
{
    $dt = new DateTime($datetime, new DateTimeZone('UTC'));
    return (int) round(((float) $dt->format('U.u')) * 1000);
}

function ms_to_utc(int $ms): string
{
    $dt = DateTime::createFromFormat('U.u', sprintf('%d.%03d000', intdiv($ms, 1000), $ms % 1000), new DateTimeZone('UTC'));
    return $dt->format('Y-m-d H:i:s.v');
}

/**
 * Nettoie un texte saisi : UTF-8 valide, sans caractères de contrôle ni de
 * contrôle bidirectionnel, espaces réduits. Renvoie null si vide.
 */
function clean_text($value, int $maxLength, string $label): ?string
{
    if ($value === null) {
        return null;
    }
    if (!is_string($value)) {
        throw new UserError("$label invalide.");
    }
    if (!mb_check_encoding($value, 'UTF-8')) {
        throw new UserError("$label invalide.");
    }
    $value = preg_replace('/[\x{0000}-\x{001F}\x{007F}-\x{009F}\x{200B}-\x{200F}\x{202A}-\x{202E}\x{2060}-\x{2069}\x{FEFF}]/u', ' ', $value);
    $value = trim(preg_replace('/\s+/u', ' ', $value));
    if ($value === '') {
        return null;
    }
    if (mb_strlen($value, 'UTF-8') > $maxLength) {
        throw new UserError("$label trop long : $maxLength caractères au maximum.");
    }
    return $value;
}

/* -------------------------------------------------------------------------
 * Parties
 * ---------------------------------------------------------------------- */

function find_game(string $token): ?array
{
    if (!preg_match(TOKEN_REGEX, $token)) {
        return null;
    }
    $row = db_one('SELECT * FROM games WHERE token = ?', 's', [$token]);
    if ($row === null) {
        return null;
    }
    $row['id'] = (int) $row['id'];
    return $row;
}

/** Gain par heure de la partie (0 = pas de limite) ; réglages complets : limite_partie() dans noyau.php. */
function game_limit(array $game): int
{
    return limite_partie($game)[0];
}

/** Exception levée quand MAX_GAMES_PER_HOUR parties ont déjà été créées cette heure-ci. */
class TooManyGames extends UserError
{
    /** @var string heure de Paris à partir de laquelle on peut recréer une partie, ex. « 15 h » */
    public $resetAt;

    public function __construct(string $resetAt, int $resetMs)
    {
        parent::__construct(t('err.trop_parties'), 429, ['prochaine' => intdiv($resetMs, 1000)]);
        $this->resetAt = $resetAt;
    }
}

/**
 * Crée une partie avec le jeton donné par le portail (unique sur tout le site) et la limite choisie :
 * [gain par heure, gain des heures creuses, réserve maximale] de limite_lire() (null : réglages du jeu).
 */
function create_game(string $token, array $limit): void
{
    if ($limit[0] !== null) {
        colonnes_games();
    }
    if (MAX_GAMES_PER_HOUR <= 0) {
        insert_game($token, $limit);
        return;
    }
    // Verrou nommé : deux créations simultanées ne peuvent pas dépasser la limite ensemble.
    $lock = cfg('base') . '.create_game';
    $got = db_one('SELECT GET_LOCK(?, 5) AS ok', 's', [$lock]);
    if ((int) ($got['ok'] ?? 0) !== 1) {
        throw new RuntimeException('GET_LOCK create_game');
    }
    try {
        list($start, $resetMs) = hour_bounds();
        $row = db_one('SELECT COUNT(*) AS n FROM games WHERE created_at >= ?', 's', [$start]);
        if ((int) ($row['n'] ?? 0) >= MAX_GAMES_PER_HOUR) {
            $reset = new DateTime('@' . intdiv($resetMs, 1000));
            $reset->setTimezone(new DateTimeZone('Europe/Paris'));
            throw new TooManyGames($reset->format('G') . ' h', $resetMs);
        }
        insert_game($token, $limit);
    } finally {
        db_one('SELECT RELEASE_LOCK(?) AS ok', 's', [$lock]);
    }
}

/** La limite choisie est enregistrée telle quelle : changer les réglages du jeu ensuite ne touche pas cette partie. */
function insert_game(string $token, array $limit): void
{
    $now = utc_now();
    if ($limit[0] === null) {
        db_exec('INSERT INTO games (token, title, created_at, updated_at) VALUES (?, NULL, ?, ?)', 'sss', [$token, $now, $now]);
        return;
    }
    db_exec('INSERT INTO games (token, title, limit_per_hour, limit_night, limit_cap, created_at, updated_at)
             VALUES (?, NULL, ?, ?, ?, ?, ?)', 'siiiss', [$token, $limit[0], $limit[1], $limit[2], $now, $now]);
}

/** Verrouille la partie pour la durée de la transaction. */
function lock_game(int $gameId): void
{
    db_all('SELECT id FROM games WHERE id = ? FOR UPDATE', 'i', [$gameId]);
}

/**
 * Horodatage d'un nouvel événement : maintenant, mais toujours strictement
 * après le dernier événement de la partie. Tous les événements d'une même
 * saisie partagent cet horodatage (c'est ce qui permet de compter les saisies).
 */
function next_event_time(int $gameId): string
{
    $nowMs = utc_to_ms(utc_now());
    $last = db_one('SELECT created_at FROM game_events WHERE game_id = ? ORDER BY id DESC LIMIT 1', 'i', [$gameId]);
    if ($last !== null) {
        $lastMs = utc_to_ms($last['created_at']);
        if ($nowMs <= $lastMs) {
            $nowMs = $lastMs + 1;
        }
    }
    return ms_to_utc($nowMs);
}

function touch_game(int $gameId, string $time): void
{
    db_exec('UPDATE games SET updated_at = ? WHERE id = ?', 'si', [$time, $gameId]);
}

/* -------------------------------------------------------------------------
 * Joueurs
 * ---------------------------------------------------------------------- */

/** Cookie du joueur : cec_JETON (« Communes en commun »), le même pour tous les jeux de ce moteur. */
function cookie_name(array $game): string
{
    return 'cec_' . $game['token'];
}

function cookie_path(array $game): string
{
    return base_path() . '/' . $game['token'];
}

/**
 * Joueur associé au cookie de cette partie, ou null.
 * Un joueur fusionné dans un autre (players.merged_into) est remplacé par celui-ci,
 * et le cookie de cet appareil passe au joueur qui l'a reçu.
 */
function current_player(array $game): ?array
{
    $secret = $_COOKIE[cookie_name($game)] ?? null;
    if (!is_string($secret) || !preg_match(SECRET_REGEX, $secret)) {
        return null;
    }
    $row = db_one('SELECT id, color, pseudo, merged_into FROM players WHERE secret = ? AND game_id = ?', 'si', [$secret, $game['id']]);
    if ($row === null) {
        return null;
    }
    if ($row['merged_into'] !== null) {
        $row = db_one('SELECT id, secret, color, pseudo FROM players WHERE id = ? AND game_id = ?', 'ii', [(int) $row['merged_into'], $game['id']]);
        if ($row === null) {
            return null;
        }
        set_player_cookie($game, $row['secret']);
    }
    return [
        'id' => (int) $row['id'],
        'color' => $row['color'] === null ? null : (int) $row['color'],
        'pseudo' => $row['pseudo'],
    ];
}

/**
 * Nombre de communes présentes par joueur (joueurs fusionnés comptés dans celui qui les a reçus).
 * Un joueur absent de ce tableau n'a aucune commune : il est masqué, et sa couleur
 * et son pseudo sont libres pour les autres.
 */
function commune_counts(int $gameId): array
{
    $counts = [];
    $rows = db_all(
        'SELECT COALESCE(p.merged_into, p.id) AS pid, COUNT(*) AS n
           FROM game_communes gc
           JOIN game_events e ON e.id = gc.added_event_id
           JOIN players p ON p.id = e.player_id
          WHERE gc.game_id = ? AND gc.removed_event_id IS NULL
          GROUP BY COALESCE(p.merged_into, p.id)',
        'i',
        [$gameId]
    );
    foreach ($rows as $row) {
        $counts[(int) $row['pid']] = (int) $row['n'];
    }
    return $counts;
}

/** Couleurs libres de la partie, dans l'ordre de la palette (celles des joueurs masqués comptent comme libres). */
function free_colors(int $gameId, int $exceptPlayerId = 0): array
{
    $counts = commune_counts($gameId);
    $used = [];
    $rows = db_all('SELECT id, color FROM players WHERE game_id = ? AND id <> ? AND color IS NOT NULL', 'ii', [$gameId, $exceptPlayerId]);
    foreach ($rows as $row) {
        if (isset($counts[(int) $row['id']])) {
            $used[(int) $row['color']] = true;
        }
    }
    $free = [];
    for ($c = 0; $c < PALETTE_SIZE; $c++) {
        if (!isset($used[$c])) {
            $free[] = $c;
        }
    }
    return $free;
}

/**
 * Donne la couleur au joueur, en la reprenant au joueur masqué qui l'avait éventuellement.
 * L'appelant a vérifié qu'elle est dans free_colors().
 */
function give_color(int $gameId, int $playerId, int $color): void
{
    db_exec('UPDATE players SET color = NULL WHERE game_id = ? AND color = ? AND id <> ?', 'iii', [$gameId, $color, $playerId]);
    db_exec('UPDATE players SET color = ? WHERE id = ?', 'ii', [$color, $playerId]);
}

/**
 * Renvoie le joueur courant, en le créant s'il n'existe pas encore.
 * À appeler dans une transaction, après lock_game().
 */
function ensure_player(array $game, string $time): array
{
    $player = current_player($game);
    if ($player !== null) {
        return $player;
    }

    $free = free_colors($game['id']);
    if (!$free) {
        throw new UserError(t('ter.err.plein', ['n' => PALETTE_SIZE]));
    }
    $secret = base64url(random_bytes(16));
    $id = db_exec(
        'INSERT INTO players (game_id, secret, color, pseudo, created_at) VALUES (?, ?, NULL, NULL, ?)',
        'iss',
        [$game['id'], $secret, $time]
    );
    give_color($game['id'], $id, $free[0]);
    db_exec(
        "INSERT INTO game_events (game_id, kind, player_id, code, created_at) VALUES (?, 'player', ?, NULL, ?)",
        'iis',
        [$game['id'], $id, $time]
    );

    set_player_cookie($game, $secret);

    return ['id' => $id, 'color' => $free[0], 'pseudo' => null];
}

function set_player_cookie(array $game, string $secret): void
{
    $options = [
        'expires' => time() + 2 * 365 * 24 * 3600,
        'path' => cookie_path($game),
        'secure' => is_https(),
        'httponly' => true,
        'samesite' => 'Lax',
    ];
    setcookie(cookie_name($game), $secret, $options);
    $_COOKIE[cookie_name($game)] = $secret;
}

/* -------------------------------------------------------------------------
 * Code joueur (reprendre son joueur sur un autre appareil)
 * ---------------------------------------------------------------------- */

/** Sans 0, O, 1, I ni L, pour éviter les confusions à la saisie. */
const PLAYER_CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const PLAYER_CODE_LENGTH = 8;

/**
 * Code de 8 caractères dérivé du jeton secret du joueur (environ 40 bits) :
 * rien à stocker, et il reste le même tant que le joueur existe. Le préfixe est celui de Communes en commun, pour
 * tous les jeux de ce moteur : le changer changerait les codes déjà donnés.
 */
function player_code(string $secret): string
{
    $hash = hash('sha256', 'communes-en-commun/code/' . $secret, true);
    $n = strlen(PLAYER_CODE_ALPHABET);
    $code = '';
    for ($i = 0; $i < PLAYER_CODE_LENGTH; $i++) {
        $code .= PLAYER_CODE_ALPHABET[ord($hash[$i]) % $n];
    }
    return $code;
}

/** Code du joueur courant, formaté « XXXX-XXXX ». */
function current_player_code(array $game): string
{
    $secret = $_COOKIE[cookie_name($game)] ?? null;
    if (current_player($game) === null || !is_string($secret)) {
        throw new UserError("Vous n'avez pas encore de joueur dans cette partie.", 404);
    }
    $code = player_code($secret);
    return substr($code, 0, 4) . '-' . substr($code, 4);
}

/**
 * Reprend sur cet appareil le joueur correspondant au code saisi.
 * Le joueur utilisé jusqu'ici sur cet appareil est fusionné dans celui-ci : ses communes et ses
 * saisies de l'heure passent au joueur repris (players.merged_into, l'historique n'est pas réécrit),
 * et sa couleur et son pseudo sont libérés.
 * Renvoie le nombre de communes reçues par la fusion.
 */
function claim_player(array $game, $raw): int
{
    if (!is_string($raw) || strlen($raw) > 40) {
        throw new UserError(t('ter.err.code'));
    }
    $code = preg_replace('/[^A-Z0-9]/', '', strtoupper($raw));
    if (strlen($code) !== PLAYER_CODE_LENGTH) {
        throw new UserError(t('ter.err.code_longueur', ['n' => PLAYER_CODE_LENGTH]));
    }
    $target = null;
    foreach (db_all('SELECT id, secret, merged_into FROM players WHERE game_id = ?', 'i', [$game['id']]) as $row) {
        if (hash_equals(player_code($row['secret']), $code)) {
            $target = $row;
            break;
        }
    }
    if ($target === null) {
        // Ralentit les essais au hasard.
        sleep(1);
        throw new UserError(t('ter.err.code_inconnu'));
    }

    return db_transaction(function () use ($game, $target) {
        lock_game($game['id']);
        // le code d'un joueur déjà fusionné mène au joueur qui l'a reçu
        $targetId = $target['merged_into'] === null ? (int) $target['id'] : (int) $target['merged_into'];
        $targetRow = db_one('SELECT id, secret FROM players WHERE id = ? AND game_id = ?', 'ii', [$targetId, $game['id']]);
        $current = current_player($game);
        $moved = 0;
        if ($current !== null && $current['id'] !== $targetId) {
            $moved = commune_counts($game['id'])[$current['id']] ?? 0;
            $time = next_event_time($game['id']);
            db_exec('UPDATE players SET merged_into = ?, color = NULL, pseudo = NULL WHERE id = ?', 'ii', [$targetId, $current['id']]);
            db_exec('UPDATE players SET merged_into = ? WHERE merged_into = ?', 'ii', [$targetId, $current['id']]);
            db_exec(
                "INSERT INTO game_events (game_id, kind, player_id, code, created_at) VALUES (?, 'player', ?, NULL, ?)",
                'iis',
                [$game['id'], $targetId, $time]
            );
            touch_game($game['id'], $time);
        }
        set_player_cookie($game, $targetRow['secret']);
        return $moved;
    });
}

/* -------------------------------------------------------------------------
 * Limite de noms
 * ---------------------------------------------------------------------- */

/** Début de l'heure pleine courante et de la suivante, en UTC (les heures pleines coïncident avec Paris). */
function hour_bounds(): array
{
    $start = (int) (floor(microtime(true) / 3600) * 3600);
    return [gmdate('Y-m-d H:i:s', $start), ($start + 3600) * 1000];
}

/**
 * Saisies de ce joueur dans la partie, joueurs fusionnés dans lui compris, par heure pleine : début d'heure (unix)
 * => nombre. Une saisie = un horodatage d'événements « add » (les homonymes d'un même nom partagent le leur).
 */
function entries_per_hour(int $gameId, int $playerId): array
{
    $rows = db_all(
        "SELECT DISTINCT e.created_at
           FROM game_events e JOIN players p ON p.id = e.player_id
          WHERE e.game_id = ? AND (p.id = ? OR p.merged_into = ?) AND e.kind = 'add'",
        'iii',
        [$gameId, $playerId, $playerId]
    );
    $perHour = [];
    foreach ($rows as $row) {
        $t = intdiv(utc_to_ms($row['created_at']), 1000);
        $h = $t - $t % 3600;
        $perHour[$h] = ($perHour[$h] ?? 0) + 1;
    }
    return $perHour;
}

/** Début (unix) de l'heure pleine où la partie a commencé (création, ou ouverture programmée) : première heure de
    la réserve. */
function game_first_hour(array $game): int
{
    $t = partie_debut($game, intdiv(utc_to_ms($game['created_at']), 1000));
    return $t - $t % 3600;
}

/** Réserve actuelle du joueur (null : pas de limite ; sans joueur : celle d'un nouveau joueur). */
function player_credit(array $game, ?array $player): ?int
{
    $r = limite_partie($game);
    if ($r[0] <= 0) {
        return null;
    }
    return limite_reserve($r, game_first_hour($game), $player === null ? [] : entries_per_hour($game['id'], $player['id']));
}

/**
 * Limite envoyée au navigateur (null : pas de limite) : mode ('heure' ou 'reserve'), gain par heure, gain de nuit,
 * réserve maximale, réserve actuelle (left), prochaine heure pleine qui rapporte des noms (reset, en ms) et ce
 * qu'elle rapportera (next). max et used : pour les pages encore ouvertes avec l'ancien app.js (limite par heure).
 */
function limit_info(array $game, ?array $player): ?array
{
    $r = limite_partie($game);
    $left = player_credit($game, $player);
    if ($left === null) {
        return null;
    }
    list($t, $next) = limite_recharge($r, $left);
    return [
        'mode' => $r[3] ? 'reserve' : 'heure',
        'gain' => $r[0],
        'night' => $r[1],
        'cap' => $r[2],
        'creuses' => array_slice(limite_creuses(), 0, 2),
        'left' => $left,
        'reset' => $t * 1000,
        'next' => $next,
        'max' => $r[0],
        'used' => max(0, $r[0] - $left),
    ];
}

function paris_hour(int $ms): string
{
    $dt = new DateTime('@' . intdiv($ms, 1000));
    $dt->setTimezone(new DateTimeZone('Europe/Paris'));
    return current_lang() === 'en' ? $dt->format('G') . ':00' : $dt->format('G') . ' h';
}

/** Texte à deux formes [singulier, pluriel] de la langue courante, choisie selon $n ; {x} remplacé. */
function ter_texte(string $cle, int $n, array $params = []): string
{
    $v = texts()[$cle] ?? $cle;
    if (is_array($v)) {
        $v = $v[(current_lang() === 'en' ? $n !== 1 : $n > 1) ? 1 : 0];
    }
    foreach ($params as $k => $x) {
        $v = str_replace('{' . $k . '}', (string) $x, $v);
    }
    return $v;
}

/* -------------------------------------------------------------------------
 * État envoyé au navigateur
 * ---------------------------------------------------------------------- */

/**
 * Événements d'ajout et de retrait d'id > $after, plus la liste des joueurs,
 * le titre et la limite du joueur courant.
 */
function game_state(array $game, int $after): array
{
    $game = find_game($game['token']); // titre à jour
    $me = current_player($game);

    // Joueurs fusionnés : absents de la liste, leurs ajouts sont attribués au joueur qui les a reçus.
    // « merged » sert au navigateur pour réattribuer les ajouts qu'il a déjà reçus.
    $players = [];
    $merged = [];
    $n = 0;
    foreach (db_all('SELECT id, color, pseudo, merged_into FROM players WHERE game_id = ? ORDER BY id', 'i', [$game['id']]) as $row) {
        ++$n;   // le numéro de « Joueur n » ne change pas quand un joueur est fusionné
        if ($row['merged_into'] !== null) {
            $merged[] = [(int) $row['id'], (int) $row['merged_into']];
            continue;
        }
        $players[] = [
            'id' => (int) $row['id'],
            'n' => $n,
            'color' => $row['color'] === null ? null : (int) $row['color'],
            'pseudo' => $row['pseudo'],
        ];
    }

    $rows = db_all(
        "SELECT e.id, e.kind, COALESCE(p.merged_into, e.player_id) AS player_id, e.code, e.created_at
           FROM game_events e LEFT JOIN players p ON p.id = e.player_id
          WHERE e.game_id = ? AND e.id > ? AND e.kind IN ('add', 'remove')
          ORDER BY e.id LIMIT " . (EVENTS_PAGE + 1),
        'ii',
        [$game['id'], $after]
    );
    $more = count($rows) > EVENTS_PAGE;
    if ($more) {
        array_pop($rows);
    }
    $events = [];
    foreach ($rows as $row) {
        $events[] = [
            'id' => (int) $row['id'],
            'k' => $row['kind'] === 'add' ? 'a' : 'r',
            'c' => $row['code'],
            'p' => $row['player_id'] === null ? null : (int) $row['player_id'],
            't' => utc_to_ms($row['created_at']),
        ];
    }

    if ($more) {
        $last = $events[count($events) - 1]['id'];
    } else {
        $row = db_one('SELECT MAX(id) AS m FROM game_events WHERE game_id = ?', 'i', [$game['id']]);
        $last = max($after, (int) ($row['m'] ?? 0));
    }

    return [
        'title' => $game['title'],
        'me' => $me === null ? null : $me['id'],
        'players' => $players,
        'merged' => $merged,
        'events' => $events,
        'last' => $last,
        'more' => $more,
        'limit' => limit_info($game, $me),
        'opens' => partie_ouverture($game) === null ? null : partie_ouverture($game) * 1000,   // ms, ou null : ouverte
        'now' => utc_to_ms(utc_now()),
        'version' => version_page(),
    ];
}

/* -------------------------------------------------------------------------
 * Actions
 * ---------------------------------------------------------------------- */

/**
 * Nom normalisé, comme dans le navigateur (commun/territoires.js, norm) : sans casse, accents ni ponctuation,
 * abréviations développées (territoire.abreviations de jeu.php : « St » et « Ste » en France). « Saint-Rémy » et
 * « Saint-Remy » donnent la même clé.
 */
function name_key(string $nom): string
{
    $s = mb_strtolower($nom, 'UTF-8');
    $s = strtr($s, [
        'œ' => 'oe', 'æ' => 'ae', 'à' => 'a', 'â' => 'a', 'ä' => 'a', 'á' => 'a', 'ã' => 'a', 'å' => 'a',
        'ç' => 'c', 'é' => 'e', 'è' => 'e', 'ê' => 'e', 'ë' => 'e', 'î' => 'i', 'ï' => 'i', 'í' => 'i',
        'ì' => 'i', 'ô' => 'o', 'ö' => 'o', 'ó' => 'o', 'ò' => 'o', 'õ' => 'o', 'û' => 'u', 'ü' => 'u',
        'ù' => 'u', 'ú' => 'u', 'ÿ' => 'y', 'ñ' => 'n',
    ]);
    $s = trim(preg_replace('/[^a-z0-9]+/', ' ', $s));
    foreach (cfg('territoire.abreviations', []) as $court => $long) {
        $s = preg_replace('/\b' . preg_quote($court, '/') . '\b/', $long, $s);
    }
    return $s;
}

/**
 * Clés de saisie d'une commune (ligne de la table communes) : celles de sa colonne cles quand le pays en a
 * (territoire.cles de jeu.php : au Japon, le nom en kanji et la lecture), sinon son nom normalisé. Une saisie ne
 * peut réunir que des communes qui ont une clé en commun ; la première clé compte les noms trouvés.
 */
function cles_commune(array $row): array
{
    if (cfg('territoire.cles') && isset($row['cles'])) {
        return explode(' ', $row['cles']);
    }
    return [name_key($row['nom'])];
}

/** Colonnes des communes à lire pour cles_commune(). */
function colonnes_cles(string $alias = ''): string
{
    return $alias . 'nom' . (cfg('territoire.cles') ? ', ' . $alias . 'cles' : '');
}

/** Valide la liste de codes de communes envoyée pour un nom tapé. */
function parse_codes($raw): array
{
    if (!is_array($raw) || !$raw || count($raw) > MAX_CODES_PER_ENTRY) {
        throw new UserError(t('ter.err.liste'));
    }
    $codes = [];
    foreach ($raw as $code) {
        if (!is_string($code) || !preg_match(CODE_REGEX, $code)) {
            throw new UserError(t('ter.err.code_commune'));
        }
        $codes[$code] = true;
    }
    return array_keys($codes);
}

/**
 * Ajoute les communes d'un nom tapé (toutes ses homonymes à la fois).
 * Compte pour une saisie dans la limite horaire.
 */
function add_communes(array $game, array $codes): void
{
    // Toutes les communes doivent exister et porter le même nom.
    $rows = db_all(
        'SELECT code, ' . colonnes_cles() . ' FROM communes WHERE code IN (' . placeholders(count($codes)) . ')',
        str_repeat('s', count($codes)),
        $codes
    );
    if (count($rows) !== count($codes)) {
        throw new UserError(t('ter.err.inconnue'));
    }
    $keys = null;
    foreach ($rows as $row) {
        $k = cles_commune($row);
        $keys = $keys === null ? $k : array_values(array_intersect($keys, $k));
    }
    if (!$keys) {
        throw new UserError(t('ter.err.meme_nom'));
    }
    $name = $rows[0]['nom'];

    db_transaction(function () use ($game, $codes, $name) {
        lock_game($game['id']);

        // Communes déjà présentes : rien à faire, et la saisie ne compte pas.
        $present = [];
        $existing = db_all(
            'SELECT code, removed_event_id FROM game_communes WHERE game_id = ? AND code IN (' . placeholders(count($codes)) . ')',
            'i' . str_repeat('s', count($codes)),
            array_merge([$game['id']], $codes)
        );
        foreach ($existing as $row) {
            if ($row['removed_event_id'] === null) {
                $present[$row['code']] = true;
            }
        }
        $toAdd = array_values(array_filter($codes, function ($code) use ($present) {
            return !isset($present[$code]);
        }));
        if (!$toAdd) {
            throw new UserError(count($codes) > 1
                ? "Toutes les communes « $name » sont déjà dans la liste."
                : "$name est déjà dans la liste.");
        }

        $time = next_event_time($game['id']);
        $player = ensure_player($game, $time);

        // limite relue dans la transaction : un changement dans la base s'applique tout de suite
        $fresh = find_game($game['token']);
        $credit = player_credit($fresh, $player);
        if ($credit !== null && $credit <= 0) {
            $r = limite_partie($fresh);
            list($t, $next) = limite_recharge($r, 0);
            throw new UserError($r[3]
                ? ter_texte('ter.err.reserve', $next, ['n' => $next, 'heure' => paris_hour($t * 1000)])
                : t('ter.err.limite', ['n' => $r[0], 'heure' => paris_hour($t * 1000)]), 429);
        }

        // Joueur revenu après avoir été masqué, dont la couleur a été reprise : il en reçoit une libre.
        if ($player['color'] === null) {
            $free = free_colors($game['id'], $player['id']);
            if (!$free) {
                throw new UserError(t('ter.err.plein', ['n' => PALETTE_SIZE]));
            }
            give_color($game['id'], $player['id'], $free[0]);
            db_exec(
                "INSERT INTO game_events (game_id, kind, player_id, code, created_at) VALUES (?, 'player', ?, NULL, ?)",
                'iis',
                [$game['id'], $player['id'], $time]
            );
        }

        foreach ($toAdd as $code) {
            $eventId = db_exec(
                "INSERT INTO game_events (game_id, kind, player_id, code, created_at) VALUES (?, 'add', ?, ?, ?)",
                'iiss',
                [$game['id'], $player['id'], $code, $time]
            );
            db_exec(
                'INSERT INTO game_communes (game_id, code, added_event_id, removed_event_id) VALUES (?, ?, ?, NULL)
                 ON DUPLICATE KEY UPDATE added_event_id = VALUES(added_event_id), removed_event_id = NULL',
                'isi',
                [$game['id'], $code, $eventId]
            );
        }
        touch_game($game['id'], $time);
    });
}

/** Retire une commune. Seul le joueur qui l'a trouvée (ou celui qui l'a reçue par fusion) peut la retirer. */
function remove_commune(array $game, $code): void
{
    if (!is_string($code) || !preg_match(CODE_REGEX, $code)) {
        throw new UserError(t('ter.err.code_commune'));
    }

    db_transaction(function () use ($game, $code) {
        lock_game($game['id']);
        $row = db_one(
            'SELECT gc.removed_event_id, COALESCE(p.merged_into, e.player_id) AS owner
               FROM game_communes gc
               JOIN game_events e ON e.id = gc.added_event_id
               LEFT JOIN players p ON p.id = e.player_id
              WHERE gc.game_id = ? AND gc.code = ?',
            'is',
            [$game['id'], $code]
        );
        if ($row === null || $row['removed_event_id'] !== null) {
            throw new UserError("Cette commune n'est plus dans la liste.", 409);
        }
        $me = current_player($game);
        if ($me === null || $row['owner'] === null || (int) $row['owner'] !== $me['id']) {
            throw new UserError(t('ter.err.pas_a_toi'), 403);
        }
        $time = next_event_time($game['id']);
        $eventId = db_exec(
            "INSERT INTO game_events (game_id, kind, player_id, code, created_at) VALUES (?, 'remove', NULL, ?, ?)",
            'iss',
            [$game['id'], $code, $time]
        );
        db_exec(
            'UPDATE game_communes SET removed_event_id = ? WHERE game_id = ? AND code = ?',
            'iis',
            [$eventId, $game['id'], $code]
        );
        touch_game($game['id'], $time);
    });
}

/** Change le pseudo et/ou la couleur du joueur courant (le crée au besoin). */
function update_player(array $game, array $input): void
{
    $hasPseudo = array_key_exists('pseudo', $input);
    $hasColor = array_key_exists('color', $input);
    if (!$hasPseudo && !$hasColor) {
        throw new UserError(t('ter.err.rien'));
    }
    $pseudo = $hasPseudo ? clean_text($input['pseudo'], MAX_PSEUDO, 'Pseudo') : null;
    $color = null;
    if ($hasColor) {
        if (!is_int($input['color']) || $input['color'] < 0 || $input['color'] >= PALETTE_SIZE) {
            throw new UserError(t('ter.err.couleur'));
        }
        $color = $input['color'];
    }

    db_transaction(function () use ($game, $hasPseudo, $pseudo, $hasColor, $color) {
        lock_game($game['id']);
        $time = next_event_time($game['id']);
        $player = ensure_player($game, $time);

        if ($hasPseudo && $pseudo !== null) {
            // Comparaison sans casse ni accents, quel que soit l'interclassement de la base : « Léa » = « LEA ».
            // Le pseudo d'un joueur masqué (aucune commune) est libre : il le perd.
            $counts = commune_counts($game['id']);
            $holders = db_all(
                'SELECT id FROM players WHERE game_id = ? AND pseudo COLLATE utf8mb4_unicode_ci = ? AND id <> ?',
                'isi',
                [$game['id'], $pseudo, $player['id']]
            );
            foreach ($holders as $row) {
                if (isset($counts[(int) $row['id']])) {
                    throw new UserError(t('ter.err.pseudo_pris'), 409);
                }
            }
            foreach ($holders as $row) {
                db_exec('UPDATE players SET pseudo = NULL WHERE id = ?', 'i', [(int) $row['id']]);
            }
        }
        if ($hasColor && !in_array($color, free_colors($game['id'], $player['id']), true)) {
            throw new UserError(t('ter.err.couleur_prise'), 409);
        }

        try {
            if ($hasPseudo) {
                db_exec('UPDATE players SET pseudo = ? WHERE id = ?', 'si', [$pseudo, $player['id']]);
            }
            if ($hasColor) {
                give_color($game['id'], $player['id'], $color);
            }
        } catch (mysqli_sql_exception $e) {
            if (is_duplicate_key($e)) {
                throw new UserError(t($hasColor ? 'ter.err.couleur_prise' : 'ter.err.pseudo_pris'), 409);
            }
            throw $e;
        }

        db_exec(
            "INSERT INTO game_events (game_id, kind, player_id, code, created_at) VALUES (?, 'player', ?, NULL, ?)",
            'iis',
            [$game['id'], $player['id'], $time]
        );
        touch_game($game['id'], $time);
    });
}

/** Renomme la partie. Ouvert à tous. */
function rename_game(array $game, $title): void
{
    $title = clean_text($title, MAX_TITLE, 'Titre');

    db_transaction(function () use ($game, $title) {
        lock_game($game['id']);
        $time = next_event_time($game['id']);
        db_exec('UPDATE games SET title = ? WHERE id = ?', 'si', [$title, $game['id']]);
        db_exec(
            "INSERT INTO game_events (game_id, kind, player_id, code, created_at) VALUES (?, 'title', NULL, NULL, ?)",
            'is',
            [$game['id'], $time]
        );
        touch_game($game['id'], $time);
    });
}

/* -------------------------------------------------------------------------
 * HTTP
 * ---------------------------------------------------------------------- */

/** Dossier d'installation du site : la racine du vhost (Cartes en commun). */
function base_path(): string
{
    return '';
}

function is_https(): bool
{
    return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
}

function send_common_headers(): void
{
    header('X-Content-Type-Options: nosniff');
    header('Referrer-Policy: no-referrer');
    header('X-Robots-Tag: noindex');
}

function send_html_headers(): void
{
    send_common_headers();
    header('Content-Type: text/html; charset=utf-8');
}

function send_json($data, int $status = 200): void
{
    http_response_code($status);
    send_common_headers();
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
}

/** Curseur « apres » : entier positif ou nul. */
function parse_after($raw): int
{
    if (is_int($raw) && $raw >= 0) {
        return $raw;
    }
    if (is_string($raw) && preg_match('/^[0-9]{1,18}$/', $raw)) {
        return (int) $raw;
    }
    return 0;
}

/* -------------------------------------------------------------------------
 * Contrat des jeux (voir index.php)
 * ---------------------------------------------------------------------- */

function module_creer(string $jeton, string $variante, array $post): void
{
    create_game($jeton, limite_formulaire($post, cfg('id') . '-'));
}

function module_partie(string $jeton): ?array
{
    return find_game($jeton);
}

function module_titre(array $game, string $titre): void
{
    rename_game(['id' => (int) $game['id']] + $game, $titre);
}

/** Vue spectateur : la page de la partie sans saisie, sans liste des communes, rejeu ni PDF. */
function module_page_spectateur(array $game): void
{
    $game['id'] = (int) $game['id'];
    send_html_headers();
    render('territoires', ['game' => $game, 'spectateur' => true]);
}

/**
 * État pour la vue spectateur : le même que celui des joueurs (événements, avec leurs dates : le palmarès en a
 * besoin), sans joueur de l'appareil ni limite. La page n'affiche aucun nom de commune.
 */
function module_etat_spectateur(array $game): void
{
    $game['id'] = (int) $game['id'];
    $state = game_state($game, parse_after($_GET['apres'] ?? '0'));
    $state['me'] = null;
    $state['limit'] = null;
    send_json($state);
}

/** Code « Autre appareil » du joueur de cet appareil (XXXX-XXXX), ou null. */
function module_code(array $game): ?string
{
    try {
        return current_player_code($game);
    } catch (UserError $e) {
        return null;
    }
}

function module_page(array $game): void
{
    send_html_headers();
    render('territoires', ['game' => $game]);
}

/**
 *   GET  /JETON/etat?apres=N    événements d'id > N, joueurs, titre, limite (JSON)
 *   POST /JETON/ajouter     {codes: [...], apres}   un nom tapé (toutes ses homonymes)
 *   POST /JETON/retirer     {code, apres}
 *   POST /JETON/joueur      {pseudo?, color?, apres}
 *   POST /JETON/titre       {title, apres}
 *   GET  /JETON/code        code du joueur courant (pour un autre appareil)
 *   POST /JETON/code        {code, apres}   reprend sur cet appareil le joueur qui a ce code
 * Erreurs : {error: message} (api_erreur dans jeu.php).
 */
function module_api(array $game, string $action): void
{
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    if ($action === 'etat') {
        if ($method !== 'GET') {
            throw new UserError(t('ter.err.methode'), 405);
        }
        send_json(game_state($game, parse_after($_GET['apres'] ?? '0')));
        return;
    }
    if ($action === 'code' && $method === 'GET') {
        send_json(['code' => current_player_code($game)]);
        return;
    }
    if ($method !== 'POST') {
        throw new UserError(t('ter.err.methode'), 405);
    }
    $input = read_json_body();
    $after = parse_after($input['apres'] ?? 0);
    $extra = [];
    switch ($action) {
        case 'ajouter':
            add_communes($game, parse_codes($input['codes'] ?? null));
            break;
        case 'retirer':
            remove_commune($game, $input['code'] ?? null);
            break;
        case 'joueur':
            update_player($game, $input);
            break;
        case 'titre':
            rename_game($game, $input['title'] ?? null);
            break;
        case 'code':
            $extra['moved'] = claim_player($game, $input['code'] ?? null);
            break;
        default:
            throw new UserError(t('ter.err.action'), 404);
    }
    send_json(array_merge(game_state($game, $after), $extra));
}

/* -------------------------------------------------------------------------
 * Administration (remplace l'ancien fichier temporaire codes-joueurs) : toutes les parties, leurs joueurs, codes et
 * liens personnels ; limite d'une partie ; fusion de deux joueurs (comme les requêtes SQL du README, en une fois).
 * ---------------------------------------------------------------------- */

function module_admin(string $url): void
{
    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'POST') {
        $jeton = is_string($_POST['jeton'] ?? null) ? $_POST['jeton'] : '';
        $quoi = ($_POST['action'] ?? '') === 'fusion' ? 'fusion' : 'limite';
        $retour = '&quoi=' . $quoi . '#p-' . rawurlencode($jeton);
        $raison = '';
        try {
            $game = find_game($jeton);
            if ($game === null) {
                throw new UserError('Partie inconnue.', 404);
            }
            if ($quoi === 'fusion') {
                $raison = admin_fusion($game, $_POST['source'] ?? '', $_POST['cible'] ?? '', isset($_POST['confirme']));
            } else {
                list($limit, $night, $cap) = limite_lire(is_string($_POST['limite'] ?? null) ? $_POST['limite'] : '',
                    isset($_POST['reserve']), is_string($_POST['nuit'] ?? null) ? $_POST['nuit'] : null,
                    is_string($_POST['plafond'] ?? null) ? $_POST['plafond'] : null);
                colonnes_games();
                db_exec('UPDATE games SET limit_per_hour = ?, limit_night = ?, limit_cap = ? WHERE id = ?', 'iiii',
                    [$limit, $night, $cap, $game['id']]);
            }
        } catch (UserError $e) {
            $raison = $raison !== '' ? $raison : 'invalide';
        }
        $etat = $raison === '' ? '?modifie=' : '?raison=' . $raison . '&erreur=';
        header('Location: ' . $url . $etat . rawurlencode($jeton) . $retour, true, 303);
        return;
    }
    $get = function (string $k): string {
        $v = $_GET[$k] ?? '';
        return is_string($v) && preg_match(TOKEN_REGEX, $v) ? $v : '';
    };
    $raison = is_string($_GET['raison'] ?? null) && preg_match('/^[a-z_]{1,20}$/', $_GET['raison']) ? $_GET['raison'] : '';
    render('territoires-admin', ['url' => $url, 'parties' => admin_parties(), 'modifie' => $get('modifie'),
        'erreurJeton' => $get('erreur'), 'quoi' => ($_GET['quoi'] ?? '') === 'fusion' ? 'fusion' : 'limite',
        'raison' => $raison, 'total' => nombre_communes()]);
}

/**
 * Fusionne le joueur $source dans $cible, comme « Autre appareil » : ses communes comptent pour la cible, son code et
 * ses appareils mènent à elle, sa couleur et son pseudo sont libérés. Renvoie '' ou la raison du refus.
 */
function admin_fusion(array $game, $source, $cible, bool $confirme): string
{
    if (!$confirme) {
        return 'confirmer';
    }
    $source = is_string($source) && preg_match('/^[0-9]{1,10}$/', $source) ? (int) $source : 0;
    $cible = is_string($cible) && preg_match('/^[0-9]{1,10}$/', $cible) ? (int) $cible : 0;
    if ($source === $cible) {
        return 'meme';
    }
    return db_transaction(function () use ($game, $source, $cible) {
        lock_game($game['id']);
        $rows = db_all('SELECT id, merged_into FROM players WHERE game_id = ? AND id IN (?, ?)', 'iii', [$game['id'], $source, $cible]);
        if (count($rows) !== 2 || $rows[0]['merged_into'] !== null || $rows[1]['merged_into'] !== null) {
            return 'joueur';
        }
        $time = next_event_time($game['id']);
        db_exec('UPDATE players SET merged_into = ?, color = NULL, pseudo = NULL WHERE id = ?', 'ii', [$cible, $source]);
        db_exec('UPDATE players SET merged_into = ? WHERE merged_into = ?', 'ii', [$cible, $source]);
        // événement « player » : les pages ouvertes relisent les joueurs
        db_exec("INSERT INTO game_events (game_id, kind, player_id, code, created_at) VALUES (?, 'player', ?, NULL, ?)",
            'iis', [$game['id'], $cible, $time]);
        touch_game($game['id'], $time);
        return '';
    });
}

/** Nombre de communes du pays (table communes), une fois par requête. */
function nombre_communes(): int
{
    static $n = null;
    if ($n === null) {
        $row = db_one('SELECT COUNT(*) AS n FROM communes');
        $n = (int) ($row['n'] ?? 0);
    }
    return $n;
}

/** Toutes les parties, de la plus récente à la plus ancienne, avec leurs joueurs. */
function admin_parties(): array
{
    $out = [];
    $base = base_url();
    foreach (db_all('SELECT * FROM games ORDER BY id DESC') as $g) {
        $gid = (int) $g['id'];
        $counts = commune_counts($gid);
        $noms = [];
        $nb = 0;
        foreach (db_all('SELECT ' . colonnes_cles('c.') . ' FROM game_communes gc JOIN communes c ON c.code = gc.code
                         WHERE gc.game_id = ? AND gc.removed_event_id IS NULL', 'i', [$gid]) as $r) {
            $noms[cles_commune($r)[0]] = true;
            $nb++;
        }
        $joueurs = [];
        $rang = 0;
        $rows = db_all('SELECT id, secret, pseudo, merged_into, created_at FROM players WHERE game_id = ? ORDER BY id', 'i', [$gid]);
        $noms_j = [];
        foreach ($rows as $r) {
            $rang++;  // même numéro « Joueur N » que dans la page
            $noms_j[(int) $r['id']] = $r['pseudo'] !== null && $r['pseudo'] !== '' ? $r['pseudo'] : 'Joueur ' . $rang;
        }
        foreach ($rows as $r) {
            $id = (int) $r['id'];
            $code = player_code($r['secret']);
            $code = substr($code, 0, 4) . '-' . substr($code, 4);
            $joueurs[] = [
                'id' => $id, 'nom' => $noms_j[$id], 'pseudo' => $r['pseudo'] !== null && $r['pseudo'] !== '',
                'fusionne' => $r['merged_into'] === null ? null : (int) $r['merged_into'],
                'fusionne_nom' => $r['merged_into'] === null ? null : ($noms_j[(int) $r['merged_into']] ?? '#' . $r['merged_into']),
                'communes' => $counts[$id] ?? 0, 'cree' => $r['created_at'], 'code' => $code,
                'lien' => $base . '/' . $g['token'] . '?code=' . $code,
            ];
        }
        $out[] = ['jeton' => $g['token'], 'titre' => (string) $g['title'], 'cree' => $g['created_at'],
            'limite' => limite_partie($g)[0], 'nuit' => limite_partie($g)[1], 'plafond' => limite_partie($g)[2],
            'reserve' => limite_partie($g)[3], 'liens' => partie_liens($g), 'game' => $g, 'limite_defaut' => $g['limit_per_hour'] === null,
            'noms' => count($noms), 'communes' => $nb, 'joueurs' => $joueurs];
    }
    return $out;
}
