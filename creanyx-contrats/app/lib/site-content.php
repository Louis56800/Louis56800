<?php
// Contenu proposé par défaut pour chaque page du site. Dès qu'une page est modifiée dans l'outil (Site > Pages),
// c'est la version enregistrée qui s'affiche ; « Revenir au texte proposé » efface la version enregistrée.
// Variables remplacées à l'affichage : {{telephone}} {{email}} {{commission}} {{nbCostumes}} {{costumesPrix}} {{delai}}.
// [[à compléter : …]] apparaît surligné : information que seul Louis peut donner.

declare(strict_types=1);

function site_btn(string $label, string $href, bool $secondary = false): array {
    return ['label' => $label, 'href' => $href, 'style' => $secondary ? 'secondaire' : 'principal'];
}

function site_guarantees(): array {
    return ['type' => 'cards', 'title' => 'Ce que vous signez avec CREANYX', 'intro' => 'Une seule structure s\'occupe de tout : vous n\'avez qu\'un contrat, une facture et un interlocuteur.', 'items' => [
        ['icon' => 'licence', 'title' => 'Licences L2 et L3', 'text' => 'Entrepreneur de spectacles licencié pour produire et diffuser : numéros sur chaque contrat.'],
        ['icon' => 'contrat', 'title' => 'Contrat de cession conforme', 'text' => 'Rédigé selon votre statut (commune, association, entreprise), signé en ligne en deux minutes.'],
        ['icon' => 'paie', 'title' => 'Artistes déclarés', 'text' => 'Cachets et cotisations gérés par CREANYX, employeur des artistes, selon la convention collective.'],
        ['icon' => 'mairie', 'title' => 'Collectivités', 'text' => 'Facture déposée sur Chorus Pro, paiement par mandat administratif, aucun acompte demandé.'],
    ]];
}

/** Départements prioritaires : slug, nom, numéro, « en/dans … », villes, voisins, phrase sur la proximité du dépôt. */
function site_zones(): array {
    $proche = 'Notre dépôt de matériel et de costumes est à {{depot}}, dans l\'Essonne : le matériel arrive vite et à moindre frais.';
    return [
        ['seine-et-marne', 'Seine-et-Marne', '77', 'en Seine-et-Marne', 'Meaux, Melun, Chelles, Pontault-Combault, Fontainebleau, Provins, Coulommiers, Nemours', 'Essonne, Val-de-Marne, Seine-Saint-Denis, Val-d\'Oise, Oise, Aisne, Marne, Aube, Yonne et Loiret', $proche, 'de Meaux à Fontainebleau'],
        ['eure-et-loir', 'Eure-et-Loir', '28', 'en Eure-et-Loir', 'Chartres, Dreux, Châteaudun, Nogent-le-Rotrou, Lucé, Vernouillet, Mainvilliers', 'Yvelines, Essonne, Eure, Loiret, Loir-et-Cher, Sarthe et Orne', $proche, 'de Chartres à Châteaudun'],
        ['essonne', 'Essonne', '91', 'en Essonne', 'Évry-Courcouronnes, Corbeil-Essonnes, Massy, Palaiseau, Étampes, Dourdan, Arpajon', 'Yvelines, Hauts-de-Seine, Val-de-Marne, Seine-et-Marne, Loiret et Eure-et-Loir', 'Notre dépôt de matériel et de costumes est en Essonne même, à {{depot}} : le matériel arrive vite et à moindre frais.', 'd\'Étampes à Massy'],
        ['yvelines', 'Yvelines', '78', 'dans les Yvelines', 'Versailles, Saint-Germain-en-Laye, Mantes-la-Jolie, Rambouillet, Poissy, Saint-Quentin-en-Yvelines', 'Val-d\'Oise, Hauts-de-Seine, Essonne, Eure-et-Loir et Eure', $proche, 'de Rambouillet à Mantes-la-Jolie'],
        ['loiret', 'Loiret', '45', 'dans le Loiret', 'Orléans, Montargis, Pithiviers, Gien, Fleury-les-Aubrais, Olivet', 'Eure-et-Loir, Essonne, Seine-et-Marne, Yonne, Nièvre, Cher et Loir-et-Cher', $proche, 'd\'Orléans à Montargis'],
    ];
}

function site_zone_page(array $z, array $devisCta): array {
    [, $nom, $num, $en, $villes, $voisins, $proche, $de] = $z;
    return ['title' => "Spectacles et animations $en", 'group' => 'Zones d\'intervention',
        'description' => "Spectacles de rue, déambulations, animations médiévales et fêtes de village $en ($num) : CREANYX organise tout, devis immédiat en ligne.",
        'blocks' => [
            ['type' => 'hero', 'variant' => 'page', 'kicker' => "$nom ($num)", 'title' => "Spectacles et animations $en", 'text' => "Fêtes de village, 14 juillet, festivals : un spectacle clés en main, $de.", 'image' => '', 'buttons' => [site_btn('Créer mon devis', '/devis/'), site_btn('Voir les spectacles', '/spectacles/', true)]],
            ['type' => 'cards', 'title' => "Pourquoi CREANYX $en", 'intro' => '', 'items' => [
                ['icon' => 'lieu', 'title' => 'Un dépôt tout proche', 'text' => $proche],
                ['icon' => 'contrat', 'title' => 'Un seul interlocuteur', 'text' => 'Artistes, contrat de cession, technique et déclarations : nous gérons tout, vous profitez de la fête.'],
                ['icon' => 'mairie', 'title' => 'Habitués des communes', 'text' => 'Chorus Pro, mandat administratif, licences et attestations : votre service n\'attend aucune pièce.'],
            ]],
            ['type' => 'offers', 'title' => "Spectacles à programmer $en", 'intro' => 'Fêtes de village, 14 juillet, marchés de Noël, fêtes médiévales, festivals : chaque fiche donne la durée, la technique et un devis immédiat.', 'theme' => '', 'limit' => '9', 'filters' => false, 'une' => false],
            ['type' => 'faq', 'title' => 'Questions fréquentes', 'items' => [
                ['q' => "Intervenez-vous partout $en ?", 'a' => "Oui, dans tout le département ($num) : $villes, et toutes les communes rurales."],
                ['q' => 'Et dans les départements voisins ?', 'a' => "Oui : $voisins. Nous intervenons aussi partout en France."],
                ['q' => "Combien coûte un spectacle $en ?", 'a' => 'Le [créateur de devis](/devis/) donne une fourchette immédiate selon la date et votre commune, voyages, repas et hébergement compris. Pour vous y retrouver dans les postes de dépense, lisez notre [guide du budget](/guide-budget-spectacle/).'],
            ]],
            site_guarantees(),
            $devisCta,
        ]];
}

/** Pages par occasion : chacune montre les spectacles d'une catégorie du catalogue. */
function site_occasion_pages(array $devisCta): array {
    $p = fn(string $title, string $desc, string $kicker, string $h1, string $lead, string $theme, string $offersTitle, array $faq, string $filtre) => ['title' => $title, 'group' => 'Spectacles et événements', 'description' => $desc,
        'blocks' => [
            ['type' => 'hero', 'variant' => 'page', 'kicker' => $kicker, 'title' => $h1, 'text' => $lead, 'image' => '', 'buttons' => [site_btn('Créer mon devis', '/devis/'), site_btn('Tout le catalogue', $filtre, true)]],
            ['type' => 'offers', 'title' => $offersTitle, 'intro' => 'Chaque fiche donne la durée, le format, les besoins techniques et un devis immédiat.', 'theme' => $theme, 'limit' => '', 'filters' => false, 'une' => false],
            ['type' => 'faq', 'title' => 'Questions fréquentes', 'items' => $faq],
            site_guarantees(),
            $devisCta,
        ]];
    $commun = ['q' => 'Intervenez-vous près de chez nous ?', 'a' => 'Partout en France, et en priorité en Seine-et-Marne, Eure-et-Loir, Essonne, Yvelines et Loiret : voir nos [zones d\'intervention](/zones-intervention/).'];
    return [
        'spectacle-de-rue' => $p('Spectacles de rue et déambulations', 'Spectacles de rue et déambulations pour fêtes de village, festivals, marchés et inaugurations : artistes déclarés, contrat clés en main, devis immédiat.',
            'Spectacles de rue', 'Spectacles de rue et déambulations', 'Des artistes qui vont à la rencontre du public, dans les rues, sur les places et les marchés.', 'deambulation', 'Déambulations à programmer', [
                ['q' => 'Qu\'est-ce qu\'une déambulation ?', 'a' => 'Un spectacle mobile : les artistes se déplacent parmi le public au lieu de jouer sur une scène. Idéal pour animer un centre-ville, un marché ou une fête de village.'],
                ['q' => 'Faut-il une scène ou une sonorisation ?', 'a' => 'Le plus souvent non. Les besoins techniques de chaque spectacle sont indiqués sur sa fiche.'],
                $commun,
            ], '/spectacles/?theme=deambulation'),
        'animation-medievale' => $p('Animations et spectacles médiévaux', 'Spectacles et animations médiévales pour fêtes médiévales, journées du patrimoine et fêtes de village : chevaliers, contes, combats, costumes d\'époque.',
            'Fêtes médiévales', 'Animations et spectacles médiévaux', 'Chevaliers, légendes et costumes d\'époque pour vos fêtes médiévales et journées du patrimoine.', 'historique', 'Spectacles historiques à programmer', [
                ['q' => 'Pour quels événements ?', 'a' => 'Fêtes médiévales, journées européennes du patrimoine, animations de château ou de centre historique, fêtes de village à thème.'],
                ['q' => 'Pouvez-vous fournir des costumes pour les bénévoles ?', 'a' => 'Oui : notre atelier loue des costumes d\'époque. Voir la [location de costumes](/costumes/location/).'],
                $commun,
            ], '/spectacles/?theme=historique'),
        'spectacle-marche-de-noel' => $p('Spectacles et animations de Noël', 'Spectacles et animations de Noël pour marchés de Noël, arbres de Noël de CSE et fêtes de fin d\'année : déambulations, contes, spectacles jeune public.',
            'Noël', 'Spectacles et animations de Noël', 'Pour vos marchés de Noël, arbres de Noël de CSE et fêtes de fin d\'année.', 'noel', 'Spectacles de Noël à programmer', [
                ['q' => 'Proposez-vous des spectacles pour un arbre de Noël de CSE ?', 'a' => 'Oui : spectacles jeune public et animations en salle. Le contrat est établi au nom de votre CSE ou de votre entreprise.'],
                ['q' => 'Peut-on ajouter un feu d\'artifice ?', 'a' => 'Oui, dès 18 h, quand les enfants sont encore là : voir [les feux d\'hiver](/feux-hiver-voeux-du-maire/).'],
                ['q' => 'Quand réserver ?', 'a' => 'Les dates de décembre partent vite : le plus tôt est le mieux. Le [créateur de devis](/devis/) vous donne une fourchette immédiate.'],
                $commun,
            ], '/spectacles/?theme=noel'),
    ];
}

