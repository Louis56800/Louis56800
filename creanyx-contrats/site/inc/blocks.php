<?php
// Rendu des blocs de page (types définis dans lib/site.php, SITE_BLOCKS).

declare(strict_types=1);

function buttons(array $btns, string $extra = ''): string {
    if (!$btns) return '';
    $h = '<div class="btns ' . $extra . '">';
    // Le catalogue à imprimer et les PDF s'ouvrent dans un nouvel onglet.
    foreach ($btns as $b) $h .= '<a class="btn ' . (($b['style'] ?? '') === 'secondaire' ? 'btn-line' : 'btn-gold') . '" href="' . e($b['href'] ?: '#') . '"'
        . (preg_match('~^/spectacles/catalogue/|\.pdf$~', (string)$b['href']) ? ' target="_blank" rel="noopener"' : '') . '>' . e(site_vars($b['label'])) . '</a>';
    return $h . '</div>';
}
/** Catégories en clair : « Déambulation, historique, jeunesse ». */
function site_cats(array $c, int $n = 3): string {
    $t = implode(', ', array_slice($c, 0, $n));
    return mb_strtoupper(mb_substr($t, 0, 1)) . mb_strtolower(mb_substr($t, 1));
}
function block_title(string $t, string $tag = 'h2'): string {
    return ($t !== '' ? "<$tag class=\"sec-title\">" . md($t, true) . "</$tag>" : '');
}

function render_block(array $b, int $i, array $page): string {
    $fn = 'block_' . $b['type'];
    if (!function_exists($fn)) return '';
    return $fn($b, $i, $page);
}

function block_hero(array $b, int $i): string {
    $v = $b['variant'] ?: 'page';
    $img = img_src($b['image'] ?? '');
    $media = '';
    if ($v === 'accueil') {
        // Mosaïque de visuels du catalogue (spectacles mis en avant d'abord).
        $shows = site_shows();
        usort($shows, fn($a, $c) => (int)!empty($c['extra']['aLaUne']) <=> (int)!empty($a['extra']['aLaUne']));
        $tiles = '';
        foreach (array_slice($shows, 0, 3) as $k => $o) $tiles .= '<a class="tile t' . $k . '" href="/spectacles/' . e($o['slug']) . '/" tabindex="-1" aria-hidden="true">' . offer_visual($o, 'tile-media', $k > 0) . '<span class="tile-name">' . e($o['title']) . '</span></a>';
        $media = $tiles ? '<div class="hero-mosaic">' . $tiles . '</div>' : '';
    } elseif ($img && $v === 'plein') {
        // Photo plein cadre derrière le texte ; une photo libre (pas la nôtre) est signalée comme illustration.
        $bg = '<div class="hero-bg">' . img_tag($img, '', '', false, '100vw') . (isset(SITE_PHOTO_CREDITS[basename($img, '.jpg')]) ? '<span class="hero-note">Photo d\'illustration</span>' : '') . '</div>';
    } elseif ($img) $media = '<div class="hero-img">' . img_tag($img, '', '', false, '(max-width: 900px) 100vw, 50vw') . '</div>';
    $h1 = $i === 0 ? 'h1' : 'h2';
    return '<section class="hero hero-' . e($v) . ($media ? ' has-media' : '') . '">' . ($bg ?? burst_svg('burst')) . '<div class="wrap hero-in"><div class="hero-text">'
        . "<$h1>" . md($b['title'], true) . "</$h1>"
        . ($b['text'] ? '<p class="lead">' . md($b['text'], true) . '</p>' : '')
        . buttons($b['buttons'] ?? []) . '</div>' . $media . '</div></section>';
}

function block_doors(array $b): string {
    $n = count($b['items']);
    $links = ($b['style'] ?? '') === 'liens';
    $h = '<section class="sec' . ($links ? ' sec-paths' : '') . '"><div class="wrap">' . block_title($b['title']) . '<div class="doors n' . $n . ($links ? ' paths' : '') . '">';
    foreach ($b['items'] as $it) {
        if ($links) { // Parcours par profil : un lien texte, sans visuel.
            $h .= '<a class="path" href="' . e($it['href']) . '"><span class="door-title">' . e(site_vars($it['title'])) . '</span><span class="door-text">' . md($it['text'], true) . '</span>'
                . ($it['label'] ? '<span class="door-more">' . e(site_vars($it['label'])) . '</span>' : '') . '</a>';
            continue;
        }
        $img = img_src($it['image'] ?? '');
        $h .= '<a class="door" href="' . e($it['href']) . '">' . ($img ? '<span class="door-img">' . img_tag($img, '') . '</span>' : '<span class="door-img door-burst">' . burst_svg('mini-burst') . '</span>')
            . '<span class="door-body"><span class="door-title">' . e(site_vars($it['title'])) . '</span><span class="door-text">' . md($it['text'], true) . '</span>'
            . ($it['label'] ? '<span class="door-more">' . e(site_vars($it['label'])) . '</span>' : '') . '</span></a>';
    }
    return $h . '</div></div></section>';
}

