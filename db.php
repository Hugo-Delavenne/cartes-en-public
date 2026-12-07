<?php
/*
 * Connexion aux bases MySQL du site : db('communes_en_commun'), db('cartes_en_commun')… renvoient une connexion
 * mysqli ouverte sur la base demandée (noyau/noyau.php, base()). Le .htaccess interdit l'accès à ce fichier.
 * Remplir les identifiants ci-dessous, et ne pas les pousser sur un dépôt public
 * (git update-index --skip-worktree db.php).
 */
if (!defined('CARTES')) {
    http_response_code(403);
    exit;
}

const DB_HOTE = 'localhost';
const DB_UTILISATEUR = 'cartes';
const DB_MOT_DE_PASSE = '';

function db(string $nom): mysqli
{
    return new mysqli(DB_HOTE, DB_UTILISATEUR, DB_MOT_DE_PASSE, $nom);
}
