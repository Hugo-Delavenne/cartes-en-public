<?php
/**
 * Cartes en commun : point d'entrée unique (voir .htaccess).
 *
 *   GET  /                   accueil : choix de la carte (jeu, et réseau pour Stations), réglages, création
 *   POST /                   {carte, <jeu>-limite…, ouvrir_plus_tard, ouverture…}  crée une partie et redirige vers /JETON
 *   GET  /JETON              page de la partie (n'importe quel jeu : le jeton est unique sur tout le site)
 *   GET  /JETON/etat         état de la partie (JSON), interrogé toutes les 2 s
 *   POST /JETON/<action>     écritures en JSON (ajouter, retirer, joueur, titre, code…), propres au moteur du jeu
 *   GET  /admin/CLE          administration : les jeux, leurs parties ; /admin/CLE/<jeu> : parties d'un jeu
 *   GET|POST /JETON/orga/SECRET   page d'organisateur de la partie : titre, limite, liens (voir noyau.php, Partage)
 *   GET  /s/SPECTATEUR    vue spectateur de la partie ; /s/SPECTATEUR/etat : son état (JSON)
 *
 * Anciens domaines des jeux (ancien_domaine dans jeu.php) : voir ANCIENS_DOMAINES dans config.php. Une page de partie
 * ouverte sur SITE_URL sans joueur sur l'appareil va chercher une fois son joueur sur l'ancien domaine (cookies de ce
 * domaine) : voir portail_aller_ancien() dans noyau/portail.php.
 *
 * Contrat d'un jeu (fonctions définies par noyau/moteur.php, ou par le serveur.php d'un jeu à moteur propre) :
 *   module_creer(string $jeton, string $variante, array $post): void   crée la partie (réglages lus dans $post)
 *   module_partie(string $jeton): ?array                               partie, ou null
 *   module_page(array $partie): void                                   page de la partie
 *   module_api(array $partie, string $action): void                    /JETON/<action> (réponse JSON)
 *   module_code(array $partie): ?string                                code « Autre appareil » du joueur de l'appareil
 *   module_admin(string $url): void                                    administration du jeu (GET et POST)
 *   module_titre(array $partie, string $titre): void                   change le titre (page d'organisateur)
 *   module_page_spectateur(array $partie): void                        vue spectateur
 *   module_etat_spectateur(array $partie): void                        état pour la vue spectateur (réponse JSON)
 * Partie à ouverture programmée (opens_at, voir noyau.php) : tant qu'elle est fermée, la page est normale (carte,
 * pseudo, couleur, titre), mais /JETON/ajouter et /JETON/retirer sont refusés (403) ; le champ de saisie le dit.
 * Toutes les pages de partie envoient la version (version_page()) avec leur état : une page plus ancienne se recharge.
 */

define('CARTES', true);
require __DIR__ . '/config.php';
require __DIR__ . '/noyau/noyau.php';
require __DIR__ . '/noyau/portail.php';

send_security_headers();

$path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);
$path = is_string($path) ? $path : '/';
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$isApi = (bool) preg_match('#^/([A-Za-z0-9_-]{8}/[a-z]+|s/[A-Za-z0-9]{10}/etat)$#', $path);

