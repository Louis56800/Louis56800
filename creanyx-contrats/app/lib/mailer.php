<?php
// E-mails : envoi via la boîte @creanyx.fr (SMTP Hostinger), relances automatiques, notifications.
// Le mot de passe SMTP est chiffré dans la base (clé stockée à part, dans le dossier de données)
// et n'est jamais renvoyé au navigateur.

declare(strict_types=1);

const REMINDER_DEFAULTS = ['actif' => true, 'delai' => 3, 'intervalle' => 4, 'max' => 2];

// ------------------------------------------------------------------ configuration

function mail_key(): string {
    $f = data_dir() . '/.mailkey';
    if (!is_file($f)) { file_put_contents($f, random_bytes(32)); @chmod($f, 0600); }
    return (string)file_get_contents($f);
}
function secret_encrypt(string $plain): string {
    $iv = random_bytes(12); $tag = '';
    $c = openssl_encrypt($plain, 'aes-256-gcm', mail_key(), OPENSSL_RAW_DATA, $iv, $tag);
    return base64_encode($iv . $tag . $c);
}
function secret_decrypt(string $enc): string {
    $raw = base64_decode($enc, true);
    if ($raw === false || strlen($raw) < 29) return '';
    $p = openssl_decrypt(substr($raw, 28), 'aes-256-gcm', mail_key(), OPENSSL_RAW_DATA, substr($raw, 0, 12), substr($raw, 12, 16));
    return $p === false ? '' : $p;
}

/** Configuration SMTP (mot de passe déchiffré uniquement côté serveur). */
function smtp_config(bool $withPassword = false): array {
    $c = json_decode(meta_get('smtp') ?? '{}', true) ?: [];
    $c += ['host' => 'smtp.hostinger.com', 'port' => 465, 'secure' => 'ssl', 'user' => '', 'from' => '', 'fromName' => 'CREANYX', 'pass' => ''];
    $c['hasPassword'] = $c['pass'] !== '';
    if ($withPassword) $c['pass'] = $c['pass'] !== '' ? secret_decrypt($c['pass']) : '';
    else unset($c['pass']);
    $c['configured'] = $c['user'] !== '' && $c['hasPassword'] && $c['host'] !== '';
    return $c;
}
function smtp_save(array $in): void {
    $cur = json_decode(meta_get('smtp') ?? '{}', true) ?: [];
    $host = strtolower(trim((string)($in['host'] ?? '')));
    if ($host !== '' && !preg_match('/^[a-z0-9.-]+$/', $host)) throw new RuntimeException('Serveur SMTP invalide.');
    $port = (int)($in['port'] ?? 465);
    if ($port < 1 || $port > 65535) throw new RuntimeException('Port invalide.');
    $user = trim((string)($in['user'] ?? ''));
    $from = trim((string)($in['from'] ?? '')) ?: $user;
    foreach ([$user, $from] as $e) if ($e !== '' && !filter_var($e, FILTER_VALIDATE_EMAIL)) throw new RuntimeException("Adresse e-mail invalide : $e");
    $next = [
        'host' => $host, 'port' => $port, 'secure' => in_array($in['secure'] ?? '', ['ssl', 'tls', 'none'], true) ? $in['secure'] : 'ssl',
        'user' => $user, 'from' => $from, 'fromName' => mb_substr(trim(str_replace(["\r", "\n"], '', (string)($in['fromName'] ?? ''))), 0, 80) ?: 'CREANYX',
        'pass' => $cur['pass'] ?? '',
    ];
    if (isset($in['pass']) && $in['pass'] !== '') $next['pass'] = secret_encrypt((string)$in['pass']);
    if (!empty($in['clearPass'])) $next['pass'] = '';
    meta_set('smtp', json_encode($next));
}