/** Guides pour les organisateurs. Uniquement des informations générales et vérifiables, sans montant inventé. */
function site_guides(): array {
    $g = fn(string $title, string $desc, string $lead, string $body) => ['title' => $title, 'description' => $desc, 'blocks' => [
        ['type' => 'hero', 'variant' => 'page', 'kicker' => 'Guide', 'title' => $title, 'text' => $lead, 'image' => '', 'buttons' => []],
        ['type' => 'text', 'title' => '', 'align' => 'gauche', 'body' => $body],
    ]];
    return [
        'guide-organiser-fete-de-village' => $g('Organiser une fête de village : le guide',
            'Les étapes pour organiser une fête de village ou un 14 juillet : date, programme, démarches, technique, communication et jour J.',
            'Les étapes, de l\'idée au jour J, pour une fête réussie et sans stress.',
            "## 1. Fixer la date et le lieu\nVérifiez le calendrier des communes voisines pour éviter les doublons, et prévoyez une solution de repli en cas de pluie (salle, chapiteau, préau).\n\n## 2. Définir le budget\nListez les postes de dépense avant de choisir le programme : spectacles, technique, sécurité, communication, buvette. Notre [guide du budget](/guide-budget-spectacle/) détaille chaque poste.\n\n## 3. Choisir le programme\nAlternez les temps forts : une [déambulation](/spectacle-de-rue/) l'après-midi pour animer les rues, un spectacle pour les familles, puis un temps fort le soir, par exemple un [feu d'artifice](/feux-artifice/).\n\n## 4. Faire les démarches\nAutorisations en mairie, déclaration de la musique, buvette, sécurité : tout est dans notre [guide des démarches](/guide-demarches-spectacle/).\n\n## 5. Prévoir la technique\nChaque fiche spectacle indique ses besoins (espace, électricité, son). Ce qui manque se loue : voir la [location de matériel](/location-materiel/).\n\n## 6. Communiquer\nAffiches chez les commerçants, bulletin municipal, réseaux sociaux de la commune, presse locale.\n\n## 7. Le jour J\nUn responsable par poste (accueil des artistes, buvette, sécurité), un plan du site et un numéro joignable pour les artistes."),
        'guide-budget-spectacle' => $g('Budget d\'un spectacle : les postes à prévoir',
            'Ce que comprend le prix d\'un spectacle pour une fête ou un 14 juillet : cession, déplacements, repas, hébergement, technique, droits d\'auteur.',
            'Ce que comprend le prix d\'un spectacle, poste par poste, pour éviter les mauvaises surprises.',
            "## Le prix de cession\nC'est le prix du spectacle lui-même. Il comprend les salaires des artistes, leurs cotisations sociales et le travail de production. Avec CREANYX, les artistes sont déclarés par nous : vous n'avez aucune paie à faire.\n\n## Les frais de déplacement\nIls dépendent de la distance entre le point de départ des artistes et votre commune. Notre [créateur de devis](/devis/) les calcule automatiquement.\n\n## Repas et hébergement\nRepas des artistes le jour de la représentation, et hébergement si la distance ou les horaires l'imposent. Vous pouvez aussi les fournir vous-même : dites-le dans votre demande.\n\n## La technique\nSon, lumière, scène, électricité : certains spectacles sont autonomes, d'autres demandent du matériel. Voir la [location de matériel](/location-materiel/).\n\n## Les droits d'auteur\nSi de la musique est diffusée ou jouée, l'organisateur doit en obtenir l'autorisation auprès de la Sacem et payer les droits correspondants. Voir notre [guide des démarches](/guide-demarches-spectacle/).\n\n## Le reste\nSécurité, communication, assurance de la manifestation.\n\n## Obtenir un prix\nLe [créateur de devis](/devis/) donne en deux minutes une fourchette tout compris selon la date et votre commune."),
        'guide-preparer-14-juillet' => $g('Préparer son 14 juillet : le calendrier',
            'Fête nationale, bal, feu d\'artifice, spectacles : le calendrier pour préparer le 14 juillet de votre commune sans précipitation.',
            'Le calendrier pour préparer le 14 juillet de votre commune, de l\'hiver au jour J.',
            "Les dates de juillet sont les plus demandées de l'année, pour les artistes comme pour les artificiers : plus on s'y prend tôt, plus le choix est large.\n\n## En hiver : décider du programme et du budget\nFixez avec le conseil municipal ou le comité des fêtes le programme de la journée et l'enveloppe disponible. Un 14 juillet classique enchaîne souvent une animation l'après-midi, un repas ou un bal, puis le [feu d'artifice](/feux-artifice/). Notre [guide du budget](/guide-budget-spectacle/) liste les postes à prévoir.\n\n## Au début du printemps : réserver spectacles et feu d'artifice\nChoisissez les spectacles dans le [catalogue](/fetes-ete-14-juillet/) et demandez un [devis](/devis/) : la fourchette de prix s'affiche tout de suite. Pour le feu, l'artificier prépare aussi les déclarations obligatoires.\n\n## À la signature : la date de report du feu\nEn juillet 2026, [au moins une trentaine de départements](https://www.ici.fr/infos/societe/14-juillet-face-au-risque-d-incendie-de-nombreux-feux-d-artifice-annules-dans-plusieurs-departements-6866398) ont annulé des feux à cause de la sécheresse. Écrivez une date de report au contrat et réservez aussi un spectacle sans flamme : quelques jours avant la fête, les artistes ne sont plus libres. Voir [feu interdit, les trois solutions](/feu-artifice-interdit/).\n\n## Au printemps : les démarches\nArrêtés de circulation et de stationnement, déclaration de la musique, buvette, sécurité : voir notre [guide des démarches](/guide-demarches-spectacle/).\n\n## En juin : la logistique\nPlan du site, emplacement du feu et périmètre de sécurité, électricité, solution de repli en cas de pluie, accueil et repas des artistes.\n\n## Le jour J\nUn responsable par poste, un numéro joignable pour les artistes et l'artificier, et une décision claire en cas de vent ou d'orage pour le feu d'artifice."),
        'guide-demarches-spectacle' => $g('Organiser un spectacle : les démarches',
            'Les démarches pour organiser un spectacle ou une fête : mairie, Sacem, déclaration des artistes (GUSO), buvette, assurance et sécurité.',
            'Les démarches à prévoir quand on organise un spectacle ou une fête ouverte au public.',
            "Les règles varient selon la commune et l'ampleur de l'événement : en cas de doute, renseignez-vous auprès de votre mairie.\n\n## La mairie\nUne manifestation sur la voie publique ou dans un lieu public se prévoit avec la mairie : occupation de l'espace, circulation, stationnement, sécurité. Selon l'ampleur, la préfecture peut aussi être concernée.\n\n## La musique : la Sacem\nDès que de la musique est diffusée ou jouée en public, l'organisateur doit en obtenir l'autorisation auprès de la Sacem. Les démarches se font sur [sacem.fr](https://www.sacem.fr).\n\n## Les artistes\nSi votre activité principale n'est pas le spectacle (commune, association, entreprise, CSE) et que vous engagez directement des artistes ou des techniciens, vous devez les déclarer via le [Guso](https://www.guso.fr), le guichet unique du spectacle vivant. Avec CREANYX, c'est nous l'employeur : vous signez un simple contrat de cession, sans aucune démarche sociale.\n\n## La licence d'entrepreneur de spectacles\nSi le spectacle n'est pas votre activité principale, vous n'avez aucune formalité à faire auprès du ministère de la Culture en deçà de sept représentations par an. À partir de sept, l'activité doit être déclarée. CREANYX détient les licences 2 et 3 : leurs numéros figurent sur chaque contrat.\n\n## La buvette\nUne association peut tenir une buvette temporaire avec l'autorisation du maire, dans la limite de cinq autorisations par an. Seules les boissons sans alcool et celles de moins de 18° (vin, bière, cidre) sont permises. Des règles particulières s'appliquent dans les enceintes sportives.\n\n## L'assurance\nVérifiez que votre responsabilité civile couvre la manifestation. De notre côté, nous fournissons notre attestation d'assurance sur simple demande.\n\n## Les feux d'artifice\nIls obéissent à des règles propres : voir notre page [feux d'artifice](/feux-artifice/)."),
    ];
}

