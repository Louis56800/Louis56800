// Écran « Aujourd'hui » : ce qu'il y a à faire, dans quel ordre, sans navigateur : node tests/affaires.mjs
import assert from 'node:assert/strict';
import { aFaire, carte } from '../app/assets/js/affaires.js';
import { conseils, etapes } from '../app/assets/js/commercial.js';

// Tout est inventé. « Aujourd'hui » : samedi 26 décembre 2026, 9 h à Paris.
process.env.TZ = 'Europe/Paris';
const NOW = new Date('2026-12-26T08:00:00Z');
const ilYa = (n, h = 0) => new Date(NOW - (n * 24 + h) * 36e5).toISOString();
const jour = (n) => new Date(+NOW + n * 864e5).toISOString().slice(0, 10);
const plat = (s) => s.replace(/[\u00a0\u202f]/g, ' ');
const D = (x = {}) => ({ contracts: [], requests: [], changes: [], leads: [], quotes: [], snooze: {}, leadDelay: 48, autoReminders: true, lastCron: ilYa(0), ...x });
const org = { nom: 'Mairie de Testville', telephone: '06 39 98 00 01', email: 'mairie@testville.test' };
const devis = (x = {}) => ({ id: 'q1', status: 'envoye', data: { org, presta: { titre: 'Les Lanternes du Test' } }, total: 2400, event_date: '2027-07-14', expires_on: '2027-01-20', sent_at: ilYa(12), emailed_at: ilYa(12), last_reminder_at: null, replied_at: null, next_reminder: null, reminders: 0, views: 0, questions: [], ...x });
const contrat = (x = {}, data = {}) => ({ id: 'c1', ref: 'CRX-2027-001', status: 'envoye', is_test: 0, data: { org, presta: { titre: 'Les Lanternes du Test' }, repr: { dates: ['2027-07-14'] }, prix: { montant: 2400 }, ...data }, ...x });
const envoi = (x = {}) => ({ id: 'r1', contract_id: 'c1', kind: 'contrat', version: 1, status: 'en_attente', created_at: ilYa(1), expires_at: ilYa(-30), viewed_at: null, signers: [{ status: 'en_attente', emailed_at: ilYa(1) }], ...x });
const demande = (x = {}) => ({ id: 'l1', org: 'Comité des fêtes du Test', name: 'Camille Durand', created_at: ilYa(0, 1), source: 'devis', event_date: '2027-06-19', offer_title: null, ...x });
const cartes = (x, avis = []) => aFaire(D(x), avis, NOW).cartes;
const vue = (l) => l.map((c) => plat([c.t, c.m, c.d].filter(Boolean).join(' | ')));