function reminder_config(): array {
    $c = (json_decode(meta_get('reminders') ?? '{}', true) ?: []) + REMINDER_DEFAULTS;
    return ['actif' => (bool)$c['actif'], 'delai' => max(1, min(30, (int)$c['delai'])), 'intervalle' => max(1, min(30, (int)$c['intervalle'])), 'max' => max(0, min(5, (int)$c['max']))];
}

// ------------------------------------------------------------------ client SMTP minimal

final class Smtp {
    /** @var resource */
    private $s;
    public array $log = [];

    public function __construct(private array $c) {}

    private function read(): array {
        $lines = '';
        while (($l = fgets($this->s, 2048)) !== false) {
            $lines .= $l;
            if (strlen($l) < 4 || $l[3] === ' ') break;
        }
        if ($lines === '') throw new RuntimeException('Le serveur SMTP ne répond pas.');
        return [(int)substr($lines, 0, 3), trim($lines)];
    }
    private function cmd(string $line, array $expect, bool $secret = false): string {
        fwrite($this->s, $line . "\r\n");
        [$code, $msg] = $this->read();
        $this->log[] = ($secret ? '***' : $line) . " → $code";
        if (!in_array($code, $expect, true)) throw new RuntimeException('Erreur SMTP : ' . mb_substr($msg, 0, 200));
        return $msg;
    }

    public function send(string $from, array $rcpts, string $data): void {
        $c = $this->c;
        $ctx = stream_context_create(['ssl' => ['verify_peer' => true, 'verify_peer_name' => true, 'SNI_enabled' => true]]);
        $scheme = $c['secure'] === 'ssl' ? 'ssl' : 'tcp';
        $this->s = @stream_socket_client("$scheme://{$c['host']}:{$c['port']}", $errno, $err, 20, STREAM_CLIENT_CONNECT, $ctx);
        if (!$this->s) throw new RuntimeException("Connexion au serveur SMTP {$c['host']}:{$c['port']} impossible ($err).");
        stream_set_timeout($this->s, 30);
        try {
            [$code, $msg] = $this->read();
            if ($code !== 220) throw new RuntimeException('Serveur SMTP indisponible : ' . $msg);
            $ehlo = 'EHLO ' . (preg_replace('/[^a-z0-9.-]/i', '', $_SERVER['HTTP_HOST'] ?? '') ?: 'localhost');
            $caps = $this->cmd($ehlo, [250]);
            if ($c['secure'] === 'tls') {
                $this->cmd('STARTTLS', [220]);
                if (!stream_socket_enable_crypto($this->s, true, STREAM_CRYPTO_METHOD_TLSv1_2_CLIENT | STREAM_CRYPTO_METHOD_TLSv1_3_CLIENT)) throw new RuntimeException('Chiffrement TLS impossible.');
                $caps = $this->cmd($ehlo, [250]);
            }
            if ($c['user'] !== '') {
                if (stripos($caps, 'AUTH') !== false && stripos($caps, 'LOGIN') === false && stripos($caps, 'PLAIN') !== false) {
                    $this->cmd('AUTH PLAIN ' . base64_encode("\0{$c['user']}\0{$c['pass']}"), [235], true);
                } else {
                    $this->cmd('AUTH LOGIN', [334]);
                    $this->cmd(base64_encode($c['user']), [334], true);
                    try { $this->cmd(base64_encode($c['pass']), [235], true); } catch (RuntimeException) { throw new RuntimeException('Identifiant ou mot de passe de la boîte e-mail refusé par le serveur.'); }
                }
            }
            $this->cmd("MAIL FROM:<$from>", [250]);
            foreach ($rcpts as $r) $this->cmd("RCPT TO:<$r>", [250, 251]);
            $this->cmd('DATA', [354]);
            $data = preg_replace('/^\./m', '..', str_replace(["\r\n", "\r"], ["\n", "\n"], $data));
            $this->cmd(str_replace("\n", "\r\n", $data) . "\r\n.", [250]);
            try { $this->cmd('QUIT', [221]); } catch (RuntimeException) { /* sans importance */ }
        } finally {
            fclose($this->s);
        }
    }
}

