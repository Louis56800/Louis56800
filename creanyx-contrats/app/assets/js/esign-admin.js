// Rubrique « Signatures » de l'espace de gestion : faire signer des documents PDF (contrats de travail, feuilles de
// présence, conventions…) à un ou plusieurs signataires, plusieurs documents par envoi. Les contrats de cession gardent
// leur propre circuit (rubrique Contrats).

import { api, store } from './store.js?v=dev';
import { esc, debounce } from './util.js?v=dev';
import { toast, confirmBox, copyText } from './ui.js?v=dev';
import {
  COLORS, FIELD_LABEL, FIELD_ICON, FIELD_SIZE, renderPdf, placeBox, fetchBytes, sha256Bytes, readFileBytes, bytesToBase64, countPages,
  buildSignedPdf, downloadBytes, safeFileName, fmtDateTimeFR,
} from './esign-core.js?v=dev';
import { signingView } from './esign-sign.js?v=dev';

const root = () => document.getElementById('sect') || document.getElementById('app');
const FILE_URL = new URL('../../esign-file.php', import.meta.url);
const fileUrl = (id) => `${FILE_URL}?f=${encodeURIComponent(id)}`;
const STATUS = { brouillon: 'Brouillon', envoye: 'En attente', signe: 'Signé', revoque: 'Annulé', expire: 'Expiré' };
const BADGE = { brouillon: 'brouillon', envoye: 'envoye', signe: 'signe', revoque: 'a_renvoyer', expire: 'a_renvoyer' };
const fmt = (iso) => (iso ? new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const rid = () => Math.random().toString(36).slice(2, 10);
const MAX_MB = 15;

export async function viewSignatures(id) {
  if (id) return viewEnvelope(id);
  const list = await api('esign_list');
  root().innerHTML = `
    <div class="toolbar"><h2 style="margin:0;flex:1">Faire signer des documents</h2>
      <button class="btn" id="newTest" title="Envoi d'essai : mention TEST, supprimable même signé">🧪 Envoi test</button>
      <button class="btn primary" id="new">+ Faire signer des documents</button></div>
    <p class="note" style="margin-top:0">Faites signer vos PDF (contrats de travail, feuilles de présence, conventions…) : un ou plusieurs documents par envoi, placez les zones de signature et de paraphe, chaque signataire confirme son identité par un code reçu par e-mail. Les contrats de cession restent dans la rubrique Contrats.</p>
    <div class="toolbar"><input type="search" id="q" placeholder="Rechercher (titre, signataire, document)…">
      <select id="fs" style="max-width:200px"><option value="">Tous les statuts</option>${Object.entries(STATUS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
    <div id="list"></div>`;
  const render = () => {
    const q = root().querySelector('#q').value.trim().toLowerCase();
    const fs = root().querySelector('#fs').value;
    const rows = list.filter((e) => (!fs || e.status === fs) && (!q || [e.title, ...e.files, ...e.signers.map((s) => s.name)].join(' ').toLowerCase().includes(q)));
    root().querySelector('#list').innerHTML = rows.length ? `<div class="list">${rows.map((e) => {
      const done = e.signers.filter((s) => s.status === 'signe').length;
      return `<a class="item" href="#/outils/signatures/${e.id}">
        <div class="row"><span class="t">${esc(e.title)}</span><span class="spacer"></span>${e.is_test ? '<span class="badge test">🧪 Test</span>' : ''}
          <span class="badge ${BADGE[e.status]}">${STATUS[e.status]}</span></div>
        <div class="s">📄 ${e.files.length ? e.files.map(esc).join(' · ') : 'aucun document'}</div>
        <div class="meta"><span>${e.signers.map((s) => `${s.status === 'signe' ? '✔' : '○'} ${esc(s.name || '?')}`).join('  ')}</span>
          <span class="note">${e.status === 'brouillon' ? `créé le ${fmt(e.created_at)}` : e.status === 'signe' ? `signé le ${fmt(e.completed_at)}` : `${done}/${e.signers.length} · envoyé le ${fmt(e.sent_at)}`}</span></div></a>`;
    }).join('')}</div>` : `<div class="empty">${list.length ? 'Aucun résultat.' : 'Aucun envoi pour l\'instant.<br>Cliquez sur « + Faire signer des documents » et déposez vos PDF.'}</div>`;
  };
  root().querySelector('#q').addEventListener('input', render);
  root().querySelector('#fs').addEventListener('change', render);
  const create = async (test) => { const r = await api('esign_create', { test }); window.location.hash = `#/outils/signatures/${r.id}`; };
  root().querySelector('#new').onclick = () => create(false);
  root().querySelector('#newTest').onclick = () => create(true);
  render();
}

async function viewEnvelope(id) {
  const D = await api('esign_get', { id });
  if (D.envelope.status === 'brouillon') return editDraft(D);
  return followUp(D);
}

// ------------------------------------------------------------ brouillon : documents, signataires, zones

async function editDraft(D) {
  const env = D.envelope;
  const S = {
    title: env.title, message: env.message,
    signers: D.signers.map((s) => ({ key: s.key, name: s.name, email: s.email || '', quality: s.quality || '', owner: s.owner })),
    files: D.files.map((f) => ({ ...f })),
  };
  let tool = null; // type de zone à poser
  let who = S.signers.find((s) => !s.owner)?.key || S.signers[0]?.key || null; // signataire des zones posées
  let selected = null; // { file, z }
  let current = S.files[0]?.id || null; // document affiché
  const pagesOf = {}; // id fichier → pages rendues

  const saveNow = async () => {
    try {
      await api('esign_save', { id: env.id, title: S.title, message: S.message, signers: S.signers, files: S.files.map((f) => ({ id: f.id, title: f.title, fields: f.fields })) });
      const t = root().querySelector('#saved'); if (t) { t.textContent = '✔ Enregistré'; setTimeout(() => { if (t.isConnected) t.textContent = ''; }, 1500); }
    } catch (e) { toast(e.message); }
  };
  const save = debounce(saveNow, 600);
  const colorOf = (key) => COLORS[Math.max(0, S.signers.findIndex((s) => s.key === key)) % COLORS.length];
  const signerName = (key) => { const s = S.signers.find((x) => x.key === key); return s ? (s.owner ? `${s.name || 'Moi'} (vous)` : s.name || 'Signataire sans nom') : '?'; };

  root().innerHTML = `
    <div class="toolbar"><a class="btn small" href="#/outils/signatures">← Envois</a><span class="spacer"></span>
      ${env.is_test ? '<span class="badge test">🧪 Test</span>' : ''}<span class="badge brouillon">Brouillon</span><span id="saved" class="note"></span></div>
    <div class="card es-card"><div class="es-h">1. Titre et documents</div>
      <label class="f">Titre de l'envoi (visible par les signataires)<input id="title" maxlength="160" value="${esc(S.title)}" placeholder="Ex. : Contrat Moving Motion – décembre 2026"></label>
      <div id="files" style="margin-top:10px"></div>
      <label class="btn" style="margin-top:8px">＋ Ajouter des PDF<input type="file" id="add" accept="application/pdf,.pdf" multiple hidden></label>
      <span class="note">PDF uniquement, ${MAX_MB} Mo maximum chacun, 10 documents par envoi. Un document Word : Fichier → Enregistrer sous → PDF.</span>
    </div>
    <div class="card es-card"><div class="es-h">2. Signataires</div><div id="signers"></div>
      <button class="btn small" id="addSigner" style="margin-top:8px">＋ Ajouter un signataire</button>
      <label class="f" style="margin-top:12px">Message joint à l'e-mail (facultatif)<textarea id="msg" rows="3" maxlength="3000" placeholder="Ex. : Bonjour, voici ton contrat et la feuille de présence de la semaine.">${esc(S.message)}</textarea></label>
    </div>
    <div class="card es-card"><div class="es-h">3. Placer les zones</div>
      <div id="tools"></div>
      <div id="docTabs" class="es-tabs"></div>
      <div id="sel" class="es-selbar" hidden></div>
      <div id="pages"></div>
    </div>
    <div class="card es-card"><div class="es-h">4. Envoyer</div><div id="check"></div>
      <label class="check" style="margin-top:8px"><input type="checkbox" id="copy" checked> M'envoyer une copie de l'e-mail (copie cachée)</label>
      <div class="row" style="margin-top:10px"><button class="btn gold" id="send">✉ Envoyer pour signature</button><span class="spacer"></span>
      <button class="btn danger small" id="del">Supprimer le brouillon</button></div></div>`;
  const $ = (s) => root().querySelector(s);
  $('#title').addEventListener('input', (e) => { S.title = e.target.value; save(); });
  $('#msg').addEventListener('input', (e) => { S.message = e.target.value; save(); });

  // ---- documents
  function renderFiles() {
    $('#files').innerHTML = S.files.length ? S.files.map((f, i) => `<div class="es-filerow" data-id="${f.id}">
      <span class="es-num">${i + 1}</span><input value="${esc(f.title)}" data-k="title" aria-label="Titre du document ${i + 1}">
      <span class="note">${f.pages} p.</span>
      <button class="btn small" data-a="up" ${i ? '' : 'disabled'} title="Monter">↑</button>
      <button class="btn small danger" data-a="rm" title="Retirer">✕</button></div>`).join('') : '<div class="note">Aucun document pour l\'instant.</div>';
    $('#files').querySelectorAll('.es-filerow').forEach((row) => {
      const f = S.files.find((x) => x.id === row.dataset.id);
      row.querySelector('input').addEventListener('input', (e) => { f.title = e.target.value; save(); renderTabs(); });
      row.querySelector('[data-a=up]').onclick = () => { const i = S.files.indexOf(f); S.files.splice(i, 1); S.files.splice(i - 1, 0, f); renderFiles(); renderTabs(); save(); };
      row.querySelector('[data-a=rm]').onclick = async () => {
        if (!(await confirmBox(`Retirer « ${esc(f.title)} » de cet envoi ?`, 'Retirer'))) return;
        await saveNow();
        await api('esign_file_delete', { id: env.id, fileId: f.id });
        S.files = S.files.filter((x) => x !== f); delete pagesOf[f.id];
        if (current === f.id) current = S.files[0]?.id || null;
        renderFiles(); renderTabs(); await showDoc(); renderCheck();
      };
    });
  }
  $('#add').addEventListener('change', async (e) => {
    const list = [...e.target.files]; e.target.value = '';
    let first = null;
    for (const file of list) {
      if (file.size > MAX_MB * 1024 * 1024) { toast(`« ${file.name} » dépasse ${MAX_MB} Mo.`); continue; }
      try {
        toast(`Ajout de « ${file.name} »…`);
        const bytes = await readFileBytes(file);
        const pages = await countPages(bytes);
        await saveNow();
        const r = await api('esign_file_add', { id: env.id, filename: file.name, content: bytesToBase64(bytes), pages });
        const fresh = await api('esign_get', { id: env.id });
        const nf = fresh.files.find((x) => x.id === r.id);
        S.files.push({ ...nf, fields: [] });
        first = first || nf.id;
      } catch (err) { toast(`« ${file.name} » : ${err.message}`); }
    }
    if (first) current = first;
    renderFiles(); renderTabs(); await showDoc(); renderCheck();
  });

  // ---- signataires
  function renderSigners() {
    const owner = S.signers.find((s) => s.owner);
    $('#signers').innerHTML = `
      <label class="check"><input type="checkbox" id="meToo" ${owner ? 'checked' : ''}> Je signe aussi (CREANYX)</label>
      ${S.signers.map((s, i) => `<div class="es-signer" data-k="${s.key}"><span class="es-dot" style="background:${colorOf(s.key)}"></span>
        <div class="grid es-grid">
          <label class="f">${s.owner ? 'Vous (CREANYX)' : `Signataire ${i + (owner && S.signers.indexOf(owner) < i ? 0 : 1)}`}<input data-f="name" value="${esc(s.name)}" placeholder="Prénom Nom" autocomplete="off"></label>
          ${s.owner ? '<div class="note es-ownernote">Vous signez depuis cet espace, après l\'envoi : bouton « Signer maintenant ».</div>' : `<label class="f">E-mail<input data-f="email" type="email" value="${esc(s.email)}" placeholder="prenom@exemple.fr" autocomplete="off"></label>`}
          <label class="f">Qualité (facultatif)<input data-f="quality" value="${esc(s.quality)}" placeholder="${s.owner ? 'Président' : 'Salarié(e), Artiste…'}"></label>
        </div>${s.owner ? '' : '<button class="btn small danger" data-a="rm" title="Retirer ce signataire">✕</button>'}</div>`).join('')}`;
    $('#meToo').onchange = async (e) => {
      if (e.target.checked) {
        const st = await store.getSettings();
        S.signers.unshift({ key: 'moi', name: st.president || 'CREANYX', email: st.email || '', quality: st.qualite || 'Président', owner: true });
      } else {
        const has = S.files.some((f) => f.fields.some((z) => z.s === 'moi'));
        if (has && !(await confirmBox('Vos zones de signature seront supprimées. Continuer ?', 'Supprimer mes zones'))) { e.target.checked = true; return; }
        S.signers = S.signers.filter((s) => !s.owner);
        S.files.forEach((f) => { f.fields = f.fields.filter((z) => z.s !== 'moi'); });
        if (who === 'moi') who = S.signers[0]?.key || null;
      }
      refreshAll();
    };
    $('#signers').querySelectorAll('.es-signer').forEach((row) => {
      const s = S.signers.find((x) => x.key === row.dataset.k);
      row.querySelectorAll('input[data-f]').forEach((inp) => inp.addEventListener('input', () => { s[inp.dataset.f] = inp.value.trim(); save(); renderTools(); renderCheck(); }));
      const rm = row.querySelector('[data-a=rm]');
      if (rm) rm.onclick = async () => {
        const n = S.files.reduce((a, f) => a + f.fields.filter((z) => z.s === s.key).length, 0);
        if (n && !(await confirmBox(`Retirer ${esc(s.name || 'ce signataire')} et ses ${n} zone(s) ?`, 'Retirer'))) return;
        S.signers = S.signers.filter((x) => x !== s);
        S.files.forEach((f) => { f.fields = f.fields.filter((z) => z.s !== s.key); });
        if (who === s.key) who = S.signers[0]?.key || null;
        refreshAll();
      };
    });
  }
  $('#addSigner').onclick = () => {
    const s = { key: rid(), name: '', email: '', quality: '', owner: false };
    S.signers.push(s); who = s.key; refreshAll();
    root().querySelector(`.es-signer[data-k="${s.key}"] input`)?.focus();
  };

  // ---- outils de placement
  function renderTools() {
    $('#tools').innerHTML = S.signers.length ? `
      <div class="es-tools-row"><span class="note">Zones de :</span>${S.signers.map((s) => `<button class="es-chip ${who === s.key ? 'on' : ''}" data-who="${s.key}" style="--c:${colorOf(s.key)}">${esc(signerName(s.key))}</button>`).join('')}</div>
      <div class="es-tools-row">${Object.keys(FIELD_LABEL).map((t) => `<button class="btn small es-tool ${tool === t ? 'on' : ''}" data-tool="${t}">${FIELD_ICON[t]} ${FIELD_LABEL[t]}</button>`).join('')}
        <button class="btn small" id="autoParaphe" title="Ajoute un paraphe en bas à droite de chaque page de tous les documents (sauf les pages où ce signataire signe)">✎ Parapher toutes les pages</button></div>
      <p class="note" style="margin:4px 0 0">${tool ? `Cliquez sur la page pour poser « ${FIELD_LABEL[tool]} » pour ${esc(signerName(who))}. <a href="#" id="stopTool">Terminer</a>` : 'Choisissez le signataire puis un type de zone, et cliquez sur la page. Déplacez une zone en la faisant glisser ; agrandissez-la par son coin.'}</p>`
      : '<div class="note">Ajoutez d\'abord un signataire.</div>';
    $('#tools').querySelectorAll('[data-who]').forEach((b) => { b.onclick = () => { who = b.dataset.who; renderTools(); }; });
    $('#tools').querySelectorAll('[data-tool]').forEach((b) => { b.onclick = () => { tool = tool === b.dataset.tool ? null : b.dataset.tool; renderTools(); }; });
    const stop = $('#stopTool'); if (stop) stop.onclick = (e) => { e.preventDefault(); tool = null; renderTools(); };
    const auto = $('#autoParaphe'); if (auto) auto.onclick = autoParaphe;
    root().querySelectorAll('.es-page').forEach((p) => p.classList.toggle('placing', !!tool));
  }

  function renderTabs() {
    $('#docTabs').innerHTML = S.files.length > 1 ? S.files.map((f, i) => `<button class="es-tab ${f.id === current ? 'on' : ''}" data-f="${f.id}">${i + 1}. ${esc(f.title)}</button>`).join('') : '';
    $('#docTabs').querySelectorAll('[data-f]').forEach((b) => { b.onclick = async () => { current = b.dataset.f; selected = null; renderTabs(); await showDoc(); }; });
  }

  async function ensureRendered(f) {
    if (pagesOf[f.id]) return pagesOf[f.id];
    const box = document.createElement('div'); box.className = 'es-doc'; box.dataset.file = f.id; box.hidden = true;
    $('#pages').appendChild(box);
    const bytes = await fetchBytes(fileUrl(f.id));
    pagesOf[f.id] = await renderPdf(box, bytes, { label: f.title });
    pagesOf[f.id].forEach((p) => attachPage(f, p));
    return pagesOf[f.id];
  }

  async function showDoc() {
    $('#pages').querySelectorAll('.es-doc').forEach((b) => { b.hidden = true; });
    const f = S.files.find((x) => x.id === current);
    if (!f) { $('#pages').querySelector('.es-empty')?.remove(); $('#pages').insertAdjacentHTML('beforeend', '<div class="empty es-empty">Ajoutez un PDF pour placer les zones.</div>'); return; }
    $('#pages').querySelector('.es-empty')?.remove();
    try { await ensureRendered(f); } catch (e) { toast(e.message); return; }
    $('#pages').querySelector(`.es-doc[data-file="${f.id}"]`).hidden = false;
    drawFields(f);
    renderTools();
  }

  function pageOf(f, n) { return (pagesOf[f.id] || [])[n - 1]; }

  function drawFields(f) {
    (pagesOf[f.id] || []).forEach((p) => p.el.querySelectorAll('.es-field').forEach((el) => el.remove()));
    for (const z of f.fields) {
      const p = pageOf(f, z.page); if (!p) continue;
      const el = document.createElement('div');
      el.className = `es-field ${z.type} edit${selected?.z === z ? ' sel' : ''}`;
      el.dataset.id = z.id;
      el.style.setProperty('--c', colorOf(z.s));
      el.innerHTML = `<span class="es-lbl">${FIELD_ICON[z.type]} ${FIELD_LABEL[z.type]}${(z.type === 'texte' || z.type === 'case') && !z.required ? ' (facult.)' : ''} · ${esc(signerName(z.s).split(' ')[0])}</span><span class="es-grip" aria-hidden="true"></span>`;
      el.title = `${FIELD_LABEL[z.type]} – ${signerName(z.s)}`;
      placeBox(el, z);
      el.addEventListener('pointerdown', (e) => startDrag(e, f, z, p, el));
      p.el.appendChild(el);
    }
    renderSel();
  }

  function attachPage(f, p) {
    p.el.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.es-field')) return;
      if (!tool || !who) { if (selected) { selected = null; drawFields(f); } return; }
      const r = p.el.getBoundingClientRect();
      const [pw, ph] = FIELD_SIZE[tool];
      const w = Math.min(0.9, pw / p.w), h = Math.min(0.9, ph / p.h);
      const x = Math.max(0, Math.min(1 - w, (e.clientX - r.left) / r.width - w / 2));
      const y = Math.max(0, Math.min(1 - h, (e.clientY - r.top) / r.height - h / 2));
      const z = { id: rid(), type: tool, s: who, page: p.page, x, y, w, h, required: tool !== 'case' };
      f.fields.push(z); selected = { file: f, z };
      drawFields(f); save(); renderCheck();
    });
  }

  function startDrag(e, f, z, p, el) {
    e.preventDefault(); e.stopPropagation();
    selected = { file: f, z };
    root().querySelectorAll('.es-field.sel').forEach((x) => x.classList.remove('sel')); el.classList.add('sel'); renderSel();
    const resize = e.target.classList.contains('es-grip');
    const r = p.el.getBoundingClientRect();
    const start = { x: e.clientX, y: e.clientY, z: { ...z } };
    el.setPointerCapture(e.pointerId);
    const move = (ev) => {
      const dx = (ev.clientX - start.x) / r.width, dy = (ev.clientY - start.y) / r.height;
      if (resize) {
        z.w = Math.max(8 / p.w, Math.min(1 - z.x, start.z.w + dx));
        z.h = Math.max(8 / p.h, Math.min(1 - z.y, start.z.h + dy));
      } else {
        z.x = Math.max(0, Math.min(1 - z.w, start.z.x + dx));
        z.y = Math.max(0, Math.min(1 - z.h, start.z.y + dy));
      }
      placeBox(el, z);
    };
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); save(); };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  }

  function renderSel() {
    const bar = $('#sel');
    if (!selected) { bar.hidden = true; return; }
    const { file: f, z } = selected;
    bar.hidden = false;
    bar.innerHTML = `<span><b>${FIELD_LABEL[z.type]}</b> · ${esc(signerName(z.s))} · page ${z.page}</span><span class="spacer"></span>
      ${z.type === 'texte' || z.type === 'case' ? `<label class="check" style="min-height:0"><input type="checkbox" id="req" ${z.required ? 'checked' : ''}> Obligatoire</label>` : ''}
      <select id="selWho" aria-label="Signataire de la zone">${S.signers.map((s) => `<option value="${s.key}" ${s.key === z.s ? 'selected' : ''}>${esc(signerName(s.key))}</option>`).join('')}</select>
      <button class="btn small" id="dup">Dupliquer</button><button class="btn small danger" id="rmz">Supprimer</button>`;
    const req = bar.querySelector('#req'); if (req) req.onchange = () => { z.required = req.checked; drawFields(f); save(); };
    bar.querySelector('#selWho').onchange = (e) => { z.s = e.target.value; drawFields(f); save(); renderCheck(); };
    bar.querySelector('#dup').onclick = () => {
      const c = { ...z, id: rid(), y: Math.min(1 - z.h, z.y + z.h + 0.01) };
      f.fields.push(c); selected = { file: f, z: c }; drawFields(f); save(); renderCheck();
    };
    bar.querySelector('#rmz').onclick = removeSelected;
  }
  function removeSelected() {
    if (!selected) return;
    const { file: f, z } = selected;
    f.fields = f.fields.filter((x) => x !== z); selected = null; drawFields(f); save(); renderCheck();
  }
  const onKey = (e) => {
    if (!root().querySelector('#pages')) { document.removeEventListener('keydown', onKey); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && selected && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) { e.preventDefault(); removeSelected(); }
    if (e.key === 'Escape') { tool = null; selected = null; renderTools(); const f = S.files.find((x) => x.id === current); if (f) drawFields(f); }
  };
  document.addEventListener('keydown', onKey);

  async function autoParaphe() {
    if (!who) return;
    if (!S.files.length) { toast('Ajoutez d\'abord un document.'); return; }
    const slot = Math.max(0, S.signers.findIndex((s) => s.key === who));
    let added = 0;
    for (const f of S.files) {
      let pages;
      try { pages = await ensureRendered(f); } catch (e) { toast(e.message); continue; }
      for (const p of pages) {
        if (f.fields.some((z) => z.page === p.page && z.s === who && (z.type === 'paraphe' || z.type === 'signature'))) continue;
        const [pw, ph] = FIELD_SIZE.paraphe;
        const w = pw / p.w, h = ph / p.h;
        const x = Math.max(0, 1 - (24 + pw) / p.w - slot * ((pw + 8) / p.w));
        f.fields.push({ id: rid(), type: 'paraphe', s: who, page: p.page, x, y: Math.max(0, 1 - (30 + ph) / p.h), w, h, required: true });
        added += 1;
      }
    }
    const f = S.files.find((x) => x.id === current); if (f) drawFields(f);
    save(); renderCheck();
    toast(added ? `${added} paraphe(s) ajouté(s) pour ${signerName(who)}` : 'Toutes les pages ont déjà un paraphe (ou une signature) pour ce signataire.');
  }

  // ---- vérification avant envoi
  function problems() {
    const out = [];
    if (!S.files.length) out.push('Ajoutez au moins un document PDF.');
    if (!S.signers.some((s) => !s.owner)) out.push('Ajoutez au moins un signataire.');
    for (const s of S.signers) {
      const label = s.owner ? 'Vous' : (s.name || 'Un signataire');
      if ((s.name || '').trim().length < 2) out.push(`${s.owner ? 'Indiquez votre nom' : 'Indiquez le nom de chaque signataire'}.`);
      if (!s.owner && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.email || '')) out.push(`${label} : e-mail manquant ou invalide (le lien et le code y sont envoyés).`);
      if (!S.files.some((f) => f.fields.some((z) => z.s === s.key && z.type === 'signature'))) out.push(`${label} : placez au moins une zone « Signature ».`);
    }
    return [...new Set(out)];
  }
  function renderCheck() {
    const p = problems();
    const counts = S.signers.map((s) => {
      const n = {}; S.files.forEach((f) => f.fields.filter((z) => z.s === s.key).forEach((z) => { n[z.type] = (n[z.type] || 0) + 1; }));
      const parts = Object.entries(n).map(([t, c]) => `${c} ${FIELD_LABEL[t].toLowerCase()}${c > 1 && t !== 'case' ? 's' : ''}`);
      return `<li><span class="es-dot" style="background:${colorOf(s.key)}"></span> ${esc(signerName(s.key))} : ${parts.join(', ') || 'aucune zone'}</li>`;
    });
    $('#check').innerHTML = `<ul class="es-summary">${counts.join('')}</ul>${p.length ? `<div class="alert warn">${p.map(esc).join('<br>')}</div>` : '<div class="alert ok">Prêt à envoyer. Chaque signataire reçoit son lien par e-mail ; un code à 6 chiffres lui sera demandé pour signer. Liens valables 60 jours, relances automatiques comme pour les contrats.</div>'}`;
    $('#send').disabled = p.length > 0;
  }

  function refreshAll() {
    renderSigners(); renderTools();
    const f = S.files.find((x) => x.id === current); if (f) drawFields(f);
    renderCheck(); save();
  }

  $('#send').onclick = async () => {
    const ext = S.signers.filter((s) => !s.owner);
    if (!(await confirmBox(`Envoyer ${S.files.length > 1 ? `les ${S.files.length} documents` : 'le document'} à ${ext.map((s) => esc(s.name)).join(', ')} ? Les documents et les zones ne pourront plus être modifiés.`, 'Envoyer'))) return;
    await saveNow();
    try {
      const r = await api('esign_send', { id: env.id, copy: $('#copy').checked });
      const failed = r.emails.filter((m) => !m.ok);
      toast(failed.length ? `Envoyé, mais l'e-mail n'est pas parti pour : ${failed.map((m) => m.name).join(', ')} (copiez le lien)` : 'Envoyé pour signature');
      viewEnvelope(env.id);
    } catch (e) { toast(e.message); }
  };
  $('#del').onclick = async () => {
    if (!(await confirmBox('Supprimer ce brouillon et ses documents ?', 'Supprimer'))) return;
    await api('esign_delete', { id: env.id }); window.location.hash = '#/outils/signatures';
  };

  renderFiles(); renderSigners(); renderTabs(); renderTools(); renderCheck();
  await showDoc();
}

