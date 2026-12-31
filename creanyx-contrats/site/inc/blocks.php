<?php
// Rendu des blocs de page (types définis dans lib/site.php, SITE_BLOCKS).

declare(strict_types=1);

/** Boutons : l'or pour l'action principale ; la seconde devient un lien, ou un bouton au trait si elle est seule. */
function buttons(array $btns): string {
    if (!$btns) return '';
    $or = (bool)array_filter($btns, fn($b) => ($b['style'] ?? '') !== 'secondaire');
    $h = '<div class="btns">';
    // Le catalogue à imprimer et les PDF s'ouvrent dans un nouvel onglet ; un fichier Word se télécharge (le serveur l'annonce comme du texte).
    foreach ($btns as $b) $h .= '<a class="' . (($b['style'] ?? '') !== 'secondaire' ? 'btn btn-gold' : ($or ? 'lien' : 'btn btn-line')) . '" href="' . e($b['href'] ?: '#') . '"'
        . (preg_match('~^/spectacles/catalogue/|\.pdf$~', (string)$b['href']) ? ' target="_blank" rel="noopener"' : (str_ends_with((string)$b['href'], '.docx') ? ' download' : '')) . '>' . e(site_vars($b['label'])) . '</a>';
    return $h . '</div>';
}
/** Catégories en clair : « Déambulation, historique, jeunesse ». */
function site_cats(array $c, int $n = 3): string {
    $t = implode(', ', array_slice($c, 0, $n));
    return mb_strtoupper(mb_substr($t, 0, 1)) . mb_strtolower(mb_substr($t, 1));
}
function block_title(string $t, string $tag = 'h2'): string { return $t !== '' ? "<$tag>" . md($t, true) . "</$tag>" : ''; }
/** Une section. « duo » : sur ordinateur, le titre à gauche et le contenu à droite. */
function section(string $title, string $intro, string $html, string $fond = '', string $id = '', bool $duo = true): string {
    $t = block_title($title) . ($intro !== '' ? '<p class="sec-intro">' . md($intro, true) . '</p>' : '');
    return '<section class="sec' . ($fond !== '' ? " $fond" : '') . '"' . ($id !== '' ? " id=\"$id\"" : '') . '><div class="wrap' . ($duo && $t !== '' ? ' duo' : '') . '">'
        . ($t !== '' ? "<div class=\"sec-h\">$t</div>" : '') . "<div>$html</div></div></section>";
}
/** Haut d'une page sans photo : le titre sur papier. */
function tete(string $html): string { return '<section class="tete"><div class="wrap">' . $html . '</div></section>'; }
/** Liste de faits : un intitulé et sa phrase, séparés par un filet. Textes déjà échappés. */
function faits(array $rows, string $class = ''): string {
    return '<dl class="faits' . $class . '">' . implode('', array_map(fn($r) => "<div><dt>$r[0]</dt><dd>$r[1]</dd></div>", $rows)) . '</dl>';
}
/** Affiche : un carré de photo, un rectangle de titre de la couleur de la photo. */
function affiche(string $href, string $ph, string $titre, string $sous, string $couleur, string $attr = 'class="aff"', string $plus = '', string $h = 'h3'): string {
    return "<article $attr style=\"--c:" . e($couleur) . '"><a href="' . e($href) . "\">$ph<div class=\"t\"><$h>" . e($titre) . "</$h>" . ($sous !== '' ? '<small>' . e($sous) . '</small>' : '') . "</div></a>$plus</article>";
}

/** Nombre de colonnes sur ordinateur : celui qui laisse le moins de places vides sur la dernière ligne ; à égalité, le premier proposé. */
function colonnes(int $k, array $choix): int {
    $vides = array_map(fn($c) => ($c - $k % $c) % $c, $choix);
    return $choix[array_search(min($vides), $vides)];
}

/** Grille d'affiches ; sur téléphone, la dernière d'une liste impaire prend toute la largeur. */
function grille(array $cartes): string {
    $k = count($cartes); $n = colonnes($k, [4, 5, 6]);
    if ($k % 2) $cartes[$k - 1] = preg_replace('/class="aff\b/', '$0 large', $cartes[$k - 1], 1);
    return "<div class=\"grid-offers col-$n\">" . implode('', $cartes) . '</div>';
}

function render_block(array $b, int $i, array $page): string {
    $fn = 'block_' . $b['type'];
    if (!function_exists($fn)) return '';
    return $fn($b, $i, $page);
}

