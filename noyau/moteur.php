<?php
/**
 * Cartes en commun : moteur « noms », commun aux jeux où l'on nomme des lieux tirés d'un référentiel
 * (Stations, SNCF, Sommets). Repris de Stations en commun, puis de SNCF en commun ; chaque jeu ne fournit que ses
 * réglages (jeu.php), son référentiel (jeu_referentiel() dans serveur.php), ses textes et son interface.
 *
 * Base de chaque jeu (sql/setup.sql du jeu) :
 *   games   (id, token, title, [colonne de variante], limit_per_hour, limit_night, limit_cap, created_at)
 *   players (id, game_id, secret, color, pseudo, merged_into, created_at)
 *   noms    (id, nom) : le référentiel, importé depuis sql/noms*.sql, jamais vidé (l'historique y fait référence)
 *   events  (id, game_id, kind 1 = ajout / 2 = retrait, nom_id, player_id, created_at)
 * Rien n'est jamais supprimé : un retrait est un événement de plus ; l'état d'un nom est son dernier événement.
 * Toutes les requêtes sont préparées ; tout identifiant reçu est vérifié contre la partie chargée par son jeton.
 *
 * Limite de noms : la même pour tous les jeux, voir « Limite de noms » dans noyau/noyau.php. Chaque partie a ses
 * réglages (colonnes limit_per_hour, limit_night, limit_cap), avec ou sans réserve (case à cocher à la création) ;
 * une limite par heure simple est le cas particulier réserve maximale = gain de nuit = gain : un seul calcul.
 */

if (!defined('CARTES')) {
    http_response_code(403);
    exit;
}

const PALETTE_SIZE = 32;   // doit correspondre à PALETTE dans commun/partie.js
const MAX_PSEUDO = 30;
const MAX_TITLE = 80;
const EVENTS_PAGE = 5000;
const SECRET_REGEX = '/^[A-Za-z0-9_-]{22}$/';
const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const KIND_ADD = 1;
const KIND_REMOVE = 2;

/* -------------------------------------------------------------------------
 * Contrat du jeu (voir index.php)
 * ---------------------------------------------------------------------- */

function module_creer(string $jeton, string $variante, array $post): void
{
    $p = cfg('id') . '-';
    list($limit, $night, $cap) = limite_formulaire($post, $p);
    create_game($jeton, $variante, $limit, $cap, $night);
}

function module_partie(string $jeton): ?array
{
    return find_game($jeton);
}

function module_code(array $game): ?string
{
    $players = game_players($game);
    $me = current_player($game, $players);
    return $me === null ? null : player_code($players[$me]['secret']);
}

function module_page(array $game): void
{
    render('partie', ['game' => $game]);
}

function module_titre(array $game, string $titre): void
{
    update_title($game, $titre);
}

/** Vue spectateur : la page de la partie, sans saisie, sans liste des noms ni rejeu (voir noyau/vues/partie.php). */
function module_page_spectateur(array $game): void
{
    render('partie', ['game' => $game, 'spectateur' => true]);
}

/**
 * État pour la vue spectateur : titre, joueurs (pseudo, couleur, fusion), et pour chaque nom trouvé son joueur
 * (après fusion) ; ni dates, ni ordre, ni événements : pas d'historique. Les noms eux-mêmes ne sont pas affichés
 * par la page (le navigateur a le référentiel, comme pour les joueurs).
 */
function module_etat_spectateur(array $game): void
{
    $players = game_players($game);
    $ref = referentiel(game_variante($game));
    $actifs = [];
    foreach (game_names($game) as $id => $n) {
        if ((int) $n['kind'] === KIND_ADD && isset($ref['ids'][$id])) {
            $actifs[] = [$id, $n['player_id'] === null ? null : resolve_player($players, (int) $n['player_id'])];
        }
    }
    sort($actifs);   // ordre des identifiants : rien sur l'ordre des trouvailles
    $list = [];
    foreach ($players as $id => $p) {
        $list[] = [
            'id' => $id,
            'c' => $p['color'] === null ? null : (int) $p['color'],
            'p' => $p['pseudo'],
            'm' => $p['merged_into'] === null ? null : (int) $p['merged_into'],
        ];
    }
    json_response([
        'titre' => $game['title'],
        'version' => version_page(),
        'joueurs' => $list,
        'actifs' => $actifs,
        'maintenant' => time(),
    ]);
}