function block_text(array $b): string {
    return '<section class="sec"><div class="wrap narrow prose' . (($b['align'] ?? '') === 'centre' ? ' center' : '') . '">' . block_title($b['title']) . md($b['body']) . '</div></section>';
}

function block_split(array $b): string {
    $img = img_src($b['image'] ?? '');
    $media = $img ? '<div class="split-media">' . img_tag($img, '') . '</div>' : '<div class="split-media split-deco">' . burst_svg('mini-burst') . '<img src="/assets/img/embleme-or.png" alt="" loading="lazy" width="240" height="121"></div>';
    return '<section class="sec"><div class="wrap split' . (!empty($b['reverse']) ? ' reverse' : '') . '"><div class="split-text prose">' . block_title($b['title']) . md($b['body']) . buttons($b['buttons'] ?? []) . '</div>' . $media . '</div></section>';
}

function block_cards(array $b): string {
    $h = '<section class="sec sec-alt"><div class="wrap">' . block_title($b['title']) . ($b['intro'] ? '<p class="sec-intro">' . md($b['intro'], true) . '</p>' : '') . '<div class="cards n' . count($b['items']) . '">';
    foreach ($b['items'] as $it) $h .= '<div class="feature">' . ($it['icon'] ? '<span class="f-ico">' . icon($it['icon'], 26) . '</span>' : '') . '<h3>' . e(site_vars($it['title'])) . '</h3><p>' . md($it['text'], true) . '</p></div>';
    return $h . '</div></div></section>';
}

/** Chiffres clés : un grand nombre et sa légende. */
function block_figures(array $b): string {
    $h = '<section class="sec sec-figures"><div class="wrap">' . block_title($b['title']) . '<dl class="figures n' . count($b['items']) . '">';
    foreach ($b['items'] as $it) $h .= '<div><dt>' . md($it['value'], true) . '</dt><dd>' . md($it['label'], true) . '</dd></div>';
    return $h . '</dl></div></section>';
}

function block_steps(array $b): string {
    $h = '<section class="sec" id="etapes"><div class="wrap">' . block_title($b['title']) . ($b['intro'] ? '<p class="sec-intro">' . md($b['intro'], true) . '</p>' : '') . '<ol class="steps n' . count($b['items']) . '">';
    foreach ($b['items'] as $k => $it) $h .= '<li' . (($im = img_src($it['image'] ?? '')) ? ' class="has-img"><span class="step-img">' . img_tag($im, '', '', true, '(max-width: 700px) 100vw, 260px') . '</span>' : '>') . '<span class="step-n">' . ($k + 1) . '</span><h3>' . e(site_vars($it['title'])) . '</h3><p>' . md($it['text'], true) . '</p></li>';
    return $h . '</ol></div></section>';
}

/** Spectacles filtrés : thème = catégorie, « saison » (été de janvier à août, Noël ensuite), « ete » (hors Noël) ou « sans-feu » (hors Noël et hors catégorie Feu). */
function offers_for(string $theme): array {
    $shows = site_shows();
    if ($theme === 'saison') $theme = (int)date('n') >= 9 ? 'noel' : 'ete';
    $sauf = ['ete' => ['noel'], 'sans-feu' => ['noel', 'feu']][$theme] ?? null;
    if ($theme !== '') $shows = array_filter($shows, fn($o) => $sauf ? !array_intersect($sauf, array_map('site_slugify', $o['categories'])) : in_array(site_slugify($theme), array_map('site_slugify', $o['categories']), true));
    return array_values($shows);
}

function offer_accroche(array $o, int $max = 170): string {
    $a = trim((string)($o['extra']['accroche'] ?? ''));
    if ($a !== '') return $a;
    $t = trim(preg_replace('/^▸.*$/mu', '', offer_text($o)));
    $t = preg_replace('/\s+/u', ' ', $t);
    if (mb_strlen($t) <= $max) return $t;
    $cut = mb_substr($t, 0, $max);
    return rtrim(mb_substr($cut, 0, (int)mb_strrpos($cut, ' ')), ' ,;:.') . '…';
}
function offer_text(array $o): string { return trim((string)($o['extra']['texte'] ?? '')) ?: (string)$o['summary']; }
const FORMATS = ['fixe' => 'Spectacle fixe', 'deambulation' => 'Déambulation', 'les-deux' => 'Fixe ou déambulation'];
const LIEUX = ['interieur' => 'Intérieur', 'exterieur' => 'Extérieur', 'les-deux' => 'Intérieur ou extérieur'];

