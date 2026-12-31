<?php
// Gagner plus avec une date signée : communes à prévenir autour, remerciement et date de l'an prochain, espace privé de la compagnie.
declare(strict_types=1);

const AUTOUR_KM = 40;
const AUTOUR_MAX = 60;       // communes proposées, les plus proches d'abord
const AUTOUR_HABITANTS = 1000;
/** Fêtes à date fixe : elles reviennent le même jour du mois, les autres le même jour de la semaine. */
const DATES_FIXES = ['01-01', '05-01', '05-08', '06-21', '07-13', '07-14', '08-15', '10-31', '11-01', '11-11', '12-24', '12-25', '12-31'];

function compagnies_schema(PDO $db): void {
    $db->exec("CREATE TABLE IF NOT EXISTS compagnies (
      id TEXT PRIMARY KEY, token TEXT NOT NULL UNIQUE, nom TEXT NOT NULL, part REAL, actif INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL, last_view_at TEXT)");
}

// ------------------------------------------------------------------ autour d'une date

function suite_contrat(string $id): array {
    $s = db()->prepare('SELECT * FROM contracts WHERE id = ?'); $s->execute([$id]);
    $c = $s->fetch() ?: throw new RuntimeException('Contrat introuvable.');
    $c['data'] = json_decode($c['data'], true); $c['interne'] = json_decode($c['interne'], true) ?: [];
    $c['dates'] = suite_dates($c['data']);
    return $c;
}
function suite_dates(array $d): array { $l = array_values(array_filter((array)($d['repr']['dates'] ?? []), fn($x) => preg_match('/^\d{4}-\d\d-\d\d$/', (string)$x))); sort($l); return $l; }

/** Commune du spectacle : le code postal et le nom écrits au lieu, sinon ceux du client. */
function suite_commune(array $d): ?array {
    $org = trim(($d['org']['cp'] ?? '') . ' ' . ($d['org']['ville'] ?? ''));
    foreach ([trim(($d['repr']['lieuAdresse'] ?? '') . ' ' . ($d['repr']['lieuNom'] ?? '')), $org] as $texte) {
        if (!preg_match_all('/\b(\d{5})\b/', $texte, $m)) continue;
        $cp = end($m[1]); $mots = ' ' . site_norm($texte) . ' '; $mieux = null;
        foreach (site_communes_data() as $c) {
            if (!str_starts_with((string)$c[2], substr($cp, 0, 2))) continue;
            $nomme = str_contains($mots, rtrim($c[6]) . ' '); $meme = $c[2] === $cp;
            if (!$nomme && !$meme) continue;
            $note = [(int)($nomme && $meme), (int)$nomme, $nomme ? strlen($c[6]) : 0, (int)$c[5]]; // le nom d'abord : une ville a souvent plusieurs codes postaux
            if (!$mieux || $note > $mieux[0]) $mieux = [$note, $c];
        }
        if ($mieux) return ['code' => $mieux[1][0], 'nom' => $mieux[1][1], 'cp' => $mieux[1][2], 'lat' => (float)$mieux[1][3], 'lon' => (float)$mieux[1][4]];
    }
    return null;
}

/** Jours voisins encore libres pour ce spectacle : deux jours avant et après. */
function suite_jours(array $dates, string $titre): array {
    $l = [];
    foreach ($dates as $d) foreach ([-2, -1, 1, 2] as $n) $l[] = gmdate('Y-m-d', strtotime("$d 12:00 UTC $n days"));
    $l = array_values(array_unique(array_filter($l, fn($x) => $x > devis_today() && !in_array($x, $dates, true) && !site_date_taken($titre, $x)))); sort($l);
    return $l;
}

