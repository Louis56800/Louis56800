<?php
// Pages construites à partir des données : fiche spectacle, fiche imprimable (PDF), plan du site, sitemap.xml.

declare(strict_types=1);

function offer_facts(array $o): array {
    $x = $o['extra']; $f = [];
    if (!empty($x['duree'])) $f[] = ['horloge', 'Durée', $x['duree']];
    $fmt = $x['format'] ?? '';
    if ($fmt === '' && in_array('Déambulation', $o['categories'], true)) $fmt = in_array('Scène', $o['categories'], true) ? 'les-deux' : 'deambulation';
    if (isset(FORMATS[$fmt])) $f[] = ['scene', 'Format', FORMATS[$fmt]];
    if (!empty($x['lieu']) && isset(LIEUX[$x['lieu']])) $f[] = ['lieu', 'Lieu', LIEUX[$x['lieu']]];
    if (!empty($x['public'])) $f[] = ['public', 'Public', $x['public']];
    if (!empty($x['jauge'])) $f[] = ['groupe', 'Jauge', $x['jauge']];
    if (!empty($x['nbArtistes'])) $f[] = ['groupe', 'Artistes', is_numeric($x['nbArtistes']) ? $x['nbArtistes'] . ' artiste' . ($x['nbArtistes'] > 1 ? 's' : '') : $x['nbArtistes']];
    if (!empty($x['compagnie'])) $f[] = ['etoile', 'Compagnie', $x['compagnie'] . (($x['production'] ?? '') === 'production' ? ' · production CREANYX' : '')];
    return $f;
}

/** Texte de la fiche : les lignes « ▸ » importées du site actuel deviennent des intertitres. */
function offer_body_html(array $o): string {
    $t = str_replace("\r", '', offer_text($o));
    if (empty($o['extra']['texte'])) $t = preg_replace('/\n+/', "\n\n", $t); // texte importé : une ligne = un paragraphe
    $t = preg_replace('/^▸\s*(.+)$/mu', '### $1', $t);
    return md($t);
}