function site_default_pages(): array {
    $devisCta = ['type' => 'cta', 'title' => 'Votre spectacle, votre date, votre budget', 'text' => 'Choisissez un ou plusieurs spectacles, indiquez la date et la commune : la fourchette de prix s\'affiche aussitôt, voyages, repas et hébergement compris.', 'buttons' => [site_btn('Créer mon devis', '/devis/'), site_btn('Voir les spectacles', '/spectacles/', true)]];
    return [
        // ============================================================ ACCUEIL
        'accueil' => ['title' => 'Spectacles clés en main et production d\'artistes', 'group' => 'Accueil',
            'description' => 'CREANYX, producteur de spectacles vivants licencié (L2 et L3) : spectacles clés en main pour les communes et les événements partout en France, gestion de production pour les compagnies, location de costumes et feux d\'artifice.',
            'blocks' => [
                ['type' => 'hero', 'variant' => 'accueil', 'kicker' => 'Producteur de spectacles vivants · partout en France', 'title' => 'Des spectacles qui font vivre vos événements',
                    'text' => 'Spectacles clés en main pour les communes, comités des fêtes, entreprises et CSE. Gestion de production pour les artistes et compagnies. Contrats, sécurité et démarches : c\'est pour nous.',
                    'image' => '', 'buttons' => [site_btn('J\'organise un événement', '/spectacles/'), site_btn('Je suis artiste ou compagnie', '/production-artistes/', true)]],
                ['type' => 'doors', 'title' => 'Vous êtes…', 'style' => 'photos', 'items' => [
                    ['title' => 'Une mairie ou un comité des fêtes', 'text' => 'Spectacles clés en main, facture sur Chorus Pro, paiement par mandat administratif, sans acompte.', 'href' => '/collectivites/', 'label' => 'Programmer un spectacle', 'image' => 'offer:reve-doree'],
                    ['title' => 'Une entreprise ou un CSE', 'text' => 'Fête du personnel, soirée, arbre de Noël : un événement monté pour vous, avec un seul contrat.', 'href' => '/creation-evenements/', 'label' => 'Créer mon événement', 'image' => '/assets/img/photos/huawei-scene.jpg'],
                    ['title' => 'Une association ou un festival', 'text' => 'Des spectacles prêts à jouer et un devis immédiat, voyages et repas compris.', 'href' => '/spectacles/', 'label' => 'Voir le catalogue', 'image' => 'offer:elmout'],
                    ['title' => 'Un artiste ou une compagnie', 'text' => 'Contrats, factures et paie sous nos licences, pour {{commission}} % des montants facturés.', 'href' => '/production-artistes/', 'label' => 'Confier ma production', 'image' => 'offer:remi-arteur-chantiste'],
                ]],
                ['type' => 'figures', 'title' => 'CREANYX en quelques chiffres', 'items' => [
                    ['value' => '2021', 'label' => 'année de création'],
                    ['value' => '20 à 40', 'label' => 'spectacles produits chaque année'],
                    ['value' => 'Toute la France', 'label' => 'de 20 à 40 communes et organisateurs chaque année'],
                    ['value' => 'Plus de {{nbCostumes}}', 'label' => 'costumes à l\'atelier'],
                ]],
                ['type' => 'doors', 'title' => 'Cinq univers, un seul interlocuteur', 'style' => 'photos', 'items' => [
                    ['title' => 'Spectacles', 'text' => 'Déambulations, magie, cirque, contes, musique : un catalogue prêt à jouer chez vous.', 'href' => '/spectacles/', 'label' => 'Voir les spectacles', 'image' => 'offer:auto'],
                    ['title' => 'Feux d\'artifice', 'text' => 'Conception et tir par un artificier certifié F4-T2, démarches en préfecture comprises.', 'href' => '/feux-artifice/', 'label' => 'Préparer mon feu', 'image' => '/assets/img/photos/feu-florence.jpg'],
                    ['title' => 'Fêtes d\'été et événements', 'text' => 'Des formules clés en main pour votre fête, ou un événement imaginé pour vous.', 'href' => '/fetes-ete-14-juillet/', 'label' => 'Préparer l\'été', 'image' => 'offer:les-sisters-bubling'],
                    ['title' => 'Location de matériel', 'text' => 'Louez son, lumière, micros et consoles pour vos cérémonies, fêtes et spectacles, livrés et installés si besoin.', 'href' => '/location-materiel/', 'label' => 'Louer du matériel', 'image' => 'offer:enceinte-colonne-elokance-line-pro-2'],
                    ['title' => 'Costumes', 'text' => 'Plus de {{nbCostumes}} pièces à louer et des créations sur mesure, nées dans notre atelier.', 'href' => '/costumes/', 'label' => 'Découvrir l\'atelier', 'image' => '/assets/img/photos/atelier-corsage-rouge.jpg'],
                ]],
                ['type' => 'steps', 'title' => 'Votre devis en trois étapes', 'intro' => 'Pas de formulaire interminable : la fourchette de prix s\'affiche avant même que vous laissiez vos coordonnées.', 'items' => [
                    ['title' => 'Choisissez', 'text' => 'Un ou plusieurs spectacles du catalogue, ajoutés à votre sélection.'],
                    ['title' => 'Indiquez la date et la commune', 'text' => 'Voyages, repas et hébergement sont estimés automatiquement selon la distance.'],
                    ['title' => 'Recevez la fourchette', 'text' => 'Puis le devis définitif après vérification de la date, sous {{delai}}.'],
                ]],
                ['type' => 'offers', 'title' => 'À programmer pour la saison qui vient', 'intro' => 'Une sélection de spectacles du catalogue. Chaque fiche donne la durée, le format, les besoins techniques et un devis immédiat.', 'theme' => 'saison', 'limit' => '6', 'filters' => false, 'une' => true],
                site_guarantees(),
                ['type' => 'clients', 'title' => 'Ils nous ont fait confiance', 'names' => "Huawei\nCinécréatis\nLe Théâtre des Présages\nLe Bal des Romances\nLa formation aux armes\nContre temps"],
                $devisCta,
            ]],

        // ============================================================ SPECTACLES
        'spectacles' => ['title' => 'Spectacles et animations pour vos événements', 'group' => 'Spectacles et événements',
            'description' => 'Catalogue de spectacles clés en main pour communes, comités des fêtes, CSE et entreprises : déambulations, magie, cirque, contes, musique, Noël. Devis immédiat partout en France.',
            'blocks' => [
                ['type' => 'hero', 'variant' => 'page', 'kicker' => 'Spectacles et événements', 'title' => 'Des spectacles clés en main, partout en France', 'text' => 'Choisissez, créez votre devis en deux minutes : contrats, sécurité et démarches sont pour nous.', 'image' => '', 'buttons' => [site_btn('Créer mon devis', '/devis/'), site_btn('Catalogue à imprimer (PDF)', '/spectacles/catalogue/', true)]],
                ['type' => 'offers', 'title' => 'Le catalogue', 'intro' => '', 'theme' => '', 'limit' => '', 'filters' => true, 'une' => false],
                ['type' => 'doors', 'title' => 'Besoin d\'autre chose ?', 'items' => [
                    ['title' => 'Fêtes d\'été et 14 juillet', 'text' => 'Animations de jour, spectacles du soir et feu d\'artifice : le programme complet de votre fête.', 'href' => '/fetes-ete-14-juillet/', 'label' => 'Préparer l\'été', 'image' => ''],
                    ['title' => 'Création d\'événements', 'text' => 'Un événement imaginé pour vous, avec les artistes et techniciens qu\'il faut.', 'href' => '/creation-evenements/', 'label' => 'En savoir plus', 'image' => ''],
                    ['title' => 'Location de matériel technique', 'text' => 'Enceintes, micros, consoles et lumière pour vos cérémonies, fêtes et spectacles.', 'href' => '/location-materiel/', 'label' => 'Voir le matériel', 'image' => ''],
                ]],
                site_guarantees(),
                ['type' => 'faq', 'title' => 'Questions fréquentes', 'items' => [
                    ['q' => 'Le prix affiché par le créateur de devis est-il définitif ?', 'a' => 'C\'est une estimation, calculée à partir du prix du spectacle et des frais de voyage, de repas et d\'hébergement selon la distance. Le devis définitif vous est envoyé après vérification de la date et des conditions techniques.'],
                    ['q' => 'Faut-il verser un acompte ?', 'a' => 'Non. Conformément aux usages de la profession, aucun acompte n\'est demandé. Le règlement intervient après la représentation, par virement ou par mandat administratif pour les collectivités.'],
                    ['q' => 'Qui déclare les artistes ?', 'a' => 'CREANYX, employeur des artistes et techniciens, verse les cachets et s\'acquitte des cotisations sociales. Vous signez un contrat de cession avec une structure licenciée.'],
                    ['q' => 'Et les droits d\'auteur (SACEM, SACD) ?', 'a' => 'Comme pour tout spectacle, l\'organisateur déclare l\'événement aux sociétés d\'auteurs. Nous vous indiquons ce qu\'il faut déclarer pour chaque spectacle.'],
                    ['q' => 'Que se passe-t-il en cas de pluie ?', 'a' => 'Pour un spectacle en plein air, prévoyez si possible une solution de repli couverte. Des intempéries rendant la représentation impossible ou dangereuse constituent un cas de force majeure : la décision est prise d\'un commun accord sur place.'],
                ]],
                $devisCta,
            ]],

        'fetes-ete-14-juillet' => ['title' => 'Spectacles pour les fêtes d\'été et le 14 juillet', 'group' => 'Spectacles et événements',
            'description' => 'Fête de village, 14 juillet, fête de la musique, marché nocturne : animations de jour, spectacles du soir et feux d\'artifice pour les communes et comités des fêtes, partout en France.',
            'blocks' => [
                ['type' => 'hero', 'variant' => 'page', 'title' => 'Votre fête d\'été, clés en main', 'text' => 'Artistes, programme et démarches : un seul contrat, de l\'après-midi jusqu\'au bouquet final.', 'image' => 'offer:les-sisters-bubling', 'buttons' => [site_btn('Voir les formules', '#formules'), site_btn('Créer mon devis', '/devis/', true)]],
                ['type' => 'pricing', 'title' => 'Trois formules, à composer à votre goût', 'items' => [
                    ['title' => 'Fête de village', 'price' => 'À partir de 2 800 €', 'text' => "Exemple de déroulé :\n- 15 h : déambulation dans les rues\n- 16 h 30 : spectacle jeune public\n- 21 h 30 : concert\nCompris : artistes déclarés, contrat de cession, sonorisation et technicien. Frais de déplacement en plus. Prix net : TVA non applicable."],
                    ['title' => 'Soirée guinguette du 13 juillet', 'price' => 'À partir de 5 200 €', 'text' => "Exemple de déroulé :\n- 19 h : déambulation à l'heure de l'apéritif\n- 20 h : guinguette : concert de musique populaire, jeux anciens, buvette\n- 22 h 15 : deuxième passage de la déambulation\n- 23 h : feu d'artifice\nCompris : artistes, sonorisation et technicien, artificier F4-T2, déclarations du feu. Frais de déplacement en plus. Prix net : TVA non applicable."],
                    ['title' => 'Marché nocturne', 'price' => 'À partir de 2 600 €', 'text' => "Exemple de déroulé :\n- 18 h à 23 h : personnages costumés et déambulations entre les stands\n- 21 h 30 : un spectacle pour rassembler le public\nCompris : artistes déclarés, costumes de l'atelier, contrat de cession, sonorisation et technicien. Frais de déplacement en plus. Prix net : TVA non applicable."],
                ]],
                ['type' => 'steps', 'title' => 'Quand réserver ?', 'intro' => 'Les programmes d\'été se bouclent tôt : voici le calendrier qui marche.', 'items' => [
                    ['title' => 'Janvier à mars : le budget', 'text' => 'Notre fourchette de prix vous aide à inscrire la fête au budget. Le devis définitif suit sous {{delai}}.'],
                    ['title' => 'Avril et mai : le contrat', 'text' => 'Choix des spectacles, contrat de cession signé en ligne et besoins techniques transmis.'],
                    ['title' => 'Un mois avant : les démarches', 'text' => 'Pour le feu d\'artifice, nous déposons la déclaration en préfecture et en mairie.'],
                    ['title' => 'Le jour J', 'text' => 'Les artistes s\'installent et jouent. Vous profitez de votre fête.'],
                ]],
                ['type' => 'offers', 'title' => 'Spectacles pour l\'été', 'intro' => '', 'theme' => 'ete', 'limit' => '9', 'filters' => false, 'une' => false],
                ['type' => 'cards', 'title' => 'Pensé pour les communes', 'intro' => '', 'items' => [
                    ['icon' => 'calendrier', 'title' => 'Avant le vote du budget', 'text' => 'Une fourchette chiffrée tout de suite, un devis définitif sous {{delai}} pour l\'inscrire au budget.'],
                    ['icon' => 'mairie', 'title' => 'Chorus Pro', 'text' => 'Facture déposée sur Chorus Pro, paiement par mandat administratif à 30 jours, sans acompte.'],
                    ['icon' => 'securite', 'title' => 'Sécurité', 'text' => 'Besoins techniques et espace de jeu précisés sur chaque fiche, pour préparer l\'arrêté et l\'accueil du public.'],
                ]],
                ['type' => 'faq', 'title' => 'Les questions des comités des fêtes', 'items' => [
                    ['q' => 'Peut-on mélanger les formules ?', 'a' => 'Oui. Chaque formule est un point de départ : composez votre programme avec le créateur de devis, spectacle par spectacle.'],
                    ['q' => 'Et s\'il pleut ?', 'a' => 'Prévoyez si possible un repli couvert. Des intempéries qui rendent la représentation impossible ou dangereuse sont un cas de force majeure : la décision se prend d\'un commun accord sur place.'],
                    ['q' => 'Qui s\'occupe de la sécurité ?', 'a' => 'Chaque fiche précise l\'espace de jeu et les besoins techniques, pour préparer l\'arrêté et l\'accueil du public. Pour le feu d\'artifice, notre artificier définit la zone de sécurité.'],
                    ['q' => 'Et si le feu d\'artifice est interdit ?', 'a' => 'Le reste de la fête a lieu. Pour le feu, une date de report s\'écrit au contrat dès la signature. Voir [feu interdit, les trois solutions](/feu-artifice-interdit/).'],
                    ['q' => 'Faut-il déclarer la fête à la SACEM ?', 'a' => 'Comme pour tout spectacle, l\'organisateur déclare l\'événement aux sociétés d\'auteurs. Nous vous indiquons ce qu\'il faut déclarer pour chaque spectacle.'],
                ]],
                $devisCta,
            ]],

        'creation-evenements' => ['title' => 'Création d\'événements sur mesure', 'group' => 'Spectacles et événements',
            'description' => 'CREANYX imagine et produit votre événement : inauguration, fête du personnel, soirée de gala, festival, Noël. Artistes, costumes, technique et feux d\'artifice sous un même toit.',
            'blocks' => [
                ['type' => 'hero', 'variant' => 'page', 'title' => 'Votre événement, imaginé de A à Z', 'text' => 'Artistes, costumes, son et lumière, feu d\'artifice : une seule maison pour tout créer, et un seul contrat.', 'image' => 'offer:eva-viktor', 'buttons' => [site_btn('Parler de mon projet', '#demande'), site_btn('Voir les formats', '#formules', true)]],
                ['type' => 'cards', 'title' => 'Ce que nous savons faire sous un même toit', 'intro' => 'Là où il faut d\'ordinaire quatre prestataires, vous n\'en avez qu\'un.', 'items' => [
                    ['icon' => 'etoile', 'title' => 'Les artistes', 'text' => 'Déambulations, magie, cirque, musique : notre catalogue et nos réseaux.'],
                    ['icon' => 'costume', 'title' => 'Les costumes', 'text' => 'Notre atelier habille artistes, figurants et équipes selon le thème de votre événement.'],
                    ['icon' => 'musique', 'title' => 'La technique', 'text' => 'Son, micros et consoles de notre parc, installés et réglés pour votre lieu.'],
                    ['icon' => 'feu', 'title' => 'Les feux', 'text' => 'Un feu d\'artifice ou un final pyrotechnique tiré par notre artificier certifié F4-T2.'],
                ]],
                ['type' => 'steps', 'title' => 'Notre méthode en quatre temps', 'intro' => '', 'items' => [
                    ['title' => 'L\'écoute', 'text' => 'Votre public, votre lieu, votre budget, ce que vous voulez que vos invités retiennent.'],
                    ['title' => 'Le concept', 'text' => 'Un thème, une ambiance et un déroulé, présentés avec un projet chiffré.'],
                    ['title' => 'La production', 'text' => 'Artistes, costumes, technique, contrats et démarches : nous coordonnons tout.'],
                    ['title' => 'Le jour J', 'text' => 'Notre régie est sur place du montage au démontage. Vous profitez de votre événement.'],
                ]],
                ['type' => 'pricing', 'title' => 'Les formats que nous créons', 'items' => [
                    ['title' => 'Inauguration et lancement', 'price' => 'Sur devis', 'text' => "Un temps fort pour ouvrir un lieu ou présenter un projet.\n- accueil animé et personnages costumés\n- spectacle court ou final pyrotechnique\n- sonorisation des discours"],
                    ['title' => 'Fête du personnel et CSE', 'price' => 'Sur devis', 'text' => "Une journée ou une soirée pour réunir les équipes.\n- thème et décor costumé\n- spectacles et animations pour tous les âges\n- arbre de Noël pour les enfants"],
                    ['title' => 'Festival et fête de commune', 'price' => 'Sur devis', 'text' => "Une programmation complète sur une ou plusieurs journées.\n- programmation artistique\n- technique et régie\n- feu d'artifice de clôture"],
                ]],
                ['type' => 'steps', 'title' => 'Trois événements créés par CREANYX', 'intro' => 'Un bal privé, un spectacle dans un monument, une soirée d\'entreprise.', 'items' => [
                    ['title' => 'Le Bal des Romances', 'text' => "Bal costumé privé dans l'esprit des romances du XIXe siècle, façon Bridgerton, au château Arribas en Seine-et-Marne, pour 200 invités. Nous avons créé et géré tout l'événement : comédiens, combats de cascadeurs, duel au pistolet, deux orchestres pour le bal. Chacun en costume d'époque.", 'image' => '/assets/img/photos/bal-voyante.jpg'],
                    ['title' => 'La Nuit des Légendes – Le Graal', 'text' => "Un spectacle de contes d'une heure dans les monuments historiques : la quête du Graal par Lancelot, Perceval et Gauvain, chevaliers de la Table ronde. Mise en lumière du lieu et bande-son originale créées pour le spectacle. La première, à l'église de Sainville, a affiché complet.", 'image' => '/assets/img/photos/graal-public-orange.jpg'],
                    ['title' => 'Les 10 ans de Huawei Digital Power France', 'text' => "L'animation d'un concert symphonique, cordes et voix, pour les 10 ans de Huawei Digital Power France, au palace Shangri-La, à Paris.", 'image' => '/assets/img/photos/huawei-scene.jpg'],
                ]],
                ['type' => 'gallery', 'title' => 'La Nuit des Légendes – Le Graal, en images', 'images' => ['/assets/img/photos/graal-nef.jpg', '/assets/img/photos/graal-public-bleu.jpg', '/assets/img/photos/graal-chevalier.jpg', '/assets/img/photos/graal-coffre.jpg', '/assets/img/photos/graal-calice.jpg', '/assets/img/photos/graal-drape.jpg']],
                ['type' => 'gallery', 'title' => 'Les 10 ans de Huawei Digital Power France, en images', 'images' => ['/assets/img/photos/huawei-cordes.jpg', '/assets/img/photos/huawei-salon.jpg', '/assets/img/photos/huawei-repetition.jpg', '/assets/img/photos/huawei-artistes.jpg']],
                ['type' => 'offers', 'title' => 'Des spectacles à intégrer à votre événement', 'intro' => '', 'theme' => '', 'limit' => '6', 'filters' => false, 'une' => true],
                ['type' => 'contact', 'title' => 'Parlez-nous de votre événement', 'intro' => 'Date, lieu, nombre d\'invités, ambiance recherchée : quelques lignes suffisent pour commencer.', 'sujet' => 'evenement'],
            ]],

        'location-materiel' => ['title' => 'Location de matériel technique', 'group' => 'Spectacles et événements',
            'description' => 'Location d\'enceintes, de consoles, de micros et de lumière pour vos cérémonies, fêtes et spectacles : prix au week-end, retrait près d\'Angerville ou livraison calculée en ligne.',
            'blocks' => [
                ['type' => 'hero', 'variant' => 'page', 'title' => 'Le matériel de vos événements, à louer', 'text' => 'Son et lumière : le matériel de nos spectacles, loué au week-end pour vos cérémonies, fêtes et concerts.', 'image' => 'offer:enceinte-colonne-elokance-line-pro-2', 'buttons' => [site_btn('Voir le matériel', '#materiel'), site_btn('Demander un devis', '#demande', true)]],
                ['type' => 'gear', 'title' => 'Le matériel à louer', 'intro' => 'Prix au week-end, du vendredi au lundi, et à la semaine. La caution est rendue au retour du matériel.'],
                ['type' => 'pricing', 'title' => 'Des packs selon votre événement', 'items' => [
                    ['title' => 'Cérémonie et discours', 'price' => '75 €', 'text' => "Le week-end.\n- 1 enceinte colonne Elokance Line Pro 2\n- 1 micro sans fil HF\nPour une inauguration, des vœux ou une cérémonie en plein air."],
                    ['title' => 'Fête et soirée', 'price' => '155 €', 'text' => "Le week-end.\n- 2 enceintes colonnes Elokance Line Pro 2\n- 1 console T.mix 8 entrées\n- 1 micro sans fil HF\nPour une fête de village, un repas dansant ou une soirée DJ."],
                    ['title' => 'Spectacle et concert', 'price' => '265 €', 'text' => "Le week-end.\n- 3 enceintes colonnes Elokance Line Pro 2\n- 1 console T.mix 8 entrées\n- 1 micro casque Shure\n- 1 micro filaire Sennheiser\nPour un petit concert, un spectacle ou une scène ouverte."],
                    ['title' => 'Lumière de soirée', 'price' => '225 €', 'text' => "Le week-end.\n- 8 projecteurs PAR LED\n- 2 barres LED\n- 1 lyre motorisée\n- 1 interface DMX USB\nPour une piste de danse, une scène ou une façade mise en couleurs."],
                ]],
                ['type' => 'cards', 'title' => 'En option', 'intro' => 'Un pack coûte 10 % de moins que ses articles loués séparément.', 'items' => [
                    ['icon' => 'lieu', 'title' => 'Livraison', 'text' => 'Nous livrons et reprenons le matériel sur le lieu de votre événement. Le prix dépend de la distance depuis notre dépôt : calculez-le ci-dessus. Le retrait au dépôt est gratuit.'],
                    ['icon' => 'outil', 'title' => 'Installation', 'text' => 'Notre technicien monte et règle le matériel avant votre événement, puis le démonte. Elle est comprise dans l\'option technicien.'],
                    ['icon' => 'contact', 'title' => 'Technicien', 'text' => 'Un technicien son et lumière reste sur place toute la journée : {{cachetTechnicien}} par jour (1 cachet), plus ses repas, et sa nuit si l\'événement est loin.'],
                ]],
                ['type' => 'faq', 'title' => 'Questions fréquentes', 'items' => [
                    ['q' => 'Où récupérer le matériel ?', 'a' => 'Notre dépôt se trouve en Eure-et-Loir, près d\'Angerville, entre Chartres, Étampes et Orléans. Le lieu exact vous est communiqué après la réservation, pour la sécurité de nos locaux.'],
                    ['q' => 'Que comprend le week-end ?', 'a' => 'Le retrait le vendredi et le retour le lundi. Pour une location plus longue, choisissez le prix à la semaine.'],
                    ['q' => 'Comment réserver ?', 'a' => 'Cliquez sur « Réserver » sous l\'article, ou appelez-nous au {{telephone}}. Nous confirmons la disponibilité, la livraison et les options avant toute réservation.'],
                    ['q' => 'Faut-il verser une caution ?', 'a' => 'Oui. Son montant est indiqué sous chaque article ; pour plusieurs articles, les cautions s\'additionnent. Elle est versée au retrait ou à la livraison, par chèque non encaissé ou par virement, et rendue au retour du matériel après vérification. Une casse ou une perte est déduite de la caution.'],
                    ['q' => 'Quel matériel lumière proposez-vous ?', 'a' => '8 projecteurs PAR LED, 2 barres LED, 1 lyre motorisée, 4 pico projecteurs LED et 1 interface DMX USB pour piloter le tout depuis un ordinateur.'],
                ]],
                ['type' => 'contact', 'title' => 'Votre demande de location', 'intro' => 'Indiquez les dates, le lieu et le matériel souhaité : nous vous répondons sous {{delai}}.', 'sujet' => 'son'],
            ]],

        // ============================================================ PRODUCTION
        'production-artistes' => ['title' => 'Production d\'artistes : nous gérons, vous créez', 'group' => 'Production d\'artistes',
            'description' => 'Gestion de production pour compagnies et artistes : contrats, devis, factures et paie sous licences L2 et L3, pour {{commission}} % des montants facturés.',
            'blocks' => [
                ['type' => 'hero', 'variant' => 'sombre', 'kicker' => 'Pour les artistes et les compagnies', 'title' => 'Vous créez, nous gérons', 'text' => 'Contrats, devis, factures et paie de vos artistes, par une structure licenciée (L2 et L3). Un seul tarif, annoncé d\'emblée : {{commission}} % des montants facturés.', 'image' => '', 'buttons' => [site_btn('Calculer ma part', '#ma-part'), site_btn('Confier ma production', '#confier', true)]],
                ['type' => 'split', 'kicker' => 'Pour qui ?', 'title' => 'Compagnies, artistes et associations sans licence ou sans administrateur', 'body' => "Vous jouez, vous vendez vos dates, mais l'administratif vous prend un temps précieux — ou vous n'avez pas de licence d'entrepreneur de spectacles pour signer vos contrats.\n\nCREANYX devient votre producteur : nous établissons les contrats avec les organisateurs, facturons, et salarions vos artistes en respectant la convention collective. Vous gardez la main sur votre spectacle et vos choix artistiques.", 'image' => '', 'reverse' => false, 'buttons' => []],
                ['type' => 'pricing', 'title' => 'Un tarif clair', 'items' => [
                    ['title' => 'Gestion de production', 'price' => '{{commission}} %', 'text' => "des montants facturés pour vos dates.\n- contrats de cession adaptés à chaque organisateur\n- devis et factures, dépôt Chorus Pro pour les collectivités\n- paie et déclarations de vos artistes\n- signature électronique et relances automatiques"],
                    ['title' => 'Diffusion', 'price' => '20 %', 'text' => "des montants des dates que nous vendons pour vous, en option.\nVotre spectacle présenté dans nos mailings aux communes, nos espaces programmateurs et le catalogue du site. Aucun chiffre de ventes n'est promis."],
                ]],
                ['type' => 'part', 'title' => 'Calculez votre part', 'intro' => 'Pour chaque date que vous vendez et que nous gérons.'],
                ['type' => 'cards', 'title' => 'Ce qui fait la différence', 'intro' => '', 'items' => [
                    ['icon' => 'licence', 'title' => 'Deux licences', 'text' => 'Licences L2 (producteur) et L3 (diffuseur) : nous pouvons produire et diffuser vos spectacles.'],
                    ['icon' => 'outil', 'title' => 'Des outils de pro', 'text' => 'Contrats conformes selon le type de client, signature électronique, relances automatiques, calcul des minima de la convention collective.'],
                    ['icon' => 'mairie', 'title' => 'Prêts pour les mairies', 'text' => 'Facturation Chorus Pro et documents administratifs à jour dans un coffre-fort, envoyés en un clic.'],
                    ['icon' => 'contact', 'title' => 'Un interlocuteur unique', 'text' => 'Un seul contact, joignable, qui connaît votre spectacle et vos organisateurs.'],
                ]],
                ['type' => 'steps', 'title' => 'Comment ça marche', 'intro' => '', 'items' => [
                    ['title' => 'Premier échange', 'text' => 'Nous découvrons votre spectacle, votre équipe et vos dates prévues.'],
                    ['title' => 'Convention signée en ligne', 'text' => 'Une convention de production d\'un an, renouvelée automatiquement, fixe notre rôle et nos taux.'],
                    ['title' => 'Pour chaque date', 'text' => 'Nous établissons le contrat avec l\'organisateur, la facture et la paie de vos artistes.'],
                    ['title' => 'Le reversement', 'text' => 'L\'organisateur nous règle ; nous reversons la part de la compagnie dans les 15 jours, avec un relevé détaillé.'],
                ]],
                ['type' => 'faq', 'title' => 'Vos questions', 'items' => [
                    ['q' => 'Qui est l\'employeur des artistes ?', 'a' => 'CREANYX, en tant que producteur du spectacle pour les dates gérées : nous établissons les contrats de travail, versons les salaires et déclarons les cotisations.'],
                    ['q' => 'Est-ce que vous vendez mon spectacle ?', 'a' => 'La gestion de production couvre l\'administratif des dates que vous vendez. La diffusion est une option distincte, sans promesse de ventes.'],
                    ['q' => 'Dans quels délais suis-je payé ?', 'a' => 'Dans les 15 jours qui suivent le paiement de l\'organisateur, avec un relevé détaillé : montant encaissé, salaires et charges, frais, notre rémunération.'],
                    ['q' => 'Que se passe-t-il en cas d\'annulation ?', 'a' => 'Les contrats que nous signons prévoient un barème d\'annulation : aucune indemnité plus de 30 jours avant la représentation, 50 % du prix entre 30 et 15 jours, 100 % à moins de 15 jours. L\'indemnité versée par l\'organisateur est traitée comme une date jouée, au même taux.'],
                    ['q' => 'Comment arrêter ?', 'a' => 'La convention dure un an et se renouvelle automatiquement. Chacun peut y mettre fin avec un préavis d\'un mois ; les dates déjà signées sont jouées aux conditions prévues.'],
                ]],
                ['type' => 'contact', 'title' => 'Confier ma production', 'intro' => 'Présentez-nous votre compagnie en quelques lignes : nous revenons vers vous sous {{delai}}.', 'sujet' => 'compagnie'],
            ]],

        // ============================================================ COSTUMES
        'costumes' => ['title' => 'Costumes de scène : location et création sur mesure', 'group' => 'Costumes',
            'description' => 'L\'atelier CREANYX : costumes cousus main, plus de {{nbCostumes}} pièces à louer pour le théâtre, le cinéma et l\'événementiel, et des créations sur mesure.',
            'blocks' => [
                ['type' => 'hero', 'variant' => 'plein', 'title' => 'L\'atelier où naissent les personnages', 'text' => 'Costumes cousus main, à louer ou créés sur mesure pour la scène, le cinéma et vos événements.', 'image' => '/assets/img/photos/atelier-kimono-eventail.jpg', 'buttons' => [site_btn('Louer un costume', '/costumes/location/'), site_btn('Créer sur mesure', '/costumes/creation/', true)]],
                ['type' => 'split', 'title' => 'CREANYX est née dans un atelier', 'body' => "Avant les spectacles, il y avait l'aiguille. CREANYX a d'abord été un atelier de création de costumes. Les compagnies sont venues pour un pourpoint, une robe, un masque, puis pour le reste : les artistes, la production, l'événement.\n\nL'atelier est resté le cœur de la maison. On y dessine, on y coupe, on y coud et on y essaie, pièce par pièce.", 'image' => '/assets/img/photos/atelier-atelier-travail.jpg', 'reverse' => false, 'buttons' => [site_btn('Notre histoire', '/a-propos/', true)]],
                ['type' => 'steps', 'title' => 'De l\'esquisse au costume', 'intro' => '', 'items' => [
                    ['title' => 'L\'esquisse', 'text' => 'Le personnage prend forme sur le papier : silhouette, couleurs, références.', 'image' => '/assets/img/photos/atelier-esquisse-robe.jpg'],
                    ['title' => 'Les matières', 'text' => 'Étoffes, cuirs et ornements choisis pour le rendu et pour la scène.', 'image' => '/assets/img/photos/atelier-outils-cuir.jpg'],
                    ['title' => 'La couture', 'text' => 'Patronage, coupe et assemblage, à la main ou à la machine.', 'image' => '/assets/img/photos/atelier-couture-machine.jpg'],
                    ['title' => 'Les essayages', 'text' => 'Sur mannequin puis sur l\'artiste, jusqu\'au dernier ajustement.', 'image' => '/assets/img/photos/atelier-corsage-rouge.jpg'],
                    ['title' => 'En scène', 'text' => 'Le costume prend vie : il bouge, il tient, il raconte.', 'image' => '/assets/img/photos/atelier-robe-rouge.jpg'],
                ]],
                ['type' => 'gallery', 'title' => 'Médiéval et Renaissance', 'images' => ['/assets/img/photos/atelier-chevalier.jpg', '/assets/img/photos/atelier-tabard-medieval.jpg', '/assets/img/photos/atelier-manteau-renaissance.jpg', '/assets/img/photos/atelier-pourpoint-violet.jpg', '/assets/img/photos/atelier-pourpoint-rouge.jpg', '/assets/img/photos/atelier-guerrier-fourrure.jpg']],
                ['type' => 'gallery', 'title' => 'Robes, corsets et dentelles', 'images' => ['/assets/img/photos/atelier-corset-brode.jpg', '/assets/img/photos/atelier-corset-dos.jpg', '/assets/img/photos/atelier-robe-dentelle.jpg', '/assets/img/photos/atelier-robe-bleue.jpg', '/assets/img/photos/atelier-robe-rouge-foret.jpg', '/assets/img/photos/atelier-kimono.jpg']],
                ['type' => 'gallery', 'title' => 'Fantastique et post-apocalyptique', 'images' => ['/assets/img/photos/atelier-masque-postapo.jpg', '/assets/img/photos/atelier-masque-crane.jpg', '/assets/img/photos/atelier-esquisse-tutu.jpg']],
                ['type' => 'doors', 'title' => 'Louer ou créer ?', 'style' => 'photos', 'items' => [
                    ['title' => 'Location de costumes', 'text' => 'Plus de {{nbCostumes}} pièces prêtes à porter, {{costumesPrix}} le week-end.', 'href' => '/costumes/location/', 'label' => 'Voir la location', 'image' => '/assets/img/photos/atelier-manteau-renaissance.jpg'],
                    ['title' => 'Création sur mesure', 'text' => 'Un costume unique, dessiné et cousu pour votre personnage.', 'href' => '/costumes/creation/', 'label' => 'Voir la création', 'image' => '/assets/img/photos/atelier-esquisse-tutu.jpg'],
                ]],
            ]],
        'costumes/location' => ['title' => 'Location de costumes', 'group' => 'Costumes',
            'description' => 'Plus de {{nbCostumes}} costumes historiques et fantastiques à louer pour le théâtre, le cinéma et l\'événementiel, {{costumesPrix}} le week-end. Tarifs semaine, mois et associations.',
            'blocks' => [
                ['type' => 'hero', 'variant' => 'plein', 'title' => 'Louez l\'histoire, vivez la scène', 'text' => 'Plus de {{nbCostumes}} costumes cousus main, du Moyen Âge au fantastique, prêts pour votre spectacle ou votre fête.', 'image' => '/assets/img/photos/atelier-robe-dentelle.jpg', 'buttons' => [site_btn('Réserver', '#demande'), site_btn('Voir les tarifs', '#formules', true)]],
                ['type' => 'pricing', 'title' => 'Des formules pour chaque projet', 'items' => [
                    ['title' => 'Le week-end', 'price' => '{{costumesPrix}}', 'text' => "Par costume complet.\n- idéal pour une fête, un festival, une soirée\n- livraison en sus"],
                    ['title' => 'Semaine et mois', 'price' => 'Sur devis', 'text' => "Pour les longues productions : théâtre, tournage, saison.\n- tarif dégressif selon le volume\n- conseil et ajustements compris"],
                    ['title' => 'Associations', 'price' => 'Tarif réduit', 'text' => "Pour les associations, comités des fêtes et troupes amateurs.\n- 20 % de réduction sur présentation des statuts"],
                ]],
                ['type' => 'cards', 'title' => 'Pourquoi louer à l\'atelier ?', 'intro' => '', 'items' => [
                    ['icon' => 'costume', 'title' => 'Des costumes faits main', 'text' => 'Nos pièces sortent de l\'atelier : coupes, matières et finitions pensées pour la scène.'],
                    ['icon' => 'contact', 'title' => 'Un conseil sur mesure', 'text' => 'Nous vous guidons selon votre projet, votre budget et vos délais.'],
                    ['icon' => 'stock', 'title' => 'Plus de {{nbCostumes}} références', 'text' => 'Médiéval, Renaissance, XVIIIe, Belle Époque, fantastique, post-apocalyptique.'],
                ]],
                ['type' => 'gallery', 'title' => 'Quelques pièces de l\'atelier', 'images' => ['/assets/img/photos/atelier-chevalier.jpg', '/assets/img/photos/atelier-tabard-medieval.jpg', '/assets/img/photos/atelier-pourpoint-violet.jpg', '/assets/img/photos/atelier-corset-brode.jpg', '/assets/img/photos/atelier-robe-bleue.jpg', '/assets/img/photos/atelier-masque-postapo.jpg']],
                ['type' => 'steps', 'title' => 'Comment fonctionne la location ?', 'intro' => 'Nous vous accompagnons de la sélection à la restitution.', 'items' => [
                    ['title' => 'Demande et sélection', 'text' => 'Décrivez votre projet : époque, personnages, tailles, dates. Nous vous proposons les pièces adaptées.'],
                    ['title' => 'Essai et ajustements', 'text' => 'Un essayage peut être organisé, et les ajustements faits à l\'atelier.'],
                    ['title' => 'Livraison et retour', 'text' => 'Recevez vos costumes prêts à porter, puis rendez-les au plus tard le mardi suivant. Caution : 150 € par costume complet, rendue au retour.'],
                ]],
                ['type' => 'contact', 'title' => 'Demander une location', 'intro' => 'Époque, personnages, tailles, dates : décrivez votre besoin. Les conditions de location sont détaillées [ici](/conditions-location/).', 'sujet' => 'costumes'],
            ]],
        'costumes/creation' => ['title' => 'Création de costumes sur mesure', 'group' => 'Costumes',
            'description' => 'Costumes créés sur mesure dans l\'atelier CREANYX pour le cinéma, le théâtre et les événements : esquisse, matières, patronage, couture, essayages.',
            'blocks' => [
                ['type' => 'hero', 'variant' => 'plein', 'title' => 'Chaque costume commence par une vision', 'text' => 'Vous imaginez le personnage. Nous le dessinons, le coupons et le cousons pour qu\'il vive sur scène.', 'image' => '/assets/img/photos/atelier-couture-machine.jpg', 'buttons' => [site_btn('Demander une création', '#demande')]],
                ['type' => 'steps', 'title' => 'De l\'idée à la scène', 'intro' => '', 'items' => [
                    ['title' => 'Inspiration et esquisse', 'text' => 'Échange avec vous, choix du style et des références, premiers croquis.', 'image' => '/assets/img/photos/atelier-esquisse-tutu.jpg'],
                    ['title' => 'Sélection des matières', 'text' => 'Étoffes, textures, couleurs et ornements selon le rendu recherché.', 'image' => '/assets/img/photos/atelier-outils-cuir.jpg'],
                    ['title' => 'Patronage et coupe', 'text' => 'Patrons réalisés à la main, coupe selon vos mesures.', 'image' => '/assets/img/photos/atelier-corset-dos.jpg'],
                    ['title' => 'Assemblage et finitions', 'text' => 'Couture à la main ou à la machine, essayage et derniers ajustements.', 'image' => '/assets/img/photos/atelier-corsage-rouge.jpg'],
                ]],
                ['type' => 'split', 'title' => 'Pensé pour la scène, pas pour la vitrine', 'body' => "Un costume de scène se porte longtemps, sous la lumière, en mouvement. Nous choisissons des coupes qui laissent jouer l'artiste, des matières qui tiennent les tournées et des finitions qui se voient du premier rang comme du dernier.\n\n- théâtre, cabaret et danse\n- cinéma et tournages\n- fêtes historiques et événements", 'image' => '/assets/img/photos/atelier-corset-brode.jpg', 'reverse' => true, 'buttons' => []],
                ['type' => 'gallery', 'title' => 'Créations de l\'atelier', 'images' => ['/assets/img/photos/atelier-robe-rouge-foret.jpg', '/assets/img/photos/atelier-pourpoint-rouge.jpg', '/assets/img/photos/atelier-guerrier-fourrure.jpg', '/assets/img/photos/atelier-manteau-renaissance.jpg', '/assets/img/photos/atelier-masque-crane.jpg', '/assets/img/photos/atelier-kimono.jpg']],
                ['type' => 'contact', 'title' => 'Prêt à créer votre pièce unique ?', 'intro' => 'Parlez-nous de vos personnages, de vos univers et de vos délais. Un devis suit après le premier échange.', 'sujet' => 'costumes'],
            ]],

        // ============================================================ FEUX
        'feux-artifice' => ['title' => 'Feux d\'artifice pour communes et événements', 'group' => 'Feux d\'artifice',
            'description' => 'Feux d\'artifice traditionnels et pyro-symphoniques pour communes et événements privés : conception, tir par un artificier certifié F4-T2, déclaration en préfecture et dossier de sécurité compris.',
            'blocks' => [
                ['type' => 'hero', 'variant' => 'plein', 'title' => 'Le bouquet final de votre fête', 'text' => 'Conception, tir par un artificier certifié F4-T2 et déclarations en préfecture : vous n\'avez plus qu\'à lever les yeux.', 'image' => '/assets/img/photos/feu-florence.jpg', 'buttons' => [site_btn('Demander une étude', '#demande'), site_btn('Voir les formules', '#formules', true)]],
                ['type' => 'pricing', 'title' => 'Des feux prêts à tirer, ou sur mesure', 'items' => [
                    ['title' => 'Feu de fête de village', 'price' => 'À partir de 1 125 €', 'text' => "Pour les fêtes votives, les fêtes de quartier et les fins de saison.\n- durée : à partir de 3 minutes\n- prix net (TVA non applicable), frais de déplacement en plus\n- tir par un artificier certifié F4-T2\n- déclarations et dossier de sécurité compris"],
                    ['title' => 'Feu du 14 juillet', 'price' => 'À partir de 1 125 €', 'text' => "Le grand rendez-vous de l'été, pensé pour un large public.\n- durée : à partir de 3 minutes\n- prix net (TVA non applicable), frais de déplacement en plus\n- final en bouquet\n- déclarations et dossier de sécurité compris"],
                    ['title' => 'Spectacle pyromusical', 'price' => 'Sur devis', 'text' => "Le tir synchronisé sur une bande sonore choisie avec vous.\n- conception artistique sur mesure\n- plan de tir adapté au site\n- pour les communes et les événements d'exception"],
                ]],
                ['type' => 'split', 'title' => 'Nous gérons tout, du dossier au dernier bouquet', 'body' => "- conception du feu et du plan de tir\n- tir dirigé par un artificier certifié F4-T2\n- déclaration en préfecture et en mairie, au moins un mois avant le tir\n- dossier de sécurité et formulaire Cerfa pré-rempli pour la mairie\n- attestations d'assurance transmises pour vos démarches", 'image' => '/assets/img/photos/feu-lugano.jpg', 'reverse' => true, 'buttons' => [site_btn('Demander une étude', '#demande')]],
                ['type' => 'steps', 'title' => 'De la première idée au tir', 'intro' => '', 'items' => [
                    ['title' => 'Votre projet', 'text' => 'Date, lieu, public attendu, ambiance et budget : quelques minutes suffisent pour démarrer.'],
                    ['title' => 'La conception', 'text' => 'Choix des effets, durée, musique éventuelle et plan de tir adapté aux distances de sécurité.'],
                    ['title' => 'Les démarches', 'text' => 'Nous déposons les déclarations au moins un mois avant le tir et vous transmettons le dossier.'],
                    ['title' => 'Le soir du tir', 'text' => 'Montage, mise en sécurité de la zone et tir par notre artificier. Vous profitez du spectacle.'],
                ]],
                ['type' => 'cta', 'title' => 'Votre commune lance une consultation ?', 'text' => 'Pour un marché de feu d\'artifice, nous pouvons vous transmettre la présentation de la société, de la prestation et du site de tir à joindre au dossier.', 'buttons' => [site_btn('Nous écrire', '#demande')]],
                ['type' => 'quote', 'text' => 'Passionné par le spectacle vivant, j\'aurai à cœur de concevoir avec vous un événement mémorable. Si la sécurité est au cœur de mon métier, elle n\'empêchera jamais la magie d\'opérer.', 'author' => 'Renaud D., chef de tir – CREANYX'],
                ['type' => 'faq', 'title' => 'Questions fréquentes', 'items' => [
                    ['q' => 'Combien de temps à l\'avance faut-il réserver ?', 'a' => 'La déclaration en préfecture doit être faite au moins un mois avant le tir pour les feux qui l\'exigent. Pour le 14 juillet, réservez de préférence avant le printemps.'],
                    ['q' => 'Qu\'est-ce que la mairie doit fournir ?', 'a' => 'Un terrain de tir dégagé, avec les distances de sécurité adaptées au feu, et l\'accord du propriétaire. Nous vous indiquons tout lors de la préparation du dossier.'],
                    ['q' => 'Et s\'il y a du vent ou de la pluie ?', 'a' => 'L\'artificier décide sur place si le tir peut se faire en sécurité. Les conditions de report sont prévues au contrat.'],
                    ['q' => 'Et si le préfet interdit le feu ?', 'a' => 'Une date de report s\'écrit au contrat dès la signature. Voir [feu interdit, les trois solutions](/feu-artifice-interdit/).'],
                    ['q' => 'Peut-on tirer un feu en hiver ?', 'a' => 'Oui. La nuit tombe tôt et les enfants y assistent : voir [les feux d\'hiver](/feux-hiver-voeux-du-maire/).'],
                ]],
                ['type' => 'contact', 'title' => 'Préparer mon feu d\'artifice', 'intro' => 'Date, commune, formule souhaitée et budget envisagé : nous revenons vers vous sous {{delai}}.', 'sujet' => 'feux'],
            ]],

        'feu-artifice-interdit' => ['title' => 'Feu d\'artifice interdit : trois alternatives', 'group' => 'Feux d\'artifice',
            'description' => 'Feu d\'artifice interdit par le préfet ? Spectacle sans flamme, feu d\'hiver ou date de report au contrat : trois solutions pour garder la fête de votre commune.',
            'blocks' => [
                ['type' => 'hero', 'variant' => 'page', 'title' => 'Feu d\'artifice interdit ? Votre fête a lieu quand même.', 'text' => 'Un spectacle sans flamme, un feu en hiver ou une date de report déjà écrite au contrat : décidez avant le vote du budget.', 'image' => 'offer:les-nomades-dalanis', 'buttons' => [site_btn('Créer mon devis', '/devis/'), site_btn('Préparer ma fête', '#demande', true)]],
                ['type' => 'doors', 'title' => 'Trois solutions', 'style' => 'liens', 'items' => [
                    ['title' => 'Un spectacle sans flamme', 'text' => 'Déambulation, magie, cirque ou concert : réservé dès maintenant, il a lieu même si les feux sont interdits.', 'href' => '/spectacles/', 'label' => 'Voir les spectacles', 'image' => ''],
                    ['title' => 'Un feu en hiver', 'text' => 'Marché de Noël ou vœux du maire : la nuit tombe tôt, les enfants voient le feu avant le dîner.', 'href' => '/feux-hiver-voeux-du-maire/', 'label' => 'Préparer un feu d\'hiver', 'image' => ''],
                    ['title' => 'Un spectacle et un feu, le même soir', 'text' => 'Un seul contrat. Si le feu est interdit, le spectacle joue quand même et le feu est reporté à la date déjà écrite.', 'href' => '#demande', 'label' => 'Préparer ma fête', 'image' => ''],
                ]],
                ['type' => 'figures', 'title' => 'Pourquoi décider maintenant', 'items' => [
                    ['value' => '30', 'label' => 'départements au moins ont annulé des feux du 14 juillet 2026 ([ICI](https://www.ici.fr/infos/societe/14-juillet-face-au-risque-d-incendie-de-nombreux-feux-d-artifice-annules-dans-plusieurs-departements-6866398))'],
                    ['value' => '77 et 91', 'label' => 'tous les feux interdits à cette date en [Seine-et-Marne](https://www.sortiraparis.com/actualites/a-paris/articles/349012-seine-et-marne-tous-les-feux-d-artifice-du-14-juillet-desormais-interdits) et en [Essonne](https://www.ici.fr/ile-de-france/essonne-91/les-feux-d-artifice-du-14-juillet-interdits-dans-l-essonne-en-raison-du-risque-incendie-6067490)'],
                    ['value' => '15 avril', 'label' => 'date limite, en général, pour voter le budget de la commune ([collectivites-locales.gouv.fr](https://www.collectivites-locales.gouv.fr/node/1134))'],
                ]],
                ['type' => 'offers', 'title' => 'Les spectacles sans flamme', 'intro' => 'Ils ont lieu même si les feux sont interdits. Réservez-les dès maintenant : quelques jours avant la fête, les artistes ne sont plus libres.', 'theme' => 'sans-feu', 'limit' => '9', 'filters' => false, 'une' => true],
                ['type' => 'steps', 'title' => 'Votre fête, étape par étape', 'intro' => '', 'items' => [
                    ['title' => 'Avant le 15 avril', 'text' => 'Nous chiffrons le spectacle, le feu ou les deux. Vous inscrivez le montant au budget.'],
                    ['title' => 'À la signature', 'text' => 'Le contrat réserve le spectacle et fixe la date de report du feu.'],
                    ['title' => 'Un mois avant le tir', 'text' => 'Nous déclarons le feu en préfecture et en mairie.'],
                    ['title' => 'Si l\'arrêté tombe', 'text' => 'Vous nous l\'envoyez. Le spectacle a lieu, et le feu passe à la date de report, sans nouveau contrat.'],
                ]],
                ['type' => 'faq', 'title' => 'Les questions des mairies', 'items' => [
                    ['q' => 'Et si l\'interdiction tombe quelques jours avant ?', 'a' => 'Cela arrive : en 2026, la Seine-et-Marne a tout interdit le 10 juillet, quatre jours avant la fête nationale. La date de report est donc choisie avec vous dès la signature. Nous ne promettons pas de spectacle de dernière minute : réservez le vôtre dès le départ.'],
                    ['q' => 'Qui paie si le feu est interdit ?', 'a' => 'Le contrat le dit avant la signature : soit le feu est reporté au même prix, soit une part du prix reste due pour les frais déjà engagés. Aucun acompte n\'est demandé.'],
                    ['q' => 'Faut-il une nouvelle procédure d\'achat pour reporter le feu ?', 'a' => 'Non, si la date de report figure au contrat dès le départ, dans une clause claire et précise : c\'est la clause de réexamen de l\'[article R2194-1](https://www.marche-public.fr/ccp/R2194-01-code-commande-publique.htm) du Code de la commande publique. Votre service des marchés reste juge.'],
                    ['q' => 'Pourquoi pas des drones ?', 'a' => 'Un ballet de drones remplace bien un feu, mais il coûte plus cher : [10 000 à 20 000 €](https://blog.studiosport.fr/spectacles-de-drones-pourquoi-remplacent-ils-les-feux-dartifice-le-14-juillet-2026/) pour une centaine d\'appareils. La pluie et le vent [l\'arrêtent aussi](https://france3-regions.franceinfo.fr/nouvelle-aquitaine/haute-vienne/limoges/on-se-raisonne-a-penser-que-c-est-fini-pourquoi-les-feux-d-artifice-d-ete-disparaissent-au-profit-de-noel-3466025.html). CREANYX n\'en propose pas.'],
                ]],
                ['type' => 'contact', 'title' => 'Préparer ma fête', 'intro' => 'Date, commune, spectacle ou feu envisagé : nous revenons vers vous sous {{delai}}.', 'sujet' => 'feux'],
            ]],

        'feux-hiver-voeux-du-maire' => ['title' => 'Feux d\'hiver, Noël et vœux du maire', 'group' => 'Feux d\'artifice',
            'description' => 'Un feu d\'artifice de Noël tiré à 18 h, des spectacles de Noël et des artistes pour les vœux du maire : le programme d\'hiver de votre commune.',
            'blocks' => [
                ['type' => 'hero', 'variant' => 'sombre', 'title' => 'Cet hiver, le feu d\'artifice est à 18 h', 'text' => 'La nuit tombe tôt : les enfants voient le bouquet avant le dîner. Ajoutez un spectacle de Noël l\'après-midi, ou un artiste pour les vœux du maire.', 'image' => '/assets/img/photos/feu-lugano.jpg', 'buttons' => [site_btn('Créer mon devis', '/devis/?theme=noel'), site_btn('Demander un feu', '#demande', true)]],
                ['type' => 'doors', 'title' => 'Trois rendez-vous d\'hiver', 'style' => 'photos', 'items' => [
                    ['title' => 'Le Noël de la commune', 'text' => 'Lutins, contes et déambulations pour le marché ou l\'arbre de Noël.', 'href' => '/spectacle-marche-de-noel/', 'label' => 'Voir les spectacles de Noël', 'image' => 'offer:winter-bjorn'],
                    ['title' => 'Le feu d\'hiver', 'text' => 'Le même artificier, les mêmes démarches et la même sécurité qu\'en été.', 'href' => '/feux-artifice/', 'label' => 'Voir les formules', 'image' => '/assets/img/photos/feu-florence.jpg'],
                    ['title' => 'Les vœux du maire', 'text' => 'Magie, chanson ou musique en salle, avant le verre de l\'amitié.', 'href' => '/spectacles/?theme=scene', 'label' => 'Voir les spectacles de scène', 'image' => 'offer:eva-viktor'],
                ]],
                ['type' => 'steps', 'title' => 'Un exemple de programme', 'intro' => '', 'items' => [
                    ['title' => '15 h 30 : déambulation', 'text' => 'Des personnages accueillent les familles sur le marché de Noël.'],
                    ['title' => '17 h : spectacle jeune public', 'text' => 'Un conte ou un numéro de magie, en salle.'],
                    ['title' => '18 h : feu d\'artifice', 'text' => 'Il fait nuit, les enfants sont là.'],
                    ['title' => 'En janvier : les vœux', 'text' => 'Un artiste ouvre ou termine la cérémonie.'],
                ]],
                ['type' => 'offers', 'title' => 'Les spectacles de Noël', 'intro' => '', 'theme' => 'noel', 'limit' => '6', 'filters' => false, 'une' => false],
                ['type' => 'faq', 'title' => 'Questions fréquentes', 'items' => [
                    ['q' => 'À quelle heure tirer un feu en décembre ?', 'a' => 'Dès 18 h. À la mi-décembre, le soleil se couche vers 17 h en Île-de-France et il fait nuit une heure plus tard. Le 14 juillet, il faut attendre 23 h.'],
                    ['q' => 'Un feu d\'artifice est-il autorisé pendant les fêtes ?', 'a' => 'Des préfets limitent les artifices en fin d\'année. Les feux commandés par les communes peuvent rester permis : c\'était le cas [dans le Cher](https://villedetrouy.fr/wp-content/uploads/2025/12/Arrete-n-2025-1829-du-19-12-2025-interdisant-lusage-et-lemploi-dartifices-de-divertissement-et-articles-pyrotechniques-1.pdf) en décembre 2025. Nous lisons l\'arrêté de votre département avant de signer.'],
                    ['q' => 'Que programmer pour les vœux du maire ?', 'a' => 'Un format court, en salle : un numéro de magie, une chanson, un duo de personnages. Donnez-nous la durée souhaitée et la taille de la salle, nous vous disons ce qui convient.'],
                    ['q' => 'Et si le feu doit être reporté ?', 'a' => 'L\'artificier décide sur place si le tir peut se faire en sécurité. La date de report peut être écrite au contrat : voir [feu interdit, les trois solutions](/feu-artifice-interdit/).'],
                ]],
                ['type' => 'contact', 'title' => 'Préparer mon feu d\'hiver', 'intro' => 'Date, commune et budget envisagé : nous revenons vers vous sous {{delai}}.', 'sujet' => 'feux'],
            ]],

        // ============================================================ COLLECTIVITÉS
        'collectivites' => ['title' => 'Pour les collectivités', 'group' => 'Spectacles et événements',
            'description' => 'Programmer un spectacle avec CREANYX quand on est une commune : marchés publics, Chorus Pro, mandat administratif, licences et attestations disponibles.',
            'blocks' => [
                ['type' => 'hero', 'variant' => 'page', 'kicker' => 'Communes, intercommunalités, comités des fêtes', 'title' => 'Programmer un spectacle, simplement', 'text' => 'Tout ce dont votre service a besoin pour engager la dépense, sans relance ni papier manquant.', 'image' => '', 'buttons' => [site_btn('Créer mon devis', '/devis/'), site_btn('Voir les spectacles', '/spectacles/', true)]],
                ['type' => 'cards', 'title' => 'Ce que nous fournissons', 'intro' => '', 'items' => [
                    ['icon' => 'contrat', 'title' => 'Devis puis contrat de cession', 'text' => 'Rédigé pour une personne publique, signé en ligne par l\'élu ou l\'agent habilité.'],
                    ['icon' => 'mairie', 'title' => 'Facture sur Chorus Pro', 'text' => 'Avec le numéro d\'engagement et le code service que vous nous indiquez.'],
                    ['icon' => 'paie', 'title' => 'Mandat administratif', 'text' => 'Paiement à 30 jours après la représentation, aucun acompte.'],
                    ['icon' => 'licence', 'title' => 'Pièces administratives', 'text' => 'Licences, Kbis, attestation d\'assurance et attestation de vigilance URSSAF sur simple demande.'],
                ]],
                ['type' => 'text', 'title' => 'Et les marchés publics ?', 'align' => 'gauche', 'body' => "Les spectacles vivants peuvent, dans de nombreux cas, être achetés sans publicité ni mise en concurrence lorsqu'un seul opérateur peut les fournir pour des raisons artistiques. Votre service des marchés reste juge de la procédure : nous lui fournissons les justificatifs nécessaires.\n\nNous répondons aussi aux consultations : signalez-nous votre avis de marché.\n\nPour un feu d'artifice, [une date de report écrite au contrat](/feu-artifice-interdit/) vous évite de tout recommencer si le préfet interdit le tir.\n\nPour nous créer comme fournisseur, transmettez à votre service comptable notre [fiche fournisseur](/fiche-fournisseur/) (à imprimer ou enregistrer en PDF)."],
                site_guarantees(),
                ['type' => 'clients', 'title' => 'Ils nous ont fait confiance', 'names' => "Huawei\nCinécréatis\nLe Théâtre des Présages\nLe Bal des Romances\nLa formation aux armes\nContre temps"],
            ]],

        // ============================================================ ZONES, OCCASIONS, GUIDES (référencement)
        'zones-intervention' => ['title' => 'Zones d\'intervention', 'group' => 'Spectacles et événements',
            'description' => 'CREANYX intervient partout en France, en priorité en Seine-et-Marne, Eure-et-Loir, Essonne, Yvelines et Loiret, près de son dépôt d\'Angerville.',
            'blocks' => [
                ['type' => 'hero', 'variant' => 'page', 'kicker' => 'Partout en France', 'title' => 'Nos zones d\'intervention', 'text' => 'Partout en France, avec un dépôt à {{depot}} au cœur du bassin parisien et de la Beauce.', 'image' => '', 'buttons' => [site_btn('Créer mon devis', '/devis/')]],
                ['type' => 'doors', 'title' => 'Par département', 'style' => 'liens', 'items' => array_map(fn($z) => ['title' => $z[1] . ' (' . $z[2] . ')', 'text' => 'Spectacles, animations et feux d\'artifice ' . $z[3] . '.', 'href' => '/spectacles-' . $z[0] . '/', 'label' => 'Voir', 'image' => ''], site_zones())],
                $devisCta,
            ]],
        'guides' => ['title' => 'Guides pour les organisateurs', 'group' => 'Guides',
            'description' => 'Guides pratiques pour les mairies, comités des fêtes et associations : organiser une fête, estimer le budget d\'un spectacle, faire les démarches.',
            'blocks' => [
                ['type' => 'hero', 'variant' => 'page', 'kicker' => 'Guides', 'title' => 'Guides pour les organisateurs', 'text' => 'Ce qu\'il faut savoir pour organiser une fête ou un spectacle, sans mauvaise surprise.', 'image' => '', 'buttons' => []],
                ['type' => 'doors', 'title' => '', 'style' => 'liens', 'items' => array_map(fn($slug) => ['title' => site_guides()[$slug]['title'], 'text' => site_guides()[$slug]['description'], 'href' => '/' . $slug . '/', 'label' => 'Lire le guide', 'image' => ''], array_keys(site_guides()))],
                $devisCta,
            ]],
    ] + array_combine(array_map(fn($z) => 'spectacles-' . $z[0], site_zones()), array_map(fn($z) => site_zone_page($z, $devisCta), site_zones()))
      + site_occasion_pages($devisCta)
      + array_map(fn($g) => $g + ['group' => 'Guides', 'blocks' => array_merge($g['blocks'], [site_guarantees(), $devisCta])], site_guides())
      + [
        // ============================================================ RÉFÉRENCES / À PROPOS / CONTACT
        'references' => ['title' => 'Références', 'group' => 'CREANYX',
            'description' => 'Communes, associations et entreprises qui ont accueilli des spectacles produits par CREANYX.',
            'blocks' => [
                ['type' => 'hero', 'variant' => 'page', 'kicker' => 'Références', 'title' => 'Ils nous ont fait confiance', 'text' => 'Communes, associations et entreprises qui ont accueilli nos spectacles.', 'image' => '', 'buttons' => []],
                ['type' => 'clients', 'title' => '', 'names' => "Huawei\nCinécréatis\nLe Théâtre des Présages\nLe Bal des Romances\nLa formation aux armes\nContre temps"],
                $devisCta,
            ]],
        'a-propos' => ['title' => 'À propos de CREANYX', 'group' => 'CREANYX',
            'description' => 'CREANYX, société de production et de diffusion de spectacles vivants basée à Ploërmel (Morbihan), intervient partout en France.',
            'blocks' => [
                ['type' => 'hero', 'variant' => 'page', 'kicker' => 'À propos', 'title' => 'Créer des moments qui restent', 'text' => 'CREANYX produit et diffuse des spectacles vivants, accompagne des compagnies et habille les scènes.', 'image' => '', 'buttons' => []],
                ['type' => 'split', 'kicker' => 'Notre histoire', 'title' => 'Une maison de production à taille humaine', 'body' => "CREANYX est une société de production et de diffusion de spectacles vivants, installée à Ploërmel, dans le Morbihan, avec un dépôt de costumes à {{depot}}. Nous intervenons partout en France.\n\nNous valorisons la créativité et la diversité artistique, et nous aimons faire découvrir des artistes au public des communes, des fêtes et des entreprises.\n\nCREANYX est née dans l'atelier : la société a d'abord été créée pour concevoir et fabriquer des costumes. En habillant des comédiens, des compagnies et des événements, nous avons appris ce qu'il faut pour qu'un spectacle tienne debout : la technique, la logistique, les contrats, la sécurité. De projet en projet, l'atelier est devenu une maison de production, sans rien perdre du goût du détail qui fait un beau costume.", 'image' => '', 'reverse' => false, 'buttons' => []],
                ['type' => 'quote', 'text' => 'Un spectacle réussi, c\'est mille détails que le public ne voit pas. Notre métier, c\'est de s\'en occuper pour que l\'organisateur n\'ait plus qu\'à profiter de la fête.', 'author' => 'Louis Calmeau, président'],
                site_guarantees(),
            ]],
        'contact' => ['title' => 'Contact', 'group' => 'CREANYX',
            'description' => 'Contacter CREANYX : devis de spectacle, production d\'artistes, location de costumes, feux d\'artifice.',
            'blocks' => [
                ['type' => 'hero', 'variant' => 'page', 'kicker' => 'Contact', 'title' => 'Parlons de votre projet', 'text' => 'Une question, un projet, une date ? Écrivez-nous : nous répondons sous {{delai}}.', 'image' => '', 'buttons' => []],
                ['type' => 'contact', 'title' => '', 'intro' => 'Pour un spectacle, le [créateur de devis](/devis/) vous donne une fourchette de prix immédiate.', 'sujet' => 'general'],
            ]],

        // ============================================================ DEVIS / SÉLECTION
        'devis' => ['title' => 'Créer mon devis', 'group' => 'Outils',
            'description' => 'Estimez en deux minutes le prix de votre spectacle, voyages, repas et hébergement compris, selon la date et la commune.',
            'blocks' => [
                ['type' => 'devis', 'title' => 'Créer mon devis', 'intro' => 'Choisissez vos spectacles, indiquez la date et la commune : la fourchette de prix s\'affiche aussitôt. Vos coordonnées ne sont demandées qu\'à la fin.'],
            ]],
        'ma-selection' => ['title' => 'Ma sélection', 'group' => 'Outils',
            'description' => 'Les spectacles que vous avez mis de côté.',
            'blocks' => [['type' => 'selection', 'title' => 'Ma sélection']]],

        // ============================================================ CAMPAGNE (exemple de page d'arrivée)
        'c/ete-2027' => ['title' => 'Votre fête d\'été 2027', 'group' => 'Pages d\'arrivée des mailings',
            'description' => 'Spectacles pour l\'été 2027 : fourchette de prix immédiate, contrat et démarches pris en charge.',
            'blocks' => [
                ['type' => 'hero', 'variant' => 'page', 'kicker' => 'Été 2027', 'title' => 'Votre fête d\'été est déjà au budget ?', 'text' => 'Trois spectacles choisis pour les communes, une fourchette de prix tout de suite, un devis définitif sous {{delai}}.', 'image' => '', 'buttons' => [site_btn('Créer mon devis', '/devis/')]],
                ['type' => 'offers', 'title' => 'Notre sélection pour votre commune', 'intro' => '', 'theme' => 'ete', 'limit' => '6', 'filters' => false, 'une' => true],
                site_guarantees(),
                ['type' => 'clients', 'title' => 'Ils nous ont fait confiance', 'names' => "Huawei\nCinécréatis\nLe Théâtre des Présages\nLe Bal des Romances\nLa formation aux armes\nContre temps"],
                $devisCta,
            ]],

        // ============================================================ LÉGAL
        'mentions-legales' => ['title' => 'Mentions légales', 'group' => 'Pages légales', 'description' => 'Mentions légales du site creanyx.fr.',
            'blocks' => [['type' => 'legal', 'which' => 'mentions']]],
        'confidentialite' => ['title' => 'Politique de confidentialité', 'group' => 'Pages légales', 'description' => 'Comment CREANYX traite les données personnelles collectées sur creanyx.fr.',
            'blocks' => [['type' => 'legal', 'which' => 'confidentialite']]],
        'cgv' => ['title' => 'Conditions générales de vente', 'group' => 'Pages légales', 'description' => 'Conditions générales de vente des prestations de spectacle CREANYX.',
            'blocks' => [['type' => 'text', 'title' => '', 'align' => 'gauche', 'body' => <<<'MD'
## 1. Objet
Les présentes conditions s'appliquent aux prestations de spectacle vivant (cession du droit d'exploitation d'un spectacle, animations, feux d'artifice) proposées par la SASU CREANYX. Chaque prestation fait l'objet d'un devis puis d'un contrat de cession signé par les deux parties ; en cas de différence, le contrat prévaut sur les présentes conditions.

## 2. Devis et estimation en ligne
La fourchette affichée par le créateur de devis du site est une estimation indicative. Elle ne vaut pas offre : le devis définitif est établi après vérification de la disponibilité de la date et des conditions techniques d'accueil.

## 3. Prix
Le prix de cession est forfaitaire. Il comprend les cachets et salaires des artistes et techniciens, les charges sociales afférentes et les frais de production. Les frais de voyage, de repas et d'hébergement (« défraiements ») sont précisés au contrat : inclus, facturés en sus ou pris en charge directement par l'organisateur. {{tva}}

## 4. Paiement
Aucun acompte n'est demandé. Le prix est réglé par virement dans un délai de 30 jours après la représentation, sur présentation de la facture. Pour les personnes publiques, la facture est déposée sur Chorus Pro et le règlement intervient par mandat administratif dans le délai global de paiement de 30 jours.

Tout retard de paiement entraîne de plein droit des pénalités et une indemnité forfaitaire pour frais de recouvrement de 40 €, selon les règles applicables à l'organisateur (Code de commerce ou Code de la commande publique).

## 5. Annulation et report
En cas d'annulation par l'organisateur, hors force majeure, une indemnité forfaitaire est due selon le barème du contrat. Sauf stipulation contraire : aucune indemnité plus de 30 jours avant la représentation ; 50 % du prix entre 30 et 15 jours ; 100 % à moins de 15 jours. Un report dans les 12 mois, convenu par avenant, n'entraîne aucune indemnité.

## 6. Force majeure et intempéries
La maladie ou l'accident justifié d'un artiste indispensable, l'annulation par les autorités ou le refus d'autorisation sont assimilés à la force majeure. En plein air, des intempéries rendant la représentation impossible ou dangereuse constituent un cas de force majeure, sauf si une solution de repli couverte permet de la maintenir.

Le contrat peut fixer à l'avance la suite d'une interdiction par les autorités : une date de report, ou la part du prix due pour les frais déjà engagés. Cette solution s'applique alors à la place de la force majeure.

## 7. Obligations de l'organisateur
L'organisateur garantit la conformité du lieu aux règles de sécurité, assure l'accueil du public et déclare le spectacle aux sociétés d'auteurs (SACEM, SACD) dont il acquitte les droits.

## 8. Données personnelles
Voir la [politique de confidentialité](/confidentialite/).

## 9. Litiges
Les présentes conditions sont soumises au droit français. À défaut d'accord amiable, le litige est porté devant les juridictions compétentes du ressort du siège de CREANYX, sous réserve des règles impératives applicables aux consommateurs.

{{mediation}}
MD]]],
        'conditions-location' => ['title' => 'Conditions de location de costumes', 'group' => 'Pages légales', 'description' => 'Conditions de location des costumes de l\'atelier CREANYX.',
            'blocks' => [['type' => 'text', 'title' => '', 'align' => 'gauche', 'body' => <<<'MD'
## 1. Réservation
La location est confirmée à la signature du bon de location et au versement d'un acompte de 30 % du prix. Le solde et la caution sont réglés au retrait ou à la livraison des costumes.

En cas d'annulation plus de 15 jours avant le début de la location, l'acompte est remboursé. Après ce délai, il reste acquis à CREANYX.

## 2. Durée
La location de base couvre un week-end. Pour les longues productions, la location se fait à la semaine ou au mois, sur devis. Les tarifs sont dégressifs selon le nombre de costumes et réduits pour les associations.

## 3. Caution
Une caution de 150 € par costume complet est demandée, par chèque non encaissé ou par virement. Elle est rendue au retour des costumes, après vérification de leur état, au plus tard 15 jours après le retour.

## 4. Envoi, retrait et retour
Les costumes sont envoyés depuis notre dépôt ou retirés sur rendez-vous. Les frais d'envoi et de retour sont à la charge du locataire, sauf accord contraire.

Les costumes loués pour un week-end sont rendus au plus tard le mardi qui suit. Chaque jour de retard est facturé la moitié du prix du week-end, par costume. Les costumes sont rendus dans leur housse, sur leur cintre, avec tous leurs accessoires.

## 5. Entretien et dégradations
Les costumes sont rendus dans l'état où ils ont été remis. Le nettoyage courant est assuré par l'atelier. Le locataire ne lave pas, ne repasse pas et ne retouche pas les costumes lui-même.

- petit accroc, bouton ou ourlet décousu : réparé par l'atelier, sans frais ;
- tache tenace, déchirure ou accessoire abîmé : coût réel de la remise en état, sur devis de l'atelier ;
- costume ou accessoire perdu, ou impossible à réparer : valeur de remplacement.

Ces montants sont déduits de la caution ; au-delà, ils sont facturés.

## 6. Clientèle
{{mediation}}
MD]]],
    ];
}
