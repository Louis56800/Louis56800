// Dossier interne d'une date : ce qu'elle coûte vraiment, le contrôle avant le spectacle, la facture et le paiement.
// Rangé à part des données du contrat et du devis (colonne « interne ») : rien de ceci n'atteint un client.

import { api } from './store.js?v=dev';
import { esc, dateLongue, debounce, deepClone, parseISO, todayISO } from './util.js?v=dev';
import { toast, copyText, field, select, check, bindForm } from './ui.js?v=dev';
import { computeDates, isSigned, orgAdresse } from './contract.js?v=dev';
import { montantLigne, totalDevis, prix } from './devis.js?v=dev';

const n = (v) => Number(v) || 0;
const cent = (v) => Math.round(v * 100) / 100;
const jour = (iso) => dateLongue(parseISO(iso), { jour: false });
const jours = (a, b) => Math.round((new Date(b).setHours(12, 0, 0, 0) - new Date(a).setHours(12, 0, 0, 0)) / 864e5);

// ------------------------------------------------------------ calculs (testés par tests/dossier.mjs)

const PERSONNE = { emploi: '', type: 'artiste', min: '', nb: 1, cachets: 1, brut: '' };

/** Première version de la feuille : ce que le devis, le catalogue et la demande disent déjà. */
export function coutDepart(d, offre = null, distance = null, T = {}) {
  const x = offre?.extra || {}, dates = d.repr.dates.filter(Boolean).length || 1, pers = n(x.personnes) || n(x.nbArtistes) || n(d.presta.nbArtistes);
  const nuits = dates - 1 + (n(distance) > n(T.seuilNuitKm) && T.seuilNuitKm ? 1 : 0);
  return {
    qui: 'creanyx', achat: '', personnes: [{ ...PERSONNE, nb: n(d.presta.nbArtistes) || pers || 1, cachets: n(d.repr.nbRepresentations) || 1 }],
    km: distance ?? '', vehicules: n(x.vehicules) || 1, peages: '',
    repas: d.vhr.repas === 'inclus' && pers ? pers * dates * n(T.repasParJour) : '', nuits: d.vhr.hebergement === 'inclus' && pers ? pers * nuits : '', autres: '',
  };
}

/** Ce que la date coûte, et ce qui reste à CREANYX. `T` : coût employeur pour 1 € brut (artiste, technicien), prix du km, d'un repas, d'une nuit. */
export function coutDate(c, vente, T) {
  const manque = [], tarif = (qte, pu, nom) => { if (n(qte) && !n(pu)) manque.push(nom); return cent(n(qte) * n(pu)); };
  const compagnie = c.qui === 'compagnie', personnes = compagnie ? [] : c.personnes;
  if (compagnie && !n(c.achat)) manque.push('le prix demandé par la compagnie');
  if (!compagnie && !personnes.some((p) => n(p.nb) * n(p.cachets) * n(p.brut))) manque.push('les cachets');
  const postes = {
    achat: compagnie ? n(c.achat) : 0,
    salaires: cent(personnes.reduce((s, p) => s + n(p.nb) * n(p.cachets) * n(p.brut) * T[p.type].cout, 0)),
    route: cent(tarif(n(c.km) * 2 * n(c.vehicules), T.km, 'votre tarif au kilomètre (Site, Réglages)') + n(c.peages)),
    repas: tarif(c.repas, T.repas, "votre prix d'un repas (Site, Réglages)"), nuits: tarif(c.nuits, T.nuit, "votre prix d'une nuit (Site, Réglages)"), autres: n(c.autres),
  };
  const total = cent(Object.values(postes).reduce((s, v) => s + v, 0)), part = cent(n(vente) - total);
  return { postes, total, part, pct: n(vente) ? part / n(vente) * 100 : null, manque };
}

/** « ok », « bas » (sous le minimum de la grille) ou « ? » (emploi ou cachet pas encore indiqué). */
export function minimum(c) {
  const l = (c?.personnes || []).filter((p) => n(p.nb) && n(p.cachets));
  if (l.some((p) => n(p.min) && n(p.brut) && n(p.brut) < n(p.min))) return 'bas';
  return l.length && l.every((p) => n(p.min) && n(p.brut)) ? 'ok' : '?';
}

