<?php
// Copier en config.php pour la préproduction (preprod.creanyx.fr). Facultatif en production.
return [
    'lib' => '/home/VOTRE_COMPTE/domains/creanyx.fr/public_html/contrat/lib', // dossier lib de l'outil (même base de données)
    'noindex' => true,                                                      // préproduction : jamais indexée par Google
    // 'url' => 'https://creanyx.fr',                                       // adresse canonique, si différente
];
