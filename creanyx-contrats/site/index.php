<?php
// Site public creanyx.fr. Toutes les adresses arrivent ici (voir .htaccess) ; le contenu vient de l'outil Creanyx
// (dossier contrat/) : pages en blocs, prestations, réglages, demandes.

declare(strict_types=1);
ini_set('display_errors', '0');

// Serveur de test PHP intégré : fichiers statiques servis directement.
if (PHP_SAPI === 'cli-server') {
    $f = __DIR__ . parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
    if (is_file($f) && !str_ends_with($f, '.php')) return false;
    if (preg_match('~^/contrat/~', $_SERVER['REQUEST_URI'])) return false;
}

// Dossier de l'outil : config.php facultatif (préproduction), sinon contrat/ à côté ou au-dessus.
$cfg = is_file(__DIR__ . '/config.php') ? (array)require __DIR__ . '/config.php' : [];
$lib = $cfg['lib'] ?? null;
foreach ([$lib, __DIR__ . '/contrat/lib', dirname(__DIR__) . '/contrat/lib'] as $c) if ($c && is_file("$c/site.php")) { $lib = $c; break; }
if (!$lib || !is_file("$lib/site.php")) { http_response_code(503); exit('Site en maintenance.'); }
define('SITE_DIR', __DIR__);
define('SITE_CFG', $cfg);

require "$lib/db.php";
require "$lib/mailer.php";
require "$lib/site.php";
require __DIR__ . '/inc/render.php';
require __DIR__ . '/inc/blocks.php';
require __DIR__ . '/inc/views.php';
require __DIR__ . '/inc/api.php';

const SITE_REDIRECTS = [
    'accueil' => '/', 'pyrotechnie' => '/feux-artifice/', 'accueil/costumes' => '/costumes/',
    'accueil/costumes/location-costumes' => '/costumes/location/', 'accueil/costumes/creation-costumes' => '/costumes/creation/',
    'creanyx-production' => '/spectacles/', 'creanyx-production/spectacles' => '/spectacles/', 'creanyx-production/evenements' => '/creation-evenements/',
    'anjou-lexperience' => '/spectacles/ankou-lexperience/', 'spectacles/anjou-lexperience' => '/spectacles/ankou-lexperience/', 'spectacles/anjou-lexperience/fiche' => '/spectacles/ankou-lexperience/fiche/',
    'cgu' => '/cgv/', 'privacy-policy' => '/confidentialite/', 'modifications-en-cours' => '/',
    'console-t-mix-8-entree-2-sorties' => '/location-materiel/#console-t-mix-8-entree-2-sorties', 'enceinte-colonne-elokance-line-pro-2' => '/location-materiel/#enceinte-colonne-elokance-line-pro-2',
    'location-son' => '/location-materiel/', 'lapocalypse-selon-st-patrick' => '/spectacles/',
    'creanyx-production/evenements/fete-biere-juin-2026' => '/creation-evenements/', 'creanyx-production/evenements/fete-biere-juin-2026/exposants' => '/creation-evenements/',
    'sitemap_index.xml' => '/sitemap.xml', 'wp-sitemap.xml' => '/sitemap.xml', 'page-sitemap.xml' => '/sitemap.xml', 'post-sitemap.xml' => '/sitemap.xml',
];