function offer_card(array $o, bool $lazy = true): string {
    $x = $o['extra'];
    $facts = '';
    if (!empty($x['duree'])) $facts .= '<li>' . icon('horloge', 16) . e($x['duree']) . '</li>';
    $fmt = $x['format'] ?? '';
    if ($fmt === '' && in_array('Déambulation', $o['categories'], true)) $fmt = in_array('Scène', $o['categories'], true) ? 'les-deux' : 'deambulation';
    if (isset(FORMATS[$fmt])) $facts .= '<li>' . icon('scene', 16) . FORMATS[$fmt] . '</li>';
    if (!empty($x['public'])) $facts .= '<li>' . icon('public', 16) . e(mb_strimwidth($x['public'], 0, 40, '…')) . '</li>';
    $themes = implode(' ', array_map('site_slugify', $o['categories']));
    $url = '/spectacles/' . e($o['slug']) . '/';
    return '<article class="card offer-card" data-themes="' . e($themes) . '" data-format="' . e($fmt) . '" data-lieu="' . e($x['lieu'] ?? '') . '" data-search="' . e(mb_strtolower($o['title'] . ' ' . implode(' ', $o['categories']))) . '">'
        . '<a class="card-link" href="' . $url . '" tabindex="-1" aria-hidden="true">' . offer_visual($o, 'card-media', $lazy) . '</a>'
        . '<div class="card-body"><p class="card-tags">' . e(site_cats($o['categories'])) . '</p>'
        . '<h3><a href="' . $url . '">' . e($o['title']) . '</a></h3><p class="card-text">' . e(offer_accroche($o)) . '</p>'
        . ($facts ? '<ul class="facts">' . $facts . '</ul>' : '')
        . '<div class="card-actions"><a class="btn btn-gold btn-sm" href="/devis/?s=' . e($o['slug']) . '">Créer mon devis</a>'
        . '<button class="sel-btn" type="button" data-sel="' . e($o['slug']) . '" data-title="' . e($o['title']) . '" aria-pressed="false" aria-label="Ajouter « ' . e($o['title']) . ' » à ma sélection">' . icon('coeur', 20) . '</button></div>'
        . '</div></article>';
}

function block_offers(array $b, int $i = 0): string {
    $shows = offers_for($b['theme'] ?? '');
    if (!empty($b['une'])) usort($shows, fn($a, $c) => (int)!empty($c['extra']['aLaUne']) <=> (int)!empty($a['extra']['aLaUne']));
    $limit = (int)($b['limit'] ?? 0);
    if ($limit > 0) $shows = array_slice($shows, 0, $limit);
    if (!$shows) return '';
    $h = '<section class="sec"><div class="wrap">' . block_title($b['title']) . ($b['intro'] ? '<p class="sec-intro">' . md($b['intro'], true) . '</p>' : '');
    if (!empty($b['filters'])) {
        $sel = site_slugify((string)($_GET['theme'] ?? ''));
        $h .= '<div class="filters" data-filters><div class="chips" role="group" aria-label="Filtrer par thème"><button type="button" class="chip" data-theme="" aria-pressed="' . ($sel === '' || $sel === 'prestation' ? 'true' : 'false') . '">Tous</button>';
        foreach (site_themes() as $slug => $name) $h .= '<button type="button" class="chip" data-theme="' . e($slug) . '" aria-pressed="' . ($sel === $slug ? 'true' : 'false') . '">' . e($name) . '</button>';
        $h .= '</div><div class="filter-row"><label class="search"><span class="sr">Rechercher</span><input type="search" placeholder="Rechercher un spectacle" data-q></label>'
            . '<select data-format aria-label="Format"><option value="">Tous les formats</option><option value="fixe">Spectacle fixe</option><option value="deambulation">Déambulation</option></select>'
            . '<select data-lieu aria-label="Lieu"><option value="">Intérieur et extérieur</option><option value="interieur">Intérieur</option><option value="exterieur">Extérieur</option></select></div>'
            . '<p class="count" data-count aria-live="polite"></p></div>';
        $h .= why_creanyx();
    }
    $h .= '<div class="grid-offers">';
    // photos chargées d'emblée seulement si la grille suit le bandeau : plus bas, elles retardaient la photo du bandeau
    foreach ($shows as $k => $o) $h .= offer_card($o, $i > 1 || $k > 2);
    $h .= '</div><p class="empty" data-empty hidden>Aucun spectacle ne correspond à ces critères. <a href="/contact/">Dites-nous ce que vous cherchez</a> : nous pouvons le trouver pour vous.</p>';
    return $h . '</div></section>';
}

