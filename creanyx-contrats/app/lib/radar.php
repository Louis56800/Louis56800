<?php
// Qui contacter, et quand : compagnies dont la licence se termine, nouveaux organisateurs, communes qui refont une fête. Une fois par
// jour, l'outil relit les registres publics, puis cherche l'adresse e-mail que chaque structure publie elle-même. Rien n'est envoyé
// d'ici : le fichier préparé s'importe dans CyberMailer.
declare(strict_types=1);

require_once __DIR__ . '/veille.php';

/** Services publics ouverts, sans clé ni compte. */
const RADAR_API = [
    'licences' => 'https://www.data.gouv.fr/api/1/datasets/r/fb6c3b2e-da8c-4e69-a719-6a96329e4cb2',
    'entreprises' => 'https://recherche-entreprises.api.gouv.fr/search',
    'mairies' => 'https://api-lannuaire.service-public.fr/api/explore/v2.1/catalog/datasets/api-lannuaire-administration/records',
    'fetes' => 'https://public.opendatasoft.com/api/explore/v2.1/catalog/datasets/evenements-publics-openagenda/records',
];
const RADAR_UA = 'Mozilla/5.0 (compatible; lecture-pages-publiques/1.0)';
const RADAR_PAGE_MAX = 1500000;

function radar_schema(PDO $db): void {
    $db->exec("CREATE TABLE IF NOT EXISTS radar (
      id TEXT PRIMARY KEY, type TEXT NOT NULL, motif TEXT NOT NULL, nom TEXT NOT NULL, ville TEXT NOT NULL DEFAULT '', cp TEXT NOT NULL DEFAULT '',
      dep TEXT NOT NULL, quand TEXT NOT NULL, info TEXT NOT NULL DEFAULT '{}', etat TEXT NOT NULL DEFAULT 'a_ecrire',
      email TEXT, preuve TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT '', site TEXT NOT NULL DEFAULT '',
      cherche_at TEXT, prepare_at TEXT, vu_at TEXT NOT NULL, created_at TEXT NOT NULL)");
    $db->exec('CREATE INDEX IF NOT EXISTS radar_file ON radar(etat, cherche_at)');
}

/** Adresse d'un service public, remplaçable par les tests (réglage « radar_test », que seul le serveur peut écrire). */
function radar_test(string $k) {
    return (json_decode((string)meta_get('radar_test'), true) ?: [])[$k] ?? null;
}
function radar_api(string $k): string { return radar_test($k) ?? RADAR_API[$k]; }

// ------------------------------------------------------------------ mise à jour quotidienne

/** État de chaque source : dernier essai, dernière réussite, nombre de structures, erreur. */
function radar_etat(): array { return (json_decode((string)meta_get('radar_etat'), true) ?: []) + ['compagnies' => [], 'fetes' => []]; }

/** Relit les registres : chaque jour pour les licences, chaque semaine pour les fêtes. Un essai par heure au plus. */
function radar_run(bool $force = false): array {
    $n = [];
    foreach (['compagnies' => ['radar_licences', 20], 'fetes' => ['radar_fetes', 160]] as $k => [$lire, $heures]) {
        $e = radar_etat(); $x = $e[$k];
        if (!$force && (strtotime($x['ok'] ?? '2000-01-01') > time() - $heures * 3600 || strtotime($x['essai'] ?? '2000-01-01') > time() - 3000)) continue;
        $e[$k] = ['essai' => now()] + $x; meta_set('radar_etat', json_encode($e, JSON_UNESCAPED_UNICODE));
        // Après un mois sans lecture réussie, une liste bien plus courte est normale : on ne la compare plus à la précédente.
        try { $n[$k] = $lire(strtotime($x['ok'] ?? '2000-01-01') > strtotime('-30 days') ? (int)$x['n'] : 0); $x = ['essai' => now(), 'ok' => now(), 'n' => $n[$k]]; }
        catch (Throwable $err) { $x = ['essai' => now(), 'erreur' => $err instanceof RuntimeException ? $err->getMessage() : 'Lecture impossible.'] + $x; }
        $e = radar_etat(); $e[$k] = $x; meta_set('radar_etat', json_encode($e, JSON_UNESCAPED_UNICODE));
    }
    // Données personnelles : adresses effacées 3 ans après le dernier envoi. « Ne plus contacter » reste, sans l'adresse.
    db()->prepare("DELETE FROM radar WHERE etat = 'prepare' AND prepare_at < ?")->execute([gmdate('Y-m-d\TH:i:s\Z', strtotime('-3 years'))]);
    return $n;
}

/**
 * Enregistre les structures lues. Celles qui ne sont plus dans le registre (licence renouvelée, fête passée) sortent de la liste.
 * Une structure déjà préparée n'est conseillée à nouveau qu'après 6 mois, et seulement si sa situation a changé.
 */