/** Affiche d'ouverture : la photo et le panneau de sa couleur ; sans image, un titre sur papier. */
function block_hero(array $b, int $i): string {
    $h = $i === 0 ? 'h1' : 'h2';
    $tx = "<$h>" . md($b['title'], true) . "</$h>" . ($b['text'] ? '<p class="lead">' . md($b['text'], true) . '</p>' : '') . buttons($b['buttons'] ?? []);
    $im = img_info($b['image'] ?? '');
    return $im ? hero($im, '', $tx) : tete($tx);
}
/** $im : [adresse, cadrage, couleur] (img_info), adresse vide sans photo. Une petite photo garde sa taille nette sur ordinateur. */
function hero(array $im, string $alt, string $tx, string $class = '', string $legende = ''): string {
    $w = img_size($im[0])[0] ?? 0;
    if (isset(SITE_PHOTO_CREDITS[basename($im[0], '.jpg')])) $legende = 'Photo d\'illustration';
    return '<section class="hero' . $class . '"><div class="ph' . ($im[0] === '' ? ' sans-photo"><img src="/assets/img/embleme-or.png" alt="" width="240" height="121">' : ($w && $w < 800 ? ' petite' : '') . '">') . img_tag($im[0], $alt, '', false, '(min-width: 900px) 62vw, 90vw', $im[1])
        . ($legende !== '' ? '<span class="legende">' . $legende . '</span>' : '') . '</div><div class="tx">' . $tx . '</div></section>';
}

function block_doors(array $b, int $i, array $page): string {
    $style = $b['style'] ?? ''; $h = ''; $n = $b['title'] === '' ? 'h2' : 'h3';
    foreach ($b['items'] as $it) {
        $im = $style === 'liens' ? null : img_info($it['image'] ?? ''); $t = site_vars($it['title']); $x = $it['text'] ?? '';
        if ($style === 'affiches') $h .= affiche($it['href'], '<div class="ph' . ($im ? '">' . img_tag($im[0], '', '', true, '(min-width: 900px) 420px, 47vw', $im[1]) : ' sans-photo">') . '</div>', $t, plain($x), $im[2] ?? '#8b112a');
        else $h .= '<li><a' . ($im ? '' : ' class="sans"') . ' href="' . e($it['href']) . '">' . ($im ? img_tag($im[0], '', '', true, '89px', $im[1]) : '')
            . "<div><$n>" . e($t) . "</$n>" . ($x !== '' ? '<p>' . md($x, true) . '</p>' : '') . '</div>' . icon('droite', 21) . '</a></li>';
    }
    return $style === 'affiches' ? section($b['title'], '', "<div class=\"grille deux\">$h</div>", '', '', false)
        : section($b['title'], '', "<ul class=\"choix\">$h</ul>", '', $page['slug'] === 'accueil' && $style !== 'liens' ? 'fetes' : '');
}

function block_text(array $b): string { return section($b['title'], '', '<div class="prose">' . md($b['body']) . '</div>'); }

/** Texte et image ; avec un grand chiffre, une section de nuit : le chiffre à gauche, sa preuve à droite. */
function block_split(array $b): string {
    $btns = buttons($b['buttons'] ?? []); $n = trim($b['chiffre'] ?? '');
    if ($n !== '') return '<section class="sec fond nuit"><div class="wrap duo"><p class="dix">' . md($n, true) . '</p><div class="pile">' . block_title($b['title']) . '<div class="prose">' . md($b['body']) . "</div>$btns</div></div></section>";
    $im = img_info($b['image'] ?? '');
    if (!$im) return section($b['title'], '', '<div class="prose">' . md($b['body']) . "</div>$btns");
    return '<section class="sec"><div class="wrap split' . (!empty($b['reverse']) ? ' reverse' : '') . '"><div class="pile">' . block_title($b['title']) . '<div class="prose">' . md($b['body']) . "</div>$btns</div><div class=\"split-media\">"
        . img_tag($im[0], '', '', true, '(min-width: 900px) 760px, 90vw', $im[1]) . '</div></div></section>';
}

function block_cards(array $b): string {
    return section($b['title'], $b['intro'], faits(array_map(fn($it) => [e(site_vars($it['title'])), md($it['text'], true)], $b['items'])), 'fond');
}

/** Chiffres clés : un grand nombre et sa légende. */
function block_figures(array $b): string {
    return section($b['title'], '', faits(array_map(fn($it) => [md($it['value'], true), md($it['label'], true)], $b['items']), ' chiffres'));
}

/** Étapes : avec photos, une bande à faire glisser ; sinon une liste, dans l'ordre. */
function block_steps(array $b): string {
    $photos = (bool)array_filter(array_column($b['items'], 'image')); $h = '';
    foreach ($b['items'] as $it) $h .= '<li>' . ($photos ? img_tag(($im = img_info($it['image'] ?? ''))[0] ?? null, '', '', true, '(min-width: 900px) 280px, 233px', $im[1] ?? '') : '') . '<div><h3>' . e(site_vars($it['title'])) . '</h3><p>' . md($it['text'], true) . '</p></div></li>';
    return section($b['title'], $b['intro'], $photos ? '<ol class="rail photos-etapes" style="--n:' . min(5, count($b['items'])) . "\" tabindex=\"0\">$h</ol>" : "<ol class=\"suite\">$h</ol>", '', 'etapes', !$photos);
}

