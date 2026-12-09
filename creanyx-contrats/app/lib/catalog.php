<?php
// Prestations : import depuis le site WordPress (creanyx.fr) et présentation dans les espaces programmateurs.

declare(strict_types=1);

const OFFER_KINDS = ['spectacle' => 'Spectacle', 'pyrotechnie' => 'Pyrotechnie', 'costumes' => 'Costumes', 'materiel' => 'Matériel technique', 'autre' => 'Autre'];
/** Pages du site importées en plus des fiches spectacles (articles). */
const SITE_PAGES = ['pyrotechnie' => 'pyrotechnie', 'location-costumes' => 'costumes', 'creation-costumes' => 'costumes'];
/** Titre affiché quand celui de la page WordPress n'est pas parlant. */
const SITE_PAGE_TITLES = ['creation-costumes' => 'Création de costumes sur mesure'];
/** Catégories d'articles qui ne sont pas des spectacles (location de matériel…). */
const SITE_EXCLUDED_CATEGORIES = '/^(locations? mat[ée]riels?|son|lumi[èe]re|sfx|uncategorized|non class[ée]e?|autre)$/iu';

function site_base(): string {
    $u = trim((string)(settings_data()['siteUrl'] ?? '')) ?: 'https://creanyx.fr';
    if (!preg_match('~^https?://[A-Za-z0-9.-]+(:\d+)?(/[A-Za-z0-9._/-]*)?$~', $u)) throw new RuntimeException('Adresse du site invalide (Réglages).');
    return rtrim($u, '/');
}

function http_get_json(string $url): array {
    $body = null; $code = 0;
    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_FOLLOWLOCATION => true, CURLOPT_MAXREDIRS => 3,
            CURLOPT_PROTOCOLS => CURLPROTO_HTTP | CURLPROTO_HTTPS, CURLOPT_REDIR_PROTOCOLS => CURLPROTO_HTTP | CURLPROTO_HTTPS,
            CURLOPT_CONNECTTIMEOUT => 10, CURLOPT_TIMEOUT => 25, CURLOPT_USERAGENT => 'CREANYX-Contrats/1.0',
            CURLOPT_HTTPHEADER => ['Accept: application/json']]);
        $body = curl_exec($ch); $code = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        $err = curl_error($ch); curl_close($ch);
        if ($body === false) throw new RuntimeException("Site injoignable : $err");
    } else {
        $ctx = stream_context_create(['http' => ['timeout' => 25, 'user_agent' => 'CREANYX-Contrats/1.0', 'ignore_errors' => true, 'max_redirects' => 3]]);
        $body = @file_get_contents($url, false, $ctx);
        if ($body === false) throw new RuntimeException('Site injoignable.');
        $code = (int)(preg_match('~ (\d{3}) ~', $http_response_header[0] ?? '', $m) ? $m[1] : 0);
    }
    if ($code !== 200) throw new RuntimeException("Le site a répondu $code pour " . parse_url($url, PHP_URL_PATH) . '.');
    if (strlen($body) > 20_000_000) throw new RuntimeException('Réponse du site trop volumineuse.');
    $j = json_decode($body, true);
    if (!is_array($j)) throw new RuntimeException("Réponse inattendue du site (l'API WordPress est-elle active ?).");
    return $j;
}

function clean_text(string $t): string {
    $t = html_entity_decode($t, ENT_QUOTES | ENT_HTML5, 'UTF-8');
    $t = preg_replace('/[ \t\x{00A0}]+/u', ' ', $t);
    $t = preg_replace('/ *\n */', "\n", $t);
    return trim(preg_replace("/\n{3,}/", "\n\n", $t));
}