const tests = {
  'rien à faire : aucune carte, rien à suivre'() { assert.deepEqual(aFaire(D(), [], NOW), { cartes: [], plusTard: [], suivi: [] }); },

  "du plus urgent au moins urgent, une seule carte par affaire"() {
    const l = cartes({
      contracts: [contrat({ id: 'c1' }, { repr: { dates: [jour(5)] } }), contrat({ id: 'c2', status: 'a_renvoyer' }), contrat({ id: 'c3', is_test: 1 }, { repr: { dates: [jour(2)] } })],
      requests: [envoi({ expires_at: ilYa(-2) })],
      quotes: [
        devis({ id: 'q6', sent_at: ilYa(2), emailed_at: ilYa(2), next_reminder: ilYa(-1) }), devis({ id: 'q5' }), devis({ id: 'q4', status: 'brouillon', sent_at: null, emailed_at: null }),
        devis({ id: 'q2', status: 'accepte', closed_at: ilYa(1) }), devis({ id: 'q1', replied_at: ilYa(1), questions: [{ message: 'Et sous la pluie ?', created_at: ilYa(1) }] }), devis({ id: 'q9', status: 'accepte', contract_id: 'c2' }),
      ],
      leads: [demande(), demande({ id: 'l0', source: 'contact:general', org: '', name: 'Alix Martin', event_date: null, created_at: ilYa(3) })],
      lastCron: null, copieErreur: 'disque plein',
    }, [{ key: 'envois:x', t: 'Écrire à 118 contacts', d: 'Parcs de loisirs.', b: ['Voir', '#/commercial/semaine'], jours: 7 }]);
    assert.deepEqual(vue(l), [
      'Contrat à faire signer : Mairie de Testville | 2 400 € | Les Lanternes du Test, 31 décembre 2026. Représentation dans 5 jours, contrat non signé.',
      'Question sur un devis : Mairie de Testville | 2 400 € | « Et sous la pluie ? »',
      'Devis accepté : Mairie de Testville | 2 400 € | Les Lanternes du Test, 14 juillet 2027. Le contrat se remplit tout seul avec le devis.',
      'Répondre à un message du site | Alix Martin. Reçu il y a 3 jours, toujours sans réponse.',
      'Répondre à une demande du site | Comité des fêtes du Test, 19 juin 2027. Reçue aujourd\'hui.',
      'Contrat à renvoyer : Mairie de Testville | 2 400 € | Les Lanternes du Test, 14 juillet 2027. Vous l\'avez modifié : il faut le renvoyer pour signature.',
      'Devis à terminer : Mairie de Testville | 2 400 € | Les Lanternes du Test, 14 juillet 2027. Pas encore envoyé.',
      'Rappeler la Mairie de Testville | 2 400 € | Devis envoyé il y a 12 jours, jamais ouvert. 06 39 98 00 01',
      'Relance automatique demain : Mairie de Testville | 2 400 € | Votre client vous a déjà répondu ? Dites-le ici : le message ne partira pas.',
      'Tâche automatique arrêtée | La tâche automatique de l\'hébergement ne tourne pas : marchés publics, registres et adresses ne se mettent plus à jour seuls.',
      'Copie de sécurité impossible | La base n\'a pas été copiée cette heure-ci (disque plein). En attendant, exportez vos données dans Réglages, Sauvegarde.',
      'Écrire à 118 contacts | Parcs de loisirs.',
    ]);
    assert.equal(new Set(l.map((c) => c.key)).size, l.length, 'chaque carte se reporte seule'); l.forEach((c) => assert.match(c.key, /^[\w:.-]{2,80}$/, `clé acceptée par le serveur : ${c.key}`));
  },

  'rappeler : dix jours après le devis, ou trois jours après le dernier message quand plus rien ne part tout seul'() {
    const cas = [
      ['envoyé hier', { sent_at: ilYa(1), emailed_at: ilYa(1), next_reminder: ilYa(-2) }, 0], ['relance prévue', { sent_at: ilYa(5), next_reminder: ilYa(-5), reminders: 1, last_reminder_at: ilYa(2) }, 0],
      ['deux relances, dixième jour', { sent_at: ilYa(10), reminders: 2, last_reminder_at: ilYa(0) }, 1], ['lien envoyé soi-même, deux jours', { sent_at: ilYa(2), emailed_at: null }, 0], ['lien envoyé soi-même, trois jours', { sent_at: ilYa(3), emailed_at: null }, 1],
      ['spectacle proche : une seule relance', { sent_at: ilYa(6), reminders: 1, last_reminder_at: ilYa(3) }, 1], ['il a répondu hier', { replied_at: ilYa(1) }, 0], ['il a répondu il y a dix jours', { sent_at: ilYa(20), replied_at: ilYa(10) }, 1],
    ];
    cas.forEach(([nom, x, n]) => assert.equal(cartes({ quotes: [devis(x)] }).filter((c) => c.t.startsWith('Rappeler')).length, n, nom));
    assert.match(cartes({ quotes: [devis({ sent_at: ilYa(20), replied_at: ilYa(10) })] })[0].d, /^Il vous a répondu il y a 10 jours\. Où en est-il/);
  },

  'relance annoncée la veille, pas avant'() {
    const t = (d) => vue(cartes({ quotes: [devis({ sent_at: ilYa(2), next_reminder: d })] }))[0];
    assert.match(t(ilYa(-1)), /^Relance automatique demain/); assert.match(t(ilYa(0, -3)), /^Relance automatique aujourd'hui/); assert.equal(t(ilYa(-2)), undefined);
  },

  'devis à mettre à jour, ou à classer quand la date est passée'() {
    assert.match(vue(cartes({ quotes: [devis({ status: 'expire', expires_on: '2026-12-24' })] }))[0], /^Devis à mettre à jour.*Il était valable jusqu'au 24 décembre 2026\.$/);
    assert.match(vue(cartes({ quotes: [devis({ status: 'expire', event_date: '2026-12-20', expires_on: '2026-12-20' })] }))[0], /^Devis à classer.*La date du spectacle est passée\.$/);
  },

  'appeler, sinon écrire, sinon ouvrir'() {
    const b = (o) => cartes({ quotes: [devis({ data: { org: { nom: 'Camping du Test', ...o }, presta: { titre: 'Les Lanternes du Test' } } })] })[0];
    assert.deepEqual(b({ telephone: '+33 6 39 98 00 01' }).b, ['Appeler', 'tel:+33639980001']); assert.equal(b({}).t, 'Rappeler le Camping du Test');
    assert.deepEqual(b({ email: 'camping@test.test' }).b, ['Écrire', `mailto:camping%40test.test?subject=${encodeURIComponent('Votre devis « Les Lanternes du Test »')}`]); assert.deepEqual(b({}).b, ['Voir le devis', '#/devis/q1']);
  },

  "l'article des noms courants, rien devant les autres"() {
    const t = (nom) => cartes({ quotes: [devis({ data: { org: { nom }, presta: { titre: 'x' } } })] })[0].t;
    assert.deepEqual(['Mairie de Testville', 'Comité des fêtes', 'École du Test', 'Théâtre du Test', 'Camille Durand', 'Villeneuve en fête', ''].map(t),
      ['Rappeler la Mairie de Testville', 'Rappeler le Comité des fêtes', "Rappeler l'École du Test", 'Rappeler le Théâtre du Test', 'Rappeler Camille Durand', 'Rappeler Villeneuve en fête', 'Rappeler un client sans nom']);
  },

  '« Plus tard » masque la carte, une nouvelle question la ramène'() {
    const q = (at) => devis({ questions: [{ message: 'Et sous la pluie ?', created_at: at }] });
    const [c] = cartes({ quotes: [q(ilYa(1))] }), snooze = { [c.key]: jour(1) };
    const r = aFaire(D({ quotes: [q(ilYa(1))], snooze }), [], NOW); assert.equal(r.cartes.length, 0); assert.equal(r.plusTard.length, 1, 'elle reste consultable');
    assert.equal(cartes({ quotes: [q(ilYa(0))], snooze }).length, 1);
  },

  'contrats : ouvert, relancé, à payer'() {
    const c = (x, y = {}, data = {}) => aFaire(D({ contracts: [contrat(y, data)], requests: x ? [envoi(x)] : [] }), [], NOW), un = (r) => vue(r.cartes)[0];
    assert.match(un(c({ created_at: ilYa(12), viewed_at: ilYa(9) })), /^Rappeler la Mairie de Testville \| 2 400 € \| Contrat envoyé il y a 12 jours, ouvert le 17 décembre, pas encore signé\. 06/);
    const r = c({ created_at: ilYa(4) }); assert.equal(r.cartes.length, 0); assert.match(r.suivi[0].d, /Contrat envoyé il y a 4 jours, pas encore ouvert\. Les relances partent toutes seules\./);
    assert.match(un(c({ created_at: ilYa(4), signers: [{ status: 'en_attente', emailed_at: null }] })), /Contrat envoyé il y a 4 jours, pas encore ouvert/, 'sans relance automatique : à rappeler plus tôt');
    assert.match(un(c({ expires_at: ilYa(-3) })), /^Lien de signature à renouveler.*Il expire dans 3 jours\./); assert.match(un(c({ expires_at: ilYa(2) })), /^Lien de signature à renouveler.*Il a expiré\./);
    const paye = c(null, { status: 'signe' }, { repr: { dates: ['2026-11-20'] }, prix: { montant: 2400, delaiJours: 30 } }).cartes[0]; assert.match(paye.t, /^Règlement à vérifier/); assert.equal(paye.b2[0], "C'est réglé");
    assert.match(un(c(null, { status: 'brouillon' }, { repr: { dates: [jour(30)] } })), /^Contrat à envoyer.*Représentation dans 30 jours, contrat encore en brouillon\./);
    assert.equal(un(c(null, { status: 'brouillon' })), undefined, 'un brouillon pour une date lointaine attend');
    assert.match(un(aFaire(D({ contracts: [contrat({ status: 'brouillon' })], quotes: [devis({ status: 'accepte', contract_id: 'c1' })] }), [], NOW)), /^Contrat à envoyer : Mairie de Testville.*Votre client a accepté le devis : il attend le contrat\.$/, 'sauf si le client a accepté un devis');
    assert.match(un(aFaire(D({ contracts: [contrat({ status: 'signe' })], changes: [{ contract_id: 'c1', handled: 0 }] }), [], NOW)), /^Modification demandée/);
  },

  'contrat signé : contrôle avant le spectacle, facture à faire, puis paiement'() {
    const c = (dans, interne = {}) => cartes({ contracts: [contrat({ status: 'signe', interne }, { repr: { dates: [jour(dans)] } })] }), dpae = { controle: { objet: '1', dpae: true }, cout: { personnes: [{ nb: 1, cachets: 1, brut: 150, min: 130 }] } };
    assert.deepEqual(vue(c(5)), ["Avant le spectacle : Mairie de Testville | 2 400 € | Les Lanternes du Test, 31 décembre 2026. C'est dans 5 jours. Il manque le numéro d'objet, la déclaration d'embauche et le salaire minimum à vérifier."]);
    assert.equal(c(3)[0].rang, 0); assert.deepEqual([c(20), c(5, dpae)], [[], []]);
    const f = c(-2)[0]; assert.match(f.t, /^Facture à faire/); assert.deepEqual(f.b2, ['Déjà envoyée', { envoyee: 'c1' }]);
    assert.deepEqual(c(-2, { facture: { envoyee: jour(-1) } }).map((x) => x.t), ['Remercier la Mairie de Testville'], 'facture partie : place au remerciement');
    assert.deepEqual(c(-90), [], 'ancien contrat jamais suivi : rien'); assert.match(c(-90, { facture: { envoyee: jour(-80) } })[0].t, /^Règlement à vérifier/);
    const paye = { facture: { payee: jour(-1) } }; assert.deepEqual(c(-40, paye).map((x) => x.t), ['Remercier la Mairie de Testville']);
    assert.deepEqual([c(-40, { ...paye, apres: { merci: jour(-1) } }), c(-50, paye)], [[], []], 'remerciement envoyé, ou trop tard');
  },

  'date signée : deuxième date à chercher autour, part de la compagnie à verser'() {
    const c = (dans, interne = {}) => cartes({ compagnies: { k1: 'Compagnie du Test' }, contracts: [contrat({ status: 'signe', interne }, { repr: { dates: [jour(dans)] } })] }).map((x) => x.t);
    assert.match(c(60)[0], /^Une deuxième date près de/); assert.deepEqual([c(21), c(181), c(60, { autour: { fait: jour(0) } })], [[], [], []]);
    const k = { facture: { payee: jour(-1) }, compagnie: { id: 'k1' } }; assert.deepEqual(c(-5, k), ['Part à verser : Compagnie du Test']);
    assert.deepEqual(c(-5, { ...k, compagnie: { id: 'k1', verse: jour(0) } }), ['Remercier la Mairie de Testville']);
  },

  'coffre-fort : une carte pour ce qui expire, une seule pour tout ce qui manque'() {
    const r = aFaire(D({ docAlerts: [{ lvl: 'critical', kind: 'licence', label: 'Licence', days: -3, t: 'Licence expiré(e) depuis 3 jour(s)' }, { lvl: 'info', kind: 'rib', label: 'RIB', days: 45, t: 'RIB : échéance dans 45 jour(s)' },
      { lvl: 'info', kind: 'assurance', label: 'Assurance', days: null, t: 'À ajouter au coffre-fort : Assurance' }, { lvl: 'info', kind: 'vigilance', label: 'Attestation de vigilance', days: null, t: '' }] }), [], NOW);
    assert.deepEqual(r.cartes.map((c) => c.t), ['Licence expiré(e) depuis 3 jour(s)', '2 documents à ajouter au coffre-fort']); assert.equal(r.cartes[1].d, 'Assurance, Attestation de vigilance.'); assert.equal(r.suivi.length, 1);
  },

  'conseils : une carte par sorte, le prochain envoi en simple information'() {
    const A = { actions: [{ id: 'parc', limite: null }], calendrier: [{ action: 'parc', du: '01-25', au: '01-29', liste: 'Parcs de loisirs', n: 118, note: '' }, { action: 'parc', du: '01-25', au: '01-29', liste: 'Campings', n: 86, note: '' }, { action: 'parc', du: '02-01', au: '02-09', liste: 'Mairies', n: 1085, note: '' }] };
    const W = { campagnes: [], avis: [{ idweb: '26-1', objet: 'Animations de Noël', acheteur: 'Ville du Test', status: 'nouveau', date_limite: '2027-01-30' }], radar: { groupes: { licence: { titre: 'Compagnies dont la licence se termine' } }, n: { licence: { pret: { n: 12 } } } } };
    const passe = (id, nom, date) => contrat({ id, status: 'signe' }, { org: { ...org, nom }, repr: { dates: [date] } }), signe = (id) => ({ contract_id: id, status: 'signe', signed_at: '2026-01-10T10:00:00Z' });
    const l = conseils(A, W, { contracts: [passe('c1', 'Mairie A', '2026-06-13'), passe('c2', 'Comité B', '2026-06-20')], requests: [signe('c1'), signe('c2')] }, new Date('2027-01-25T08:00:00Z'));
    assert.deepEqual(l.map((c) => plat(`${c.t} | ${c.d}`)), [
      "Proposer l'édition 2027 | Mairie A et Comité B ont accueilli un de vos spectacles en juin 2026.", 'Marché public à décider | Animations de Noël, Ville du Test. Réponse dans 5 jours.',
      '2 messages à envoyer | Parcs de loisirs (118) et Campings (86). Les textes sont prêts.', 'Écrire à 12 structures | Compagnies dont la licence se termine.', 'Prochain envoi : Mairies | 1 085 contacts, à partir du 1er février 2027.']);
    assert.equal(l.at(-1).b, undefined); l.slice(0, -1).forEach((c) => assert.match(c.key, /^[\w:.-]{2,80}$/));
    const seul = conseils(A, { ...W, avis: [], radar: { groupes: {}, n: {} } }, { contracts: [passe('c1', 'Mairie A', '2026-06-13')], requests: [signe('c1')] }, new Date('2027-01-10T08:00:00Z'));
    assert.deepEqual(seul[0].b, ['Appeler', 'tel:0639980001']); assert.equal(seul[0].d, 'Mairie A a accueilli « Les Lanternes du Test » le 13 juin 2026. 06 39 98 00 01'); assert.equal(seul.length, 2, 'aucun envoi en cours : seulement le prochain');
  },

  "calendrier : un envoi se coche tout seul dès que ses liens sont visités"() {
    const A = { actions: [{ id: 'feu', limite: { m: 4, j: 15 } }, { id: 'parc', limite: null }, { id: 'noel', limite: { m: 4, j: 15 } }],
      calendrier: [{ action: 'feu', du: '01-05', au: '01-22', liste: '14 juillet', n: 2000 }, { action: 'parc', du: '01-25', au: '01-29', liste: 'Parcs', n: 118 },
        { action: 'noel', du: '03-08', au: '03-16', liste: 'Noël 1', n: 1200 }, { action: 'noel', du: '03-17', au: '03-24', liste: 'Noël 2', n: 1000 }] };
    const vu = (jour, ...visites) => etapes(A, [], new Date(`${jour}T09:00:00Z`), visites.map(([code, day, n]) => ({ code, day, n }))).cours.map((e) => e.liste);
    assert.deepEqual(vu('2027-01-12', ['feu', '2027-01-05', 4], ['feu', '2027-01-07', 5], ['autre', '2027-01-07', 50]), ['14 juillet'], '9 visites pour 2 000 contacts : pas encore sûr');
    assert.deepEqual(vu('2027-01-12', ['feu', '2027-01-05', 4], ['feu', '2027-01-07', 6]), [], '10 visites : parti');
    assert.deepEqual(vu('2027-01-06', ['feu', '2026-12-30', 40]), ['14 juillet'], 'un essai fait avant la période ne compte pas');
    assert.deepEqual(vu('2027-02-05'), ['14 juillet', 'Parcs'], 'grande liste sans visite : en retard');
    assert.deepEqual(vu('2027-02-10'), ['14 juillet'], "une petite liste s'efface une semaine après sa période : trop peu de visites pour savoir");
    assert.deepEqual(vu('2027-01-27', ['parc', '2027-01-25', 2]), ['14 juillet', 'Parcs']); assert.deepEqual(vu('2027-01-27', ['parc', '2027-01-25', 3]), ['14 juillet']);
    const noel = (jour, ...v) => vu(jour, ['feu', '2027-01-07', 40], ...v);
    assert.deepEqual(noel('2027-03-18', ['noel', '2027-03-10', 40], ['noel', '2027-03-17', 9]), ['Noël 2'], 'même message, seconde liste : les visites de la première ne la cachent pas');
    assert.deepEqual(noel('2027-03-29', ['noel', '2027-03-10', 40]), ['Noël 2']); assert.deepEqual(noel('2027-03-29', ['noel', '2027-03-10', 40], ['noel', '2027-03-20', 5]), []);
  },

  'les textes venus des clients ne deviennent jamais du code'() {
    const [c] = cartes({ quotes: [devis({ questions: [{ message: '<img src=x onerror=alert(1)>', created_at: ilYa(0) }], data: { org: { nom: '<b>Mairie</b>' }, presta: { titre: 'x' } } })] });
    const h = carte(c); assert.ok(!/<img|<b>Mairie/.test(h), h); assert.match(h, /&lt;img/);
  },
};

let ko = 0;
for (const [nom, fn] of Object.entries(tests)) { try { fn(); console.log(`✓ ${nom}`); } catch (e) { ko += 1; console.log(`✗ ${nom}\n${e.message}\n${(e.stack || '').split('\n').find((x) => x.includes('affaires.mjs')) || ''}`); } }
if (ko) process.exit(1);
