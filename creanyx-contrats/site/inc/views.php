<?php
// Pages construites à partir des données : fiche spectacle, fiche imprimable (PDF), plan du site, sitemap.xml.

declare(strict_types=1);

function offer_facts(array $o): array {
    $x = $o['extra']; $f = []; $fmt = offer_format($o);
    if (!empty($x['duree'])) $f[] = ['Durée', mb_strtoupper(mb_substr($x['duree'], 0, 1)) . mb_substr($x['duree'], 1)];
    if (isset(FORMATS[$fmt])) $f[] = ['Format', FORMATS[$fmt]];
    if (!empty($x['lieu']) && isset(LIEUX[$x['lieu']])) $f[] = ['Lieu', LIEUX[$x['lieu']]];
    if (!empty($x['public'])) $f[] = ['Public', $x['public']];
    if (!empty($x['jauge'])) $f[] = ['Jauge', $x['jauge']];
    if (!empty($x['nbArtistes'])) $f[] = ['Artistes', is_numeric($x['nbArtistes']) ? $x['nbArtistes'] . ' artiste' . ($x['nbArtistes'] > 1 ? 's' : '') : $x['nbArtistes']];
    // La compagnie reste interne (devis, contrats) : jamais affichée en public.
    return $f;
}

/** Encadré « Pourquoi passer par CREANYX ? » (fiches spectacle et page /spectacles/). */
function why_creanyx(): string {
    $pts = ['Un seul interlocuteur, de la demande au jour J', 'Une seule facture, quel que soit le nombre d\'artistes',
        'Producteur licencié (licences d\'entrepreneur de spectacles 2 et 3) : contrats, déclarations et paie des artistes pris en charge',
        'Assurance et logistique (voyages, repas, hébergement) incluses dans le devis', 'Devis en ligne immédiat'];
    return section('Pourquoi passer par CREANYX ?', '', '<ul class="list">' . implode('', array_map(fn($p) => '<li>' . e($p) . '</li>', $pts)) . '</ul>', 'fond');
}

/** Texte de la fiche : les lignes « ▸ » importées du site actuel deviennent des intertitres ; le premier paragraphe n'est pas répété s'il ouvre déjà la page. */
function offer_body_html(array $o, string $ouverture = ''): string {
    $t = str_replace("\r", '', offer_text($o));
    if (empty($o['extra']['texte'])) $t = preg_replace('/\n+/', "\n\n", $t); // texte importé : une ligne = un paragraphe
    [$debut, $suite] = explode("\n\n", trim($t), 2) + [1 => ''];
    if ($suite !== '' && preg_replace('/\s+/u', ' ', $debut) === $ouverture) $t = $suite;
    $t = preg_replace('/^▸\s*(.+)$/mu', '### $1', $t);
    return md($t);
}

