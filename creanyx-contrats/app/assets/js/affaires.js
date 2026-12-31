// Suivi des ventes : les actions du jour, et les affaires en cours, du premier contact au contrat.

import { api } from './store.js?v=dev';
import { esc, capitalize, dateFr, dateLongue, parseISO, todayISO } from './util.js?v=dev';
import { toast, modal, confirmBox, occupe } from './ui.js?v=dev';
import { STATUS, computeDates, docLabel, isSigned } from './contract.js?v=dev';
import { aRegler } from './dossier.js?v=dev';
import { prix } from './devis.js?v=dev';
import { LEAD_SRC, leadInfos, leadOpts, leadPayload, joindre, dans, norm, cronRetard, CRON_ALERTE } from './commercial.js?v=dev';
import { STATUTS, etatDevis, contratDepuisDevis } from './devis-admin.js?v=dev';

const midi = (d) => new Date(d).setHours(12, 0, 0, 0);
/** Nombre de jours du calendrier entre deux moments. */
const ecart = (a, b) => Math.round((midi(b) - midi(a)) / 864e5);
const ilYA = (n) => (n <= 0 ? "aujourd'hui" : n === 1 ? 'hier' : `il y a ${n} jours`);
const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? 's' : ''}`;
export const montant = (n) => (n ? prix(n).replace(',00', '') : '');
const jourDe = (x) => { const d = x instanceof Date ? x : parseISO(x); return d ? dateLongue(d, { jour: false }) : x; };
/** « Les Kobolds, 14 juillet 2027. » : ce qui manque est passé sous silence, une date écrite librement reste telle quelle. */
const quoi = (...x) => (x.some(Boolean) ? `${x.filter(Boolean).map(jourDe).join(', ')}. ` : '');
const ARTICLES = { 'la ': 'mairie|commune|ville|communaute|mediatheque|bibliotheque|maison|creche|residence|fondation|compagnie', 'le ': 'comite|cse|camping|chateau|musee|theatre|centre|festival|parc|syndicat|foyer|conseil|departement|restaurant|domaine', "l'": 'association|amicale|ecole|office|union|hotel|ehpad|agence|universite|entreprise' };
/** « la Mairie de Testville » : l'article des noms de structure les plus courants ; les autres noms restent seuls. */
const nomme = (n) => (n ? (Object.keys(ARTICLES).find((a) => new RegExp(`^(${ARTICLES[a]})(\\s|$)`).test(norm(n))) || '') + n : 'un client sans nom');
const estMessage = (l) => String(l.source || '').startsWith('contact') && !l.offer_title;
const sujetDevis = (q) => `Votre devis « ${q.data.presta.titre} »`;

// ------------------------------------------------------------ une carte

const bouton = (b, or) => { if (!b) return ''; const [nom, vers] = b, c = `class="btn ${or ? 'gold' : ''}"`;
  return typeof vers === 'string' ? `<a ${c} href="${esc(vers)}">${nom}</a>` : `<button ${c} ${Object.entries(vers).map(([k, v]) => `data-${k}="${esc(v)}"`).join(' ')}>${nom}</button>`; };
/** Texte d'une carte, sans signe seul en début de ligne. */
const texte = (s) => esc(s).replace(/ (?=[?!:;»€])/g, '\u00a0').replace(/« /g, '«\u00a0');
/** Titre, montant, une phrase, puis deux boutons au plus : [texte, lien] ou [texte, { action: identifiant }]. `plus` : du HTML déjà échappé. */
export const carte = ({ t, m, d, b, b2, plus = '' }) => `<article class="act"><div class="tete"><h2>${texte(t)}</h2>${m ? `<b>${m}</b>` : ''}</div>
  <p>${texte(d)}</p><div class="duo">${bouton(b, true)}${bouton(b2)}</div>${plus}</article>`;
export const bloc = (titre, corps, ouvert = false) => `<details class="card" ${ouvert ? 'open' : ''}><summary>${titre}</summary><div class="card-body">${corps}</div></details>`;

/** Boutons des cartes qui agissent, communs à « Aujourd'hui » et « Affaires en cours ». `refait` redessine la page. */
export function brancheCartes(box, quotes, ctx, refait, contrats = []) {
  const agit = (nom, fn) => box.querySelectorAll(`[data-${nom}]`).forEach((b) => b.addEventListener('click', () => occupe(b, () => fn(b.dataset[nom]))));
  agit('devis', async (id) => ctx.nouveauDevis((await api('leads_list')).find((l) => l.id === id)));
  agit('accepte', (id) => contratDepuisDevis(quotes.find((q) => q.id === id), ctx));
  agit('repondu', async (id) => { await api('quote_mark', { id, what: 'repondu' }); toast('Relances arrêtées'); await refait(); });
  agit('versee', async (id) => { await api('interne_save', { table: 'contracts', id, data: { compagnie: { ...contrats.find((c) => c.id === id).interne.compagnie, verse: todayISO() } } }); toast("C'est noté"); await refait(); });
  const facture = (quoi) => async (id) => { await api('interne_save', { table: 'contracts', id, data: { facture: { ...contrats.find((c) => c.id === id).interne?.facture, [quoi]: todayISO() } } }); toast("C'est noté"); await refait(); };
  agit('envoyee', facture('envoyee')); agit('payee', facture('payee'));
}

// ------------------------------------------------------------ ce qu'il y a à faire aujourd'hui

/**
 * `cartes` : ce qui attend une action, du plus urgent au moins urgent, une carte au plus par affaire ; `plusTard` : celles remises à un autre jour ;
 * `suivi` : ce qui avance tout seul. D : réponse de « dashboard » ; avis : conseils de la semaine.
 */
export function aFaire(D, avis = [], now = new Date()) {
  const cartes = [], suivi = [], depuis = (iso) => ecart(iso, now);
  const add = (rang, key, t, d, b, { m, jours = 1, autre = 'Plus tard' } = {}) => cartes.push({ rang, key, t, m, d, b, b2: Array.isArray(autre) ? autre : [autre, { tard: key, jours }] });

  D.contracts.filter((c) => !c.is_test).forEach((c) => {
    const { org = {}, presta = {} } = c.data, { first, last, echeance } = computeDates(c.data), nom = org.nom || 'sans organisateur', m = montant(+c.data.prix?.montant), signe = isSigned(c), fact = c.interne?.facture || {};
    const reste = first && ecart(now, first), retard = signe && echeance ? ecart(echeance, now) : 0, pr = D.requests.find((r) => r.contract_id === c.id && r.status === 'en_attente');
    const lien = `#/c/${c.id}`, une = (rang, quoiFaire, t, d, b = ['Ouvrir le contrat', lien], x = {}) => add(rang, `c:${c.id}:${quoiFaire}`, t, quoi(presta.titre, first) + d, b, { m, ...x });
    const n = pr ? depuis(pr.created_at) : 0, faits = pr?.signers?.filter((x) => x.status === 'signe').length || 0, auto = D.autoReminders && pr?.signers?.some((x) => x.emailed_at && x.status !== 'signe');
    const envoye = pr && `${pr.kind === 'avenant' ? docLabel(pr) : 'Contrat'} envoyé ${ilYA(n)}, ${faits ? `${pluriel(faits, 'signature')} sur ${pr.signers.length}` : pr.viewed_at ? `ouvert le ${dateFr(new Date(pr.viewed_at), { day: 'numeric', month: 'long' })}, pas encore signé` : 'pas encore ouvert'}.`;
    if (!signe && first && reste >= 0 && reste <= 14) une(0, 'date', `Contrat à faire signer : ${nom}`, `Représentation ${dans(reste)}, contrat non signé.`);
    else if (signe && first && reste >= 0 && reste <= 14 && aRegler(c, now).length) une(reste <= 3 ? 0 : 2, 'controle', `Avant le spectacle : ${nom}`, `C'est ${dans(reste)}. Il manque ${new Intl.ListFormat('fr').format(aRegler(c, now).map((x) => x.court))}.`, ['Compléter', lien]);
    else if (c.status === 'modification_demandee' || D.changes.some((x) => x.contract_id === c.id && !x.handled)) une(4, 'modif', `Modification demandée : ${nom}`, 'Votre client a écrit ce qu\'il veut changer.', ['Voir la demande', lien]);
    else if (c.status === 'a_renvoyer') une(4, 'renvoi', `Contrat à renvoyer : ${nom}`, "Vous l'avez modifié : il faut le renvoyer pour signature.");
    else if (c.status === 'avenant' && !pr) une(4, 'avenant', `Avenant à envoyer : ${nom}`, 'Il est en préparation, pas encore envoyé.');
    else if (pr && ecart(now, pr.expires_at) <= 7) une(4, 'lien', `Lien de signature à renouveler : ${nom}`, new Date(pr.expires_at) < now ? 'Il a expiré.' : `Il expire ${dans(ecart(now, pr.expires_at))}.`);
    else if (n >= 10 || (n >= 3 && !auto)) add(6, `c:${c.id}:rappel`, `Rappeler ${nomme(org.nom)}`, [envoye, org.telephone].filter(Boolean).join(' '), joindre(org, `Votre contrat « ${presta.titre} »`, ['Ouvrir le contrat', lien]), { m, jours: 3 });
    else if (n >= 3 || faits) suivi.push({ t: nom, d: `${envoye}${auto ? ' Les relances partent toutes seules.' : ''}`, href: lien });
    else if (c.status === 'brouillon' && D.quotes.some((q) => q.contract_id === c.id)) une(2, 'envoi', `Contrat à envoyer : ${nom}`, 'Votre client a accepté le devis : il attend le contrat.');
    else if (c.status === 'brouillon' && reste > 14 && reste <= 45) une(5, 'brouillon', `Contrat à envoyer : ${nom}`, `Représentation ${dans(reste)}, contrat encore en brouillon.`, undefined, { jours: 3 });
    else if (retard > 0 && !fact.payee && (retard <= 30 || fact.envoyee)) une(4, 'paiement', `Règlement à vérifier : ${nom}`, `Il devait arriver avant le ${jourDe(echeance)}.`, undefined, { autre: ["C'est réglé", { payee: c.id }] });
    else if (signe && fact.payee && c.interne.compagnie?.id && !c.interne.compagnie.verse) une(4, 'versement', `Part à verser : ${D.compagnies?.[c.interne.compagnie.id] || 'une compagnie'}`, `${nom} a payé le ${jourDe(fact.payee)}. Vous versez sous 15 jours.`, undefined, { autre: ["C'est versé", { versee: c.id }] });
    else if (signe && last && !fact.envoyee && !fact.payee && ecart(last, now) > 0 && retard <= 0) une(4, 'facture', `Facture à faire : ${nom}`, `Le spectacle a eu lieu ${ilYA(ecart(last, now))}.`, ['Préparer la facture', lien], { autre: ['Déjà envoyée', { envoyee: c.id }] });
    else if (signe && last && !c.interne?.apres?.merci && ecart(last, now) > 0 && ecart(last, now) <= 45) une(5, 'merci', `Remercier ${nomme(nom)}`, "Le message est prêt, avec le lien pour l'avis Google et la date de l'an prochain.", ['Voir le message', lien]);
    else if (signe && first && reste > 21 && reste <= 180 && !c.interne?.autour?.fait) une(7, 'autour', `Une deuxième date près de ${c.data.repr?.lieuNom || nom} ?`, "L'équipe se déplace déjà : les communes proches et le message sont prêts.", ['Voir les communes', lien], { jours: 30 });
  });

  // les plus anciennes d'abord
  [...D.leads].reverse().forEach((l) => {
    const nom = l.org || l.name, n = depuis(l.created_at), message = estMessage(l), reste = (now - new Date(l.created_at)) / 36e5 > D.leadDelay ? ', toujours sans réponse' : '';
    if (l.source === 'manuel') add(3, `l:${l.id}`, `Recontacter ${nomme(nom)}`, `${quoi(l.event_date)}Contact ajouté ${ilYA(n)}.`, ['Voir le contact', '#/affaires/contact'], { jours: 3 });
    else if (l.source === 'compagnie') add(2, `l:${l.id}`, `Contrat à faire pour ${leadPayload(l).nomCompagnie}`, `${quoi(leadPayload(l).spectacle, l.event_date)}Vendu à ${nomme(nom)}, date reçue ${ilYA(n)}.`, ['Voir la date', '#/affaires/contact']);
    else add(3, `l:${l.id}`, message ? 'Répondre à un message du site' : l.source === 'devis' ? 'Répondre à une demande du site' : "Répondre à la demande d'un programmateur",
      `${quoi(nom, l.offer_title, l.event_date)}${message ? 'Reçu' : 'Reçue'} ${ilYA(n)}${reste}.`, message ? ['Lire le message', '#/affaires/contact'] : ['Faire le devis', { devis: l.id }]);
  });

  D.quotes.forEach((q) => {
    const { org, presta } = q.data, nom = org.nom || 'client sans nom', lien = `#/devis/${q.id}`, question = q.questions.at(-1), resume = quoi(presta.titre, q.event_date), x = { m: montant(q.total), jours: 3 };
    if (question) add(1, `q:${q.id}:${question.created_at}`, `${q.status === 'accepte' ? 'Devis accepté avec une question' : 'Question sur un devis'} : ${nom}`, `« ${question.message.length > 160 ? `${question.message.slice(0, 160)}…` : question.message} »`, ['Lire et répondre', lien], { ...x, jours: 1 });
    else if (q.status === 'accepte' && !q.contract_id) add(2, `q:${q.id}:contrat`, `Devis accepté : ${nom}`, `${resume}Le contrat se remplit tout seul avec le devis.`, ['Créer le contrat', { accepte: q.id }], { ...x, jours: 1 });
    else if (q.status === 'brouillon') add(5, `q:${q.id}:brouillon`, `Devis à terminer : ${nom}`, `${resume}Pas encore envoyé.`, ['Continuer', lien], x);
    else if (q.status === 'expire' && q.event_date && ecart(now, parseISO(q.event_date)) < 0) add(5, `q:${q.id}:passe`, `Devis à classer : ${nom}`, `${resume}La date du spectacle est passée.`, ['Ouvrir le devis', lien], x);
    else if (q.status === 'expire') add(5, `q:${q.id}:expire`, `Devis à mettre à jour : ${nom}`, `${resume}Il était valable jusqu'au ${jourDe(q.expires_on)}.`, ['Ouvrir le devis', lien], x);
    else if (q.status === 'envoye' && q.next_reminder) {
      if (ecart(now, q.next_reminder) <= 1) add(7, `q:${q.id}:relance${q.reminders}`, `Relance automatique ${dans(ecart(now, q.next_reminder))} : ${nom}`, 'Votre client vous a déjà répondu ? Dites-le ici : le message ne partira pas.', ['Il a répondu', { repondu: q.id }], { ...x, autre: 'Laisser partir' });
    } else if (q.status === 'envoye' && (q.replied_at ? depuis(q.replied_at) >= 10 : depuis(q.sent_at) >= 10 || depuis(q.last_reminder_at || q.sent_at) >= 3)) {
      add(6, `q:${q.id}:rappel`, `Rappeler ${nomme(org.nom)}`, [q.replied_at ? `Il vous a répondu ${ilYA(depuis(q.replied_at))}. Où en est-il ?`
        : `Devis envoyé ${ilYA(depuis(q.sent_at))}, ${q.views ? `ouvert${q.views > 1 ? ` ${q.views} fois` : ''}, sans réponse` : 'jamais ouvert'}.`, org.telephone].filter(Boolean).join(' '), joindre(org, sujetDevis(q), ['Voir le devis', lien]), x);
    }
  });

  // l'outil et les papiers
  const docs = D.docAlerts || [], manque = docs.filter((a) => a.days == null), coffre = ['Ajouter le document', '#/parametres/documents'], reglages = ['Ouvrir les réglages', '#/parametres'];
  if (D.archiveError) add(0, 'archives', 'Archivage automatique impossible', D.archiveError, ['Voir les archives', '#/archives']);
  (D.pyroAlerts || []).forEach((a) => add(a.lvl === 'critical' ? 0 : 8, `pyro:${a.id}`, a.t, `${a.d}.`, ['Ouvrir le dossier', `#/outils/pyro/${a.id}`]));
  docs.filter((a) => a.days != null).forEach((a) => (a.lvl === 'info' ? suivi.push({ t: a.t, d: 'Documents administratifs', href: coffre[1] })
    : add(a.lvl === 'critical' ? 0 : 8, `doc:${a.kind}:${a.lvl}`, a.t, "Ajoutez la nouvelle version : un document expiré n'est jamais montré à vos clients.", coffre, { jours: 7 })));
  if (manque.length) add(10, 'doc:manque', `${pluriel(manque.length, 'document')} à ajouter au coffre-fort`, `${manque.map((a) => a.label).join(', ')}.`, coffre, { jours: 30 });
  if (D.reminders?.failed) add(8, 'relances', `${pluriel(D.reminders.failed, 'relance')} non envoyée${D.reminders.failed > 1 ? 's' : ''}`, "Votre boîte e-mail a refusé l'envoi : vérifiez sa configuration.", reglages);
  if (cronRetard(D.lastCron, now)) add(8, 'cron', 'Tâche automatique arrêtée', CRON_ALERTE, reglages);
  if (D.copieErreur) add(8, 'copie', 'Copie de sécurité impossible', `La base n'a pas été copiée cette heure-ci (${D.copieErreur}). En attendant, exportez vos données dans Réglages, Sauvegarde.`, reglages);
  if (D.tarifsAlert) add(8, 'tarifs', D.tarifsAlert.t, D.tarifsAlert.d, ['Voir les tarifs', '#/outils/tarifs'], { jours: 30 });
  if (D.esignPending) suivi.push({ t: `${pluriel(D.esignPending, 'envoi')} de documents en attente de signature`, d: 'Outils, Signatures', href: '#/outils/signatures' });
  if (D.veilleNew) suivi.push({ t: `${D.veilleNew} ${D.veilleNew > 1 ? 'nouveaux avis' : 'nouvel avis'} de marché public`, d: 'Outils, Marchés publics', href: '#/outils/marches' });
  if (D.reminders?.sent) suivi.push({ t: `${pluriel(D.reminders.sent, 'relance')} partie${D.reminders.sent > 1 ? 's' : ''} toute${D.reminders.sent > 1 ? 's' : ''} seule${D.reminders.sent > 1 ? 's' : ''}`, d: "À des clients qui n'ont pas encore répondu", href: '#/affaires' });
  if (D.archived) suivi.push({ t: `${pluriel(D.archived, 'contrat')} archivé${D.archived > 1 ? 's' : ''}`, d: 'La représentation date de plus d\'un an', href: '#/archives' });

  avis.forEach((c) => (c.b ? add(9, c.key, c.t, c.d, c.b, { jours: c.jours }) : suivi.push(c)));
  cartes.sort((a, b) => a.rang - b.rang);
  return { cartes: cartes.filter((c) => !D.snooze[c.key]), plusTard: cartes.filter((c) => D.snooze[c.key]), suivi };
}

