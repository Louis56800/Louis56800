<?php
// API de l'outil de contrats CREANYX.
// Accès gestion : mot de passe + clé d'accès (Face ID / Touch ID / Windows Hello), ou code de secours.
// Accès client : uniquement via le jeton secret du lien de signature.

declare(strict_types=1);
ini_set('display_errors', '0');
ini_set('serialize_precision', '-1');
require __DIR__ . '/lib/db.php';
require __DIR__ . '/lib/webauthn.php';
require __DIR__ . '/lib/archive.php';

const IDLE_TIMEOUT = 4 * 3600;      // déconnexion après 4 h d'inactivité
const ABSOLUTE_TIMEOUT = 24 * 3600; // et au plus tard après 24 h
const JSON_FLAGS = JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRESERVE_ZERO_FRACTION;

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
header('X-Robots-Tag: noindex, nofollow');

final class ApiError extends Exception {
    public function __construct(string $m, public int $http = 400) { parent::__construct($m); }
}

function now(): string { return gmdate('Y-m-d\TH:i:s\Z'); }
function uuid4(): string {
    $b = random_bytes(16); $b[6] = chr(ord($b[6]) & 0x0f | 0x40); $b[8] = chr(ord($b[8]) & 0x3f | 0x80);
    return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($b), 4));
}
function client_ip(): string {
    $ip = $_SERVER['REMOTE_ADDR'] ?? '';
    $fwd = trim(explode(',', $_SERVER['HTTP_X_FORWARDED_FOR'] ?? '')[0]);
    return $fwd !== '' && $fwd !== $ip ? "$ip (transmis : $fwd)" : $ip;
}
function is_https(): bool {
    return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https'
        || (int)($_SERVER['SERVER_PORT'] ?? 0) === 443;
}
function out($data, int $code = 200): never {
    http_response_code($code);
    echo json_encode(['ok' => $code < 400, 'data' => $data], JSON_FLAGS);
    exit;
}
/** Réponse avec des champs JSON bruts (empreinte du contrat préservée à l'octet près). */
function out_raw(array $data, array $raw): never {
    $json = json_encode(['ok' => true, 'data' => $data], JSON_FLAGS);
    $parts = [];
    foreach ($raw as $k => $v) $parts[] = json_encode($k) . ':' . ($v ?? 'null');
    if ($parts) $json = substr($json, 0, -2) . ($data ? ',' : '') . implode(',', $parts) . '}}';
    echo $json; exit;
}

// ------------------------------------------------------------------ session

function start_session(): void {
    $path = rtrim(dirname($_SERVER['SCRIPT_NAME'] ?? '/'), '/') . '/';
    session_name('crx_sess');
    session_set_cookie_params(['lifetime' => 0, 'path' => $path, 'secure' => is_https(), 'httponly' => true, 'samesite' => 'Strict']);
    session_start();
    $t = time();
    if (!empty($_SESSION['auth'])) {
        if ($t - ($_SESSION['last'] ?? 0) > IDLE_TIMEOUT || $t - ($_SESSION['since'] ?? 0) > ABSOLUTE_TIMEOUT) {
            $_SESSION = [];
        } else {
            $_SESSION['last'] = $t;
        }
    }
}
function is_installed(): bool { return meta_get('password_hash') !== null; }
function can_enroll(): bool {
    return !empty($_SESSION['auth']) || (!empty($_SESSION['enroll']) && time() - ($_SESSION['since'] ?? 0) < 1800);
}
function require_auth(): void { if (empty($_SESSION['auth'])) throw new ApiError('Session expirée : reconnectez-vous.', 401); }
function grant_session(): void {
    session_regenerate_id(true);
    $_SESSION = ['auth' => true, 'since' => time(), 'last' => time()];
}

function rp(): array {
    return ['id' => meta_get('rp_id'), 'origins' => json_decode(meta_get('origins') ?? '[]', true)];
}

