<?php
// Chances de réussite des conseils commerciaux : un modèle d'entonnoir explicable, recalé sur vos propres résultats.
//
// Pour une structure contactée par mailing (+ relance) :
//   P(contrat) = P(réponse) × P(demande de devis | réponse) × P(signature | devis)
// Chaque étape part d'un repère publié (benchmarks de prospection B2B) puis est ajustée par cinq facteurs notés de 1 à 5
// pour chaque type de client (3 = neutre). Les résultats réels de vos campagnes, saisis dans l'onglet « Chances »,
// corrigent ensuite les estimations (mise à jour bayésienne : plus vous saisissez de campagnes, moins le modèle pèse).

declare(strict_types=1);

const CHANCES_BASE = ['reponse' => 0.034, 'devis' => 0.5, 'signature' => 0.22];
/** Poids des données a priori, exprimé en observations équivalentes (envois, réponses, devis). */
const CHANCES_PRIOR = ['reponse' => 200, 'devis' => 10, 'signature' => 10];
const CHANCES_CAP = ['reponse' => 0.2, 'devis' => 0.85, 'signature' => 0.7];

function chances_sources(): array {
    return [
        'instantly' => ['Taux de réponse moyen de 3,43 % aux séquences de prospection B2B (2025-2026) ; 5 à 10 % = bon résultat – Instantly', 'https://instantly.ai/blog/cold-email-reply-rate-benchmarks'],
        'apollo' => ['3 à 6 % de réponses = niveau normal en prospection B2B – Apollo', 'https://www.apollo.io/insights/what-is-a-good-benchmark-for-reply-rates-in-cold-outreach'],
        'belkins' => ['0,45 % de réponses en prospection strictement « à froid » (7,5 millions d\'e-mails, 2025) – Belkins', 'https://belkins.io/blog/cold-email-response-rates'],
        'devis' => ['Taux de transformation devis → commande d\'environ 25 % cité pour les PME (source commerciale, sans méthode publiée) – Kolonell', 'https://kolonell.com/fr/blog/automatisation-devis-commande-pme-2026'],
        'communes' => ['34 875 communes et 1 252 intercommunalités au 1er janvier 2026 – DGCL', 'https://www.collectivites-locales.gouv.fr/actualites/bis-206-les-structures-territoriales-au-1er-janvier'],
        'fncof' => ['FNCOF : plus de 2 800 structures adhérentes (comités des fêtes, collectivités, festivals) – Maire info, 2022', 'https://www.maire-info.com/crise-sanitaire/les-organisateurs-de-festivites-font-des-propositions-pour-la-saison-2022-article-25756'],
        'lecture' => ['16 500 lieux de lecture publique, dont 7 700 bibliothèques – ministère de la Culture, Chiffres clés', 'https://www.culture.gouv.fr/content/download/188761/file/MINI%20CHIFFRES%20CLES%202018.pdf'],
        'musees' => ['Plus de 1 200 musées de France (1 014 ouverts à la visite en 2022) – ministère de la Culture', 'https://www.culture.gouv.fr/thematiques/musees'],
        'festivals' => ['Une cartographie des festivals en France (environ 7 300 recensés) – ministère de la Culture', 'https://www.culture.gouv.fr/actualites/Une-cartographie-met-en-lumiere-la-grande-diversite-du-paysage-des-festivals'],
        'compagnies' => ['Plus de 600 compagnies indépendantes (théâtre, cirque, arts de la rue, marionnettes) soutenues chaque année par l\'État – DEPS, Chiffres clés 2024', 'https://www.culture.gouv.fr/Media/medias-creation-rapide/chiffres-cles-2024_deps_theatre-et-arts-associes_fiche.pdf'],
        'pyro_an' => ['Environ 15 000 feux publics par an, quelques centaines d\'organismes dont une vingtaine structurés (donnée ancienne) – question écrite n° 28135, Assemblée nationale', 'https://questions.assemblee-nationale.fr/dyn/12/questions/QANR5L12QE28135.pdf'],
        'cse_dares' => ['82,6 % des entreprises de 50 à 299 salariés ont un CSE (2023, Dares) – Éditions Tissot', 'https://www.editions-tissot.fr/actualite/representants-du-personnel-ce/les-representants-du-personnel-moins-nombreux-mais-plus-engages'],
        'cse_budget' => ['Arbre de Noël : budgets observés de 35 à 80 € par enfant en 2025 – Copeps', 'https://copeps.fr/actualites/sapin-de-noel-entreprise/'],
        'education' => ['47 000 écoles, 7 000 collèges, 3 700 lycées – DEPP, L\'Éducation nationale en chiffres 2026', 'https://www.education.gouv.fr/depp/l-education-nationale-en-chiffres-edition-2026-505326'],
        'ehpad' => ['7 500 EHPAD en France – gouvernement, bilan 2024 des contrôles', 'https://www.info.gouv.fr/index.php/actualite/bilan-2024-du-controle-des-ehpad'],
    ];
}