function module_api(array $game, string $action): void
{
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    if ($action === 'etat') {
        if ($method !== 'GET') {
            throw new UserError(t('err.methode'), 405);
        }
        $after = $_GET['apres'] ?? '0';
        $after = (is_string($after) && preg_match('/^[0-9]{1,10}$/', $after)) ? (int) $after : 0;
        json_response(game_state($game, $after));
        return;
    }
    if ($method !== 'POST') {
        throw new UserError(t('err.methode'), 405);
    }
    $data = read_json_body();
    switch ($action) {
        case 'ajouter':
            $result = add_name($game, positive_int($data['nom'] ?? null));
            break;
        case 'retirer':
            $result = remove_name($game, positive_int($data['nom'] ?? null));
            break;
        case 'joueur':
            $result = update_player($game, $data);
            break;
        case 'titre':
            $result = update_title($game, $data['titre'] ?? null);
            break;
        case 'code':
            $result = merge_player($game, $data['code'] ?? null);
            break;
        default:
            throw new UserError(t('err.action'), 404);
    }
    json_response($result);
}

/**
 * Administration du jeu : toutes les parties, leurs joueurs, codes et liens personnels ; limite d'une partie ;
 * fusion de deux joueurs. POST {jeton, limite[, reserve, nuit, plafond]} ou {action=fusion, jeton, source, cible, confirme}.
 */
function module_admin(string $url): void
{
    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'POST') {
        $jeton = is_string($_POST['jeton'] ?? null) ? $_POST['jeton'] : '';
        $quoi = ($_POST['action'] ?? '') === 'fusion' ? 'fusion' : 'limite';
        $retour = '&quoi=' . $quoi . '#p-' . rawurlencode($jeton);
        try {
            if ($quoi === 'fusion') {
                admin_merge_players($jeton, $_POST['source'] ?? '', $_POST['cible'] ?? '', isset($_POST['confirme']));
            } else {
                admin_set_limit($jeton, $_POST['limite'] ?? '', isset($_POST['reserve']), $_POST['nuit'] ?? null,
                    $_POST['plafond'] ?? null);
            }
            header('Location: ' . $url . '?modifie=' . rawurlencode($jeton) . $retour, true, 303);
        } catch (AdminError $e) {
            header('Location: ' . $url . '?erreur=' . rawurlencode($jeton) . '&raison=' . $e->raison . $retour, true, 303);
        } catch (UserError $e) {
            header('Location: ' . $url . '?erreur=' . rawurlencode($jeton) . $retour, true, 303);
        }
        return;
    }
    $get = function (string $k): string {
        $v = $_GET[$k] ?? '';
        return is_string($v) && preg_match(TOKEN_REGEX, $v) ? $v : '';
    };
    $raison = is_string($_GET['raison'] ?? null) && preg_match('/^[a-z_]{1,20}$/', $_GET['raison']) ? $_GET['raison'] : '';
    render('admin-jeu', ['url' => $url, 'parties' => admin_games(), 'modifie' => $get('modifie'),
        'erreurJeton' => $get('erreur'), 'quoi' => ($_GET['quoi'] ?? '') === 'fusion' ? 'fusion' : 'limite',
        'raison' => $raison]);
}

/* -------------------------------------------------------------------------
 * Textes saisis
 * ---------------------------------------------------------------------- */

/** Texte saisi : UTF-8 valide, sans caractères de contrôle ni de contrôle bidirectionnel, espaces réduites. */
function clean_text($value, int $max): string
{
    if (!is_string($value) || !mb_check_encoding($value, 'UTF-8')) {
        throw new UserError(t('err.texte'));
    }
    $value = preg_replace('/[\x{0000}-\x{001F}\x{007F}-\x{009F}\x{200B}-\x{200F}\x{202A}-\x{202E}\x{2066}-\x{2069}\x{FEFF}]/u', '', $value);
    $value = trim(preg_replace('/\s+/u', ' ', $value));
    if (mb_strlen($value, 'UTF-8') > $max) {
        throw new UserError(t('err.texte_long', ['n' => $max]));
    }
    return $value;
}

/** Clé de comparaison d'un pseudo : sans casse ni accents. */
function pseudo_key(string $pseudo): string
{
    $s = mb_strtolower($pseudo, 'UTF-8');
    if (class_exists('Normalizer')) {
        $s = Normalizer::normalize($s, Normalizer::FORM_D);
        $s = preg_replace('/\p{Mn}+/u', '', $s);
    } else {
        $s = strtr($s, [
            'à' => 'a', 'â' => 'a', 'ä' => 'a', 'á' => 'a', 'ã' => 'a', 'å' => 'a', 'ç' => 'c', 'é' => 'e',
            'è' => 'e', 'ê' => 'e', 'ë' => 'e', 'í' => 'i', 'ì' => 'i', 'î' => 'i', 'ï' => 'i', 'ñ' => 'n',
            'ó' => 'o', 'ò' => 'o', 'ô' => 'o', 'ö' => 'o', 'õ' => 'o', 'ú' => 'u', 'ù' => 'u', 'û' => 'u',
            'ü' => 'u', 'ý' => 'y', 'ÿ' => 'y',
        ]);
    }
    return preg_replace('/\s+/u', ' ', trim($s));
}