/** Matériel à louer : une fiche produit par article, filtrable par famille. */
function block_gear(array $b): string {
    $items = site_gear();
    if (!$items) return '';
    $fams = array_intersect_key(SITE_GEAR_FAMILIES, array_flip(array_map(fn($o) => $o['extra']['famille'] ?? 'son', $items)));
    $eur = fn($v) => number_format((float)$v, 0, ',', ' ') . ' €';
    $h = '<section class="sec" id="materiel"><div class="wrap">' . block_title($b['title']) . ($b['intro'] ? '<p class="sec-intro">' . md($b['intro'], true) . '</p>' : '') . '<div data-gear>';
    if (count($fams) > 1) {
        $h .= '<div class="chips" role="group" aria-label="Filtrer par famille"><button type="button" class="chip" data-fam="" aria-pressed="true">Tout</button>';
        foreach ($fams as $k => $l) $h .= '<button type="button" class="chip" data-fam="' . $k . '" aria-pressed="false">' . $l . '</button>';
        $h .= '</div>';
    }
    $h .= '<div class="gear-grid">';
    foreach ($items as $k => $o) {
        $x = $o['extra']; $img = site_offer_images($o)[0] ?? null;
        $specs = array_filter(array_map('trim', explode("\n", (string)($x['caracteristiques'] ?? ''))));
        $h .= '<article class="gear-card" id="' . e($o['slug']) . '" data-fam="' . e($x['famille'] ?? 'son') . '">'
            . '<div class="gear-img">' . ($img ? img_tag($img, $o['title'], '', $k > 2) : burst_svg('mini-burst')) . '</div><div class="gear-body">'
            . '<p class="gear-fam">' . e(SITE_GEAR_FAMILIES[$x['famille'] ?? 'son'] ?? 'Son') . '</p><h3>' . e($o['title']) . '</h3>'
            . (!empty($x['accroche']) ? '<p>' . e($x['accroche']) . '</p>' : '')
            . ($specs ? '<details class="gear-specs"><summary>Caractéristiques</summary><ul>' . implode('', array_map(fn($s) => '<li>' . e($s) . '</li>', $specs)) . '</ul></details>' : '')
            . '<dl class="gear-price">' . (site_num($x['prixWeekend'] ?? null) ? '<div><dt>Le week-end</dt><dd>' . $eur($x['prixWeekend']) . '</dd></div>' : '<div><dt>Prix</dt><dd>sur demande</dd></div>')
            . (site_num($x['prixSemaine'] ?? null) ? '<div><dt>La semaine</dt><dd>' . $eur($x['prixSemaine']) . '</dd></div>' : '')
            . (site_num($x['caution'] ?? null) ? '<div><dt>Caution</dt><dd>' . $eur($x['caution']) . '</dd></div>' : '') . '</dl>'
            . '<a class="btn btn-gold btn-sm" href="/contact/?sujet=son&amp;materiel=' . e($o['slug']) . '#demande">Réserver</a></div></article>';
    }
    $S = site_settings();
    $h .= '</div></div><div class="gear-quote" data-gear-quote><div><h3>Livraison et technicien</h3>'
        . '<p>Calculez les frais depuis notre dépôt près de ' . e($S['depotNom']) . '. Le retrait au dépôt est gratuit.</p></div>'
        . '<div><label class="field"><span>Commune de l\'événement</span><input type="text" name="gqCommune" list="gq-list" autocomplete="off" placeholder="Nom ou code postal"><datalist id="gq-list"></datalist></label>'
        . '<div class="checks"><label><input type="checkbox" name="gqTech"> Avec un technicien : installation, régie et démontage</label></div>'
        . '<div class="gq-out" aria-live="polite"></div></div></div>';
    return $h . '</div></section>';
}

function block_themes(array $b): string {
    $t = site_themes();
    if (!$t) return '';
    $h = '<section class="sec"><div class="wrap">' . block_title($b['title']) . '<div class="chips">';
    foreach ($t as $slug => $name) $h .= '<a class="chip" href="/spectacles/?theme=' . e($slug) . '">' . e($name) . '</a>';
    return $h . '</div></div></section>';
}

function block_faq(array $b): string {
    $h = '<section class="sec"><div class="wrap narrow">' . block_title($b['title']) . '<div class="faq">';
    foreach ($b['items'] as $it) $h .= '<details><summary>' . e(site_vars($it['q'])) . '</summary><div class="prose">' . md($it['a']) . '</div></details>';
    return $h . '</div></div></section>';
}

function block_cta(array $b): string {
    return '<section class="sec cta-band">' . burst_svg('burst') . '<div class="wrap narrow center">' . block_title($b['title']) . ($b['text'] ? '<p class="lead">' . md($b['text'], true) . '</p>' : '') . buttons($b['buttons'] ?? [], 'center') . '</div></section>';
}