/** Ce qui doit être prêt avant le spectacle : { id, t, ok, d } ; `court` nomme ce qui manque dans « Aujourd'hui ». */
export function controles(contrat, now = new Date()) {
  // shortcut: un seul contrôle par contrat, avant sa première date ; à revoir si un contrat à plusieurs dates change d'équipe
  const { interne = {} } = contrat, k = interne.controle || {}, { first } = computeDates(contrat.data), reste = first ? jours(now, first) : null, min = minimum(interne.cout);
  const signe = { id: 'signe', t: 'Contrat signé par le client', court: 'le contrat signé', ok: isSigned(contrat) };
  if (interne.cout?.qui === 'compagnie') return [signe, { id: 'licence', t: 'Licence de la compagnie vérifiée, en cours le jour du spectacle', court: 'la licence de la compagnie', ok: Boolean(k.licence) }];
  const ouverture = first && new Date(new Date(first).setDate(first.getDate() - 8));
  return [
    signe,
    { id: 'objet', t: "Numéro d'objet reçu de France Travail", court: "le numéro d'objet", ok: Boolean(k.objet?.trim()) },
    { id: 'dpae', t: "Déclaration d'embauche faite pour chaque personne", court: "la déclaration d'embauche", ok: Boolean(k.dpae), attend: reste !== null && reste > 8, d: !k.dpae && reste > 8 ? `Possible à partir du ${dateLongue(ouverture, { jour: false })}.` : '' },
    { id: 'salaire', t: 'Salaire minimum respecté', court: min === 'bas' ? 'un cachet sous le minimum' : 'le salaire minimum à vérifier', ok: min === 'ok',
      d: { ok: 'Tous les cachets atteignent le minimum de la ligne choisie.', bas: 'Un cachet est sous le minimum de la ligne choisie.', '?': "Choisissez l'emploi et le cachet de chaque personne dans la feuille de coût." }[min] },
  ];
}
/** Ce qu'il faut régler maintenant ; la déclaration d'embauche n'est possible que dans les 8 jours. */
export const aRegler = (contrat, now) => controles(contrat, now).filter((x) => !x.ok && !x.attend);

/** Ce qui se recopie dans Tiime, puis dans Chorus Pro pour une collectivité. `signe` : le contenu signé, pas un avenant en cours. */
export function facture(contrat, signe = contrat.data) {
  const { org, presta, repr, prix: { montant } } = signe, { dates, echeance } = computeDates(signe), pub = org.type === 'public', du = contrat.interne?.lignes;
  const lieu = [repr.lieuNom, repr.lieuAdresse].filter(Boolean).join(', ');
  const spectacle = `${presta.nature === 'animation' ? 'Animation' : 'Cession du spectacle'} « ${presta.titre} », ${new Intl.ListFormat('fr').format(dates.map((x) => dateLongue(x, { jour: false })))}${lieu ? `, ${lieu}` : ''}. Contrat ${contrat.ref}.`;
  // les lignes du devis ne servent que si le contrat signé est resté au même prix
  const lignes = du?.length && totalDevis(du) === n(montant) ? du.map((l, i) => ({ ...l, t: [l.titre, l.detail].filter(Boolean).join(', ') + (i ? '' : `. ${spectacle}`) })) : [{ t: spectacle, qte: 1, pu: n(montant) }];
  return {
    client: [['Client', org.nom], ['Adresse', orgAdresse(org)], ['SIRET', org.siret], ['E-mail', org.email], ...(pub ? [['Code service', org.chorusService], ["Numéro d'engagement", org.engagement]] : [])],
    lignes, total: n(montant), echeance,
    manque: [!org.siret?.trim() && 'le SIRET du client', pub && !org.engagement?.trim() && "le numéro d'engagement (demandez à la collectivité si elle en exige un)", pub && !org.chorusService?.trim() && 'le code service (même question)'].filter(Boolean),
  };
}

/** Où en est le paiement : payée, en retard, attendue, à faire, plus tard. */
export function etatFacture(contrat, now = new Date()) {
  const f = contrat.interne?.facture || {}, { last, echeance } = computeDates(contrat.data);
  if (f.payee) return ['payee', `Payée le ${jour(f.payee)}.`];
  const retard = echeance ? jours(echeance, now) : 0;
  if (retard > 0) return ['retard', `En retard de ${retard} jour${retard > 1 ? 's' : ''} : le règlement était attendu le ${dateLongue(echeance, { jour: false })}.`];
  if (f.envoyee) return ['attendue', `Envoyée le ${jour(f.envoyee)}.${echeance ? ` Règlement attendu le ${dateLongue(echeance, { jour: false })}.` : ''}`];
  if (last && jours(last, now) > 0) return ['afaire', 'Le spectacle a eu lieu : la facture est à faire.'];
  return ['plustard', 'À faire après la dernière représentation.'];
}