/** Extrait d'une page Elementor : texte de présentation, points forts, photos, vidéos. */
function parse_wp_html(string $html, string $siteBase, bool $withHeadings = false): array {
    $siteHost = preg_replace('/^www\./', '', (string)parse_url($siteBase, PHP_URL_HOST));
    // Vidéos (réglages des widgets Elementor ou iframes)
    $raw = str_replace(['\\/', '&quot;', '&#038;', '&amp;'], ['/', '"', '&', '&'], $html);
    // Vidéos : {type: youtube | vimeo | file, url}. Les fichiers hébergés sur le site sont lus directement dans la page.
    $videos = [];
    if (preg_match_all('~(?:youtube\.com/(?:watch\?v=|embed/)|youtu\.be/)([A-Za-z0-9_-]{11})~', $raw, $m)) foreach ($m[1] as $id) $videos["y$id"] = ['type' => 'youtube', 'url' => "https://www.youtube.com/watch?v=$id"];
    if (preg_match_all('~vimeo\.com/(?:video/)?(\d{6,12})~', $raw, $m)) foreach ($m[1] as $id) $videos["v$id"] = ['type' => 'vimeo', 'url' => "https://vimeo.com/$id"];
    if (preg_match_all('~<(?:video|source)\b[^>]*\ssrc="([^"]+/wp-content/uploads/[^"]+\.(?:mp4|webm|mov))"~i', $raw, $m)) foreach ($m[1] as $src) {
        $host = preg_replace('/^www\./', '', (string)parse_url($src, PHP_URL_HOST));
        $videos['f' . $src] = ['type' => 'file', 'url' => $host === $siteHost ? parse_url($src, PHP_URL_PATH) : $src];
    }
    $videos = array_values($videos);

    $doc = new DOMDocument();
    libxml_use_internal_errors(true);
    $doc->loadHTML('<?xml encoding="utf-8"?><div>' . $html . '</div>', LIBXML_NOERROR | LIBXML_NOWARNING | LIBXML_NONET);
    libxml_clear_errors();
    $xp = new DOMXPath($doc);
    foreach (iterator_to_array($xp->query('//script|//style|//form|//noscript|//button')) as $n) $n->parentNode->removeChild($n);
    $cls = fn(string $c) => "contains(concat(' ', normalize-space(@class), ' '), ' $c ')";

    $images = []; $seen = [];
    foreach ($xp->query('//img') as $img) {
        $src = $img->getAttribute('data-src') ?: $img->getAttribute('data-lazy-src') ?: $img->getAttribute('src');
        if (!$src || str_starts_with($src, 'data:') || !str_contains($src, '/wp-content/uploads/')) continue;
        $key = preg_replace('/-\d+x\d+(?=\.\w+$)/', '', basename(parse_url($src, PHP_URL_PATH) ?? ''));
        if (isset($seen[$key])) continue; $seen[$key] = 1;
        $host = preg_replace('/^www\./', '', (string)parse_url($src, PHP_URL_HOST));
        if ($host === $siteHost) $src = parse_url($src, PHP_URL_PATH); // même site : chemin relatif (servi par le même domaine)
        $images[] = ['src' => $src, 'alt' => mb_substr(clean_text($img->getAttribute('alt')), 0, 120)];
        if (count($images) >= 12) break;
    }

    $features = [];
    foreach ($xp->query("//*[{$cls('elementor-icon-list-text')}]") as $n) {
        $t = clean_text($n->textContent);
        if ($t === '' || mb_strlen($t) > 120 || str_contains($t, '@') || preg_match('/^(consulter|voir|lire la suite)/iu', $t) || preg_match('/^[\d +().]{8,}$/', $t)) continue;
        $features[] = $t;
    }
    $features = array_values(array_unique($features));

    $paras = [];
    // Pages (pyrotechnie, costumes) : les intertitres structurent l'offre, on les garde.
    $q = $withHeadings ? "//*[{$cls('elementor-widget-text-editor')} or {$cls('elementor-heading-title')}]" : "//*[{$cls('elementor-widget-text-editor')}]";
    foreach ($xp->query($q) as $n) {
        $t = clean_text(preg_replace('~<(br|/p|/li|/h\d)[^>]*>~i', "\n", $doc->saveHTML($n)) ?? '');
        $t = clean_text(strip_tags($t));
        if ($t === '' || preg_match('/^(contactez|nous contacter|demander un devis|en savoir plus)/iu', $t)) continue;
        $paras[] = str_contains($n->getAttribute('class'), 'heading-title') ? "▸ $t" : $t;
    }
    if (!$paras) { // pas de bloc texte Elementor : texte brut de la page
        $t = clean_text($xp->query('//div')->item(0)?->textContent ?? '');
        if ($t !== '') $paras[] = $t;
    }
    $summary = mb_substr(implode("\n\n", array_unique($paras)), 0, 6000);
    return ['summary' => $summary, 'features' => array_slice($features, 0, 12), 'images' => $images, 'videos' => array_slice($videos, 0, 6)];
}

