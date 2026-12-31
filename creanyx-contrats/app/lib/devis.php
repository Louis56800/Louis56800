<?php
// Devis : brouillon, envoi d'un lien privé, acceptation en ligne, relances à 3 puis 10 jours.
// Les données ont la forme de celles d'un contrat (org, presta, repr, vhr), plus des lignes de prix :
// un devis accepté remplit le contrat sans rien recopier.

declare(strict_types=1);

const DEVIS_RELANCES = [3, 7]; // jours d'attente après l'envoi, puis après la première relance : 3 et 10 jours

function devis_schema(PDO $db): void {
    $db->exec(<<<'SQL'
CREATE TABLE IF NOT EXISTS quotes (
  id TEXT PRIMARY KEY, number TEXT NOT NULL UNIQUE, version INTEGER NOT NULL DEFAULT 1, token TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'brouillon' CHECK (status IN ('brouillon','envoye','accepte','refuse','annule')),
  data TEXT NOT NULL, total REAL NOT NULL DEFAULT 0, event_date TEXT, expires_on TEXT,
  lead_id TEXT REFERENCES leads(id) ON DELETE SET NULL, campaign TEXT,
  contract_id TEXT, -- sans clé étrangère : le lien doit survivre à l'archivage annuel des contrats
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, sent_at TEXT, emailed_at TEXT, viewed_at TEXT, views INTEGER NOT NULL DEFAULT 0,
  reminders INTEGER NOT NULL DEFAULT 0, last_reminder_at TEXT, replied_at TEXT,
  closed_at TEXT, reason TEXT, signer_name TEXT, signer_quality TEXT, signer_ip TEXT, signer_ua TEXT
);
CREATE INDEX IF NOT EXISTS q_status ON quotes(status);
CREATE TABLE IF NOT EXISTS quote_messages (
  id INTEGER PRIMARY KEY, quote_id TEXT NOT NULL REFERENCES quotes(id) ON DELETE CASCADE,
  message TEXT NOT NULL, handled INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS qm_quote ON quote_messages(quote_id);
DROP TRIGGER IF EXISTS q_frozen;
-- Ce que le client a accepté ne change plus.
CREATE TRIGGER q_frozen BEFORE UPDATE OF number, version, data, total, signer_name, signer_quality, signer_ip ON quotes WHEN OLD.status = 'accepte'
BEGIN SELECT RAISE(ABORT, 'Un devis accepté ne peut pas être modifié.'); END;
SQL);
}

// ------------------------------------------------------------------ lecture

function devis_row(string $id): array {
    $s = db()->prepare('SELECT * FROM quotes WHERE id = ?'); $s->execute([$id]);
    return $s->fetch() ?: throw new RuntimeException('Devis introuvable.');
}
/** Jour à Paris d'un instant enregistré en UTC (aujourd'hui par défaut). */
function devis_today(string $iso = 'now'): string { return (new DateTime($iso))->setTimezone(new DateTimeZone('Europe/Paris'))->format('Y-m-d'); }
/** « expire » est calculé : rien à faire tourner pour qu'un devis cesse d'être valable. */
function devis_status(array $q): string {
    return $q['status'] === 'envoye' && $q['expires_on'] && $q['expires_on'] < devis_today() ? 'expire' : $q['status'];
}
function devis_url(array $q): string { return public_base() . 'devis/#' . $q['token']; }

/** Moment de la prochaine relance automatique, ou null s'il n'y en aura plus (réponse, date passée, deux relances faites). */
function devis_next_reminder(array $q): ?int {
    $wait = DEVIS_RELANCES[(int)$q['reminders']] ?? null;
    if ($wait === null || devis_status($q) !== 'envoye' || !$q['emailed_at'] || $q['replied_at'] || !reminder_config()['actif']) return null;
    $at = strtotime($q['last_reminder_at'] ?: $q['emailed_at']) + $wait * 86400;
    $d = (new DateTime("@$at"))->setTimezone(new DateTimeZone('Europe/Paris')); $h = (int)$d->format('G');
    if (!heure_envoi($h)) $at = $d->modify($h < 8 ? '8:00' : 'tomorrow 8:00')->getTimestamp(); // due la nuit, elle part à 8 h
    $day = $d->format('Y-m-d');
    return ($q['expires_on'] && $day > $q['expires_on']) || ($q['event_date'] && $day > $q['event_date']) ? null : $at;
}

/** Vue de gestion. */
function devis_admin(array $q, array $questions = []): array {
    $next = devis_next_reminder($q);
    unset($q['token'], $q['signer_ua']);
    return ['data' => json_decode($q['data'], true), 'interne' => (object)json_decode($q['interne'], true), 'status' => devis_status($q), 'total' => (float)$q['total'], 'questions' => $questions,
        'next_reminder' => $next ? gmdate('Y-m-d\TH:i:s\Z', $next) : null] + $q;
}
/** Tous les devis, ou seulement ceux qui attendent quelque chose (écran « Aujourd'hui »). */
function devis_list(bool $open = false): array {
    $where = $open ? "WHERE status IN ('brouillon', 'envoye') OR (status = 'accepte' AND (contract_id IS NULL OR contract_id IN (SELECT id FROM contracts WHERE status = 'brouillon'))) OR id IN (SELECT quote_id FROM quote_messages WHERE handled = 0)" : '';
    $questions = [];
    foreach (db()->query('SELECT quote_id, message, created_at FROM quote_messages WHERE handled = 0 ORDER BY id')->fetchAll() as $m) $questions[$m['quote_id']][] = $m;
    return array_map(fn($q) => devis_admin($q, $questions[$q['id']] ?? []), db()->query("SELECT * FROM quotes $where ORDER BY updated_at DESC")->fetchAll());
}
/** Un devis avec son lien, ses échanges, la demande d'origine, ce qui manque avant l'envoi et le texte proposé. */
function devis_get(string $id): array {
    $q = devis_row($id);
    $s = db()->prepare('SELECT message, handled, created_at FROM quote_messages WHERE quote_id = ? ORDER BY id'); $s->execute([$id]); $msgs = $s->fetchAll();
    $s = db()->prepare('SELECT at, kind, to_addr, ok, error FROM email_log WHERE request_id = ? ORDER BY at DESC LIMIT 50'); $s->execute([$id]);
    $l = db()->prepare('SELECT * FROM leads WHERE id = ?'); $l->execute([$q['lead_id']]);
    return devis_admin($q, array_values(array_filter($msgs, fn($m) => !$m['handled'])))
        + ['url' => devis_url($q), 'messages' => $msgs, 'emails' => $s->fetchAll(), 'mail' => array_combine(['subject', 'text'], devis_texte($q, 'envoi')),
            'lead' => $l->fetch() ?: null, 'manque' => devis_manque($q), 'company' => devis_client($q)['company']];
}

// ------------------------------------------------------------------ gestion (connecté)

/** Lignes de prix nettoyées (un nombre pas encore saisi vaut zéro). Une remise est une ligne au prix négatif. */
function devis_lignes($lignes): array {
    $out = [];
    foreach (array_slice(is_array($lignes) ? array_values($lignes) : [], 0, 30) as $l) {
        if (!is_array($l)) continue;
        $n = function ($k, $max) use ($l) {
            $v = ($l[$k] ?? '') === '' ? 0 : $l[$k];
            if (!is_numeric($v) || abs((float)$v) > $max) throw new RuntimeException('Quantité ou prix invalide.');
            return round((float)$v, 2);
        };
        $titre = mb_substr(trim((string)($l['titre'] ?? '')), 0, 200); $detail = mb_substr(trim((string)($l['detail'] ?? '')), 0, 500);
        if ($titre === '' && $detail === '' && (float)($l['pu'] ?? 0) == 0) continue; // ligne laissée vide
        $out[] = ['titre' => $titre, 'detail' => $detail, 'qte' => $n('qte', 9999), 'pu' => $n('pu', 1_000_000)];
    }
    return $out;
}
/** Montant d'une ligne, calculé en centimes entiers : même arrondi que montantLigne() dans devis.js. */
function devis_montant(array $l): float { return floor(round($l['qte'] * 100) * round($l['pu'] * 100) / 100 + 0.5) / 100; }
function devis_total(array $lignes): float { return round(array_sum(array_map('devis_montant', $lignes)), 2); }

/** Crée ou enregistre un brouillon. Le total est recalculé ici : celui de l'écran n'est jamais cru. */
function devis_save(array $in): array {
    $db = db(); $d = $in['data'] ?? null;
    if (!is_array($d) || !is_array($d['org'] ?? null) || !is_array($d['presta'] ?? null) || !is_array($d['repr'] ?? null)) throw new RuntimeException('Devis invalide.');
    $ymd = fn($v) => is_string($v) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $v);
    $d['lignes'] = devis_lignes($d['lignes'] ?? null);
    $dates = array_values(array_filter((array)($d['repr']['dates'] ?? []), $ymd)); sort($dates);
    $json = json_encode($d, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
    if (strlen($json) > 60_000) throw new RuntimeException('Devis trop long.');
    $vals = [$json, devis_total($d['lignes']), $dates[0] ?? null, $ymd($d['valable'] ?? null) ? $d['valable'] : null];
    $id = (string)($in['id'] ?? '');
    if ($id !== '') {
        $s = $db->prepare("UPDATE quotes SET data = ?, total = ?, event_date = ?, expires_on = ?, updated_at = ? WHERE id = ? AND status = 'brouillon'");
        $s->execute([...$vals, now(), $id]);
        if (!$s->rowCount()) { devis_row($id); throw new RuntimeException('Ce devis est déjà parti. Touchez « Modifier » pour le reprendre.'); }
        return devis_get($id);
    }
    $s = $db->prepare('SELECT id, campaign FROM leads WHERE id = ?'); $s->execute([(string)($in['leadId'] ?? '')]); $lead = $s->fetch() ?: null;
    $id = uuid4(); $prefix = 'D-' . substr(devis_today(), 0, 4) . '-';
    // Numéro suivant pris dans la même instruction que l'insertion : deux créations simultanées n'ont jamais le même.
    $db->prepare("INSERT INTO quotes(id, token, data, total, event_date, expires_on, lead_id, campaign, created_at, updated_at, number)
        SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? || printf('%03d', COALESCE(MAX(CAST(substr(n, 8) AS INTEGER)), 0) + 1)
        FROM (SELECT number AS n FROM quotes UNION ALL SELECT v FROM meta WHERE k = 'devis_dernier') WHERE n LIKE ?")
        ->execute([$id, rtrim(strtr(base64_encode(random_bytes(24)), '+/', '-_'), '='), ...$vals, $lead['id'] ?? null, $lead['campaign'] ?? null, now(), now(), $prefix, "$prefix%"]);
    if ($lead) $db->prepare('UPDATE leads SET handled = 1 WHERE id = ?')->execute([$lead['id']]);
    return devis_get($id);
}

/** Ce qui empêche encore l'envoi ; vide quand le devis est prêt. */
function devis_manque(array $q): array {
    $d = json_decode($q['data'], true); $vide = fn($v) => trim((string)$v) === '';
    return array_keys(array_filter([
        'Indiquez le nom du client.' => $vide($d['org']['nom'] ?? ''),
        'Indiquez le spectacle ou la prestation.' => $vide($d['presta']['titre'] ?? ''),
        "Chaque ligne de prix a besoin d'un libellé et d'une quantité." => (bool)array_filter($d['lignes'], fn($l) => $l['titre'] === '' || $l['qte'] <= 0),
        'Le total doit être supérieur à zéro.' => $q['total'] <= 0,
        'La date de validité du devis est passée ou manquante.' => !$q['expires_on'] || $q['expires_on'] < devis_today(),
    ]));
}

/** Envoi : le lien devient actif, par e-mail (email = true) ou à transmettre soi-même. */
function devis_send(array $in): array {
    $id = (string)($in['id'] ?? ''); $q = devis_row($id); $d = json_decode($q['data'], true); $mail = !empty($in['email']);
    if ($q['status'] !== 'brouillon') throw new RuntimeException('Ce devis est déjà parti.');
    if ($m = devis_manque($q)) throw new RuntimeException($m[0]);
    if ($mail && !filter_var($d['org']['email'] ?? '', FILTER_VALIDATE_EMAIL)) throw new RuntimeException('Indiquez une adresse e-mail valide pour le client.');
    public_base(true);
    $s = db()->prepare("UPDATE quotes SET status = 'envoye', sent_at = ?, emailed_at = NULL, viewed_at = NULL, views = 0, reminders = 0, last_reminder_at = NULL, replied_at = NULL, updated_at = ? WHERE id = ? AND status = 'brouillon'");
    $s->execute([now(), now(), $id]);
    if (!$s->rowCount()) throw new RuntimeException('Ce devis est déjà parti.'); // double clic : un seul e-mail
    if ($mail) {
        [$subject, $text] = devis_texte($q, 'envoi');
        $res = devis_mail(devis_row($id), trim((string)($in['subject'] ?? '')) ?: $subject, trim((string)($in['text'] ?? '')) ?: $text, 'envoi', !empty($in['copy']));
        if (!$res['ok']) {
            db()->prepare("UPDATE quotes SET status = 'brouillon', sent_at = NULL WHERE id = ?")->execute([$id]);
            throw new RuntimeException("L'e-mail n'est pas parti : {$res['error']} Le devis reste en brouillon.");
        }
    }
    return devis_get($id);
}

/** Reprise d'un devis envoyé : le client ne peut plus l'accepter tant que la nouvelle version n'est pas renvoyée. */
function devis_reopen(string $id): array {
    $s = db()->prepare("UPDATE quotes SET status = 'brouillon', version = version + 1, closed_at = NULL, reason = NULL, signer_name = NULL, signer_quality = NULL, signer_ip = NULL, signer_ua = NULL, updated_at = ? WHERE id = ? AND status IN ('envoye','refuse','annule')");
    $s->execute([now(), $id]);
    if (!$s->rowCount()) throw new RuntimeException('Ce devis ne peut pas être repris.');
    return devis_get($id);
}

/** Ce que Louis note lui-même : réponse reçue, accord ou refus par téléphone, annulation, question traitée. */
function devis_mark(string $id, string $what): array {
    [$set, $where] = match ($what) {
        'repondu' => ['replied_at = :t', "status = 'envoye'"],
        'relancer' => ['replied_at = NULL', "status = 'envoye'"],
        'accepte' => ["status = 'accepte', closed_at = :t, reason = 'Accord reçu hors ligne, noté par CREANYX'", "status = 'envoye'"],
        'refuse' => ["status = 'refuse', closed_at = :t", "status = 'envoye'"],
        'annule' => ["status = 'annule', closed_at = :t", "status IN ('envoye','accepte') AND contract_id IS NULL"],
        'traite' => ['replied_at = COALESCE(replied_at, :t)', '1 = 1'],
        default => throw new RuntimeException('Action inconnue.'),
    };
    $s = db()->prepare("UPDATE quotes SET $set, updated_at = :t WHERE id = :id AND $where"); $s->execute(['t' => now(), 'id' => $id]);
    if (!$s->rowCount()) throw new RuntimeException('Ce devis a changé entre-temps : rechargez la page.');
    if ($what === 'traite') db()->prepare('UPDATE quote_messages SET handled = 1 WHERE quote_id = ?')->execute([$id]);
    return devis_get($id);
}

function devis_contract(string $id, string $contractId): void {
    $s = db()->prepare("UPDATE quotes SET contract_id = (SELECT id FROM contracts WHERE id = ?), updated_at = ? WHERE id = ? AND status = 'accepte'");
    $s->execute([$contractId, now(), $id]);
    if (!$s->rowCount()) throw new RuntimeException('Seul un devis accepté donne un contrat.');
    $q = devis_row($id); // le coût déjà calculé suit la vente ; les lignes de prix serviront à la facture
    interne_save('contracts', $contractId, json_decode($q['interne'], true) + ['lignes' => json_decode($q['data'], true)['lignes']]);
}

/** Dossier interne d'un devis ou d'un contrat : chaque partie envoyée remplace l'ancienne, les autres restent. */
function interne_save(string $table, string $id, $data): bool {
    if (!in_array($table, ['quotes', 'contracts'], true) || !is_array($data) || array_diff(array_keys($data), ['cout', 'controle', 'facture', 'lignes', 'autour', 'apres', 'compagnie']) || array_filter($data, fn($x) => !is_array($x)))
        throw new RuntimeException('Dossier invalide.');
    $s = db()->prepare("SELECT interne FROM $table WHERE id = ?"); $s->execute([$id]);
    $old = $s->fetchColumn(); if ($old === false) throw new RuntimeException('Dossier introuvable.');
    $json = json_encode((object)($data + json_decode($old, true)), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
    if (strlen($json) > 60_000) throw new RuntimeException('Dossier trop long.');
    return db()->prepare("UPDATE $table SET interne = ? WHERE id = ?")->execute([$json, $id]);
}

function devis_delete(string $id): void {
    $q = devis_row($id);
    if ($q['status'] === 'envoye') throw new RuntimeException("Annulez d'abord ce devis : le client a un lien en cours.");
    if ($q['contract_id']) throw new RuntimeException('Ce devis a donné un contrat : il reste dans le dossier.');
    if ($q['sent_at'] && strcmp($q['number'], (string)meta_get('devis_dernier')) > 0) meta_set('devis_dernier', $q['number']); // un client a ce numéro : il n'est jamais redonné
    db()->prepare('DELETE FROM quotes WHERE id = ?')->execute([$id]);
    if ($q['status'] === 'brouillon' && $q['lead_id']) db()->prepare('UPDATE leads SET handled = 0 WHERE id = ?')->execute([$q['lead_id']]); // la demande revient dans « Contact »
}

// ------------------------------------------------------------------ côté client (lien secret)

/** Ce que voit le client : jamais la compagnie, l'origine de la demande ni les relances. */
function devis_client(array $q): array {
    require_once __DIR__ . '/site.php';
    $d = json_decode($q['data'], true); $pick = fn($k, $f) => array_intersect_key((array)($d[$k] ?? []), array_flip($f));
    $open = in_array($q['status'], ['envoye', 'accepte', 'refuse'], true);
    return ['number' => $q['number'], 'version' => (int)$q['version'], 'status' => devis_status($q),
        'company' => array_intersect_key(array_filter(settings_data()) + site_contact(), array_flip(['forme', 'raisonSociale', 'activite', 'adresse', 'cp', 'ville', 'siret', 'rcs', 'ape', 'licence2', 'licence3', 'president', 'qualite', 'email', 'telephone', 'site', 'mentionTVA', 'logo'])),
    ] + ($open ? ['total' => (float)$q['total'], 'sent_at' => $q['sent_at'], 'closed_at' => $q['closed_at'], 'signer' => $q['status'] === 'accepte' ? ['name' => $q['signer_name'], 'quality' => $q['signer_quality']] : null,
        'data' => ['org' => $pick('org', ['type', 'nom', 'adresse', 'cp', 'ville', 'siret', 'representant', 'qualite', 'email', 'telephone']), 'presta' => $pick('presta', ['titre', 'nature', 'genre', 'description']),
            'repr' => $pick('repr', ['lieuNom', 'lieuAdresse', 'dates', 'nbRepresentations', 'horaires', 'duree', 'sono', 'lumiere']), 'vhr' => $pick('vhr', ['transport', 'repas', 'hebergement', 'precisions']),
            'lignes' => $d['lignes'] ?? [], 'paiement' => $d['paiement'] ?? '', 'note' => $d['note'] ?? '', 'valable' => $q['expires_on']]] : []);
}

function devis_public(string $action, string $token, array $in): ?array {
    $db = db();
    $load = function () use ($db, $token) { $s = $db->prepare('SELECT * FROM quotes WHERE token = ?'); $s->execute([$token]); return $s->fetch() ?: null; };
    $q = $load();
    if ($action === 'devis_get') {
        // Une ouverture par heure au plus, et jamais celle de Louis (lien « voir comme le client »).
        if ($q && $q['status'] === 'envoye' && empty($in['apercu'])) $db->prepare('UPDATE quotes SET views = views + 1, viewed_at = ? WHERE id = ? AND (viewed_at IS NULL OR viewed_at < ?)')->execute([now(), $q['id'], gmdate('Y-m-d\TH:i:s\Z', time() - 3600)]);
        return $q ? devis_client($q) : null;
    }
    if (!$q || $q['status'] === 'annule') throw new RuntimeException("Ce devis n'est plus disponible.");
    $f = fn($k, $n) => mb_substr(trim((string)($in[$k] ?? '')), 0, $n);
    $d = json_decode($q['data'], true); $qui = $d['org']['nom'] ?? ''; $log = ['request_id' => $q['id'], 'kind' => 'notification'];
    $notify = function (string $subject, string $body) use ($q, $qui, $log) {
        try { send_notification("$subject – $qui", "$body\n\nDevis {$q['number']} : " . devis_objet($q) . "\nMontant : " . devis_euros((float)$q['total']) . "\n\nTout est dans l'outil, écran « Aujourd'hui ».", $log); }
        catch (Throwable $e) { error_log('[crx] devis mail: ' . $e->getMessage()); }
    };

    if ($action === 'devis_question') {
        if ($q['status'] === 'brouillon') throw new RuntimeException('Ce devis est en cours de modification.');
        $msg = $f('message', 4000);
        if (mb_strlen($msg) < 3) throw new RuntimeException('Écrivez votre question.');
        $s = $db->prepare('SELECT COUNT(*) FROM quote_messages WHERE quote_id = ?'); $s->execute([$q['id']]);
        if ($s->fetchColumn() >= 20) throw new RuntimeException('Trop de messages depuis cette page : écrivez-nous par e-mail.');
        $db->prepare('INSERT INTO quote_messages(quote_id, message, created_at) VALUES(?, ?, ?)')->execute([$q['id'], $msg, now()]);
        $db->prepare('UPDATE quotes SET replied_at = COALESCE(replied_at, ?), updated_at = ? WHERE id = ?')->execute([now(), now(), $q['id']]);
        $notify('Question sur un devis', "Le client demande :\n\n$msg");
        return devis_client($load());
    }

    if (devis_status($q) !== 'envoye' || (int)($in['version'] ?? 0) !== (int)$q['version']) throw new RuntimeException('Ce devis a changé ou n\'est plus valable : rechargez la page.');
    $close = function (string $set, array $vals) use ($db, $q) {
        $s = $db->prepare("UPDATE quotes SET $set, replied_at = COALESCE(replied_at, ?), closed_at = ?, updated_at = ? WHERE id = ? AND status = 'envoye' AND version = ?");
        $s->execute([...$vals, now(), now(), now(), $q['id'], $q['version']]);
        if (!$s->rowCount()) throw new RuntimeException('Ce devis a changé ou n\'est plus valable : rechargez la page.');
    };
    if ($action === 'devis_accept') {
        $name = $f('name', 200);
        if (mb_strlen($name) < 2) throw new RuntimeException('Indiquez votre nom.');
        if (($in['agree'] ?? null) !== true) throw new RuntimeException('Cochez la case pour confirmer votre accord.');
        $close("status = 'accepte', signer_name = ?, signer_quality = ?, signer_ip = ?, signer_ua = ?", [$name, $f('quality', 200), client_ip(), mb_substr((string)($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 400)]);
        $q = $load();
        $notify('Devis accepté', "Bonne nouvelle : $name" . ($q['signer_quality'] ? " ({$q['signer_quality']})" : '') . " vient d'accepter votre devis.\n\nIl ne reste qu'à créer le contrat : il est déjà rempli.");
        try { if (filter_var($d['org']['email'] ?? '', FILTER_VALIDATE_EMAIL)) devis_mail($q, ...[...devis_texte($q, 'accord'), 'confirmation']); } catch (Throwable $e) { error_log('[crx] devis mail: ' . $e->getMessage()); }
        return devis_client($q);
    }
    if ($action === 'devis_refuse') {
        $why = $f('reason', 1000);
        $close("status = 'refuse', reason = ?", [$why]);
        $notify('Devis sans suite', 'Le client ne donne pas suite.' . ($why !== '' ? "\n\nSa raison : $why" : ''));
        return devis_client($load());
    }
    throw new RuntimeException('Action inconnue.');
}

// ------------------------------------------------------------------ e-mails et relances

function devis_euros(float $v): string { return number_format($v, fmod($v, 1.0) ? 2 : 0, ',', "\u{a0}") . "\u{a0}€"; }
/** « Les Kobolds », prévu le 14 juillet 2027 */
function devis_objet(array $q): string {
    $n = count(array_filter((array)(json_decode($q['data'], true)['repr']['dates'] ?? [])));
    return '« ' . (json_decode($q['data'], true)['presta']['titre'] ?? '') . ' »' . ($q['event_date'] ? ($n > 1 ? ', prévu à partir du ' : ', prévu le ') . date_fr($q['event_date']) : '');
}

/** Objet et texte de chaque message au client. {lien} devient un bouton. */
function devis_texte(array $q, string $kind): array {
    $s = settings_data(); $d = json_decode($q['data'], true);
    $quoi = devis_objet($q); $titre = $d['presta']['titre'] ?? ''; $nom = trim((string)($d['org']['representant'] ?? ''));
    $fin = $q['expires_on'] ? date_fr($q['expires_on']) : ''; $deja = "\n\nSi vous m'avez déjà répondu, ne tenez pas compte de ce message.";
    [$subject, $body] = match ($kind) {
        'envoi' => ["Votre devis CREANYX : $titre" . ($q['event_date'] ? ', ' . date_fr($q['event_date']) : ''),
            ($q['version'] > 1 ? 'Voici la nouvelle version de votre devis' : 'Voici votre devis') . " pour $quoi : " . devis_euros((float)$q['total']) . ($fin ? ", valable jusqu'au $fin" : '') . '.' . (trim((string)($d['paiement'] ?? '')) !== '' ? ' ' . trim($d['paiement']) : '') . "\n\n"
            . "Vous pouvez le lire, le télécharger en PDF et l'accepter en ligne. Une question ? Posez-la sur la même page ou répondez à ce message.\n\n{lien}"],
        'relance1' => ["Votre devis pour « $titre »",
            ($q['viewed_at'] ? "Avez-vous pu regarder le devis pour $quoi ? Si un point vous gêne (horaire, durée, budget), dites-le-moi : on peut souvent l'adapter.\n\nVous pouvez l'accepter, me poser une question ou me dire que vous ne donnez pas suite :"
                : 'Je vous ai envoyé un devis le ' . date_fr(devis_today((string)$q['sent_at'])) . " pour $quoi. Je voulais m'assurer que vous l'avez bien reçu.\n\nVous pouvez le lire et me répondre ici :") . "\n\n{lien}$deja"],
        'relance2' => ["Dernier message au sujet de votre devis « $titre »",
            "Je reviens vers vous une dernière fois au sujet du devis pour $quoi." . ($fin ? " Il est valable jusqu'au $fin, mais je ne peux pas garder la date tant que je n'ai pas votre accord." : '')
            . "\n\nSi le projet est toujours d'actualité, vous pouvez l'accepter ou me poser une question ici :\n\n{lien}\n\nSinon, un clic sur « Je ne donne pas suite » suffit.$deja"],
        'accord' => ["Votre accord est bien enregistré : $titre" . ($q['event_date'] ? ', ' . date_fr($q['event_date']) : ''),
            "Merci ! Votre accord pour $quoi" . ($q['event_date'] ? ',' : '') . ' est bien enregistré : ' . devis_euros((float)$q['total']) . ".\n\nLa suite : je vous envoie le contrat à signer en ligne. Votre devis accepté reste disponible ici :\n\n{lien}"],
    };
    return [$subject, 'Bonjour' . ($nom !== '' ? " $nom" : '') . ",\n\n$body\n\nBien cordialement,\n" . ($s['president'] ?? 'Louis CALMEAU') . "\n" . ($s['raisonSociale'] ?? 'CREANYX')];
}

function devis_mail(array $q, string $subject, string $text, string $kind, bool $copy = false): array {
    $s = settings_data(); $d = json_decode($q['data'], true); $url = devis_url($q); $from = smtp_config()['from'];
    $text = str_contains($text, '{lien}') ? str_replace('{lien}', $url, $text) : "$text\n\n$url";
    $res = send_mail([$d['org']['email']], $subject, $text, email_html($text, $url, $kind === 'confirmation' ? 'Voir mon devis accepté' : 'Lire le devis et répondre', $s), [
        'replyTo' => $from ?: ($s['email'] ?? ''), 'bcc' => $copy ? [$from ?: ($s['emailNotification'] ?? '')] : [], 'log' => ['request_id' => $q['id'], 'kind' => $kind]]);
    if ($res['ok'] && $kind !== 'confirmation') db()->prepare($kind === 'envoi' ? 'UPDATE quotes SET emailed_at = ? WHERE id = ?' : 'UPDATE quotes SET last_reminder_at = ?, reminders = reminders + 1 WHERE id = ?')->execute([now(), $q['id']]);
    return $res;
}

/** Relances automatiques, appelées par run_reminders() (jamais la nuit). */
function devis_reminders(): array {
    $done = ['sent' => 0, 'failed' => 0];
    foreach (db()->query("SELECT * FROM quotes WHERE status = 'envoye' AND replied_at IS NULL AND emailed_at IS NOT NULL AND reminders < " . count(DEVIS_RELANCES))->fetchAll() as $q) {
        $at = devis_next_reminder($q);
        if ($at === null || time() < $at - 1800) continue;
        $done[devis_mail($q, ...[...devis_texte($q, 'relance' . ($q['reminders'] + 1)), 'relance'])['ok'] ? 'sent' : 'failed']++;
    }
    return $done;
}