/** Les cinq facteurs : étape de l'entonnoir qu'ils modifient et force de l'effet (multiplicateur par point au-dessus de 3). */
function chances_facteurs(): array {
    return [
        'besoin' => ['label' => 'Besoin récurrent', 'etape' => 'reponse', 'k' => 1.25, 'aide' => 'La structure achète-t-elle ce type de prestation chaque année ?'],
        'acces' => ['label' => 'Accès au décideur', 'etape' => 'reponse', 'k' => 1.25, 'aide' => 'Adresse e-mail publique et lue par la personne qui décide ?'],
        'adequation' => ['label' => 'Adéquation à l\'offre CREANYX', 'etape' => 'devis', 'k' => 1.15, 'aide' => 'Vos spectacles répondent-ils exactement à ce qu\'elle cherche ?'],
        'budget' => ['label' => 'Budget face à vos prix', 'etape' => 'signature', 'k' => 1.25, 'aide' => 'Son budget habituel couvre-t-il vos tarifs ?'],
        'concurrence' => ['label' => 'Concurrence (5 = faible)', 'etape' => 'signature', 'k' => 1.25, 'aide' => 'Combien d\'autres prestataires la sollicitent pour la même chose ?'],
    ];
}

/**
 * Données de marché par type de client.
 * n : nombre d'acheteurs en France (null si non chiffré) ; src : source de n ; panier : contrat moyen estimé (€ TTC) ;
 * f : notes [besoin, acces, adequation, budget, concurrence] ; arg : justification des notes.
 */
