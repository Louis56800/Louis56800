// Texte du contrat et contrôles avant envoi, sans navigateur : node tests/contrat.mjs
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS, newContractData, buildContract, validate, diffContract } from '../app/assets/js/contract.js';
import { dateFr } from '../app/assets/js/util.js';

const ARTICLE = 'Interdiction par les autorités';
/** Contrat complet d'une mairie, avec la solution prévue `planB` en cas d'interdiction. */
const contrat = (planB, plus = {}) => {
  const d = newContractData();
  Object.assign(d.org, { type: 'public', nom: 'Mairie Test', adresse: '1 place de la Mairie', ville: 'Ville-Test', representant: 'A. Exemple', email: 'a@example.org' });
  Object.assign(d.presta, { titre: 'Fête du 14 juillet', description: 'Déambulation puis feu d\'artifice.' });
  Object.assign(d.repr, { lieuNom: 'Stade', dates: ['2027-07-14'], horaires: '21h' });
  d.redactionDate = '2027-01-10';
  d.prix.montant = 6000;
  Object.assign(d.planB ||= {}, planB);
  return Object.assign(d, plus);
};
const build = (d) => buildContract(d, DEFAULT_SETTINGS, { ref: 'CRX-TEST' });
const plat = (s) => s.replace(/\s/g, ' ');
const clause = (d) => {
  const a = build(d).articles, i = a.findIndex((x) => x.title.endsWith(ARTICLE));
  return i < 0 ? null : { avant: a[i - 1].title, texte: plat(a[i].blocks.map((x) => x.p).join('\n')) };
};
const erreurs = (planB, plus) => validate(contrat(planB, plus)).errors.filter((x) => x.includes('interdiction'));

const REPORT = { type: 'report', date: '2027-12-18' };
const FORFAIT = { type: 'forfait', pct: 50 };
const SPECTACLE = { type: 'spectacle', spectacle: 'Les Pirates', prix: 1800 }; // n'est plus proposé, encore lu
const FEU = { partie: 'le feu d\'artifice', part: 4000 };

