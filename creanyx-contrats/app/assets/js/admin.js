// Application d'administration (Louis / CREANYX) : contrats, catalogue, réglages.

import {
  store, api, registerPasskey, loginWithPasskey, passkeysSupported, deviceName,
} from './store.js?v=dev';
import {
  DEFAULT_SETTINGS, ORG_TYPES, PARTIES, newContractData, buildContract, buildAvenant, buildFromSnapshot, diffContract, computeDates, validate,
} from './contract.js?v=dev';
import { contractHTML, contractPDF, downloadPDF, fileName, signedFromRequest, toPdfImage } from './render.js?v=dev';
import {
  esc, euros, dateCourte, dateLongue, parseISO, getPath, setPath, debounce, deepClone, canonicalJSON, sha256Hex,
  urlToDataURL, uuid,
} from './util.js?v=dev';
import { toast, modal, confirmBox, copyText } from './ui.js?v=dev';
import {
  viewCommercial, viewDocuments, catalogueTabs, adviceBoxHTML, cronRetard, CRON_ALERTE, offerToPresta, guessSegment,
} from './commercial.js?v=dev';
import { viewOutils, sectionShell } from './outils.js?v=dev';
import { viewSite } from './site-admin.js?v=dev';

window.__crxStarted = true;
const app = document.getElementById('app');
let serverVersion = 'dev';
const STATUS = {
  brouillon: 'Brouillon', envoye: 'Envoyé – en attente', a_renvoyer: 'Modifié – à renvoyer',
  modification_demandee: 'Modification demandée', signe: 'Signé',
  avenant: 'Signé – avenant en préparation', avenant_envoye: 'Signé – avenant envoyé',
};
const SIGNED_STATES = ['signe', 'avenant', 'avenant_envoye'];
const isSigned = (c) => SIGNED_STATES.includes(c.status);
const docLabel = (r) => (r.kind === 'avenant' ? `Avenant n°${r.amend_no}` : `Contrat v${r.version}`);

let settings = { ...DEFAULT_SETTINGS };
const defaultImages = {
  logo: new URL('../img/logo.png', import.meta.url).toString(),
  signature: new URL('../img/signature.png', import.meta.url).toString(),
};

// ------------------------------------------------------------ helpers UI

function images() {
  return { logo: settings.logo || defaultImages.logo, signature: settings.signature || defaultImages.signature };
}

function setNav(name) {
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === name));
}

function firstDate(c) { return computeDates(c.data).first; }

async function nextRef(test = false) {
  const year = new Date().getFullYear();
  const prefix = `${test ? 'TEST' : (settings.refPrefix || 'CRX')}-${year}-`;
  const nums = (await store.listContracts()).map((c) => c.ref || '').filter((r) => r.startsWith(prefix))
    .map((r) => parseInt(r.slice(prefix.length), 10)).filter((n) => !Number.isNaN(n));
  return `${prefix}${String((nums.length ? Math.max(...nums) : 0) + 1).padStart(3, '0')}`;
}

/** Crée un contrat (réel ou de test) et ouvre l'éditeur. */
async function createContract(test = false) {
  const data = newContractData(settings);
  data.test = test;
  const c = await store.saveContract({ ref: await nextRef(test), status: 'brouillon', version: 1, is_test: test, data });
  window.location.hash = `#/c/${c.id}`;
}

/** Nouveau contrat pré-rempli (demande reçue d'un espace programmateur). */
async function createContractFrom({ org = {}, offer = null, lieu = '', note = '', patch = null }) {
  const data = newContractData(settings);
  Object.assign(data.org, Object.fromEntries(Object.entries(org).filter(([, v]) => v)));
  data.org.segment = guessSegment(data.org.nom);
  if (data.org.segment === 'mairie') data.org.type = 'public';
  if (offer) {
    const p = offerToPresta(offer);
    Object.assign(data.presta, p.presta);
    if (p.duree) data.repr.duree = p.duree;
    if (p.sono) data.repr.sono = p.sono;
    if (p.lumiere) data.repr.lumiere = p.lumiere;
    if (p.prix) data.prix.montant = p.prix;
  }
  if (lieu) data.repr.lieuNom = lieu;
  if (note) data.repr.horaires = `Date souhaitée par le client : ${note}`;
  if (patch) patch(data); // demande du site : dates, VHR, prix estimé…
  const c = await store.saveContract({ ref: await nextRef(false), status: 'brouillon', version: 1, is_test: false, data });
  window.location.hash = `#/c/${c.id}`;
}
const commercialCtx = () => ({ settings, computeDates, createContractFrom });

function signLink(token) {
  // Page publique de signature : dossier parent de l'espace de gestion.
  const base = new URL('../', window.location.href);
  base.hash = token;
  return base.toString();
}

const cleanData = (data) => { const x = deepClone(data); x.avenantNote = ''; return x; };

/** Contenu figé envoyé aux signataires : données + identité CREANYX (sans le catalogue). Avenant : état signé de référence en plus. */
function makeSnapshot(contract, version, avenant = null) {
  const { catalogue, emailNotification, ...company } = settings; // ni le catalogue ni l'e-mail privé de notification
  const snap = { ref: contract.ref, version, issuedAt: new Date().toISOString(), data: cleanData(contract.data), settings: company };
  if (avenant) Object.assign(snap, { kind: 'avenant', number: avenant.number, contractSignedAt: avenant.contractSignedAt, baseData: cleanData(avenant.baseData), note: contract.data.avenantNote || '' });
  return snap;
}

async function snapshotImages(snapshot) {
  return {
    logo: snapshot.settings.logo || await urlToDataURL(defaultImages.logo),
    signature: snapshot.settings.signature || await urlToDataURL(defaultImages.signature),
  };
}

