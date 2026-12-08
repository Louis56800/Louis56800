<?php
// Téléchargement du PDF d'origine d'un document à signer (rubrique Signatures).
//   gestion connectée :      esign-file.php?f=<id du fichier>
//   signataire (son lien) :  esign-file.php?t=<jeton du signataire>&f=<id du fichier>   (envoi en cours ou signé uniquement)
// Le navigateur affiche le PDF (pdf.js) et reconstruit l'exemplaire signé (pdf-lib) ; l'empreinte SHA-256 est vérifiée côté client.

declare(strict_types=1);
ini_set('display_errors', '0');
require __DIR__ . '/lib/db.php';
require __DIR__ . '/lib/session.php';
require __DIR__ . '/lib/esign.php';

header('X-Robots-Tag: noindex, nofollow');
header('Referrer-Policy: no-referrer');
$deny = function (): never { usleep(300000); http_response_code(404); header('Content-Type: text/plain; charset=utf-8'); exit('Introuvable.'); };
$str = fn($k) => is_string($_GET[$k] ?? null) ? $_GET[$k] : '';

try {
    $s = db()->prepare('SELECT f.*, e.status AS env_status FROM esign_files f JOIN esign_envelopes e ON e.id = f.envelope_id WHERE f.id = ?');
    $s->execute([$str('f')]); $f = $s->fetch();
    if (!$f) $deny();
    if ($str('t') !== '') {
        $t = $str('t'); if (strlen($t) < 24 || strlen($t) > 100) $deny();
        $s = db()->prepare('SELECT envelope_id FROM esign_signers WHERE token = ? AND is_owner = 0'); $s->execute([$t]);
        if ($s->fetchColumn() !== $f['envelope_id'] || !in_array($f['env_status'], ['envoye', 'signe'], true)) $deny();
    } else {
        start_session();
        if (empty($_SESSION['auth'])) $deny();
        session_write_close();
    }
    $path = esign_path($f['id']);
    if (!is_file($path)) $deny();
    $ascii = preg_replace('/[^A-Za-z0-9 ._-]/', '_', iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $f['filename']) ?: 'document.pdf');
    header('Content-Type: application/pdf');
    header("Content-Disposition: inline; filename=\"$ascii\"");
    header('Content-Length: ' . filesize($path));
    header('Cache-Control: private, no-store');
    header('X-Content-Type-Options: nosniff');
    readfile($path);
} catch (Throwable $e) {
    error_log('[crx] esign-file: ' . $e->getMessage());
    http_response_code(500); exit('Erreur.');
}