/** Clients cités : organisateurs des contrats signés (hors tests), complétés par la liste saisie dans le bloc. */
function site_clients(string $extra = ''): array {
    $out = [];
    try {
        foreach (db()->query("SELECT data, updated_at FROM contracts WHERE is_test = 0 AND status IN ('signe', 'avenant', 'avenant_envoye')")->fetchAll() as $r) {
            $d = json_decode($r['data'], true) ?: [];
            $n = trim((string)($d['org']['nom'] ?? ''));
            if ($n === '') continue;
            $y = substr((string)(($d['repr']['dates'][0] ?? '') ?: $r['updated_at']), 0, 4);
            $out[mb_strtolower($n)] = ['nom' => $n, 'ville' => trim((string)($d['org']['ville'] ?? '')), 'annee' => $y];
        }
    } catch (Throwable) {}
    foreach (preg_split('/\n/', trim($extra)) as $l) if (($l = trim($l)) !== '') $out[mb_strtolower($l)] ??= ['nom' => $l, 'ville' => '', 'annee' => ''];
    uasort($out, fn($a, $b) => strcmp($b['annee'], $a['annee']) ?: strcoll($a['nom'], $b['nom']));
    return array_values($out);
}
function block_clients(array $b): string {
    $c = site_clients($b['names'] ?? '');
    if (!$c) return ''; // rien à montrer : pas de section vide sur le site public
    $h = '<section class="sec sec-alt"><div class="wrap">' . block_title($b['title']) . '<ul class="clients">';
    foreach ($c as $x) $h .= '<li><strong>' . e($x['nom']) . '</strong>' . ($x['ville'] && !str_contains(mb_strtolower($x['nom']), mb_strtolower($x['ville'])) ? '<span>' . e($x['ville']) . '</span>' : '') . ($x['annee'] ? '<span class="yr">' . e($x['annee']) . '</span>' : '') . '</li>';
    return $h . '</ul></div></section>';
}

function block_quote(array $b): string {
    return '<section class="sec"><div class="wrap narrow"><figure class="quote"><blockquote>' . md($b['text'], true) . '</blockquote>' . ($b['author'] ? '<figcaption>' . e(site_vars($b['author'])) . '</figcaption>' : '') . '</figure></div></section>';
}

/** Vidéo chargée seulement au clic (aucun cookie ni appel à YouTube avant). */
function video_embed(string $url, string $title): string {
    $src = null; $thumb = null;
    if (preg_match('~(?:youtube\.com/(?:watch\?v=|embed/|shorts/)|youtu\.be/)([\w-]{11})~', $url, $m)) { $src = 'https://www.youtube-nocookie.com/embed/' . $m[1] . '?autoplay=1&rel=0'; $thumb = 'https://i.ytimg.com/vi/' . $m[1] . '/hqdefault.jpg'; }
    elseif (preg_match('~vimeo\.com/(?:video/)?(\d+)~', $url, $m)) $src = 'https://player.vimeo.com/video/' . $m[1] . '?autoplay=1&dnt=1';
    if (!$src) return '';
    return '<div class="video" data-video="' . e($src) . '" data-title="' . e($title) . '"><button type="button" class="video-btn">'
        . '<span class="video-bg"></span>' . icon('play', 64) . '<span class="video-note">Lire la vidéo<small>La lecture charge le lecteur ' . (str_contains($src, 'vimeo') ? 'Vimeo' : 'YouTube') . ', qui peut déposer des cookies.</small></span></button></div>';
}
function block_video(array $b): string {
    $v = video_embed($b['url'] ?? '', $b['title'] ?: 'Vidéo');
    return $v ? '<section class="sec"><div class="wrap narrow">' . block_title($b['title']) . $v . '</div></section>' : '';
}

function block_gallery(array $b): string {
    $imgs = []; $pos = [];
    foreach ($b['images'] as $ref) {
        if (str_starts_with($ref, 'offer:') && ($o = site_offer_by_slug(substr($ref, 6)))) foreach (site_offer_images($o) as $s) { $imgs[] = $s; $pos[$s] ??= site_img_pos($o, $s); }
        elseif ($s = img_src($ref)) $imgs[] = $s;
    }
    $imgs = array_slice(array_values(array_unique($imgs)), 0, 12);
    if (!$imgs) return '';
    $h = '<section class="sec"><div class="wrap">' . block_title($b['title']) . '<div class="gallery">';
    foreach ($imgs as $i => $s) $h .= '<a href="' . e($s) . '" class="g-item" data-lightbox aria-label="Agrandir la photo ' . ($i + 1) . '">' . img_tag($s, '', '', true, '', $pos[$s] ?? '') . '</a>';
    return $h . '</div></div></section>';
}

function block_pricing(array $b): string {
    $h = '<section class="sec sec-alt" id="formules"><div class="wrap">' . block_title($b['title']) . '<div class="pricing n' . count($b['items']) . '">';
    foreach ($b['items'] as $it) $h .= '<div class="price-card"><h3>' . e(site_vars($it['title'])) . '</h3><p class="price">' . md($it['price'], true) . '</p><div class="prose">' . md($it['text']) . '</div></div>';
    return $h . '</div></div></section>';
}

