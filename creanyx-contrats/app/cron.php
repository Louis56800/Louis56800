<?php
// Tâche planifiée : copie de la base, relances automatiques des signataires, archivage annuel, marchés publics et structures à contacter.
// Hostinger (hPanel → Avancé → Tâches Cron), toutes les heures. Le type « PHP » ajoute lui-même /usr/bin/php et le dossier du compte :
//   type « PHP »            :  domains/creanyx.fr/public_html/contrat/cron.php
//   type « Personnalisé »   :  /usr/bin/php <chemin complet>/public_html/contrat/cron.php
//   ou par URL              :  https://creanyx.fr/contrat/cron.php?k=<clé>   (clé dans Réglages → E-mails)

declare(strict_types=1);
ini_set('display_errors', '0');
require __DIR__ . '/lib/db.php';
require __DIR__ . '/lib/archive.php';
require __DIR__ . '/lib/mailer.php';
require __DIR__ . '/lib/esign.php';
require __DIR__ . '/lib/devis.php';
require __DIR__ . '/lib/veille.php';
require __DIR__ . '/lib/radar.php';
require __DIR__ . '/lib/pyro.php';

header('Content-Type: text/plain; charset=utf-8');
header('X-Robots-Tag: noindex, nofollow');
if (PHP_SAPI !== 'cli') {
    $key = meta_get('cron_key');
    if (!$key || !is_string($_GET['k'] ?? null) || !hash_equals($key, $_GET['k'])) { usleep(300000); http_response_code(404); exit('Introuvable.'); }
}
meta_set('last_cron', now());
// La copie d'abord, avant tout changement. Si elle échoue, « Aujourd'hui » le signale.
try { echo 'Copie de la base : ' . base_copier() . "\n"; meta_set('copie_erreur', null); }
catch (Throwable $e) { echo 'Copie de la base : ' . $e->getMessage() . "\n"; meta_set('copie_erreur', $e->getMessage()); }
$r = run_reminders();
echo 'Relances envoyées : ' . $r['sent'] . ($r['failed'] ? " (échecs : {$r['failed']})" : '') . "\n";
if (meta_get('last_archive_run') !== gmdate('Y-m-d') && class_exists('ZipArchive')) {
    try { echo 'Contrats archivés : ' . archive_run() . "\n"; } catch (Throwable $e) { echo 'Archivage : ' . $e->getMessage() . "\n"; }
}
try { $v = veille_run(); if (empty($v['skipped'])) echo 'Marchés publics : ' . count($v['nouveaux']) . " nouvel(s) avis\n"; } catch (Throwable $e) { echo 'Veille : ' . $e->getMessage() . "\n"; }
try { $n = pyro_reminders(); if ($n) echo "Pyrotechnie : $n rappel(s)\n"; } catch (Throwable $e) { echo 'Pyrotechnie : ' . $e->getMessage() . "\n"; }
// Données personnelles (politique de confidentialité) : demandes et devis non acceptés supprimés après 3 ans, adresse IP effacée après 30 jours.
try {
    $db = db();
    $n = $db->prepare("DELETE FROM leads WHERE created_at < ?"); $n->execute([gmdate('Y-m-d\TH:i:s\Z', strtotime('-3 years'))]);
    $db->prepare("UPDATE leads SET ip = '' WHERE ip != '' AND created_at < ?")->execute([gmdate('Y-m-d\TH:i:s\Z', strtotime('-30 days'))]);
    if ($n->rowCount()) echo 'Demandes de plus de 3 ans supprimées : ' . $n->rowCount() . "\n";
    $db->prepare("DELETE FROM quotes WHERE status <> 'accepte' AND updated_at < ?")->execute([gmdate('Y-m-d\TH:i:s\Z', strtotime('-3 years'))]);
} catch (Throwable $e) { echo 'Purge des demandes : ' . $e->getMessage() . "\n"; }
// En dernier, car plus long : registres publics, puis adresses e-mail (4 minutes par heure, les plus urgentes d'abord).
try {
    foreach (radar_run() as $k => $n) echo "À contacter ($k) : $n\n";
    $r = radar_chercher(240); if ($r['cherches']) echo "Adresses cherchées : {$r['cherches']}, trouvées : {$r['trouves']}, restantes : {$r['reste']}\n";
} catch (Throwable $e) { echo 'À contacter : ' . $e->getMessage() . "\n"; }
