<?php
// Veille des marchés publics : avis du BOAMP (Bulletin officiel des annonces des marchés publics, données ouvertes de la DILA)
// filtrés sur vos mots-clés et vos départements, une fois par jour par la tâche planifiée, avec alerte par e-mail.
declare(strict_types=1);

const VEILLE_API = 'https://boamp-datadila.opendatasoft.com/api/explore/v2.1/catalog/datasets/boamp/records';
const VEILLE_UA = 'Mozilla/5.0 (compatible; lecture-donnees-publiques/1.0)';
const VEILLE_MOTS = ["feu d'artifice", "feux d'artifice", 'pyrotechni', 'spectacle', 'son et lumière', 'arts de la rue',
    'déambulation', 'parade', 'carnaval', 'festivités', 'fête nationale', '14 juillet', 'animations de rue', 'animation de rue',
    'animations estivales', 'marché de noël', 'illuminations festives', 'costumes'];
/** Départements suivis (choix de Louis, décembre 2026). Clé : numéro ; valeur : nom écrit dans les registres publics. */
const VEILLE_DEPS = [28 => 'Eure-et-Loir', 45 => 'Loiret', 56 => 'Morbihan', 75 => 'Paris', 77 => 'Seine-et-Marne', 78 => 'Yvelines',
    91 => 'Essonne', 92 => 'Hauts-de-Seine', 93 => 'Seine-Saint-Denis', 94 => 'Val-de-Marne', 95 => "Val-d'Oise"];
const VEILLE_EXCLUS = ['artificiel', 'travaux', "maîtrise d'oeuvre", "maîtrise d'œuvre", 'maitrise d', 'salle de spectacle', 'construction',
    'rénovation', 'restructuration', 'nettoyage', 'formation', 'film d\'animation', 'suivi-animation', 'désamiantage'];

function veille_schema(PDO $db): void {
    $db->exec("CREATE TABLE IF NOT EXISTS veille_avis (
      idweb TEXT PRIMARY KEY, objet TEXT NOT NULL, acheteur TEXT, departements TEXT, date_parution TEXT, date_limite TEXT,
      url TEXT, famille TEXT, type_marche TEXT, mots TEXT, status TEXT NOT NULL DEFAULT 'nouveau',
      created_at TEXT NOT NULL, notified_at TEXT)");
    $db->exec('CREATE INDEX IF NOT EXISTS veille_parution ON veille_avis(date_parution)');
}

function veille_norm(string $s): string {
    $s = mb_strtolower($s);
    $s = strtr($s, ['à' => 'a', 'â' => 'a', 'ä' => 'a', 'é' => 'e', 'è' => 'e', 'ê' => 'e', 'ë' => 'e', 'î' => 'i', 'ï' => 'i',
        'ô' => 'o', 'ö' => 'o', 'ù' => 'u', 'û' => 'u', 'ü' => 'u', 'ç' => 'c', 'œ' => 'oe', '’' => "'", '‘' => "'"]);
    return preg_replace('/\s+/', ' ', $s);
}

function veille_config(): array {
    $c = json_decode((string)meta_get('veille_cfg'), true);
    $def = ['actif' => true, 'departements' => array_map('strval', array_keys(VEILLE_DEPS)), 'mots' => VEILLE_MOTS, 'exclus' => VEILLE_EXCLUS, 'email' => true];
    return is_array($c) ? $c + $def : $def;
}

function veille_config_save(array $in): array {
    $list = function ($v, int $max): array {
        $items = is_array($v) ? $v : (preg_split('/[\n,;]+/', (string)$v) ?: []);
        $items = array_filter(array_map(fn($x) => mb_substr(trim((string)$x), 0, 60), $items), fn($x) => $x !== '');
        return array_values(array_slice(array_unique($items), 0, $max));
    };
    $deps = array_map(fn($d) => preg_match('/^0*(\d{1,3}|2[AB])$/i', $d, $m) ? strtoupper(ltrim($m[1], '0') ?: '0') : '', $list($in['departements'] ?? [], 120));
    $cfg = ['actif' => !empty($in['actif']), 'departements' => array_values(array_filter($deps)), 'mots' => $list($in['mots'] ?? [], 60),
        'exclus' => $list($in['exclus'] ?? [], 60), 'email' => !empty($in['email'])];
    if (!$cfg['mots']) throw new RuntimeException('Indiquez au moins un mot-clé.');
    if (array_diff($cfg['departements'], veille_config()['departements'])) meta_set('veille_last_run', null); // nouveau département : on relit 45 jours
    meta_set('veille_cfg', json_encode($cfg, JSON_UNESCAPED_UNICODE));
    return $cfg;
}