function chances_marche(): array {
    $m = fn(?int $n, ?string $nTxt, ?string $src, int $panier, array $f, string $arg) => compact('n', 'nTxt', 'src', 'panier', 'f', 'arg');
    return [
        'mairie' => $m(34875, '34 875 communes', 'communes', 2500, [5, 5, 5, 3, 2], 'Elles achètent des animations chaque année (Noël, été) et leurs adresses sont publiques. Votre offre leur correspond exactement. Mais les budgets vont de quelques centaines d\'euros (villages) à plusieurs dizaines de milliers, et la concurrence est forte : compagnies de rue (plus de 600 aidées par l\'État, des milliers d\'autres), agences, artistes locaux.'),
        'interco' => $m(1252, '1 252 intercommunalités', 'communes', 4000, [4, 4, 4, 4, 3], 'Peu nombreuses mais budgets plus élevés que les communes et achats groupés (tournées). Moins sollicitées que les mairies.'),
        'comite_fetes' => $m(2800, 'plus de 2 800 adhérents FNCOF (bien plus au total)', 'fncof', 1200, [4, 2, 4, 2, 2], 'Fêtes annuelles, donc besoin réel ; mais les adresses sont souvent celles de bénévoles qui changent, les budgets sont associatifs et les artistes locaux ou bénévoles sont des concurrents directs.'),
        'office_tourisme' => $m(null, null, null, 2000, [3, 4, 4, 3, 3], 'Programment surtout l\'été, souvent avec la commune ou l\'intercommunalité qui paie. Adresses publiques.'),
        'mediatheque' => $m(7700, '7 700 bibliothèques (16 500 lieux de lecture)', 'lecture', 800, [4, 4, 3, 2, 2], 'Animations régulières (Nuits de la lecture, heure du conte) mais petits budgets et beaucoup de conteurs indépendants.'),
        'mjc' => $m(null, null, null, 700, [3, 3, 3, 2, 3], 'Programmation ponctuelle, budgets serrés, souvent sur subventions.'),
        'theatre' => $m(null, null, null, 3000, [4, 4, 3, 3, 1], 'Ils programment chaque saison, mais toutes les compagnies les sollicitent (plus de 20 000 compagnies de spectacle vivant selon ARTCENA) : la concurrence est maximale et un programmateur choisit rarement sans avoir vu le spectacle.'),
        'festival' => $m(7300, 'environ 7 300 festivals', 'festivals', 2500, [4, 3, 4, 3, 1], 'Programmations annuelles, mais très sollicités ; beaucoup choisissent par repérage ou réseau.'),
        'chateau' => $m(null, null, null, 2500, [3, 3, 5, 3, 3], 'Vos spectacles historiques et costumes d\'époque correspondent à leurs besoins ; peu de concurrents sur ce créneau, mais achats irréguliers.'),
        'musee' => $m(1200, 'plus de 1 200 musées de France', 'musees', 1500, [3, 4, 4, 2, 3], 'Nuit des musées et Journées du patrimoine chaque année, mais budgets d\'animation modestes.'),
        'assoc_historique' => $m(null, null, null, 1500, [4, 2, 5, 2, 3], 'Fêtes médiévales annuelles, offre parfaitement adaptée (costumes, feu, historique), mais associations bénévoles aux budgets limités.'),
        'cse' => $m(25000, 'environ 25 000 entreprises de 50 salariés et plus (estimation), dont plus de 80 % ont un CSE', 'cse_dares', 1500, [5, 2, 4, 4, 2], 'L\'arbre de Noël revient chaque année (35 à 80 € par enfant). Mais les élus changent tous les 4 ans, les adresses sont difficiles à trouver, et les plateformes (Funbooker…) et agences sont très présentes.'),
        'entreprise_evenementielle' => $m(null, null, null, 3000, [4, 3, 3, 4, 2], 'Achètent souvent, bons budgets, mais ont déjà leurs prestataires habituels et comparent beaucoup.'),
        'seminaire' => $m(null, null, null, 2500, [3, 3, 3, 4, 2], 'Budgets corrects, mais le spectacle n\'est qu\'une option parmi d\'autres animations.'),
        'tech' => $m(null, null, null, 3000, [2, 2, 2, 4, 3], 'Budget possible, mais pas de besoin régulier et décideurs difficiles à identifier.'),
        'transport' => $m(null, null, null, 2500, [2, 2, 2, 3, 4], 'Peu de concurrents les démarchent, mais besoin rare et décideurs difficiles à joindre.'),
        'aerien' => $m(null, null, null, 5000, [1, 1, 2, 4, 4], 'Projets rares, décisions centralisées : prospection longue, à traiter au cas par cas.'),
        'prod_av' => $m(null, null, null, 1500, [3, 3, 4, 3, 3], 'Besoins ponctuels en costumes ; concurrence des grandes maisons de location.'),
        'parc_loisirs' => $m(null, null, null, 5000, [4, 3, 4, 4, 2], 'Événements saisonniers chaque année (Halloween, Noël) et bons budgets ; agences et compagnies spécialisées très présentes.'),
        'camping' => $m(7500, 'environ 7 500 campings (ordre de grandeur, non vérifié)', null, 1000, [4, 4, 3, 2, 2], 'Animations chaque été, adresses publiques, mais budgets serrés et animateurs saisonniers en interne.'),
        'croisiere' => $m(null, null, null, 5000, [2, 1, 3, 4, 3], 'Recrutement centralisé, souvent par agences de casting : peu accessible par mailing.'),
        'hotel_luxe' => $m(null, null, null, 2500, [2, 2, 3, 4, 3], 'Budgets réels mais besoin ponctuel (soirées, fêtes de fin d\'année).'),
        'centre_commercial' => $m(null, null, null, 3000, [4, 2, 4, 4, 2], 'Animations à chaque temps fort, bons budgets, mais décision au siège ou chez une agence ; concurrence d\'agences spécialisées.'),
        'union_commerciale' => $m(null, null, null, 1500, [4, 3, 4, 2, 3], 'Animations de Noël quasi systématiques, budgets associatifs.'),
        'bar_pub' => $m(null, null, null, 400, [2, 4, 2, 1, 1], 'Très petits budgets et nombreux musiciens locaux : peu rentable par mailing.'),
        'restaurant' => $m(null, null, null, 500, [2, 4, 3, 1, 2], 'Petits budgets, achats ponctuels (Saint-Valentin).'),
        'salon_foire' => $m(null, null, null, 2500, [3, 3, 3, 3, 3], 'Animations ponctuelles, souvent via l\'agence organisatrice.'),
        'convention_geek' => $m(null, null, null, 1500, [3, 3, 5, 2, 4], 'Votre univers (costumes, fantastique) leur correspond très bien et peu de compagnies les ciblent ; budgets modestes.'),
        'sport' => $m(null, null, null, 1500, [2, 3, 2, 2, 3], 'Besoin irrégulier, budgets d\'animation limités hors grands clubs.'),
        'college_lycee' => $m(10700, '7 000 collèges et 3 700 lycées', 'education', 900, [4, 3, 3, 2, 2], 'Le pass Culture finance des sorties chaque année, mais il faut être référencé sur ADAGE, les crédits de la part collective ont baissé, et l\'offre jeune public est abondante.'),
        'ecole' => $m(47000, '47 000 écoles', 'education', 600, [4, 4, 3, 2, 1], 'Spectacle de Noël et fête de fin d\'année presque partout, mais petits budgets (coopérative, APE) et très forte concurrence jeune public.'),
        'universite' => $m(null, null, null, 1500, [3, 2, 3, 2, 3], 'Galas annuels, mais BDE renouvelés chaque année et adresses changeantes.'),
        'alsh' => $m(null, null, null, 500, [3, 3, 3, 1, 2], 'Sorties et spectacles réguliers, mais très petits budgets.'),
        'creche' => $m(null, null, null, 400, [3, 3, 2, 1, 2], 'Spectacles très petite enfance spécifiques ; budgets très faibles.'),
        'ehpad' => $m(7500, '7 500 EHPAD', 'ehpad', 500, [4, 4, 3, 2, 2], 'Animations régulières et adresses accessibles, mais petits budgets (parfois financés par les Conférences des financeurs) et beaucoup d\'artistes solo.'),
        'wedding' => $m(null, '251 000 mariages par an (marché final)', 'mariages_insee', 1500, [3, 4, 3, 3, 2], 'Beaucoup de mariages, mais le planner choisit pour chaque couple et a déjà ses prestataires.'),
        'lieu_reception' => $m(null, null, null, 1500, [3, 4, 3, 3, 3], 'Peuvent recommander vos prestations à leurs clients : partenariat plutôt que vente directe.'),
        'particulier' => $m(null, null, null, 600, [2, 1, 2, 2, 1], 'Non joignables par mailing : prospection par le site et le bouche-à-oreille.'),
    ];
}

