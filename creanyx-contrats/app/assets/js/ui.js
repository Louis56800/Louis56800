// Éléments d'interface partagés (gestion) : notifications, fenêtres, confirmations, copie.

import { esc, getPath, setPath, parseISO, toISO, addDays } from './util.js?v=dev';

export function toast(msg) {
  document.querySelectorAll('.toast').forEach((o) => o.remove());
  const t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), 2600);
}

export function modal(html, onMount, onClose) {
  const back = document.createElement('div'), from = document.activeElement;
  back.className = 'modal-back';
  back.innerHTML = `<div class="modal" role="dialog" aria-modal="true" tabindex="-1">${html}</div>`;
  const m = back.firstElementChild;
  const close = () => { window.removeEventListener('hashchange', close); back.remove(); if (from?.isConnected) from.focus(); onClose?.(); };
  window.addEventListener('hashchange', close); // une fenêtre ne reste pas ouverte par-dessus la page suivante
  back.addEventListener('click', (e) => { if (e.target === back || e.target.closest('a[href^="#"]')) close(); });
  back.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { close(); return; }
    if (e.key !== 'Tab') return;
    const f = [...m.querySelectorAll('a[href], button:not(:disabled), input, select, textarea, summary')].filter((x) => x.offsetParent);
    const [here, next] = e.shiftKey ? [f[0], f.at(-1)] : [f.at(-1), f[0]];
    if (next && (document.activeElement === here || document.activeElement === m)) { e.preventDefault(); next.focus(); } // le clavier reste dans la fenêtre
  });
  document.body.appendChild(back);
  const titre = m.querySelector('h2, h3'); if (titre) m.setAttribute('aria-label', titre.textContent);
  m.focus();
  back.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
  onMount?.(m, close);
  return close;
}

export function confirmBox(message, okLabel = 'Confirmer') {
  return new Promise((resolve) => {
    modal(`<h3>Confirmation</h3><p>${message}</p><div class="row" style="justify-content:flex-end">
      <button class="btn" data-close>Annuler</button><button class="btn primary" id="ok">${esc(okLabel)}</button></div>`,
    (m, close) => { m.querySelector('#ok').onclick = () => { resolve(true); close(); }; }, () => resolve(false));
  });
}

/** Bouton désactivé pendant une action : un double clic n'agit qu'une fois. Une erreur s'affiche. */
export async function occupe(btn, fn) {
  btn.disabled = true;
  try { await fn(); } catch (e) { toast(e.message); }
  btn.disabled = false;
}

/** Copie dans le presse-papiers, avec repli pour les navigateurs anciens. */
export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); } catch {
    const t = document.createElement('textarea'); t.value = text; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0';
    document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove();
  }
  toast('Copié');
}

// ------------------------------------------------------------ formulaires (contrat et devis)

export const opt = (obj, cur) => Object.entries(obj).map(([k, v]) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${esc(v)}</option>`).join('');
export function field(path, label, { type = 'text', hint = '', full = false, ph = '', attrs = '' } = {}) {
  return `<label class="f ${full ? 'full' : ''}">${esc(label)}${hint ? ` <span class="hint">${esc(hint)}</span>` : ''}
    ${type === 'textarea'
    ? `<textarea data-path="${path}" placeholder="${esc(ph)}" ${attrs}></textarea>`
    : `<input type="${type}" data-path="${path}" placeholder="${esc(ph)}" ${attrs}>`}</label>`;
}
export function select(path, label, options, { full = false } = {}) {
  return `<label class="f ${full ? 'full' : ''}">${esc(label)}<select data-path="${path}">${opt(options)}</select></label>`;
}
export function check(path, label) {
  return `<label class="check"><input type="checkbox" data-path="${path}"> ${esc(label)}</label>`;
}
export function section(n, title, body, open = false) {
  return `<details class="card" ${open ? 'open' : ''}><summary><span class="num">${n}</span>${esc(title)}</summary><div class="card-body">${body}</div></details>`;
}

/** Aperçu en plein écran sur téléphone (éditeurs de contrat et de devis) ; `dessine` le remet à jour. */
export function bindPreview(app, dessine) {
  const montre = (oui) => { app.querySelector('#previewPane').classList.toggle('open', oui); document.body.style.overflow = oui ? 'hidden' : ''; };
  app.querySelector('#openPreview').addEventListener('click', () => { dessine(); montre(true); });
  app.querySelector('#closePreview').addEventListener('click', () => montre(false));
}

/** Lie les champs data-path d'un formulaire à l'objet `d`. Renvoie la fonction qui remplit les champs depuis `d`. */
export function bindForm(form, d, onChange) {
  const onField = (e) => {
    const el = e.target; if (!el.dataset.path) return;
    if (e.type === 'change' && !(el.type === 'checkbox' || el.type === 'radio' || el.tagName === 'SELECT')) return;
    let v;
    if (el.type === 'checkbox') v = el.checked;
    else if (el.type === 'radio') { if (!el.checked) return; v = el.value; } else if (el.type === 'number') v = el.value === '' ? '' : Number(el.value);
    else v = el.value;
    setPath(d, el.dataset.path, v);
    onChange(el.dataset.path, v);
  };
  form.addEventListener('submit', (e) => e.preventDefault());
  form.addEventListener('input', onField);
  form.addEventListener('change', onField);
  return () => form.querySelectorAll('[data-path]').forEach((el) => {
    const v = getPath(d, el.dataset.path);
    if (el.type === 'checkbox') el.checked = Boolean(v);
    else if (el.type === 'radio') el.checked = el.value === v;
    else el.value = v ?? '';
  });
}

/** Liste de dates modifiable : une ligne par date, bouton d'ajout au lendemain de la dernière. Renvoie la fonction qui la redessine. */
export function bindDates(box, addBtn, d, changed) {
  const draw = () => {
    if (!d.repr.dates.length) d.repr.dates = [''];
    box.innerHTML = d.repr.dates.map((x, i) => `<div class="d"><input type="date" aria-label="Date ${i + 1}" value="${esc(x)}" data-di="${i}">
      ${d.repr.dates.length > 1 ? `<button type="button" class="btn small" data-rm="${i}" aria-label="Retirer la date ${i + 1}">✕</button>` : ''}</div>`).join('');
    box.querySelectorAll('[data-di]').forEach((el) => el.addEventListener('change', () => { d.repr.dates[+el.dataset.di] = el.value; changed(); }));
    box.querySelectorAll('[data-rm]').forEach((el) => el.addEventListener('click', () => { d.repr.dates.splice(+el.dataset.rm, 1); draw(); changed(); }));
  };
  addBtn?.addEventListener('click', () => {
    const last = parseISO(d.repr.dates[d.repr.dates.length - 1]);
    d.repr.dates.push(last ? toISO(addDays(last, 1)) : ''); draw(); changed();
  });
  return draw;
}