// ------------------------------------------------------------ affaires en cours

/** Étape → nom, ce que dit son total, ce qu'on lit quand elle est vide. */
const ETAPES = {
  contact: ['Contact', '', 'Aucune demande à traiter. Celles du site arrivent ici toutes seules.'],
  devis: ['Devis', 'de devis en cours', 'Aucun devis en cours.'],
  accepte: ['Accepté', 'acceptés, contrat à créer', 'Aucun devis accepté sans contrat.'],
  contrat: ['Contrat', 'à faire signer', 'Aucun contrat à faire signer.'],
};

const carteContact = (l) => {
  const message = estMessage(l), titres = leadPayload(l).spectacle || leadPayload(l).estimation?.lignes.map((x) => x.titre).join(' + ') || l.offer_title, devis = { devis: l.id };
  return {
    t: l.org || l.name, d: `${quoi(titres, l.event_date)}${l.source === 'manuel' ? 'Contact ajouté' : message ? 'Message reçu' : 'Demande reçue'} ${ilYA(ecart(l.created_at, new Date()))}.`,
    b: l.source === 'compagnie' ? ['Créer le contrat', { contract: l.id }] : message ? joindre({ email: l.email }, 'Votre message à CREANYX', ['Faire un devis', devis]) : ['Faire le devis', devis],
    b2: message ? l.email && ['Faire un devis', devis] : joindre({ telephone: l.phone, email: l.email }, 'Votre demande à CREANYX'),
    plus: `<details><summary>Voir ${message ? 'le message' : l.source === 'manuel' ? 'le contact' : 'la demande'}</summary>${leadInfos(l)}
      <p class="note">${esc(LEAD_SRC[l.source] || LEAD_SRC.espace)}${l.campaign ? `, campagne ${esc(l.campaign)}` : ''}</p>
      <div class="row"><button class="btn small" data-contract="${esc(l.id)}">Créer le contrat</button><label class="check"><input type="checkbox" data-done="${esc(l.id)}" ${l.handled ? 'checked' : ''}> Traitée</label>
        <span class="spacer"></span><button class="btn small danger" data-del="${esc(l.id)}">Supprimer</button></div></details>`,
  };
};
const carteDevis = (q) => {
  const { org, presta } = q.data, lien = `#/devis/${q.id}`, voir = ['Voir le devis', lien], creer = ['Créer le contrat', { accepte: q.id }], contact = joindre(org, sujetDevis(q)), passe = q.status === 'expire' && q.event_date && q.event_date < todayISO();
  const [b, b2] = q.questions.length ? [['Lire et répondre', lien], q.status === 'accepte' && creer] : q.status === 'brouillon' ? [['Continuer', lien]]
    : q.status === 'accepte' ? [creer, voir] : q.status === 'expire' ? [['Ouvrir le devis', lien], !passe && contact]
      : contact && !q.next_reminder ? [contact, voir] : [voir, contact];
  return { t: org.nom || 'Client sans nom', m: montant(q.total), d: `${quoi(presta.titre, q.event_date)}${q.questions.length ? 'Une question vous attend. ' : ''}${passe ? 'La date du spectacle est passée.' : etatDevis(q)}`, b, b2 };
};
const carteContrat = (c) => ({
  t: c.data.org?.nom || 'Sans organisateur', m: montant(+c.data.prix?.montant), d: `${quoi(c.data.presta?.titre, computeDates(c.data).first)}${STATUS[c.status] || c.status}.`,
  b: ['Ouvrir le contrat', `#/c/${c.id}`], b2: joindre(c.data.org || {}, `Votre contrat « ${c.data.presta?.titre} »`),
});

