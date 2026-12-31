// Devis côté gestion : brouillon pré-rempli depuis une demande, envoi, suivi de la réponse, contrat.

import { api } from './store.js?v=dev';
import { esc, addDays, dateFr, dateLongue, debounce, parseISO, toISO, todayISO } from './util.js?v=dev';
import { toast, modal, confirmBox, copyText, occupe, field, select, section, bindForm, bindDates, bindPreview } from './ui.js?v=dev';
import { ORG_TYPES, CHARGE, VHR } from './contract.js?v=dev';
import { devisHTML, telechargeDevis, montantLigne, totalDevis, prix, jourParis } from './devis.js?v=dev';
import { feuilleCout } from './dossier.js?v=dev';
import { offerToPresta, leadPayload, leadInfos, leadOpts } from './commercial.js?v=dev';

const LOGO = new URL('../img/logo.png', import.meta.url).toString();
const PAIEMENT = 'Aucun acompte. Vous réglez par virement dans les 30 jours qui suivent la représentation.';
/** État → libellé et couleur de la pastille. */
export const STATUTS = { brouillon: ['Brouillon', 'brouillon'], envoye: ['Envoyé', 'envoye'], expire: ['À mettre à jour', 'a_renvoyer'], accepte: ['Accepté', 'signe'], refuse: ['Sans suite', 'revoque'], annule: ['Retiré', 'revoque'] };
/** « 4 janvier », à l'heure de Paris. */
const jour = (iso) => dateFr(new Date(iso), { day: 'numeric', month: 'long', timeZone: 'Europe/Paris' });

/** Où en est un devis, en quelques phrases courtes. */
export function etatDevis(q) {
  const le = q.closed_at && `le ${jour(q.closed_at)}`;
  if (q.status === 'brouillon') return 'Pas encore envoyé.';
  if (q.status === 'expire') return `Il était valable jusqu'au ${dateLongue(parseISO(q.expires_on), { jour: false })} : votre client ne peut plus l'accepter.`;
  if (q.status === 'accepte') return `${q.signer_name ? `Accepté en ligne ${le} par ${[q.signer_name, q.signer_quality].filter(Boolean).join(', ')}.` : `Accord noté ${le}.`}${q.contract_id ? '' : ' Il reste à créer le contrat.'}`;
  if (q.status === 'refuse') return `Sans suite, ${le}.${q.reason ? ` Raison donnée : ${q.reason}` : ''}`;
  if (q.status === 'annule') return `Retiré ${le}.`;
  return [
    q.emailed_at ? `Envoyé le ${jour(q.emailed_at)}.` : `Lien créé le ${jour(q.sent_at)} : vous envoyez le lien vous-même.`,
    !q.views ? 'Pas encore ouvert.' : `Ouvert ${q.views > 1 ? `${q.views} fois, la dernière ` : ''}le ${jour(q.viewed_at)}.`,
    q.reminders ? `Relancé ${q.reminders > 1 ? `${q.reminders} fois, la dernière ` : ''}le ${jour(q.last_reminder_at)}.` : '',
    q.next_reminder ? `Relance automatique le ${jour(q.next_reminder)}.` : q.replied_at ? 'Relances arrêtées : le client a répondu.' : '',
  ].filter(Boolean).join(' ');
}

// ------------------------------------------------------------ nouveau devis

/** Ajoute un spectacle et sa ligne de prix. Le premier remplit la prestation, les suivants s'y ajoutent. */
function ajouteSpectacle(d, o, detail = '1 représentation', pu = null) {
  const x = o.extra || {}, p = offerToPresta(o), texte = x.accroche || p.presta.description, autre = Boolean(d.presta.titre);
  Object.assign(d.presta, autre ? {
    titre: `${d.presta.titre} + ${o.title}`,
    description: [d.presta.description, texte && `${o.title} : ${texte}`].filter(Boolean).join('\n\n'),
    intervenants: [...new Set([d.presta.intervenants, p.presta.intervenants].filter(Boolean))].join(', '),
  } : { ...p.presta, description: texte });
  if (p.duree) d.repr.duree = d.repr.duree ? `${d.repr.duree} ; ${o.title} : ${p.duree}` : p.duree;
  if (!autre) for (const k of ['sono', 'lumiere']) if (p[k]) d.repr[k] = p[k];
  d.lignes = [...d.lignes.filter((l) => l.titre || l.detail || l.pu), { titre: o.title, detail, qte: 1, pu: pu ?? (x.prix1 || p.prix || '') }];
}

