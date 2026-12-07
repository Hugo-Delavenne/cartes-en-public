<?php
/**
 * Cartes en commun : portail. Un jeton de partie (8 caractères) est unique sur tout le site : /JETON ouvre la
 * partie, quel que soit son jeu. La table parties de la base du portail (BASE_PORTAIL) dit à quel jeu appartient
 * chaque jeton. Une partie créée avant le portail (sur l'ancien site d'un jeu) y est ajoutée à sa première visite,
 * après une recherche dans la base de chaque jeu. Sans base du portail, cette recherche est faite à chaque fois.
 */

if (!defined('CARTES')) {
    http_response_code(403);
    exit;
}

/** Connexion à la base du portail, ou null si elle n'existe pas (le site marche sans, plus lentement). */
function portail_db(): ?mysqli
{
    static $db = false;
    if ($db === false) {
        try {
            $db = base(BASE_PORTAIL);
            db_all_sur($db, 'SELECT jeton FROM parties LIMIT 1');
        } catch (Throwable $e) {
            error_log('[cartes-en-commun] base du portail indisponible : ' . $e->getMessage());
            $db = null;
        }
    }
    return $db;
}

/** Jeux dont la base contient ce jeton (normalement un seul). */
function portail_chercher_bases(string $jeton): array
{
    $trouve = [];
    foreach (jeux() as $id => $j) {
        try {
            if (db_all_sur(base($j['base']), 'SELECT id FROM games WHERE token = ?', 's', [$jeton])) {
                $trouve[] = $id;
            }
        } catch (Throwable $e) {
            error_log('[cartes-en-commun] base de ' . $id . ' : ' . $e->getMessage());
        }
    }
    return $trouve;
}

/** Jeu d'une partie, ou null si le jeton ne correspond à aucune partie. */
function portail_jeu(string $jeton): ?string
{
    if (!preg_match(TOKEN_REGEX, $jeton)) {
        return null;
    }
    $db = portail_db();
    if ($db !== null) {
        $r = db_all_sur($db, 'SELECT jeu FROM parties WHERE jeton = ?', 's', [$jeton]);
        if ($r) {
            return isset(jeux()[$r[0]['jeu']]) ? $r[0]['jeu'] : null;
        }
    }
    $trouve = portail_chercher_bases($jeton);
    if (!$trouve) {
        return null;
    }
    if (count($trouve) > 1) {
        error_log('[cartes-en-commun] jeton ' . $jeton . ' dans plusieurs jeux : ' . implode(', ', $trouve));
    }
    if ($db !== null) {
        portail_enregistrer($jeton, $trouve[0]);
    }
    return $trouve[0];
}

/** Enregistre une partie dans la table du portail (sans effet si elle y est déjà). */
function portail_enregistrer(string $jeton, string $jeu): void
{
    $db = portail_db();
    if ($db === null) {
        return;
    }
    try {
        db_exec_sur($db, 'INSERT INTO parties (jeton, jeu, created_at) VALUES (?, ?, ?)', 'sss', [$jeton, $jeu, now_utc()]);
    } catch (mysqli_sql_exception $e) {
        if (!is_duplicate_key($e)) {
            throw $e;
        }
    }
}

/** Nouveau jeton : 8 caractères [A-Za-z0-9_-] (random_bytes(6)), absent du portail et de la base de chaque jeu. */
function portail_nouveau_jeton(): string
{
    for ($i = 0; $i < 8; $i++) {
        $jeton = rtrim(strtr(base64_encode(random_bytes(6)), '+/', '-_'), '=');
        $db = portail_db();
        if ($db !== null && db_all_sur($db, 'SELECT jeton FROM parties WHERE jeton = ?', 's', [$jeton])) {
            continue;
        }
        if (!portail_chercher_bases($jeton)) {
            return $jeton;
        }
    }
    throw new RuntimeException('Could not generate a unique token');
}

/**
 * Cartes proposées à l'accueil : une par jeu, ou une par variante (Stations : Paris, Marseille).
 * Valeur du choix : « jeu » ou « jeu.variante ». Un jeu caché n'y est que s'il est choisi ($choix : ?jeu=… ou la
 * carte envoyée), ou avec $toutes (création d'une partie).
 * @return array<string, array{jeu: string, variante: string}>
 */
function portail_cartes(bool $toutes = false, string $choix = ''): array
{
    $cartes = [];
    $demande = explode('.', $choix)[0];
    foreach (jeux() as $id => $j) {
        // jeu caché (réglage cache de jeu.php) : absent de l'accueil, sauf avec ?jeu=<jeu> ; création et parties normales
        if (!$toutes && !empty($j['cache']) && $demande !== $id) {
            continue;
        }
        foreach (array_keys($j['variantes'] ?? ['' => []]) as $v) {
            $cartes[$v === '' ? $id : $id . '.' . $v] = ['jeu' => $id, 'variante' => (string) $v];
        }
    }
    return $cartes;
}

/** Jeu dont l'ancien domaine est $hote, ou null. */
function portail_ancien_domaine(string $hote): ?string
{
    if ($hote === '') {
        return null;
    }
    foreach (jeux() as $id => $j) {
        foreach ((array) ($j['ancien_domaine'] ?? []) as $d) {
            if (strtolower($d) === $hote) {
                return $id;
            }
        }
    }
    return null;
}

