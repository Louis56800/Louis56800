<?php
// Session de l'espace de gestion (cookie HttpOnly, SameSite=Strict, limité au dossier de l'outil).

declare(strict_types=1);

const IDLE_TIMEOUT = 4 * 3600;      // déconnexion après 4 h d'inactivité
const ABSOLUTE_TIMEOUT = 24 * 3600; // et au plus tard après 24 h

function is_https(): bool {
    return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https'
        || (int)($_SERVER['SERVER_PORT'] ?? 0) === 443;
}
function start_session(): void {
    $path = rtrim(dirname($_SERVER['SCRIPT_NAME'] ?? '/'), '/') . '/';
    session_name('crx_sess');
    session_set_cookie_params(['lifetime' => 0, 'path' => $path, 'secure' => is_https(), 'httponly' => true, 'samesite' => 'Strict']);
    session_start();
    $t = time();
    if (!empty($_SESSION['auth'])) {
        if ($t - ($_SESSION['last'] ?? 0) > IDLE_TIMEOUT || $t - ($_SESSION['since'] ?? 0) > ABSOLUTE_TIMEOUT) {
            $_SESSION = [];
        } else {
            $_SESSION['last'] = $t;
        }
    }
}