function positive_int($value): int
{
    if (is_int($value) && $value > 0 && $value < 100000) {
        return $value;
    }
    if (is_string($value) && preg_match('/^[1-9][0-9]{0,4}$/', $value)) {
        return (int) $value;
    }
    throw new UserError(t('err.id'));
}

/* -------------------------------------------------------------------------
 * Parties
 * ---------------------------------------------------------------------- */

function new_secret(): string
{
    return rtrim(strtr(base64_encode(random_bytes(16)), '+/', '-_'), '=');
}

/** Partie de ce jeton, toutes colonnes (elles varient d'un jeu à l'autre), ou null. */
function find_game(string $token): ?array
{
    if (!preg_match(TOKEN_REGEX, $token)) {
        return null;
    }
    return db_one('SELECT * FROM games WHERE token = ?', 's', [$token]);
}

/** Variante de la partie (réseau de Stations…), '' pour un jeu sans variantes. */
function game_variante(array $game): string
{
    $variantes = jeu_variantes();
    $col = cfg('colonne_variante');
    $v = $col !== null ? (string) ($game[$col] ?? '') : '';
    return in_array($v, $variantes, true) ? $v : (string) $variantes[0];
}

/** Fichiers de données d'une variante, dans data/ : [référentiel, fond de carte]. */
function variante_donnees(string $variante): array
{
    $v = cfg('variantes');
    return is_array($v) ? $v[$variante]['donnees'] : cfg('donnees');
}

/** Noms gagnés par joueur à chaque heure pleine (0 : pas de limite) ; réglages complets : limite_partie(). */
function game_limit(array $game): int
{
    return limite_partie($game)[0];
}

/** La partie a-t-elle une réserve (sinon : limite par heure simple) ? */
function game_reserve(array $game): bool
{
    return limite_partie($game)[3];
}

/**
 * Crée une partie avec le jeton donné (unique sur tout le site, voir portail_nouveau_jeton()). Au plus
 * parties_par_heure créations par heure pleine dans ce jeu. $limit, $cap, $night : voir limite_lire() dans
 * noyau.php ; null = valeurs du jeu.
 */
function create_game(string $token, string $variante, ?int $limit = null, ?int $cap = null, ?int $night = null): void
{
    if ($limit !== null) {
        colonnes_games();
    }
    $verrou = 'cartes_creation_' . cfg('id');
    $lock = db_one('SELECT GET_LOCK(?, 5) AS ok', 's', [$verrou]);
    if (!$lock || (int) $lock['ok'] !== 1) {
        throw new UserError(t('err.occupe'), 503);
    }
    try {
        $max = (int) cfg('parties_par_heure', 10);
        if ($max > 0) {
            $n = db_one('SELECT COUNT(*) AS n FROM games WHERE created_at >= ?', 's', [hour_start()]);
            if ((int) $n['n'] >= $max) {
                $next = to_unix(hour_start()) + 3600;
                throw new UserError(t('err.trop_parties'), 429, ['prochaine' => $next]);
            }
        }
        $cols = ['token', 'title', 'created_at'];
        $types = 'sss';
        $vals = [$token, '', now_utc()];
        $col = cfg('colonne_variante');
        if ($col !== null) {
            $cols[] = $col;
            $types .= 's';
            $vals[] = $variante;
        }
        if ($limit !== null) {
            array_push($cols, 'limit_per_hour', 'limit_night', 'limit_cap');
            $types .= 'iii';
            array_push($vals, $limit, $night ?? $limit, $cap ?? $limit);
        }
        db_exec('INSERT INTO games (' . implode(', ', $cols) . ') VALUES (' . implode(', ', array_fill(0, count($cols), '?'))
            . ')', $types, $vals);
    } finally {
        db_one('SELECT RELEASE_LOCK(?) AS ok', 's', [$verrou]);
    }
}

/** Verrouille la partie jusqu'à la fin de la transaction : les écritures d'une partie passent une par une. */
function lock_game(array $game): void
{
    db_one('SELECT id FROM games WHERE id = ? FOR UPDATE', 'i', [(int) $game['id']]);
}

/* -------------------------------------------------------------------------
 * Joueurs
 * ---------------------------------------------------------------------- */

/** Cookie du joueur : préfixe du jeu (celui de son ancien site, pour garder les joueurs) et jeton. */
function cookie_name(array $game): string
{
    return cfg('cookie') . $game['token'];
}

