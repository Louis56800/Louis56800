// Modèle du contrat de cession : valeurs par défaut, calculs et texte des articles.
// Le texte est produit sous forme de blocs neutres, rendus ensuite en HTML (aperçu)
// et en PDF (pdfmake) : une seule source de vérité pour le contenu juridique.

import {
  parseISO, todayISO, addDays, endOfMonth, dateLongue, dateCourte, capitalize, euros, eurosEnLettres,
} from './util.js?v=dev';

export const DEFAULT_SETTINGS = {
  forme: 'SASU',
  raisonSociale: 'CREANYX',
  activite: 'Société de production et de diffusion de spectacles vivants',
  adresse: 'Le Clos Havard',
  cp: '56800',
  ville: 'Ploërmel',
  siret: '901 897 371 00018',
  rcs: 'Vannes',
  ape: '9001Z',
  licence2: 'PLATESV-D-2024-001109',
  licence3: 'PLATESV-D-2024-001110',
  president: 'Louis CALMEAU',
  qualite: 'Président',
  email: '',
  telephone: '',
  site: 'www.creanyx.fr',
  mentionTVA: 'TVA non applicable, article 293 B du Code général des impôts.',
  tribunalCommerce: 'Vannes',
  lieuSignature: 'Ploërmel',
  refPrefix: 'CRX',
  logo: null, // data URL personnalisée (sinon img/logo.png)
  signature: null, // data URL personnalisée (sinon img/signature.png)
  catalogue: [
    {
      id: 'contes-noel', titre: 'Contes de Noël', nature: 'spectacle', genre: 'Spectacle jeune public',
      intervenants: '', nbArtistes: 1, duree: 'Environ 1 heure', sono: 'creanyx', lumiere: 'creanyx', prix: 550,
      description: 'Spectacle de contes de Noël pour jeune public, interprété par un artiste.',
    },
    {
      id: 'bal-eclipse', titre: "Animations artistiques – Le Bal de l'Éclipse", nature: 'animation', genre: 'Animation événementielle',
      intervenants: '', nbArtistes: '', duree: "Pendant toute la durée de l'événement", sono: 'organisateur', lumiere: 'organisateur', prix: 400,
      description: "Animations avec interactions scénarisées. Dans le cadre du scénario de la soirée, en cas de défaite, s'ajoute une représentation chorégraphique d'escrime artistique avec interprétation.",
    },
    {
      id: 'arthus', titre: "Les jeux d'Arthus + Animation à table", nature: 'animation', genre: 'Animation médiévale',
      intervenants: 'Compagnie Arthus Spectacle', nbArtistes: '', duree: '', sono: 'na', lumiere: 'na', prix: 1400,
      description: "Animation de jeux anciens et spectacle d'homme fort.",
    },
    {
      id: 'doublage', titre: 'Animation doublage', nature: 'animation', genre: 'Animation événementielle',
      intervenants: 'Urielle SEMMEL', nbArtistes: 1, duree: '2 heures', sono: 'na', lumiere: 'na', prix: 200,
      description: 'Animation de doublage participative.',
    },
  ],
};

export const ORG_TYPES = {
  entreprise: 'Entreprise privée',
  association: 'Association',
  public: 'Administration / collectivité publique',
};

export const CHARGE = { creanyx: 'À la charge de CREANYX', organisateur: "À la charge de l'Organisateur", na: 'Sans objet' };
export const VHR = { inclus: 'Inclus dans le prix', organisateur: "À la charge de l'Organisateur", na: 'Sans objet' };

/** Où en est un contrat. */
export const STATUS = {
  brouillon: 'Brouillon', envoye: 'Envoyé – en attente', a_renvoyer: 'Modifié – à renvoyer',
  modification_demandee: 'Modification demandée', signe: 'Signé',
  avenant: 'Signé – avenant en préparation', avenant_envoye: 'Signé – avenant envoyé',
};
export const isSigned = (c) => ['signe', 'avenant', 'avenant_envoye'].includes(c.status);
export const docLabel = (r) => (r.kind === 'avenant' ? `Avenant n°${r.amend_no}` : `Contrat v${r.version}`);

export function newContractData(settings = DEFAULT_SETTINGS) {
  return {
    redactionDate: todayISO(),
    lieuSignature: settings.lieuSignature || 'Ploërmel',
    org: {
      type: 'entreprise', nom: '', adresse: '', cp: '', ville: '', representant: '', qualite: '',
      email: '', telephone: '', siret: '', licence: '', chorusService: '', engagement: '', segment: '',
    },
    presta: { titre: '', nature: 'spectacle', genre: '', intervenants: '', nbArtistes: '', description: '', offerId: '' },
    repr: {
      lieuNom: '', lieuAdresse: '', dates: [''], nbRepresentations: 1, horaires: '', duree: '',
      arrivee: '', repetition: '', pleinAir: false, sono: 'creanyx', lumiere: 'creanyx',
      ficheTechnique: false, loges: true, parking: true,
    },
    prix: { montant: '', delai: '30j' },
    vhr: { transport: 'inclus', repas: 'inclus', hebergement: 'na', precisions: '' },
    annulation: { j1: 30, pct1: 50, j2: 15, pct2: 100 },
    // si les autorités interdisent la date : type 'report' (date) ou 'forfait' (pct du prix dû) ; partie + part = ce qui est visé et sa part du prix, vides pour tout
    // 'spectacle' (spectacle, prix) n'est plus proposé depuis le 26/12/2026 : il reste lu pour ne pas changer un contrat déjà fait
    planB: { type: '', date: '', pct: 50, partie: '', part: '' }, // 50 % : choix de Louis du 26/12/2026, modifiable contrat par contrat
    reportSeul: true, // aucun remplacement promis (Louis, 27/12/2026) ; absent des contrats plus anciens, dont le texte ne change pas
    captation: 'communication',
    clausesParticulieres: '',
    signataires: [], // signataires supplémentaires : { nom, qualite, email, partie: 'organisateur' | 'tiers', organisme, adresse, siret, role }
    avenantNote: '', // objet / précisions de l'avenant en préparation (hors contenu contractuel)
  };
}

