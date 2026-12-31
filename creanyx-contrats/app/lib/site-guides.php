<?php
// Pages de référencement : départements, guides, prix, licence, modèle de contrat, fêtes, costumes par époque. Chargé par site-content.php.
// Prix publics : relancer outils/observatoire.py une fois par an, puis changer les chiffres et OBSERVATOIRE_DATE ici.
// Temps de route : service d'itinéraires de l'IGN (data.geopf.fr), trajet le plus rapide, relevé en décembre 2026.

declare(strict_types=1);

const OBSERVATOIRE_DATE = 'décembre 2026';
const OBSERVATOIRE_SOURCE = 'Calcul CREANYX, ' . OBSERVATOIRE_DATE . ', à partir des [données essentielles de la commande publique](https://www.data.gouv.fr/datasets/donnees-essentielles-de-la-commande-publique-consolidees-format-tabulaire). Montants hors taxes, arrondis à 100 €.';
const LICENCE_SOURCE = 'https://www.culture.gouv.fr/thematiques/theatre-spectacles/pour-les-professionnels/plateforme-des-entrepreneurs-de-spectacles-vivants-platesv/fiche-4.2.-que-dois-je-declarer-selon-mon-activite-et-mon-statut-juridique';

/** Lignes de texte d'un tableau : une ligne par rangée, cellules séparées par « | », la première est l'en-tête. */
function site_tableau(string $titre, array $lignes, string $intro = '', string $note = ''): array {
    return ['type' => 'tableau', 'title' => $titre, 'intro' => $intro, 'lignes' => implode("\n", array_map(fn($l) => implode(' | ', $l), $lignes)), 'note' => $note];
}
/** $routes : [nom à gauche, [ville, km, minutes]]. */
function site_table_routes(string $titre, array $routes): array {
    $duree = fn(int $m) => $m < 60 ? "$m min" : intdiv($m, 60) . ' h' . ($m % 60 ? sprintf(' %02d', $m % 60) : '');
    return site_tableau($titre, array_merge([['Vers', 'Distance', 'Temps de route']], array_map(fn($r) => [$r[0] === $r[1][0] ? $r[0] : "$r[0] ({$r[1][0]})", $r[1][1] . ' km', $duree($r[1][2])], $routes)), '', 'Trajet le plus rapide selon l\'IGN, sans les bouchons.');
}
/** Liens vers d'autres pages du site : titre et description repris de la page. */
function site_doors_vers(array $slugs): array {
    $p = site_guides([]);
    return array_map(fn($s) => ['title' => $p[$s]['title'], 'text' => $p[$s]['accroche'], 'href' => "/$s/", 'image' => ''], $slugs);
}

/** Départements prioritaires : leurs temps de route, ce qui s'est passé en 2026 et les contrats publics de leurs communes. */
function site_zones(): array {
    return [
        ['slug' => 'seine-et-marne', 'nom' => 'Seine-et-Marne', 'num' => '77', 'en' => 'en Seine-et-Marne', 'de' => 'de Meaux à Fontainebleau', 'photo' => 'offer:kalyoumkha-les-gardiens-de-leveil',
            'routes' => [['Melun', 100, 81], ['Fontainebleau', 62, 78], ['Nemours', 62, 74], ['Meaux', 134, 114], ['Provins', 160, 126]],
            'feu' => "Le 10 juillet 2026, quatre jours avant la fête nationale, [tous les feux ont été interdits](https://www.sortiraparis.com/actualites/a-paris/articles/349012-seine-et-marne-tous-les-feux-d-artifice-du-14-juillet-desormais-interdits) dans le département.",
            'marches' => [['Chelles', '2025', '31 605 €'], ['Montereau-Fault-Yonne', '2024', '30 000 €'], ['La Ferté-sous-Jouarre', '2026', '12 500 €'], ['Melun', '2023', '12 500 €']],
            'voisins' => 'Essonne, Val-de-Marne, Seine-Saint-Denis, Val-d\'Oise, Oise, Aisne, Marne, Aube, Yonne et Loiret'],
        ['slug' => 'eure-et-loir', 'nom' => 'Eure-et-Loir', 'num' => '28', 'en' => 'en Eure-et-Loir', 'de' => 'de Chartres à Châteaudun', 'photo' => 'offer:entre-nous',
            'routes' => [['Chartres', 58, 56], ['Châteaudun', 64, 77], ['Dreux', 98, 97], ['Nogent-le-Rotrou', 125, 101]],
            'feu' => "En 2026, les feux ont été interdits [du 9 au 20 juillet](https://info.fr/dreux-feux-artifice-interdits-juillet-2026-risque-incendie/) dans tout le département. [Maintenon](https://www.maintenon.fr/annulation-feu-d-artifice-_l_FR_r_81_a_1841.html) et Dreux ont dû annuler le leur.",
            'marches' => [['Chartres', '2026', '22 400 €'], ['Chartres', '2025', '22 500 €']],
            'voisins' => 'Yvelines, Essonne, Eure, Loiret, Loir-et-Cher, Sarthe et Orne'],
        ['slug' => 'essonne', 'nom' => 'Essonne', 'num' => '91', 'en' => 'en Essonne', 'de' => 'd\'Étampes à Massy', 'photo' => 'offer:elmout',
            'routes' => [['Étampes', 19, 23], ['Dourdan', 30, 40], ['Arpajon', 40, 55], ['Massy', 68, 55], ['Évry-Courcouronnes', 76, 64]],
            'feu' => "En 2026, [tous les feux du 14 juillet ont été interdits](https://www.ici.fr/ile-de-france/essonne-91/les-feux-d-artifice-du-14-juillet-interdits-dans-l-essonne-en-raison-du-risque-incendie-6067490) dans le département, à cause du risque d'incendie.",
            'marches' => [['Viry-Châtillon', '2026', '23 142 €'], ['Montgeron', '2026', '16 667 €']],
            'voisins' => 'Yvelines, Hauts-de-Seine, Val-de-Marne, Seine-et-Marne, Loiret et Eure-et-Loir'],
        ['slug' => 'yvelines', 'nom' => 'Yvelines', 'num' => '78', 'en' => 'dans les Yvelines', 'de' => 'de Rambouillet à Mantes-la-Jolie', 'photo' => 'offer:lhomme-fort',
            'routes' => [['Versailles', 85, 73], ['Rambouillet', 49, 56], ['Poissy', 103, 84], ['Saint-Germain-en-Laye', 100, 97], ['Mantes-la-Jolie', 129, 104]],
            'feu' => "En 2026, [l'arrêté du 10 juillet](https://www.mairie-jumeauville.fr/uploads/pdfs/Arr-te-interdiction-spectacle-pyro-11-au-14-juillet-2026-Canicule.pdf) a interdit les feux d'artifice du 11 juillet à 14 h au 15 juillet à 8 h, dans tout le département. Les dérogations déjà accordées sont tombées.",
            'marches' => [],
            'voisins' => 'Val-d\'Oise, Hauts-de-Seine, Essonne, Eure-et-Loir et Eure'],
        ['slug' => 'loiret', 'nom' => 'Loiret', 'num' => '45', 'en' => 'dans le Loiret', 'de' => 'd\'Orléans à Montargis', 'photo' => 'offer:ankou-lexperience',
            'routes' => [['Orléans', 67, 66], ['Pithiviers', 27, 33], ['Montargis', 87, 78], ['Gien', 113, 91]],
            'feu' => "En juillet 2026, [aucune dérogation](https://www.ici.fr/centre-val-de-loire/loiret-45/olivet/secheresse-premieres-annulations-de-feux-d-artifice-du-14-juillet-dans-le-loiret-notamment-a-olivet-3807442) n'a été donnée, même au bord de l'eau : Orléans a annulé. Olivet a gardé son bal et son concert, et déplacé son feu aux fêtes de fin d'année. Les feux sont ensuite restés interdits [tout le mois d'août](https://www.ici.fr/centre-val-de-loire/loiret-45/secheresse-et-risque-d-incendie-la-prefecture-du-loiret-interdit-les-feux-d-artifice-pendant-tout-le-mois-d-aout-6277689).",
            'marches' => [['Châlette-sur-Loing', '2025', '80 000 €']],
            'voisins' => 'Eure-et-Loir, Essonne, Seine-et-Marne, Yonne, Nièvre, Cher et Loir-et-Cher'],
    ];
}