/** Ajustements propres à certains conseils (notes qui remplacent celles des types de clients). */
function chances_ajustements(): array {
    return [
        'pyro-14-juillet' => ['f' => ['budget' => 4, 'concurrence' => 3], 'panier' => 5000, 'src' => ['pyro_an'],
            'arg' => 'Environ 15 000 feux publics par an, avec quelques centaines d\'organismes dont une vingtaine structurés : la certification F4-T2 et les démarches préfectorales limitent la concurrence, et un feu coûte plus qu\'une animation.'],
        'mairie-noel-reliquat' => ['f' => ['besoin' => 4],
            'arg' => 'Dernière minute : une partie des communes a déjà bouclé son Noël, mais celles qui cherchent décident vite.'],
        'cse-noel' => ['src' => ['cse_budget']],
        'cse-noel-rentree' => ['f' => ['concurrence' => 1], 'src' => ['cse_budget'],
            'arg' => 'En septembre, la plupart des CSE ont déjà réservé : il reste les retardataires, très sollicités.'],
        'pass-culture' => ['f' => ['acces' => 2],
            'arg' => 'Suppose que vos offres soient référencées sur ADAGE : sans référencement, les chances sont nulles.'],
        'ete-reperage' => ['f' => ['acces' => 3],
            'arg' => 'Invitation à voir un spectacle : l\'effet se mesure sur la saison suivante.'],
        'audiovisuel' => ['f' => ['adequation' => 4]],
    ];
}