export const PARTIES = { organisateur: "Pour l'organisateur (2e signataire)", tiers: 'Partie intervenante (partenaire, co-organisateur…)' };

/** Liste ordonnée des signataires côté client : représentant de l'organisateur, puis signataires supplémentaires. */
export function signersOf(d) {
  const o = d.org || {};
  return [
    { name: o.representant || '', qualite: o.qualite || '', email: o.email || '', party: 'organisateur', company: o.nom || "L'ORGANISATEUR" },
    ...(d.signataires || []).map((x) => ({
      name: x.nom || '', qualite: x.qualite || '', email: x.email || '', party: x.partie === 'tiers' ? 'tiers' : 'organisateur',
      company: x.partie === 'tiers' ? (x.organisme || 'La partie intervenante') : (o.nom || "L'ORGANISATEUR"),
    })),
  ];
}
const tiersOf = (d) => (d.signataires || []).filter((x) => x.partie === 'tiers');

// ---------------------------------------------------------------- calculs

export function computeDates(d) {
  const dates = (d.repr?.dates || []).map(parseISO).filter(Boolean).sort((a, b) => a - b);
  const first = dates[0] || null;
  const last = dates[dates.length - 1] || null;
  const isPublic = d.org?.type === 'public';
  const delai = isPublic ? '30j' : d.prix?.delai;
  let echeance = null;
  if (last) {
    echeance = addDays(last, 30);
    if (delai === '30jfdm') echeance = endOfMonth(echeance);
  }
  const a = d.annulation || {};
  return {
    dates, first, last, echeance, delai,
    limite1: first ? addDays(first, -(Number(a.j1) || 0)) : null,
    limite2: first ? addDays(first, -(Number(a.j2) || 0)) : null,
    redaction: parseISO(d.redactionDate),
  };
}

/** Contrôles avant envoi : erreurs bloquantes et avertissements. */
export function validate(d) {
  const errors = [], warnings = [];
  const c = computeDates(d);
  if (!d.org.nom.trim()) errors.push("Nom de l'organisateur manquant.");
  if (!d.org.adresse.trim() || !d.org.ville.trim()) errors.push("Adresse de l'organisateur incomplète.");
  if (!d.org.representant.trim()) warnings.push("Représentant de l'organisateur non renseigné.");
  if (!d.org.email.trim()) warnings.push("E-mail de l'organisateur non renseigné.");
  if (d.org.type !== 'public' && !d.org.siret.trim()) warnings.push("SIRET de l'organisateur non renseigné.");
  if (!d.presta.titre.trim()) errors.push('Titre du spectacle / de la prestation manquant.');
  if (!c.dates.length) errors.push('Aucune date de représentation.');
  if (!d.repr.lieuNom.trim() && !d.repr.lieuAdresse.trim()) errors.push('Lieu de représentation manquant.');
  if (!(Number(d.prix.montant) > 0)) errors.push('Prix de cession manquant.');
  if (!d.repr.horaires.trim()) warnings.push('Horaires de passage non renseignés.');
  if (c.first && c.redaction && c.first < c.redaction) warnings.push('La date de représentation est antérieure à la date de rédaction.');
  if (c.limite1 && c.redaction && c.limite1 < c.redaction) {
    warnings.push(`Le contrat est rédigé moins de ${d.annulation.j1} jours avant la représentation : le barème d'annulation s'applique dès la signature.`);
  }
  if (Number(d.annulation.j2) >= Number(d.annulation.j1)) errors.push("Barème d'annulation incohérent (le 2e palier doit être plus proche de la date).");
  const b = d.planB || {}, part = Number(b.part) || 0;
  if (b.type) {
    const ko = (m) => errors.push(`Solution en cas d'interdiction : ${m}`);
    // shortcut: une seule date par contrat, à revoir si un contrat à plusieurs dates en a besoin
    if (c.dates.length > 1) ko('une seule date par contrat. Faites un contrat par date.');
    if (b.type === 'report' && !(parseISO(b.date) > c.last)) ko('date de report manquante, ou pas après la représentation.');
    if (b.type === 'forfait' && !(Number(b.pct) > 0 && Number(b.pct) <= 100)) ko('indiquez le pourcentage à payer, de 1 à 100.');
    if (b.type === 'spectacle' && !(b.spectacle?.trim() && Number(b.prix) > 0)) ko('spectacle de remplacement ou prix manquant.');
    if (Boolean(b.partie.trim()) !== part > 0 || part > Number(d.prix.montant)) ko('indiquez la partie visée et sa part du prix, ou laissez les deux champs vides.');
  } else if (/artifice|pyro|feux?\b|flamme|embrasement/i.test(`${d.presta.titre} ${d.presta.genre} ${d.presta.description}`)) {
    warnings.push("Feu ou flammes : en cas d'interdiction par les autorités, le client ne vous doit rien. Prévoyez un report ou un forfait (rubrique 6).");
  }
  (d.signataires || []).forEach((x, i) => {
    if (!(x.nom || '').trim()) errors.push(`Signataire supplémentaire n° ${i + 2} : nom manquant.`);
    if (x.partie === 'tiers' && !(x.organisme || '').trim()) errors.push(`Signataire supplémentaire n° ${i + 2} : organisme de la partie intervenante manquant.`);
    if (!(x.email || '').trim()) warnings.push(`Signataire « ${x.nom || i + 2} » : pas d'e-mail (le lien devra lui être transmis à la main).`);
  });
  return { errors, warnings };
}

// ---------------------------------------------------------------- texte

function nomPresta(d) { return d.presta.titre.trim() || '[titre de la prestation]'; }
function leSpectacle(d) { return d.presta.nature === 'animation' ? "l'animation" : 'le spectacle'; }
function duSpectacle(d) { return d.presta.nature === 'animation' ? "de l'animation" : 'du spectacle'; }

/** « mardi 14 juillet 2027 et mercredi 15 juillet 2027 » */
export function listeDates(c) {
  if (!c.dates.length) return '[date à préciser]';
  const ds = c.dates.map((x) => dateLongue(x));
  return ds.length === 1 ? ds[0] : `${ds.slice(0, -1).join(', ')} et ${ds[ds.length - 1]}`;
}