/** Importe ou met à jour les prestations depuis le site. Les informations saisies dans l'outil (prix, durée…) sont conservées. */
function site_import(): array {
    $base = site_base();
    $api = "$base/wp-json/wp/v2";
    $cats = [];
    foreach (http_get_json("$api/categories?per_page=100&_fields=id,name") as $c) $cats[(int)$c['id']] = clean_text((string)$c['name']);
    $items = [];
    for ($page = 1; $page <= 5; $page++) {
        $batch = http_get_json("$api/posts?per_page=100&page=$page&status=publish&_fields=id,link,title,content,categories");
        foreach ($batch as $p) {
            $names = array_values(array_filter(array_map(fn($id) => $cats[(int)$id] ?? null, $p['categories'] ?? [])));
            $show = array_values(array_filter($names, fn($n) => !preg_match(SITE_EXCLUDED_CATEGORIES, $n)));
            if (!$show) continue; // location de matériel, articles sans catégorie de spectacle
            $items[] = ['wp_type' => 'post', 'kind' => 'spectacle', 'p' => $p, 'categories' => $show];
        }
        if (count($batch) < 100) break;
    }
    foreach (SITE_PAGES as $slug => $kind) {
        foreach (http_get_json("$api/pages?slug=" . rawurlencode($slug) . '&_fields=id,link,title,content') as $p)
            $items[] = ['wp_type' => 'page', 'kind' => $kind, 'p' => $p, 'categories' => [OFFER_KINDS[$kind]], 'title' => SITE_PAGE_TITLES[$slug] ?? null];
    }
    if (!$items) throw new RuntimeException('Aucune prestation trouvée sur le site.');

    $db = db(); $added = 0; $updated = 0; $now = now(); $keep = [];
    $find = $db->prepare('SELECT id FROM offers WHERE wp_type = ? AND wp_id = ?');
    $ins = $db->prepare('INSERT INTO offers(id, source, wp_type, wp_id, kind, title, url, categories, summary, features, images, videos, extra, sort, imported_at, updated_at)
        VALUES(?, \'site\', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, \'{}\', ?, ?, ?)');
    $upd = $db->prepare('UPDATE offers SET kind = ?, title = ?, url = ?, categories = ?, summary = ?, features = ?, images = ?, videos = ?, imported_at = ?, updated_at = ? WHERE id = ?');
    $db->beginTransaction();
    foreach ($items as $i => $it) {
        $p = $it['p'];
        $parsed = parse_wp_html((string)($p['content']['rendered'] ?? ''), $base, $it['wp_type'] === 'page');
        $title = $it['title'] ?? (mb_substr(clean_text(strip_tags((string)($p['title']['rendered'] ?? ''))), 0, 200) ?: 'Sans titre');
        $url = filter_var($p['link'] ?? '', FILTER_VALIDATE_URL) ? (string)$p['link'] : '';
        $j = fn($v) => json_encode($v, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        $find->execute([$it['wp_type'], (int)$p['id']]); $id = $find->fetchColumn();
        $vals = [$it['kind'], $title, $url, $j($it['categories']), $parsed['summary'], $j($parsed['features']), $j($parsed['images']), $j($parsed['videos'])];
        if ($id) { $upd->execute([...$vals, $now, $now, $id]); $updated++; }
        else { $id = uuid4(); $ins->execute([$id, $it['wp_type'], (int)$p['id'], ...$vals, $i, $now, $now]); $added++; }
        $keep[] = $id;
    }
    // Prestations importées autrefois mais retirées du site : signalées (pas supprimées).
    $missing = [];
    foreach ($db->query("SELECT id, title, extra FROM offers WHERE source = 'site'")->fetchAll() as $o) {
        $extra = json_decode($o['extra'], true) ?: [];
        $gone = !in_array($o['id'], $keep, true);
        if ($gone) $missing[] = $o['title'];
        if (($extra['siteMissing'] ?? false) !== $gone) {
            $extra['siteMissing'] = $gone;
            $db->prepare('UPDATE offers SET extra = ? WHERE id = ?')->execute([json_encode($extra, JSON_UNESCAPED_UNICODE), $o['id']]);
        }
    }
    $db->commit();
    meta_set('last_site_import', $now);
    return ['added' => $added, 'updated' => $updated, 'missing' => $missing, 'total' => count($items), 'site' => $base];
}

function offer_row(array $o): array {
    foreach (['categories', 'features', 'images', 'videos'] as $k) $o[$k] = json_decode($o[$k] ?: '[]', true) ?: [];
    $o['extra'] = json_decode($o['extra'] ?: '{}', true) ?: [];
    $o['hidden'] = (bool)$o['hidden'];
    return $o;
}

function offers_all(): array {
    return array_map('offer_row', db()->query('SELECT * FROM offers ORDER BY hidden, kind = \'spectacle\' DESC, sort, title')->fetchAll());
}

/** Fiche présentée au programmateur (aucune donnée interne). */
function offer_public(array $o, bool $prices, array $fiches): array {
    $x = $o['extra'];
    $txt = fn($k, $n = 2000) => mb_substr(trim((string)($x[$k] ?? '')), 0, $n);
    $prix = is_numeric($x['prixDes'] ?? null) ? (float)$x['prixDes'] : 0;
    return [
        'id' => $o['id'], 'kind' => $o['kind'], 'title' => $o['title'], 'categories' => $o['categories'],
        'summary' => $txt('texte', 6000) ?: $o['summary'], 'features' => $o['features'], 'images' => $o['images'], 'videos' => $o['videos'],
        'duree' => $txt('duree', 120), 'nbArtistes' => $txt('nbArtistes', 60), 'besoins' => $txt('besoins'), 'public' => $txt('public', 200),
        'prixDes' => $prices && $prix > 0 ? $prix : null,
        'fiches' => array_values(array_map(fn($d) => ['id' => $d['id'], 'label' => $d['label']], $fiches)),
    ];
}