/** Du premier contact au contrat signé : chaque affaire est à l'étape que disent ses demandes, ses devis et ses contrats. */
export async function viewAffaires(sub, ctx) {
  const app = document.getElementById('app'), refait = () => viewAffaires(etape, ctx);
  const [L, Q, D] = await Promise.all([api('leads_list'), api('quotes_list'), api('overview')]);
  const debut = (c) => +(computeDates(c.data).first || Infinity);
  const lots = {
    contact: L.filter((l) => !l.handled).reverse(), devis: Q.filter((q) => ['brouillon', 'envoye', 'expire'].includes(q.status)), accepte: Q.filter((q) => q.status === 'accepte' && !q.contract_id),
    contrat: D.contracts.filter((c) => !c.is_test && !isSigned(c)).sort((a, b) => debut(a) - debut(b)),
  };
  const etape = lots[sub] ? sub : Object.keys(lots).find((k) => lots[k].length) || 'contact', lot = lots[etape], [, somme, vide] = ETAPES[etape];
  const total = montant(lot.reduce((s, x) => s + (etape === 'contrat' ? +x.data.prix?.montant || 0 : x.total || 0), 0)), traitees = L.filter((l) => l.handled), finis = Q.filter((q) => !lots.devis.includes(q) && !lots.accepte.includes(q));
  const neuf = { contact: ['+ Contact', 'neufContact'], devis: ['+ Devis', 'neufDevis'], contrat: ['+ Contrat', 'neufContrat'] }[etape];
  const cartes = (l, fn) => `<div class="list">${l.map((x) => carte(fn(x))).join('')}</div>`;
  app.innerHTML = `${enTete()}<h1>Affaires en cours</h1>
    <nav class="etapes" aria-label="Étapes">${Object.entries(ETAPES).map(([k, [nom]]) => `<a href="#/affaires/${k}" ${k === etape ? 'aria-current="page"' : ''}>${nom} <b>${lots[k].length}</b></a>`).join('')}</nav>
    <div class="row somme"><span>${total && `<b>${total}</b> ${somme}`}</span><span class="spacer"></span>${neuf ? `<button class="btn" id="${neuf[1]}">${neuf[0]}</button>` : ''}</div>
    ${lot.length ? cartes(lot, { contact: carteContact, contrat: carteContrat }[etape] || carteDevis) : `<div class="empty">${vide}</div>`}
    ${etape === 'contact' && traitees.length ? bloc(`Demandes traitées (${traitees.length})`, cartes(traitees, carteContact)) : ''}
    ${etape === 'devis' && finis.length ? bloc(`Devis terminés (${finis.length})`, `<div class="rows">${finis.map((q) => `<a href="#/devis/${esc(q.id)}"><span class="grow"><b>${esc(q.data.org.nom || 'Client sans nom')}</b><br><span class="note">${esc(quoi(q.data.presta.titre, q.event_date))}${montant(q.total)}</span></span><span class="badge ${STATUTS[q.status][1]}">${STATUTS[q.status][0]}</span></a>`).join('')}</div>`) : ''}
    ${etape === 'contrat' ? '<p><a class="btn" href="#/contrats">Voir tous les contrats</a></p>' : ''}`;
  brancheEnTete(app); brancheCartes(app, Q, ctx, refait);
  const $ = (s) => app.querySelector(s), chaque = (nom, evt, fn) => app.querySelectorAll(`[data-${nom}]`).forEach((b) => b.addEventListener(evt, () => fn(b, L.find((l) => l.id === b.dataset[nom]))));
  $('#neufContact')?.addEventListener('click', () => ajouteContact(refait));
  $('#neufDevis')?.addEventListener('click', (e) => occupe(e.currentTarget, () => ctx.nouveauDevis()));
  $('#neufContrat')?.addEventListener('click', (e) => occupe(e.currentTarget, () => ctx.createContract()));
  chaque('done', 'change', (b, l) => occupe(b, async () => { await api('lead_handled', { id: l.id, handled: b.checked }); await refait(); }));
  chaque('contract', 'click', (b, l) => occupe(b, async () => ctx.createContractFrom({ ...leadOpts(l, (await api('offers_list')).offers), avant: async (c) => {
    if (leadPayload(l).compagnie) await api('interne_save', { table: 'contracts', id: c.id, data: { compagnie: { id: leadPayload(l).compagnie } } });
    await api('lead_handled', { id: l.id, handled: true });
  } })));
  chaque('del', 'click', async (b, l) => {
    if (!(await confirmBox('Supprimer définitivement cette demande et les coordonnées associées ?', 'Supprimer'))) return;
    await occupe(b, async () => { await api('lead_delete', { id: l.id }); await refait(); });
  });
}

