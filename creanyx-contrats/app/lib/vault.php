<?php
// Coffre-fort administratif : documents de la société (licences, assurance, Kbis, vigilance URSSAF, fiches techniques…),
// alertes d'échéance et mise à disposition des clients (page de signature, espace programmateur).

declare(strict_types=1);

const VIGILANCE_SEUIL = 5000; // € HT : le client doit obtenir l'attestation de vigilance (code du travail, art. L8222-1 et D8222-5)
const DOC_MAX_BYTES = 15 * 1024 * 1024;

/** Types de documents : durée de validité par défaut (mois), alerte (jours avant échéance), partage par défaut. */
function doc_kinds(): array {
    return [
        'licence' => ['label' => "Licences d'entrepreneur de spectacles", 'mois' => 60, 'alerte' => 365, 'share' => 'jamais',
            'aide' => 'Valables 5 ans : renouvellement à demander bien avant l\'échéance (délai d\'instruction).'],
        'assurance' => ['label' => 'Attestation d\'assurance responsabilité civile', 'mois' => 12, 'alerte' => 30, 'share' => 'toujours',
            'aide' => 'Demandée par la plupart des organisateurs : jointe à tous les contrats.'],
        'vigilance' => ['label' => 'Attestation de vigilance URSSAF', 'mois' => 6, 'alerte' => 15, 'share' => 'seuil',
            'aide' => 'Obligatoire pour les contrats d\'au moins 5 000 € HT (à la signature puis tous les 6 mois) : téléchargeable sur urssaf.fr.'],
        'kbis' => ['label' => 'Extrait Kbis', 'mois' => 3, 'alerte' => 0, 'share' => 'seuil',
            'aide' => 'Accepté s\'il date de moins de 3 mois : à renouveler quand un client le demande.'],
        'fiche_technique' => ['label' => 'Fiche technique', 'mois' => 0, 'alerte' => 0, 'share' => 'offre',
            'aide' => 'Rattachée à une prestation : jointe aux contrats de cette prestation et à l\'espace programmateur.'],
        'pyro_certificat' => ['label' => 'Certificat de qualification F4/T2 (artificier)', 'mois' => 0, 'alerte' => 90, 'share' => 'jamais',
            'aide' => 'Un par artificier (responsable de la mise en œuvre et équipe) : à transmettre à la préfecture au plus tard 5 jours avant chaque tir.'],
        'pyro_agrement' => ['label' => 'Agrément préfectoral (mise en œuvre F4/T2)', 'mois' => 0, 'alerte' => 90, 'share' => 'jamais',
            'aide' => 'Indiquez la date de fin de validité : alerte 3 mois avant.'],
        'pyro_cst' => ['label' => 'Conseiller à la sécurité transport (matières dangereuses)', 'mois' => 0, 'alerte' => 60, 'share' => 'jamais',
            'aide' => 'Certificat ou déclaration annuelle, si vous y êtes soumis.'],
        'rib' => ['label' => 'RIB', 'mois' => 0, 'alerte' => 0, 'share' => 'jamais', 'aide' => ''],
        'autre' => ['label' => 'Autre document', 'mois' => 0, 'alerte' => 0, 'share' => 'jamais', 'aide' => ''],
    ];
}
const DOC_SHARES = ['jamais' => 'Jamais', 'toujours' => 'Joint à tous les contrats', 'seuil' => 'Joint aux contrats d\'au moins 5 000 €', 'offre' => 'Avec la prestation liée'];

function docs_dir(): string {
    $d = data_dir() . '/documents';
    if (!is_dir($d)) { mkdir($d, 0700, true); file_put_contents("$d/.htaccess", "Require all denied\n"); }
    return $d;
}
function doc_path(array $d): string { return docs_dir() . '/' . preg_replace('/[^a-f0-9-]/', '', $d['id']); }

function doc_sniff(string $bin): ?string {
    if (str_starts_with($bin, '%PDF-')) return 'application/pdf';
    if (str_starts_with($bin, "\x89PNG\r\n\x1a\n")) return 'image/png';
    if (str_starts_with($bin, "\xFF\xD8\xFF")) return 'image/jpeg';
    if (str_starts_with($bin, 'RIFF') && substr($bin, 8, 4) === 'WEBP') return 'image/webp';
    return null;
}