/** Adresses officielles des mairies, en une seule demande à l'annuaire de l'État. Null s'il ne répond pas. */
function suite_mairies(array $codes): ?array {
    if (!$codes) return [];
    $ou = implode(' or ', array_map(fn($c) => "code_insee_commune=\"$c\"", $codes));
    $j = veille_http(radar_api('mairies') . '?' . http_build_query(['limit' => 100, 'where' => "pivot like \"mairie\" and ($ou)", 'select' => 'nom,code_insee_commune,adresse_courriel']));
    if (!isset($j['results'])) return null;
    $m = [];
    foreach ($j['results'] as $r) {
        $e = mb_strtolower(trim(explode(';', (string)($r['adresse_courriel'] ?? ''))[0]));
        if (filter_var($e, FILTER_VALIDATE_EMAIL)) $m[(string)$r['code_insee_commune']] ??= $e;
    }
    return $m;
}

/** Communes à prévenir autour d'une date signée, message prêt et fichier pour l'outil d'envoi. */
function autour_get(string $id): array {
    $c = suite_contrat($id); $d = $c['data']; $titre = trim((string)($d['presta']['titre'] ?? ''));
    if (!$c['dates'] || $c['dates'][0] <= devis_today()) throw new RuntimeException("Indiquez d'abord la date du spectacle.");
    $ici = suite_commune($d) ?? throw new RuntimeException("Indiquez le code postal et la ville dans l'adresse du lieu.");
    $L = [];
    foreach (site_communes_data() as $x) {
        if ($x[0] === $ici['code'] || (int)$x[5] < AUTOUR_HABITANTS) continue;
        $km = site_haversine($ici['lat'], $ici['lon'], (float)$x[3], (float)$x[4]);
        if ($km <= AUTOUR_KM) $L[] = ['code' => (string)$x[0], 'nom' => $x[1], 'cp' => $x[2], 'km' => max(1, (int)round($km)), 'hab' => (int)$x[5]];
    }
    usort($L, fn($a, $b) => $a['km'] <=> $b['km'] ?: $b['hab'] <=> $a['hab']); $L = array_slice($L, 0, AUTOUR_MAX);
    $M = suite_mairies(array_column($L, 'code'));
    $refus = db()->query("SELECT lower(email) FROM radar WHERE etat = 'ignore' AND email IS NOT NULL")->fetchAll(PDO::FETCH_COLUMN);
    foreach ($L as &$x) { $x['email'] = $M[$x['code']] ?? ''; if (in_array($x['email'], $refus, true)) $x['email'] = ''; } unset($x);
    $quand = date_fr($c['dates'][0]); $jours = suite_jours($c['dates'], $titre);
    $phrase = fn(array $x) => "Le $quand, « $titre » se joue à {$ici['nom']}, à {$x['km']} km de chez vous.";
    $libres = $jours ? ' Dates encore libres : ' . implode(', ', array_map('date_fr', $jours)) . '.' : '';
    $s = settings_data();
    return ['lieu' => $ici['nom'], 'jours' => $jours, 'communes' => $L, 'annuaire' => $M !== null,
        'objet' => "« $titre » passe près de chez vous le $quand",
        'corps' => "Bonjour,\n\n{{nom}}\n\nL'équipe est déjà sur la route : une deuxième date à côté partage les frais de route, et votre prix baisse.$libres\n\n- Un seul contrat : artistes déclarés, salaires et cotisations compris.\n- Aucun acompte : la facture arrive après la représentation, sur Chorus Pro.\n\nDonnez-moi le jour et le lieu : je vous réponds avec un prix sous 48 h.\n\nBien cordialement,\n"
            . ($s['president'] ?? '') . "\n" . ($s['raisonSociale'] ?? 'CREANYX') . "\n\nVotre adresse vient de l'annuaire officiel des mairies.",
        'csv' => suite_csv(array_map(fn($x) => [$x['email'], $phrase($x), 'Mairie de ' . $x['nom'], $x['nom'], $x['cp']], array_filter($L, fn($x) => $x['email'] !== ''))),
        'nom' => 'autour-' . site_slugify($ici['nom']) . '-' . $c['dates'][0] . '.csv'];
}
function suite_csv(array $R): string {
    $f = fopen('php://temp', 'w+'); fwrite($f, "\u{FEFF}"); fputcsv($f, ['email', 'phrase', 'entreprise', 'ville', 'code_postal'], ';', '"', '');
    foreach ($R as $r) fputcsv($f, array_map(fn($x) => ltrim((string)$x, "=+-@\t\r "), $r), ';', '"', ''); // un tableur prend =, +, - ou @ en début de case pour une formule
    rewind($f);
    return stream_get_contents($f);
}