// ------------------------------------------------------------ écrans

const euro = 'min="0" step="0.01" inputmode="decimal"', entier = 'min="0" step="1" inputmode="numeric"';
const QUI = { creanyx: 'CREANYX', compagnie: 'Leur compagnie, qui me facture' };
export const carte = (id, titre, corps, ouvert) => `<details class="card" id="${id}" ${ouvert ? 'open' : ''}><summary>${titre}</summary><div class="card-body">${corps}</div></details>`;

/** Grille des minimums, coûts employeur et frais des réglages du site. */
const lireTarifs = () => api('tarifs_get').then(({ grille: G, coefs, frais }) => ({
  ...coefs, ...frais,
  // la première colonne est la plus élevée : le minimum reste juste même si l'artiste ne joue qu'une fois dans le mois
  groupes: [...G.artistes.map((g) => ({ t: g.titre, l: g.lignes.map(([l, v]) => ({ nom: l, type: 'artiste', min: v[0] })) })),
    { t: `Techniciens, journée de ${G.heuresTech} h`, l: G.techniciens.map((x) => ({ nom: x.niveau, type: 'technicien', min: cent(x.horaire * G.heuresTech) })) }],
}));

/** Enregistre au fil de la saisie, un envoi après l'autre. */
export function enregistreur(table, id, interne) {
  let file = Promise.resolve();
  const envoie = (cle) => { file = file.then(() => api('interne_save', { table, id, data: { [cle]: interne[cle] } })).catch((e) => toast(`Dossier non enregistré : ${e.message}`)); };
  const attente = {};
  return (cle) => (attente[cle] ||= debounce(() => envoie(cle), 500))();
}

/**
 * Feuille de coût. `sujet` : { table, id, interne, data, prix(), distance } du devis ou du contrat. Renvoie la fonction à appeler quand le prix change.
 */