function site_zone_page(array $z, array $devisCta): array {
    $en = $z['en']; $r = $z['routes'][0]; $proche = array_reduce($z['routes'], fn($a, $x) => !$a || $x[2] < $a[2] ? $x : $a);
    return ['title' => "Spectacles et animations $en", 'group' => 'Zones d\'intervention',
        'description' => "Spectacles et feux d'artifice $en ({$z['num']}) : temps de route depuis notre dépôt, règles de 2026 et budgets des communes. Prix immédiat en ligne.",
        'blocks' => array_values(array_filter([
            ['type' => 'hero', 'title' => "Spectacles et animations $en", 'text' => "Une fête à organiser, {$z['de']} ? Notre dépôt est à {$proche[1]} km de {$proche[0]}.", 'image' => $z['photo'], 'buttons' => [site_btn('Créer mon devis', '/devis/'), site_btn('Voir les spectacles', '/spectacles/', true)]],
            site_table_routes('Depuis notre dépôt d\'{{depot}}', array_map(fn($x) => [$x[0], $x], $z['routes'])),
            ['type' => 'text', 'title' => 'Les feux d\'artifice en 2026', 'body' => $z['feu'] . "\n\nPour votre prochaine fête, écrivez une date de report au contrat, prévoyez [un feu en hiver](/feux-hiver-voeux-du-maire/) ou réservez une fête sans flamme. Voir [comment s'y préparer](/feu-artifice-interdit/)."],
            ['type' => 'offers', 'title' => "À programmer $en", 'intro' => '', 'theme' => '', 'limit' => '9', 'filters' => false, 'une' => false],
            $z['marches'] ? site_tableau("Ce que des communes $en ont payé pour leur feu", array_merge([['Commune', 'Année', 'Contrat, hors taxes']], $z['marches']), 'Ces contrats publics ont été signés avec d\'autres artificiers.', 'Source : [données essentielles de la commande publique](https://www.data.gouv.fr/datasets/donnees-essentielles-de-la-commande-publique-consolidees-format-tabulaire). Pour comparer avec votre taille de commune, voir [le prix d\'un feu d\'artifice](/prix-feu-artifice/).') : null,
            ['type' => 'faq', 'title' => 'Vos questions', 'items' => [
                ['q' => "Combien coûte un spectacle $en ?", 'a' => "Le [créateur de devis](/devis/) donne une fourchette selon la date et votre commune, voyages, repas et hébergement compris. Le trajet part de la ville de chaque compagnie."],
                ['q' => 'Et dans les départements voisins ?', 'a' => "Oui : {$z['voisins']}. Nous jouons aussi partout en France."],
            ]],
            $devisCta,
        ]))];
}

