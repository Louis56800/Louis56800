<?php
// Gabarit commun du site : en-tête, pied de page, texte mis en forme, images, pictogrammes.

declare(strict_types=1);

const SITE_PHOTOS = SITE_DIR . '/assets/img/photos';
/** Photos livrées avec le site : cadrage et couleur d'affiche choisis à la main (sinon photo centrée, couleur calculée). */
const SITE_PHOTO_LOOK = ['atelier-corset-brode' => ['', '#5b2a3a'], 'atelier-tabard-medieval' => ['50% 40%', '#6d4a14'], 'graal-nef' => ['60% 60%', '#8a4f12'], 'feu-lugano' => ['50% 40%', '#7a2030']];

function e(?string $s): string { return htmlspecialchars((string)$s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8'); }

function site_origin(): string {
    $u = trim((string)(SITE_CFG['url'] ?? ''));
    if ($u !== '') return rtrim($u, '/');
    $https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https';
    $host = preg_replace('/[^A-Za-z0-9.:-]/', '', $_SERVER['HTTP_HOST'] ?? 'creanyx.fr');
    return ($https ? 'https' : 'http') . '://' . $host;
}
function site_url(string $path): string { return site_origin() . $path; }
function site_redirect(string $to, int $code = 301): never { header('Location: ' . $to, true, $code); exit; }
function asset(string $p): string {
    $f = SITE_DIR . '/assets/' . $p;
    return '/assets/' . $p . (is_file($f) ? '?v=' . substr(md5((string)filemtime($f)), 0, 8) : '');
}

/** Variables {{…}} des textes de page. */
function site_vars(string $s): string {
    if (!str_contains($s, '{{')) return $s;
    static $v = null;
    if ($v === null) {
        $S = site_settings(); $c = site_contact();
        $prix = is_numeric($S['costumesPrixDes']) ? 'dès ' . number_format((float)$S['costumesPrixDes'], 0, ',', ' ') . ' €' : '[[à compléter : prix]]';
        $v = ['{{telephone}}' => $c['telephone'] ?: '[[à compléter : téléphone]]', '{{email}}' => $c['email'], '{{commission}}' => (string)$S['commissionProduction'],
            '{{nbSpectacles}}' => (string)count(site_shows()), '{{nbCostumes}}' => (string)$S['costumesNbReferences'], '{{costumesPrix}}' => $prix, '{{delai}}' => $S['delaiReponse'], '{{depot}}' => $S['depotNom'],
            '{{tva}}' => site_company()['mentionTVA'], '{{cachetTechnicien}}' => number_format(site_tech_cachet(), 0, ',', ' ') . ' €', '{{mediation}}' => $S['mediateur'] ? 'Le client consommateur peut recourir gratuitement au médiateur de la consommation : ' . $S['mediateur'] . '.' : 'Nos prestations et nos locations sont réservées aux professionnels, aux collectivités et aux associations : nous ne contractons pas avec des consommateurs.', '{{mediateur}}' => $S['mediateur'] ?: '[[à compléter : médiateur de la consommation, voir Site > Réglages]]'];
    }
    return strtr($s, $v);
}

/** Texte enrichi minimal : paragraphes, ### intertitres, listes « - », **gras**, *italique*, [lien](adresse), [[à compléter]]. */
function md(string $s, bool $inline = false): string {
    $s = site_vars(str_replace("\r", '', trim($s)));
    $fmt = function (string $t): string {
        $t = e($t);
        $t = preg_replace('/\[\[(.+?)\]\]/u', '<mark class="todo" title="À compléter par CREANYX">$1</mark>', $t);
        $t = preg_replace('/\*\*(.+?)\*\*/u', '<strong>$1</strong>', $t);
        $t = preg_replace('/(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?![\w*])/u', '<em>$1</em>', $t);
        return preg_replace_callback('/\[([^\]]+)\]\(((?:https?:\/\/|\/|#|mailto:|tel:)[^\s)]*)\)/u', function ($m) {
            $ext = str_starts_with($m[2], 'http') && !str_contains($m[2], 'creanyx.fr');
            return '<a href="' . $m[2] . '"' . ($ext ? ' rel="noopener" target="_blank"' : '') . '>' . $m[1] . '</a>';
        }, $t);
    };
    if ($inline) return nl2br($fmt($s), false);
    $html = '';
    foreach (preg_split('/\n\s*\n/', $s) as $para) {
        $lines = explode("\n", trim($para));
        if ($lines === [''] ) continue;
        $buf = []; $list = [];
        $flush = function () use (&$buf, &$list, &$html, $fmt) {
            if ($buf) { $html .= '<p>' . implode('<br>', array_map($fmt, $buf)) . '</p>'; $buf = []; }
            if ($list) { $html .= '<ul class="list">' . implode('', array_map(fn($l) => '<li>' . $fmt($l) . '</li>', $list)) . '</ul>'; $list = []; }
        };
        foreach ($lines as $l) {
            if (preg_match('/^(#{2,4})\s+(.+)$/u', $l, $m)) { $flush(); $t = 'h' . strlen($m[1]); $html .= "<$t>" . $fmt($m[2]) . "</$t>"; }
            elseif (preg_match('/^[-•▸]\s+(.+)$/u', $l, $m)) { if ($buf) { $tmp = $list; $list = []; $flush(); $list = $tmp; } $list[] = $m[1]; }
            else { if ($list) $flush(); $buf[] = $l; }
        }
        $flush();
    }
    return $html;
}
function plain(string $s): string { return html_entity_decode(trim(preg_replace('/\s+/', ' ', strip_tags(md($s)))), ENT_QUOTES | ENT_HTML5, 'UTF-8'); }

/** Typographie française du HTML affiché : apostrophes courbes, espaces insécables, codes et composés courts jamais coupés. Ne touche ni aux balises, ni aux scripts, ni aux champs. */
function typo_fr(string $html): string {
    $avant = '';
    return preg_replace_callback('~<(script|style|textarea|svg)\b.*?</\1>|<[^>]*>|[^<]+~is', function (array $m) use (&$avant): string {
        $t = $m[0]; $bloc = preg_match('/^<(h[1-4]|p|li|d[dt]|small|figcaption|span)\b/', $avant); $avant = $t;
        if ($t[0] === '<') return $t;
        $t = preg_replace("/(?<=\pL)(?:'|&#0?39;)/u", '’', $t);
        $t = preg_replace('/ ([?!:;»€%])/u', "\u{A0}$1", $t);
        $t = preg_replace('/« ?/u', "«\u{A0}", $t);
        // « rendez-vous », « F4-T2 », numéro de licence : seulement au début d'un bloc de texte, un <span> couperait en deux un bouton ou une question
        if ($bloc) $t = preg_replace_callback('/[\pL\pN’]+(?:-[\pL\pN’]+)+/u', fn($c) => mb_strlen($c[0]) < 15 || preg_match('/\d/', $c[0]) ? "<span class=\"nb\">$c[0]</span>" : $c[0], $t);
        return preg_replace('/(?<=[\d×]) (?=[\d×]|(?:h|heures?|jours?|min|km|m|cm|janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre)\b)/u', "\u{A0}", $t);
    }, $html) ?? $html;
}

/** Image d'un bloc : adresse directe, « offer:<fiche> » (1re image de la fiche) ou « offer:auto ». */
function img_src(string $ref): ?string {
    $ref = trim($ref);
    if ($ref === '') return null;
    if (str_starts_with($ref, 'offer:')) {
        $slug = substr($ref, 6);
        $list = $slug === 'auto' ? array_merge(array_filter(site_shows(), fn($o) => !empty($o['extra']['aLaUne'])), site_shows()) : array_filter([site_offer_by_slug($slug)]);
        foreach ($list as $o) { $imgs = site_offer_images($o); if ($imgs) return $imgs[0]; }
        return null;
    }
    return preg_match('~^(/media/[a-f0-9]{16}\.jpg|/assets/[\w./-]+|https://[^\s"]+)$~', $ref) ? $ref : null;
}
/** Fichier local d'une image du site, ou null (image encore hébergée ailleurs). */
function img_file(string $src): ?string {
    return preg_match('~^/media/([a-f0-9]{16}\.jpg)$~', $src, $m) ? site_media_dir() . "/$m[1]" : (str_starts_with($src, '/assets/') ? SITE_DIR . $src : null);
}
/** Image d'un bloc avec le cadrage et la couleur d'affiche de la fiche qui la porte : [adresse, cadrage, couleur]. */
function img_info(string $ref): ?array {
    $src = img_src($ref);
    if (!$src) return null;
    foreach (site_offers(true) as $o) if (in_array($src, $imgs = site_offer_images($o), true)) return [$src, site_img_pos($o, $src), $src === $imgs[0] || !img_file($src) ? site_offer_color($o) : site_photo_color(img_file($src))];
    [$pos, $c] = SITE_PHOTO_LOOK[basename($src, '.jpg')] ?? ['', ''];
    return [$src, $pos, $c ?: site_photo_color((string)img_file($src))];
}
/** Dimensions d'une image du site, null si elle est hébergée ailleurs. */
function img_size(string $src): ?array { $f = img_file($src); return ($f && is_file($f) ? @getimagesize($f) : null) ?: null; }
function img_tag(?string $src, string $alt, string $class = '', bool $lazy = true, string $sizes = '', string $pos = ''): string {
    if (!$src) return '';
    $dim = ''; $set = [];
    if ($i = img_size($src)) {
        $dim = ' width="' . $i[0] . '" height="' . $i[1] . '"'; $base = substr($src, 0, -4);
        // versions WebP, un quart plus légères : faites à la demande pour les médias (site_media_small), livrées avec le site pour ses propres photos
        if (str_starts_with($src, '/media/')) foreach ([360, 480, 800, 1600] as $w) { $set[] = "$base-$w.webp " . min($w, $i[0]) . 'w'; if ($i[0] <= $w) break; }
        else foreach (['-t', '-s', '-m', ''] as $v) if ($s = img_size("$base$v.webp")) $set[] = "$base$v.webp $s[0]w";
        // écran de téléphone très fin (3 points par pixel) : une photo de 2 points par pixel suffit à l'œil et pèse deux à quatre fois moins
        $sizes = preg_replace_callback('~(\d+)(vw|px)$~', fn($m) => '(min-resolution: 2.5dppx) ' . round($m[1] * .66) . "$m[2], $m[0]", $sizes ?: '(min-width: 900px) 420px, 67vw');
    }
    $img = '<img src="' . e($src) . '" alt="' . e($alt) . '"' . $dim . ($class ? ' class="' . $class . '"' : '') . ($pos ? ' style="object-position:' . e($pos) . '"' : '') . ($lazy ? ' loading="lazy" decoding="async"' : ' fetchpriority="high"') . '>';
    return $set ? '<picture><source type="image/webp" srcset="' . e(implode(', ', $set)) . '" sizes="' . e($sizes) . '">' . $img . '</picture>' : $img;
}

/** Pictogrammes : traits de 2, couleur du texte (réglés dans la feuille de style). */
function icon(string $n, int $size = 24): string {
    $p = ['droite' => '<path d="M8 4l8 8-8 8"/>', 'gauche' => '<path d="M16 4l-8 8 8 8"/>', 'bas' => '<path d="M4 8l8 8 8-8"/>',
        'menu' => '<path d="M3 7h18M3 13h18M3 19h12"/>', 'fermer' => '<path d="M5 5l14 14M19 5L5 19"/>',
        'coeur' => '<path d="M12 20s-8-5-8-11a4.5 4.5 0 0 1 8-3 4.5 4.5 0 0 1 8 3c0 6-8 11-8 11z"/>',
        'tel' => '<path d="M5 3h4l2 5-3 2a13 13 0 0 0 6 6l2-3 5 2v4a2 2 0 0 1-2 2A17 17 0 0 1 3 5a2 2 0 0 1 2-2z"/>',
        'mail' => '<path d="M3 5h18v14H3z"/><path d="M3 7l9 7 9-7"/>', 'play' => '<path d="M7 4l13 8-13 8z"/>',
        'etoile' => '<path d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6-5.4-3-5.4 3 1.2-6-4.5-4.2 6.1-.7z"/>',
        'instagram' => '<rect x="3.5" y="3.5" width="17" height="17" rx="5"/><circle cx="12" cy="12" r="4"/><path d="M17.2 6.8v.01"/>',
        'facebook' => '<path d="M14 21v-7.5h2.6l.4-3H14V8.7c0-.9.3-1.5 1.6-1.5H17V4.5a19 19 0 0 0-2.4-.1C12.2 4.4 11 5.8 11 8.3v2.2H8.4v3H11V21"/>',
        'youtube' => '<rect x="2.5" y="5.5" width="19" height="13" rx="3.5"/><path d="M10 9v6l5-3z"/>',
        'pinterest' => '<circle cx="12" cy="12" r="8.5"/><path d="M10.6 20.3l1.9-8.3M9.4 14.6c-1.3-.6-1.9-1.8-1.9-3.2 0-2.6 2.1-4.5 4.8-4.5 2.6 0 4.3 1.7 4.3 4 0 2.6-1.4 4.6-3.4 4.6-1 0-1.7-.6-1.5-1.6"/>',
        'linkedin' => '<rect x="3.5" y="3.5" width="17" height="17" rx="2.5"/><path d="M8 10.5V17M8 7.3v.2M12 17v-6.5M12 13.5c0-2 1.2-3 2.6-3 1.5 0 2.4 1 2.4 3V17"/>'][$n];
    return '<svg class="ico" width="' . $size . '" height="' . $size . '" viewBox="0 0 24 24" aria-hidden="true">' . $p . '</svg>';
}

/** Visuels générés (IA ou graphisme) signalés comme tels ; photos réelles par défaut pour les images importées. */
function offer_is_illustration(array $o): bool { return ($o['extra']['visuel'] ?? '') === 'illustration'; }

/** Photo d'une prestation, bien cadrée ; sans photo, l'emblème sur la couleur de l'affiche. Un visuel généré est signalé. */
function offer_photo(array $o, bool $lazy = true, string $sizes = ''): string {
    $src = site_offer_images($o)[0] ?? null;
    if (!$src) return '<div class="ph sans-photo"><img src="/assets/img/embleme-or.png" alt="" width="240" height="121" loading="lazy"></div>';
    return '<div class="ph">' . img_tag($src, '', '', $lazy, $sizes, site_img_pos($o, $src)) . (offer_is_illustration($o) ? '<span class="legende">Visuel d\'illustration</span>' : '') . '</div>';
}

// ------------------------------------------------------------------ gabarit de page

function nav_items(): array {
    return [
        ['/spectacles/', 'Spectacles', [['/spectacle-de-rue/', 'Déambulations'], ['/spectacles/?theme=scene', 'Spectacles de scène'], ['/spectacles/?theme=jeunesse', 'Jeune public']]],
        ['/#fetes', 'Fêtes et Noël', [['/fetes-ete-14-juillet/', 'Fêtes d\'été et 14 juillet'], ['/spectacle-marche-de-noel/', 'Noël'], ['/animation-medievale/', 'Fêtes médiévales'], ['/animation-fete-de-village/', 'Fêtes de village'], ['/arbre-de-noel-entreprise/', 'Arbres de Noël d\'entreprise'], ['/creation-evenements/', 'Événements sur mesure'], ['/collectivites/', 'Pour les collectivités']]],
        ['/feux-artifice/', 'Feux d\'artifice', [['/prix-feu-artifice/', 'Prix d\'un feu'], ['/feux-hiver-voeux-du-maire/', 'Feux d\'hiver et vœux'], ['/feu-artifice-interdit/', 'Si le feu est interdit']]],
        ['/costumes/', 'Costumes', [['/costumes/location/', 'Location'], ['/costumes/creation/', 'Création sur mesure']]],
        ['/location-materiel/', 'Matériel', []],
        ['/production-artistes/', 'Artistes et compagnies', [['/licence-entrepreneur-spectacles/', 'Test de la licence'], ['/modele-contrat-cession-spectacle/', 'Modèle de contrat'], ['/jouer-sans-creer-de-structure/', 'Jouer sans structure']]],
    ];
}

/** Bouton doré de l'en-tête, selon le métier de la page ; aucun sur le devis, où il effacerait la saisie en cours. */
function header_cta(string $path, string $body): ?array {
    if (preg_match('~^/spectacles/([a-z0-9-]+)/$~', $path, $m)) return ['Créer mon devis', '/devis/?s=' . $m[1]];
    $cta = match ($path) {
        '/devis/' => null,
        '/feux-artifice/' => ['Demander une étude', '#demande'],
        '/costumes/' => ['Réserver', '/costumes/location/#demande'],
        '/costumes/location/', '/location-materiel/' => ['Réserver', '#demande'],
        '/costumes/creation/' => ['Demander une création', '#demande'],
        '/production-artistes/' => ['Calculer ma part', '#ma-part'],
        '/feux-hiver-voeux-du-maire/' => ['Créer mon devis', '/devis/?theme=noel'],
        default => ['Créer mon devis', '/devis/'],
    };
    // bloc visé retiré dans l'éditeur de pages : retour au bouton général
    return $cta && $cta[1][0] === '#' && !str_contains($body, 'id="' . substr($cta[1], 1) . '"') ? ['Créer mon devis', '/devis/'] : $cta;
}

/** Photo montrée quand on partage la page : [adresse, largeur, hauteur]. Au-delà de 600 Ko, WhatsApp l'ignore : version réduite. */
function share_image(?string $src): array {
    $src = $src ?: img_src('offer:auto') ?: '/assets/img/logo-noir.png';
    if (str_starts_with($src, 'https://')) return [$src, 0, 0];
    $f = (string)img_file($src);
    if (str_starts_with($src, '/media/') && @filesize($f) > 600_000 && ($s = site_media_small(basename($src)))) [$src, $f] = [substr($src, 0, -4) . '-800.jpg', $s];
    [$w, $h] = is_file($f) ? (@getimagesize($f) ?: [0, 0]) : [0, 0];
    return [site_url($src), $w, $h];
}

function render_page(array $page, array $opt = []): void {
    $body = '';
    foreach ($page['blocks'] as $i => $b) if (empty($b['hidden'])) $body .= render_block($b, $i, $page);
    $title = site_vars($page['title']);
    if (!str_contains($body, '<h1')) $body = tete('<h1>' . e($title) . '</h1>') . $body; // une page sans titre principal (pages légales) en reçoit un
    // La page prend la couleur de l'affiche qui l'ouvre.
    $une = str_starts_with($body, '<section class="hero') ? img_info((string)($page['blocks'][0]['image'] ?? '')) : null;
    $docTitle = ($page['slug'] === 'accueil' ? 'CREANYX – ' . $title : $title . ' | CREANYX');
    // Photo de partage : la première photo affichée sur la page.
    $og = preg_match('~<img src="(/media/[a-f0-9]{16}\.jpg|/assets/img/photos/[\w-]+\.jpg)"~', $body, $m) ? $m[1] : null;
    layout($docTitle, site_vars($page['description'] ?? ''), $body, [
        'scene' => $une[2] ?? '', 'colle' => !in_array($page['slug'], ['accueil', 'contact', 'devis', 'ma-selection', '404'], true) && in_array('hero', array_column($page['blocks'], 'type'), true), 'path' => $page['slug'] === 'accueil' ? '/' : '/' . $page['slug'] . '/', 'og' => $og,
        'noindex' => !empty($opt['noindex']) || !empty($opt['draft']), 'draft' => !empty($opt['draft']),
        'jsonld' => array_merge($page['slug'] === 'accueil' ? [jsonld_org()] : [], ($d = site_article_date($page['blocks'])) !== '' ? [['@context' => 'https://schema.org', '@type' => 'Article', 'headline' => $title, 'datePublished' => $d, 'dateModified' => max($d, substr((string)$page['updated_at'], 0, 10)), 'author' => ['@type' => 'Organization', 'name' => 'CREANYX', 'url' => site_url('/')]] + ($og ? ['image' => site_url($og)] : [])] : [], jsonld_faq($page['blocks'])),
    ]);
}

function jsonld_org(): array {
    $c = site_company(); $k = site_contact(); $S = site_settings();
    return array_filter(['@context' => 'https://schema.org', '@type' => 'Organization', 'name' => 'CREANYX', 'legalName' => trim($c['forme'] . ' ' . $c['raisonSociale']),
        'url' => site_url('/'), 'logo' => site_url('/assets/img/logo-noir.png'), 'email' => $k['email'], 'telephone' => $k['telephone'] ?: null,
        'address' => ['@type' => 'PostalAddress', 'streetAddress' => $c['adresse'], 'postalCode' => $c['cp'], 'addressLocality' => $c['ville'], 'addressCountry' => 'FR'],
        'foundingDate' => '2021-08-03', 'areaServed' => 'FR', 'sameAs' => array_values(array_filter([$S['instagram'], $S['facebook'], $S['youtube'], $S['linkedin'], $S['pinterest'], $S['googleFiche']]))]);
}
function jsonld_faq(array $blocks): array {
    $q = [];
    foreach ($blocks as $b) if ($b['type'] === 'faq') foreach ($b['items'] as $it) if (!str_contains($it['a'], '[[')) $q[] = ['@type' => 'Question', 'name' => site_vars($it['q']), 'acceptedAnswer' => ['@type' => 'Answer', 'text' => plain($it['a'])]];
    return $q ? [['@context' => 'https://schema.org', '@type' => 'FAQPage', 'mainEntity' => $q]] : [];
}

function layout(string $title, string $desc, string $body, array $o = []): void {
    $S = site_settings(); $c = site_contact(); $co = site_company();
    $path = $o['path'] ?? '/';
    // Google coupe la description vers 160 caractères : on coupe nous-mêmes, sur un mot.
    if (mb_strlen($desc) > 158) $desc = rtrim(preg_replace('/\s+\S*$/u', '', mb_substr($desc, 0, 157)), ' ,;:–-') . '…';
    header('Content-Type: text/html; charset=utf-8');
    header('Cache-Control: ' . (!empty($o['draft']) ? 'private, no-store' : 'public, max-age=300'));
    $noindex = !empty($o['noindex']) || site_noindex();
    $cta = header_cta($path, $body); [$ogSrc, $ogW, $ogH] = share_image($o['og'] ?? null);
    $tel = $c['telephone'] ? 'tel:' . preg_replace('/[^\d+]/', '', $c['telephone']) : '';
    $navHtml = '';
    foreach (nav_items() as $n => [$href, $label, $sub]) {
        $active = $path === $href || str_starts_with($path, $href) || in_array($path, array_column($sub, 0), true);
        $navHtml .= '<li' . ($sub ? ' class="has-sub"' : '') . '><a href="' . $href . '"' . ($active ? ' aria-current="page"' : '') . '>' . e($label) . '</a>';
        if ($sub) $navHtml .= '<button class="ico-btn sub-btn" type="button" aria-expanded="false" aria-controls="sous-' . $n . '" aria-label="' . e($label) . ' : voir les pages">' . icon('bas', 21) . '</button><ul class="sub" id="sous-' . $n . '">'
            . implode('', array_map(fn($s) => '<li><a href="' . $s[0] . '"' . ($path === $s[0] ? ' aria-current="page"' : '') . '>' . e($s[1]) . '</a></li>', $sub)) . '</ul>';
        $navHtml .= '</li>';
    }
    $social = '';
    foreach (['instagram', 'facebook', 'youtube', 'linkedin', 'pinterest'] as $k)
        if ($S[$k]) $social .= '<a class="ico-btn" href="' . e($S[$k]) . '" rel="noopener" target="_blank" aria-label="' . ucfirst($k) . '">' . icon($k) . '</a>';
    $scene = $o['scene'] ?? ''; $fiche = $o['fiche'] ?? null; $colle = $cta && !empty($o['colle']);
    $coeur = $fiche ? sel_btn($fiche) : ($path === '/spectacles/' ? '<a class="ico-btn" href="/ma-selection/" aria-label="Ma sélection">' . icon('coeur') . '<span class="sel-count" data-sel-count hidden>0</span></a>' : '');
    ob_start('typo_fr');
    ?><!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<?php if ($S['pinterestVerif']): ?><meta name="p:domain_verify" content="<?= e($S['pinterestVerif']) ?>">
<?php endif; ?>
<title><?= e($title) ?></title>
<?php if ($desc): ?><meta name="description" content="<?= e($desc) ?>">
<?php endif; ?>
<?php if ($noindex): ?><meta name="robots" content="noindex, nofollow">
<?php else: ?><link rel="canonical" href="<?= e(site_url($path)) ?>">
<?php endif; ?>
<meta property="og:type" content="website"><meta property="og:site_name" content="CREANYX"><meta property="og:locale" content="fr_FR">
<meta property="og:title" content="<?= e($title) ?>"><meta property="og:description" content="<?= e($desc) ?>">
<meta property="og:url" content="<?= e(site_url($path)) ?>"><meta property="og:image" content="<?= e($ogSrc) ?>">
<?php if ($ogW): ?><meta property="og:image:width" content="<?= $ogW ?>"><meta property="og:image:height" content="<?= $ogH ?>">
<?php endif; ?><meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="<?= $scene ?: '#fcfbf8' ?>">
<link rel="icon" type="image/png" href="/assets/img/icon-192.png"><link rel="apple-touch-icon" href="/assets/img/apple-touch-icon.png">
<link rel="preload" href="/assets/fonts/affiche.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/assets/fonts/schibsted-grotesk-fr.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="<?= asset('css/site.css') ?>">
<script src="<?= asset('js/js-flag.js') ?>"></script>
<script src="<?= asset('js/site.js') ?>" defer></script>
<?php foreach ($o['jsonld'] ?? [] as $j): ?><script type="application/ld+json"><?= json_encode($j, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_HEX_TAG) ?></script>
<?php endforeach; ?>
</head>
<body<?= $colle ? ' class="avec-colle"' : ($path === '/devis/' ? ' class="etapes"' : '') ?><?= $scene ? ' style="--scene:' . e($scene) . '"' : '' ?>>
<a class="skip" href="#contenu">Aller au contenu</a>
<?php if (!empty($o['draft'])): ?><div class="draft-bar">Aperçu d'un brouillon : cette page n'est pas encore publiée.</div><?php endif; ?>
<?php if ($path !== '/devis/'): ?><div class="rappel" data-nosnippet>Votre devis n'est pas fini. <a class="lien" href="/devis/">Reprendre</a><button class="ico-btn" type="button" data-oublier aria-label="Oublier ce devis"><?= icon('fermer', 21) ?></button></div><?php endif; ?>

<header class="site-header<?= $scene ? ' sur' : '' ?><?= $fiche ? ' sur-photo' : '' ?>" id="haut">
  <div class="header-in">
    <?php if ($fiche): ?><a class="ico-btn retour" href="/spectacles/" aria-label="Retour au catalogue"><?= icon('gauche') ?></a><?php endif; ?>

    <a class="brand" href="/" aria-label="CREANYX, accueil"><img src="/assets/img/lock-<?= $scene ? 'blanc' : 'noir' ?>.png" alt="" width="480" height="96"></a>
    <nav class="main-nav" id="menu" aria-label="Menu principal"><ul><?= $navHtml ?></ul>
      <div class="nav-extra"><?php if ($cta): ?><a class="btn btn-gold" href="<?= e($cta[1]) ?>"><?= e($cta[0]) ?></a><?php endif; ?><a href="/ma-selection/">Ma sélection</a><a href="/a-propos/">À propos</a><a href="/contact/">Contact</a><?php if ($tel): ?><a href="<?= e($tel) ?>"><?= icon('tel', 21) ?> <?= e($c['telephone']) ?></a><?php endif; ?></div>
    </nav>
    <div class="header-actions">
      <?php if ($cta): ?><a class="btn btn-gold" href="<?= e($cta[1]) ?>"><?= e($cta[0]) ?></a><?php endif; ?>

      <a class="ico-btn sel-link" href="/ma-selection/" aria-label="Ma sélection" hidden><?= icon('coeur') ?><span class="sel-count" data-sel-count>0</span></a>
      <?= $fiche ? $coeur : '' ?>

      <?php if ($tel): ?><a class="ico-btn tel-link" href="<?= e($tel) ?>" aria-label="Appeler le <?= e($c['telephone']) ?>"><?= icon('tel') ?></a><?php endif; ?>

      <button class="ico-btn burger" type="button" aria-controls="menu" aria-expanded="false" aria-label="Ouvrir le menu"><?= icon('menu') . icon('fermer') ?></button>
    </div>
  </div>
</header>
<main id="contenu">
<?= $body ?>
</main>
<footer class="site-footer"><div class="wrap">
  <div class="f-brand">
    <img src="/assets/img/logo-or.png" alt="CREANYX" width="150" height="98" loading="lazy">
    <p><?= e($co['forme'] . ' ' . $co['raisonSociale']) ?>, production et diffusion de spectacles vivants, partout en France. Siège à <?= e($co['ville']) ?> (<?= e(substr($co['cp'], 0, 2)) ?>).</p>
    <p class="small">Licences d'entrepreneur de spectacles : L2&nbsp;<?= e($co['licence2']) ?>, L3&nbsp;<?= e($co['licence3']) ?></p>
  </div>
  <div class="pile">
    <ul>
      <?php if ($tel): ?><li><a href="<?= e($tel) ?>"><?= icon('tel', 21) ?> <?= e($c['telephone']) ?></a></li><?php endif; ?>

      <li><a href="mailto:<?= e($c['email']) ?>"><?= icon('mail', 21) ?> <?= e($c['email']) ?></a></li>
      <?php if ($S['googleAvis']): ?><li><a href="<?= e($S['googleAvis']) ?>" rel="noopener" target="_blank"><?= icon('etoile', 21) ?> Laisser un avis Google</a></li><?php endif; ?>

      <?php if ($social): ?><li class="social"><?= $social ?></li><?php endif; ?>

    </ul>
    <ul class="f-liens"><li><a href="/zones-intervention/">Départements</a></li><li><a href="/references/">Références</a></li><li><a href="/guides/">Nos guides</a></li><?php if (site_articles()): ?><li><a href="/actualites/">Actualités</a></li><?php endif; ?><li><a href="/a-propos/">À propos</a></li><li><a href="/contact/">Contact</a></li><li><a href="/ma-selection/">Ma sélection</a></li></ul>
  </div>
  <div class="f-bas">
    <a href="/mentions-legales/">Mentions légales</a><a href="/confidentialite/">Confidentialité</a><a href="/cgv/">CGV</a><a href="/conditions-location/">Conditions de location</a><a href="/plan-du-site/">Plan du site</a>
<?php $credits = []; foreach (SITE_PHOTO_CREDITS as $k => [$who, $url, $lic]) if (str_contains($body, "/photos/$k")) $credits[] = '<a href="' . e($url) . '" rel="noopener">' . e($who) . '</a> (' . $lic . ', Wikimedia Commons)';
?>    <p>© <?= date('Y') ?> CREANYX. Ce site ne dépose aucun cookie.<?php if ($credits): ?> Photos d'illustration : <?= implode(', ', $credits) ?>.<?php endif; ?></p>

  </div>
</div></footer>
<?php if ($colle): ?><nav class="colle" data-colle aria-label="Action rapide"><a class="btn btn-gold" href="<?= $fiche ? '#prix' : e($cta[1]) ?>"><?= $fiche ? 'Estimer le prix' : e($cta[0]) ?></a><?= $coeur ?></nav>
<?php endif; ?>
<div class="toast" role="status" aria-live="polite" hidden></div>
</body>
</html>
<?php
    ob_end_flush();
}
