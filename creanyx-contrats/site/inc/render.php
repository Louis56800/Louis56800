<?php
// Gabarit commun du site : en-tête, pied de page, texte mis en forme, images, pictogrammes, affiches illustrées.

declare(strict_types=1);

const SITE_PHOTOS = __DIR__ . '/../assets/img/photos';
/** Photos libres (Wikimedia Commons) : auteur, page de la photo, licence. Créditées en pied de page des pages qui les montrent. */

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
            '{{nbCostumes}}' => (string)$S['costumesNbReferences'], '{{costumesPrix}}' => $prix, '{{delai}}' => $S['delaiReponse'], '{{depot}}' => $S['depotNom'],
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
function plain(string $s): string { return trim(preg_replace('/\s+/', ' ', strip_tags(md($s)))); }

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
function img_tag(?string $src, string $alt, string $class = '', bool $lazy = true, string $sizes = '', string $pos = ''): string {
    if (!$src) return '';
    $dim = '';
    if (preg_match('~^/media/([a-f0-9]{16})\.jpg$~', $src, $m) && ($i = @getimagesize(site_media_dir() . "/$m[1].jpg"))) {
        $dim = ' width="' . $i[0] . '" height="' . $i[1] . '"';
        if ($i[0] > 960) $dim .= ' srcset="/media/' . $m[1] . '-800.jpg 800w, ' . e($src) . ' ' . $i[0] . 'w" sizes="' . e($sizes ?: '(max-width: 700px) 100vw, 420px') . '"';
    } elseif (preg_match('~^/assets/img/photos/([\w-]+)\.jpg$~', $src, $m) && ($i = @getimagesize(SITE_PHOTOS . "/$m[1].jpg"))) {
        // Photos libres livrées avec le site : version réduite « -s » à côté de l'originale.
        $dim = ' width="' . $i[0] . '" height="' . $i[1] . '"';
        if ($s = @getimagesize(SITE_PHOTOS . "/$m[1]-s.jpg")) $dim .= ' srcset="/assets/img/photos/' . $m[1] . '-s.jpg ' . $s[0] . 'w, ' . e($src) . ' ' . $i[0] . 'w" sizes="' . e($sizes ?: '(max-width: 700px) 100vw, 420px') . '"';
    }
    return '<img src="' . e($src) . '" alt="' . e($alt) . '"' . $dim . ($class ? ' class="' . $class . '"' : '') . ($pos ? ' style="object-position:' . e($pos) . '"' : '') . ($lazy ? ' loading="lazy" decoding="async"' : ' fetchpriority="high"') . '>';
}