function throttle(): void {
    $db = db();
    $db->prepare('DELETE FROM login_attempts WHERE at < ?')->execute([time() - 86400]);
    $s = $db->prepare('SELECT COUNT(*) FROM login_attempts WHERE ok = 0 AND ip = ? AND at > ?');
    $s->execute([$_SERVER['REMOTE_ADDR'] ?? '', time() - 900]);
    if ($s->fetchColumn() >= 5) throw new ApiError('Trop de tentatives. Réessayez dans 15 minutes.', 429);
    $s = $db->prepare('SELECT COUNT(*) FROM login_attempts WHERE ok = 0 AND at > ?');
    $s->execute([time() - 3600]);
    if ($s->fetchColumn() >= 30) throw new ApiError('Connexion temporairement bloquée (trop de tentatives). Réessayez dans une heure.', 429);
}
function log_attempt(bool $ok): void {
    db()->prepare('INSERT INTO login_attempts(ip, at, ok) VALUES(?, ?, ?)')->execute([$_SERVER['REMOTE_ADDR'] ?? '', time(), $ok ? 1 : 0]);
}

function new_recovery_codes(): array {
    $db = db(); $db->exec('DELETE FROM recovery_codes');
    $codes = [];
    $alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    for ($i = 0; $i < 8; $i++) {
        $c = ''; for ($j = 0; $j < 10; $j++) $c .= $alphabet[random_int(0, strlen($alphabet) - 1)];
        $c = substr($c, 0, 5) . '-' . substr($c, 5);
        $codes[] = $c;
        $db->prepare('INSERT INTO recovery_codes(code_hash) VALUES(?)')->execute([password_hash($c, PASSWORD_DEFAULT)]);
    }
    return $codes;
}

function passkey_list(): array {
    return db()->query('SELECT id, name, created_at, last_used_at FROM passkeys ORDER BY created_at')->fetchAll();
}

function registration_options(): array {
    $rp = rp();
    $_SESSION['reg_challenge'] = random_bytes(32); $_SESSION['reg_at'] = time();
    return [
        'challenge' => b64u_enc($_SESSION['reg_challenge']),
        'rp' => ['id' => $rp['id'], 'name' => 'CREANYX Contrats'],
        'user' => ['id' => meta_get('user_handle'), 'name' => 'CREANYX', 'displayName' => 'CREANYX – gestion des contrats'],
        'exclude' => array_column(passkey_list(), 'id'),
    ];
}

// ------------------------------------------------------------------ requête

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') out('Méthode non autorisée', 405);
$raw = file_get_contents('php://input', false, null, 0, 4_000_000);
$in = json_decode($raw ?: '{}', true);
if (!is_array($in)) out('Requête invalide', 400);
$action = (string)($_GET['a'] ?? '');