function set_player_cookie(array $game, string $secret): void
{
    setcookie(cookie_name($game), $secret, [
        'expires' => time() + 400 * 86400,
        'path' => '/' . $game['token'],
        'secure' => est_https(),
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
    $_COOKIE[cookie_name($game)] = $secret;
}

/** Code « autre appareil » d'un joueur, dérivé de son secret : XXXX-XXXX (sel du jeu : codes déjà donnés gardés). */
function player_code(string $secret): string
{
    $h = hash('sha256', cfg('sel_code') . $secret, true);
    $c = '';
    for ($i = 0; $i < 8; $i++) {
        $c .= CODE_ALPHABET[ord($h[$i]) % strlen(CODE_ALPHABET)];
    }
    return substr($c, 0, 4) . '-' . substr($c, 4);
}

function game_players(array $game): array
{
    $rows = db_all('SELECT id, secret, color, pseudo, merged_into FROM players WHERE game_id = ? ORDER BY id', 'i',
        [(int) $game['id']]);
    $players = [];
    foreach ($rows as $r) {
        $players[(int) $r['id']] = $r;
    }
    return $players;
}

/** Joueur qui a reçu $id par fusion (lui-même s'il n'a pas été fusionné). */
function resolve_player(array $players, int $id): int
{
    for ($i = 0; $i < 20 && isset($players[$id]) && $players[$id]['merged_into'] !== null; $i++) {
        $id = (int) $players[$id]['merged_into'];
    }
    return $id;
}

/** Joueur de cet appareil (après fusion), ou null. */
function current_player(array $game, array $players): ?int
{
    $secret = $_COOKIE[cookie_name($game)] ?? '';
    if (!is_string($secret) || !preg_match(SECRET_REGEX, $secret)) {
        return null;
    }
    foreach ($players as $id => $p) {
        if (hash_equals($p['secret'], $secret)) {
            return resolve_player($players, $id);
        }
    }
    return null;
}

/** Joueur de cet appareil, créé s'il n'existe pas encore. À appeler dans une transaction. */
function ensure_player(array $game, array &$players): int
{
    $me = current_player($game, $players);
    if ($me !== null) {
        return $me;
    }
    $secret = new_secret();
    $id = db_exec('INSERT INTO players (game_id, secret, created_at) VALUES (?, ?, ?)', 'iss',
        [(int) $game['id'], $secret, now_utc()]);
    $players[$id] = ['id' => $id, 'secret' => $secret, 'color' => null, 'pseudo' => null, 'merged_into' => null];
    set_player_cookie($game, $secret);
    return $id;
}

/** Dernier événement de chaque nom de la partie : nom_id => [kind, player_id, created_at]. */
function game_names(array $game): array
{
    $rows = db_all(
        'SELECT e.nom_id, e.kind, e.player_id, e.created_at FROM events e
         JOIN (SELECT nom_id, MAX(id) AS last_id FROM events WHERE game_id = ? GROUP BY nom_id) x ON x.last_id = e.id',
        'i', [(int) $game['id']]);
    $names = [];
    foreach ($rows as $r) {
        $names[(int) $r['nom_id']] = $r;
    }
    return $names;
}

/** Joueurs (après fusion) qui ont au moins un nom : ils réservent leur couleur et leur pseudo. */
function visible_players(array $players, array $names): array
{
    $visible = [];
    // propriétaire de chaque nom actif : le joueur qui l'a ajouté (dernier ajout)
    foreach ($names as $n) {
        if ((int) $n['kind'] === KIND_ADD && $n['player_id'] !== null) {
            $visible[resolve_player($players, (int) $n['player_id'])] = true;
        }
    }
    return $visible;
}

function free_color(array $players, array $visible): ?int
{
    $used = [];
    foreach ($visible as $id => $_) {
        if ($players[$id]['color'] !== null) {
            $used[(int) $players[$id]['color']] = true;
        }
    }
    for ($c = 0; $c < PALETTE_SIZE; $c++) {
        if (!isset($used[$c])) {
            return $c;
        }
    }
    return null;
}

/* -------------------------------------------------------------------------
 * Limite de noms
 * ---------------------------------------------------------------------- */

/** Début (unix) de l'heure pleine où la partie a commencé (création, ou ouverture programmée) : première heure de
    la réserve. */
function game_first_hour(array $game): int
{
    $t = partie_debut($game, to_unix($game['created_at']));
    return $t - $t % 3600;
}

/**
 * Réserve actuelle de $me : noms qu'il peut encore valider avant la prochaine heure pleine (null : pas de limite).
 * Calcul : limite_reserve() dans noyau.php ; chaque nom ajouté par $me ou par un joueur fusionné en lui en retire un
 * (un retrait ne le rend pas). Même calcul dans commun/partie.js (reserve()).
 */
function name_credit(array $game, array $players, ?int $me): ?int
{
    $r = limite_partie($game);
    if ($r[0] <= 0) {
        return null;
    }
    $perHour = [];
    if ($me !== null) {
        $ids = [];
        foreach ($players as $id => $_) {
            if (resolve_player($players, $id) === $me) {
                $ids[] = $id;
            }
        }
        $marks = implode(',', array_fill(0, count($ids), '?'));
        $rows = db_all("SELECT created_at FROM events WHERE game_id = ? AND kind = 1 AND player_id IN ($marks)",
            'i' . str_repeat('i', count($ids)), array_merge([(int) $game['id']], $ids));
        foreach ($rows as $row) {
            $t = to_unix($row['created_at']);
            $h = $t - $t % 3600;
            $perHour[$h] = ($perHour[$h] ?? 0) + 1;
        }
    }
    return limite_reserve($r, game_first_hour($game), $perHour);
}

/* -------------------------------------------------------------------------
 * Écritures
 * ---------------------------------------------------------------------- */

function add_name(array $game, int $nomId): array
{
    return db_transaction(function () use ($game, $nomId) {
        lock_game($game);
        // le nom doit être un nom de la variante de la partie (data/) et du référentiel de la base
        if (!isset(referentiel(game_variante($game))['ids'][$nomId]) || !db_one('SELECT id FROM noms WHERE id = ?', 'i', [$nomId])) {
            throw new UserError(t('err.nom_inconnu'), 404);
        }
        $players = game_players($game);
        $names = game_names($game);
        if (isset($names[$nomId]) && (int) $names[$nomId]['kind'] === KIND_ADD) {
            $n = $names[$nomId];
            throw new UserError(t('err.deja'), 409, [
                'joueur' => resolve_player($players, (int) $n['player_id']),
                'quand' => to_unix($n['created_at']),
            ]);
        }
        $me = ensure_player($game, $players);
        $credit = name_credit($game, $players, $me);
        if ($credit !== null && $credit <= 0) {
            throw new UserError(t(game_reserve($game) ? 'err.limite' : 'err.limite_heure'), 429,
                ['prochaine' => to_unix(hour_start()) + 3600]);
        }
        $eventId = db_exec('INSERT INTO events (game_id, kind, nom_id, player_id, created_at) VALUES (?, 1, ?, ?, ?)',
            'iiis', [(int) $game['id'], $nomId, $me, now_utc()]);
        if ($players[$me]['color'] === null) {
            $names[$nomId] = ['kind' => KIND_ADD, 'player_id' => $me];
            $visible = visible_players($players, $names);
            $color = free_color($players, $visible);
            if ($color !== null) {
                db_exec('UPDATE players SET color = NULL WHERE game_id = ? AND color = ?', 'ii', [(int) $game['id'], $color]);
                db_exec('UPDATE players SET color = ? WHERE id = ?', 'ii', [$color, $me]);
            }
            // pseudo pris entre-temps par un autre joueur : il redevient « Joueur n »
            if ($players[$me]['pseudo'] !== null) {
                $key = pseudo_key($players[$me]['pseudo']);
                foreach ($visible as $id => $_) {
                    if ($id !== $me && $players[$id]['pseudo'] !== null && pseudo_key($players[$id]['pseudo']) === $key) {
                        db_exec('UPDATE players SET pseudo = NULL WHERE id = ?', 'i', [$me]);
                        break;
                    }
                }
            }
        }
        return ['ok' => true, 'evenement' => $eventId];
    });
}

function remove_name(array $game, int $nomId): array
{
    return db_transaction(function () use ($game, $nomId) {
        lock_game($game);
        $players = game_players($game);
        $names = game_names($game);
        if (!isset($names[$nomId]) || (int) $names[$nomId]['kind'] !== KIND_ADD) {
            throw new UserError(t('err.pas_dans_liste'), 404);
        }
        $me = current_player($game, $players);
        if ($me === null || resolve_player($players, (int) $names[$nomId]['player_id']) !== $me) {
            throw new UserError(t('err.pas_a_toi'), 403);
        }
        $eventId = db_exec('INSERT INTO events (game_id, kind, nom_id, player_id, created_at) VALUES (?, 2, ?, NULL, ?)',
            'iis', [(int) $game['id'], $nomId, now_utc()]);
        return ['ok' => true, 'evenement' => $eventId];
    });
}

/** Change le pseudo et/ou la couleur du joueur de cet appareil. */
function update_player(array $game, array $data): array
{
    return db_transaction(function () use ($game, $data) {
        lock_game($game);
        $players = game_players($game);
        $names = game_names($game);
        $me = ensure_player($game, $players);
        $visible = visible_players($players, $names);

        if (array_key_exists('pseudo', $data)) {
            $pseudo = clean_text($data['pseudo'], MAX_PSEUDO);
            if ($pseudo === '') {
                db_exec('UPDATE players SET pseudo = NULL WHERE id = ?', 'i', [$me]);
            } else {
                $key = pseudo_key($pseudo);
                foreach ($players as $id => $p) {
                    if ($id === $me || $p['pseudo'] === null || pseudo_key($p['pseudo']) !== $key) {
                        continue;
                    }
                    if (isset($visible[$id]) && $p['merged_into'] === null) {
                        throw new UserError(t('err.pseudo_pris'), 409);
                    }
                    db_exec('UPDATE players SET pseudo = NULL WHERE id = ?', 'i', [$id]);
                }
                db_exec('UPDATE players SET pseudo = ? WHERE id = ?', 'si', [$pseudo, $me]);
            }
        }
        if (array_key_exists('couleur', $data)) {
            $c = $data['couleur'];
            if (!is_int($c) || $c < 0 || $c >= PALETTE_SIZE) {
                throw new UserError(t('err.couleur'));
            }
            foreach ($players as $id => $p) {
                if ($id === $me || $p['color'] === null || (int) $p['color'] !== $c) {
                    continue;
                }
                if (isset($visible[$id]) && $p['merged_into'] === null) {
                    throw new UserError(t('err.couleur_prise'), 409);
                }
                db_exec('UPDATE players SET color = NULL WHERE id = ?', 'i', [$id]);
            }
            db_exec('UPDATE players SET color = ? WHERE id = ?', 'ii', [$c, $me]);
        }
        return ['ok' => true];
    });
}

function update_title(array $game, $title): array
{
    $title = clean_text($title, MAX_TITLE);
    db_exec('UPDATE games SET title = ? WHERE id = ?', 'si', [$title, (int) $game['id']]);
    return ['ok' => true];
}

/** Reprend sur cet appareil le joueur dont on donne le code : le joueur actuel de l'appareil lui est fusionné. */
function merge_player(array $game, $code): array
{
    if (!is_string($code)) {
        throw new UserError(t('err.code'));
    }
    $code = strtoupper(preg_replace('/[^0-9A-Za-z]/', '', $code));
    if (strlen($code) !== 8) {
        throw new UserError(t('err.code_longueur'));
    }
    $code = substr($code, 0, 4) . '-' . substr($code, 4);
    return db_transaction(function () use ($game, $code) {
        lock_game($game);
        $players = game_players($game);
        $target = null;
        foreach ($players as $id => $p) {
            if (hash_equals(player_code($p['secret']), $code)) {
                $target = resolve_player($players, $id);
                break;
            }
        }
        if ($target === null) {
            throw new UserError(t('err.code_inconnu'), 404);
        }
        $me = current_player($game, $players);
        if ($me !== null && $me !== $target) {
            db_exec('UPDATE players SET merged_into = ?, color = NULL, pseudo = NULL WHERE id = ?', 'ii', [$target, $me]);
            db_exec('UPDATE players SET merged_into = ? WHERE merged_into = ?', 'ii', [$target, $me]);
        }
        set_player_cookie($game, $players[$target]['secret']);
        return ['ok' => true, 'joueur' => $target];
    });
}

/* -------------------------------------------------------------------------
 * État d'une partie
 * ---------------------------------------------------------------------- */

/** Événements après $after, joueurs, réglages et informations sur le joueur de l'appareil. */
function game_state(array $game, int $after): array
{
    $players = game_players($game);
    $me = current_player($game, $players);
    $rows = db_all('SELECT id, kind, nom_id, player_id, created_at FROM events WHERE game_id = ? AND id > ?
                    ORDER BY id LIMIT ' . EVENTS_PAGE, 'ii', [(int) $game['id'], $after]);
    $events = [];
    foreach ($rows as $r) {
        $events[] = [(int) $r['id'], (int) $r['kind'], (int) $r['nom_id'],
            $r['player_id'] === null ? null : (int) $r['player_id'], to_unix($r['created_at'])];
    }
    $list = [];
    foreach ($players as $id => $p) {
        $list[] = [
            'id' => $id,
            'c' => $p['color'] === null ? null : (int) $p['color'],
            'p' => $p['pseudo'],
            'm' => $p['merged_into'] === null ? null : (int) $p['merged_into'],
        ];
    }
    $lim = limite_partie($game);
    $state = [
        'titre' => $game['title'],
        'version' => version_page(),
        'mode' => $lim[3] ? 'reserve' : 'heure',
        'limite' => $lim[0],
        'nuit' => $lim[1],
        'heures_creuses' => $lim[3] ? limite_creuses() : [0, 0, 'Europe/Paris'],
        'plafond' => $lim[2],
        'debut' => game_first_hour($game),
        'ouverture' => partie_ouverture($game),   // unix, ou null : ouverte
        'joueurs' => $list,
        'evenements' => $events,
        'suite' => count($events) === EVENTS_PAGE,
        'maintenant' => time(),
        'heure' => to_unix(hour_start()),
        'moi' => null,
    ];
    if ($me !== null) {
        $state['moi'] = [
            'id' => $me,
            'code' => player_code($players[$me]['secret']),
            'reserve' => name_credit($game, $players, $me),
        ];
    }
    return $state;
}

/* -------------------------------------------------------------------------
 * Référentiel et score (aperçu des liens, administration)
 * ---------------------------------------------------------------------- */

/**
 * Référentiel d'une variante, fourni par le jeu (jeu_referentiel() dans son serveur.php) :
 *   ids        : identifiants des noms du jeu => true ;
 *   compteurs  : compteurs du score, dans l'ordre de la page ; chacun a une clé (textes apercu.<cle>.1 et .n) et
 *                - « groupes » : listes d'identifiants (lignes, départements…) : compte les groupes complets ;
 *                - ou « poids » : identifiant => valeur (lieux d'un nom, sommets de 4 000 m…) : additionne les
 *                  valeurs des noms trouvés, sur le total de toutes ;
 *                - ou rien : compte les noms trouvés.
 *              Le premier compteur sert aussi au classement de l'administration.
 */
function referentiel(string $variante): array
{
    static $refs = [];
    if (!isset($refs[$variante])) {
        $refs[$variante] = jeu_referentiel($variante);
    }
    return $refs[$variante];
}

/** Données JSON du jeu (data/<fichier>), lues une fois. */
function lire_donnees(string $fichier): array
{
    static $cache = [];
    if (!isset($cache[$fichier])) {
        $d = json_decode((string) file_get_contents(jeu_fichier('data/' . $fichier)), true);
        $cache[$fichier] = is_array($d) ? $d : [];
    }
    return $cache[$fichier];
}

/** Listes d'identifiants des groupes d'une liste du référentiel (champ g), groupes vides écartés. */
function groupes_de(array $liste): array
{
    $out = [];
    foreach ($liste as $x) {
        if (!empty($x['g'])) {
            $out[] = array_map('intval', $x['g']);
        }
    }
    return $out;
}

/** Nombre de groupes dont tous les noms sont trouvés. */
function groupes_complets(array $groupes, array $actifs): int
{
    $n = 0;
    foreach ($groupes as $g) {
        $ok = count($g) > 0;
        foreach ($g as $id) {
            if (!isset($actifs[$id])) {
                $ok = false;
                break;
            }
        }
        $n += $ok ? 1 : 0;
    }
    return $n;
}

/** Valeur d'un compteur pour l'ensemble de noms $actifs : [valeur, total]. */
function compteur_valeur(array $c, array $actifs, array $ids): array
{
    if (isset($c['groupes'])) {
        return [groupes_complets($c['groupes'], $actifs), count($c['groupes'])];
    }
    if (isset($c['poids'])) {
        $v = 0;
        foreach ($actifs as $id => $_) {
            $v += $c['poids'][$id] ?? 0;
        }
        return [$v, (int) ($c['total'] ?? array_sum($c['poids']))];
    }
    return [count($actifs), count($ids)];
}

/** Noms trouvés de la partie (identifiants du référentiel de sa variante) => true. */
function game_actifs(array $game, ?array $names = null): array
{
    $ref = referentiel(game_variante($game));
    $actifs = [];
    foreach ($names ?? game_names($game) as $id => $n) {
        if ((int) $n['kind'] === KIND_ADD && isset($ref['ids'][$id])) {
            $actifs[$id] = true;
        }
    }
    return $actifs;
}

/** Score d'une partie, compté comme dans la page : liste de [clé, valeur, total]. */
function game_score(array $game): array
{
    $ref = referentiel(game_variante($game));
    $actifs = game_actifs($game);
    $out = [];
    foreach ($ref['compteurs'] as $c) {
        list($v, $total) = compteur_valeur($c, $actifs, $ref['ids']);
        $out[] = [$c['cle'], $v, $total];
    }
    return $out;
}

/** Phrase du score : « 12 gares sur 2 416 · 3 départements complets sur 92 · 1 ligne complète sur 159 ». */
function score_texte(array $score, string $variante = ''): string
{
    $morceaux = [];
    foreach ($score as $s) {
        if ($s[2] === 0) {
            continue;
        }
        $morceaux[] = tr($s[1] > 1 ? 'apercu.' . $s[0] . '.n' : 'apercu.' . $s[0] . '.1', $variante,
            ['n' => format_nombre($s[1]), 'total' => format_nombre($s[2])]);
    }
    return implode(' · ', $morceaux);
}

/* -------------------------------------------------------------------------
 * Administration
 * ---------------------------------------------------------------------- */

/** Refus d'une action de la page d'administration ; $raison : clé du message affiché (vues/admin-jeu.php). */
class AdminError extends RuntimeException
{
    /** @var string */
    public $raison;

    public function __construct(string $raison)
    {
        parent::__construct($raison);
        $this->raison = $raison;
    }
}

/**
 * Change la limite d'une partie (page d'administration) : gain par heure, et avec réserve gain de nuit et réserve
 * maximale (sans réserve : les deux valent le gain) ; la réserve de chaque joueur est recalculée depuis la création
 * de la partie avec les nouveaux réglages, dès le prochain rafraîchissement.
 */
function admin_set_limit(string $token, $rawLimit, bool $reserve, $rawNight, $rawCap): void
{
    $game = find_game($token);
    if ($game === null) {
        throw new UserError(t('err.partie'), 404);
    }
    list($limit, $night, $cap) = limite_lire(is_string($rawLimit) ? $rawLimit : '', $reserve,
        is_string($rawNight) ? $rawNight : null, is_string($rawCap) ? $rawCap : null);
    colonnes_games();
    db_exec('UPDATE games SET limit_per_hour = ?, limit_night = ?, limit_cap = ? WHERE id = ?', 'iiii',
        [$limit, $night, $cap, (int) $game['id']]);
}

/**
 * Fusionne le joueur $source dans $cible (page d'administration), comme « Autre appareil » : les noms trouvés par la
 * source comptent pour la cible, son code et ses appareils mènent à la cible, son pseudo et sa couleur sont libérés.
 * Les joueurs déjà fusionnés dans la source suivent. Pas d'annulation depuis la page.
 */
function admin_merge_players(string $token, $source, $cible, bool $confirme): void
{
    $game = find_game($token);
    if ($game === null) {
        throw new UserError(t('err.partie'), 404);
    }
    if (!$confirme) {
        throw new AdminError('confirmer');
    }
    $source = is_string($source) && preg_match('/^[0-9]{1,10}$/', $source) ? (int) $source : 0;
    $cible = is_string($cible) && preg_match('/^[0-9]{1,10}$/', $cible) ? (int) $cible : 0;
    db_transaction(function () use ($game, $source, $cible) {
        lock_game($game);
        $players = game_players($game);
        if (!isset($players[$source], $players[$cible])
                || $players[$source]['merged_into'] !== null || $players[$cible]['merged_into'] !== null) {
            throw new AdminError('joueur');
        }
        if ($source === $cible) {
            throw new AdminError('meme');
        }
        db_exec('UPDATE players SET merged_into = ?, color = NULL, pseudo = NULL WHERE id = ?', 'ii', [$cible, $source]);
        db_exec('UPDATE players SET merged_into = ? WHERE merged_into = ?', 'ii', [$cible, $source]);
    });
}

/** Toutes les parties, de la plus récente à la plus ancienne, avec leur score et leurs joueurs. */
function admin_games(): array
{
    $out = [];
    foreach (db_all('SELECT * FROM games ORDER BY id DESC') as $g) {
        $variante = game_variante($g);
        $ref = referentiel($variante);
        $premier = $ref['compteurs'][0] ?? [];
        $names = game_names($g);
        $players = game_players($g);
        $created = [];
        foreach (db_all('SELECT id, created_at FROM players WHERE game_id = ?', 'i', [(int) $g['id']]) as $r) {
            $created[(int) $r['id']] = $r['created_at'];
        }
        $parJoueur = [];
        foreach ($names as $id => $n) {
            if ((int) $n['kind'] !== KIND_ADD || !isset($ref['ids'][$id]) || $n['player_id'] === null) {
                continue;
            }
            $j = resolve_player($players, (int) $n['player_id']);
            $parJoueur[$j] = ($parJoueur[$j] ?? 0) + (isset($premier['poids']) ? ($premier['poids'][$id] ?? 0) : 1);
        }
        $liste = [];
        $rang = 0;
        foreach ($players as $id => $p) {
            $rang++;  // même numéro « Joueur N » que dans la page
            $liste[] = [
                'id' => $id,
                'nom' => $p['pseudo'] !== null && $p['pseudo'] !== '' ? $p['pseudo'] : 'Joueur ' . $rang,
                'pseudo' => $p['pseudo'] !== null && $p['pseudo'] !== '',
                'fusionne' => $p['merged_into'] === null ? null : resolve_player($players, $id),
                'score' => $parJoueur[$id] ?? 0,
                'cree' => $created[$id] ?? '',
                'code' => player_code($p['secret']),
            ];
        }
        $noms = array_column($liste, 'nom', 'id');
        foreach ($liste as &$j) {
            $j['fusionne_nom'] = $j['fusionne'] !== null ? ($noms[$j['fusionne']] ?? '#' . $j['fusionne']) : null;
        }
        unset($j);
        $out[] = ['jeton' => $g['token'], 'titre' => $g['title'], 'cree' => $g['created_at'], 'variante' => $variante,
            'limite' => limite_partie($g)[0], 'nuit' => limite_partie($g)[1], 'plafond' => limite_partie($g)[2],
            'reserve' => limite_partie($g)[3], 'liens' => partie_liens($g), 'game' => $g,
            'limite_defaut' => ($g['limit_per_hour'] ?? null) === null && ($g['limit_cap'] ?? null) === null
                && ($g['limit_night'] ?? null) === null,
            'score' => score_texte(game_score($g), $variante), 'noms' => count(game_actifs($g, $names)),
            'joueurs' => $liste];
    }
    return $out;
}
