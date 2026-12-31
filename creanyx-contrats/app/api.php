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
require __DIR__ . '/lib/session.php';
require __DIR__ . '/lib/catalog.php';
require __DIR__ . '/lib/vault.php';
require __DIR__ . '/lib/conseils.php';
require __DIR__ . '/lib/chances.php';
require __DIR__ . '/lib/esign.php';
require __DIR__ . '/lib/devis.php';
require __DIR__ . '/lib/tarifs.php';
require __DIR__ . '/lib/veille.php';
require __DIR__ . '/lib/radar.php';
require __DIR__ . '/lib/pyro.php';
require __DIR__ . '/lib/site.php';
require __DIR__ . '/lib/suite.php';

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
$action = (string)($_GET['a'] ?? '');
$maxBody = in_array($action, ['doc_upload', 'esign_file_add', 'site_media_upload'], true) ? 22_000_000 : 4_000_000; // documents du coffre-fort : 15 Mo max (encodés en base64)
$raw = file_get_contents('php://input', false, null, 0, $maxBody + 1);
if ($raw !== false && strlen($raw) > $maxBody) out('Fichier ou requête trop volumineux.', 413);
$in = json_decode($raw ?: '{}', true);
if (!is_array($in)) out('Requête invalide', 400);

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
            // Documents joints (attestations, fiche technique), hors demandes révoquées
            $pub['docs'] = $r['status'] === 'revoque' ? [] : array_map('doc_public', docs_for_snapshot(json_decode($r['snapshot'], true) ?: []));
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

    // ================================================ PUBLIC : signature de documents PDF (rubrique Signatures)
    if (str_starts_with($action, 'esig_')) {
        $token = (string)($in['token'] ?? '');
        if (strlen($token) < 24 || strlen($token) > 100) throw new ApiError('Lien invalide.', 404);
        out(esign_public($action, $token, $in));
    }

    // ================================================ PUBLIC : devis à accepter en ligne
    if (str_starts_with($action, 'devis_')) {
        $token = (string)($in['token'] ?? '');
        if (strlen($token) < 24 || strlen($token) > 100) throw new ApiError('Lien invalide.', 404);
        out(devis_public($action, $token, $in));
    }

    // ================================================ PUBLIC : espace d'une compagnie
    if (in_array($action, ['compagnie_get', 'compagnie_date'], true)) {
        $token = (string)($in['token'] ?? '');
        if (strlen($token) < 24 || strlen($token) > 100) throw new ApiError('Lien invalide.', 404);
        out(compagnie_public($action, $token, $in));
    }

    // ================================================ PUBLIC : espace programmateur
    if (str_starts_with($action, 'prog_')) {
        $token = (string)($in['token'] ?? '');
        if (strlen($token) < 24 || strlen($token) > 100) throw new ApiError('Lien invalide.', 404);
        $db = db();
        $s = $db->prepare('SELECT * FROM showcases WHERE token = ? AND revoked = 0 AND (expires_at IS NULL OR expires_at > ?)');
        $s->execute([$token, now()]); $sc = $s->fetch();
        if ($action === 'prog_get') {
            if (!$sc) out(null);
            $ids = json_decode($sc['offers'], true) ?: [];
            $byId = []; foreach (offers_all() as $o) if (!$o['hidden'] && empty($o['extra']['siteMissing'])) $byId[$o['id']] = $o;
            $fiches = docs_for_offers($ids); $offers = [];
            $code = $sc['advice_id'] ? '?c=' . rawurlencode($sc['advice_id']) : ''; // la demande faite ensuite sur le site reste liée au courrier
            foreach ($ids as $id) if (isset($byId[$id])) $offers[] = offer_public($byId[$id], (bool)$sc['show_prices'], array_filter($fiches, fn($d) => $d['offer_id'] === $id)) + ['url' => ($u = site_offer_public_url($byId[$id])) ? $u . $code : ''];
            foreach ($offers as &$po) if (!$po['images']) $po['images'] = site_offer_illustrations($byId[$po['id']]);
            unset($po);
            // Consultation comptée une fois par visiteur et par jour (empreinte anonyme, sans adresse IP stockée)
            $vh = substr(hash('sha256', meta_secret('view_salt') . '|' . ($_SERVER['REMOTE_ADDR'] ?? '') . '|' . ($_SERVER['HTTP_USER_AGENT'] ?? '') . '|' . gmdate('Y-m-d')), 0, 20);
            $db->prepare('INSERT OR IGNORE INTO showcase_views(showcase_id, day, vh) VALUES(?, ?, ?)')->execute([$sc['id'], gmdate('Y-m-d'), $vh]);
            $db->prepare('UPDATE showcases SET last_view_at = ? WHERE id = ?')->execute([now(), $sc['id']]);
            $st = settings_data();
            out(['title' => $sc['title'], 'intro' => $sc['intro'], 'showPrices' => (bool)$sc['show_prices'], 'offers' => $offers,
                'company' => array_intersect_key($st, array_flip(['raisonSociale', 'email', 'telephone', 'site', 'ville'])),
                'prixNote' => trim((string)($st['prixNote'] ?? '')) ?: "Tarif indicatif : le montant peut varier selon les frais de déplacement, d'hébergement et de restauration (VHR) et le nombre de jours de prestation."]);
        }
        if (!$sc) throw new ApiError("Ce lien n'est plus valide.");
        if ($action === 'prog_lead') {
            if (trim((string)($in['website'] ?? '')) !== '') out(true); // piège à robots
            $f = fn($k, $n = 200) => mb_substr(trim((string)($in[$k] ?? '')), 0, $n);
            $name = $f('name'); $email = $f('email'); $phone = $f('phone', 40);
            if (mb_strlen($name) < 2) throw new ApiError('Indiquez votre nom.');
            if ($email !== '' && !filter_var($email, FILTER_VALIDATE_EMAIL)) throw new ApiError('Adresse e-mail invalide.');
            if ($email === '' && strlen(preg_replace('/\D/', '', $phone)) < 8) throw new ApiError('Indiquez un e-mail ou un téléphone pour que nous puissions vous répondre.');
            $s = $db->prepare('SELECT COUNT(*) FROM leads WHERE (showcase_id = ? OR ip = ?) AND created_at > ?');
            $s->execute([$sc['id'], $_SERVER['REMOTE_ADDR'] ?? '', gmdate('Y-m-d\TH:i:s\Z', time() - 3600)]);
            if ($s->fetchColumn() >= 10) throw new ApiError('Trop de demandes : réessayez plus tard ou écrivez-nous directement.', 429);
            $offerId = $f('offerId', 60);
            if ($offerId !== '' && !in_array($offerId, json_decode($sc['offers'], true) ?: [], true)) $offerId = '';
            $id = uuid4();
            $db->prepare('INSERT INTO leads(id, showcase_id, offer_id, org, name, email, phone, event_date, place, message, created_at, ip, campaign) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)')
                ->execute([$id, $sc['id'], $offerId ?: null, $f('org'), $name, $email, $phone, $f('date', 60), $f('place'), $f('message', 4000), now(), $_SERVER['REMOTE_ADDR'] ?? '', $sc['advice_id']]);
            $offerTitle = '';
            if ($offerId) { $s = $db->prepare('SELECT title FROM offers WHERE id = ?'); $s->execute([$offerId]); $offerTitle = (string)$s->fetchColumn(); }
            try {
                send_notification('Nouvelle demande – ' . ($f('org') ?: $name) . ($offerTitle ? " – $offerTitle" : ''),
                    "Une demande vient d'arriver depuis l'espace programmateur « {$sc['title']} ».\n\n"
                    . "Structure : " . ($f('org') ?: '—') . "\nContact : $name\nE-mail : " . ($email ?: '—') . "\nTéléphone : " . ($phone ?: '—')
                    . "\nPrestation : " . ($offerTitle ?: '—') . "\nDate souhaitée : " . ($f('date', 60) ?: '—') . "\nLieu : " . ($f('place') ?: '—')
                    . "\n\nMessage :\n" . ($f('message', 4000) ?: '—') . "\n\nRetrouvez-la dans l'outil, écran « Aujourd'hui ».", ['kind' => 'notification']);
            } catch (Throwable $e) { error_log('[crx] lead mail: ' . $e->getMessage()); }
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
    $decodeContract = fn($r) => array_merge($decode($r, ['data', 'interne']), ['is_test' => (bool)$r['is_test']]);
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
    /** Cartes reportées (« Plus tard ») et le jour où elles reviennent. */
    $snoozes = fn(): array => array_filter(json_decode(meta_get('snooze') ?? '{}', true) ?: [], fn($d) => $d > devis_today());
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
            $db->prepare('UPDATE quotes SET contract_id = NULL WHERE contract_id = ?')->execute([(string)($in['id'] ?? '')]); // son devis accepté attend de nouveau un contrat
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
                'offers' => offers_all(), 'documents' => docs_all(), 'showcases' => $db->query('SELECT * FROM showcases')->fetchAll(),
                'leads' => $db->query('SELECT * FROM leads')->fetchAll(),
                'quotes' => $db->query('SELECT * FROM quotes')->fetchAll(), 'quoteMessages' => $db->query('SELECT * FROM quote_messages')->fetchAll(),
                'compagnies' => $db->query('SELECT * FROM compagnies')->fetchAll(),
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
                'archived' => $archived, 'archiveError' => $archiveError, 'reminders' => $reminders, 'esignPending' => esign_pending_count(),
                'veilleNew' => veille_pending_count(), 'pyroAlerts' => pyro_alerts(), 'tarifsAlert' => tarifs_alert(),
                'autoReminders' => smtp_config()['configured'] && reminder_config()['actif'], 'lastCron' => meta_get('last_cron'), 'copieErreur' => meta_get('copie_erreur'),
                'docAlerts' => docs_alerts(),
                'leadDelay' => (int)(site_settings()['relanceDemandesH'] ?? 48),
                'leads' => $db->query('SELECT l.id, l.org, l.name, l.created_at, l.source, l.event_date, o.title AS offer_title, CASE WHEN l.source = \'compagnie\' THEN l.payload END AS payload FROM leads l LEFT JOIN offers o ON o.id = l.offer_id WHERE l.handled = 0 ORDER BY l.created_at DESC')->fetchAll(),
                'compagnies' => (object)$db->query('SELECT id, nom FROM compagnies')->fetchAll(PDO::FETCH_KEY_PAIR),
                'quotes' => devis_list(true), 'snooze' => (object)$snoozes(),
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

        // --- site public : pages, prestations, réglages, statistiques
        case 'site_overview':
            $offers = array_map(fn($o) => $o + ['todo' => site_offer_todo($o), 'images_site' => site_offer_images($o), 'couleur' => site_offer_color($o)], site_offers(true));
            out(['pages' => site_pages_all(), 'blocks' => SITE_BLOCKS, 'offers' => $offers, 'settings' => site_settings(), 'company' => site_company(),
                'siteUrl' => site_public_url(), 'lastImport' => meta_get('last_site_import'),
                'media' => count(glob(site_media_dir() . '/*.jpg') ?: [])]);
        case 'site_page_get':
            $slug = (string)($in['slug'] ?? '');
            $p = site_page($slug, true);
            if (!$p) throw new ApiError('Page introuvable.', 404);
            require_once __DIR__ . '/lib/site-content.php';
            $s = $db->prepare('SELECT id, title, saved_at FROM site_page_versions WHERE slug = ? ORDER BY id DESC'); $s->execute([$slug]);
            out(['page' => $p, 'hasDefault' => isset(site_default_pages()[$slug]), 'versions' => $s->fetchAll(), 'preview' => site_preview_key($slug)]);
        case 'site_page_save':
            try { $p = site_page_save((string)($in['slug'] ?? ''), $in); } catch (RuntimeException $e) { throw new ApiError($e->getMessage()); }
            out(['page' => $p, 'preview' => site_preview_key($p['slug'])]);
        case 'site_page_reset':
            $slug = (string)($in['slug'] ?? '');
            $db->prepare('INSERT INTO site_page_versions(slug, title, description, blocks, status, saved_at) SELECT slug, title, description, blocks, status, updated_at FROM site_pages WHERE slug = ?')->execute([$slug]);
            $db->prepare('DELETE FROM site_pages WHERE slug = ?')->execute([$slug]);
            out(site_page($slug, true));
        case 'site_page_version':
            $s = $db->prepare('SELECT * FROM site_page_versions WHERE id = ?'); $s->execute([(int)($in['id'] ?? 0)]);
            $v = $s->fetch(); if (!$v) throw new ApiError('Version introuvable.', 404);
            $v['blocks'] = json_decode($v['blocks'], true) ?: [];
            out($v);
        case 'site_settings_save':
            try { out(site_settings_save(is_array($in['settings'] ?? null) ? $in['settings'] : [])); } catch (RuntimeException $e) { throw new ApiError($e->getMessage()); }
        case 'site_url_save':
            $u = rtrim(trim((string)($in['url'] ?? '')), '/');
            if (!preg_match('~^https://[a-z0-9.-]+$~i', $u)) throw new ApiError('Adresse invalide (https://…).');
            meta_set('site_url', $u); out($u);
        case 'site_stats':
            out(site_stats(max(7, min(365, (int)($in['days'] ?? 30)))));
        case 'site_media_import':
            @set_time_limit(600);
            out(site_media_import((int)($in['limit'] ?? 400)));
        case 'site_media_upload':
            try { out(['name' => site_media_upload((string)($in['data'] ?? ''))]); } catch (RuntimeException $e) { throw new ApiError($e->getMessage()); }
        case 'site_offer_save':
            try { $o = site_offer_save((string)($in['id'] ?? ''), is_array($in['fields'] ?? null) ? $in['fields'] : []); } catch (RuntimeException $e) { throw new ApiError($e->getMessage()); }
            $o['slug'] = site_offer_slug($o);
            out($o + ['todo' => site_offer_todo($o), 'images_site' => site_offer_images($o), 'couleur' => site_offer_color($o)]);
        case 'site_communes':
            out(site_communes_search((string)($in['q'] ?? ''), 8));
        case 'site_estimate':
            out(site_estimate($in));

        // --- prestations (catalogue du site)
        case 'offers_list':
            out(['offers' => offers_all(), 'lastImport' => meta_get('last_site_import'), 'site' => site_base(), 'kinds' => OFFER_KINDS]);
        case 'site_import':
            out(site_import());
        case 'offer_save':
            $id = (string)($in['id'] ?? '');
            $txt = fn($v, $n) => mb_substr(trim((string)$v), 0, $n);
            $extraIn = is_array($in['extra'] ?? null) ? $in['extra'] : [];
            $extra = [];
            foreach (['duree' => 120, 'nbArtistes' => 60, 'besoins' => 2000, 'texte' => 6000, 'public' => 200, 'intervenants' => 200, 'notes' => 2000, 'genre' => 120] as $k => $n)
                if (isset($extraIn[$k])) $extra[$k] = $txt($extraIn[$k], $n);
            if (isset($extraIn['prixDes'])) $extra['prixDes'] = is_numeric($extraIn['prixDes']) && $extraIn['prixDes'] >= 0 ? (float)$extraIn['prixDes'] : '';
            if (isset($extraIn['nature'])) $extra['nature'] = $extraIn['nature'] === 'animation' ? 'animation' : 'spectacle';
            foreach (['sono', 'lumiere'] as $k) if (isset($extraIn[$k])) $extra[$k] = in_array($extraIn[$k], ['creanyx', 'organisateur', 'na'], true) ? $extraIn[$k] : 'creanyx';
            $kind = isset(OFFER_KINDS[$in['kind'] ?? '']) ? $in['kind'] : 'spectacle';
            $list = fn($v, $n) => array_values(array_filter(array_map(fn($x) => $txt($x, $n), is_array($v) ? array_slice($v, 0, 20) : []), 'strlen'));
            if ($id === '') {
                $title = $txt($in['title'] ?? '', 200);
                if ($title === '') throw new ApiError('Titre manquant.');
                $id = uuid4();
                $db->prepare("INSERT INTO offers(id, source, kind, title, categories, summary, features, extra, sort, updated_at) VALUES(?, 'manuel', ?, ?, ?, ?, ?, ?, 999, ?)")
                    ->execute([$id, $kind, $title, $jsonText($list($in['categories'] ?? [], 60)), $txt($in['summary'] ?? '', 6000), $jsonText($list($in['features'] ?? [], 120)), $jsonText((object)$extra), now()]);
            } else {
                $s = $db->prepare('SELECT * FROM offers WHERE id = ?'); $s->execute([$id]); $o = $s->fetch();
                if (!$o) throw new ApiError('Prestation introuvable.', 404);
                $old = json_decode($o['extra'], true) ?: [];
                $merged = array_merge($old, $extra);
                $db->prepare('UPDATE offers SET extra = ?, hidden = ?, updated_at = ? WHERE id = ?')->execute([$jsonText((object)$merged), !empty($in['hidden']) ? 1 : 0, now(), $id]);
                if ($o['source'] === 'manuel') {
                    $db->prepare('UPDATE offers SET kind = ?, title = ?, categories = ?, summary = ?, features = ? WHERE id = ?')
                        ->execute([$kind, $txt($in['title'] ?? $o['title'], 200) ?: $o['title'], $jsonText($list($in['categories'] ?? json_decode($o['categories'], true), 60)),
                            $txt($in['summary'] ?? $o['summary'], 6000), $jsonText($list($in['features'] ?? json_decode($o['features'], true), 120)), $id]);
                }
            }
            $s = $db->prepare('SELECT * FROM offers WHERE id = ?'); $s->execute([$id]);
            out(offer_row($s->fetch()));
        case 'offer_delete':
            $s = $db->prepare('SELECT source FROM offers WHERE id = ?'); $s->execute([(string)($in['id'] ?? '')]); $src = $s->fetchColumn();
            if ($src === 'manuel') $db->prepare('DELETE FROM offers WHERE id = ?')->execute([(string)$in['id']]);
            elseif ($src) $db->prepare('UPDATE offers SET hidden = 1 WHERE id = ?')->execute([(string)$in['id']]);
            out(true);

        // --- coffre-fort
        case 'docs_list':
            $current = array_column(docs_current(), 'id');
            out(['kinds' => doc_kinds(), 'shares' => DOC_SHARES, 'seuil' => VIGILANCE_SEUIL, 'alerts' => docs_alerts(),
                'docs' => array_map(fn($d) => $d + ['current' => in_array($d['id'], $current, true), 'expired' => doc_expired($d), 'daysLeft' => doc_days_left($d)], docs_all())]);
        case 'doc_upload':
            out(doc_store($in));
        case 'doc_update':
            doc_update((string)($in['id'] ?? ''), $in); out(true);
        case 'doc_delete':
            doc_delete((string)($in['id'] ?? '')); out(true);

        // --- espaces programmateurs et demandes
        case 'showcases_list':
            $rows = $db->query('SELECT s.*, (SELECT COUNT(*) FROM showcase_views v WHERE v.showcase_id = s.id) AS views,
                (SELECT COUNT(*) FROM leads l WHERE l.showcase_id = s.id) AS leads FROM showcases s ORDER BY s.created_at DESC')->fetchAll();
            $base = public_base(true);
            out(array_map(fn($r) => array_merge($r, ['offers' => json_decode($r['offers'], true) ?: [], 'show_prices' => (bool)$r['show_prices'], 'revoked' => (bool)$r['revoked'],
                'url' => $base . 'programmation/#' . $r['token']]), $rows));
        case 'showcase_save':
            $id = (string)($in['id'] ?? '');
            $title = mb_substr(trim((string)($in['title'] ?? '')), 0, 160);
            if ($title === '') throw new ApiError('Donnez un titre à l\'espace (il est visible par le programmateur).');
            $known = array_column(offers_all(), 'id');
            $offers = array_values(array_unique(array_filter(is_array($in['offers'] ?? null) ? $in['offers'] : [], fn($x) => is_string($x) && in_array($x, $known, true))));
            if (!$offers) throw new ApiError('Choisissez au moins une prestation.');
            $exp = trim((string)($in['expires_at'] ?? ''));
            if ($exp !== '' && !preg_match('/^\d{4}-\d{2}-\d{2}$/', $exp)) throw new ApiError('Date d\'expiration invalide.');
            $vals = [$title, mb_substr(trim((string)($in['intro'] ?? '')), 0, 3000), $jsonText($offers), !empty($in['show_prices']) ? 1 : 0,
                mb_substr((string)($in['advice_id'] ?? ''), 0, 60) ?: null, $exp !== '' ? $exp . 'T23:59:59Z' : null];
            if ($id === '') {
                $id = uuid4();
                $tok = rtrim(strtr(base64_encode(random_bytes(24)), '+/', '-_'), '=');
                $db->prepare('INSERT INTO showcases(id, token, title, intro, offers, show_prices, advice_id, expires_at, created_at) VALUES(?,?,?,?,?,?,?,?,?)')
                    ->execute([$id, $tok, ...$vals, now()]);
            } else {
                $db->prepare('UPDATE showcases SET title = ?, intro = ?, offers = ?, show_prices = ?, advice_id = ?, expires_at = ? WHERE id = ?')->execute([...$vals, $id]);
            }
            $s = $db->prepare('SELECT token FROM showcases WHERE id = ?'); $s->execute([$id]);
            out(['id' => $id, 'url' => public_base(true) . 'programmation/#' . $s->fetchColumn()]);
        case 'showcase_revoke':
            $db->prepare('UPDATE showcases SET revoked = 1 WHERE id = ?')->execute([(string)($in['id'] ?? '')]); out(true);
        case 'leads_list':
            out($db->query('SELECT l.*, s.title AS showcase_title, o.title AS offer_title FROM leads l LEFT JOIN showcases s ON s.id = l.showcase_id
                LEFT JOIN offers o ON o.id = l.offer_id ORDER BY l.created_at DESC')->fetchAll());
        case 'lead_handled':
            $db->prepare('UPDATE leads SET handled = ? WHERE id = ?')->execute([!empty($in['handled']) ? 1 : 0, (string)($in['id'] ?? '')]); out(true);
        case 'lead_delete':
            $db->prepare('DELETE FROM leads WHERE id = ?')->execute([(string)($in['id'] ?? '')]); out(true);
        case 'lead_add': // contact saisi à la main : appel, e-mail reçu, réponse à une campagne
            $f = fn($k, $n = 200) => mb_substr(trim((string)($in[$k] ?? '')), 0, $n);
            if ($f('org') === '' && $f('name') === '') throw new ApiError('Indiquez le nom de la structure ou de la personne.');
            if ($f('email') !== '' && !filter_var($f('email'), FILTER_VALIDATE_EMAIL)) throw new ApiError('Adresse e-mail invalide.');
            $id = uuid4();
            $db->prepare("INSERT INTO leads(id, org, name, email, phone, event_date, place, message, created_at, ip, source, campaign) VALUES(?,?,?,?,?,?,?,?,?,'','manuel',?)")
                ->execute([$id, $f('org'), $f('name'), $f('email'), $f('phone', 40), $f('event_date', 60), $f('place'), $f('message', 4000), now(), $f('campaign', 40) ?: null]);
            out(['id' => $id]);
        case 'snooze': // « Plus tard » : la carte de l'écran Aujourd'hui revient dans quelques jours
            $key = (string)($in['key'] ?? ''); $days = (int)($in['days'] ?? 0);
            if (!preg_match('/^[\w:.-]{2,80}$/', $key) || $days < 1 || $days > 90) throw new ApiError('Report invalide.');
            meta_set('snooze', json_encode([$key => gmdate('Y-m-d', strtotime(devis_today() . " +$days days"))] + $snoozes())); out(true);

        // --- devis
        case 'interne_save': // coût, contrôle et facture d'une date : jamais dans ce que voit le client
            try { out(interne_save((string)($in['table'] ?? ''), (string)($in['id'] ?? ''), $in['data'] ?? null)); } catch (RuntimeException $e) { throw new ApiError($e->getMessage()); }
        // --- gagner plus avec une date signée (lib/suite.php)
        case 'autour_get': case 'apres_get': case 'apres_article': case 'compagnie_save':
            try { out($action === 'compagnie_save' ? compagnie_save($in) : $action((string)($in['id'] ?? ''))); } catch (RuntimeException $e) { throw new ApiError($e->getMessage()); }
        case 'compagnies_list': public_base(true); out(compagnies_list());

        case 'quotes_list': out(devis_list());
        case 'quote_get': public_base(true); out(devis_get((string)($in['id'] ?? '')));
        case 'quote_save': public_base(true); out(devis_save($in));
        case 'quote_send': out(devis_send($in));
        case 'quote_reopen': out(devis_reopen((string)($in['id'] ?? '')));
        case 'quote_mark': out(devis_mark((string)($in['id'] ?? ''), (string)($in['what'] ?? '')));
        case 'quote_contract': devis_contract((string)($in['id'] ?? ''), (string)($in['contractId'] ?? '')); out(true);
        case 'quote_delete': devis_delete((string)($in['id'] ?? '')); out(true);

        // --- calendrier commercial
        case 'advice_get':
            out(['version' => CONSEILS_VERSION, 'segments' => conseils_segments(), 'actions' => array_map(fn($x) => $x + ['limite' => conseils_limites()[$x['id']] ?? null], conseils_actions()), 'calendrier' => conseils_calendrier(), 'sources' => conseils_sources(), 'chances' => chances_all($db)]);
        case 'semaine': // tout ce que l'écran « Cette semaine » ajoute aux conseils et aux contrats
            out(['radar' => radar_list(), 'avis' => veille_list()['avis'], 'veille' => meta_get('veille_last_run'), 'cron' => meta_get('last_cron'),
                'campagnes' => $db->query('SELECT * FROM campaigns ORDER BY sent_on DESC')->fetchAll(), 'courriers' => courriers($db), 'visites' => courriers_visites($db)]);
        case 'courriers': out(courriers($db));
        case 'campaigns_list':
            out($db->query('SELECT * FROM campaigns ORDER BY sent_on DESC, created_at DESC')->fetchAll());
        case 'campaign_save':
            $aid = (string)($in['action_id'] ?? '');
            if (!in_array($aid, array_column(conseils_actions(), 'id'), true)) throw new ApiError('Choisissez le conseil concerné.');
            $date = (string)($in['sent_on'] ?? '');
            if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)) throw new ApiError('Date d\'envoi invalide.');
            $num = [];
            foreach (['envoyes', 'reponses', 'devis', 'contrats'] as $k) {
                $v = $in[$k] ?? 0;
                if (!is_numeric($v) || (int)$v != $v || $v < 0 || $v > 100000) throw new ApiError('Les nombres doivent être des entiers positifs.');
                $num[$k] = (int)$v;
            }
            if ($num['envoyes'] < 1) throw new ApiError('Indiquez le nombre de structures contactées.');
            if ($num['reponses'] > $num['envoyes'] || $num['devis'] > $num['reponses'] || $num['contrats'] > $num['devis'])
                throw new ApiError('Chaque étape doit être inférieure ou égale à la précédente (contactées ≥ réponses ≥ devis ≥ contrats).');
            $id = (string)($in['id'] ?? '');
            $vals = [$aid, $date, ...array_values($num), mb_substr(trim((string)($in['note'] ?? '')), 0, 500), (int)!empty($in['attente'])];
            if ($id === '') { $id = uuid4(); $db->prepare('INSERT INTO campaigns(id, action_id, sent_on, envoyes, reponses, devis, contrats, note, attente, created_at) VALUES(?,?,?,?,?,?,?,?,?,?)')->execute([$id, ...$vals, now()]); }
            else $db->prepare('UPDATE campaigns SET action_id = ?, sent_on = ?, envoyes = ?, reponses = ?, devis = ?, contrats = ?, note = ?, attente = ? WHERE id = ?')->execute([...$vals, $id]);
            out(['id' => $id]);
        case 'campaign_delete':
            $db->prepare('DELETE FROM campaigns WHERE id = ?')->execute([(string)($in['id'] ?? '')]); out(true);

        // --- signature de documents PDF
        // --- outils : tarifs minimum, veille des marchés publics, pyrotechnie
        case 'tarifs_get':
            $s = site_settings();
            out(['grille' => tarifs_grille(), 'coefs' => tarifs_coefs(),
                'frais' => ['km' => $s['kmTarif'], 'repas' => $s['repasPrix'], 'nuit' => $s['nuitPrix'], 'repasParJour' => $s['repasParJour'], 'seuilNuitKm' => $s['seuilNuitKm']]]);
        case 'tarifs_coefs_save': out(tarifs_coefs_save($in));
        // --- qui contacter (registres publics) ; les lectures longues rendent la session pour ne pas bloquer les autres onglets
        case 'radar_list': out(radar_list((string)($in['groupe'] ?? ''), (string)($in['vue'] ?? 'pret')));
        case 'radar_run': session_write_close(); radar_run(true); out(radar_list());
        case 'radar_chercher': session_write_close(); out(radar_chercher(15));
        case 'radar_save': session_write_close(); out(radar_save($in));
        case 'radar_export': out(radar_export((string)($in['groupe'] ?? ''), !empty($in['refaire'])));
        case 'veille_list': out(veille_list());
        case 'veille_config_save': out(veille_config_save($in));
        case 'veille_run': out(veille_run(true) + veille_list());
        case 'veille_status': veille_set_status((string)($in['id'] ?? ''), (string)($in['status'] ?? '')); out(true);
        case 'pyro_list': out(pyro_list());
        case 'pyro_get': out(pyro_get((string)($in['id'] ?? '')));
        case 'pyro_create': out(pyro_create($in));
        case 'pyro_save': out(pyro_save($in));
        case 'pyro_delete': pyro_delete((string)($in['id'] ?? '')); out(true);
        case 'pyro_profile_save': out(pyro_profile_save($in));

        case 'esign_list': out(esign_list());
        case 'esign_get': out(esign_admin_get((string)($in['id'] ?? '')));
        case 'esign_create': out(esign_create($in));
        case 'esign_file_add': out(esign_file_add($in));
        case 'esign_file_delete': esign_file_delete((string)($in['id'] ?? ''), (string)($in['fileId'] ?? '')); out(true);
        case 'esign_save': esign_save($in); out(true);
        case 'esign_send': out(esign_send((string)($in['id'] ?? ''), !empty($in['copy'])));
        case 'esign_revoke': esign_revoke((string)($in['id'] ?? '')); out(true);
        case 'esign_delete': esign_delete((string)($in['id'] ?? '')); out(true);
        case 'esign_duplicate': out(esign_duplicate((string)($in['id'] ?? '')));
        case 'esign_remind':
            $s = $db->prepare('SELECT * FROM esign_signers WHERE id = ? AND is_owner = 0'); $s->execute([(string)($in['signerId'] ?? '')]);
            $sg = $s->fetch(); if (!$sg) throw new ApiError('Signataire introuvable.');
            $e = esign_envelope($sg['envelope_id']);
            if ($e['status'] !== 'envoye' || $sg['status'] !== 'en_attente') throw new ApiError('Ce signataire n\'a plus rien à signer.');
            $res = esign_invite($e, esign_files($e['id']), $sg, $sg['emailed_at'] ? 'relance' : 'envoi');
            if (!$res['ok']) throw new ApiError('Envoi impossible : ' . $res['error']);
            out(true);
        case 'esign_owner_sign':
            // CREANYX signe depuis l'espace de gestion (déjà authentifié par clé d'accès) : pas de code par e-mail.
            $e = esign_envelope((string)($in['id'] ?? ''));
            $s = $db->prepare('SELECT * FROM esign_signers WHERE envelope_id = ? AND is_owner = 1'); $s->execute([$e['id']]);
            $sg = $s->fetch(); if (!$sg) throw new ApiError('Vous ne faites pas partie des signataires de cet envoi.');
            out(['complete' => esign_record($e, $sg, $in)]);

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