/** Un mois pour répondre, sans dépasser la première date à venir. */
const validite = (d) => [toISO(addDays(new Date(), 30)), ...d.repr.dates.filter((x) => x >= todayISO())].sort()[0];

/** Contenu d'un nouveau devis. `l` : la demande reçue ; celles du créateur de devis donnent aussi les dates, les prix et les frais estimés. */
function donneesDevis(ctx, l, offers) {
  const de = l ? leadOpts(l, offers) : {}, p = l ? leadPayload(l) : {}, e = p.estimation;
  const { org, presta, repr, vhr } = ctx.contractData({ org: de.org, lieu: de.lieu, patch: de.patch });
  const d = { org, presta, repr, vhr, lignes: [], valable: '', paiement: PAIEMENT, note: '' };
  if (e) {
    const jours = Math.max(1, p.jours || 1);
    if (p.structure !== 'commune') org.ville = ''; // la commune demandée est celle du spectacle, pas forcément celle du client
    if (p.lieuPrecis) Object.assign(repr, { lieuNom: p.lieuPrecis, lieuAdresse: [p.commune?.cp, p.commune?.nom].filter(Boolean).join(' ') });
    repr.horaires = p.horaires || '';
    repr.nbRepresentations = jours * e.lignes.reduce((n, y) => n + y.reps, 0);
    if (!p.hebergementFourni) vhr.hebergement = e.lignes.some((y) => y.hebergement) ? 'inclus' : 'na';
    e.lignes.forEach((y) => ajouteSpectacle(d, offers.find((o) => o.id === y.id) || { title: y.titre },
      `${y.reps} représentation${y.reps > 1 ? 's' : ''}${jours > 1 ? ` par jour, ${jours} jours` : ''}`, y.prix ?? ''));
    const frais = [['voyage', 'route'], ['repas', 'repas'], ['hebergement', 'hébergement']].map(([k, nom]) => [nom, e.lignes.reduce((s, y) => s + (y[k] || 0), 0)]).filter(([, v]) => v);
    if (frais.length) d.lignes.push({ titre: `Frais de ${new Intl.ListFormat('fr').format(frais.map(([nom]) => nom))}`.replace('de hé', "d'hé"), detail: '', qte: 1, pu: Math.round(frais.reduce((s, [, v]) => s + v, 0)) });
  } else {
    if (de.offer) ajouteSpectacle(d, de.offer);
    if (parseISO(l?.event_date)) repr.dates = [l.event_date];
  }
  d.valable = validite(d);
  return d;
}

export async function nouveauDevis(ctx, lead = null) {
  const { offers } = await api('offers_list');
  const q = await api('quote_save', { leadId: lead?.id, data: donneesDevis(ctx, lead, offers) });
  window.location.hash = `#/devis/${q.id}`;
}

/** Devis de l'an prochain : même client, même spectacle et mêmes prix, aux dates de la prochaine édition. */
export async function devisSuivant(contrat, dates) {
  const { org, presta, repr, vhr, prix } = contrat.data, lignes = contrat.interne.lignes?.length ? contrat.interne.lignes : [{ titre: presta.titre, detail: '', qte: 1, pu: Number(prix.montant) || 0 }];
  const d = { org, presta, repr: { ...repr, dates }, vhr, lignes, paiement: PAIEMENT, note: '' }; d.valable = validite(d);
  window.location.hash = `#/devis/${(await api('quote_save', { data: d })).id}`;
}

