<?php
// Téléchargement d'un document du coffre-fort.
//   gestion connectée :           doc.php?d=<id>
//   client (page de signature) :  doc.php?t=<jeton du signataire>&d=<id>   (seulement les documents joints à son contrat)
//   espace programmateur :        doc.php?p=<jeton de l'espace>&d=<id>     (seulement les fiches techniques présentées)

declare(strict_types=1);
ini_set('display_errors', '0');
require __DIR__ . '/lib/db.php';
require __DIR__ . '/lib/session.php';
require __DIR__ . '/lib/vault.php';

header('X-Robots-Tag: noindex, nofollow');
header('Referrer-Policy: no-referrer');
$deny = function (): never { usleep(300000); http_response_code(404); header('Content-Type: text/plain; charset=utf-8'); exit('Introuvable.'); };
$str = fn($k) => is_string($_GET[$k] ?? null) ? $_GET[$k] : '';

try {
    $d = doc_get($str('d'));
    if (!$d) $deny();
    $allowed = [];
    if ($str('t') !== '') {
        $t = $str('t'); if (strlen($t) < 24 || strlen($t) > 100) $deny();
        $s = db()->prepare('SELECT r.snapshot, r.status, r.expires_at FROM signers s JOIN sign_requests r ON r.id = s.request_id WHERE s.token = ?');
        $s->execute([$t]); $r = $s->fetch();
        if (!$r || $r['status'] === 'revoque') $deny();
        $allowed = array_column(docs_for_snapshot(json_decode($r['snapshot'], true) ?: []), 'id');
    } elseif ($str('p') !== '') {
        $t = $str('p'); if (strlen($t) < 24 || strlen($t) > 100) $deny();
        $s = db()->prepare('SELECT offers FROM showcases WHERE token = ? AND revoked = 0 AND (expires_at IS NULL OR expires_at > ?)');
        $s->execute([$t, now()]); $sc = $s->fetchColumn();
        if ($sc === false) $deny();
        $allowed = array_column(docs_for_offers(json_decode($sc, true) ?: []), 'id');
    } else {
        start_session();
        if (empty($_SESSION['auth'])) $deny();
        session_write_close();
        $allowed = [$d['id']];
    }
    if (!in_array($d['id'], $allowed, true)) $deny();
    doc_send($d);
} catch (Throwable $e) {
    error_log('[crx] doc: ' . $e->getMessage());
    http_response_code(500); exit('Erreur.');
}
