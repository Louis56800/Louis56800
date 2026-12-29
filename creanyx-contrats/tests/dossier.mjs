// Dossier d'une date : coût, contrôle avant spectacle, facture, sans navigateur : node tests/dossier.mjs
import assert from 'node:assert/strict';
import { coutDate, coutDepart, minimum, aRegler, facture, etatFacture } from '../app/assets/js/dossier.js';

// Tout est inventé.
process.env.TZ = 'Europe/Paris';
const NOW = new Date('2027-07-01T08:00:00Z');
const T = { artiste: { cout: 1.6 }, technicien: { cout: 1.5 }, km: 0.5, repas: 20, nuit: 80, repasParJour: 2, seuilNuitKm: 250 };
const personne = (x = {}) => ({ emploi: 'x', type: 'artiste', min: 130, nb: 2, cachets: 1, brut: 150, ...x });
const cout = (x = {}) => ({ qui: 'creanyx', achat: '', personnes: [personne()], km: 100, vehicules: 1, peages: 12.5, repas: 4, nuits: '', autres: '', ...x });
const data = (x = {}) => ({
  org: { type: 'public', nom: 'Mairie de Testville', adresse: '1 rue du Test', cp: '77000', ville: 'Testville', siret: '000 000 000 00000', email: 'm@testville.test', chorusService: '', engagement: 'ENG-1' },
  presta: { titre: 'Les Lanternes du Test', nature: 'spectacle', nbArtistes: 2 }, repr: { dates: ['2027-07-14'], nbRepresentations: 1, lieuNom: 'Place du Test', lieuAdresse: '' },
  prix: { montant: 1500, delai: '30j' }, vhr: { repas: 'inclus', hebergement: 'na' }, annulation: {}, ...x });
const contrat = (interne = {}, x = {}) => ({ id: 'c1', ref: 'CRX-2027-001', status: 'signe', data: data(), interne, ...x });
const ids = (c, now = NOW) => aRegler(c, now).map((x) => x.id);

const tests = {
  'CREANYX employeur : cachets chargés, route aller-retour, péages, repas'() {
    const r = coutDate(cout(), 1500, T);
    assert.deepEqual(r.postes, { achat: 0, salaires: 480, route: 112.5, repas: 80, nuits: 0, autres: 0 });
    assert.deepEqual([r.total, r.part, r.pct, r.manque], [672.5, 827.5, 827.5 / 15, []]);
  },
  'la compagnie facture : aucun cachet compté, même saisi avant'() { assert.equal(coutDate(cout({ qui: 'compagnie', achat: 900 }), 1000, T).total, 1092.5); },
  'un tarif absent ou un cachet vide est signalé, jamais compté zéro en silence'() {
    assert.equal(coutDate(cout({ personnes: [personne({ brut: '' })] }), 1500, { ...T, km: '' }).manque.length, 2);
    assert.equal(coutDate(cout({ qui: 'compagnie' }), 1500, T).manque.length, 1);
    assert.equal(coutDate(cout(), 0, T).pct, null);
  },
  'technicien : son propre taux'() { assert.equal(coutDate(cout({ personnes: [personne({ type: 'technicien', nb: 1, brut: 120 })] }), 0, T).postes.salaires, 180); },
  'première feuille : équipe du catalogue, repas et nuits seulement s\'ils sont inclus'() {
    const o = { extra: { personnes: 3, vehicules: 2 } }, d = data({ vhr: { repas: 'inclus', hebergement: 'inclus' } });
    const c = coutDepart(d, o, 300, T);
    assert.deepEqual([c.repas, c.nuits, c.km, c.vehicules, c.personnes[0].nb], [6, 3, 300, 2, 2]);
    assert.deepEqual([coutDepart(data({ vhr: { repas: 'organisateur' } }), o, 100, T).repas, coutDepart(d, null, null, T).nuits], ['', 0]);
  },
  'salaire minimum'() {
    assert.deepEqual([minimum(cout()), minimum(cout({ personnes: [personne({ brut: 129.99 })] })), minimum(cout({ personnes: [personne(), personne({ min: '' })] })), minimum(undefined)], ['ok', 'bas', '?', '?']);
  },
  "contrôle : la déclaration d'embauche n'est demandée que dans les 8 jours"() {
    assert.deepEqual(ids(contrat({ cout: cout() })), ['objet']);
    assert.deepEqual(ids(contrat({ cout: cout() }), new Date('2027-07-06T08:00:00Z')), ['objet', 'dpae']);
    assert.deepEqual(ids(contrat({ cout: cout(), controle: { objet: '12', dpae: true } }), new Date('2027-07-06T08:00:00Z')), []);
    assert.deepEqual(ids(contrat({ cout: cout({ qui: 'compagnie' }) }, { status: 'envoye' })), ['signe', 'licence']);
  },
  'facture : une ligne tirée du contrat, ce qui manque pour la collectivité'() {
    const f = facture(contrat());
    assert.equal(f.lignes.length, 1);
    assert.equal(f.lignes[0].t.replace(/\u00a0/g, ' '), 'Cession du spectacle « Les Lanternes du Test », 14 juillet 2027, Place du Test. Contrat CRX-2027-001.');
    assert.deepEqual([f.lignes[0].pu, f.total, f.manque], [1500, 1500, ['le code service (même question)']]);
  },
  'facture : les lignes du devis, sauf si le prix du contrat a changé'() {
    const lignes = [{ titre: 'Spectacle', detail: '', qte: 1, pu: 1400 }, { titre: 'Route', detail: '', qte: 2, pu: 50 }];
    assert.deepEqual(facture(contrat({ lignes })).lignes.map((l) => [l.qte, l.pu]), [[1, 1400], [2, 50]]);
    assert.equal(facture(contrat({ lignes }), data({ prix: { montant: 1600, delai: '30j' } })).lignes[0].pu, 1600);
  },
  'paiement : à faire, attendue, en retard, payée'() {
    const e = (f, j) => etatFacture(contrat({ facture: f }), new Date(`${j}T08:00:00Z`))[0];
    assert.deepEqual([e({}, '2027-07-14'), e({}, '2027-07-15'), e({ envoyee: '2027-07-15' }, '2027-08-13'), e({ envoyee: '2027-07-15' }, '2027-08-14'), e({ payee: '2027-08-20' }, '2027-09-01')], ['plustard', 'afaire', 'attendue', 'retard', 'payee']);
  },
};
let ko = 0;
for (const [nom, t] of Object.entries(tests)) { try { t(); console.log(`✓ ${nom}`); } catch (e) { ko += 1; console.log(`✗ ${nom}\n${e.message}`); } }
process.exit(ko ? 1 : 0);