// ------------------------------------------------------------ envoi en cours ou terminé

async function followUp(D) {
  const env = D.envelope;
  const owner = D.signers.find((s) => s.owner);
  const ctx = { envelope: { id: env.id, title: env.title, completed_at: env.completed_at }, files: D.files, signers: D.signers, company: 'CREANYX' };
  try { const st = await store.getSettings(); ctx.company = `${st.forme || 'SASU'} ${st.raisonSociale || 'CREANYX'}`; } catch { /* valeur par défaut */ }
  const done = D.signers.filter((s) => s.status === 'signe').length;
  root().innerHTML = `
    <div class="toolbar"><a class="btn small" href="#/outils/signatures">← Envois</a><h1 style="margin:0;flex:1;font-size:20px">${esc(env.title)}</h1>
      ${env.is_test ? '<span class="badge test">🧪 Test</span>' : ''}<span class="badge ${BADGE[env.status]}">${STATUS[env.status]}</span></div>
    ${env.status === 'envoye' && owner && owner.status !== 'signe' ? `<div class="alert info row"><span style="flex:1">À vous de signer (${done}/${D.signers.length} signature${done > 1 ? 's' : ''} recueillie${done > 1 ? 's' : ''}).</span><button class="btn gold" id="ownerSign">✍︎ Signer maintenant</button></div>` : ''}
    <div class="card es-card"><div class="es-h">Documents</div>
      ${D.files.map((f, i) => `<div class="es-filerow"><span class="es-num">${i + 1}</span><span style="flex:1">${esc(f.title)} <span class="note">· ${f.pages} p.</span></span>
        ${env.status === 'signe' ? `<button class="btn small primary" data-dl="${f.id}">⬇ PDF signé</button>` : ''}<a class="btn small" href="${fileUrl(f.id)}" target="_blank" rel="noopener">Original</a></div>`).join('')}
      ${env.status === 'signe' && D.files.length > 1 ? '<button class="btn primary" id="dlAll" style="margin-top:8px">⬇ Télécharger tous les PDF signés</button>' : ''}
    </div>
    <div class="card es-card"><div class="es-h">Signataires</div>
      ${D.signers.map((s, i) => `<div class="es-signer-follow"><span class="es-dot" style="background:${COLORS[i % COLORS.length]}"></span>
        <div style="flex:1"><b>${esc(s.name)}</b>${s.owner ? ' <span class="note">(vous)</span>' : ''}${s.quality ? ` <span class="note">· ${esc(s.quality)}</span>` : ''}
          <div class="note">${s.owner ? '' : `${esc(s.email || '')} · `}${s.status === 'signe' ? `✔ signé le ${fmtDateTimeFR(s.signed_at)}` : s.viewed_at ? `ouvert le ${fmtDateTimeFR(s.viewed_at)}, pas encore signé` : s.owner ? 'pas encore signé' : s.emailed_at ? `lien envoyé le ${fmtDateTimeFR(s.emailed_at)}, pas encore ouvert` : 'e-mail non parti : copiez le lien'}${s.reminders ? ` · ${s.reminders} relance(s)` : ''}</div></div>
        ${!s.owner && s.url && env.status === 'envoye' && s.status !== 'signe' ? `<button class="btn small" data-copy="${esc(s.url)}">Copier le lien</button><button class="btn small" data-remind="${s.id}">Relancer</button>` : ''}</div>`).join('')}
    </div>
    <div id="ownerArea"></div>
    <div class="card es-card"><div class="es-h">Actions</div><div class="row" style="flex-wrap:wrap;gap:8px">
      <button class="btn" id="dup">Dupliquer (nouveau brouillon)</button>
      ${env.status === 'envoye' ? '<button class="btn danger" id="revoke">Annuler l\'envoi</button>' : ''}
      ${env.status !== 'envoye' && (env.status !== 'signe' || env.is_test) ? '<button class="btn danger" id="del">Supprimer</button>' : ''}</div>
      <p class="note">Envoyé le ${fmtDateTimeFR(env.sent_at)}${env.status === 'envoye' ? ` · liens valables jusqu'au ${fmtDateTimeFR(env.expires_at)}` : ''}. ${env.status === 'signe' ? 'Un envoi signé ne peut plus être modifié ni supprimé : les PDF signés sont reconstruits à l\'identique à chaque téléchargement, avec le certificat.' : ''}</p>
      ${D.emails.length ? `<details><summary class="note">Historique des e-mails (${D.emails.length})</summary><ul class="note">${D.emails.map((m) => `<li>${fmtDateTimeFR(m.at)} – ${esc(m.kind)} – ${esc(m.to_addr || '')} ${m.ok ? '✔' : `✖ ${esc(m.error || '')}`}</li>`).join('')}</ul></details>` : ''}
    </div>`;
  const $ = (s) => root().querySelector(s);
  root().querySelectorAll('[data-copy]').forEach((b) => { b.onclick = () => copyText(b.dataset.copy); });
  root().querySelectorAll('[data-remind]').forEach((b) => { b.onclick = async () => { try { await api('esign_remind', { signerId: b.dataset.remind }); toast('Relance envoyée'); viewEnvelope(env.id); } catch (e) { toast(e.message); } }; });
  const dl = async (f) => { const out = await buildSignedPdf(await fetchBytes(fileUrl(f.id)), f, ctx); downloadBytes(out, `${safeFileName(f.title)}_SIGNE.pdf`); };
  root().querySelectorAll('[data-dl]').forEach((b) => { b.onclick = async () => { b.disabled = true; try { await dl(D.files.find((f) => f.id === b.dataset.dl)); } catch (e) { toast(e.message); } b.disabled = false; }; });
  if ($('#dlAll')) $('#dlAll').onclick = async () => { for (const f of D.files) { try { await dl(f); } catch (e) { toast(e.message); } await new Promise((r) => setTimeout(r, 400)); } };
  $('#dup').onclick = async () => { const r = await api('esign_duplicate', { id: env.id }); toast('Copie créée (brouillon)'); window.location.hash = `#/outils/signatures/${r.id}`; };
  if ($('#revoke')) $('#revoke').onclick = async () => { if (await confirmBox('Annuler cet envoi ? Les liens des signataires ne fonctionneront plus. Les signatures déjà recueillies restent dans l\'historique.', 'Annuler l\'envoi')) { await api('esign_revoke', { id: env.id }); viewEnvelope(env.id); } };
  if ($('#del')) $('#del').onclick = async () => { if (await confirmBox('Supprimer définitivement cet envoi et ses documents ?', 'Supprimer')) { await api('esign_delete', { id: env.id }); window.location.hash = '#/outils/signatures'; } };

  if ($('#ownerSign')) $('#ownerSign').onclick = async () => {
    const area = $('#ownerArea');
    area.innerHTML = '<div class="card es-card"><div class="es-h">Votre signature</div><div id="ownerDocs"><p class="note">Chargement des documents…</p></div></div>';
    area.scrollIntoView({ behavior: 'smooth' });
    try {
      const files = await Promise.all(D.files.map(async (f) => {
        const bytes = await fetchBytes(fileUrl(f.id));
        if ((await sha256Bytes(bytes)) !== f.sha256) throw new Error(`« ${f.title} » ne correspond plus à l'original envoyé.`);
        return { ...f, bytes };
      }));
      await signingView(area.querySelector('#ownerDocs'), {
        files, signers: D.signers, me: owner.key,
        onSubmit: async (payload) => {
          const r = await api('esign_owner_sign', { id: env.id, ...payload });
          toast(r.complete ? 'Signé par tous : les signataires reçoivent leurs exemplaires' : 'Votre signature est enregistrée');
          window.scrollTo(0, 0); viewEnvelope(env.id);
        },
      });
    } catch (e) { area.innerHTML = `<div class="alert err">${esc(e.message)}</div>`; }
  };
}
