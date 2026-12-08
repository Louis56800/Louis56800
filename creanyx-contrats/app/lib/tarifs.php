<?php
// Tarifs minimum de la paie (Movinmotion) : salaires minimaux bruts de la convention collective du spectacle vivant privé
// (IDCC 3090), annexe 4 « Producteurs ou diffuseurs de spectacles en tournée ».
// Source : avenant « salaires » applicable au 1er septembre 2026 (grille relue ligne à ligne).
// À METTRE À JOUR à chaque nouvel avenant « salaires » (en général signé l'été, applicable en septembre) :
// changer TARIFS_VERSION et les montants ci-dessous. L'outil alerte 13 mois après la date d'effet.
declare(strict_types=1);

const TARIFS_VERSION = '2026-09-01';

function tarifs_grille(): array {
    return [
        'version' => TARIFS_VERSION,
        'convention' => 'Convention collective nationale des entreprises du secteur privé du spectacle vivant (IDCC 3090)',
        'annexe' => 'Annexe 4 – Producteurs ou diffuseurs de spectacles en tournée',
        'avenant' => 'Avenant « salaires » : salaires minimaux applicables au 1er septembre 2026',
        'liens' => [
            ['t' => 'Convention collective sur Légifrance (texte, annexes et accords de salaires)', 'u' => 'https://www.legifrance.gouv.fr/conv_coll/id/KALICONT000028157262'],
            ['t' => 'Code du travail numérique : votre convention collective', 'u' => 'https://code.travail.gouv.fr/convention-collective/3090-spectacle-vivant-entreprises-du-secteur-prive'],
        ],
        'smic' => ['horaire' => 12.51, 'depuis' => '2026-12-01', 'texte' => 'Décret n° 2026-1082 du 25 novembre 2026'],
        'heuresTech' => 8,   // journée de technicien
        'heuresCachet' => 12, // un cachet d'artiste compte pour 12 heures (assurance chômage des intermittents)
        // Techniciens en tournée : salaire horaire brut minimum (35 h hebdo) et mensuel.
        'techniciens' => [
            ['id' => 'cadre2', 'niveau' => 'Cadre (groupe 2)', 'horaire' => 20.57, 'mensuel' => 3119.85,
                'emplois' => 'Directeur(trice) technique, régisseur(euse) général(e), concepteur(trice) lumière / du son, ingénieur(e) du son, scénographe, chef costumier(ière)…'],
            ['id' => 'maitrise', 'niveau' => 'Agent de maîtrise', 'horaire' => 17.54, 'mensuel' => 2660.29, 'pyro' => true,
                'emplois' => 'Régisseur(euse), régisseur(euse) son / lumière / plateau, concepteur(trice) artificier(ière), conseiller(ière) technique effets spéciaux, chef électricien(ne), pupitreur(euse)…'],
            ['id' => 'emp1', 'niveau' => 'Employé qualifié (groupe 1)', 'horaire' => 15.13, 'mensuel' => 2294.77, 'pyro' => true,
                'emplois' => 'Artificier(ière), technicien(ne) de pyrotechnie, technicien(ne) effets spéciaux, technicien(ne) son / lumière, électricien(ne), accessoiriste, machiniste, costumier(ière) en tournée, maquilleur(euse)…'],
            ['id' => 'emp2', 'niveau' => 'Employé qualifié (groupe 2)', 'horaire' => 13.92, 'mensuel' => 2111.25,
                'emplois' => 'Technicien(ne) de plateau, poursuiteur(euse), habilleur(euse)-couturier(ière), agent(e) de sécurité, chauffeur(euse), cariste…'],
        ],
        // Artistes en tournée : cachet brut minimum par représentation, selon le nombre de représentations dans le mois.
        'artistes' => [
            ['titre' => "Art dramatique, lyrique, chorégraphique, marionnettes, music-hall, cirque",
                'cols' => ['1 à 7', '8 à 11', '12 à 15', '16 et plus'],
                'lignes' => [
                    ['Artiste dramatique – rôle principal', [200.88, 182.22, 163.33, 141.50]],
                    ['Artiste dramatique – rôle de plus de 100 lignes', [179.41, 159.23, 143.36, 111.55]],
                    ['Artiste dramatique – rôle de 1 à 100 lignes', [134.71, 119.88, 109.26, 98.20]],
                    ['Figurant(e)', [111.63, 105.42, 99.70, 92.10]],
                    ['Diseur(euse), conteur(euse)', [179.41, 159.23, 143.36, 111.55]],
                    ['Artiste lyrique – 1er rôle', [223.29, 205.29, 186.08, 156.50]],
                    ['Artiste lyrique – second rôle', [179.41, 159.23, 143.36, 111.55]],
                    ['Artiste des chœurs', [123.73, 111.63, 101.22, 90.00]],
                    ['Danseur(euse) soliste', [200.88, 182.22, 163.33, 141.50]],
                    ['Danseur(euse) du ballet', [148.19, 131.85, 120.14, 107.55]],
                    ['Marionnettiste', [137.57, 122.48, 111.57, 100.18]],
                    ['Artiste de music-hall, illusionniste, numéro visuel', [223.29, 205.29, 186.08, 156.50]],
                    ['1er(re) assistant(e) des attractions', [123.73, 111.63, 101.22, 98.09]],
                    ['Autre assistant(e)', [111.33, 98.26, 95.04, 93.10]],
                    ['Artiste de cirque (dans un spectacle dramatique, lyrique, chorégraphique ou de variétés)', [132.08, 120.53, 109.26, 98.20]],
                ]],
            ['titre' => 'Variétés / concerts – salles de moins de 300 places, premières parties, spectacles promotionnels',
                'cols' => ['1 à 7', '8 à 11', '12 à 15', '16 et plus'],
                'lignes' => [
                    ['Chanteur(euse) soliste, groupe d\'artistes solistes, choriste, danseur(euse)', [122.25, 111.30, 100.93, 92.45]],
                ]],
            ['titre' => 'Variétés / concerts – autres salles',
                'cols' => ['1 à 7', '8 à 11', '12 à 15', '16 et plus'],
                'lignes' => [
                    ['Chanteur(euse) soliste', [179.41, 159.23, 143.35, 127.81]],
                    ['Groupe constitué d\'artistes solistes', [159.23, 141.82, 128.20, 117.76]],
                    ['Choriste', [125.92, 112.03, 102.77, 94.79]],
                    ['Danseur(euse)', [125.92, 112.03, 102.77, 94.79]],
                ]],
            ['titre' => 'Musicien(ne)s',
                'cols' => ['moins de 8', '8 à 15', '16 et plus'],
                'lignes' => [
                    ['Petites salles (environ 300 places) ou première partie de 45 min maximum', [124.64, 108.91, null]],
                    ['Autres salles', [180.87, 159.01, 139.96]],
                ]],
        ],
        'repetition' => ['montant' => 95.76, 't' => 'Cachet de répétition (un ou deux services de 4 heures dans la même journée)'],
        'defraiement' => ['jour' => 107.58, 'chambre' => 71.33, 'repas' => 18.12, 't' => 'Défraiement par jour de tournée (artistes, techniciens, administratifs)'],
    ];
}