/** Pictogrammes (traits simples, couleur du texte). */
function icon(string $n, int $size = 24): string {
    $p = [
        'licence' => '<path d="M7 3h10v18l-5-3-5 3z"/><path d="M9.5 8.5l1.8 1.8 3.4-3.6"/>',
        'contrat' => '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h5"/>',
        'paie' => '<circle cx="12" cy="12" r="8.5"/><path d="M15 9.2A3.5 3.5 0 0 0 9.5 10c0 2.8 5.3 1.6 5.3 4.3a3.4 3.4 0 0 1-5.6 1M12 5.8v1.6M12 16.6v1.6"/>',
        'mairie' => '<path d="M3 21h18M4 10h16M12 3l8 5H4zM6 10v8M10 10v8M14 10v8M18 10v8"/>',
        'calendrier' => '<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
        'securite' => '<path d="M12 3l7.5 3v5.5c0 4.4-3.1 8.2-7.5 9.5-4.4-1.3-7.5-5.1-7.5-9.5V6z"/><path d="M8.8 12l2.2 2.2 4.4-4.6"/>',
        'outil' => '<path d="M14.5 6.5a4 4 0 0 0-5.4 5.2L3.5 17.3l3.2 3.2 5.6-5.6a4 4 0 0 0 5.2-5.4l-2.6 2.6-2.4-.6-.6-2.4z"/>',
        'contact' => '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9.5h8M8 12.5h5"/>',
        'costume' => '<path d="M9 3l3 2.5L15 3l4 3-2 4-2-1v12H9V9l-2 1-2-4z"/>',
        'stock' => '<path d="M4 7l8-4 8 4-8 4z"/><path d="M4 12l8 4 8-4M4 17l8 4 8-4"/>',
        'feu' => '<path d="M12 2v4M12 18v4M2 12h4M18 12h4M4.9 4.9l2.8 2.8M16.3 16.3l2.8 2.8M4.9 19.1l2.8-2.8M16.3 7.7l2.8-2.8"/><circle cx="12" cy="12" r="2.2"/>',
        'musique' => '<path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
        'etoile' => '<path d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6-5.4-3-5.4 3 1.2-6-4.5-4.2 6.1-.7z"/>',
        'coeur' => '<path d="M12 20.5s-8-4.6-8-10.6A4.4 4.4 0 0 1 12 7.3a4.4 4.4 0 0 1 8 2.6c0 6-8 10.6-8 10.6z"/>',
        'menu' => '<path d="M4 7h16M4 12h16M4 17h16"/>', 'fermer' => '<path d="M6 6l12 12M18 6L6 18"/>',
        'fleche' => '<path d="M5 12h14M13 6l6 6-6 6"/>', 'check' => '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
        'horloge' => '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>', 'groupe' => '<circle cx="9" cy="8.5" r="3"/><path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><circle cx="17" cy="9.5" r="2.4"/><path d="M16 14.2c2.4 0 4 1.6 4.5 4.3"/>',
        'lieu' => '<path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
        'scene' => '<path d="M3 4h18v3c-2 0-3 1.5-3 3.5V20M3 4v3c2 0 3 1.5 3 3.5V20M8 20h8"/>',
        'public' => '<circle cx="12" cy="7.5" r="3"/><path d="M6 20c.5-4 3-6.5 6-6.5s5.5 2.5 6 6.5"/>',
        'pdf' => '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M12 11v6M9.5 14.5L12 17l2.5-2.5"/>',
        'tel' => '<path d="M5 4h3.5l1.8 4.4-2.2 1.4a11 11 0 0 0 6.1 6.1l1.4-2.2L20 15.5V19a1.5 1.5 0 0 1-1.6 1.5C10.6 20 4 13.4 3.5 5.6A1.5 1.5 0 0 1 5 4z"/>',
        'mail' => '<rect x="3" y="5.5" width="18" height="13" rx="2"/><path d="M3.5 7l8.5 6.5L20.5 7"/>',
        'play' => '<circle cx="12" cy="12" r="9"/><path d="M10 8.5v7l6-3.5z"/>',
        'insta' => '<rect x="3.5" y="3.5" width="17" height="17" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.2" cy="6.8" r=".6"/>',
        'facebook' => '<path d="M14 21v-7.5h2.6l.4-3H14V8.7c0-.9.3-1.5 1.6-1.5H17V4.5a19 19 0 0 0-2.4-.1C12.2 4.4 11 5.8 11 8.3v2.2H8.4v3H11V21"/>',
        'youtube' => '<rect x="2.5" y="5.5" width="19" height="13" rx="3.5"/><path d="M10 9v6l5-3z"/>',
        'pinterest' => '<circle cx="12" cy="12" r="8.5"/><path d="M10.6 20.3l1.9-8.3M9.4 14.6c-1.3-.6-1.9-1.8-1.9-3.2 0-2.6 2.1-4.5 4.8-4.5 2.6 0 4.3 1.7 4.3 4 0 2.6-1.4 4.6-3.4 4.6-1 0-1.7-.6-1.5-1.6"/>',
        'linkedin' => '<rect x="3.5" y="3.5" width="17" height="17" rx="2.5"/><path d="M8 10.5V17M8 7.3v.2M12 17v-6.5M12 13.5c0-2 1.2-3 2.6-3 1.5 0 2.4 1 2.4 3V17"/>',
    ][$n] ?? '<circle cx="12" cy="12" r="8"/>';
    return '<svg class="ico" width="' . $size . '" height="' . $size . '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' . $p . '</svg>';
}