function mime_header(string $s): string {
    $s = str_replace(["\r", "\n"], ' ', $s);
    return preg_match('/[^\x20-\x7e]/', $s) ? '=?UTF-8?B?' . base64_encode($s) . '?=' : $s;
}
function mime_addr(string $email, string $name = ''): string {
    return $name !== '' ? mime_header($name) . " <$email>" : "<$email>";
}

/**
 * Envoie un e-mail (texte + HTML). Utilise la boîte SMTP configurée, sinon mail() de l'hébergement.
 * $opt : cc[], bcc[], replyTo, log => [contract_id, request_id, signer_id, kind]
 */
function send_mail(array $to, string $subject, string $text, ?string $html = null, array $opt = []): array {
    $to = array_values(array_filter(array_map('trim', $to), fn($e) => filter_var($e, FILTER_VALIDATE_EMAIL)));
    $cc = array_values(array_filter(array_map('trim', $opt['cc'] ?? []), fn($e) => filter_var($e, FILTER_VALIDATE_EMAIL)));
    $bcc = array_values(array_filter(array_map('trim', $opt['bcc'] ?? []), fn($e) => filter_var($e, FILTER_VALIDATE_EMAIL)));
    $log = $opt['log'] ?? [];
    if (!$to) return ['ok' => false, 'error' => 'Aucun destinataire valide.'];
    $c = smtp_config(true);
    $host = preg_replace('/^www\./', '', (string)(meta_get('public_host') ?: (meta_get('rp_id') ?: 'localhost')));
    $from = $c['configured'] ? $c['from'] : "no-reply@$host";
    $domain = substr(strrchr($from, '@'), 1) ?: $host;
    $boundary = 'crx' . bin2hex(random_bytes(8));
    $h = [
        'Date: ' . date('r'),
        'From: ' . mime_addr($from, $c['fromName'] ?: 'CREANYX'),
        'To: ' . implode(', ', array_map('mime_addr', $to)),
    ];
    if ($cc) $h[] = 'Cc: ' . implode(', ', array_map('mime_addr', $cc));
    if (!empty($opt['replyTo']) && filter_var($opt['replyTo'], FILTER_VALIDATE_EMAIL)) $h[] = 'Reply-To: <' . $opt['replyTo'] . '>';
    $h[] = 'Subject: ' . mime_header($subject);
    $h[] = 'Message-ID: <' . bin2hex(random_bytes(12)) . "@$domain>";
    $h[] = 'MIME-Version: 1.0';
    $h[] = 'X-Auto-Response-Suppress: OOF';
    $textPart = "Content-Type: text/plain; charset=UTF-8\nContent-Transfer-Encoding: base64\n\n" . chunk_split(base64_encode($text), 76, "\n");
    if ($html !== null) {
        $h[] = "Content-Type: multipart/alternative; boundary=\"$boundary\"";
        $body = "--$boundary\n$textPart\n--$boundary\nContent-Type: text/html; charset=UTF-8\nContent-Transfer-Encoding: base64\n\n"
            . chunk_split(base64_encode($html), 76, "\n") . "\n--$boundary--\n";
    } else {
        $h[] = 'Content-Type: text/plain; charset=UTF-8';
        $h[] = 'Content-Transfer-Encoding: base64';
        $body = chunk_split(base64_encode($text), 76, "\n");
    }
    $ok = true; $error = null;
    try {
        if ($c['configured']) {
            (new Smtp($c))->send($from, array_values(array_unique(array_merge($to, $cc, $bcc))), implode("\n", $h) . "\n\n" . $body);
        } else {
            $headers = array_filter($h, fn($l) => !preg_match('/^(To|Subject|Date):/', $l));
            if ($bcc) $headers[] = 'Bcc: ' . implode(', ', $bcc);
            if (!@mail(implode(', ', $to), mime_header($subject), str_replace("\n", "\r\n", $body), implode("\r\n", $headers))) throw new RuntimeException("La fonction mail() de l'hébergement a échoué.");
        }
    } catch (Throwable $e) { $ok = false; $error = $e->getMessage(); }
    db()->prepare('INSERT INTO email_log(at, contract_id, request_id, signer_id, kind, to_addr, subject, ok, error) VALUES(?,?,?,?,?,?,?,?,?)')
        ->execute([now(), $log['contract_id'] ?? null, $log['request_id'] ?? null, $log['signer_id'] ?? null, $log['kind'] ?? 'autre',
            implode(', ', array_merge($to, $cc)), mb_substr($subject, 0, 300), $ok ? 1 : 0, $error ? mb_substr($error, 0, 500) : null]);
    return ['ok' => $ok, 'error' => $error];
}