/** Spectacles filtrés : thème = catégorie, « saison » (été de janvier à août, Noël ensuite), « ete » (hors Noël) ou « sans-feu » (hors Noël et hors catégorie Feu). */
function offers_for(string $theme): array {
    $shows = site_shows();
    if ($theme === 'saison') $theme = (int)date('n') >= 9 ? 'noel' : 'ete';
    $sauf = ['ete' => ['noel'], 'sans-feu' => ['noel', 'feu']][$theme] ?? null;
    if ($theme !== '') $shows = array_filter($shows, fn($o) => $sauf ? !array_intersect($sauf, array_map('site_slugify', $o['categories'])) : in_array(site_slugify($theme), array_map('site_slugify', $o['categories']), true));
    return array_values($shows);
}

function offer_text(array $o): string { return trim((string)($o['extra']['texte'] ?? '')) ?: (string)$o['summary']; }
/** Accroche : celle de la fiche, sinon les premières phrases du texte qui tiennent dans $max ; une phrase plus longue s'arrête à une virgule. */
function offer_accroche(array $o, int $max = 170): string {
    $a = trim((string)($o['extra']['accroche'] ?? ''));
    if ($a !== '') return $a;
    $t = trim(preg_replace('/^▸.*$/mu', '', offer_text($o)));
    $t = preg_replace('/\s+/u', ' ', $t);
    if (mb_strlen($t) <= $max) return $t;
    $cut = mb_substr($t, 0, $max + 1);
    if (preg_match('/^.{40,}[.!?…](?=\s)/us', $cut, $m)) return $m[0];
    if (preg_match('/^.{40,}(?=\s?[,;:]\s)/us', $cut, $m)) return $m[0] . '…';
    return rtrim(mb_substr($cut, 0, (int)mb_strrpos($cut, ' ')), ' ,;:.') . '…';
}
const FORMATS = ['fixe' => 'Spectacle fixe', 'deambulation' => 'Déambulation', 'les-deux' => 'Fixe ou déambulation'];
const LIEUX = ['interieur' => 'Intérieur', 'exterieur' => 'Extérieur', 'les-deux' => 'Intérieur ou extérieur'];

/** Format d'un spectacle : celui de la fiche, sinon déduit de ses catégories. */
function offer_format(array $o): string {
    $f = $o['extra']['format'] ?? '';
    return $f !== '' || !in_array('Déambulation', $o['categories'], true) ? $f : (in_array('Scène', $o['categories'], true) ? 'les-deux' : 'deambulation');
}
/** Cœur « ma sélection ». */
function sel_btn(array $o): string {
    return '<button class="ico-btn sel-btn" type="button" data-sel="' . e($o['slug']) . '" data-title="' . e($o['title']) . '" aria-pressed="false" aria-label="Ajouter « ' . e($o['title']) . ' » à ma sélection">' . icon('coeur') . '</button>';
}
function offer_sous(array $o): string { return in_array('Déambulation', $o['categories'], true) ? 'Déambulation' : site_cats($o['categories'], 2); }
function offer_card(array $o, bool $lazy = true, string $h = 'h3'): string {
    return affiche('/spectacles/' . $o['slug'] . '/', offer_photo($o, $lazy, '(min-width: 900px) 300px, 47vw'), $o['title'], offer_sous($o), site_offer_color($o),
        'class="aff offer-card" data-themes="' . e(implode(' ', array_map('site_slugify', $o['categories']))) . '" data-format="' . e(offer_format($o)) . '" data-lieu="' . e($o['extra']['lieu'] ?? '') . '" data-search="' . e(mb_strtolower($o['title'] . ' ' . implode(' ', $o['categories']))) . '"', sel_btn($o), $h);
}