/** Contrat rempli avec le devis accepté, puis relié à lui. */
export function contratDepuisDevis(q, ctx) {
  const { org, presta, repr, vhr, paiement, note } = q.data;
  return ctx.createContractFrom({
    org, campagne: q.campaign,
    patch: (c) => {
      Object.assign(c.presta, presta); Object.assign(c.repr, repr); Object.assign(c.vhr, vhr); c.prix.montant = q.total;
      // la qualité indiquée ne vaut que pour la personne qui a donné l'accord
      if (q.signer_name && [undefined, '', q.signer_name].includes(c.org.representant)) Object.assign(c.org, { representant: q.signer_name, qualite: c.org.qualite || q.signer_quality || '' });
      c.clausesParticulieres = [`Devis n° ${q.number}${q.version > 1 ? `, version ${q.version},` : ''} accepté le ${jourParis(q.closed_at)}.`, paiement !== PAIEMENT && paiement, note].filter(Boolean).join('\n\n');
    },
    avant: (c) => api('quote_contract', { id: q.id, contractId: c.id }),
  });
}

// ------------------------------------------------------------ un devis : saisie, ou suivi une fois envoyé

export async function viewDevis(id, ctx) {
  const app = document.getElementById('app'), q = await api('quote_get', { id }), saisie = q.status === 'brouillon', [etat, couleur] = STATUTS[q.status];
  const logo = q.company.logo || LOGO, vue = () => ({ ...q, signer: { name: q.signer_name, quality: q.signer_quality } });
  const demande = q.lead ? `<details class="card demande" ${saisie ? 'open' : ''}><summary>La demande reçue</summary><div class="card-body">${leadInfos(q.lead)}</div></details>` : '';
  app.innerHTML = `
    <div class="editor-head"><a class="btn small" href="#/affaires/devis">‹ Affaires</a><h1>Devis ${esc(q.number)}${q.version > 1 ? `, version ${q.version}` : ''}</h1>
      <span class="badge ${couleur}">${etat}</span><span class="spacer"></span><span class="savestate" id="saveState" role="status"></span></div>
    <div class="editor">
      <div>${saisie ? demande : ''}<div id="corps"></div><div id="dossier"></div>${saisie ? '' : demande}</div>
      <div class="preview-pane" id="previewPane" tabindex="0" role="region" aria-label="Aperçu du devis"><button class="btn preview-close only-mobile" id="closePreview">✕ Fermer</button><div id="preview"></div></div>
    </div>
    <div class="actionbar"><button class="btn only-mobile" id="openPreview">Aperçu</button><button class="btn" id="pdf">PDF</button>${saisie ? '<button class="btn gold" id="send">Envoyer le devis</button>' : ''}</div>`;
  const page = app.querySelector('#preview'), apercu = () => { page.innerHTML = devisHTML(vue(), logo); coutAJour(); };
  let coutAJour = () => {};
  bindPreview(app, apercu);
  app.querySelector('#pdf').addEventListener('click', (e) => occupe(e.currentTarget, () => telechargeDevis(vue(), logo)));
  await (saisie ? editeur : suivi)(app.querySelector('#corps'), q, ctx, apercu);
  apercu();
  const distance = q.lead && leadPayload(q.lead).estimation?.lignes.map((x) => x.distance || 0);
  coutAJour = await feuilleCout(app.querySelector('#dossier'), { table: 'quotes', id: q.id, interne: q.interne, data: q.data, prix: () => totalDevis(q.data.lignes), distance: distance?.length ? Math.max(...distance) || null : null });
}