function lieuComplet(d) {
  return [d.repr.lieuNom, d.repr.lieuAdresse].map((s) => (s || '').trim()).filter(Boolean).join(' – ') || '[lieu à préciser]';
}

/** Clause « Interdiction par les autorités », en paragraphes ; vide si rien n'est prévu. L'avenant reprend ce même texte. */
function clauseInterdiction(d) {
  const b = d.planB || {};
  if (!b.type) return [];
  const partie = b.partie.trim(), sapart = `la part du prix correspondante, soit ${euros(Number(b.part) || 0)}`;
  const prix = Number(b.prix) || 0, date = parseISO(b.date);
  const interdite = `Le présent article s'applique si une décision des autorités (arrêté préfectoral ou municipal, refus d'autorisation) interdit ${partie || leSpectacle(d)} à la date prévue, quel qu'en soit le motif, notamment le risque d'incendie ou la sécheresse. Il ne s'applique pas si cette décision résulte de la faute de l'une des parties. La partie qui en a connaissance la transmet à l'autre par écrit, sans délai.`;
  const reste = partie && `Le reste ${duSpectacle(d)} a lieu à la date prévue.`;
  if (b.type === 'forfait') return [
    interdite,
    `Par dérogation à l'article « Force majeure », la prestation interdite est annulée et L'ORGANISATEUR verse à CREANYX ${b.pct || 0} % ${partie ? 'de la part du prix correspondante' : 'du prix de cession'}, soit ${euros(forfaitInterdiction(d))}, à titre de forfait pour les frais déjà engagés (préparation, démarches, artistes et matériel réservés). Aucune autre indemnité n'est due de part ni d'autre.`,
    reste,
  ].filter(Boolean);
  return [
    interdite,
    `Par dérogation aux articles « Modification, annulation et report » et « Force majeure », le contrat n'est alors ni suspendu ni résilié. La solution suivante s'applique d'elle-même, sans indemnité de part ni d'autre et sans qu'un avenant soit nécessaire.`,
    b.type === 'report'
      ? `La prestation interdite est reportée au ${date ? dateLongue(date) : '[date de report]'}, au même lieu, aux mêmes conditions et au même prix. Les délais d'annulation et de paiement courent à partir de cette nouvelle date${partie ? ` pour ${sapart}` : ''}.`
      : `La prestation interdite est remplacée, à la même date et au même lieu, par « ${b.spectacle?.trim() || '[spectacle de remplacement]'} », au prix forfaitaire de ${euros(prix)} (${eurosEnLettres(prix)}). Ce prix se substitue ${partie ? `à ${sapart}` : 'au prix de cession'}.`,
    reste,
    `Si cette solution est elle aussi interdite, l'article « Force majeure » s'applique.`,
    d.org.type === 'public' && `Le présent article est une clause de réexamen au sens de l'article R. 2194-1 du Code de la commande publique.`,
  ].filter(Boolean);
}
/** Forfait dû par l'organisateur : pourcentage de la part du prix visée, ou de tout le prix. */
const forfaitInterdiction = ({ planB: b, prix }) => (Number(b.partie.trim() ? b.part : prix.montant) || 0) * (Number(b.pct) || 0) / 100;
/** La même solution en une ligne, pour le récapitulatif. */
function resumeInterdiction(d) {
  const { type, date, spectacle, prix, partie, pct } = d.planB;
  const quoi = type === 'report' ? `report au ${date ? dateCourte(parseISO(date)) : '—'}`
    : type === 'forfait' ? `annulation, ${pct || 0} % ${partie.trim() ? 'de sa part du prix' : 'du prix'} dus, soit ${euros(forfaitInterdiction(d))}`
      : `« ${spectacle || '—'} » à la place, ${euros(Number(prix) || 0)}`;
  return capitalize(partie.trim() ? `${partie.trim()} : ${quoi}` : quoi);
}

export function orgAdresse(o) {
  return [o.adresse, [o.cp, o.ville].filter(Boolean).join(' ')].map((s) => (s || '').trim()).filter(Boolean).join(', ');
}

/** Identité de CREANYX, en tête du contrat et du devis. */
export function sellerLines(s) {
  return [
    `${s.forme} ${s.raisonSociale}`,
    s.activite,
    `${s.adresse}, ${s.cp} ${s.ville}`,
    `SIRET : ${s.siret} – RCS ${s.rcs} – APE : ${s.ape}`,
    `Licences d'entrepreneur de spectacles vivants : cat. 2 n° ${s.licence2} – cat. 3 n° ${s.licence3}`,
    [s.email, s.telephone].filter(Boolean).join(' – '),
    `Représentée par ${s.president}, en qualité de ${s.qualite}`,
  ].filter(Boolean);
}

export function buyerLines(o) {
  return [
    o.nom || '[nom de l\'organisateur]',
    ORG_TYPES[o.type],
    orgAdresse(o),
    o.siret ? `SIRET : ${o.siret}` : '',
    o.licence ? `Licence d'entrepreneur de spectacles : ${o.licence}` : '',
    o.representant ? `Représenté(e) par ${o.representant}${o.qualite ? `, en qualité de ${o.qualite}` : ''}` : '',
    [o.email, o.telephone].filter(Boolean).join(' – '),
  ].filter(Boolean);
}
export const pageFooter = (s) => `${s.forme} ${s.raisonSociale} – ${s.adresse}, ${s.cp} ${s.ville} – SIRET ${s.siret} – Licences ${s.licence2} / ${s.licence3}`;

/**
 * Construit le contrat. Renvoie { title, ref, seller, buyer, recap, intro, articles, signature }.
 * Les paragraphes acceptent **gras**.
 */