/** Spectacles du catalogue : grille (avec ou sans filtres) ou bande à faire glisser. « choix » : les fiches à montrer, dans l'ordre. */
function block_offers(array $b, int $i, array $page): string {
    $choix = array_filter(array_map('trim', explode(',', $b['choix'] ?? '')));
    $shows = $choix ? array_values(array_filter(array_map('site_offer_by_slug', $choix), fn($o) => $o && $o['visible'])) : offers_for($b['theme'] ?? '');
    if (!empty($b['une'])) usort($shows, fn($a, $c) => (int)!empty($c['extra']['aLaUne']) <=> (int)!empty($a['extra']['aLaUne']));
    $limit = (int)($b['limit'] ?? 0);
    if ($limit > 0) $shows = array_slice($shows, 0, $limit);
    if (!$shows) return '';
    $rail = ($b['style'] ?? '') === 'rail'; $h = '';
    if (!empty($b['filters'])) {
        $sel = site_slugify((string)($_GET['theme'] ?? ''));
        $h .= '<div class="filters" data-filters><div class="chips" role="group" aria-label="Filtrer les spectacles"><button type="button" class="chip chip-plein" aria-expanded="false" aria-controls="filtres">Filtrer</button>';
        $themes = site_themes(); $tete = array_intersect_key(['deambulation' => 1, 'jeunesse' => 1, 'noel' => 1], $themes); // les plus demandés sous le pouce
        foreach (array_replace($tete, $themes) as $slug => $name) $h .= '<button type="button" class="chip" data-theme="' . e($slug) . '" aria-pressed="' . ($sel === $slug ? 'true' : 'false') . '">' . e($name) . '</button>';
        $h .= '</div><div class="filter-row" id="filtres" hidden><label><span class="sr">Rechercher</span><input type="search" placeholder="Rechercher un spectacle" data-q></label>'
            . '<select data-format aria-label="Format"><option value="">Tous les formats</option><option value="fixe">Spectacle fixe</option><option value="deambulation">Déambulation</option></select>'
            . '<select data-lieu aria-label="Lieu"><option value="">Intérieur et extérieur</option><option value="interieur">Intérieur</option><option value="exterieur">Extérieur</option></select></div>'
            . '<p class="count sr" data-count aria-live="polite"></p></div>';
    }
    // photos chargées d'emblée seulement si la page s'ouvre sur la grille : sous une grande photo, elles la retardaient
    $tard = $i > 1 || !empty($page['blocks'][0]['image']);
    $cartes = array_map(fn($k, $o) => offer_card($o, $tard || $k > 3, $b['title'] === '' ? 'h2' : 'h3'), array_keys($shows), $shows);
    $h .= ($rail ? '<div class="rail" style="--n:' . min(5, count($shows)) . '">' . implode('', $cartes) . '</div>' : grille($cartes)) . ($rail ? '<a class="lien" href="/spectacles/">Voir les ' . count(site_shows()) . ' spectacles</a>' : '<p class="empty" data-empty hidden>Aucun spectacle ne correspond à ces critères. <a href="/contact/">Dites-nous ce que vous cherchez</a> : nous pouvons le trouver pour vous.</p>');
    return section($b['title'], $b['intro'], $h, $b['title'] === '' ? 'serre' : '', '', false) . (!empty($b['filters']) ? why_creanyx() : '');
}

/** Matériel à louer : une fiche produit par article, filtrable par famille. */
function block_gear(array $b): string {
    $items = site_gear();
    if (!$items) return '';
    $fams = array_intersect_key(SITE_GEAR_FAMILIES, array_flip(array_map(fn($o) => $o['extra']['famille'] ?? 'son', $items)));
    $eur = fn($v) => number_format((float)$v, 0, ',', ' ') . ' €';
    $h = '<div data-gear>';
    if (count($fams) > 1) {
        $h .= '<div class="chips filters" role="group" aria-label="Filtrer par famille"><button type="button" class="chip" data-fam="" aria-pressed="true">Tout</button>';
        foreach ($fams as $k => $l) $h .= '<button type="button" class="chip" data-fam="' . $k . '" aria-pressed="false">' . $l . '</button>';
        $h .= '</div>';
    }
    $h .= '<div class="gear-grid">';
    foreach ($items as $k => $o) {
        $x = $o['extra']; $img = site_offer_images($o)[0] ?? null;
        $specs = array_filter(array_map('trim', explode("\n", (string)($x['caracteristiques'] ?? ''))));
        $h .= '<article class="gear-card' . ($img ? ' avec-photo' : '') . '" id="' . e($o['slug']) . '" data-fam="' . e($x['famille'] ?? 'son') . '">'
            . ($img ? '<div class="gear-img">' . img_tag($img, $o['title'], '', $k > 2) . '</div>' : '')
            . '<p class="gear-fam">' . e(SITE_GEAR_FAMILIES[$x['famille'] ?? 'son'] ?? 'Son') . '</p><h3>' . e($o['title']) . '</h3>'
            . (!empty($x['accroche']) ? '<p>' . e($x['accroche']) . '</p>' : '')
            . ($specs ? '<details class="gear-specs"><summary>Caractéristiques</summary><ul class="list">' . implode('', array_map(fn($s) => '<li>' . e($s) . '</li>', $specs)) . '</ul></details>' : '')
            . '<dl class="gear-price">' . (site_num($x['prixWeekend'] ?? null) ? '<div><dt>Le week-end</dt><dd>' . $eur($x['prixWeekend']) . '</dd></div>' : '<div><dt>Prix</dt><dd>sur demande</dd></div>')
            . (site_num($x['prixSemaine'] ?? null) ? '<div><dt>La semaine</dt><dd>' . $eur($x['prixSemaine']) . '</dd></div>' : '')
            . (site_num($x['caution'] ?? null) ? '<div><dt>Caution</dt><dd>' . $eur($x['caution']) . '</dd></div>' : '') . '</dl>'
            . '<a class="btn btn-line" href="/contact/?sujet=son&amp;materiel=' . e($o['slug']) . '#demande">Réserver</a></article>';
    }
    $S = site_settings();
    $h .= '</div></div><div class="gear-quote" data-gear-quote><div><h3>Livraison et technicien</h3>'
        . '<p>Calculez les frais depuis notre dépôt près de ' . e($S['depotNom']) . '. Le retrait au dépôt est gratuit.</p></div>'
        . '<div><label class="field"><span>Commune de l\'événement</span><input type="text" name="gqCommune" list="gq-list" autocomplete="off" placeholder="Nom ou code postal"><datalist id="gq-list"></datalist></label>'
        . '<div class="checks"><label><input type="checkbox" name="gqTech"> Avec un technicien : installation, régie et démontage</label></div>'
        . '<div class="gq-out" aria-live="polite"></div></div></div>';
    return section($b['title'], $b['intro'], $h, '', 'materiel', false);
}

