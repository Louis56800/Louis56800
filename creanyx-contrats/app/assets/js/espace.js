// Espace programmateur : page publique (lien privé) présentant une sélection de prestations CREANYX.

import { api } from './store.js?v=dev';
import { esc, euros } from './util.js?v=dev';

window.__crxStarted = true;
const root = document.getElementById('root');
const token = decodeURIComponent(window.location.hash.replace(/^#/, '').trim());
const LOGO = new URL('../img/logo.png', import.meta.url).toString();
const KIND_ICON = { spectacle: '🎭', pyrotechnie: '🎆', costumes: '🧵', autre: '✨' };
const docLink = (id) => `../doc.php?p=${encodeURIComponent(token)}&d=${encodeURIComponent(id)}`;
const short = (t, n = 230) => { const s = String(t || '').replace(/▸ /g, '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n).replace(/\s\S*$/, '')}…` : s; };
const priceHTML = (o) => (o.prixDes ? `<div class="price">À partir de ${euros(o.prixDes).replace(',00', '')}<sup>*</sup></div>` : '');

function message(title, text) {
  root.innerHTML = `<div class="prog-head"><img src="${LOGO}" alt="CREANYX"></div><div class="sign-card"><h2 style="margin-top:0">${esc(title)}</h2><p>${text}</p></div>`;
}

function modal(html, onMount) {
  const back = document.createElement('div'); back.className = 'modal-back';
  back.innerHTML = `<div class="modal wide prog-detail" role="dialog" aria-modal="true">${html}</div>`;
  const close = () => { back.remove(); document.body.style.overflow = ''; };
  back.addEventListener('click', (e) => { if (e.target === back || e.target.closest('[data-close]')) close(); });
  document.body.appendChild(back); document.body.style.overflow = 'hidden';
  onMount?.(back.querySelector('.modal'), close);
}

function videoHTML(v) {
  if (v.type === 'file') return `<video controls preload="metadata" playsinline src="${esc(v.url)}"></video>`;
  return `<a class="btn" href="${esc(v.url)}" target="_blank" rel="noopener">▶ Voir la vidéo${v.type === 'youtube' ? ' (YouTube)' : ' (Vimeo)'}</a>`;
}

// Texte importé du site : les lignes « ▸ Titre » courtes deviennent des intertitres, les sections vides disparaissent.
function richText(t) {
  const parts = []; let cur = { h: '', ps: [] };
  for (const raw of String(t || '').split(/\n+/)) {
    const l = raw.trim(); if (!l) continue;
    const m = l.match(/^[▸►•]\s*(.+)$/);
    if (m && m[1].length <= 70 && !/[.!?…]$/.test(m[1])) { parts.push(cur); cur = { h: m[1].replace(/\s*:$/, ''), ps: [] }; } else cur.ps.push(m ? m[1] : l);
  }
  parts.push(cur);
  const para = (p) => { const k = p.match(/^([^:]{2,40}) : (.+)$/); return k ? `<p><b>${esc(k[1])}</b> : ${esc(k[2])}</p>` : `<p>${esc(p)}</p>`; };
  return parts.filter((b) => b.ps.length).map((b) => `${b.h ? `<h3>${esc(b.h)}</h3>` : ''}${b.ps.map(para).join('')}`).join('');
}

function detail(o, P) {
  const facts = [['Durée', o.duree], ['Artistes', o.nbArtistes], ['Public', o.public]].filter(([, v]) => v);
  const [cover, ...more] = o.images;
  modal(`${cover ? `<img class="pd-cover" src="${esc(cover.src)}" alt="${esc(cover.alt || o.title)}">` : ''}
    <button class="btn small pd-close" data-close aria-label="Fermer">✕</button>
    <div class="pd-body">
      <div class="chips">${o.categories.map((c) => `<span class="chip">${esc(c)}</span>`).join('')}</div>
      <h2>${esc(o.title)}</h2>
      ${priceHTML(o)}
      ${facts.length ? `<dl class="pd-facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>` : ''}
      ${o.videos.length ? o.videos.map(videoHTML).join('') : ''}
      <div class="pd-text">${richText(o.summary)}</div>
      ${o.features.length ? `<ul class="pd-features">${o.features.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}
      ${o.besoins ? `<p><b>Besoins techniques :</b> ${esc(o.besoins)}</p>` : ''}
      ${o.fiches.length ? `<p>${o.fiches.map((f) => `<a class="btn small" href="${docLink(f.id)}" target="_blank" rel="noopener">📄 ${esc(f.label)}</a>`).join(' ')}</p>` : ''}
      ${more.length ? `<div class="gallery">${more.map((i) => `<img src="${esc(i.src)}" alt="${esc(i.alt || o.title)}" loading="lazy">`).join('')}</div>` : ''}
      ${o.prixDes ? `<p class="note">* ${esc(P.prixNote)}</p>` : ''}
      ${o.images.some((i) => i.credit) ? `<p class="note">Photos d'illustration : ${o.images.filter((i) => i.credit).map((i) => `<a href="${esc(i.creditUrl)}" target="_blank" rel="noopener">${esc(i.credit)}</a>`).join(', ')}</p>` : ''}
    </div>
    <div class="pd-actions">${o.url ? `<a class="btn" href="${esc(o.url)}" target="_blank" rel="noopener">Voir la page sur notre site</a>` : ''}<button class="btn gold" data-want>Je suis intéressé(e)</button></div>`, (m, close) => {
    m.querySelector('[data-want]').onclick = () => { close(); form(P, o.id); };
  });
}

function form(P, offerId = '') {
  const c = P.company;
  modal(`<div class="row"><h2 style="margin:0;flex:1">Votre demande</h2><button class="btn small" data-close aria-label="Fermer">✕</button></div>
    <p class="note">Nous vous répondons rapidement avec une proposition adaptée à votre événement.</p>
    <form id="lead" class="grid" autocomplete="on">
      <label class="f full">Prestation<select name="offerId"><option value="">Une création sur mesure / je ne sais pas encore</option>${P.offers.map((o) => `<option value="${esc(o.id)}" ${o.id === offerId ? 'selected' : ''}>${esc(o.title)}</option>`).join('')}</select></label>
      <label class="f">Structure<input name="org" autocomplete="organization" placeholder="Mairie, comité, entreprise…"></label>
      <label class="f">Nom et prénom *<input name="name" autocomplete="name" required></label>
      <label class="f">E-mail<input name="email" type="email" autocomplete="email"></label>
      <label class="f">Téléphone<input name="phone" type="tel" autocomplete="tel"></label>
      <label class="f">Date(s) envisagée(s)<input name="date" placeholder="Ex. 12 décembre 2027"></label>
      <label class="f">Lieu<input name="place" placeholder="Commune, salle…"></label>
      <label class="f full">Votre projet<textarea name="message" rows="4" placeholder="Public attendu, durée, budget, contraintes…"></textarea></label>
      <label class="hp" aria-hidden="true">Site web<input name="website" tabindex="-1" autocomplete="off"></label>
      <div class="full" id="lErr"></div>
      <div class="full"><button class="btn gold" type="submit" style="width:100%">Envoyer ma demande</button></div>
      <p class="note full">Vos coordonnées servent uniquement à vous répondre${c.raisonSociale ? ` (${esc(c.raisonSociale)})` : ''}. Vous pouvez demander leur suppression à tout moment.</p>
    </form>`, (m, close) => {
    const f = m.querySelector('#lead');
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const data = Object.fromEntries(new FormData(f).entries());
      const btn = f.querySelector('button[type=submit]'); btn.disabled = true;
      try {
        await api('prog_lead', { token, ...data });
        m.innerHTML = `<h2 style="margin-top:0">Merci !</h2><div class="alert ok">Votre demande a bien été envoyée. Nous revenons vers vous très vite.</div>
          <div class="row" style="justify-content:flex-end;margin-top:10px"><button class="btn" data-close>Fermer</button></div>`;
      } catch (err) {
        m.querySelector('#lErr').innerHTML = `<div class="alert err">${esc(err.message)}</div>`; btn.disabled = false;
      }
    });
  });
}

async function main() {
  if (!token || token.length < 24) { message('Lien incomplet', 'Le lien est incomplet : copiez-le en entier depuis le message reçu.'); return; }
  let P;
  try { P = await api('prog_get', { token }); } catch (e) { message('Erreur', esc(e.message)); return; }
  if (!P) { message('Lien expiré', 'Cette sélection n\'est plus disponible. Contactez-nous pour en recevoir une nouvelle.'); return; }
  document.title = `${P.title} – CREANYX`;
  const c = P.company;
  const anyPrice = P.offers.some((o) => o.prixDes);
  root.innerHTML = `
    <header class="prog-head"><img src="${LOGO}" alt="CREANYX"><h1>${esc(P.title)}</h1>${P.intro ? `<p>${esc(P.intro)}</p>` : ''}</header>
    <div class="prog-grid" data-n="${P.offers.length}">${P.offers.map((o, i) => `<article class="prog-card">
      ${o.images[0] ? `<img class="cover" src="${esc(o.images[0].src)}" alt="${esc(o.images[0].alt || o.title)}" loading="lazy">` : `<div class="cover ic">${KIND_ICON[o.kind] || '✨'}</div>`}
      <div class="body"><h2>${esc(o.title)}</h2>
        <div class="chips">${o.categories.slice(0, 4).map((x) => `<span class="chip">${esc(x)}</span>`).join('')}</div>
        <p class="note" style="margin:0">${esc(short(o.summary))}</p>
        ${priceHTML(o)}${o.duree ? `<div class="note">⏱ ${esc(o.duree)}</div>` : ''}
        <div class="row more"><button class="btn" data-open="${i}">Découvrir</button><button class="btn gold" data-want="${i}">Je suis intéressé(e)</button></div>
      </div></article>`).join('')}</div>
    <section class="sign-card" style="margin-top:26px;text-align:center"><h2 style="margin-top:0">Une idée, un événement particulier ?</h2>
      <p>Nous créons aussi des spectacles et animations sur mesure, adaptés à votre lieu, votre public et votre budget.</p>
      <button class="btn gold" id="ask">Nous écrire</button></section>
    <footer class="prog-foot">${anyPrice ? `<p>* ${esc(P.prixNote)}</p>` : ''}
      <p><b>${esc(c.raisonSociale || 'CREANYX')}</b>${c.email ? ` · <a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : ''}${c.telephone ? ` · <a href="tel:${esc(c.telephone.replace(/\s/g, ''))}">${esc(c.telephone)}</a>` : ''}${c.site ? ` · <a href="https://${esc(String(c.site).replace(/^https?:\/\//, ''))}" target="_blank" rel="noopener">${esc(String(c.site).replace(/^https?:\/\//, ''))}</a>` : ''}</p></footer>`;
  root.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => detail(P.offers[+b.dataset.open], P)));
  root.querySelectorAll('[data-want]').forEach((b) => b.addEventListener('click', () => form(P, P.offers[+b.dataset.want].id)));
  root.querySelector('#ask').onclick = () => form(P);
}

main();
