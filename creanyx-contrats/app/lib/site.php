<?php
// Site public creanyx.fr : pages en blocs, prestations publiées, estimation de devis (prix + voyage, hébergement, repas),
// demandes reçues dans l'outil, compteur de visites sans cookie. Partagé par le site (site/index.php) et l'outil (api.php).

declare(strict_types=1);

require_once __DIR__ . '/catalog.php';

function site_schema(PDO $db): void {
    $db->exec(<<<'SQL'
CREATE TABLE IF NOT EXISTS site_pages (
  slug TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', blocks TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'publie', updated_at TEXT NOT NULL
);
-- Compteur de visites : une ligne par jour, page et site d'origine. Aucune adresse IP, aucun cookie.
CREATE TABLE IF NOT EXISTS site_hits (
  day TEXT NOT NULL, path TEXT NOT NULL, ref TEXT NOT NULL DEFAULT '', n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, path, ref)
);
-- Limite d'envoi des formulaires : empreinte non réversible (adresse + jour + clé secrète), effacée après 24 h.
CREATE TABLE IF NOT EXISTS site_rate (h TEXT NOT NULL, at INTEGER NOT NULL);
-- Historique des pages : chaque enregistrement garde la version précédente (retour arrière possible).
CREATE TABLE IF NOT EXISTS site_page_versions (
  id INTEGER PRIMARY KEY, slug TEXT NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL, blocks TEXT NOT NULL, status TEXT NOT NULL, saved_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS spv_slug ON site_page_versions(slug, id);
CREATE INDEX IF NOT EXISTS site_rate_h ON site_rate(h);
SQL);
    $cols = array_column($db->query('PRAGMA table_info(leads)')->fetchAll(), 'name');
    if (!in_array('source', $cols, true)) $db->exec("ALTER TABLE leads ADD COLUMN source TEXT NOT NULL DEFAULT 'espace'");
    if (!in_array('payload', $cols, true)) $db->exec("ALTER TABLE leads ADD COLUMN payload TEXT NOT NULL DEFAULT '{}'");
    if (!in_array('campaign', $cols, true)) $db->exec('ALTER TABLE leads ADD COLUMN campaign TEXT');
}

// ------------------------------------------------------------------ réglages du site

/** Réglages par défaut. Aucun montant n'est inventé : les prix et frais restent vides tant que Louis ne les a pas saisis. */
const SITE_DEFAULTS = [
    'telephone' => '06 15 41 38 63', 'email' => '', 'emailDemandes' => '',
    'instagram' => 'https://www.instagram.com/creanyxproduction/', 'facebook' => '', 'youtube' => '', 'linkedin' => 'https://www.linkedin.com/company/creanyx/', 'pinterest' => 'https://fr.pinterest.com/creanyxfr/',
    'googleFiche' => 'https://share.google/uTzIS1hBlJUtBrhfQ', 'googleAvis' => 'https://g.page/r/CVpCgbbL3SygEBM/review',
    'baseNom' => 'Ploërmel', 'baseLat' => 47.9317, 'baseLon' => -2.3976,   // siège (départ par défaut des trajets)
    'depotNom' => 'Angerville',                                            // dépôt des costumes
    'depotCommune' => '91016',                                             // code INSEE du dépôt (départ des livraisons de matériel)
    'livraisonKm' => 0.5, 'livraisonMin' => 30,                            // livraison de matériel : € par km parcouru, minimum
    'kmTarif' => '', 'coefRoute' => 1.25, 'repasPrix' => '', 'repasParJour' => 2, 'nuitPrix' => '',
    'seuilNuitKm' => 250, 'margePct' => 15, 'delaiReponse' => '48 heures', 'relanceDemandesH' => 48,
    'commissionProduction' => 10, 'costumesPrixDes' => '100', 'costumesNbReferences' => '300',
    'capitalSocial' => '100 €',
    'hebergeur' => 'Hostinger International Ltd – 61 Lordou Vironos Street, 6023 Larnaca, Chypre – www.hostinger.fr',
    'mediateur' => '', 'noindex' => false, 'pinterestVerif' => 'e3805a98332f75c06c8f2064db99c510',
];