export async function feuilleCout(box, sujet) {
  const T = await lireTarifs(), { interne, data } = sujet, offre = data.presta.offerId && !interne.cout ? (await api('offers_list')).offers.find((o) => o.id === data.presta.offerId) : null;
  const d = { cout: interne.cout || coutDepart(data, offre, sujet.distance, T) }, enregistre = enregistreur(sujet.table, sujet.id, interne), cle = (g, l) => `${g.t} : ${l.nom}`;
  const emplois = `<option value="">Choisir l'emploi</option>${T.groupes.map((g) => `<optgroup label="${esc(g.t)}">${g.l.filter((l) => l.min).map((l) => `<option value="${esc(cle(g, l))}">${esc(l.nom)}</option>`).join('')}</optgroup>`).join('')}`;
  box.innerHTML = carte('cout', 'Ce que cette date vous coûte', `<form class="cout"><p class="note">Pour vous seul : votre client ne voit jamais cette feuille.</p>
    <div class="grid">${select('cout.qui', 'Qui paie les artistes ?', QUI, { full: true })}
      <div class="full" data-qui="compagnie">${field('cout.achat', 'Prix demandé par la compagnie (€)', { type: 'number', attrs: euro })}</div></div>
    <div data-qui="creanyx"><div id="personnes"></div><button type="button" class="btn small" id="addPersonne">Ajouter une ligne</button></div>
    <div class="grid" style="margin-top:13px">${field('cout.km', "Kilomètres, aller simple", { type: 'number', attrs: entier })}${field('cout.vehicules', 'Véhicules', { type: 'number', attrs: entier })}
      ${field('cout.peages', 'Péages (€)', { type: 'number', attrs: euro })}${field('cout.repas', 'Nombre de repas', { type: 'number', attrs: entier })}
      ${field('cout.nuits', "Nuits d'hôtel, toutes personnes", { type: 'number', attrs: entier })}${field('cout.autres', 'Autres frais (€)', { type: 'number', attrs: euro })}</div>
    <div id="bilan" aria-live="polite"></div></form>`);
  const form = box.querySelector('form'), $ = (s) => form.querySelector(s);

  const bilan = () => {
    const c = d.cout, vente = sujet.prix(), r = coutDate(c, vente, T), p = r.postes, ligne = (t, v) => (v ? `<tr><td>${t}</td><td class="n">${prix(v)}</td></tr>` : '');
    form.querySelectorAll('[data-qui]').forEach((x) => { x.hidden = x.dataset.qui !== c.qui; });
    const [ton, texte] = r.manque.length ? ['warn', `Calcul incomplet. Il manque ${new Intl.ListFormat('fr').format(r.manque)}.`] : r.part <= 0 ? ['err', `Cette date vous fait perdre ${prix(-r.part)}.`]
      : r.pct < 10 ? ['warn', 'Votre part est sous 10 % du prix.'] : ['', ''];
    $('#bilan').innerHTML = `<table class="plain">${ligne('Prix de la compagnie', p.achat)}${ligne('Cachets et charges', p.salaires)}${ligne('Route et péages', p.route)}${ligne('Repas', p.repas)}${ligne('Hôtel', p.nuits)}${ligne('Autres frais', p.autres)}
        <tr><th>Coût de la date</th><th class="n">${prix(r.total)}</th></tr><tr><td>Prix de vente</td><td class="n">${prix(vente)}</td></tr></table>
      <p class="total"><span>Reste à CREANYX${r.pct === null ? '' : `, ${r.pct.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} % du prix`}</span><output>${prix(r.part)}</output></p>
      ${texte ? `<div class="alert ${ton}">${esc(texte)}</div>` : ''}
      ${c.qui === 'creanyx' ? `<p class="note">1 € de cachet brut compte ${T.artiste.cout.toLocaleString('fr-FR')} €, charges comprises${T.artiste.source === 'bulletin' ? ', d\'après votre bulletin' : ' (estimation : réglez-la sur un bulletin dans Outils, Tarifs minimum)'}.</p>` : ''}`;
  };
  const remplit = bindForm(form, d, (path, v) => {
    const [, champ, i, quoi] = path.split('.');
    if (champ === 'personnes' && quoi === 'emploi') {
      const p = d.cout.personnes[i], l = T.groupes.flatMap((g) => g.l.map((x) => ({ ...x, cle: cle(g, x) }))).find((x) => x.cle === v);
      Object.assign(p, { type: l?.type || 'artiste', min: l?.min ?? '' });
      if (l && n(p.brut) < l.min) p.brut = l.min; // le minimum est proposé, un cachet plus élevé reste
      personnes();
    }
    change();
  });
  const change = () => { interne.cout = d.cout; form.querySelectorAll('[data-min]').forEach(alerteMin); bilan(); enregistre('cout'); sujet.change?.(); };
  const alerteMin = (x) => { const p = d.cout.personnes[x.dataset.min], bas = n(p.brut) && n(p.brut) < n(p.min); x.className = bas ? 'alert err' : 'note'; x.textContent = n(p.min) ? `Minimum : ${prix(n(p.min))} brut.${bas ? ' Ce cachet est trop bas.' : ''}` : ''; };
  function personnes() {
    $('#personnes').innerHTML = d.cout.personnes.map((p, i) => `<div class="ligne" role="group" aria-label="Personnes, ligne ${i + 1}">
      <div class="ligne-titre"><label class="f">Emploi<select data-path="cout.personnes.${i}.emploi">${emplois}</select></label><button type="button" class="btn" data-retire="${i}" aria-label="Retirer la ligne ${i + 1}">✕</button></div>
      <div class="trois">${field(`cout.personnes.${i}.nb`, 'Personnes', { type: 'number', attrs: entier })}${field(`cout.personnes.${i}.cachets`, 'Cachets ou jours', { type: 'number', attrs: entier })}${field(`cout.personnes.${i}.brut`, 'Cachet brut (€)', { type: 'number', attrs: euro })}</div>
      <p class="note" data-min="${i}"></p></div>`).join('');
    remplit(); form.querySelectorAll('[data-min]').forEach(alerteMin);
  }
  $('#addPersonne').addEventListener('click', () => { d.cout.personnes.push({ ...PERSONNE }); personnes(); change(); $('.ligne:last-child select').focus(); });
  $('#personnes').addEventListener('click', (e) => { const b = e.target.closest('[data-retire]'); if (b) { d.cout.personnes.splice(+b.dataset.retire, 1); personnes(); change(); $('#addPersonne').focus(); } });
  personnes(); bilan();
  return bilan;
}