const fmtDT = (iso) => (iso ? new Date(iso).toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' }) : '—');

/** PDF signé à partir d'une demande signée (contenu figé, pas les données actuelles). */
async function downloadSignedPDF(req) {
  const snap = req.snapshot;
  const doc = buildFromSnapshot(snap);
  await downloadPDF(contractPDF(doc, await snapshotImages(snap), signedFromRequest(req, fmtDT)), fileName(doc, req.status === 'signe' ? '_SIGNE' : '_SIGNATURES_EN_COURS'));
}

/** Demande signée la plus récente (contrat ou avenant) : référence pour l'avenant suivant. */
const lastSignedReq = (reqs) => reqs.filter((r) => r.status === 'signe').sort((a, b) => (b.signed_at || '').localeCompare(a.signed_at || ''))[0];

// ------------------------------------------------------------ routeur

let enCours = Promise.resolve();
/** Une seule page se dessine à la fois : une page lente, déjà quittée, ne recouvre plus la suivante (8 s d'attente au plus). */
function route() {
  const { hash } = window.location;
  const libre = Promise.race([enCours, new Promise((ok) => { setTimeout(ok, 8000); })]);
  enCours = libre.then(() => (window.location.hash === hash ? drawPage() : null));
}

async function drawPage() {
  const hash = window.location.hash.replace(/^#/, '') || '/';
  const [, view, id, arg] = hash.split('/');
  window.scrollTo(0, 0);
  try {
    if (!view) { setNav('accueil'); await viewDashboard(); } else if (view === 'contrats') { setNav('contrats'); await viewList(); } else if (view === 'archives') { setNav('contrats'); await viewArchives(id); } else if (view === 'c') { setNav('contrats'); await viewEditor(id); } else if (view === 'catalogue') { setNav('catalogue'); await catalogueTabs(id, viewCatalogue); } else if (view === 'commercial') { setNav('commercial'); await viewCommercial(id, arg, commercialCtx()); } else if (view === 'documents') { window.location.replace('#/parametres/documents'); } else if (view === 'signatures') { window.location.replace(`#/outils/signatures${id ? `/${id}` : ''}`); } else if (view === 'outils') { setNav('outils'); await viewOutils(id, arg); } else if (view === 'site') { setNav('site'); await viewSite(id, arg); } else if (view === 'parametres') { setNav('parametres'); sectionShell('Réglages', 'parametres', { '': 'Général', documents: 'Documents administratifs' }, id === 'documents' ? 'documents' : ''); await (id === 'documents' ? viewDocuments() : viewSettings()); } else { window.location.hash = '#/'; }
  } catch (e) {
    console.error(e);
    app.innerHTML = `<div class="alert err">Erreur : ${esc(e.message)}</div><a class="btn" href="#/">Retour</a>`;
  }
}

// ------------------------------------------------------------ liste

async function viewList() {
  const contracts = await store.listContracts();
  app.innerHTML = `
    <div class="toolbar">
      <h1 style="margin:0;flex:1">Contrats</h1>
      <a class="btn" href="#/archives">🗄 Archives</a>
      <button class="btn" id="csv" title="Export des contrats pour la comptabilité (Time, tableur)">⬇ CSV</button>
      <button class="btn" id="newTest" title="Contrat d'essai : filigrane SPÉCIMEN, hors statistiques, supprimable">🧪 Contrat test</button>
      <button class="btn primary" id="new">+ Nouveau contrat</button>
    </div>
    <div class="toolbar">
      <input type="search" id="q" placeholder="Rechercher (client, prestation, référence)…">
      <select id="fs" style="max-width:220px"><option value="">Tous les statuts</option>
        ${Object.entries(STATUS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
      <label class="check" style="min-height:0"><input type="checkbox" id="showTests" checked> Afficher les tests</label>
    </div>
    <div id="list"></div>`;
  const render = () => {
    const q = app.querySelector('#q').value.trim().toLowerCase();
    const fs = app.querySelector('#fs').value;
    const showTests = app.querySelector('#showTests').checked;
    const rows = contracts.filter((c) => (showTests || !c.is_test) && (!fs || c.status === fs) && (!q || [c.ref, c.data.org?.nom, c.data.presta?.titre, c.data.repr?.lieuNom]
      .join(' ').toLowerCase().includes(q)));
    app.querySelector('#list').innerHTML = rows.length ? `<div class="list">${rows.map((c) => {
      const d = firstDate(c);
      return `<a class="item" href="#/c/${c.id}">
        <div class="row"><span class="t">${esc(c.data.org?.nom || 'Sans organisateur')}</span><span class="spacer"></span>
        ${c.is_test ? '<span class="badge test">🧪 Test</span>' : ''}<span class="badge ${c.status}">${STATUS[c.status] || c.status}</span></div>
        <div class="s">${esc(c.data.presta?.titre || '—')}</div>
        <div class="meta"><span>${d ? dateCourte(d) : 'Date à définir'} · ${euros(c.data.prix?.montant)}</span><span class="note">${esc(c.ref || '')}</span></div>
      </a>`;
    }).join('')}</div>` : `<div class="empty">${contracts.length ? 'Aucun résultat.' : 'Aucun contrat pour l\'instant.<br>Créez votre premier contrat avec « + Nouveau contrat ».'}</div>`;
  };
  app.querySelector('#q').addEventListener('input', render);
  app.querySelector('#fs').addEventListener('change', render);
  app.querySelector('#showTests').addEventListener('change', render);
  app.querySelector('#new').addEventListener('click', () => createContract(false));
  app.querySelector('#newTest').addEventListener('click', () => createContract(true));
  app.querySelector('#csv').addEventListener('click', () => csvDialog(contracts));
  render();
}

// ------------------------------------------------------------ export CSV (comptabilité)

function csvDialog(contracts) {
  const years = [...new Set(contracts.filter((c) => !c.is_test).map((c) => firstDate(c)?.getFullYear()).filter(Boolean))].sort((a, b) => b - a);
  const now = new Date().getFullYear();
  if (!years.includes(now)) years.unshift(now);
  modal(`<h3>Export CSV pour la comptabilité</h3>
    <p class="note">Fichier compatible Excel, Numbers et l'import de Time (séparateur point-virgule, montants avec virgule). Les contrats de test sont exclus.</p>
    <label class="f">Année de représentation<select id="cy"><option value="">Toutes</option>${years.map((y) => `<option ${y === now ? 'selected' : ''}>${y}</option>`).join('')}</select></label>
    <label class="check"><input type="checkbox" id="cs" checked> Contrats signés uniquement</label>
    <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn" data-close>Annuler</button><button class="btn primary" id="go">⬇ Télécharger</button></div>`, (m, close) => {
    m.querySelector('#go').onclick = async () => {
      const y = m.querySelector('#cy').value, only = m.querySelector('#cs').checked;
      const D = await api('overview');
      const csv = buildCSV(D, y ? Number(y) : null, only);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([csv.text], { type: 'text/csv;charset=utf-8' }));
      a.download = `creanyx-contrats-${y || 'tout'}${only ? '-signes' : ''}.csv`; a.click();
      close(); toast(`${plural(csv.count, 'contrat')} exporté(s)`);
    };
  });
}

function buildCSV(D, year, onlySigned) {
  const q = (v) => { const t = String(v ?? '').replace(/\r?\n/g, ' '); return /[";]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const num = (n) => (Number(n) || 0).toFixed(2).replace('.', ',');
  const day = (iso) => (iso ? dateCourte(new Date(iso)) : '');
  const reqsBy = {}; D.requests.forEach((r) => { (reqsBy[r.contract_id] ||= []).push(r); });
  const head = ['Référence', 'Statut', 'Client', 'Type de client', 'SIRET', 'Adresse', 'E-mail', 'Prestation', 'Date(s)', 'Lieu', 'Montant (€)', 'Délai de paiement', 'Échéance', 'Signé le', 'Signataire(s)', 'Avenants signés', 'N° engagement / Chorus'];
  const rows = D.contracts.filter((c) => !c.is_test).map((c) => ({ c, cd: computeDates(c.data) }))
    .filter(({ c, cd }) => (!onlySigned || isSigned(c)) && (!year || cd.first?.getFullYear() === year))
    .sort((a, b) => (a.cd.first || 0) - (b.cd.first || 0));
  const lines = rows.map(({ c, cd }) => {
    const d = c.data, o = d.org || {};
    const rs = (reqsBy[c.id] || []).filter((r) => r.status === 'signe');
    const main = rs.find((r) => r.kind !== 'avenant');
    return [c.ref, STATUS[c.status] || c.status, o.nom, ORG_TYPES[o.type] || '', o.siret, [o.adresse, o.cp, o.ville].filter(Boolean).join(' '), o.email,
      d.presta?.titre, cd.dates.map(dateCourte).join(', '), [d.repr?.lieuNom, d.repr?.lieuAdresse].filter(Boolean).join(' – '), num(d.prix?.montant),
      cd.delai === '30jfdm' ? '30 jours fin de mois' : '30 jours', cd.echeance ? dateCourte(cd.echeance) : '', day(main?.signed_at),
      (main?.signers || []).map((x) => x.name).join(', ') || main?.signer_name || '', rs.filter((r) => r.kind === 'avenant').length || '',
      [o.chorusService, o.engagement].filter(Boolean).join(' / ')].map(q).join(';');
  });
  const total = rows.reduce((a, { c }) => a + (Number(c.data.prix?.montant) || 0), 0);
  lines.push(['', '', '', '', '', '', '', '', '', 'TOTAL', num(total)].map(q).join(';'));
  return { text: `\ufeff${[head.map(q).join(';'), ...lines].join('\r\n')}\r\n`, count: rows.length };
}

// ------------------------------------------------------------ éditeur

const opt = (obj, cur) => Object.entries(obj).map(([k, v]) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${esc(v)}</option>`).join('');
const CHARGE_OPTS = { creanyx: 'À la charge de CREANYX', organisateur: "À la charge de l'Organisateur", na: 'Sans objet' };
const PLAN_B_OPTS = { '': 'Rien de prévu (force majeure)', report: 'Report à une autre date', spectacle: 'Autre spectacle, même date' };
const VHR_OPTS = { inclus: 'Inclus dans le prix', organisateur: "À la charge de l'Organisateur", na: 'Sans objet' };

function field(path, label, { type = 'text', hint = '', full = false, ph = '', attrs = '' } = {}) {
  return `<label class="f ${full ? 'full' : ''}">${esc(label)}${hint ? ` <span class="hint">${esc(hint)}</span>` : ''}
    ${type === 'textarea'
    ? `<textarea data-path="${path}" placeholder="${esc(ph)}" ${attrs}></textarea>`
    : `<input type="${type}" data-path="${path}" placeholder="${esc(ph)}" ${attrs}>`}</label>`;
}
function select(path, label, options, { full = false } = {}) {
  return `<label class="f ${full ? 'full' : ''}">${esc(label)}<select data-path="${path}">${opt(options)}</select></label>`;
}
function check(path, label) {
  return `<label class="check"><input type="checkbox" data-path="${path}"> ${esc(label)}</label>`;
}
function section(n, title, body, open = false) {
  return `<details class="card" ${open ? 'open' : ''}><summary><span class="num">${n}</span>${esc(title)}</summary><div class="card-body">${body}</div></details>`;
}

async function viewEditor(id) {
  let contract = await store.getContract(id);
  const siteOffers = await api('offers_list').then((r) => r.offers.filter((o) => !o.hidden)).catch(() => []);
  const segments = await api('advice_get').then((r) => r.segments).catch(() => ({}));
  if (!contract) { app.innerHTML = '<div class="alert err">Contrat introuvable.</div><a class="btn" href="#/">Retour</a>'; return; }
  contract.data = { ...newContractData(settings), ...contract.data };
  const all = await store.listContracts();
  const pastOrgs = [];
  const seen = new Set();
  all.forEach((c) => { const o = c.data.org; if (o?.nom && !seen.has(o.nom) && c.id !== id) { seen.add(o.nom); pastOrgs.push(o); } });

  const reqs0 = await store.listRequests(contract.id);
  const hasRequests = reqs0.length > 0;
  // Une fois le contrat signé, toute modification passe par un avenant.
  const signedContractReq = reqs0.find((r) => r.status === 'signe' && r.kind !== 'avenant');
  if (signedContractReq && !SIGNED_STATES.includes(contract.status)) {
    contract.status = reqs0.some((r) => r.status === 'en_attente') ? 'avenant_envoye' : 'avenant';
    contract = await store.saveContract(contract);
    contract.data = { ...newContractData(settings), ...contract.data };
  }
  const d = contract.data;
  d.test = Boolean(contract.is_test);
  d.signataires ||= [];
  const locked = contract.status === 'signe';
  const amending = Boolean(signedContractReq) && !locked;
  const baseReq = lastSignedReq(reqs0);
  const amendNo = reqs0.filter((r) => r.status === 'signe' && r.kind === 'avenant').length + 1;

  app.innerHTML = `
    <div class="editor-head">
      <a class="btn small" href="#/contrats">‹ Contrats</a>
      <h1>${esc(contract.ref || 'Contrat')}</h1>
      ${contract.is_test ? '<span class="badge test">🧪 Test</span>' : ''}
      <span class="badge ${contract.status}" id="statusBadge">${STATUS[contract.status]}</span>
      <span class="spacer"></span>
      <span class="savestate" id="saveState"></span>
    </div>
    <div class="editor">
      <div>
        ${contract.is_test ? `<div class="alert err">🧪 <b>Contrat de test.</b> Filigrane « SPÉCIMEN » sur l'aperçu, le PDF et la page client ; non compté dans les statistiques ; supprimable même signé.
          ${hasRequests ? '' : '<br><button class="btn small" id="toReal" style="margin-top:8px">Transformer en vrai contrat</button>'}</div>`
    : (hasRequests ? '' : '<div class="row" style="margin-bottom:10px"><button class="btn small" id="toTest">🧪 Passer en contrat de test</button></div>')}
        <div id="sigPanel"></div>
        <form id="form" autocomplete="off">
        ${amending ? `<div class="card avenant-card"><div class="card-body" style="padding-top:14px">
          <h2 class="section" style="margin-top:0">✎ Avenant n°${amendNo} en préparation</h2>
          <p class="note">Modifiez ci-dessous les éléments du contrat : chaque changement est repris automatiquement dans l'avenant (aperçu). Le contrat signé reste inchangé et téléchargeable.</p>
          <label class="f full">Objet ou précisions de l'avenant <span class="hint">(facultatif, apparaît à l'article 1)</span>
            <textarea data-path="avenantNote" rows="3" placeholder="Ex. : À la demande de L'ORGANISATEUR, la représentation est reportée et l'horaire avancé."></textarea></label>
          <div id="avChanges" class="computed" style="margin-top:10px"></div>
          <div class="row" style="margin-top:10px"><button type="button" class="btn small danger" id="cancelAv">Annuler l'avenant</button></div>
        </div></div>` : ''}
        <fieldset ${locked ? 'disabled' : ''}>
          ${section(1, 'Organisateur', `
            <div class="seg" style="margin-bottom:12px">${Object.entries(ORG_TYPES).map(([k, v]) => `<label><input type="radio" name="orgtype" value="${k}" data-path="org.type"><span>${esc(v)}</span></label>`).join('')}</div>
            <label class="f" style="margin-bottom:12px">Type de client <span class="hint">(statistiques et conseils commerciaux, n'apparaît pas sur le contrat)</span>
              <select data-path="org.segment"><option value="">—</option>${Object.entries(Object.entries(segments).reduce((g, [k, s]) => { (g[s.groupe] ||= []).push([k, s]); return g; }, {}))
    .map(([g, list]) => `<optgroup label="${esc(g)}">${list.map(([k, s]) => `<option value="${esc(k)}">${esc(s.label)}</option>`).join('')}</optgroup>`).join('')}</select></label>
            <div class="grid">
              <label class="f full">Nom de l'organisateur
                <input data-path="org.nom" list="orgList" placeholder="Ex. Mairie de Chéronnac, Association…">
                <datalist id="orgList">${pastOrgs.map((o) => `<option value="${esc(o.nom)}">`).join('')}</datalist>
                <span class="hint">Un client déjà connu ? Choisissez-le : ses coordonnées sont reprises.</span>
              </label>
              ${field('org.adresse', 'Adresse', { full: true })}
              ${field('org.cp', 'Code postal', { attrs: 'inputmode="numeric"' })}
              ${field('org.ville', 'Ville')}
              ${field('org.representant', 'Représenté(e) par', { ph: 'Prénom NOM' })}
              ${field('org.qualite', 'En qualité de', { ph: 'Maire, Président(e), Directeur…' })}
              ${field('org.email', 'E-mail', { type: 'email' })}
              ${field('org.telephone', 'Téléphone', { type: 'tel' })}
              ${field('org.siret', 'SIRET', { attrs: 'inputmode="numeric"' })}
              ${field('org.licence', 'N° de licence spectacles', { hint: '(si l\'organisateur en a une)' })}
              <div class="full public-only grid" style="grid-template-columns:1fr 1fr">
                ${field('org.chorusService', 'Code service Chorus Pro', { hint: '(facultatif)' })}
                ${field('org.engagement', "N° d'engagement / bon de commande", { hint: '(facultatif)' })}
              </div>
            </div>
            <h3 class="sub">Signataires supplémentaires</h3>
            <p class="note">Par défaut, seul le représentant ci-dessus signe. Ajoutez un 2e signataire (ex. maire + régisseur) ou une partie intervenante (contrat tripartite avec un partenaire). Chacun reçoit son propre lien ; le document est signé quand tous ont signé.</p>
            <div id="signataires"></div>
            <button type="button" class="btn small" id="addSigner">+ Ajouter un signataire</button>`, true)}
          ${section(2, 'Spectacle / prestation', `
            <div class="grid">
              <label class="f full">Partir d'une prestation du catalogue
                <select id="fromCatalogue"><option value="">— Prestation sur mesure —</option>
                ${siteOffers.length ? `<optgroup label="Prestations du site">${siteOffers.map((o) => `<option value="site:${esc(o.id)}">${esc(o.title)}</option>`).join('')}</optgroup>` : ''}
                <optgroup label="Modèles">${(settings.catalogue || []).map((p) => `<option value="${esc(p.id)}">${esc(p.titre)}</option>`).join('')}</optgroup></select>
              </label>
              ${field('presta.titre', 'Titre', { full: true, ph: "Ex. Animations artistiques – Le Bal de l'Éclipse" })}
              <div class="full seg">
                <label><input type="radio" name="nature" value="spectacle" data-path="presta.nature"><span>Spectacle</span></label>
                <label><input type="radio" name="nature" value="animation" data-path="presta.nature"><span>Animation</span></label>
              </div>
              ${field('presta.genre', 'Genre', { ph: 'Spectacle jeune public, animation événementielle…' })}
              ${field('presta.intervenants', 'Interprété par', { hint: '(vide = artistes de CREANYX)', ph: 'Compagnie X, Prénom NOM…' })}
              ${field('presta.description', 'Description', { type: 'textarea', full: true, ph: 'Contenu de la prestation, nombre d\'artistes, déroulé…' })}
              <div class="full row"><button type="button" class="btn small" id="saveToCat">☆ Enregistrer dans le catalogue</button></div>
            </div>`)}
          ${section(3, 'Date, lieu et technique', `
            <div class="grid">
              ${field('repr.lieuNom', 'Lieu', { ph: 'Salle des fêtes, Château de…' })}
              ${field('repr.lieuAdresse', 'Adresse du lieu', { ph: 'Rue, CP, ville' })}
              <div class="f full"><span>Date(s) de représentation</span><div class="dates" id="dates"></div>
                <button type="button" class="btn small" id="addDate" style="align-self:flex-start">+ Ajouter une date</button></div>
              ${field('repr.nbRepresentations', 'Nombre de représentations', { type: 'number', attrs: 'min="1" inputmode="numeric"' })}
              ${field('repr.horaires', 'Horaires de passage', { ph: '18h30 – 20h30' })}
              ${field('repr.duree', 'Durée', { ph: 'Environ 1 heure' })}
              ${field('repr.arrivee', 'Arrivée / mise à disposition du lieu', { ph: '1 heure avant, 16h…' })}
              ${field('repr.repetition', 'Répétition', { ph: 'Le jour même, sans objet…' })}
              ${select('repr.sono', 'Sonorisation', CHARGE_OPTS)}
              ${select('repr.lumiere', 'Lumière', CHARGE_OPTS)}
              <div class="full">${check('repr.pleinAir', 'Représentation en plein air')}${check('repr.loges', 'Loge à fournir par l\'organisateur')}${check('repr.parking', 'Stationnement à proximité')}${check('repr.ficheTechnique', 'Fiche technique annexée')}</div>
            </div>`)}
          ${section(4, 'Prix et paiement', `
            <div class="grid">
              ${field('prix.montant', 'Prix de cession (€)', { type: 'number', attrs: 'min="0" step="0.01" inputmode="decimal"' })}
              <label class="f">Délai de paiement
                <select data-path="prix.delai" id="delai"><option value="30j">30 jours après la représentation</option><option value="30jfdm">30 jours fin de mois</option></select></label>
              <div class="full computed" id="computedPay"></div>
              <p class="note full">${esc(settings.mentionTVA)} Pas d'acompte. Pénalités de retard légales calculées selon le type d'organisateur.</p>
            </div>`)}
          ${section(5, 'Défraiements (transport, repas, hébergement)', `
            <div class="grid">
              ${select('vhr.transport', 'Transport', VHR_OPTS)}
              ${select('vhr.repas', 'Repas', VHR_OPTS)}
              ${select('vhr.hebergement', 'Hébergement', VHR_OPTS)}
              ${field('vhr.precisions', 'Précisions', { type: 'textarea', full: true, ph: 'Nombre de repas, régimes, nombre de chambres…' })}
            </div>`)}
          ${section(6, 'Annulation et interdiction', `
            <div class="grid">
              ${field('annulation.j1', 'Sans frais jusqu\'à (jours avant)', { type: 'number', attrs: 'min="0" inputmode="numeric"' })}
              ${field('annulation.pct1', 'Puis indemnité de (%)', { type: 'number', attrs: 'min="0" max="100" inputmode="numeric"' })}
              ${field('annulation.j2', 'À moins de (jours avant)', { type: 'number', attrs: 'min="0" inputmode="numeric"' })}
              ${field('annulation.pct2', 'Indemnité de (%)', { type: 'number', attrs: 'min="0" max="100" inputmode="numeric"' })}
              <div class="full computed" id="computedCancel"></div>
              ${select('planB.type', 'Si le préfet ou le maire interdit la représentation (sécheresse, risque d\'incendie…)', PLAN_B_OPTS, { full: true })}
              <div class="full" data-planb="report">${field('planB.date', 'Date de report', { type: 'date', hint: 'même lieu, même prix' })}</div>
              <div class="full grid" data-planb="spectacle">
                ${field('planB.spectacle', 'Spectacle de remplacement', { attrs: 'list="planbList"' })}
                ${field('planB.prix', 'Son prix (€)', { type: 'number', attrs: 'min="0" step="0.01" inputmode="decimal"' })}
                <datalist id="planbList">${siteOffers.map((o) => `<option value="${esc(o.title)}">`).join('')}</datalist>
                <p class="note full">Réservez ce spectacle auprès des artistes avant d'envoyer le contrat : il doit pouvoir jouer ce jour-là.</p>
              </div>
              <div class="full grid" data-planb="report spectacle">
                ${field('planB.partie', 'Partie visée', { hint: 'vide : tout le spectacle', ph: 'le feu d\'artifice' })}
                ${field('planB.part', 'Sa part du prix (€)', { type: 'number', attrs: 'min="0" step="0.01" inputmode="decimal"' })}
              </div>
            </div>`)}
          ${section(7, 'Clauses et rédaction', `
            <div class="grid">
              <label class="f full">Photos / vidéos par l'organisateur
                <select data-path="captation"><option value="communication">Autorisées pour sa communication (non commerciale)</option><option value="interdite">Interdites sans accord écrit</option></select></label>
              ${field('clausesParticulieres', 'Clauses particulières', { type: 'textarea', full: true, ph: 'Une ligne vide sépare deux paragraphes. Ex. : L\'ORGANISATEUR met le lieu à disposition au moins 1 h avant le spectacle.' })}
              ${field('redactionDate', 'Date de rédaction', { type: 'date' })}
              ${field('lieuSignature', 'Fait à')}
            </div>`)}
        </fieldset>
        </form>
        <div class="row" style="margin-top:8px">${!signedContractReq || contract.is_test ? '<button class="btn danger small" id="del">Supprimer ce contrat</button>' : ''}<button class="btn small" id="dup">Dupliquer</button></div>
      </div>
      <div class="preview-pane" id="previewPane">
        <button class="btn preview-close only-mobile" id="closePreview">✕ Fermer</button>
        <div id="preview"></div>
      </div>
    </div>
    <div class="actionbar">
      <button class="btn only-mobile" id="openPreview">👁 Aperçu</button>
      <button class="btn" id="pdf">⬇ PDF${locked ? ' signé' : ''}</button>
      <button class="btn gold" id="send" ${locked ? 'hidden' : ''}>✍︎ Envoyer<span class="hide-sm"> ${amending ? "l'avenant" : 'pour signature'}</span></button>
    </div>`;

  const form = app.querySelector('#form');
  form.addEventListener('submit', (e) => e.preventDefault());

  // --- liaison formulaire <-> modèle
  function fillForm() {
    form.querySelectorAll('[data-path]').forEach((el) => {
      const v = getPath(d, el.dataset.path);
      if (el.type === 'checkbox') el.checked = Boolean(v);
      else if (el.type === 'radio') el.checked = el.value === v;
      else el.value = v ?? '';
    });
    renderDates();
  }

  function renderSignataires() {
    const box = app.querySelector('#signataires');
    box.innerHTML = d.signataires.map((x, i) => `<div class="signer-box">
      <div class="grid">
        <label class="f full">Signataire n° ${i + 2}<select data-path="signataires.${i}.partie">${opt(PARTIES)}</select></label>
        <div class="full grid" data-tiers="${i}" style="grid-template-columns:1fr 1fr">
          ${field(`signataires.${i}.organisme`, 'Organisme', { full: true, ph: 'Association, société partenaire…' })}
          ${field(`signataires.${i}.adresse`, 'Adresse', { full: true })}
          ${field(`signataires.${i}.siret`, 'SIRET', { attrs: 'inputmode="numeric"' })}
          ${field(`signataires.${i}.role`, 'Intervient en tant que', { ph: 'co-organisateur, mécène…' })}
        </div>
        ${field(`signataires.${i}.nom`, 'Nom et prénom', { ph: 'Prénom NOM' })}
        ${field(`signataires.${i}.qualite`, 'Qualité', { ph: 'Régisseur, Président(e)…' })}
        ${field(`signataires.${i}.email`, 'E-mail', { type: 'email', full: true })}
        <div class="full"><button type="button" class="btn small danger" data-rmsig="${i}">Retirer ce signataire</button></div>
      </div></div>`).join('');
    box.querySelectorAll('[data-rmsig]').forEach((b) => b.addEventListener('click', () => { d.signataires.splice(+b.dataset.rmsig, 1); renderSignataires(); fillForm(); changed(); }));
  }

  function renderDates() {
    const box = app.querySelector('#dates');
    if (!d.repr.dates.length) d.repr.dates = [''];
    box.innerHTML = d.repr.dates.map((x, i) => `<div class="d"><input type="date" value="${esc(x)}" data-di="${i}">
      ${d.repr.dates.length > 1 ? `<button type="button" class="btn small" data-rm="${i}" aria-label="Retirer">✕</button>` : ''}</div>`).join('');
    box.querySelectorAll('[data-di]').forEach((el) => el.addEventListener('change', () => { d.repr.dates[+el.dataset.di] = el.value; changed(); }));
    box.querySelectorAll('[data-rm]').forEach((el) => el.addEventListener('click', () => { d.repr.dates.splice(+el.dataset.rm, 1); renderDates(); changed(); }));
  }

  function updateConditional() {
    app.querySelectorAll('[data-planb]').forEach((el) => { el.hidden = !el.dataset.planb.split(' ').includes(d.planB.type); });
    app.querySelectorAll('[data-tiers]').forEach((el) => { el.hidden = d.signataires[+el.dataset.tiers]?.partie !== 'tiers'; });
    if (amending) {
      const ch = diffContract(baseReq.snapshot.data, d);
      app.querySelector('#avChanges').innerHTML = ch.length ? `<b>${plural(ch.length, 'modification')} détectée(s) :</b><ul style="margin:6px 0 0 18px;padding:0">${ch.map((x) => `<li>${esc(x.text)}</li>`).join('')}</ul>`
        : 'Aucune modification détectée pour l\'instant par rapport à la version signée.';
    }
    const pub = d.org.type === 'public';
    app.querySelectorAll('.public-only').forEach((el) => { el.hidden = !pub; });
    const delai = app.querySelector('#delai');
    delai.disabled = locked || pub;
    if (pub) delai.value = '30j';
    const c = computeDates(d);
    app.querySelector('#computedPay').innerHTML = c.echeance
      ? `Échéance de paiement : <b>${dateLongue(c.echeance)}</b>${pub ? ' (délai légal de 30 jours pour les organismes publics, facture via Chorus Pro)' : ''}`
      : 'Renseignez la date de représentation pour calculer l\'échéance.';
    const a = d.annulation;
    app.querySelector('#computedCancel').innerHTML = c.first
      ? `Sans frais avant le <b>${dateCourte(c.limite1)}</b> · ${a.pct1} % du ${dateCourte(c.limite1)} au ${dateCourte(c.limite2)} · ${a.pct2} % à partir du <b>${dateCourte(c.limite2)}</b>`
      : 'Les dates limites seront calculées à partir de la date de représentation.';
  }

  const currentDoc = () => (amending
    ? buildAvenant({ number: amendNo, ref: contract.ref, version: contract.version, contractSignedAt: signedContractReq.signed_at, baseData: baseReq.snapshot.data, data: d, note: d.avenantNote }, settings)
    : buildContract(d, settings, { ref: contract.ref, version: contract.version }));
  const renderPreview = () => {
    app.querySelector('#preview').innerHTML = contractHTML(currentDoc(), images());
  };
  const debouncedPreview = debounce(renderPreview, 250);

  const save = debounce(async () => {
    try {
      contract = await store.saveContract(contract);
      app.querySelector('#saveState').textContent = `Enregistré ${new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
    } catch (e) { app.querySelector('#saveState').textContent = `⚠ Non enregistré : ${e.message}`; }
  }, 600);

  function changed() {
    if (['envoye', 'modification_demandee', 'avenant_envoye'].includes(contract.status)) {
      contract.status = contract.status === 'avenant_envoye' ? 'avenant' : 'a_renvoyer';
      const b = app.querySelector('#statusBadge'); b.className = `badge ${contract.status}`; b.textContent = STATUS[contract.status];
      toast('Contrat modifié : renvoyez un nouveau lien de signature.');
    }
    contract.data = d;
    app.querySelector('#saveState').textContent = 'Enregistrement…';
    updateConditional();
    debouncedPreview();
    save();
  }

  const onField = (e) => {
    const el = e.target; if (!el.dataset.path) return;
    if (e.type === 'change' && !(el.type === 'checkbox' || el.type === 'radio' || el.tagName === 'SELECT')) return;
    let v;
    if (el.type === 'checkbox') v = el.checked;
    else if (el.type === 'radio') { if (!el.checked) return; v = el.value; } else if (el.type === 'number') v = el.value === '' ? '' : Number(el.value);
    else v = el.value;
    setPath(d, el.dataset.path, v);
    if (el.dataset.path === 'org.nom') {
      const known = pastOrgs.find((o) => o.nom === v);
      if (known) { d.org = { ...deepClone(known) }; fillForm(); toast('Coordonnées du client reprises'); } else if (!d.org.segment) {
        const g = guessSegment(v);
        if (g && segments[g]) { d.org.segment = g; const sel = form.querySelector('[data-path="org.segment"]'); if (sel) sel.value = g; }
      }
    }
    changed();
  };
  form.addEventListener('input', onField);
  form.addEventListener('change', onField);

  app.querySelector('#addSigner')?.addEventListener('click', () => {
    if (d.signataires.length >= 8) { toast('8 signataires supplémentaires au maximum'); return; }
    d.signataires.push({ nom: '', qualite: '', email: '', partie: 'organisateur', organisme: '', adresse: '', siret: '', role: '' });
    renderSignataires(); fillForm(); changed();
  });

  app.querySelector('#addDate')?.addEventListener('click', () => {
    const last = d.repr.dates[d.repr.dates.length - 1];
    let next = '';
    if (last) { const dt = parseISO(last); dt.setDate(dt.getDate() + 1); next = dt.toISOString().slice(0, 10); }
    d.repr.dates.push(next); renderDates(); changed();
  });

  app.querySelector('#fromCatalogue')?.addEventListener('change', (e) => {
    if (e.target.value.startsWith('site:')) {
      const o = siteOffers.find((x) => `site:${x.id}` === e.target.value);
      if (!o) return;
      const p = offerToPresta(o);
      Object.assign(d.presta, p.presta);
      if (p.duree) d.repr.duree = p.duree;
      if (p.sono) d.repr.sono = p.sono;
      if (p.lumiere) d.repr.lumiere = p.lumiere;
      if (p.prix && !d.prix.montant) d.prix.montant = p.prix;
      fillForm(); changed(); e.target.value = '';
      toast('Prestation reprise du site (fiche technique jointe au contrat si elle est dans les documents)');
      return;
    }
    const p = (settings.catalogue || []).find((x) => x.id === e.target.value);
    if (!p) return;
    Object.assign(d.presta, { titre: p.titre, nature: p.nature || 'spectacle', genre: p.genre || '', intervenants: p.intervenants || '', description: p.description || '', offerId: '' });
    if (p.duree) d.repr.duree = p.duree;
    if (p.sono) d.repr.sono = p.sono;
    if (p.lumiere) d.repr.lumiere = p.lumiere;
    if (p.prix && !d.prix.montant) d.prix.montant = p.prix;
    fillForm(); changed();
    e.target.value = '';
    toast('Prestation reprise du catalogue');
  });

  app.querySelector('#saveToCat')?.addEventListener('click', async () => {
    if (!d.presta.titre.trim()) { toast('Donnez d\'abord un titre'); return; }
    settings.catalogue = settings.catalogue || [];
    const existing = settings.catalogue.find((p) => p.titre === d.presta.titre);
    const entry = {
      id: existing?.id || uuid(), titre: d.presta.titre, nature: d.presta.nature, genre: d.presta.genre, intervenants: d.presta.intervenants,
      description: d.presta.description, duree: d.repr.duree, sono: d.repr.sono, lumiere: d.repr.lumiere, prix: d.prix.montant,
    };
    if (existing) Object.assign(existing, entry); else settings.catalogue.push(entry);
    await store.saveSettings(settings);
    toast(existing ? 'Prestation mise à jour dans le catalogue' : 'Prestation ajoutée au catalogue');
  });

  // --- aperçu mobile
  const pane = app.querySelector('#previewPane');
  app.querySelector('#openPreview').addEventListener('click', () => { renderPreview(); pane.classList.add('open'); document.body.style.overflow = 'hidden'; });
  app.querySelector('#closePreview').addEventListener('click', () => { pane.classList.remove('open'); document.body.style.overflow = ''; });

  // --- PDF (version non signée, avec logo + signature CREANYX)
  app.querySelector('#pdf').addEventListener('click', async () => {
    if (locked) { const last = lastSignedReq(await store.listRequests(contract.id)); if (last) { await downloadSignedPDF(last); return; } }
    const doc = currentDoc();
    const img = { logo: await urlToDataURL(images().logo), signature: await urlToDataURL(images().signature) };
    await downloadPDF(contractPDF(doc, img), fileName(doc));
  });

  // --- envoi pour signature
  app.querySelector('#send').addEventListener('click', async () => {
    const { errors, warnings } = validate(d);
    if (amending && !diffContract(baseReq.snapshot.data, d).length && !String(d.avenantNote || '').trim()) {
      errors.push("Aucune modification par rapport à la version signée : modifiez le contrat ou précisez l'objet de l'avenant.");
    }
    if (errors.length) {
      modal(`<h3>Contrat incomplet</h3><div class="alert err">Corrigez avant l'envoi :<ul>${errors.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>
        ${warnings.length ? `<div class="alert warn">À vérifier :<ul>${warnings.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
        <div class="row" style="justify-content:flex-end"><button class="btn primary" data-close>Compris</button></div>`);
      return;
    }
    const reqs = await store.listRequests(contract.id);
    const pending = reqs.find((r) => r.status === 'en_attente');
    const msg = `${warnings.length ? `<div class="alert warn">À vérifier :<ul>${warnings.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
      ${amending ? `L'<b>avenant n°${amendNo}</b>` : 'Le contrat'} va être figé et ${d.signataires.length ? `<b>${d.signataires.length + 1} liens de signature</b> (un par signataire) vont être créés` : `un lien de signature sécurisé va être créé pour <b>${esc(d.org.nom)}</b>`}.
      ${pending ? '<br><br><b>Le lien envoyé précédemment sera désactivé.</b>' : ''}`;
    if (!(await confirmBox(msg, 'Créer le lien'))) return;
    const version = reqs.length ? Math.max(...reqs.map((r) => r.version)) + 1 : 1;
    contract.version = version;
    const snapshot = makeSnapshot(contract, version, amending ? { number: amendNo, contractSignedAt: signedContractReq.signed_at, baseData: baseReq.snapshot.data } : null);
    const hash = await sha256Hex(canonicalJSON(snapshot));
    const req = await store.createRequest(contract.id, version, snapshot, hash);
    contract.status = amending ? 'avenant_envoye' : 'envoye';
    contract = await store.saveContract(contract);
    const b = app.querySelector('#statusBadge'); b.className = `badge ${contract.status}`; b.textContent = STATUS[contract.status];
    renderPreview();
    await renderSigPanel();
    showLinkModal(req);
  });

  async function showLinkModal(req) {
    const mail = await api('mail_get').catch(() => null);
    const canMail = Boolean(mail?.smtp?.configured);
    const isAv = req.kind === 'avenant';
    const sd = req.snapshot.data;
    const c = computeDates(sd);
    const subject = `${isAv ? `Avenant n°${req.amend_no} au contrat` : 'Contrat de cession'} – ${sd.presta.titre} – ${contract.ref}`;
    const body = `Bonjour {nom},\n\nVeuillez trouver ci-dessous le lien vers ${isAv ? `l'avenant n°${req.amend_no} au contrat de cession` : 'le contrat de cession'} pour « ${sd.presta.titre} »${c.first ? ` du ${dateLongue(c.first, { jour: false })}` : ''}.\nVous pourrez le lire, le signer en ligne et télécharger votre exemplaire signé :\n\n{lien}\n\n${req.signers.length > 1 ? 'Chaque signataire reçoit son propre lien personnel.\n\n' : ''}Si une modification est nécessaire, vous pouvez la demander directement depuis ce lien.\n\nBien cordialement,\n${settings.president}\nCREANYX`;
    const personal = (x) => body.replace('Bonjour {nom}', x.name ? `Bonjour ${x.name}` : 'Bonjour').replace('{lien}', signLink(x.token));
    const todo = req.signers.filter((x) => x.status !== 'signe');
    modal(`<h3>${isAv ? `Avenant n°${req.amend_no}` : 'Contrat'} : ${todo.length > 1 ? 'liens de signature' : 'lien de signature'}</h3>
      <p class="note">Chaque lien est personnel et secret : toute personne qui le possède peut signer à la place du signataire.</p>
      ${req.signers.map((x) => `<div class="signer-link">
        <div class="row"><b>${esc(x.name || 'Signataire')}</b><span class="note">${esc(x.organisme || '')}${x.party === 'tiers' ? ' · partie intervenante' : ''}</span><span class="spacer"></span>
          ${x.status === 'signe' ? `<span class="badge signe">Signé</span>` : x.viewed_at ? '<span class="badge envoye">Consulté</span>' : ''}</div>
        ${x.status === 'signe' ? '' : `<div class="linkbox"><input readonly value="${esc(signLink(x.token))}" data-lnk="${x.id}"><button class="btn small" data-cp="${x.id}">Copier</button></div>
        <div class="row"><label class="f" style="flex:1;min-width:200px">E-mail<input type="email" data-em="${x.id}" value="${esc(x.email || '')}"></label>
          <a class="btn small" href="mailto:${encodeURIComponent(x.email || '')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(personal(x))}">✉ Via ma messagerie</a>
          <a class="btn small" href="${esc(signLink(x.token))}" target="_blank" rel="noopener">Ouvrir</a></div>`}
      </div>`).join('')}
      ${todo.length ? `<details class="card" style="margin-top:12px" ${canMail ? 'open' : ''}><summary>✉ Envoi automatique depuis ${esc(mail?.smtp?.from || 'votre adresse @creanyx.fr')}</summary><div class="card-body">
        ${canMail ? '' : '<div class="alert warn">Envoi automatique non configuré : renseignez votre boîte e-mail dans <a href="#/parametres">Réglages → E-mails et relances</a>. En attendant, utilisez « Via ma messagerie ».</div>'}
        <label class="f">Objet<input id="mSubj" value="${esc(subject)}"></label>
        <label class="f" style="margin-top:8px">Message <span class="hint">({nom} et {lien} sont remplacés pour chaque signataire)</span><textarea id="mBody" rows="9">${esc(body)}</textarea></label>
        <label class="check"><input type="checkbox" id="mCopy" checked> M'envoyer une copie (copie cachée)</label>
        <div id="mRes"></div>
        <div class="row" style="justify-content:flex-end"><button class="btn primary" id="mSend" ${canMail ? '' : 'disabled'}>Envoyer à ${todo.length > 1 ? `${todo.length} signataires` : 'le signataire'}</button></div>
      </div></details>` : ''}
      <div class="row" style="justify-content:flex-end;margin-top:12px">${navigator.share && todo.length === 1 ? '<button class="btn" id="share">Partager…</button>' : ''}<button class="btn" data-close>Fermer</button></div>`, (m, close) => {
      m.style.maxWidth = '680px';
      m.querySelectorAll('[data-cp]').forEach((b) => b.addEventListener('click', async () => {
        const inp = m.querySelector(`[data-lnk="${b.dataset.cp}"]`);
        try { await navigator.clipboard.writeText(inp.value); } catch { inp.select(); document.execCommand('copy'); }
        toast('Lien copié');
      }));
      m.querySelector('#share')?.addEventListener('click', () => navigator.share({ title: subject, text: personal(todo[0]).replace(signLink(todo[0].token), '').trim(), url: signLink(todo[0].token) }).catch(() => {}));
      m.querySelector('#mSend')?.addEventListener('click', async (e) => {
        const btn = e.target; btn.disabled = true; btn.textContent = 'Envoi…';
        try {
          const res = await store.emailRequest({
            subject: m.querySelector('#mSubj').value, body: m.querySelector('#mBody').value, copy: m.querySelector('#mCopy').checked,
            signers: todo.map((x) => ({ id: x.id, email: m.querySelector(`[data-em="${x.id}"]`).value.trim() })),
          });
          const bad = res.filter((x) => !x.ok);
          if (!bad.length) { close(); toast(`E-mail envoyé (${res.length})`); renderSigPanel(); return; }
          m.querySelector('#mRes').innerHTML = `<div class="alert err">${bad.map((x) => `${esc(req.signers.find((y) => y.id === x.id)?.name || '')} : ${esc(x.error)}`).join('<br>')}</div>`;
        } catch (err) { m.querySelector('#mRes').innerHTML = `<div class="alert err">${esc(err.message)}</div>`; }
        btn.disabled = false; btn.textContent = 'Réessayer';
      });
    });
  }

  // --- panneau signature : documents signés, liens en cours, demandes de modification, historique
  const KIND_MAIL = { envoi: 'Envoi', relance: 'Relance', notification: 'Notification', test: 'Test', confirmation: 'Exemplaire signé envoyé' };
  async function renderSigPanel() {
    const box = app.querySelector('#sigPanel');
    const [reqs, changes, emails] = await Promise.all([store.listRequests(contract.id), store.listChanges(contract.id), store.listEmails(contract.id)]);
    if (!reqs.length && !changes.length) { box.innerHTML = ''; return; }
    const signedDocs = reqs.filter((r) => r.status === 'signe').sort((a, b) => a.signed_at.localeCompare(b.signed_at));
    const pending = reqs.find((r) => r.status === 'en_attente');
    const openChanges = changes.filter((x) => !x.handled);
    const names = (r) => (r.signers?.length ? r.signers.map((x) => x.name).join(', ') : r.signer_name);
    box.innerHTML = `<div class="card sig-panel"><div class="card-body" style="padding-top:14px">
      ${signedDocs.length ? `<div class="alert ok" style="margin-bottom:8px">✔ ${signedDocs.length > 1 ? `Contrat signé, ${plural(signedDocs.length - 1, 'avenant')} signé(s)` : 'Contrat signé'}.</div>
        <div class="rows" style="margin-bottom:10px">${signedDocs.map((r) => `<div class="r arow"><span class="grow"><b>📄 ${docLabel(r)}</b><br><span class="note">signé le ${fmtDT(r.signed_at)} par ${esc(names(r))}</span></span>
          <button class="btn small primary" data-dlreq="${r.id}">⬇ PDF signé</button></div>`).join('')}</div>
        ${locked ? '<div class="row"><button class="btn" id="amend">✎ Rédiger un avenant</button></div>' : ''}` : ''}
      ${pending ? `<div class="alert info" style="margin-top:8px">${docLabel(pending)} envoyé${pending.kind === 'avenant' ? '' : ''} pour signature le ${fmtDT(pending.created_at)} · expire le ${fmtDT(pending.expires_at)}</div>
        <div class="rows">${pending.signers.map((x) => `<div class="r arow"><span class="grow">${x.status === 'signe' ? '✔' : x.viewed_at ? '👁' : '○'} <b>${esc(x.name || 'Signataire')}</b>${x.organisme && x.party === 'tiers' ? ` · ${esc(x.organisme)}` : ''}
          <br><span class="note">${x.status === 'signe' ? `signé le ${fmtDT(x.signed_at)}` : x.viewed_at ? `consulté le ${fmtDT(x.viewed_at)}, pas encore signé` : 'pas encore consulté'}${x.emailed_at ? ` · e-mail envoyé le ${fmtDT(x.emailed_at)}` : ''}${x.reminders ? ` · ${plural(x.reminders, 'relance')}` : ''}</span></span>
          ${x.status !== 'signe' && x.email && x.emailed_at ? `<button class="btn small" data-remind="${x.id}">Relancer</button>` : ''}</div>`).join('')}</div>
        <div class="row" style="margin-top:8px"><button class="btn primary" id="showLink">✉ Liens et envoi par e-mail</button>
          ${pending.signers.some((x) => x.status === 'signe') ? '<button class="btn" id="dlPartial">⬇ PDF (signatures en cours)</button>' : ''}
          <button class="btn danger small" id="revoke">Désactiver ${pending.signers.length > 1 ? 'les liens' : 'le lien'}</button></div>` : ''}
      ${!pending && contract.status === 'a_renvoyer' ? '<div class="alert warn">Le contrat a été modifié : envoyez une nouvelle version pour signature.</div>' : ''}
      ${openChanges.length ? `<h2 class="section">Demandes de modification du client</h2>${openChanges.map((x) => `<div class="change"><b>${esc(x.author || 'Client')}</b> – ${fmtDT(x.created_at)}<br>${esc(x.message)}
        <div class="row" style="margin-top:6px"><button class="btn small" data-handled="${x.id}">Marquer comme traitée</button></div></div>`).join('')}
        <p class="note">Modifiez le document ci-dessous puis renvoyez-le : une nouvelle version est créée et l'ancien lien désactivé.</p>` : ''}
      <details><summary class="note" style="cursor:pointer;margin-top:8px">Historique (${plural(reqs.length, 'envoi')}${emails.length ? `, ${plural(emails.length, 'e-mail')}` : ''}${changes.length ? `, ${plural(changes.length, 'demande')}` : ''})</summary>
        ${reqs.map((r) => `<div class="req">${docLabel(r)} · ${fmtDT(r.created_at)} · <b>${{ en_attente: 'en attente', signe: 'signé', revoque: 'désactivé' }[r.status] || r.status}</b>${r.signed_at ? ` · signé le ${fmtDT(r.signed_at)}` : ''}${r.status === 'revoque' && r.signers?.some((x) => x.status === 'signe') ? ` <button class="btn small" data-dlreq="${r.id}">PDF</button>` : ''}</div>`).join('')}
        ${emails.map((e) => `<div class="req">✉ ${KIND_MAIL[e.kind] || e.kind} · ${fmtDT(e.at)} · ${esc(e.to_addr || '')}${e.ok ? '' : ` · <span style="color:var(--err)">échec : ${esc(e.error || '')}</span>`}</div>`).join('')}
        ${changes.filter((x) => x.handled).map((x) => `<div class="change handled"><b>${esc(x.author || 'Client')}</b> – ${fmtDT(x.created_at)}<br>${esc(x.message)}</div>`).join('')}
      </details>
    </div></div>`;
    box.querySelectorAll('[data-dlreq]').forEach((b) => b.addEventListener('click', () => downloadSignedPDF(reqs.find((r) => r.id === b.dataset.dlreq))));
    box.querySelector('#dlPartial')?.addEventListener('click', () => downloadSignedPDF(pending));
    box.querySelector('#showLink')?.addEventListener('click', () => showLinkModal(pending));
    box.querySelectorAll('[data-remind]').forEach((b) => b.addEventListener('click', async () => {
      b.disabled = true;
      try { await store.remindSigner(b.dataset.remind); toast('Relance envoyée'); renderSigPanel(); } catch (e) { toast(e.message); b.disabled = false; }
    }));
    box.querySelector('#revoke')?.addEventListener('click', async () => {
      if (!(await confirmBox('Désactiver ce lien ? Le document ne pourra plus être signé dans cette version.', 'Désactiver'))) return;
      await store.revokeRequest(pending.id);
      contract.status = pending.kind === 'avenant' ? 'avenant' : 'a_renvoyer'; contract = await store.saveContract(contract);
      viewEditor(contract.id);
    });
    box.querySelector('#amend')?.addEventListener('click', async () => {
      if (!(await confirmBox(`Rédiger l'avenant n°${amendNo} ? Le contrat signé reste inchangé. Vous modifiez ensuite les éléments concernés : l'avenant est rédigé automatiquement et envoyé pour signature.`, 'Rédiger'))) return;
      contract.status = 'avenant'; contract = await store.saveContract(contract);
      viewEditor(contract.id);
    });
    box.querySelectorAll('[data-handled]').forEach((b) => b.addEventListener('click', async () => {
      await store.markChangeHandled(b.dataset.handled); renderSigPanel();
    }));
  }

  app.querySelector('#cancelAv')?.addEventListener('click', async () => {
    if (!(await confirmBox("Annuler l'avenant ? Les modifications non signées sont abandonnées et le contrat revient à sa dernière version signée.", "Annuler l'avenant"))) return;
    const pend = (await store.listRequests(contract.id)).find((r) => r.status === 'en_attente');
    if (pend) await store.revokeRequest(pend.id);
    contract.data = { ...deepClone(baseReq.snapshot.data), avenantNote: '' };
    contract.status = 'signe';
    contract = await store.saveContract(contract);
    toast('Avenant annulé');
    viewEditor(contract.id);
  });

  // --- suppression / duplication
  app.querySelector('#del')?.addEventListener('click', async () => {
    const reqs = await store.listRequests(contract.id);
    if (!contract.is_test && reqs.some((r) => r.status === 'signe')) { toast('Un contrat signé ne peut pas être supprimé'); return; }
    if (!(await confirmBox('Supprimer définitivement ce contrat ?', 'Supprimer'))) return;
    await store.deleteContract(contract.id);
    window.location.hash = '#/contrats';
  });
  const switchTest = async (test) => {
    contract.is_test = test; d.test = test;
    if (test || contract.ref.startsWith('TEST-')) contract.ref = await nextRef(test);
    contract.data = d;
    contract = await store.saveContract(contract);
    toast(test ? 'Contrat passé en mode test' : 'Contrat transformé en vrai contrat');
    viewEditor(contract.id);
  };
  app.querySelector('#toTest')?.addEventListener('click', () => switchTest(true));
  app.querySelector('#toReal')?.addEventListener('click', () => switchTest(false));
  app.querySelector('#dup')?.addEventListener('click', async () => {
    const data = deepClone(d);
    data.redactionDate = new Date().toISOString().slice(0, 10);
    data.repr.dates = [''];
    data.avenantNote = '';
    const c = await store.saveContract({ ref: await nextRef(contract.is_test), status: 'brouillon', version: 1, is_test: contract.is_test, data });
    toast('Contrat dupliqué (dates à compléter)');
    window.location.hash = `#/c/${c.id}`;
  });

  renderSignataires();
  fillForm();
  updateConditional();
  renderPreview();
  await renderSigPanel();
}

// ------------------------------------------------------------ vue d'ensemble

const DAY = 864e5;
const daysBetween = (a, b) => Math.round((b - a) / DAY);
const startOfToday = () => { const t = new Date(); t.setHours(12, 0, 0, 0); return t; };
const MOIS_COURTS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const plural = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`;

async function viewDashboard() {
  const dash = api('dashboard');
  const [D, adviceHTML] = await Promise.all([dash, adviceBoxHTML(dash, computeDates)]);
  if (D.archived) toast(`${plural(D.archived, 'contrat')} de plus d'un an archivé(s) automatiquement`);
  const today = startOfToday();
  const real = D.contracts.filter((c) => !c.is_test).map((c) => ({ ...c, cd: computeDates(c.data), montant: Number(c.data.prix?.montant) || 0 }));
  const reqsBy = {}; D.requests.forEach((r) => { (reqsBy[r.contract_id] ||= []).push(r); });
  const realIds = new Set(real.map((c) => c.id));
  const byId = Object.fromEntries(D.contracts.map((c) => [c.id, c]));
  const pendingReq = (c) => (reqsBy[c.id] || []).find((r) => r.status === 'en_attente');
  const year = today.getFullYear();

  // --- indicateurs
  const signedAt = (c) => (reqsBy[c.id] || []).filter((r) => r.status === 'signe' && r.kind !== 'avenant').map((r) => r.signed_at).sort().shift();
  const signedYear = real.filter((c) => isSigned(c) && signedAt(c) && new Date(signedAt(c)).getFullYear() === year);
  const waiting = real.filter((c) => pendingReq(c) && pendingReq(c).kind !== 'avenant');
  const upcoming = real.filter((c) => c.cd.first && c.cd.last >= today && daysBetween(today, c.cd.first) <= 30);
  const nextShow = real.filter((c) => c.cd.first && c.cd.first >= today).sort((a, b) => a.cd.first - b.cd.first)[0];
  const signedReqs = D.requests.filter((r) => r.status === 'signe' && realIds.has(r.contract_id));
  const delays = signedReqs.map((r) => (new Date(r.signed_at) - new Date(r.created_at)) / DAY);
  const avgDelay = delays.length ? delays.reduce((a, b) => a + b, 0) / delays.length : null;
  const sum = (arr) => arr.reduce((a, c) => a + c.montant, 0);

  // --- alertes
  const alerts = [];
  const link = (c) => `#/c/${c.id}`;
  const who = (c) => `${esc(c.data.org?.nom || 'Sans organisateur')} · ${esc(c.ref || '')}`;
  if (D.archiveError) alerts.push({ lvl: 'critical', ic: '⛔', t: 'Archivage automatique impossible', d: esc(D.archiveError), href: '#/archives' });
  real.forEach((c) => {
    const pr = pendingReq(c);
    const f = c.cd.first;
    const dTo = f ? daysBetween(today, f) : null;
    if (f && dTo >= 0 && dTo <= 14 && !isSigned(c)) alerts.push({ lvl: 'critical', ic: '⛔', t: `Représentation dans ${plural(dTo, 'jour')}, contrat non signé`, d: who(c), href: link(c), k: dTo });
    if (c.status === 'modification_demandee') alerts.push({ lvl: 'warning', ic: '✏️', t: 'Modification demandée par le client', d: who(c), href: link(c), k: 20 });
    if (c.status === 'a_renvoyer') alerts.push({ lvl: 'warning', ic: '↻', t: 'Contrat modifié, à renvoyer pour signature', d: who(c), href: link(c), k: 21 });
    if (c.status === 'avenant' && !pr) alerts.push({ lvl: 'warning', ic: '✎', t: 'Avenant en préparation, pas encore envoyé', d: who(c), href: link(c), k: 21 });
    const open = D.changes.filter((x) => x.contract_id === c.id && !x.handled).length;
    if (open && c.status !== 'modification_demandee') alerts.push({ lvl: 'warning', ic: '✏️', t: `${plural(open, 'demande')} de modification non traitée(s)`, d: who(c), href: link(c), k: 20 });
    if (pr && pr.signers?.length > 1) {
      const done = pr.signers.filter((x) => x.status === 'signe').length;
      if (done) alerts.push({ lvl: 'info', ic: '✍︎', t: `${docLabel(pr)} : ${done} signature(s) sur ${pr.signers.length}`, d: who(c), href: link(c), k: 39 });
    }
    if (pr) {
      const exp = daysBetween(today, new Date(pr.expires_at));
      if (exp <= 7) alerts.push({ lvl: 'warning', ic: '⏳', t: `Lien de signature expirant dans ${plural(Math.max(exp, 0), 'jour')}`, d: who(c), href: link(c), k: 22 });
      const auto = D.mailConfigured && pr.signers?.some((x) => x.emailed_at && x.status !== 'signe');
      if (!pr.viewed_at && daysBetween(new Date(pr.created_at), today) >= 3) alerts.push({ lvl: 'info', ic: '✉️', t: `Envoyé il y a ${plural(daysBetween(new Date(pr.created_at), today), 'jour')}, jamais ouvert${auto ? ' (relances automatiques actives)' : ' : relancer ?'}`, d: who(c), href: link(c), k: 40 });
      else if (pr.viewed_at && daysBetween(new Date(pr.viewed_at), today) >= 5) alerts.push({ lvl: 'info', ic: '👁', t: `Consulté il y a ${plural(daysBetween(new Date(pr.viewed_at), today), 'jour')}, pas encore signé`, d: who(c), href: link(c), k: 41 });
    }
    if (c.status === 'brouillon' && f && dTo > 14 && dTo <= 45) alerts.push({ lvl: 'info', ic: '📝', t: `Brouillon : représentation dans ${plural(dTo, 'jour')}`, d: who(c), href: link(c), k: 42 });
    if (isSigned(c) && c.cd.echeance) {
      const late = daysBetween(c.cd.echeance, today);
      if (late > 0 && late <= 30) alerts.push({ lvl: 'info', ic: '€', t: `Échéance de paiement dépassée de ${plural(late, 'jour')} (${euros(c.montant)}) : vérifiez le règlement`, d: who(c), href: link(c), k: 43 });
    }
  });
  (D.leads || []).forEach((l) => {
    const late = (Date.now() - new Date(l.created_at)) / 36e5 > (D.leadDelay || 48);
    const src = l.source === 'devis' ? 'Demande de devis (site)' : l.source?.startsWith('contact') ? 'Message du site' : 'Espace programmateur';
    alerts.push({ lvl: late ? 'critical' : 'warning', ic: '📩', t: `${late ? 'Sans réponse depuis plus de ' + (D.leadDelay || 48) + ' h' : 'Nouvelle demande'} : ${esc(l.org || l.name)}`, d: `${esc(l.offer_title || src)} · ${dateCourte(new Date(l.created_at))}`, href: '#/commercial/demandes', k: late ? 3 : 19 });
  });
  if (cronRetard(D.lastCron)) alerts.push({ lvl: 'warning', ic: '⚠', t: 'Tâche automatique arrêtée', d: `${CRON_ALERTE} Réglages → E-mails et relances`, href: '#/parametres', k: 26 });
  if (D.veilleNew) alerts.push({ lvl: 'warning', ic: '📢', t: `${D.veilleNew} ${D.veilleNew > 1 ? 'nouveaux avis' : 'nouvel avis'} de marché public`, d: 'Outils → Marchés publics', href: '#/outils/marches', k: 24 });
  (D.pyroAlerts || []).forEach((a) => alerts.push({ lvl: a.lvl, ic: '🎆', t: esc(a.t), d: esc(a.d), href: `#/outils/pyro/${a.id}`, k: a.lvl === 'critical' ? 2 : 18 }));
  if (D.tarifsAlert) alerts.push({ lvl: D.tarifsAlert.lvl, ic: '€', t: esc(D.tarifsAlert.t), d: esc(D.tarifsAlert.d), href: '#/outils/tarifs', k: 50 });
  if (D.esignPending) alerts.push({ lvl: 'info', ic: '✍︎', t: `${plural(D.esignPending, 'envoi')} de documents en attente de signature`, d: 'Outils → Signatures', href: '#/outils/signatures', k: 45 });
  (D.docAlerts || []).forEach((a) => alerts.push({ lvl: a.lvl, ic: '📄', t: esc(a.t), d: 'Réglages → Documents administratifs', href: '#/parametres/documents', k: a.lvl === 'info' ? 60 : 25 }));
  const rank = { critical: 0, warning: 1, info: 2, good: 3 };
  alerts.sort((a, b) => rank[a.lvl] - rank[b.lvl] || (a.k ?? 99) - (b.k ?? 99));
  if (D.reminders?.sent) alerts.push({ lvl: 'good', ic: '✉️', t: `${plural(D.reminders.sent, 'relance')} envoyée(s) automatiquement`, d: 'Signataires n\'ayant pas encore signé', href: '#/contrats' });
  if (D.reminders?.failed) alerts.push({ lvl: 'warning', ic: '⚠', t: `${plural(D.reminders.failed, 'relance')} en échec`, d: 'Vérifiez la configuration e-mail', href: '#/parametres', k: 30 });
  if (D.archived) alerts.push({ lvl: 'good', ic: '🗄', t: `${plural(D.archived, 'contrat')} archivé(s) automatiquement`, d: 'Contrats dont la représentation date de plus d\'un an', href: '#/archives' });
  const LVL = { critical: 'Urgent', warning: 'À faire', info: 'À suivre', good: 'Info' };

  // --- prochaines dates & échéances
  const nextShows = real.filter((c) => c.cd.first && c.cd.last >= today && daysBetween(today, c.cd.first) <= 90).sort((a, b) => a.cd.first - b.cd.first).slice(0, 8);
  const nextPay = real.filter((c) => isSigned(c) && c.cd.echeance && c.cd.echeance >= today && daysBetween(today, c.cd.echeance) <= 60).sort((a, b) => a.cd.echeance - b.cd.echeance);

  // --- activité récente
  const ev = [];
  D.requests.forEach((r) => {
    const c = byId[r.contract_id]; if (!c) return;
    ev.push({ at: r.created_at, ic: '✉️', t: `${docLabel(r)} envoyé pour signature`, c });
    (r.signers || []).forEach((x) => {
      if (x.viewed_at) ev.push({ at: x.viewed_at, ic: '👁', t: `Consulté par ${x.name || 'le client'}`, c });
      if (x.signed_at) ev.push({ at: x.signed_at, ic: '✔', t: `${docLabel(r)} signé par ${x.name}`, c });
    });
  });
  D.changes.forEach((x) => { const c = byId[x.contract_id]; if (c) ev.push({ at: x.created_at, ic: '✏️', t: 'Modification demandée', c }); });
  ev.sort((a, b) => b.at.localeCompare(a.at));

  const testCount = D.contracts.filter((c) => c.is_test).length;
  app.innerHTML = `
    <div class="toolbar"><h1 style="margin:0;flex:1">Vue d'ensemble</h1>
      <button class="btn" id="newTest">🧪 Contrat test</button><button class="btn primary" id="new">+ Nouveau contrat</button></div>
    <div class="kpis">
      <div class="kpi"><div class="l">Contrats signés en ${year}</div><div class="v">${euros(sum(signedYear)).replace(',00', '')}</div><div class="s">${plural(signedYear.length, 'contrat')}</div></div>
      <div class="kpi"><div class="l">En attente de signature</div><div class="v">${waiting.length}</div><div class="s">${euros(sum(waiting))}</div></div>
      <div class="kpi"><div class="l">Représentations (30 jours)</div><div class="v">${upcoming.length}</div><div class="s">${nextShow ? `Prochaine : ${dateCourte(nextShow.cd.first)}` : 'Aucune de prévue'}</div></div>
      <div class="kpi"><div class="l">Délai moyen de signature</div><div class="v">${avgDelay === null ? '—' : avgDelay < 1 ? '< 1 j' : `${Math.round(avgDelay)} j`}</div><div class="s">${delays.length ? `sur ${plural(delays.length, 'signature')}` : 'pas encore de signature'}</div></div>
    </div>
    <div class="dash">
      <div>
        <section class="panel"><h2>À traiter ${alerts.filter((a) => a.lvl !== 'good').length ? `<span class="count">${alerts.filter((a) => a.lvl !== 'good').length}</span>` : ''}</h2>
          <div class="alerts">${alerts.length ? alerts.map((a) => `<a class="alert-row ${a.lvl}" href="${a.href}"><span class="ic" aria-hidden="true">${a.ic}</span>
            <span><span class="t">${LVL[a.lvl]} · ${a.t}</span><br><span class="d">${a.d}</span></span></a>`).join('')
    : '<div class="alert-row good"><span class="ic">✔</span><span><span class="t">Rien à signaler</span><br><span class="d">Tous les contrats sont à jour.</span></span></div>'}</div>
        </section>
        <section class="panel" style="margin-top:16px"><div class="chart-head"><h2 style="margin:0">Montants signés par mois de représentation</h2>
          <span class="note"><button class="btn small" id="yPrev" aria-label="Année précédente">‹</button> <b id="yLbl"></b> <button class="btn small" id="yNext" aria-label="Année suivante">›</button></span></div>
          <div class="chart" id="chart"></div>
          <details><summary class="note" style="cursor:pointer;margin-top:6px">Voir le tableau</summary><div id="chartTable"></div></details>
        </section>
      </div>
      <div>
        ${adviceHTML}
        <section class="panel"><h2>Prochaines représentations</h2><div class="rows">${nextShows.length ? nextShows.map((c) => `<a href="${link(c)}"><span class="when">${dateCourte(c.cd.first)}</span>
          <span class="grow">${esc(c.data.org?.nom || '—')}<br><span class="note">${esc(c.data.presta?.titre || '')}</span></span><span class="badge ${c.status}">${STATUS[c.status]}</span></a>`).join('') : '<div class="r note">Aucune représentation dans les 90 prochains jours.</div>'}</div></section>
        <section class="panel" style="margin-top:16px"><h2>Échéances de paiement à venir</h2><div class="rows">${nextPay.length ? nextPay.map((c) => `<a href="${link(c)}"><span class="when">${dateCourte(c.cd.echeance)}</span>
          <span class="grow">${esc(c.data.org?.nom || '—')}</span><span class="amt">${euros(c.montant)}</span></a>`).join('') : '<div class="r note">Aucune échéance dans les 60 prochains jours.</div>'}</div></section>
        <section class="panel" style="margin-top:16px"><h2>Activité récente</h2><div class="rows">${ev.length ? ev.slice(0, 8).map((e) => `<a href="#/c/${e.c.id}"><span class="when">${dateCourte(new Date(e.at))}</span>
          <span class="grow"><span aria-hidden="true">${e.ic}</span> ${esc(e.t)}<br><span class="note">${esc(e.c.data.org?.nom || '')}${e.c.is_test ? ' · 🧪 test' : ''}</span></span></a>`).join('') : '<div class="r note">Pas encore d\'activité.</div>'}</div></section>
        <p class="note" style="margin-top:12px">${testCount ? `${plural(testCount, 'contrat')} de test exclu(s) des statistiques. ` : ''}${D.archives.length ? `<a href="#/archives">${plural(D.archives.reduce((a, x) => a + x.count, 0), 'contrat')} archivé(s)</a>.` : ''}</p>
      </div>
    </div>`;
  app.querySelector('#new').addEventListener('click', () => createContract(false));
  app.querySelector('#newTest').addEventListener('click', () => createContract(true));

  let shownYear = year;
  const drawChart = () => {
    app.querySelector('#yLbl').textContent = shownYear;
    const months = Array.from({ length: 12 }, () => ({ total: 0, n: 0 }));
    real.filter((c) => isSigned(c) && c.cd.first?.getFullYear() === shownYear).forEach((c) => { const m = months[c.cd.first.getMonth()]; m.total += c.montant; m.n += 1; });
    barChart(app.querySelector('#chart'), months.map((m, i) => ({ label: MOIS_COURTS[i], value: m.total, n: m.n })));
    app.querySelector('#chartTable').innerHTML = `<table class="plain"><tr><th>Mois</th><th class="n">Contrats</th><th class="n">Montant signé</th></tr>
      ${months.map((m, i) => `<tr><td>${MOIS_COURTS[i]}</td><td class="n">${m.n}</td><td class="n">${euros(m.total)}</td></tr>`).join('')}
      <tr><th>Total</th><th class="n">${months.reduce((a, m) => a + m.n, 0)}</th><th class="n">${euros(months.reduce((a, m) => a + m.total, 0))}</th></tr></table>`;
  };
  app.querySelector('#yPrev').onclick = () => { shownYear -= 1; drawChart(); };
  app.querySelector('#yNext').onclick = () => { shownYear += 1; drawChart(); };
  drawChart();
}

/** Histogramme une série (montants par mois) : barres fines, coins arrondis côté valeur, infobulle au survol. */
function barChart(box, data) {
  const W = 640, H = 200, padL = 46, padB = 22, padT = 24;
  const max = Math.max(...data.map((d) => d.value), 0);
  const step = max <= 0 ? 500 : [100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000].find((s) => max / s <= 4) || 20000;
  const top = Math.max(step, Math.ceil(max / step) * step);
  const y = (v) => padT + (H - padT - padB) * (1 - v / top);
  const band = (W - padL) / data.length, bw = Math.min(24, band * 0.55);
  const fmt = (v) => (v >= 10000 ? `${Math.round(v / 1000)} k€` : `${v.toLocaleString('fr-FR')} €`);
  const ticks = []; for (let v = 0; v <= top; v += step) ticks.push(v);
  const iMax = max > 0 ? data.findIndex((d) => d.value === max) : -1;
  const bar = (d, i) => {
    if (!d.value) return '';
    const x = padL + band * i + (band - bw) / 2, y0 = y(0), y1 = y(d.value), r = Math.min(4, (y0 - y1) / 2);
    return `<path d="M${x},${y0} V${y1 + r} Q${x},${y1} ${x + r},${y1} H${x + bw - r} Q${x + bw},${y1} ${x + bw},${y1 + r} V${y0} Z" fill="#b07a2a"/>`;
  };
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Montants signés par mois">
    ${ticks.map((v) => `<line x1="${padL}" x2="${W}" y1="${y(v)}" y2="${y(v)}" stroke="#ebe9e4" stroke-width="1"/>
      <text x="${padL - 8}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="#6b6b6b">${fmt(v)}</text>`).join('')}
    ${data.map(bar).join('')}
    ${iMax >= 0 ? `<text x="${padL + band * iMax + band / 2}" y="${y(max) - 6}" text-anchor="middle" font-size="11" font-weight="700" fill="#141414">${fmt(max)}</text>` : ''}
    ${data.map((d, i) => `<text x="${padL + band * i + band / 2}" y="${H - 5}" text-anchor="middle" font-size="11" fill="#6b6b6b">${d.label}</text>`).join('')}
    ${data.map((d, i) => `<rect data-i="${i}" x="${padL + band * i}" y="${padT}" width="${band}" height="${H - padT - padB}" fill="transparent"/>`).join('')}
  </svg>${max <= 0 ? '<p class="note" style="text-align:center;margin:-110px 0 90px;pointer-events:none">Aucun contrat signé pour cette année.</p>' : ''}<div class="tip" hidden></div>`;
  const tip = box.querySelector('.tip'), svg = box.querySelector('svg');
  const show = (i) => {
    const d = data[i], r = svg.getBoundingClientRect(), k = r.width / W;
    tip.innerHTML = `<b>${d.label}</b> · ${euros(d.value)}<br>${plural(d.n, 'contrat')}`;
    tip.style.left = `${(padL + band * i + band / 2) * k}px`;
    tip.style.top = `${y(d.value) * k}px`;
    tip.hidden = false;
  };
  box.querySelectorAll('rect[data-i]').forEach((el) => {
    el.addEventListener('pointerenter', () => show(+el.dataset.i));
    el.addEventListener('click', () => show(+el.dataset.i));
  });
  svg.addEventListener('pointerleave', () => { tip.hidden = true; });
}

// ------------------------------------------------------------ archives

async function viewArchives(year) {
  const A = await api('archives_list');
  const sizeTxt = (b) => (b > 1e6 ? `${(b / 1e6).toFixed(1).replace('.', ',')} Mo` : `${Math.max(1, Math.round(b / 1e3))} Ko`);
  app.innerHTML = `
    <div class="editor-head"><a class="btn small" href="#/contrats">‹ Contrats</a><h1>Archives</h1></div>
    <p class="note">Chaque contrat dont la dernière représentation date de plus d'un an est déplacé automatiquement dans l'archive de son année
      (<i>contrats-AAAA.zip</i>) : données, versions envoyées, preuves de signature et demandes de modification. Les archives restent consultables ici
      et le PDF signé peut être retéléchargé à tout moment.</p>
    ${A.zip ? '' : '<div class="alert err">L\'extension PHP « zip » n\'est pas active sur l\'hébergement : activez-la dans hPanel → Avancé → Configuration PHP → Extensions.</div>'}
    ${A.pending.length ? `<div class="alert info">${plural(A.pending.length, 'contrat')} à archiver (${A.pending.map((p) => esc(p.ref)).join(', ')}).
      <button class="btn small" id="runArchive" style="margin-left:8px">Archiver maintenant</button></div>` : ''}
    <div class="list" style="margin-bottom:18px">${A.archives.length ? A.archives.map((a) => `<a class="item" href="#/archives/${a.year}">
      <div class="row"><span class="t">🗄 contrats-${a.year}.zip</span><span class="spacer"></span>${+year === a.year ? '<span class="badge envoye">ouverte</span>' : ''}</div>
      <div class="meta"><span>${plural(a.count, 'contrat')}</span><span class="note">${sizeTxt(a.size)}</span></div></a>`).join('')
    : '<div class="empty">Aucune archive pour l\'instant. La première sera créée un an après vos premières représentations.</div>'}</div>
    <div id="archiveContent"></div>`;
  app.querySelector('#runArchive')?.addEventListener('click', async () => {
    try { const r = await api('archive_run'); toast(`${plural(r.archived, 'contrat')} archivé(s)`); viewArchives(year); } catch (e) { toast(e.message); }
  });
  if (!year) return;
  const idx = await api('archive_index', { year: +year });
  const box = app.querySelector('#archiveContent');
  box.innerHTML = `<div class="panel"><div class="row" style="margin-bottom:8px"><h2 style="margin:0">Contrats ${esc(year)}</h2><span class="spacer"></span>
      <button class="btn small" id="dlZip">⬇ Télécharger contrats-${esc(year)}.zip</button></div>
    <input type="search" id="aq" placeholder="Rechercher…" style="margin-bottom:8px"><div class="rows" id="arows"></div></div>`;
  const render = () => {
    const q = box.querySelector('#aq').value.trim().toLowerCase();
    box.querySelector('#arows').innerHTML = idx.filter((e) => !q || [e.ref, e.client, e.prestation].join(' ').toLowerCase().includes(q)).map((e) => `
      <div class="r arow"><span class="when">${dateCourte(parseISO(e.date))}</span>
        <span class="grow"><b>${esc(e.client || '—')}</b> · ${esc(e.ref || '')}<br><span class="note">${esc(e.prestation)} · ${euros(e.montant)}${e.signed_at ? ` · signé par ${esc(e.signer)} le ${dateCourte(new Date(e.signed_at))}` : ` · ${STATUS[e.status] || e.status}`}</span></span>
        <span class="row acts"><button class="btn small" data-view="${esc(e.file)}">Voir</button><button class="btn small primary" data-pdf="${esc(e.file)}">⬇ PDF${e.signed_at ? ' signé' : ''}</button></span></div>`).join('') || '<div class="r note">Aucun résultat.</div>';
    box.querySelectorAll('[data-pdf]').forEach((b) => b.addEventListener('click', () => archivePDF(+year, b.dataset.pdf)));
    box.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => archiveView(+year, b.dataset.view)));
  };
  box.querySelector('#aq').addEventListener('input', render);
  box.querySelector('#dlZip').addEventListener('click', async () => {
    const res = await fetch(new URL('../../api.php?a=archive_download', import.meta.url), {
      method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-CRX': '1' }, body: JSON.stringify({ year: +year }),
    });
    if (!res.ok) { toast('Téléchargement impossible'); return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(await res.blob()); a.download = `contrats-${year}.zip`; a.click();
  });
  render();
}

async function archiveEntry(year, file) {
  const x = await api('archive_item', { year, file });
  const requests = x.requests.map((r) => ({ ...r, snapshot: JSON.parse(r.snapshot_json) }));
  return { contract: { ...x.contract, data: JSON.parse(x.contract.data_json) }, requests, changes: x.changes, archivedAt: x.archived_at };
}

async function archivePDF(year, file) {
  const { contract, requests } = await archiveEntry(year, file);
  const signed = [...requests].reverse().find((r) => r.status === 'signe' && r.kind !== 'avenant');
  if (signed) { await downloadSignedPDF(signed); return; }
  const doc = buildContract(contract.data, settings, { ref: contract.ref, version: contract.version });
  await downloadPDF(contractPDF(doc, { logo: await urlToDataURL(images().logo), signature: await urlToDataURL(images().signature) }), fileName(doc));
}

async function archiveView(year, file) {
  const { contract, requests, changes, archivedAt } = await archiveEntry(year, file);
  const signed = [...requests].reverse().find((r) => r.status === 'signe' && r.kind !== 'avenant');
  const snap = signed?.snapshot;
  const doc = snap ? buildFromSnapshot(snap) : buildContract(contract.data, settings, { ref: contract.ref, version: contract.version });
  modal(`<div class="row"><h3 style="margin:0">${esc(contract.ref)}</h3><span class="spacer"></span><button class="btn small" data-close>Fermer</button></div>
    <p class="note">Archivé le ${fmtDT(archivedAt)} · ${plural(requests.length, 'envoi')} · ${plural(changes.length, 'demande')} de modification</p>
    ${requests.map((r) => `<div class="req">${docLabel(r)} · envoyé le ${fmtDT(r.created_at)} · <b>${{ en_attente: 'en attente', signe: 'signé', revoque: 'désactivé' }[r.status]}</b>${r.signed_at ? ` par ${esc(r.signer_name)} le ${fmtDT(r.signed_at)}` : ''}
      ${r.status === 'signe' ? `<button class="btn small" data-arq="${esc(r.id)}">⬇ PDF</button>` : ''}</div>`).join('')}
    <div style="zoom:.6;margin-top:10px">${contractHTML(doc, snap ? { logo: snap.settings.logo || defaultImages.logo, signature: snap.settings.signature || defaultImages.signature } : images(),
    signed ? signedFromRequest(signed, fmtDT) : null)}</div>`, (m) => {
    m.style.maxWidth = '900px';
    m.querySelectorAll('[data-arq]').forEach((b) => b.addEventListener('click', () => downloadSignedPDF(requests.find((r) => r.id === b.dataset.arq))));
  });
}

// ------------------------------------------------------------ catalogue

async function viewCatalogue(box = app) {
  const cat = settings.catalogue || [];
  box.innerHTML = `
    <div class="row" style="margin-bottom:10px"><p class="note" style="flex:1;margin:0">Modèles internes qui pré-remplissent un contrat en un geste (les prestations du site le font aussi). Pour du sur-mesure, partez d'un contrat vierge et utilisez « Enregistrer dans le catalogue ».</p><button class="btn primary" id="add">+ Ajouter</button></div>
    <div id="cat"></div>`;
  const save = debounce(() => store.saveSettings(settings).then(() => toast('Catalogue enregistré')), 700);
  const render = () => {
    app.querySelector('#cat').innerHTML = cat.length ? cat.map((p, i) => `
      <details class="card"><summary>${esc(p.titre || 'Nouvelle prestation')}<span class="note" style="font-weight:400">${p.prix ? ` · ${euros(p.prix)}` : ''}</span></summary>
      <div class="card-body"><div class="grid" data-i="${i}">
        <label class="f full">Titre<input data-k="titre" value="${esc(p.titre)}"></label>
        <label class="f">Nature<select data-k="nature"><option value="spectacle" ${p.nature !== 'animation' ? 'selected' : ''}>Spectacle</option><option value="animation" ${p.nature === 'animation' ? 'selected' : ''}>Animation</option></select></label>
        <label class="f">Genre<input data-k="genre" value="${esc(p.genre)}"></label>
        <label class="f">Interprété par<input data-k="intervenants" value="${esc(p.intervenants)}"></label>
        <label class="f">Durée<input data-k="duree" value="${esc(p.duree)}"></label>
        <label class="f">Sonorisation<select data-k="sono">${opt(CHARGE_OPTS, p.sono)}</select></label>
        <label class="f">Lumière<select data-k="lumiere">${opt(CHARGE_OPTS, p.lumiere)}</select></label>
        <label class="f">Prix indicatif (€)<input type="number" data-k="prix" value="${esc(p.prix)}" inputmode="decimal"></label>
        <label class="f full">Description<textarea data-k="description">${esc(p.description)}</textarea></label>
        <div class="full"><button class="btn danger small" data-del="${i}">Supprimer</button></div>
      </div></div></details>`).join('') : '<div class="empty">Catalogue vide.</div>';
    app.querySelectorAll('[data-i]').forEach((g) => g.addEventListener('input', (e) => {
      const k = e.target.dataset.k; if (!k) return;
      cat[+g.dataset.i][k] = e.target.type === 'number' ? Number(e.target.value) : e.target.value; save();
    }));
    app.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
      if (!(await confirmBox('Supprimer cette prestation du catalogue ?', 'Supprimer'))) return;
      cat.splice(+b.dataset.del, 1); await store.saveSettings(settings); render();
    }));
  };
  app.querySelector('#add').addEventListener('click', () => {
    cat.unshift({ id: uuid(), titre: '', nature: 'spectacle', genre: '', intervenants: '', duree: '', sono: 'creanyx', lumiere: 'creanyx', prix: '', description: '' });
    settings.catalogue = cat; render(); app.querySelector('details.card')?.setAttribute('open', '');
  });
  render();
}

// ------------------------------------------------------------ réglages

async function viewSettings() {
  const app = document.getElementById('sect') || document.getElementById('app');
  const F = [
    ['forme', 'Forme juridique'], ['raisonSociale', 'Raison sociale'], ['activite', 'Activité', true],
    ['adresse', 'Adresse'], ['cp', 'Code postal'], ['ville', 'Ville'], ['siret', 'SIRET'], ['rcs', 'RCS (ville)'], ['ape', 'Code APE'],
    ['licence2', 'Licence cat. 2 (producteur)'], ['licence3', 'Licence cat. 3 (diffuseur)'],
    ['president', 'Représentant (signataire)'], ['qualite', 'Qualité'], ['email', 'E-mail (affiché sur le contrat)'], ['telephone', 'Téléphone (affiché sur le contrat)'],
    ['mentionTVA', 'Mention TVA', true], ['tribunalCommerce', 'Tribunal de commerce'], ['lieuSignature', 'Lieu de signature par défaut'], ['refPrefix', 'Préfixe des références'],
    ['emailNotification', 'E-mail pour être prévenu des signatures, demandes de modification et demandes des programmateurs', true],
    ['siteUrl', 'Adresse du site WordPress (import des prestations, vide = https://creanyx.fr)', true],
    ['prixNote', 'Mention sous les prix « à partir de » de l\'espace programmateur (vide = mention par défaut)', true],
  ];
  const img = images();
  const [sec, mail] = await Promise.all([api('security_get'), api('mail_get')]);
  const sm = mail.smtp, rm = mail.reminders;
  app.innerHTML = `
    <details class="card" open><summary>Sécurité de l'accès</summary><div class="card-body">
      <p class="note">Connexion en deux étapes : mot de passe, puis Face ID / Touch ID (iPhone, iPad, Mac) ou Windows Hello (PC).
      Enregistrez chaque appareil que vous utilisez. Un iPhone et un iPad liés au même compte iCloud partagent la même clé.</p>
      <div id="pkList">${sec.passkeys.map((k) => `<div class="req row"><span>🔐 <b>${esc(k.name)}</b><br><span class="note">ajouté le ${fmtDT(k.created_at)}${k.last_used_at ? ` · dernière connexion ${fmtDT(k.last_used_at)}` : ''}</span></span>
        <span class="spacer"></span><button class="btn small danger" data-pkdel="${esc(k.id)}">Retirer</button></div>`).join('')}</div>
      <div class="row" style="margin-top:8px"><button class="btn primary" id="addPk">+ Ajouter cet appareil</button></div>
      <p class="note" style="margin-top:14px">Codes de secours restants : <b>${sec.recoveryLeft}</b> sur 8 (utilisables si vous perdez vos appareils).</p>
      <div class="row"><button class="btn small" id="newCodes">Générer de nouveaux codes de secours</button><button class="btn small" id="chPw">Changer le mot de passe</button></div>
    </div></details>
    <details class="card" open><summary>Identité de CREANYX</summary><div class="card-body"><div class="grid" id="sf">
      ${F.map(([k, l, full]) => `<label class="f ${full ? 'full' : ''}">${esc(l)}<input data-k="${k}" value="${esc(settings[k] ?? '')}"></label>`).join('')}
    </div></div></details>
    <details class="card" ${sm.configured ? '' : 'open'}><summary>E-mails et relances ${sm.configured ? '<span class="badge signe">actif</span>' : '<span class="badge a_renvoyer">à configurer</span>'}</summary><div class="card-body">
      <p class="note">Les liens de signature et les relances partent de votre adresse <b>@creanyx.fr</b>. Chez Hostinger : serveur <b>smtp.hostinger.com</b>, port <b>465</b> (SSL), identifiant = l'adresse e-mail complète, mot de passe = celui de la boîte (hPanel → E-mails). Le mot de passe est chiffré et n'est jamais réaffiché.</p>
      <div class="grid" id="smtpF">
        <label class="f">Adresse e-mail (identifiant)<input data-s="user" type="email" value="${esc(sm.user)}" placeholder="contact@creanyx.fr" autocomplete="off"></label>
        <label class="f">Mot de passe de la boîte<input data-s="pass" type="password" placeholder="${sm.hasPassword ? '•••••••• (enregistré)' : ''}" autocomplete="new-password"></label>
        <label class="f">Nom de l'expéditeur<input data-s="fromName" value="${esc(sm.fromName)}" placeholder="Louis CALMEAU – CREANYX"></label>
        <label class="f">Adresse d'expédition <span class="hint">(vide = identifiant)</span><input data-s="from" type="email" value="${esc(sm.from === sm.user ? '' : sm.from)}"></label>
        <label class="f">Serveur SMTP<input data-s="host" value="${esc(sm.host)}"></label>
        <div class="grid" style="grid-template-columns:1fr 1fr;gap:10px">
          <label class="f">Port<input data-s="port" type="number" value="${esc(sm.port)}" inputmode="numeric"></label>
          <label class="f">Sécurité<select data-s="secure">${opt({ ssl: 'SSL (465)', tls: 'STARTTLS (587)', none: 'Aucune' }, sm.secure)}</select></label>
        </div>
      </div>
      <div class="row" style="margin-top:10px"><button class="btn primary" id="smtpSave">Enregistrer</button><button class="btn" id="smtpTest">Envoyer un e-mail de test</button></div>
      <div id="smtpRes"></div>
      <h3 class="sub">Relances automatiques</h3>
      <p class="note">Un signataire qui a reçu le lien par e-mail depuis l'outil et n'a pas signé est relancé automatiquement (texte différent s'il a déjà ouvert le lien). Les relances s'arrêtent à la signature, à l'expiration du lien ou à la date de représentation.</p>
      <div class="grid" id="remF">
        <label class="check full"><input type="checkbox" data-r="actif" ${rm.actif ? 'checked' : ''}> Relances automatiques activées</label>
        <label class="f">1re relance après (jours)<input data-r="delai" type="number" min="1" max="30" value="${rm.delai}"></label>
        <label class="f">Puis tous les (jours)<input data-r="intervalle" type="number" min="1" max="30" value="${rm.intervalle}"></label>
        <label class="f">Nombre maximum de relances<input data-r="max" type="number" min="0" max="5" value="${rm.max}"></label>
      </div>
      <h3 class="sub">Tâche planifiée (nécessaire)</h3>
      <p class="note">Chaque heure, elle envoie les relances, lit les marchés publics et les registres, et cherche les adresses des structures à contacter. Créez-la dans <b>hPanel → Avancé → Tâches Cron</b>, type <b>Personnalisé</b> (le type « PHP » ajoute déjà le début de la commande et la rend fausse), toutes les heures, avec <b>l'une</b> de ces commandes :</p>
      <div class="linkbox"><input readonly value="${esc(mail.cron.command)}"><button class="btn small" data-copy="${esc(mail.cron.command)}">Copier</button></div>
      <div class="linkbox"><input readonly value="${esc(`wget -q -O /dev/null "${mail.cron.url}"`)}"><button class="btn small" data-copy="${esc(`wget -q -O /dev/null "${mail.cron.url}"`)}">Copier</button></div>
      <p class="note">${mail.cron.last ? `Dernière exécution : ${fmtDT(mail.cron.last)}.` : 'La tâche n\'a encore jamais été exécutée.'} <a href="#" data-renew="cron">Changer la clé</a></p>
      ${mail.log.length ? `<details><summary class="note" style="cursor:pointer">Derniers e-mails envoyés</summary>${mail.log.map((e) => `<div class="req">${fmtDT(e.at)} · ${esc(e.kind)} · ${esc(e.to_addr || '')} · ${esc(e.subject || '')}${e.ok ? '' : ` · <span style="color:var(--err)">échec : ${esc(e.error || '')}</span>`}</div>`).join('')}</details>` : ''}
    </div></details>
    <details class="card"><summary>Agenda des représentations</summary><div class="card-body">
      <p class="note">Abonnez votre calendrier (iPhone, iPad, Mac, Outlook, Google Agenda) : chaque représentation des contrats envoyés ou signés y apparaît et se met à jour automatiquement (« [À signer] » tant que le contrat n'est pas signé). Cette adresse est secrète.</p>
      <div class="linkbox"><input readonly value="${esc(mail.agenda.url)}" id="agUrl"><button class="btn small" data-copy="${esc(mail.agenda.url)}">Copier</button></div>
      <div class="row"><a class="btn primary" href="${esc(mail.agenda.url.replace(/^https?:/, 'webcal:'))}">📅 S'abonner sur cet appareil</a>
        <a class="btn" href="${esc(mail.agenda.url)}&dl=1">⬇ Télécharger le fichier .ics</a><a class="btn small" href="#" data-renew="agenda">Changer l'adresse</a></div>
      <p class="note">Google Agenda : Autres agendas → « + » → À partir de l'URL, collez l'adresse copiée.</p>
    </div></details>
    <details class="card"><summary>Logo et signature apposés sur les contrats</summary><div class="card-body">
      <div class="grid">
        <div><div class="note">Logo</div><img src="${esc(img.logo)}" style="max-width:160px;display:block;margin:8px 0">
          <input type="file" accept="image/png,image/jpeg" data-img="logo"><button class="btn small" data-reset="logo">Rétablir l'original</button></div>
        <div><div class="note">Signature</div><img src="${esc(img.signature)}" style="max-width:200px;display:block;margin:8px 0">
          <input type="file" accept="image/png,image/jpeg" data-img="signature"><button class="btn small" data-reset="signature">Rétablir l'original</button></div>
      </div>
      <p class="note">Préférez une image PNG à fond transparent.</p>
    </div></div></details>
    <details class="card"><summary>Contrats de test</summary><div class="card-body">
      <p class="note">Les contrats de test portent un filigrane « SPÉCIMEN », sont exclus des statistiques et supprimés automatiquement après un an.</p>
      <button class="btn danger" id="purgeTests">Supprimer tous les contrats de test</button>
    </div></details>
    <details class="card"><summary>Sauvegarde</summary><div class="card-body">
      <p class="note">Téléchargez régulièrement une copie de toutes vos données (contrats, preuves de signature, réglages).</p>
      <button class="btn" id="export">⬇ Exporter toutes les données (JSON)</button>
    </div></details>
    <div class="row"><button class="btn danger" id="logout">Se déconnecter</button><span class="spacer"></span><span class="note">Version ${esc(serverVersion)}</span></div>`;

  const save = debounce(() => store.saveSettings(settings).then(() => toast('Réglages enregistrés')), 700);
  app.querySelector('#sf').addEventListener('input', (e) => { settings[e.target.dataset.k] = e.target.value; save(); });
  app.querySelectorAll('[data-img]').forEach((inp) => inp.addEventListener('change', async () => {
    const file = inp.files[0]; if (!file) return;
    if (file.size > 1.5e6) { toast('Image trop lourde (max 1,5 Mo)'); return; }
    const r = new FileReader();
    r.onload = async () => {
      const png = await toPdfImage(r.result); // WebP, HEIC… convertis en PNG pour que les PDF restent lisibles
      if (!png) { toast('Image illisible : utilisez un fichier PNG ou JPEG.'); return; }
      settings[inp.dataset.img] = png; await store.saveSettings(settings); toast('Image enregistrée'); viewSettings();
    };
    r.readAsDataURL(file);
  }));
  app.querySelectorAll('[data-reset]').forEach((b) => b.addEventListener('click', async () => {
    settings[b.dataset.reset] = null; await store.saveSettings(settings); viewSettings();
  }));
  app.querySelector('#export').addEventListener('click', async () => {
    const dump = await store.exportAll();
    const blob = new Blob([JSON.stringify(dump, null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `creanyx-contrats-${new Date().toISOString().slice(0, 10)}.json`; a.click();
  });
  app.querySelector('#purgeTests').addEventListener('click', async () => {
    if (!(await confirmBox('Supprimer tous les contrats de test (y compris signés) ?', 'Supprimer'))) return;
    const { deleted } = await api('tests_purge'); toast(`${deleted} contrat(s) de test supprimé(s)`);
  });
  app.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(b.dataset.copy); toast('Copié'); } catch { b.previousElementSibling.select(); document.execCommand('copy'); toast('Copié'); }
  }));
  app.querySelectorAll('[data-renew]').forEach((a) => a.addEventListener('click', async (e) => {
    e.preventDefault();
    if (!(await confirmBox(a.dataset.renew === 'agenda' ? "Changer l'adresse de l'agenda ? Les abonnements existants cesseront de fonctionner : il faudra se réabonner." : 'Changer la clé de la tâche planifiée ? Il faudra mettre à jour la commande dans hPanel.', 'Changer'))) return;
    await api('secret_renew', { which: a.dataset.renew }); viewSettings();
  }));
  const smtpVals = () => Object.fromEntries([...app.querySelectorAll('[data-s]')].map((el) => [el.dataset.s, el.type === 'number' ? Number(el.value) : el.value.trim()]));
  const smtpMsg = (html, kind) => { app.querySelector('#smtpRes').innerHTML = `<div class="alert ${kind}" style="margin-top:10px">${html}</div>`; };
  app.querySelector('#smtpSave').addEventListener('click', async () => {
    try { await api('mail_save', { smtp: smtpVals() }); toast('Configuration e-mail enregistrée'); viewSettings(); } catch (e) { smtpMsg(esc(e.message), 'err'); }
  });
  app.querySelector('#smtpTest').addEventListener('click', async (e) => {
    const to = settings.emailNotification || smtpVals().user;
    if (!to) { smtpMsg('Indiquez d\'abord une adresse e-mail.', 'err'); return; }
    e.target.disabled = true;
    try {
      await api('mail_save', { smtp: smtpVals() });
      const r = await api('mail_test', { to });
      smtpMsg(`✔ E-mail de test envoyé à <b>${esc(to)}</b>${r.via === 'mail' ? " par la fonction d'envoi de l'hébergement (boîte non configurée)" : ''}. Vérifiez votre boîte de réception (et les indésirables).`, 'ok');
    } catch (err) { smtpMsg(esc(err.message), 'err'); }
    e.target.disabled = false;
  });
  app.querySelector('#remF').addEventListener('change', debounce(async () => {
    const r = Object.fromEntries([...app.querySelectorAll('[data-r]')].map((el) => [el.dataset.r, el.type === 'checkbox' ? el.checked : Number(el.value)]));
    await api('mail_save', { reminders: r }); toast('Relances enregistrées');
  }, 300));
  app.querySelector('#logout').addEventListener('click', async () => { await api('logout'); window.location.reload(); });

  app.querySelector('#addPk').addEventListener('click', async () => {
    try { await registerPasskey(deviceName()); toast('Appareil ajouté'); viewSettings(); } catch (e) { toast(passkeyError(e)); }
  });
  app.querySelectorAll('[data-pkdel]').forEach((b) => b.addEventListener('click', async () => {
    if (!(await confirmBox('Retirer cet appareil ? Il ne pourra plus servir à se connecter.', 'Retirer'))) return;
    try { await api('passkey_delete', { id: b.dataset.pkdel }); viewSettings(); } catch (e) { toast(e.message); }
  }));
  app.querySelector('#newCodes').addEventListener('click', () => {
    modal(`<h3>Nouveaux codes de secours</h3><p class="note">Les anciens codes seront annulés.</p>
      <label class="f">Mot de passe actuel<input type="password" id="pw" autocomplete="current-password"></label><div id="er"></div>
      <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn" data-close>Annuler</button><button class="btn primary" id="go">Générer</button></div>`, (m) => {
      m.querySelector('#go').onclick = async () => {
        try { const codes = await api('recovery_regenerate', { password: m.querySelector('#pw').value }); m.innerHTML = recoveryCodesHTML(codes) + '<div class="row" style="justify-content:flex-end"><button class="btn primary" id="ok">J\'ai noté mes codes</button></div>'; m.querySelector('#ok').onclick = () => { m.parentElement.remove(); viewSettings(); }; } catch (e) { m.querySelector('#er').innerHTML = `<div class="alert err" style="margin-top:8px">${esc(e.message)}</div>`; }
      };
    });
  });
  app.querySelector('#chPw').addEventListener('click', () => {
    modal(`<h3>Changer le mot de passe</h3>
      <label class="f">Mot de passe actuel<input type="password" id="cur" autocomplete="current-password"></label>
      <label class="f" style="margin-top:8px">Nouveau mot de passe (12 caractères minimum)<input type="password" id="nx" autocomplete="new-password"></label><div id="er"></div>
      <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn" data-close>Annuler</button><button class="btn primary" id="go">Enregistrer</button></div>`, (m, close) => {
      m.querySelector('#go').onclick = async () => {
        try { await api('password_change', { current: m.querySelector('#cur').value, next: m.querySelector('#nx').value }); close(); toast('Mot de passe changé'); } catch (e) { m.querySelector('#er').innerHTML = `<div class="alert err" style="margin-top:8px">${esc(e.message)}</div>`; }
      };
    });
  });
}

// ------------------------------------------------------------ connexion, installation & démarrage

function passkeyError(e) {
  if (e?.name === 'NotAllowedError') return 'Opération annulée ou délai dépassé. Réessayez.';
  if (e?.name === 'InvalidStateError') return 'Cet appareil est déjà enregistré.';
  if (e?.name === 'SecurityError') return 'Domaine non autorisé pour Face ID / Windows Hello (le site doit être en HTTPS).';
  return e?.message || String(e);
}

function recoveryCodesHTML(codes) {
  return `<h3>Vos codes de secours</h3>
    <div class="alert warn">Notez ces codes et conservez-les en lieu sûr (gestionnaire de mots de passe, papier dans un tiroir…).
    Chacun permet <b>une</b> connexion si vous perdez votre iPhone / iPad / PC. Ils ne seront plus jamais affichés.</div>
    <pre style="font-size:18px;line-height:1.8;text-align:center;background:#f6f5f2;border-radius:10px;padding:12px;user-select:all">${codes.map(esc).join('\n')}</pre>
    <div class="row" style="margin-bottom:12px"><button class="btn small" id="copyCodes">Copier les codes</button></div>`;
}

function authShell(inner) {
  document.getElementById('topbar').hidden = true;
  app.innerHTML = `<div class="login"><img src="${esc(defaultImages.logo)}" alt="CREANYX">${inner}</div>`;
  return app.querySelector('.login');
}

function showErr(box, e) { box.querySelector('#lerr').innerHTML = `<div class="alert err" style="margin-top:8px">${esc(e.message || e)}</div>`; }

/** Première installation : code d'installation + mot de passe -> codes de secours -> Face ID. */
function setupFlow() {
  return new Promise((resolve) => {
    const box = authShell(`<h2 style="margin:0 0 6px">Installation</h2>
      <p class="note">Bienvenue ! Choisissez votre mot de passe d'accès (12 caractères minimum).</p>
      <form id="lf">
        <label class="f">Code d'installation<input id="code" autocomplete="off" required></label>
        <label class="f">Mot de passe<input type="password" id="pw" autocomplete="new-password" minlength="12" required></label>
        <label class="f">Confirmer le mot de passe<input type="password" id="pw2" autocomplete="new-password" required></label>
        <div id="lerr"></div><button class="btn primary">Continuer</button></form>`);
    box.querySelector('#lf').addEventListener('submit', async (e) => {
      e.preventDefault();
      const pw = box.querySelector('#pw').value;
      if (pw !== box.querySelector('#pw2').value) { showErr(box, 'Les deux mots de passe ne correspondent pas.'); return; }
      try {
        const { recoveryCodes } = await api('setup', { setupCode: box.querySelector('#code').value.trim(), password: pw });
        box.innerHTML = `${recoveryCodesHTML(recoveryCodes)}<button class="btn primary" id="next" style="width:100%">J'ai noté mes codes → continuer</button>`;
        box.querySelector('#copyCodes').onclick = () => navigator.clipboard?.writeText(recoveryCodes.join('\n')).then(() => toast('Codes copiés'));
        box.querySelector('#next').onclick = () => enrollFlow().then(resolve);
      } catch (err) { showErr(box, err); }
    });
  });
}

/** Enregistrement obligatoire d'un premier appareil (Face ID / Windows Hello). */
function enrollFlow() {
  return new Promise((resolve) => {
    const box = authShell(`<h2 style="margin:0 0 6px">Sécuriser l'accès</h2>
      <p class="note">Dernière étape : enregistrez cet appareil. À chaque connexion, après le mot de passe, il vous sera demandé
      <b>Face ID / Touch ID</b> (iPhone, iPad, Mac) ou <b>Windows Hello</b> (PC : visage, empreinte ou code PIN).</p>
      ${passkeysSupported() ? '' : '<div class="alert err">Ce navigateur ne gère pas les clés d\'accès. Utilisez Safari (iPhone/iPad), Chrome ou Edge à jour.</div>'}
      <label class="f">Nom de l'appareil<input id="dn" value="${esc(deviceName())}"></label>
      <div id="lerr"></div><button class="btn primary" id="go" style="width:100%;margin-top:10px">🔐 Activer Face ID / Windows Hello</button>`);
    box.querySelector('#go').onclick = async () => {
      try { await registerPasskey(box.querySelector('#dn').value.trim()); toast('Appareil enregistré'); resolve(); } catch (e) { showErr(box, passkeyError(e)); }
    };
  });
}

/** Connexion : mot de passe, puis Face ID / Windows Hello (ou code de secours). */
function loginFlow() {
  return new Promise((resolve) => {
    const box = authShell(`<form id="lf">
        <label class="f">Mot de passe<input type="password" id="pw" autocomplete="current-password" required autofocus></label>
        <div id="lerr"></div><button class="btn primary">Continuer</button></form>`);
    box.querySelector('#lf').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const { passkeys } = await api('login_password', { password: box.querySelector('#pw').value });
        if (!passkeys) { await enrollFlow(); resolve(); return; }
        secondStep();
      } catch (err) { showErr(box, err); }
    });
    function secondStep() {
      box.innerHTML = `<img src="${esc(defaultImages.logo)}" alt="CREANYX" style="width:140px">
        <p>Confirmez votre identité avec <b>Face ID / Touch ID</b> ou <b>Windows Hello</b>.</p>
        <div id="lerr"></div>
        <button class="btn primary" id="pk" style="width:100%">🔐 Se connecter avec Face ID / Windows Hello</button>
        <p class="note" style="margin-top:16px"><a href="#" id="useCode">Appareil perdu ? Utiliser un code de secours</a></p>`;
      // Le bouton est indispensable : Safari exige un geste de l'utilisateur pour Face ID.
      box.querySelector('#pk').onclick = async () => {
        try { await loginWithPasskey(); resolve(); } catch (e) { showErr(box, passkeyError(e)); }
      };
      box.querySelector('#useCode').onclick = (ev) => {
        ev.preventDefault();
        box.innerHTML = `<form id="rf"><label class="f">Code de secours<input id="rc" autocomplete="one-time-code" placeholder="XXXXX-XXXXX" required></label>
          <div id="lerr"></div><button class="btn primary">Se connecter</button></form>`;
        box.querySelector('#rf').addEventListener('submit', async (e2) => {
          e2.preventDefault();
          try {
            const { remaining } = await api('login_recovery', { code: box.querySelector('#rc').value });
            toast(`Connecté. Codes de secours restants : ${remaining}`);
            resolve('recovery');
          } catch (err) { showErr(box, err); }
        });
      };
    }
  });
}