/** Guides, prix, tests et modèles. « accroche » : la phrase affichée sur la page des guides. */
function site_guides(array $devisCta): array {
    $page = fn(string $titre, string $accroche, string $desc, array $hero, array $blocs) => ['title' => $titre, 'group' => 'Guides', 'accroche' => $accroche, 'description' => $desc,
        'blocks' => array_merge([['type' => 'hero', 'title' => $hero[0], 'text' => $hero[1], 'image' => $hero[2] ?? '', 'buttons' => $hero[3] ?? []]], $blocs)];
    $texte = fn(string $titre, string $corps) => ['type' => 'text', 'title' => $titre, 'body' => $corps];
    $photo = fn(string $titre, string $corps, string $image, bool $gauche = false) => ['type' => 'split', 'title' => $titre, 'body' => $corps, 'image' => $image, 'reverse' => $gauche, 'chiffre' => '', 'buttons' => []];
    $feux = site_tableau('Selon la taille de la commune', [
        ['Habitants', 'La moitié des contrats', 'Contrat du milieu', 'Contrats lus'],
        ['Moins de 5 000', '42 400 à 49 900 €', '49 500 €', '10'],
        ['5 000 à 10 000', '8 300 à 34 800 €', '14 200 €', '54'],
        ['10 000 à 20 000', '12 900 à 50 500 €', '29 100 €', '68'],
        ['20 000 à 50 000', '17 300 à 67 500 €', '30 800 €', '82'],
        ['50 000 à 100 000', '23 300 à 67 000 €', '35 900 €', '68'],
        ['Plus de 100 000', '39 600 à 85 000 €', '57 000 €', '57'],
    ], 'Contrats de feux d\'artifice signés par des communes entre février 2023 et novembre 2026, pour une seule édition.', OBSERVATOIRE_SOURCE . ' La première ligne ne compte que dix contrats : ne la prenez pas pour une règle.');

    return [
        'prix-feu-artifice' => $page('Prix d\'un feu d\'artifice pour une commune', 'Ce que paient les communes de votre taille, d\'après 339 contrats publics.',
            'Combien coûte un feu d\'artifice pour une commune ? Les montants de 339 contrats publics, par nombre d\'habitants, et un test pour situer votre budget.',
            ['Combien coûte un feu d\'artifice ?', 'Chez CREANYX, à partir de 1 125 €, frais de déplacement en plus. Voici ce que paient les autres communes.', '/assets/img/photos/feu-lugano.jpg', [site_btn('Demander une étude', '#demande'), site_btn('Situer mon budget', '#test', true)]],
            [
                ['type' => 'test', 'title' => 'Situez votre budget', 'intro' => '', 'questions' => [
                    ['q' => 'Votre commune compte', 'options' => 'Moins de 5 000 habitants | 5 000 à 10 000 habitants | 10 000 à 20 000 habitants | 20 000 à 50 000 habitants | Plus de 50 000 habitants'],
                ], 'reponses' => array_map(fn($r) => ['si' => $r[0], 'title' => $r[1], 'text' => $r[2], 'label' => '', 'href' => ''], [
                    ['1=1', 'Dès 1 125 €', 'C\'est notre prix pour 3 minutes de feu, frais de déplacement en plus. Trop peu de contrats de petites communes sont publiés pour donner une moyenne honnête.'],
                    ['1=2', 'Le plus souvent, 8 300 à 34 800 €', 'La moitié des communes de votre taille ont signé dans cette fourchette. Le contrat du milieu est à 14 200 €.'],
                    ['1=3', 'Le plus souvent, 12 900 à 50 500 €', 'La moitié des communes de votre taille ont signé dans cette fourchette. Le contrat du milieu est à 29 100 €.'],
                    ['1=4', 'Le plus souvent, 17 300 à 67 500 €', 'La moitié des communes de votre taille ont signé dans cette fourchette. Le contrat du milieu est à 30 800 €.'],
                    ['1=5', 'Le plus souvent, 23 300 à 85 000 €', 'Le contrat du milieu est à 35 900 € jusqu\'à 100 000 habitants, et à 57 000 € au-delà.'],
                ])],
                $feux,
                $texte('Ce qui fait varier le prix', "- **La durée.** Nos feux commencent à 3 minutes.\n- **La musique.** Un spectacle pyromusical demande une bande sonore et un tir synchronisé.\n- **Le terrain.** Les distances de sécurité limitent la taille des effets.\n- **La route.** Le déplacement de l'équipe s'ajoute au prix.\n- **La date.** Les 13 et 14 juillet sont les soirs les plus demandés.\n\nChez CREANYX, le tir par un artificier certifié F4-T2, les déclarations et le dossier de sécurité sont compris. Voir [nos formules](/feux-artifice/)."),
                ['type' => 'faq', 'title' => 'Avant de signer', 'items' => [
                    ['q' => 'Quand faut-il s\'en occuper ?', 'a' => '61 % des contrats publiés ont été signés en mai et en juin. En vous y prenant en hiver, vous passez avant la file.'],
                    ['q' => 'Et si le préfet interdit le feu ?', 'a' => 'Écrivez une date de report au contrat dès la signature. Voir [feu interdit : comment s\'y préparer](/feu-artifice-interdit/).'],
                    ['q' => 'Existe-t-il moins cher ?', 'a' => 'Une déambulation ou un concert demande moins de sécurité et ne craint pas la sécheresse. Comparez dans [feu, drones ou spectacle](/feu-drones-ou-spectacle/).'],
                ]],
                ['type' => 'contact', 'title' => 'Demander une étude', 'intro' => 'Date, commune et budget : nous revenons vers vous sous {{delai}}.', 'sujet' => 'feux'],
            ]),

        'feu-drones-ou-spectacle' => $page('Feu d\'artifice, drones, son et lumière ou spectacle ?', 'Deux questions pour trouver ce qui convient à votre lieu et à votre date.',
            'Feu d\'artifice, spectacle de drones, son et lumière ou spectacle vivant : prix des contrats publics, météo et sécheresse. Trouvez la solution pour votre fête.',
            ['Feu, drones ou spectacle : que choisir ?', 'Deux questions suffisent pour écarter ce qui ne va pas chez vous.', '/assets/img/photos/feu-florence.jpg', [site_btn('Faire le test', '#test'), site_btn('Voir les prix', '#les-quatre-solutions-comparees', true)]],
            [
                ['type' => 'test', 'title' => 'Ce qui convient à votre fête', 'intro' => '', 'questions' => [
                    ['q' => 'La fête a lieu', 'options' => 'Entre juin et septembre | Le reste de l\'année'],
                    ['q' => 'Vous disposez', 'options' => 'De rues ou d\'une place | D\'un terrain dégagé | D\'une salle'],
                ], 'reponses' => [
                    ['si' => '2=1', 'title' => 'Une déambulation', 'text' => 'Les artistes viennent au public. Pas de scène, pas de flamme, et peu de technique.', 'label' => 'Voir les déambulations', 'href' => '/spectacle-de-rue/'],
                    ['si' => '2=3', 'title' => 'Un spectacle en salle', 'text' => 'Magie, conte, chanson : la météo ne compte plus.', 'label' => 'Voir les spectacles', 'href' => '/spectacles/?theme=scene'],
                    ['si' => '1=1 2=2', 'title' => 'Un feu avec une date de report, ou un spectacle sans flamme', 'text' => 'En juillet 2026, au moins trente départements ont annulé des feux. Décidez de la suite avant de signer.', 'label' => 'Préparer ma fête', 'href' => '/feu-artifice-interdit/'],
                    ['si' => '1=2 2=2', 'title' => 'Un feu d\'hiver', 'text' => 'La nuit tombe tôt : le feu part à 18 h, devant les enfants.', 'label' => 'Voir les feux d\'hiver', 'href' => '/feux-hiver-voeux-du-maire/'],
                ]],
                site_tableau('Les quatre solutions comparées', [
                    ['Solution', 'La moitié des contrats publics', 'Ce qui peut l\'arrêter'],
                    ['Feu d\'artifice', '16 400 à 60 500 € (358 contrats)', 'Le vent fort et l\'arrêté du préfet en cas de sécheresse'],
                    ['Drones', '33 300 à 98 100 € (12 contrats)', '[La pluie et le vent](https://france3-regions.franceinfo.fr/nouvelle-aquitaine/haute-vienne/limoges/on-se-raisonne-a-penser-que-c-est-fini-pourquoi-les-feux-d-artifice-d-ete-disparaissent-au-profit-de-noel-3466025.html)'],
                    ['Son et lumière', '48 900 à 105 300 € (64 contrats)', 'Il faut la nuit et une façade'],
                    ['Déambulation', '1 900 à 37 800 € (42 contrats)', 'La pluie, sans repli couvert'],
                ], '', OBSERVATOIRE_SOURCE . ' CREANYX propose des feux et des spectacles, pas de drones.'),
                $texte('Les coûts que l\'on oublie', "- **La sécurité.** Un feu demande une zone de tir et un public tenu à distance.\n- **L'électricité et la scène.** Chaque fiche de notre [catalogue](/spectacles/) dit ce qu'il faut fournir.\n- **La nuit.** Le 14 juillet, il ne fait noir que vers 23 h : pensez au programme d'avant.\n- **Les droits d'auteur.** Ils s'ajoutent dès qu'il y a de la musique."),
                $devisCta,
            ]),

        'observatoire-prix-spectacles' => $page('Observatoire des prix des spectacles et feux d\'artifice', 'Les contrats publics signés depuis 2023, rendus lisibles.',
            'Prix des feux d\'artifice, drones, sons et lumières et déambulations payés par les communes depuis 2023, d\'après les données publiques. Mis à jour chaque année.',
            ['Ce que paient vraiment les communes', '358 contrats publics de feux d\'artifice, signés entre 2023 et 2026 et rendus lisibles.', '', []],
            [
                ['type' => 'figures', 'title' => 'À retenir', 'items' => [
                    ['value' => '35 500 €', 'label' => 'le feu d\'artifice du milieu : la moitié des contrats publiés coûtent moins, la moitié plus'],
                    ['value' => '37 %', 'label' => 'des feux n\'ont reçu qu\'une seule offre, sur 263 contrats qui le disent'],
                    ['value' => '61 %', 'label' => 'des contrats de feux sont signés en mai ou en juin'],
                ]],
                $feux,
                site_tableau('Les autres prestations', [
                    ['Prestation', 'La moitié des contrats', 'Contrat du milieu', 'Contrats lus'],
                    ['Déambulations et arts de la rue', '1 900 à 37 800 €', '3 600 €', '42'],
                    ['Feux d\'artifice', '16 400 à 60 500 €', '35 500 €', '358'],
                    ['Spectacles de drones', '33 300 à 98 100 €', '46 300 €', '12'],
                    ['Sons et lumières, projections', '48 900 à 105 300 €', '68 400 €', '64'],
                ], 'Tous acheteurs publics, contrats d\'un an ou moins.', OBSERVATOIRE_SOURCE),
                $texte('Comment lire ces chiffres', "**Les petits achats manquent.** Ils ne sont pas tous publiés : les vrais prix des petites communes sont plus bas que dans ces tableaux.\n\n**Un contrat peut couvrir plusieurs soirées.** Nous gardons seulement ceux d'un an ou moins, entre 1 000 € et 1 million d'euros. Un contrat publié deux fois compte une fois.\n\n**Le tri se fait par mots.** Nous cherchons « feu d'artifice » ou « déambulation » dans l'objet du contrat. Quelques erreurs restent possibles.\n\n**Vous êtes journaliste ou élu ?** Ces chiffres sont libres, avec la mention « Observatoire CREANYX » et un lien vers cette page. [Écrivez-nous](/contact/) pour une question ou un autre calcul."),
                ['type' => 'cta', 'title' => 'Votre budget est à voter ?', 'text' => 'Le créateur de devis donne une fourchette pour votre commune et votre date. Pour un feu, demandez une étude.', 'buttons' => [site_btn('Créer mon devis', '/devis/'), site_btn('Étudier mon feu', '/prix-feu-artifice/#demande', true)]],
            ]),

        'licence-entrepreneur-spectacles' => $page('Licence d\'entrepreneur de spectacles : en ai-je besoin ?', 'Trois questions pour savoir si vous devez la demander.',
            'Faut-il une licence d\'entrepreneur de spectacles ? Le test en trois questions, les trois catégories, le délai et l\'amende, d\'après le ministère de la Culture.',
            ['Ai-je besoin d\'une licence de spectacle ?', 'Trois questions, une réponse, d\'après les règles du ministère de la Culture.', 'offer:eva-viktor', [site_btn('Faire le test', '#test'), site_btn('Laisser CREANYX produire', '/production-artistes/', true)]],
            [
                ['type' => 'test', 'title' => 'Votre situation', 'intro' => '', 'questions' => [
                    ['q' => 'Vous êtes', 'options' => 'Une compagnie ou un producteur : le spectacle est votre métier | Une commune, une association ou une entreprise | Un groupe amateur'],
                    ['q' => 'Vous voulez surtout', 'options' => 'Employer les artistes et vendre le spectacle | Acheter un spectacle ou faire venir le public | Gérer une salle'],
                    ['q' => 'Représentations par an avec des artistes payés', 'options' => 'Six au plus | Sept ou plus'],
                ], 'reponses' => [
                    ['si' => '1=1 2=1', 'title' => 'Oui : la licence 2, producteur', 'text' => 'Elle se demande au moins un mois avant de commencer. L\'autre voie : CREANYX devient le producteur, emploie les artistes et signe les contrats.', 'label' => 'Voir comment ça marche', 'href' => '/production-artistes/'],
                    ['si' => '1=1 2=2', 'title' => 'Oui : la licence 3, diffuseur', 'text' => 'Elle se demande au moins un mois avant de commencer.', 'label' => '', 'href' => ''],
                    ['si' => '1=1 2=3', 'title' => 'Oui : la licence 1, exploitant de lieu', 'text' => 'Elle demande aussi une formation à la sécurité du spectacle.', 'label' => '', 'href' => ''],
                    ['si' => '3=1', 'title' => 'Non, aucune formalité', 'text' => 'Jusqu\'à six représentations par an, vous n\'avez rien à déclarer au ministère. Si vous payez des artistes vous-même, passez par le [Guso](https://www.guso.fr). Avec un contrat de cession, c\'est le producteur qui les paie.', 'label' => 'Voir les spectacles', 'href' => '/spectacles/'],
                    ['si' => '3=2', 'title' => 'Oui, dès la septième représentation', 'text' => 'L\'activité se déclare, dans la catégorie qui correspond : 1 pour un lieu, 2 pour un producteur, 3 pour un diffuseur.', 'label' => '', 'href' => ''],
                ]],
                site_tableau('Les trois licences', [['Licence', 'Ce que fait le titulaire'], ['1 : exploitant de lieu', 'Il gère une salle aménagée pour le public'], ['2 : producteur', 'Il emploie les artistes et porte le spectacle'], ['3 : diffuseur', 'Il achète le spectacle et accueille le public']], '', "Sources : [ministère de la Culture](" . LICENCE_SOURCE . ") et [DRAC Bourgogne-Franche-Comté](https://www.culture.gouv.fr/regions/drac-bourgogne-franche-comte/Votre-DRAC/Creation-Industries-et-Action-Culturelles/licence-d-entrepreneur-de-spectacles). Relu en décembre 2026."),
                ['type' => 'faq', 'title' => 'La demande, en clair', 'items' => [
                    ['q' => 'Combien coûte la licence ?', 'a' => 'Rien. Elle est gratuite, mais obligatoire. Elle est [valable cinq ans](https://www.culture.gouv.fr/catalogue-des-demarches-et-subventions/declaration-renouvellement/licence-d-entrepreneur-de-spectacles-vivants-premiere-demande-renouvellement), puis se renouvelle.'],
                    ['q' => 'Combien de temps faut-il ?', 'a' => 'Au moins 30 jours à partir d\'un dossier complet. La demande se fait en ligne.'],
                    ['q' => 'Que faut-il prouver ?', 'a' => 'Un diplôme du supérieur, six mois d\'expérience dans le spectacle vivant ou une formation reconnue. L\'un des trois suffit.'],
                    ['q' => 'Que risque-t-on sans licence ?', 'a' => 'Une amende administrative : jusqu\'à 1 500 € pour une personne, 7 500 € pour une structure.'],
                    ['q' => 'Peut-on emprunter celle d\'un autre ?', 'a' => 'Non. Quand CREANYX produit vos dates, elle en est vraiment le producteur : elle signe le contrat, emploie les artistes et répond du spectacle.'],
                ]],
                ['type' => 'cta', 'title' => 'Créer plutôt qu\'administrer', 'text' => 'CREANYX produit vos dates pour {{commission}} % des montants facturés.', 'buttons' => [site_btn('Calculer ma part', '/production-artistes/#ma-part')]],
            ]),

        'modele-contrat-cession-spectacle' => $page('Modèle de contrat de cession de spectacle', 'Un contrat gratuit en Word ou en PDF, et ce que chaque article protège.',
            'Modèle gratuit de contrat de cession du droit d\'exploitation d\'un spectacle, en Word et en PDF, expliqué article par article, avec la liste des points à vérifier.',
            ['Le contrat de cession, prêt à remplir', 'Un modèle gratuit, puis ce que chaque article protège. Sans e-mail à donner.', '', [site_btn('Télécharger en Word', '/assets/modeles/contrat-cession-spectacle.docx'), site_btn('Télécharger en PDF', '/assets/modeles/contrat-cession-spectacle.pdf', true)]],
            [
                ['type' => 'cards', 'title' => 'À quoi sert-il ?', 'intro' => '', 'items' => [
                    ['title' => 'Le producteur fournit le spectacle', 'text' => 'Il emploie les artistes, paie les cotisations et répond de la représentation.'],
                    ['title' => 'L\'organisateur fournit le lieu', 'text' => 'Il accueille le public, assure la sécurité et déclare les droits d\'auteur.'],
                    ['title' => 'Le prix est fixé', 'text' => 'Il ne dépend pas du nombre d\'entrées. C\'est la différence avec un partage de recettes.'],
                ]],
                ['type' => 'steps', 'title' => 'Dix points à vérifier avant de signer', 'intro' => '', 'items' => [
                    ['title' => 'Les parties', 'text' => 'Le SIRET, l\'adresse et la personne qui a le droit de signer. Pour une commune, le maire ou son délégué.'],
                    ['title' => 'La licence du producteur', 'text' => 'Son numéro, sa catégorie et sa date de fin. Voir [qui doit en avoir une](/licence-entrepreneur-spectacles/).'],
                    ['title' => 'La date, le lieu et les horaires', 'text' => 'Avec l\'heure d\'arrivée de l\'équipe et la durée du spectacle.'],
                    ['title' => 'Le prix et la TVA', 'text' => 'Un montant ferme, avec le taux de TVA ou la mention qui en dispense.'],
                    ['title' => 'Les voyages, repas et hébergements', 'text' => 'Compris dans le prix ou en plus : écrivez-le pour chacun.'],
                    ['title' => 'La fiche technique', 'text' => 'Jointe au contrat, avec ce que l\'organisateur fournit.'],
                    ['title' => 'Le paiement', 'text' => 'Le délai, et le dépôt sur Chorus Pro pour une collectivité.'],
                    ['title' => 'L\'annulation', 'text' => 'Un barème clair selon le nombre de jours restants.'],
                    ['title' => 'La pluie et l\'arrêté du préfet', 'text' => 'Un repli couvert, une date de report, et qui paie quoi. L\'été 2026 a montré pourquoi.'],
                    ['title' => 'Les assurances et les droits d\'auteur', 'text' => 'Chacun assure sa part. L\'organisateur déclare à la Sacem ou à la SACD.'],
                ]],
                ['type' => 'faq', 'title' => 'Questions fréquentes', 'items' => [
                    ['q' => 'Puis-je utiliser ce modèle tel quel ?', 'a' => 'Il convient à une cession simple en France. Adaptez-le à votre cas. Il ne remplace pas l\'avis d\'un juriste, surtout pour une tournée, une coproduction ou l\'étranger.'],
                    ['q' => 'Faut-il l\'imprimer pour le signer ?', 'a' => 'Non. Une signature électronique a la même valeur qu\'une signature sur papier, si elle identifie le signataire et protège le texte (articles 1366 et 1367 du Code civil).'],
                    ['q' => 'Un artiste seul peut-il signer un contrat de cession ?', 'a' => 'Oui, s\'il a une structure qui emploie les artistes et la licence de producteur. Sinon, voir [jouer sans créer de structure](/jouer-sans-creer-de-structure/).'],
                ]],
                ['type' => 'cta', 'title' => 'Faites-le gérer', 'text' => 'Contrat, facture, paie : CREANYX s\'occupe de chaque date de votre compagnie, pour {{commission}} % des montants facturés.', 'buttons' => [site_btn('Confier ma production', '/production-artistes/')]],
            ]),

        'jouer-sans-creer-de-structure' => $page('Jouer son spectacle sans créer de structure', 'Association, société ou producteur : ce que chaque voie vous laisse à faire.',
            'Créer une compagnie, une société ou passer par un producteur ? Qui emploie les artistes, ce qu\'il faut gérer et comment jouer sans créer de structure.',
            ['Jouer sans créer de structure', 'Votre spectacle est prêt. Voici qui peut signer, facturer et payer les artistes.', 'offer:flavio-cipriano', [site_btn('Calculer ma part', '/production-artistes/#ma-part'), site_btn('Comparer les voies', '#quatre-facons-de-jouer', true)]],
            [
                site_tableau('Quatre façons de jouer', [
                    ['Voie', 'Qui emploie les artistes', 'Ce que vous gérez'],
                    ['Créer une association', 'L\'association', 'Statuts, licence 2, contrats, paie, comptes, assemblée générale'],
                    ['Créer une société', 'La société', 'Capital, licence 2, contrats, paie, comptabilité, impôts'],
                    ['Être engagé par l\'organisateur', 'L\'organisateur', 'Rien, mais il doit accepter de vous déclarer, au [Guso](https://www.guso.fr) si le spectacle n\'est pas son métier'],
                    ['Passer par un producteur', 'Le producteur', 'Votre spectacle et vos dates'],
                ]),
                $texte('Et la micro-entreprise ?', "Elle ne convient pas pour se produire sur scène. Le Code du travail (article L. 7121-3) présume qu'un artiste payé pour jouer est salarié. L'organisateur attend donc un contrat de travail ou un contrat de cession, pas une simple facture.\n\nElle peut servir pour d'autres métiers, comme la vente de créations."),
                ['type' => 'steps', 'title' => 'Avec CREANYX, une date se passe ainsi', 'intro' => '', 'items' => [
                    ['title' => 'Vous trouvez la date', 'text' => 'Ou vous choisissez l\'option diffusion, sans promesse de ventes.'],
                    ['title' => 'Nous signons le contrat', 'text' => 'CREANYX est le producteur, avec ses licences L2 et L3.'],
                    ['title' => 'Vous jouez', 'text' => 'Les artistes sont déclarés avant de monter sur scène.'],
                    ['title' => 'Nous facturons et payons', 'text' => 'Votre part arrive dans les 15 jours après le paiement de l\'organisateur, avec un relevé.'],
                ]],
                ['type' => 'part', 'title' => 'Calculez votre part', 'intro' => ''],
                ['type' => 'faq', 'title' => 'Vos questions', 'items' => [
                    ['q' => 'Le spectacle reste-t-il à moi ?', 'a' => 'Oui. Vous gardez la main sur votre création.'],
                    ['q' => 'Puis-je créer ma structure plus tard ?', 'a' => 'Oui. La convention dure un an, avec un préavis d\'un mois. Les dates déjà signées sont jouées.'],
                    ['q' => 'Faudra-t-il une licence ce jour-là ?', 'a' => 'Oui, celle de producteur si vous employez les artistes. Voir [le test de la licence](/licence-entrepreneur-spectacles/).'],
                ]],
                ['type' => 'contact', 'title' => 'Parlons de votre spectacle', 'intro' => 'Quelques lignes suffisent : nous revenons vers vous sous {{delai}}.', 'sujet' => 'compagnie'],
            ]),

        'guide-organiser-fete-de-village' => $page('Organiser une fête de village : le guide', 'Les sept étapes, de l\'idée au jour J.',
            'Les étapes pour organiser une fête de village : date, budget, programme, démarches, technique, communication et jour J, avec un exemple d\'horaires.',
            ['Organiser une fête de village', 'Sept étapes, de l\'idée au jour J.', 'offer:les-nomades-dalanis', [site_btn('Créer mon devis', '/devis/')]],
            [
                ['type' => 'steps', 'title' => 'Avant la fête', 'intro' => '', 'items' => [
                    ['title' => 'Six mois avant : la date et le lieu', 'text' => 'Vérifiez le calendrier des communes voisines. Trouvez tout de suite un repli couvert : salle, préau ou chapiteau.'],
                    ['title' => 'Cinq mois avant : le budget', 'text' => 'Listez les dépenses avant de choisir le programme. Notre [guide du budget](/guide-budget-spectacle/) les détaille.'],
                    ['title' => 'Quatre mois avant : le programme', 'text' => 'Réservez un temps fort par moment de la journée. Les artistes demandés partent en premier.'],
                    ['title' => 'Trois mois avant : les démarches', 'text' => 'Mairie, Sacem, buvette, assurance : tout est dans le [guide des démarches](/guide-demarches-spectacle/).'],
                    ['title' => 'Un mois avant : la technique', 'text' => 'Électricité, son, espace de jeu. Un feu d\'artifice se déclare à ce moment-là au plus tard.'],
                    ['title' => 'Deux semaines avant : l\'affiche', 'text' => 'Commerçants, bulletin municipal, réseaux sociaux et presse locale.'],
                    ['title' => 'Le jour J', 'text' => 'Un responsable par poste, un plan du site et un numéro joignable pour les artistes.'],
                ]],
                site_tableau('Un exemple de journée', [['Heure', 'Moment', 'Pour qui'], ['15 h', '[Déambulation](/spectacle-de-rue/) dans les rues', 'Tout le village'], ['16 h 30', 'Spectacle jeune public', 'Les familles'], ['19 h', 'Repas ou buvette', 'Les habitants'], ['21 h 30', 'Concert', 'Les adultes et les ados'], ['23 h', '[Feu d\'artifice](/feux-artifice/), en été', 'Tout le monde']], '', 'Cette journée existe en [formule prête à réserver](/animation-fete-de-village/).'),
                $photo('Faire participer les habitants', "Une fête se remplit mieux quand chacun y a un rôle.\n\n- des bénévoles en costume, loués à [notre atelier](/costumes/location/)\n- une parade des enfants avant le spectacle\n- les associations à la buvette et aux jeux", '/assets/img/photos/atelier-chevalier.jpg', true),
                $devisCta,
            ]),

        'guide-budget-spectacle' => $page('Budget d\'un spectacle : les postes à prévoir', 'Ce que comprend le prix, et ce qui s\'ajoute.',
            'Budget d\'un spectacle pour une commune : cession, déplacements, repas, technique, droits d\'auteur, et ce que paient les autres communes.',
            ['Le budget d\'un spectacle', 'Ce que comprend le prix, et ce qui s\'ajoute.', 'offer:reve-doree', [site_btn('Estimer mon budget', '/devis/')]],
            [
                site_tableau('Qui paie quoi', [
                    ['Dépense', 'Chez CREANYX', 'À prévoir de votre côté'],
                    ['Cachets et cotisations des artistes', 'Compris dans le prix', 'Rien'],
                    ['Route', 'Calculée dans le devis, selon la distance', 'Rien'],
                    ['Repas et hébergement', 'Calculés dans le devis', 'Vous pouvez les fournir vous-même'],
                    ['Son et lumière', 'Selon la fiche du spectacle', 'Une prise électrique, parfois [du matériel à louer](/location-materiel/)'],
                    ['Droits d\'auteur', 'Nous vous disons quoi déclarer', 'La déclaration et le paiement, à la Sacem ou à la SACD'],
                    ['Sécurité, assurance de la fête, affiches', 'Notre attestation d\'assurance', 'Le reste'],
                ]),
                site_tableau('Des repères, d\'après les contrats publics', [['Prestation', 'La moitié des contrats', 'Contrat du milieu'], ['Déambulation, arts de la rue', '1 900 à 37 800 €', '3 600 €'], ['Feu d\'artifice', '16 400 à 60 500 €', '35 500 €'], ['Son et lumière', '48 900 à 105 300 €', '68 400 €']], '', 'Les petits achats ne sont pas tous publiés : les petites communes paient souvent moins. Voir [l\'observatoire des prix](/observatoire-prix-spectacles/).'),
                $photo('Trois façons de payer moins', "- **Grouper.** Deux représentations le même jour coûtent moins que deux jours.\n- **Choisir une compagnie proche.** La route, les repas et l'hôtel baissent. Le devis l'affiche tout de suite.\n- **Fournir les repas.** Le comité des fêtes les prépare souvent déjà.", 'offer:entre-nous'),
                ['type' => 'faq', 'title' => 'Le budget de la commune', 'items' => [
                    ['q' => 'Quand faut-il un prix ?', 'a' => 'Avant le vote du budget, en général [avant le 15 avril](https://www.collectivites-locales.gouv.fr/node/1134). Le [créateur de devis](/devis/) donne une fourchette aussitôt.'],
                    ['q' => 'Faut-il verser un acompte ?', 'a' => 'Non. CREANYX n\'en demande pas. Vous payez après la représentation.'],
                    ['q' => 'Le prix est-il avec la TVA ?', 'a' => 'Nos prix sont nets : la TVA ne s\'applique pas à CREANYX. Avec un autre producteur, demandez toujours si le montant est hors taxes.'],
                ]],
                $devisCta,
            ]),

        'guide-preparer-14-juillet' => $page('Préparer son 14 juillet : le calendrier', 'Mois par mois, avec la date de report du feu.',
            'Fête nationale, bal, feu d\'artifice, spectacles : le calendrier pour préparer le 14 juillet de votre commune, avec la date de report du feu.',
            ['Préparer le 14 juillet de votre commune', '61 % des contrats de feu se signent en mai et en juin. Prenez de l\'avance.', '/assets/img/photos/feu-florence.jpg', [site_btn('Demander une étude', '/feux-artifice/#demande'), site_btn('Créer mon devis', '/devis/', true)]],
            [
                ['type' => 'steps', 'title' => 'Le calendrier', 'intro' => '', 'items' => [
                    ['title' => 'Janvier et février : le programme', 'text' => 'Une animation l\'après-midi, un repas ou un bal, puis le feu. Regardez [ce que paient les communes de votre taille](/prix-feu-artifice/).'],
                    ['title' => 'Mars : la réservation', 'text' => 'Choisissez les [spectacles](/fetes-ete-14-juillet/) et demandez l\'étude du feu avant le vote du budget.'],
                    ['title' => 'Avril : la signature', 'text' => 'Écrivez la date de report du feu au contrat. Si le préfet interdit les feux, tout est déjà prévu.'],
                    ['title' => 'Mai : les démarches', 'text' => 'Circulation, stationnement, musique, buvette, sécurité : voir le [guide des démarches](/guide-demarches-spectacle/).'],
                    ['title' => 'Mi-juin : la déclaration du feu', 'text' => 'Au plus tard un mois avant le tir, en préfecture et en mairie. CREANYX s\'en charge pour ses feux.'],
                    ['title' => 'Début juillet : la logistique', 'text' => 'Plan du site, zone de sécurité, électricité, repli couvert, repas des artistes. Surveillez les annonces de la préfecture.'],
                    ['title' => 'Le jour J', 'text' => 'Un responsable par poste, et une décision claire en cas de vent ou d\'orage.'],
                ]],
                ['type' => 'split', 'title' => 'départements au moins ont annulé des feux le 14 juillet 2026', 'body' => "La cause : la sécheresse ([ICI](https://www.ici.fr/infos/societe/14-juillet-face-au-risque-d-incendie-de-nombreux-feux-d-artifice-annules-dans-plusieurs-departements-6866398)). Dans le Loiret, Olivet a gardé son bal et son concert, et [déplacé le feu aux fêtes de fin d'année](https://www.ici.fr/centre-val-de-loire/loiret-45/olivet/secheresse-premieres-annulations-de-feux-d-artifice-du-14-juillet-dans-le-loiret-notamment-a-olivet-3807442).", 'image' => '', 'reverse' => false, 'chiffre' => '30', 'buttons' => [site_btn('Préparer ma fête', '/feu-artifice-interdit/')]],
                ['type' => 'offers', 'title' => 'Des spectacles pour l\'après-midi et le soir', 'intro' => '', 'theme' => 'sans-feu', 'limit' => '4', 'filters' => false, 'une' => true],
                $devisCta,
            ]),

        'guide-demarches-spectacle' => $page('Organiser un spectacle : les démarches', 'Mairie, Sacem, artistes, buvette, assurance.',
            'Les démarches pour organiser un spectacle ou une fête : mairie, Sacem, déclaration des artistes (Guso), licence, buvette, assurance et sécurité.',
            ['Les démarches pour un spectacle', 'Ce que l\'organisateur doit faire, et ce que le producteur fait pour lui.', 'offer:les-pirates-et-le-coffre-maudit', [site_btn('Créer mon devis', '/devis/')]],
            [
                site_tableau('Qui s\'en occupe ?', [
                    ['Démarche', 'Avec un contrat de cession CREANYX', 'Si vous engagez les artistes vous-même'],
                    ['Déclarer et payer les artistes', 'CREANYX', 'Vous, au [Guso](https://www.guso.fr)'],
                    ['Licence de spectacle', 'CREANYX, licences 2 et 3', 'Vous, à partir de sept représentations par an'],
                    ['Droits d\'auteur', 'Vous, avec les informations que nous donnons', 'Vous'],
                    ['Rue, circulation, sécurité', 'Vous, avec la mairie', 'Vous, avec la mairie'],
                    ['Déclaration du feu d\'artifice', 'CREANYX, pour ses feux', 'Votre artificier ou vous'],
                ], '', 'Vous hésitez pour la licence ? Faites [le test](/licence-entrepreneur-spectacles/).'),
                ['type' => 'cards', 'title' => 'Les démarches de l\'organisateur', 'intro' => 'Les règles varient selon la commune et la taille de la fête : votre mairie a le dernier mot.', 'items' => [
                    ['title' => 'La mairie', 'text' => 'Occupation de la rue, circulation, stationnement et sécurité se prévoient avec elle. Pour une grande manifestation, la préfecture peut intervenir.'],
                    ['title' => 'La musique', 'text' => 'Dès que de la musique est jouée ou diffusée en public, il faut l\'autorisation de la [Sacem](https://www.sacem.fr).'],
                    ['title' => 'La buvette', 'text' => 'Une association peut en tenir une avec l\'autorisation du maire, cinq fois par an au plus. Seules les boissons sans alcool et celles de moins de 18° sont permises. Les enceintes sportives ont leurs propres règles.'],
                    ['title' => 'L\'assurance', 'text' => 'Vérifiez que votre responsabilité civile couvre la fête. Nous fournissons notre attestation sur demande.'],
                    ['title' => 'Le feu d\'artifice', 'text' => 'Il a ses propres règles : voir [nos feux](/feux-artifice/) et [le cas d\'une interdiction](/feu-artifice-interdit/).'],
                ]],
                $photo('Le contrat, pièce centrale', "Il dit qui fait quoi, qui paie quoi, et ce qui se passe en cas de pluie. Avec CREANYX, vous le signez en ligne.\n\nPour un autre producteur, prenez notre [modèle gratuit](/modele-contrat-cession-spectacle/) et sa liste de dix points à vérifier.", 'offer:le-chapardeur-de-doudous', true),
                $devisCta,
            ]),
    ];
}

