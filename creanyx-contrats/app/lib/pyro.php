<?php
// Démarches des spectacles pyrotechniques : dossier de déclaration (Cerfa 14098*02) pré-rempli, échéancier et alertes.
// Règles (décret n° 2010-580 du 31 mai 2010, art. 4, et notice du Cerfa 14098*02) :
//  - déclaration à la mairie ET à la préfecture du département du tir, 1 mois au moins avant le spectacle,
//    dès qu'un article F4 ou T2 est tiré, ou plus de 35 kg de matière active en F2, F3 ou T1 ;
//  - au plus tard 5 jours avant : liste de l'équipe de tir, agréments préfectoraux et certificats de qualification
//    du responsable de la mise en œuvre et des artificiers (F4/T2) ;
//  - stockage momentané : 15 jours au plus avant (et après) le spectacle ;
//  - le jour du tir : liste des articles (catégorie et calibre) tenue à disposition de l'administration.
declare(strict_types=1);

const PYRO_LIENS = [
    ['t' => 'Formulaire Cerfa 14098*02 (service-public.fr)', 'u' => 'https://www.formulaires.service-public.gouv.fr/gf/cerfa_14098.do'],
    ['t' => 'Décret n° 2010-580 du 31 mai 2010 (Légifrance)', 'u' => 'https://www.legifrance.gouv.fr/eli/decret/2010/5/31/IOCA0926412D/jo/texte'],
    ['t' => 'Fiche « Spectacle pyrotechnique » (entreprendre.service-public.fr)', 'u' => 'https://entreprendre.service-public.gouv.fr/vosdroits/F22235'],
];

function pyro_schema(PDO $db): void {
    $db->exec("CREATE TABLE IF NOT EXISTS pyro_dossiers (
      id TEXT PRIMARY KEY, contract_id TEXT, tir_date TEXT NOT NULL, data TEXT NOT NULL,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL)");
    $db->exec('CREATE INDEX IF NOT EXISTS pyro_tir ON pyro_dossiers(tir_date)');
}

/** Profil CREANYX en tant que prestataire (volet 2 du Cerfa) : saisi une fois, repris dans chaque dossier. */
function pyro_profile(): array {
    $s = settings_data();
    [$prenom, $nom] = pyro_split_name((string)($s['president'] ?? 'Louis CALMEAU'));
    $def = [
        'civilite' => 'M', 'nom' => $nom, 'prenoms' => $prenom, 'portable' => (string)($s['telephone'] ?? ''),
        'fournisseurs' => ['', '', '', '', ''],
        'depots' => [['nom' => '', 'adresse' => '', 'date' => '', 'prefecture' => '', 'capacite' => ''], ['nom' => '', 'adresse' => '', 'date' => '', 'prefecture' => '', 'capacite' => '']],
        'prepa' => ['nom' => '', 'adresse' => '', 'agrement' => '', 'arrete' => '', 'prefecture' => ''],
        'cst' => ['soumis' => false, 'nom' => '', 'certificat' => '', 'valable' => '', 'pour' => '', 'adresse' => '', 'cp' => '', 'ville' => ''],
        'assurance' => ['assureur' => '', 'police' => '', 'du' => '', 'au' => '', 'conservation' => false, 'montage' => true, 'tir' => true, 'transport' => false, 'autres' => '', 'montant' => ''],
        'responsable' => ['nom' => (string)($s['president'] ?? ''), 'niveau' => 'N2', 'certificat' => '', 'certificatValide' => '', 'agrement' => '', 'agrementValide' => ''],
        'equipe' => [],
        'categories' => ['F4' => true, 'T2' => false, 'F2' => false, 'F3' => false, 'T1' => false, 'F1' => false],
    ];
    $p = json_decode((string)meta_get('pyro_profile'), true);
    return is_array($p) ? array_replace_recursive($def, $p) : $def;
}

function pyro_profile_save(array $in): array {
    $clean = function ($v) use (&$clean) {
        if (is_array($v)) return array_map($clean, array_slice($v, 0, 40, true));
        if (is_bool($v)) return $v;
        return mb_substr(trim((string)$v), 0, 300);
    };
    $p = array_replace_recursive(pyro_profile(), $clean($in['profile'] ?? []));
    if (isset($in['profile']['equipe']) && is_array($in['profile']['equipe'])) $p['equipe'] = array_values($clean($in['profile']['equipe']));
    meta_set('pyro_profile', json_encode($p, JSON_UNESCAPED_UNICODE));
    return $p;
}