// ------------------------------------------------------------------ après le spectacle

/** Même fête l'année suivante : même date si elle est fixe (14 juillet), sinon même jour de la semaine. */
function suite_an(string $d): string {
    return in_array(substr($d, 5), DATES_FIXES, true) ? (int)$d + 1 . substr($d, 4) : gmdate('Y-m-d', strtotime("$d 12:00 UTC +364 days"));
}

/** Remerciement prêt à envoyer, dates de l'an prochain, adresse de l'article. */
function apres_get(string $id): array {
    $c = suite_contrat($id); $d = $c['data']; $s = settings_data();
    if (!$c['dates']) throw new RuntimeException('Ce contrat n\'a pas de date.');
    $titre = $d['presta']['titre'] ?? ''; $nom = trim((string)($d['org']['representant'] ?? '')); $an = array_map('suite_an', $c['dates']); $avis = site_settings()['googleAvis'] ?? '';
    $slug = apres_slug($c);
    return ['email' => $d['org']['email'] ?? '', 'an' => $an, 'article' => site_page($slug, true) ? $slug : null,
        'objet' => "Merci pour votre accueil : « $titre »",
        'corps' => 'Bonjour' . ($nom !== '' ? " $nom" : '') . ",\n\nMerci pour votre accueil le " . date_fr($c['dates'][0]) . ", pour « $titre ».\n\n"
            . ($avis ? "Votre avis aide d'autres organisateurs à choisir. Une phrase suffit :\n$avis\n\n" : '')
            . 'Préparez-vous déjà la prochaine édition ? Pour le ' . date_fr($an[0]) . ", je peux vous envoyer une proposition, avec le même spectacle ou un autre. Répondez simplement à ce message.\n\nBien cordialement,\n" . ($s['president'] ?? '') . "\n" . ($s['raisonSociale'] ?? 'CREANYX')];
}
function apres_slug(array $c): string { return 'actualites/' . trim(substr(site_slugify(($c['data']['presta']['titre'] ?? '') . ' ' . (suite_commune($c['data'])['nom'] ?? '')), 0, 50), '-') . '-' . ($c['dates'][0] ?? ''); }

/** Article en brouillon sur cette date : rien n'est visible tant que Louis ne l'a pas complété et publié. Un article déjà commencé est gardé. */
function apres_article(string $id): string {
    $c = suite_contrat($id); if (!$c['dates']) throw new RuntimeException('Ce contrat n\'a pas de date.');
    $slug = apres_slug($c); if (site_page($slug, true)) return $slug;
    $titre = $c['data']['presta']['titre'] ?? ''; $ville = suite_commune($c['data'])['nom'] ?? ''; $t = "« $titre »" . ($ville ? " à $ville" : '');
    site_page_save($slug, ['title' => $t, 'status' => 'brouillon', 'description' => "$t, le " . date_fr($c['dates'][0]) . '.', 'blocks' => [
        ['type' => 'article', 'title' => $t, 'text' => 'Le ' . date_fr($c['dates'][0]) . ($ville ? ", à $ville." : '.'), 'date' => devis_today()],
        ['type' => 'text', 'title' => 'La soirée', 'body' => '[[à compléter : ce qui s\'est passé, en trois phrases, et vos photos]]'],
    ]]);
    return $slug;
}

// ------------------------------------------------------------------ espace de la compagnie

