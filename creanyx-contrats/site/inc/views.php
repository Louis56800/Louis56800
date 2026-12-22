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
    // La compagnie reste interne (devis, contrats) : jamais affichée en public.
    return $f;
}

/** Encadré « Pourquoi passer par CREANYX ? » (fiches spectacle et page /spectacles/). */
function why_creanyx(): string {
    $pts = ['Un seul interlocuteur, de la demande au jour J', 'Une seule facture, quel que soit le nombre d\'artistes',
        'Producteur licencié (licences d\'entrepreneur de spectacles 2 et 3) : contrats, déclarations et paie des artistes pris en charge',
        'Assurance et logistique (voyages, repas, hébergement) incluses dans le devis', 'Devis en ligne immédiat'];
    return '<div class="why"><h2>Pourquoi passer par CREANYX ?</h2><ul class="list check">' . implode('', array_map(fn($p) => '<li>' . e($p) . '</li>', $pts)) . '</ul></div>';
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
    foreach (array_slice($imgs, 1, 8) as $s) $gallery .= '<a href="' . e($s) . '" class="g-item" data-lightbox>' . img_tag($s, $o['title'], '', true, '', site_img_pos($o, $s)) . '</a>';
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
    $mainVisual = $imgs ? '<figure class="offer-visual">' . img_tag($imgs[0], $o['title'], '', false, '(max-width: 900px) 100vw, 50vw', site_img_pos($o, $imgs[0])) . ($illus ? '<figcaption class="credit">Visuel d\'illustration</figcaption>' : '') . '</figure>'
        : '<figure class="offer-visual is-poster">' . poster_svg($o) . '<figcaption class="credit">Visuel d\'illustration</figcaption></figure>';
    $body = '<nav class="crumbs wrap" aria-label="Fil d\'Ariane"><a href="/">Accueil</a> › <a href="/spectacles/">Spectacles</a> › <span>' . e($o['title']) . '</span></nav>'
        . '<section class="offer-hero"><div class="wrap offer-grid">' . $mainVisual
        . '<div class="offer-head"><h1>' . e($o['title']) . '</h1><p class="offer-cats">' . e(site_cats($o['categories'], 6)) . '</p>'
        . ($accroche ? '<p class="lead">' . e($accroche) . '</p>' : '')
        . ($facts ? '<ul class="offer-facts">' . $facts . '</ul>' : '')
        . ($o['features'] ? '<ul class="offer-points">' . implode('', array_map(fn($p) => '<li>' . icon('check', 18) . e($p) . '</li>', array_slice($o['features'], 0, 4))) . '</ul>' : '')
        . '<div class="btns"><a class="btn btn-gold" href="/devis/?s=' . e($o['slug']) . '">Créer mon devis</a>'
        . '<button class="btn btn-line sel-btn sel-btn-wide" type="button" data-sel="' . e($o['slug']) . '" data-title="' . e($o['title']) . '" aria-pressed="false">' . icon('coeur', 18) . ' <span>Ajouter à ma sélection</span></button></div>'
        . why_creanyx()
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
    layout(offer_page_title($o), offer_accroche($o, 300), $body, ['path' => '/spectacles/' . $o['slug'] . '/', 'og' => $imgs[0] ?? '/visuel/' . $o['slug'] . '.svg', 'jsonld' => [$ld, $crumbs]]);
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
<body class="sheet-page"><nav class="sheet-bar" aria-label="Fiche"><a href="/spectacles/<?= e($o['slug']) ?>/">Retour à la fiche</a><button type="button" class="btn btn-gold btn-sm" data-print>Imprimer / enregistrer en PDF</button></nav><main>
<article class="sheet">
  <header class="sheet-head"><img src="/assets/img/logo-noir.png" alt="CREANYX" width="110"><p><?= e(site_cats($o['categories'], 6)) ?></p></header>
  <div class="sheet-top"><div class="sheet-visual"><?= $visual ?><?php if (!$imgs || offer_is_illustration($o)): ?><span class="credit">Visuel d'illustration</span><?php endif; ?></div>
    <div><h1><?= e($o['title']) ?></h1><?php if (!empty($x['accroche'])): ?><p class="lead"><?= e($x['accroche']) ?></p><?php endif; ?><ul class="sheet-facts"><?= $facts ?></ul></div></div>
  <div class="sheet-text prose"><?= $text ?></div>
  <?php if (!empty($x['besoins'])): ?><div class="sheet-box"><h2>Besoins techniques</h2><div class="prose"><?= md((string)$x['besoins']) ?></div></div><?php endif; ?>
  <footer class="sheet-foot"><div><strong>Votre devis en deux minutes</strong><br><?= e(preg_replace('~^https?://~', '', $url)) ?><br><?= e($c['email']) ?><?= $c['telephone'] ? ' · ' . e($c['telephone']) : '' ?></div>
    <div class="small"><?= e($co['forme'] . ' ' . $co['raisonSociale']) ?>, licences L2 <?= e($co['licence2']) ?> et L3 <?= e($co['licence3']) ?></div></footer>
</article></main></body></html><?php
}