// ------------------------------------------------------------------ gabarits

function public_base(bool $fromRequest = false): string {
    // Adresse de la page de signature (dossier contenant api.php). Mémorisée uniquement depuis l'espace de gestion
    // connecté : un visiteur ne peut pas l'influencer via l'en-tête Host.
    if ($fromRequest && !empty($_SERVER['HTTP_HOST']) && PHP_SAPI !== 'cli') {
        $scheme = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https' ? 'https' : 'http';
        $host = strtolower(preg_replace('/[^A-Za-z0-9.:-]/', '', $_SERVER['HTTP_HOST']));
        $path = preg_replace('~[^A-Za-z0-9/._-]~', '', rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/')), '/'));
        $base = "$scheme://$host$path/";
        if (meta_get('public_base') !== $base) { meta_set('public_base', $base); meta_set('public_host', preg_replace('/:\d+$/', '', $host)); }
        return $base;
    }
    return meta_get('public_base') ?? '';
}
function sign_url(string $token): string { return public_base() . '#' . $token; }

function h(string $s): string { return htmlspecialchars($s, ENT_QUOTES, 'UTF-8'); }

/** E-mail HTML sobre : le bouton prend la place du lien s'il est seul dans son paragraphe, sinon il vient à la fin. */
function email_html(string $text, ?string $url, string $button, array $s): string {
    require_once __DIR__ . '/site.php'; $s = array_filter($s) + site_company(); // réglages jamais enregistrés : l'identité par défaut
    $btn = $url ? '<p style="margin:22px 0;text-align:center"><a href="' . h($url) . '" style="background:#e7b64a;color:#211608;text-decoration:none;padding:13px 26px;border-radius:10px;font-weight:600;display:inline-block">' . h($button) . '</a></p>' : '';
    $paras = '';
    foreach (preg_split('/\n\s*\n/', trim($text)) as $p) {
        if ($btn && trim($p) === $url) { $paras .= $btn; $btn = ''; continue; }
        $p = preg_replace('/ (?=[?!:;»€])|(?<=«) /u', "\u{a0}", h($p)); // jamais un « ? » seul en début de ligne
        $p = preg_replace('~(https?://[^\s<]+)~', '<a href="$1" style="color:#8a5a12">$1</a>', $p);
        $paras .= '<p style="margin:0 0 14px">' . nl2br($p) . '</p>';
    }
    $logo = public_base() ? public_base() . 'assets/img/logo.png' : '';
    $foot = h("{$s['forme']} {$s['raisonSociale']} – {$s['adresse']}, {$s['cp']} {$s['ville']}");
    return '<!DOCTYPE html><html lang="fr"><body style="margin:0;background:#f4f2ee;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1a1a1a">'
        . '<div style="max-width:560px;margin:0 auto;padding:24px 14px"><div style="background:#fff;border-radius:14px;padding:26px 24px;font-size:15px;line-height:1.55">'
        . ($logo ? '<p style="text-align:center;margin:0 0 18px"><img src="' . h($logo) . '" alt="CREANYX" width="150" style="max-width:150px"></p>' : '')
        . $paras . $btn . '</div><p style="font-size:12px;color:#5a5049;text-align:center;margin:14px 0 0">' . $foot . '</p></div></body></html>';
}

function snapshot_title(array $snap): string {
    $d = $snap['data'] ?? [];
    $kind = ($snap['kind'] ?? 'contrat') === 'avenant' ? 'Avenant n°' . ($snap['number'] ?? '') . ' au contrat' : 'Contrat de cession';
    return trim("$kind – " . ($d['presta']['titre'] ?? '') . ' – ' . ($snap['ref'] ?? ''), ' –');
}
function first_show_date(array $snap): ?string {
    $dates = array_filter($snap['data']['repr']['dates'] ?? [], fn($d) => is_string($d) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $d));
    sort($dates); return $dates[0] ?? null;
}
function date_fr(string $ymd): string {
    $m = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
    [$y, $mo, $d] = array_map('intval', explode('-', $ymd));
    return ($d === 1 ? '1er' : $d) . ' ' . $m[$mo - 1] . " $y";
}