function view_offer(array $o): void {
    $x = $o['extra'];
    $imgs = site_offer_images($o);
    $illus = offer_is_illustration($o);
    $facts = '';
    foreach (offer_facts($o) as [$ic, $k, $v]) $facts .= '<li>' . icon($ic, 20) . '<span><small>' . e($k) . '</small>' . e($v) . '</span></li>';
    $gallery = '';
    foreach (array_slice($imgs, 1, 8) as $s) $gallery .= '<a href="' . e($s) . '" class="g-item" data-lightbox>' . img_tag($s, $o['title']) . '</a>';
    $videos = '';
    $n = 0;
    foreach ($o['videos'] as $v) {
        $emb = video_embed(is_array($v) ? (string)($v['url'] ?? '') : (string)$v, $o['title']);
        if ($emb !== '' && $n++ < 2) $videos .= $emb;
    }
    $similar = array_values(array_filter(site_shows(), fn($s) => $s['id'] !== $o['id'] && array_intersect($s['categories'], $o['categories'])));
    usort($similar, fn($a, $b) => count(array_intersect($b['categories'], $o['categories'])) <=> count(array_intersect($a['categories'], $o['categories'])));
    $sim = implode('', array_map(fn($s) => offer_card($s), array_slice($similar, 0, 3)));
    $besoins = trim((string)($x['besoins'] ?? ''));
    $accroche = trim((string)($x['accroche'] ?? ''));
    $mainVisual = $imgs ? '<figure class="offer-visual">' . img_tag($imgs[0], $o['title'], '', false) . ($illus ? '<figcaption class="credit">Visuel d\'illustration</figcaption>' : '') . '</figure>'
        : '<figure class="offer-visual is-poster">' . poster_svg($o) . '<figcaption class="credit">Visuel d\'illustration</figcaption></figure>';
    $body = '<nav class="crumbs wrap" aria-label="Fil d\'Ariane"><a href="/">Accueil</a> › <a href="/spectacles/">Spectacles</a> › <span>' . e($o['title']) . '</span></nav>'
        . '<section class="offer-hero"><div class="wrap offer-grid">' . $mainVisual
        . '<div class="offer-head"><p class="kicker">' . e(implode(' · ', $o['categories'])) . '</p><h1>' . e($o['title']) . '</h1>'
        . ($accroche ? '<p class="lead">' . e($accroche) . '</p>' : '')
        . ($facts ? '<ul class="offer-facts">' . $facts . '</ul>' : '')
        . ($o['features'] ? '<ul class="offer-points">' . implode('', array_map(fn($p) => '<li>' . icon('check', 18) . e($p) . '</li>', array_slice($o['features'], 0, 4))) . '</ul>' : '')
        . '<div class="btns"><a class="btn btn-gold" href="/devis/?s=' . e($o['slug']) . '">Créer mon devis</a>'
        . '<button class="btn btn-line sel-btn sel-btn-wide" type="button" data-sel="' . e($o['slug']) . '" data-title="' . e($o['title']) . '" aria-pressed="false">' . icon('coeur', 18) . ' <span>Ajouter à ma sélection</span></button></div>'
        . '<p class="small offer-pdf"><a href="/spectacles/' . e($o['slug']) . '/fiche/" rel="nofollow">' . icon('pdf', 18) . ' Fiche à imprimer ou à enregistrer en PDF</a></p></div></div></section>'
        . '<section class="sec"><div class="wrap offer-body"><div class="prose">' . offer_body_html($o) . $videos . '</div>'
        . '<aside class="offer-aside">'
        . ($besoins ? '<div class="box"><h2>Besoins techniques</h2><div class="prose">' . md($besoins) . '</div></div>' : '')
        . '<div class="box box-gold"><h2>Prix et disponibilité</h2><p>Indiquez la date et la commune : la fourchette de prix, voyages et repas compris, s\'affiche aussitôt.</p><a class="btn btn-gold btn-block" href="/devis/?s=' . e($o['slug']) . '">Estimer le prix</a></div>'
        . '<div class="box"><h2>Ce qui est compris</h2><ul class="list check"><li>Contrat de cession signé en ligne</li><li>Artistes déclarés par CREANYX</li><li>Facture Chorus Pro pour les collectivités</li><li>Aucun acompte</li></ul></div>'
        . '</aside></div></section>'
        . ($gallery ? '<section class="sec"><div class="wrap"><h2 class="sec-title">En images</h2><div class="gallery">' . $gallery . '</div>' . ($illus ? '<p class="credit-line">Visuels d\'illustration.</p>' : '') . '</div></section>' : '')
        . ($sim ? '<section class="sec sec-alt"><div class="wrap"><h2 class="sec-title">Dans le même esprit</h2><div class="grid-offers">' . $sim . '</div></div></section>' : '');
    $ld = ['@context' => 'https://schema.org', '@type' => 'Service', 'name' => $o['title'], 'serviceType' => 'Spectacle vivant', 'description' => offer_accroche($o, 300),
        'provider' => ['@type' => 'Organization', 'name' => 'CREANYX', 'url' => site_url('/')], 'areaServed' => 'FR', 'url' => site_url('/spectacles/' . $o['slug'] . '/')];
    if ($imgs) $ld['image'] = site_url($imgs[0]);
    $crumbs = ['@context' => 'https://schema.org', '@type' => 'BreadcrumbList', 'itemListElement' => [
        ['@type' => 'ListItem', 'position' => 1, 'name' => 'Accueil', 'item' => site_url('/')],
        ['@type' => 'ListItem', 'position' => 2, 'name' => 'Spectacles', 'item' => site_url('/spectacles/')],
        ['@type' => 'ListItem', 'position' => 3, 'name' => $o['title']]]];
    layout($o['title'] . ' – spectacle | CREANYX', offer_accroche($o, 300), $body, ['path' => '/spectacles/' . $o['slug'] . '/', 'og' => $imgs[0] ?? '/visuel/' . $o['slug'] . '.svg', 'jsonld' => [$ld, $crumbs]]);
}