const tests = {
  'le premier du mois s\'écrit « 1er », les autres jours ne changent pas'() {
    const f = (iso, o = {}) => dateFr(new Date(`${iso}T12:00`), { day: 'numeric', month: 'long', ...o });
    assert.equal(f('2027-03-01'), '1er mars');
    assert.equal(f('2027-03-01', { weekday: 'long', year: 'numeric' }), 'lundi 1er mars 2027');
    assert.equal(f('2027-01-01', { month: 'short', year: 'numeric' }), '1er janv. 2027');
    for (const [iso, t] of [['2027-03-11', '11 mars'], ['2027-03-21', '21 mars'], ['2027-03-31', '31 mars'], ['2027-07-14', '14 juillet']]) assert.equal(f(iso), t);
  },
  'sans solution prévue, le contrat ne change pas, même pour un ancien contrat enregistré'() {
    const ancien = contrat({}); delete ancien.planB;
    assert.equal(clause(ancien), null);
    assert.deepEqual(build(contrat({})), build(ancien));
    assert.deepEqual(diffContract(ancien, contrat({})), []);
  },
  'report : date, prix inchangé, délais recalculés, clause de réexamen pour une mairie'() {
    const { avant, texte } = clause(contrat(REPORT));
    assert.match(avant, /Force majeure$/);
    assert.match(texte, /interdit le spectacle à la date prévue/);
    assert.match(texte, /reportée au samedi 18 décembre 2027, au même lieu, aux mêmes conditions et au même prix/);
    assert.match(texte, /délais d'annulation et de paiement courent à partir de cette nouvelle date\./);
    assert.match(texte, /article R\. 2194-1 du Code de la commande publique/);
    assert.ok(build(contrat(REPORT)).recap.some(([k, v]) => k === 'En cas d\'interdiction' && v === 'Report au 18/12/2027'));
  },
  'client privé : pas de renvoi au Code de la commande publique'() {
    const d = contrat(REPORT); d.org.type = 'entreprise';
    assert.doesNotMatch(clause(d).texte, /commande publique/);
  },
  'forfait : une part du prix reste due, sans parler de réexamen ni d\'absence d\'indemnité'() {
    const { texte } = clause(contrat(FORFAIT));
    assert.match(texte, /Par dérogation à l'article « Force majeure », la prestation interdite est annulée et L'ORGANISATEUR verse à CREANYX 50 % du prix de cession, soit 3 000,00 €/);
    assert.match(texte, /frais déjà engagés \(.*\)\. Aucune autre indemnité n'est due/);
    assert.doesNotMatch(texte, /sans indemnité|2194-1|elle aussi interdite|Le reste/);
    assert.ok(build(contrat(FORFAIT)).recap.some(([k, v]) => k === 'En cas d\'interdiction' && plat(v) === 'Annulation, 50 % du prix dus, soit 3 000,00 €'));
  },
  'part à payer pré-remplie à 50 %, et le client ne doit toujours rien tant que rien n\'est choisi'() {
    assert.match(clause(contrat({ type: 'forfait' })).texte, /verse à CREANYX 50 % du prix de cession/);
    assert.equal(clause(contrat({})), null);
  },
  'ancien contrat avec un spectacle de remplacement : son texte ne change pas'() {
    const { texte } = clause(contrat(SPECTACLE));
    assert.match(texte, /remplacée, à la même date et au même lieu, par « Les Pirates », au prix forfaitaire de 1 800,00 €/);
    assert.match(texte, /se substitue au prix de cession/);
    assert.match(texte, /sans indemnité de part ni d'autre/);
  },
  'empêchement de CREANYX : report seul pour un nouveau contrat, texte inchangé pour un ancien'() {
    const texte = (d) => plat(JSON.stringify(build(d)));
    const neuf = contrat({}), ancien = contrat({}); delete ancien.reportSeul;
    assert.match(texte(neuf), /proposer une date de report\. À défaut/);
    assert.match(texte(ancien), /proposer une date de report ou une prestation équivalente\. À défaut/);
  },
  'seul le feu est visé : le reste joue, seule sa part du prix change'() {
    const t = clause(contrat({ ...REPORT, ...FEU })).texte, u = clause(contrat({ ...SPECTACLE, ...FEU })).texte;
    assert.match(t, /interdit le feu d'artifice à la date prévue/);
    assert.match(t, /cette nouvelle date pour la part du prix correspondante, soit 4 000,00 €/);
    assert.match(u, /se substitue à la part du prix correspondante, soit 4 000,00 €/);
    const v = clause(contrat({ ...FORFAIT, ...FEU })).texte;
    assert.match(v, /50 % de la part du prix correspondante, soit 2 000,00 €/);
    for (const x of [t, u, v]) assert.match(x, /Le reste du spectacle a lieu à la date prévue/);
  },
  'contrôles avant envoi : solution incomplète refusée'() {
    for (const ok of [{}, REPORT, FORFAIT, SPECTACLE, { ...REPORT, ...FEU }, { ...FORFAIT, ...FEU }]) assert.deepEqual(erreurs(ok), []);
    for (const ko of [
      { type: 'report' }, { type: 'report', date: '2027-07-14' }, { type: 'spectacle', spectacle: 'Les Pirates' }, { type: 'spectacle', prix: 1800 },
      { ...FORFAIT, pct: '' }, { ...FORFAIT, pct: 0 }, { ...FORFAIT, pct: 101 },
      { ...REPORT, partie: 'le feu' }, { ...REPORT, part: 4000 }, { ...REPORT, partie: 'le feu', part: 6001 },
    ]) assert.equal(erreurs(ko).length, 1, JSON.stringify(ko));
    const deux = contrat(REPORT); deux.repr.dates = ['2027-07-13', '2027-07-14'];
    assert.equal(validate(deux).errors.filter((x) => x.includes('une seule date')).length, 1);
  },
  'feu sans solution prévue : simple avertissement'() {
    const avis = (d) => validate(d).warnings.filter((x) => x.includes('interdiction')).length;
    const sansFeu = contrat({}); sansFeu.presta.description = 'Déambulation.';
    assert.deepEqual([avis(contrat({})), avis(contrat(REPORT)), avis(sansFeu)], [1, 0, 0]);
  },
  'avenant : le texte complet de la clause est repris, ajouté ou supprimé'() {
    const [ajout, ...autres] = diffContract(contrat({}), contrat(REPORT));
    assert.equal(autres.length, 0);
    assert.match(plat(ajout.text), /reportée au samedi 18 décembre 2027/);
    assert.match(plat(ajout.text), /R\. 2194-1/);
    assert.match(diffContract(contrat(REPORT), contrat({}))[0].text, /supprimé/);
  },
};

let ko = 0;
for (const [nom, f] of Object.entries(tests)) {
  try { f(); console.log(`✓ ${nom}`); } catch (e) { ko++; console.log(`✗ ${nom}\n  ${e.message.split('\n').slice(0, 6).join('\n  ')}`); }
}
process.exit(ko ? 1 : 0);
