<?php
// Base de données SQLite (fichier unique), stockée hors du dossier public si possible.

declare(strict_types=1);

function data_dir(): string {
    $candidates = [
        dirname(__DIR__, 3) . '/creanyx-contrats-data', // à côté de public_html (inaccessible depuis le web)
        dirname(__DIR__) . '/data',                     // repli : dans le dossier, protégé par .htaccess
    ];
    foreach ($candidates as $dir) {
        if (is_dir($dir) && is_writable($dir)) {
            // Toujours protégé, même si le dossier se retrouve sous public_html (sous-domaine de préproduction…).
            if (!is_file("$dir/.htaccess")) @file_put_contents("$dir/.htaccess", "<IfModule mod_authz_core.c>\n  Require all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\n  Deny from all\n</IfModule>\n");
            return $dir;
        }
        if (!is_dir($dir) && is_writable(dirname($dir)) && @mkdir($dir, 0700, true)) {
            file_put_contents("$dir/.htaccess", "<IfModule mod_authz_core.c>\n  Require all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\n  Deny from all\n</IfModule>\n");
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
    upgrade($pdo);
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

SQL);
}

/** Évolutions du schéma, appliquées une seule fois (PRAGMA user_version). */
function upgrade(PDO $db): void {
    $v = (int)$db->query('PRAGMA user_version')->fetchColumn();
    if ($v < 2) {
        $cols = array_column($db->query('PRAGMA table_info(contracts)')->fetchAll(), 'name');
        if (!in_array('is_test', $cols, true)) $db->exec('ALTER TABLE contracts ADD COLUMN is_test INTEGER NOT NULL DEFAULT 0');
        $db->exec(<<<'SQL'
DROP TRIGGER IF EXISTS sr_no_update_signed;
DROP TRIGGER IF EXISTS sr_no_content_change;
DROP TRIGGER IF EXISTS sr_no_delete_signed;
DROP TRIGGER IF EXISTS c_no_delete_signed;
-- Une demande signée est figée.
CREATE TRIGGER sr_no_update_signed BEFORE UPDATE ON sign_requests WHEN OLD.status = 'signe'
BEGIN SELECT RAISE(ABORT, 'Une demande signée ne peut pas être modifiée.'); END;
CREATE TRIGGER sr_no_content_change BEFORE UPDATE ON sign_requests
WHEN NEW.snapshot IS NOT OLD.snapshot OR NEW.doc_hash IS NOT OLD.doc_hash OR NEW.token IS NOT OLD.token
BEGIN SELECT RAISE(ABORT, 'Le contenu envoyé à la signature ne peut pas être modifié.'); END;
-- Suppression d'une demande signée : interdite, sauf contrat de test ou archivage (copie vérifiée dans le ZIP).
CREATE TRIGGER sr_no_delete_signed BEFORE DELETE ON sign_requests
WHEN OLD.status = 'signe'
 AND EXISTS (SELECT 1 FROM contracts WHERE id = OLD.contract_id AND is_test = 0)
 AND NOT EXISTS (SELECT 1 FROM meta WHERE k = 'archiving' AND v = '1')
BEGIN SELECT RAISE(ABORT, 'Une demande signée ne peut pas être supprimée.'); END;
CREATE TRIGGER c_no_delete_signed BEFORE DELETE ON contracts
WHEN OLD.is_test = 0
 AND EXISTS (SELECT 1 FROM sign_requests WHERE contract_id = OLD.id AND status = 'signe')
 AND NOT EXISTS (SELECT 1 FROM meta WHERE k = 'archiving' AND v = '1')
BEGIN SELECT RAISE(ABORT, 'Un contrat signé ne peut pas être supprimé.'); END;
-- Un contrat réel signé ne peut pas devenir « test » (ce qui permettrait de le supprimer).
CREATE TRIGGER c_no_test_flip BEFORE UPDATE OF is_test ON contracts
WHEN NEW.is_test <> OLD.is_test AND EXISTS (SELECT 1 FROM sign_requests WHERE contract_id = OLD.id)
BEGIN SELECT RAISE(ABORT, 'Le mode test ne peut plus être changé après un envoi pour signature.'); END;
PRAGMA user_version = 2;
SQL);
    }
    if ($v < 3) {
        $db->beginTransaction();
        $cols = array_column($db->query('PRAGMA table_info(sign_requests)')->fetchAll(), 'name');
        if (!in_array('kind', $cols, true)) $db->exec("ALTER TABLE sign_requests ADD COLUMN kind TEXT NOT NULL DEFAULT 'contrat'");
        if (!in_array('amend_no', $cols, true)) $db->exec('ALTER TABLE sign_requests ADD COLUMN amend_no INTEGER');
        $db->exec(<<<'SQL'
-- Signataires d'une demande (plusieurs possibles : maire + régisseur, partenaire…), chacun avec son lien.
CREATE TABLE IF NOT EXISTS signers (
  id TEXT PRIMARY KEY, request_id TEXT NOT NULL REFERENCES sign_requests(id) ON DELETE CASCADE,
  idx INTEGER NOT NULL, token TEXT NOT NULL UNIQUE,
  name TEXT, quality TEXT, email TEXT, party TEXT NOT NULL DEFAULT 'organisateur', organisme TEXT,
  status TEXT NOT NULL DEFAULT 'en_attente' CHECK (status IN ('en_attente','signe')),
  viewed_at TEXT, signature_png TEXT, signed_at TEXT, signer_ip TEXT, signer_ua TEXT,
  emailed_at TEXT, reminders INTEGER NOT NULL DEFAULT 0, last_reminder_at TEXT
);
CREATE INDEX IF NOT EXISTS sg_request ON signers(request_id);
CREATE TABLE IF NOT EXISTS email_log (
  id INTEGER PRIMARY KEY, at TEXT NOT NULL, contract_id TEXT, request_id TEXT, signer_id TEXT,
  kind TEXT NOT NULL, to_addr TEXT, subject TEXT, ok INTEGER NOT NULL, error TEXT
);
CREATE INDEX IF NOT EXISTS el_contract ON email_log(contract_id);
DROP TRIGGER IF EXISTS sg_no_update_signed;
DROP TRIGGER IF EXISTS sg_no_delete_signed;
CREATE TRIGGER sg_no_update_signed BEFORE UPDATE ON signers WHEN OLD.status = 'signe'
BEGIN SELECT RAISE(ABORT, 'Une signature ne peut pas être modifiée.'); END;
CREATE TRIGGER sg_no_delete_signed BEFORE DELETE ON signers
WHEN OLD.status = 'signe'
 AND EXISTS (SELECT 1 FROM sign_requests r JOIN contracts c ON c.id = r.contract_id WHERE r.id = OLD.request_id AND c.is_test = 0)
 AND NOT EXISTS (SELECT 1 FROM meta WHERE k = 'archiving' AND v = '1')
BEGIN SELECT RAISE(ABORT, 'Une signature ne peut pas être supprimée.'); END;
SQL);
        // Reprise des demandes existantes (un seul signataire, champs intégrés à la demande).
        $ins = $db->prepare('INSERT OR IGNORE INTO signers(id, request_id, idx, token, name, quality, email, party, organisme, status, viewed_at, signature_png, signed_at, signer_ip, signer_ua)
            VALUES(?,?,0,?,?,?,?,?,?,?,?,?,?,?,?)');
        foreach ($db->query('SELECT * FROM sign_requests')->fetchAll() as $r) {
            $org = (json_decode($r['snapshot'], true) ?: [])['data']['org'] ?? [];
            $signed = $r['status'] === 'signe';
            $ins->execute([$r['id'], $r['id'], $r['token'],
                $signed ? $r['signer_name'] : ($org['representant'] ?? ''), $signed ? $r['signer_quality'] : ($org['qualite'] ?? ''),
                $signed ? $r['signer_email'] : ($org['email'] ?? ''), 'organisateur', $org['nom'] ?? '',
                $signed ? 'signe' : 'en_attente', $r['viewed_at'], $r['signature_png'], $r['signed_at'], $r['signer_ip'], $r['signer_ua']]);
        }
        $db->exec('PRAGMA user_version = 3');
        $db->commit();
    }
    if ($v < 4) {
        $db->exec(<<<'SQL'
-- Prestations (importées du site creanyx.fr ou saisies) : présentées dans les espaces programmateurs.
CREATE TABLE IF NOT EXISTS offers (
  id TEXT PRIMARY KEY, source TEXT NOT NULL DEFAULT 'manuel', wp_type TEXT, wp_id INTEGER,
  kind TEXT NOT NULL DEFAULT 'spectacle', title TEXT NOT NULL, url TEXT, categories TEXT NOT NULL DEFAULT '[]',
  summary TEXT NOT NULL DEFAULT '', features TEXT NOT NULL DEFAULT '[]', images TEXT NOT NULL DEFAULT '[]', videos TEXT NOT NULL DEFAULT '[]',
  extra TEXT NOT NULL DEFAULT '{}', hidden INTEGER NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0,
  imported_at TEXT, updated_at TEXT NOT NULL, UNIQUE (wp_type, wp_id)
);
-- Coffre-fort administratif : licences, assurance, Kbis, attestation de vigilance, fiches techniques…
CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, label TEXT NOT NULL, filename TEXT NOT NULL, mime TEXT NOT NULL,
  size INTEGER NOT NULL, sha256 TEXT NOT NULL, valid_until TEXT, share TEXT NOT NULL DEFAULT 'jamais',
  offer_id TEXT REFERENCES offers(id) ON DELETE SET NULL, created_at TEXT NOT NULL
);
-- Espaces programmateurs : sélection de prestations envoyée par lien privé.
CREATE TABLE IF NOT EXISTS showcases (
  id TEXT PRIMARY KEY, token TEXT NOT NULL UNIQUE, title TEXT NOT NULL, intro TEXT NOT NULL DEFAULT '',
  offers TEXT NOT NULL DEFAULT '[]', show_prices INTEGER NOT NULL DEFAULT 1, advice_id TEXT,
  created_at TEXT NOT NULL, expires_at TEXT, revoked INTEGER NOT NULL DEFAULT 0, last_view_at TEXT
);
CREATE TABLE IF NOT EXISTS showcase_views (
  showcase_id TEXT NOT NULL REFERENCES showcases(id) ON DELETE CASCADE, day TEXT NOT NULL, vh TEXT NOT NULL,
  PRIMARY KEY (showcase_id, day, vh)
);
CREATE TABLE IF NOT EXISTS leads (
  id TEXT PRIMARY KEY, showcase_id TEXT REFERENCES showcases(id) ON DELETE SET NULL, offer_id TEXT,
  org TEXT, name TEXT, email TEXT, phone TEXT, event_date TEXT, place TEXT, message TEXT,
  created_at TEXT NOT NULL, ip TEXT, handled INTEGER NOT NULL DEFAULT 0
);
PRAGMA user_version = 4;
SQL);
    }
    if ($v < 5) {
        $db->exec(<<<'SQL'
-- Résultats réels des mailings (saisis depuis Cybermailer) : recalent les chances de réussite des conseils.
CREATE TABLE IF NOT EXISTS campaigns (
  id TEXT PRIMARY KEY, action_id TEXT NOT NULL, sent_on TEXT NOT NULL, envoyes INTEGER NOT NULL, reponses INTEGER NOT NULL DEFAULT 0,
  devis INTEGER NOT NULL DEFAULT 0, contrats INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
);
PRAGMA user_version = 5;
SQL);
    }
    if ($v < 6) {
        // Signature électronique de documents PDF (module « Signatures »), voir lib/esign.php.
        require_once __DIR__ . '/esign.php';
        esign_schema($db);
        $db->exec('PRAGMA user_version = 6');
    }
    if ($v < 7) {
        // Outils : veille des marchés publics (lib/veille.php) et démarches pyrotechnie (lib/pyro.php).
        require_once __DIR__ . '/veille.php';
        require_once __DIR__ . '/pyro.php';
        veille_schema($db);
        pyro_schema($db);
        $db->exec('PRAGMA user_version = 7');
    }
    if ($v < 8) {
        // Site public creanyx.fr (pages en blocs, statistiques sans cookie, demandes de devis) : voir lib/site.php.
        require_once __DIR__ . '/site.php';
        site_schema($db);
        $db->exec('PRAGMA user_version = 8');
    }
    if ($v < 9) {
        // Location de matériel technique : fiches de départ reprises de l'ancien site.
        require_once __DIR__ . '/site.php';
        site_seed_gear($db);
        $db->exec('PRAGMA user_version = 9');
    }
    if ($v < 10) {
        // Matériel : prix de base au week-end, cautions, matériel lumière.
        require_once __DIR__ . '/site.php';
        site_gear_v10($db);
        $db->exec('PRAGMA user_version = 10');
    }
    if ($v < 11) {
        // Coquilles des textes de spectacles repris de l'ancien site.
        require_once __DIR__ . '/site.php';
        site_typos_v11($db);
        $db->exec('PRAGMA user_version = 11');
    }
    if ($v < 12) {
        // Adresse de la fiche Ankou corrigée (« anjou » sur l'ancien site).
        require_once __DIR__ . '/site.php';
        site_ankou_v12($db);
        $db->exec('PRAGMA user_version = 12');
    }
    if ($v < 13) {
        // Qui contacter, et quand (lib/radar.php). La veille des marchés passe aux 11 départements suivis : elle relit les 45 derniers jours.
        require_once __DIR__ . '/radar.php';
        radar_schema($db);
        // Envoi noté sans attendre les réponses : il ne compte dans les chances qu'une fois les résultats saisis.
        $db->exec('ALTER TABLE campaigns ADD COLUMN attente INTEGER NOT NULL DEFAULT 0');
        $c = json_decode((string)$db->query("SELECT v FROM meta WHERE k = 'veille_cfg'")->fetchColumn(), true);
        if ($c) $db->prepare("UPDATE meta SET v = ? WHERE k = 'veille_cfg'")->execute([json_encode(['departements' => array_map('strval', array_keys(VEILLE_DEPS))] + $c, JSON_UNESCAPED_UNICODE)]);
        $db->exec("DELETE FROM meta WHERE k = 'veille_last_run'");
        $db->exec('PRAGMA user_version = 13');
    }
    if ($v < 14) {
        // Devis : LFM, MANAS et Flavio Cipriano partent d'Île-de-France, pas du siège.
        require_once __DIR__ . '/site.php';
        site_depart_v14($db);
        $db->exec('PRAGMA user_version = 14');
    }
    if ($v < 15) {
        // Suivi des ventes : devis acceptés en ligne (lib/devis.php).
        require_once __DIR__ . '/devis.php';
        devis_schema($db);
        $db->exec('PRAGMA user_version = 15');
    }
    if ($v < 16) {
        // Site « L'affiche » : couleurs et cadrages des affiches, ordre du catalogue, coquilles restantes.
        require_once __DIR__ . '/site.php';
        site_affiches_v16($db);
        site_typos_v11($db);
        $db->exec('PRAGMA user_version = 16');
    }
    if ($v < 17) {
        // Coût d'une date, contrôle avant spectacle, facture : à part de « data », qui part chez le client.
        foreach (['contracts', 'quotes'] as $t)
            if (!in_array('interne', $db->query("PRAGMA table_info($t)")->fetchAll(PDO::FETCH_COLUMN, 1), true)) $db->exec("ALTER TABLE $t ADD COLUMN interne TEXT NOT NULL DEFAULT '{}'");
        $db->exec('PRAGMA user_version = 17');
    }
    if ($v < 18) {
        // Espace privé de chaque compagnie produite par CREANYX.
        require_once __DIR__ . '/suite.php';
        compagnies_schema($db);
        $db->exec('PRAGMA user_version = 18');
    }
}

function now(): string { return gmdate('Y-m-d\TH:i:s\Z'); }
function uuid4(): string {
    $b = random_bytes(16); $b[6] = chr(ord($b[6]) & 0x0f | 0x40); $b[8] = chr(ord($b[8]) & 0x3f | 0x80);
    return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($b), 4));
}
function settings_data(): array {
    $v = db()->query('SELECT data FROM settings WHERE id = 1')->fetchColumn();
    return $v ? (json_decode($v, true) ?: []) : [];
}
/** Clé secrète générée à la demande (agenda, tâche planifiée). */
function meta_secret(string $k, bool $renew = false): string {
    $v = meta_get($k);
    if (!$v || $renew) { $v = rtrim(strtr(base64_encode(random_bytes(24)), '+/', '-_'), '='); meta_set($k, $v); }
    return $v;
}

function meta_get(string $k): ?string {
    $s = db()->prepare('SELECT v FROM meta WHERE k = ?'); $s->execute([$k]);
    $v = $s->fetchColumn(); return $v === false ? null : $v;
}
function meta_set(string $k, ?string $v): void {
    db()->prepare('INSERT INTO meta(k, v) VALUES(?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v')->execute([$k, $v]);
}
