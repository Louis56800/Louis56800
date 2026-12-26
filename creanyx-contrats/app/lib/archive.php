<?php
// Archivage annuel : les contrats dont la dernière représentation date de plus d'un an
// sont déplacés dans un ZIP par année (contrats-2026.zip), hors de la base active.
// Chaque contrat y est conservé intégralement (données, versions envoyées, preuves de
// signature, demandes de modification) au format JSON, consultable depuis l'outil.

declare(strict_types=1);

const ARCHIVE_DELAY_DAYS = 365;

function archive_dir(): string {
    $d = data_dir() . '/archives';
    if (!is_dir($d)) mkdir($d, 0700, true);
    return $d;
}

/**
 * Copie de la base, refaite à chaque heure par cron.php (Hostinger ne sauvegarde qu'une fois par semaine).
 * Une copie par jour et par version des tables, gardée 7 jours : celle d'avant une mise à jour n'est pas écrasée.
 */
function base_copier(): string {
    $dir = data_dir() . '/copies';
    if (!is_dir($dir)) mkdir($dir, 0700);
    foreach (glob("$dir/*") as $f) if (filemtime($f) < strtotime('-7 days')) unlink($f);
    $db = db();
    $nom = sprintf('contrats-%s-v%d.sqlite', gmdate('Y-m-d'), $db->query('PRAGMA user_version')->fetchColumn());
    $tmp = tempnam($dir, 'copie-'); // une copie coupée ne remplace jamais une bonne copie
    try {
        $db->exec('VACUUM INTO ' . $db->quote($tmp));
        if ((new PDO("sqlite:$tmp"))->query('PRAGMA integrity_check')->fetchColumn() !== 'ok') throw new RuntimeException('Copie illisible.');
    } catch (Throwable $e) { unlink($tmp); throw $e; }
    rename($tmp, "$dir/$nom");
    return $nom;
}

function archive_path(int $year): string { return archive_dir() . "/contrats-$year.zip"; }

/** Dernière date de représentation (Y-m-d) ou, à défaut, date de création. */
function contract_last_date(array $c): string {
    $data = json_decode($c['data'], true) ?: [];
    $dates = array_filter($data['repr']['dates'] ?? [], fn($d) => is_string($d) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $d));
    if ($dates) { sort($dates); return end($dates); }
    return substr($c['created_at'], 0, 10);
}

function archive_safe(string $s): string {
    $s = iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $s) ?: $s;
    return trim(preg_replace('/[^A-Za-z0-9]+/', '_', $s), '_') ?: 'contrat';
}

/** Contrats éligibles à l'archivage (hors contrats de test). */
function archive_candidates(): array {
    $limit = gmdate('Y-m-d', time() - ARCHIVE_DELAY_DAYS * 86400);
    $out = [];
    foreach (db()->query('SELECT * FROM contracts WHERE is_test = 0')->fetchAll() as $c) {
        $last = contract_last_date($c);
        if ($last < $limit) $out[] = $c + ['_last' => $last];
    }
    return $out;
}