/** Fragments sans apostrophe utilisés pour la recherche côté BOAMP (le tri précis est fait ensuite ici). */
function veille_fragments(array $mots): array {
    $out = [];
    foreach ($mots as $m) {
        $parts = preg_split("/['’]/u", $m);
        usort($parts, fn($a, $b) => mb_strlen($b) <=> mb_strlen($a));
        $f = trim(str_replace('"', '', $parts[0]));
        if (mb_strlen($f) >= 4) $out[] = $f;
    }
    return array_values(array_unique($out));
}

function veille_http(string $url): ?array {
    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 30, CURLOPT_CONNECTTIMEOUT => 10, CURLOPT_USERAGENT => VEILLE_UA]);
        $body = curl_exec($ch); $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE); curl_close($ch);
    } else {
        $body = @file_get_contents($url, false, stream_context_create(['http' => ['timeout' => 30, 'header' => "User-Agent: " . VEILLE_UA . "\r\n"]]));
        $code = $body === false ? 0 : 200;
    }
    if (!is_string($body) || $code !== 200) return null;
    $j = json_decode($body, true);
    return is_array($j) ? $j : null;
}

/** L'avis correspond-il ? Renvoie les mots-clés trouvés (vide = non retenu). */
function veille_match(string $objet, array $cfg): array {
    $t = veille_norm($objet);
    foreach ($cfg['exclus'] as $x) if ($x !== '' && str_contains($t, veille_norm($x))) return [];
    $found = [];
    foreach ($cfg['mots'] as $m) {
        $n = veille_norm($m);
        if ($n !== '' && preg_match('/(^|[^a-z0-9])' . preg_quote($n, '/') . '/u', $t)) $found[] = $m;
    }
    return $found;
}

/**
 * Interroge le BOAMP (avis de marché publiés depuis la dernière recherche, 2 jours de recouvrement, 45 jours au premier passage)
 * et enregistre les avis retenus. Renvoie ['nouveaux' => [...], 'lus' => n].
 */