function block_themes(array $b): string {
    $h = '';
    foreach (site_themes() as $slug => $name) $h .= '<a class="chip" href="/spectacles/?theme=' . e($slug) . '">' . e($name) . '</a>';
    return $h ? section($b['title'], '', "<div class=\"chips\">$h</div>") : '';
}

function block_faq(array $b): string {
    $h = '';
    foreach ($b['items'] as $it) $h .= '<details><summary><span>' . e(site_vars($it['q'])) . '</span>' . icon('bas', 21) . '</summary><div class="prose">' . md($it['a']) . '</div></details>';
    return section($b['title'], '', "<div class=\"faq\">$h</div>");
}

function block_cta(array $b): string {
    return '<section class="sec fond cta-band"><div class="wrap pile">' . block_title($b['title']) . ($b['text'] ? '<p class="lead">' . md($b['text'], true) . '</p>' : '') . buttons($b['buttons'] ?? []) . '</div></section>';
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
    $h = '';
    foreach ($c as $x) $h .= '<li><strong>' . e($x['nom']) . '</strong><span>' . e(implode(', ', array_filter([str_contains(mb_strtolower($x['nom']), mb_strtolower($x['ville'])) ? '' : $x['ville'], $x['annee']]))) . '</span></li>';
    return section($b['title'], '', "<ul class=\"clients\">$h</ul>", 'fond');
}

function block_quote(array $b): string {
    return '<section class="sec"><div class="wrap"><figure class="quote"><blockquote>' . md($b['text'], true) . '</blockquote>' . ($b['author'] ? '<figcaption>' . e(site_vars($b['author'])) . '</figcaption>' : '') . '</figure></div></section>';
}

/** Vidéo chargée seulement au clic (aucun cookie ni appel à YouTube avant). */
function video_embed(string $url, string $title): string {
    $src = null; $thumb = null;
    if (preg_match('~(?:youtube\.com/(?:watch\?v=|embed/|shorts/)|youtu\.be/)([\w-]{11})~', $url, $m)) { $src = 'https://www.youtube-nocookie.com/embed/' . $m[1] . '?autoplay=1&rel=0'; $thumb = 'https://i.ytimg.com/vi/' . $m[1] . '/hqdefault.jpg'; }
    elseif (preg_match('~vimeo\.com/(?:video/)?(\d+)~', $url, $m)) $src = 'https://player.vimeo.com/video/' . $m[1] . '?autoplay=1&dnt=1';
    if (!$src) return '';
    return '<div class="video" data-video="' . e($src) . '" data-title="' . e($title) . '"><button type="button" class="video-btn">'
        . icon('play', 55) . '<span class="video-note">Lire la vidéo<small>La lecture charge le lecteur ' . (str_contains($src, 'vimeo') ? 'Vimeo' : 'YouTube') . ', qui peut déposer des cookies.</small></span></button></div>';
}
function block_video(array $b): string {
    $v = video_embed($b['url'] ?? '', $b['title'] ?: 'Vidéo');
    return $v ? section($b['title'], '', $v) : '';
}