function suite_jeton(): string { return rtrim(strtr(base64_encode(random_bytes(24)), '+/', '-_'), '='); }
function compagnies_list(): array {
    $url = public_base() . 'compagnie/#';
    return array_map(fn($c) => ['actif' => (bool)$c['actif'], 'url' => $url . $c['token']] + array_diff_key($c, ['token' => 1]), db()->query('SELECT * FROM compagnies ORDER BY nom')->fetchAll());
}
/** Ajoute ou modifie une compagnie ; « lien » : nouveau lien (l'ancien ne marche plus) ; « actif » : ouvre ou ferme son espace. */
function compagnie_save(array $in): string {
    $id = (string)($in['id'] ?? ''); $db = db();
    if ($id !== '' && !empty($in['lien'])) { $db->prepare('UPDATE compagnies SET token = ?, actif = 1 WHERE id = ?')->execute([suite_jeton(), $id]); return $id; }
    if ($id !== '' && isset($in['actif'])) { $db->prepare('UPDATE compagnies SET actif = ? WHERE id = ?')->execute([(int)(bool)$in['actif'], $id]); return $id; }
    $nom = mb_substr(trim((string)($in['nom'] ?? '')), 0, 160); $part = trim(str_replace(',', '.', (string)($in['part'] ?? '')));
    if ($nom === '') throw new RuntimeException('Indiquez le nom de la compagnie.');
    if ($part !== '' && (!is_numeric($part) || $part < 0 || $part > 100)) throw new RuntimeException('La part de CREANYX est un pourcentage, de 0 à 100.');
    $part = $part === '' ? null : (float)$part;
    if ($id !== '') $db->prepare('UPDATE compagnies SET nom = ?, part = ? WHERE id = ?')->execute([$nom, $part, $id]);
    else $db->prepare('INSERT INTO compagnies(id, token, nom, part, created_at) VALUES(?,?,?,?,?)')->execute([$id = uuid4(), suite_jeton(), $nom, $part, now()]);
    return $id;
}

/** Une date, telle que la compagnie la voit. Quand elle facture elle-même CREANYX, le prix de vente reste privé. */
function compagnie_date(array $c, float $taux): array {
    $d = $c['data']; $f = $c['interne']['facture'] ?? []; $signe = in_array($c['status'], ['signe', 'avenant', 'avenant_envoye'], true); $vente = round((float)($d['prix']['montant'] ?? 0), 2);
    $x = ['ref' => $c['ref'], 'titre' => $d['presta']['titre'] ?? '', 'dates' => $c['dates'], 'lieu' => trim(($d['repr']['lieuNom'] ?? '') . ', ' . ($d['repr']['lieuAdresse'] ?? ''), ', '), 'client' => $d['org']['nom'] ?? '',
        'signe' => $signe, 'etat' => $signe ? 'Contrat signé' : (in_array($c['status'], ['envoye', 'modification_demandee'], true) ? 'Contrat chez le client' : 'Contrat en préparation'),
        'payee' => $f['payee'] ?? '', 'verse' => $c['interne']['compagnie']['verse'] ?? ''];
    if (($c['interne']['cout']['qui'] ?? '') === 'compagnie') return $x + ['achat' => round((float)($c['interne']['cout']['achat'] ?? 0), 2)];
    $nous = round($vente * $taux / 100, 2);
    return $x + ['vente' => $vente, 'taux' => $taux, 'nous' => $nous, 'reste' => round($vente - $nous, 2)];
}