/** Nombre de parties de chaque jeu (administration). */
function portail_comptes(): array
{
    $n = [];
    foreach (jeux() as $id => $j) {
        try {
            $r = db_all_sur(base($j['base']), 'SELECT COUNT(*) AS n FROM games');
            $n[$id] = (int) $r[0]['n'];
        } catch (Throwable $e) {
            $n[$id] = null;
        }
    }
    return $n;
}

/* -------------------------------------------------------------------------
 * Joueurs restés sur un ancien domaine
 *
 * Les cookies de joueur d'un ancien domaine (ancien.example.org…) ne sont lus que par lui. Une page de partie ouverte
 * sur SITE_URL sans joueur sur cet appareil passe donc une fois par les anciens domaines du jeu (redirections) : un
 * ancien domaine qui reconnaît son cookie renvoie vers SITE_URL/JETON?code=… (la page reprend ce joueur, comme un
 * lien personnel), sinon vers le domaine suivant, puis vers SITE_URL/JETON?ancien=0. Une seule fois par partie et
 * par navigateur (cookie cartes_ancien, chemin /JETON) ; jamais pour une partie créée sur ce navigateur.
 * ---------------------------------------------------------------------- */

const COOKIE_ANCIEN = 'cartes_ancien';

/** Retient que ce navigateur n'a plus à chercher de joueur sur les anciens domaines pour cette partie. */
function portail_ancien_marquer(string $jeton): void
{
    setcookie(COOKIE_ANCIEN, '1', [
        'expires' => time() + 400 * 86400,
        'path' => '/' . $jeton,
        'secure' => est_https(),
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
}

/** Adresse d'une partie sur l'ancien domaine $domaine (même protocole que la requête). */
function portail_ancien_url(string $domaine, string $jeton, int $rang): string
{
    return (est_https() ? 'https' : 'http') . '://' . $domaine . '/' . $jeton . '?retour=' . $rang;
}

/**
 * Sur SITE_URL : adresse de l'ancien domaine où chercher le joueur de cet appareil, ou null (déjà fait, joueur connu,
 * code dans l'adresse, pas d'ancien domaine). Le jeu de la partie est actif.
 */
function portail_aller_ancien(string $jeton, array $partie): ?string
{
    $domaines = array_values((array) cfg('ancien_domaine', []));
    if (!$domaines || (ANCIENS_DOMAINES !== 'rediriger' && ANCIENS_DOMAINES !== 'servir')
            || isset($_GET['code']) || isset($_GET['ancien']) || isset($_COOKIE[COOKIE_ANCIEN])
            || hote() !== strtolower((string) parse_url(SITE_URL, PHP_URL_HOST))) {
        return null;
    }
    if (module_code($partie) !== null) {
        return null;
    }
    portail_ancien_marquer($jeton);
    return portail_ancien_url($domaines[0], $jeton, 0);
}

/**
 * Sur l'ancien domaine $hote du jeu actif : où renvoyer une page de partie. Joueur reconnu (cookie de ce domaine) :
 * SITE_URL/JETON?code=… ; sinon le domaine suivant de la liste quand on vient de SITE_URL (?retour=rang), puis
 * SITE_URL/JETON?ancien=0 (plus de recherche).
 */
function portail_retour_ancien(string $jeton, ?array $partie, string $hote): string
{
    $code = $partie !== null ? module_code($partie) : null;
    if ($code !== null) {
        return SITE_URL . '/' . $jeton . '?code=' . rawurlencode($code);
    }
    $domaines = array_map('strtolower', array_values((array) cfg('ancien_domaine', [])));
    $rang = array_search($hote, $domaines, true);
    if (isset($_GET['retour']) && $rang !== false && isset($domaines[$rang + 1])) {
        return portail_ancien_url($domaines[$rang + 1], $jeton, $rang + 1);
    }
    return SITE_URL . '/' . $jeton . '?ancien=0';
}

/* -------------------------------------------------------------------------
 * Lien spectateur : /s/SPECTATEUR (voir « Partage d'une partie » dans noyau.php)
 * ---------------------------------------------------------------------- */

/**
 * Partie qui a ce jeton de spectateur (ligne de games), son jeu devenu le jeu actif ; null sinon. $indice : jeu à
 * essayer d'abord (?jeu=… des requêtes de la page, pour ne pas chercher dans toutes les bases à chaque fois).
 */
function portail_spectateur(string $jeton, string $indice = ''): ?array
{
    if (!preg_match(SPECTATEUR_REGEX, $jeton)) {
        return null;
    }
    $ordre = array_keys(jeux());
    if (in_array($indice, $ordre, true)) {
        $ordre = array_merge([$indice], array_diff($ordre, [$indice]));
    }
    foreach ($ordre as $id) {
        try {
            $r = db_all_sur(base(jeux()[$id]['base']), 'SELECT * FROM games WHERE spectateur = ?', 's', [$jeton]);
        } catch (Throwable $e) {
            continue;   // base d'avant les liens de partage (pas de colonne spectateur) : aucun lien à trouver
        }
        if ($r) {
            jeu_activer($id);   // un seul jeu par requête : activé une fois la partie trouvée
            return $r[0];
        }
    }
    return null;
}
