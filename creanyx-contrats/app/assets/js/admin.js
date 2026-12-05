// Application d'administration (Louis / CREANYX) : contrats, catalogue, réglages.

import {
  store, api, registerPasskey, loginWithPasskey, passkeysSupported, deviceName,
} from './store.js';
import {
  DEFAULT_SETTINGS, ORG_TYPES, newContractData, buildContract, computeDates, validate,
} from './contract.js';
import { contractHTML, contractPDF, downloadPDF, fileName } from './render.js';
import {
  esc, euros, dateCourte, dateLongue, parseISO, getPath, setPath, debounce, deepClone, canonicalJSON, sha256Hex,
  urlToDataURL, uuid,
} from './util.js';

const app = document.getElementById('app');
const STATUS = {
  brouillon: 'Brouillon', envoye: 'Envoyé – en attente', a_renvoyer: 'Modifié – à renvoyer',
  modification_demandee: 'Modification demandée', signe: 'Signé',
};

let settings = { ...DEFAULT_SETTINGS };
const defaultImages = {
  logo: new URL('../img/logo.png', import.meta.url).toString(),
  signature: new URL('../img/signature.png', import.meta.url).toString(),
};

// ------------------------------------------------------------ helpers UI

function toast(msg) {
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), 2600);
}

function modal(html, onMount) {
  const back = document.createElement('div');
  back.className = 'modal-back';
  back.innerHTML = `<div class="modal" role="dialog">${html}</div>`;
  const close = () => back.remove();
  back.addEventListener('click', (e) => { if (e.target === back) close(); });
  document.body.appendChild(back);
  back.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
  onMount?.(back.querySelector('.modal'), close);
  return close;
}

function confirmBox(message, okLabel = 'Confirmer') {
  return new Promise((resolve) => {
    modal(`<h3>Confirmation</h3><p>${message}</p><div class="row" style="justify-content:flex-end">
      <button class="btn" data-close>Annuler</button><button class="btn primary" id="ok">${esc(okLabel)}</button></div>`,
    (m, close) => {
      m.querySelector('#ok').onclick = () => { close(); resolve(true); };
      m.parentElement.addEventListener('click', (e) => { if (e.target === m.parentElement || e.target.hasAttribute('data-close')) resolve(false); });
    });
  });
}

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

function signLink(token) {
  // Page publique de signature : dossier parent de l'espace de gestion.
  const base = new URL('../', window.location.href);
  base.hash = token;
  return base.toString();
}

/** Contenu figé envoyé au signataire : données + identité CREANYX (sans le catalogue). */
function makeSnapshot(contract, version) {
  const { catalogue, ...company } = settings;
  return { ref: contract.ref, version, issuedAt: new Date().toISOString(), data: deepClone(contract.data), settings: company };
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
  const doc = buildContract(snap.data, { ...DEFAULT_SETTINGS, ...snap.settings }, { ref: snap.ref, version: snap.version });
  const signed = {
    name: req.signer_name, qualite: req.signer_quality, email: req.signer_email, signature: req.signature_png,
    signedAt: fmtDT(req.signed_at),
    audit: {
      hash: req.doc_hash, requestId: req.id, createdAt: fmtDT(req.created_at), viewedAt: fmtDT(req.viewed_at),
      ip: req.signer_ip, userAgent: req.signer_ua,
    },
  };
  await downloadPDF(contractPDF(doc, await snapshotImages(snap), signed), fileName(doc, '_SIGNE'));
}

// ------------------------------------------------------------ routeur

