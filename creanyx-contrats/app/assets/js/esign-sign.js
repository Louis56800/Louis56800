// Écran de signature des documents PDF (commun à la page des signataires et à CREANYX dans l'espace de gestion).
// Tous les documents de l'envoi sont affichés l'un après l'autre ; une seule signature et un seul paraphe,
// dessinés une fois, sont appliqués à toutes les zones du signataire.

import { esc } from './util.js?v=dev';
import { COLORS, FIELD_LABEL, renderPdf, placeBox, drawDialog, fmtDateFR } from './esign-core.js?v=dev';

/**
 * opts : { files: [{ ...fichier, bytes }], signers, me (clé du signataire), readOnly, onSubmit(payload) → Promise }
 * payload : { signature, initials, values, hashes }
 */
export async function signingView(root, opts) {
  const { files, signers, me, readOnly } = opts;
  const meS = signers.find((s) => s.key === me);
  const colorOf = (key) => COLORS[Math.max(0, signers.findIndex((s) => s.key === key)) % COLORS.length];
  const nameOf = (key) => signers.find((s) => s.key === key)?.name || 'signataire';
  const st = { signature: null, initials: null, values: {} };
  const today = fmtDateFR(new Date().toISOString());
  const mine = [];

  root.innerHTML = `${files.map((f, i) => `<section class="es-doc-block">
      <h2 class="es-doc-title"><span class="es-num">${i + 1}/${files.length}</span> ${esc(f.title)} <span class="note">· ${f.pages} page${f.pages > 1 ? 's' : ''}</span></h2>
      <div class="es-doc" data-file="${f.id}"><p class="note">Chargement du document…</p></div></section>`).join('')}
    ${readOnly ? '' : `<div class="es-bar"><span id="esLeft" class="es-left"></span><span class="spacer"></span>
      <button class="btn" id="esNext">Zone suivante ↓</button><button class="btn gold" id="esSign" disabled>✍︎ Signer ${files.length > 1 ? `les ${files.length} documents` : 'le document'}</button></div>`}`;

  for (const f of files) {
    const box = root.querySelector(`.es-doc[data-file="${f.id}"]`);
    const pages = await renderPdf(box, f.bytes, { label: f.title });
    for (const z of f.fields) {
      const p = pages[z.page - 1]; if (!p) continue;
      const el = document.createElement('div');
      const isMine = !readOnly && z.s === me;
      el.className = `es-field ${z.type} ${isMine ? 'mine' : 'other'}`;
      el.style.setProperty('--c', colorOf(z.s));
      placeBox(el, z);
      if (isMine) {
        el.tabIndex = 0; el.setAttribute('role', 'button');
        mine.push({ z, el });
      } else {
        el.title = `${FIELD_LABEL[z.type]} – ${nameOf(z.s)}`;
        el.innerHTML = `<span class="es-lbl">${esc(nameOf(z.s))}</span>`;
      }
      p.el.appendChild(el);
    }
  }
  if (readOnly) return;

  const required = ({ z }) => (z.type === 'signature' || z.type === 'paraphe' || ((z.type === 'texte' || z.type === 'case') && z.required));
  const filled = ({ z }) => (z.type === 'signature' ? !!st.signature : z.type === 'paraphe' ? !!st.initials
    : z.type === 'texte' ? String(st.values[z.id] || '').trim() !== '' : z.type === 'case' ? !!st.values[z.id] : true);

  function paint() {
    for (const item of mine) {
      const { z, el } = item;
      const done = filled(item);
      el.classList.toggle('done', done);
      el.classList.toggle('todo', required(item) && !done);
      if (z.type === 'signature' || z.type === 'paraphe') {
        const src = z.type === 'signature' ? st.signature : st.initials;
        el.innerHTML = src ? `<img src="${src}" alt="${FIELD_LABEL[z.type]}">` : `<span class="es-lbl">${z.type === 'signature' ? '✍︎ Signer ici' : '✎ Parapher'}</span>`;
        el.setAttribute('aria-label', src ? `${FIELD_LABEL[z.type]} (cliquer pour refaire)` : FIELD_LABEL[z.type]);
      } else if (z.type === 'date') {
        el.innerHTML = `<span class="es-val">${esc(today)}</span>`; el.title = 'Date de signature (remplie automatiquement)';
      } else if (z.type === 'nom') {
        el.innerHTML = `<span class="es-val">${esc(meS?.name || '')}</span>`; el.title = 'Votre nom (rempli automatiquement)';
      } else if (z.type === 'case') {
        el.innerHTML = st.values[z.id] ? '<span class="es-val">✕</span>' : '';
        el.setAttribute('aria-label', `Case à cocher${z.required ? ' (obligatoire)' : ''}`);
        el.setAttribute('aria-pressed', st.values[z.id] ? 'true' : 'false');
      }
    }
    const left = mine.filter((m) => required(m) && !filled(m)).length;
    root.querySelector('#esLeft').textContent = left ? `${left} zone${left > 1 ? 's' : ''} à remplir` : '✔ Tout est rempli';
    root.querySelector('#esSign').disabled = left > 0;
  }

  for (const item of mine) {
    const { z, el } = item;
    if (z.type === 'texte') {
      el.innerHTML = '<input type="text" maxlength="300" autocomplete="off">';
      const inp = el.querySelector('input');
      inp.setAttribute('aria-label', `Texte à remplir${z.required ? ' (obligatoire)' : ''}`);
      inp.placeholder = z.required ? 'À remplir' : 'Facultatif';
      inp.addEventListener('input', () => { st.values[z.id] = inp.value; paint(); });
      continue;
    }
    const act = async () => {
      if (z.type === 'signature') {
        const png = await drawDialog({ title: 'Votre signature', hint: 'Elle sera apposée à chaque emplacement « Signature » de tous les documents.', name: meS?.name });
        if (png) st.signature = png;
      } else if (z.type === 'paraphe') {
        const png = await drawDialog({ title: 'Vos initiales (paraphe)', hint: 'Elles seront apposées sur toutes les pages à parapher.', small: true, name: meS?.name });
        if (png) st.initials = png;
      } else if (z.type === 'case') st.values[z.id] = !st.values[z.id];
      paint();
    };
    el.addEventListener('click', act);
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); act(); } });
  }
  paint();

  root.querySelector('#esNext').onclick = () => {
    const next = mine.find((m) => required(m) && !filled(m)) || mine[0];
    if (!next) return;
    next.el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    next.el.classList.add('flash'); setTimeout(() => next.el.classList.remove('flash'), 1200);
  };

  root.querySelector('#esSign').onclick = () => {
    const n = files.length;
    const back = document.createElement('div'); back.className = 'modal-back';
    back.innerHTML = `<div class="modal" role="dialog" aria-modal="true"><h3>Confirmer la signature</h3>
      <p>Vous allez signer ${n > 1 ? `les ${n} documents` : 'le document'} :</p>
      <ul>${files.map((f) => `<li>${esc(f.title)}</li>`).join('')}</ul>
      <label class="check"><input type="checkbox" id="esOk"> J'ai lu ${n > 1 ? 'l\'intégralité de ces documents' : 'l\'intégralité de ce document'} et j'accepte de ${n > 1 ? 'les' : 'le'} signer électroniquement.</label>
      <div id="esErr"></div>
      <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn" id="esX">Annuler</button>
      <button class="btn gold" id="esGo" disabled>Signer</button></div></div>`;
    document.body.appendChild(back);
    const go = back.querySelector('#esGo');
    back.querySelector('#esOk').onchange = (e) => { go.disabled = !e.target.checked; };
    back.querySelector('#esX').onclick = () => back.remove();
    go.onclick = async () => {
      go.disabled = true; go.textContent = 'Signature en cours…';
      try {
        await opts.onSubmit({
          signature: st.signature, initials: st.initials, values: st.values,
          hashes: Object.fromEntries(files.map((f) => [f.id, f.sha256])),
        });
        back.remove();
      } catch (e) {
        back.querySelector('#esErr').innerHTML = `<div class="alert err" style="margin-top:10px">${esc(e.message)}</div>`;
        go.disabled = false; go.textContent = 'Signer';
      }
    };
  };
}