/** Part de l'artiste : prix facturé moins la commission réglée dans l'outil. L'exemple s'affiche aussi sans JavaScript. */
function block_part(array $b): string {
    $taux = (float)site_settings()['commissionProduction']; $ex = 2000; $nous = round($ex * $taux / 100);
    return '<section class="sec" id="ma-part"><div class="wrap narrow">' . block_title($b['title']) . ($b['intro'] ? '<p class="sec-intro">' . md($b['intro'], true) . '</p>' : '')
        . '<div class="part" data-part="' . $taux . '"><label class="field"><span>Prix facturé à l\'organisateur, en euros</span><input type="number" inputmode="numeric" min="0" step="50" value="' . $ex . '"></label>'
        . '<dl class="figures" aria-live="polite"><div><dt data-nous>' . euros($nous) . '</dt><dd>pour CREANYX (' . $taux . ' %)</dd></div><div><dt data-vous>' . euros($ex - $nous) . '</dt><dd>pour vous et vos artistes</dd></div></dl>'
        . '<p>Votre part règle les salaires, les cotisations et les frais. Le reste revient à votre compagnie.</p>'
        . buttons([['label' => 'Confier ma production', 'href' => '#confier']]) . '</div></div></section>';
}

function block_devis(array $b): string {
    $list = [];
    foreach (site_shows() as $o) {
        $imgs = site_offer_images($o);
        $list[] = ['id' => $o['id'], 'slug' => $o['slug'], 'title' => $o['title'], 'img' => preg_replace('~^(/media/[a-f0-9]{16})\.jpg$~', '$1-160.jpg', $imgs[0] ?? ''), 'themes' => array_map('site_slugify', $o['categories']), 'duree' => $o['extra']['duree'] ?? ''];
    }
    $S = site_settings();
    $cfg = ['offers' => $list, 'token' => site_form_token(), 'delai' => $S['delaiReponse']];
    return '<section class="sec devis-sec"><div class="wrap">' . block_title($b['title'], 'h1') . ($b['intro'] ? '<p class="sec-intro">' . md($b['intro'], true) . '</p>' : '')
        . '<script type="application/json" id="devis-data">' . json_encode($cfg, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_HEX_TAG | JSON_HEX_AMP) . '</script>'
        . '<div class="devis" data-devis><noscript><p>Le créateur de devis a besoin de JavaScript. Vous pouvez aussi <a href="/contact/">nous écrire</a>.</p></noscript></div></div></section>';
}

function block_selection(array $b): string {
    $list = [];
    foreach (site_shows() as $o) $list[$o['slug']] = offer_card($o);
    return '<section class="sec"><div class="wrap">' . block_title($b['title'], 'h1') . '<p class="sec-intro">Les spectacles que vous avez mis de côté sont gardés dans ce navigateur (aucun compte, aucun cookie).</p>'
        . '<div class="grid-offers" data-selection>' . implode('', array_map(fn($k, $v) => '<div data-slug="' . e($k) . '" hidden>' . $v . '</div>', array_keys($list), $list)) . '</div>'
        . '<div class="sel-empty" data-sel-empty><p>Votre sélection est vide. Touchez le cœur sur une fiche pour l\'ajouter.</p><a class="btn btn-gold" href="/spectacles/">Voir les spectacles</a></div>'
        . '<div class="btns center" data-sel-actions hidden><a class="btn btn-gold" href="/devis/?selection=1">Créer un devis pour ma sélection</a><button type="button" class="btn btn-line" data-sel-clear>Vider la sélection</button></div></div></section>';
}