function radar_enregistre(string $type, array $L, int $avant = 0): int {
    if (count($L) < $avant / 2) throw new RuntimeException('Le registre semble incomplet : la liste précédente est gardée.');
    $db = db(); $t = now(); $db->exec('BEGIN IMMEDIATE'); // chaque fiche est relue puis complétée : personne d'autre n'écrit pendant ce temps
    try {
        $s = $db->prepare("INSERT INTO radar(id, type, motif, nom, ville, cp, dep, quand, info, email, preuve, source, vu_at, created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)
            ON CONFLICT(id) DO UPDATE SET motif = excluded.motif, quand = excluded.quand, vu_at = excluded.vu_at, info = excluded.info,
              etat = CASE WHEN etat = 'prepare' AND quand <> excluded.quand AND prepare_at < ? THEN 'a_ecrire' ELSE etat END");
        foreach ($L as $id => $r) $s->execute([$id, $type, $r['motif'], $r['nom'], $r['ville'] ?? '', $r['cp'], $r['dep'], $r['quand'],
            radar_info($id, $r['info']), $r['email'] ?? null, isset($r['email']) ? 'annonce' : '', $r['source'] ?? '', $t, $t, gmdate('Y-m-d\TH:i:s\Z', strtotime('-180 days'))]);
        $db->prepare("DELETE FROM radar WHERE type = ? AND etat = 'a_ecrire' AND vu_at < ?")->execute([$type, $t]);
        $db->exec('COMMIT');
    } catch (Throwable $e) { $db->exec('ROLLBACK'); throw $e; }
    return count($L);
}

/** Informations d'une fiche, complétées. Fusion en PHP : le SQLite d'un hébergeur n'a pas toujours les fonctions JSON. */
function radar_info(string $id, array $plus): string {
    $s = db()->prepare('SELECT info FROM radar WHERE id = ?'); $s->execute([$id]);
    return json_encode((object)($plus + (json_decode((string)$s->fetchColumn(), true) ?: [])), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
}

/** Titulaires d'une licence de producteur qui ne sont pas des compagnies : lieux, services publics, organisateurs. */
const RADAR_PAS_CIE = "/\\b(commune|mairie|ville de|metropole|agglo\w*|comite des fetes|mjc|maison des jeunes|ligue de l'enseignement|institut|abbaye|conservatoire|office de tourisme|centre (social|culturel))\\b/";

/**
 * Registre des licences (ministère de la Culture, mis à jour chaque jour) : producteurs du spectacle vivant (licence 2) à qui proposer
 * la production, et structures qui prennent leur première licence de diffuseur (licence 3) : bars, associations, communes qui vont acheter.
 */
function radar_licences(int $avant): int {
    $f = tempnam(sys_get_temp_dir(), 'licences');
    try {
        $o = fopen($f, 'w'); $ch = curl_init(radar_api('licences'));
        curl_setopt_array($ch, [CURLOPT_FILE => $o, CURLOPT_FOLLOWLOCATION => true, CURLOPT_MAXREDIRS => 3, CURLOPT_TIMEOUT => 120, CURLOPT_CONNECTTIMEOUT => 10, CURLOPT_USERAGENT => RADAR_UA]);
        $ok = curl_exec($ch) && curl_getinfo($ch, CURLINFO_HTTP_CODE) === 200; fclose($o);
        if (!$ok) throw new RuntimeException('Le registre des licences ne répond pas.');
        $h = fopen($f, 'r'); $col = array_flip(fgetcsv($h, null, ';', '"', '') ?: []);
        foreach (['categorie', 'siren_siret', 'statut_recepisse', 'date_validite', 'date_expire_licence', 'date_depot_dossier', 'type_declaration', 'raison_sociale', 'code_naf_ape', 'departement_siret', 'code_postal_siret'] as $c)
            if (!isset($col[$c])) throw new RuntimeException("Le registre des licences a changé de format (« $c » manque).");
        $fin = $enCours = $cie = $org = []; $recent = gmdate('Y-m-d', strtotime('-120 days')); $six = gmdate('Y-m-d', strtotime('-6 months')); // au-delà, une demande sans réponse est abandonnée
        while (($l = fgetcsv($h, null, ';', '"', '')) !== false) {
            if (count($l) < count($col) || !in_array($l[$col['categorie']], ['2', '3'], true) || !preg_match('/^\d{9}/', $l[$col['siren_siret']], $m)) continue;
            $s = "s$m[0]"; $st = $l[$col['statut_recepisse']]; $val = $l[$col['date_validite']]; $depot = $l[$col['date_depot_dossier']];
            $dep = array_search($l[$col['departement_siret']], VEILLE_DEPS, true);
            $naf = substr(preg_replace('/[^0-9A-Z]/', '', strtoupper($l[$col['code_naf_ape']])), 0, 5); // écrit « 90.01Z », « 9001Z » ou « 90.01Z - Arts… »
            $r = ['nom' => radar_nom($l[$col['raison_sociale']]), 'cp' => $l[$col['code_postal_siret']], 'dep' => (string)$dep];
            if ($l[$col['categorie']] === '3') { // hors métiers du spectacle, de l'audiovisuel et du conseil, qui vendent plus qu'ils n'achètent
                if ($dep && $l[$col['type_declaration']] === 'Première demande' && !preg_match('/^(900|59|7490|70|62|18)/', $naf) && (($st === 'En instruction' && $depot >= $six) || ($st === 'Valide' && $val >= $recent)))
                    $org[$s] = ['motif' => 'organisateur', 'quand' => substr($st === 'Valide' ? $val : $depot, 0, 10), 'info' => ['licence' => $st === 'Valide' ? 'accordée' : 'demandée']] + $r;
                continue;
            }
            if ($st === 'Valide' && $val) $fin[$s] = max($fin[$s] ?? '', ((int)$val + 5) . substr($val, 4)); // une licence vaut cinq ans
            if ($st === 'En instruction') $enCours[$s] = [$l[$col['type_declaration']], $depot];
            // 900 : arts du spectacle ; 9499 : associations ; 9329 : loisirs, où se rangent beaucoup d'artistes.
            if (!$dep || !preg_match('/^(900|9499|9329)/', $naf) || preg_match(RADAR_PAS_CIE, veille_norm($r['nom']))) continue;
            $c = $cie[$s] ?? ['terminee' => '', 'refus' => ''];
            if ($st === 'Expiré') $c['terminee'] = max($c['terminee'], $l[$col['date_expire_licence']]);
            if ($st === 'Invalide') $c['refus'] = max($c['refus'], $depot);
            $cie[$s] = $r + $c;
        }
        fclose($h);
    } finally { @unlink($f); }
    $auj = gmdate('Y-m-d'); $an = gmdate('Y-m-d', strtotime('-1 year')); $trimestre = gmdate('Y-m-d', strtotime('+3 months')); $L = [];
    foreach ($cie as $s => $c) {
        $f = $fin[$s] ?? ''; $t = max($f, $c['terminee']);
        if (isset($enCours[$s])) {
            if ($t !== '' || $enCours[$s][0] !== 'Première demande' || $enCours[$s][1] < $six) continue; // renouvellement déjà déposé : rien à proposer
            [$motif, $quand] = ['attente', $enCours[$s][1]];
        } elseif ($f >= $auj) { if ($f > $trimestre) continue; [$motif, $quand] = ['fin', $f]; }
        elseif ($t >= $an) [$motif, $quand] = ['expiree', $t];
        elseif ($c['refus'] >= $an) [$motif, $quand] = ['refusee', $c['refus']];
        else continue;
        $L['cie:' . substr($s, 1)] = ['motif' => $motif, 'quand' => substr($quand, 0, 10), 'info' => []] + $c;
    }
    $n = radar_enregistre('compagnie', $L, $avant); $O = [];
    foreach ($org as $s => $o) if (!isset($L['cie:' . substr($s, 1)])) $O['org:' . substr($s, 1)] = $o;
    radar_enregistre('organisateur', $O);
    return $n;
}

/** « COMPAGNIE LA TENDRE » → « Compagnie la Tendre ». Un nom déjà écrit en minuscules n'est pas touché. */
function radar_nom(string $s): string {
    $s = trim(preg_replace('/\s+/u', ' ', $s));
    if ($s !== mb_strtoupper($s) || mb_strlen($s) < 5) return $s;
    $s = mb_convert_case(mb_strtolower($s), MB_CASE_TITLE);
    $s = preg_replace_callback("/(?<=[\s'’-])(De|Du|Des|D|La|Le|Les|L|Et|En|Au|Aux|À|A|Sur|Sous)(?=[\s'’-])/u", fn($m) => mb_strtolower($m[0]), $s);
    return preg_replace_callback("/['’]\p{Ll}/u", fn($m) => mb_strtoupper($m[0]), $s);
}

const RADAR_FETES_MOTS = ['fête', 'fêtes', 'noël', 'carnaval', 'artifice', 'pyrotechni', 'embrasement', 'médiéval', 'renaissance', 'halloween',
    'parade', 'déambulation', 'guinguette', 'son et lumière', 'arts de la rue', '14 juillet', 'reconstitution', 'kermesse', 'cavalcade'];
// Tri relu sur les 929 annonces de 2026 dans les 11 départements : environ 115 fêtes utiles, dans 85 communes.
const RADAR_FETE_OUI = "/fetes? (communale|patronale|foraine|medievale|locale|nationale|de village|du |de |des |d'|de l')|(village|ville) en fete|(marche|fete|parade|feerie|magie|village).{0,12} noel|noel (a |au |en |dans |sur |de |des |du )|^noel|carnaval|artifice|pyrotechni|embrasement|(marche|fete|week.end|camp|banquet|festival|spectacle|journees?|foire).{0,15}(medieva|renaissance)|halloween|parade|deambulation|guinguette|son et lumiere|arts de la rue|14 juillet|reconstitution|kermesse|cavalcade/";
const RADAR_FETE_NON = "/don du sang|exposition|conference|atelier|stage|projection|cine|film|lecture|messe|priere|concert|recital|orchestre|chorale|choeur|randonnee|balade|visite|guide|dedicace|webinaire|formation|emploi|metiers|alternance|recrutement|\\bdj\\b|techno|club|soiree|brocante|braderie|vente de|vide.grenier|bourse|loto|tournoi|musee|jeux? |jouets|escape|quiz|apero|brunch|yoga|bien-etre|science|livre|opera|ballet|theatr|cabaret|hotel|terrasse|jardin|ouverture|fermeture|mercredi|fete de la (musique|nature)|fete des (meres|peres|voisins|animaux|formes)|collecte|inscription|vacances|permanence|musique|musicale|chant|piano|jazz|initiation|construction|construire|decouverte|conte|poetique|tai.chi|humanite|heritage|promenade|cuisine|creati|decoration|couronne|sapin|calendrier|carte|bricol|maquillage|pull|repas|gouter|tisane|boum|party|open air|vibes|chocolat|magnetar|spectacle de noel|spectacle . |carnaval des animaux|plantes|histoire|bebe|heure|danse|\\bbal\\b/";
const RADAR_AGENDA_NON = "/don du sang|shotgun|fnac|ticket|cinema|france travail|equipes musicales|mai a velo|librairie|biblio|biblis|mediatheque|histoire de l'art|billetweb|\\bdice\\b|patrimoine|pays d'art|musee|sportif|unesco|universit|decouverte|architecture|jazz|api.week|canal 93/";

/** Agenda public (OpenAgenda) : fêtes de l'an dernier dont l'anniversaire tombe dans 3 à 9 mois, quand la commune prépare la suivante. Une ligne par commune. */
function radar_fetes(int $avant): int {
    $de = gmdate('Y-m-d', strtotime('+90 days -1 year')); $a = gmdate('Y-m-d', strtotime('+270 days -1 year'));
    $where = 'location_department in ("' . implode('","', VEILLE_DEPS) . "\") and firstdate_begin >= date'$de' and firstdate_begin <= date'$a' and ("
        . implode(' or ', array_map(fn($m) => "title_fr like \"$m\"", RADAR_FETES_MOTS)) . ')';
    $L = []; $debut = 0;
    do {
        $j = veille_http(radar_api('fetes') . '?' . http_build_query(['where' => $where, 'order_by' => 'firstdate_begin', 'limit' => 100, 'offset' => $debut,
            'select' => 'title_fr,firstdate_begin,location_insee,location_city,location_postalcode,location_department,originagenda_title,canonicalurl,registration']));
        if ($j === null) throw new RuntimeException("L'agenda public ne répond pas.");
        foreach ($j['results'] ?? [] as $r) {
            $titre = trim((string)$r['title_fr']); $t = veille_norm($titre); $insee = (string)$r['location_insee'];
            if (!preg_match('/^\d[\dAB]\d{3}$/', $insee) || !preg_match(RADAR_FETE_OUI, $t) || preg_match(RADAR_FETE_NON, $t) || preg_match(RADAR_AGENDA_NON, veille_norm((string)$r['originagenda_title']))) continue;
            $titre = mb_strimwidth($titre, 0, 90, '…');
            if (isset($L["fete:$insee"])) { $L["fete:$insee"]['info']['autres'][$titre] = 1; continue; }
            $contact = array_column(array_filter((array)json_decode((string)$r['registration'], true), fn($x) => ($x['type'] ?? '') === 'email'), 'value')[0] ?? '';
            $L["fete:$insee"] = ['motif' => str_contains($t, 'noel') ? 'noel' : 'fete', 'nom' => (string)$r['location_city'], 'ville' => (string)$r['location_city'], 'cp' => (string)$r['location_postalcode'],
                'dep' => (string)array_search($r['location_department'], VEILLE_DEPS, true), 'quand' => substr((string)$r['firstdate_begin'], 0, 10),
                'info' => ['titre' => $titre, 'autres' => []], 'source' => (string)$r['canonicalurl']]
                + (filter_var($contact, FILTER_VALIDATE_EMAIL) ? ['email' => mb_strtolower($contact)] : []);
        }
        $debut += 100;
    } while (count($j['results'] ?? []) === 100 && $debut < 2000);
    foreach ($L as &$x) $x['info']['autres'] = array_slice(array_keys($x['info']['autres']), 0, 3);
    unset($x);
    return radar_enregistre('fete', $L, $avant);
}

// ------------------------------------------------------------------ recherche des adresses e-mail

/** Cherche les adresses manquantes pendant $secondes, les plus urgentes d'abord. Reprend où il s'est arrêté. */
function radar_chercher(int $secondes): array {
    $db = db(); $fin = microtime(true) + $secondes; $n = $trouves = 0;
    $aFaire = "FROM radar WHERE etat = 'a_ecrire' AND cherche_at IS NULL";
    while (microtime(true) < $fin) {
        $r = $db->query("SELECT * $aFaire ORDER BY CASE WHEN motif = 'fin' THEN 0 WHEN type = 'fete' THEN 1 WHEN motif IN ('organisateur','attente') THEN 2 ELSE 3 END,
            CASE WHEN motif IN ('fin','noel','fete') THEN quand END, quand DESC LIMIT 1")->fetch();
        if (!$r) break;
        $p = $db->prepare('UPDATE radar SET cherche_at = ? WHERE id = ? AND cherche_at IS NULL'); $p->execute([now(), $r['id']]);
        if (!$p->rowCount()) continue; // déjà prise par la tâche planifiée
        try { $maj = $r['type'] === 'fete' ? radar_mairie($r, substr($r['id'], 5)) : radar_structure($r); }
        catch (Throwable) { $maj = []; } // une page illisible ne bloque pas la file
        if ($maj === null) { // service public muet : on réessaiera
            $db->prepare('UPDATE radar SET cherche_at = NULL WHERE id = ?')->execute([$r['id']]); break;
        }
        radar_maj($r['id'], $maj); $n++; $trouves += !empty($maj['email']);
    }
    return ['cherches' => $n, 'trouves' => $trouves, 'reste' => (int)$db->query("SELECT COUNT(*) $aFaire")->fetchColumn()];
}

function radar_maj(string $id, array $maj): void {
    if (!$maj) return;
    if (isset($maj['info'])) $maj['info'] = radar_info($id, $maj['info']);
    db()->prepare('UPDATE radar SET ' . implode(', ', array_map(fn($k) => "$k = ?", array_keys($maj))) . ' WHERE id = ?')->execute([...array_values($maj), $id]);
}

/** Adresse officielle de la mairie (annuaire de l'administration). Null si l'annuaire ne répond pas. */
function radar_mairie(array $r, string $insee): ?array {
    if ($r['email']) return []; // contact publié dans l'annonce de la fête
    $j = veille_http(radar_api('mairies') . '?' . http_build_query(['limit' => 1, 'where' => 'pivot like "mairie" and code_insee_commune="' . $insee . '"', 'select' => 'nom,adresse_courriel,telephone,site_internet']));
    if ($j === null) return null;
    $m = $j['results'][0] ?? []; $e = mb_strtolower(trim(explode(';', (string)($m['adresse_courriel'] ?? ''))[0]));
    $site = json_decode((string)($m['site_internet'] ?? ''), true)[0]['valeur'] ?? '';
    $tel = json_decode((string)($m['telephone'] ?? ''), true)[0]['valeur'] ?? '';
    return ['nom' => (string)($m['nom'] ?? $r['nom']), 'site' => preg_match('~^https?://~', $site) ? $site : '', 'info' => ['tel' => $tel]] + (filter_var($e, FILTER_VALIDATE_EMAIL) ? ['email' => $e, 'preuve' => 'officiel'] : []);
}

/** Fiche de l'État (existe-t-elle encore, s'oppose-t-elle à la prospection ?), puis site de la structure. Null si l'État ne répond pas. */
function radar_structure(array $r): ?array {
    $siren = substr($r['id'], 4);
    $j = veille_http(radar_api('entreprises') . "?q=$siren&per_page=1");
    if ($j === null) return null;
    $e = $j['results'][0] ?? []; $siege = $e['siege'] ?? [];
    $raison = ($e['siren'] ?? '') !== $siren || !empty($e['opposition_diffusion_commerciale']) || ($siege['statut_diffusion_etablissement'] ?? 'O') !== 'O' ? 'opposition'
        : (($e['etat_administratif'] ?? 'A') !== 'A' ? 'fermee' : '');
    if ($raison) return ['etat' => 'ignore', 'info' => ['raison' => $raison]];
    $maj = ['nom' => radar_nom((string)($e['nom_raison_sociale'] ?: $r['nom'])), 'ville' => radar_nom(preg_replace('/\s+\d+$|\s*CEDEX.*/i', '', (string)($siege['libelle_commune'] ?? ''))),
        'cp' => (string)($siege['code_postal'] ?? $r['cp']), 'info' => ['adresse' => radar_nom((string)($siege['adresse'] ?? ''))]];
    if (str_starts_with((string)($e['activite_principale'] ?? ''), '84.11') && preg_match('/^\d[\dAB]\d{3}$/', (string)($siege['commune'] ?? ''))) {
        $m = radar_mairie(['nom' => $maj['nom'], 'email' => null], $siege['commune']);
        return $m === null ? null : ['info' => $maj['info'] + $m['info']] + $m + $maj;
    }
    $fin = microtime(true) + 25; $mieux = [];
    foreach (radar_domaines([$maj['nom'], (string)($e['sigle'] ?? '')]) as $d) {
        if (microtime(true) > $fin) break;
        if (!radar_ip($d) && !radar_ip($d = "www.$d")) continue;
        $x = radar_site("https://$d/", $maj + $r);
        if ($x && $x['rang'] > ($mieux['rang'] ?? 0)) $mieux = $x;
        if (($mieux['rang'] ?? 0) > 10) break; // site prouvé et adresse trouvée
    }
    unset($mieux['rang']);
    return $maj + $mieux;
}

const RADAR_GENERIQUES = ['compagnie', 'cie', 'cies', 'association', 'asso', 'ass', 'assoc', 'sarl', 'sas', 'sasu', 'scop', 'scic', 'theatrale', 'production', 'productions', 'prod'];
const RADAR_ARTICLES = ['la', 'le', 'les', 'l', 'de', 'du', 'des', 'd', 'et', 'a', 'au', 'aux', 'en', 'un', 'une'];
function radar_mots(string $s): array { return preg_split('/[^a-z0-9]+/', veille_norm($s), -1, PREG_SPLIT_NO_EMPTY); }

/** Noms de domaine plausibles d'une structure : son nom, son sigle, avec « compagnie » ou « cie ». */
function radar_domaines(array $noms): array {
    $S = [];
    foreach ($noms as $nom) {
        $m = radar_mots($nom); $avec = array_values(array_diff($m, RADAR_GENERIQUES)); $court = $avec;
        while (count($court) > 1 && in_array($court[0], RADAR_ARTICLES, true)) array_shift($court);
        foreach ([$m, $avec, $court] as $v) if (strlen(implode('', $v)) >= 5) array_push($S, implode('', $v), implode('-', $v));
        foreach ([$court, $avec] as $v) if (strlen(implode('', $v)) >= 3) array_push($S, 'compagnie' . implode('', $v), 'cie' . implode('', $v), 'compagnie-' . implode('-', $v), 'cie-' . implode('-', $v));
    }
    $S = array_filter(array_unique($S), fn($x) => strlen($x) >= 5 && strlen($x) <= 60);
    $D = []; foreach (['fr', 'com', 'org', 'net'] as $t) foreach ($S as $x) $D[] = "$x.$t";
    return $D;
}

/** Adresse IP publique du site, ou null. Aucune adresse interne n'est jamais lue (toutes les réponses du DNS sont contrôlées). */
function radar_ip(string $h): ?string {
    if ($t = radar_test('sites')) return $t[$h] ?? null;
    if (!preg_match('/^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/', $h)) return null;
    $L = @gethostbynamel($h) ?: [];
    foreach ($L as $ip) if (!filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4 | FILTER_FLAG_GLOBAL_RANGE)) return null;
    return $L[0] ?? null;
}

/** Lit une page publique : http ou https, port habituel, 1,5 Mo et 8 secondes au plus, chaque redirection contrôlée comme la première adresse. */
function radar_page(string $url): ?array {
    for ($i = 0; $i < 5; $i++) {
        $u = parse_url($url) ?: []; $h = strtolower($u['host'] ?? ''); $p = $u['scheme'] ?? '';
        if (!in_array($p, ['http', 'https'], true) || isset($u['user']) || isset($u['port']) || !($ip = radar_ip($h))) return null;
        $corps = ''; $ch = curl_init($url); $port = $p === 'https' ? 443 : 80;
        curl_setopt_array($ch, [CURLOPT_PROTOCOLS => CURLPROTO_HTTP | CURLPROTO_HTTPS, CURLOPT_FOLLOWLOCATION => false, CURLOPT_IPRESOLVE => CURL_IPRESOLVE_V4,
            CURLOPT_TIMEOUT => 8, CURLOPT_CONNECTTIMEOUT => 4, CURLOPT_USERAGENT => RADAR_UA, CURLOPT_ENCODING => '', CURLOPT_HTTPHEADER => ['Accept: text/html', 'Accept-Language: fr-FR,fr;q=0.9'],
            CURLOPT_WRITEFUNCTION => function ($c, $d) use (&$corps) { $corps .= $d; return strlen($corps) > RADAR_PAGE_MAX ? 0 : strlen($d); }]
            + (str_contains($ip, ':') ? [CURLOPT_CONNECT_TO => ["$h:$port:$ip"]] : [CURLOPT_RESOLVE => ["$h:$port:$ip"]]));
        curl_exec($ch);
        $code = curl_getinfo($ch, CURLINFO_HTTP_CODE); $type = (string)curl_getinfo($ch, CURLINFO_CONTENT_TYPE); $suite = (string)curl_getinfo($ch, CURLINFO_REDIRECT_URL);
        if ($code >= 300 && $code < 400 && $suite) { $url = $suite; continue; }
        if ($code !== 200 || !preg_match('~^text/(html|plain)~i', $type)) return null;
        $jeu = preg_match('/charset=["\']?([\w-]+)/i', $type . ' ' . substr($corps, 0, 2000), $m) ? strtoupper($m[1]) : 'UTF-8';
        if ($jeu !== 'UTF-8' && in_array($jeu, ['ISO-8859-1', 'ISO-8859-15', 'WINDOWS-1252'], true)) $corps = mb_convert_encoding($corps, 'UTF-8', $jeu);
        return ['url' => $url, 'html' => mb_scrub($corps, 'UTF-8')];
    }
    return null;
}

function radar_texte(string $html): string {
    $t = preg_replace(['~<(script|style|noscript)\b[^>]*>.*?</\1>~is', '~<!--.*?-->~s', '~<[^<>]*>~'], ' ', $html) ?? strip_tags($html);
    return preg_replace('/\s+/u', ' ', html_entity_decode($t, ENT_QUOTES | ENT_HTML5, 'UTF-8')) ?? '';
}

/** Adresses e-mail publiées dans une page, y compris masquées contre les robots (Cloudflare, « [at] », lettres décalées). */
function radar_emails(string $html): array {
    $L = [];
    preg_match_all('~(?:data-cfemail="|/cdn-cgi/l/email-protection#)([0-9a-f]{6,200})~i', $html, $m);
    foreach ($m[1] as $x) { $b = @hex2bin($x) ?: ''; $e = ''; for ($i = 1; $i < strlen($b); $i++) $e .= $b[$i] ^ $b[0]; $L[] = $e; }
    $t = html_entity_decode($html, ENT_QUOTES | ENT_HTML5, 'UTF-8');
    $t = preg_replace(['/\s?[\[({]\s?(?:at|arobase|@)\s?[\])}]\s?/i', '/\s?[\[({]\s?(?:dot|point)\s?[\])}]\s?/i'], ['@', '.'], $t) ?? '';
    preg_match_all('/mailto:([^"\'?>\s]{5,200})/i', $t, $m); foreach ($m[1] as $x) $L[] = rawurldecode($x);
    preg_match_all('/(?<![\w.%+\'-])[\w.%+-]{1,64}@[a-z0-9.-]{1,190}\.[a-z]{2,24}(?![a-z0-9])/i', $t, $m); array_push($L, ...$m[0]);
    $L = array_map(fn($e) => strtolower(trim(str_ends_with($e, '.pbz') ? str_rot13($e) : $e, " .\t\n")), $L);
    return array_values(array_unique(array_filter($L, fn($e) => filter_var($e, FILTER_VALIDATE_EMAIL)
        && !preg_match('/\.(png|jpe?g|gif|svg|webp|css|js)$|sentry|wixpress|example|exemple|domain\.|votre|^(email|nom|name|user|prenom|adresse|your|abc)@|@(ovh|monsite|site|mail)\.|postmaster|webmaster|^(rgpd|dpo|abuse|noreply|no-reply)/', $e))));
}

/** Pages du même site où l'on trouve d'habitude l'adresse et le numéro SIREN : contact, mentions légales, présentation. */
function radar_liens(string $html, string $base): array {
    $b = parse_url($base); $racine = "$b[scheme]://$b[host]"; $hote = preg_replace('/^www\./', '', $b['host']); $L = [];
    preg_match_all('~<a\s[^<>]*?href=["\']([^"\'#<>]+)[^<>]*>(.{0,300}?)</a>~is', $html, $m, PREG_SET_ORDER);
    foreach ($m as [, $href, $label]) {
        $href = trim(html_entity_decode($href)); $u = $href;
        if (str_starts_with($href, '//')) $u = "$b[scheme]:$href";
        elseif (str_starts_with($href, '/')) $u = $racine . $href;
        elseif (!preg_match('~^[a-z][a-z0-9+.-]*:~i', $href)) $u = $racine . preg_replace('~[^/]*$~', '', $b['path'] ?? '/') . $href;
        if (preg_replace('/^www\./', '', (string)parse_url($u, PHP_URL_HOST)) !== $hote || preg_match('/\.(pdf|jpe?g|png|gif|zip|docx?|mp[34])$/i', $u)) continue;
        $t = veille_norm(rawurldecode((string)parse_url($u, PHP_URL_PATH)) . ' ' . strip_tags($label));
        foreach (['contact', 'mentions|legal', 'propos|qui.sommes|compagnie|equipe|association|infos'] as $rang => $re) if (preg_match("/$re/", $t)) { $L[$u] ??= $rang * 1000 + strlen($u); break; }
    }
    asort($L);
    return array_slice(array_keys($L), 0, 5);
}

/** Chemins interdits aux robots par le site (robots.txt, règles pour tous). */
function radar_interdits(string $txt): array {
    $L = []; $tous = $agent = false;
    foreach (preg_split('/\R/', $txt) as $l) {
        if (!preg_match('/^\s*(user-agent|disallow)\s*:\s*([^#\s]*)/i', $l, $m)) continue;
        if (strtolower($m[1]) === 'user-agent') { $tous = ($agent && $tous) || $m[2] === '*'; $agent = true; continue; }
        $agent = false; if ($tous && $m[2] !== '') $L[] = rtrim($m[2], '*$');
    }
    return $L;
}

/**
 * Est-ce bien le site de cette structure ? « siren » : son numéro est écrit sur le site (25 sites justes sur 25 relus à la main).
 * « nom_ville » : son nom, le vocabulaire du spectacle et sa commune (19 sur 20). « nom » : le nom seul, à vérifier (moins d'un sur deux).
 */
function radar_preuve(string $texte, array $r): string {
    $t = ' ' . implode(' ', radar_mots($texte)) . ' ';
    if (preg_match('/domain (name )?(is )?(for sale|may be for sale)|buy this domain|domaine (est )?a vendre|ce domaine|hugedomains|afternic|site en construction|under construction/', $t)) return '';
    preg_match_all('/\d[\d\s\x{a0}\x{202f}.]{7,24}\d/u', $texte, $m);
    foreach ($m[0] as $x) if (str_contains(preg_replace('/\D/', '', $x), substr($r['id'], 4))) return 'siren';
    $mots = array_values(array_diff(radar_mots($r['nom']), RADAR_GENERIQUES, RADAR_ARTICLES)) ?: radar_mots($r['nom']); $nom = implode('', $mots);
    if (array_filter($mots, fn($x) => !str_contains($t, " $x ")) && !str_contains(str_replace(' ', '', $t), $nom)) return '';
    preg_match_all('/ (compagnie|cie|spectacles?|theatre|danse|choregraphe?|choregraphique|cirque|concerts?|musiciens?|musique|marionnettes?|comedienn?e?s?|artistes?|creation|tournees?|scene|conte|clown|opera|ensemble|orchestre|chanson)(?= )/', $t, $m);
    $art = count(array_unique($m[1])); $ville = implode(' ', radar_mots($r['ville']));
    $ici = ($r['cp'] !== '' && str_contains($texte, $r['cp'])) || ($ville !== '' && !str_starts_with($ville, 'paris') && str_contains($t, " $ville "));
    return $art >= 3 && $ici && strlen($nom) >= 8 ? 'nom_ville' : ($art ? 'nom' : '');
}

/** Meilleure adresse d'un site : [adresse, page]. Celle de la structure d'abord, jamais celle d'un hébergeur ou d'une agence. */
function radar_choisir(array $trouves, string $hote, string $nom): ?array {
    $hote = preg_replace('/^www\./', '', $hote); $mots = array_filter(radar_mots($nom), fn($x) => strlen($x) > 4); $mieux = null; $note = 99;
    foreach ($trouves as $e => $page) {
        [$l, $d] = explode('@', $e);
        $boite = preg_match('/^(gmail|hotmail|outlook|live|yahoo|ymail|orange|wanadoo|free|sfr|laposte|neuf|bbox|icloud|me|gmx|protonmail|proton|riseup|mailo|numericable|aol|msn|club-internet)\./', $d);
        if ($d !== $hote && !str_ends_with($hote, ".$d") && !str_ends_with($d, ".$hote") && !$boite && !array_filter($mots, fn($x) => str_contains($e, $x))) continue; // un tiers : agence, partenaire, hébergeur
        $n = 9; foreach (['^contact', 'contact', '^(la)?(cie|compagnie)', '^prod|production', '^admin', 'diff', '^info', 'asso'] as $i => $re) if (preg_match("/$re/", $l)) { $n = $i; break; }
        if ($n === 9 && array_filter($mots, fn($x) => str_contains($e, $x))) $n = 8;
        if ($n < $note && (radar_test('sites') || checkdnsrr($d, 'MX') || checkdnsrr($d, 'A'))) { $note = $n; $mieux = [$e, $page]; }
    }
    return $mieux;
}

/** Lit un site (accueil, contact, mentions légales) : preuve, adresse et page où elle est publiée. $choisi : site indiqué par Louis, donc sans preuve à fournir. */
function radar_site(string $url, array $r, bool $choisi = false): ?array {
    $p = radar_page($url) ?? (str_starts_with($url, 'https://') ? radar_page(preg_replace('~^https~', 'http', $url)) : null);
    if (!$p) return null;
    $texte = radar_texte($p['html']); $b = parse_url($p['url']); $racine = "$b[scheme]://$b[host]";
    $preuve = 'saisie';
    $trouves = array_fill_keys(radar_emails($p['html']), $p['url']);
    $L = radar_liens($p['html'], $p['url']);
    $interdits = radar_interdits(radar_page("$racine/robots.txt")['html'] ?? '');
    if (in_array('/', $interdits, true)) return null; // ce site refuse les lectures automatiques
    foreach ($L as $u) { // la page d'accueil ne prouve pas toujours : les mentions légales portent souvent le SIREN
        $chemin = parse_url($u, PHP_URL_PATH) ?: '/';
        if (array_filter($interdits, fn($x) => str_starts_with($chemin, $x)) || !($q = radar_page($u))) continue;
        $texte .= ' ' . radar_texte($q['html']); $trouves += array_fill_keys(radar_emails($q['html']), $q['url']);
    }
    if (!$choisi && !($preuve = radar_preuve($texte, $r))) return null;
    $e = radar_choisir($trouves, $b['host'], $r['nom']);
    // Un site moins sûr mais avec une adresse passe avant un site certain qui n'en publie pas ; « nom » seul reste à vérifier.
    return ['rang' => ['nom' => 1, 'nom_ville' => 3, 'siren' => 5, 'saisie' => 7][$preuve] + ($e ? ($preuve === 'nom' ? 1 : 10) : 0), 'site' => "$racine/"]
        + ($e ? ['email' => $e[0], 'preuve' => $preuve, 'source' => $e[1]] : []);
}

// ------------------------------------------------------------------ messages et fichier pour CyberMailer

/** Phrase personnelle de chaque contact : c'est elle qui rend le message unique. Elle arrive dans CyberMailer par la colonne « phrase ». */
function radar_phrase(array $r): string {
    $q = date_fr($r['quand']);
    return match ($r['motif']) {
        'fin' => $r['quand'] >= gmdate('Y-m-d') ? "Votre licence d'entrepreneur de spectacles se termine le $q." : "Votre licence d'entrepreneur de spectacles s'est terminée le $q.",
        'expiree' => "Dans le registre public, votre licence d'entrepreneur de spectacles s'est terminée le $q, sans renouvellement visible.",
        'refusee' => "Dans le registre public, votre demande de licence déposée le $q est marquée « Invalide ».",
        'attente' => "Votre première demande de licence d'entrepreneur de spectacles, déposée le $q, est en cours d'instruction.",
        'organisateur' => ($r['info']['licence'] ?? '') === 'accordée' ? "Vous avez depuis le $q votre première licence de diffuseur de spectacles." : "Vous avez demandé le $q votre première licence de diffuseur de spectacles.",
        // Accolades, crochets et barres ont un sens dans CyberMailer ; les émoticônes passent mal dans un e-mail.
        default => "Le $q, {$r['ville']} accueillait « " . trim(preg_replace(['/[{}\[\]|]|[^\p{L}\p{M}\p{N}\p{P}\p{Zs}€°+=]/u', '/\s+/u'], ['', ' '], $r['info']['titre'] ?? '')) . ' ».',
    };
}

/** Messages à copier dans CyberMailer. Seules variables admises là-bas : {{prenom}}, {{nom}}, {{entreprise}} ; ici « nom » porte la phrase personnelle. */
function radar_messages(): array {
    $sig = "\n\nBien cordialement,\n{signature}\n\n";
    $offre = "- Contrats, salaires, déclarations et factures : CREANYX s'en charge.\n- Notre part est de 10 % des montants facturés. Pour une date à 2 000 € HT, 1 800 € financent les salaires, les cotisations, les frais et la compagnie.\n- Le reversement arrive sous 15 jours après le paiement de l'organisateur, avec un relevé.\n- Pour arrêter, un mois de préavis suffit.\n\nCalculez votre part : https://creanyx.fr/production-artistes/?c=licences\n\nDix minutes au téléphone cette semaine ?";
    $vente = "- Un seul contrat : artistes déclarés, salaires et cotisations compris.\n- Aucun acompte : la facture arrive après la représentation.";
    $registre = "Vos coordonnées viennent du registre public des licences et de votre site.";
    $agenda = "La fête était annoncée dans l'agenda public OpenAgenda. Votre adresse vient de cette annonce ou de l'annuaire officiel des mairies.";
    $relCie = fn(string $o) => ['jours' => 10, 'objet' => $o, 'corps' => "Bonjour,\n\nAvez-vous une date prévue dans les prochains mois ? Envoyez-moi le lieu, le jour et le prix de vente : je vous réponds avec le montant exact qui vous revient.\n\nhttps://creanyx.fr/production-artistes/?c=licences$sig$registre"];
    $relOrg = fn(string $o, string $lien, string $origine) => ['jours' => 10, 'objet' => $o, 'corps' => "Bonjour,\n\nSi une date se prépare, répondez simplement avec le jour, le lieu et une idée de budget : je vous propose un spectacle sous 48 h.\n\n$lien$sig$origine"];
    return [
        'licence' => ['titre' => 'Compagnies dont la licence se termine ou est terminée', 'motifs' => ['fin', 'expiree'],
            'pourquoi' => "Sans licence, une compagnie ne peut plus produire ses dates. C'est le moment où votre production exécutive lui rend le plus service.",
            'objet' => 'Votre licence de spectacles : deux solutions',
            'corps' => "Bonjour,\n\n{{nom}}\n\nVous pouvez la renouveler en ligne : comptez un mois entre le dépôt du dossier et la nouvelle licence. Si c'est déjà fait, oubliez ce message.\n\nVous pouvez aussi continuer à jouer sans structure à gérer. CREANYX devient producteur et employeur pour vos dates. Vous gardez vos choix artistiques et vos contacts.\n\n$offre$sig$registre",
            'relance' => $relCie('Re : votre licence de spectacles')],
        'refusee' => ['titre' => 'Compagnies dont la demande de licence est refusée', 'motifs' => ['refusee'],
            'pourquoi' => "Leur dossier est marqué « Invalide » et elles n'ont pas d'autre licence : leurs dates sont bloquées.",
            'objet' => 'Votre demande de licence : jouer en attendant',
            'corps' => "Bonjour,\n\n{{nom}} C'est le cas, par exemple, quand une pièce du dossier manque. Vous pouvez déposer une nouvelle demande en ligne : comptez un mois. Si c'est déjà réglé, oubliez ce message.\n\nEn attendant, vos dates peuvent avoir lieu. CREANYX devient producteur et employeur, avec ses propres licences. Vous gardez vos choix artistiques et vos contacts.\n\n$offre$sig$registre",
            'relance' => $relCie('Re : votre demande de licence')],
        'attente' => ['titre' => 'Compagnies qui attendent leur première licence', 'motifs' => ['attente'],
            'pourquoi' => "Tant que la demande est en instruction, elles ne peuvent pas produire. Une date déjà vendue peut passer par CREANYX.",
            'objet' => 'Vos premières dates, sans attendre la licence',
            'corps' => "Bonjour,\n\n{{nom}} D'ici à la réponse, votre structure ne peut pas encore produire de spectacle.\n\nSi une date arrive avant, CREANYX la produit avec ses propres licences et devient l'employeur des artistes. Vous gardez vos choix artistiques et vos contacts.\n\n$offre$sig$registre",
            'relance' => $relCie('Re : vos premières dates')],
        'organisateur' => ['titre' => 'Nouveaux organisateurs de spectacles', 'motifs' => ['organisateur'],
            'pourquoi' => "Bars, associations et communes qui prennent leur première licence de diffuseur : ils vont acheter des spectacles et n'ont pas encore de fournisseur habituel.",
            'objet' => 'Vos premiers spectacles : un catalogue prêt à jouer',
            'corps' => "Bonjour,\n\n{{nom}} Nous produisons des spectacles prêts à jouer : magie, cirque, musique, contes et déambulations.\n\n$vente\n\nLe catalogue, avec un devis immédiat : https://creanyx.fr/spectacles/?c=organisateurs\n\nDonnez-moi une date et un budget : je vous réponds sous 48 h.$sig$registre",
            'relance' => $relOrg('Re : vos premiers spectacles', 'https://creanyx.fr/spectacles/?c=organisateurs', $registre)],
        'noel' => ['titre' => 'Communes qui refont un marché ou une fête de Noël', 'motifs' => ['noel'],
            'pourquoi' => "Leur dernière édition a eu lieu il y a 3 à 9 mois : elles préparent la suivante, et les dates de décembre partent les premières.",
            'objet' => 'Votre prochain Noël : déambulations et spectacles',
            'corps' => "Bonjour,\n\n{{nom}} Préparez-vous déjà la prochaine édition ?\n\nNos spectacles de Noël se jouent en déambulation ou en spectacle fixe, sans flamme : lutins, farfadettes aux bulles, magie, contes.\n\n$vente Pour une commune, elle passe par Chorus Pro.\n\nLes spectacles, avec un devis immédiat : https://creanyx.fr/spectacle-marche-de-noel/?c=fetes-noel\n\nDonnez-moi votre date : je vous réponds sous 48 h.$sig$agenda",
            'relance' => $relOrg('Re : votre prochain Noël', 'https://creanyx.fr/spectacle-marche-de-noel/?c=fetes-noel', $agenda)],
        'fete' => ['titre' => 'Communes qui refont une fête', 'motifs' => ['fete'],
            'pourquoi' => "La même fête a eu lieu l'an dernier et revient dans 3 à 9 mois : le programme se décide maintenant.",
            'objet' => 'Votre prochaine fête : des spectacles prêts à jouer',
            'corps' => "Bonjour,\n\n{{nom}} Préparez-vous déjà la prochaine édition ?\n\nNous produisons des spectacles prêts à jouer : déambulations, cirque, magie, contes et musique. Nos spectacles de rue et déambulations se jouent sans flamme : ils ont lieu même si la préfecture interdit les feux.\n\n$vente Pour une commune, elle passe par Chorus Pro.\n\nLe catalogue, avec un devis immédiat : https://creanyx.fr/spectacles/?c=fetes\n\nDonnez-moi la date, le lieu et une idée de budget : je vous réponds sous 48 h.$sig$agenda",
            'relance' => $relOrg('Re : votre prochaine fête', 'https://creanyx.fr/spectacles/?c=fetes', $agenda)],
    ];
}

/** Où en est une structure : prête à écrire, adresse à vérifier, sans adresse, recherche à venir, déjà préparée, ou à ne pas contacter. */
const RADAR_VUE = "CASE WHEN etat <> 'a_ecrire' THEN etat WHEN email IS NOT NULL THEN CASE WHEN preuve = 'nom' THEN 'verifier' ELSE 'pret' END WHEN cherche_at IS NULL THEN 'attente' ELSE 'sans' END";

function radar_groupe(string $g): array {
    $m = radar_messages()[$g]['motifs'] ?? throw new RuntimeException('Groupe inconnu.');
    return ['motif IN (' . implode(',', array_fill(0, count($m), '?')) . ')', $m];
}

/** Compteurs de chaque groupe et, si demandé, les 200 structures les plus urgentes d'un groupe. */
function radar_list(string $groupe = '', string $vue = 'pret'): array {
    $db = db(); $de = []; $n = []; $M = radar_messages();
    foreach ($M as $k => $m) foreach ($m['motifs'] as $x) $de[$x] = $k;
    foreach ($db->query('SELECT motif, ' . RADAR_VUE . " vue, COUNT(*) n, MIN(CASE WHEN motif = 'fin' THEN quand END) d FROM radar GROUP BY 1, 2") as $r) {
        $x = &$n[$de[$r['motif']]][$r['vue']]; $x = ['n' => ($x['n'] ?? 0) + (int)$r['n'], 'prochaine' => $x['prochaine'] ?? $r['d']]; unset($x);
    }
    $L = [];
    if ($groupe !== '') {
        [$w, $p] = radar_groupe($groupe);
        $s = $db->prepare("SELECT * FROM radar WHERE $w AND " . RADAR_VUE . " = ? ORDER BY CASE WHEN motif IN ('fin','noel','fete') THEN quand ELSE '9' END, quand DESC, id LIMIT 200"); $s->execute([...$p, $vue]);
        foreach ($s as $r) { $r['info'] = json_decode($r['info'], true); $L[] = $r + ['phrase' => radar_phrase($r)]; }
    }
    return ['etat' => radar_etat(), 'groupes' => $M, 'n' => $n, 'lignes' => $L];
}

/** Décision de Louis sur une structure : ne plus contacter, remettre, confirmer ou saisir une adresse, indiquer son site. */
function radar_save(array $in): array {
    $s = db()->prepare('SELECT * FROM radar WHERE id = ?'); $s->execute([(string)($in['id'] ?? '')]);
    $r = $s->fetch() ?: throw new RuntimeException('Cette structure n\'est plus dans la liste.');
    $raison = json_decode($r['info'], true)['raison'] ?? '';
    if ($r['etat'] === 'ignore' && $raison !== 'vous') throw new RuntimeException($raison === 'fermee' ? 'Cette structure est fermée.' : 'Cette structure refuse la prospection : la loi interdit de lui écrire.');
    if (($in['etat'] ?? '') === 'ignore') $maj = ['etat' => 'ignore', 'email' => null, 'preuve' => '', 'source' => '', 'info' => ['raison' => 'vous']];
    elseif (($in['etat'] ?? '') === 'a_ecrire') $maj = ['etat' => 'a_ecrire', 'info' => ['raison' => null]] + ($r['email'] ? [] : ['cherche_at' => null]);
    elseif (!empty($in['confirme']) && $r['email']) $maj = ['preuve' => 'saisie'];
    elseif (isset($in['email'])) {
        $e = mb_strtolower(trim((string)$in['email']));
        if (!filter_var($e, FILTER_VALIDATE_EMAIL)) throw new RuntimeException('Cette adresse e-mail n\'est pas valide.');
        $maj = ['email' => $e, 'preuve' => 'saisie', 'source' => ''];
    } else {
        $u = trim((string)($in['site'] ?? '')); if ($u !== '' && !preg_match('~^[a-z][a-z0-9+.-]*:~i', $u)) $u = "https://$u";
        $maj = radar_site($u, $r, true) ?? throw new RuntimeException('Ce site ne répond pas, ou refuse la lecture automatique. Copiez son adresse e-mail à la main.');
        if (empty($maj['email'])) throw new RuntimeException('Aucune adresse e-mail publiée sur ce site : essayez le téléphone ou le formulaire de contact.');
        unset($maj['rang']);
    }
    radar_maj($r['id'], $maj);
    return $maj;
}

/** Fichier CSV d'un groupe pour CyberMailer, une ligne par adresse ; les structures passent en « préparé ». $refaire : redonne le dernier fichier. */
function radar_export(string $groupe, bool $refaire = false): array {
    [$w, $p] = radar_groupe($groupe); $db = db(); $db->exec('BEGIN IMMEDIATE');
    try {
        $s = $db->prepare("SELECT * FROM radar WHERE $w AND " . ($refaire ? "etat = 'prepare' AND prepare_at = (SELECT MAX(prepare_at) FROM radar WHERE $w AND etat = 'prepare')" : RADAR_VUE . " = 'pret'") . ' ORDER BY dep, nom');
        $s->execute($refaire ? [...$p, ...$p] : $p); $R = $s->fetchAll();
        if (!$R) throw new RuntimeException('Aucune adresse prête dans ce groupe.');
        $f = fopen('php://temp', 'w+'); fwrite($f, "\u{FEFF}"); $vus = [];
        fputcsv($f, ['email', 'phrase', 'entreprise', 'ville', 'code_postal', 'departement', 'origine_adresse', 'site'], ';', '"', '');
        foreach ($R as $r) {
            if (isset($vus[$r['email']])) continue;
            $vus[$r['email']] = 1; $r['info'] = json_decode($r['info'], true);
            // Un tableur prend =, +, - ou @ en début de case pour une formule.
            fputcsv($f, array_map(fn($x) => ltrim($x, "=+-@\t\r "), [$r['email'], radar_phrase($r), $r['nom'], $r['ville'], $r['cp'], $r['dep'], $r['source'], $r['site']]), ';', '"', '');
        }
        if (!$refaire) $db->prepare("UPDATE radar SET etat = 'prepare', prepare_at = ? WHERE $w AND " . RADAR_VUE . " = 'pret'")->execute([now(), ...$p]);
        $db->exec('COMMIT');
    } catch (Throwable $e) { $db->exec('ROLLBACK'); throw $e; }
    rewind($f);
    return ['nom' => "$groupe-" . gmdate('Y-m-d') . '.csv', 'n' => count($vus), 'csv' => stream_get_contents($f)];
}