try {
    // ancien domaine d'un jeu (ServerAlias) : son accueil mène à celui du site ; ses pages de partie aussi, en
    // emmenant le joueur (ANCIENS_DOMAINES = 'rediriger')
    $ancien = portail_ancien_domaine(hote());
    if ($ancien !== null) {
        if ($path === '/') {
            header('Location: ' . SITE_URL . '/?jeu=' . rawurlencode($ancien), true, 301);
            exit;
        }
        if (strpos($path, '/admin/') === 0) {
            page_introuvable();
            exit;
        }
        // page de partie : vers SITE_URL en emmenant le joueur (ANCIENS_DOMAINES = 'rediriger'), ou retour d'une
        // recherche de joueur lancée depuis SITE_URL (?retour=…, voir portail_aller_ancien())
        if ($method === 'GET' && preg_match('#^/([A-Za-z0-9_-]{8})/?$#', $path, $m)
                && (ANCIENS_DOMAINES === 'rediriger' || isset($_GET['retour']))) {
            $cible = SITE_URL . '/' . $m[1];
            $jeu = portail_jeu($m[1]);
            if ($jeu !== null) {
                jeu_activer($jeu);
                $cible = portail_retour_ancien($m[1], module_partie($m[1]), hote());
            }
            header('Cache-Control: no-store');
            header('Location: ' . $cible, true, 302);
            exit;
        }
    }

    if ($path === '/') {
        if ($method === 'POST') {
            creer_partie();
            exit;
        }
        $choix = is_string($_GET['jeu'] ?? null) ? $_GET['jeu'] : '';
        render('accueil', ['erreur' => null, 'choix' => $choix]);
        exit;
    }

    // administration : /admin/CLE et /admin/CLE/<jeu> ; sans la bonne clé, comme une adresse inconnue
    if (preg_match('#^/admin/([A-Za-z0-9_-]{1,64})(?:/([a-z0-9]{1,20}))?/?$#', $path, $m)) {
        if (($method !== 'GET' && $method !== 'POST') || !admin_key_ok($m[1])) {
            page_introuvable();
            exit;
        }
        header('Cache-Control: no-store');
        $racineAdmin = '/admin/' . $m[1];
        if (!isset($m[2]) || $m[2] === '') {
            render('admin', ['racineAdmin' => $racineAdmin, 'comptes' => portail_comptes(), 'portail' => portail_db() !== null]);
            exit;
        }
        if (!isset(jeux()[$m[2]])) {
            page_introuvable();
            exit;
        }
        jeu_activer($m[2]);
        module_admin($racineAdmin . '/' . $m[2]);
        exit;
    }

    // vue spectateur : /s/SPECTATEUR, et son état /s/SPECTATEUR/etat (?jeu=… : jeu à chercher d'abord)
    if (preg_match('#^/s/([A-Za-z0-9]{10})(/etat)?/?$#', $path, $m)) {
        if ($method !== 'GET' && $method !== 'HEAD') {
            throw new UserError(t('err.methode'), 405);
        }
        $game = portail_spectateur($m[1], is_string($_GET['jeu'] ?? null) ? $_GET['jeu'] : '');
        if ($game === null) {
            if (!empty($m[2])) {
                json_response(['erreur' => t('err.partie'), 'error' => t('err.partie')], 404);
            } else {
                page_introuvable();
            }
            exit;
        }
        header('Cache-Control: no-store');
        header('X-Robots-Tag: noindex');
        if (!empty($m[2])) {
            module_etat_spectateur($game);
        } else {
            module_page_spectateur($game);
        }
        exit;
    }

    // page d'organisateur : /JETON/orga/SECRET ; sans le bon secret, comme une adresse inconnue
    if (preg_match('#^/([A-Za-z0-9_-]{8})/orga/([A-Za-z0-9_-]{22})/?$#', $path, $m)) {
        $jeu = portail_jeu($m[1]);
        $partie = null;
        if ($jeu !== null) {
            jeu_activer($jeu);
            $partie = module_partie($m[1]);
        }
        if ($partie === null || ($method !== 'GET' && $method !== 'POST')
                || !is_string($partie['orga'] ?? null) || !hash_equals($partie['orga'], $m[2])) {
            page_introuvable();
            exit;
        }
        header('Cache-Control: no-store');
        header('X-Robots-Tag: noindex');
        partie_orga_cookie($m[1], $m[2]);
        $erreur = null;
        if ($method === 'POST') {
            try {
                header('Location: ' . partie_orga_action($partie, $_POST), true, 303);
                exit;
            } catch (UserError $e) {
                http_response_code($e->status);
                $erreur = $e->getMessage();
                $partie = module_partie($m[1]);
            }
        }
        render('orga', ['game' => $partie, 'erreur' => $erreur, 'saisi' => $method === 'POST' ? $_POST : null]);
        exit;
    }

    if (!preg_match('#^/([A-Za-z0-9_-]{8})(?:/([a-z]+))?/?$#', $path, $m)) {
        page_introuvable();
        exit;
    }
    $action = $m[2] ?? '';
    $jeu = portail_jeu($m[1]);
    $partie = null;
    if ($jeu !== null) {
        jeu_activer($jeu);
        $partie = module_partie($m[1]);
    }
    if ($partie === null) {
        if ($action !== '') {
            json_response(['erreur' => t('err.partie'), 'error' => t('err.partie')], 404);
        } else {
            page_introuvable();
        }
        exit;
    }
    $ouverture = partie_ouverture($partie);
    if ($action === '') {
        if ($method !== 'GET' && $method !== 'HEAD') {
            throw new UserError(t('err.methode'), 405);
        }
        // joueur de cet appareil resté sur l'ancien domaine du jeu : on va le chercher (une fois par partie)
        $ancien = portail_aller_ancien($m[1], $partie);
        if ($ancien !== null) {
            header('Cache-Control: no-store');
            header('Location: ' . $ancien, true, 302);
            exit;
        }
        module_page($partie);
        exit;
    }
    if ($ouverture !== null && ($action === 'ajouter' || $action === 'retirer')) {
        throw new UserError(t('err.pas_ouverte'), 403);
    }
    module_api($partie, $action);
} catch (UserError $e) {
    if ($isApi) {
        json_response([cfg('api_erreur', 'erreur') => $e->getMessage()] + $e->extra, $e->status);
    } else {
        http_response_code($e->status);
        render('introuvable', ['message' => $e->getMessage()]);
    }
} catch (Throwable $e) {
    error_log('[cartes-en-commun] ' . get_class($e) . ': ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
    if ($isApi) {
        json_response([cfg('api_erreur', 'erreur') => t('err.serveur')], 500);
    } else {
        http_response_code(500);
        render('introuvable', ['message' => t('err.serveur'), 'titre' => t('err.titre')]);
    }
}

/**
 * Création d'une partie depuis l'accueil : carte choisie (« jeu » ou « jeu.variante »), réglages du jeu
 * (champs <jeu>-limite…), jeton unique sur tout le site, puis redirection vers la partie.
 */
function creer_partie(): void
{
    $carte = is_string($_POST['carte'] ?? null) ? $_POST['carte'] : '';
    $cartes = portail_cartes(true);
    try {
        if (!isset($cartes[$carte])) {
            throw new UserError(t('err.carte'));
        }
        jeu_activer($cartes[$carte]['jeu']);
        $ouverture = ouverture_formulaire($_POST, true);   // vérifiée avant de créer la partie
        if ($ouverture !== null) {
            colonnes_games();
        }
        $jeton = portail_nouveau_jeton();
        module_creer($jeton, $cartes[$carte]['variante'], $_POST);
        portail_enregistrer($jeton, $cartes[$carte]['jeu']);
        portail_ancien_marquer($jeton);   // partie neuve : personne n'y joue sur un ancien domaine
        // le créateur reçoit le lien d'organisateur : cookie, et bandeau dans la page (?orga=1)
        $partie = module_partie($jeton);
        if ($partie !== null) {
            if ($ouverture !== null) {
                partie_ouverture_regler($partie, $ouverture);
            }
            partie_orga_cookie($jeton, partie_liens($partie)['orga']);
        }
        header('Location: /' . $jeton . '?orga=1', true, 303);
    } catch (UserError $e) {
        http_response_code($e->status);
        render('accueil', ['erreur' => $e->getMessage(), 'prochaine' => $e->extra['prochaine'] ?? null,
            'choix' => $carte, 'saisi' => $_POST]);
    }
}
