<?php
// Signature électronique de documents PDF (contrats de travail, feuilles de présence…), en plus des contrats de cession.
// Un « envoi » regroupe un ou plusieurs PDF et un ou plusieurs signataires (CREANYX compris si besoin).
// Les zones (signature, paraphe, date, nom, texte, case) sont placées sur les pages ; chaque signataire extérieur
// confirme son identité par un code envoyé par e-mail, puis signe tous les documents d'un coup.
// Le PDF signé est reconstruit à l'identique dans le navigateur (pdf-lib) à partir du PDF d'origine (empreinte SHA-256
// figée à l'envoi) et des preuves enregistrées ici.

declare(strict_types=1);

const ESIGN_MAX_FILES = 10;
const ESIGN_MAX_BYTES = 15 * 1024 * 1024;
const ESIGN_MAX_SIGNERS = 20;
const ESIGN_DAYS = 60;              // durée de validité des liens
const ESIGN_FIELD_TYPES = ['signature', 'paraphe', 'date', 'nom', 'texte', 'case'];
const ESIGN_OTP_TTL = 600;          // code valable 10 minutes
const ESIGN_PROOF_TTL = 7200;       // une fois le code validé : 2 heures pour signer

function esign_schema(PDO $db): void {
    $db->exec(<<<'SQL'
CREATE TABLE IF NOT EXISTS esign_envelopes (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, message TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'brouillon' CHECK (status IN ('brouillon','envoye','signe','revoque')),
  is_test INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, sent_at TEXT, completed_at TEXT, expires_at TEXT
);
CREATE TABLE IF NOT EXISTS esign_files (
  id TEXT PRIMARY KEY, envelope_id TEXT NOT NULL REFERENCES esign_envelopes(id) ON DELETE CASCADE, idx INTEGER NOT NULL,
  title TEXT NOT NULL, filename TEXT NOT NULL, size INTEGER NOT NULL, sha256 TEXT NOT NULL, pages INTEGER NOT NULL,
  fields TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ef_env ON esign_files(envelope_id);
CREATE TABLE IF NOT EXISTS esign_signers (
  id TEXT PRIMARY KEY, envelope_id TEXT NOT NULL REFERENCES esign_envelopes(id) ON DELETE CASCADE, idx INTEGER NOT NULL,
  skey TEXT NOT NULL, token TEXT NOT NULL UNIQUE, name TEXT NOT NULL, email TEXT NOT NULL DEFAULT '', quality TEXT NOT NULL DEFAULT '',
  is_owner INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'en_attente' CHECK (status IN ('en_attente','signe')),
  viewed_at TEXT, signed_at TEXT, signature_png TEXT, initials_png TEXT, field_values TEXT, signer_ip TEXT, signer_ua TEXT,
  otp_hash TEXT, otp_expires_at INTEGER, otp_tries INTEGER NOT NULL DEFAULT 0, otp_sends INTEGER NOT NULL DEFAULT 0,
  otp_last_sent_at INTEGER, otp_verified_at TEXT, proof_hash TEXT, proof_at INTEGER,
  emailed_at TEXT, reminders INTEGER NOT NULL DEFAULT 0, last_reminder_at TEXT
);
CREATE INDEX IF NOT EXISTS es_env ON esign_signers(envelope_id);
DROP TRIGGER IF EXISTS es_no_update_signed;
DROP TRIGGER IF EXISTS ef_frozen;
DROP TRIGGER IF EXISTS ef_no_delete_sent;
DROP TRIGGER IF EXISTS ee_no_update_signed;
DROP TRIGGER IF EXISTS ee_no_delete_signed;
DROP TRIGGER IF EXISTS es_no_delete_signed;
-- Une signature enregistrée ne change plus.
CREATE TRIGGER es_no_update_signed BEFORE UPDATE ON esign_signers WHEN OLD.status = 'signe'
BEGIN SELECT RAISE(ABORT, 'Une signature ne peut pas être modifiée.'); END;
-- Les documents envoyés (contenu, empreinte, zones) sont figés.
CREATE TRIGGER ef_frozen BEFORE UPDATE ON esign_files
WHEN EXISTS (SELECT 1 FROM esign_envelopes WHERE id = OLD.envelope_id AND status <> 'brouillon')
BEGIN SELECT RAISE(ABORT, 'Un document envoyé pour signature ne peut pas être modifié.'); END;
CREATE TRIGGER ee_no_update_signed BEFORE UPDATE ON esign_envelopes WHEN OLD.status = 'signe'
BEGIN SELECT RAISE(ABORT, 'Un envoi signé ne peut pas être modifié.'); END;
-- Suppression d'un envoi signé : interdite, sauf envoi de test.
CREATE TRIGGER ee_no_delete_signed BEFORE DELETE ON esign_envelopes WHEN OLD.status = 'signe' AND OLD.is_test = 0
BEGIN SELECT RAISE(ABORT, 'Un envoi signé ne peut pas être supprimé.'); END;
CREATE TRIGGER es_no_delete_signed BEFORE DELETE ON esign_signers
WHEN OLD.status = 'signe' AND EXISTS (SELECT 1 FROM esign_envelopes WHERE id = OLD.envelope_id AND is_test = 0)
BEGIN SELECT RAISE(ABORT, 'Une signature ne peut pas être supprimée.'); END;
SQL);
}

// ------------------------------------------------------------------ fichiers

function esign_dir(): string {
    $d = data_dir() . '/signatures';
    if (!is_dir($d)) { mkdir($d, 0700, true); file_put_contents("$d/.htaccess", "Require all denied\n"); }
    return $d;
}
function esign_path(string $fileId): string { return esign_dir() . '/' . preg_replace('/[^a-f0-9-]/', '', $fileId) . '.pdf'; }

function esign_token(): string { return rtrim(strtr(base64_encode(random_bytes(24)), '+/', '-_'), '='); }
function esign_url(string $token): string { return public_base() . 'signer/#' . $token; }

function esign_envelope(string $id): array {
    $s = db()->prepare('SELECT * FROM esign_envelopes WHERE id = ?'); $s->execute([$id]);
    $e = $s->fetch();
    if (!$e) throw new RuntimeException('Envoi introuvable.');
    return $e;
}
function esign_files(string $envId): array {
    $s = db()->prepare('SELECT * FROM esign_files WHERE envelope_id = ? ORDER BY idx'); $s->execute([$envId]);
    return array_map(fn($f) => ['fields' => json_decode($f['fields'], true) ?: []] + $f, $s->fetchAll());
}
function esign_signers(string $envId): array {
    $s = db()->prepare('SELECT * FROM esign_signers WHERE envelope_id = ? ORDER BY idx'); $s->execute([$envId]);
    return $s->fetchAll();
}
function esign_effective_status(array $e): string {
    return $e['status'] === 'envoye' && $e['expires_at'] && $e['expires_at'] < now() ? 'expire' : $e['status'];
}
function esign_require_draft(array $e): void {
    if ($e['status'] !== 'brouillon') throw new RuntimeException('Cet envoi est déjà parti : il ne peut plus être modifié. Annulez-le puis dupliquez-le si besoin.');
}

// ------------------------------------------------------------------ gestion (connecté)

function esign_create(array $in): array {
    $st = settings_data();
    $id = uuid4();
    $title = mb_substr(trim((string)($in['title'] ?? '')), 0, 160) ?: 'Documents à signer';
    $db = db();
    $db->prepare('INSERT INTO esign_envelopes(id, title, is_test, created_at, updated_at) VALUES(?,?,?,?,?)')
        ->execute([$id, $title, !empty($in['test']) ? 1 : 0, now(), now()]);
    // CREANYX signe aussi par défaut (décochable).
    $db->prepare('INSERT INTO esign_signers(id, envelope_id, idx, skey, token, name, email, quality, is_owner) VALUES(?,?,0,?,?,?,?,?,1)')
        ->execute([uuid4(), $id, 'moi', esign_token(), trim((string)($st['president'] ?? '')) ?: 'Louis CALMEAU',
            trim((string)($st['email'] ?? '')), trim((string)($st['qualite'] ?? '')) ?: 'Président']);
    return ['id' => $id];
}

function esign_file_add(array $in): array {
    $e = esign_envelope((string)($in['id'] ?? '')); esign_require_draft($e);
    $files = esign_files($e['id']);
    if (count($files) >= ESIGN_MAX_FILES) throw new RuntimeException('10 documents au maximum par envoi.');
    $b64 = (string)($in['content'] ?? '');
    if (str_contains($b64, ',')) $b64 = substr($b64, strpos($b64, ',') + 1);
    $bin = base64_decode($b64, true);
    if ($bin === false || $bin === '') throw new RuntimeException('Fichier illisible.');
    if (strlen($bin) > ESIGN_MAX_BYTES) throw new RuntimeException('Fichier trop volumineux (15 Mo maximum).');
    if (!str_starts_with($bin, '%PDF-')) throw new RuntimeException('Seuls les fichiers PDF sont acceptés. Enregistrez votre document en PDF (Word : Fichier → Enregistrer sous → PDF).');
    $pages = (int)($in['pages'] ?? 0);
    if ($pages < 1 || $pages > 500) throw new RuntimeException('Le PDF n\'a pas pu être lu (nombre de pages).');
    $fname = mb_substr(preg_replace('/[^\p{L}\p{N} ._()-]/u', '_', (string)($in['filename'] ?? 'document.pdf')) ?: 'document.pdf', 0, 120);
    $title = mb_substr(trim((string)($in['title'] ?? '')) ?: trim(preg_replace('/\s+/', ' ', str_replace(['_', '-'], ' ', preg_replace('/\.pdf$/i', '', $fname)))), 0, 160) ?: 'Document';
    $fid = uuid4();
    if (file_put_contents(esign_path($fid), $bin, LOCK_EX) === false) throw new RuntimeException('Enregistrement du fichier impossible.');
    @chmod(esign_path($fid), 0600);
    $idx = $files ? max(array_column($files, 'idx')) + 1 : 0;
    db()->prepare('INSERT INTO esign_files(id, envelope_id, idx, title, filename, size, sha256, pages, created_at) VALUES(?,?,?,?,?,?,?,?,?)')
        ->execute([$fid, $e['id'], $idx, $title, $fname, strlen($bin), hash('sha256', $bin), $pages, now()]);
    db()->prepare('UPDATE esign_envelopes SET updated_at = ? WHERE id = ?')->execute([now(), $e['id']]);
    return ['id' => $fid];
}

function esign_file_delete(string $envId, string $fileId): void {
    $e = esign_envelope($envId); esign_require_draft($e);
    db()->prepare('DELETE FROM esign_files WHERE id = ? AND envelope_id = ?')->execute([$fileId, $e['id']]);
    @unlink(esign_path($fileId));
}

function esign_num($v): float {
    if (!is_int($v) && !is_float($v)) throw new RuntimeException('Zone invalide.');
    return max(0.0, min(1.0, (float)$v));
}

/** Enregistre un brouillon : titre, message, signataires, titres et zones des documents. */
function esign_save(array $in): void {
    $e = esign_envelope((string)($in['id'] ?? '')); esign_require_draft($e);
    $db = db();
    $signers = is_array($in['signers'] ?? null) ? array_values($in['signers']) : [];
    if (count($signers) > ESIGN_MAX_SIGNERS) throw new RuntimeException('20 signataires au maximum.');
    $keys = []; $rows = []; $owners = 0;
    foreach ($signers as $i => $sg) {
        if (!is_array($sg)) throw new RuntimeException('Signataire invalide.');
        $key = preg_replace('/[^A-Za-z0-9_-]/', '', (string)($sg['key'] ?? '')) ?: "s$i";
        if (isset($keys[$key])) $key .= "_$i";
        $keys[$key] = true;
        $owner = !empty($sg['owner']);
        if ($owner && ++$owners > 1) throw new RuntimeException('CREANYX ne peut figurer qu\'une fois parmi les signataires.');
        $email = trim((string)($sg['email'] ?? ''));
        if ($email !== '' && !filter_var($email, FILTER_VALIDATE_EMAIL)) throw new RuntimeException('Adresse e-mail invalide : ' . mb_substr($email, 0, 80));
        $rows[] = [$key, mb_substr(trim((string)($sg['name'] ?? '')), 0, 200), mb_substr($email, 0, 200), mb_substr(trim((string)($sg['quality'] ?? '')), 0, 200), $owner ? 1 : 0];
    }
    $files = []; foreach (esign_files($e['id']) as $f) $files[$f['id']] = $f;
    $db->beginTransaction();
    $db->prepare('UPDATE esign_envelopes SET title = ?, message = ?, updated_at = ? WHERE id = ?')->execute([
        mb_substr(trim((string)($in['title'] ?? $e['title'])), 0, 160) ?: 'Documents à signer',
        mb_substr(trim((string)($in['message'] ?? $e['message'])), 0, 3000), now(), $e['id']]);
    $db->prepare('DELETE FROM esign_signers WHERE envelope_id = ?')->execute([$e['id']]);
    $ins = $db->prepare('INSERT INTO esign_signers(id, envelope_id, idx, skey, token, name, email, quality, is_owner) VALUES(?,?,?,?,?,?,?,?,?)');
    foreach ($rows as $i => $r) $ins->execute([uuid4(), $e['id'], $i, $r[0], esign_token(), $r[1], $r[2], $r[3], $r[4]]);
    $order = 0;
    foreach (is_array($in['files'] ?? null) ? $in['files'] : [] as $fin) {
        $f = $files[(string)($fin['id'] ?? '')] ?? null;
        if (!$f) continue;
        $fields = [];
        foreach (is_array($fin['fields'] ?? null) ? array_slice($fin['fields'], 0, 1000) : [] as $z) {
            if (!is_array($z) || !in_array($z['type'] ?? '', ESIGN_FIELD_TYPES, true) || !isset($keys[(string)($z['s'] ?? '')])) continue;
            $page = $z['page'] ?? 0;
            if (!is_int($page) || $page < 1 || $page > (int)$f['pages']) continue;
            $fields[] = ['id' => preg_replace('/[^A-Za-z0-9_-]/', '', (string)($z['id'] ?? '')) ?: bin2hex(random_bytes(5)),
                'type' => $z['type'], 's' => (string)$z['s'], 'page' => $page,
                'x' => esign_num($z['x'] ?? 0), 'y' => esign_num($z['y'] ?? 0), 'w' => max(0.005, esign_num($z['w'] ?? 0.1)), 'h' => max(0.005, esign_num($z['h'] ?? 0.05)),
                'required' => in_array($z['type'], ['texte', 'case'], true) ? !empty($z['required']) : true];
        }
        $db->prepare('UPDATE esign_files SET title = ?, idx = ?, fields = ? WHERE id = ?')->execute([
            mb_substr(trim((string)($fin['title'] ?? $f['title'])), 0, 160) ?: $f['title'], $order++, json_encode($fields, JSON_UNESCAPED_UNICODE), $f['id']]);
    }
    $db->commit();
}

function esign_send(string $id, bool $copy = false): array {
    $e = esign_envelope($id); esign_require_draft($e);
    $files = esign_files($id); $signers = esign_signers($id);
    if (!$files) throw new RuntimeException('Ajoutez au moins un document PDF.');
    $external = array_filter($signers, fn($s) => !$s['is_owner']);
    if (!$external) throw new RuntimeException('Ajoutez au moins un signataire (en plus de vous).');
    foreach ($signers as $s) {
        if (mb_strlen(trim($s['name'])) < 2) throw new RuntimeException('Indiquez le nom de chaque signataire.');
        if (!$s['is_owner'] && !filter_var($s['email'], FILTER_VALIDATE_EMAIL)) throw new RuntimeException("Indiquez l'e-mail de {$s['name']} : le code de vérification et le lien lui sont envoyés.");
        $has = false;
        foreach ($files as $f) foreach ($f['fields'] as $z) if ($z['s'] === $s['skey'] && $z['type'] === 'signature') $has = true;
        if (!$has) throw new RuntimeException("Placez au moins une zone « Signature » pour {$s['name']}.");
    }
    foreach ($files as $f) if (!is_file(esign_path($f['id'])) || hash_file('sha256', esign_path($f['id'])) !== $f['sha256'])
        throw new RuntimeException("Le fichier « {$f['title']} » est introuvable ou altéré : supprimez-le puis ajoutez-le à nouveau.");
    db()->prepare("UPDATE esign_envelopes SET status = 'envoye', sent_at = ?, expires_at = ?, updated_at = ? WHERE id = ? AND status = 'brouillon'")
        ->execute([now(), gmdate('Y-m-d\TH:i:s\Z', time() + ESIGN_DAYS * 86400), now(), $id]);
    $e = esign_envelope($id);
    $res = [];
    // Copie cachée de l'invitation à CREANYX (comme pour les contrats)
    $self = $copy ? (smtp_config()['from'] ?: (settings_data()['emailNotification'] ?? '')) : '';
    foreach (esign_signers($id) as $s) if (!$s['is_owner']) $res[] = ['name' => $s['name']] + esign_invite($e, $files, $s, 'envoi', $self ? [$self] : []);
    return ['emails' => $res];
}

function esign_revoke(string $id): void {
    $e = esign_envelope($id);
    if ($e['status'] !== 'envoye') throw new RuntimeException('Seul un envoi en attente de signature peut être annulé.');
    db()->prepare("UPDATE esign_envelopes SET status = 'revoque', updated_at = ? WHERE id = ?")->execute([now(), $id]);
}

function esign_delete(string $id): void {
    $e = esign_envelope($id);
    if ($e['status'] === 'envoye') throw new RuntimeException('Annulez d\'abord cet envoi : les signataires ont un lien en cours.');
    $files = esign_files($id);
    db()->prepare('DELETE FROM esign_envelopes WHERE id = ?')->execute([$id]); // refusé par la base pour un envoi réel signé
    foreach ($files as $f) @unlink(esign_path($f['id']));
}

/** Copie d'un envoi (brouillon) : mêmes documents, zones et signataires, pour renvoyer après annulation ou réutiliser un modèle. */
function esign_duplicate(string $id): array {
    $e = esign_envelope($id);
    $new = uuid4(); $db = db();
    $db->beginTransaction();
    $db->prepare('INSERT INTO esign_envelopes(id, title, message, is_test, created_at, updated_at) VALUES(?,?,?,?,?,?)')
        ->execute([$new, $e['title'], $e['message'], $e['is_test'], now(), now()]);
    foreach (esign_signers($id) as $s) $db->prepare('INSERT INTO esign_signers(id, envelope_id, idx, skey, token, name, email, quality, is_owner) VALUES(?,?,?,?,?,?,?,?,?)')
        ->execute([uuid4(), $new, $s['idx'], $s['skey'], esign_token(), $s['name'], $s['email'], $s['quality'], $s['is_owner']]);
    $copied = [];
    try {
        foreach (esign_files($id) as $f) {
            $fid = uuid4();
            if (!@copy(esign_path($f['id']), esign_path($fid))) throw new RuntimeException("Copie du fichier « {$f['title']} » impossible.");
            $copied[] = $fid;
            $db->prepare('INSERT INTO esign_files(id, envelope_id, idx, title, filename, size, sha256, pages, fields, created_at) VALUES(?,?,?,?,?,?,?,?,?,?)')
                ->execute([$fid, $new, $f['idx'], $f['title'], $f['filename'], $f['size'], $f['sha256'], $f['pages'], json_encode($f['fields'], JSON_UNESCAPED_UNICODE), now()]);
        }
        $db->commit();
    } catch (Throwable $ex) {
        $db->rollBack(); foreach ($copied as $fid) @unlink(esign_path($fid)); throw $ex;
    }
    return ['id' => $new];
}

function esign_list(): array {
    $rows = db()->query('SELECT * FROM esign_envelopes ORDER BY created_at DESC')->fetchAll();
    $out = [];
    foreach ($rows as $e) {
        $out[] = ['id' => $e['id'], 'title' => $e['title'], 'status' => esign_effective_status($e), 'is_test' => (bool)$e['is_test'],
            'created_at' => $e['created_at'], 'sent_at' => $e['sent_at'], 'completed_at' => $e['completed_at'],
            'files' => array_map(fn($f) => $f['title'], esign_files($e['id'])),
            'signers' => array_map(fn($s) => ['name' => $s['name'], 'owner' => (bool)$s['is_owner'], 'status' => $s['status']], esign_signers($e['id']))];
    }
    return $out;
}

/** Vue complète pour la gestion (preuves comprises). */
function esign_admin_get(string $id): array {
    $e = esign_envelope($id);
    $s = db()->prepare("SELECT at, kind, to_addr, subject, ok, error FROM email_log WHERE request_id = ? ORDER BY at DESC LIMIT 100"); $s->execute([$id]);
    return ['envelope' => ['status' => esign_effective_status($e), 'is_test' => (bool)$e['is_test']] + $e,
        'files' => array_map(fn($f) => esign_file_public($f), esign_files($id)),
        'signers' => array_map(fn($sg) => esign_signer_view($sg, true) + ['url' => $sg['is_owner'] ? null : esign_url($sg['token'])], esign_signers($id)),
        'emails' => $s->fetchAll()];
}

function esign_file_public(array $f): array {
    return ['id' => $f['id'], 'idx' => (int)$f['idx'], 'title' => $f['title'], 'filename' => $f['filename'], 'size' => (int)$f['size'],
        'sha256' => $f['sha256'], 'pages' => (int)$f['pages'], 'fields' => $f['fields']];
}
function esign_signer_view(array $s, bool $evidence): array {
    $v = ['id' => $s['id'], 'key' => $s['skey'], 'idx' => (int)$s['idx'], 'name' => $s['name'], 'quality' => $s['quality'], 'owner' => (bool)$s['is_owner'],
        'status' => $s['status'], 'signed_at' => $s['signed_at']];
    if ($evidence) $v += ['email' => $s['email'], 'viewed_at' => $s['viewed_at'], 'signature' => $s['signature_png'], 'initials' => $s['initials_png'],
        'values' => json_decode((string)$s['field_values'], true) ?: (object)[], 'ip' => $s['signer_ip'], 'ua' => $s['signer_ua'],
        'otp_verified_at' => $s['otp_verified_at'], 'emailed_at' => $s['emailed_at'], 'reminders' => (int)$s['reminders']];
    return $v;
}

// ------------------------------------------------------------------ signature (commune au signataire et à CREANYX)

function esign_png(string $data, string $what): string {
    if (!preg_match('~^data:image/png;base64,[A-Za-z0-9+/]+={0,2}$~', $data) || strlen($data) > 600000) throw new RuntimeException("$what invalide.");
    $png = base64_decode(substr($data, 22), true);
    if ($png === false || !str_starts_with($png, "\x89PNG\r\n\x1a\n")) throw new RuntimeException("$what invalide.");
    return $data;
}

/** Vérifie et enregistre la signature d'un signataire sur tous les documents de l'envoi. Renvoie true si l'envoi est complet. */
function esign_record(array $e, array $sg, array $in): bool {
    if ($e['status'] !== 'envoye' || $e['expires_at'] < now()) throw new RuntimeException("Ce lien n'est plus valide.");
    if ($sg['status'] === 'signe') throw new RuntimeException('Vous avez déjà signé ces documents.');
    $files = esign_files($e['id']);
    $hashes = is_array($in['hashes'] ?? null) ? $in['hashes'] : [];
    foreach ($files as $f) if (!hash_equals($f['sha256'], (string)($hashes[$f['id']] ?? '')))
        throw new RuntimeException('Un document a changé depuis son affichage. Rechargez la page.');
    $mine = [];
    foreach ($files as $f) foreach ($f['fields'] as $z) if ($z['s'] === $sg['skey']) $mine[] = $z;
    $types = array_column($mine, 'type');
    $sig = esign_png((string)($in['signature'] ?? ''), 'Signature');
    $ini = in_array('paraphe', $types, true) ? esign_png((string)($in['initials'] ?? ''), 'Paraphe') : null;
    $given = is_array($in['values'] ?? null) ? $in['values'] : [];
    $values = [];
    foreach ($mine as $z) {
        if ($z['type'] === 'texte') {
            $v = mb_substr(trim(str_replace(["\r", "\n"], ' ', (string)($given[$z['id']] ?? ''))), 0, 300);
            if ($z['required'] && $v === '') throw new RuntimeException('Remplissez tous les champs de texte obligatoires.');
            $values[$z['id']] = $v;
        } elseif ($z['type'] === 'case') {
            $v = !empty($given[$z['id']]);
            if ($z['required'] && !$v) throw new RuntimeException('Cochez toutes les cases obligatoires.');
            $values[$z['id']] = $v;
        }
    }
    $db = db();
    $db->beginTransaction();
    $u = $db->prepare("UPDATE esign_signers SET status = 'signe', signed_at = ?, signature_png = ?, initials_png = ?, field_values = ?, signer_ip = ?, signer_ua = ?, proof_hash = NULL
        WHERE id = ? AND status = 'en_attente'");
    $u->execute([now(), $sig, $ini, json_encode((object)$values, JSON_UNESCAPED_UNICODE), PHP_SAPI === 'cli' ? '' : client_ip(),
        mb_substr((string)($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 400), $sg['id']]);
    if ($u->rowCount() !== 1) { $db->rollBack(); throw new RuntimeException('Vous avez déjà signé ces documents.'); }
    $left = $db->prepare("SELECT COUNT(*) FROM esign_signers WHERE envelope_id = ? AND status <> 'signe'"); $left->execute([$e['id']]);
    $complete = (int)$left->fetchColumn() === 0;
    if ($complete) $db->prepare("UPDATE esign_envelopes SET status = 'signe', completed_at = ?, updated_at = ? WHERE id = ? AND status = 'envoye'")->execute([now(), now(), $e['id']]);
    $db->commit();
    try { esign_after_signature(esign_envelope($e['id']), $sg, $complete); } catch (Throwable $ex) { error_log('[crx] esign mail: ' . $ex->getMessage()); }
    return $complete;
}

// ------------------------------------------------------------------ côté signataire (lien secret)

function esign_by_token(string $token): array {
    $s = db()->prepare('SELECT * FROM esign_signers WHERE token = ? AND is_owner = 0'); $s->execute([$token]);
    $sg = $s->fetch();
    if (!$sg) return [null, null];
    return [$sg, esign_envelope($sg['envelope_id'])];
}

function esign_mask_email(string $email): string {
    [$u, $d] = array_pad(explode('@', $email, 2), 2, '');
    return mb_substr($u, 0, 1) . str_repeat('•', max(2, min(6, mb_strlen($u) - 1))) . '@' . $d;
}

/** Ce que voit un signataire. Les preuves des autres ne sont visibles qu'une fois tout signé. */
function esign_public_view(array $e, array $sg): array {
    $status = esign_effective_status($e);
    $complete = $e['status'] === 'signe';
    $st = settings_data();
    return [
        'title' => $e['title'], 'message' => $e['message'], 'status' => $status, 'is_test' => (bool)$e['is_test'],
        'sent_at' => $e['sent_at'], 'completed_at' => $e['completed_at'], 'envelope' => $e['id'],
        'company' => trim(($st['forme'] ?? 'SASU') . ' ' . ($st['raisonSociale'] ?? 'CREANYX')),
        'files' => in_array($status, ['envoye', 'signe'], true) ? array_map('esign_file_public', esign_files($e['id'])) : [],
        'signers' => array_map(fn($x) => esign_signer_view($x, $complete || $x['id'] === $sg['id']), esign_signers($e['id'])),
        'me' => $sg['skey'], 'emailMasked' => esign_mask_email($sg['email']),
    ];
}

function esign_public(string $action, string $token, array $in): array|bool|null {
    $db = db();
    [$sg, $e] = esign_by_token($token);
    if ($action === 'esig_get') {
        if (!$sg) return null;
        if ($e['status'] === 'envoye' && !$sg['viewed_at']) {
            $db->prepare('UPDATE esign_signers SET viewed_at = ? WHERE id = ?')->execute([now(), $sg['id']]);
            [$sg, $e] = esign_by_token($token);
        }
        return esign_public_view($e, $sg);
    }
    if (!$sg || $e['status'] !== 'envoye' || $e['expires_at'] < now()) throw new RuntimeException("Ce lien n'est plus valide.");
    if ($sg['status'] === 'signe') throw new RuntimeException('Vous avez déjà signé ces documents.');
    if ($action === 'esig_code') {
        $t = time();
        if ($sg['otp_last_sent_at'] && $t - (int)$sg['otp_last_sent_at'] < 45) throw new RuntimeException('Un code vient d\'être envoyé : patientez une minute avant d\'en demander un autre.');
        if ((int)$sg['otp_sends'] >= 10) throw new RuntimeException('Trop de codes demandés pour ce lien. Contactez CREANYX.');
        $code = str_pad((string)random_int(0, 999999), 6, '0', STR_PAD_LEFT);
        $db->prepare('UPDATE esign_signers SET otp_hash = ?, otp_expires_at = ?, otp_tries = 0, otp_sends = otp_sends + 1, otp_last_sent_at = ? WHERE id = ?')
            ->execute([esign_otp_hash($sg['id'], $code), $t + ESIGN_OTP_TTL, $t, $sg['id']]);
        $res = esign_send_code($e, $sg, $code);
        if (!$res['ok']) throw new RuntimeException("L'envoi du code a échoué. Réessayez dans quelques minutes ou contactez CREANYX.");
        return ['sentTo' => esign_mask_email($sg['email'])];
    }
    if ($action === 'esig_verify') {
        $code = preg_replace('/\D/', '', (string)($in['code'] ?? ''));
        if (!$sg['otp_hash'] || (int)$sg['otp_expires_at'] < time()) throw new RuntimeException('Ce code a expiré : demandez-en un nouveau.');
        if ((int)$sg['otp_tries'] >= 5) throw new RuntimeException('Trop d\'essais : demandez un nouveau code.');
        if (!hash_equals($sg['otp_hash'], esign_otp_hash($sg['id'], $code))) {
            $db->prepare('UPDATE esign_signers SET otp_tries = otp_tries + 1 WHERE id = ?')->execute([$sg['id']]);
            throw new RuntimeException('Code incorrect.');
        }
        $proof = esign_token();
        $db->prepare('UPDATE esign_signers SET otp_hash = NULL, otp_verified_at = ?, proof_hash = ?, proof_at = ? WHERE id = ?')
            ->execute([now(), hash('sha256', $proof), time(), $sg['id']]);
        return ['proof' => $proof];
    }
    if ($action === 'esig_submit') {
        $proof = (string)($in['proof'] ?? '');
        if (!$sg['proof_hash'] || !hash_equals($sg['proof_hash'], hash('sha256', $proof)) || time() - (int)$sg['proof_at'] > ESIGN_PROOF_TTL)
            throw new RuntimeException('Vérification par code nécessaire : demandez un nouveau code.');
        esign_record($e, $sg, $in);
        [$sg, $e] = esign_by_token($token);
        return esign_public_view($e, $sg);
    }
    throw new ApiError('Action inconnue.', 404);
}

function esign_otp_hash(string $signerId, string $code): string {
    return hash_hmac('sha256', "$signerId|$code", meta_secret('esign_otp_key'));
}

// ------------------------------------------------------------------ e-mails

function esign_sign_off(array $s): string {
    return "Bien cordialement,\n" . ($s['president'] ?? 'Louis CALMEAU') . "\n" . ($s['raisonSociale'] ?? 'CREANYX');
}
function esign_doc_list(array $files): string {
    return implode("\n", array_map(fn($f) => '• ' . $f['title'], $files));
}
function esign_test_prefix(array $e): string { return $e['is_test'] ? '[TEST] ' : ''; }

function esign_invite(array $e, array $files, array $sg, string $kind = 'envoi', array $bcc = []): array {
    $s = settings_data();
    $n = count($files);
    $name = trim($sg['name']);
    $intro = $kind === 'relance'
        ? ($sg['viewed_at'] ? "Vous avez consulté " . ($n > 1 ? "les $n documents" : 'le document') . " ci-dessous, mais il" . ($n > 1 ? 's ne sont' : " n'est") . " pas encore signé" . ($n > 1 ? 's' : '') . "."
            : "Je me permets de vous relancer : " . ($n > 1 ? "$n documents vous attendent" : 'un document vous attend') . " pour signature.")
        : ($s['raisonSociale'] ?? 'CREANYX') . ' vous invite à signer ' . ($n > 1 ? "les $n documents suivants :" : 'le document suivant :');
    $text = "Bonjour" . ($name !== '' ? " $name" : '') . ",\n\n$intro\n\n" . esign_doc_list($files)
        . (trim($e['message']) !== '' && $kind !== 'relance' ? "\n\n" . trim($e['message']) : '')
        . "\n\nVous les lirez et signerez en ligne en quelques minutes. Pour confirmer votre identité, un code à 6 chiffres vous sera envoyé à cette adresse au moment de signer."
        . "\n\n{lien}\n\n" . esign_sign_off($s);
    $url = esign_url($sg['token']);
    $text = str_replace('{lien}', $url, $text);
    $subject = esign_test_prefix($e) . ($kind === 'relance' ? 'Rappel – ' : '') . ($n > 1 ? 'Documents à signer – ' : 'Document à signer – ') . $e['title'];
    $res = send_mail([$sg['email']], $subject, $text, email_html(trim(str_replace($url, '', $text)), $url, $n > 1 ? 'Lire et signer les documents' : 'Lire et signer le document', $s), [
        'replyTo' => smtp_config()['from'] ?: ($s['email'] ?? ''),
        'log' => ['request_id' => $e['id'], 'signer_id' => $sg['id'], 'kind' => $kind],
        'bcc' => $bcc,
    ]);
    if ($res['ok']) {
        if ($kind === 'relance') db()->prepare('UPDATE esign_signers SET reminders = reminders + 1, last_reminder_at = ? WHERE id = ?')->execute([now(), $sg['id']]);
        else db()->prepare('UPDATE esign_signers SET emailed_at = COALESCE(emailed_at, ?) WHERE id = ?')->execute([now(), $sg['id']]);
    }
    return $res;
}

function esign_send_code(array $e, array $sg, string $code): array {
    $s = settings_data();
    $text = "Bonjour" . (trim($sg['name']) !== '' ? ' ' . trim($sg['name']) : '') . ",\n\nVoici votre code pour signer « {$e['title']} » :\n\n$code\n\n"
        . "Il est valable 10 minutes. Si vous n'avez pas demandé ce code, ignorez cet e-mail.\n\n" . esign_sign_off($s);
    return send_mail([$sg['email']], esign_test_prefix($e) . "Votre code de signature : $code", $text, email_html($text, null, '', $s),
        ['log' => ['request_id' => $e['id'], 'signer_id' => $sg['id'], 'kind' => 'code']]);
}

function esign_after_signature(array $e, array $sg, bool $complete): void {
    $signers = esign_signers($e['id']);
    $done = count(array_filter($signers, fn($x) => $x['status'] === 'signe'));
    $total = count($signers);
    if (!$sg['is_owner']) send_notification(esign_test_prefix($e) . ($complete ? 'Signé' : "Signature $done/$total") . " – {$e['title']}",
        $complete ? "« {$e['title']} » est signé par tous les signataires ($total).\n\nLes PDF signés sont disponibles dans l'outil, rubrique Signatures."
            : "{$sg['name']} vient de signer « {$e['title']} » ($done signature" . ($done > 1 ? 's' : '') . " sur $total).",
        ['request_id' => $e['id']]);
    elseif ($complete) send_notification(esign_test_prefix($e) . "Signé – {$e['title']}", "« {$e['title']} » est signé par tous les signataires ($total).", ['request_id' => $e['id']]);
    if (!$complete || !public_base()) return;
    $s = settings_data();
    $files = esign_files($e['id']);
    foreach ($signers as $x) {
        if ($x['is_owner'] || !filter_var($x['email'], FILTER_VALIDATE_EMAIL)) continue;
        $url = esign_url($x['token']);
        $text = 'Bonjour' . (trim($x['name']) !== '' ? ' ' . trim($x['name']) : '') . ",\n\nMerci ! Tous les signataires ont signé :\n\n" . esign_doc_list($files)
            . "\n\nVos exemplaires signés, avec leur certificat de signature, sont disponibles à tout moment depuis ce lien :\n\n$url\n\n" . esign_sign_off($s);
        send_mail([$x['email']], esign_test_prefix($e) . "Signé – vos exemplaires – {$e['title']}", $text,
            email_html(trim(str_replace($url, '', $text)), $url, 'Télécharger mes exemplaires signés', $s),
            ['replyTo' => smtp_config()['from'], 'log' => ['request_id' => $e['id'], 'signer_id' => $x['id'], 'kind' => 'confirmation']]);
    }
}

/** Relances automatiques (mêmes réglages que les contrats). */
function esign_reminders(array $cfg): array {
    $done = ['sent' => 0, 'failed' => 0];
    $rows = db()->query("SELECT s.* FROM esign_signers s JOIN esign_envelopes e ON e.id = s.envelope_id
        WHERE e.status = 'envoye' AND s.status = 'en_attente' AND s.is_owner = 0 AND s.emailed_at IS NOT NULL AND s.reminders < " . (int)$cfg['max'])->fetchAll();
    foreach ($rows as $sg) {
        $e = esign_envelope($sg['envelope_id']);
        if ($e['expires_at'] < now() || !filter_var($sg['email'], FILTER_VALIDATE_EMAIL)) continue;
        $since = strtotime($sg['last_reminder_at'] ?: $sg['emailed_at']);
        $wait = ($sg['reminders'] ? $cfg['intervalle'] : $cfg['delai']) * 86400;
        if (time() - $since < $wait - 1800) continue;
        $res = esign_invite($e, esign_files($e['id']), $sg, 'relance');
        $done[$res['ok'] ? 'sent' : 'failed']++;
    }
    return $done;
}

/** Nombre d'envois en attente (vue d'ensemble). */
function esign_pending_count(): int {
    return (int)db()->query("SELECT COUNT(*) FROM esign_envelopes WHERE status = 'envoye' AND is_test = 0")->fetchColumn();
}