function site_send_headers(): void {
    header('X-Content-Type-Options: nosniff');
    header('Referrer-Policy: strict-origin-when-cross-origin');
    header('X-Frame-Options: SAMEORIGIN');
    header('Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()');
    header("Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://creanyx.fr https://i.ytimg.com; font-src 'self'; connect-src 'self'; frame-src https://www.youtube-nocookie.com https://player.vimeo.com; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'");
    if (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') header('Strict-Transport-Security: max-age=31536000');
    if (site_noindex()) header('X-Robots-Tag: noindex, nofollow');
}
function site_noindex(): bool {
    return !empty(SITE_CFG['noindex']) || !empty(site_settings()['noindex']) || str_starts_with(strtolower($_SERVER['HTTP_HOST'] ?? ''), 'preprod.');
}

function site_404(): never {
    global $lib; require_once "$lib/site-content.php"; // site_btn(), même sur les routes servies avant le chargement des pages
    http_response_code(404);
    render_page(['slug' => '404', 'title' => 'Page introuvable', 'description' => '', 'blocks' => [
        ['type' => 'hero', 'title' => 'Cette page n\'existe pas (ou plus)', 'text' => 'Le site a fait peau neuve : la page que vous cherchez a peut-être changé d\'adresse.', 'image' => '', 'buttons' => [site_btn('Voir les spectacles', '/spectacles/'), site_btn('Retour à l\'accueil', '/', true)]],
    ]], ['noindex' => true]);
    exit;
}

try {
    $path = rawurldecode(parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/');
    if (str_contains($path, "\0") || str_contains($path, '..')) site_404();
    $route = trim($path, '/');

    // API du site (formulaires, devis, communes)
    if (str_starts_with($route, 'api/')) { site_api(substr($route, 4)); exit; }

    site_send_headers();

    // Médias rapatriés ou envoyés depuis l'outil
    if (preg_match('~^media/([a-f0-9]{16})(?:\.jpg|-(160|360|480|800|1600)\.(jpg|webp))$~', $route, $m)) {
        $f = site_media_dir() . '/' . $m[1] . '.jpg';
        if (isset($m[2]) && is_file($f)) $f = site_media_small($m[1] . '.jpg', (int)$m[2], $m[3]) ?? $f;
        if (!is_file($f)) site_404();
        $etag = '"' . substr(sha1($f . filemtime($f)), 0, 16) . '"';
        header('Cache-Control: public, max-age=31536000, immutable');
        header('ETag: ' . $etag);
        if (($_SERVER['HTTP_IF_NONE_MATCH'] ?? '') === $etag) { http_response_code(304); exit; }
        header('Content-Type: image/' . (str_ends_with($f, '.webp') ? 'webp' : 'jpeg'));
        header('Content-Length: ' . filesize($f));
        readfile($f); exit;
    }
    if (preg_match('~^visuel/([a-z0-9-]+)\.svg$~', $route, $m)) {
        // ancienne affiche dessinée : la photo de la fiche la remplace
        $o = site_offer_by_slug($m[1]); if (!$o) site_404();
        site_redirect(site_offer_images($o)[0] ?? '/spectacles/' . $m[1] . '/');
    }
    if ($route === 'robots.txt') {
        header('Content-Type: text/plain; charset=utf-8');
        echo site_noindex() ? "User-agent: *\nDisallow: /\n" : "User-agent: *\nDisallow: /api/\nDisallow: /contrat/\nDisallow: /ma-selection/\nSitemap: " . site_url('/sitemap.xml') . "\n";
        exit;
    }
    if ($route === 'sitemap.xml') { view_sitemap(); exit; }
    if ($route === 'llms.txt') { require_once "$lib/site-content.php"; view_llms(); exit; }

    // Anciennes adresses du site WordPress : redirections permanentes.
    $r = strtolower($route);
    if (isset(SITE_REDIRECTS[$r])) site_redirect(SITE_REDIRECTS[$r]);
    if (($_GET['s'] ?? '') === 'anjou-lexperience') site_redirect('/devis/?s=ankou-lexperience'); // lien imprimé sur les fiches déjà envoyées
    if (preg_match('~^category/(?:[a-z0-9-]+/)*([a-z0-9-]+)$~', $r, $m)) site_redirect('/spectacles/?theme=' . $m[1]);
    if (preg_match('~^(wp-admin|wp-login\.php|xmlrpc\.php|wp-json|feed)~', $r)) site_404();

    // Adresse canonique : toujours avec la barre finale.
    if ($route !== '' && !str_ends_with($path, '/') && !str_contains($route, '.')) site_redirect('/' . $route . '/' . (($_SERVER['QUERY_STRING'] ?? '') !== '' ? '?' . $_SERVER['QUERY_STRING'] : ''));

    if ($route === 'spectacles/catalogue') { site_hit('/spectacles/catalogue/'); view_catalogue_sheet(); exit; }
    if (preg_match('~^spectacles/([a-z0-9-]+)(/fiche)?$~', $route, $m)) {
        $o = site_offer_by_slug($m[1]);
        if (!$o || !$o['visible'] || $o['kind'] === 'costumes' || $o['kind'] === 'pyrotechnie') site_redirect('/spectacles/');
        site_hit('/' . $route . '/');
        empty($m[2]) ? view_offer($o) : view_offer_sheet($o);
        exit;
    }
    if ($route === 'fiche-fournisseur') { site_hit('/fiche-fournisseur/'); view_supplier_sheet(); exit; }
    if ($route === 'actualites') { site_hit('/actualites/'); view_actualites(); exit; }
    if ($route === 'plan-du-site') { site_hit('/plan-du-site/'); view_plan(); exit; }

    $slug = $route === '' ? 'accueil' : $route;
    $draft = isset($_GET['apercu']) && site_preview_ok($slug, (string)$_GET['apercu']);
    $page = site_page($slug, $draft);
    if (!$page) {
        // Ancienne fiche spectacle à la racine (creanyx.fr/<spectacle>/)
        if (preg_match('~^[a-z0-9-]+$~', $route) && ($o = site_offer_by_slug($route))) site_redirect($o['visible'] ? '/spectacles/' . $o['slug'] . '/' : '/spectacles/');
        site_404();
    }
    if (!$draft) site_hit('/' . ($route === '' ? '' : $route . '/'));
    render_page($page, ['draft' => $draft]);
} catch (Throwable $e) {
    error_log('[site] ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
    if (!headers_sent()) http_response_code(500);
    echo '<!DOCTYPE html><meta charset="utf-8"><title>CREANYX</title><p style="font-family:sans-serif;padding:40px">Le site rencontre un problème momentané. Réessayez dans quelques instants ou écrivez à contact@creanyx.fr.</p>';
}