async function authenticate() {
  const st = await api('auth_status');
  serverVersion = st.version || 'dev';
  // Fichiers du navigateur plus anciens que ceux du serveur : on propose de recharger proprement.
  if (serverVersion !== 'dev' && window.CRX_BUILD && window.CRX_BUILD !== 'dev' && window.CRX_BUILD !== serverVersion) {
    window.__crxStarted = false; window.crxBoot?.fail(`version du navigateur ${window.CRX_BUILD}, version du serveur ${serverVersion}`);
  }
  if (!st.installed) { await setupFlow(); return; }
  if (st.authenticated) return;
  if (st.enroll) { await enrollFlow(); return; }
  const how = await loginFlow();
  if (how === 'recovery') window.location.hash = '#/parametres';
}

let started = false;
async function start() {
  await authenticate();
  document.getElementById('topbar').hidden = false;
  settings = await store.getSettings();
  if (!started) {
    started = true;
    window.addEventListener('hashchange', route);
    window.addEventListener('crx-auth-lost', async () => {
      if (document.querySelector('.login')) return;
      toast('Session expirée : reconnectez-vous.');
      await start();
    });
    if ('serviceWorker' in navigator && window.location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  route();
}

start().catch((e) => { app.innerHTML = `<div class="alert err">Erreur : ${esc(e.message)}</div>`; });
