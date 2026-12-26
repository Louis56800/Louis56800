// Contenu du devis (aperçu, page du client, PDF), sans navigateur : node tests/devis.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { contenuDevis, devisHTML, devisPDF, montantLigne, totalDevis } from '../app/assets/js/devis.js';

/** Devis tel que le serveur le montre au client. Tout est inventé. */
const devis = (plus = {}, data = {}) => ({
  number: 'D-2027-001', version: 1, status: 'envoye', sent_at: '2027-01-04T23:30:00Z', closed_at: null, signer: null, company: { email: 'contact@creanyx.test' }, ...plus,
  data: {
    org: { type: 'public', nom: 'Mairie de Testville', adresse: '1 place de la Mairie', cp: '91000', ville: 'Testville', representant: 'Camille Durand', qualite: 'Adjointe', email: 'mairie@testville.test' },
    presta: { titre: 'Les Lanternes du Test', description: 'Six personnages <b>lumineux</b>.' }, repr: { dates: ['2027-07-14'], lieuNom: 'Place du marché', nbRepresentations: 2, horaires: '21 h', duree: '', sono: 'creanyx', lumiere: 'na' },
    vhr: { transport: 'inclus', repas: 'organisateur', hebergement: 'na', precisions: '' }, lignes: [{ titre: 'Les Lanternes du Test', detail: '2 passages', qte: 1, pu: 1500 }, { titre: 'Remise', detail: '', qte: 2, pu: -50.25 }],
    paiement: 'Aucun acompte.', note: '', valable: '2027-02-03', ...data,
  },
});
const plat = (s) => s.replace(/[\u00a0\u202f]/g, ' ');
const textes = (n) => (n == null ? [] : typeof n !== 'object' ? [String(n)] : Array.isArray(n) ? n.flatMap(textes) : [n.text, n.stack, n.columns, n.table?.body].flatMap(textes));

const tests = {
  'montants : au centime près, comme le serveur'() {
    const cas = [[1, 1250.5], [2, -50.25], [1.5, 33.33], [1.5, -33.33], [0.33, 0.5], [3, 0.1], [7.15, 1.1], ['', 10], [2, '']];
    const php = execFileSync('php', ['-r', 'require "app/lib/devis.php"; echo json_encode(array_map(fn($c) => devis_montant(["qte" => (float)$c[0], "pu" => (float)$c[1]]), json_decode($argv[1], true)));', JSON.stringify(cas)]).toString();
    assert.deepEqual(cas.map(([qte, pu]) => montantLigne({ qte, pu }) + 0), JSON.parse(php).map((x) => x + 0));
    assert.equal(totalDevis([{ qte: 3, pu: 0.1 }, { qte: 1, pu: 0.2 }]), 0.5);
    assert.equal(totalDevis([]), 0);
  },
  'contenu : date de Paris, conditions en mots simples, « sans objet » passé sous silence'() {
    const c = contenuDevis(devis());
    assert.equal(c.etabli, 'Établi le 5 janvier 2027', '23 h 30 en temps universel : déjà le 5 à Paris');
    assert.equal(c.valable, "Valable jusqu'au 3 février 2027");
    assert.equal(c.quand, 'Mercredi 14 juillet 2027');
    assert.deepEqual(c.conditions, [['Transport', 'Compris dans le prix'], ['Repas', 'À votre charge'], ['Sonorisation', 'Compris dans le prix']]);
    assert.deepEqual(c.details, [['Horaires', '21 h'], ['Représentations', '2']]);
    assert.equal(c.total, 1399.5);
  },
  'page : texte du client échappé, montants, remise, version'() {
    const h = plat(devisHTML(devis({ version: 3 }), 'logo.png'));
    assert.match(h, /Devis n° D-2027-001, version 3/); assert.match(h, /1 399,50 €/); assert.match(h, /2 × -50,25 €/); assert.match(h, /-100,50 €/);
    assert.match(h, /Six personnages &lt;b&gt;lumineux&lt;\/b&gt;/); assert.doesNotMatch(h, /<b>lumineux/);
  },
  'page : aucun texte du devis ne devient du code'() {
    const P = '"><img src=x>', piege = (v) => (typeof v === 'string' ? (/^\d{4}-/.test(v) ? v : P) : Array.isArray(v) ? v.map(piege) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, piege(x)])) : v);
    for (const status of ['envoye', 'accepte']) { const h = devisHTML({ ...piege(devis({ closed_at: '2027-01-06T09:00:00Z', signer: { name: 'A', quality: 'B' } })), status }, P); assert.doesNotMatch(h, /<img src=x/); assert.ok(h.split('&lt;img src=x').length > 15); }
  },
  'PDF : à signer sur papier, puis preuve de l\'accord une fois accepté'() {
    const avant = plat(textes(devisPDF(devis(), 'logo.png').content).join('\n'));
    for (const t of ['DEVIS N° D-2027-001', 'Mairie de Testville', 'SIRET : 901 897 371 00018', 'Bon pour accord', '1 399,50 €', 'TVA non applicable', 'PLATESV-D-2024-001109', 'à contact@creanyx.test']) assert.ok(avant.includes(t), t);
    const apres = plat(textes(devisPDF(devis({ status: 'accepte', closed_at: '2027-01-06T09:00:00Z', signer: { name: 'Camille Durand', quality: 'Adjointe' } }), 'logo.png').content).join('\n'));
    assert.match(apres, /Accepté en ligne le 6 janvier 2027 par Camille Durand, Adjointe/); assert.doesNotMatch(apres, /Bon pour accord/);
    assert.match(plat(textes(devisPDF(devis({ status: 'accepte', closed_at: '2027-01-06T09:00:00Z', signer: { name: null, quality: null } }), 'l').content).join('\n')), /Accord reçu le 6 janvier 2027/);
  },
  'PDF : chaque numéro de licence tient sur sa ligne, le pied sur une seule'() {
    const d = devisPDF(devis(), 'l'), lignes = d.content[0].columns[0].stack.map((x) => x.text);
    assert.ok(lignes.includes('cat. 2 n° PLATESV-D-2024-001109') && lignes.includes('cat. 3 n° PLATESV-D-2024-001110'), lignes.join(' | '));
    assert.equal(plat(d.footer(1, 1).columns[0].text), 'SASU CREANYX – Le Clos Havard, 56800 Ploërmel – SIRET 901 897 371 00018');
  },
  'brouillon presque vide : rien ne casse'() {
    const v = devis({ sent_at: null, status: 'brouillon' }, { org: {}, presta: {}, repr: { dates: [''] }, vhr: {}, lignes: [], paiement: '', valable: '' });
    assert.match(devisHTML(v, 'l'), /Prestation à préciser/); assert.ok(devisPDF(v, 'l').content.length > 3);
    assert.equal(devisPDF(v, 'l').watermark.text, 'BROUILLON'); assert.ok(!devisPDF(devis(), 'l').watermark);
  },
};

let ko = 0;
for (const [nom, f] of Object.entries(tests)) { try { f(); console.log(`✓ ${nom}`); } catch (e) { ko++; console.log(`✗ ${nom}\n  ${e.message}`); } }
process.exit(ko ? 1 : 0);