function block_gallery(array $b): string {
    $imgs = []; $pos = [];
    foreach ($b['images'] as $ref) {
        if (str_starts_with($ref, 'offer:') && ($o = site_offer_by_slug(substr($ref, 6)))) foreach (site_offer_images($o) as $s) { $imgs[] = $s; $pos[$s] ??= site_img_pos($o, $s); }
        elseif ($s = img_src($ref)) $imgs[] = $s;
    }
    $imgs = array_slice(array_values(array_unique($imgs)), 0, 12);
    if (!$imgs) return '';
    return section($b['title'], '', galerie($imgs, fn($s) => $pos[$s] ?? img_info($s)[1] ?? ''), '', '', false);
}
/** Photos à faire glisser sur téléphone, en grille sur ordinateur (jamais une photo seule sur la dernière ligne). */
function galerie(array $imgs, callable $pos, string $nom = ''): string {
    $k = count($imgs); $n = $k < 4 ? $k : colonnes($k, [4, 3]); $h = '';
    foreach ($imgs as $i => $s) $h .= '<a href="' . e($s) . '" data-lightbox aria-label="Agrandir la photo ' . ($i + 1) . ($nom !== '' ? ' de ' . e($nom) : '') . '">' . img_tag($s, '', '', true, '(min-width: 900px) 420px, 233px', $pos($s)) . '</a>';
    return "<div class=\"rail gallery\" style=\"--n:$n\">$h</div>";
}

/** Formules : le montant en grand, les mots qui l'entourent (« À partir de », « Sur devis ») en petit. */
function block_pricing(array $b): string {
    $h = '';
    foreach ($b['items'] as $it) {
        preg_match('/^(\D*)(.*)$/su', trim(site_vars($it['price'])), $p);
        $h .= '<div class="price-card"><h3>' . e(site_vars($it['title'])) . '</h3><p class="prix">' . ($p[1] !== '' ? '<small>' . md($p[1], true) . '</small> ' : '') . md($p[2], true) . '</p><div class="prose">' . md($it['text']) . '</div></div>';
    }
    return section($b['title'], '', "<div class=\"pricing\">$h</div>", 'fond', 'formules', false);
}

/** Tableau : une ligne de texte par rangée, cellules séparées par « | ». Sur téléphone, chaque rangée devient une fiche. */
function block_tableau(array $b): string {
    $l = array_map(fn($x) => array_map('trim', explode('|', $x)), array_values(array_filter(array_map('trim', explode("\n", $b['lignes'])))));
    if (count($l) < 2) return '';
    $h = array_shift($l); $c = fn($r, $i) => md($r[$i] ?? '', true);
    $html = '<table class="tab" role="table"><thead role="rowgroup"><tr role="row">' . implode('', array_map(fn($x) => '<th scope="col" role="columnheader">' . md($x, true) . '</th>', $h)) . '</tr></thead><tbody role="rowgroup">';
    foreach ($l as $r) {
        $html .= '<tr role="row"><th scope="row" role="rowheader">' . $c($r, 0) . '</th>';
        for ($i = 1; $i < count($h); $i++) $html .= '<td role="cell" data-t="' . e(plain($h[$i])) . '"><span>' . $c($r, $i) . '</span></td>'; // un seul élément : sur téléphone la case est une grille
        $html .= '</tr>';
    }
    return section($b['title'], $b['intro'], $html . '</tbody></table>' . ($b['note'] !== '' ? '<p class="note">' . md($b['note'], true) . '</p>' : ''), '', site_slugify($b['title']), count($h) < 4);
}

/** Condition d'une réponse, « 1=2 3=1 » : à la question 1 le choix 2, à la question 3 le choix 1. */
function test_conditions(string $si): array {
    preg_match_all('/(\d+)=(\d+)/', $si, $m, PREG_SET_ORDER);
    return array_map(fn($x) => [(int)$x[1], (int)$x[2]], $m);
}
/** Test : la première réponse dont toutes les conditions sont remplies s'affiche. Sans JavaScript, toutes sont lisibles avec leur cas. */
function block_test(array $b): string {
    $qs = array_map(fn($q) => [$q['q'], array_values(array_filter(array_map('trim', explode('|', $q['options']))))], $b['questions']);
    $h = '';
    foreach ($qs as $i => [$q, $opts]) {
        $h .= '<fieldset><legend>' . e($q) . '</legend>';
        foreach ($opts as $j => $o) $h .= '<label><input type="radio" name="q' . ($i + 1) . '" value="' . ($j + 1) . '"> <span>' . e($o) . '</span></label>';
        $h .= '</fieldset>';
    }
    $r = '';
    foreach ($b['reponses'] as $x) {
        $cas = implode(' ; ', array_filter(array_map(fn($c) => $qs[$c[0] - 1][1][$c[1] - 1] ?? '', test_conditions($x['si']))));
        $r .= '<div data-si="' . e($x['si']) . '">' . ($cas !== '' ? '<p class="cas">' . e($cas) . '</p>' : '') . '<h3>' . e(site_vars($x['title'])) . '</h3><p>' . md($x['text'], true) . '</p>' . buttons($x['label'] !== '' ? [['label' => $x['label'], 'href' => $x['href'], 'style' => 'principal']] : []) . '</div>';
    }
    return section($b['title'], $b['intro'], '<form class="test" data-test>' . $h . '<div class="test-rep" aria-live="polite">' . $r . '</div></form>', 'fond', 'test');
}