function pyro_split_name(string $full): array {
    $parts = preg_split('/\s+/', trim($full)) ?: [];
    $nom = []; $pre = [];
    foreach ($parts as $w) { if ($w !== '' && mb_strtoupper($w) === $w && preg_match('/\pL/u', $w)) $nom[] = $w; else $pre[] = $w; }
    if (!$nom && count($pre) > 1) $nom[] = array_pop($pre);
    return [implode(' ', $pre), implode(' ', $nom)];
}

/** Département (code) d'après le code postal, et nom de la préfecture. */
function pyro_departement(string $cp): array {
    $cp = preg_replace('/\D/', '', $cp);
    if (strlen($cp) !== 5) return ['', ''];
    $code = str_starts_with($cp, '97') ? substr($cp, 0, 3) : (str_starts_with($cp, '20') ? ((int)$cp < 20200 ? '2A' : '2B') : substr($cp, 0, 2));
    return [$code, PYRO_DEPTS[$code] ?? ''];
}

const PYRO_DEPTS = ['01' => 'Ain', '02' => 'Aisne', '03' => 'Allier', '04' => 'Alpes-de-Haute-Provence', '05' => 'Hautes-Alpes', '06' => 'Alpes-Maritimes',
    '07' => 'Ardèche', '08' => 'Ardennes', '09' => 'Ariège', '10' => 'Aube', '11' => 'Aude', '12' => 'Aveyron', '13' => 'Bouches-du-Rhône', '14' => 'Calvados',
    '15' => 'Cantal', '16' => 'Charente', '17' => 'Charente-Maritime', '18' => 'Cher', '19' => 'Corrèze', '2A' => 'Corse-du-Sud', '2B' => 'Haute-Corse',
    '21' => "Côte-d'Or", '22' => "Côtes-d'Armor", '23' => 'Creuse', '24' => 'Dordogne', '25' => 'Doubs', '26' => 'Drôme', '27' => 'Eure', '28' => 'Eure-et-Loir',
    '29' => 'Finistère', '30' => 'Gard', '31' => 'Haute-Garonne', '32' => 'Gers', '33' => 'Gironde', '34' => 'Hérault', '35' => 'Ille-et-Vilaine', '36' => 'Indre',
    '37' => 'Indre-et-Loire', '38' => 'Isère', '39' => 'Jura', '40' => 'Landes', '41' => 'Loir-et-Cher', '42' => 'Loire', '43' => 'Haute-Loire',
    '44' => 'Loire-Atlantique', '45' => 'Loiret', '46' => 'Lot', '47' => 'Lot-et-Garonne', '48' => 'Lozère', '49' => 'Maine-et-Loire', '50' => 'Manche',
    '51' => 'Marne', '52' => 'Haute-Marne', '53' => 'Mayenne', '54' => 'Meurthe-et-Moselle', '55' => 'Meuse', '56' => 'Morbihan', '57' => 'Moselle',
    '58' => 'Nièvre', '59' => 'Nord', '60' => 'Oise', '61' => 'Orne', '62' => 'Pas-de-Calais', '63' => 'Puy-de-Dôme', '64' => 'Pyrénées-Atlantiques',
    '65' => 'Hautes-Pyrénées', '66' => 'Pyrénées-Orientales', '67' => 'Bas-Rhin', '68' => 'Haut-Rhin', '69' => 'Rhône', '70' => 'Haute-Saône',
    '71' => 'Saône-et-Loire', '72' => 'Sarthe', '73' => 'Savoie', '74' => 'Haute-Savoie', '75' => 'Paris', '76' => 'Seine-Maritime', '77' => 'Seine-et-Marne',
    '78' => 'Yvelines', '79' => 'Deux-Sèvres', '80' => 'Somme', '81' => 'Tarn', '82' => 'Tarn-et-Garonne', '83' => 'Var', '84' => 'Vaucluse', '85' => 'Vendée',
    '86' => 'Vienne', '87' => 'Haute-Vienne', '88' => 'Vosges', '89' => 'Yonne', '90' => 'Territoire de Belfort', '91' => 'Essonne', '92' => 'Hauts-de-Seine',
    '93' => 'Seine-Saint-Denis', '94' => 'Val-de-Marne', '95' => "Val-d'Oise", '971' => 'Guadeloupe', '972' => 'Martinique', '973' => 'Guyane',
    '974' => 'La Réunion', '976' => 'Mayotte'];

