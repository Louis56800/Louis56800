<?php
// Abonnement agenda (.ics) : https://creanyx.fr/contrat/agenda.php?k=<clé secrète>
// La clé se trouve (et se renouvelle) dans Réglages → Agenda.

declare(strict_types=1);
ini_set('display_errors', '0');
require __DIR__ . '/lib/db.php';
require __DIR__ . '/lib/agenda.php';

header('X-Robots-Tag: noindex, nofollow');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: private, max-age=300');
$key = meta_get('agenda_key');
if (!$key || !is_string($_GET['k'] ?? null) || !hash_equals($key, $_GET['k'])) {
    usleep(300000);
    http_response_code(404);
    header('Content-Type: text/plain; charset=utf-8');
    exit('Introuvable.');
}
header('Content-Type: text/calendar; charset=utf-8');
header('Content-Disposition: ' . (isset($_GET['dl']) ? 'attachment' : 'inline') . '; filename="creanyx-representations.ics"');
echo ics_build();
