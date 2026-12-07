<?php
/**
 * Cartes en commun : réglages du site. Chaque jeu a les siens dans jeux/<jeu>/jeu.php.
 */

if (!defined('CARTES')) {
    http_response_code(403);
    exit;
}

/* Adresse du site : redirections depuis les anciens domaines, aperçus des liens. */
const SITE_URL = 'https://example.org';   // à remplacer par l'adresse de son site

/* Base du portail (table parties : jeton → jeu), connue de db.php. Sans elle, le site cherche chaque jeton
   dans les bases des jeux (plus lent, mais tout marche). */
const BASE_PORTAIL = 'cartes_en_commun';

/* Jeux proposés, dans l'ordre de l'accueil : dossiers de jeux/. Retirer un jeu de cette liste le cache de l'accueil et
   rend ses parties introuvables. Un jeu peut aussi être caché de l'accueil seulement (cache dans son jeu.php). */
const JEUX = ['communes', 'stations', 'sncf', 'japon', 'groland', 'restaurants'];

/* Anciens domaines des jeux (ancien_domaine dans jeu.php), servis par ce même dossier (ServerAlias) :
   'rediriger' : une page de partie redirige vers SITE_URL/JETON, en emmenant le joueur (code « Autre appareil ») ;
                 les requêtes des pages déjà ouvertes (état, saisies) restent servies sur l'ancien domaine ;
   'servir'    : les parties restent jouables sur l'ancien domaine (cookies de ce domaine).
   Dans les deux cas, l'accueil d'un ancien domaine renvoie vers celui de SITE_URL. */
const ANCIENS_DOMAINES = 'rediriger';

/* Administration : SITE_URL/admin/CLE_ADMIN. Chaîne vide : désactivée. 16 caractères au moins, aléatoires
   (par exemple : php -r 'echo bin2hex(random_bytes(12));'), à garder pour soi. */
const CLE_ADMIN = '';

/* Version des fichiers de commun/ : à incrémenter après chaque modification (cache des navigateurs).
   Les fichiers d'un jeu ont leur propre version (version dans jeu.php). */
const VERSION_COMMUN = 46;