async function editeur(corps, q, ctx, apercu) {
  const d = q.data, [{ offers }, clients] = await Promise.all([api('offers_list'), ctx.pastOrgs()]);
  const vide = () => ({ titre: '', detail: '', qte: 1, pu: '' });
  d.lignes = d.lignes.length ? d.lignes.map((l) => ({ ...l, pu: l.pu || '' })) : [vide()]; // un prix pas encore saisi reste une case vide
  corps.innerHTML = `<form id="form" autocomplete="off">
    ${section(1, 'Client', `
      <div class="seg" style="margin-bottom:12px">${Object.entries(ORG_TYPES).map(([k, v]) => `<label><input type="radio" name="orgtype" value="${k}" data-path="org.type"><span>${esc(v)}</span></label>`).join('')}</div>
      <div class="grid">
        ${field('org.nom', 'Nom du client', { full: true, hint: 'déjà un contrat avec lui ? Choisissez-le : ses coordonnées sont reprises', attrs: 'list="clients"' })}
        <datalist id="clients">${clients.map((o) => `<option value="${esc(o.nom)}">`).join('')}</datalist>
        ${field('org.representant', 'Représenté par', { ph: 'Prénom et nom' })}${field('org.qualite', 'Qualité', { ph: 'Maire, présidente, responsable du CSE' })}
        ${field('org.email', 'E-mail', { type: 'email' })}${field('org.telephone', 'Téléphone', { type: 'tel' })}
        ${field('org.adresse', 'Adresse', { full: true })}${field('org.cp', 'Code postal', { attrs: 'inputmode="numeric"' })}${field('org.ville', 'Ville')}
        ${field('org.siret', 'SIRET', { hint: 'facultatif', attrs: 'inputmode="numeric"' })}
      </div>`, !d.org.nom || !d.org.email)}
    ${section(2, 'Spectacle et date', `<div class="grid">
        <label class="f full">Ajouter un spectacle du catalogue <span class="hint">avec sa description et sa ligne de prix</span>
          <select id="fromCatalogue"><option value="">Choisir un spectacle</option>${offers.filter((o) => !o.hidden).map((o) => `<option value="${esc(o.id)}">${esc(o.title)}</option>`).join('')}</select></label>
        ${field('presta.titre', 'Titre', { full: true })}
        ${field('presta.description', 'Description', { type: 'textarea', full: true, hint: 'visible par votre client' })}
        ${field('presta.intervenants', 'Interprété par', { full: true, hint: "interne : votre client ne le voit pas sur le devis" })}
        <div class="f full"><span>Dates</span><div class="dates" id="dates"></div><button type="button" class="btn small" id="addDate">Ajouter une date</button></div>
        ${field('repr.lieuNom', 'Lieu')}${field('repr.lieuAdresse', 'Adresse du lieu')}
        ${field('repr.horaires', 'Horaires')}${field('repr.duree', 'Durée')}
        ${field('repr.nbRepresentations', 'Nombre de représentations', { type: 'number', attrs: 'min="1" inputmode="numeric"' })}
      </div>`, !d.presta.titre || !d.repr.dates[0])}
    ${section(3, 'Prix', `<div id="lignes"></div>
      <button type="button" class="btn small" id="addLigne">Ajouter une ligne</button> <span class="note">Une remise : mettez un prix négatif.</span>
      <p class="total"><span>Total</span><output id="total"></output></p><p class="note">${esc(ctx.settings.mentionTVA)}</p>
      <div class="grid">${field('valable', "Valable jusqu'au", { type: 'date' })}</div>`, true)}
    ${section(4, 'Conditions', `<div class="grid">
        ${select('vhr.transport', 'Transport', VHR)}${select('vhr.repas', 'Repas', VHR)}${select('vhr.hebergement', 'Hébergement', VHR)}
        ${select('repr.sono', 'Sonorisation', CHARGE)}${select('repr.lumiere', 'Lumière', CHARGE)}
        ${field('vhr.precisions', 'Précisions', { full: true, ph: 'Nombre de repas, régimes, chambres' })}
        ${field('paiement', 'Paiement', { type: 'textarea', full: true })}
        ${field('note', 'Message au client', { type: 'textarea', full: true, hint: 'facultatif, affiché sur le devis' })}
      </div>`)}
  </form><button class="btn small danger" id="suppr">Supprimer ce brouillon</button>`;
  const $ = (s) => corps.querySelector(s), form = $('#form'), badge = document.querySelector('#saveState');

  // --- enregistrement automatique, un envoi après l'autre : une réponse lente ne recouvre jamais une saisie plus récente
  let file = Promise.resolve(), sale = false;
  const dit = (t) => { if (badge.isConnected) badge.textContent = t; else if (sale) toast(t); };
  const enregistre = () => {
    if (!sale) return file;
    sale = false;
    file = file.then(() => api('quote_save', { id: q.id, data: d })).then((r) => { Object.assign(q, r, { data: d }); dit(`Enregistré à ${new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`); }, (e) => { sale = true; dit(`⚠ Non enregistré : ${e.message}`); });
    return file;
  };
  const pret = async () => { await enregistre(); if (sale) throw new Error("Le devis n'est pas enregistré : vérifiez votre connexion, puis réessayez."); };
  const bientot = debounce(enregistre, 600), apercuBientot = debounce(apercu, 250);
  const change = () => { sale = true; dit('Enregistrement…'); montants(); apercuBientot(); bientot(); };

  // --- champs, dates et lignes de prix
  const remplit = bindForm(form, d, (path, v) => {
    const connu = path === 'org.nom' && clients.find((o) => o.nom === v);
    if (connu) { Object.assign(d.org, Object.fromEntries(Object.entries(connu).filter(([, x]) => x))); remplit(); toast('Coordonnées du client reprises'); }
    change();
  });
  const dates = bindDates($('#dates'), $('#addDate'), d, change);
  function montants() {
    d.lignes.forEach((l, i) => { $(`[data-montant="${i}"]`).textContent = prix(montantLigne(l)); });
    $('#total').textContent = prix(totalDevis(d.lignes));
  }
  function lignes() {
    $('#lignes').innerHTML = d.lignes.map((l, i) => `<div class="ligne" role="group" aria-label="Ligne ${i + 1}">
      <div class="ligne-titre">${field(`lignes.${i}.titre`, 'Libellé')}<button type="button" class="btn" data-retire="${i}" aria-label="Retirer la ligne ${i + 1}">✕</button></div>
      ${field(`lignes.${i}.detail`, 'Détail', { hint: 'facultatif' })}
      <div class="ligne-prix">${field(`lignes.${i}.qte`, 'Quantité', { type: 'number', attrs: 'min="0" step="any" inputmode="decimal"' })}${field(`lignes.${i}.pu`, 'Prix unitaire (€)', { type: 'number', attrs: 'step="0.01"' })}<output data-montant="${i}"></output></div>
    </div>`).join('');
    remplit(); montants();
  }
  $('#lignes').addEventListener('click', (e) => {
    const b = e.target.closest('[data-retire]'); if (!b) return;
    d.lignes.splice(+b.dataset.retire, 1); lignes(); change(); $('#addLigne').focus();
  });
  $('#addLigne').addEventListener('click', () => { d.lignes.push(vide()); lignes(); change(); $('.ligne:last-child input').focus(); });
  $('#fromCatalogue').addEventListener('change', (e) => {
    ajouteSpectacle(d, offers.find((o) => o.id === e.target.value)); lignes(); change(); e.target.value = '';
    toast('Spectacle ajouté, avec sa ligne de prix');
  });

  $('#suppr').addEventListener('click', async (e) => {
    const b = e.currentTarget;
    if (!(await confirmBox(`Supprimer ce brouillon ?${q.version > 1 ? ' Le lien déjà envoyé à votre client ne marchera plus.' : ''}`, 'Supprimer'))) return;
    await occupe(b, async () => { sale = false; await file; await api('quote_delete', { id: q.id }); window.location.hash = '#/affaires'; });
  });

  // --- envoi
  document.querySelector('#send').addEventListener('click', (e) => occupe(e.currentTarget, async () => {
    await pret();
    if (q.manque.length) { modal(`<h3>Avant l'envoi</h3><div class="alert warn"><ul>${q.manque.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div><button class="btn" data-close>Compléter</button>`); return; }
    const r = await api('mail_get').catch(() => null), auto = Boolean(r?.smtp?.configured), zero = d.lignes.filter((l) => l.titre && !montantLigne(l));
    modal(`<h3>Envoyer le devis</h3><form class="dv-form">
      ${zero.length ? `<div class="alert warn">${zero.map((l) => esc(l.titre)).join(', ')} : le prix est de 0 €. Est-ce voulu ?</div>` : ''}
      ${auto ? `<label class="f">E-mail du client<input type="email" name="email" required value="${esc(d.org.email)}"></label>
        <label class="f">Objet<input name="subject" value="${esc(q.mail.subject)}"></label>
        <label class="f">Message <span class="hint">{lien} devient le bouton « Lire le devis et répondre »</span><textarea name="text" rows="11">${esc(q.mail.text)}</textarea></label>
        <label class="check"><input type="checkbox" name="copy" checked> M'envoyer une copie</label>
        <p class="note">${r.reminders.actif ? 'Sans réponse, deux relances partent toutes seules, 3 jours puis 10 jours après. Elles s\'arrêtent dès que votre client répond sur la page du devis, ou quand vous touchez « Il a répondu ».' : 'Les relances automatiques sont coupées dans vos réglages.'}</p>`
    : '<div class="alert info">Votre boîte e-mail n\'est pas reliée à l\'outil (Réglages, E-mails et relances). Vous pouvez créer le lien et l\'envoyer vous-même.</div>'}
      <div role="alert"></div>
      ${auto ? '<button class="btn gold" type="submit">Envoyer par e-mail</button>' : ''}<button type="button" class="btn ${auto ? '' : 'gold'}" data-lien>Créer le lien, je l'envoie moi-même</button><button type="button" class="btn" data-close>Retour</button></form>`, (m, close) => {
      const f = m.querySelector('form');
      const envoie = (btn, email) => occupe(btn, async () => {
        const x = Object.fromEntries(new FormData(f));
        try {
          if (email && x.email !== d.org.email) { d.org.email = x.email; remplit(); change(); await pret(); }
          await api('quote_send', { id: q.id, email, copy: 'copy' in x, subject: x.subject, text: x.text });
        } catch (err) { f.querySelector('[role=alert]').innerHTML = `<div class="alert err">${esc(err.message)}</div>`; return; }
        close(); toast(email ? 'Devis envoyé' : 'Lien créé'); await viewDevis(q.id, ctx);
      });
      f.addEventListener('submit', (ev) => { ev.preventDefault(); envoie(f.querySelector('[type=submit]'), true); });
      m.querySelector('[data-lien]').addEventListener('click', (ev) => envoie(ev.currentTarget, false));
    });
  }));

  dates(); lignes();
  if (!d.valable || d.valable < todayISO()) { d.valable = validite(d); remplit(); change(); } // devis repris après sa date de validité
}