function site_settings(): array {
    $s = json_decode(meta_get('site_settings') ?? '{}', true) ?: [];
    return array_merge(SITE_DEFAULTS, array_intersect_key($s, SITE_DEFAULTS));
}
function site_settings_save(array $in): array {
    $out = site_settings();
    foreach (SITE_DEFAULTS as $k => $def) {
        if (!array_key_exists($k, $in)) continue;
        $v = $in[$k];
        if (is_bool($def)) $out[$k] = (bool)$v;
        elseif (is_int($def) || is_float($def) || in_array($k, ['kmTarif', 'repasPrix', 'nuitPrix', 'costumesPrixDes'], true))
            $out[$k] = ($v === '' || $v === null) ? '' : (is_numeric($v) && $v >= 0 && $v < 1e6 ? $v + 0 : $out[$k]);
        else $out[$k] = mb_substr(trim((string)$v), 0, 300);
    }
    foreach (['email', 'emailDemandes'] as $k) if ($out[$k] !== '' && !filter_var($out[$k], FILTER_VALIDATE_EMAIL)) throw new RuntimeException("Adresse e-mail invalide ($k).");
    foreach (['instagram', 'facebook', 'youtube', 'linkedin', 'pinterest', 'googleFiche', 'googleAvis'] as $k) if ($out[$k] !== '' && !preg_match('~^https://~', $out[$k])) throw new RuntimeException('Les liens des réseaux sociaux doivent commencer par https://');
    if ($out['pinterestVerif'] !== '' && !preg_match('/^[a-f0-9]{16,64}$/i', $out['pinterestVerif'])) throw new RuntimeException('Code Pinterest invalide : coller seulement la valeur de content="…" (lettres et chiffres).');
    meta_set('site_settings', json_encode($out, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
    return $out;
}

/** Informations légales de l'entreprise (réglages des contrats, avec les valeurs par défaut de l'outil). */
function site_company(): array {
    $d = ['forme' => 'SASU', 'raisonSociale' => 'CREANYX', 'adresse' => 'Le Clos Havard', 'cp' => '56800', 'ville' => 'Ploërmel',
        'siret' => '901 897 371 00018', 'rcs' => 'Vannes', 'ape' => '9001Z', 'licence2' => 'PLATESV-D-2024-001109', 'licence3' => 'PLATESV-D-2024-001110',
        'president' => 'Louis CALMEAU', 'mentionTVA' => 'TVA non applicable, article 293 B du Code général des impôts.', 'email' => '', 'telephone' => ''];
    $s = settings_data();
    foreach ($d as $k => $v) if (isset($s[$k]) && is_string($s[$k]) && trim($s[$k]) !== '') $d[$k] = trim($s[$k]);
    return $d;
}
function site_contact(): array {
    $S = site_settings(); $c = site_company();
    return ['telephone' => $S['telephone'] ?: $c['telephone'], 'email' => $S['email'] ?: ($c['email'] ?: 'contact@creanyx.fr')];
}

// ------------------------------------------------------------------ prestations publiées

/** Champs propres au site, rangés dans offers.extra. */
const SITE_OFFER_FIELDS = [
    'slug' => 80, 'accroche' => 220, 'compagnie' => 120, 'production' => 20, 'format' => 20, 'lieu' => 20, 'jauge' => 60,
    'prix1' => 'n', 'prixRepSupp' => 'n', 'prixJourSupp' => 'n', 'tva' => 'n', 'personnes' => 'n', 'vehicules' => 'n',
    'villeDepart' => 120, 'villeDepartCode' => 5, 'villeDepartLat' => 'n', 'villeDepartLon' => 'n', 'siteStatus' => 20, 'visuel' => 20, 'couleur' => 7, 'aLaUne' => 'b', 'video' => 300,
    // Matériel à louer : famille, prix publics (affichés), caractéristiques (une par ligne).
    'famille' => 20, 'prixJour' => 'n', 'prixWeekend' => 'n', 'prixSemaine' => 'n', 'caution' => 'n', 'caracteristiques' => 2000,
];

const SITE_GEAR_FAMILIES = ['son' => 'Son', 'lumiere' => 'Lumière', 'scene' => 'Scène', 'effets' => 'Effets'];

/** Matériel à louer visible sur le site. */
function site_gear(): array { return array_values(array_filter(site_offers(), fn($o) => $o['kind'] === 'materiel')); }

/** Fiches de départ du matériel à louer, reprises telles quelles de l'ancien site (pages « LOCATION », septembre 2025). */
function site_seed_gear(PDO $db): void {
    $img = ['console' => ['/wp-content/uploads/2025/09/image-20250926-202930-823cbf75.jpeg'], 'colonne' => ['/wp-content/uploads/2025/09/WWW.CREANYX.FRLOCATION-2.png']];
    $items = [
        ['Console T.mix 8 entrées / 2 sorties', 'console-t-mix-8-entree-2-sorties', 'Mini régie compacte pour petites scènes, DJ et événements.', 12, 36, "8 entrées micro XLR / entrées ligne\nAlimentation fantôme 48 V\nÉgaliseur 3 bandes et panoramique\n2 entrées stéréo\nSortie master via 2 XLR et 2 jacks 6,3 mm\nEntrée et sortie enregistrement via RCA\nSortie casque réglable séparément\nBluetooth et connexion USB\n1 sortie auxiliaire\nPrise pour pédale d'effets\nPoids : 4,7 kg", $img['console']],
        ['Enceinte colonne Elokance Line Pro 2', 'enceinte-colonne-elokance-line-pro-2', 'Colonne compacte au son clair, idéale pour les discours et les soirées DJ.', 45, 135, "Système actif\nPuissance : 1 000 W\nEntrées : mini-jack stéréo, jack mono, XLR, RCA\nBluetooth\nPoids : 22 kg\nAlimentation secteur 220 V", $img['colonne']],
        ['Enceinte colonne HK Audio', 'enceinte-colonne-hk-audio', '', 45, '', '', []],
        ['Enceinte satellite MIPRO', 'enceinte-satellite-mipro', '', 15, '', '', []],
        ['Console Behringer 6 entrées / 2 sorties', 'console-behringer-6-entrees-2-sorties', '', 12, '', '', []],
        ['Console Behringer 2 entrées / 1 sortie', 'console-behringer-2-entrees-1-sortie', '', 8, '', '', []],
        ['Micro filaire Sennheiser', 'micro-filaire-sennheiser', '', 8, '', '', []],
        ['Micro sans fil HF Roseland', 'micro-sans-fil-hf-roseland', '', 8, '', '', []],
        ['Micro casque Shure', 'micro-casque-shure', '', 35, '', '', []],
    ];
    $q = $db->prepare("INSERT INTO offers(id, source, kind, title, categories, summary, images, extra, sort, updated_at) VALUES(?, 'manuel', 'materiel', ?, '[\"Son\"]', ?, ?, ?, ?, ?)");
    foreach ($items as $k => [$t, $slug, $acc, $jour, $sem, $car, $im])
        $q->execute([uuid4(), $t, $acc, json_encode($im, JSON_UNESCAPED_SLASHES), json_encode(['slug' => $slug, 'famille' => 'son', 'accroche' => $acc, 'prixJour' => $jour, 'prixSemaine' => $sem, 'caracteristiques' => $car, 'visuel' => $im ? 'photo' : ''], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), 100 + $k, now()]);
}

/** Migration v10 : le prix de base du matériel passe au week-end ; cautions ; matériel lumière. Ne touche pas aux valeurs déjà saisies. */
function site_gear_v10(PDO $db): void {
    $up = $db->prepare('UPDATE offers SET extra = ? WHERE id = ?');
    $slugs = [];
    foreach ($db->query("SELECT id, extra FROM offers WHERE kind = 'materiel'")->fetchAll() as $r) {
        $x = json_decode($r['extra'] ?: '{}', true) ?: [];
        $slugs[] = $x['slug'] ?? '';
        $j = site_num($x['prixJour'] ?? null);
        if (site_num($x['prixWeekend'] ?? null) === null && $j) { $w = $j * 1.5; $x['prixWeekend'] = $w < 20 ? ceil($w) : ceil($w / 5) * 5; }
        $w = site_num($x['prixWeekend'] ?? null);
        if ($w && site_num($x['prixSemaine'] ?? null) === null) $x['prixSemaine'] = 2 * $w;
        if ($w && site_num($x['caution'] ?? null) === null) $x['caution'] = max(50, ceil(8 * $w / 10) * 10);
        $up->execute([json_encode($x, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), $r['id']]);
    }
    $items = [ // titre, slug, accroche, prix week-end, caution
        ['Projecteur PAR LED', 'projecteur-par-led', 'Couleurs vives pour éclairer une scène, une façade ou une salle.', 15, 120],
        ['Barre LED', 'barre-led', 'Une rampe de couleurs pour un fond de scène ou une piste de danse.', 25, 200],
        ['Lyre motorisée', 'lyre-motorisee', 'Faisceau mobile et effets pour une soirée ou un concert.', 60, 480],
        ['Interface DMX USB', 'interface-dmx-usb', 'Pilotez les projecteurs depuis un ordinateur.', 20, 160],
        ['Pico projecteur LED', 'pico-projecteur-led', 'Petit projecteur pour souligner un décor, une table ou un objet.', 8, 70],
    ];
    $q = $db->prepare("INSERT INTO offers(id, source, kind, title, categories, summary, images, extra, sort, updated_at) VALUES(?, 'manuel', 'materiel', ?, '[\"Lumière\"]', ?, '[]', ?, ?, ?)");
    foreach ($items as $k => [$t, $slug, $acc, $w, $cau]) if (!in_array($slug, $slugs, true))
        $q->execute([uuid4(), $t, $acc, json_encode(['slug' => $slug, 'famille' => 'lumiere', 'accroche' => $acc, 'prixWeekend' => $w, 'prixSemaine' => 2 * $w, 'caution' => $cau, 'caracteristiques' => ''], JSON_UNESCAPED_UNICODE), 1100 + $k, now()]);
}

/** Tarif d'un jour de technicien : 1 cachet (minimum conventionnel du technicien son / lumière, coût employeur). */
function site_tech_cachet(): float {
    require_once __DIR__ . '/tarifs.php';
    $g = tarifs_grille();
    $h = array_values(array_filter($g['techniciens'], fn($t) => $t['id'] === 'emp1'))[0]['horaire'];
    return ceil($h * $g['heuresTech'] * tarifs_coefs()['technicien']['cout'] / 5) * 5;
}

/** Frais de livraison du matériel depuis le dépôt, et d'un technicien (cachet + repas + nuit si loin). */
function site_gear_quote(string $code, bool $tech): ?array {
    $S = site_settings();
    $to = site_commune($code); $from = site_commune((string)$S['depotCommune']);
    if (!$to || !$from) return null;
    $d = site_haversine($from['lat'], $from['lon'], $to['lat'], $to['lon']) * (float)($S['coefRoute'] ?: 1.25);
    $trajets = $tech ? 2 : 4; // sans technicien : livraison puis reprise (2 allers-retours) ; avec : il reste sur place
    $livr = max((float)$S['livraisonMin'], ceil($trajets * $d * (float)$S['livraisonKm'] / 5) * 5);
    $out = ['commune' => $to['nom'] . ' (' . $to['dep'] . ')', 'depot' => $from['nom'], 'distance' => (int)round($d), 'livraison' => $livr, 'technicien' => null];
    if ($tech) {
        require_once __DIR__ . '/tarifs.php';
        $def = tarifs_grille()['defraiement'];
        $repas = (int)$S['repasParJour'] * (site_num($S['repasPrix']) ?? $def['repas']);
        $nuit = $d > (float)$S['seuilNuitKm'] ? (site_num($S['nuitPrix']) ?? $def['chambre']) : 0;
        $out['technicien'] = ['cachet' => site_tech_cachet(), 'repas' => round($repas, 2), 'nuit' => round($nuit, 2)];
    }
    $out['total'] = $livr + ($tech ? array_sum($out['technicien']) : 0);
    return $out;
}

function site_slugify(string $s): string {
    $s = mb_strtolower(trim($s));
    $s = strtr($s, ['œ' => 'oe', 'æ' => 'ae', '’' => '-', "'" => '-']);
    if (function_exists('transliterator_transliterate')) $s = transliterator_transliterate('Any-Latin; Latin-ASCII', $s);
    else $s = iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $s) ?: $s;
    $s = preg_replace('/[^a-z0-9]+/', '-', strtolower($s));
    return trim(substr($s, 0, 80), '-') ?: 'prestation';
}

function site_offer_slug(array $o): string {
    $x = $o['extra'];
    if (!empty($x['slug'])) return site_slugify((string)$x['slug']);
    if (!empty($o['url']) && preg_match('~^https?://[^/]+/(?:[a-z0-9-]+/)*([a-z0-9-]+)/?$~', $o['url'], $m)) return $m[1];
    return site_slugify($o['title']);
}

/** Pôle du site auquel appartient la prestation. */
function site_offer_pole(array $o): string {
    return match ($o['kind']) { 'pyrotechnie' => 'feux-artifice', 'costumes' => 'costumes', 'materiel' => 'location-materiel', default => 'spectacles' };
}

/** Prestations visibles sur le site (non masquées), avec leur adresse. */
function site_offers(bool $withHidden = false): array {
    static $cache = null;
    if ($cache === null) {
        $cache = [];
        foreach (offers_all() as $o) {
            $o['slug'] = site_offer_slug($o);
            $o['pole'] = site_offer_pole($o);
            $o['visible'] = !$o['hidden'] && ($o['extra']['siteStatus'] ?? 'publie') !== 'masque' && empty($o['extra']['siteMissing']);
            $cache[] = $o;
        }
    }
    return $withHidden ? $cache : array_values(array_filter($cache, fn($o) => $o['visible']));
}
/** Photos libres de Wikimedia Commons : l'auteur et la licence doivent être cités partout où elles paraissent. */
const SITE_PHOTO_CREDITS = [
    'feu-florence' => ['Martin Falbisoner', 'https://commons.wikimedia.org/wiki/File:Fireworks_over_Ponte_Vecchio.JPG', 'CC BY-SA 3.0'],
    'feu-lugano' => ['Philippe Moret', 'https://commons.wikimedia.org/wiki/File:Fireworks_lugano_2011-2.jpg', 'CC BY-SA 4.0'],
];
/** Photos d'illustration de l'espace programmateur pour une prestation sans photo (copiées dans l'outil par build.sh). */
const SITE_OFFER_ILLUSTRATIONS = ['pyrotechnie' => ['feu-florence', 'feu-lugano']];
function site_offer_illustrations(array $o): array {
    return array_map(fn($k) => ['src' => "../assets/img/illustrations/$k.jpg", 'alt' => "Feu d'artifice (photo d'illustration)",
        'credit' => SITE_PHOTO_CREDITS[$k][0] . ' (' . SITE_PHOTO_CREDITS[$k][2] . ', Wikimedia Commons)', 'creditUrl' => SITE_PHOTO_CREDITS[$k][1]],
        SITE_OFFER_ILLUSTRATIONS[$o['kind']] ?? []);
}
/** Coquilles des textes repris de l'ancien site : remplacements exacts, sans effet sur un texte déjà réécrit. */
const SITE_TYPO_FIXES = [
    ['un moment remplie d’humour', 'un moment rempli d’humour'],
    ['pirates pas très malin.', 'pirates pas très malins.'],
    ['Évidement cet acte de piraterie ce serait très bien déroulé', 'Évidemment, cet acte de piraterie se serait très bien déroulé'],
    ['d’échassiers incarnants', 'd’échassiers incarnant'],
    ['de ces être si délicats', 'de ces êtres si délicats'],
    ['Kobolds c’est mise sur son 31 des plus coloré', 'Kobolds s’est mise sur son 31 des plus colorés'],
    ['vous feront vivres une soirée', 'vous feront vivre une soirée'],
    ['de table tournante', 'de tables tournantes'],
    ['des cadres plus intimiste ou le public', 'des cadres plus intimistes où le public'],
    ['du moment que vous ayez envie de sourire', 'du moment que vous avez envie de sourire'],
    ['agrémenté de petits déhanchés', 'agrémentés de petits déhanchés'],
    ['« musical-hall »', '« music-hall »'],
    ['n’est pas prête de redescendre', 'n’est pas près de redescendre'],
    ['un jongleur, deux jongleur,', 'un jongleur, deux jongleurs,'],
    ['des numéros de cirques', 'des numéros de cirque'],
    ['les défis lancé vous pourrez', 'les défis lancés, vous pourrez'],
    ['dans un style retro', 'dans un style rétro'],
    ['Nos deux artiste se découvrent', 'Nos deux artistes se découvrent'],
    ['Maos c’est sans compter', 'Mais c’est sans compter'],
    ['vous ferons découvrir', 'vous feront découvrir'],
    ['Puck la facétieux', 'Puck le facétieux'],
    ['Mais puck,', 'Mais Puck,'],
    ['se jouer des humain et', 'se jouer des humains et'],
    ['leur language', 'leur langage'],
    ['Arriverez vous à', 'Arriverez-vous à'],
    ['héritiers des iles d’Atlantis', 'héritiers des îles d’Atlantis'],
    ['Le Nomades d’Alanis, c’est', 'Les Nomades d’Alanis, c’est'],
    ['leur faciliter la tache.', 'leur faciliter la tâche.'],
    ['3 comédiens clownesque.', '3 comédiens clownesques.'],
    ['les histoire de la mort', 'les histoires de la mort'],
    ['emprunt de sourires', 'empreint de sourires'],
    ['un tapette à souris', 'une tapette à souris'],
    ['un petite créature', 'une petite créature'],
    ['la magie étais très fine', 'la magie était très fine'],
    ['entre court des miracles', 'entre cour des miracles'],
    ['la force sur-humaine', 'la force surhumaine'],
    ['Ils nous ont fais confiance', 'Ils nous ont fait confiance'],
    ['assurances necessaire au bon', 'assurances nécessaires au bon'],
    // Ajouts du nouveau design : points forts et textes affichés plus en vue.
    ['Ce prete à tout vos évènements nocturne', 'Se prête à tous vos événements nocturnes'],
    ['Nécéssite un sol plat', 'Nécessite un sol plat'],
    ['Animation déambulatoir', 'Animation déambulatoire'], ['Animation déambulatoire', 'Animation déambulatoire'], // le plus long l'emporte : un texte déjà juste ne bouge pas
    ['Idéal pour des vivre une expérience jamais vu auparavant', 'Idéal pour vivre une expérience jamais vue auparavant'],
    ['Nécessite une espace scéniques', 'Nécessite un espace scénique'],
    ['à toute vos thématiques', 'à toutes vos thématiques'],
    ["atelier de fabrication de jouets\n", "atelier de fabrication de jouets.\n"],
    ["digne du « music-hall »\n", "digne du « music-hall ».\n"],
    ['A découvrir ou redécouvrir', 'À découvrir ou redécouvrir'],
    ['paillettes à l’unison.', 'paillettes à l’unisson.'],
    ['Un groupe de POP international pour tous les gouts', 'Un groupe de pop internationale pour tous les goûts'],
    ['Chanteur et auteur compositeur,', 'Chanteur et auteur-compositeur,'],
    ['Elmouth c’est aussi, un spectacle', 'Elmouth c’est aussi un spectacle'],
    ['Rêve d’Orée, est un spectacle', 'Rêve d’Orée est un spectacle'],
    ['Le premier beau parleur,', 'Le premier, beau parleur,'],
    ['Vous serez à tous les coups, conquis', 'Vous serez, à tous les coups, conquis'],
    ['quelques affaires : Des bulles', 'quelques affaires : des bulles'],
    ['pour les petits animaux, …', 'pour les petits animaux…'],
    ["\n\nDurée Modulable\n\nDéambulation", ''], // reste de l'ancienne mise en page, contraire à la durée de la fiche
];
function site_fix_typos(string $s): string { return strtr($s, array_column(SITE_TYPO_FIXES, 1, 0)); }
function site_typos_v11(PDO $db): void {
    $fix = function ($v) use (&$fix) { return is_string($v) ? site_fix_typos($v) : (is_array($v) ? array_map($fix, $v) : $v); };
    $up = $db->prepare('UPDATE offers SET summary = ?, features = ?, extra = ? WHERE id = ?');
    foreach ($db->query('SELECT id, summary, features, extra FROM offers')->fetchAll(PDO::FETCH_ASSOC) as $o) {
        $s = site_fix_typos($o['summary']); $f = $fix(json_decode($o['features'], true) ?: []); $x = $fix(json_decode($o['extra'], true) ?: []);
        if ($s !== $o['summary'] || $f !== (json_decode($o['features'], true) ?: []) || $x !== (json_decode($o['extra'], true) ?: []))
            $up->execute([$s, json_encode($f, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), json_encode($x, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), $o['id']]);
    }
}
/** Fiche Ankou : l'ancien site disait « anjou ». Les anciennes adresses sont redirigées par site/index.php. */
function site_ankou_v12(PDO $db): void {
    $up = $db->prepare('UPDATE offers SET extra = ? WHERE id = ?');
    foreach ($db->query('SELECT id, title, url, extra FROM offers')->fetchAll(PDO::FETCH_ASSOC) as $o) {
        $o['extra'] = json_decode($o['extra'], true) ?: [];
        if (site_offer_slug($o) === 'anjou-lexperience') $up->execute([json_encode(['slug' => 'ankou-lexperience'] + $o['extra'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), $o['id']]);
    }
}
/** Artistes d'Île-de-France sans commune saisie : partaient du siège (Ploërmel), soit environ 950 km de trop. Paris, à préciser dans la fiche. */
function site_depart_v14(PDO $db): void {
    $up = $db->prepare('UPDATE offers SET extra = ? WHERE id = ?'); $paris = site_commune('75056');
    foreach ($db->query('SELECT id, title, url, extra FROM offers')->fetchAll(PDO::FETCH_ASSOC) as $o) {
        $x = $o['extra'] = json_decode($o['extra'], true) ?: [];
        if ($paris && empty($x['villeDepartCode']) && in_array(site_offer_slug($o), ['lfm', 'manas', 'flavio-cipriano'], true))
            $up->execute([json_encode(['villeDepart' => $paris['nom'], 'villeDepartCode' => $paris['code'], 'villeDepartLat' => $paris['lat'], 'villeDepartLon' => $paris['lon']] + $x, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), $o['id']]);
    }
}
/** Affiches validées par Louis, dans l'ordre du catalogue : couleur (vide : celle de la photo) et cadrage de la première photo. */
const AFFICHES_V16 = [
    'les-pirates-et-le-coffre-maudit' => ['#1d4f86', 50, 30], 'les-kobolds' => ['#1a6c71', 50, 30], 'reve-doree' => ['#5a3a22', 22, 30], 'le-chapardeur-de-doudous' => ['#1f5443', 55, 30],
    'remi-arteur-chantiste' => ['#8b112a', 50, 0], 'eva-viktor' => ['#7a2030', 78, 40], 'les-nomades-dalanis' => ['#0d6572', 70, 40], 'ankou-lexperience' => ['#8a3d08', 20, 50],
    'kalyoumkha-les-gardiens-de-leveil' => ['#7e322d', 10, 20], 'manas' => ['#6d4a14', 50, 12], 'winter-bjorn' => ['#812116', 50, 62], 'lhomme-fort' => ['#7a4a10', 50, 30],
    'fantig-et-gyorgy-lutins-pas-trop-malins' => ['#951f39', 20, 20], 'flavio-cipriano' => ['#274a66', 52, 40], 'lfm' => ['#25418f', 60, 40], 'entre-nous' => ['#365a1e', 60, 30],
    'elmout' => ['', 50, 50], 'les-sisters-bubling' => ['', 50, 50], 'les-grandes-illusions' => ['', 50, 50],
];
/** Photos livrées avec un cadre imprimé (marge blanche, filet noir) : sa largeur en pixels. */
const PHOTOS_CADRE_V16 = ['9cefea1096e1a6a5' => 66, 'a419046a85de6d58' => 66, '167eda4d63863197' => 66, 'c91f14ea1004a4f3' => 66, 'b76cbd510cc0ceed' => 27, 'a7d5cd734c3556c5' => 10];
/** Une couleur ou un cadrage déjà réglé dans l'outil est gardé, sauf l'ancien cadrage de Rémi (50, 15), qui coupait sa casquette. */
function site_affiches_v16(PDO $db): void {
    foreach (PHOTOS_CADRE_V16 as $nom => $b) { // copie recadrée sous un autre nom : l'original reste sur le serveur
        $src = site_media_dir() . "/$nom.jpg"; $neuf = substr(sha1("$nom sans cadre"), 0, 16);
        if (!is_file($src) || !($img = @imagecreatefromjpeg($src))) continue;
        $img = imagecrop($img, ['x' => $b, 'y' => $b, 'width' => imagesx($img) - 2 * $b, 'height' => imagesy($img) - 2 * $b]);
        if (!$img) continue;
        imageinterlace($img, true);
        if (imagejpeg($img, site_media_dir() . "/$neuf.jpg", 86)) $db->prepare('UPDATE offers SET extra = REPLACE(extra, ?, ?)')->execute([$nom, $neuf]);
    }
    $up = $db->prepare('UPDATE offers SET title = ?, extra = ?, sort = ? WHERE id = ?'); $rang = array_flip(array_keys(AFFICHES_V16));
    $titres = ['Les kobolds' => 'Les Kobolds', 'Le chapardeur de doudous' => 'Le Chapardeur de doudous', 'Les nomades d’Alanis' => 'Les Nomades d’Alanis', 'Les sisters Bubl’ing' => 'Les Sisters Bubl’ing', 'Les grandes illusions' => 'Les Grandes Illusions'];
    foreach ($db->query('SELECT id, title, url, images, extra FROM offers')->fetchAll(PDO::FETCH_ASSOC) as $o) {
        $o['images'] = json_decode($o['images'], true) ?: []; $x = $o['extra'] = json_decode($o['extra'], true) ?: []; $slug = site_offer_slug($o);
        if (!isset(AFFICHES_V16[$slug])) continue;
        [$couleur, $px, $py] = AFFICHES_V16[$slug]; $img = site_offer_images($o)[0] ?? '';
        if ($couleur !== '' && empty($x['couleur'])) $x['couleur'] = $couleur;
        if ($img !== '' && [$px, $py] !== [50, 50] && in_array($x['cadrage'][$img] ?? null, [null, [50, 15]], true)) $x['cadrage'][$img] = [$px, $py];
        $up->execute([$titres[$o['title']] ?? $o['title'], json_encode($x, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), $rang[$slug] - count($rang), $o['id']]); // rang négatif : avant les fiches ajoutées à la main
    }
}
/** Adresse du nouveau site public (réglée dans l'onglet Site, sinon devinée depuis l'adresse de l'outil). */
function site_public_url(): string {
    return meta_get('site_url') ?: (preg_replace('~/contrat/?$~', '', rtrim(public_base(), '/')) ?: 'https://creanyx.fr');
}
/** Page du site qui présente la prestation (espace programmateur), '' si elle n'est pas publiée. */
function site_offer_public_url(array $o): string {
    $p = ['pyrotechnie' => '/feux-artifice/', 'costumes' => '/costumes/', 'materiel' => '/location-materiel/'][$o['kind']] ?? null;
    if ($p === null) {
        if (!empty($o['hidden']) || ($o['extra']['siteStatus'] ?? 'publie') === 'masque' || !empty($o['extra']['siteMissing'])) return '';
        $p = '/spectacles/' . site_offer_slug($o) . '/';
    }
    return site_public_url() . $p;
}
function site_shows(): array { return array_values(array_filter(site_offers(), fn($o) => $o['kind'] === 'spectacle' || $o['kind'] === 'autre')); }
function site_offer_by_slug(string $slug): ?array {
    foreach (site_offers(true) as $o) if ($o['slug'] === $slug) return $o;
    return null;
}

/** Thèmes (catégories) présents dans le catalogue, avec leur adresse de filtre. */
function site_themes(): array {
    $t = [];
    foreach (site_shows() as $o) foreach ($o['categories'] as $c) $t[site_slugify($c)] = $c;
    asort($t, SORT_LOCALE_STRING);
    return $t;
}

function site_num($v): ?float { return is_numeric($v) && $v >= 0 ? (float)$v : null; }

// ------------------------------------------------------------------ estimation de devis

/** Distance à vol d'oiseau (km). */
function site_haversine(float $lat1, float $lon1, float $lat2, float $lon2): float {
    $r = 6371.0; $p = M_PI / 180;
    $a = sin(($lat2 - $lat1) * $p / 2) ** 2 + cos($lat1 * $p) * cos($lat2 * $p) * sin(($lon2 - $lon1) * $p / 2) ** 2;
    return 2 * $r * asin(min(1, sqrt($a)));
}

/** Liste locale des communes (lib/communes.tsv : code INSEE, nom, code postal, latitude, longitude, population). */
function site_communes_data(): array {
    static $d = null;
    if ($d !== null) return $d;
    $f = __DIR__ . '/communes.tsv';
    if (!is_file($f)) return $d = [];
    // Noms normalisés calculés une fois et gardés en cache PHP (lu par OPcache) : la recherche passait de 7 s à quelques ms.
    $cache = data_dir() . '/communes-' . filemtime($f) . '.php';
    if (is_file($cache) && is_array($d = @include $cache)) return $d;
    $d = [];
    foreach (file($f, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) as $l) {
        if ($l[0] === '#') continue;
        $p = explode("\t", $l);
        if (count($p) >= 6) { $p = array_slice($p, 0, 6); $p[6] = ' ' . site_norm($p[1]); $d[$p[0]] = $p; }
    }
    $tmp = "$cache." . getmypid();
    if (@file_put_contents($tmp, '<?php return ' . var_export($d, true) . ';')) @rename($tmp, $cache);
    return $d;
}
function site_dep(string $code): string { return str_starts_with($code, '97') ? substr($code, 0, 3) : substr($code, 0, 2); }
function site_norm(string $s): string { return trim($s) === '' ? '' : str_replace('-', ' ', site_slugify($s)); }

/** Recherche de communes par nom, code postal ou les deux (« melun 77 ») : le nom exact d'abord, puis la métropole, puis les plus peuplées. */
function site_communes_search(string $q, int $limit = 8): array {
    $mots = explode(' ', site_norm($q));
    $cp = preg_grep('/^(\d{2,5}|2[ab])$/', $mots); $mots = array_filter(array_diff($mots, $cp)); $nom = implode(' ', $mots);
    if (!$cp && !$mots) return [];
    $out = [];
    foreach (site_communes_data() as $c) {
        foreach ($cp as $n) if (!str_starts_with($c[2], $n) && stripos((string)$c[0], $n) !== 0) continue 2;
        foreach ($mots as $w) if (!str_contains($c[6], $w)) continue 2;
        $cn = ltrim($c[6]);
        $c[7] = $nom === '' ? 0 : ($cn === $nom ? 2 : (int)str_starts_with($cn, $nom));
        $out[] = $c;
    }
    usort($out, fn($a, $b) => $b[7] <=> $a[7] ?: str_starts_with((string)$a[0], '97') <=> str_starts_with((string)$b[0], '97') ?: (int)$b[5] <=> (int)$a[5]);
    return array_map(fn($c) => ['code' => $c[0], 'nom' => $c[1], 'cp' => $c[2], 'dep' => site_dep($c[0])], array_slice($out, 0, $limit));
}

/** Commune par code INSEE : liste locale, sinon API Géo de l'État (gratuite, sans clé), mémorisée 30 jours. */
function site_commune(string $code): ?array {
    if (!preg_match('/^(\d{5}|2[AB]\d{3})$/', $code)) return null;
    $c = site_communes_data()[$code] ?? null;
    if ($c) return ['code' => $c[0], 'nom' => $c[1], 'cp' => $c[2], 'dep' => site_dep($c[0]), 'lat' => (float)$c[3], 'lon' => (float)$c[4]];
    $key = "commune:$code";
    $m = json_decode(meta_get($key) ?? 'null', true);
    if (is_array($m) && ($m['at'] ?? 0) > time() - 30 * 86400) return $m;
    try {
        $j = http_get_json('https://geo.api.gouv.fr/communes/' . $code . '?fields=nom,centre,codesPostaux,codeDepartement');
    } catch (Throwable) { return is_array($m) ? $m : null; }
    if (empty($j['centre']['coordinates'])) return null;
    $m = ['code' => $code, 'nom' => (string)$j['nom'], 'cp' => (string)($j['codesPostaux'][0] ?? ''), 'dep' => (string)($j['codeDepartement'] ?? ''),
        'lon' => (float)$j['centre']['coordinates'][0], 'lat' => (float)$j['centre']['coordinates'][1], 'at' => time()];
    meta_set($key, json_encode($m, JSON_UNESCAPED_UNICODE));
    return $m;
}

/** Représentations déjà prévues dans les contrats à cette date pour ce spectacle. */
function site_date_taken(string $title, string $date): bool {
    $norm = fn($s) => site_slugify((string)$s);
    $t = $norm($title);
    $rows = db()->query("SELECT data FROM contracts WHERE is_test = 0 AND status NOT IN ('brouillon', 'annule')")->fetchAll();
    foreach ($rows as $r) {
        $d = json_decode($r['data'], true) ?: [];
        if (!in_array($date, $d['repr']['dates'] ?? [], true)) continue;
        $p = $norm($d['presta']['titre'] ?? '');
        if ($p !== '' && (str_contains($p, $t) || str_contains($t, $p))) return true;
    }
    return false;
}

/**
 * Fourchette de prix pour une sélection de prestations.
 * $req = ['items' => [['id' => offerId, 'reps' => n par jour]], 'jours' => n, 'commune' => code INSEE, 'date' => Y-m-d,
 *         'repasFournis' => bool, 'hebergementFourni' => bool]
 * Chaque poste manquant (prix non saisi, frais non paramétrés) est signalé : l'estimation est alors « à confirmer ».
 */
function site_estimate(array $req): array {
    $S = site_settings();
    $byId = [];
    foreach (site_offers() as $o) $byId[$o['id']] = $o;
    $jours = max(1, min(14, (int)($req['jours'] ?? 1)));
    $commune = site_commune((string)($req['commune'] ?? ''));
    $date = preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($req['date'] ?? '')) ? (string)$req['date'] : '';
    $lines = []; $missing = []; $low = 0.0; $complete = true;
    foreach (array_slice($req['items'] ?? [], 0, 12) as $it) {
        $o = $byId[(string)($it['id'] ?? '')] ?? null;
        if (!$o || $o['kind'] === 'costumes') continue;
        $x = $o['extra'];
        $reps = max(1, min(6, (int)($it['reps'] ?? 1)));
        $p1 = site_num($x['prix1'] ?? null) ?? site_num($x['prixDes'] ?? null);
        $pRep = site_num($x['prixRepSupp'] ?? null);
        $pJour = site_num($x['prixJourSupp'] ?? null) ?? $p1;
        $l = ['id' => $o['id'], 'titre' => $o['title'], 'reps' => $reps, 'jours' => $jours, 'prix' => null, 'voyage' => null, 'repas' => null, 'hebergement' => null, 'distance' => null, 'aConfirmer' => false, 'dateAConfirmer' => false];
        if ($p1 === null || ($reps > 1 && $pRep === null)) { $complete = false; $missing[] = 'tarif de « ' . $o['title'] . ' »'; }
        else $l['prix'] = $p1 + ($reps - 1) * $pRep + ($jours - 1) * ($pJour + ($reps - 1) * $pRep);
        // Trajet depuis la ville de départ de la compagnie (sinon le siège), aller-retour.
        $fromLat = site_num($x['villeDepartLat'] ?? null) ?? (float)$S['baseLat'];
        $fromLon = is_numeric($x['villeDepartLon'] ?? null) ? (float)$x['villeDepartLon'] : (float)$S['baseLon'];
        $pers = site_num($x['personnes'] ?? null) ?? site_num(is_numeric($x['nbArtistes'] ?? null) ? $x['nbArtistes'] : null);
        $veh = site_num($x['vehicules'] ?? null) ?? 1.0;
        if ($commune) {
            $d = site_haversine($fromLat, $fromLon, $commune['lat'], $commune['lon']) * (float)($S['coefRoute'] ?: 1.25);
            $l['distance'] = (int)round($d);
            $km = site_num($S['kmTarif']);
            if ($km === null) { $complete = false; $missing['km'] = 'frais kilométriques'; } else $l['voyage'] = round(2 * $d * $km * $veh, 2);
            if (empty($req['repasFournis'])) {
                $rp = site_num($S['repasPrix']);
                if ($rp === null || $pers === null) { $complete = false; $missing[$pers === null ? 'pers' . $o['id'] : 'repas'] = $pers === null ? 'équipe de « ' . $o['title'] . ' »' : 'prix des repas'; }
                else $l['repas'] = round($pers * (float)$S['repasParJour'] * $jours * $rp, 2);
            }
            $nuits = ($jours - 1) + ($d > (float)$S['seuilNuitKm'] ? 1 : 0);
            if (empty($req['hebergementFourni']) && $nuits > 0) {
                $np = site_num($S['nuitPrix']);
                if ($np === null || $pers === null) { $complete = false; $missing[$pers === null ? 'pers' . $o['id'] : 'nuit'] = $pers === null ? 'équipe de « ' . $o['title'] . ' »' : 'prix des nuitées'; }
                else $l['hebergement'] = round($pers * $nuits * $np, 2);
            }
        } else { $complete = false; $missing['commune'] = 'commune de l\'événement'; }
        for ($i = 0; $date && $i < $jours && !$l['dateAConfirmer']; $i++) $l['dateAConfirmer'] = site_date_taken($o['title'], gmdate('Y-m-d', strtotime("$date +$i day")));
        $low += ($l['prix'] ?? 0) + ($l['voyage'] ?? 0) + ($l['repas'] ?? 0) + ($l['hebergement'] ?? 0);
        $lines[] = $l;
    }
    $marge = (float)$S['margePct'];
    $round = fn($v) => $v > 0 ? round($v / 10) * 10 : 0;
    $hasPrice = (bool)array_filter($lines, fn($l) => $l['prix'] !== null);
    return [
        'lignes' => $lines, 'commune' => $commune ? ['nom' => $commune['nom'], 'cp' => $commune['cp'], 'dep' => $commune['dep']] : null,
        'bas' => $hasPrice ? $round($low) : null, 'haut' => $hasPrice ? $round($low * (1 + $marge / 100)) : null,
        'complet' => $complete && $hasPrice, 'manque' => array_values(array_unique($missing)),
        'tva' => site_company()['mentionTVA'], 'delai' => $S['delaiReponse'],
    ];
}

// ------------------------------------------------------------------ formulaires publics (anti-robots sans reCAPTCHA)

function site_form_token(): string {
    $t = (string)time();
    return $t . '.' . substr(hash_hmac('sha256', $t, meta_secret('site_form')), 0, 32);
}
/** Jeton valide, rempli en plus de 4 secondes et en moins de 24 heures. */
function site_form_check(string $tok): bool {
    if (!preg_match('/^(\d{10})\.([a-f0-9]{32})$/', $tok, $m)) return false;
    if (!hash_equals(substr(hash_hmac('sha256', $m[1], meta_secret('site_form')), 0, 32), $m[2])) return false;
    $age = time() - (int)$m[1];
    return $age >= 4 && $age < 86400;
}
/** Au plus $max envois par heure depuis une même adresse (stockée sous forme d'empreinte). */
function site_rate_ok(int $max = 5): bool {
    $db = db();
    $db->prepare('DELETE FROM site_rate WHERE at < ?')->execute([time() - 86400]);
    $h = hash_hmac('sha256', ($_SERVER['REMOTE_ADDR'] ?? '') . '|' . gmdate('Y-m-d'), meta_secret('site_form'));
    $s = $db->prepare('SELECT COUNT(*) FROM site_rate WHERE h = ? AND at > ?'); $s->execute([$h, time() - 3600]);
    if ((int)$s->fetchColumn() >= $max) return false;
    $db->prepare('INSERT INTO site_rate(h, at) VALUES(?, ?)')->execute([$h, time()]);
    return true;
}

// ------------------------------------------------------------------ compteur de visites (sans cookie)

function site_is_bot(): bool {
    $ua = $_SERVER['HTTP_USER_AGENT'] ?? '';
    return $ua === '' || (bool)preg_match('/bot|crawl|spider|slurp|preview|monitor|lighthouse|headless|curl|wget|python|php|java|go-http|facebookexternalhit|embedly/i', $ua);
}
function site_hit(string $path): void {
    if (site_is_bot() || ($_SERVER['HTTP_SEC_PURPOSE'] ?? $_SERVER['HTTP_PURPOSE'] ?? '') === 'prefetch') return;
    $ref = '';
    $host = parse_url((string)($_SERVER['HTTP_REFERER'] ?? ''), PHP_URL_HOST);
    if (is_string($host) && $host !== '' && strcasecmp($host, (string)($_SERVER['HTTP_HOST'] ?? '')) !== 0) $ref = mb_substr(preg_replace('/^www\./', '', strtolower($host)), 0, 80);
    if (!empty($_GET['c']) && preg_match('/^[a-z0-9-]{2,40}$/i', (string)$_GET['c'])) $ref = 'campagne:' . strtolower((string)$_GET['c']);
    site_count($path, $ref);
}
function site_count(string $path, string $ref = ''): void {
    try {
        db()->prepare('INSERT INTO site_hits(day, path, ref, n) VALUES(?, ?, ?, 1) ON CONFLICT(day, path, ref) DO UPDATE SET n = n + 1')
            ->execute([gmdate('Y-m-d'), mb_substr($path, 0, 200), $ref]);
    } catch (Throwable) { /* le compteur ne doit jamais bloquer l'affichage */ }
}
/** Étape du créateur de devis, comptée comme une page mais rangée sous « ~devis/ » : jamais mêlée aux pages vues. */
function site_devis_step(string $step): bool {
    if (!in_array($step, ['commence', 'prix'], true)) return false;
    if (!site_is_bot()) site_count("~devis/$step");
    return true;
}
function site_stats(int $days = 30): array {
    $from = gmdate('Y-m-d', time() - ($days - 1) * 86400);
    $db = db();
    $q = fn($sql) => (function () use ($db, $sql, $from) { $s = $db->prepare($sql); $s->execute([$from]); return $s->fetchAll(); })();
    $pages = "FROM site_hits WHERE day >= ? AND path NOT LIKE '~%'";
    $vues = array_column($q("SELECT path, SUM(n) n FROM site_hits WHERE day >= ? AND (path = '/devis/' OR path LIKE '~devis/%') GROUP BY path"), 'n', 'path');
    return [
        'jours' => $q("SELECT day, SUM(n) n $pages GROUP BY day ORDER BY day"),
        'pages' => $q("SELECT path, SUM(n) n $pages GROUP BY path ORDER BY n DESC LIMIT 20"),
        'sources' => $q("SELECT ref, SUM(n) n $pages AND ref <> '' GROUP BY ref ORDER BY n DESC LIMIT 20"),
        'devis' => [['etape' => 'Ouverts', 'n' => (int)($vues['/devis/'] ?? 0)], ['etape' => 'Commencés', 'n' => (int)($vues['~devis/commence'] ?? 0)], ['etape' => 'Prix affiché', 'n' => (int)($vues['~devis/prix'] ?? 0)],
            ['etape' => 'Envoyés', 'n' => (int)$db->query("SELECT COUNT(*) FROM leads WHERE source = 'devis' AND created_at >= '" . $from . "'")->fetchColumn()]],
        'demandes' => (int)$db->query("SELECT COUNT(*) FROM leads WHERE source <> 'espace' AND created_at >= '" . $from . "'")->fetchColumn(),
        'total' => (int)array_sum(array_column($q("SELECT SUM(n) n $pages"), 'n')),
        'depuis' => $from,
    ];
}

// ------------------------------------------------------------------ pages

/** Date de parution d'un article (page « actualites/… ») : avant ce jour, il reste invisible. */
function site_article_date(array $blocks): string { return ($blocks[0]['type'] ?? '') === 'article' ? (string)($blocks[0]['date'] ?? '') : ''; }

/** Page enregistrée dans l'outil, sinon contenu proposé par défaut (lib/site-content.php). */
function site_page(string $slug, bool $draft = false): ?array {
    $s = db()->prepare('SELECT * FROM site_pages WHERE slug = ?'); $s->execute([$slug]);
    $p = $s->fetch();
    if ($p) {
        $p['blocks'] = json_decode($p['blocks'], true) ?: [];
        $p['custom'] = true;
        return $draft || $p['status'] === 'publie' && site_article_date($p['blocks']) <= date('Y-m-d') ? $p : null;
    }
    require_once __DIR__ . '/site-content.php';
    $d = site_default_pages()[$slug] ?? null;
    return $d ? $d + ['slug' => $slug, 'status' => 'publie', 'custom' => false, 'updated_at' => null] : null;
}
function site_pages_all(): array {
    require_once __DIR__ . '/site-content.php';
    $out = [];
    foreach (site_default_pages() as $slug => $d) $out[$slug] = ['slug' => $slug, 'title' => $d['title'], 'group' => $d['group'] ?? 'Pages', 'status' => 'publie', 'custom' => false, 'updated_at' => null];
    foreach (db()->query("SELECT slug, title, status, updated_at, CASE WHEN slug LIKE 'actualites/%' THEN blocks ELSE '[]' END blocks FROM site_pages")->fetchAll() as $p) {
        $date = site_article_date($b = json_decode($p['blocks'], true) ?: []);
        if ($p['status'] === 'publie' && $date > date('Y-m-d')) $p['status'] = 'programme';
        $out[$p['slug']] = ['slug' => $p['slug'], 'title' => $p['title'], 'group' => $out[$p['slug']]['group'] ?? 'Pages créées', 'status' => $p['status'], 'custom' => true, 'updated_at' => $p['updated_at'], 'default' => isset($out[$p['slug']])] + ($date !== '' ? ['date' => $date, 'text' => $b[0]['text'] ?? '', 'image' => $b[0]['image'] ?? ''] : []);
    }
    return array_values($out);
}

/** Articles parus, du plus récent au plus ancien. */
function site_articles(): array {
    $a = array_filter(site_pages_all(), fn($p) => $p['status'] === 'publie' && !empty($p['date']));
    usort($a, fn($x, $y) => strcmp($y['date'], $x['date']));
    return $a;
}

/** Types de blocs et leurs champs (l'éditeur de l'outil s'en sert pour construire les formulaires). */
const SITE_BLOCKS = [
    'hero' => ['label' => 'Affiche d\'ouverture', 'fields' => ['title' => 'line', 'text' => 'text', 'image' => 'image', 'buttons' => 'buttons']],
    'doors' => ['label' => 'Portes d\'entrée', 'fields' => ['title' => 'line', 'style' => ['photos', 'liens', 'affiches'], 'items' => ['title' => 'line', 'text' => 'text', 'href' => 'line', 'image' => 'image']]],
    'text' => ['label' => 'Texte', 'fields' => ['title' => 'line', 'body' => 'rich']],
    'split' => ['label' => 'Texte et image', 'fields' => ['title' => 'line', 'body' => 'rich', 'image' => 'image', 'reverse' => 'bool', 'chiffre' => 'line', 'buttons' => 'buttons']],
    'cards' => ['label' => 'Points forts', 'fields' => ['title' => 'line', 'intro' => 'text', 'items' => ['title' => 'line', 'text' => 'text']]],
    'figures' => ['label' => 'Chiffres clés', 'fields' => ['title' => 'line', 'items' => ['value' => 'line', 'label' => 'line']]],
    'steps' => ['label' => 'Étapes', 'fields' => ['title' => 'line', 'intro' => 'text', 'items' => ['title' => 'line', 'text' => 'text', 'image' => 'image']]],
    'offers' => ['label' => 'Spectacles du catalogue', 'fields' => ['title' => 'line', 'intro' => 'text', 'style' => ['grille', 'rail'], 'theme' => 'line', 'choix' => 'line', 'limit' => 'line', 'filters' => 'bool', 'une' => 'bool']],
    'themes' => ['label' => 'Thèmes du catalogue', 'fields' => ['title' => 'line']],
    'gear' => ['label' => 'Matériel à louer (fiches)', 'fields' => ['title' => 'line', 'intro' => 'text']],
    'faq' => ['label' => 'Questions fréquentes', 'fields' => ['title' => 'line', 'items' => ['q' => 'line', 'a' => 'text']]],
    'cta' => ['label' => 'Appel à l\'action', 'fields' => ['title' => 'line', 'text' => 'text', 'buttons' => 'buttons']],
    'clients' => ['label' => 'Ils nous ont fait confiance', 'fields' => ['title' => 'line', 'names' => 'text']],
    'quote' => ['label' => 'Citation', 'fields' => ['text' => 'text', 'author' => 'line']],
    'video' => ['label' => 'Vidéo', 'fields' => ['title' => 'line', 'url' => 'line']],
    'gallery' => ['label' => 'Galerie', 'fields' => ['title' => 'line', 'images' => 'images']],
    'pricing' => ['label' => 'Tarifs indicatifs', 'fields' => ['title' => 'line', 'items' => ['title' => 'line', 'price' => 'line', 'text' => 'text']]],
    'tableau' => ['label' => 'Tableau', 'fields' => ['title' => 'line', 'intro' => 'text', 'lignes' => 'rich', 'note' => 'text']],
    'test' => ['label' => 'Test à questions', 'fields' => ['title' => 'line', 'intro' => 'text', 'questions' => ['q' => 'line', 'options' => 'text'], 'reponses' => ['si' => 'line', 'title' => 'line', 'text' => 'text', 'label' => 'line', 'href' => 'line']]],
    'carte' => ['label' => 'Carte des départements', 'fields' => ['title' => 'line', 'intro' => 'text']],
    'article' => ['label' => 'Haut d\'article', 'fields' => ['title' => 'line', 'text' => 'text', 'image' => 'image', 'date' => 'date']],
    'part' => ['label' => 'Part de l\'artiste (calcul)', 'fields' => ['title' => 'line', 'intro' => 'text']],
    'devis' => ['label' => 'Configurateur de devis', 'fields' => ['title' => 'line', 'intro' => 'text']],
    'selection' => ['label' => 'Ma sélection', 'fields' => ['title' => 'line']],
    'contact' => ['label' => 'Formulaire de contact', 'fields' => ['title' => 'line', 'intro' => 'text', 'sujet' => ['general', 'compagnie', 'costumes', 'feux', 'son', 'evenement']]],
    'interlocuteur' => ['label' => 'Votre interlocuteur', 'fields' => ['title' => 'line', 'name' => 'line', 'text' => 'text', 'image' => 'image']],
    'legal' => ['label' => 'Mentions légales (automatique)', 'fields' => ['which' => ['mentions', 'confidentialite']]],
];

/** Nettoie les blocs reçus de l'éditeur : seuls les types et champs connus sont gardés, en texte brut. */
function site_blocks_clean(array $blocks): array {
    $clean = function ($v, $spec) use (&$clean) {
        if ($spec === 'bool') return (bool)$v;
        if (is_array($spec) && array_is_list($spec)) return in_array($v, $spec, true) ? $v : $spec[0];
        if ($spec === 'date') return is_string($v) && preg_match('/^(\d{4})-(\d\d)-(\d\d)$/', $v, $m) && checkdate((int)$m[2], (int)$m[3], (int)$m[1]) ? $v : '';
        if ($spec === 'buttons') return array_slice(array_values(array_filter(array_map(fn($b) => is_array($b) ? ['label' => mb_substr(trim((string)($b['label'] ?? '')), 0, 60), 'href' => mb_substr(trim((string)($b['href'] ?? '')), 0, 300), 'style' => ($b['style'] ?? '') === 'secondaire' ? 'secondaire' : 'principal'] : null, is_array($v) ? $v : []), fn($b) => $b && $b['label'] !== '')), 0, 3);
        if ($spec === 'images') return array_slice(array_values(array_filter(array_map(fn($u) => mb_substr(trim((string)$u), 0, 400), is_array($v) ? $v : []))), 0, 24);
        if (is_array($spec)) return array_slice(array_values(array_map(function ($it) use ($spec, $clean) { $o = []; foreach ($spec as $k => $s) $o[$k] = $clean($it[$k] ?? '', $s); return $o; }, array_filter(is_array($v) ? $v : [], 'is_array'))), 0, 30);
        $max = ['line' => 300, 'image' => 400, 'text' => 2000, 'rich' => 20000][$spec] ?? 300;
        return mb_substr(trim(str_replace("\r", '', (string)(is_scalar($v) ? $v : ''))), 0, $max);
    };
    $out = [];
    foreach (array_slice($blocks, 0, 60) as $b) {
        if (!is_array($b) || !isset(SITE_BLOCKS[$b['type'] ?? ''])) continue;
        $o = ['type' => $b['type']];
        foreach (SITE_BLOCKS[$b['type']]['fields'] as $k => $spec) $o[$k] = $clean($b[$k] ?? '', $spec);
        if (!empty($b['hidden'])) $o['hidden'] = true;
        $out[] = $o;
    }
    return $out;
}

function site_page_save(string $slug, array $in): array {
    $slug = trim(preg_replace('~[^a-z0-9/-]+~', '-', strtolower($slug)), '/-');
    if ($slug === '' || strlen($slug) > 80 || preg_match('~^(contrat|api|media|visuel|assets|spectacles/[^/]+)$~', $slug) && $slug !== 'spectacles') throw new RuntimeException('Adresse de page invalide.');
    $title = mb_substr(trim((string)($in['title'] ?? '')), 0, 120);
    if ($title === '') throw new RuntimeException('Titre manquant.');
    $desc = mb_substr(trim((string)($in['description'] ?? '')), 0, 300);
    $blocks = site_blocks_clean(is_array($in['blocks'] ?? null) ? $in['blocks'] : []);
    $status = ($in['status'] ?? '') === 'brouillon' ? 'brouillon' : 'publie';
    // Version précédente gardée dans l'historique (20 dernières par page).
    $db = db();
    $db->prepare('INSERT INTO site_page_versions(slug, title, description, blocks, status, saved_at) SELECT slug, title, description, blocks, status, updated_at FROM site_pages WHERE slug = ?')->execute([$slug]);
    $db->prepare('DELETE FROM site_page_versions WHERE slug = ? AND id NOT IN (SELECT id FROM site_page_versions WHERE slug = ? ORDER BY id DESC LIMIT 20)')->execute([$slug, $slug]);
    db()->prepare('INSERT INTO site_pages(slug, title, description, blocks, status, updated_at) VALUES(?, ?, ?, ?, ?, ?)
        ON CONFLICT(slug) DO UPDATE SET title = excluded.title, description = excluded.description, blocks = excluded.blocks, status = excluded.status, updated_at = excluded.updated_at')
        ->execute([$slug, $title, $desc, json_encode($blocks, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), $status, now()]);
    return site_page($slug, true);
}

/** Lien d'aperçu d'une page en brouillon (valable 7 jours). */
function site_preview_key(string $slug, ?int $day = null): string {
    $day ??= intdiv(time(), 86400);
    return $day . '.' . substr(hash_hmac('sha256', "$slug|$day", meta_secret('site_preview')), 0, 24);
}
function site_preview_ok(string $slug, string $key): bool {
    if (!preg_match('/^(\d+)\.[a-f0-9]{24}$/', $key, $m)) return false;
    $day = (int)$m[1];
    return intdiv(time(), 86400) - $day <= 7 && hash_equals(site_preview_key($slug, $day), $key);
}

// ------------------------------------------------------------------ médias (rapatriement des images du site actuel)

function site_media_dir(): string {
    $d = data_dir() . '/site-media';
    if (!is_dir($d)) @mkdir($d, 0700, true);
    return $d;
}

/** Copie locale d'une image du site actuel, redimensionnée (1600 px max). Renvoie le nom du fichier ou null. */
/** Décode une image JPEG, PNG ou WebP en refusant les « bombes » (dimensions démesurées). */
function site_image_decode(string $data) {
    $i = @getimagesizefromstring($data);
    if (!$i || !in_array($i[2], [IMAGETYPE_JPEG, IMAGETYPE_PNG, IMAGETYPE_WEBP], true) || $i[0] * $i[1] > 50_000_000) return null;
    return @imagecreatefromstring($data) ?: null;
}

/** Photo ramenée à $max px de large au plus (moyenne des points : pas de contours en escalier, et un quart plus légère qu'avec imagescale). */
function site_image_reduite(GdImage $img, int $max): GdImage {
    $w = imagesx($img); $h = imagesy($img);
    if ($w <= $max) return $img;
    $nh = (int)round($h * $max / $w); $r = imagecreatetruecolor($max, $nh);
    imagecopyresampled($r, $img, 0, 0, 0, 0, $max, $nh, $w, $h);
    return $r;
}

function site_media_fetch(string $url): ?string {
    if (str_starts_with($url, '/wp-content/')) $url = 'https://creanyx.fr' . $url;
    if (!preg_match('~^https://(www\.)?creanyx\.fr/wp-content/uploads/[^?#]+\.(jpe?g|png|webp)$~i', $url)) return null;
    $full = preg_replace('~-\d{2,4}x\d{2,4}(\.\w+)$~', '$1', $url);
    $name = substr(sha1($full), 0, 16) . '.jpg';
    $path = site_media_dir() . '/' . $name;
    if (is_file($path)) return $name;
    foreach (array_unique([$full, $url]) as $u) {
        $ctx = stream_context_create(['http' => ['timeout' => 20, 'user_agent' => 'CREANYX-site/1.0', 'ignore_errors' => true, 'follow_location' => 0]]);
        $data = @file_get_contents($u, false, $ctx, 0, 25_000_000);
        if ($data === false || strlen($data) < 500) continue;
        $img = site_image_decode($data);
        if (!$img) continue;
        $img = site_image_reduite($img, 1600);
        $bg = imagecreatetruecolor(imagesx($img), imagesy($img));
        imagefill($bg, 0, 0, imagecolorallocate($bg, 20, 17, 14));
        imagecopy($bg, $img, 0, 0, 0, 0, imagesx($img), imagesy($img));
        imageinterlace($bg, true);
        imagejpeg($bg, $path, 82);
        return $name;
    }
    return null;
}

/** Rapatrie les images de toutes les prestations importées (à faire avant l'arrêt de WordPress). */
function site_media_import(int $limit = 400): array {
    $done = 0; $failed = 0; $db = db();
    foreach (offers_all() as $o) {
        $map = $o['extra']['media'] ?? [];
        $changed = false;
        foreach ($o['images'] as $im) {
            $u = is_array($im) ? (string)($im['src'] ?? '') : (string)$im;
            if ($u === '' || isset($map[$u]) || $done + $failed >= $limit) continue;
            $n = site_media_fetch($u);
            if ($n) { $map[$u] = $n; $done++; $changed = true; } else $failed++;
        }
        if ($changed) {
            $x = $o['extra']; $x['media'] = $map;
            $db->prepare('UPDATE offers SET extra = ? WHERE id = ?')->execute([json_encode($x, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), $o['id']]);
        }
    }
    return ['copiees' => $done, 'echecs' => $failed];
}

/** Images d'une prestation, en version locale quand elle existe. */
function site_offer_images(array $o): array {
    $map = $o['extra']['media'] ?? [];
    $out = [];
    foreach ($o['images'] as $im) {
        $u = is_array($im) ? (string)($im['src'] ?? '') : (string)$im;
        if ($u !== '') $out[] = isset($map[$u]) ? '/media/' . $map[$u] : (str_starts_with($u, '/wp-content/') ? 'https://creanyx.fr' . $u : $u);
    }
    foreach ($o['extra']['photos'] ?? [] as $n) if (is_string($n) && preg_match('/^[a-f0-9]{16}\.jpg$/', $n)) array_unshift($out, '/media/' . $n);
    return array_values(array_unique($out));
}

/** Cadrage réglé pour une image d'une prestation (« x% y% »), vide au cadrage habituel (50 % 25 %, dans la feuille de style : les têtes sont en haut des photos en hauteur). */
function site_img_pos(array $o, string $src): string {
    $c = $o['extra']['cadrage'][$src] ?? null;
    if (!is_array($c) || count($c) !== 2) return '';
    [$px, $py] = array_map(fn($v) => max(0, min(100, (int)$v)), array_values($c));
    return $px === 50 && $py === 25 ? '' : "$px% $py%";
}

/** Version légère d'un média, créée une fois : JPEG réduit (partage, liste du devis), ou WebP d'au plus $w px de large (pages) ; null si l'original doit servir tel quel. */
function site_media_small(string $name, int $w = 800, string $ext = 'jpg'): ?string {
    $src = site_media_dir() . "/$name"; $dst = substr($src, 0, -4) . "-$w.$ext"; $webp = $ext === 'webp';
    if (is_file($dst)) return $dst;
    $i = @getimagesize($src);
    if (!$i || ($webp ? !function_exists('imagewebp') : $i[0] <= $w * 1.2) || !($img = @imagecreatefromjpeg($src))) return null;
    $r = site_image_reduite($img, $w); imageinterlace($r, true);
    $tmp = "$dst." . getmypid(); $webp ? imagewebp($r, $tmp, 72) : imagejpeg($r, $tmp, 78); rename($tmp, $dst); // écriture atomique si deux visiteurs arrivent ensemble
    return $dst;
}

/** Contraste entre un texte blanc et un fond « #rrggbb » (formule WCAG, de 1 à 21). */
function site_contraste(string $hex): float {
    $l = 0;
    foreach ([[1, .2126], [3, .7152], [5, .0722]] as [$i, $k]) { $v = hexdec(substr($hex, $i, 2)) / 255; $l += $k * ($v <= .04045 ? $v / 12.92 : (($v + .055) / 1.055) ** 2.4); }
    return 1.05 / ($l + .05);
}

/** Couleur d'affiche tirée d'une photo : sa teinte la plus présente, assombrie jusqu'à ce qu'un titre blanc s'y lise (contraste d'au moins 7). */
function site_photo_color(string $file): string {
    static $c = null;
    $memo = site_media_dir() . '/couleurs.json'; $k = basename($file);
    $c ??= json_decode((string)@file_get_contents($memo), true) ?: [];
    if (isset($c[$k])) return $c[$k];
    if (!is_file($file) || !($img = @imagecreatefromjpeg($file))) return '#8b112a';
    $p = imagecreatetruecolor(40, 40); imagecopyresampled($p, $img, 0, 0, 0, 0, 40, 40, imagesx($img), imagesy($img));
    $bacs = array_fill(0, 24, [0, 0, 0, 0]); // 24 teintes : poids, puis rouge, vert et bleu pondérés
    for ($i = 0; $i < 1600; $i++) {
        $n = imagecolorat($p, $i % 40, intdiv($i, 40)); $v = [($n >> 16 & 255) / 255, ($n >> 8 & 255) / 255, ($n & 255) / 255];
        $max = max($v); $d = $max - min($v); if ($d < .06) continue; // gris : ne compte pas
        [$r, $g, $b] = $v; $h = $max === $r ? fmod(($g - $b) / $d + 6, 6) : ($max === $g ? ($b - $r) / $d + 2 : ($r - $g) / $d + 4);
        $t = (int)floor($h * 4) % 24; $w = $d * $d * ($t > 0 && $t < 3 ? .3 : 1); // les tons de peau et de bois sont sur presque toutes les photos : ils comptent moins
        $bacs[$t][0] += $w; foreach ($v as $j => $x) $bacs[$t][$j + 1] += $x * $w;
    }
    usort($bacs, fn($a, $b) => $b[0] <=> $a[0]);
    [$w, $r, $g, $b] = $bacs[0]; $hex = '#8b112a';
    if ($w > 0) {
        [$r, $g, $b] = [$r / $w, $g / $w, $b / $w]; $max = max($r, $g, $b); $d = $max - min($r, $g, $b);
        $h = $max === $r ? fmod(($g - $b) / $d + 6, 6) : ($max === $g ? ($b - $r) / $d + 2 : ($r - $g) / $d + 4);
        $s = max(.5, min(.75, $d / max(.01, 1 - abs(2 * $max - $d - 1))));
        for ($l = .42; $l > .1; $l -= .01) {
            $a = $s * min($l, 1 - $l); $f = fn($n) => (int)round(255 * ($l - $a * max(-1, min(fmod($n + 2 * $h, 12) - 3, 9 - fmod($n + 2 * $h, 12), 1))));
            $hex = sprintf('#%02x%02x%02x', $f(0), $f(8), $f(4));
            if (site_contraste($hex) >= 7) break;
        }
    }
    $c[$k] = $hex; $tmp = "$memo." . getmypid();
    if (@file_put_contents($tmp, json_encode($c))) @rename($tmp, $memo); // écriture atomique ; une couleur perdue serait recalculée
    return $hex;
}

/** Couleur de l'affiche d'une prestation : celle choisie dans l'outil, sinon celle de sa première photo. */
function site_offer_color(array $o): string {
    if (preg_match('/^#[0-9a-f]{6}$/i', $o['extra']['couleur'] ?? '')) return $o['extra']['couleur'];
    $n = basename(site_offer_images($o)[0] ?? '');
    return is_file(site_media_dir() . "/$n") && $n !== '' ? site_photo_color(site_media_dir() . "/$n")
        : ['#8b112a', '#1d4f86', '#1f5443', '#5a3a22', '#176166', '#7a4a10'][crc32($o['slug']) % 6];
}

/** Image envoyée depuis l'outil (photos réelles d'une compagnie, visuels de page). */
function site_media_upload(string $b64): string {
    $data = base64_decode(preg_replace('~^data:image/\w+;base64,~', '', $b64), true);
    if ($data === false || strlen($data) > 15_000_000) throw new RuntimeException('Image invalide ou trop lourde (15 Mo maximum).');
    $img = site_image_decode($data);
    if (!$img) throw new RuntimeException('Format d\'image non reconnu (JPEG, PNG ou WebP).');
    $img = site_image_reduite($img, 2000);
    $bg = imagecreatetruecolor(imagesx($img), imagesy($img));
    imagefill($bg, 0, 0, imagecolorallocate($bg, 20, 17, 14));
    imagecopy($bg, $img, 0, 0, 0, 0, imagesx($img), imagesy($img));
    $name = substr(sha1($data), 0, 16) . '.jpg';
    imageinterlace($bg, true);
    imagejpeg($bg, site_media_dir() . "/$name", 84);
    return $name;
}

/** Enregistre les informations « site » d'une prestation (rangées dans offers.extra). */
function site_offer_save(string $id, array $in): array {
    $db = db();
    $s = $db->prepare('SELECT * FROM offers WHERE id = ?'); $s->execute([$id]); $o = $s->fetch();
    if (!$o) throw new RuntimeException('Prestation introuvable.');
    $x = json_decode($o['extra'], true) ?: [];
    $enum = ['production' => ['', 'production', 'diffusion'], 'format' => ['', 'fixe', 'deambulation', 'les-deux'], 'lieu' => ['', 'interieur', 'exterieur', 'les-deux'],
        'siteStatus' => ['publie', 'masque'], 'visuel' => ['', 'photo', 'illustration'], 'famille' => array_keys(SITE_GEAR_FAMILIES)];
    foreach (SITE_OFFER_FIELDS + ['texte' => 6000, 'duree' => 120, 'public' => 200, 'besoins' => 2000, 'nbArtistes' => 60] as $k => $spec) {
        if (!array_key_exists($k, $in) || in_array($k, ['villeDepartLat', 'villeDepartLon', 'villeDepart'], true)) continue;
        $v = $in[$k];
        if (isset($enum[$k])) $x[$k] = in_array($v, $enum[$k], true) ? $v : $enum[$k][0];
        elseif ($spec === 'n') $x[$k] = ($v === '' || $v === null) ? '' : (is_numeric($v) && $v >= 0 && $v < 1e7 ? $v + 0 : throw new RuntimeException("Valeur invalide : $k."));
        elseif ($spec === 'b') $x[$k] = (bool)$v;
        else $x[$k] = mb_substr(trim(str_replace("\r", '', (string)$v)), 0, (int)$spec);
    }
    if (($x['couleur'] ?? '') !== '' && (!preg_match('/^#[0-9a-f]{6}$/i', $x['couleur']) || site_contraste($x['couleur']) < 4.5)) throw new RuntimeException('Couleur trop claire : le titre blanc ne se lirait pas.');
    if (isset($in['slug'])) {
        $x['slug'] = trim((string)$in['slug']) === '' ? '' : site_slugify((string)$in['slug']);
        if ($x['slug'] !== '') foreach (site_offers(true) as $other) if ($other['id'] !== $id && $other['slug'] === $x['slug']) throw new RuntimeException('Cette adresse est déjà utilisée par « ' . $other['title'] . ' ».');
    }
    if (isset($x['video']) && $x['video'] !== '' && !preg_match('~^https://(www\.)?(youtube\.com|youtu\.be|vimeo\.com)/~', $x['video'])) throw new RuntimeException('La vidéo doit être un lien YouTube ou Vimeo.');
    if (array_key_exists('villeDepartCode', $in)) {
        $c = site_commune((string)$in['villeDepartCode']);
        if ($c) { $x['villeDepart'] = $c['nom']; $x['villeDepartCode'] = $c['code']; $x['villeDepartLat'] = $c['lat']; $x['villeDepartLon'] = $c['lon']; }
        else { $x['villeDepart'] = ''; $x['villeDepartCode'] = ''; $x['villeDepartLat'] = ''; $x['villeDepartLon'] = ''; }
    }
    if (isset($in['photos']) && is_array($in['photos'])) $x['photos'] = array_values(array_filter(array_slice($in['photos'], 0, 24), fn($n) => is_string($n) && preg_match('/^[a-f0-9]{16}\.jpg$/', $n)));
    if (isset($in['cadrage']) && is_array($in['cadrage'])) { // cadrage par image : seulement les images de la fiche, valeurs 0 à 100
        $imgs = site_offer_images(offer_row(['extra' => json_encode($x)] + $o)); $x['cadrage'] = [];
        foreach ($in['cadrage'] as $src => $v) {
            if (!in_array($src, $imgs, true) || !is_array($v) || count($v) !== 2) continue;
            $v = array_values($v);
            if (!is_numeric($v[0]) || !is_numeric($v[1])) continue;
            $v = [max(0, min(100, (int)round($v[0]))), max(0, min(100, (int)round($v[1])))];
            if ($v !== [50, 25]) $x['cadrage'][$src] = $v;
        }
    }
    $db->prepare('UPDATE offers SET extra = ?, updated_at = ? WHERE id = ?')->execute([json_encode($x, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), now(), $id]);
    $s->execute([$id]);
    return offer_row($s->fetch());
}

/** Ce qui manque à une prestation pour être bien présentée et chiffrée par le créateur de devis. */
function site_offer_todo(array $o): array {
    $x = $o['extra']; $t = [];
    if ($o['kind'] === 'materiel') return array_values(array_filter([site_num($x['prixWeekend'] ?? null) ? null : 'prix du week-end', site_offer_images($o) ? null : 'photo', empty($x['caracteristiques']) ? 'caractéristiques' : null]));
    if (!site_num($x['prix1'] ?? null) && !site_num($x['prixDes'] ?? null)) $t[] = 'prix';
    if (!site_num($x['personnes'] ?? null)) $t[] = 'équipe en tournée';
    if (empty($x['villeDepartCode'])) $t[] = 'ville de départ';
    if (empty($x['accroche'])) $t[] = 'accroche';
    if (empty($x['duree'])) $t[] = 'durée';
    if (($x['visuel'] ?? '') === '') $t[] = 'type de visuel';
    return $t;
}
