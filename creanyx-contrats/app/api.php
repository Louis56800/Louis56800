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
require __DIR__ . '/lib/mailer.php';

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
        // Chaque signataire a son propre lien (jeton) ; la demande regroupe le document figé.
        $load = function () use ($db, $token): array {
            $s = $db->prepare('SELECT * FROM signers WHERE token = ?'); $s->execute([$token]);
            $sg = $s->fetch();
            if (!$sg) return [null, null];
            $s = $db->prepare('SELECT * FROM sign_requests WHERE id = ?'); $s->execute([$sg['request_id']]);
            return [$sg, $s->fetch() ?: null];
        };
        $public = function (array $sg, array $r) use ($db): never {
            $pub = array_intersect_key($r, array_flip(['id', 'kind', 'amend_no', 'version', 'status', 'doc_hash', 'created_at', 'expires_at', 'viewed_at', 'signed_at']));
            if ($pub['status'] === 'en_attente' && $pub['expires_at'] < now()) $pub['status'] = 'expire';
            $s = $db->prepare('SELECT * FROM signers WHERE request_id = ? ORDER BY idx'); $s->execute([$r['id']]);
            $complete = $r['status'] === 'signe';
            $pub['signers'] = array_map(function ($x) use ($complete, $sg) {
                // Les données de preuve des autres signataires ne sont visibles qu'une fois le document entièrement signé.
                $keep = ['idx', 'name', 'quality', 'party', 'organisme', 'status', 'signed_at'];
                if ($complete || $x['id'] === $sg['id']) array_push($keep, 'email', 'viewed_at', 'signature_png', 'signer_ip', 'signer_ua');
                return array_intersect_key($x, array_flip($keep));
            }, $s->fetchAll());
            $pub['me'] = (int)$sg['idx'];
            out_raw($pub, ['snapshot' => $r['snapshot']]);
        };
        [$sg, $r] = $load();
        if ($action === 'sign_get') {
            if (!$sg || !$r) out(null);
            if ($r['status'] === 'en_attente' && !$sg['viewed_at']) {
                $db->prepare('UPDATE signers SET viewed_at = ? WHERE id = ?')->execute([now(), $sg['id']]);
                if (!$r['viewed_at']) $db->prepare('UPDATE sign_requests SET viewed_at = ? WHERE id = ?')->execute([now(), $r['id']]);
                [$sg, $r] = $load();
            }
            $public($sg, $r);
        }
        if (!$sg || !$r || $r['status'] !== 'en_attente' || $r['expires_at'] < now()) throw new ApiError("Ce lien n'est plus valide.");
        if ($action === 'sign_submit') {
            if ($sg['status'] === 'signe') throw new ApiError('Vous avez déjà signé ce document.');
            if (!hash_equals($r['doc_hash'], (string)($in['docHash'] ?? ''))) throw new ApiError('Le document a été modifié depuis son affichage. Veuillez recharger la page.');
            $name = trim((string)($in['name'] ?? ''));
            $sig = (string)($in['signature'] ?? '');
            if (mb_strlen($name) < 2) throw new ApiError('Nom du signataire manquant.');
            if (!preg_match('~^data:image/png;base64,[A-Za-z0-9+/]+={0,2}$~', $sig) || strlen($sig) > 600000) throw new ApiError('Signature invalide.');
            $png = base64_decode(substr($sig, 22), true);
            if ($png === false || !str_starts_with($png, "\x89PNG\r\n\x1a\n")) throw new ApiError('Signature invalide.');
            $email = trim((string)($in['email'] ?? ''));
            if ($email !== '' && !filter_var($email, FILTER_VALIDATE_EMAIL)) throw new ApiError('Adresse e-mail invalide.');
            $db->beginTransaction();
            $db->prepare("UPDATE signers SET status='signe', name=?, quality=?, email=?, signature_png=?, signed_at=?, signer_ip=?, signer_ua=? WHERE id=? AND status='en_attente'")
                ->execute([mb_substr($name, 0, 200), mb_substr(trim((string)($in['quality'] ?? '')), 0, 200), mb_substr($email, 0, 200),
                    $sig, now(), client_ip(), mb_substr((string)($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 400), $sg['id']]);
            $s = $db->prepare('SELECT * FROM signers WHERE request_id = ? ORDER BY idx'); $s->execute([$r['id']]);
            $all = $s->fetchAll();
            $done = count(array_filter($all, fn($x) => $x['status'] === 'signe'));
            $complete = $done === count($all);
            if ($complete) {
                $first = $all[0];
                $db->prepare("UPDATE sign_requests SET status='signe', signer_name=?, signer_quality=?, signer_email=?, signed_at=?, signer_ip=?, signer_ua=?, signature_png=? WHERE id=? AND status='en_attente'")
                    ->execute([implode(', ', array_column($all, 'name')), $first['quality'], $first['email'], now(), $first['signer_ip'], $first['signer_ua'], $first['signature_png'], $r['id']]);
                $db->prepare("UPDATE contracts SET status='signe', updated_at=? WHERE id=?")->execute([now(), $r['contract_id']]);
            }
            $db->commit();
            [$sg, $r] = $load();
            notify_signature($r, $sg, $complete, $done, count($all));
            if ($complete) { try { send_signed_copies($r); } catch (Throwable $e) { error_log('[crx] copies: ' . $e->getMessage()); } }
            $public($sg, $r);
        }
        if ($action === 'sign_changes') {
            $msg = trim((string)($in['message'] ?? ''));
            if (mb_strlen($msg) < 3) throw new ApiError('Message vide.');
            $s = $db->prepare('SELECT COUNT(*) FROM change_requests WHERE request_id = ?'); $s->execute([$r['id']]);
            if ($s->fetchColumn() >= 20) throw new ApiError('Trop de demandes pour ce lien.');
            $db->prepare('INSERT INTO change_requests(id, contract_id, request_id, author, message, created_at) VALUES(?,?,?,?,?,?)')
                ->execute([uuid4(), $r['contract_id'], $r['id'], mb_substr(trim((string)($in['author'] ?? '')) ?: (string)$sg['name'], 0, 200), mb_substr($msg, 0, 4000), now()]);
            $db->prepare('UPDATE contracts SET status=?, updated_at=? WHERE id=?')->execute([$r['kind'] === 'avenant' ? 'avenant' : 'modification_demandee', now(), $r['contract_id']]);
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
            $ver = @include __DIR__ . '/lib/version.php';
            out(['version' => is_string($ver) ? $ver : 'dev', 'installed' => is_installed(), 'authenticated' => !empty($_SESSION['auth']),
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
    $signersOf = function (string $requestId, bool $full = true) use ($db): array {
        $cols = $full ? '*' : 'id, idx, name, quality, email, party, organisme, status, viewed_at, signed_at, emailed_at, reminders, last_reminder_at';
        $s = $db->prepare("SELECT $cols FROM signers WHERE request_id = ? ORDER BY idx"); $s->execute([$requestId]);
        return $s->fetchAll();
    };
    $withSigners = fn(array $r) => array_merge($decode($r, ['snapshot']), ['signers' => $signersOf($r['id'])]);
    $summary = function () use ($db, $decodeContract, $signersOf) {
        $reqs = $db->query('SELECT id, contract_id, kind, amend_no, version, status, created_at, expires_at, viewed_at, signed_at, signer_name FROM sign_requests')->fetchAll();
        foreach ($reqs as &$r) $r['signers'] = $signersOf($r['id'], false);
        return [
            'contracts' => array_map($decodeContract, $db->query('SELECT * FROM contracts')->fetchAll()),
            'requests' => $reqs,
            'changes' => array_map(fn($r) => array_merge($r, ['handled' => (bool)$r['handled']]), $db->query('SELECT * FROM change_requests')->fetchAll()),
        ];
    };
    $pendingSigner = function (string $id) use ($db): array {
        $s = $db->prepare("SELECT s.*, r.snapshot, r.contract_id, r.status AS rstatus, r.expires_at FROM signers s JOIN sign_requests r ON r.id = s.request_id WHERE s.id = ?");
        $s->execute([$id]); $sg = $s->fetch();
        if (!$sg) throw new ApiError('Signataire introuvable.', 404);
        if ($sg['rstatus'] !== 'en_attente' || $sg['expires_at'] < now()) throw new ApiError("Ce lien n'est plus actif.");
        if ($sg['status'] === 'signe') throw new ApiError('Ce signataire a déjà signé.');
        return $sg;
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
            $status = in_array($c['status'] ?? '', ['brouillon', 'envoye', 'a_renvoyer', 'modification_demandee', 'signe', 'avenant', 'avenant_envoye'], true) ? $c['status'] : 'brouillon';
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
            out(array_map($withSigners, $s->fetchAll()));
        case 'request_create':
            $cid = (string)($in['contractId'] ?? '');
            $c = $contract($cid);
            if (!$c) throw new ApiError('Contrat introuvable.', 404);
            $snapArr = $in['snapshot'] ?? null;
            if (!is_array($snapArr) || !is_array($snapArr['data'] ?? null)) throw new ApiError('Contenu invalide.');
            $snap = $jsonText($snapArr);
            $hash = (string)($in['docHash'] ?? '');
            if (!preg_match('/^[0-9a-f]{64}$/', $hash)) throw new ApiError('Empreinte invalide.');
            // Après la signature du contrat, tout nouvel envoi est un avenant numéroté.
            $s = $db->prepare("SELECT kind, COUNT(*) n FROM sign_requests WHERE contract_id = ? AND status = 'signe' GROUP BY kind"); $s->execute([$cid]);
            $counts = array_column($s->fetchAll(), 'n', 'kind');
            $kind = !empty($counts['contrat']) ? 'avenant' : 'contrat';
            $amendNo = $kind === 'avenant' ? (int)($counts['avenant'] ?? 0) + 1 : null;
            if (($snapArr['kind'] ?? 'contrat') !== $kind || ($kind === 'avenant' && (int)($snapArr['number'] ?? 0) !== $amendNo)) {
                throw new ApiError($kind === 'avenant' ? "Le contrat est déjà signé : rechargez la page pour rédiger l'avenant n°$amendNo." : 'Type de document incohérent : rechargez la page.', 409);
            }
            // Signataires : représentant de l'organisateur, puis signataires supplémentaires.
            $d = $snapArr['data'];
            $list = [['name' => $d['org']['representant'] ?? '', 'quality' => $d['org']['qualite'] ?? '', 'email' => $d['org']['email'] ?? '', 'party' => 'organisateur', 'organisme' => $d['org']['nom'] ?? '']];
            foreach (array_slice(is_array($d['signataires'] ?? null) ? $d['signataires'] : [], 0, 8) as $x) {
                $tiers = ($x['partie'] ?? '') === 'tiers';
                $list[] = ['name' => $x['nom'] ?? '', 'quality' => $x['qualite'] ?? '', 'email' => $x['email'] ?? '', 'party' => $tiers ? 'tiers' : 'organisateur',
                    'organisme' => $tiers ? ($x['organisme'] ?? '') : ($d['org']['nom'] ?? '')];
            }
            $db->beginTransaction();
            $db->prepare("UPDATE sign_requests SET status = 'revoque' WHERE contract_id = ? AND status = 'en_attente'")->execute([$cid]);
            $id = uuid4();
            $db->prepare('INSERT INTO sign_requests(id, contract_id, token, version, snapshot, doc_hash, created_at, expires_at, kind, amend_no) VALUES(?,?,?,?,?,?,?,?,?,?)')
                ->execute([$id, $cid, 'req_' . b64u_enc(random_bytes(24)), (int)($in['version'] ?? 1), $snap, $hash, now(), gmdate('Y-m-d\TH:i:s\Z', time() + 60 * 86400), $kind, $amendNo]);
            $ins = $db->prepare('INSERT INTO signers(id, request_id, idx, token, name, quality, email, party, organisme) VALUES(?,?,?,?,?,?,?,?,?)');
            foreach ($list as $i => $x) {
                $ins->execute([uuid4(), $id, $i, b64u_enc(random_bytes(24)), mb_substr(trim((string)$x['name']), 0, 200), mb_substr(trim((string)$x['quality']), 0, 200),
                    mb_substr(trim((string)$x['email']), 0, 200), $x['party'], mb_substr(trim((string)$x['organisme']), 0, 200)]);
            }
            $db->commit();
            public_base(true);
            $s = $db->prepare('SELECT * FROM sign_requests WHERE id = ?'); $s->execute([$id]);
            out($withSigners($s->fetch()));

        // --- e-mails aux signataires
        case 'request_email':
            $subject = trim(str_replace(["\r", "\n"], ' ', (string)($in['subject'] ?? '')));
            $body = trim((string)($in['body'] ?? ''));
            if ($subject === '' || mb_strlen($body) < 10) throw new ApiError('Objet ou message vide.');
            if (mb_strlen($body) > 10000 || mb_strlen($subject) > 250) throw new ApiError('Message trop long.');
            public_base(true);
            $results = [];
            $self = smtp_config()['from'] ?: (settings_data()['emailNotification'] ?? '');
            foreach ((array)($in['signers'] ?? []) as $x) {
                $sg = $pendingSigner((string)($x['id'] ?? ''));
                $email = trim((string)($x['email'] ?? $sg['email']));
                if (!filter_var($email, FILTER_VALIDATE_EMAIL)) { $results[] = ['id' => $sg['id'], 'ok' => false, 'error' => 'Adresse e-mail invalide.']; continue; }
                if ($email !== $sg['email']) { $db->prepare('UPDATE signers SET email = ? WHERE id = ?')->execute([$email, $sg['id']]); $sg['email'] = $email; }
                $r = ['id' => $sg['request_id'], 'contract_id' => $sg['contract_id'], 'snapshot' => $sg['snapshot']];
                $res = send_sign_email($r, $sg, $subject, $body, 'envoi', !empty($in['copy']) && $self ? ['bcc' => [$self]] : []);
                $results[] = ['id' => $sg['id'], 'email' => $email] + $res;
            }
            if (!$results) throw new ApiError('Aucun destinataire sélectionné.');
            out($results);
        case 'request_remind':
            $sg = $pendingSigner((string)($in['signerId'] ?? ''));
            if (!filter_var($sg['email'], FILTER_VALIDATE_EMAIL)) throw new ApiError('Pas d\'adresse e-mail pour ce signataire.');
            [$subject, $body] = reminder_text($sg, json_decode($sg['snapshot'], true) ?: [], settings_data());
            $res = send_sign_email(['id' => $sg['request_id'], 'contract_id' => $sg['contract_id'], 'snapshot' => $sg['snapshot']], $sg, $subject, $body . "\n\n{lien}", 'relance');
            if (!$res['ok']) throw new ApiError('Envoi impossible : ' . $res['error']);
            out(true);
        case 'emails_list':
            $s = $db->prepare('SELECT * FROM email_log WHERE contract_id = ? ORDER BY at DESC LIMIT 100'); $s->execute([(string)($in['contractId'] ?? '')]);
            out($s->fetchAll());

        // --- configuration e-mail, relances, tâche planifiée, agenda
        case 'mail_get':
            $base = public_base(true);
            out([
                'smtp' => smtp_config(), 'reminders' => reminder_config(),
                'cron' => ['url' => $base . 'cron.php?k=' . meta_secret('cron_key'), 'command' => '/usr/bin/php ' . __DIR__ . '/cron.php', 'last' => meta_get('last_cron')],
                'agenda' => ['url' => $base . 'agenda.php?k=' . meta_secret('agenda_key')],
                'log' => $db->query('SELECT * FROM email_log ORDER BY at DESC LIMIT 15')->fetchAll(),
            ]);
        case 'mail_save':
            if (isset($in['smtp']) && is_array($in['smtp'])) smtp_save($in['smtp']);
            if (isset($in['reminders']) && is_array($in['reminders'])) meta_set('reminders', json_encode(array_intersect_key($in['reminders'], REMINDER_DEFAULTS)));
            out(['smtp' => smtp_config(), 'reminders' => reminder_config()]);
        case 'mail_test':
            $to = trim((string)($in['to'] ?? ''));
            if (!filter_var($to, FILTER_VALIDATE_EMAIL)) throw new ApiError('Adresse de test invalide.');
            $res = send_mail([$to], 'Test d\'envoi – CREANYX Contrats', "Bonjour,\n\nCet e-mail confirme que l'outil de contrats CREANYX peut envoyer des e-mails depuis votre adresse.\n\nCREANYX Contrats",
                email_html("Bonjour,\n\nCet e-mail confirme que l'outil de contrats CREANYX peut envoyer des e-mails depuis votre adresse.", null, '', settings_data()), ['log' => ['kind' => 'test']]);
            if (!$res['ok']) throw new ApiError('Échec : ' . $res['error']);
            out(['via' => smtp_config()['configured'] ? 'smtp' : 'mail']);
        case 'secret_renew':
            $k = ['agenda' => 'agenda_key', 'cron' => 'cron_key'][(string)($in['which'] ?? '')] ?? null;
            if (!$k) throw new ApiError('Clé inconnue.');
            meta_secret($k, true);
            out(true);
        case 'reminders_run':
            out(run_reminders(true));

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
                'requests' => array_map($withSigners, $db->query('SELECT * FROM sign_requests')->fetchAll()),
                'emails' => $db->query('SELECT * FROM email_log')->fetchAll(),
                'changes' => $db->query('SELECT * FROM change_requests')->fetchAll(),
                'settings' => json_decode($db->query('SELECT data FROM settings WHERE id = 1')->fetchColumn() ?: '{}'),
            ]);

        // --- vue d'ensemble
        case 'dashboard':
            $archived = 0; $archiveError = null;
            if (meta_get('last_archive_run') !== gmdate('Y-m-d')) {
                try { $archived = archive_run(); } catch (Throwable $e) { $archiveError = $e->getMessage(); error_log('[crx] archive: ' . $archiveError); }
            }
            public_base(true);
            $reminders = null;
            try { $reminders = run_reminders(); } catch (Throwable $e) { error_log('[crx] relances: ' . $e->getMessage()); }
            out($summary() + [
                'archived' => $archived, 'archiveError' => $archiveError, 'reminders' => $reminders,
                'mailConfigured' => smtp_config()['configured'], 'lastCron' => meta_get('last_cron'),
                'archives' => class_exists('ZipArchive') ? archive_list() : [],
            ]);

        case 'overview':
            out($summary());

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
} catch (TypeError | ValueError $e) {
    // Données mal formées (ex. tableau à la place d'un texte) : refus sans détail technique.
    out('Requête invalide.', 400);
} catch (Throwable $e) {
    error_log('[crx] ' . $e->getMessage());
    out('Erreur serveur. Réessayez ou contactez l\'administrateur.', 500);
}