/** Fête de village et arbre de Noël d'entreprise. */
function site_fetes_pages(array $devisCta): array {
    return [
        'animation-fete-de-village' => ['title' => 'Animation de fête de village : trois programmes', 'group' => 'Spectacles et événements',
            'description' => 'Animation de fête de village : trois programmes prêts à réserver, à partir de 2 600 €, avec artistes déclarés, sonorisation et contrat compris.',
            'blocks' => [
                ['type' => 'hero', 'title' => 'Animer votre fête de village', 'text' => 'Trois programmes prêts à réserver, à adapter à votre place et à votre budget.', 'image' => 'offer:remi-arteur-chantiste', 'buttons' => [site_btn('Voir les programmes', '#formules'), site_btn('Créer mon devis', '/devis/', true)]],
                ['type' => 'pricing', 'title' => 'Trois programmes', 'items' => [
                    ['title' => 'L\'après-midi et le concert', 'price' => 'À partir de 2 800 €', 'text' => "- 15 h : déambulation dans les rues\n- 16 h 30 : spectacle jeune public\n- 21 h 30 : concert"],
                    ['title' => 'La guinguette et le feu', 'price' => 'À partir de 5 200 €', 'text' => "- 19 h : déambulation à l'apéritif\n- 20 h : concert de musique populaire et jeux anciens\n- 23 h : feu d'artifice"],
                    ['title' => 'Le marché nocturne', 'price' => 'À partir de 2 600 €', 'text' => "- 18 h à 23 h : personnages costumés entre les stands\n- 21 h 30 : un spectacle qui rassemble le public"],
                ]],
                ['type' => 'text', 'title' => 'Ce qui est compris', 'body' => "- les artistes, déclarés et payés par CREANYX\n- la sonorisation et un technicien\n- le contrat, signé en ligne\n- pour le feu : l'artificier certifié et les déclarations\n\nLes frais de déplacement s'ajoutent. Prix nets : TVA non applicable. Aucun acompte."],
                ['type' => 'offers', 'title' => 'Ou choisissez vos artistes', 'intro' => '', 'theme' => 'ete', 'limit' => '8', 'filters' => false, 'une' => true],
                ['type' => 'faq', 'title' => 'Avant de réserver', 'items' => [
                    ['q' => 'Et s\'il pleut ?', 'a' => 'Prévoyez un repli couvert. Si la pluie rend le spectacle impossible ou dangereux, c\'est un cas de force majeure : la décision se prend ensemble, sur place.'],
                    ['q' => 'Le comité des fêtes peut-il signer ?', 'a' => 'Oui. Le contrat est au nom de l\'association ou de la commune, selon qui paie.'],
                    ['q' => 'Par où commencer ?', 'a' => 'Par la date et le budget : voir [le guide en sept étapes](/guide-organiser-fete-de-village/).'],
                ]],
                ['type' => 'contact', 'title' => 'Réserver un programme', 'intro' => 'Votre date, votre commune et le programme choisi : nous revenons vers vous sous {{delai}}.', 'sujet' => 'evenement'],
            ]],
        'arbre-de-noel-entreprise' => ['title' => 'Spectacle pour arbre de Noël d\'entreprise et de CSE', 'group' => 'Spectacles et événements',
            'description' => 'Spectacle d\'arbre de Noël pour entreprise ou CSE : contes, magie et personnages, dans vos locaux ou en salle. Prix immédiat, un contrat et une facture.',
            'blocks' => [
                ['type' => 'hero', 'title' => 'L\'arbre de Noël de votre entreprise', 'text' => 'Un spectacle pour les enfants, dans vos locaux ou en salle. Un contrat, une facture.', 'image' => 'offer:le-chapardeur-de-doudous', 'buttons' => [site_btn('Créer mon devis', '/devis/?theme=noel'), site_btn('Poser une question', '#demande', true)]],
                ['type' => 'offers', 'title' => 'Les spectacles de Noël', 'intro' => '', 'theme' => 'noel', 'limit' => '8', 'filters' => false, 'une' => false],
                ['type' => 'steps', 'title' => 'Un après-midi réussi', 'intro' => '', 'items' => [
                    ['title' => '14 h 30 : l\'accueil', 'text' => 'Un personnage reçoit les familles à l\'entrée.'],
                    ['title' => '15 h : le spectacle', 'text' => 'Un seul moment, toutes les familles réunies.'],
                    ['title' => '16 h : le goûter', 'text' => 'Les cadeaux après le spectacle : avant, les enfants n\'écoutent plus.'],
                ]],
                ['type' => 'cards', 'title' => 'Trois choses à nous dire', 'intro' => '', 'items' => [
                    ['title' => 'Le nombre d\'enfants et leur âge', 'text' => 'C\'est ce qui guide le choix. Au-delà de la jauge d\'un spectacle, deux séances valent mieux qu\'une salle trop pleine.'],
                    ['title' => 'La salle', 'text' => 'Ses dimensions, la hauteur sous plafond et les prises électriques.'],
                    ['title' => 'La date', 'text' => 'Les samedis et mercredis de décembre sont peu nombreux : gardez une seconde date possible.'],
                ]],
                ['type' => 'faq', 'title' => 'Les questions des CSE', 'items' => [
                    ['q' => 'Qui signe le contrat ?', 'a' => 'Votre CSE ou votre entreprise, selon qui paie. La facture est au même nom.'],
                    ['q' => 'Devons-nous déclarer les artistes ?', 'a' => 'Non. CREANYX les emploie et les déclare.'],
                    ['q' => 'Et la musique ?', 'a' => 'L\'organisateur déclare la fête à la Sacem, même en entreprise. Nous vous donnons les informations du spectacle.'],
                    ['q' => 'Quand payer ?', 'a' => 'Après la représentation, à 30 jours. Aucun acompte n\'est demandé.'],
                ]],
                ['type' => 'contact', 'title' => 'Préparer notre arbre de Noël', 'intro' => 'Nombre d\'enfants, âges, ville et date : nous revenons vers vous sous {{delai}}.', 'sujet' => 'evenement'],
            ]],
    ];
}

