<?php
// Agenda des représentations au format iCalendar (.ics), pour abonnement depuis Calendrier (iPhone, iPad, Mac),
// Outlook ou Google Agenda.

declare(strict_types=1);

function ics_escape(string $s): string {
    return str_replace(["\\", ';', ',', "\r\n", "\n", "\r"], ["\\\\", '\;', '\,', '\n', '\n', ''], $s);
}
/** Pliage des lignes à 75 octets (RFC 5545), sans couper un caractère UTF-8. */
function ics_fold(string $line): string {
    $out = ''; $cur = '';
    foreach (mb_str_split($line) as $ch) {
        if (strlen($cur) + strlen($ch) > ($out === '' ? 75 : 74)) { $out .= ($out === '' ? '' : "\r\n ") . $cur; $cur = ''; }
        $cur .= $ch;
    }
    return $out . ($out === '' ? '' : "\r\n ") . $cur;
}

/** « 18h30 – 20h », « 20:00 », « 14h » → [[18,30],[20,0]] */
function parse_times(string $s): array {
    preg_match_all('/(?<![\d])([01]?\d|2[0-3])\s*(?:h|H|:)\s*([0-5]\d)?/u', $s, $m, PREG_SET_ORDER);
    return array_map(fn($x) => [(int)$x[1], (int)($x[2] ?? 0)], $m);
}
/** « Environ 1 heure », « 2 heures », « 1h30 », « 45 min » → minutes */
function parse_duration(string $s): ?int {
    if (preg_match('/(\d+)\s*(?:h|heures?)\s*(\d{1,2})?/iu', $s, $m)) return (int)$m[1] * 60 + (int)($m[2] ?? 0);
    if (preg_match('/(\d+)\s*min/iu', $s, $m)) return (int)$m[1];
    return null;
}

const ICS_TZ = "BEGIN:VTIMEZONE\r\nTZID:Europe/Paris\r\nBEGIN:DAYLIGHT\r\nTZOFFSETFROM:+0100\r\nTZOFFSETTO:+0200\r\nTZNAME:CEST\r\nDTSTART:19700329T020000\r\nRRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU\r\nEND:DAYLIGHT\r\nBEGIN:STANDARD\r\nTZOFFSETFROM:+0200\r\nTZOFFSETTO:+0100\r\nTZNAME:CET\r\nDTSTART:19701025T030000\r\nRRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU\r\nEND:STANDARD\r\nEND:VTIMEZONE";

function ics_build(): string {
    $STATUS = ['envoye' => 'en attente de signature', 'a_renvoyer' => 'à renvoyer', 'modification_demandee' => 'modification demandée',
        'signe' => 'signé', 'avenant' => 'signé (avenant en préparation)', 'avenant_envoye' => 'signé (avenant envoyé)'];
    $L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//CREANYX//Contrats//FR', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
        'X-WR-CALNAME:CREANYX – Représentations', 'X-WR-TIMEZONE:Europe/Paris', 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H', ICS_TZ];
    $stamp = gmdate('Ymd\THis\Z');
    $rows = db()->query("SELECT * FROM contracts WHERE is_test = 0 AND status <> 'brouillon'")->fetchAll();
    foreach ($rows as $c) {
        $d = json_decode($c['data'], true) ?: [];
        $signed = in_array($c['status'], ['signe', 'avenant', 'avenant_envoye'], true);
        $times = parse_times((string)($d['repr']['horaires'] ?? ''));
        $dur = parse_duration((string)($d['repr']['duree'] ?? '')) ?? 120;
        $lieu = implode(' – ', array_filter([trim((string)($d['repr']['lieuNom'] ?? '')), trim((string)($d['repr']['lieuAdresse'] ?? ''))]));
        $org = $d['org'] ?? [];
        $desc = implode("\n", array_filter([
            'Réf. ' . $c['ref'] . ' – contrat ' . ($STATUS[$c['status']] ?? $c['status']),
            'Organisateur : ' . ($org['nom'] ?? ''),
            trim(($org['representant'] ?? '') . ' ' . ($org['telephone'] ?? '') . ' ' . ($org['email'] ?? '')),
            !empty($d['repr']['horaires']) ? 'Horaires : ' . $d['repr']['horaires'] : '',
            !empty($d['repr']['arrivee']) ? 'Arrivée : ' . $d['repr']['arrivee'] : '',
            !empty($d['prix']['montant']) ? 'Prix : ' . number_format((float)$d['prix']['montant'], 2, ',', ' ') . ' €' : '',
        ]));
        // date de report promise au contrat en cas d'interdiction : à garder libre
        $report = ($d['planB']['type'] ?? '') === 'report' ? ($d['planB']['date'] ?? '') : '';
        foreach (array_values(array_unique([...($d['repr']['dates'] ?? []), $report])) as $date) {
            if (!is_string($date) || !preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $date)) continue;
            $day = str_replace('-', '', $date);
            $ev = ['BEGIN:VEVENT', 'UID:' . $c['id'] . '-' . $day . '@creanyx-contrats', "DTSTAMP:$stamp"];
            if ($times) {
                [$h1, $m1] = $times[0];
                $start = new DateTime(sprintf('%s %02d:%02d', $date, $h1, $m1));
                $end = isset($times[1]) ? new DateTime(sprintf('%s %02d:%02d', $date, $times[1][0], $times[1][1])) : (clone $start)->modify("+$dur minutes");
                if ($end <= $start) $end->modify('+1 day');
                $ev[] = 'DTSTART;TZID=Europe/Paris:' . $start->format('Ymd\THis');
                $ev[] = 'DTEND;TZID=Europe/Paris:' . $end->format('Ymd\THis');
            } else {
                $ev[] = "DTSTART;VALUE=DATE:$day";
                $ev[] = 'DTEND;VALUE=DATE:' . (new DateTime($date))->modify('+1 day')->format('Ymd');
            }
            $ev[] = 'SUMMARY:' . ics_escape(($date === $report ? '[Report si interdiction] ' : '') . ($signed ? '' : '[À signer] ') . trim(($d['presta']['titre'] ?? 'Représentation') . ' – ' . ($org['nom'] ?? ''), ' –'));
            if ($lieu) $ev[] = 'LOCATION:' . ics_escape($lieu);
            $ev[] = 'DESCRIPTION:' . ics_escape($desc);
            $ev[] = 'STATUS:' . ($signed && $date !== $report ? 'CONFIRMED' : 'TENTATIVE');
            $ev[] = 'TRANSP:OPAQUE';
            $ev[] = 'END:VEVENT';
            array_push($L, ...$ev);
        }
    }
    $L[] = 'END:VCALENDAR';
    return implode("\r\n", array_map(fn($l) => str_contains($l, "\r\n") ? $l : ics_fold($l), $L)) . "\r\n";
}