/** Texte de relance automatique, adapté selon que le lien a déjà été ouvert. */
function reminder_text(array $sg, array $snap, array $s): array {
    $title = snapshot_title($snap);
    $first = first_show_date($snap);
    $hello = 'Bonjour' . (trim((string)$sg['name']) !== '' ? ' ' . trim((string)$sg['name']) : '') . ',';
    $what = ($snap['kind'] ?? 'contrat') === 'avenant' ? "l'avenant n°" . ($snap['number'] ?? '') . ' au contrat' : 'le contrat de cession';
    $about = '« ' . ($snap['data']['presta']['titre'] ?? '') . ' »' . ($first ? ' du ' . date_fr($first) : '');
    $body = $sg['viewed_at']
        ? "$hello\n\nVous avez consulté $what pour $about, mais il n'est pas encore signé.\n\nSi tout vous convient, vous pouvez le signer en ligne en quelques secondes. Si une modification est nécessaire, vous pouvez la demander directement depuis le lien."
        : "$hello\n\nJe me permets de vous relancer au sujet de $what pour $about, qui vous a été envoyé pour signature.\n\nVous pouvez le lire et le signer en ligne, puis télécharger votre exemplaire signé.";
    $body .= "\n\nBien cordialement,\n" . ($s['president'] ?? 'Louis CALMEAU') . "\n" . ($s['raisonSociale'] ?? 'CREANYX');
    return ["Rappel – $title", $body];
}

// ------------------------------------------------------------------ envoi au client et relances

/** Envoie le lien de signature à un signataire. $template peut contenir {lien} et {nom}. */
function send_sign_email(array $r, array $sg, string $subject, string $template, string $kind = 'envoi', array $opt = []): array {
    $s = settings_data();
    $url = sign_url($sg['token']);
    $name = trim((string)$sg['name']);
    $text = $name === '' ? str_replace([' {nom}', '{nom}'], '', $template) : str_replace('{nom}', $name, $template);
    $text = str_contains($text, '{lien}') ? str_replace('{lien}', $url, $text) : $text . "\n\n$url";
    $snap = json_decode($r['snapshot'], true) ?: [];
    $button = ($snap['kind'] ?? 'contrat') === 'avenant' ? "Lire et signer l'avenant" : 'Lire et signer le contrat';
    $res = send_mail([$sg['email']], $subject, $text, email_html($text, $url, $button, $s), $opt + [
        'replyTo' => smtp_config()['from'] ?: ($s['email'] ?? ''),
        'log' => ['contract_id' => $r['contract_id'], 'request_id' => $r['id'], 'signer_id' => $sg['id'], 'kind' => $kind],
    ]);
    if ($res['ok']) {
        if ($kind === 'relance') db()->prepare('UPDATE signers SET reminders = reminders + 1, last_reminder_at = ? WHERE id = ?')->execute([now(), $sg['id']]);
        else db()->prepare('UPDATE signers SET emailed_at = COALESCE(emailed_at, ?) WHERE id = ?')->execute([now(), $sg['id']]);
    }
    return $res;
}