/** Calcule les chances d'un conseil (ou d'un type de client si $actionId est null). $obs : résultats saisis pour ce conseil. */
function chances_calc(array $segments, ?string $actionId, array $calib = [], array $obs = []): array {
    $M = chances_marche(); $F = chances_facteurs(); $adj = $actionId ? (chances_ajustements()[$actionId] ?? []) : [];
    $keys = array_keys($F);
    $segs = array_values(array_filter($segments, fn($s) => isset($M[$s])));
    $notes = [];
    foreach ($keys as $i => $k) {
        $vals = array_map(fn($s) => $M[$s]['f'][$i], $segs);
        $notes[$k] = $adj['f'][$k] ?? ($vals ? array_sum($vals) / count($vals) : 3);
    }
    $stage = [];
    foreach (CHANCES_BASE as $etape => $base) {
        $mult = 1.0;
        foreach ($F as $k => $f) if ($f['etape'] === $etape) $mult *= $f['k'] ** ($notes[$k] - 3);
        $prior = min(CHANCES_CAP[$etape], $base * $mult * ($calib[$etape] ?? 1));
        $stage[$etape] = ['modele' => $prior, 'valeur' => $prior];
    }
    // Mise à jour avec vos résultats (loi bêta : a priori = CHANCES_PRIOR observations).
    if ($obs && $obs['envoyes'] > 0) {
        $pairs = ['reponse' => [$obs['reponses'], $obs['envoyes']], 'devis' => [$obs['devis'], $obs['reponses']], 'signature' => [$obs['contrats'], $obs['devis']]];
        foreach ($pairs as $etape => [$succes, $essais]) {
            $w = CHANCES_PRIOR[$etape];
            $stage[$etape]['valeur'] = ($stage[$etape]['modele'] * $w + $succes) / ($w + $essais);
        }
    }
    $p = $stage['reponse']['valeur'] * $stage['devis']['valeur'] * $stage['signature']['valeur'];
    $paniers = array_map(fn($s) => $M[$s]['panier'], $segs);
    $n = array_sum(array_map(fn($s) => $M[$s]['n'] ?? 0, $segs));
    $src = array_values(array_unique(array_merge(['instantly', 'apollo', 'belkins', 'devis'], array_filter(array_map(fn($s) => $M[$s]['src'], $segs)), $adj['src'] ?? [])));
    // Fourchette : taux de réponse strict (Belkins 0,45 %) à « bon » (Instantly 5 à 10 %, soit environ ×2).
    $low = $p * (0.0045 / CHANCES_BASE['reponse']);
    return [
        'p' => round($p, 5), 'bas' => round($low, 5), 'haut' => round(min(1, $p * 2), 5),
        'etapes' => array_map(fn($e) => ['modele' => round($e['modele'], 4), 'valeur' => round($e['valeur'], 4)], $stage),
        'notes' => array_map(fn($v) => round($v, 1), $notes),
        'panier' => (int)($adj['panier'] ?? ($paniers ? round(array_sum($paniers) / count($paniers), -2) : 1500)),
        'n' => $n ?: null, 'sources' => $src, 'arg' => $adj['arg'] ?? null,
        'obs' => $obs ?: null, 'calibre' => (bool)array_filter($calib, fn($v) => $v != 1),
    ];
}

/** Codes « ?c= » des courriers qui ne viennent pas d'un conseil. */
const COURRIERS = ['organisateurs' => 'Nouveaux organisateurs de spectacles', 'fetes' => 'Communes qui refont une fête', 'fetes-noel' => 'Communes qui refont une fête de Noël',
    'licences' => 'Compagnies suivies par leur licence', 'licences-janvier' => 'Compagnies : envoi de janvier', 'presse-janvier' => 'Presse locale : envoi de janvier'];

/** Visites venues des liens d'un courrier : adresses « ?c= » et espaces programmateur. */
const COURRIERS_VISITES = "(SELECT substr(ref, 10) code, day, n FROM site_hits WHERE ref LIKE 'campagne:%'
    UNION ALL SELECT advice_id, day, 1 FROM showcase_views JOIN showcases ON id = showcase_id WHERE advice_id > '')";