/** Coefficients brut → net et brut → coût employeur, calés si possible sur un vrai bulletin Movinmotion. */
function tarifs_coefs(): array {
    $def = [
        'artiste' => ['net' => 0.77, 'cout' => 1.60, 'source' => 'defaut'],
        'technicien' => ['net' => 0.77, 'cout' => 1.60, 'source' => 'defaut'],
    ];
    $saved = json_decode((string)meta_get('tarifs_coefs'), true);
    if (!is_array($saved)) return $def;
    foreach ($def as $k => $v) if (isset($saved[$k]['net'], $saved[$k]['cout'])) $def[$k] = $saved[$k] + $v;
    return $def;
}

/** Enregistre les coefficients d'après un bulletin : brut, net à payer, coût total employeur. */
function tarifs_coefs_save(array $in): array {
    $coefs = tarifs_coefs();
    $type = ($in['type'] ?? '') === 'technicien' ? 'technicien' : 'artiste';
    if (!empty($in['reset'])) { $coefs[$type] = ['net' => 0.77, 'cout' => 1.60, 'source' => 'defaut']; }
    else {
        $brut = (float)str_replace([',', ' '], ['.', ''], (string)($in['brut'] ?? ''));
        $net = (float)str_replace([',', ' '], ['.', ''], (string)($in['net'] ?? ''));
        $cout = (float)str_replace([',', ' '], ['.', ''], (string)($in['cout'] ?? ''));
        if ($brut <= 0 || $net <= 0 || $cout <= 0) throw new RuntimeException('Indiquez le brut, le net et le coût total du bulletin.');
        if ($net >= $brut || $cout <= $brut || $net / $brut < 0.5 || $cout / $brut > 2.5)
            throw new RuntimeException('Montants incohérents : le net doit être inférieur au brut, et le coût employeur supérieur au brut.');
        $coefs[$type] = ['net' => round($net / $brut, 4), 'cout' => round($cout / $brut, 4), 'source' => 'bulletin',
            'bulletin' => ['brut' => $brut, 'net' => $net, 'cout' => $cout, 'date' => gmdate('Y-m-d')]];
    }
    meta_set('tarifs_coefs', json_encode($coefs, JSON_UNESCAPED_UNICODE));
    return $coefs;
}

/** Alerte de la vue d'ensemble quand la grille a plus de 13 mois (un nouvel avenant « salaires » est probablement paru). */
function tarifs_alert(): ?array {
    $age = (time() - strtotime(TARIFS_VERSION . 'T00:00:00Z')) / 86400;
    if ($age < 395) return null;
    return ['lvl' => 'warning', 't' => 'Tarifs minimum : grille du ' . date('d/m/Y', strtotime(TARIFS_VERSION)) . ' à vérifier',
        'd' => 'Un nouvel accord de salaires est sans doute paru : vérifiez sur Légifrance et faites mettre la grille à jour.'];
}
