// Éléments d'interface partagés (gestion) : notifications, fenêtres, confirmations, copie.

import { esc } from './util.js?v=dev';

export function toast(msg) {
  document.querySelectorAll('.toast').forEach((o) => o.remove());
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), 2600);
}

export function modal(html, onMount) {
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

export function confirmBox(message, okLabel = 'Confirmer') {
  return new Promise((resolve) => {
    modal(`<h3>Confirmation</h3><p>${message}</p><div class="row" style="justify-content:flex-end">
      <button class="btn" data-close>Annuler</button><button class="btn primary" id="ok">${esc(okLabel)}</button></div>`,
    (m, close) => {
      m.querySelector('#ok').onclick = () => { close(); resolve(true); };
      m.parentElement.addEventListener('click', (e) => { if (e.target === m.parentElement || e.target.hasAttribute('data-close')) resolve(false); });
    });
  });
}

/** Copie dans le presse-papiers, avec repli pour les navigateurs anciens. */
export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); } catch {
    const t = document.createElement('textarea'); t.value = text; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0';
    document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove();
  }
  toast('Copié');
}