function view_offer(array $o): void {
    $x = $o['extra']; $imgs = site_offer_images($o); $illus = offer_is_illustration($o); $slug = e($o['slug']);
    $rows = array_map(fn($f) => [e($f[0]), e($f[1])], offer_facts($o));
    if ($o['features']) $rows[] = ['Points forts', '<ul class="list">' . implode('', array_map(fn($p) => '<li>' . e($p) . '</li>', array_slice($o['features'], 0, 4))) . '</ul>'];
    if (trim((string)($x['besoins'] ?? '')) !== '') $rows[] = ['Besoins techniques', md((string)$x['besoins'])];
    $rows[] = ['Compris', 'Contrat signé en ligne, artistes déclarés, facture ou Chorus Pro. Aucun acompte.'];
    $videos = '';
    $n = 0;
    foreach ($o['videos'] as $v) {
        $emb = video_embed(is_array($v) ? (string)($v['url'] ?? '') : (string)$v, $o['title']);
        if ($emb !== '' && $n++ < 2) $videos .= $emb;
    }
    $similar = array_values(array_filter(site_shows(), fn($s) => $s['id'] !== $o['id'] && array_intersect($s['categories'], $o['categories'])));
    usort($similar, fn($a, $b) => count(array_intersect($b['categories'], $o['categories'])) <=> count(array_intersect($a['categories'], $o['categories'])));
    $similar = array_slice($similar, 0, 4);
    $ouverture = offer_accroche($o, 145);
    $body = hero([$imgs[0] ?? '', $imgs ? site_img_pos($o, $imgs[0]) : '', ''], $o['title'], '<h1>' . e($o['title']) . '</h1><p class="lead">' . e($ouverture) . '</p>'
            . '<div class="btns"><a class="btn btn-gold" href="#prix">Estimer le prix</a><button class="lien sel-btn" type="button" data-sel="' . $slug . '" data-title="' . e($o['title']) . '" aria-pressed="false">' . icon('coeur', 21) . ' <span>Ajouter à ma sélection</span></button></div>',
            ' fiche', $illus ? 'Visuel d\'illustration' : '')
        . '<section class="sec" id="prix"><div class="wrap duo"><div class="pile"><h2>Votre prix, tout de suite</h2><form class="form" action="/devis/" method="get" data-prix><input type="hidden" name="s" value="' . $slug . '">'
        . '<div class="ac"><label class="field"><span>Commune de l\'événement</span><input name="commune" placeholder="Nom ou code postal" autocomplete="off" required></label></div><label class="field"><span>Date</span><input type="date" name="date" min="' . date('Y-m-d', time() + 7 * 86400) . '"></label>'
        . '<button class="btn btn-gold" type="submit">Voir la fourchette</button><p class="note">Voyages et repas compris. Vos coordonnées ne sont demandées qu\'à la fin.</p></form></div><div>' . faits($rows) . '</div></div></section>'
        . section('Le spectacle', '', '<div class="pile"><div class="prose">' . offer_body_html($o, $ouverture) . '</div>' . $videos . '<a class="lien" href="/spectacles/' . $slug . '/fiche/" rel="nofollow">Fiche à imprimer</a></div>')
        . (count($imgs) > 1 ? section('En images', '', galerie(array_slice($imgs, 1, 8), fn($s) => site_img_pos($o, $s), $o['title']) . ($illus ? '<p class="credit-line">Visuels d\'illustration.</p>' : ''), '', '', false) : '')
        . why_creanyx()
        . ($similar ? section('Dans le même esprit', '', '<div class="rail" style="--n:4">' . implode('', array_map('offer_card', $similar)) . '</div>', '', '', false) : '');
    $ld = ['@context' => 'https://schema.org', '@type' => 'Service', 'name' => $o['title'], 'serviceType' => 'Spectacle vivant', 'description' => offer_accroche($o, 300),
        'provider' => ['@type' => 'Organization', 'name' => 'CREANYX', 'url' => site_url('/')], 'areaServed' => 'FR', 'url' => site_url('/spectacles/' . $o['slug'] . '/')];
    if ($imgs) $ld['image'] = site_url($imgs[0]);
    $crumbs = ['@context' => 'https://schema.org', '@type' => 'BreadcrumbList', 'itemListElement' => [
        ['@type' => 'ListItem', 'position' => 1, 'name' => 'Accueil', 'item' => site_url('/')],
        ['@type' => 'ListItem', 'position' => 2, 'name' => 'Spectacles', 'item' => site_url('/spectacles/')],
        ['@type' => 'ListItem', 'position' => 3, 'name' => $o['title']]]];
    layout(offer_page_title($o), offer_accroche($o, 300), $body, ['path' => '/spectacles/' . $o['slug'] . '/', 'og' => $imgs[0] ?? null, 'scene' => site_offer_color($o), 'fiche' => $o, 'colle' => true, 'jsonld' => [$ld, $crumbs]]);
}

/** Image d'une feuille à imprimer, en JPEG : un PDF garde un JPEG tel quel mais double au moins le poids d'un WebP. Sans photo, l'emblème sur la couleur de l'affiche. */
function sheet_visual(array $o, string $taille = ''): string {
    $src = site_offer_images($o)[0] ?? null;
    return '<div class="sheet-visual' . ($src ? '"' : ' sans-photo" style="background:' . e(site_offer_color($o)) . '"') . '><img src="' . e($src ? preg_replace('~^(/media/[a-f0-9]{16})\.jpg$~', "$1$taille.jpg", $src) : '/assets/img/embleme-or.png') . '" alt=""' . ($src && ($pos = site_img_pos($o, $src)) ? ' style="object-position:' . e($pos) . '"' : '') . '>' . ($src && offer_is_illustration($o) ? '<span class="legende">Visuel d\'illustration</span>' : '') . '</div>';
}

