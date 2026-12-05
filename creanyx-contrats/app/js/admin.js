// Application d'administration (Louis / CREANYX) : contrats, catalogue, réglages.

import { store, isRemote } from './store.js';
import {
  DEFAULT_SETTINGS, ORG_TYPES, newContractData, buildContract, computeDates, validate, orgAdresse,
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
let defaultImages = { logo: 'img/logo.png', signature: 'img/signature.png' };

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

async function nextRef() {
  const year = new Date().getFullYear();
  const prefix = `${settings.refPrefix || 'CRX'}-${year}-`;
  const nums = (await store.listContracts()).map((c) => c.ref || '').filter((r) => r.startsWith(prefix))
    .map((r) => parseInt(r.slice(prefix.length), 10)).filter((n) => !Number.isNaN(n));
  return `${prefix}${String((nums.length ? Math.max(...nums) : 0) + 1).padStart(3, '0')}`;
}

function signLink(token) {
  const base = new URL('sign.html', window.location.href);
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
    if (!view) { setNav('contrats'); await viewList(); } else if (view === 'c') { setNav('contrats'); await viewEditor(id); } else if (view === 'catalogue') { setNav('catalogue'); await viewCatalogue(); } else if (view === 'parametres') { setNav('parametres'); await viewSettings(); } else { window.location.hash = '#/'; }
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
      <button class="btn primary" id="new">+ Nouveau contrat</button>
    </div>
    <div class="toolbar">
      <input type="search" id="q" placeholder="Rechercher (client, prestation, référence)…">
      <select id="fs" style="max-width:220px"><option value="">Tous les statuts</option>
        ${Object.entries(STATUS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
    </div>
    <div id="list"></div>`;
  const render = () => {
    const q = app.querySelector('#q').value.trim().toLowerCase();
    const fs = app.querySelector('#fs').value;
    const rows = contracts.filter((c) => (!fs || c.status === fs) && (!q || [c.ref, c.data.org?.nom, c.data.presta?.titre, c.data.repr?.lieuNom]
      .join(' ').toLowerCase().includes(q)));
    app.querySelector('#list').innerHTML = rows.length ? `<div class="list">${rows.map((c) => {
      const d = firstDate(c);
      return `<a class="item" href="#/c/${c.id}">
        <div class="row"><span class="t">${esc(c.data.org?.nom || 'Sans organisateur')}</span><span class="spacer"></span>
        <span class="badge ${c.status}">${STATUS[c.status] || c.status}</span></div>
        <div class="s">${esc(c.data.presta?.titre || '—')}</div>
        <div class="meta"><span>${d ? dateCourte(d) : 'Date à définir'} · ${euros(c.data.prix?.montant)}</span><span class="note">${esc(c.ref || '')}</span></div>
      </a>`;
    }).join('')}</div>` : `<div class="empty">${contracts.length ? 'Aucun résultat.' : 'Aucun contrat pour l\'instant.<br>Créez votre premier contrat avec « + Nouveau contrat ».'}</div>`;
  };
  app.querySelector('#q').addEventListener('input', render);
  app.querySelector('#fs').addEventListener('change', render);
  app.querySelector('#new').addEventListener('click', async () => {
    const c = await store.saveContract({ ref: await nextRef(), status: 'brouillon', version: 1, data: newContractData(settings) });
    window.location.hash = `#/c/${c.id}`;
  });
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
  const locked = contract.status === 'signe';

  app.innerHTML = `
    <div class="editor-head">
      <a class="btn small" href="#/">‹ Contrats</a>
      <h1>${esc(contract.ref || 'Contrat')}</h1>
      <span class="badge ${contract.status}" id="statusBadge">${STATUS[contract.status]}</span>
      <span class="spacer"></span>
      <span class="savestate" id="saveState"></span>
    </div>
    <div class="editor">
      <div>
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
        ${locked ? '' : '<div class="row" style="margin-top:8px"><button class="btn danger small" id="del">Supprimer ce contrat</button><button class="btn small" id="dup">Dupliquer</button></div>'}
        ${locked ? '<div class="row" style="margin-top:8px"><button class="btn small" id="dup">Dupliquer</button></div>' : ''}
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
    if (reqs.some((r) => r.status === 'signe')) { toast('Un contrat signé ne peut pas être supprimé'); return; }
    if (!(await confirmBox('Supprimer définitivement ce contrat ?', 'Supprimer'))) return;
    await store.deleteContract(contract.id);
    window.location.hash = '#/';
  });
  app.querySelector('#dup')?.addEventListener('click', async () => {
    const data = deepClone(d);
    data.redactionDate = new Date().toISOString().slice(0, 10);
    data.repr.dates = [''];
    const c = await store.saveContract({ ref: await nextRef(), status: 'brouillon', version: 1, data });
    toast('Contrat dupliqué (dates à compléter)');
    window.location.hash = `#/c/${c.id}`;
  });

  fillForm();
  updateConditional();
  renderPreview();
  await renderSigPanel();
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
  ];
  const img = images();
  app.innerHTML = `
    <h1>Réglages</h1>
    ${isRemote ? '' : `<div class="alert warn"><b>Mode local (démonstration).</b> Les données sont enregistrées uniquement dans ce navigateur et les liens de signature ne fonctionnent que sur cet appareil.
      Pour utiliser l'outil avec vos clients, configurez Supabase (voir le guide <i>DEPLOIEMENT.md</i>).</div>`}
    <details class="card" open><summary>Identité de CREANYX</summary><div class="card-body"><div class="grid" id="sf">
      ${F.map(([k, l, full]) => `<label class="f ${full ? 'full' : ''}">${esc(l)}<input data-k="${k}" value="${esc(settings[k] ?? '')}"></label>`).join('')}
    </div></div></details>
    <details class="card" open><summary>Logo et signature apposés sur les contrats</summary><div class="card-body">
      <div class="grid">
        <div><div class="note">Logo</div><img src="${esc(img.logo)}" style="max-width:160px;display:block;margin:8px 0">
          <input type="file" accept="image/png,image/jpeg" data-img="logo"><button class="btn small" data-reset="logo">Rétablir l'original</button></div>
        <div><div class="note">Signature</div><img src="${esc(img.signature)}" style="max-width:200px;display:block;margin:8px 0">
          <input type="file" accept="image/png,image/jpeg" data-img="signature"><button class="btn small" data-reset="signature">Rétablir l'original</button></div>
      </div>
      <p class="note">Préférez une image PNG à fond transparent.</p>
    </div></div>
    <details class="card"><summary>Sauvegarde</summary><div class="card-body">
      <div class="row"><button class="btn" id="export">⬇ Exporter toutes les données (JSON)</button>
      ${isRemote ? '' : '<label class="btn">⬆ Importer<input type="file" accept="application/json" id="import" hidden></label>'}</div>
    </div></details>
    ${isRemote ? '<div class="row"><button class="btn danger" id="logout">Se déconnecter</button></div>' : ''}`;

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
  app.querySelector('#import')?.addEventListener('change', async (e) => {
    const file = e.target.files[0]; if (!file) return;
    if (!(await confirmBox('Remplacer toutes les données de ce navigateur par celles du fichier ?', 'Importer'))) return;
    await store.importAll(JSON.parse(await file.text()));
    settings = await store.getSettings(); toast('Données importées'); window.location.hash = '#/';
  });
  app.querySelector('#logout')?.addEventListener('click', async () => { await store.signOut(); window.location.reload(); });
}

// ------------------------------------------------------------ connexion & démarrage

async function login() {
  document.getElementById('topbar').hidden = true;
  app.innerHTML = `<div class="login"><img src="img/logo.png" alt="CREANYX"><form id="lf">
    <label class="f">E-mail<input type="email" id="em" autocomplete="username" required></label>
    <label class="f">Mot de passe<input type="password" id="pw" autocomplete="current-password" required></label>
    <div id="lerr"></div><button class="btn primary">Se connecter</button></form></div>`;
  return new Promise((resolve) => {
    app.querySelector('#lf').addEventListener('submit', async (e) => {
      e.preventDefault();
      try { await store.signIn(app.querySelector('#em').value, app.querySelector('#pw').value); resolve(); } catch (err) {
        app.querySelector('#lerr').innerHTML = `<div class="alert err">${esc(err.message === 'Invalid login credentials' ? 'Identifiants incorrects.' : err.message)}</div>`;
      }
    });
  });
}

async function start() {
  if (isRemote && !(await store.session())) await login();
  document.getElementById('topbar').hidden = false;
  document.getElementById('modePill').hidden = isRemote;
  settings = await store.getSettings();
  window.addEventListener('hashchange', route);
  route();
  if ('serviceWorker' in navigator && window.location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
}

start();

// pour les tests
window.__crx = { orgAdresse };
