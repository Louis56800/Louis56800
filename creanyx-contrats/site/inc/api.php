<?php
// API publique du site : communes (API Géo), estimation de devis, envoi d'une demande de devis ou d'un message.
// Protections : jeton signé + délai minimum, champ piège, limite d'envois par adresse, origine vérifiée, tailles bornées.

declare(strict_types=1);

function api_out(array $data, int $code = 200): never {
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    header('X-Robots-Tag: noindex');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}
function api_input(): array {
    $raw = file_get_contents('php://input', false, null, 0, 64_001);
    if ($raw !== false && strlen($raw) > 64_000) api_out(['ok' => false, 'error' => 'Requête trop volumineuse.'], 413);
    $ct = $_SERVER['CONTENT_TYPE'] ?? '';
    if (str_contains($ct, 'application/json')) { $in = json_decode($raw ?: '{}', true); return is_array($in) ? $in : []; }
    return $_POST;
}
function api_same_origin(): void {
    $o = $_SERVER['HTTP_ORIGIN'] ?? '';
    if ($o !== '' && strcasecmp((string)parse_url($o, PHP_URL_HOST), preg_replace('/:\d+$/', '', (string)($_SERVER['HTTP_HOST'] ?? ''))) !== 0)
        api_out(['ok' => false, 'error' => 'Origine refusée.'], 403);
}
function txt($v, int $n): string { return mb_substr(trim(preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/u', '', (string)(is_scalar($v) ? $v : ''))), 0, $n); }

/** Contrôles communs aux formulaires ; renvoie un message d'erreur ou null. */
function api_guard(array $in): ?string {
    if (txt($in['site_web'] ?? '', 200) !== '') return 'spam';
    if (!site_form_check((string)($in['token'] ?? ''))) return 'Le formulaire a expiré : rechargez la page puis renvoyez votre demande.';
    if (!site_rate_ok()) return 'Trop d\'envois depuis votre connexion. Réessayez dans une heure ou écrivez-nous directement.';
    return null;
}

function api_notify(string $subject, string $text, ?string $replyTo = null): void {
    $S = site_settings();
    $to = $S['emailDemandes'] ?: (settings_data()['emailNotification'] ?? '') ?: site_contact()['email'];
    try { send_mail([$to], $subject, $text, null, array_filter(['replyTo' => $replyTo, 'log' => ['kind' => 'site']])); } catch (Throwable $e) { error_log('[site] notification : ' . $e->getMessage()); }
}
function api_ack(string $email, string $name, string $subject, string $text): void {
    // Nom repris seulement sans lien : l'accusé ne doit pas servir à envoyer du spam depuis notre domaine.
    $name = preg_match('~://|www\.|\.[a-z]{2,}/~i', $name) ? '' : ' ' . $name;
    try { send_mail([$email], $subject, "Bonjour$name,\n\n$text\n\nÀ très vite,\nCREANYX", email_html("Bonjour$name,\n\n$text\n\nÀ très vite,\nCREANYX", null, '', settings_data()), ['log' => ['kind' => 'site-accuse']]); }
    catch (Throwable $e) { error_log('[site] accusé : ' . $e->getMessage()); }
}
function euros(?float $v): string { return $v === null ? '—' : number_format($v, 0, ',', ' ') . ' €'; }

const STRUCTURES = ['commune' => 'Commune ou collectivité', 'association' => 'Association, comité des fêtes', 'entreprise' => 'Entreprise ou CSE', 'particulier' => 'Particulier', 'autre' => 'Autre'];

/** Date demandée, au format des agendas. Rien n'est repris de l'adresse tel quel : titres et commune viennent de nos données. */
function site_ics(): never {
    $os = array_filter(array_map('site_offer_by_slug', array_slice(explode(',', txt($_GET['s'] ?? '', 900)), 0, 12)), fn($o) => $o && $o['visible']);
    $j = max(1, min(14, (int)($_GET['j'] ?? 1))); $d = (string)($_GET['d'] ?? '');
    if (!$os || !preg_match('/^(20\d\d)-(\d\d)-(\d\d)$/', $d, $m) || !checkdate((int)$m[2], (int)$m[3], (int)$m[1])) api_out(['ok' => false, 'error' => 'Date introuvable.'], 404);
    global $lib; require_once "$lib/agenda.php";
    $titre = implode(', ', array_column($os, 'title')); $lieu = site_commune(txt($_GET['c'] ?? '', 5))['nom'] ?? '';
    $L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//CREANYX//Site//FR', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT', 'UID:' . sha1("$titre $d $lieu") . '@creanyx.fr', 'DTSTAMP:' . gmdate('Ymd\THis\Z'),
        'DTSTART;VALUE=DATE:' . str_replace('-', '', $d), 'DTEND;VALUE=DATE:' . gmdate('Ymd', strtotime("$d UTC +$j day")), 'SUMMARY:' . ics_escape("$titre (date demandée)"),
        ...($lieu !== '' ? ['LOCATION:' . ics_escape($lieu)] : []), 'DESCRIPTION:' . ics_escape('Date demandée à CREANYX, confirmée par le devis définitif. ' . site_url('/contact/')), 'END:VEVENT', 'END:VCALENDAR'];
    header('Content-Type: text/calendar; charset=utf-8'); header('Content-Disposition: inline; filename="creanyx.ics"'); header('X-Content-Type-Options: nosniff'); header('X-Robots-Tag: noindex');
    exit(implode("\r\n", array_map('ics_fold', $L)) . "\r\n");
}

function site_api(string $action): void {
    if ($action === 'communes') {
        $q = txt($_GET['q'] ?? '', 60);
        if (mb_strlen($q) < 2) api_out(['ok' => true, 'communes' => []]);
        header('Cache-Control: public, max-age=86400');
        api_out(['ok' => true, 'communes' => site_communes_search($q)]);
    }
    if ($action === 'agenda') site_ics();
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') api_out(['ok' => false, 'error' => 'Méthode non autorisée.'], 405);
    api_same_origin();
    $in = api_input();

    if ($action === 'livraison') {
        $q = site_gear_quote((string)($in['commune'] ?? ''), !empty($in['technicien']));
        api_out($q ? ['ok' => true, 'livraison' => $q] : ['ok' => false, 'error' => 'Commune introuvable.'], $q ? 200 : 400);
    }
    if ($action === 'etape') api_out(...(site_devis_step(txt($in['etape'] ?? '', 20)) ? [['ok' => true]] : [['ok' => false, 'error' => 'Étape inconnue.'], 400]));
    if ($action === 'estimation') api_out(['ok' => true, 'estimation' => site_estimate($in)]);

    if ($action === 'demande') {
        if ($err = api_guard($in)) api_out(['ok' => $err === 'spam', 'error' => $err === 'spam' ? null : $err], $err === 'spam' ? 200 : 400);
        $nom = txt($in['nom'] ?? '', 120); $email = txt($in['email'] ?? '', 160);
        if ($nom === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) api_out(['ok' => false, 'error' => 'Indiquez votre nom et une adresse e-mail valide.'], 400);
        $est = site_estimate($in);
        if (!$est['lignes']) api_out(['ok' => false, 'error' => 'Choisissez au moins un spectacle.'], 400);
        $structure = isset(STRUCTURES[$in['structure'] ?? '']) ? $in['structure'] : 'autre';
        $date = preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($in['date'] ?? '')) ? (string)$in['date'] : '';
        $org = txt($in['org'] ?? '', 160); $tel = txt($in['telephone'] ?? '', 40); $msg = txt($in['message'] ?? '', 4000);
        $camp = preg_match('/^[a-z0-9-]{2,40}$/i', (string)($in['campagne'] ?? '')) ? strtolower((string)$in['campagne']) : null;
        $place = $est['commune'] ? $est['commune']['nom'] . ' (' . $est['commune']['dep'] . ')' : '';
        $lieu = $place ?: txt($in['lieu'] ?? '', 120); // commune introuvable : le texte tapé, pour l'outil et l'alerte ; jamais dans l'accusé, qui servirait à envoyer du spam
        $payload = ['type' => 'devis', 'structure' => $structure, 'jours' => $est['lignes'][0]['jours'], 'repasFournis' => !empty($in['repasFournis']), 'hebergementFourni' => !empty($in['hebergementFourni']),
            'commune' => ($est['commune'] ?? []) + ['code' => txt($in['commune'] ?? '', 5)], 'estimation' => $est, 'lieuPrecis' => txt($in['lieu'] ?? '', 200), 'horaires' => txt($in['horaires'] ?? '', 120)];
        $id = uuid4();
        db()->prepare("INSERT INTO leads(id, offer_id, org, name, email, phone, event_date, place, message, created_at, ip, source, payload, campaign) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', 'devis', ?, ?)")
            ->execute([$id, $est['lignes'][0]['id'], $org, $nom, $email, $tel, $date, $lieu, $msg, now(), json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), $camp]);
        $recap = [];
        foreach ($est['lignes'] as $l) $recap[] = '- ' . $l['titre'] . ' : ' . $l['reps'] . ' représentation' . ($l['reps'] > 1 ? 's' : '') . ' par jour' . ($l['jours'] > 1 ? ', ' . $l['jours'] . ' jours' : '') . ($l['dateAConfirmer'] ? ' (date à confirmer)' : '');
        $range = $est['bas'] ? 'Estimation : de ' . euros($est['bas']) . ' à ' . euros($est['haut']) . ' (' . $est['tva'] . ')' : 'Estimation : à établir par CREANYX';
        api_notify('Demande de devis – ' . ($org ?: $nom) . ($date ? ' – ' . date_fr($date) : ''),
            "Nouvelle demande de devis sur le site.\n\n" . implode("\n", $recap) . "\n\nDate : " . ($date ? date_fr($date) : 'non précisée') . "\nCommune : " . ($lieu ?: 'non précisée') . "\nStructure : " . STRUCTURES[$structure]
            . "\nRepas fournis : " . ($payload['repasFournis'] ? 'oui' : 'non') . " · Hébergement fourni : " . ($payload['hebergementFourni'] ? 'oui' : 'non') . "\n$range"
            . ($est['manque'] ? "\nÀ compléter dans l'outil : " . implode(', ', $est['manque']) : '') . "\n\n$nom" . ($org ? " – $org" : '') . "\n$email" . ($tel ? " · $tel" : '') . ($camp ? "\nCampagne : $camp" : '') . ($msg ? "\n\nMessage :\n$msg" : '')
            . "\n\nLa demande est dans l'outil, écran « Aujourd'hui ».", $email);
        api_ack($email, $nom, 'Votre demande de devis – CREANYX',
            "Merci pour votre demande. Voici ce que nous avons bien reçu :\n\n" . implode("\n", $recap) . "\nDate : " . ($date ? date_fr($date) : 'à préciser') . ($place ? "\nCommune : $place" : '') . "\n$range\n\n"
            . "Cette estimation est indicative. Nous vérifions la disponibilité de la date et les conditions techniques, puis nous vous envoyons le devis définitif sous " . site_settings()['delaiReponse'] . '.');
        api_out(['ok' => true]);
    }

    if ($action === 'contact') {
        if ($err = api_guard($in)) api_out(['ok' => $err === 'spam', 'error' => $err === 'spam' ? null : $err], $err === 'spam' ? 200 : 400);
        $nom = txt($in['nom'] ?? '', 120); $email = txt($in['email'] ?? '', 160); $msg = txt($in['message'] ?? '', 4000);
        if ($nom === '' || !filter_var($email, FILTER_VALIDATE_EMAIL) || $msg === '') api_out(['ok' => false, 'error' => 'Indiquez votre nom, une adresse e-mail valide et votre message.'], 400);
        $sujet = in_array($in['sujet'] ?? '', ['general', 'compagnie', 'costumes', 'feux', 'evenement', 'son'], true) ? $in['sujet'] : 'general';
        $extra = array_filter(['discipline' => txt($in['discipline'] ?? '', 120), 'dates' => txt($in['dates'] ?? '', 40), 'video' => filter_var($in['video'] ?? '', FILTER_VALIDATE_URL) ? txt($in['video'], 300) : '', 'budget' => txt($in['budget'] ?? '', 60),
            'fin' => preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($in['fin'] ?? '')) ? date_fr((string)$in['fin']) : '']);
        $date = preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($in['date'] ?? '')) ? (string)$in['date'] : '';
        $org = txt($in['org'] ?? '', 160); $tel = txt($in['telephone'] ?? '', 40); $lieu = txt($in['lieu'] ?? '', 120);
        $camp = preg_match('/^[a-z0-9-]{2,40}$/i', (string)($in['campagne'] ?? '')) ? strtolower((string)$in['campagne']) : null;
        db()->prepare("INSERT INTO leads(id, org, name, email, phone, event_date, place, message, created_at, ip, source, payload, campaign) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?)")
            ->execute([uuid4(), $org, $nom, $email, $tel, $date, $lieu, $msg, now(), 'contact:' . $sujet, json_encode(['type' => 'contact', 'sujet' => $sujet] + $extra, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), $camp]);
        $label = ['general' => 'Message', 'compagnie' => 'Production d\'artistes', 'costumes' => 'Costumes', 'feux' => 'Feux d\'artifice', 'evenement' => 'Création d\'événement', 'son' => 'Location de matériel'][$sujet];
        $lines = array_map(fn($k, $v) => ucfirst($k) . " : $v", array_keys($extra), $extra);
        api_notify("$label – " . ($org ?: $nom), "Nouveau message depuis le site ($label).\n\n$nom" . ($org ? " – $org" : '') . "\n$email" . ($tel ? " · $tel" : '') . ($date ? "\nDate : " . date_fr($date) : '') . ($lieu ? "\nLieu : $lieu" : '') . ($lines ? "\n" . implode("\n", $lines) : '') . ($camp ? "\nCampagne : $camp" : '') . "\n\n$msg", $email);
        api_ack($email, $nom, 'Nous avons bien reçu votre message – CREANYX', "Merci pour votre message. Nous vous répondons sous " . site_settings()['delaiReponse'] . '.');
        api_out(['ok' => true]);
    }
    api_out(['ok' => false, 'error' => 'Action inconnue.'], 404);
}