/** Fiche d'une page, prête à imprimer ou à enregistrer en PDF (pièce jointe des mailings). */
function view_offer_sheet(array $o): void {
    $x = $o['extra']; $imgs = site_offer_images($o); $c = site_contact(); $co = site_company();
    $facts = '';
    foreach (offer_facts($o) as [$ic, $k, $v]) $facts .= '<li><small>' . e($k) . '</small>' . e($v) . '</li>';
    $visual = $imgs ? '<img src="' . e($imgs[0]) . '" alt="">' : poster_svg($o);
    $text = offer_body_html($o);
    $url = site_url('/devis/?s=' . $o['slug']);
    header('Content-Type: text/html; charset=utf-8');
    header('X-Robots-Tag: noindex');
    ?><!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title><?= e($o['title']) ?> – fiche CREANYX</title><link rel="stylesheet" href="<?= asset('css/site.css') ?>"><script src="<?= asset('js/site.js') ?>" defer></script></head>
<body class="sheet-page"><div class="sheet-bar"><a href="/spectacles/<?= e($o['slug']) ?>/">← Retour à la fiche</a><button type="button" class="btn btn-gold btn-sm" data-print>Imprimer / enregistrer en PDF</button></div>
<article class="sheet">
  <header class="sheet-head"><img src="/assets/img/logo-noir.png" alt="CREANYX" width="110"><p><?= e(implode(' · ', $o['categories'])) ?></p></header>
  <div class="sheet-top"><div class="sheet-visual"><?= $visual ?><?php if (!$imgs || offer_is_illustration($o)): ?><span class="credit">Visuel d'illustration</span><?php endif; ?></div>
    <div><h1><?= e($o['title']) ?></h1><?php if (!empty($x['accroche'])): ?><p class="lead"><?= e($x['accroche']) ?></p><?php endif; ?><ul class="sheet-facts"><?= $facts ?></ul></div></div>
  <div class="sheet-text prose"><?= $text ?></div>
  <?php if (!empty($x['besoins'])): ?><div class="sheet-box"><h2>Besoins techniques</h2><div class="prose"><?= md((string)$x['besoins']) ?></div></div><?php endif; ?>
  <footer class="sheet-foot"><div><strong>Votre devis en deux minutes</strong><br><?= e(preg_replace('~^https?://~', '', $url)) ?><br><?= e($c['email']) ?><?= $c['telephone'] ? ' · ' . e($c['telephone']) : '' ?></div>
    <div class="small"><?= e($co['forme'] . ' ' . $co['raisonSociale']) ?> · Licences L2 <?= e($co['licence2']) ?> · L3 <?= e($co['licence3']) ?></div></footer>
</article></body></html><?php
}

function site_all_urls(): array {
    $u = [];
    foreach (site_pages_all() as $p) {
        if ($p['status'] !== 'publie' || str_starts_with($p['slug'], 'c/') || $p['slug'] === 'ma-selection') continue;
        $u[] = ['loc' => $p['slug'] === 'accueil' ? '/' : '/' . $p['slug'] . '/', 'title' => $p['title'], 'group' => $p['group'], 'lastmod' => $p['updated_at']];
    }
    foreach (site_shows() as $o) $u[] = ['loc' => '/spectacles/' . $o['slug'] . '/', 'title' => $o['title'], 'group' => 'Fiches spectacles', 'lastmod' => $o['updated_at']];
    return $u;
}
function view_sitemap(): void {
    header('Content-Type: application/xml; charset=utf-8');
    echo '<?xml version="1.0" encoding="UTF-8"?>' . "\n" . '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">';
    foreach (site_all_urls() as $x) echo '<url><loc>' . e(site_url($x['loc'])) . '</loc>' . ($x['lastmod'] ? '<lastmod>' . e(substr($x['lastmod'], 0, 10)) . '</lastmod>' : '') . '</url>';
    echo '</urlset>';
}
function view_plan(): void {
    $g = [];
    foreach (site_all_urls() as $x) $g[$x['group']][] = $x;
    $h = '<section class="hero hero-page">' . burst_svg('burst') . '<div class="wrap hero-in"><div class="hero-text"><h1>Plan du site</h1></div></div></section><section class="sec"><div class="wrap plan">';
    foreach ($g as $name => $items) $h .= '<div><h2>' . e($name) . '</h2><ul>' . implode('', array_map(fn($x) => '<li><a href="' . e($x['loc']) . '">' . e(site_vars($x['title'])) . '</a></li>', $items)) . '</ul></div>';
    layout('Plan du site | CREANYX', 'Toutes les pages du site CREANYX.', $h . '</div></section>', ['path' => '/plan-du-site/']);
}