/** Fiche d'une page, prête à imprimer ou à enregistrer en PDF (pièce jointe des mailings). */
function view_offer_sheet(array $o): void {
    $x = $o['extra']; $c = site_contact(); $co = site_company();
    $facts = '';
    foreach (offer_facts($o) as [$k, $v]) $facts .= '<li><small>' . e($k) . '</small>' . e($v) . '</li>';
    $text = offer_body_html($o);
    $url = site_url('/devis/?s=' . $o['slug']);
    header('Content-Type: text/html; charset=utf-8');
    header('X-Robots-Tag: noindex');
    ob_start('typo_fr');
    ?><!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title><?= e($o['title']) ?> – fiche CREANYX</title><link rel="stylesheet" href="<?= asset('css/site.css') ?>"><script src="<?= asset('js/site.js') ?>" defer></script></head>
<body class="sheet-page"><nav class="sheet-bar" aria-label="Fiche"><a href="/spectacles/<?= e($o['slug']) ?>/">Retour à la fiche</a><button type="button" class="btn btn-gold btn-sm" data-print>Imprimer / enregistrer en PDF</button></nav><main>
<article class="sheet">
  <header class="sheet-head"><img src="/assets/img/logo-noir.png" alt="CREANYX" width="110"><p><?= e(site_cats($o['categories'], 6)) ?></p></header>
  <div class="sheet-top" style="--scene:<?= e(site_offer_color($o)) ?>"><?= sheet_visual($o) ?>
    <div class="sheet-titre"><div><h1><?= e($o['title']) ?></h1><?php if (!empty($x['accroche'])): ?><p class="lead"><?= e($x['accroche']) ?></p><?php endif; ?></div><ul class="sheet-facts"><?= $facts ?></ul></div></div>
  <div class="sheet-text prose"><?= $text ?></div>
  <?php if (!empty($x['besoins'])): ?><div class="sheet-box"><h2>Besoins techniques</h2><div class="prose"><?= md((string)$x['besoins']) ?></div></div><?php endif; ?>
  <footer class="sheet-foot"><div><strong>Votre devis en deux minutes</strong><br><?= e(preg_replace('~^https?://~', '', $url)) ?><br><?= e($c['email']) ?><?= $c['telephone'] ? '<br>' . e($c['telephone']) : '' ?></div>
    <p class="small"><?= e($co['forme'] . ' ' . $co['raisonSociale']) ?>, licences L2&nbsp;<?= e($co['licence2']) ?> et L3&nbsp;<?= e($co['licence3']) ?></p></footer>
</article></main></body></html><?php
    ob_end_flush();
}

/** Fiche fournisseur à remettre aux services achats et comptables des collectivités (imprimable en PDF). */
function view_supplier_sheet(): void {
    $c = site_company(); $k = site_contact(); $S = site_settings();
    $row = fn($label, $v) => '<li><small>' . e($label) . '</small>' . $v . '</li>';
    $docs = '';
    foreach (['Licences d\'entrepreneur de spectacles L2 et L3', 'Extrait Kbis', 'Attestation d\'assurance responsabilité civile', 'Attestation de vigilance URSSAF (moins de 6 mois)', 'Relevé d\'identité bancaire'] as $d) $docs .= '<li>' . e($d) . '</li>';
    header('Content-Type: text/html; charset=utf-8');
    header('X-Robots-Tag: noindex');
    ob_start('typo_fr');
    ?><!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>Fiche fournisseur – CREANYX</title><link rel="stylesheet" href="<?= asset('css/site.css') ?>"><script src="<?= asset('js/site.js') ?>" defer></script></head>
<body class="sheet-page"><nav class="sheet-bar" aria-label="Fiche"><a href="/collectivites/">Retour</a><button type="button" class="btn btn-gold btn-sm" data-print>Imprimer / enregistrer en PDF</button></nav><main>
<article class="sheet">
  <header class="sheet-head"><img src="/assets/img/logo-noir.png" alt="CREANYX" width="110"><p>Fiche fournisseur<br><span class="small">Mise à jour le <?= e(date_fr_long(date('Y-m-d'))) ?></span></p></header>
  <h1><?= e($c['raisonSociale']) ?></h1>
  <p class="lead">Production et diffusion de spectacles vivants. À remettre au service achats ou comptabilité pour créer CREANYX comme fournisseur.</p>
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
  <div class="sheet-box"><h2>Pièces disponibles sur demande</h2><ul class="list"><?= $docs ?></ul><p class="small">Envoyées par e-mail, toujours à jour. Pour un marché public, nous fournissons aussi les justificatifs demandés par votre règlement de consultation.</p></div>
</article></main></body></html><?php
    ob_end_flush();
}