try {
    // ================================================ PUBLIC : signature client
    if (str_starts_with($action, 'sign_')) {
        $token = (string)($in['token'] ?? '');
        if (strlen($token) < 24 || strlen($token) > 100) throw new ApiError('Lien invalide.', 404);
        $db = db();
        $get = function () use ($db, $token) {
            $s = $db->prepare('SELECT * FROM sign_requests WHERE token = ?'); $s->execute([$token]);
            return $s->fetch() ?: null;
        };
        $r = $get();
        if ($action === 'sign_get') {
            if (!$r) out(null);
            if ($r['status'] === 'en_attente' && !$r['viewed_at']) {
                $db->prepare('UPDATE sign_requests SET viewed_at = ? WHERE id = ?')->execute([now(), $r['id']]); $r = $get();
            }
            $pub = $r; unset($pub['token'], $pub['snapshot']);
            if ($pub['status'] === 'en_attente' && $pub['expires_at'] < now()) $pub['status'] = 'expire';
            out_raw($pub, ['snapshot' => $r['snapshot']]);
        }
        if (!$r || $r['status'] !== 'en_attente' || $r['expires_at'] < now()) throw new ApiError("Ce lien n'est plus valide.");
        if ($action === 'sign_submit') {
            if (!hash_equals($r['doc_hash'], (string)($in['docHash'] ?? ''))) throw new ApiError('Le document a été modifié depuis son affichage. Veuillez recharger la page.');
            $name = trim((string)($in['name'] ?? ''));
            $sig = (string)($in['signature'] ?? '');
            if (mb_strlen($name) < 2) throw new ApiError('Nom du signataire manquant.');
            if (!str_starts_with($sig, 'data:image/png;base64,') || strlen($sig) > 600000) throw new ApiError('Signature invalide.');
            $db->beginTransaction();
            $db->prepare("UPDATE sign_requests SET status='signe', signer_name=?, signer_quality=?, signer_email=?, signature_png=?, signed_at=?, signer_ip=?, signer_ua=? WHERE id=? AND status='en_attente'")
                ->execute([mb_substr($name, 0, 200), mb_substr(trim((string)($in['quality'] ?? '')), 0, 200), mb_substr(trim((string)($in['email'] ?? '')), 0, 200),
                    $sig, now(), client_ip(), mb_substr((string)($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 400), $r['id']]);
            $db->prepare("UPDATE contracts SET status='signe', updated_at=? WHERE id=?")->execute([now(), $r['contract_id']]);
            $db->commit();
            notify_signature($r, $name);
            $r = $get(); $pub = $r; unset($pub['token'], $pub['snapshot']);
            out_raw($pub, ['snapshot' => $r['snapshot']]);
        }
        if ($action === 'sign_changes') {
            $msg = trim((string)($in['message'] ?? ''));
            if (mb_strlen($msg) < 3) throw new ApiError('Message vide.');
            $s = $db->prepare('SELECT COUNT(*) FROM change_requests WHERE request_id = ?'); $s->execute([$r['id']]);
            if ($s->fetchColumn() >= 20) throw new ApiError('Trop de demandes pour ce lien.');
            $db->prepare('INSERT INTO change_requests(id, contract_id, request_id, author, message, created_at) VALUES(?,?,?,?,?,?)')
                ->execute([uuid4(), $r['contract_id'], $r['id'], mb_substr(trim((string)($in['author'] ?? '')), 0, 200), mb_substr($msg, 0, 4000), now()]);
            $db->prepare("UPDATE contracts SET status='modification_demandee', updated_at=? WHERE id=?")->execute([now(), $r['contract_id']]);
            notify_change($r, $msg);
            out(true);
        }
        throw new ApiError('Action inconnue.', 404);
    }

    // ================================================ GESTION : authentification
    if (($_SERVER['HTTP_X_CRX'] ?? '') !== '1') throw new ApiError('Requête refusée.', 403);
    start_session();

    switch ($action) {
        case 'auth_status':
            out(['installed' => is_installed(), 'authenticated' => !empty($_SESSION['auth']),
                'passwordOk' => !empty($_SESSION['pwd_ok']), 'enroll' => !empty($_SESSION['enroll']) && can_enroll(), 'passkeys' => is_installed() ? count(passkey_list()) : 0]);

        case 'setup':
            if (is_installed()) throw new ApiError('Déjà installé.', 403);
            throttle();
            $hash = @include __DIR__ . '/lib/setup-code.php';
            if (!is_string($hash) || !password_verify((string)($in['setupCode'] ?? ''), $hash)) { log_attempt(false); throw new ApiError("Code d'installation incorrect.", 403); }
            $pw = (string)($in['password'] ?? '');
            if (mb_strlen($pw) < 12) throw new ApiError('Le mot de passe doit contenir au moins 12 caractères.');
            $host = strtolower(preg_replace('/:\d+$/', '', $_SERVER['HTTP_HOST'] ?? ''));
            $port = parse_url('http://' . ($_SERVER['HTTP_HOST'] ?? ''), PHP_URL_PORT);
            $rpId = preg_replace('/^www\./', '', $host);
            $scheme = is_https() ? 'https' : 'http';
            $suffix = $port ? ":$port" : '';
            $origins = array_values(array_unique(["$scheme://$host$suffix", "$scheme://$rpId$suffix", "$scheme://www.$rpId$suffix"]));
            if ($scheme !== 'https' && $rpId !== 'localhost') throw new ApiError("L'installation doit se faire en HTTPS.");
            meta_set('password_hash', password_hash($pw, PASSWORD_DEFAULT));
            meta_set('rp_id', $rpId); meta_set('origins', json_encode($origins));
            meta_set('user_handle', b64u_enc(random_bytes(16)));
            meta_set('installed_at', now());
            log_attempt(true);
            // Étape suivante : enregistrement de la première clé d'accès (session limitée à cet usage).
            session_regenerate_id(true);
            $_SESSION = ['enroll' => true, 'since' => time()];
            out(['recoveryCodes' => new_recovery_codes()]);

        case 'login_password':
            if (!is_installed()) throw new ApiError('Non installé.', 409);
            throttle();
            if (!password_verify((string)($in['password'] ?? ''), meta_get('password_hash'))) { log_attempt(false); throw new ApiError('Mot de passe incorrect.', 401); }
            session_regenerate_id(true);
            $n = count(passkey_list());
            // Aucun appareil enregistré (installation interrompue) : enregistrement obligatoire avant tout accès.
            $_SESSION = $n ? ['pwd_ok' => true, 'pwd_at' => time()] : ['enroll' => true, 'since' => time()];
            log_attempt(true);
            out(['passkeys' => $n]);

        case 'login_options':
            if (empty($_SESSION['pwd_ok']) || time() - $_SESSION['pwd_at'] > 600) throw new ApiError('Saisissez d\'abord le mot de passe.', 401);
            $_SESSION['auth_challenge'] = random_bytes(32); $_SESSION['auth_at'] = time();
            out(['challenge' => b64u_enc($_SESSION['auth_challenge']), 'rpId' => rp()['id'], 'allow' => array_column(passkey_list(), 'id')]);

        case 'login_verify':
            if (empty($_SESSION['pwd_ok']) || empty($_SESSION['auth_challenge']) || time() - $_SESSION['auth_at'] > 300) throw new ApiError('Délai dépassé, recommencez.', 401);
            throttle();
            $challenge = $_SESSION['auth_challenge']; unset($_SESSION['auth_challenge']);
            $cred = $in['credential'] ?? [];
            $s = db()->prepare('SELECT * FROM passkeys WHERE id = ?'); $s->execute([(string)($cred['id'] ?? '')]);
            $pk = $s->fetch();
            if (!$pk) { log_attempt(false); throw new ApiError('Appareil non reconnu.', 401); }
            $rp = rp();
            try { $count = webauthn_login($cred['response'] ?? [], $challenge, $rp['id'], $rp['origins'], $pk['public_key'], (int)$pk['sign_count']); } catch (RuntimeException $e) { log_attempt(false); throw new ApiError($e->getMessage(), 401); }
            db()->prepare('UPDATE passkeys SET sign_count = ?, last_used_at = ? WHERE id = ?')->execute([$count, now(), $pk['id']]);
            log_attempt(true); grant_session();
            out(true);

        case 'login_recovery':
            if (empty($_SESSION['pwd_ok']) || time() - $_SESSION['pwd_at'] > 600) throw new ApiError('Saisissez d\'abord le mot de passe.', 401);
            throttle();
            $code = strtoupper(trim((string)($in['code'] ?? '')));
            foreach (db()->query('SELECT * FROM recovery_codes WHERE used_at IS NULL')->fetchAll() as $rc) {
                if (password_verify($code, $rc['code_hash'])) {
                    db()->prepare('UPDATE recovery_codes SET used_at = ? WHERE id = ?')->execute([now(), $rc['id']]);
                    log_attempt(true); grant_session();
                    $left = (int)db()->query('SELECT COUNT(*) FROM recovery_codes WHERE used_at IS NULL')->fetchColumn();
                    out(['remaining' => $left]);
                }
            }
            log_attempt(false);
            throw new ApiError('Code de secours incorrect ou déjà utilisé.', 401);

        case 'passkey_options':
            if (!can_enroll()) throw new ApiError('Non autorisé.', 401);
            out(registration_options());

        case 'passkey_register':
            if (!can_enroll()) throw new ApiError('Non autorisé.', 401);
            if (empty($_SESSION['reg_challenge']) || time() - $_SESSION['reg_at'] > 300) throw new ApiError('Délai dépassé, recommencez.');
            $challenge = $_SESSION['reg_challenge']; unset($_SESSION['reg_challenge']);
            $rp = rp();
            try { [$id, $pem, $count] = webauthn_register($in['credential']['response'] ?? [], $challenge, $rp['id'], $rp['origins']); } catch (RuntimeException $e) { throw new ApiError($e->getMessage()); }
            $name = mb_substr(trim((string)($in['name'] ?? '')) ?: 'Appareil', 0, 60);
            db()->prepare('INSERT INTO passkeys(id, name, public_key, sign_count, created_at) VALUES(?,?,?,?,?)')->execute([$id, $name, $pem, $count, now()]);
            if (!empty($_SESSION['enroll'])) grant_session();
            out(passkey_list());

        case 'logout':
            $_SESSION = []; session_destroy(); out(true);
    }

    // ================================================ GESTION : données (connecté)
    require_auth();
    $db = db();
    $decode = fn($row, array $jsonCols) => array_merge($row, array_combine($jsonCols, array_map(fn($c) => json_decode($row[$c] ?? 'null'), $jsonCols)));
    $decodeContract = fn($r) => array_merge($decode($r, ['data']), ['is_test' => (bool)$r['is_test']]);
    $contract = function (string $id) use ($db, $decodeContract) {
        $s = $db->prepare('SELECT * FROM contracts WHERE id = ?'); $s->execute([$id]);
        $r = $s->fetch(); return $r ? $decodeContract($r) : null;
    };
    $jsonText = function ($v): string {
        $t = json_encode($v, JSON_FLAGS);
        if ($t === false || strlen($t) > 3_000_000) throw new ApiError('Données invalides ou trop volumineuses.');
        return $t;
    };

    switch ($action) {
        case 'settings_get':
            $v = $db->query('SELECT data FROM settings WHERE id = 1')->fetchColumn();
            out($v ? json_decode($v) : new stdClass());
        case 'settings_save':
            $db->prepare('INSERT INTO settings(id, data, updated_at) VALUES(1, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at')
                ->execute([$jsonText($in['data'] ?? new stdClass()), now()]);
            out(true);

        case 'contracts_list':
            out(array_map($decodeContract, $db->query('SELECT * FROM contracts ORDER BY updated_at DESC')->fetchAll()));
        case 'contract_get':
            out($contract((string)($in['id'] ?? '')));
        case 'contract_save':
            $c = $in['contract'] ?? [];
            $id = (string)($c['id'] ?? '');
            $status = in_array($c['status'] ?? '', ['brouillon', 'envoye', 'a_renvoyer', 'modification_demandee', 'signe'], true) ? $c['status'] : 'brouillon';
            $isTest = !empty($c['is_test']) ? 1 : 0;
            if ($id && $contract($id)) {
                $db->prepare('UPDATE contracts SET ref = ?, status = ?, version = ?, data = ?, is_test = ?, updated_at = ? WHERE id = ?')
                    ->execute([(string)($c['ref'] ?? ''), $status, (int)($c['version'] ?? 1), $jsonText($c['data'] ?? []), $isTest, now(), $id]);
            } else {
                $id = uuid4();
                $db->prepare('INSERT INTO contracts(id, ref, status, version, data, is_test, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?)')
                    ->execute([$id, (string)($c['ref'] ?? ''), $status, (int)($c['version'] ?? 1), $jsonText($c['data'] ?? []), $isTest, now(), now()]);
            }
            out($contract($id));
        case 'contract_delete':
            $db->prepare('DELETE FROM contracts WHERE id = ?')->execute([(string)($in['id'] ?? '')]);
            out(true);

        case 'requests_list':
            $s = $db->prepare('SELECT * FROM sign_requests WHERE contract_id = ? ORDER BY created_at DESC'); $s->execute([(string)($in['contractId'] ?? '')]);
            out(array_map(fn($r) => $decode($r, ['snapshot']), $s->fetchAll()));
        case 'request_create':
            $cid = (string)($in['contractId'] ?? '');
            if (!$contract($cid)) throw new ApiError('Contrat introuvable.', 404);
            $snap = $jsonText($in['snapshot'] ?? null);
            $hash = (string)($in['docHash'] ?? '');
            if (!preg_match('/^[0-9a-f]{64}$/', $hash)) throw new ApiError('Empreinte invalide.');
            $db->beginTransaction();
            $db->prepare("UPDATE sign_requests SET status = 'revoque' WHERE contract_id = ? AND status = 'en_attente'")->execute([$cid]);
            $id = uuid4();
            $db->prepare('INSERT INTO sign_requests(id, contract_id, token, version, snapshot, doc_hash, created_at, expires_at) VALUES(?,?,?,?,?,?,?,?)')
                ->execute([$id, $cid, b64u_enc(random_bytes(24)), (int)($in['version'] ?? 1), $snap, $hash, now(), gmdate('Y-m-d\TH:i:s\Z', time() + 60 * 86400)]);
            $db->commit();
            $s = $db->prepare('SELECT * FROM sign_requests WHERE id = ?'); $s->execute([$id]);
            out($decode($s->fetch(), ['snapshot']));
        case 'request_revoke':
            $db->prepare("UPDATE sign_requests SET status = 'revoque' WHERE id = ? AND status = 'en_attente'")->execute([(string)($in['id'] ?? '')]);
            out(true);

        case 'changes_list':
            $s = $db->prepare('SELECT * FROM change_requests WHERE contract_id = ? ORDER BY created_at DESC'); $s->execute([(string)($in['contractId'] ?? '')]);
            out(array_map(fn($r) => array_merge($r, ['handled' => (bool)$r['handled']]), $s->fetchAll()));
        case 'change_handled':
            $db->prepare('UPDATE change_requests SET handled = 1 WHERE id = ?')->execute([(string)($in['id'] ?? '')]);
            out(true);

        case 'export':
            out([
                'exportedAt' => now(),
                'contracts' => array_map($decodeContract, $db->query('SELECT * FROM contracts')->fetchAll()),
                'requests' => array_map(fn($r) => $decode($r, ['snapshot']), $db->query('SELECT * FROM sign_requests')->fetchAll()),
                'changes' => $db->query('SELECT * FROM change_requests')->fetchAll(),
                'settings' => json_decode($db->query('SELECT data FROM settings WHERE id = 1')->fetchColumn() ?: '{}'),
            ]);

        // --- vue d'ensemble
        case 'dashboard':
            $archived = 0; $archiveError = null;
            if (meta_get('last_archive_run') !== gmdate('Y-m-d')) {
                try { $archived = archive_run(); } catch (Throwable $e) { $archiveError = $e->getMessage(); error_log('[crx] archive: ' . $archiveError); }
            }
            out([
                'contracts' => array_map($decodeContract, $db->query('SELECT * FROM contracts')->fetchAll()),
                'requests' => $db->query('SELECT id, contract_id, version, status, created_at, expires_at, viewed_at, signed_at, signer_name FROM sign_requests')->fetchAll(),
                'changes' => array_map(fn($r) => array_merge($r, ['handled' => (bool)$r['handled']]), $db->query('SELECT * FROM change_requests')->fetchAll()),
                'archived' => $archived, 'archiveError' => $archiveError,
                'archives' => class_exists('ZipArchive') ? archive_list() : [],
            ]);

        // --- archives
        case 'archives_list':
            $pending = array_map(fn($c) => ['ref' => $c['ref'], 'date' => $c['_last']], archive_candidates());
            out(['archives' => archive_list(), 'pending' => $pending, 'zip' => class_exists('ZipArchive'), 'delayDays' => ARCHIVE_DELAY_DAYS]);
        case 'archive_run':
            out(['archived' => archive_run()]);
        case 'archive_index':
            $zip = archive_open((int)($in['year'] ?? 0));
            $idx = json_decode($zip->getFromName('index.json') ?: '[]', true); $zip->close();
            out($idx);
        case 'archive_item':
            $zip = archive_open((int)($in['year'] ?? 0));
            $file = basename((string)($in['file'] ?? ''));
            $raw = $zip->getFromName($file); $zip->close();
            if ($raw === false) throw new ApiError('Contrat introuvable dans l\'archive.', 404);
            out(json_decode($raw));
        case 'archive_download':
            $year = (int)($in['year'] ?? 0);
            $path = archive_path($year);
            if (!is_file($path)) throw new ApiError('Archive introuvable.', 404);
            header('Content-Type: application/zip');
            header("Content-Disposition: attachment; filename=\"contrats-$year.zip\"");
            header('Content-Length: ' . filesize($path));
            readfile($path); exit;

        // --- contrats de test
        case 'tests_purge':
            $n = $db->exec('DELETE FROM contracts WHERE is_test = 1');
            out(['deleted' => $n]);

        // --- sécurité du compte
        case 'security_get':
            out(['passkeys' => passkey_list(), 'recoveryLeft' => (int)$db->query('SELECT COUNT(*) FROM recovery_codes WHERE used_at IS NULL')->fetchColumn()]);
        case 'passkey_delete':
            if (count(passkey_list()) <= 1) throw new ApiError('Impossible de supprimer le dernier appareil : ajoutez-en un autre d\'abord.');
            $db->prepare('DELETE FROM passkeys WHERE id = ?')->execute([(string)($in['id'] ?? '')]);
            out(passkey_list());
        case 'recovery_regenerate':
            if (!password_verify((string)($in['password'] ?? ''), meta_get('password_hash'))) throw new ApiError('Mot de passe incorrect.', 403);
            out(new_recovery_codes());
        case 'password_change':
            if (!password_verify((string)($in['current'] ?? ''), meta_get('password_hash'))) throw new ApiError('Mot de passe actuel incorrect.', 403);
            if (mb_strlen((string)($in['next'] ?? '')) < 12) throw new ApiError('Le nouveau mot de passe doit contenir au moins 12 caractères.');
            meta_set('password_hash', password_hash((string)$in['next'], PASSWORD_DEFAULT));
            out(true);
    }
    throw new ApiError('Action inconnue.', 404);
} catch (ApiError $e) {
    out($e->getMessage(), $e->http);
} catch (PDOException $e) {
    if (db()->inTransaction()) db()->rollBack();
    $m = $e->getMessage();
    if (preg_match('/((?:Un|Une|Le) [^:]*ne peut pas.*)$/u', $m, $mm)) out($mm[1], 409);
    error_log('[crx] ' . $m);
    out('Erreur de base de données.', 500);
} catch (RuntimeException $e) {
    out($e->getMessage(), 400);
} catch (Throwable $e) {
    error_log('[crx] ' . $e->getMessage());
    out('Erreur serveur : ' . $e->getMessage(), 500);
}

// ------------------------------------------------------------------ notifications e-mail

function settings_data(): array {
    $v = db()->query('SELECT data FROM settings WHERE id = 1')->fetchColumn();
    return $v ? (json_decode($v, true) ?: []) : [];
}
function send_notification(string $subject, string $body): void {
    $s = settings_data();
    $to = trim((string)($s['emailNotification'] ?? ''));
    if (!filter_var($to, FILTER_VALIDATE_EMAIL)) return;
    $host = preg_replace('/^www\./', '', strtolower(preg_replace('/:\d+$/', '', $_SERVER['HTTP_HOST'] ?? 'localhost')));
    $headers = "From: CREANYX Contrats <no-reply@$host>\r\nContent-Type: text/plain; charset=UTF-8\r\n";
    @mail($to, '=?UTF-8?B?' . base64_encode($subject) . '?=', $body, $headers);
}
function test_prefix(array $snap): string { return !empty($snap['data']['test']) ? '[TEST] ' : ''; }
function notify_signature(array $r, string $name): void {
    $snap = json_decode($r['snapshot'], true);
    send_notification(test_prefix($snap) . "Contrat signé – {$snap['ref']} – " . ($snap['data']['org']['nom'] ?? ''),
        "Bonne nouvelle : le contrat {$snap['ref']} (version {$r['version']}) a été signé par $name le " . date('d/m/Y à H:i') . ".\n\nLe PDF signé est disponible dans l'outil de gestion.");
}
function notify_change(array $r, string $msg): void {
    $snap = json_decode($r['snapshot'], true);
    send_notification(test_prefix($snap) . "Demande de modification – {$snap['ref']} – " . ($snap['data']['org']['nom'] ?? ''),
        "Le client demande une modification du contrat {$snap['ref']} :\n\n$msg\n\nModifiez le contrat dans l'outil puis renvoyez-le pour signature.");
}