const CONFIRME = {
  accepte: ["Votre client vous a donné son accord par téléphone ou par e-mail ? Le devis passe en « accepté » et ne change plus. Aucun e-mail ne part.", "Noter l'accord"],
  refuse: ["Votre client ne donne pas suite ? Les relances s'arrêtent. Vous pourrez reprendre ce devis plus tard.", 'Classer sans suite'],
  annule: ["Retirer ce devis ? Votre client ne pourra plus l'ouvrir.", 'Retirer le devis'],
};
const JOURNAL = { envoi: 'Devis envoyé', relance: 'Relance envoyée', confirmation: "Confirmation de l'accord envoyée" };

function suivi(corps, q, ctx) {
  const { org } = q.data, ouvert = ['envoye', 'expire'].includes(q.status), clos = ['refuse', 'annule'].includes(q.status);
  const ecrire = (sujet, texte) => `mailto:${encodeURIComponent(org.email)}?subject=${encodeURIComponent(sujet)}&body=${encodeURIComponent(texte)}`;
  const joindre = [
    org.telephone && `<a class="btn" href="tel:${esc(org.telephone.replace(/[^\d+]/g, ''))}">Appeler</a>`,
    org.email && `<a class="btn" href="${esc(ecrire(q.mail.subject, q.emailed_at ? '' : q.mail.text.replace('{lien}', q.url)))}">Écrire</a>`,
  ];
  const marque = (what, texte) => `<button class="btn" data-mark="${what}">${texte}</button>`;
  const duo = (...b) => (b.some(Boolean) ? `<div class="duo">${b.filter(Boolean).join('')}</div>` : '');
  const journal = [...q.emails.filter((e) => JOURNAL[e.kind]).map((e) => [e.at, `${JOURNAL[e.kind]} à ${e.to_addr}${e.ok ? '' : ` : échec, ${e.error}`}`]), ...q.messages.map((m) => [m.created_at, `Le client : « ${m.message} »`])]
    .sort((a, b) => b[0].localeCompare(a[0]));
  corps.innerHTML = `<div class="card" id="suivi"><div class="card-body" style="padding-top:14px">
    ${q.questions.length ? `<div class="change">${q.questions.map((m) => `<b>Question du ${jour(m.created_at)}</b>\n${esc(m.message)}`).join('\n\n')}</div>
      ${duo(org.email && `<a class="btn gold" href="${esc(ecrire(`Votre question sur le devis ${q.number}`, `Bonjour${org.representant ? ` ${org.representant}` : ''},\n\n\n\nVotre devis : ${q.url}`))}">Répondre</a>`, marque('traite', "J'ai répondu"))}` : ''}
    <p>${esc(etatDevis(q))}</p>
    ${q.status !== 'accepte' ? '' : q.contract_id ? `<a class="btn gold" id="contrat" href="#/c/${esc(q.contract_id)}">Ouvrir le contrat</a>` : '<button class="btn gold" id="contrat">Créer le contrat</button>'}
    ${q.status === 'expire' ? '<button class="btn gold" id="modifier">Mettre à jour</button>' : clos ? '<button class="btn gold" id="modifier">Reprendre ce devis</button>' : ''}
    ${duo(...joindre)}
    ${q.status === 'envoye' && q.emailed_at ? duo(!q.replied_at ? marque('repondu', 'Il a répondu') : q.reminders < 2 && marque('relancer', 'Reprendre les relances'), '<button class="btn" id="modifier">Modifier le devis</button>') : q.status === 'envoye' ? duo('<button class="btn" id="modifier">Modifier le devis</button>') : ''}
    ${ouvert ? duo(marque('accepte', 'Il accepte'), marque('refuse', 'Sans suite')) : ''}
    ${ouvert ? `<div class="linkbox"><input readonly value="${esc(q.url)}" aria-label="Lien du devis"><button class="btn" id="copier" aria-label="Copier le lien">Copier</button></div>` : ''}
    <div class="row">${clos ? '<button class="btn small danger" id="suppr">Supprimer</button>' : `<a class="btn small" href="${esc(q.url.replace('#', '?apercu#'))}" target="_blank" rel="noopener">Voir comme le client</a>`}${ouvert || (q.status === 'accepte' && !q.contract_id) ? '<button class="btn small danger" data-mark="annule">Retirer ce devis</button>' : ''}</div>
    ${journal.length ? `<details><summary class="note">Historique</summary><div class="sig-panel">${journal.map(([at, t]) => `<div class="req">${jour(at)} : ${esc(t)}</div>`).join('')}</div></details>` : ''}
  </div></div>`;
  const $ = (s) => corps.querySelector(s), redessine = () => viewDevis(q.id, ctx);
  corps.querySelectorAll('[data-mark]').forEach((b) => b.addEventListener('click', async () => {
    const c = CONFIRME[b.dataset.mark]; if (c && !(await confirmBox(...c))) return;
    await occupe(b, async () => { await api('quote_mark', { id: q.id, what: b.dataset.mark }); await redessine(); });
  }));
  $('#modifier')?.addEventListener('click', async (e) => {
    const b = e.currentTarget;
    if (q.status === 'envoye' && !(await confirmBox("Modifier ce devis ? Votre client ne pourra plus l'accepter tant que vous n'aurez pas envoyé la nouvelle version. Le lien reste le même.", 'Modifier'))) return;
    await occupe(b, async () => { await api('quote_reopen', { id: q.id }); await redessine(); });
  });
  $('#suppr')?.addEventListener('click', async (e) => {
    const b = e.currentTarget; if (!(await confirmBox('Supprimer définitivement ce devis ?', 'Supprimer'))) return;
    await occupe(b, async () => { await api('quote_delete', { id: q.id }); window.location.hash = '#/affaires'; });
  });
  $('#copier')?.addEventListener('click', () => copyText(q.url));
  $('button#contrat')?.addEventListener('click', (e) => occupe(e.currentTarget, () => contratDepuisDevis(q, ctx)));
}