/** Catalogue imprimable de tous les spectacles (plaquette à envoyer ou imprimer). */
function view_catalogue_sheet(): void {
    $c = site_contact(); $co = site_company(); $shows = site_shows();
    $une = img_info((string)(site_page('accueil')['blocks'][0]['image'] ?? '')); // l'affiche du moment, celle de l'accueil
    header('Content-Type: text/html; charset=utf-8');
    header('X-Robots-Tag: noindex');
    ob_start('typo_fr');
    ?><!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>Catalogue des spectacles – CREANYX</title><link rel="stylesheet" href="<?= asset('css/site.css') ?>"><script src="<?= asset('js/site.js') ?>" defer></script></head>
<body class="sheet-page"><nav class="sheet-bar" aria-label="Catalogue"><a href="/spectacles/">Retour aux spectacles</a><button type="button" class="btn btn-gold btn-sm" data-print>Imprimer / enregistrer en PDF</button></nav><main>
<article class="sheet sheet-cover"<?= $une ? ' style="--scene:' . e($une[2]) . '"' : '' ?>>
  <?php if ($une): ?><div class="ph"><img src="<?= e($une[0]) ?>" alt=""<?= $une[1] ? ' style="object-position:' . e($une[1]) . '"' : '' ?>></div><?php endif; ?>
  <div class="sheet-titre"><img src="/assets/img/embleme-or.png" alt="" width="120">
  <h1>Catalogue des spectacles <?= e(date('Y')) ?></h1>
  <p class="lead"><?= count($shows) ?> spectacles pour vos fêtes, saisons culturelles et événements : déambulations, scène, musique, magie, cirque. Un seul contrat, des artistes déclarés, une facture Chorus Pro pour les collectivités.</p>
  <p class="cover-cta">Votre estimation en deux minutes<br><strong><a href="<?= e(site_url('/devis/')) ?>"><?= e(preg_replace('~^https?://~', '', site_url('/devis/'))) ?></a></strong><br><?= e($c['email']) ?><?= $c['telephone'] ? '<br>' . e($c['telephone']) : '' ?></p>
  <p class="small"><?= e($co['forme'] . ' ' . $co['raisonSociale']) ?>, <?= e($co['ville']) ?>, licences L2&nbsp;<?= e($co['licence2']) ?> et L3&nbsp;<?= e($co['licence3']) ?></p></div>
</article>
<?php foreach (array_chunk($shows, 4) as $chunk): ?><article class="sheet sheet-cat">
<?php foreach ($chunk as $o): $facts = array_slice(offer_facts($o), 0, 4); ?>
  <section class="cat-item"><?= sheet_visual($o, '-800') ?>
    <div><h2><a href="<?= e(site_url('/spectacles/' . $o['slug'] . '/')) ?>"><?= e($o['title']) ?></a></h2><p class="offer-cats"><?= e(site_cats($o['categories'], 6)) ?></p><p><?= e(offer_accroche($o, 190)) ?></p>
    <?php if ($facts): ?><ul class="sheet-facts"><?php foreach ($facts as [$k, $v]): ?><li><small><?= e($k) ?></small><?= e($v) ?></li><?php endforeach; ?></ul><?php endif; ?>
    <p class="small"><a href="<?= e(site_url('/spectacles/' . $o['slug'] . '/')) ?>"><?= e(preg_replace('~^https?://~', '', site_url('/spectacles/' . $o['slug'] . '/'))) ?></a></p></div></section>
<?php endforeach; ?></article>
<?php endforeach; ?></main></body></html><?php
    ob_end_flush();
}

function site_all_urls(): array {
    $u = [];
    foreach (site_pages_all() as $p) {
        if ($p['status'] !== 'publie' || str_starts_with($p['slug'], 'c/') || $p['slug'] === 'ma-selection') continue;
        $u[] = ['loc' => $p['slug'] === 'accueil' ? '/' : '/' . $p['slug'] . '/', 'title' => $p['title'], 'group' => $p['group'], 'lastmod' => $p['updated_at']];
    }
    if ($a = site_articles()) $u[] = ['loc' => '/actualites/', 'title' => 'Actualités', 'group' => 'Pages', 'lastmod' => $a[0]['date']];
    foreach (site_shows() as $o) $u[] = ['loc' => '/spectacles/' . $o['slug'] . '/', 'title' => $o['title'], 'group' => 'Fiches spectacles', 'lastmod' => $o['updated_at']];
    return $u;
}
/** Liste des articles parus ; la page n'existe pas tant qu'il n'y en a aucun. */
function view_actualites(): void {
    $a = site_articles(); if (!$a) site_404();
    render_page(['slug' => 'actualites', 'title' => 'Actualités', 'description' => 'Les dernières nouvelles de CREANYX : spectacles, feux d\'artifice, costumes et conseils pour vos fêtes.', 'blocks' => [
        ['type' => 'hero', 'title' => 'Actualités', 'text' => '', 'image' => '', 'buttons' => []],
        ['type' => 'doors', 'title' => '', 'style' => 'photos', 'items' => array_map(fn($p) => ['title' => $p['title'], 'text' => date_fr_long($p['date']) . '. ' . $p['text'], 'href' => '/' . $p['slug'] . '/', 'image' => $p['image']], $a)],
    ]]);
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
    $h = tete('<h1>Plan du site</h1>') . '<section class="sec"><div class="wrap plan">';
    foreach ($g as $name => $items) $h .= '<div><h2>' . e($name) . '</h2><ul>' . implode('', array_map(fn($x) => '<li><a href="' . e($x['loc']) . '">' . e(site_vars($x['title'])) . '</a></li>', $items)) . '</ul></div>';
    layout('Plan du site | CREANYX', 'Toutes les pages du site CREANYX.', $h . '</div></section>', ['path' => '/plan-du-site/']);
}