/** Ce que chaque courrier a rapporté en un an, d'après le code « ?c= » de ses liens, son espace programmateur ou le courrier choisi en ajoutant un contact. Les plus utiles d'abord, ceux jamais partis à la fin. */
function courriers(PDO $db): array {
    $depuis = gmdate('Y-m-d', time() - 365 * 86400);
    $zero = array_fill_keys(['montant', 'contrats', 'devis', 'demandes', 'visites', 'envoyes'], 0);
    $R = array_map(fn($t) => $zero + ['titre' => $t], array_column(conseils_actions(), 'titre', 'id') + COURRIERS);
    $ajoute = function (string $code, string $quoi, int|float $n) use (&$R, $zero): void {
        if (!isset($R[$code]) && count($R) >= 90) return; // n'importe qui peut inventer un code dans une adresse
        $R[$code] ??= $zero + ['titre' => $code]; $R[$code][$quoi] += $n;
    };
    foreach (['envoyes' => 'SELECT action_id, SUM(envoyes) FROM campaigns WHERE sent_on >= ? GROUP BY 1',
        'demandes' => "SELECT campaign, COUNT(*) FROM leads WHERE campaign > '' AND created_at >= ? GROUP BY 1",
        'devis' => "SELECT campaign, COUNT(*) FROM quotes WHERE campaign > '' AND sent_at IS NOT NULL AND created_at >= ? GROUP BY 1",
        'visites' => 'SELECT code, SUM(n) FROM ' . COURRIERS_VISITES . ' WHERE day >= ? GROUP BY 1 ORDER BY 2 DESC'] as $quoi => $sql) {
        $s = $db->prepare($sql); $s->execute([$depuis]);
        foreach ($s->fetchAll(PDO::FETCH_NUM) as [$code, $n]) $ajoute((string)$code, $quoi, (int)$n);
    }
    $s = $db->prepare("SELECT data FROM contracts WHERE is_test = 0 AND status IN ('signe', 'avenant', 'avenant_envoye') AND created_at >= ?"); $s->execute([$depuis]);
    foreach ($s->fetchAll(PDO::FETCH_COLUMN) as $json) {
        $d = json_decode($json, true); if (empty($d['campagne'])) continue;
        $ajoute((string)$d['campagne'], 'contrats', 1); $ajoute((string)$d['campagne'], 'montant', (float)($d['prix']['montant'] ?? 0));
    }
    uasort($R, fn($a, $b) => array_intersect_key($b, $zero) <=> array_intersect_key($a, $zero) ?: $a['titre'] <=> $b['titre']);
    return array_map(fn($code, $r) => ['code' => (string)$code] + $r, array_keys($R), $R);
}

/** Visites par jour des messages du calendrier : l'écran en déduit seul les envois partis. */
function courriers_visites(PDO $db): array {
    $codes = array_values(array_unique(array_column(conseils_calendrier(), 'action')));
    $s = $db->prepare('SELECT code, day, SUM(n) n FROM ' . COURRIERS_VISITES . ' WHERE day >= ? AND code IN (' . implode(',', array_fill(0, count($codes), '?')) . ') GROUP BY 1, 2');
    $s->execute([gmdate('Y-m-d', time() - 150 * 86400), ...$codes]);
    return $s->fetchAll(PDO::FETCH_ASSOC);
}

/** Agrège les campagnes saisies : par conseil, et recalage global de chaque étape (vos taux réels / taux prévus). */
function chances_all(PDO $db): array {
    $actions = conseils_actions();
    $rows = $db->query('SELECT action_id, SUM(envoyes) envoyes, SUM(reponses) reponses, SUM(devis) devis, SUM(contrats) contrats, COUNT(*) campagnes
        FROM campaigns WHERE attente = 0 GROUP BY action_id')->fetchAll();
    $obs = [];
    foreach ($rows as $r) $obs[$r['action_id']] = array_map('intval', $r);
    // Recalage global : rapport (observé + 2) / (prévu + 2) par étape, borné entre 0,25 et 4.
    $exp = ['reponse' => 0, 'devis' => 0, 'signature' => 0]; $got = $exp;
    foreach ($actions as $a) {
        if (!isset($obs[$a['id']])) continue;
        $o = $obs[$a['id']]; $c = chances_calc($a['segments'], $a['id']);
        $exp['reponse'] += $o['envoyes'] * $c['etapes']['reponse']['modele']; $got['reponse'] += $o['reponses'];
        $exp['devis'] += $o['reponses'] * $c['etapes']['devis']['modele']; $got['devis'] += $o['devis'];
        $exp['signature'] += $o['devis'] * $c['etapes']['signature']['modele']; $got['signature'] += $o['contrats'];
    }
    $calib = [];
    foreach ($exp as $k => $e) $calib[$k] = $e > 0 ? max(0.25, min(4, ($got[$k] + 2) / ($e + 2))) : 1;
    $out = [];
    foreach ($actions as $a) $out[$a['id']] = chances_calc($a['segments'], $a['id'], $calib, $obs[$a['id']] ?? []);
    $seg = [];
    foreach (array_keys(conseils_segments()) as $s) $seg[$s] = chances_calc([$s], null, $calib) + ['marche' => chances_marche()[$s] ?? null];
    return ['actions' => $out, 'segments' => $seg, 'calibrage' => array_map(fn($v) => round($v, 2), $calib),
        'base' => CHANCES_BASE, 'facteurs' => chances_facteurs(), 'sources' => chances_sources()];
}