/** Appel, e-mail ou réponse à une campagne : un contact saisi à la main. */
function ajouteContact(fait) {
  const champ = (nom, texte, type = 'text', attrs = '') => `<label class="f">${texte}<input type="${type}" name="${nom}" maxlength="200" autocomplete="off" ${attrs}></label>`;
  modal(`<h3>Ajouter un contact</h3><p class="note">Un appel, un e-mail, une réponse à un courrier : le contact apparaît dans « Aujourd'hui » jusqu'à ce que vous fassiez son devis ou le marquiez traité.</p>
    <form><div class="grid">${champ('org', 'Structure')}${champ('name', 'Personne')}${champ('phone', 'Téléphone', 'tel')}${champ('email', 'E-mail', 'email')}${champ('event_date', 'Date souhaitée', 'date')}${champ('place', 'Lieu')}
      <label class="f full">Courrier auquel il répond<select name="campaign"><option value="">Aucun</option></select></label>
      <label class="f full">Ce qu'on vous a dit<textarea name="message" maxlength="4000"></textarea></label></div><div role="alert"></div>
      <div class="row" style="justify-content:flex-end;margin-top:12px"><button type="button" class="btn" data-close>Annuler</button><button class="btn gold">Ajouter</button></div></form>`, (m, close) => {
    const f = m.querySelector('form'), parti = (c) => c.envoyes || c.visites || c.demandes, choix = (nom, l) => (l.length ? `<optgroup label="${nom}">${l.map((c) => `<option value="${esc(c.code)}">${esc(c.titre)}</option>`).join('')}</optgroup>` : '');
    api('courriers').then((C) => f.campaign.insertAdjacentHTML('beforeend', choix('Envoyés', C.filter(parti)) + choix('Autres', C.filter((c) => !parti(c))))).catch(() => {}); // sans la liste, le contact s'ajoute quand même
    f.addEventListener('submit', (e) => { e.preventDefault(); occupe(f.querySelector('.gold'), async () => {
      try { await api('lead_add', Object.fromEntries(new FormData(f))); } catch (err) { f.querySelector('[role=alert]').innerHTML = `<div class="alert err" style="margin-top:12px">${esc(err.message)}</div>`; return; }
      close(); toast('Contact ajouté'); await fait();
    }); });
  });
}