/** Contrat : coût, contrôle, facture. `signe` : le contenu signé, ou null. Renvoie la fonction à appeler quand le prix change. */
export async function dossierContrat(box, contrat, { signe = null, prixVente }) {
  const interne = contrat.interne = Array.isArray(contrat.interne) || !contrat.interne ? {} : contrat.interne;
  const enregistre = enregistreur('contracts', contrat.id, interne), vu = () => ({ ...contrat, interne });
  box.innerHTML = '<div data-cout></div><div data-controle></div><div data-facture></div>';
  const [cout, controle, fact] = box.children;

  // --- contrôle avant le spectacle
  const { first } = computeDates(contrat.data), proche = first && jours(new Date(), first) >= 0 && jours(new Date(), first) <= 14;
  const etats = () => { controle.querySelectorAll('[data-etat]').forEach((x) => {
    const c = controles(vu()).find((y) => y.id === x.dataset.etat);
    x.className = `etat ${c.ok ? 'ok' : c.attend ? '' : 'non'}`; x.querySelector('b').textContent = c.ok ? 'Fait' : c.attend ? 'Plus tard' : 'À faire'; x.querySelector('.note').textContent = c.d || '';
  }); };
  const dessineControle = () => {
    const saisie = { objet: field('controle.objet', "Numéro d'objet", { attrs: 'maxlength="40" autocomplete="off"' }), dpae: check('controle.dpae', 'Déclarations faites'), licence: check('controle.licence', 'Licence vérifiée') };
    controle.innerHTML = carte('controle', 'Contrôle avant le spectacle', `<form>${controles(vu()).map((c) => `<div class="etat" data-etat="${c.id}"><span>${esc(c.t)}</span><b></b><p class="note"></p>${saisie[c.id] || ''}</div>`).join('')}</form>`, controle.querySelector('details')?.open ?? proche);
    const d = { controle: interne.controle || {} };
    bindForm(controle.querySelector('form'), d, () => { interne.controle = d.controle; etats(); enregistre('controle'); })();
    etats();
  };

  // --- facture et paiement
  const dessineFacture = () => {
    if (!signe) { fact.innerHTML = carte('facture', 'Facture et paiement', '<p class="note">Les lignes de la facture seront prêtes ici dès que le contrat sera signé.</p>'); return; }
    const F = facture(vu(), signe), pub = signe.org.type === 'public', copie = (t, v) => `<div class="copie"><span><span class="note">${esc(t)}</span><br>${esc(v)}</span><button type="button" class="btn small" data-copie="${esc(v)}" aria-label="Copier : ${esc(t)}">Copier</button></div>`;
    const [code] = etatFacture(vu());
    fact.innerHTML = carte('facture', 'Facture et paiement', `<p id="etatFacture"></p>
      ${F.manque.length ? `<div class="alert warn">Il manque ${esc(new Intl.ListFormat('fr').format(F.manque))}.</div>` : ''}
      <p><b>À recopier dans Tiime</b>${pub ? '<br><span class="note">Déposez ensuite la facture sur Chorus Pro, avec le SIRET, le code service et le numéro d\'engagement.</span>' : ''}</p>
      ${F.client.filter(([, v]) => v).map(([t, v]) => copie(t, v)).join('')}
      ${F.lignes.map((l, i) => `${copie(F.lignes.length > 1 ? `Ligne ${i + 1}` : 'Ligne', l.t)}<p class="note">${n(l.qte).toLocaleString('fr-FR')} × ${prix(n(l.pu))} = ${prix(montantLigne(l))}</p>`).join('')}
      <p class="total"><span>Total de la facture</span><output>${prix(F.total)}</output></p>
      ${F.echeance ? `<p class="note">À payer avant le ${esc(dateLongue(F.echeance, { jour: false }))}, comme écrit au contrat.</p>` : ''}
      <form class="grid" style="margin-top:13px">${field('facture.numero', 'Numéro de la facture', { attrs: 'maxlength="40" autocomplete="off"' })}${field('facture.envoyee', 'Envoyée le', { type: 'date', attrs: `max="${todayISO()}"` })}${field('facture.payee', 'Payée le', { type: 'date', attrs: `max="${todayISO()}"` })}</form>`, ['afaire', 'retard'].includes(code));
    const d = { facture: interne.facture || {} }, etat = () => { const [c, t] = etatFacture(vu()), p = fact.querySelector('#etatFacture'); p.className = `alert ${{ payee: 'ok', retard: 'err', afaire: 'warn' }[c] || 'info'}`; p.textContent = t; };
    bindForm(fact.querySelector('form'), d, () => { interne.facture = d.facture; etat(); enregistre('facture'); })();
    fact.querySelectorAll('[data-copie]').forEach((b) => b.addEventListener('click', () => copyText(b.dataset.copie)));
    etat();
  };

  dessineControle(); dessineFacture();
  let qui = interne.cout?.qui;
  return feuilleCout(cout, { table: 'contracts', id: contrat.id, interne, data: deepClone(contrat.data), prix: prixVente,
    change: () => { if (interne.cout.qui !== qui) { qui = interne.cout.qui; dessineControle(); } else etats(); } });
}