/** Fiche fournisseur à remettre aux services achats et comptables des collectivités (imprimable en PDF). */
function view_supplier_sheet(): void {
    $c = site_company(); $k = site_contact(); $S = site_settings();
    $row = fn($label, $v) => '<li><small>' . e($label) . '</small>' . $v . '</li>';
    $docs = '';
    foreach (['Licences d\'entrepreneur de spectacles L2 et L3', 'Extrait Kbis', 'Attestation d\'assurance responsabilité civile', 'Attestation de vigilance URSSAF (moins de 6 mois)', 'Relevé d\'identité bancaire'] as $d) $docs .= '<li>' . e($d) . '</li>';
    header('Content-Type: text/html; charset=utf-8');
    header('X-Robots-Tag: noindex');
    ?><!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>Fiche fournisseur – CREANYX</title><link rel="stylesheet" href="<?= asset('css/site.css') ?>"><script src="<?= asset('js/site.js') ?>" defer></script></head>
<body class="sheet-page"><nav class="sheet-bar" aria-label="Fiche"><a href="/collectivites/">Retour</a><button type="button" class="btn btn-gold btn-sm" data-print>Imprimer / enregistrer en PDF</button></nav><main>
<article class="sheet">
  <header class="sheet-head"><img src="/assets/img/logo-noir.png" alt="CREANYX" width="110"><p>Fiche fournisseur</p></header>
  <h1><?= e($c['raisonSociale']) ?></h1>
  <p class="lead">Production et diffusion de spectacles vivants – à remettre au service achats ou comptabilité pour créer CREANYX comme fournisseur.</p>
  <div class="sheet-box"><h2>Identité</h2><ul class="sheet-facts">
    <?= $row('Raison sociale', e($c['forme'] . ' ' . $c['raisonSociale'])) ?><?= $row('Siège', e($c['adresse'] . ', ' . $c['cp'] . ' ' . $c['ville'])) ?>
    <?= $row('SIRET (identifiant Chorus Pro)', e($c['siret'])) ?><?= $row('RCS et code APE', e($c['rcs'] . ', ' . $c['ape'] . ' (arts du spectacle vivant)')) ?>
    <?= $row('Représentant légal', e($c['president'] . ', président')) ?><?= $row('TVA', e($c['mentionTVA'])) ?>
    <?= $row('Licence L2 (producteur)', e($c['licence2'])) ?><?= $row('Licence L3 (diffuseur)', e($c['licence3'])) ?>
  </ul></div>
  <div class="sheet-box"><h2>Contact</h2><ul class="sheet-facts">
    <?= $row('E-mail', e($k['email'])) ?><?= $row('Téléphone', $k['telephone'] ? e($k['telephone']) : md('[[à compléter]]', true)) ?>
    <?= $row('Site', e(preg_replace('~^https?://~', '', site_url('/')))) ?><?= $row('Délai de réponse', e($S['delaiReponse'])) ?>
  </ul></div>
  <div class="sheet-box"><h2>Facturation et paiement</h2><div class="prose"><?= md("- **Aucun acompte** demandé.\n- Collectivités : facture déposée sur **Chorus Pro** (indiquez-nous le code service et le numéro d'engagement), paiement par mandat administratif dans le délai global de 30 jours.\n- Autres clients : virement à 30 jours après la représentation, sur facture.\n- Un contrat de cession est signé pour chaque date, en ligne et en deux minutes.") ?></div></div>
  <div class="sheet-box"><h2>Pièces disponibles sur demande</h2><ul class="prose"><?= $docs ?></ul><p class="small">Envoyées par e-mail, toujours à jour. Pour un marché public, nous fournissons aussi les justificatifs demandés par votre règlement de consultation.</p></div>
  <footer class="sheet-foot"><div><strong>Votre devis en deux minutes</strong><br><?= e(preg_replace('~^https?://~', '', site_url('/devis/'))) ?></div>
    <div class="small">Fiche mise à jour le <?= e(date_fr_long(date('Y-m-d'))) ?></div></footer>
</article></main></body></html><?php
}