function block_contact(array $b): string {
    $sujet = $b['sujet'] ?? 'general';
    if (isset($_GET['sujet']) && in_array($_GET['sujet'], ['general', 'compagnie', 'costumes', 'feux', 'evenement', 'son'], true)) $sujet = $_GET['sujet'];
    $c = site_contact();
    // « Réserver » depuis une fiche de matériel : l'article est déjà indiqué dans le message.
    $gear = $sujet === 'son' ? site_offer_by_slug(site_slugify((string)($_GET['materiel'] ?? ''))) : null;
    $msg = $gear && $gear['kind'] === 'materiel' ? "Je souhaite louer : {$gear['title']}\nQuantité : \n" : '';
    $f = fn($name, $label, $type = 'text', $req = false, $extra = '') => '<label class="field"><span>' . $label . ($req ? ' <em>*</em>' : '') . '</span><input name="' . $name . '" type="' . $type . '"' . ($req ? ' required' : '') . $extra . '></label>';
    $fields = $f('nom', 'Nom et prénom', 'text', true, ' autocomplete="name" maxlength="120"') . $f('email', 'E-mail', 'email', true, ' autocomplete="email" maxlength="160"') . $f('telephone', 'Téléphone', 'tel', false, ' autocomplete="tel" maxlength="40"');
    if ($sujet === 'compagnie') $fields .= $f('org', 'Nom de la compagnie', 'text', true, ' maxlength="160"') . $f('discipline', 'Discipline', 'text', false, ' maxlength="120" placeholder="cirque, arts de la rue, jeune public…"') . $f('dates', 'Nombre de dates par an', 'text', false, ' maxlength="40"') . $f('video', 'Lien vers une vidéo', 'url', false, ' maxlength="300" placeholder="https://"');
    elseif ($sujet === 'feux') $fields .= $f('org', 'Commune ou organisme', 'text', false, ' maxlength="160"') . $f('date', 'Date envisagée', 'date') . $f('lieu', 'Commune du tir', 'text', false, ' maxlength="120"') . $f('budget', 'Budget envisagé', 'text', false, ' maxlength="60"');
    elseif ($sujet === 'son') $fields .= $f('org', 'Structure (facultatif)', 'text', false, ' maxlength="160"') . $f('date', 'Premier jour de location', 'date') . $f('fin', 'Dernier jour', 'date') . $f('lieu', 'Lieu de l\'événement', 'text', false, ' maxlength="120"');
    elseif ($sujet === 'costumes') $fields .= $f('org', 'Structure (facultatif)', 'text', false, ' maxlength="160"') . $f('date', 'Date d\'utilisation', 'date') . $f('lieu', 'Ville', 'text', false, ' maxlength="120"');
    else $fields .= $f('org', 'Structure (commune, association, entreprise…)', 'text', false, ' maxlength="160"') . $f('date', 'Date de l\'événement', 'date') . $f('lieu', 'Commune', 'text', false, ' maxlength="120"');
    $aside = '<aside class="contact-aside"><h2 class="h3">Nous joindre</h2>' . ($c['telephone'] ? '<p><a href="tel:' . e(preg_replace('/[^\d+]/', '', $c['telephone'])) . '">' . icon('tel', 18) . ' ' . e($c['telephone']) . '</a></p>' : '') . '<p><a href="mailto:' . e($c['email']) . '">' . icon('mail', 18) . ' ' . e($c['email']) . '</a></p><p class="small">Réponse sous ' . e(site_settings()['delaiReponse']) . '.</p></aside>';
    return '<section class="sec" id="' . ($sujet === 'compagnie' ? 'confier' : 'demande') . '"><div class="wrap contact-grid"><div>' . block_title($b['title']) . ($b['intro'] ? '<p class="sec-intro">' . md($b['intro'], true) . '</p>' : '')
        . '<form class="form" method="post" action="/api/contact" data-form="contact" novalidate><input type="hidden" name="sujet" value="' . e($sujet) . '"><input type="hidden" name="token" value="' . e(site_form_token()) . '">'
        . '<div class="hp" aria-hidden="true"><label>Ne pas remplir<input name="site_web" tabindex="-1" autocomplete="off"></label></div>'
        . '<div class="fields">' . $fields . '</div><label class="field full"><span>Votre message <em>*</em></span><textarea name="message" rows="5" required maxlength="4000">' . e($msg) . '</textarea></label>'
        . '<p class="rgpd">Vos coordonnées servent uniquement à répondre à votre demande et ne sont jamais cédées. <a href="/confidentialite/">En savoir plus</a>.</p>'
        . '<button class="btn btn-gold" type="submit">Envoyer</button><p class="form-msg" role="status" aria-live="polite"></p></form></div>' . $aside . '</div></section>';
}

function block_legal(array $b): string {
    return '<section class="sec"><div class="wrap narrow prose legal">' . (($b['which'] ?? '') === 'confidentialite' ? legal_privacy() : legal_mentions()) . '</div></section>';
}

function legal_mentions(): string {
    $c = site_company(); $k = site_contact(); $S = site_settings();
    return md("## Éditeur du site\n{$c['forme']} {$c['raisonSociale']}, société de production et de diffusion de spectacles vivants\nSiège : {$c['adresse']}, {$c['cp']} {$c['ville']}\nSIRET {$c['siret']} – RCS {$c['rcs']} – code APE {$c['ape']}\nCapital social : " . ($S['capitalSocial'] ?: '[[à compléter : montant]]') . "\n"
        . "Téléphone : " . ($k['telephone'] ?: '[[à compléter]]') . " – e-mail : [{$k['email']}](mailto:{$k['email']})\n\n"
        . "## Licences d'entrepreneur de spectacles vivants\nCatégorie 2 (producteur) : {$c['licence2']}\nCatégorie 3 (diffuseur) : {$c['licence3']}\n\n"
        . "## Directeur de la publication\n{$c['president']}, président\n\n"
        . "## Hébergement\n{$S['hebergeur']}\n\n"
        . "## Propriété intellectuelle\nLes textes, logos et visuels du site appartiennent à CREANYX ou aux compagnies et photographes qui les ont confiés. Toute reproduction sans autorisation est interdite. Les visuels marqués « visuel d'illustration » sont des créations graphiques qui ne représentent pas les artistes réels.\n\n"
        . "## Données personnelles et cookies\nVoir la [politique de confidentialité](/confidentialite/). Ce site ne dépose aucun cookie."
        . ($S['mediateur'] ? "\n\n## Médiation de la consommation\n{$S['mediateur']}" : ''));
}