export function buildContract(d, s, meta = {}) {
  const c = computeDates(d);
  const o = d.org;
  const isPublic = o.type === 'public';
  const prix = Number(d.prix.montant) || 0;
  const LS = leSpectacle(d), LSc = capitalize(LS), DS = duSpectacle(d);
  const a = d.annulation;
  const interpretes = d.presta.intervenants.trim()
    ? `par ${d.presta.intervenants.trim()}, sous la responsabilité de CREANYX`
    : 'par les artistes de CREANYX';

  const seller = sellerLines(s);

  const buyer = buyerLines(o);

  const recap = [
    ['Spectacle / prestation', nomPresta(d)],
    ['Genre', d.presta.genre || '—'],
    ['Interprété par', d.presta.intervenants.trim() || 'Les artistes de CREANYX'],
    ['Lieu de représentation', lieuComplet(d)],
    [c.dates.length > 1 ? 'Dates' : 'Date', capitalize(listeDates(c))],
    ['Nombre de représentations', String(d.repr.nbRepresentations || '—')],
    ['Horaires de passage', d.repr.horaires || 'À définir d\'un commun accord'],
    ['Durée', d.repr.duree || '—'],
    ['Arrivée / répétition', [d.repr.arrivee, d.repr.repetition].filter(Boolean).join(' – ') || '—'],
    ['Sonorisation', CHARGE[d.repr.sono]],
    ['Lumière', CHARGE[d.repr.lumiere]],
    ['Prix de cession', `${euros(prix)} net (${s.mentionTVA.replace(/\.$/, '')})`],
    ['Échéance de paiement', c.echeance ? `${c.delai === '30jfdm' ? '30 jours fin de mois' : '30 jours'} après la représentation, soit le ${dateCourte(c.echeance)} au plus tard` : '—'],
    ['Mode de règlement', isPublic ? 'Virement, sur facture déposée sur Chorus Pro' : 'Virement bancaire'],
    ['Transport', VHR[d.vhr.transport]],
    ['Repas', VHR[d.vhr.repas]],
    ['Hébergement', VHR[d.vhr.hebergement]],
  ];
  if (d.planB?.type) recap.push(["En cas d'interdiction", resumeInterdiction(d)]);

  const intro = [
    { h: 'Il est exposé ce qui suit :' },
    { p: `A – CREANYX dispose du droit d'exploitation ${DS} « **${nomPresta(d)}** ». Elle s'est assuré le concours des artistes et des techniciens nécessaires à sa préparation et à sa représentation.` },
    { p: `B – L'ORGANISATEUR dispose du lieu de représentation en ordre de marche${d.repr.loges ? ', de loges attenantes' : ''}${d.repr.parking ? ' et d\'une ou plusieurs places de stationnement à proximité' : ''}, et a la capacité juridique d'y accueillir ${LS}.` },
    ...tiersOf(d).map((x, i) => ({ p: `${String.fromCharCode(67 + i)} – Intervient également au présent contrat : **${x.organisme || '[organisme]'}**${x.adresse ? `, ${x.adresse}` : ''}${x.siret ? `, SIRET ${x.siret}` : ''}, représenté(e) par ${x.nom || '[nom]'}${x.qualite ? `, en qualité de ${x.qualite}` : ''} (ci-après « la partie intervenante »)${x.role ? `, intervenant en tant que ${x.role}` : ''}. La partie intervenante déclare avoir pris connaissance de l'ensemble du présent contrat et en accepte les stipulations qui la concernent.` })),
    { h: 'Ceci exposé, il a été arrêté et convenu ce qui suit :' },
  ];

  const articles = [];
  const art = (title, blocks) => articles.push({ title, blocks: blocks.filter(Boolean) });

  art('Objet', [
    { p: `Le présent contrat a pour objet la cession, par CREANYX à L'ORGANISATEUR, du droit d'exploitation ${DS} « **${nomPresta(d)}** » pour ${d.repr.nbRepresentations > 1 ? `${d.repr.nbRepresentations} représentations` : 'une représentation'}, aux dates, lieu et conditions définis ci-après.` },
    d.presta.description.trim() ? { p: d.presta.description.trim() } : null,
    { p: `${LSc} sera réalisé${d.presta.nature === 'animation' ? 'e' : ''} et interprété${d.presta.nature === 'animation' ? 'e' : ''} ${interpretes}, et produit${d.presta.nature === 'animation' ? 'e' : ''} par CREANYX.` },
  ]);

  art('Date, lieu et horaires', [
    { p: `${LSc} aura lieu le ${listeDates(c)}, à l'adresse suivante : ${lieuComplet(d)}.` },
    { p: `${d.repr.duree ? `Durée approximative : ${d.repr.duree}. ` : ''}${d.repr.horaires ? `Horaires : ${d.repr.horaires}. ` : ''}Les horaires pourront être ajustés le jour même d'un commun accord entre CREANYX (ou les artistes présents) et L'ORGANISATEUR (ou son représentant sur place).` },
    d.repr.pleinAir ? { p: `La représentation est prévue en plein air. L'ORGANISATEUR prévoit une solution de repli couverte adaptée ou souscrit une assurance intempéries.` } : null,
  ]);

  art('Conditions techniques et accueil', [
    { p: `Sonorisation : ${CHARGE[d.repr.sono].toLowerCase()}. Lumière : ${CHARGE[d.repr.lumiere].toLowerCase()}.` },
    d.repr.ficheTechnique ? { p: `La fiche technique ${DS}, annexée au présent contrat, en fait partie intégrante. L'ORGANISATEUR s'engage à en respecter les conditions ou à signaler par écrit toute difficulté au moins 15 jours avant la représentation.` } : null,
    { p: `L'ORGANISATEUR met le lieu à disposition de l'équipe artistique ${d.repr.arrivee ? `à partir de : ${d.repr.arrivee}` : 'au moins 1 heure avant le début de la représentation'}${d.repr.loges ? ', ainsi qu\'un espace loge fermé, propre et chauffé, avec accès à des sanitaires et à de l\'eau' : ''}${d.repr.parking ? '. Il réserve une ou plusieurs places de stationnement à proximité pour le déchargement et le stationnement des véhicules de l\'équipe' : ''}.` },
    { p: `L'ORGANISATEUR désigne un interlocuteur présent sur le lieu pendant toute la durée de l'accueil.` },
  ]);

  art('Prix de cession', [
    { p: `En contrepartie de la cession du droit d'exploitation, L'ORGANISATEUR versera à CREANYX la somme forfaitaire de **${euros(prix)}** (${eurosEnLettres(prix)}). ${s.mentionTVA}` },
    { p: `Ce prix comprend les cachets et salaires des artistes et techniciens ainsi que les charges sociales afférentes, les frais de production${d.vhr.transport === 'inclus' ? ', les frais de déplacement' : ''}${d.vhr.repas === 'inclus' ? ', les frais de repas' : ''}${d.vhr.hebergement === 'inclus' ? ", les frais d'hébergement" : ''} et l'ensemble des frais liés ${DS}, sous réserve des dispositions de l'article « Défraiements ».` },
  ]);

  const paiement = [];
  if (isPublic) {
    paiement.push({ p: `Le règlement interviendra par virement administratif dans un délai global de paiement de 30 jours à compter de la date de la représentation (ou de la réception de la facture si elle est postérieure), soit au plus tard le **${dateCourte(c.echeance)}**. La facture sera déposée par CREANYX sur le portail **Chorus Pro**${o.chorusService ? ` (code service : ${o.chorusService})` : ''}${o.engagement ? `, en mentionnant le numéro d'engagement ${o.engagement}` : ''}.` });
  } else {
    paiement.push({ p: `La totalité du prix sera réglée par virement bancaire ${c.delai === '30jfdm' ? 'à 30 jours fin de mois' : 'dans un délai de 30 jours'} à compter de la date de la représentation, soit au plus tard le **${dateCourte(c.echeance)}**, sur présentation de la facture (les coordonnées bancaires y figurent).` });
  }
  paiement.push({ p: `Conformément aux usages de la profession, aucun acompte n'est demandé.` });
  art('Modalités de paiement', paiement);

  art('Retard de paiement', [isPublic
    ? { p: `Conformément aux articles L. 2192-10 et suivants et R. 2192-31 et suivants du Code de la commande publique, le dépassement du délai de paiement fait courir de plein droit, et sans autre formalité, des intérêts moratoires au taux d'intérêt appliqué par la Banque centrale européenne à ses opérations principales de refinancement les plus récentes, majoré de huit points, ainsi qu'une indemnité forfaitaire pour frais de recouvrement de 40 €.` }
    : { p: `Conformément à l'article L. 441-10 du Code de commerce, toute somme non réglée à l'échéance donnera lieu de plein droit, sans qu'un rappel soit nécessaire, à des pénalités de retard calculées au taux d'intérêt appliqué par la Banque centrale européenne à son opération de refinancement la plus récente, majoré de 10 points, ainsi qu'à une indemnité forfaitaire pour frais de recouvrement de 40 €. Une indemnisation complémentaire pourra être demandée, sur justificatifs, si les frais de recouvrement exposés sont supérieurs à ce montant.` },
  { p: `L'ORGANISATEUR, qui assume seul les bénéfices et les risques de l'exploitation, ne pourra en aucun cas invoquer une insuffisance de recettes pour se soustraire au paiement du prix.` },
  ]);

  const vhrLines = [
    ['Transport', d.vhr.transport], ['Repas', d.vhr.repas], ['Hébergement', d.vhr.hebergement],
  ].map(([k, v]) => `${k} : ${VHR[v].toLowerCase()}`);
  art('Défraiements (voyages, hébergement, repas)', [
    { ul: vhrLines },
    d.vhr.repas === 'organisateur' ? { p: `L'ORGANISATEUR fournit les repas de l'équipe le jour de la représentation (un repas complet par personne et par service). Dans ce cas, aucun frais de bouche supplémentaire ne pourra lui être demandé.` } : null,
    d.vhr.hebergement === 'organisateur' ? { p: `L'ORGANISATEUR prend en charge directement l'hébergement de l'équipe (chambres individuelles sauf accord contraire, petit-déjeuner compris).` } : null,
    d.vhr.transport === 'organisateur' ? { p: `L'ORGANISATEUR prend en charge les frais de transport de l'équipe, selon les modalités convenues entre les parties.` } : null,
    d.vhr.precisions.trim() ? { p: d.vhr.precisions.trim() } : null,
  ]);

  art('Obligations de CREANYX', [
    { p: `CREANYX fournit ${LS} tel${d.presta.nature === 'animation' ? 'le' : ''} que décrit${d.presta.nature === 'animation' ? 'e' : ''} au présent contrat et en assure la direction artistique et technique.` },
    { p: `En sa qualité d'employeur, CREANYX assure la rémunération du personnel artistique et technique attaché ${LS === 'le spectacle' ? 'au spectacle' : 'à l\'animation'}, ainsi que les charges sociales et fiscales correspondantes, et s'acquitte des déclarations et cotisations auprès des organismes sociaux du spectacle vivant${d.presta.intervenants.trim() ? `. Lorsque la prestation est interprétée par ${d.presta.intervenants.trim()}, CREANYX garantit que ces obligations sont respectées` : ''}.` },
    { p: `CREANYX assure, le cas échéant, la mise en place de l'espace scénique et du matériel dont elle a la charge selon le présent contrat. Elle s'engage à respecter les consignes de sécurité du lieu qui lui sont communiquées.` },
  ]);

  art("Obligations de L'ORGANISATEUR", [
    { p: `L'ORGANISATEUR s'engage à régler le prix dans les conditions prévues au présent contrat.` },
    { p: `En qualité de responsable du lieu et de l'accueil du public, il garantit la conformité du lieu aux règles de sécurité applicables (notamment celles des établissements recevant du public), assure le service général (accueil, contrôle, sécurité) et met en œuvre les mesures nécessaires à la sécurité des artistes et du public : moyens de secours, délimitation d'un espace de jeu dédié, respect des distances de sécurité convenues avec l'équipe artistique.` },
    { p: `Il effectue les déclarations relatives ${DS} auprès des sociétés de gestion des droits d'auteur (SACEM, SACD, etc.) et s'acquitte des droits correspondants, ainsi que de toute taxe liée à l'organisation de l'événement (billetterie, taxe sur les spectacles le cas échéant).` },
    { p: `Il mentionne « Production CREANYX » dans les supports de communication relatifs ${DS} et communique à CREANYX, à sa demande, les éléments utiles à l'organisation (plan d'accès, contacts, horaires).` },
  ]);

  art('Assurances et responsabilités', [
    { p: `CREANYX déclare être titulaire d'une assurance responsabilité civile professionnelle couvrant son activité et son personnel ; elle est responsable de son matériel et de celui des artistes qu'elle emploie. Une attestation sera fournie sur simple demande.` },
    { p: `L'ORGANISATEUR déclare être titulaire d'une assurance responsabilité civile organisateur couvrant le lieu de représentation, le public et les risques liés à l'accueil ${DS}. Une attestation sera fournie à CREANYX sur simple demande avant la représentation.` },
    { p: `Chaque partie garantit l'autre contre tout recours des personnels, fournisseurs et prestataires dont elle a la charge au titre du présent contrat.` },
  ]);

  art('Modification, annulation et report', [
    { p: `Toute modification du présent contrat (date, horaires, contenu, conditions) fait l'objet d'un avenant écrit accepté par les deux parties. Les demandes de modification doivent être formulées par écrit au plus tôt et, sauf accord de CREANYX, au plus tard ${a.j1} jours avant la représentation${c.limite1 ? `, soit le ${dateCourte(c.limite1)}` : ''}.` },
    { p: `En cas d'annulation par L'ORGANISATEUR, hors cas de force majeure, notifiée par écrit, L'ORGANISATEUR versera à CREANYX, à titre d'indemnité forfaitaire couvrant les frais engagés et le préjudice subi :` },
    {
      ul: [
        `aucune indemnité si l'annulation intervient plus de ${a.j1} jours avant la représentation${c.limite1 ? ` (avant le ${dateCourte(c.limite1)})` : ''} ;`,
        `${a.pct1} % du prix de cession, soit ${euros(prix * a.pct1 / 100)}, si l'annulation intervient entre ${a.j1} et ${a.j2} jours avant la représentation ;`,
        `${a.pct2} % du prix de cession, soit ${euros(prix * a.pct2 / 100)}, si l'annulation intervient moins de ${a.j2} jours avant la représentation${c.limite2 ? ` (à partir du ${dateCourte(c.limite2)})` : ''}.`,
      ],
    },
    { p: `Si, en lieu et place d'une annulation, les parties conviennent par avenant d'un report de la représentation dans un délai de 12 mois, aucune indemnité d'annulation n'est due ; le prix initial est maintenu, sauf frais supplémentaires justifiés.` },
    { p: `En cas d'empêchement de CREANYX, hors cas de force majeure, CREANYX en informe L'ORGANISATEUR sans délai et s'efforce de proposer une date de report${d.reportSeul ? '' : ' ou une prestation équivalente'}. À défaut d'accord, le contrat est résilié et aucune somme n'est due par L'ORGANISATEUR.` },
  ]);

  art('Force majeure', [
    { p: `Le présent contrat sera suspendu ou résilié de plein droit, sans indemnité de part ni d'autre, en cas de force majeure au sens de l'article 1218 du Code civil, c'est-à-dire d'un événement échappant au contrôle des parties, qui ne pouvait être raisonnablement prévu lors de la conclusion du contrat et dont les effets ne peuvent être évités par des mesures appropriées (notamment : catastrophe naturelle, incendie, inondation, deuil national, mesure sanitaire ou décision administrative d'interdiction).` },
    { p: `Sont expressément assimilés à un cas de force majeure : la maladie ou l'accident, dûment justifié, d'un artiste indispensable à la représentation, ainsi que l'annulation par les autorités ou le refus d'autorisation de la manifestation.` },
    { p: `Pour une représentation en plein air, des intempéries rendant la représentation impossible ou dangereuse constituent un cas de force majeure, sauf si L'ORGANISATEUR dispose d'une solution de repli couverte permettant le maintien de la représentation. La décision d'annulation est prise d'un commun accord sur place.` },
    { p: `La partie qui invoque la force majeure en informe l'autre par écrit dans les meilleurs délais. Les parties s'efforcent alors de convenir d'une date de report.` },
  ]);

  const interdiction = clauseInterdiction(d);
  if (interdiction.length) art('Interdiction par les autorités', interdiction.map((p) => ({ p })));

  art('Propriété intellectuelle, captation et image', [
    { p: `CREANYX conserve l'ensemble des droits de propriété intellectuelle sur ${LS}. Le présent contrat ne cède aucun droit d'enregistrement, de reproduction ou de diffusion.` },
    d.captation === 'communication'
      ? { p: `L'ORGANISATEUR est autorisé à réaliser des photographies et de courtes vidéos (moins de 3 minutes) ${DS}, à des fins exclusives de communication non commerciale sur ses propres supports, en mentionnant « © CREANYX ». Toute autre captation, enregistrement ou diffusion, même partielle, doit faire l'objet d'un accord écrit préalable de CREANYX et, le cas échéant, des artistes concernés.` }
      : { p: `Toute captation, tout enregistrement ou toute diffusion, même partiels, ${DS} sont interdits sans l'accord écrit préalable de CREANYX et des artistes concernés. Si un tel accord est donné, l'enregistrement est soumis à CREANYX pour validation avant diffusion.` },
  ]);

  if (d.clausesParticulieres.trim()) {
    art('Clauses particulières', d.clausesParticulieres.trim().split(/\n\s*\n/).map((p) => ({ p: p.trim() })));
  }

  art('Données personnelles', [
    { p: `Les données personnelles échangées dans le cadre du présent contrat sont utilisées uniquement pour son exécution et conservées pendant la durée légale de conservation des documents comptables et contractuels. Chaque partie peut exercer ses droits d'accès, de rectification et d'effacement auprès de l'autre partie, conformément au règlement (UE) 2016/679 (RGPD).` },
  ]);

  art('Signature électronique et intégralité', [
    { p: `Les parties conviennent de conclure le présent contrat par voie électronique. Conformément aux articles 1366 et 1367 du Code civil, l'écrit et la signature électroniques ont la même valeur probante que l'écrit et la signature sur support papier. Le dossier de preuve (horodatage, adresse IP, empreinte numérique SHA-256 du document) est conservé par CREANYX et annexé au contrat signé.` },
    { p: `Le présent contrat, ses éventuelles annexes et avenants expriment l'intégralité de l'accord des parties et remplacent tout échange antérieur relatif à son objet.` },
  ]);

  let juridiction;
  if (o.type === 'entreprise') juridiction = `À défaut d'accord amiable dans un délai de 30 jours suivant la notification écrite du différend, celui-ci sera porté devant le tribunal de commerce de ${s.tribunalCommerce}, seul compétent.`;
  else if (o.type === 'public') juridiction = `À défaut d'accord amiable dans un délai de 30 jours suivant la notification écrite du différend, celui-ci sera porté devant le tribunal administratif territorialement compétent.`;
  else juridiction = `À défaut d'accord amiable dans un délai de 30 jours suivant la notification écrite du différend, celui-ci sera porté devant la juridiction territorialement compétente selon les règles de droit commun.`;
  art('Droit applicable et litiges', [
    { p: `Le présent contrat est soumis au droit français. En cas de différend portant sur son interprétation ou son exécution, les parties s'engagent à rechercher une solution amiable. ${juridiction}` },
  ]);

  articles.forEach((x, i) => { x.title = `Article ${i + 1} – ${x.title}`; });

  return {
    test: Boolean(d.test),
    title: "Contrat de cession du droit d'exploitation d'un spectacle",
    ref: meta.ref || '',
    version: meta.version || 1,
    redaction: c.redaction ? dateLongue(c.redaction, { jour: false }) : '',
    lieuSignature: d.lieuSignature || s.lieuSignature,
    seller, buyer, recap, intro, articles,
    sellerSign: { company: `${s.forme} ${s.raisonSociale}`, name: s.president, qualite: s.qualite },
    buyerSign: { company: o.nom || "L'ORGANISATEUR", name: o.representant || '', qualite: o.qualite || '' },
    signers: signersOf(d),
    footer: pageFooter(s),
  };
}

/** Découpe « texte **gras** texte » en segments. */
export function richSegments(text) {
  const out = [];
  String(text).split(/(\*\*[^*]+\*\*)/g).forEach((part) => {
    if (!part) return;
    if (part.startsWith('**') && part.endsWith('**')) out.push({ text: part.slice(2, -2), bold: true });
    else out.push({ text: part });
  });
  return out;
}

// ---------------------------------------------------------------- avenants

const fmtBool = (v) => (v ? 'oui' : 'non');
const fmtDates = (arr) => (arr || []).filter(Boolean).map((x) => dateCourte(parseISO(x))).join(', ') || '—';
const fmtTxt = (v) => (String(v ?? '').trim() || '—');
const DELAIS = { '30j': '30 jours après la représentation', '30jfdm': '30 jours fin de mois' };
const CAPTATION = { communication: 'photos et courtes vidéos autorisées pour la communication', interdite: 'captation interdite sans accord écrit' };

/** Champs suivis pour rédiger automatiquement les modifications d'un avenant. */
const DIFF_FIELDS = [
  ['org.nom', "Dénomination de L'ORGANISATEUR"], ['org.type', "Type d'organisateur", (v) => ORG_TYPES[v] || v],
  ['org.adresse', "Adresse de L'ORGANISATEUR"], ['org.cp', 'Code postal'], ['org.ville', 'Ville'],
  ['org.representant', "Représentant de L'ORGANISATEUR"], ['org.qualite', 'Qualité du représentant'],
  ['org.email', 'E-mail'], ['org.telephone', 'Téléphone'], ['org.siret', 'SIRET'], ['org.licence', 'Licence de spectacles'],
  ['org.chorusService', 'Code service Chorus Pro'], ['org.engagement', "N° d'engagement"],
  ['presta.titre', 'Titre du spectacle / de la prestation'], ['presta.nature', 'Nature', (v) => (v === 'animation' ? 'animation' : 'spectacle')],
  ['presta.genre', 'Genre'], ['presta.intervenants', 'Interprètes'], ['presta.description', 'Description de la prestation', fmtTxt, true],
  ['repr.lieuNom', 'Lieu de représentation'], ['repr.lieuAdresse', 'Adresse du lieu'], ['repr.dates', 'Date(s) de représentation', fmtDates],
  ['repr.nbRepresentations', 'Nombre de représentations'], ['repr.horaires', 'Horaires'], ['repr.duree', 'Durée'],
  ['repr.arrivee', 'Arrivée / mise à disposition du lieu'], ['repr.repetition', 'Répétition'],
  ['repr.pleinAir', 'Représentation en plein air', fmtBool], ['repr.sono', 'Sonorisation', (v) => CHARGE[v] || v],
  ['repr.lumiere', 'Lumière', (v) => CHARGE[v] || v], ['repr.ficheTechnique', 'Fiche technique annexée', fmtBool],
  ['repr.loges', 'Loge fournie', fmtBool], ['repr.parking', 'Stationnement à proximité', fmtBool],
  ['prix.montant', 'Prix de cession', (v) => `${euros(Number(v) || 0)} (${eurosEnLettres(Number(v) || 0)})`],
  ['prix.delai', 'Délai de paiement', (v) => DELAIS[v] || v],
  ['vhr.transport', 'Transport', (v) => VHR[v] || v], ['vhr.repas', 'Repas', (v) => VHR[v] || v], ['vhr.hebergement', 'Hébergement', (v) => VHR[v] || v],
  ['vhr.precisions', 'Précisions sur les défraiements', fmtTxt, true],
  ['annulation.j1', "Délai d'annulation sans frais (jours)"], ['annulation.pct1', "Indemnité d'annulation (1er palier, %)"],
  ['annulation.j2', "Délai du 2e palier d'annulation (jours)"], ['annulation.pct2', "Indemnité d'annulation (2e palier, %)"],
  ['captation', 'Captation', (v) => CAPTATION[v] || v], ['clausesParticulieres', 'Clauses particulières', fmtTxt, true],
];

function get(o, path) { return path.split('.').reduce((a, k) => (a == null ? a : a[k]), o); }
const norm = (v) => (Array.isArray(v) ? JSON.stringify(v.filter(Boolean)) : String(v ?? '').trim());

/** Différences entre l'état signé (base) et l'état actuel, en phrases. */
export function diffContract(base, cur) {
  const out = [];
  DIFF_FIELDS.forEach(([path, label, fmt = fmtTxt, long = false]) => {
    const a = get(base, path), b = get(cur, path);
    if (norm(a) === norm(b)) return;
    if (long) out.push({ label, text: `${label} : ${String(b ?? '').trim() ? `remplacé(e)s par le texte suivant : « ${String(b).trim()} »` : 'supprimé(e)s'}` });
    else out.push({ label, text: `${label} : « ${fmt(b)} » au lieu de « ${fmt(a)} »` });
  });
  const label = 'Interdiction par les autorités', avant = clauseInterdiction(base).join(' '), apres = clauseInterdiction(cur).join(' ');
  if (avant !== apres) out.push({ label, text: `${label} : ${apres ? `article ${avant ? 'remplacé par le' : 'ajouté, avec le'} texte suivant : « ${apres} »` : 'article supprimé'}` });
  return out;
}

/**
 * Avenant n°N : modifications du contrat signé.
 * @param snap { number, ref, contractSignedAt (ISO), baseData, data, settings, version }
 */
export function buildAvenant(snap, s) {
  const d = snap.data, base = snap.baseData;
  const contract = buildContract(d, s, { ref: snap.ref, version: snap.version });
  const changes = diffContract(base, d);
  const c = computeDates(d), cb = computeDates(base);
  const signedOn = snap.contractSignedAt ? dateLongue(new Date(snap.contractSignedAt), { jour: false }) : '[date de signature]';
  const articles = [];
  const art = (title, blocks) => articles.push({ title, blocks: blocks.filter(Boolean) });
  const note = String(snap.note || '').trim();

  art('Objet', [
    { p: `Le présent avenant a pour objet de modifier le contrat de cession du droit d'exploitation ${duSpectacle(d)} « **${nomPresta(d)}** », réf. ${snap.ref}, conclu entre les parties et signé le ${signedOn}${snap.number > 1 ? `, tel que modifié par ${snap.number === 2 ? "l'avenant n°1" : `les avenants n°1 à ${snap.number - 1}`}` : ''} (ci-après « le Contrat »).` },
    ...(note ? note.split(/\n\s*\n/).map((p) => ({ p: p.trim() })) : []),
  ]);
  const consequences = [];
  if (c.echeance && (!cb.echeance || c.echeance.getTime() !== cb.echeance.getTime())) consequences.push(`l'échéance de paiement est fixée au **${dateCourte(c.echeance)}**`);
  if (c.first && (!cb.first || c.first.getTime() !== cb.first.getTime())) consequences.push(`les dates limites d'annulation sont recalculées : sans indemnité jusqu'au ${dateCourte(c.limite1)}, ${d.annulation.pct2} % du prix à partir du ${dateCourte(c.limite2)}`);
  art('Modifications', [
    changes.length ? { p: 'Les stipulations du Contrat sont modifiées comme suit :' } : { p: note ? "Les modifications sont décrites à l'article 1 du présent avenant." : 'Aucune modification de fond (avenant de régularisation).' },
    changes.length ? { ul: changes.map((x) => x.text) } : null,
    consequences.length ? { p: `En conséquence, ${consequences.join(' ; ')}.` } : null,
  ]);
  art('Autres stipulations', [
    { p: "Toutes les autres clauses du Contrat demeurent inchangées et continuent de produire leurs pleins effets. En cas de contradiction entre le Contrat et le présent avenant, les stipulations du présent avenant prévalent." },
    { p: "Le présent avenant fait partie intégrante du Contrat. Il prend effet à la date de sa signature par l'ensemble des parties." },
  ]);
  art('Signature électronique', [
    { p: "Les parties conviennent de conclure le présent avenant par voie électronique. Conformément aux articles 1366 et 1367 du Code civil, l'écrit et la signature électroniques ont la même valeur probante que l'écrit et la signature sur support papier. Le dossier de preuve (horodatage, adresse IP, empreinte numérique SHA-256 du document) est conservé par CREANYX et annexé à l'avenant signé." },
  ]);
  articles.forEach((x, i) => { x.title = `Article ${i + 1} – ${x.title}`; });

  return {
    ...contract,
    kind: 'avenant',
    number: snap.number,
    title: `Avenant n°${snap.number} au contrat de cession du droit d'exploitation d'un spectacle`,
    displayRef: `${snap.ref}-A${snap.number}`,
    recap: [
      ['Contrat modifié', `Réf. ${snap.ref}, signé le ${signedOn}`],
      ['Spectacle / prestation', nomPresta(d)],
      [c.dates.length > 1 ? 'Dates' : 'Date', capitalize(listeDates(c))],
      ['Lieu', lieuComplet(d)],
      ['Prix de cession', `${euros(Number(d.prix.montant) || 0)} net`],
      ['Nombre de modifications', String(changes.length)],
    ],
    intro: [
      ...contract.intro.filter((b) => b.p && /Intervient également/.test(b.p)).map((b) => ({ p: b.p.replace(/^[A-Z] – /, '').replace('au présent contrat', 'au présent avenant') })),
    ],
    afterRecap: [{ h: 'Il a été convenu ce qui suit :' }],
    articles,
    changes,
  };
}

/** Document (contrat ou avenant) à partir du contenu figé envoyé à la signature. */
export function buildFromSnapshot(snap) {
  const s = { ...DEFAULT_SETTINGS, ...snap.settings };
  if (snap.kind === 'avenant') return buildAvenant(snap, s);
  return buildContract(snap.data, s, { ref: snap.ref, version: snap.version });
}