/** Costumes par époque : [titre, titre d'affiche, phrase, photos (la première ouvre la page), pour quoi]. Seules des pièces de l'atelier sont montrées. */
const SITE_COSTUMES_THEMES = [
    'medieval' => ['Costumes médiévaux', 'Location de costumes médiévaux', 'Chevaliers, tabards et guerriers.', ['atelier-tabard-medieval', 'atelier-chevalier', 'atelier-guerrier-fourrure'], 'Fêtes médiévales, animations de château, mariages à thème et bénévoles d\'une fête de village.', 'Prenez des couleurs différentes pour chaque groupe : le public s\'y retrouve, et les photos aussi.'],
    'renaissance' => ['Costumes Renaissance', 'Location de costumes Renaissance', 'Pourpoints, manteaux et corsets.', ['atelier-manteau-renaissance', 'atelier-pourpoint-violet', 'atelier-pourpoint-rouge', 'atelier-corset-brode'], 'Théâtre, journées du patrimoine, bals et visites costumées.', 'Un pourpoint se porte ajusté : donnez-nous le tour de poitrine et la carrure de chacun.'],
    'fantastique' => ['Costumes fantastiques', 'Location de costumes fantastiques', 'Masques, crânes et mondes d\'après.', ['atelier-masque-postapo', 'atelier-masque-crane', 'atelier-guerrier-fourrure'], 'Halloween, festivals, tournages et soirées à thème.', 'Un masque change la voix et la vue : prévoyez un essai avant de jouer avec.'],
];
function site_costumes_themes(): array {
    $out = [];
    foreach (SITE_COSTUMES_THEMES as $k => [$nom, $titre, $phrase, $photos, $pour, $conseil]) $out["costumes/$k"] = ['title' => $titre, 'group' => 'Costumes',
        'description' => "$titre faits à l'atelier CREANYX : $phrase Location au week-end, avec conseil et essayage. Réservez avec vos dates et vos tailles.",
        'blocks' => [
            ['type' => 'hero', 'title' => $nom . ' à louer', 'text' => $phrase . ' Faits à notre atelier, {{costumesPrix}} le week-end.', 'image' => "/assets/img/photos/$photos[0].jpg", 'buttons' => [site_btn('Réserver', '#demande'), site_btn('Voir les tarifs', '/costumes/location/#formules', true)]],
            ['type' => 'gallery', 'title' => 'Des pièces de l\'atelier', 'images' => array_map(fn($p) => "/assets/img/photos/$p.jpg", array_slice($photos, 1))],
            ['type' => 'cards', 'title' => 'Bien choisir', 'intro' => '', 'items' => [
                ['title' => 'Pour quelle occasion ?', 'text' => $pour],
                ['title' => 'Le conseil de l\'atelier', 'text' => $conseil],
                ['title' => 'Les conditions', 'text' => 'Retour au plus tard le mardi suivant. Caution de 150 € par costume complet, rendue au retour. Associations : 20 % de réduction. Voir [les conditions](/conditions-location/).'],
            ]],
            ['type' => 'contact', 'title' => 'Réserver vos costumes', 'intro' => 'Vos dates, le nombre de personnes et leurs tailles : nous revenons vers vous sous {{delai}}.', 'sujet' => 'costumes'],
        ]];
    return $out;
}