/** Gerbe dorée inspirée de l'emblème CREANYX (décor des bandeaux). */
function burst_svg(string $class = 'burst'): string {
    $rays = '';
    for ($i = 0; $i < 25; $i++) {
        $a = M_PI * ($i / 24); $len = $i % 2 ? 300 : 420; $w = $i % 2 ? 0.6 : 1.1;
        $x = 500 - cos($a) * $len; $y = 520 - sin($a) * $len;
        $rays .= sprintf('<line x1="500" y1="520" x2="%.1f" y2="%.1f" stroke-width="%.1f"/>', $x, $y, $w);
        if ($i % 4 === 0 && $i && $i < 24) $rays .= sprintf('<circle cx="%.1f" cy="%.1f" r="4"/>', 500 - cos($a) * ($len + 14), 520 - sin($a) * ($len + 14));
    }
    return '<svg class="' . $class . '" viewBox="0 0 1000 540" aria-hidden="true" focusable="false"><g stroke="currentColor" fill="currentColor">' . $rays . '</g></svg>';
}

/** Affiche illustrée générée pour une prestation sans photo (jamais présentée comme une photo). */
function poster_svg(array $o, bool $standalone = false): string {
    $pal = [['#2b0f14', '#7a1f2b', '#e7c07a'], ['#0e1733', '#2a3f7a', '#e9c987'], ['#0f2420', '#1f5c4d', '#e6c98d'], ['#1e1030', '#5a2a7a', '#efcf91'], ['#2a1406', '#8a3d12', '#f1cf8a'], ['#0d2430', '#1d5a6e', '#eacb8c']];
    $h = crc32($o['slug']); [$c1, $c2, $gold] = $pal[$h % count($pal)];
    $words = preg_split('/\s+/u', mb_strtoupper($o['title']));
    $lines = []; $cur = '';
    foreach ($words as $w) { if ($cur !== '' && mb_strlen($cur . ' ' . $w) > 13) { $lines[] = $cur; $cur = $w; } else $cur = trim("$cur $w"); }
    if ($cur !== '') $lines[] = $cur;
    $lines = array_slice($lines, 0, 4);
    $fs = count($lines) > 2 ? 54 : 66;
    $y0 = 470 - (count($lines) - 1) * $fs * 0.55;
    $title = '';
    foreach ($lines as $i => $l) $title .= '<text x="300" y="' . round($y0 + $i * $fs * 1.08) . '" text-anchor="middle" font-size="' . $fs . '">' . e($l) . '</text>';
    $cat = e(mb_strtoupper(implode(' · ', array_slice($o['categories'], 0, 2))));
    $rays = '';
    for ($i = 0; $i < 19; $i++) { $a = M_PI * ($i / 18); $len = 170 + (($h >> $i) & 3) * 30; $rays .= sprintf('<line x1="300" y1="300" x2="%.0f" y2="%.0f"/>', 300 - cos($a) * $len, 300 - sin($a) * $len); }
    $stars = '';
    for ($i = 0; $i < 26; $i++) { $sx = (($h >> ($i % 24)) * 37 + $i * 97) % 600; $sy = (($h >> (($i + 5) % 24)) * 13 + $i * 61) % 260 + 20; $stars .= '<circle cx="' . $sx . '" cy="' . $sy . '" r="' . (1 + $i % 3 * .6) . '"/>'; }
    $id = 'g' . substr(md5($o['slug']), 0, 6);
    $svg = '<svg viewBox="0 0 600 800" preserveAspectRatio="xMidYMid slice" class="poster" role="img" aria-label="' . e('Affiche illustrée : ' . $o['title']) . '"' . ($standalone ? ' xmlns="http://www.w3.org/2000/svg"' : '') . '>'
        . '<defs><radialGradient id="' . $id . '" cx="50%" cy="38%" r="75%"><stop offset="0" stop-color="' . $c2 . '"/><stop offset="1" stop-color="' . $c1 . '"/></radialGradient></defs>'
        . '<rect width="600" height="800" fill="url(#' . $id . ')"/>'
        . '<g fill="' . $gold . '" opacity=".5">' . $stars . '</g>'
        . '<g stroke="' . $gold . '" stroke-width="1.4" opacity=".75">' . $rays . '</g><circle cx="300" cy="300" r="10" fill="' . $gold . '"/>'
        . '<rect x="28" y="28" width="544" height="744" fill="none" stroke="' . $gold . '" stroke-width="1.5" opacity=".7"/><rect x="38" y="38" width="524" height="724" fill="none" stroke="' . $gold . '" stroke-width=".7" opacity=".5"/>'
        . '<g fill="' . $gold . '" font-family="Cormorant Garamond, Georgia, serif" font-weight="700" letter-spacing="2">' . $title . '</g>'
        . '<text x="300" y="640" text-anchor="middle" fill="' . $gold . '" font-family="Inter, Arial, sans-serif" font-size="15" letter-spacing="4" opacity=".85">' . $cat . '</text>'
        . '<text x="300" y="722" text-anchor="middle" fill="' . $gold . '" font-family="Cormorant Garamond, Georgia, serif" font-size="26" letter-spacing="8">CREANYX</text></svg>';
    return $svg;
}