/** Archive les contrats éligibles. Renvoie le nombre de contrats archivés. */
function archive_run(): int {
    if (!class_exists('ZipArchive')) throw new RuntimeException("L'extension PHP « zip » n'est pas activée sur l'hébergement.");
    $db = db();
    // Les contrats de test de plus d'un an sont simplement supprimés.
    $limit = gmdate('Y-m-d', time() - ARCHIVE_DELAY_DAYS * 86400);
    foreach ($db->query('SELECT * FROM contracts WHERE is_test = 1')->fetchAll() as $t) {
        if (contract_last_date($t) < $limit) $db->prepare('DELETE FROM contracts WHERE id = ?')->execute([$t['id']]);
    }

    $byYear = [];
    foreach (archive_candidates() as $c) $byYear[(int)substr($c['_last'], 0, 4)][] = $c;
    $count = 0;
    foreach ($byYear as $year => $contracts) {
        $path = archive_path($year);
        $zip = new ZipArchive();
        if ($zip->open($path, ZipArchive::CREATE) !== true) throw new RuntimeException("Impossible d'ouvrir $path");
        $index = json_decode($zip->getFromName('index.json') ?: '[]', true) ?: [];
        $written = [];
        foreach ($contracts as $c) {
            $data = json_decode($c['data'], true) ?: [];
            $s = $db->prepare('SELECT * FROM sign_requests WHERE contract_id = ? ORDER BY created_at'); $s->execute([$c['id']]);
            $sg = $db->prepare('SELECT * FROM signers WHERE request_id = ? ORDER BY idx');
            $requests = array_map(function ($r) use ($sg) {
                $r['snapshot_json'] = $r['snapshot']; unset($r['snapshot']);
                $sg->execute([$r['id']]); $r['signers'] = $sg->fetchAll();
                return $r;
            }, $s->fetchAll());
            $s = $db->prepare('SELECT * FROM change_requests WHERE contract_id = ? ORDER BY created_at'); $s->execute([$c['id']]);
            $changes = $s->fetchAll();
            $signed = array_values(array_filter($requests, fn($r) => $r['status'] === 'signe' && ($r['kind'] ?? 'contrat') === 'contrat'));
            $amends = count(array_filter($requests, fn($r) => $r['status'] === 'signe' && ($r['kind'] ?? '') === 'avenant'));
            $file = archive_safe(($c['ref'] ?: $c['id']) . '_' . ($data['org']['nom'] ?? '')) . '.json';
            $payload = [
                'format' => 'creanyx-contrat-archive/1',
                'archived_at' => gmdate('Y-m-d\TH:i:s\Z'),
                'contract' => array_merge($c, ['data_json' => $c['data']]),
                'requests' => $requests,
                'changes' => $changes,
            ];
            unset($payload['contract']['data'], $payload['contract']['_last']);
            $zip->addFromString($file, json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT));
            $index = array_values(array_filter($index, fn($e) => $e['id'] !== $c['id']));
            $index[] = [
                'id' => $c['id'], 'ref' => $c['ref'], 'file' => $file, 'status' => $c['status'],
                'client' => $data['org']['nom'] ?? '', 'prestation' => $data['presta']['titre'] ?? '',
                'date' => $c['_last'], 'montant' => (float)($data['prix']['montant'] ?? 0),
                'signed_at' => $signed ? end($signed)['signed_at'] : null, 'signer' => $signed ? end($signed)['signer_name'] : null, 'avenants' => $amends,
            ];
            $written[$c['id']] = $file;
        }
        usort($index, fn($a, $b) => strcmp($a['date'], $b['date']));
        $zip->addFromString('index.json', json_encode($index, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT));
        $zip->addFromString('LISEZMOI.txt', "Archive des contrats CREANYX – année $year\n\n"
            . "Chaque fichier .json contient un contrat complet : données saisies, versions envoyées au client\n"
            . "(contenu exact signé, champ snapshot_json), preuves de signature (date, IP, navigateur, empreinte\n"
            . "SHA-256, image de la signature) et demandes de modification.\n\n"
            . "Pour consulter un contrat ou retélécharger le PDF signé : outil de gestion > Contrats > Archives.\n");
        if (!$zip->close()) throw new RuntimeException("Écriture de l'archive $year impossible.");

        // Vérification : relecture de chaque contrat avant de le retirer de la base active.
        $check = new ZipArchive();
        if ($check->open($path) !== true) throw new RuntimeException("Archive $year illisible après écriture.");
        foreach ($written as $id => $file) {
            $j = json_decode((string)$check->getFromName($file), true);
            if (($j['contract']['id'] ?? null) !== $id) throw new RuntimeException("Vérification de l'archive $year échouée ($file).");
        }
        $check->close();

        $db->beginTransaction();
        try {
            meta_set('archiving', '1');
            foreach (array_keys($written) as $id) $db->prepare('DELETE FROM contracts WHERE id = ?')->execute([$id]);
            meta_set('archiving', null);
            $db->commit();
        } catch (Throwable $e) { $db->rollBack(); meta_set('archiving', null); throw $e; }
        $count += count($written);
    }
    if ($count) $db->exec('VACUUM');
    meta_set('last_archive_run', gmdate('Y-m-d'));
    return $count;
}

function archive_list(): array {
    $out = [];
    foreach (glob(archive_dir() . '/contrats-*.zip') ?: [] as $f) {
        if (!preg_match('/contrats-(\d{4})\.zip$/', $f, $m)) continue;
        $zip = new ZipArchive(); $n = 0;
        if ($zip->open($f) === true) { $n = count(json_decode($zip->getFromName('index.json') ?: '[]', true) ?: []); $zip->close(); }
        $out[] = ['year' => (int)$m[1], 'size' => filesize($f), 'count' => $n];
    }
    usort($out, fn($a, $b) => $b['year'] <=> $a['year']);
    return $out;
}

function archive_open(int $year): ZipArchive {
    $zip = new ZipArchive();
    if (!is_file(archive_path($year)) || $zip->open(archive_path($year)) !== true) throw new RuntimeException('Archive introuvable.');
    return $zip;
}