/** Carte des départements prioritaires, avec un lien vers chaque page. */
function block_carte(array $b): string {
    $k = require __DIR__ . '/carte.php'; $z = array_column(site_zones(), null, 'num'); $a = ''; $li = '';
    foreach ($k['zones'] as $n => [$d, $x, $y]) $a .= '<a href="/spectacles-' . $z[$n]['slug'] . '/" tabindex="-1"><path d="' . $d . '"/><text x="' . $x . '" y="' . $y . '">' . $n . '</text></a>';
    foreach ($z as $n => $x) $li .= '<li><a class="lien" href="/spectacles-' . $x['slug'] . '/">' . e($x['nom']) . ' (' . $n . ')</a></li>';
    [$px, $py] = $k['depot'];
    return section($b['title'], $b['intro'], '<div class="carte"><svg viewBox="0 0 ' . implode(' ', $k['taille']) . '" aria-hidden="true"><path class="autour" d="' . $k['voisins'] . '"/>' . $a . '<circle cx="' . $px . '" cy="' . $py . '" r="13"/></svg>'
        . '<div><p><span class="point"></span> Notre dépôt, à ' . e(site_settings()['depotNom']) . '</p><ul>' . $li . '</ul><p class="note">Fond de carte : <a href="https://www.npmjs.com/package/@svg-maps/france.departments" rel="noopener">Victor Cazanave</a>, CC BY 4.0, recadré.</p></div></div>');
}

/** Haut d'un article : la photo, le titre et la date de parution. */
function block_article(array $b): string {
    $tx = '<h1>' . md($b['title'], true) . '</h1>' . ($b['text'] !== '' ? '<p class="lead">' . md($b['text'], true) . '</p>' : '') . ($b['date'] !== '' ? '<p><time datetime="' . e($b['date']) . '">' . date_fr_long($b['date']) . '</time></p>' : '');
    $im = img_info($b['image']);
    return $im ? hero($im, '', $tx) : tete($tx);
}

/** Part de l'artiste : prix facturé moins la commission réglée dans l'outil. L'exemple s'affiche aussi sans JavaScript. */
function block_part(array $b): string {
    $taux = (float)site_settings()['commissionProduction']; $ex = 2000; $nous = round($ex * $taux / 100);
    return section($b['title'], $b['intro'], '<div class="part" data-part="' . $taux . '"><label for="part-prix">Votre date est vendue</label><p class="part-prix"><input id="part-prix" inputmode="numeric" autocomplete="off" maxlength="7" value="' . number_format($ex, 0, ',', ' ') . '"> € HT</p>'
        . '<input type="range" min="200" max="5000" step="50" value="' . $ex . '" aria-label="Prix de vente de la date">'
        . '<dl class="faits part-faits" aria-live="polite"><div><dt>CREANYX, ' . $taux . ' %</dt><dd class="or" data-nous>' . euros($nous) . '</dd></div><div><dt>Pour vous, ' . (100 - $taux) . ' %</dt><dd data-vous>' . euros($ex - $nous) . '</dd></div></dl>'
        . '<p>Salaires, cotisations, frais et part de la compagnie. Versé sous 15 jours, avec un relevé.</p></div>', 'fond nuit', 'ma-part');
}

function block_devis(array $b): string {
    $list = [];
    foreach (site_shows() as $o) {
        $src = site_offer_images($o)[0] ?? ''; $taille = fn(int $w) => preg_replace('~^(/media/[a-f0-9]{16})\.jpg$~', "$1-$w.jpg", $src);
        $list[] = ['id' => $o['id'], 'slug' => $o['slug'], 'title' => $o['title'], 'sous' => offer_sous($o), 'img' => $taille(160), 'grand' => $taille(800),
            'pos' => $src ? site_img_pos($o, $src) : '', 'couleur' => site_offer_color($o), 'themes' => array_map('site_slugify', $o['categories'])];
    }
    $cfg = ['offers' => $list, 'token' => site_form_token(), 'delai' => site_settings()['delaiReponse'], 'tel' => site_contact()['telephone']];
    return tete(block_title($b['title'], 'h1') . ($b['intro'] ? '<p class="lead">' . md($b['intro'], true) . '</p>' : ''))
        . '<section class="sec serre"><div class="wrap"><script type="application/json" id="devis-data">' . json_encode($cfg, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_HEX_TAG | JSON_HEX_AMP) . '</script>'
        . '<div class="devis" data-devis><noscript><p>Le créateur de devis a besoin de JavaScript. Vous pouvez aussi <a href="/contact/">nous écrire</a>.</p></noscript></div></div></section>';
}