/** Les étapes du dossier, avec leur date limite calculée d'après la date du tir. */
function pyro_steps(string $tir): array {
    $t = strtotime($tir . 'T12:00:00Z');
    $moins1mois = gmdate('Y-m-d', strtotime('-1 month', $t));
    return [
        ['k' => 'organisateur', 't' => "Volet 1 envoyé à l'organisateur pour signature", 'due' => gmdate('Y-m-d', strtotime('-15 days', strtotime($moins1mois . 'T12:00:00Z'))),
            'aide' => "L'organisateur (souvent la mairie) remplit et signe le volet 1 ; il joint le schéma de mise en œuvre et les dispositions pour limiter les risques."],
        ['k' => 'mairie', 't' => 'Dossier déposé à la mairie de la commune du tir', 'due' => $moins1mois, 'aide' => '1 mois au moins avant le tir.'],
        ['k' => 'prefecture', 't' => 'Dossier déposé à la préfecture du département', 'due' => $moins1mois, 'aide' => '1 mois au moins avant le tir (souvent en ligne : demarche.numerique.gouv.fr).'],
        ['k' => 'recepisse', 't' => 'Récépissé de déclaration reçu', 'due' => null, 'aide' => 'Délivré par la mairie et par la préfecture.'],
        ['k' => 'equipe', 't' => 'Équipe de tir, agréments et certificats F4/T2 transmis à la préfecture', 'due' => gmdate('Y-m-d', strtotime('-5 days', $t)),
            'aide' => 'Au plus tard 5 jours avant le tir : liste des personnes qui manipulent les articles, agrément préfectoral et certificat de qualification de chacun.'],
        ['k' => 'articles', 't' => 'Liste des articles (catégorie et calibre) prête pour le jour du tir', 'due' => $tir, 'aide' => "À tenir à disposition de l'administration le jour du spectacle."],
    ];
}

function pyro_row(array $r): array {
    $d = json_decode($r['data'], true) ?: [];
    $steps = pyro_steps($r['tir_date']);
    $today = gmdate('Y-m-d');
    $next = null;
    foreach ($steps as &$s) {
        $s['done'] = $d['steps'][$s['k']] ?? null;
        if (!$s['done'] && $s['due'] && !$next) $next = $s;
    }
    unset($s);
    return ['id' => $r['id'], 'contract_id' => $r['contract_id'], 'tir_date' => $r['tir_date'], 'data' => $d, 'steps' => $steps,
        'next' => $next, 'late' => $next && $next['due'] < $today && $r['tir_date'] >= $today, 'updated_at' => $r['updated_at']];
}

function pyro_list(): array {
    $rows = db()->query('SELECT * FROM pyro_dossiers ORDER BY tir_date')->fetchAll();
    return ['dossiers' => array_map('pyro_row', $rows), 'profile' => pyro_profile(), 'liens' => PYRO_LIENS, 'depts' => PYRO_DEPTS];
}

function pyro_get(string $id): array {
    $s = db()->prepare('SELECT * FROM pyro_dossiers WHERE id = ?'); $s->execute([$id]);
    $r = $s->fetch();
    if (!$r) throw new RuntimeException('Dossier introuvable.');
    return pyro_row($r);
}

/** Crée un dossier, pré-rempli d'après un contrat (organisateur, lieu, date, horaire) quand il y en a un. */
function pyro_create(array $in): array {
    $cid = (string)($in['contractId'] ?? '');
    $d = ['organisateur' => [], 'tir' => [], 'steps' => [], 'stockage' => ['orga' => false], 'notes' => ''];
    $tir = preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($in['date'] ?? '')) ? $in['date'] : '';
    if ($cid !== '') {
        $s = db()->prepare('SELECT data FROM contracts WHERE id = ?'); $s->execute([$cid]);
        $c = json_decode((string)$s->fetchColumn(), true);
        if (!$c) throw new RuntimeException('Contrat introuvable.');
        $o = $c['org'] ?? []; $rp = $c['repr'] ?? [];
        [$pre, $nom] = pyro_split_name((string)($o['representant'] ?? ''));
        $d['organisateur'] = ['nom' => (string)($o['nom'] ?? ''), 'civilite' => '', 'repNom' => $nom, 'repPrenoms' => $pre, 'qualite' => (string)($o['qualite'] ?? ''),
            'adresse' => (string)($o['adresse'] ?? ''), 'cp' => (string)($o['cp'] ?? ''), 'ville' => (string)($o['ville'] ?? ''),
            'telephone' => (string)($o['telephone'] ?? ''), 'portable' => '', 'email' => (string)($o['email'] ?? '')];
        $lieu = trim(implode(', ', array_filter([(string)($rp['lieuNom'] ?? ''), (string)($rp['lieuAdresse'] ?? '')])));
        $dates = array_values(array_filter((array)($rp['dates'] ?? []), fn($x) => preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)$x)));
        if ($tir === '') $tir = $dates[0] ?? '';
        preg_match('/(\d{1,2})\s*[h:]\s*(\d{2})?/i', (string)($rp['horaires'] ?? ''), $m);
        $d['tir'] = ['lieu' => $lieu, 'heure' => $m[1] ?? '', 'minutes' => $m[2] ?? '', 'titre' => (string)($c['presta']['titre'] ?? '')];
    }
    if ($tir === '') throw new RuntimeException('Indiquez la date du tir.');
    $p = pyro_profile();
    [$code, $nomDep] = pyro_departement((string)($d['organisateur']['cp'] ?? ''));
    $d['tir'] += ['lieu' => '', 'heure' => '', 'minutes' => '', 'titre' => ''];
    $d['tir'] += ['commune' => (string)($d['organisateur']['ville'] ?? ''), 'prefecture' => $nomDep, 'dept' => $code, 'plus35' => false, 'kg' => '',
        'categories' => $p['categories'], 'calibre' => '', 'niveau' => $p['responsable']['niveau'] ?: 'N2', 'agrement' => true];
    $d['organisateur'] += ['nom' => '', 'civilite' => '', 'repNom' => '', 'repPrenoms' => '', 'adresse' => '', 'cp' => '', 'ville' => '', 'telephone' => '', 'portable' => '', 'email' => ''];
    $id = uuid4();
    db()->prepare('INSERT INTO pyro_dossiers(id, contract_id, tir_date, data, created_at, updated_at) VALUES(?,?,?,?,?,?)')
        ->execute([$id, $cid ?: null, $tir, json_encode($d, JSON_UNESCAPED_UNICODE), now(), now()]);
    return pyro_get($id);
}