/** Catalogue imprimable de tous les spectacles (plaquette à envoyer ou imprimer). */
function view_catalogue_sheet(): void {
    $c = site_contact(); $co = site_company(); $shows = site_shows();
    header('Content-Type: text/html; charset=utf-8');
    header('X-Robots-Tag: noindex');
    ?><!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>Catalogue des spectacles – CREANYX</title><link rel="stylesheet" href="<?= asset('css/site.css') ?>"><script src="<?= asset('js/site.js') ?>" defer></script></head>
<body class="sheet-page"><nav class="sheet-bar" aria-label="Catalogue"><a href="/spectacles/">Retour aux spectacles</a><button type="button" class="btn btn-gold btn-sm" data-print>Imprimer / enregistrer en PDF</button></nav><main>
<article class="sheet sheet-cover">
  <img src="/assets/img/embleme-or.png" alt="" width="120">
  <h1>Catalogue des spectacles <?= e(date('Y')) ?></h1>
  <p class="lead"><?= count($shows) ?> spectacles pour vos fêtes, saisons culturelles et événements : déambulations, scène, musique, magie, cirque. Un seul contrat, des artistes déclarés, une facture Chorus Pro pour les collectivités.</p>
  <p class="cover-cta">Votre estimation en deux minutes<br><strong><a href="<?= e(site_url('/devis/')) ?>"><?= e(preg_replace('~^https?://~', '', site_url('/devis/'))) ?></a></strong><br><?= e($c['email']) ?><?= $c['telephone'] ? ' · ' . e($c['telephone']) : '' ?></p>
  <p class="small"><?= e($co['forme'] . ' ' . $co['raisonSociale']) ?>, <?= e($co['ville']) ?>, licences L2 <?= e($co['licence2']) ?> et L3 <?= e($co['licence3']) ?></p>
</article>
<?php foreach (array_chunk($shows, 4) as $chunk): ?><article class="sheet sheet-cat">
<?php foreach ($chunk as $o): $imgs = site_offer_images($o); $facts = array_slice(offer_facts($o), 0, 4); ?>
  <section class="cat-item"><div class="sheet-visual"><?= $imgs ? '<img src="' . e($imgs[0]) . '" alt="">' : poster_svg($o) ?><?php if (!$imgs || offer_is_illustration($o)): ?><span class="credit">Visuel d'illustration</span><?php endif; ?></div>
    <div><h2><a href="<?= e(site_url('/spectacles/' . $o['slug'] . '/')) ?>"><?= e($o['title']) ?></a></h2><p class="offer-cats"><?= e(site_cats($o['categories'], 6)) ?></p><p><?= e(offer_accroche($o, 260)) ?></p>
    <?php if ($facts): ?><ul class="sheet-facts"><?php foreach ($facts as [$ic, $k, $v]): ?><li><small><?= e($k) ?></small><?= e($v) ?></li><?php endforeach; ?></ul><?php endif; ?>
    <p class="small">Fiche complète : <a href="<?= e(site_url('/spectacles/' . $o['slug'] . '/')) ?>"><?= e(preg_replace('~^https?://~', '', site_url('/spectacles/' . $o['slug'] . '/'))) ?></a></p></div></section>
<?php endforeach; ?></article>
<?php endforeach; ?></main></body></html><?php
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
/** Résumé du site pour les assistants IA (format llms.txt), tenu à jour depuis les pages et le catalogue. */
function view_llms(): void {
    header('Content-Type: text/plain; charset=utf-8');
    $sum = [];
    foreach (site_shows() as $o) $sum['/spectacles/' . $o['slug'] . '/'] = mb_strimwidth(trim(preg_replace('/\s+/u', ' ', strip_tags($o['summary'] ?? ''))), 0, 220, '…');
    $g = [];
    foreach (site_all_urls() as $x) $g[$x['group']][] = '- [' . site_vars($x['title']) . '](' . site_url($x['loc']) . ')' . (!empty($sum[$x['loc']]) ? ' : ' . $sum[$x['loc']] : '');
    $out = "# CREANYX\n\n> " . site_vars(site_default_pages()['accueil']['description']) . "\n";
    foreach ($g as $name => $lines) $out .= "\n## $name\n\n" . implode("\n", $lines) . "\n";
    echo $out;
}
/** Titre Google d'une fiche : nom + catégories (mots recherchés), sans dépasser ~70 caractères. */
function offer_page_title(array $o): string {
    $cats = array_map(fn($c) => mb_strtolower($c), array_slice($o['categories'] ?? [], 0, 3));
    for ($n = count($cats); $n >= 0; $n--) {
        $t = $o['title'] . ' – spectacle' . ($n ? ' ' . implode(', ', array_slice($cats, 0, $n)) : '') . ' | CREANYX';
        if (mb_strlen($t) <= 70 || $n === 0) return $t;
    }
}
function view_plan(): void {
    $g = [];
    foreach (site_all_urls() as $x) $g[$x['group']][] = $x;
    $h = '<section class="hero hero-page">' . burst_svg('burst') . '<div class="wrap hero-in"><div class="hero-text"><h1>Plan du site</h1></div></div></section><section class="sec"><div class="wrap plan">';
    foreach ($g as $name => $items) $h .= '<div><h2>' . e($name) . '</h2><ul>' . implode('', array_map(fn($x) => '<li><a href="' . e($x['loc']) . '">' . e(site_vars($x['title'])) . '</a></li>', $items)) . '</ul></div>';
    layout('Plan du site | CREANYX', 'Toutes les pages du site CREANYX.', $h . '</div></section>', ['path' => '/plan-du-site/']);
}