// ------------------------------------------------------------ première ligne : la date et la recherche

export const enTete = () => `<div class="jour"><span>${capitalize(dateFr(new Date(), { weekday: 'long', day: 'numeric', month: 'long' }))}</span>
  <button type="button" data-cherche aria-label="Rechercher"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM20 20l-4.5-4.5"/></svg></button></div>`;
export const brancheEnTete = (app) => app.querySelector('[data-cherche]').addEventListener('click', recherche);

/** Un client, un spectacle, un lieu ou un numéro, cherché dans les demandes, les devis, les contrats et les spectacles. */
function recherche() {
  modal(`<h3>Rechercher</h3><input type="search" aria-label="Client, spectacle, lieu ou numéro" placeholder="Client, spectacle, lieu, numéro" autocomplete="off"><div class="rows" aria-live="polite" style="margin-top:12px"></div>`, async (m) => {
    const champ = m.querySelector('input'), box = m.querySelector('.rows'); champ.focus(); let tout = null;
    const montre = () => {
      const mots = norm(champ.value).split(/\s+/).filter(Boolean); if (!mots.length) { box.innerHTML = ''; return; }
      if (!tout) { box.innerHTML = '<p class="note">Lecture en cours…</p>'; return; }
      const l = tout.filter(([, t, d, , x]) => { const s = norm([t, d, x].join(' ')); return mots.every((w) => s.includes(w)); });
      box.innerHTML = l.length ? l.slice(0, 20).map(([sorte, t, d, href]) => `<a href="${esc(href)}"><span class="when">${sorte}</span><span class="grow"><b>${esc(t)}</b><br><span class="note">${esc(d)}</span></span></a>`).join('')
        + (l.length > 20 ? `<p class="note">${l.length - 20} autres résultats : précisez votre recherche.</p>` : '') : '<p class="note">Rien trouvé.</p>';
    };
    champ.addEventListener('input', montre);
    try {
      const [L, Q, D, O] = await Promise.all([api('leads_list'), api('quotes_list'), api('overview'), api('offers_list')]);
      tout = [
        ...L.map((l) => ['Demande', l.org || l.name, quoi(l.offer_title, l.event_date, l.place), '#/affaires/contact', [l.name, l.email, l.phone].join(' ')]),
        ...Q.map((q) => ['Devis', q.data.org.nom || 'Client sans nom', `${q.number}. ${quoi(q.data.presta.titre, q.event_date)}`, `#/devis/${q.id}`, [q.data.org.representant, q.data.org.email, q.data.repr.lieuNom].join(' ')]),
        ...D.contracts.map((c) => ['Contrat', c.data.org?.nom || 'Sans organisateur', `${c.ref}. ${quoi(c.data.presta?.titre, computeDates(c.data).first)}`, `#/c/${c.id}`, [c.data.org?.representant, c.data.org?.email, c.data.repr?.lieuNom].join(' ')]),
        ...O.offers.map((o) => ['Spectacle', o.title, (o.categories || []).join(', '), `#/site/prestation/${o.id}`, '']),
      ];
      montre();
    } catch (e) { box.innerHTML = `<div class="alert err">${esc(e.message)}</div>`; }
  });
}