/** L'outil n'écrit seul aux clients que de 8 h à 20 h, heure de Paris : une relance due à 23 h part à 8 h. */
function heure_envoi(?int $h = null): bool { $h ??= (int)(new DateTime('now', new DateTimeZone('Europe/Paris')))->format('G'); return $h >= 8 && $h < 20; }

/** Relances automatiques : à lancer par la tâche planifiée (cron.php) ou à l'ouverture de la vue d'ensemble. $force : demandées à la main. */
function run_reminders(bool $force = false): array {
    $cfg = reminder_config();
    $done = ['sent' => 0, 'failed' => 0];
    if (!$force && (!heure_envoi() || (meta_get('last_reminder_run') && strtotime(meta_get('last_reminder_run')) > time() - 3000))) return $done + ['skipped' => true];
    meta_set('last_reminder_run', now());
    if (!$cfg['actif'] || !public_base()) return $done;
    $db = db();
    $rows = $db->query("SELECT s.*, r.snapshot, r.contract_id, r.expires_at, r.id AS rid FROM signers s JOIN sign_requests r ON r.id = s.request_id
        WHERE r.status = 'en_attente' AND s.status = 'en_attente' AND s.emailed_at IS NOT NULL AND s.reminders < " . (int)$cfg['max'])->fetchAll();
    $s = settings_data();
    $today = gmdate('Y-m-d');
    foreach ($rows as $sg) {
        if ($sg['expires_at'] < now() || !filter_var($sg['email'], FILTER_VALIDATE_EMAIL)) continue;
        $snap = json_decode($sg['snapshot'], true) ?: [];
        $first = first_show_date($snap);
        if ($first && $first < $today) continue; // représentation passée : plus de relance
        $since = strtotime($sg['last_reminder_at'] ?: $sg['emailed_at']);
        $wait = ($sg['reminders'] ? $cfg['intervalle'] : $cfg['delai']) * 86400;
        if (time() - $since < $wait - 1800) continue;
        [$subject, $body] = reminder_text($sg, $snap, $s);
        $r = ['id' => $sg['rid'], 'contract_id' => $sg['contract_id'], 'snapshot' => $sg['snapshot']];
        $res = send_sign_email($r, $sg, $subject, $body . "\n\n{lien}", 'relance');
        $done[$res['ok'] ? 'sent' : 'failed']++;
    }
    // Documents PDF envoyés depuis la rubrique Signatures : mêmes réglages de relance.
    if (function_exists('esign_reminders')) {
        try { foreach (esign_reminders($cfg) as $k => $n) $done[$k] += $n; } catch (Throwable $e) { error_log('[crx] relances signatures: ' . $e->getMessage()); }
    }
    // Devis : à 3 puis 10 jours, arrêtées dès que le client répond.
    if (function_exists('devis_reminders')) {
        try { foreach (devis_reminders() as $k => $n) $done[$k] += $n; } catch (Throwable $e) { error_log('[crx] relances devis: ' . $e->getMessage()); }
    }
    return $done;
}

// ------------------------------------------------------------------ notifications à CREANYX

function send_notification(string $subject, string $body, array $log = []): void {
    $s = settings_data();
    $to = trim((string)($s['emailNotification'] ?? ''));
    if (!filter_var($to, FILTER_VALIDATE_EMAIL)) return;
    send_mail([$to], $subject, $body, null, ['log' => $log + ['kind' => 'notification']]);
}
function test_prefix(array $snap): string { return !empty($snap['data']['test']) ? '[TEST] ' : ''; }
function notify_signature(array $r, array $sg, bool $complete, int $done, int $total): void {
    $snap = json_decode($r['snapshot'], true) ?: [];
    $doc = ($snap['kind'] ?? 'contrat') === 'avenant' ? "L'avenant n°" . ($snap['number'] ?? '') . " au contrat {$snap['ref']}" : "Le contrat {$snap['ref']} (version {$r['version']})";
    $who = trim((string)$sg['name']) . ($sg['organisme'] ? " ({$sg['organisme']})" : '');
    $body = $complete
        ? "Bonne nouvelle : $doc est signé" . ($total > 1 ? " par l'ensemble des $total signataires" : " par $who") . ' (dernière signature le ' . date('d/m/Y à H:i') . ").\n\nLe PDF signé est disponible dans l'outil de gestion."
        : "$who vient de signer : $doc ($done signature" . ($done > 1 ? 's' : '') . " sur $total).\n\nEn attente des autres signataires.";
    send_notification(test_prefix($snap) . ($complete ? 'Signé' : "Signature $done/$total") . " – {$snap['ref']} – " . ($snap['data']['org']['nom'] ?? ''), $body,
        ['contract_id' => $r['contract_id'], 'request_id' => $r['id']]);
}
function notify_change(array $r, string $msg): void {
    $snap = json_decode($r['snapshot'], true) ?: [];
    send_notification(test_prefix($snap) . "Demande de modification – {$snap['ref']} – " . ($snap['data']['org']['nom'] ?? ''),
        "Le client demande une modification " . (($snap['kind'] ?? '') === 'avenant' ? "de l'avenant n°{$snap['number']} au contrat" : 'du contrat') . " {$snap['ref']} :\n\n$msg\n\nModifiez-le dans l'outil puis renvoyez-le pour signature.",
        ['contract_id' => $r['contract_id'], 'request_id' => $r['id']]);
}

/** Document signé par tous : chaque signataire reçoit le lien vers son exemplaire (consultable et téléchargeable). */
function send_signed_copies(array $r): void {
    if (!smtp_config()['configured'] || !public_base()) return;
    $snap = json_decode($r['snapshot'], true) ?: [];
    $s = settings_data();
    $what = ($snap['kind'] ?? 'contrat') === 'avenant' ? "l'avenant n°" . ($snap['number'] ?? '') . ' au contrat' : 'le contrat de cession';
    $first = first_show_date($snap);
    $about = '« ' . ($snap['data']['presta']['titre'] ?? '') . ' »' . ($first ? ' du ' . date_fr($first) : '');
    $st = db()->prepare('SELECT * FROM signers WHERE request_id = ? ORDER BY idx'); $st->execute([$r['id']]);
    foreach ($st->fetchAll() as $sg) {
        if (!filter_var($sg['email'], FILTER_VALIDATE_EMAIL)) continue;
        $name = trim((string)$sg['name']);
        $body = 'Bonjour' . ($name !== '' ? " $name" : '') . ",\n\nMerci ! $what pour $about est signé par toutes les parties.\n\n"
            . "Votre exemplaire signé, avec son certificat de signature, est disponible à tout moment depuis ce lien :\n\n{lien}\n\n"
            . "Bien cordialement,\n" . ($s['president'] ?? 'Louis CALMEAU') . "\n" . ($s['raisonSociale'] ?? 'CREANYX');
        $url = sign_url($sg['token']);
        $text = str_replace('{lien}', $url, $body);
        send_mail([$sg['email']], 'Signé – votre exemplaire – ' . snapshot_title($snap), $text,
            email_html($text, $url, 'Télécharger mon exemplaire signé', $s),
            ['replyTo' => smtp_config()['from'], 'log' => ['contract_id' => $r['contract_id'], 'request_id' => $r['id'], 'signer_id' => $sg['id'], 'kind' => 'confirmation']]);
    }
}
