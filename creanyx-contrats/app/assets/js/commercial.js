// Outils commerciaux : qui contacter cette semaine, calendrier de conseils, mailings, espaces programmateurs, contenu des demandes reçues,
// prestations importées du site et coffre-fort administratif.

import { api } from './store.js?v=dev';
import { esc, euros, dateCourte, dateFr, capitalize, parseISO, toISO, todayISO, MOIS } from './util.js?v=dev';
import { toast, modal, confirmBox, copyText } from './ui.js?v=dev';
import { computeDates } from './contract.js?v=dev';
import { tabCompagnies } from './suite.js?v=dev';

const app = () => document.getElementById('app');
const DAY = 864e5;
const CONF = { source: ['Sourcé', 'signe'], pratique: ['Usage du secteur', 'envoye'], estimation: ['Estimation', 'brouillon'] };
const KIND_ICON = { spectacle: '🎭', pyrotechnie: '🎆', costumes: '🧵', autre: '✨' };
const fmtD = (iso) => (iso ? dateFr(new Date(iso), { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const fmtDT = (iso) => (iso ? new Date(iso).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }) : '—');
const plural = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`;
export const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const docUrl = (id) => `../doc.php?d=${encodeURIComponent(id)}`;

let adviceCache = null;
async function advice() { return (adviceCache ||= await api('advice_get')); }

// ------------------------------------------------------------ chances de réussite

const ETAPES = { reponse: 'Réponse au mailing (avec relance)', devis: 'Demande de devis, si réponse', signature: 'Signature, si devis' };
const pct = (x, d = 0) => `${(x * 100).toLocaleString('fr-FR', { maximumFractionDigits: d, minimumFractionDigits: d })} %`;
/** Nombre de structures contactées par mailing (réglable dans l'onglet Chances). */
export function chancesN() { const n = parseInt(localStorage.getItem('crx_chancesN') || '', 10); return n > 0 && n < 100000 ? n : 100; }
/** Probabilité d'obtenir au moins un contrat en contactant n structures. */
export const auMoinsUn = (p, n) => 1 - (1 - p) ** n;
const niveau = (x) => (x >= 0.5 ? 'signe' : x >= 0.3 ? 'envoye' : 'a_renvoyer');
function srcLink(A, k) {
  const s = A.chances?.sources?.[k] || A.sources?.[k];
  return s ? `<a href="${esc(s[1])}" target="_blank" rel="noopener">${esc(s[0])}</a>` : '';
}
function chanceBadge(c, n = chancesN()) {
  if (!c) return '';
  const x = auMoinsUn(c.p, n);
  return `<span class="badge chance ${niveau(x)}" title="Chances d'obtenir au moins un contrat en contactant ${n} structures">🎯 ${pct(x)}</span>`;
}
/** Explication détaillée et sourcée du pourcentage d'un conseil. */
function chanceDetail(c, A, n = chancesN()) {
  const F = A.chances.facteurs;
  const x = auMoinsUn(c.p, n);
  const lo = auMoinsUn(c.bas, n); const hi = auMoinsUn(c.haut, n);
  const par = c.p > 0 ? Math.round(1 / c.p) : null;
  return `<details class="chance-detail"><summary><b>${pct(x)}</b> de chances de signer au moins un contrat pour ${n} structures contactées
      <span class="note">(fourchette ${pct(lo)} – ${pct(hi)})</span></summary>
    <p class="note">Soit <b>${pct(c.p, 2)}</b> par structure contactée : environ <b>1 contrat pour ${par ? par.toLocaleString('fr-FR') : '—'} structures</b>.
      Chiffre d'affaires espéré pour ${n} contacts : ≈ ${euros(Math.round(c.p * n * c.panier))} (contrat moyen estimé ${euros(c.panier)}).
      ${c.n ? `Marché : ${c.n.toLocaleString('fr-FR')} structures en France.` : ''}</p>
    <table class="plain"><tr><th>Étape</th><th class="n">Modèle</th><th class="n">Retenu</th></tr>
      ${Object.entries(ETAPES).map(([k, l]) => `<tr><td>${l}</td><td class="n">${pct(c.etapes[k].modele, 1)}</td><td class="n">${pct(c.etapes[k].valeur, 1)}</td></tr>`).join('')}</table>
    ${c.obs ? `<p class="note">✔ Recalé sur vos ${c.obs.campagnes} campagne(s) : ${c.obs.envoyes} contactés, ${c.obs.reponses} réponses, ${c.obs.devis} devis, ${c.obs.contrats} contrats.</p>`
    : `<p class="note">Aucun résultat saisi pour ce conseil : estimation du modèle${c.calibre ? ', recalée sur l\'ensemble de vos campagnes' : ''}. Saisissez vos résultats dans l'onglet <a href="#/commercial/chances">Chances</a> pour l'affiner.</p>`}
    <p class="note"><b>Facteurs (1 à 5, 3 = neutre) :</b> ${Object.entries(F).map(([k, f]) => `${esc(f.label)} <b>${String(c.notes[k]).replace('.', ',')}</b>`).join(' · ')}</p>
    ${c.arg ? `<p class="note"><b>Particularité :</b> ${esc(c.arg)}</p>` : ''}
    <p class="note"><b>Sources :</b><br>${c.sources.map((k) => srcLink(A, k)).filter(Boolean).join('<br>')}</p>
  </details>`;
}

// ------------------------------------------------------------ calculs partagés

/** Prestations du catalogue qui correspondent aux thèmes d'un conseil. */
export function matchOffers(action, offers, max = 6) {
  const tags = (action.tags || []).map(norm);
  return offers.filter((o) => !o.hidden && !o.extra?.siteMissing).map((o) => {
    let score = 0;
    if (tags.includes('pyrotechnie') && o.kind === 'pyrotechnie') score += 3;
    if (tags.includes('costumes') && o.kind === 'costumes') score += 3;
    (o.categories || []).forEach((c) => { const i = tags.indexOf(norm(c)); if (i >= 0) score += 2 - i * 0.1; });
    return { o, score };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, max).map((x) => x.o);
}

/** Année de l'événement visé, vue depuis le mois consulté. */
function eventYear(action, month) {
  const now = new Date(); const cm = now.getMonth() + 1;
  const refY = now.getFullYear() + (month < cm ? 1 : 0);
  if (action.anneeSuivante) return refY + 1;
  if (!action.evt) return refY;
  return action.evt < month ? refY + 1 : refY;
}
/** Date limite d'un conseil pour la fenêtre d'envoi affichée (mois `month`), ou null. */
export function limitDate(action, month) {
  const L = action.limite; if (!L) return null;
  const now = new Date(); const cm = now.getMonth() + 1;
  const y = now.getFullYear() + (month < cm ? 1 : 0);
  if (!L.m) return new Date(y, month, 0, 23, 59);
  return new Date(L.m < month ? y + 1 : y, L.m - 1, L.j, 23, 59);
}
const fmtLong = (d) => dateFr(d, { day: 'numeric', month: 'long', year: 'numeric' });
const fmtShort = (d) => dateFr(d, { day: 'numeric', month: 'short' });
function daysLeft(d, now = new Date()) { return Math.ceil((d - now) / DAY); }
function deadlineLine(a, A, month) {
  const d = limitDate(a, month); if (!d) return '';
  const n = daysLeft(d); const L = a.limite;
  const [cl, cc] = CONF[L.conf] || CONF.estimation;
  const when = n < 0 ? 'date dépassée : la plupart des décisions sont prises' : n === 0 ? 'aujourd\'hui' : `dans ${n} jour${n > 1 ? 's' : ''}`;
  return `<div class="deadline ${n < 0 ? 'late' : n <= 30 ? 'soon' : ''}">⏰ <b>À envoyer avant le ${fmtLong(d)}</b> <span class="note">(${when})</span> <span class="badge ${cc}">${cl}</span>
    <br><span class="note">${esc(L.pourquoi)}${L.sources.length ? ` · ${L.sources.map((k) => (A.sources[k] ? `<a href="${esc(A.sources[k][1])}" target="_blank" rel="noopener">${esc(A.sources[k][0].split(' – ').pop())}</a>` : '')).filter(Boolean).join(' · ')}` : ''}</span></div>`;
}
function signature(settings) {
  return [settings.president, settings.raisonSociale, settings.telephone, settings.email, settings.site].filter(Boolean).join('\n');
}
const fill = (t, v) => String(t || '').replace(/\{(\w+)\}/g, (m, k) => (v[k] !== undefined ? v[k] : m));

/** Type de client deviné d'après le nom de l'organisateur (modifiable). */
const GUESS = [
  [/^(mairie|commune|ville)\b/i, 'mairie'], [/communaut[ée] (de communes|d'agglom)|agglom[ée]ration|m[ée]tropole/i, 'interco'],
  [/comit[ée] des f[êe]tes/i, 'comite_fetes'], [/\b(cse|comit[ée] (social|d'entreprise))\b/i, 'cse'], [/office de tourisme/i, 'office_tourisme'],
  [/m[ée]diath[èe]que|biblioth[èe]que/i, 'mediatheque'], [/\bmjc\b|centre social/i, 'mjc'], [/th[ée][âa]tre|sc[èe]ne nationale/i, 'theatre'],
  [/festival/i, 'festival'], [/ch[âa]teau/i, 'chateau'], [/mus[ée]e/i, 'musee'], [/[ée]cole|\bape\b|parents d'[ée]l[èe]ves/i, 'ecole'],
  [/camping|village vacances|centre de vacances/i, 'camping'], [/ehpad|maison de retraite|r[ée]sidence seniors?/i, 'ehpad'],
  [/centre commercial|galerie/i, 'centre_commercial'], [/union commerciale|commer[çc]ants/i, 'union_commerciale'], [/cr[èe]che|petite enfance/i, 'creche'],
  [/universit[ée]|\bbde\b|grande [ée]cole/i, 'universite'], [/parc/i, 'parc_loisirs'], [/h[ôo]tel/i, 'hotel_luxe'], [/restaurant|brasserie/i, 'restaurant'],
];
export function guessSegment(name) { const n = String(name || ''); const hit = GUESS.find(([re]) => re.test(n)); return hit ? hit[1] : ''; }

/** Prestation du site → champs du contrat. */
export function offerToPresta(o) {
  const x = o.extra || {};
  const desc = (x.texte || o.summary || '').split(/\n\s*\n/).filter((p) => !p.startsWith('▸')).slice(0, 2).join('\n\n').slice(0, 900);
  return {
    presta: { titre: o.title, nature: x.nature || 'spectacle', genre: x.genre || (o.categories || []).join(', '), intervenants: x.intervenants || '', description: desc, offerId: o.id },
    duree: x.duree || '', sono: x.sono || '', lumiere: x.lumiere || '', prix: Number(x.prixDes) || 0,
  };
}

/** Statistiques par type de client, depuis les contrats signés (indicatives). */
function ownStats(contracts, requests, segments, computeDates) {
  const signedAt = {};
  requests.filter((r) => r.status === 'signe' && r.kind !== 'avenant').forEach((r) => { if (!signedAt[r.contract_id] || r.signed_at < signedAt[r.contract_id]) signedAt[r.contract_id] = r.signed_at; });
  const by = {}; let noSeg = 0;
  contracts.filter((c) => !c.is_test && signedAt[c.id]).forEach((c) => {
    const first = computeDates(c.data).first; if (!first) return;
    const seg = c.data.org?.segment;
    if (!seg) { noSeg += 1; return; }
    const lead = Math.round((first - new Date(signedAt[c.id])) / DAY);
    (by[seg] ||= []).push(lead);
  });
  const rows = Object.entries(by).map(([k, leads]) => {
    const normal = leads.filter((l) => l >= 30).sort((a, b) => a - b);
    const med = normal.length ? normal[Math.floor((normal.length - 1) / 2)] : null;
    return { k, label: segments[k]?.label || k, n: leads.length, med, last: leads.length - normal.length };
  }).sort((a, b) => b.n - a.n);
  return { rows, noSeg };
}

/** Clients dont la date anniversaire approche (dans 1 à 6 mois) et qui n'ont pas reprogrammé. */
function toRecontact(contracts, requests, computeDates, now = new Date()) {
  const signed = new Set(requests.filter((r) => r.status === 'signe').map((r) => r.contract_id));
  const today = new Date(now); today.setHours(12, 0, 0, 0);
  const byOrg = {};
  contracts.filter((c) => !c.is_test && signed.has(c.id) && c.data.org?.nom).forEach((c) => {
    const first = computeDates(c.data).first; if (!first) return;
    (byOrg[norm(c.data.org.nom)] ||= []).push({ c, first });
  });
  const out = [];
  Object.values(byOrg).forEach((list) => {
    list.sort((a, b) => b.first - a.first);
    const last = list[0];
    const anniv = new Date(last.first); anniv.setFullYear(anniv.getFullYear() + 1);
    const days = Math.round((anniv - today) / DAY);
    if (days >= 30 && days <= 180) out.push({ ...last, anniv, days });
  });
  return out.sort((a, b) => a.anniv - b.anniv);
}

// ------------------------------------------------------------ cette semaine : quoi envoyer, à qui, quand

const nb = (n) => Number(n || 0).toLocaleString('fr-FR');
/** Première année du calendrier d'envoi : aucune étape n'est « en retard » avant. */
const CALENDRIER_DEPUIS = 2027;

/** En dessous, trop peu de visites pour savoir si une liste est partie. */
const PETITE_LISTE = 500;

/**
 * Calendrier d'envoi daté. Une étape en retard reste affichée jusqu'à la date limite du conseil ou, s'il n'en a pas, pendant un mois ; une semaine pour une petite liste.
 * Elle est faite quand ses liens ont reçu assez de visites depuis le début de la période (0,5 % de la liste, 3 au moins),
 * ou quand un envoi de la même liste (ou du même conseil, s'il a été noté à la main) a eu lieu, au plus tôt 100 jours avant.
 * `visites` : [{ code, day, n }].
 */
export function etapes(A, campagnes, now = new Date(), visites = []) {
  const listeDe = (c) => /^\d{4}-\d\d-\d\d – (.+)$/.exec(c.note || '')?.[1];
  const toutes = A.calendrier.map((e) => {
    const a = A.actions.find((x) => x.id === e.action); const L = a.limite;
    for (let y = Math.max(now.getFullYear() - 1, CALENDRIER_DEPUIS); ; y += 1) {
      const du = parseISO(`${y}-${e.du}`); const au = parseISO(`${y}-${e.au}`);
      const limite = L?.m ? new Date(L.m < du.getMonth() + 1 ? y + 1 : y, L.m - 1, L.j, 12) : new Date(+au + 30 * DAY);
      const fin = limite > au ? limite : au;
      if (fin >= now - DAY / 2) {
        // Même message envoyé juste avant à une autre liste : ses visites tardives ne prouvent rien tant que la période n'est pas finie.
        const bis = A.calendrier.some((o) => o.action === e.action && o.du < e.du && parseISO(`${y}-${o.au}`) > du - 30 * DAY);
        const vues = visites.reduce((t, v) => t + (v.code === e.action && parseISO(v.day) >= du - (bis ? 0 : 3) * DAY ? +v.n : 0), 0);
        const fait = (vues >= Math.max(3, e.n / 200) && (!bis || now > au))
          || campagnes.some((c) => c.action_id === e.action && (listeDe(c) ?? e.liste) === e.liste && parseISO(c.sent_on) > du - 100 * DAY && parseISO(c.sent_on) <= fin);
        return { ...e, a, du, au, fin, fait, fichier: `${y}-${e.du} – ${e.liste}` };
      }
    }
  }).sort((x, y) => x.du - y.du);
  const cours = toutes.filter((e) => !e.fait && e.du - now < 3 * DAY && (e.n >= PETITE_LISTE || now - e.au < 8 * DAY));
  return {
    toutes, suite: toutes.filter((e) => !e.fait && e.du - now >= 3 * DAY),
    // Parcs, campings et comités sont prévus deux fois par an : une seule fois à l'écran.
    cours: cours.filter((e) => !cours.some((o) => o.liste === e.liste && o.du > e.du)),
  };
}

/** Marchés publics encore ouverts, à décider dans les trois semaines. */
const marchesOuverts = (avis, now) => avis.filter((a) => a.status !== 'ignore' && a.date_limite).map((a) => ({ ...a, j: daysLeft(new Date(a.date_limite), now) }))
  .filter((a) => a.j >= 0 && a.j <= 21).sort((x, y) => x.j - y.j);
const groupesPrets = (R) => Object.entries(R.groupes).map(([k, g]) => ({ ...g, k, ...(R.n[k]?.pret || { n: 0 }) })).filter((g) => g.n);
const prete = (n) => `${nb(n)} ${n > 1 ? 'adresses prêtes' : 'adresse prête'}`;
export const dans = (n) => (n <= 0 ? 'aujourd\'hui' : n === 1 ? 'demain' : `dans ${n} jours`);
/** Comment joindre quelqu'un : l'appeler, sinon lui écrire, sinon `ouvrir`. */
export const joindre = ({ telephone, email }, sujet, ouvrir = null) => (telephone ? ['Appeler', `tel:${telephone.replace(/[^\d+]/g, '')}`]
  : email ? ['Écrire', `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(sujet)}`] : ouvrir);

/** Ce que les conseils ajoutent à l'écran « Aujourd'hui » : une carte par sorte au plus, puis le prochain envoi pour information. */
export function conseils(A, W, D, now = new Date()) {
  const { cours, suite: [s] } = etapes(A, W.campagnes, now, W.visites), clients = toRecontact(D.contracts, D.requests, computeDates, now);
  const marches = marchesOuverts(W.avis, now), groupes = groupesPrets(W.radar), semaine = '#/commercial/semaine';
  const liste = (l, max = 3) => new Intl.ListFormat('fr').format(l.length > max ? [...l.slice(0, max - 1), `${l.length - max + 1} autres`] : l);
  const out = [];
  if (clients.length) {
    const [{ c, first, anniv }] = clients, { org, presta } = c.data, mois = (d) => `${MOIS[d.getMonth()]} ${d.getFullYear()}`, seul = clients.length === 1;
    out.push({ key: `clients:${clients.at(-1).c.id}`, t: `Proposer l'édition ${anniv.getFullYear()}`,
      d: seul ? [`${org.nom} a accueilli « ${presta?.titre} » le ${fmtLong(first)}.`, org.telephone].filter(Boolean).join(' ')
        : `${liste(clients.map((x) => x.c.data.org.nom))} ont accueilli un de vos spectacles ${clients.every((x) => mois(x.first) === mois(first)) ? `en ${mois(first)}` : 'il y a bientôt un an'}.`,
      b: seul ? joindre(org, `Votre édition ${anniv.getFullYear()}`, ['Voir le contrat', `#/c/${c.id}`]) : ['Voir la liste', semaine] });
  }
  if (marches.length) {
    const [a] = marches;
    out.push({ key: `marches:${marches.map((x) => x.idweb).sort().at(-1)}`, t: marches.length > 1 ? `${marches.length} marchés publics à décider` : 'Marché public à décider',
      d: marches.length > 1 ? `Le premier se termine ${dans(a.j)} : ${a.objet}.` : `${a.objet}, ${a.acheteur}. Réponse ${dans(a.j)}.`, b: ['Voir les avis', '#/outils/marches'] });
  }
  if (cours.length) {
    const [e] = cours;
    out.push({ key: `envois:${toISO(cours.at(-1).du)}`, t: cours.length > 1 ? `${cours.length} messages à envoyer` : `Écrire à ${nb(e.n)} contacts`,
      d: cours.length > 1 ? `${liste(cours.map((x) => `${x.liste} (${nb(x.n)})`), 5)}. Les textes sont prêts.`
        : `${e.liste}, ${e.au >= now - DAY / 2 ? `envoi prévu du ${fmtShort(e.du)} au ${fmtShort(e.au)}` : `envoi en retard, encore utile jusqu'au ${fmtShort(e.fin)}`}. Le texte est prêt.`,
      b: [cours.length > 1 ? 'Voir la liste' : 'Préparer l\'envoi', semaine] });
  }
  if (groupes.length) {
    const n = groupes.reduce((t, g) => t + g.n, 0);
    out.push({ key: `groupes:${groupes.map((g) => g.k).join('-')}`, t: `Écrire à ${nb(n)} structure${n > 1 ? 's' : ''}`,
      d: groupes.length > 1 ? `${groupes.map((g) => `${g.titre} (${nb(g.n)})`).join(', ')}.` : `${groupes[0].titre}.`, b: ['Voir la liste', groupes.length > 1 ? semaine : `#/commercial/contacts/${groupes[0].k}`] });
  }
  out.forEach((x) => { x.jours = 7; });
  if (s) out.push({ t: `Prochain envoi : ${s.liste}`, d: `${nb(s.n)} contacts, à partir du ${fmtLong(s.du)}.`, href: semaine });
  return out;
}
/** Les conseils du moment ; aucun si leur lecture échoue, l'écran du jour s'affiche quand même. `dash` : promesse des contrats, déjà demandés par la page. */
export async function conseilsDuJour(dash) {
  try { return conseils(...await Promise.all([advice(), api('semaine'), dash])); } catch { return []; }
}

