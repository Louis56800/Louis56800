<?php
// Base de données SQLite (fichier unique), stockée hors du dossier public si possible.

declare(strict_types=1);

function data_dir(): string {
    $candidates = [
        dirname(__DIR__, 3) . '/creanyx-contrats-data', // à côté de public_html (inaccessible depuis le web)
        dirname(__DIR__) . '/data',                     // repli : dans le dossier, protégé par .htaccess
    ];
    foreach ($candidates as $dir) {
        if (is_dir($dir) && is_writable($dir)) return $dir;
        if (!is_dir($dir) && is_writable(dirname($dir)) && @mkdir($dir, 0700, true)) {
            if (str_ends_with($dir, '/data')) file_put_contents("$dir/.htaccess", "<IfModule mod_authz_core.c>\n  Require all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\n  Deny from all\n</IfModule>\n");
            return $dir;
        }
    }
    throw new RuntimeException('Aucun dossier inscriptible pour la base de données.');
}

function db(): PDO {
    static $pdo = null;
    if ($pdo) return $pdo;
    $pdo = new PDO('sqlite:' . data_dir() . '/contrats.sqlite', null, null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
    $pdo->exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
    migrate($pdo);
    return $pdo;
}

function migrate(PDO $db): void {
    $db->exec(<<<'SQL'
CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY CHECK (id = 1), data TEXT NOT NULL, updated_at TEXT);
CREATE TABLE IF NOT EXISTS passkeys (
  id TEXT PRIMARY KEY, name TEXT, public_key TEXT NOT NULL, sign_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, last_used_at TEXT
);
CREATE TABLE IF NOT EXISTS recovery_codes (id INTEGER PRIMARY KEY, code_hash TEXT NOT NULL, used_at TEXT);
CREATE TABLE IF NOT EXISTS login_attempts (id INTEGER PRIMARY KEY, ip TEXT, at INTEGER NOT NULL, ok INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS contracts (
  id TEXT PRIMARY KEY, ref TEXT, status TEXT NOT NULL DEFAULT 'brouillon', version INTEGER NOT NULL DEFAULT 1,
  data TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sign_requests (
  id TEXT PRIMARY KEY, contract_id TEXT NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE, version INTEGER NOT NULL, snapshot TEXT NOT NULL, doc_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'en_attente' CHECK (status IN ('en_attente','signe','revoque')),
  created_at TEXT NOT NULL, expires_at TEXT NOT NULL, viewed_at TEXT,
  signer_name TEXT, signer_quality TEXT, signer_email TEXT, signature_png TEXT, signed_at TEXT, signer_ip TEXT, signer_ua TEXT
);
CREATE INDEX IF NOT EXISTS sr_contract ON sign_requests(contract_id);
CREATE TABLE IF NOT EXISTS change_requests (
  id TEXT PRIMARY KEY, contract_id TEXT NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  request_id TEXT, author TEXT, message TEXT NOT NULL, handled INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS cr_contract ON change_requests(contract_id);

-- Une demande signée est figée et indestructible.
CREATE TRIGGER IF NOT EXISTS sr_no_update_signed BEFORE UPDATE ON sign_requests WHEN OLD.status = 'signe'
BEGIN SELECT RAISE(ABORT, 'Une demande signée ne peut pas être modifiée.'); END;
CREATE TRIGGER IF NOT EXISTS sr_no_content_change BEFORE UPDATE ON sign_requests
WHEN NEW.snapshot IS NOT OLD.snapshot OR NEW.doc_hash IS NOT OLD.doc_hash OR NEW.token IS NOT OLD.token
BEGIN SELECT RAISE(ABORT, 'Le contenu envoyé à la signature ne peut pas être modifié.'); END;
CREATE TRIGGER IF NOT EXISTS sr_no_delete_signed BEFORE DELETE ON sign_requests WHEN OLD.status = 'signe'
BEGIN SELECT RAISE(ABORT, 'Une demande signée ne peut pas être supprimée.'); END;
CREATE TRIGGER IF NOT EXISTS c_no_delete_signed BEFORE DELETE ON contracts
WHEN EXISTS (SELECT 1 FROM sign_requests WHERE contract_id = OLD.id AND status = 'signe')
BEGIN SELECT RAISE(ABORT, 'Un contrat signé ne peut pas être supprimé.'); END;
SQL);
}

function meta_get(string $k): ?string {
    $s = db()->prepare('SELECT v FROM meta WHERE k = ?'); $s->execute([$k]);
    $v = $s->fetchColumn(); return $v === false ? null : $v;
}
function meta_set(string $k, ?string $v): void {
    db()->prepare('INSERT INTO meta(k, v) VALUES(?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v')->execute([$k, $v]);
}