// Date de la dernière modification du texte ci-dessous : à changer à chaque modification.
const PRIVACY_UPDATED = '2026-12-25';
function legal_privacy(): string {
    $c = site_company(); $k = site_contact();
    return md("Cette politique explique quelles données le site creanyx.fr recueille, pourquoi, et comment exercer vos droits. Le responsable du traitement est {$c['forme']} {$c['raisonSociale']}, {$c['adresse']}, {$c['cp']} {$c['ville']}.\n\n"
        . "## Données recueillies\n- **Créateur de devis** : spectacles choisis, date, commune, nombre de représentations, type de structure, puis nom, structure, e-mail, téléphone et message si vous envoyez la demande.\n- **Formulaires de contact** : nom, e-mail, téléphone (facultatif), structure, message et informations sur votre projet.\n- **Ma sélection** : la liste des spectacles mis de côté reste dans votre navigateur ; elle n'est pas envoyée au site.\n\n"
        . "## Finalités et base légale\nVos données servent à répondre à votre demande, établir un devis puis, le cas échéant, un contrat (mesures précontractuelles et exécution du contrat). Elles ne sont ni vendues ni cédées. Nous pouvons vous recontacter au sujet de votre demande ou d'une prestation similaire, ce que vous pouvez refuser à tout moment.\n\n"
        . "## Prospection auprès des professionnels\nNous écrivons à des communes, associations, entreprises et compagnies dont l'activité est liée au spectacle. Leurs adresses viennent de l'annuaire de l'administration, du registre des entrepreneurs de spectacles, de l'agenda public des événements, du site de la structure ou de fichiers professionnels. La base légale est notre intérêt légitime à faire connaître nos services. Chaque message indique d'où vient l'adresse et permet de refuser les suivants. L'adresse est effacée trois ans après le dernier échange ; après un refus, nous gardons seulement de quoi ne plus vous écrire.\n\n"
        . "## Durée de conservation\nDemandes sans suite : 3 ans à compter du dernier échange. Clients : durée de la relation, puis durées légales de conservation des contrats et pièces comptables (10 ans).\n\n"
        . "## Mesure d'audience sans cookie\nLe site compte les pages vues par jour et le site d'origine de la visite (par exemple un moteur de recherche). Il compte aussi combien de devis sont commencés et combien de prix sont affichés, sans lien avec les personnes. Il ne dépose aucun cookie, ne conserve pas votre adresse IP et ne permet pas de vous identifier. Pour limiter les envois abusifs de formulaires, une empreinte non réversible de votre adresse IP est conservée 24 heures au plus.\n\n"
        . "## Contenus externes\nLes vidéos YouTube ou Vimeo ne sont chargées que si vous cliquez sur « Lire la vidéo ». Ces services peuvent alors déposer des cookies selon leurs propres règles. La liste des communes du créateur de devis provient des données publiques de l'État (annuaire de l'administration, INSEE), conservées sur notre serveur ; en secours, notre serveur peut interroger l'API Géo (geo.api.gouv.fr), sans lui transmettre votre adresse IP.\n\n"
        . "## Destinataires et hébergement\nLes données sont traitées par CREANYX seule et hébergées chez notre hébergeur Hostinger, sur un serveur situé aux Pays-Bas (Union européenne). Les e-mails transitent par notre messagerie professionnelle.\n\n"
        . "## Vos droits\nVous pouvez accéder à vos données, les rectifier, les effacer, en limiter le traitement, vous opposer à leur utilisation ou en demander la portabilité en écrivant à [{$k['email']}](mailto:{$k['email']}). Vous pouvez aussi saisir la CNIL (www.cnil.fr).\n\n"
        . "Dernière mise à jour : " . date_fr_long(PRIVACY_UPDATED) . '.');
}
function date_fr_long(string $ymd): string {
    $m = ['', 'janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
    [$y, $mo, $d] = array_map('intval', explode('-', $ymd));
    return ($d === 1 ? '1er' : $d) . ' ' . $m[$mo] . ' ' . $y;
}