async function tabSemaine(box, ctx) {
  const [A, W, O, S, D] = await Promise.all([advice(), api('semaine'), api('offers_list'), api('showcases_list'), api('overview')]);
  const now = new Date();
  const { cours, suite, toutes } = etapes(A, W.campagnes, now, W.visites);
  const clients = toRecontact(D.contracts, D.requests, ctx.computeDates); const marches = marchesOuverts(W.avis);
  const E = W.radar.etat; const lu = (t) => (t ? fmtDT(t) : 'jamais');
  const periode = (e) => (e.au >= now - DAY / 2 ? ['envoye', `Du ${fmtShort(e.du)} au ${fmtShort(e.au)}`] : ['a_renvoyer', `En retard${e.a.limite?.m ? `, encore utile jusqu'au ${fmtShort(e.fin)}` : ''}`]);
  const cible = (e) => e.note || e.a.segments.map((s) => A.segments[s]?.label || s).join(', ');
  const ligne = (e) => `<div class="r"><span class="when">${fmtShort(e.du)}</span><span class="grow">${esc(e.liste)}<br><span class="note">${nb(e.n)} contacts · ${esc(e.a.titre)}</span></span>${e.fait ? '<span class="badge signe">Envoyé</span>' : ''}</div>`;
  const carte = (e) => { const [cl, t] = periode(e); return `<section class="card"><div class="card-body">
      <h3 class="sub">${esc(e.liste)} <span class="badge ${cl}">${t}</span></h3>
      <dl class="kv"><dt>À qui</dt><dd><b>${nb(e.n)} contacts.</b> ${esc(cible(e))}</dd>
        <dt>Message</dt><dd>${esc(fill(e.a.objet, { annee: eventYear(e.a, moisDe(e, now)) }))}</dd>
        <dt>Pourquoi maintenant</dt><dd>${esc(e.a.pourquoi)}</dd>
        ${e.a.limite?.m ? `<dt>Dernier jour utile</dt><dd>${fmtLong(e.fin)}</dd>` : ''}
        <dt>Fichier à importer</dt><dd>« ${esc(e.fichier)} », dans votre Drive</dd></dl>
      <div class="row"><button class="btn primary" data-prep="${toutes.indexOf(e)}">Préparer l'envoi</button><button class="btn" data-fait="${toutes.indexOf(e)}">C'est envoyé</button></div></div></section>`; };
  const carteGroupe = (g) => `<section class="card"><div class="card-body">
      <h3 class="sub">${esc(g.titre)} <span class="badge signe">${prete(g.n)}</span></h3>
      <dl class="kv"><dt>Message</dt><dd>${esc(g.objet)}</dd><dt>Pourquoi maintenant</dt><dd>${esc(g.pourquoi)}</dd>
        ${g.prochaine ? `<dt>Première échéance</dt><dd>${fmtLong(parseISO(g.prochaine))}</dd>` : ''}</dl>
      <div class="row"><a class="btn primary" href="#/commercial/contacts/${g.k}">Voir et préparer l'envoi</a></div></div></section>`;
  const bilan = W.courriers.filter((c) => c.envoyes || c.visites || c.demandes || c.devis || c.contrats);
  const ligneBilan = (c) => `<div class="r"><span class="grow"><b>${esc(c.titre)}</b><br><span class="note">${[[c.envoyes, 'contact', 'contacts'], [c.visites, 'visite', 'visites'], [c.demandes, 'demande', 'demandes'], [c.devis, 'devis', 'devis'], [c.contrats, 'contrat signé', 'contrats signés']]
    .filter(([n]) => n).map(([n, un, des]) => `${nb(n)} ${n > 1 ? des : un}`).join(', ')}${c.montant ? ` : ${eur0(c.montant)}` : ''}</span></span></div>`;
  const attente = W.campagnes.filter((c) => +c.attente && now - parseISO(c.sent_on) > 14 * DAY);
  box.innerHTML = `
    ${cronRetard(W.cron) ? `<div class="alert warn">${CRON_ALERTE} <a href="#/parametres">Ouvrir les réglages</a></div>` : ''}
    <div class="dash"><div>
      ${clients.length || marches.length ? `<section class="panel"><h2>À traiter en premier</h2><div class="rows">
        ${clients.map((r) => `<a href="#/c/${r.c.id}"><span class="when">${fmtShort(r.anniv)}</span><span class="grow"><b>${esc(r.c.data.org.nom)}</b><br><span class="note">Client de l'an dernier (${esc(r.c.data.presta?.titre || '')}) : appelez-le avant qu'il choisisse un autre spectacle.</span></span></a>`).join('')}
        ${marches.map((a) => `<a href="#/outils/marches"><span class="when">${dans(a.j)}</span><span class="grow"><b>${esc(a.objet)}</b><br><span class="note">Marché public · ${esc(a.acheteur)}</span></span></a>`).join('')}</div></section>` : ''}
      ${cours.map(carte).join('')}${groupesPrets(W.radar).map(carteGroupe).join('')}
      ${cours.length || groupesPrets(W.radar).length ? '' : '<div class="empty">Aucun envoi prévu cette semaine. Profitez-en pour rappeler les personnes qui ont répondu.</div>'}
    </div><div>
      <section class="panel"><h2>Prochains envois</h2><div class="rows">${suite.slice(0, 4).map(ligne).join('')}</div>
        <details><summary class="note">Voir les ${toutes.length} envois de l'année</summary><div class="rows">${toutes.map(ligne).join('')}</div></details></section>
      ${attente.length ? `<section class="panel"><h2>Résultats à noter</h2><div class="rows">${attente.map((c) => `<a href="#/commercial/chances"><span class="when">${fmtShort(parseISO(c.sent_on))}</span>
        <span class="grow">${esc(c.note || A.actions.find((a) => a.id === c.action_id)?.titre || '')}<br><span class="note">${nb(c.envoyes)} contacts : combien de réponses, de devis, de contrats ?</span></span></a>`).join('')}</div></section>` : ''}
      <section class="panel"><h2>Ce que vos courriers ont rapporté</h2>
        ${bilan.length ? `<div class="rows">${bilan.slice(0, 5).map(ligneBilan).join('')}</div>${bilan.length > 5 ? `<details><summary class="note">Voir les autres</summary><div class="rows">${bilan.slice(5).map(ligneBilan).join('')}</div></details>` : ''}` : ''}
        <p class="note">${bilan.length ? 'Sur un an. ' : 'Dès le premier envoi : les visites, les demandes, les devis et les contrats de chaque courrier. '}L'outil reconnaît les liens de vos messages et coche seul les envois partis. Quelqu'un vous répond par e-mail ou par téléphone ? <a href="#/affaires/contact">Ajoutez le contact</a> et choisissez le courrier.</p></section>
      <section class="panel"><h2>D'où viennent ces conseils</h2>
        <p class="note">${cronRetard(W.cron) ? '' : 'Tout se met à jour seul. '}Registre des licences : chaque jour (dernière lecture : ${lu(E.compagnies.ok)}). Fêtes des communes : chaque semaine (${lu(E.fetes.ok)}). Marchés publics : chaque jour (${lu(W.veille)}). Adresses e-mail : chaque heure.</p>
        ${[E.compagnies, E.fetes].filter((x) => x.erreur).map((x) => `<div class="alert warn">${esc(x.erreur)}</div>`).join('')}
        <a class="btn small" href="#/commercial/contacts">Voir toutes les structures suivies</a></section>
    </div></div>`;
  box.querySelectorAll('[data-prep]').forEach((b) => { b.onclick = () => { const e = toutes[b.dataset.prep]; mailingDialog(e.a, A, O.offers, S, moisDe(e, now), ctx, null, e.fichier); }; });
  box.querySelectorAll('[data-fait]').forEach((b) => { b.onclick = () => envoiDialog(toutes[b.dataset.fait], () => tabSemaine(box, ctx)); });
}
/** Mois à retenir pour les dates d'un message : celui de l'envoi prévu ou, si l'étape a commencé, le mois en cours. */
const moisDe = (e, now) => (e.du > now ? e.du : now).getMonth() + 1;

function envoiDialog(e, done) {
  modal(`<h3>Noter l'envoi : ${esc(e.liste)}</h3><p class="note">L'étape sera marquée comme faite. Vous noterez les réponses, les devis et les contrats plus tard, dans l'onglet Chances.</p>
    <form><div class="grid"><label class="f">Date du premier envoi<input type="date" name="sent_on" required value="${todayISO()}"></label>
      <label class="f">Contacts<input type="number" name="envoyes" min="1" max="100000" required value="${e.n}"></label></div>
      <div class="row" style="justify-content:flex-end;margin-top:12px"><button type="button" class="btn" data-close>Annuler</button><button class="btn primary">Enregistrer</button></div></form>`, (m, close) => {
    m.querySelector('form').onsubmit = async (ev) => {
      ev.preventDefault();
      try { await api('campaign_save', { ...Object.fromEntries(new FormData(ev.target)), action_id: e.action, note: e.fichier, attente: 1 }); close(); toast('Envoi noté'); done(); } catch (err) { toast(err.message); }
    };
  });
}

// ------------------------------------------------------------ qui contacter : structures trouvées dans les registres publics

const VUES = { pret: 'Prêtes', verifier: 'À vérifier', sans: 'Sans adresse', attente: 'Recherche à venir', prepare: 'Déjà préparées', ignore: 'À ne pas contacter' };
const PREUVES = { siren: 'Adresse certaine : le site affiche leur numéro SIREN', nom_ville: 'Adresse très probable : nom, activité et ville sur le site', nom: 'À vérifier : seul le nom correspond',
  officiel: 'Adresse de l\'annuaire officiel des mairies', annonce: 'Adresse publiée dans l\'annonce de la fête', saisie: 'Adresse vérifiée par vous' };
const RAISONS = { vous: 'Vous avez choisi de ne plus lui écrire', fermee: 'Structure fermée' };
const lien = (u, t) => (/^https?:\/\//.test(u || '') ? `<a href="${esc(u)}" target="_blank" rel="noopener">${t}</a>` : '');

async function tabContacts(box, k, ctx) {
  let vue = 'pret'; let R = await api('radar_list', { groupe: k || '', vue });
  const total = (g) => Object.values(R.n[g] || {}).reduce((a, x) => a + x.n, 0);
  const n = (g, v) => R.n[g]?.[v]?.n || 0;
  const reste = () => Object.keys(R.groupes).reduce((a, g) => a + n(g, 'attente'), 0);
  const recharge = async () => { R = await api('radar_list', { groupe: k || '', vue }); render(); };
  const agir = async (body, msg) => { try { await api('radar_save', body); toast(msg); await recharge(); return true; } catch (e) { toast(e.message); return false; } };

  const ligne = (r) => {
    const b = (act, t) => `<button class="btn small" data-act="${act}" data-id="${esc(r.id)}">${t}</button>`;
    const web = lien(`https://www.google.com/search?q=${encodeURIComponent(`${r.nom} ${r.ville} contact`)}`, 'Chercher sur Internet');
    const acts = { pret: b('corriger', 'Corriger') + b('ignore', 'Ne plus contacter'), verifier: b('confirme', 'C\'est la bonne') + b('corriger', 'Corriger') + b('ignore', 'Ne plus contacter'),
      sans: b('corriger', 'Ajouter l\'adresse') + b('ignore', 'Ne plus contacter'), prepare: b('a_ecrire', 'Remettre dans la liste') + b('ignore', 'Ne plus contacter'), ignore: r.info.raison === 'vous' ? b('a_ecrire', 'Remettre dans la liste') : '' };
    acts.attente = acts.sans;
    return `<div class="r arow"><span class="grow"><b>${esc(r.nom)}</b> <span class="note">${esc([r.cp, r.ville].filter(Boolean).join(' '))}</span><br>${esc(r.phrase)}
      <br><span class="note">${r.email ? `<b>${esc(r.email)}</b> · ${PREUVES[r.preuve] || ''}. ${lien(r.source || r.site, 'Voir la page')}` : ''}
      ${vue === 'ignore' ? RAISONS[r.info.raison] || 'Refuse la prospection : la loi interdit de lui écrire' : ''}${vue === 'prepare' ? `Fichier préparé le ${fmtD(r.prepare_at)}` : ''}
      ${['sans', 'attente', 'verifier'].includes(vue) ? [r.info.adresse, r.info.tel, web].filter(Boolean).map((x) => (x === web ? x : esc(x))).join(' · ') : ''}</span></span><span class="row acts" style="flex-wrap:wrap">${acts[vue]}</span></div>`;
  };
  const render = () => {
    const g = R.groupes[k];
    const barre = `<div class="row" style="margin-bottom:12px"><span class="note" id="rEtat" role="status">${reste() ? `${nb(reste())} structures attendent la recherche de leur adresse.` : 'Toutes les adresses ont été cherchées.'}</span><span class="spacer"></span>
      ${reste() ? '<button class="btn small" id="rCherche">Chercher maintenant</button>' : ''}<button class="btn small" id="rMaj">Relire les registres</button></div>`;
    box.innerHTML = g ? `<p><a href="#/commercial/contacts">‹ Tous les groupes</a></p><h2 style="margin:0 0 6px">${esc(g.titre)}</h2><p class="note">${esc(g.pourquoi)}</p>
      <div class="row" style="margin:12px 0"><button class="btn primary" id="rPrep" ${n(k, 'pret') || n(k, 'prepare') ? '' : 'disabled'}>Préparer l'envoi (${nb(n(k, 'pret'))})</button></div>
      <div class="row" style="margin-bottom:12px">${Object.entries(VUES).map(([v, t]) => `<button class="btn small ${v === vue ? 'primary' : ''}" data-vue="${v}" aria-pressed="${v === vue}">${t} (${nb(n(k, v))})</button>`).join('')}</div>
      ${R.lignes.length ? `<section class="panel"><div class="rows">${R.lignes.map(ligne).join('')}</div>${n(k, vue) > R.lignes.length ? `<p class="note">Les ${R.lignes.length} plus urgentes sur ${nb(n(k, vue))}.</p>` : ''}</section>` : '<div class="empty">Personne dans cette liste.</div>'}`
      : `${barre}${Object.entries(R.groupes).map(([id, x]) => `<section class="card"><div class="card-body"><h3 class="sub">${esc(x.titre)}</h3><p class="note">${esc(x.pourquoi)}</p>
        <div class="row"><b>${prete(n(id, 'pret'))}</b><span class="note">${['verifier', 'sans', 'attente', 'prepare'].filter((v) => n(id, v)).map((v) => `${VUES[v]} : ${nb(n(id, v))}`).join(' · ')}</span><span class="spacer"></span>
        ${total(id) ? `<a class="btn" href="#/commercial/contacts/${id}">Ouvrir la liste (${nb(total(id))})</a>` : '<span class="note">Personne pour l\'instant</span>'}</div></div></section>`).join('')}`;
    box.querySelectorAll('[data-vue]').forEach((b) => { b.onclick = () => { vue = b.dataset.vue; recharge(); }; });
    box.querySelectorAll('[data-act]').forEach((b) => { b.onclick = async () => {
      const { id, act } = b.dataset; const r = R.lignes.find((x) => x.id === id);
      if (act === 'corriger') adresseDialog(r, agir);
      else if (act === 'confirme') agir({ id, confirme: 1 }, 'Adresse confirmée');
      else if (act === 'a_ecrire') agir({ id, etat: act }, 'Remise dans la liste');
      else if (await confirmBox(`Ne plus contacter ${esc(r.nom)} ? Son adresse sera effacée.`, 'Ne plus contacter')) agir({ id, etat: act }, 'Ne sera plus conseillée');
    }; });
    box.querySelector('#rPrep')?.addEventListener('click', () => radarDialog(k, g, R, n(k, 'pret'), vue === 'pret' ? R.lignes[0] : null, ctx, recharge));
    const long = (sel, f) => { const b = box.querySelector(sel); if (b) b.onclick = async () => {
      box.querySelectorAll('#rCherche, #rMaj').forEach((x) => { x.disabled = true; });
      try { await f(box.querySelector('#rEtat')); } catch (e) { toast(e.message); }
      if (b.isConnected) recharge();
    }; };
    long('#rMaj', async (t) => { t.textContent = 'Lecture des registres publics en cours : gardez cette page ouverte…'; const E = (await api('radar_run')).etat; const x = [E.compagnies, E.fetes].find((y) => y.erreur); toast(x ? x.erreur : 'Registres relus'); });
    long('#rCherche', async (t) => {
      for (let vus = 0, ok = 0; t.isConnected;) { // s'arrête si l'on quitte la page ; reprend où elle en était
        t.textContent = vus ? `${nb(vus)} structures cherchées, ${nb(ok)} adresses trouvées. Gardez cette page ouverte…` : 'Recherche en cours : gardez cette page ouverte…';
        const x = await api('radar_chercher'); vus += x.cherches; ok += x.trouves;
        if (!x.reste || !x.cherches) { toast(`${plural(ok, 'adresse')} trouvée${ok > 1 ? 's' : ''}`); return; }
      }
    });
  };
  render();
}

function adresseDialog(r, agir) {
  modal(`<h3>${esc(r.nom)}</h3><form><label class="f">Adresse e-mail, ou site Internet de la structure<input name="v" required autocapitalize="off" autocomplete="off" value="${esc(r.email || '')}" placeholder="contact@… ou www…">
      <span class="hint">Avec un site, l'outil lit la page de contact et retient l'adresse qui y est publiée.</span></label>
    <div class="row" style="justify-content:flex-end;margin-top:12px"><button type="button" class="btn" data-close>Annuler</button><button class="btn primary">Enregistrer</button></div></form>`, (m, close) => {
    m.querySelector('input').focus();
    m.querySelector('form').onsubmit = async (e) => {
      e.preventDefault(); const v = e.target.v.value.trim(); const b = e.submitter; b.disabled = true;
      if (await agir({ id: r.id, [v.includes('@') ? 'email' : 'site']: v }, 'Adresse enregistrée')) close(); else b.disabled = false;
    };
  });
}

/** Message, relance et fichier d'un groupe. Le fichier porte une phrase personnelle par structure, dans la colonne « phrase ». */
function radarDialog(k, g, R, n, exemple, ctx, done) {
  const t = (s) => fill(s, { signature: signature(ctx.settings) });
  modal(`<h3>${esc(g.titre)}</h3>
    <div class="mail-box"><h3 class="sub">1. Fichier à importer dans CyberMailer</h3>
      <div class="row">${n ? `<button class="btn primary" id="rFic">Télécharger le fichier (${plural(n, 'adresse')})</button>` : ''}${R.n[k]?.prepare ? '<button class="btn" id="rRefaire">Reprendre le dernier fichier</button>' : ''}</div>
      <p class="note">${IMPORT({ phrase: 'Nom', entreprise: 'Entreprise' })} La colonne « phrase » est propre à chaque structure : c'est elle qui personnalise le message. Une fois le fichier téléchargé, ces structures passent dans « Déjà préparées ».</p></div>
    ${boiteMessage('2. Message', 'g', t(g.objet), t(g.corps))}
    ${exemple ? `<details><summary class="note">Ce que recevra ${esc(exemple.nom)}</summary><textarea readonly rows="12" aria-label="Exemple de message">${esc(t(g.corps).replaceAll('{{nom}}', () => exemple.phrase))}</textarea></details>` : ''}
    ${boiteMessage(`3. Relance, ${g.relance.jours} jours plus tard, aux structures sans réponse`, 'q', t(g.relance.objet), t(g.relance.corps))}
    <div class="row" style="justify-content:flex-end;margin-top:10px"><button class="btn" data-close>Fermer</button></div>`, (m, close) => {
    m.classList.add('wide'); brancheCopie(m);
    const fichier = async (refaire) => {
      try {
        const f = await api('radar_export', { groupe: k, refaire }); const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([f.csv], { type: 'text/csv;charset=utf-8' })); a.download = f.nom; a.click();
        toast(`${plural(f.n, 'adresse')} dans le fichier`); done(); if (!refaire) m.querySelector('#rFic').disabled = true;
      } catch (e) { toast(e.message); }
    };
    m.querySelector('#rFic')?.addEventListener('click', () => fichier(false));
    m.querySelector('#rRefaire')?.addEventListener('click', () => fichier(true));
  });
}

/** Colonnes du fichier → champs demandés par CyberMailer à l'import. */
const IMPORT = (cols) => `À l'import : ${Object.entries({ email: 'E-mail', ...cols }).map(([c, v]) => `colonne <b>${c}</b> → ${v}`).join(', ')}.`;
const boiteMessage = (titre, id, objet, corps) => `<div class="mail-box"><h3 class="sub">${titre}</h3>
      <label class="f">Objet<div class="linkbox"><input id="${id}Obj" value="${esc(objet)}"><button class="btn small" data-cp="${id}Obj">Copier</button></div></label>
      <label class="f">Message<textarea id="${id}Body" rows="12">${esc(corps)}</textarea></label><button class="btn small" data-cp="${id}Body">Copier le message</button></div>`;
const brancheCopie = (m) => m.querySelectorAll('[data-cp]').forEach((b) => b.addEventListener('click', () => copyText(m.querySelector(`#${b.dataset.cp}`).value)));

/** La tâche automatique passe chaque heure ; sans elle, rien ne se met à jour. */
export const cronRetard = (last, now = Date.now()) => !last || now - new Date(last) > 3 * 36e5;
export const CRON_ALERTE = 'La tâche automatique de l\'hébergement ne tourne pas : marchés publics, registres et adresses ne se mettent plus à jour seuls.';

// ------------------------------------------------------------ page Commercial

const TABS = { semaine: 'Cette semaine', contacts: 'Qui contacter', mois: 'Conseils du mois', calendrier: 'Calendrier', clients: 'Types de clients', chances: 'Chances', espaces: 'Espaces programmateurs', compagnies: 'Compagnies' };

export async function viewCommercial(sub, arg, ctx) {
  const tab = TABS[sub] ? sub : 'semaine';
  app().innerHTML = `<div class="toolbar"><h1 style="margin:0;flex:1">Commercial</h1></div>
    <nav class="tabs">${Object.entries(TABS).map(([k, v]) => `<a href="#/commercial/${k}" class="${k === tab ? 'active' : ''}">${v}</a>`).join('')}</nav>
    <div id="tab"><p class="note">Chargement…</p></div>`;
  const box = app().querySelector('#tab');
  if (tab === 'semaine') return tabSemaine(box, ctx);
  if (tab === 'contacts') return tabContacts(box, arg, ctx);
  if (tab === 'mois') return tabMonth(box, arg, ctx);
  if (tab === 'calendrier') return tabCalendar(box, ctx);
  if (tab === 'clients') return tabSegments(box);
  if (tab === 'chances') return tabChances(box);
  if (tab === 'compagnies') return tabCompagnies(box);
  return tabShowcases(box, ctx);
}

async function tabMonth(box, openId, ctx) {
  const [A, O, S, D] = await Promise.all([advice(), api('offers_list'), api('showcases_list'), api('overview')]);
  let month = new Date().getMonth() + 1;
  const focus = openId && A.actions.find((a) => a.id === openId);
  if (focus && !focus.mois.includes(month)) [month] = focus.mois;
  const stats = ownStats(D.contracts, D.requests, A.segments, ctx.computeDates);
  const recontact = toRecontact(D.contracts, D.requests, ctx.computeDates);
  const render = () => {
    const acts = A.actions.filter((a) => a.mois.includes(month));
    box.innerHTML = `
      <div class="row" style="align-items:center;margin-bottom:10px"><button class="btn small" id="mPrev" aria-label="Mois précédent">‹</button>
        <h2 style="margin:0;min-width:150px;text-align:center">${capitalize(MOIS[month - 1])}</h2><button class="btn small" id="mNext" aria-label="Mois suivant">›</button>
        <span class="spacer"></span><span class="note">Base de conseils ${esc(A.version)} · ${plural(acts.length, 'action')}</span></div>
      ${O.offers.length ? '' : '<div class="alert info">Importez d\'abord vos prestations (Catalogue → Prestations du site) pour que les conseils proposent vos spectacles.</div>'}
      <div class="dash"><div>${acts.map((a) => adviceCard(a, A, O.offers, S, month)).join('') || '<div class="empty">Aucune action ce mois-ci.</div>'}</div>
      <div>
        <section class="panel"><h2>Vos clients à recontacter</h2>
          <p class="note">Clients dont la représentation a eu lieu il y a environ un an et qui n'ont pas encore reprogrammé.</p>
          <div class="rows">${recontact.length ? recontact.map((r) => `<a href="#/c/${r.c.id}"><span class="when">${dateCourte(r.anniv)}</span>
            <span class="grow">${esc(r.c.data.org.nom)}<br><span class="note">${esc(r.c.data.presta?.titre || '')} · ${dateCourte(r.first)}${r.c.data.org.email ? ` · ${esc(r.c.data.org.email)}` : ''}</span></span></a>`).join('')
    : '<div class="r note">Personne à recontacter dans les 6 prochains mois.</div>'}</div></section>
        <section class="panel"><h2>Vos chiffres par type de client</h2>
          ${stats.rows.length ? `<table class="plain"><tr><th>Type</th><th class="n">Contrats</th><th class="n">Délai habituel*</th><th class="n">Dernière minute</th></tr>
            ${stats.rows.map((r) => `<tr><td>${esc(r.label)}</td><td class="n">${r.n}</td><td class="n">${r.med === null ? '—' : `${(Math.round(r.med / 30.4 * 10) / 10).toLocaleString('fr-FR')} mois`}</td><td class="n">${r.last}</td></tr>`).join('')}</table>` : '<p class="note">Pas encore de contrat signé avec un type de client renseigné.</p>'}
          <p class="note">* Délai médian entre la signature et la représentation, <b>hors contrats de dernière minute</b> (signés moins d'un mois avant). Ce chiffre reflète vos habitudes, pas celles du marché : certaines mairies signent tard même quand elles décident tôt. Les conseils ci-contre restent la référence pour prospecter.
          ${stats.noSeg ? `<br>${plural(stats.noSeg, 'contrat signé')} sans type de client : renseignez-le dans la section « Organisateur » du contrat.` : ''}</p>
        </section>
      </div></div>`;
    box.querySelector('#mPrev').onclick = () => { month = month === 1 ? 12 : month - 1; render(); };
    box.querySelector('#mNext').onclick = () => { month = month === 12 ? 1 : month + 1; render(); };
    box.querySelectorAll('[data-mail]').forEach((b) => b.addEventListener('click', () => mailingDialog(A.actions.find((a) => a.id === b.dataset.mail), A, O.offers, S, month, ctx, render)));
  };
  render();
  if (focus) mailingDialog(focus, A, O.offers, S, month, ctx, render);
}

function adviceCard(a, A, offers, S, month) {
  const sc = S.find((s) => s.advice_id === a.id && !s.revoked);
  const match = matchOffers(a, offers);
  const [cl, cc] = CONF[a.conf] || CONF.estimation;
  const ch = A.chances?.actions?.[a.id];
  return `<details class="card advice" open><summary>${esc(a.titre)} <span class="badge ${cc}" title="Fiabilité du conseil">${cl}</span> ${chanceBadge(ch)}</summary><div class="card-body">
    <div class="chips">${a.segments.map((s) => `<span class="chip">${esc(A.segments[s]?.label || s)}</span>`).join('')}<span class="chip ghost">Événement : ${esc(fill(a.evenement, { annee: eventYear(a, month) }))}${a.evt ? ` (${MOIS[a.evt - 1]} ${eventYear(a, month)})` : ''}</span></div>
    ${deadlineLine(a, A, month)}
    <p>${esc(a.pourquoi)}</p>
    ${ch ? chanceDetail(ch, A) : ''}
    <p class="note"><b>Quoi proposer :</b> ${a.prestations.map(esc).join(' · ')} · <i>ou une création sur mesure</i></p>
    ${match.length ? `<p class="note"><b>Dans votre catalogue :</b> ${match.map((o) => esc(o.title)).join(', ')}</p>` : ''}
    ${a.sources.length ? `<p class="note">Sources : ${a.sources.map((k) => (A.sources[k] ? `<a href="${esc(A.sources[k][1])}" target="_blank" rel="noopener">${esc(A.sources[k][0].split(' – ').pop())}</a>` : '')).join(' · ')}</p>` : ''}
    <div class="row"><button class="btn primary small" data-mail="${esc(a.id)}">✉ Préparer le mailing et la relance</button>
      ${sc ? `<span class="note">Espace créé : ${sc.views} consultation(s) · ${sc.leads} demande(s)</span>` : ''}</div>
  </div></details>`;
}

function showcaseTitle(a, annee) {
  let t = capitalize(fill(a.evenement, { annee }).replace(/\s*\([^)]*\)/g, '').replace(/^(vos|votre|nos) /i, ''));
  t = capitalize(t);
  if (!t.includes(String(annee))) t += ` ${annee}`;
  return `${t} – nos propositions`;
}

/** Page du site du conseil ; ?c= compte les visites de la campagne dans les statistiques. */
const lienSite = (a) => { const p = a.page || '/spectacles/'; return `https://creanyx.fr${p}${p.includes('?') ? '&' : '?'}c=${a.id}`; };

function mailingDialog(a, A, offers, S, month, ctx, onChange, fichier) {
  if (!a) return;
  const annee = eventYear(a, month);
  let sc = S.find((s) => s.advice_id === a.id && !s.revoked);
  const suggested = new Set(sc ? sc.offers : matchOffers(a, offers).map((o) => o.id));
  const vars = () => ({ annee, signature: signature(ctx.settings), lien: sc ? sc.url : lienSite(a) });
  const relDate = new Date(Date.now() + (a.relance?.jours || 10) * DAY);
  modal(`<h3>${esc(a.titre)}</h3>
    <p class="note">Destinataires : ${a.segments.map((s) => esc(A.segments[s]?.label || s)).join(', ')}. Copiez le texte dans CyberMailer ; vous pouvez le modifier ici avant de copier.
      <br>${fichier ? `Fichier : « ${esc(fichier)} », dans votre Drive. ` : ''}${IMPORT({ salutation: 'Prénom', commune: 'Nom', company: 'Entreprise' })} Chacun est alors salué par son nom ou sa fonction : « Madame la Maire, ». Pour les mairies et les comités, l'objet commence par le nom de la commune.</p>
    <div class="mail-box"><h3 class="sub">1. Lien du message</h3><div id="scBox"></div></div>
    <div class="mail-box"><h3 class="sub">2. Mailing</h3>
      <label class="f">Objet<div class="linkbox"><input id="mObj"><button class="btn small" data-cp="mObj">Copier</button></div></label>
      <label class="f">Message<textarea id="mBody" rows="12"></textarea></label><button class="btn small" data-cp="mBody">Copier le message</button></div>
    ${(() => { const d = limitDate(a, month); return d ? `<p class="note">⏰ Date limite du conseil : <b>${fmtLong(d)}</b>.${relDate > d ? ` <b>Attention :</b> la relance tomberait après cette date ; envoyez-la plus tôt ou raccourcissez le délai.` : ''}</p>` : ''; })()}
    <div class="mail-box"><h3 class="sub">3. Relance – à J+${a.relance?.jours || 10} (vers le ${dateCourte(relDate)}) aux structures sans réponse</h3>
      <label class="f">Objet<div class="linkbox"><input id="rObj"><button class="btn small" data-cp="rObj">Copier</button></div></label>
      <label class="f">Message<textarea id="rBody" rows="7"></textarea></label><button class="btn small" data-cp="rBody">Copier la relance</button></div>
    <div class="row" style="justify-content:flex-end;margin-top:10px"><button class="btn" data-close>Fermer</button></div>`, (m) => {
    m.classList.add('wide');
    const setTexts = () => {
      const v = vars();
      const corps = (t) => fill(t, v).replace(/^Bonjour,/, '{{prenom|Bonjour}},'); // variable de CyberMailer
      m.querySelector('#mObj').value = fill(a.objet, v); m.querySelector('#mBody').value = corps(a.corps);
      m.querySelector('#rObj').value = fill(a.relance?.objet, v); m.querySelector('#rBody').value = corps(a.relance?.corps);
    };
    const drawSc = () => {
      const box = m.querySelector('#scBox');
      if (sc) {
        box.innerHTML = `<div class="linkbox"><input readonly value="${esc(sc.url)}"><button class="btn small" data-cpv="${esc(sc.url)}">Copier</button></div>
          <p class="note">« ${esc(sc.title)} » · ${plural(sc.offers.length, 'prestation')} · <a href="${esc(sc.url)}" target="_blank" rel="noopener">Voir comme le programmateur</a> · <a href="#/commercial/espaces">Modifier</a></p>`;
        box.querySelector('[data-cpv]').onclick = (e) => copyText(e.target.dataset.cpv);
        return;
      }
      const vis = offers.filter((o) => !o.hidden);
      if (!vis.length) {
        box.innerHTML = `<div class="alert info">Votre catalogue est vide : l'espace programmateur présente les prestations importées de creanyx.fr.
          Importez-les d'abord (une seule fois, puis à chaque nouveau spectacle sur le site), puis revenez sur ce conseil.</div>
          <div class="row"><a class="btn primary small" href="#/catalogue/site" id="scGoCat">Importer mes prestations depuis le site</a></div>`;
        box.querySelector('#scGoCat').onclick = () => document.querySelectorAll('.modal-back').forEach((x) => x.remove());
        return;
      }
      box.innerHTML = `<p class="note">Le message renvoie vers <a href="${esc(lienSite(a))}" target="_blank" rel="noopener">la page du site</a>. Rien à faire de plus.
          Vous préférez une sélection privée ? Choisissez les prestations, puis créez un espace programmateur : son lien remplace celui du site.</p>
        <div class="offer-pick">${vis.map((o) => `<label class="check"><input type="checkbox" value="${esc(o.id)}" ${suggested.has(o.id) ? 'checked' : ''}> ${KIND_ICON[o.kind] || ''} ${esc(o.title)}${o.extra?.prixDes ? ` <span class="note">dès ${euros(o.extra.prixDes)}</span>` : ''}</label>`).join('') || '<span class="note">Aucune prestation : importez celles du site (Catalogue).</span>'}</div>
        <label class="check"><input type="checkbox" id="scPrices" checked> Afficher les prix « à partir de »</label>
        <div class="row"><button class="btn primary small" id="scCreate">Créer l'espace et insérer le lien</button></div>`;
      box.querySelector('#scCreate').onclick = async () => {
        const ids = [...box.querySelectorAll('.offer-pick input:checked')].map((i) => i.value);
        try {
          const r = await api('showcase_save', {
            title: showcaseTitle(a, annee),
            intro: `Voici une sélection de spectacles et d'animations pour ${fill(a.evenement, { annee })}. Tout est adaptable à votre lieu et à votre budget, et nous créons aussi sur mesure.`,
            offers: ids, show_prices: box.querySelector('#scPrices').checked, advice_id: a.id,
          });
          const list = await api('showcases_list');
          S.splice(0, S.length, ...list);
          sc = S.find((s) => s.id === r.id);
          drawSc(); setTexts(); onChange?.(); toast('Espace créé, lien inséré dans le mailing');
        } catch (e) { toast(e.message); }
      };
    };
    drawSc(); setTexts();
    brancheCopie(m);
  });
}

async function tabCalendar(box, ctx) {
  const A = await advice();
  const cur = new Date().getMonth() + 1;
  box.innerHTML = `<p class="note">Quand agir pour chaque type de client (mois d'envoi du mailing, pas mois de l'événement). Cliquez sur une action pour préparer le mailing.</p>
    <div class="month-grid">${MOIS.map((mn, i) => `<div class="month ${i + 1 === cur ? 'cur' : ''}"><h3>${capitalize(mn)}</h3>
      ${A.actions.filter((a) => a.mois.includes(i + 1)).map((a) => `<a href="#/commercial/mois/${a.id}" class="mact ${a.conf}" title="${limitDate(a, i + 1) ? `À envoyer avant le ${fmtLong(limitDate(a, i + 1))}` : ''}">${esc(a.titre)}${limitDate(a, i + 1) && a.mois[a.mois.length - 1] === i + 1 ? ` <span class="lim">⏰ ${fmtShort(limitDate(a, i + 1))}</span>` : ''} <b>${A.chances ? pct(auMoinsUn(A.chances.actions[a.id].p, chancesN())) : ''}</b></a>`).join('') || '<span class="note">—</span>'}</div>`).join('')}</div>
    <p class="note">Couleurs : <span class="mact source">sourcé</span> <span class="mact pratique">usage du secteur</span> <span class="mact estimation">estimation à confirmer</span> · % = chances d'au moins un contrat pour ${chancesN()} structures contactées (<a href="#/commercial/chances">détail</a>)</p>`;
}

async function tabSegments(box) {
  const A = await advice();
  const groups = {};
  Object.entries(A.segments).forEach(([k, s]) => { (groups[s.groupe] ||= []).push([k, s]); });
  box.innerHTML = `<p class="note">Étude de marché par type de client (${esc(A.version)}) : qui décide, quand, avec quel budget, et quoi proposer. Les éléments « estimation » sont à confirmer par vos propres retours.</p>
    ${Object.entries(groups).map(([g, list]) => `<h2 class="section">${esc(g)}</h2>${list.map(([k, s]) => {
    const acts = A.actions.filter((a) => a.segments.includes(k));
    const [cl, cc] = CONF[s.conf] || CONF.estimation;
    return `<details class="card advice"><summary>${esc(s.label)} <span class="badge ${cc}">${cl}</span> ${chanceBadge(A.chances?.segments?.[k])}</summary><div class="card-body">
      <dl class="kv"><dt>Qui décide</dt><dd>${esc(s.decideur)}</dd><dt>Budget</dt><dd>${esc(s.budget)}</dd><dt>Délai</dt><dd>${esc(s.delai)}</dd><dt>Temps forts</dt><dd>${esc(s.saison)}</dd>
      <dt>À proposer</dt><dd>${s.prestations.map(esc).join(' · ')} · <i>créations sur mesure</i></dd><dt>Conseil</dt><dd>${esc(s.attention)}</dd>
      ${A.chances?.segments?.[k] ? segMarket(A.chances.segments[k], A) : ''}
      <dt>Quand agir</dt><dd>${acts.map((a) => `<a href="#/commercial/mois/${a.id}">${esc(a.titre)}</a> (${a.mois.map((m) => MOIS[m - 1]).join(', ')})`).join('<br>') || '—'}</dd></dl>
      ${s.sources.length ? `<p class="note">Sources : ${s.sources.map((x) => (A.sources[x] ? `<a href="${esc(A.sources[x][1])}" target="_blank" rel="noopener">${esc(A.sources[x][0])}</a>` : '')).join('<br>')}</p>` : ''}
    </div></details>`;
  }).join('')}`).join('')}`;
}

function segMarket(c, A) {
  const m = c.marche; const F = A.chances.facteurs;
  if (!m) return '';
  return `<dt>Marché</dt><dd>${m.nTxt ? esc(m.nTxt) : 'Nombre non chiffré'}${m.src ? ` (${srcLink(A, m.src)})` : ''} · contrat moyen estimé ${euros(m.panier)}</dd>
    <dt>Chances</dt><dd>${pct(auMoinsUn(c.p, chancesN()))} pour ${chancesN()} structures contactées (${pct(c.p, 2)} par structure).
      ${Object.keys(F).map((k, i) => `${esc(F[k].label)} <b>${m.f[i]}</b>`).join(' · ')}<br><span class="note">${esc(m.arg)}</span></dd>`;
}

// ------------------------------------------------------------ onglet Chances : classement, méthode, résultats réels

async function tabChances(box) {
  adviceCache = null;
  const [A, C] = await Promise.all([advice(), api('campaigns_list')]);
  const X = A.chances;
  const titre = Object.fromEntries(A.actions.map((a) => [a.id, a.titre]));
  let sort = 'chance';
  const render = () => {
    const n = chancesN();
    const rows = A.actions.map((a) => ({ a, c: X.actions[a.id] })).map((r) => ({ ...r, x: auMoinsUn(r.c.p, n), ca: r.c.p * n * r.c.panier }));
    rows.sort((u, v) => (sort === 'ca' ? v.ca - u.ca : v.x - u.x));
    const cal = Object.entries(X.calibrage).filter(([, v]) => v !== 1);
    box.innerHTML = `
      <div class="alert info">Ces pourcentages sont des <b>estimations</b> pour vous aider à choisir où mettre votre énergie, pas des promesses.
        Ils partent de repères publiés sur la prospection par e-mail et de données de marché, puis se corrigent avec <b>vos propres résultats</b> saisis plus bas.</div>
      <div class="row" style="align-items:center;margin:10px 0">
        <label class="f" style="margin:0">Structures contactées par mailing <input id="chN" type="number" min="1" max="99999" value="${n}" style="width:110px"></label>
        <span class="spacer"></span>
        <label class="f" style="margin:0">Trier par <select id="chSort"><option value="chance" ${sort === 'chance' ? 'selected' : ''}>chances de réussite</option><option value="ca" ${sort === 'ca' ? 'selected' : ''}>chiffre d'affaires espéré</option></select></label></div>
      <div style="overflow-x:auto"><table class="plain chances"><tr><th>Conseil</th><th>Mois</th><th class="n">Au moins 1 contrat</th><th class="n">Par structure</th><th class="n">CA espéré</th><th>Données</th></tr>
        ${rows.map(({ a, c, x, ca }) => `<tr><td><a href="#/commercial/mois/${a.id}">${esc(a.titre)}</a></td><td class="note">${a.mois.map((m) => MOIS[m - 1].slice(0, 4)).join(', ')}</td>
          <td class="n"><span class="badge chance ${niveau(x)}">${pct(x)}</span></td><td class="n">${pct(c.p, 2)}</td><td class="n">${euros(Math.round(ca))}</td>
          <td class="note">${c.obs ? `vos résultats (${c.obs.envoyes} envois)` : 'modèle'}</td></tr>`).join('')}</table></div>

      <section class="panel" style="margin-top:16px"><h2>Vos résultats de mailing</h2>
        <p class="note">Après chaque campagne CyberMailer, notez combien de structures vous avez contactées, combien ont répondu, demandé un devis et signé. Les chances se recalent automatiquement : plus vous avez de données, moins le modèle pèse.
          ${cal.length ? `<br>Recalage global d'après vos campagnes : ${cal.map(([k, v]) => `${esc(ETAPES[k])} ×${String(v).replace('.', ',')}`).join(' · ')}.` : ''}</p>
        <form id="cpForm" class="grid2"><input type="hidden" name="id">
          <label class="f">Conseil<select name="action_id" required><option value="">—</option>${A.actions.map((a) => `<option value="${esc(a.id)}">${esc(a.titre)}</option>`).join('')}</select></label>
          <label class="f">Date d'envoi<input type="date" name="sent_on" required value="${new Date().toISOString().slice(0, 10)}"></label>
          <label class="f">Structures contactées<input type="number" name="envoyes" min="1" required></label>
          <label class="f">Réponses<input type="number" name="reponses" min="0" value="0"></label>
          <label class="f">Demandes de devis<input type="number" name="devis" min="0" value="0"></label>
          <label class="f">Contrats signés<input type="number" name="contrats" min="0" value="0"></label>
          <label class="f" style="grid-column:1/-1">Note (facultatif)<input name="note" maxlength="500"></label>
          <div><button class="btn primary small">Enregistrer la campagne</button></div></form>
        ${C.length ? `<div style="overflow-x:auto"><table class="plain"><tr><th>Date</th><th>Conseil</th><th class="n">Contactés</th><th class="n">Réponses</th><th class="n">Devis</th><th class="n">Contrats</th><th></th></tr>
          ${C.map((r) => `<tr><td>${dateCourte(new Date(`${r.sent_on}T12:00:00`))}</td><td>${esc(titre[r.action_id] || r.action_id)}${r.note ? `<br><span class="note">${esc(r.note)}</span>` : ''}</td>
            <td class="n">${r.envoyes}</td>${+r.attente ? '<td class="n note" colspan="3">Résultats à noter</td>' : `<td class="n">${r.reponses}</td><td class="n">${r.devis}</td><td class="n">${r.contrats}</td>`}
            <td class="n"><button class="btn small" data-cped="${esc(r.id)}">Noter</button> <button class="btn small" data-cpdel="${esc(r.id)}" aria-label="Supprimer">✕</button></td></tr>`).join('')}</table></div>` : '<p class="note">Aucune campagne saisie pour l\'instant.</p>'}
      </section>

      <section class="panel" style="margin-top:16px"><h2>Comment le pourcentage est calculé</h2>
        <p>Pour une structure contactée : <b>chances de contrat = taux de réponse × taux de demande de devis × taux de signature</b>.
          Le pourcentage affiché est la probabilité d'obtenir <b>au moins un contrat</b> sur l'ensemble des structures contactées : 1 − (1 − p)<sup>n</sup>.</p>
        <table class="plain"><tr><th>Étape</th><th class="n">Point de départ</th><th>Pourquoi</th></tr>
          <tr><td>${ETAPES.reponse}</td><td class="n">${pct(X.base.reponse, 1)}</td><td class="note">Moyenne des séquences de prospection B2B (Instantly, 3,43 %) ; 3 à 6 % jugé normal (Apollo). La borne basse de la fourchette reprend le taux strict de Belkins (0,45 %), la borne haute un « bon » résultat (×2).</td></tr>
          <tr><td>${ETAPES.devis}</td><td class="n">${pct(X.base.devis)}</td><td class="note">Estimation : votre mailing renvoie vers des prix indicatifs, donc une réponse est souvent une demande de devis ou un « pas cette année ». À confirmer par vos chiffres.</td></tr>
          <tr><td>${ETAPES.signature}</td><td class="n">${pct(X.base.signature)}</td><td class="note">Environ 20 à 25 % des devis signés selon les repères disponibles pour les PME (source commerciale, peu solide) : c'est l'étape la plus incertaine.</td></tr></table>
        <p>Chaque type de client reçoit ensuite cinq notes de 1 à 5 (3 = neutre), justifiées dans l'onglet <a href="#/commercial/clients">Types de clients</a> :</p>
        <ul>${Object.values(X.facteurs).map((f) => `<li><b>${esc(f.label)}</b> – ${esc(f.aide)} Chaque point au-dessus de 3 multiplie l'étape « ${esc(ETAPES[f.etape].toLowerCase())} » par ${String(f.k).replace('.', ',')} (et la divise en dessous).</li>`).join('')}</ul>
        <p class="note">Limites : les repères de taux de réponse viennent surtout de la prospection B2B anglo-saxonne ; ils ne tiennent compte ni de la qualité de votre fichier, ni de votre notoriété locale, ni de la distance. Les notes des facteurs sont mon jugement à partir des sources citées (elles se corrigent dans le fichier lib/chances.php) ; vos résultats saisis finissent de toute façon par primer sur elles. Le chiffre devient fiable après quelques campagnes saisies.</p>
        <p class="note"><b>Sources :</b><br>${Object.keys(X.sources).map((k) => srcLink(A, k)).join('<br>')}</p>
      </section>`;
    box.querySelector('#chN').onchange = (e) => { const v = parseInt(e.target.value, 10); if (v > 0 && v < 100000) { localStorage.setItem('crx_chancesN', String(v)); render(); } };
    box.querySelector('#chSort').onchange = (e) => { sort = e.target.value; render(); };
    box.querySelector('#cpForm').onsubmit = async (e) => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(e.target));
      try { await api('campaign_save', d); toast('Campagne enregistrée, chances recalculées'); tabChances(box); } catch (err) { toast(err.message); }
    };
    box.querySelectorAll('[data-cped]').forEach((b) => { b.onclick = () => {
      const f = box.querySelector('#cpForm'); const r = C.find((x) => x.id === b.dataset.cped);
      ['id', 'action_id', 'sent_on', 'envoyes', 'reponses', 'devis', 'contrats', 'note'].forEach((k) => { f.elements[k].value = r[k]; });
      f.scrollIntoView({ block: 'center' }); f.elements.reponses.select();
    }; });
    box.querySelectorAll('[data-cpdel]').forEach((b) => b.addEventListener('click', async () => {
      if (!(await confirmBox('Supprimer ces résultats de campagne ?', 'Supprimer'))) return;
      await api('campaign_delete', { id: b.dataset.cpdel }); tabChances(box);
    }));
  };
  render();
}

async function tabShowcases(box, ctx) {
  const [S, O] = await Promise.all([api('showcases_list'), api('offers_list')]);
  const titleOf = Object.fromEntries(O.offers.map((o) => [o.id, o.title]));
  box.innerHTML = `<div class="row" style="margin-bottom:10px"><p class="note" style="flex:1;margin:0">Un espace est une page privée présentant une sélection de prestations, à envoyer par lien (mailing, e-mail). Vous voyez combien de personnes l'ont consulté et recevez leurs demandes.</p>
    <button class="btn primary" id="newSc">+ Nouvel espace</button></div>
    ${S.length ? S.map((s) => `<div class="card"><div class="card-body" style="padding-top:12px">
      <div class="row"><b style="flex:1">${esc(s.title)}</b>${s.revoked ? '<span class="badge revoque">désactivé</span>' : ''}${s.expires_at && !s.revoked ? `<span class="note">expire le ${fmtD(s.expires_at)}</span>` : ''}</div>
      <p class="note">${plural(s.offers.length, 'prestation')} : ${s.offers.map((id) => esc(titleOf[id] || '?')).join(', ')}<br>
        ${plural(Number(s.views), 'consultation')} ${s.last_view_at ? `(dernière le ${fmtDT(s.last_view_at)})` : ''} · ${plural(Number(s.leads), 'demande')} · ${s.show_prices ? 'prix affichés' : 'prix masqués'} · créé le ${fmtD(s.created_at)}</p>
      ${s.revoked ? '' : `<div class="linkbox"><input readonly value="${esc(s.url)}"><button class="btn small" data-cpv="${esc(s.url)}">Copier</button></div>
      <div class="row"><a class="btn small" href="${esc(s.url)}" target="_blank" rel="noopener">Voir</a><button class="btn small" data-edit="${esc(s.id)}">Modifier</button><button class="btn small danger" data-rev="${esc(s.id)}">Désactiver le lien</button></div>`}
    </div></div>`).join('') : '<div class="empty">Aucun espace pour l\'instant. Créez-en un ici ou depuis un conseil du mois.</div>'}`;
  box.querySelectorAll('[data-cpv]').forEach((b) => b.addEventListener('click', () => copyText(b.dataset.cpv)));
  box.querySelectorAll('[data-rev]').forEach((b) => b.addEventListener('click', async () => {
    if (!(await confirmBox('Désactiver ce lien ? Les personnes qui l\'ont reçu ne pourront plus ouvrir l\'espace.', 'Désactiver'))) return;
    await api('showcase_revoke', { id: b.dataset.rev }); tabShowcases(box, ctx);
  }));
  const edit = (s) => showcaseDialog(s, O.offers, () => tabShowcases(box, ctx));
  box.querySelector('#newSc').onclick = () => edit(null);
  box.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => edit(S.find((s) => s.id === b.dataset.edit))));
}

function showcaseDialog(s, offers, done) {
  const sel = new Set(s?.offers || []);
  const vis = offers.filter((o) => !o.hidden);
  modal(`<h3>${s ? 'Modifier l\'espace' : 'Nouvel espace programmateur'}</h3>
    <label class="f">Titre (visible par le programmateur)<input id="scT" value="${esc(s?.title || '')}" placeholder="Ex. Noël 2027 – nos propositions"></label>
    <label class="f">Message d'accueil<textarea id="scI" rows="3" placeholder="Quelques mots pour présenter la sélection">${esc(s?.intro || '')}</textarea></label>
    <p class="note" style="margin-bottom:4px">Prestations présentées :</p>
    <div class="offer-pick">${vis.map((o) => `<label class="check"><input type="checkbox" value="${esc(o.id)}" ${sel.has(o.id) ? 'checked' : ''}> ${KIND_ICON[o.kind] || ''} ${esc(o.title)}</label>`).join('') || '<span class="note">Importez d\'abord vos prestations (Catalogue).</span>'}</div>
    <label class="check"><input type="checkbox" id="scP" ${!s || s.show_prices ? 'checked' : ''}> Afficher les prix « à partir de »</label>
    <label class="f">Expire le <span class="hint">(facultatif)</span><input type="date" id="scE" value="${esc(s?.expires_at ? s.expires_at.slice(0, 10) : '')}"></label>
    <div class="row" style="justify-content:flex-end"><button class="btn" data-close>Annuler</button><button class="btn primary" id="scOk">Enregistrer</button></div>`, (m, close) => {
    m.classList.add('wide');
    m.querySelector('#scOk').onclick = async () => {
      try {
        const r = await api('showcase_save', {
          id: s?.id || '', title: m.querySelector('#scT').value, intro: m.querySelector('#scI').value, advice_id: s?.advice_id || '',
          offers: [...m.querySelectorAll('.offer-pick input:checked')].map((i) => i.value), show_prices: m.querySelector('#scP').checked, expires_at: m.querySelector('#scE').value,
        });
        close(); done();
        if (!s) { copyText(r.url); toast('Espace créé : lien copié'); }
      } catch (e) { toast(e.message); }
    };
  });
}

export const LEAD_SRC = { manuel: 'Ajouté par vous', compagnie: 'Espace d\'une compagnie', espace: 'Espace programmateur', devis: 'Site · créateur de devis', 'contact:general': 'Site · contact', 'contact:compagnie': 'Site · Production d\'artistes', 'contact:costumes': 'Site · costumes', 'contact:feux': 'Site · feux d\'artifice', 'contact:evenement': 'Site · création d\'événement', 'contact:son': 'Site · location de son' };
const STRUCT = { commune: 'Commune ou collectivité', association: 'Association', entreprise: 'Entreprise ou CSE', particulier: 'Particulier', autre: 'Autre' };
const eur0 = (v) => (v == null ? '—' : `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(v)}\u00a0€`);
export function leadPayload(l) { try { return JSON.parse(l.payload || '{}'); } catch { return {}; } }
function leadDetails(l) {
  const p = leadPayload(l), e = p.estimation;
  const bits = [];
  if (p.type === 'devis' && e) {
    bits.push(e.lignes.map((x) => `<b>${esc(x.titre)}</b> : ${plural(x.reps, 'représentation')} par jour${x.jours > 1 ? `, ${x.jours} jours` : ''}${x.dateAConfirmer ? ' · <span class="badge a_renvoyer">date déjà prise</span>' : ''}`).join('<br>'));
    bits.push(`${esc(STRUCT[p.structure] || '')} · repas ${p.repasFournis ? 'fournis' : 'à prévoir'} · hébergement ${p.hebergementFourni ? 'fourni' : 'à prévoir'}${e.lignes[0]?.distance != null ? ` · ${e.lignes[0].distance} km env.` : ''}`);
    bits.push(e.bas ? `Fourchette affichée : <b>${eur0(e.bas)} à ${eur0(e.haut)}</b>` : 'Aucune fourchette affichée (tarifs à compléter)');
    if (e.manque?.length) bits.push(`<span class="note">Manquait : ${esc(e.manque.join(', '))}</span>`);
  }
  if (p.type === 'compagnie') bits.push(`Vendu par <b>${esc(p.nomCompagnie)}</b> : ${esc(p.spectacle)}, ${eur0(p.prix)}`);
  const extra = ['discipline', 'dates', 'budget'].filter((k) => p[k]).map((k) => `${k === 'dates' ? 'Dates par an' : k[0].toUpperCase() + k.slice(1)} : ${esc(p[k])}`);
  if (p.video) extra.push(`<a href="${esc(p.video)}" target="_blank" rel="noopener">Vidéo</a>`);
  if (extra.length) bits.push(extra.join(' · '));
  return bits.length ? `<div class="lead-est">${bits.join('<br>')}</div>` : '';
}
/** Contact, date, lieu, contenu et message d'une demande reçue. */
export function leadInfos(l) {
  return `<p class="note">${esc(l.name)}${l.email ? ` · <a href="mailto:${esc(l.email)}">${esc(l.email)}</a>` : ''}${l.phone ? ` · <a href="tel:${esc(l.phone)}">${esc(l.phone)}</a>` : ''}
    ${l.event_date ? `<br>Date souhaitée : ${esc(/^\d{4}-\d\d-\d\d$/.test(l.event_date) ? dateFr(new Date(l.event_date + 'T12:00'), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : l.event_date)}` : ''}${l.place ? ` · Lieu : ${esc(l.place)}` : ''}${l.showcase_title ? `<br>Depuis l'espace « ${esc(l.showcase_title)} »` : ''}</p>
    ${leadPayload(l).structure === 'particulier' ? '<div class="alert warn">Demande d\'un particulier : le site indique que vous ne travaillez qu\'avec des professionnels, des collectivités et des associations. Pour un particulier, il faudrait d\'abord un médiateur de la consommation.</div>' : ''}
    ${leadDetails(l)}${l.message ? `<p style="white-space:pre-wrap">${esc(l.message)}</p>` : ''}`;
}
/** Contrat pré-rempli depuis une demande du créateur de devis : dates, représentations, VHR, prix estimé. */
function leadPatch(l) {
  const p = leadPayload(l);
  if (p.type === 'compagnie') return (d) => { Object.assign(d.presta, { titre: p.spectacle }); d.prix.montant = p.prix; d.repr.dates = [l.event_date]; d.repr.lieuAdresse = l.place; d.repr.lieuNom = ''; };
  if (p.type !== 'devis') return null;
  return (d) => {
    const e = p.estimation || {}, x = e.lignes?.[0] || {};
    d.org.type = p.structure === 'commune' ? 'public' : p.structure === 'association' ? 'association' : 'entreprise';
    if (p.commune?.nom) d.org.ville = p.commune.nom;
    if (l.event_date) {
      const out = []; const t = new Date(`${l.event_date}T12:00:00`);
      for (let i = 0; i < Math.max(1, p.jours || 1); i++) { out.push(t.toISOString().slice(0, 10)); t.setDate(t.getDate() + 1); }
      d.repr.dates = out;
    }
    d.repr.nbRepresentations = (x.reps || 1) * Math.max(1, p.jours || 1);
    d.vhr.transport = 'inclus';
    d.vhr.repas = p.repasFournis ? 'organisateur' : 'inclus';
    d.vhr.hebergement = p.hebergementFourni ? 'organisateur' : (x.hebergement ? 'inclus' : 'na');
    if (x.prix != null) d.prix.montant = Math.round((x.prix || 0) + (x.voyage || 0) + (x.repas || 0) + (x.hebergement || 0));
    const autres = (e.lignes || []).slice(1).map((y) => y.titre);
    d.repr.horaires = [p.horaires, l.message].filter(Boolean).join(' – ').slice(0, 300);
    if (autres.length) d.clausesParticulieres = `Demande portant aussi sur : ${autres.join(', ')} (contrat séparé à établir).`;
  };
}

/** Demande reçue → client, spectacle, lieu et dates d'un contrat ou d'un devis. */
export function leadOpts(l, offers) {
  const patch = leadPatch(l);
  return { org: { nom: l.org || '', representant: l.name || '', email: l.email || '', telephone: l.phone || '' }, offer: offers.find((o) => o.id === l.offer_id) || null, lieu: l.place || '', note: patch ? '' : (l.event_date || ''), patch, campagne: l.campaign };
}

// ------------------------------------------------------------ prestations importées du site

export async function viewOffers(ctx) {
  const box = ctx.box;
  const [O, Dc] = await Promise.all([api('offers_list'), api('docs_list')]);
  const fiches = Dc.docs.filter((d) => d.kind === 'fiche_technique');
  box.innerHTML = `
    <div class="row" style="margin-bottom:10px"><p class="note" style="flex:1;margin:0">Prestations importées de <b>${esc(O.site)}</b>${O.lastImport ? ` (dernière mise à jour le ${fmtDT(O.lastImport)})` : ''}. Le texte, les photos et les vidéos viennent du site ; complétez ici ce qu'il ne montre pas (prix, durée, fiche technique…). Ces informations sont conservées à chaque mise à jour.</p>
      <button class="btn primary" id="imp">⟳ Importer / mettre à jour depuis le site</button><button class="btn" id="addOffer">+ Création sur mesure</button></div>
    <div id="offers">${O.offers.length ? O.offers.map((o) => offerCard(o, fiches)).join('') : '<div class="empty">Aucune prestation : cliquez sur « Importer depuis le site ».</div>'}</div>`;
  box.querySelector('#imp').onclick = async (e) => {
    e.target.disabled = true; e.target.textContent = 'Import en cours…';
    try {
      const r = await api('site_import');
      toast(`${r.added} ajoutée(s), ${r.updated} mise(s) à jour${r.missing.length ? `, ${r.missing.length} absente(s) du site` : ''}`);
    } catch (err) { toast(err.message); }
    viewOffers(ctx);
  };
  box.querySelector('#addOffer').onclick = () => {
    modal(`<h3>Création sur mesure</h3><p class="note">Une prestation qui n'est pas (encore) sur le site : création pour un client, conte de Noël sur mesure…</p>
      <label class="f">Titre<input id="nT"></label><label class="f">Type<select id="nK">${Object.entries(O.kinds).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></label>
      <label class="f">Catégories <span class="hint">(séparées par des virgules : Noël, Jeunesse, Contes…)</span><input id="nC"></label>
      <label class="f">Présentation<textarea id="nS" rows="5"></textarea></label>
      <div class="row" style="justify-content:flex-end"><button class="btn" data-close>Annuler</button><button class="btn primary" id="nOk">Créer</button></div>`, (m, close) => {
      m.querySelector('#nOk').onclick = async () => {
        try {
          await api('offer_save', { title: m.querySelector('#nT').value, kind: m.querySelector('#nK').value, summary: m.querySelector('#nS').value,
            categories: m.querySelector('#nC').value.split(',').map((x) => x.trim()).filter(Boolean) });
          close(); viewOffers(ctx);
        } catch (e) { toast(e.message); }
      };
    });
  };
  box.querySelectorAll('[data-offer]').forEach((card) => {
    const id = card.dataset.offer;
    const o = O.offers.find((x) => x.id === id);
    const save = async () => {
      const extra = {}; card.querySelectorAll('[data-x]').forEach((i) => { extra[i.dataset.x] = i.value; });
      try { await api('offer_save', { id, extra, hidden: card.querySelector('[data-hidden]').checked, kind: o.kind }); toast('Enregistré'); } catch (e) { toast(e.message); }
    };
    card.querySelector('[data-save]').onclick = save;
    card.querySelector('[data-hidden]').onchange = save;
    card.querySelector('[data-del]')?.addEventListener('click', async () => {
      if (!(await confirmBox('Supprimer cette création sur mesure ?', 'Supprimer'))) return;
      await api('offer_delete', { id }); viewOffers(ctx);
    });
    card.querySelector('[data-fiche]').onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try {
        await uploadDoc(f, { kind: 'fiche_technique', label: `Fiche technique – ${o.title}`, share: 'offre', offer_id: id });
        toast('Fiche technique ajoutée'); viewOffers(ctx);
      } catch (err) { toast(err.message); }
    };
  });
}

function offerCard(o, fiches) {
  const x = o.extra || {};
  const img = o.images?.[0]?.src;
  const mine = fiches.filter((f) => f.offer_id === o.id);
  return `<details class="card offer-card ${o.hidden ? 'muted' : ''}" data-offer="${esc(o.id)}"><summary>
      ${img ? `<img class="thumb" src="${esc(img)}" alt="" loading="lazy">` : `<span class="thumb ic">${KIND_ICON[o.kind] || ''}</span>`}
      <span class="grow">${esc(o.title)}<br><span class="note">${esc((o.categories || []).join(' · '))}${x.prixDes ? ` · dès ${euros(x.prixDes)}` : ' · <i>prix à compléter</i>'}${mine.length ? ' · 📄 fiche technique' : ''}</span></span>
      ${o.hidden ? '<span class="badge revoque">masquée</span>' : ''}${x.siteMissing ? '<span class="badge a_renvoyer">retirée du site</span>' : ''}${o.source === 'manuel' ? '<span class="badge envoye">sur mesure</span>' : ''}
    </summary><div class="card-body"><div class="grid">
      <label class="f">Prix « à partir de » (€)<input type="number" min="0" step="10" data-x="prixDes" value="${esc(x.prixDes ?? '')}" inputmode="decimal"></label>
      <label class="f">Durée<input data-x="duree" value="${esc(x.duree || '')}" placeholder="Ex. 2 × 45 min, modulable"></label>
      <label class="f">Nombre d'artistes<input data-x="nbArtistes" value="${esc(x.nbArtistes || '')}" placeholder="Ex. 3 comédiens"></label>
      <label class="f">Public<input data-x="public" value="${esc(x.public || '')}" placeholder="Tout public, jeune public…"></label>
      <label class="f">Interprété par <span class="hint">(contrat)</span><input data-x="intervenants" value="${esc(x.intervenants || '')}"></label>
      <label class="f">Genre <span class="hint">(contrat)</span><input data-x="genre" value="${esc(x.genre || '')}" placeholder="${esc((o.categories || []).join(', '))}"></label>
      <label class="f full">Besoins techniques<textarea data-x="besoins" rows="2" placeholder="Espace scénique, électricité, loge…">${esc(x.besoins || '')}</textarea></label>
      <label class="f full">Texte pour l'espace programmateur <span class="hint">(vide = texte du site)</span><textarea data-x="texte" rows="4" placeholder="${esc((o.summary || '').slice(0, 300))}">${esc(x.texte || '')}</textarea></label>
      <label class="f full">Notes internes <span class="hint">(jamais affichées)</span><textarea data-x="notes" rows="2">${esc(x.notes || '')}</textarea></label>
      ${o.features?.length ? `<p class="note full">Points forts (site) : ${o.features.map(esc).join(' · ')}</p>` : ''}
      <p class="note full">${plural(o.images?.length || 0, 'photo')} · ${plural(o.videos?.length || 0, 'vidéo')}${o.url ? ` · <a href="${esc(o.url)}" target="_blank" rel="noopener">voir sur le site</a>` : ''}</p>
      <div class="full">${mine.map((f) => `<a class="btn small" href="${docUrl(f.id)}" target="_blank" rel="noopener">📄 ${esc(f.label)}</a>`).join(' ')}
        <label class="btn small">+ Fiche technique (PDF)<input type="file" accept="application/pdf,image/*" data-fiche hidden></label></div>
      <div class="full row"><button class="btn primary small" data-save>Enregistrer</button><label class="check"><input type="checkbox" data-hidden ${o.hidden ? 'checked' : ''}> Masquer (n'apparaît plus dans les espaces ni les conseils)</label>
        ${o.source === 'manuel' ? '<span class="spacer"></span><button class="btn small danger" data-del>Supprimer</button>' : ''}</div>
    </div></div></details>`;
}

// ------------------------------------------------------------ coffre-fort administratif

function readFile(f) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error('Lecture du fichier impossible.')); r.readAsDataURL(f); });
}
async function uploadDoc(file, meta) {
  if (file.size > 15 * 1024 * 1024) throw new Error('Fichier trop volumineux (15 Mo maximum).');
  const content = await readFile(file);
  return api('doc_upload', { ...meta, filename: file.name, content });
}
const addMonths = (n) => { const d = new Date(); d.setMonth(d.getMonth() + n); return d.toISOString().slice(0, 10); };

export async function viewDocuments() {
  const app = () => document.getElementById('sect') || document.getElementById('app');
  const [D, O] = await Promise.all([api('docs_list'), api('offers_list')]);
  const offerTitle = Object.fromEntries(O.offers.map((o) => [o.id, o.title]));
  const cur = D.docs.filter((d) => d.current), old = D.docs.filter((d) => !d.current);
  const status = (d) => (d.valid_until === null ? '<span class="note">sans échéance</span>'
    : d.expired ? `<span class="badge revoque">expiré le ${fmtD(d.valid_until)}</span>`
      : d.daysLeft <= (D.kinds[d.kind]?.alerte || 0) ? `<span class="badge a_renvoyer">échéance le ${fmtD(d.valid_until)} (${d.daysLeft} j)</span>` : `<span class="badge signe">valide jusqu'au ${fmtD(d.valid_until)}</span>`);
  app().innerHTML = `<h2>Documents administratifs</h2>
    <p class="note">Le coffre-fort garde vos documents officiels et vous prévient avant leur échéance. Les documents partagés sont proposés au client sur sa page de signature (jamais un document expiré) : l'assurance avec tous les contrats, l'attestation de vigilance URSSAF et le Kbis avec les contrats d'au moins ${euros(D.seuil)} (obligation de vigilance du client), la fiche technique avec la prestation concernée.</p>
    ${D.alerts.length ? `<div class="alerts" style="margin-bottom:14px">${D.alerts.map((a) => `<div class="alert-row ${a.lvl}"><span class="ic">${a.lvl === 'critical' ? '⛔' : a.lvl === 'warning' ? '⏳' : '📄'}</span><span><span class="t">${esc(a.t)}</span><br><span class="d">${esc(D.kinds[a.kind]?.aide || '')}</span></span></div>`).join('')}</div>` : ''}
    <details class="card" open><summary>+ Ajouter un document</summary><div class="card-body"><div class="grid" id="up">
      <label class="f">Type<select id="uK">${Object.entries(D.kinds).map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join('')}</select></label>
      <label class="f">Intitulé<input id="uL"></label>
      <label class="f">Valide jusqu'au<input type="date" id="uV"></label>
      <label class="f">Partage avec les clients<select id="uS">${Object.entries(D.shares).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></label>
      <label class="f" id="uOw" hidden>Prestation liée<select id="uO"><option value="">—</option>${O.offers.map((o) => `<option value="${esc(o.id)}">${esc(o.title)}</option>`).join('')}</select></label>
      <label class="f full">Fichier (PDF, JPEG, PNG – 15 Mo max)<input type="file" id="uF" accept="application/pdf,image/jpeg,image/png,image/webp"></label>
      <p class="note full" id="uH"></p>
      <div class="full"><button class="btn primary" id="uOk">Ajouter au coffre-fort</button></div></div></div></details>
    <h2 class="section">Documents en vigueur</h2>
    ${cur.length ? cur.map((d) => docRow(d, D, offerTitle, status)).join('') : '<div class="empty">Coffre-fort vide.</div>'}
    ${old.length ? `<details style="margin-top:12px"><summary class="note" style="cursor:pointer">Anciennes versions (${old.length})</summary>${old.map((d) => docRow(d, D, offerTitle, status)).join('')}</details>` : ''}`;
  const k = app().querySelector('#uK');
  const onKind = () => {
    const kd = D.kinds[k.value];
    app().querySelector('#uL').value = kd.label;
    app().querySelector('#uV').value = kd.mois ? addMonths(kd.mois) : '';
    app().querySelector('#uS').value = kd.share;
    app().querySelector('#uOw').hidden = k.value !== 'fiche_technique';
    app().querySelector('#uH').textContent = kd.aide || '';
  };
  k.onchange = onKind; onKind();
  app().querySelector('#uOk').onclick = async (e) => {
    const f = app().querySelector('#uF').files[0];
    if (!f) { toast('Choisissez un fichier'); return; }
    e.target.disabled = true;
    try {
      await uploadDoc(f, { kind: k.value, label: app().querySelector('#uL').value, valid_until: app().querySelector('#uV').value, share: app().querySelector('#uS').value, offer_id: app().querySelector('#uO').value });
      toast('Document ajouté'); viewDocuments();
    } catch (err) { toast(err.message); e.target.disabled = false; }
  };
  app().querySelectorAll('[data-doc]').forEach((row) => {
    const id = row.dataset.doc;
    row.querySelectorAll('select, input').forEach((i) => i.addEventListener('change', async () => {
      try { await api('doc_update', { id, [i.dataset.f]: i.value }); toast('Enregistré'); viewDocuments(); } catch (err) { toast(err.message); }
    }));
    row.querySelector('[data-del]').onclick = async () => {
      if (!(await confirmBox('Supprimer définitivement ce document ?', 'Supprimer'))) return;
      await api('doc_delete', { id }); viewDocuments();
    };
  });
}

function docRow(d, D, offerTitle, status) {
  return `<div class="card" data-doc="${esc(d.id)}"><div class="card-body" style="padding-top:12px">
    <div class="row"><b style="flex:1">${d.mime === 'application/pdf' ? '📄' : '🖼'} ${esc(d.label)}</b>${status(d)}</div>
    <p class="note">${esc(D.kinds[d.kind]?.label || d.kind)} · ${esc(d.filename)} · ${Math.max(1, Math.round(d.size / 1024))} Ko · ajouté le ${fmtD(d.created_at)}${d.offer_id ? ` · ${esc(offerTitle[d.offer_id] || '')}` : ''}</p>
    <div class="row"><label class="f" style="margin:0">Valide jusqu'au<input type="date" data-f="valid_until" value="${esc(d.valid_until || '')}"></label>
      <label class="f" style="margin:0">Partage<select data-f="share">${Object.entries(D.shares).map(([k, v]) => `<option value="${k}" ${k === d.share ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
      <span class="spacer"></span><a class="btn small" href="${docUrl(d.id)}" target="_blank" rel="noopener">Ouvrir</a><button class="btn small danger" data-del>Supprimer</button></div>
  </div></div>`;
}

/** Catalogue : onglets « Prestations du site » / « Modèles de contrat ». */
export async function catalogueTabs(sub, renderModels) {
  const tab = sub === 'modeles' ? 'modeles' : 'site';
  app().innerHTML = `<div class="toolbar"><h1 style="margin:0;flex:1">Catalogue</h1></div>
    <nav class="tabs"><a href="#/catalogue/site" class="${tab === 'site' ? 'active' : ''}">Prestations du site</a><a href="#/catalogue/modeles" class="${tab === 'modeles' ? 'active' : ''}">Modèles de contrat</a></nav><div id="tab"></div>`;
  const box = app().querySelector('#tab');
  if (tab === 'site') return viewOffers({ box });
  return renderModels(box);
}