function compagnie_public(string $action, string $token, array $in): mixed {
    $db = db(); $s = $db->prepare('SELECT * FROM compagnies WHERE token = ? AND actif = 1'); $s->execute([$token]); $k = $s->fetch();
    if ($action === 'compagnie_get') {
        if (!$k) return null;
        $db->prepare('UPDATE compagnies SET last_view_at = ? WHERE id = ?')->execute([now(), $k['id']]);
        $taux = (float)($k['part'] ?? site_settings()['commissionProduction']); $dates = [];
        foreach ($db->query('SELECT id, ref, status, data, interne FROM contracts WHERE is_test = 0') as $c) {
            $c['interne'] = json_decode($c['interne'], true) ?: []; if (($c['interne']['compagnie']['id'] ?? '') !== $k['id']) continue;
            $c['data'] = json_decode($c['data'], true); $c['dates'] = suite_dates($c['data']); $dates[] = compagnie_date($c, $taux);
        }
        usort($dates, fn($a, $b) => ($b['dates'][0] ?? '9') <=> ($a['dates'][0] ?? '9'));
        $s = $db->prepare("SELECT org, event_date, place, payload FROM leads WHERE source = 'compagnie' AND handled = 0 AND payload LIKE ? ORDER BY created_at DESC"); $s->execute(['%"' . $k['id'] . '"%']);
        return ['nom' => $k['nom'], 'taux' => $taux, 'dates' => $dates, 'attente' => array_map(fn($l) => ['titre' => json_decode($l['payload'], true)['spectacle'] ?? '', 'client' => $l['org'], 'date' => $l['event_date'], 'lieu' => $l['place']], $s->fetchAll()),
            'contact' => array_intersect_key(site_contact(), array_flip(['telephone', 'email']))];
    }
    if (!$k) throw new ApiError("Ce lien n'est plus valide.", 404);
    if ($action !== 'compagnie_date') throw new ApiError('Action inconnue.', 404);
    $f = fn($x, $n = 200) => mb_substr(trim(is_scalar($in[$x] ?? '') ? (string)($in[$x] ?? '') : ''), 0, $n);
    if ($f('spectacle') === '' || $f('org') === '' || $f('place') === '') throw new ApiError('Indiquez le spectacle, le client et le lieu.');
    if (!preg_match('/^(\d{4})-(\d\d)-(\d\d)$/', $f('date'), $m) || !checkdate((int)$m[2], (int)$m[3], (int)$m[1]) || $f('date') <= devis_today()) throw new ApiError('Indiquez une date à venir : le contrat doit être signé avant le spectacle.');
    if ($f('email') !== '' && !filter_var($f('email'), FILTER_VALIDATE_EMAIL)) throw new ApiError('Adresse e-mail invalide.');
    $prix = str_replace([' ', "\u{a0}", "\u{202f}", ',', '€'], ['', '', '', '.', ''], $f('prix', 20));
    if (!is_numeric($prix) || $prix < 0 || $prix > 1000000) throw new ApiError('Indiquez le prix de vente, en euros.');
    $s = $db->prepare("SELECT COUNT(*) FROM leads WHERE source = 'compagnie' AND payload LIKE ? AND created_at > ?"); $s->execute(['%"' . $k['id'] . '"%', gmdate('Y-m-d\TH:i:s\Z', time() - 3600)]);
    if ($s->fetchColumn() >= 10) throw new ApiError('Trop de dates envoyées : réessayez dans une heure.', 429);
    $offre = null; foreach (offers_all() as $o) if (site_slugify($o['title']) === site_slugify($f('spectacle'))) $offre = $o['id'];
    $db->prepare("INSERT INTO leads(id, offer_id, org, name, email, phone, event_date, place, message, created_at, ip, source, payload) VALUES(?,?,?,?,?,?,?,?,?,?,'','compagnie',?)")
        ->execute([uuid4(), $offre, $f('org'), $f('name'), $f('email'), $f('phone', 40), $f('date'), $f('place'), $f('message', 4000), now(),
            json_encode(['type' => 'compagnie', 'compagnie' => $k['id'], 'nomCompagnie' => $k['nom'], 'spectacle' => $f('spectacle'), 'prix' => (float)$prix], JSON_UNESCAPED_UNICODE)]);
    try { send_notification("Nouvelle date déclarée par {$k['nom']}", "{$k['nom']} a vendu une date.\n\nSpectacle : {$f('spectacle')}\nClient : {$f('org')}\nDate : " . date_fr($f('date')) . "\nLieu : {$f('place')}\nPrix : $prix €\n\nLe contrat se remplit tout seul depuis l'écran « Aujourd'hui ».", ['kind' => 'notification']); }
    catch (Throwable $e) { error_log('[crx] date compagnie : ' . $e->getMessage()); }
    return true;
}