function doc_store(array $in): array {
    $kinds = doc_kinds();
    $kind = (string)($in['kind'] ?? '');
    if (!isset($kinds[$kind])) throw new RuntimeException('Type de document inconnu.');
    $b64 = (string)($in['content'] ?? '');
    if (str_contains($b64, ',')) $b64 = substr($b64, strpos($b64, ',') + 1);
    $bin = base64_decode($b64, true);
    if ($bin === false || $bin === '') throw new RuntimeException('Fichier illisible.');
    if (strlen($bin) > DOC_MAX_BYTES) throw new RuntimeException('Fichier trop volumineux (15 Mo maximum).');
    $mime = doc_sniff($bin);
    if (!$mime) throw new RuntimeException('Format non accepté : PDF, JPEG, PNG ou WebP uniquement.');
    $row = [
        'id' => uuid4(), 'kind' => $kind,
        'label' => mb_substr(trim((string)($in['label'] ?? '')) ?: $kinds[$kind]['label'], 0, 160),
        'filename' => mb_substr(preg_replace('/[^\p{L}\p{N} ._()-]/u', '_', (string)($in['filename'] ?? 'document')) ?: 'document', 0, 120),
        'mime' => $mime, 'size' => strlen($bin), 'sha256' => hash('sha256', $bin),
        'valid_until' => doc_date($in['valid_until'] ?? null), 'share' => doc_share($in['share'] ?? $kinds[$kind]['share']),
        'offer_id' => doc_offer($in['offer_id'] ?? null), 'created_at' => now(),
    ];
    if (file_put_contents(doc_path($row), $bin, LOCK_EX) === false) throw new RuntimeException('Enregistrement du fichier impossible.');
    @chmod(doc_path($row), 0600);
    db()->prepare('INSERT INTO documents(id, kind, label, filename, mime, size, sha256, valid_until, share, offer_id, created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
        ->execute(array_values($row));
    return $row;
}
function doc_date($v): ?string {
    $v = trim((string)$v);
    if ($v === '') return null;
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $v) || !checkdate((int)substr($v, 5, 2), (int)substr($v, 8, 2), (int)substr($v, 0, 4))) throw new RuntimeException('Date de validité invalide.');
    return $v;
}
function doc_share($v): string { $v = (string)$v; if (!isset(DOC_SHARES[$v])) throw new RuntimeException('Mode de partage invalide.'); return $v; }
function doc_offer($v): ?string {
    $v = trim((string)$v);
    if ($v === '') return null;
    $s = db()->prepare('SELECT id FROM offers WHERE id = ?'); $s->execute([$v]);
    if (!$s->fetchColumn()) throw new RuntimeException('Prestation introuvable.');
    return $v;
}
function doc_update(string $id, array $in): void {
    $d = doc_get($id); if (!$d) throw new RuntimeException('Document introuvable.');
    db()->prepare('UPDATE documents SET label = ?, valid_until = ?, share = ?, offer_id = ? WHERE id = ?')->execute([
        mb_substr(trim((string)($in['label'] ?? $d['label'])) ?: $d['label'], 0, 160),
        array_key_exists('valid_until', $in) ? doc_date($in['valid_until']) : $d['valid_until'],
        array_key_exists('share', $in) ? doc_share($in['share']) : $d['share'],
        array_key_exists('offer_id', $in) ? doc_offer($in['offer_id']) : $d['offer_id'], $id]);
}
function doc_delete(string $id): void {
    $d = doc_get($id); if (!$d) return;
    db()->prepare('DELETE FROM documents WHERE id = ?')->execute([$id]);
    @unlink(doc_path($d));
}
function doc_get(string $id): ?array {
    $s = db()->prepare('SELECT * FROM documents WHERE id = ?'); $s->execute([$id]);
    return $s->fetch() ?: null;
}
function docs_all(): array { return db()->query('SELECT * FROM documents ORDER BY kind, created_at DESC')->fetchAll(); }