/** Visuels générés (IA ou graphisme) signalés comme tels ; photos réelles par défaut pour les images importées. */
function offer_is_illustration(array $o): bool { return ($o['extra']['visuel'] ?? '') === 'illustration'; }

/** Visuel d'une prestation : 1re image, sinon affiche illustrée. Les illustrations portent un crédit discret. */
function offer_visual(array $o, string $class = 'card-media', bool $lazy = true): string {
    $imgs = site_offer_images($o);
    $credit = offer_is_illustration($o) ? '<span class="credit">Visuel d\'illustration</span>' : '';
    if ($imgs) return '<div class="' . $class . '">' . img_tag($imgs[0], $o['title'], '', $lazy, '', site_img_pos($o, $imgs[0])) . $credit . '</div>';
    return '<div class="' . $class . ' is-poster">' . poster_svg($o) . '<span class="credit">Visuel d\'illustration</span></div>';
}

// ------------------------------------------------------------------ gabarit de page

function nav_items(): array {
    return [
        // Un lien vide est un intertitre du sous-menu.
        ['/spectacles/', 'Spectacles', [['/spectacles/', 'Tout le catalogue'],
            ['', 'Par format'], ['/spectacle-de-rue/', 'Déambulations'], ['/spectacles/?theme=scene', 'Spectacles de scène'], ['/spectacles/?theme=jeunesse', 'Jeune public'],
            ['', 'Par occasion'], ['/fetes-ete-14-juillet/', 'Fêtes d\'été et 14 juillet'], ['/spectacle-marche-de-noel/', 'Noël'], ['/animation-medievale/', 'Fêtes médiévales'], ['/creation-evenements/', 'Événements sur mesure'], ['/collectivites/', 'Pour les collectivités']]],
        ['/production-artistes/', 'Production d\'artistes', []],
        ['/costumes/', 'Costumes', [['/costumes/location/', 'Location'], ['/costumes/creation/', 'Création sur mesure']]],
        ['/feux-artifice/', 'Feux d\'artifice', [['/feux-artifice/', 'Formules et prix'], ['/feux-hiver-voeux-du-maire/', 'Feux d\'hiver et vœux'], ['/feu-artifice-interdit/', 'Si le feu est interdit']]],
        ['/location-materiel/', 'Location de matériel', []],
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
    $f = preg_match('~^/media/([a-f0-9]{16})\.jpg$~', $src, $m) ? site_media_dir() . "/$m[1].jpg" : SITE_DIR . $src;
    if ($m && @filesize($f) > 600_000 && ($s = site_media_small("$m[1].jpg"))) [$src, $f] = ["/media/$m[1]-800.jpg", $s];
    [$w, $h] = @getimagesize($f) ?: [0, 0];
    return [site_url($src), $w, $h];
}

function render_page(array $page, array $opt = []): void {
    $theme = in_array($page['blocks'][0]['variant'] ?? '', ['sombre', 'plein'], true) ? 'theme-dark' : 'theme-light';
    $body = '';
    foreach ($page['blocks'] as $i => $b) if (empty($b['hidden'])) $body .= render_block($b, $i, $page);
    $title = site_vars($page['title']);
    if (!str_contains($body, '<h1')) $body = '<section class="sec page-head"><div class="wrap narrow prose"><h1>' . e($title) . '</h1></div></section>' . $body; // une page sans titre principal (pages légales) en reçoit un
    $docTitle = ($page['slug'] === 'accueil' ? 'CREANYX – ' . $title : $title . ' | CREANYX');
    // Photo de partage : la première photo affichée sur la page.
    $og = preg_match('~<img src="(/media/[a-f0-9]{16}\.jpg|/assets/img/photos/[\w-]+\.jpg)"~', $body, $m) ? $m[1] : null;
    layout($docTitle, site_vars($page['description'] ?? ''), $body, [
        'theme' => $theme, 'path' => $page['slug'] === 'accueil' ? '/' : '/' . $page['slug'] . '/', 'og' => $og,
        'noindex' => !empty($opt['noindex']) || !empty($opt['draft']), 'draft' => !empty($opt['draft']),
        'jsonld' => array_merge($page['slug'] === 'accueil' ? [jsonld_org()] : [], jsonld_faq($page['blocks'])),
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
    $navHtml = '';
    foreach (nav_items() as [$href, $label, $sub]) {
        $active = $path === $href || ($href !== '/' && str_starts_with($path, $href)) || in_array($path, array_column($sub, 0), true);
        $navHtml .= '<li' . ($sub ? ' class="has-sub"' : '') . '><a href="' . $href . '"' . ($active ? ' aria-current="page"' : '') . '>' . e($label) . '</a>';
        if ($sub) $navHtml .= '<ul class="sub">' . implode('', array_map(fn($s) => $s[0] === '' ? '<li class="sub-h">' . e($s[1]) . '</li>' : '<li><a href="' . $s[0] . '">' . e($s[1]) . '</a></li>', $sub)) . '</ul>';
        $navHtml .= '</li>';
    }
    $social = '';
    foreach (['instagram' => 'insta', 'facebook' => 'facebook', 'youtube' => 'youtube', 'linkedin' => 'linkedin', 'pinterest' => 'pinterest'] as $k => $ic)
        if ($S[$k]) $social .= '<a href="' . e($S[$k]) . '" rel="noopener" target="_blank" aria-label="' . ucfirst($k) . '">' . icon($ic, 20) . '</a>';
    ?><!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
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
<meta name="theme-color" content="#14110e">
<link rel="icon" type="image/png" href="/assets/img/icon-192.png"><link rel="apple-touch-icon" href="/assets/img/apple-touch-icon.png">
<link rel="preload" href="/assets/fonts/cormorant-garamond-latin-600-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/assets/fonts/inter-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="<?= asset('css/site.css') ?>">
<script src="<?= asset('js/js-flag.js') ?>"></script>
<script src="<?= asset('js/site.js') ?>" defer></script>
<?php foreach ($o['jsonld'] ?? [] as $j): ?><script type="application/ld+json"><?= json_encode($j, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_HEX_TAG) ?></script>
<?php endforeach; ?>
</head>
<body class="<?= e($o['theme'] ?? 'theme-light') ?>">
<a class="skip" href="#contenu">Aller au contenu</a>
<?php if (!empty($o['draft'])): ?><div class="draft-bar">Aperçu d'un brouillon : cette page n'est pas encore publiée.</div><?php endif; ?>
<header class="site-header" id="haut">
  <div class="wrap header-in">
    <a class="brand" href="/" aria-label="CREANYX, accueil"><img src="/assets/img/logo-or.png" alt="CREANYX" width="120" height="78"></a>
    <nav class="main-nav" id="menu" aria-label="Menu principal"><ul><?= $navHtml ?></ul>
      <div class="nav-extra"><a href="/a-propos/">À propos</a><a href="/contact/">Contact</a><?php if ($c['telephone']): ?><a href="tel:<?= e(preg_replace('/[^\d+]/', '', $c['telephone'])) ?>"><?= icon('tel', 16) ?> <?= e($c['telephone']) ?></a><?php endif; ?></div>
    </nav>
    <div class="header-actions">
      <a class="sel-link" href="/ma-selection/" aria-label="Ma sélection"><?= icon('coeur', 22) ?><span class="sel-count" data-sel-count hidden>0</span></a>
      <?php if ($cta): ?><a class="btn btn-gold btn-sm" href="<?= e($cta[1]) ?>"><?= e($cta[0]) ?></a><?php endif; ?>

      <button class="burger" type="button" aria-controls="menu" aria-expanded="false" aria-label="Ouvrir le menu"><?= icon('menu') ?></button>
    </div>
  </div>
</header>
<main id="contenu">
<?= $body ?>
</main>
<footer class="site-footer">
  <div class="wrap footer-grid">
    <div class="f-brand">
      <img src="/assets/img/logo-or.png" alt="CREANYX" width="150" height="98" loading="lazy">
      <p><?= e($co['forme'] . ' ' . $co['raisonSociale']) ?> — production et diffusion de spectacles vivants, partout en France.</p>
      <p class="small">Licences d'entrepreneur de spectacles<br>L2 : <?= e($co['licence2']) ?><br>L3 : <?= e($co['licence3']) ?></p>
    </div>
    <div><h2>Organisateurs</h2><ul><li><a href="/spectacles/">Spectacles</a></li><li><a href="/fetes-ete-14-juillet/">Fêtes d'été et 14 juillet</a></li><li><a href="/feux-artifice/">Feux d'artifice</a></li><li><a href="/location-materiel/">Location de matériel</a></li><li><a href="/collectivites/">Pour les collectivités</a></li><li><a href="/zones-intervention/">Zones d'intervention</a></li><li><a href="/devis/">Créer mon devis</a></li></ul></div>
    <div><h2>Artistes et atelier</h2><ul><li><a href="/production-artistes/">Production d'artistes</a></li><li><a href="/costumes/location/">Location de costumes</a></li><li><a href="/costumes/creation/">Création sur mesure</a></li><li><a href="/references/">Références</a></li><li><a href="/guides/">Guides pour les organisateurs</a></li><li><a href="/a-propos/">À propos</a></li></ul></div>
    <div><h2>Contact</h2><ul class="f-contact">
      <?php if ($c['telephone']): ?><li><a href="tel:<?= e(preg_replace('/[^\d+]/', '', $c['telephone'])) ?>"><?= icon('tel', 18) ?> <?= e($c['telephone']) ?></a></li><?php endif; ?>
      <li><a href="mailto:<?= e($c['email']) ?>"><?= icon('mail', 18) ?> <?= e($c['email']) ?></a></li>
      <li><?= icon('lieu', 18) ?> <?= e($co['ville']) ?> (<?= e(substr($co['cp'], 0, 2)) ?>), partout en France</li>
      <?php if ($S['googleAvis']): ?><li><a href="<?= e($S['googleAvis']) ?>" rel="noopener" target="_blank"><?= icon('etoile', 18) ?> Laisser un avis Google</a></li><?php endif; ?>
    </ul><?php if ($social): ?><div class="social"><?= $social ?></div><?php endif; ?></div>
  </div>
  <div class="wrap footer-bottom">
    <p>© <?= date('Y') ?> CREANYX</p>
    <nav class="legal-links" aria-label="Informations légales"><a href="/mentions-legales/">Mentions légales</a><a href="/confidentialite/">Confidentialité</a><a href="/cgv/">CGV</a><a href="/conditions-location/">Conditions de location</a><a href="/plan-du-site/">Plan du site</a></nav>
    <p class="small">Ce site ne dépose aucun cookie.</p>
<?php $credits = []; foreach (SITE_PHOTO_CREDITS as $k => [$who, $url, $lic]) if (str_contains($body, "/photos/$k")) $credits[] = '<a href="' . e($url) . '" rel="noopener">' . e($who) . '</a> (' . $lic . ', Wikimedia Commons)';
    if ($credits): ?><p class="small credits">Photos d'illustration : <?= implode(', ', $credits) ?>.</p><?php endif; ?>
  </div>
</footer>
<div class="toast" role="status" aria-live="polite" hidden></div>
</body>
</html>
<?php
}