function block_selection(array $b): string {
    $list = [];
    foreach (site_shows() as $o) $list[$o['slug']] = offer_card($o, true, 'h2');
    return tete(block_title($b['title'], 'h1') . '<p class="lead">Les spectacles que vous avez mis de côté sont gardés dans ce navigateur (aucun compte, aucun cookie).</p>') . '<section class="sec"><div class="wrap pile">'
        . '<div class="grid-offers" data-selection>' . implode('', array_map(fn($k, $v) => preg_replace('/^<\w+/', '$0 data-slug="' . e($k) . '" hidden', $v), array_keys($list), $list)) . '</div>'
        . '<div class="sel-empty" data-sel-empty><p>Votre sélection est vide. Touchez le cœur sur une fiche pour l\'ajouter.</p><a class="btn btn-gold" href="/spectacles/">Voir les spectacles</a></div>'
        . '<div class="btns" data-sel-actions hidden><a class="btn btn-gold" href="/devis/?selection=1">Créer un devis pour ma sélection</a><button type="button" class="lien" data-sel-clear>Vider la sélection</button></div></div></section>';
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
    $h = $b['title'] === '' ? 'h2' : 'h3'; $aside = "<div class=\"contact-aside\"><$h>Nous joindre</$h>" . ($c['telephone'] ? '<p><a href="tel:' . e(preg_replace('/[^\d+]/', '', $c['telephone'])) . '">' . icon('tel', 21) . ' ' . e($c['telephone']) . '</a></p>' : '') . '<p><a href="mailto:' . e($c['email']) . '">' . icon('mail', 21) . ' ' . e($c['email']) . '</a></p><p class="small">Réponse sous ' . e(site_settings()['delaiReponse']) . '.</p></div>';
    return '<section class="sec" id="' . ($sujet === 'compagnie' ? 'confier' : 'demande') . '"><div class="wrap contact-grid"><div><div class="sec-h">' . block_title($b['title']) . ($b['intro'] ? '<p class="sec-intro">' . md($b['intro'], true) . '</p>' : '') . '</div>'
        . '<form class="form" method="post" action="/api/contact" data-form="contact" novalidate><input type="hidden" name="sujet" value="' . e($sujet) . '"><input type="hidden" name="token" value="' . e(site_form_token()) . '">'
        . '<div class="hp" aria-hidden="true"><label>Ne pas remplir<input name="site_web" tabindex="-1" autocomplete="off"></label></div>'
        . '<div class="fields">' . $fields . '</div><label class="field"><span>Votre message <em>*</em></span><textarea name="message" rows="5" required maxlength="4000">' . e($msg) . '</textarea></label>'
        . '<p class="rgpd">Vos coordonnées servent uniquement à répondre à votre demande et ne sont jamais cédées. <a href="/confidentialite/">En savoir plus</a>.</p>'
        . '<button class="btn btn-gold" type="submit">Envoyer</button><p class="form-msg" role="status" aria-live="polite"></p></form></div>' . $aside . '</div></section>';
}

function block_legal(array $b): string {
    return '<section class="sec"><div class="wrap"><div class="prose">' . (($b['which'] ?? '') === 'confidentialite' ? legal_privacy() : legal_mentions()) . '</div></div></section>';
}

/** Une personne, sa photo et son téléphone : le contact direct. */
function block_interlocuteur(array $b): string {
    $im = img_info($b['image'] ?? ''); $tel = site_contact()['telephone'];
    if ($im && str_starts_with($im[0], '/') && !img_size($im[0])) $im = null; // le portrait n'est pas dans le dépôt public : sans lui, le nom et le numéro suffisent
    return section($b['title'], '', '<div class="qui">' . ($im ? img_tag($im[0], $b['name'], '', true, '(min-width: 900px) 233px, 144px', $im[1]) : '') . '<div class="pile"><p><strong>' . e($b['name']) . '</strong><br>' . md($b['text'], true) . '</p>'
        . ($tel ? '<a class="btn btn-line" href="tel:' . e(preg_replace('/[^\d+]/', '', $tel)) . '">' . icon('tel', 21) . ' ' . e($tel) . '</a>' : '') . '</div></div>');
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
const PRIVACY_UPDATED = '2026-12-26';
function legal_privacy(): string {
    $c = site_company(); $k = site_contact();
    return md("Cette politique explique quelles données le site creanyx.fr recueille, pourquoi, et comment exercer vos droits. Le responsable du traitement est {$c['forme']} {$c['raisonSociale']}, {$c['adresse']}, {$c['cp']} {$c['ville']}.\n\n"
        . "## Données recueillies\n- **Créateur de devis** : spectacles choisis, date, commune, nombre de représentations, type de structure, puis nom, structure, e-mail, téléphone et message si vous envoyez la demande. Un devis commencé (spectacles, date, commune) est gardé 30 jours dans votre navigateur, jamais vos coordonnées ; il s'efface à l'envoi.\n- **Formulaires de contact** : nom, e-mail, téléphone (facultatif), structure, message et informations sur votre projet.\n- **Ma sélection** : la liste des spectacles mis de côté reste dans votre navigateur ; elle n'est pas envoyée au site.\n\n"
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