async function route() {
  const hash = window.location.hash.replace(/^#/, '') || '/';
  const [, view, id] = hash.split('/');
  window.scrollTo(0, 0);
  try {
    if (!view) { setNav('accueil'); await viewDashboard(); } else if (view === 'contrats') { setNav('contrats'); await viewList(); } else if (view === 'archives') { setNav('contrats'); await viewArchives(id); } else if (view === 'c') { setNav('contrats'); await viewEditor(id); } else if (view === 'catalogue') { setNav('catalogue'); await viewCatalogue(); } else if (view === 'parametres') { setNav('parametres'); await viewSettings(); } else { window.location.hash = '#/'; }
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
  render();
}

// ------------------------------------------------------------ éditeur

const opt = (obj, cur) => Object.entries(obj).map(([k, v]) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${esc(v)}</option>`).join('');
const CHARGE_OPTS = { creanyx: 'À la charge de CREANYX', organisateur: "À la charge de l'Organisateur", na: 'Sans objet' };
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
  if (!contract) { app.innerHTML = '<div class="alert err">Contrat introuvable.</div><a class="btn" href="#/">Retour</a>'; return; }
  contract.data = { ...newContractData(settings), ...contract.data };
  const all = await store.listContracts();
  const pastOrgs = [];
  const seen = new Set();
  all.forEach((c) => { const o = c.data.org; if (o?.nom && !seen.has(o.nom) && c.id !== id) { seen.add(o.nom); pastOrgs.push(o); } });

  const d = contract.data;
  d.test = Boolean(contract.is_test);
  const locked = contract.status === 'signe';
  const hasRequests = (await store.listRequests(contract.id)).length > 0;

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
        <form id="form" autocomplete="off" onsubmit="return false">
        <fieldset ${locked ? 'disabled' : ''}>
          ${section(1, 'Organisateur', `
            <div class="seg" style="margin-bottom:12px">${Object.entries(ORG_TYPES).map(([k, v]) => `<label><input type="radio" name="orgtype" value="${k}" data-path="org.type"><span>${esc(v)}</span></label>`).join('')}</div>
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
            </div>`, true)}
          ${section(2, 'Spectacle / prestation', `
            <div class="grid">
              <label class="f full">Partir d'une prestation du catalogue
                <select id="fromCatalogue"><option value="">— Prestation sur mesure —</option>
                ${(settings.catalogue || []).map((p) => `<option value="${esc(p.id)}">${esc(p.titre)}</option>`).join('')}</select>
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
          ${section(6, 'Annulation', `
            <div class="grid">
              ${field('annulation.j1', 'Sans frais jusqu\'à (jours avant)', { type: 'number', attrs: 'min="0" inputmode="numeric"' })}
              ${field('annulation.pct1', 'Puis indemnité de (%)', { type: 'number', attrs: 'min="0" max="100" inputmode="numeric"' })}
              ${field('annulation.j2', 'À moins de (jours avant)', { type: 'number', attrs: 'min="0" inputmode="numeric"' })}
              ${field('annulation.pct2', 'Indemnité de (%)', { type: 'number', attrs: 'min="0" max="100" inputmode="numeric"' })}
              <div class="full computed" id="computedCancel"></div>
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
        <div class="row" style="margin-top:8px">${!locked || contract.is_test ? '<button class="btn danger small" id="del">Supprimer ce contrat</button>' : ''}<button class="btn small" id="dup">Dupliquer</button></div>
      </div>
      <div class="preview-pane" id="previewPane">
        <button class="btn preview-close only-mobile" id="closePreview">✕ Fermer</button>
        <div id="preview"></div>
      </div>
    </div>
    <div class="actionbar">
      <button class="btn only-mobile" id="openPreview">👁 Aperçu</button>
      <button class="btn" id="pdf">⬇ PDF</button>
      <button class="btn gold" id="send" ${locked ? 'hidden' : ''}>✍︎ Envoyer<span class="hide-sm"> pour signature</span></button>
    </div>`;

  const form = app.querySelector('#form');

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

  function renderDates() {
    const box = app.querySelector('#dates');
    if (!d.repr.dates.length) d.repr.dates = [''];
    box.innerHTML = d.repr.dates.map((x, i) => `<div class="d"><input type="date" value="${esc(x)}" data-di="${i}">
      ${d.repr.dates.length > 1 ? `<button type="button" class="btn small" data-rm="${i}" aria-label="Retirer">✕</button>` : ''}</div>`).join('');
    box.querySelectorAll('[data-di]').forEach((el) => el.addEventListener('change', () => { d.repr.dates[+el.dataset.di] = el.value; changed(); }));
    box.querySelectorAll('[data-rm]').forEach((el) => el.addEventListener('click', () => { d.repr.dates.splice(+el.dataset.rm, 1); renderDates(); changed(); }));
  }

  function updateConditional() {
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

  const renderPreview = () => {
    const doc = buildContract(d, settings, { ref: contract.ref, version: contract.version });
    app.querySelector('#preview').innerHTML = contractHTML(doc, images());
  };
  const debouncedPreview = debounce(renderPreview, 250);

  const save = debounce(async () => {
    try {
      contract = await store.saveContract(contract);
      app.querySelector('#saveState').textContent = `Enregistré ${new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
    } catch (e) { app.querySelector('#saveState').textContent = `⚠ Non enregistré : ${e.message}`; }
  }, 600);

  function changed() {
    if (['envoye', 'modification_demandee'].includes(contract.status)) {
      contract.status = 'a_renvoyer';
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
      if (known) { d.org = { ...deepClone(known) }; fillForm(); toast('Coordonnées du client reprises'); }
    }
    changed();
  };
  form.addEventListener('input', onField);
  form.addEventListener('change', onField);

  app.querySelector('#addDate')?.addEventListener('click', () => {
    const last = d.repr.dates[d.repr.dates.length - 1];
    let next = '';
    if (last) { const dt = parseISO(last); dt.setDate(dt.getDate() + 1); next = dt.toISOString().slice(0, 10); }
    d.repr.dates.push(next); renderDates(); changed();
  });

  app.querySelector('#fromCatalogue')?.addEventListener('change', (e) => {
    const p = (settings.catalogue || []).find((x) => x.id === e.target.value);
    if (!p) return;
    Object.assign(d.presta, { titre: p.titre, nature: p.nature || 'spectacle', genre: p.genre || '', intervenants: p.intervenants || '', description: p.description || '' });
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
    const reqs = await store.listRequests(contract.id);
    const signedReq = reqs.find((r) => r.status === 'signe');
    if (contract.status === 'signe' && signedReq) { await downloadSignedPDF(signedReq); return; }
    const doc = buildContract(d, settings, { ref: contract.ref, version: contract.version });
    const img = { logo: await urlToDataURL(images().logo), signature: await urlToDataURL(images().signature) };
    await downloadPDF(contractPDF(doc, img), fileName(doc));
  });

  // --- envoi pour signature
  app.querySelector('#send').addEventListener('click', async () => {
    const { errors, warnings } = validate(d);
    if (errors.length) {
      modal(`<h3>Contrat incomplet</h3><div class="alert err">Corrigez avant l'envoi :<ul>${errors.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>
        ${warnings.length ? `<div class="alert warn">À vérifier :<ul>${warnings.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
        <div class="row" style="justify-content:flex-end"><button class="btn primary" data-close>Compris</button></div>`);
      return;
    }
    const reqs = await store.listRequests(contract.id);
    const pending = reqs.find((r) => r.status === 'en_attente');
    const msg = `${warnings.length ? `<div class="alert warn">À vérifier :<ul>${warnings.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
      Un lien de signature sécurisé va être créé pour <b>${esc(d.org.nom)}</b>. Le contenu du contrat sera figé dans cette version.
      ${pending ? '<br><br><b>Le lien envoyé précédemment sera désactivé.</b>' : ''}`;
    if (!(await confirmBox(msg, 'Créer le lien'))) return;
    const version = reqs.length ? Math.max(...reqs.map((r) => r.version)) + 1 : 1;
    contract.version = version;
    const snapshot = makeSnapshot(contract, version);
    const hash = await sha256Hex(canonicalJSON(snapshot));
    const req = await store.createRequest(contract.id, version, snapshot, hash);
    contract.status = 'envoye';
    contract = await store.saveContract(contract);
    const b = app.querySelector('#statusBadge'); b.className = `badge ${contract.status}`; b.textContent = STATUS[contract.status];
    renderPreview();
    await renderSigPanel();
    showLinkModal(req);
  });

  function showLinkModal(req) {
    const link = signLink(req.token);
    const subject = `Contrat de cession – ${d.presta.titre} – ${contract.ref}`;
    const c = computeDates(d);
    const body = `Bonjour${d.org.representant ? ` ${d.org.representant}` : ''},\n\nVeuillez trouver ci-dessous le lien vers le contrat de cession pour « ${d.presta.titre} »${c.first ? ` du ${dateLongue(c.first, { jour: false })}` : ''}.\nVous pourrez le lire, le signer en ligne et télécharger votre exemplaire signé :\n\n${link}\n\nSi une modification est nécessaire, vous pouvez la demander directement depuis ce lien.\n\nBien cordialement,\n${settings.president}\nCREANYX`;
    modal(`<h3>Lien de signature prêt</h3>
      <p class="note">Envoyez ce lien secret à votre client. Toute personne disposant du lien peut signer : ne le transmettez qu'à votre interlocuteur.</p>
      <div class="linkbox"><input readonly value="${esc(link)}" id="lnk"><button class="btn small" id="cp">Copier</button></div>
      <div class="row">
        <a class="btn primary" href="mailto:${encodeURIComponent(d.org.email || '')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}">✉ Préparer l'e-mail</a>
        ${navigator.share ? '<button class="btn" id="share">Partager…</button>' : ''}
        <a class="btn" href="${esc(link)}" target="_blank" rel="noopener">Ouvrir</a>
        <span class="spacer"></span><button class="btn" data-close>Fermer</button>
      </div>`, (m) => {
      m.querySelector('#cp').onclick = async () => {
        try { await navigator.clipboard.writeText(link); toast('Lien copié'); } catch { m.querySelector('#lnk').select(); document.execCommand('copy'); toast('Lien copié'); }
      };
      m.querySelector('#share')?.addEventListener('click', () => navigator.share({ title: subject, text: body.replace(link, '').trim(), url: link }).catch(() => {}));
    });
  }

  // --- panneau signature : demandes, liens, demandes de modification
  async function renderSigPanel() {
    const box = app.querySelector('#sigPanel');
    const [reqs, changes] = await Promise.all([store.listRequests(contract.id), store.listChanges(contract.id)]);
    if (!reqs.length && !changes.length) { box.innerHTML = ''; return; }
    const signedReq = reqs.find((r) => r.status === 'signe');
    const pending = reqs.find((r) => r.status === 'en_attente');
    const openChanges = changes.filter((x) => !x.handled);
    box.innerHTML = `<div class="card sig-panel"><div class="card-body" style="padding-top:14px">
      ${signedReq ? `<div class="alert ok">✔ Signé par <b>${esc(signedReq.signer_name)}</b> le ${fmtDT(signedReq.signed_at)} (version ${signedReq.version}).</div>
        <div class="row"><button class="btn primary" id="dlSigned">⬇ PDF signé</button><button class="btn" id="amend">Créer une nouvelle version (avenant)</button></div>` : ''}
      ${!signedReq && pending ? `<div class="alert info">Lien de signature actif (version ${pending.version}), créé le ${fmtDT(pending.created_at)}.
        ${pending.viewed_at ? `<br>👁 Consulté par le client le ${fmtDT(pending.viewed_at)}.` : '<br>Pas encore consulté.'}</div>
        <div class="row"><button class="btn" id="showLink">Afficher le lien</button><button class="btn danger small" id="revoke">Désactiver le lien</button></div>` : ''}
      ${!signedReq && !pending && contract.status === 'a_renvoyer' ? '<div class="alert warn">Le contrat a été modifié : envoyez une nouvelle version pour signature.</div>' : ''}
      ${openChanges.length ? `<h2 class="section">Demandes de modification du client</h2>${openChanges.map((x) => `<div class="change"><b>${esc(x.author || 'Client')}</b> – ${fmtDT(x.created_at)}<br>${esc(x.message)}
        <div class="row" style="margin-top:6px"><button class="btn small" data-handled="${x.id}">Marquer comme traitée</button></div></div>`).join('')}
        <p class="note">Modifiez le contrat ci-dessous puis cliquez sur « Envoyer pour signature » : une nouvelle version sera créée et l'ancien lien désactivé.</p>` : ''}
      <details><summary class="note" style="cursor:pointer;margin-top:8px">Historique (${reqs.length} envoi${reqs.length > 1 ? 's' : ''}${changes.length ? `, ${changes.length} demande${changes.length > 1 ? 's' : ''}` : ''})</summary>
        ${reqs.map((r) => `<div class="req">v${r.version} · ${fmtDT(r.created_at)} · <b>${{ en_attente: 'en attente', signe: 'signé', revoque: 'désactivé' }[r.status] || r.status}</b>${r.signed_at ? ` · signé le ${fmtDT(r.signed_at)}` : ''}</div>`).join('')}
        ${changes.filter((x) => x.handled).map((x) => `<div class="change handled"><b>${esc(x.author || 'Client')}</b> – ${fmtDT(x.created_at)}<br>${esc(x.message)}</div>`).join('')}
      </details>
    </div></div>`;
    box.querySelector('#dlSigned')?.addEventListener('click', () => downloadSignedPDF(signedReq));
    box.querySelector('#showLink')?.addEventListener('click', () => showLinkModal(pending));
    box.querySelector('#revoke')?.addEventListener('click', async () => {
      if (!(await confirmBox('Désactiver ce lien ? Le client ne pourra plus signer cette version.', 'Désactiver'))) return;
      await store.revokeRequest(pending.id);
      contract.status = 'a_renvoyer'; contract = await store.saveContract(contract);
      viewEditor(contract.id);
    });
    box.querySelector('#amend')?.addEventListener('click', async () => {
      if (!(await confirmBox('Créer une nouvelle version modifiable ? La version signée reste conservée et téléchargeable dans l\'historique. La nouvelle version devra être signée à nouveau.', 'Créer'))) return;
      contract.status = 'brouillon'; contract = await store.saveContract(contract);
      viewEditor(contract.id);
    });
    box.querySelectorAll('[data-handled]').forEach((b) => b.addEventListener('click', async () => {
      await store.markChangeHandled(b.dataset.handled); renderSigPanel();
    }));
    // l'historique permet aussi de retélécharger d'anciennes versions signées
  }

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
    const c = await store.saveContract({ ref: await nextRef(contract.is_test), status: 'brouillon', version: 1, is_test: contract.is_test, data });
    toast('Contrat dupliqué (dates à compléter)');
    window.location.hash = `#/c/${c.id}`;
  });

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
  const D = await api('dashboard');
  if (D.archived) toast(`${plural(D.archived, 'contrat')} de plus d'un an archivé(s) automatiquement`);
  const today = startOfToday();
  const real = D.contracts.filter((c) => !c.is_test).map((c) => ({ ...c, cd: computeDates(c.data), montant: Number(c.data.prix?.montant) || 0 }));
  const reqsBy = {}; D.requests.forEach((r) => { (reqsBy[r.contract_id] ||= []).push(r); });
  const realIds = new Set(real.map((c) => c.id));
  const byId = Object.fromEntries(D.contracts.map((c) => [c.id, c]));
  const pendingReq = (c) => (reqsBy[c.id] || []).find((r) => r.status === 'en_attente');
  const year = today.getFullYear();

  // --- indicateurs
  const signedAt = (c) => (reqsBy[c.id] || []).filter((r) => r.status === 'signe').map((r) => r.signed_at).sort().pop();
  const signedYear = real.filter((c) => c.status === 'signe' && signedAt(c) && new Date(signedAt(c)).getFullYear() === year);
  const waiting = real.filter((c) => pendingReq(c) && c.status !== 'signe');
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
    if (f && dTo >= 0 && dTo <= 14 && c.status !== 'signe') alerts.push({ lvl: 'critical', ic: '⛔', t: `Représentation dans ${plural(dTo, 'jour')}, contrat non signé`, d: who(c), href: link(c), k: dTo });
    if (c.status === 'modification_demandee') alerts.push({ lvl: 'warning', ic: '✏️', t: 'Modification demandée par le client', d: who(c), href: link(c), k: 20 });
    if (c.status === 'a_renvoyer') alerts.push({ lvl: 'warning', ic: '↻', t: 'Contrat modifié, à renvoyer pour signature', d: who(c), href: link(c), k: 21 });
    if (pr) {
      const exp = daysBetween(today, new Date(pr.expires_at));
      if (exp <= 7) alerts.push({ lvl: 'warning', ic: '⏳', t: `Lien de signature expirant dans ${plural(Math.max(exp, 0), 'jour')}`, d: who(c), href: link(c), k: 22 });
      if (!pr.viewed_at && daysBetween(new Date(pr.created_at), today) >= 3) alerts.push({ lvl: 'info', ic: '✉️', t: `Envoyé il y a ${plural(daysBetween(new Date(pr.created_at), today), 'jour')}, jamais ouvert : relancer ?`, d: who(c), href: link(c), k: 40 });
      else if (pr.viewed_at && daysBetween(new Date(pr.viewed_at), today) >= 5) alerts.push({ lvl: 'info', ic: '👁', t: `Consulté il y a ${plural(daysBetween(new Date(pr.viewed_at), today), 'jour')}, pas encore signé`, d: who(c), href: link(c), k: 41 });
    }
    if (c.status === 'brouillon' && f && dTo > 14 && dTo <= 45) alerts.push({ lvl: 'info', ic: '📝', t: `Brouillon : représentation dans ${plural(dTo, 'jour')}`, d: who(c), href: link(c), k: 42 });
    if (c.status === 'signe' && c.cd.echeance) {
      const late = daysBetween(c.cd.echeance, today);
      if (late > 0 && late <= 30) alerts.push({ lvl: 'info', ic: '€', t: `Échéance de paiement dépassée de ${plural(late, 'jour')} (${euros(c.montant)}) : vérifiez le règlement`, d: who(c), href: link(c), k: 43 });
    }
  });
  const rank = { critical: 0, warning: 1, info: 2, good: 3 };
  alerts.sort((a, b) => rank[a.lvl] - rank[b.lvl] || (a.k ?? 99) - (b.k ?? 99));
  if (D.archived) alerts.push({ lvl: 'good', ic: '🗄', t: `${plural(D.archived, 'contrat')} archivé(s) automatiquement`, d: 'Contrats dont la représentation date de plus d\'un an', href: '#/archives' });
  const LVL = { critical: 'Urgent', warning: 'À faire', info: 'À suivre', good: 'Info' };

  // --- prochaines dates & échéances
  const nextShows = real.filter((c) => c.cd.first && c.cd.last >= today && daysBetween(today, c.cd.first) <= 90).sort((a, b) => a.cd.first - b.cd.first).slice(0, 8);
  const nextPay = real.filter((c) => c.status === 'signe' && c.cd.echeance && c.cd.echeance >= today && daysBetween(today, c.cd.echeance) <= 60).sort((a, b) => a.cd.echeance - b.cd.echeance);

  // --- activité récente
  const ev = [];
  D.requests.forEach((r) => {
    const c = byId[r.contract_id]; if (!c) return;
    ev.push({ at: r.created_at, ic: '✉️', t: `Envoyé pour signature (v${r.version})`, c });
    if (r.viewed_at) ev.push({ at: r.viewed_at, ic: '👁', t: 'Consulté par le client', c });
    if (r.signed_at) ev.push({ at: r.signed_at, ic: '✔', t: `Signé par ${r.signer_name}`, c });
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
    real.filter((c) => c.status === 'signe' && c.cd.first?.getFullYear() === shownYear).forEach((c) => { const m = months[c.cd.first.getMonth()]; m.total += c.montant; m.n += 1; });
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
  const signed = [...requests].reverse().find((r) => r.status === 'signe');
  if (signed) { await downloadSignedPDF(signed); return; }
  const doc = buildContract(contract.data, settings, { ref: contract.ref, version: contract.version });
  await downloadPDF(contractPDF(doc, { logo: await urlToDataURL(images().logo), signature: await urlToDataURL(images().signature) }), fileName(doc));
}

async function archiveView(year, file) {
  const { contract, requests, changes, archivedAt } = await archiveEntry(year, file);
  const signed = [...requests].reverse().find((r) => r.status === 'signe');
  const snap = signed?.snapshot;
  const doc = snap ? buildContract(snap.data, { ...DEFAULT_SETTINGS, ...snap.settings }, { ref: snap.ref, version: snap.version })
    : buildContract(contract.data, settings, { ref: contract.ref, version: contract.version });
  modal(`<div class="row"><h3 style="margin:0">${esc(contract.ref)}</h3><span class="spacer"></span><button class="btn small" data-close>Fermer</button></div>
    <p class="note">Archivé le ${fmtDT(archivedAt)} · ${plural(requests.length, 'envoi')} · ${plural(changes.length, 'demande')} de modification</p>
    ${requests.map((r) => `<div class="req">v${r.version} · envoyé le ${fmtDT(r.created_at)} · <b>${{ en_attente: 'en attente', signe: 'signé', revoque: 'désactivé' }[r.status]}</b>${r.signed_at ? ` par ${esc(r.signer_name)} le ${fmtDT(r.signed_at)} (IP ${esc(r.signer_ip)})` : ''}</div>`).join('')}
    <div style="zoom:.6;margin-top:10px">${contractHTML(doc, snap ? { logo: snap.settings.logo || defaultImages.logo, signature: snap.settings.signature || defaultImages.signature } : images(),
    signed ? { name: signed.signer_name, qualite: signed.signer_quality, signature: signed.signature_png, signedAt: fmtDT(signed.signed_at) } : null)}</div>`, (m) => { m.style.maxWidth = '900px'; });
}

// ------------------------------------------------------------ catalogue

async function viewCatalogue() {
  const cat = settings.catalogue || [];
  app.innerHTML = `
    <div class="toolbar"><h1 style="margin:0;flex:1">Catalogue de prestations</h1><button class="btn primary" id="add">+ Ajouter</button></div>
    <p class="note">Les prestations enregistrées ici pré-remplissent un contrat en un geste. Pour du sur-mesure, partez d'un contrat vierge et utilisez « Enregistrer dans le catalogue ».</p>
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
  const F = [
    ['forme', 'Forme juridique'], ['raisonSociale', 'Raison sociale'], ['activite', 'Activité', true],
    ['adresse', 'Adresse'], ['cp', 'Code postal'], ['ville', 'Ville'], ['siret', 'SIRET'], ['rcs', 'RCS (ville)'], ['ape', 'Code APE'],
    ['licence2', 'Licence cat. 2 (producteur)'], ['licence3', 'Licence cat. 3 (diffuseur)'],
    ['president', 'Représentant (signataire)'], ['qualite', 'Qualité'], ['email', 'E-mail (affiché sur le contrat)'], ['telephone', 'Téléphone (affiché sur le contrat)'],
    ['mentionTVA', 'Mention TVA', true], ['tribunalCommerce', 'Tribunal de commerce'], ['lieuSignature', 'Lieu de signature par défaut'], ['refPrefix', 'Préfixe des références'],
    ['emailNotification', 'E-mail pour être prévenu des signatures et demandes de modification', true],
  ];
  const img = images();
  const sec = await api('security_get');
  app.innerHTML = `
    <h1>Réglages</h1>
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
    <div class="row"><button class="btn danger" id="logout">Se déconnecter</button></div>`;

  const save = debounce(() => store.saveSettings(settings).then(() => toast('Réglages enregistrés')), 700);
  app.querySelector('#sf').addEventListener('input', (e) => { settings[e.target.dataset.k] = e.target.value; save(); });
  app.querySelectorAll('[data-img]').forEach((inp) => inp.addEventListener('change', async () => {
    const file = inp.files[0]; if (!file) return;
    if (file.size > 1.5e6) { toast('Image trop lourde (max 1,5 Mo)'); return; }
    const r = new FileReader();
    r.onload = async () => { settings[inp.dataset.img] = r.result; await store.saveSettings(settings); toast('Image enregistrée'); viewSettings(); };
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