function pyro_save(array $in): array {
    $cur = pyro_get((string)($in['id'] ?? ''));
    $tir = preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($in['tir_date'] ?? '')) ? $in['tir_date'] : $cur['tir_date'];
    $data = is_array($in['data'] ?? null) ? $in['data'] : $cur['data'];
    $txt = json_encode($data, JSON_UNESCAPED_UNICODE);
    if ($txt === false || strlen($txt) > 200_000) throw new RuntimeException('Données invalides.');
    db()->prepare('UPDATE pyro_dossiers SET tir_date = ?, data = ?, updated_at = ? WHERE id = ?')->execute([$tir, $txt, now(), $cur['id']]);
    return pyro_get($cur['id']);
}

function pyro_delete(string $id): void { db()->prepare('DELETE FROM pyro_dossiers WHERE id = ?')->execute([$id]); }

/** Alertes de la vue d'ensemble : prochaine étape en retard ou à moins de 10 jours. */
function pyro_alerts(): array {
    $today = gmdate('Y-m-d'); $soon = gmdate('Y-m-d', time() + 10 * 86400); $out = [];
    $s = db()->prepare('SELECT * FROM pyro_dossiers WHERE tir_date >= ? ORDER BY tir_date'); $s->execute([$today]);
    foreach ($s->fetchAll() as $r) {
        $x = pyro_row($r);
        if (!$x['next'] || $x['next']['due'] > $soon) continue;
        $lieu = $x['data']['tir']['commune'] ?: ($x['data']['organisateur']['nom'] ?? 'tir');
        $out[] = ['lvl' => $x['late'] ? 'critical' : 'warning', 'id' => $x['id'],
            't' => "Pyrotechnie – $lieu (" . date('d/m', strtotime($x['tir_date'])) . ') : ' . $x['next']['t'],
            'd' => ($x['late'] ? 'En retard : échéance du ' : 'Avant le ') . date('d/m/Y', strtotime($x['next']['due']))];
    }
    return $out;
}

/** Rappel par e-mail (tâche planifiée, une fois par jour) des étapes en retard ou à échéance sous 7 jours. */
function pyro_reminders(): int {
    if (meta_get('pyro_last_reminder') === gmdate('Y-m-d')) return 0;
    meta_set('pyro_last_reminder', gmdate('Y-m-d'));
    $lim = gmdate('Y-m-d', time() + 7 * 86400);
    $items = pyro_alerts();
    $lines = [];
    foreach ($items as $a) { $x = pyro_get($a['id']); if ($x['next'] && $x['next']['due'] <= $lim) $lines[] = "• {$a['t']}\n  {$a['d']}"; }
    if (!$lines) return 0;
    send_notification('Pyrotechnie : démarches à faire', "Démarches de déclaration à faire :\n\n" . implode("\n\n", $lines) . "\n\nDétail dans l'outil : Outils → Pyrotechnie.", ['kind' => 'pyro']);
    return count($lines);
}
