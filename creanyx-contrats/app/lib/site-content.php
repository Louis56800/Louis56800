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

function site_default_pages(): array {
    $devisCta = ['type' => 'cta', 'title' => 'Votre spectacle, votre date, votre budget', 'text' => 'Choisissez un ou plusieurs spectacles, indiquez la date et la commune : la fourchette de prix s\'affiche aussitôt, voyages, repas et hébergement compris.', 'buttons' => [site_btn('Créer mon devis', '/devis/'), site_btn('Voir les spectacles', '/spectacles/', true)]];
    return [
        // ============================================================ ACCUEIL
        'accueil' => ['title' => 'Spectacles, production d\'artistes, costumes et feux d\'artifice', 'group' => 'Accueil',
            'description' => 'CREANYX, producteur de spectacles vivants licencié (L2 et L3) : spectacles clés en main pour les communes et les événements partout en France, gestion de production pour les compagnies, location de costumes et feux d\'artifice.',
            'blocks' => [
                ['type' => 'hero', 'variant' => 'accueil', 'kicker' => 'Producteur de spectacles vivants · partout en France', 'title' => 'Des spectacles qui font vivre vos événements',
                    'text' => 'Spectacles clés en main pour les communes, comités des fêtes, entreprises et CSE. Gestion de production pour les artistes et compagnies. Contrats, sécurité et démarches : c\'est pour nous.',
                    'image' => '', 'buttons' => [site_btn('J\'organise un événement', '/spectacles/'), site_btn('Je suis artiste ou compagnie', '/production-artistes/', true)]],
                ['type' => 'doors', 'title' => 'Vous êtes…', 'style' => 'liens', 'items' => [
                    ['title' => 'Une mairie ou un comité des fêtes', 'text' => 'Spectacles clés en main, facture sur Chorus Pro, paiement par mandat administratif, sans acompte.', 'href' => '/collectivites/', 'label' => 'Programmer un spectacle', 'image' => ''],
                    ['title' => 'Une entreprise ou un CSE', 'text' => 'Fête du personnel, soirée, arbre de Noël : un événement monté pour vous, avec un seul contrat.', 'href' => '/creation-evenements/', 'label' => 'Créer mon événement', 'image' => ''],
                    ['title' => 'Une association ou un festival', 'text' => 'Des spectacles prêts à jouer et un devis immédiat, voyages et repas compris.', 'href' => '/spectacles/', 'label' => 'Voir le catalogue', 'image' => ''],
                    ['title' => 'Un artiste ou une compagnie', 'text' => 'Contrats, factures et paie sous nos licences, pour {{commission}} % des montants facturés.', 'href' => '/production-artistes/', 'label' => 'Confier ma production', 'image' => ''],
                ]],
                ['type' => 'figures', 'hidden' => true, 'title' => 'CREANYX en quelques chiffres', 'items' => [
                    ['value' => '[[à compléter : année]]', 'label' => 'année de création'],
                    ['value' => '[[à compléter]]', 'label' => 'spectacles joués par an'],
                    ['value' => '[[à compléter]]', 'label' => 'communes et organisateurs servis'],
                    ['value' => 'Plus de {{nbCostumes}}', 'label' => 'costumes à l\'atelier'],
                ]],
                ['type' => 'doors', 'title' => 'Cinq univers, un seul interlocuteur', 'style' => 'photos', 'items' => [
                    ['title' => 'Spectacles', 'text' => 'Déambulations, magie, cirque, contes, spectacles de feu : un catalogue prêt à jouer chez vous.', 'href' => '/spectacles/', 'label' => 'Voir les spectacles', 'image' => 'offer:auto'],
                    ['title' => 'Feux d\'artifice', 'text' => 'Conception et tir par un artificier certifié F4-T2, démarches en préfecture comprises.', 'href' => '/feux-artifice/', 'label' => 'Préparer mon feu', 'image' => '/assets/img/photos/feu-florence.jpg'],
                    ['title' => 'Fêtes d\'été et événements', 'text' => 'Des formules clés en main pour votre fête, ou un événement imaginé pour vous.', 'href' => '/fetes-ete-14-juillet/', 'label' => 'Préparer l\'été', 'image' => 'offer:les-sisters-bubling'],
                    ['title' => 'Matériel technique', 'text' => 'Son, micros et consoles à louer pour vos cérémonies, fêtes et spectacles.', 'href' => '/location-son/', 'label' => 'Voir le matériel', 'image' => ''],
                    ['title' => 'Costumes', 'text' => 'Plus de {{nbCostumes}} pièces à louer et des créations sur mesure, nées dans notre atelier.', 'href' => '/costumes/', 'label' => 'Découvrir l\'atelier', 'image' => 'offer:location-costumes'],
                ]],
                ['type' => 'steps', 'title' => 'Votre devis en trois étapes', 'intro' => 'Pas de formulaire interminable : la fourchette de prix s\'affiche avant même que vous laissiez vos coordonnées.', 'items' => [
                    ['title' => 'Choisissez', 'text' => 'Un ou plusieurs spectacles du catalogue, ajoutés à votre sélection.'],
                    ['title' => 'Indiquez la date et la commune', 'text' => 'Voyages, repas et hébergement sont estimés automatiquement selon la distance.'],
                    ['title' => 'Recevez la fourchette', 'text' => 'Puis le devis définitif après vérification de la date, sous {{delai}}.'],
                ]],
                ['type' => 'offers', 'title' => 'À programmer pour la saison qui vient', 'intro' => 'Une sélection de spectacles du catalogue. Chaque fiche donne la durée, le format, les besoins techniques et un devis immédiat.', 'theme' => 'saison', 'limit' => '6', 'filters' => false, 'une' => true],
                site_guarantees(),
                ['type' => 'clients', 'title' => 'Ils nous ont fait confiance', 'names' => "Huawei\nLa formation aux armes\nContre temps"],
                $devisCta,
            ]],

        // ============================================================ SPECTACLES
        'spectacles' => ['title' => 'Spectacles et animations pour vos événements', 'group' => 'Spectacles et événements',
            'description' => 'Catalogue de spectacles clés en main pour communes, comités des fêtes, CSE et entreprises : déambulations, magie, cirque, contes, Noël, spectacles de feu. Devis immédiat partout en France.',
            'blocks' => [
                ['type' => 'hero', 'variant' => 'page', 'kicker' => 'Spectacles et événements', 'title' => 'Des spectacles clés en main, partout en France', 'text' => 'Choisissez, créez votre devis en deux minutes : contrats, sécurité et démarches sont pour nous.', 'image' => '', 'buttons' => [site_btn('Créer mon devis', '/devis/'), site_btn('Catalogue à imprimer (PDF)', '/spectacles/catalogue/', true)]],
                ['type' => 'offers', 'title' => 'Le catalogue', 'intro' => '', 'theme' => '', 'limit' => '', 'filters' => true, 'une' => false],
                ['type' => 'doors', 'title' => 'Besoin d\'autre chose ?', 'items' => [
                    ['title' => 'Fêtes d\'été et 14 juillet', 'text' => 'Animations de jour, spectacles du soir et feu d\'artifice : le programme complet de votre fête.', 'href' => '/fetes-ete-14-juillet/', 'label' => 'Préparer l\'été', 'image' => ''],
                    ['title' => 'Création d\'événements', 'text' => 'Un événement imaginé pour vous, avec les artistes et techniciens qu\'il faut.', 'href' => '/creation-evenements/', 'label' => 'En savoir plus', 'image' => ''],
                    ['title' => 'Location de son', 'text' => 'Sonorisation pour vos cérémonies, fêtes et spectacles.', 'href' => '/location-son/', 'label' => 'Voir l\'offre', 'image' => ''],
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
                    ['title' => 'Fête de village', 'price' => '[[à compléter : à partir de … € TTC]]', 'text' => "Exemple de déroulé :\n- 15 h : déambulation dans les rues\n- 16 h 30 : spectacle jeune public\n- 21 h 30 : spectacle de feu\nCompris : artistes déclarés, contrat de cession, déplacements. Son et lumière : [[à compléter : inclus ou en option]]"],
                    ['title' => 'Soirée du 13 juillet', 'price' => '[[à compléter : à partir de … € TTC]]', 'text' => "Exemple de déroulé :\n- 19 h : déambulation à l'heure de l'apéritif\n- 21 h : [[à compléter : bal ou concert proposé]]\n- 22 h 30 : spectacle de feu\n- 23 h : feu d'artifice\nCompris : artistes, artificier F4-T2, déclarations du feu."],
                    ['title' => 'Marché nocturne', 'price' => '[[à compléter : à partir de … € TTC]]', 'text' => "Exemple de déroulé :\n- 18 h à 23 h : personnages costumés et déambulations entre les stands\n- 21 h 30 : un spectacle pour rassembler le public\nCompris : artistes déclarés, costumes de l'atelier, contrat de cession."],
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
                    ['q' => 'Faut-il déclarer la fête à la SACEM ?', 'a' => 'Comme pour tout spectacle, l\'organisateur déclare l\'événement aux sociétés d\'auteurs. Nous vous indiquons ce qu\'il faut déclarer pour chaque spectacle.'],
                ]],
                $devisCta,
            ]],

        'creation-evenements' => ['title' => 'Création d\'événements sur mesure', 'group' => 'Spectacles et événements',
            'description' => 'CREANYX imagine et produit votre événement : spectacles, artistes, techniciens et régie le jour J, pour les communes, entreprises et associations.',
            'blocks' => [
                ['type' => 'hero', 'variant' => 'page', 'kicker' => 'Création d\'événements', 'title' => 'Un événement pensé comme une œuvre vivante', 'text' => 'Vous avez une idée, une date, un lieu. Nous constituons le projet avec les artistes et les techniciens qu\'il faut, et nous sommes à vos côtés le jour J.', 'image' => '', 'buttons' => [site_btn('Parler de mon projet', '/contact/?sujet=evenement')]],
                ['type' => 'steps', 'title' => 'Notre façon de travailler', 'intro' => '', 'items' => [
                    ['title' => 'Le premier échange', 'text' => 'Votre projet, vos souhaits, vos contraintes : tout ce qui permet de construire un événement qui vous ressemble.'],
                    ['title' => 'Le projet clé en main', 'text' => 'Nous réunissons artistes et techniciens et vous présentons un projet chiffré, prêt à signer.'],
                    ['title' => 'Le grand jour', 'text' => 'Nos équipes de régie veillent à ce que tout se déroule comme prévu, pour que vous profitiez de votre événement.'],
                ]],
                ['type' => 'offers', 'title' => 'Quelques spectacles à intégrer à votre événement', 'intro' => '', 'theme' => '', 'limit' => '6', 'filters' => false, 'une' => true],
                ['type' => 'contact', 'title' => 'Parlez-nous de votre événement', 'intro' => 'Date, lieu, nombre d\'invités, ambiance recherchée : quelques lignes suffisent pour commencer.', 'sujet' => 'general'],
            ]],

        'location-son' => ['title' => 'Location de son', 'group' => 'Spectacles et événements',
            'description' => 'Location de matériel de sonorisation pour cérémonies, fêtes et spectacles, avec ou sans technicien.',
            'blocks' => [
                ['type' => 'hero', 'variant' => 'page', 'kicker' => 'Location de son', 'title' => 'Une sonorisation adaptée à votre événement', 'text' => 'Discours, cérémonie, concert ou spectacle : nous vous proposons le matériel adapté, avec ou sans technicien.', 'image' => '', 'buttons' => [site_btn('Demander un devis', '/contact/?sujet=son')]],
                ['type' => 'text', 'title' => 'Le matériel disponible', 'align' => 'gauche', 'body' => "- 3 enceintes colonnes Elokance de 1 000 W\n- 3 consoles de mixage analogiques, de tailles différentes\n- Micros main sans fil (HF) ou filaires\n- Micros casque\n\nPrécisez-nous le type d'événement, le lieu (intérieur ou extérieur) et le nombre de personnes attendues : nous vous conseillons la configuration adaptée."],
                ['type' => 'contact', 'title' => 'Votre demande', 'intro' => '', 'sujet' => 'general'],
            ]],

        // ============================================================ PRODUCTION
        'production-artistes' => ['title' => 'Production d\'artistes : nous gérons, vous créez', 'group' => 'Production d\'artistes',
            'description' => 'Gestion de production pour compagnies et artistes : contrats, devis, factures et paie sous licences L2 et L3, pour {{commission}} % des montants facturés.',
            'blocks' => [
                ['type' => 'hero', 'variant' => 'sombre', 'kicker' => 'Pour les artistes et les compagnies', 'title' => 'Vous créez, nous gérons', 'text' => 'Contrats, devis, factures et paie de vos artistes, par une structure licenciée (L2 et L3). Un seul tarif, annoncé d\'emblée : {{commission}} % des montants facturés.', 'image' => '', 'buttons' => [site_btn('Confier ma production', '#confier'), site_btn('Comment ça marche', '#etapes', true)]],
                ['type' => 'split', 'kicker' => 'Pour qui ?', 'title' => 'Compagnies, artistes et associations sans licence ou sans administrateur', 'body' => "Vous jouez, vous vendez vos dates, mais l'administratif vous prend un temps précieux — ou vous n'avez pas de licence d'entrepreneur de spectacles pour signer vos contrats.\n\nCREANYX devient votre producteur : nous établissons les contrats avec les organisateurs, facturons, et salarions vos artistes en respectant la convention collective. Vous gardez la main sur votre spectacle et vos choix artistiques.", 'image' => '', 'reverse' => false, 'buttons' => []],
                ['type' => 'pricing', 'title' => 'Un tarif clair', 'items' => [
                    ['title' => 'Gestion de production', 'price' => '{{commission}} %', 'text' => "des montants facturés pour vos dates.\n- contrats de cession adaptés à chaque organisateur\n- devis et factures, dépôt Chorus Pro pour les collectivités\n- paie et déclarations de vos artistes\n- signature électronique et relances automatiques"],
                    ['title' => 'Diffusion', 'price' => 'En option', 'text' => "[[à compléter : conditions de l'option diffusion]]\nVotre spectacle présenté dans nos mailings aux communes, nos espaces programmateurs et le catalogue du site. Aucun chiffre de ventes n'est promis."],
                ]],
                ['type' => 'cards', 'title' => 'Ce qui fait la différence', 'intro' => '', 'items' => [
                    ['icon' => 'licence', 'title' => 'Deux licences', 'text' => 'Licences L2 (producteur) et L3 (diffuseur) : nous pouvons produire et diffuser vos spectacles.'],
                    ['icon' => 'outil', 'title' => 'Des outils de pro', 'text' => 'Contrats conformes selon le type de client, signature électronique, relances automatiques, calcul des minima de la convention collective.'],
                    ['icon' => 'mairie', 'title' => 'Prêts pour les mairies', 'text' => 'Facturation Chorus Pro et documents administratifs à jour dans un coffre-fort, envoyés en un clic.'],
                    ['icon' => 'contact', 'title' => 'Un interlocuteur unique', 'text' => 'Un seul contact, joignable, qui connaît votre spectacle et vos organisateurs.'],
                ]],
                ['type' => 'steps', 'title' => 'Comment ça marche', 'intro' => '', 'items' => [
                    ['title' => 'Premier échange', 'text' => 'Nous découvrons votre spectacle, votre équipe et vos dates prévues.'],
                    ['title' => 'Convention signée en ligne', 'text' => 'Une convention de production fixe notre rôle, le taux et la durée, sans engagement de durée minimale [[à compléter : à confirmer]].'],
                    ['title' => 'Pour chaque date', 'text' => 'Nous établissons le contrat avec l\'organisateur, la facture et la paie de vos artistes.'],
                    ['title' => 'Le reversement', 'text' => 'L\'organisateur nous règle ; nous reversons la part de la compagnie [[à compléter : circuit et délai exacts]].'],
                ]],
                ['type' => 'faq', 'title' => 'Vos questions', 'items' => [
                    ['q' => 'Qui est l\'employeur des artistes ?', 'a' => 'CREANYX, en tant que producteur du spectacle pour les dates gérées : nous établissons les contrats de travail, versons les salaires et déclarons les cotisations.'],
                    ['q' => 'Est-ce que vous vendez mon spectacle ?', 'a' => 'La gestion de production couvre l\'administratif des dates que vous vendez. La diffusion est une option distincte, sans promesse de ventes.'],
                    ['q' => 'Dans quels délais suis-je payé ?', 'a' => '[[à compléter : délai de reversement après encaissement]]'],
                    ['q' => 'Que se passe-t-il en cas d\'annulation ?', 'a' => 'Les contrats que nous signons prévoient un barème d\'annulation : l\'indemnité versée par l\'organisateur est traitée comme une date jouée, au même taux. [[à compléter : à confirmer]]'],
                    ['q' => 'Comment arrêter ?', 'a' => '[[à compléter : préavis de fin de convention]]'],
                ]],
                ['type' => 'contact', 'title' => 'Confier ma production', 'intro' => 'Présentez-nous votre compagnie en quelques lignes : nous revenons vers vous sous {{delai}}.', 'sujet' => 'compagnie'],
            ]],

        // ============================================================ COSTUMES
        'costumes' => ['title' => 'Costumes de scène : location et création sur mesure', 'group' => 'Costumes',
            'description' => 'L\'atelier CREANYX : plus de {{nbCostumes}} costumes à louer pour le théâtre, le cinéma et l\'événementiel, et des créations sur mesure.',
            'blocks' => [
                ['type' => 'hero', 'variant' => 'sombre', 'kicker' => 'L\'atelier', 'title' => 'Costumes de scène et créations sur mesure', 'text' => 'De la cour du Roi-Soleil aux royaumes fantastiques, chaque costume porte en lui un univers.', 'image' => 'offer:location-costumes', 'buttons' => [site_btn('Louer un costume', '/costumes/location/'), site_btn('Créer sur mesure', '/costumes/creation/', true)]],
                ['type' => 'doors', 'title' => '', 'items' => [
                    ['title' => 'Location de costumes', 'text' => 'Plus de {{nbCostumes}} pièces disponibles, prêtes à porter : théâtre, cinéma, événementiel.', 'href' => '/costumes/location/', 'label' => 'Voir la location', 'image' => 'offer:location-costumes'],
                    ['title' => 'Création sur mesure', 'text' => 'Des costumes pensés, dessinés et réalisés dans notre atelier pour vos personnages.', 'href' => '/costumes/creation/', 'label' => 'Voir la création', 'image' => 'offer:creation-costumes'],
                ]],
                ['type' => 'split', 'kicker' => 'Entre tradition et création', 'title' => 'Chaque pièce prend vie à la main', 'body' => 'De la recherche historique au dernier point, l\'atelier façonne costumes et accessoires pour le cinéma, le théâtre et les événements.', 'image' => 'offer:creation-costumes', 'reverse' => true, 'buttons' => []],
                ['type' => 'gallery', 'title' => 'L\'atelier en images', 'images' => ['offer:creation-costumes', 'offer:location-costumes']],
            ]],
        'costumes/location' => ['title' => 'Location de costumes', 'group' => 'Costumes',
            'description' => 'Plus de {{nbCostumes}} costumes historiques et fantastiques à louer pour le théâtre, le cinéma et l\'événementiel. Conseil, essayage et envoi partout en France.',
            'blocks' => [
                ['type' => 'hero', 'variant' => 'sombre', 'kicker' => 'Location de costumes', 'title' => 'Louez l\'histoire, vivez la scène', 'text' => 'Plus de {{nbCostumes}} pièces disponibles – théâtre, cinéma, événementiel.', 'image' => 'offer:location-costumes', 'buttons' => [site_btn('Demander une location', '#demande')]],
                ['type' => 'cards', 'title' => 'Pourquoi choisir notre atelier ?', 'intro' => '', 'items' => [
                    ['icon' => 'costume', 'title' => 'Costumes authentiques', 'text' => 'Chaque pièce reflète fidèlement l\'époque, les matières et les coupes.'],
                    ['icon' => 'contact', 'title' => 'Un conseil sur mesure', 'text' => 'Nous vous guidons selon votre projet, votre budget et vos délais.'],
                    ['icon' => 'stock', 'title' => 'Plus de {{nbCostumes}} références', 'text' => 'Nos stocks couvrent de nombreuses époques et de nombreux styles.'],
                ]],
                ['type' => 'pricing', 'title' => 'Tarifs indicatifs', 'items' => [
                    ['title' => 'Costume complet', 'price' => '{{costumesPrix}}', 'text' => 'Par costume complet et par week-end, livraison en sus. Tarifs à la semaine et au mois pour les longues productions, dégressifs selon le volume, réduits pour les associations.'],
                    ['title' => 'Caution', 'price' => '[[à compléter]]', 'text' => 'Restituée au retour du costume en bon état.'],
                    ['title' => 'Envoi et retour', 'price' => 'Sur devis', 'text' => 'Envoi depuis notre dépôt, ou retrait sur rendez-vous [[à compléter : conditions de retrait]].'],
                ]],
                ['type' => 'steps', 'title' => 'Comment fonctionne la location ?', 'intro' => 'Nous vous accompagnons de la sélection à la restitution.', 'items' => [
                    ['title' => 'Demande et sélection', 'text' => 'Décrivez votre projet : nous vous conseillons les pièces adaptées.'],
                    ['title' => 'Essai et ajustements', 'text' => 'Un essayage peut être organisé dans vos locaux ou à votre domicile.'],
                    ['title' => 'Livraison et retour', 'text' => 'Recevez votre costume prêt à porter, puis renvoyez-le à la fin de la location.'],
                ]],
                ['type' => 'contact', 'title' => 'Demander une location', 'intro' => 'Époque, personnages, tailles, dates : décrivez votre besoin. Les conditions de location sont détaillées [ici](/conditions-location/).', 'sujet' => 'costumes'],
            ]],
        'costumes/creation' => ['title' => 'Création de costumes sur mesure', 'group' => 'Costumes',
            'description' => 'Costumes créés sur mesure dans l\'atelier CREANYX pour le cinéma, le théâtre et les événements : esquisse, matières, patronage, finitions.',
            'blocks' => [
                ['type' => 'hero', 'variant' => 'sombre', 'kicker' => 'Création sur mesure', 'title' => 'Chaque costume commence par une vision', 'text' => 'Nous lui donnons vie. Créations uniques pour le cinéma, le théâtre et les événements.', 'image' => 'offer:creation-costumes', 'buttons' => [site_btn('Demander une création', '#demande')]],
                ['type' => 'steps', 'title' => 'De l\'idée à la scène', 'intro' => '', 'items' => [
                    ['title' => 'Inspiration et esquisse', 'text' => 'Échange avec vous, choix du style et des références, premiers croquis.'],
                    ['title' => 'Sélection des matières', 'text' => 'Étoffes, textures, couleurs et ornements selon le rendu recherché.'],
                    ['title' => 'Patronage et coupe', 'text' => 'Patrons réalisés à la main, coupe selon vos mesures.'],
                    ['title' => 'Assemblage et finitions', 'text' => 'Couture à la main ou à la machine, essayage et derniers ajustements.'],
                ]],
                ['type' => 'split', 'kicker' => 'Savoir-faire', 'title' => 'Un savoir-faire au service de l\'imaginaire', 'body' => 'Chaque pièce conçue dans notre atelier allie l\'expertise de la couture à une vision artistique forte. De la coupe au dernier bouton, tout est pensé pour donner vie aux personnages et sublimer les scènes.', 'image' => 'offer:creation-costumes', 'reverse' => false, 'buttons' => []],
                ['type' => 'contact', 'title' => 'Prêt à créer votre pièce unique ?', 'intro' => 'Parlez-nous de vos personnages, de vos univers et de vos délais.', 'sujet' => 'costumes'],
            ]],

        // ============================================================ FEUX
        'feux-artifice' => ['title' => 'Feux d\'artifice pour communes et événements', 'group' => 'Feux d\'artifice',
            'description' => 'Feux d\'artifice traditionnels et pyro-symphoniques pour communes et événements privés : conception, tir par un artificier certifié F4-T2, déclaration en préfecture et dossier de sécurité compris.',
            'blocks' => [
                ['type' => 'hero', 'variant' => 'plein', 'title' => 'Le bouquet final de votre fête', 'text' => 'Conception, tir par un artificier certifié F4-T2 et déclarations en préfecture : vous n\'avez plus qu\'à lever les yeux.', 'image' => '/assets/img/photos/feu-florence.jpg', 'buttons' => [site_btn('Préparer mon feu', '#demande'), site_btn('Voir les formules', '#formules', true)]],
                ['type' => 'pricing', 'title' => 'Des feux prêts à tirer, ou sur mesure', 'items' => [
                    ['title' => 'Feu de fête de village', 'price' => '[[à compléter : à partir de … € TTC]]', 'text' => "Pour les fêtes votives, les fêtes de quartier et les fins de saison.\n- durée : [[à compléter]]\n- tir par un artificier certifié F4-T2\n- déclarations et dossier de sécurité compris"],
                    ['title' => 'Feu du 14 juillet', 'price' => '[[à compléter : à partir de … € TTC]]', 'text' => "Le grand rendez-vous de l'été, pensé pour un large public.\n- durée : [[à compléter]]\n- final en bouquet\n- déclarations et dossier de sécurité compris"],
                    ['title' => 'Spectacle pyromusical', 'price' => 'Sur devis', 'text' => "Le tir synchronisé sur une bande sonore choisie avec vous.\n- conception artistique sur mesure\n- plan de tir adapté au site\n- pour les communes et les événements d'exception"],
                ]],
                ['type' => 'split', 'title' => 'Nous gérons tout, du dossier au dernier bouquet', 'body' => "- conception du feu et du plan de tir\n- tir dirigé par un artificier certifié F4-T2\n- déclaration en préfecture et en mairie, au moins un mois avant le tir\n- dossier de sécurité et formulaire Cerfa pré-rempli pour la mairie\n- attestations d'assurance transmises pour vos démarches", 'image' => '/assets/img/photos/feu-lugano.jpg', 'reverse' => true, 'buttons' => [site_btn('Préparer mon feu', '#demande')]],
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
                ]],
                ['type' => 'contact', 'title' => 'Préparer mon feu d\'artifice', 'intro' => 'Date, commune, formule souhaitée et budget envisagé : nous revenons vers vous sous {{delai}}.', 'sujet' => 'feux'],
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
                ['type' => 'text', 'title' => 'Et les marchés publics ?', 'align' => 'gauche', 'body' => "Les spectacles vivants peuvent, dans de nombreux cas, être achetés sans publicité ni mise en concurrence lorsqu'un seul opérateur peut les fournir pour des raisons artistiques. Votre service des marchés reste juge de la procédure : nous lui fournissons les justificatifs nécessaires.\n\nNous répondons aussi aux consultations : signalez-nous votre avis de marché.\n\nPour nous créer comme fournisseur, transmettez à votre service comptable notre [fiche fournisseur](/fiche-fournisseur/) (à imprimer ou enregistrer en PDF)."],
                site_guarantees(),
                ['type' => 'clients', 'title' => 'Des communes nous font confiance', 'names' => ''],
            ]],

        // ============================================================ RÉFÉRENCES / À PROPOS / CONTACT
        'references' => ['title' => 'Références', 'group' => 'CREANYX',
            'description' => 'Communes, associations et entreprises qui ont accueilli des spectacles produits par CREANYX.',
            'blocks' => [
                ['type' => 'hero', 'variant' => 'page', 'kicker' => 'Références', 'title' => 'Ils nous ont fait confiance', 'text' => 'Communes, associations et entreprises qui ont accueilli nos spectacles.', 'image' => '', 'buttons' => []],
                ['type' => 'clients', 'title' => '', 'names' => "Huawei\nLa formation aux armes\nContre temps"],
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
                ['type' => 'clients', 'title' => 'Des communes nous font confiance', 'names' => ''],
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

## 7. Obligations de l'organisateur
L'organisateur garantit la conformité du lieu aux règles de sécurité, assure l'accueil du public et déclare le spectacle aux sociétés d'auteurs (SACEM, SACD) dont il acquitte les droits.

## 8. Données personnelles
Voir la [politique de confidentialité](/confidentialite/).

## 9. Litiges
Les présentes conditions sont soumises au droit français. À défaut d'accord amiable, le litige est porté devant les juridictions compétentes du ressort du siège de CREANYX, sous réserve des règles impératives applicables aux consommateurs.
MD]]],
        'conditions-location' => ['title' => 'Conditions de location de costumes', 'group' => 'Pages légales', 'description' => 'Conditions de location des costumes de l\'atelier CREANYX.',
            'blocks' => [['type' => 'text', 'title' => '', 'align' => 'gauche', 'body' => <<<'MD'
## 1. Réservation
La location est confirmée à la signature du bon de location et au versement de la caution. [[à compléter : modalités de réservation]]

## 2. Durée
La location de base couvre un week-end. Pour les longues productions, la location se fait à la semaine ou au mois, sur devis. Les tarifs sont dégressifs selon le nombre de costumes et réduits pour les associations.

## 3. Caution
Une caution de [[à compléter : montant]] est demandée. Elle est restituée au retour des costumes, après vérification de leur état.

## 4. Envoi, retrait et retour
Les costumes sont envoyés depuis notre dépôt ou retirés sur rendez-vous. Les frais d'envoi et de retour sont à la charge du locataire, sauf accord contraire. [[à compléter : délai de retour, emballage]]

## 5. Entretien et dégradations
Les costumes sont rendus dans l'état où ils ont été remis. Le nettoyage courant est assuré par l'atelier. Toute dégradation, perte ou retouche non autorisée est facturée selon le coût de remise en état ou de remplacement. [[à compléter : barème]]

## 6. Particuliers
Si vous louez en tant que particulier, vous disposez des droits prévus par le Code de la consommation. [[à compléter : médiateur de la consommation]]
MD]]],
    ];
}