/** Document en vigueur de chaque type « unique » (le plus récent) + toutes les fiches techniques et documents divers. */
function docs_current(): array {
    $cur = [];
    foreach (docs_all() as $d) {
        if (in_array($d['kind'], ['fiche_technique', 'autre', 'rib'], true)) { $cur[] = $d; continue; }
        if (!isset($cur[$d['kind']])) $cur[$d['kind']] = $d;
    }
    return array_values($cur);
}
function doc_expired(array $d): bool { return $d['valid_until'] !== null && $d['valid_until'] < gmdate('Y-m-d'); }
function doc_days_left(array $d): ?int {
    if ($d['valid_until'] === null) return null;
    return (int)floor((strtotime($d['valid_until'] . 'T12:00:00Z') - time()) / 86400);
}

/** Alertes d'échéance pour la vue d'ensemble. */
function docs_alerts(): array {
    $kinds = doc_kinds(); $out = []; $have = [];
    foreach (docs_current() as $d) {
        $have[$d['kind']] = true;
        $k = $kinds[$d['kind']] ?? null; if (!$k) continue;
        $left = doc_days_left($d); if ($left === null) continue;
        if ($left < 0) {
            $lvl = in_array($d['kind'], ['licence', 'assurance', 'vigilance'], true) ? 'critical' : 'info';
            $out[] = ['lvl' => $lvl, 'kind' => $d['kind'], 'label' => $d['label'], 'days' => $left, 't' => "{$d['label']} expiré(e) depuis " . (-$left) . ' jour(s)'];
        } elseif ($k['alerte'] > 0 && $left <= $k['alerte']) {
            $out[] = ['lvl' => $left <= 30 ? 'warning' : 'info', 'kind' => $d['kind'], 'label' => $d['label'], 'days' => $left, 't' => "{$d['label']} : échéance dans $left jour(s)"];
        }
    }
    foreach (['assurance', 'vigilance', 'licence'] as $k) if (empty($have[$k]))
        $out[] = ['lvl' => 'info', 'kind' => $k, 'label' => $kinds[$k]['label'], 'days' => null, 't' => "À ajouter au coffre-fort : {$kinds[$k]['label']}"];
    return $out;
}

/** Documents mis à disposition d'un client sur sa page de signature (jamais un document expiré). */
function docs_for_snapshot(array $snap): array {
    $data = $snap['data'] ?? [];
    $montant = is_numeric($data['prix']['montant'] ?? null) ? (float)$data['prix']['montant'] : 0;
    $offer = (string)($data['presta']['offerId'] ?? '');
    return array_values(array_filter(docs_current(), function ($d) use ($montant, $offer) {
        if (doc_expired($d)) return false;
        return match ($d['share']) {
            'toujours' => true,
            'seuil' => $montant >= VIGILANCE_SEUIL,
            'offre' => $offer !== '' && $d['offer_id'] === $offer,
            default => false,
        };
    }));
}
/** Fiches techniques des prestations présentées dans un espace programmateur. */
function docs_for_offers(array $offerIds): array {
    return array_values(array_filter(docs_current(), fn($d) => $d['kind'] === 'fiche_technique' && $d['share'] !== 'jamais'
        && $d['offer_id'] && in_array($d['offer_id'], $offerIds, true) && !doc_expired($d)));
}
function doc_public(array $d): array { return ['id' => $d['id'], 'kind' => $d['kind'], 'label' => $d['label'], 'mime' => $d['mime'], 'size' => (int)$d['size'], 'valid_until' => $d['valid_until']]; }

function doc_send(array $d): never {
    $path = doc_path($d);
    if (!is_file($path)) { http_response_code(404); exit('Document introuvable.'); }
    $ext = ['application/pdf' => 'pdf', 'image/png' => 'png', 'image/jpeg' => 'jpg', 'image/webp' => 'webp'][$d['mime']] ?? 'bin';
    $name = preg_replace('/\.[A-Za-z0-9]{2,4}$/', '', $d['label']) . ".$ext";
    $ascii = preg_replace('/[^A-Za-z0-9 ._-]/', '_', iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $name) ?: 'document');
    header('Content-Type: ' . $d['mime']);
    header("Content-Disposition: inline; filename=\"$ascii\"; filename*=UTF-8''" . rawurlencode($name));
    header('Content-Length: ' . filesize($path));
    header('Cache-Control: private, no-store');
    header('X-Content-Type-Options: nosniff');
    header('X-Robots-Tag: noindex, nofollow');
    readfile($path); exit;
}