function veille_run(bool $force = false): array {
    $cfg = veille_config();
    if (!$cfg['actif'] && !$force) return ['nouveaux' => [], 'lus' => 0, 'skipped' => true];
    $last = meta_get('veille_last_run');
    if (!$force && $last && strtotime($last) > time() - 20 * 3600) return ['nouveaux' => [], 'lus' => 0, 'skipped' => true];
    $since = $last ? gmdate('Y-m-d', strtotime($last) - 2 * 86400) : gmdate('Y-m-d', time() - 45 * 86400);
    $likes = array_map(fn($f) => 'objet like "%' . $f . '%"', veille_fragments($cfg['mots']));
    if (!$likes) return ['nouveaux' => [], 'lus' => 0];
    $where = '(' . implode(' OR ', $likes) . ") AND dateparution >= date'$since' AND nature = \"APPEL_OFFRE\"";
    $base = meta_get('veille_api') ?: VEILLE_API; // remplaçable pour les tests
    $db = db(); $new = []; $read = 0; $offset = 0;
    $ins = $db->prepare('INSERT OR IGNORE INTO veille_avis(idweb, objet, acheteur, departements, date_parution, date_limite, url, famille, type_marche, mots, created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)');
    do {
        $q = http_build_query(['where' => $where, 'order_by' => 'dateparution desc', 'limit' => 100, 'offset' => $offset,
            'select' => 'idweb,objet,nomacheteur,code_departement,code_departement_prestation,dateparution,datelimitereponse,url_avis,famille_libelle,type_marche']);
        $j = veille_http("$base?$q");
        if ($j === null) {
            if ($offset === 0) throw new RuntimeException('Le BOAMP ne répond pas pour le moment : nouvel essai à la prochaine tâche planifiée.');
            break;
        }
        $rows = $j['results'] ?? [];
        foreach ($rows as $r) {
            $read++;
            $objet = trim((string)($r['objet'] ?? ''));
            $mots = veille_match($objet, $cfg);
            if (!$mots || empty($r['idweb'])) continue;
            $deps = array_values(array_unique(array_map('strval', array_merge((array)($r['code_departement'] ?? []), (array)($r['code_departement_prestation'] ?? [])))));
            if ($cfg['departements'] && !array_intersect($deps, $cfg['departements'])) continue;
            $type = implode(', ', array_map(fn($x) => mb_strtolower((string)$x), (array)($r['type_marche'] ?? [])));
            $url = (string)($r['url_avis'] ?? '') ?: 'https://www.boamp.fr/pages/avis/?q=idweb:' . rawurlencode((string)$r['idweb']);
            $ins->execute([(string)$r['idweb'], mb_substr($objet, 0, 600), mb_substr((string)($r['nomacheteur'] ?? ''), 0, 200), implode(',', $deps),
                (string)($r['dateparution'] ?? ''), (string)($r['datelimitereponse'] ?? ''), $url, (string)($r['famille_libelle'] ?? ''), $type,
                implode(', ', $mots), now()]);
            if ($ins->rowCount()) $new[] = (string)$r['idweb'];
        }
        $offset += 100;
    } while (count($rows) === 100 && $offset < 1000);
    meta_set('veille_last_run', now());
    if ($new && $cfg['email']) veille_notify($new);
    return ['nouveaux' => $new, 'lus' => $read];
}

function veille_notify(array $ids): void {
    $in = implode(',', array_fill(0, count($ids), '?'));
    $s = db()->prepare("SELECT * FROM veille_avis WHERE idweb IN ($in) ORDER BY date_limite"); $s->execute($ids);
    $rows = $s->fetchAll();
    if (!$rows) return;
    $lines = array_map(fn($r) => "• {$r['objet']}\n  {$r['acheteur']} (dép. {$r['departements']})"
        . ($r['date_limite'] ? ' – réponse avant le ' . date('d/m/Y', strtotime($r['date_limite'])) : '') . "\n  {$r['url']}", $rows);
    $n = count($rows);
    send_notification('Marchés publics : ' . ($n > 1 ? "$n nouveaux avis" : '1 nouvel avis'),
        "Nouveaux avis de marché correspondant à vos critères :\n\n" . implode("\n\n", $lines) . "\n\nRetrouvez-les dans l'outil : Outils → Marchés publics.",
        ['kind' => 'veille']);
    db()->prepare("UPDATE veille_avis SET notified_at = ? WHERE idweb IN ($in)")->execute(array_merge([now()], $ids));
}

function veille_list(): array {
    $rows = db()->query("SELECT * FROM veille_avis ORDER BY CASE status WHEN 'nouveau' THEN 0 WHEN 'interesse' THEN 1 ELSE 2 END, date_parution DESC LIMIT 400")->fetchAll();
    return ['avis' => $rows, 'config' => veille_config(), 'lastRun' => meta_get('veille_last_run')];
}

function veille_set_status(string $id, string $status): void {
    if (!in_array($status, ['nouveau', 'interesse', 'ignore'], true)) throw new RuntimeException('Statut inconnu.');
    db()->prepare('UPDATE veille_avis SET status = ? WHERE idweb = ?')->execute([$status, $id]);
}

/** Avis nouveaux dont la date limite n'est pas passée (vue d'ensemble). */
function veille_pending_count(): int {
    $s = db()->prepare("SELECT COUNT(*) FROM veille_avis WHERE status = 'nouveau' AND (date_limite = '' OR date_limite IS NULL OR date_limite >= ?)");
    $s->execute([gmdate('Y-m-d')]);
    return (int)$s->fetchColumn();
}
