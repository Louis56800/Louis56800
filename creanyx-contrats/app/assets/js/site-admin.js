// Rubrique « Site » : pages du site public (éditeur par blocs, aperçu, historique), fiches prestations côté site,
// réglages du créateur de devis (VHR), statistiques de visite sans cookie.

import { api } from './store.js?v=dev';
import { esc, debounce, dateFr } from './util.js?v=dev';
import { toast, modal, confirmBox, occupe } from './ui.js?v=dev';
import { sectionShell } from './outils.js?v=dev';

const TABS = { '': 'Pages', prestations: 'Prestations', statistiques: 'Statistiques', reglages: 'Réglages du site' };
let OV = null; // données de la rubrique (pages, blocs, prestations, réglages)
const load = async (force = false) => (OV = !force && OV ? OV : await api('site_overview'));
const euros = (v) => (v == null ? '—' : `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(v)}\u00a0€`);
const fmtD = (iso) => (iso ? dateFr(new Date(iso), { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const pageUrl = (slug) => `${OV.siteUrl}${slug === 'accueil' ? '/' : `/${slug}/`}`;

export async function viewSite(sub, arg) {
  if (sub === 'page') return viewPageEditor(decodeURIComponent(arg || ''));
  if (sub === 'prestation') return viewOfferEditor(arg);
  const tab = TABS[sub || ''] ? (sub || '') : '';
  const box = sectionShell('Site creanyx.fr', 'site', TABS, tab);
  await load(true);
  if (tab === '') return tabPages(box);
  if (tab === 'prestations') return tabOffers(box);
  if (tab === 'statistiques') return tabStats(box);
  return tabSettings(box);
}

// ------------------------------------------------------------ pages

function tabPages(box) {
  const groups = {};
  OV.pages.forEach((p) => { (groups[p.group] ||= []).push(p); });
  box.innerHTML = `<div class="toolbar"><p class="note" style="flex:1;margin:0">Chaque page est faite de blocs. Les pages non modifiées affichent le texte proposé ; dès que vous enregistrez, c'est votre version qui s'affiche.</p>
      <a class="btn" href="${esc(OV.siteUrl)}/" target="_blank" rel="noopener">Voir le site ↗</a><button class="btn primary" id="newPage">+ Nouvelle page</button></div>
    ${Object.entries(groups).map(([g, list]) => `<h3 class="site-group">${esc(g)}</h3><div class="list">${list.map((p) => `
      <a class="item" href="#/site/page/${encodeURIComponent(p.slug)}"><div class="row"><span class="t">${esc(p.title)}</span><span class="spacer"></span>
        ${p.status === 'brouillon' ? '<span class="badge brouillon">Brouillon</span>' : ''}${p.status === 'programme' ? `<span class="badge brouillon">Prévu le ${fmtD(p.date)}</span>` : ''}${p.custom ? '<span class="badge signe">Modifiée</span>' : '<span class="badge">Texte proposé</span>'}</div>
        <div class="s">/${p.slug === 'accueil' ? '' : `${esc(p.slug)}/`}</div>${p.updated_at ? `<div class="meta"><span class="note">Enregistrée le ${fmtD(p.updated_at)}</span></div>` : ''}</a>`).join('')}</div>`).join('')}`;
  box.querySelector('#newPage').onclick = () => modal(`<h3>Nouvelle page</h3>
      <label class="f">Type<select id="npK"><option value="">Page</option><option value="article">Article : photo, date de parution, sources, spectacle lié</option></select></label>
      <label class="f" style="margin-top:10px">Titre<input id="npT" placeholder="Ex. Fête de la musique 2027"></label>
      <label class="f" style="margin-top:10px">Adresse<span class="hint">Pour une page d'arrivée de mailing, commencez par « c/ » (ex. c/mairies-ete-2027).</span><input id="npS" placeholder="c/mairies-ete-2027"></label>
      <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn" data-close>Annuler</button><button class="btn primary" id="npOk">Créer</button></div>`, (m, close) => {
    const t = m.querySelector('#npT'), s = m.querySelector('#npS'), k = m.querySelector('#npK');
    k.onchange = t.oninput = () => { if (!s.dataset.touched) s.value = slugify((k.value ? 'actualites/' : '') + t.value); };
    s.oninput = () => { s.dataset.touched = 1; };
    m.querySelector('#npOk').onclick = async () => {
      try {
        const r = await api('site_page_save', { slug: s.value, title: t.value, description: '', status: 'brouillon', blocks: k.value ? ARTICLE(t.value) : [{ type: 'hero', variant: 'page', title: t.value, text: '', image: '', buttons: [{ label: 'Créer mon devis', href: '/devis/', style: 'principal' }] }] });
        close(); location.hash = `#/site/page/${encodeURIComponent(r.page.slug)}`;
      } catch (e) { toast(e.message); }
    };
  });
}

const ARTICLE = (title) => [
  { type: 'article', title, text: '', image: '', date: new Date().toLocaleDateString('sv') },
  { type: 'text', title: '', body: '' },
  { type: 'offers', title: 'Le spectacle', style: 'grille', choix: '', limit: '1', hidden: true },
  { type: 'text', title: 'Sources', body: '- [nom de la source](https://)', hidden: true },
];
const slugify = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9/]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
const getP = (o, path) => path.split('.').reduce((x, k) => (x == null ? x : x[k]), o);
function setP(o, path, v) { const ks = path.split('.'); const last = ks.pop(); ks.reduce((x, k) => x[k], o)[last] = v; }

async function viewPageEditor(slug) {
  await load();
  const app = document.getElementById('app');
  const r = await api('site_page_get', { slug });
  const page = structuredClone(r.page);
  let preview = r.preview, dirty = false;
  const SPEC = OV.blocks;

  const fieldHTML = (path, spec, val, label) => {
    const id = `f_${path.replace(/\./g, '_')}`;
    const L = label ? `<span>${esc(label)}</span>` : '';
    if (spec === 'bool') return `<label class="check"><input type="checkbox" data-p="${path}" ${val ? 'checked' : ''}> ${esc(label)}</label>`;
    if (Array.isArray(spec)) return `<label class="f">${L}<select data-p="${path}">${spec.map((o) => `<option ${o === val ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`;
    if (spec === 'line') return `<label class="f">${L}<input data-p="${path}" value="${esc(val ?? '')}"></label>`;
    if (spec === 'date') return `<label class="f">${L}<input type="date" data-p="${path}" value="${esc(val ?? '')}"></label>`;
    if (spec === 'text') return `<label class="f">${L}<textarea data-p="${path}" rows="3">${esc(val ?? '')}</textarea></label>`;
    if (spec === 'rich') return `<label class="f full">${L}<span class="hint">**gras**, *italique*, ### intertitre, « - » en début de ligne pour une liste, [texte du lien](/adresse/)</span><textarea data-p="${path}" rows="10">${esc(val ?? '')}</textarea></label>`;
    if (spec === 'image') return `<div class="f img-field">${L}<div class="row"><input id="${id}" data-p="${path}" value="${esc(val ?? '')}" placeholder="Aucune image" style="flex:1"><button class="btn small" type="button" data-pick="${path}">Choisir</button><button class="btn small" type="button" data-up="${path}">Envoyer</button></div>${imgPrev(val)}</div>`;
    if (spec === 'images') return `<div class="f full">${L}<span class="hint">Une image par ligne.</span><textarea data-p="${path}" data-lines rows="4">${esc((val || []).join('\n'))}</textarea><div class="row"><button class="btn small" type="button" data-pick="${path}" data-multi>Ajouter depuis la médiathèque</button><button class="btn small" type="button" data-up="${path}" data-multi>Envoyer une image</button></div></div>`;
    if (spec === 'buttons') {
      const list = val || [];
      return `<div class="f full">${L}${list.map((b, i) => `<div class="row btn-row"><input data-p="${path}.${i}.label" value="${esc(b.label)}" placeholder="Texte du bouton"><input data-p="${path}.${i}.href" value="${esc(b.href)}" placeholder="/devis/"><select data-p="${path}.${i}.style"><option value="principal" ${b.style !== 'secondaire' ? 'selected' : ''}>doré</option><option value="secondaire" ${b.style === 'secondaire' ? 'selected' : ''}>contour</option></select><button class="btn small danger" type="button" data-del-item="${path}.${i}">✕</button></div>`).join('')}
        ${list.length < 3 ? `<button class="btn small" type="button" data-add-btn="${path}">+ Bouton</button>` : ''}</div>`;
    }
    if (typeof spec === 'object') {
      const list = val || [];
      return `<div class="f full"><span>${esc(label)}</span><div class="items">${list.map((it, i) => `<div class="sub-item"><div class="row"><b class="note">#${i + 1}</b><span class="spacer"></span>
          <button class="btn small" type="button" data-mv-item="${path}.${i}" data-d="-1" ${i ? '' : 'disabled'}>↑</button><button class="btn small" type="button" data-mv-item="${path}.${i}" data-d="1" ${i < list.length - 1 ? '' : 'disabled'}>↓</button><button class="btn small danger" type="button" data-del-item="${path}.${i}">✕</button></div>
          <div class="grid">${Object.entries(spec).map(([k, s]) => fieldHTML(`${path}.${i}.${k}`, s, it[k], FIELD_LABELS[k] || k)).join('')}</div></div>`).join('')}</div>
        <button class="btn small" type="button" data-add-item="${path}">+ Ajouter</button></div>`;
    }
    return '';
  };
  const imgPrev = (v) => {
    const src = resolveImg(v);
    return src ? `<img class="img-prev" src="${esc(src)}" alt="">` : '';
  };
  const blockHTML = (b, i) => {
    const S = SPEC[b.type];
    return `<details class="card block-card ${b.hidden ? 'is-hidden' : ''}" ${openSet.has(i) ? 'open' : ''} data-i="${i}"><summary><span class="num">${i + 1}</span>${esc(S?.label || b.type)}<span class="note blk-sum">${esc(summaryOf(b))}</span></summary>
      <div class="card-body"><div class="row blk-tools"><button class="btn small" type="button" data-mv="${i}" data-d="-1" ${i ? '' : 'disabled'}>↑ Monter</button><button class="btn small" type="button" data-mv="${i}" data-d="1" ${i < page.blocks.length - 1 ? '' : 'disabled'}>↓ Descendre</button>
        <button class="btn small" type="button" data-dup="${i}">Dupliquer</button><label class="check" style="min-height:0"><input type="checkbox" data-hide="${i}" ${b.hidden ? 'checked' : ''}> Masquer</label><span class="spacer"></span><button class="btn small danger" type="button" data-rm="${i}">Supprimer</button></div>
      <div class="grid">${Object.entries(S?.fields || {}).map(([k, s]) => fieldHTML(`blocks.${i}.${k}`, s, b[k], FIELD_LABELS[k] || k)).join('')}</div>${BLOCK_HELP[b.type] ? `<p class="note">${BLOCK_HELP[b.type]}</p>` : ''}</div></details>`;
  };
  const openSet = new Set();

  function render() {
    app.innerHTML = `<div class="toolbar"><a class="btn" href="#/site">← Pages</a><h1 style="margin:0;flex:1">${esc(page.title)}</h1>
        <button class="btn" id="prev">Aperçu ↗</button><button class="btn primary" id="save">Enregistrer</button></div>
      <div class="card"><div class="card-body" style="padding-top:14px"><div class="grid">
        <label class="f">Titre de la page<span class="hint">Aussi le titre affiché par Google.</span><input data-p="title" value="${esc(page.title)}"></label>
        <label class="f">État<select data-p="status"><option value="publie" ${page.status === 'publie' ? 'selected' : ''}>Publiée</option><option value="brouillon" ${page.status === 'brouillon' ? 'selected' : ''}>Brouillon (invisible)</option></select></label>
        <label class="f full">Description pour Google<span class="hint">150 caractères environ : ce qui donne envie de cliquer.</span><textarea data-p="description" rows="2">${esc(page.description || '')}</textarea></label>
        <p class="note full">Adresse : <a href="${esc(pageUrl(page.slug))}" target="_blank" rel="noopener">${esc(pageUrl(page.slug))}</a>${page.slug.startsWith('c/') ? ' · page d\'arrivée de mailing : ajoutez <b>?c=code-campagne</b> au lien pour suivre la campagne' : ''}</p>
      </div></div></div>
      <div id="blocks">${page.blocks.map(blockHTML).join('')}</div>
      <div class="card"><div class="card-body row" style="padding-top:14px"><select id="addType">${Object.entries(SPEC).map(([k, s]) => `<option value="${k}">${esc(s.label)}</option>`).join('')}</select><button class="btn" id="add">+ Ajouter ce bloc</button></div></div>
      <div class="row" style="margin-top:10px">${r.hasDefault && page.custom ? '<button class="btn" id="reset">Revenir au texte proposé</button>' : ''}${r.versions.length ? `<select id="ver"><option value="">Versions précédentes (${r.versions.length})</option>${r.versions.map((v) => `<option value="${v.id}">${new Date(v.saved_at).toLocaleString('fr-FR')}</option>`).join('')}</select>` : ''}</div>`;
    bind();
  }
  const markDirty = () => { dirty = true; app.querySelector('#save')?.classList.add('gold'); };
  function bind() {
    app.querySelectorAll('[data-p]').forEach((el) => {
      const ev = el.type === 'checkbox' || el.tagName === 'SELECT' ? 'change' : 'input';
      el.addEventListener(ev, () => {
        const v = el.type === 'checkbox' ? el.checked : el.hasAttribute('data-lines') ? el.value.split('\n').map((x) => x.trim()).filter(Boolean) : el.value;
        setP(page, el.dataset.p, v); markDirty();
        if (el.dataset.p === 'title') app.querySelector('h1').textContent = el.value;
      });
    });
    app.querySelectorAll('details.block-card').forEach((d) => d.addEventListener('toggle', () => { d.open ? openSet.add(+d.dataset.i) : openSet.delete(+d.dataset.i); }));
    const restructure = (fn) => { fn(); markDirty(); render(); };
    app.querySelectorAll('[data-mv]').forEach((b) => b.onclick = () => restructure(() => {
      const i = +b.dataset.mv, j = i + +b.dataset.d; [page.blocks[i], page.blocks[j]] = [page.blocks[j], page.blocks[i]]; openSet.clear(); openSet.add(j);
    }));
    app.querySelectorAll('[data-dup]').forEach((b) => b.onclick = () => restructure(() => { const i = +b.dataset.dup; page.blocks.splice(i + 1, 0, structuredClone(page.blocks[i])); openSet.clear(); openSet.add(i + 1); }));
    app.querySelectorAll('[data-rm]').forEach((b) => b.onclick = async () => { if (await confirmBox('Supprimer ce bloc ?', 'Supprimer')) restructure(() => { page.blocks.splice(+b.dataset.rm, 1); openSet.clear(); }); });
    app.querySelectorAll('[data-hide]').forEach((c) => c.onchange = () => restructure(() => { page.blocks[+c.dataset.hide].hidden = c.checked; }));
    app.querySelectorAll('[data-add-item]').forEach((b) => b.onclick = () => restructure(() => {
      const path = b.dataset.addItem, i = +path.split('.')[1], key = path.split('.').pop();
      const spec = SPEC[page.blocks[i].type].fields[key]; const it = {}; Object.keys(spec).forEach((k) => { it[k] = ''; });
      (getP(page, path) || setP(page, path, []) || getP(page, path)).push(it);
    }));
    app.querySelectorAll('[data-add-btn]').forEach((b) => b.onclick = () => restructure(() => { const l = getP(page, b.dataset.addBtn) || []; l.push({ label: '', href: '', style: 'principal' }); setP(page, b.dataset.addBtn, l); }));
    app.querySelectorAll('[data-del-item]').forEach((b) => b.onclick = () => restructure(() => { const ks = b.dataset.delItem.split('.'); const idx = +ks.pop(); getP(page, ks.join('.')).splice(idx, 1); }));
    app.querySelectorAll('[data-mv-item]').forEach((b) => b.onclick = () => restructure(() => {
      const ks = b.dataset.mvItem.split('.'); const i = +ks.pop(); const l = getP(page, ks.join('.')); const j = i + +b.dataset.d; [l[i], l[j]] = [l[j], l[i]];
    }));
    app.querySelectorAll('[data-pick]').forEach((b) => b.onclick = () => pickImage((src) => restructure(() => {
      if (b.hasAttribute('data-multi')) { const l = getP(page, b.dataset.pick) || []; l.push(src); setP(page, b.dataset.pick, l); } else setP(page, b.dataset.pick, src);
    })));
    app.querySelectorAll('[data-up]').forEach((b) => b.onclick = () => uploadImage((src) => restructure(() => {
      if (b.hasAttribute('data-multi')) { const l = getP(page, b.dataset.up) || []; l.push(src); setP(page, b.dataset.up, l); } else setP(page, b.dataset.up, src);
    })));
    app.querySelector('#add').onclick = () => restructure(() => {
      const type = app.querySelector('#addType').value, b = { type };
      Object.entries(SPEC[type].fields).forEach(([k, s]) => { b[k] = s === 'bool' ? false : Array.isArray(s) ? s[0] : (s === 'buttons' || s === 'images' || typeof s === 'object') ? [] : ''; });
      page.blocks.push(b); openSet.clear(); openSet.add(page.blocks.length - 1);
    });
    app.querySelector('#save').onclick = save;
    app.querySelector('#prev').onclick = async () => {
      if (dirty && !(await save())) return;
      window.open(`${pageUrl(page.slug)}?apercu=${encodeURIComponent(preview)}`, '_blank', 'noopener');
    };
    app.querySelector('#reset')?.addEventListener('click', async () => {
      if (!(await confirmBox('Revenir au texte proposé ? Votre version actuelle reste dans les versions précédentes.', 'Revenir au texte proposé'))) return;
      await api('site_page_reset', { slug }); toast('Texte proposé rétabli'); viewPageEditor(slug);
    });
    app.querySelector('#ver')?.addEventListener('change', async (e) => {
      if (!e.target.value) return;
      const v = await api('site_page_version', { id: +e.target.value });
      if (!(await confirmBox(`Charger la version du ${new Date(v.saved_at).toLocaleString('fr-FR')} ? Elle remplacera le contenu affiché ici (enregistrez ensuite pour la publier).`, 'Charger'))) { e.target.value = ''; return; }
      Object.assign(page, { title: v.title, description: v.description, blocks: v.blocks, status: v.status }); markDirty(); render();
    });
  }
  async function save() {
    try {
      const res = await api('site_page_save', { slug: page.slug, title: page.title, description: page.description, status: page.status, blocks: page.blocks });
      Object.assign(page, res.page); preview = res.preview; dirty = false; toast('Page enregistrée'); OV = null; render(); return true;
    } catch (e) { toast(e.message); return false; }
  }
  window.onbeforeunload = () => (dirty ? true : undefined);
  window.addEventListener('hashchange', () => { window.onbeforeunload = null; }, { once: true });
  render();
}

const FIELD_LABELS = {
  title: 'Titre', text: 'Texte', image: 'Image', buttons: 'Boutons', items: 'Éléments', href: 'Lien', label: 'Texte du lien',
  body: 'Texte', reverse: 'Image à gauche', intro: 'Introduction', theme: 'Thème (catégorie, « saison », « ete », « noel » ou « sans-feu »)', choix: 'Spectacles choisis (adresses des fiches, dans l\'ordre, séparées par des virgules)',
  limit: 'Nombre maximum', filters: 'Afficher les filtres', une: 'Spectacles « à la une » d\'abord', q: 'Question', a: 'Réponse', names: 'Noms à ajouter (un par ligne)',
  author: 'Auteur', url: 'Lien YouTube ou Vimeo', images: 'Images', price: 'Prix', sujet: 'Type de formulaire', which: 'Page', name: 'Prénom ou nom', chiffre: 'Grand chiffre',
  style: 'Présentation', value: 'Chiffre', lignes: 'Lignes du tableau', note: 'Source ou remarque', questions: 'Questions', options: 'Choix possibles', reponses: 'Réponses', si: 'Condition', date: 'Date de parution',
};
const BLOCK_HELP = {
  hero: 'C\'est l\'affiche de la page. Changez l\'image (« offer:adresse-de-la-fiche » pour la photo d\'un spectacle) : la couleur suit. Sans image, le titre s\'affiche seul sur fond clair.',
  doors: 'Présentation « photos » : une ligne par lien, avec sa photo. « affiches » : deux grandes affiches. « liens » : des lignes de texte. Image : « offer:adresse-de-la-fiche » reprend la 1re photo d\'une fiche.',
  split: 'Avec un grand chiffre (« 10 % »), le bloc passe sur fond noir et n\'affiche pas l\'image.',
  figures: 'N\'indiquez que des chiffres vrais et vérifiables. Le bloc est masqué tant que vous ne l\'affichez pas.',
  clients: 'Les organisateurs de vos contrats signés s\'affichent automatiquement ; ajoutez ici d\'autres noms si besoin.',
  offers: 'Thème vide : tout le catalogue. « saison » : spectacles d\'été de janvier à août, de Noël ensuite. « sans-feu » : ni feu, ni Noël. « rail » : une bande à faire glisser.',
  tableau: 'Une ligne par rangée, les colonnes séparées par « | ». La première ligne donne les titres des colonnes.',
  test: 'Choix possibles : séparés par « | ». Condition : « 1=2 3=1 » veut dire « question 1, choix 2, et question 3, choix 1 ». La première réponse qui convient s\'affiche ; une condition vide convient toujours.',
  carte: 'Les cinq départements prioritaires, avec un lien vers chaque page.',
  article: 'À garder en premier. Avec une date à venir, l\'article paraît tout seul ce jour-là. L\'adresse de la page doit commencer par « actualites/ ». Remplissez puis affichez les blocs « Le spectacle » et « Sources ».',
  interlocuteur: 'La personne que le client a au téléphone. Le numéro est celui des réglages du site.',
};
function summaryOf(b) { return String(b.title || b.text || b.body || b.q || '').replace(/[#*[\]]/g, '').slice(0, 60); }
function resolveImg(v) {
  if (!v) return '';
  if (v.startsWith('offer:')) { const o = OV.offers.find((x) => x.slug === v.slice(6)); return o?.images_site?.[0] ? abs(o.images_site[0]) : ''; }
  return abs(v);
}
const abs = (u) => (u.startsWith('/') ? OV.siteUrl + u : u);

function pickImage(done) {
  const imgs = [];
  OV.offers.forEach((o) => (o.images_site || []).forEach((src) => imgs.push({ src, t: o.title })));
  modal(`<h3>Médiathèque</h3><p class="note">Images des fiches (photos rapatriées du site actuel et photos envoyées).</p>
    <div class="media-grid">${imgs.map((x, i) => `<button type="button" data-i="${i}" title="${esc(x.t)}"><img src="${esc(abs(x.src))}" alt="" loading="lazy"></button>`).join('') || '<p class="empty">Aucune image : utilisez « Envoyer ».</p>'}</div>
    <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn" data-close>Fermer</button></div>`, (m, close) => {
    m.querySelectorAll('[data-i]').forEach((b) => b.onclick = () => { close(); done(imgs[+b.dataset.i].src); });
  });
}

/** Envoi d'une image, réduite dans le navigateur (2000 px max) avant l'envoi. */
function uploadImage(done) {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/jpeg,image/png,image/webp';
  inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return;
    try {
      toast('Envoi de l\'image…');
      const data = await shrink(f);
      const r = await api('site_media_upload', { data });
      done(`/media/${r.name}`); toast('Image ajoutée');
    } catch (e) { toast(e.message); }
  };
  inp.click();
}
async function shrink(file, max = 2000) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.86);
}

// ------------------------------------------------------------ prestations

const KINDS = { spectacle: 'Spectacle', pyrotechnie: 'Feux d\'artifice', costumes: 'Costumes', materiel: 'Matériel technique', autre: 'Autre' };
const prixDe = (o) => Number(o.extra.prix1 || o.extra.prixDes) || 0;
const eur = (v) => (v ? `${v.toLocaleString('fr-FR')} €` : 'aucun');

/** Une ligne par spectacle, « Nom ; prix ». Une ligne mal comprise porte une erreur : rien n'est deviné. */
export function lirePrix(texte, offres) {
  const vus = new Set();
  return texte.split('\n').map((l) => l.trim()).filter(Boolean).map((ligne) => {
    const m = /^(.+?)\s*[;:\t]\s*(\d[\d\s]*(?:[.,]\d{1,2})?)\s*€?$/.exec(ligne);
    if (!m) return { ligne, erreur: 'écrivez « Nom ; prix »' };
    const o = offres.find((x) => x.kind === 'spectacle' && slugify(x.title) === slugify(m[1])), prix = Number(m[2].replace(/\s/g, '').replace(',', '.'));
    if (!o) return { ligne, erreur: 'spectacle introuvable' };
    if (!prix) return { ligne, erreur: 'prix à zéro' };
    if (vus.has(o.id)) return { ligne, erreur: 'spectacle écrit deux fois' };
    vus.add(o.id);
    return { ligne, o, avant: prixDe(o), prix };
  });
}

function changerPrix(offres) {
  modal(`<h3>Changer plusieurs prix</h3><p class="note">Un spectacle par ligne : <b>Nom ; prix de la 1re représentation</b>. Rien ne change avant « Enregistrer ». Les devis déjà faits gardent leur prix.</p>
    <label class="f full"><span>Votre liste</span><textarea id="pxT" rows="9" placeholder="Les Kobolds ; 1000"></textarea></label><div id="pxV" aria-live="polite"></div>
    <div class="row" style="justify-content:flex-end"><button class="btn" data-close>Annuler</button><button class="btn primary" id="pxOk" disabled>Enregistrer</button></div>`, (m, close) => {
    const ok = m.querySelector('#pxOk'); let change = [];
    m.querySelector('#pxT').oninput = (e) => {
      const l = lirePrix(e.target.value, offres);
      change = l.filter((x) => x.o && x.prix !== x.avant);
      m.querySelector('#pxV').innerHTML = l.length ? `<ul>${l.map((x) => `<li>${x.erreur ? `<b>À corriger</b> : « ${esc(x.ligne)} », ${x.erreur}` : `${esc(x.o.title)} : ${x.prix === x.avant ? `${eur(x.prix)}, inchangé` : `${eur(x.avant)}, puis <b>${eur(x.prix)}</b>`}`}</li>`).join('')}</ul>` : '';
      ok.disabled = !change.length || l.some((x) => x.erreur);
    };
    ok.onclick = () => occupe(ok, async () => {
      try {
        // un prix du jour supplémentaire recopié du prix d'avant suit le nouveau prix
        for (const { o, avant, prix } of change) await api('site_offer_save', { id: o.id, fields: { prix1: prix, ...(avant && Number(o.extra.prixJourSupp) === avant ? { prixJourSupp: prix } : {}) } });
        toast(`${change.length} prix enregistré(s)`); close();
      } finally { OV = null; viewSite('prestations'); }
    });
  });
}

function tabOffers(box) {
  const list = OV.offers;
  const ready = list.filter((o) => o.visible && o.kind === 'spectacle' && !o.todo.includes('prix'));
  box.innerHTML = `<div class="alert info">Ce que vous saisissez ici sert à la fois à la fiche du site, au créateur de devis et aux contrats. Les prix ne sont jamais affichés : ils servent seulement à calculer la fourchette.
      <br><b>${ready.length}</b> spectacle(s) sur ${list.filter((o) => o.kind === 'spectacle').length} ont un prix : les autres affichent « Prix sur mesure » dans le devis.</div>
    <div class="toolbar"><input type="search" id="q" placeholder="Rechercher une prestation"><button class="btn small" type="button" id="prixListe">Changer plusieurs prix</button><button class="btn small" type="button" id="newGear">+ Matériel à louer</button><select id="fk"><option value="">Toutes</option><option value="todo">À compléter</option><option value="masque">Masquées</option></select></div>
    <div class="list" id="ol"></div>`;
  const render = () => {
    const q = box.querySelector('#q').value.toLowerCase(), fk = box.querySelector('#fk').value;
    box.querySelector('#ol').innerHTML = list.filter((o) => (!q || o.title.toLowerCase().includes(q)) && (!fk || (fk === 'todo' ? o.todo.length : !o.visible))).map((o) => `
      <a class="item offer-item" href="#/site/prestation/${esc(o.id)}">${o.images_site?.[0] ? `<img src="${esc(abs(o.images_site[0]))}" alt="" loading="lazy">` : '<span class="ph"></span>'}
        <div style="flex:1;min-width:0"><div class="row"><span class="t">${esc(o.title)}</span><span class="spacer"></span>${o.visible ? '' : '<span class="badge brouillon">Masquée</span>'}${o.extra.aLaUne ? '<span class="badge signe">À la une</span>' : ''}</div>
        <div class="s">${esc(KINDS[o.kind] || o.kind)} · ${esc((o.categories || []).join(', '))}</div>
        <div class="meta">${o.todo.length ? `<span class="note">À compléter : ${esc(o.todo.join(', '))}</span>` : '<span class="note ok-t">✓ Fiche complète</span>'}</div></div></a>`).join('') || '<div class="empty">Aucune prestation.</div>';
  };
  box.querySelector('#q').oninput = render; box.querySelector('#fk').onchange = render; render();
  box.querySelector('#prixListe').onclick = () => changerPrix(list);
  box.querySelector('#newGear').onclick = async () => {
    const title = prompt('Nom de l\'article (ex. « Projecteur LED PAR 18 × 10 W »)');
    if (!title?.trim()) return;
    try { const o = await api('offer_save', { title: title.trim(), kind: 'materiel', categories: ['Matériel'] }); OV = null; location.hash = `#/site/prestation/${o.id}`; } catch (e) { toast(e.message); }
  };
}

/** Vidéo publique qui renverrait vers la compagnie : chaîne, page, site, ou nom de la compagnie dans l'adresse. */
function videoWarning(url, compagnie) {
  const u = String(url || '').trim(); if (!u) return '';
  const fold = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const name = fold(String(compagnie || '').replace(/^((cie|compagnie|les|le|la|l')\s*)+/i, ''));
  if (name.length >= 4 && fold(u).includes(name)) return 'Attention : l\'adresse de la vidéo contient le nom de la compagnie, qui ne doit pas apparaître sur le site.';
  if (/(youtube\.com\/(watch\?v=|embed\/|shorts\/)|youtu\.be\/)[\w-]{11}/.test(u) || /vimeo\.com\/(video\/)?\d+/.test(u)) return '';
  return 'Attention : ce lien n\'est pas une vidéo YouTube ou Vimeo précise ; il semble pointer vers une chaîne ou une page (de compagnie ?). Il ne sera pas affiché et ne doit pas révéler la compagnie.';
}

async function viewOfferEditor(id) {
  await load();
  const app = document.getElementById('app');
  const o = OV.offers.find((x) => x.id === id);
  if (!o) { location.hash = '#/site/prestations'; return; }
  const x = o.extra; const f = {}; // valeurs modifiées
  const inp = (k, label, hint = '', type = 'text', attrs = '') => `<label class="f">${label}${hint ? `<span class="hint">${hint}</span>` : ''}<input data-k="${k}" type="${type}" value="${esc(x[k] ?? '')}" ${attrs}></label>`;
  const sel = (k, label, opts) => `<label class="f">${label}<select data-k="${k}">${Object.entries(opts).map(([v, l]) => `<option value="${v}" ${(x[k] ?? '') === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`;
  const ta = (k, label, hint = '', rows = 4, ph = '') => `<label class="f full">${label}${hint ? `<span class="hint">${hint}</span>` : ''}<textarea data-k="${k}" rows="${rows}" placeholder="${esc(ph)}">${esc(x[k] ?? '')}</textarea></label>`;
  const gear = o.kind === 'materiel';
  // Cadrage par image (object-position), rangé dans x.cadrage[src] = [horizontal %, vertical %].
  const cadOf = (src) => (x.cadrage || {})[src] || [50, 25];
  const cad = (src) => { const [h, v] = cadOf(src); const pre = { 25: 'Haut', 50: 'Centre', 85: 'Bas' };
    return `<span class="ph-cad" data-cad="${esc(src)}"><label>Cadrage vertical<select data-cadp>${Object.entries(pre).map(([p, l]) => `<option value="${p}" ${+p === v ? 'selected' : ''}>${l} (${p} %)</option>`).join('')}<option value="" ${pre[v] ? '' : 'selected'}>Autre</option></select></label>
      <label>Vertical (%)<input type="number" min="0" max="100" step="1" value="${v}" data-cadv></label><label>Horizontal (%)<input type="number" min="0" max="100" step="1" value="${h}" data-cadh></label></span>`; };
  const pos = (src) => { const [h, v] = cadOf(src); return `object-position:${h}% ${v}%`; };
  const photos = () => (x.photos || []).map((n) => `<span class="ph-item"><img src="${esc(OV.siteUrl)}/media/${esc(n)}" alt="" style="${pos('/media/' + n)}"><button class="btn small danger" type="button" data-rmph="${esc(n)}">✕</button>${cad('/media/' + n)}</span>`).join('');
  app.innerHTML = `<div class="toolbar"><a class="btn" href="#/site/prestations">← Prestations</a><h1 style="margin:0;flex:1">${esc(o.title)}</h1>
      ${o.kind === 'spectacle' ? `<a class="btn" href="${esc(OV.siteUrl)}/spectacles/${esc(o.slug)}/" target="_blank" rel="noopener">Voir sur le site ↗</a>` : ''}${gear ? `<a class="btn" href="${esc(OV.siteUrl)}/location-materiel/#${esc(o.slug)}" target="_blank" rel="noopener">Voir sur le site ↗</a>` : ''}<button class="btn primary" id="save">Enregistrer</button></div>
    ${o.todo.length ? `<div class="alert warn">À compléter : ${esc(o.todo.join(', '))}.</div>` : ''}
    ${gear ? `<details class="card" open><summary><span class="num">1</span>Fiche du matériel</summary><div class="card-body"><div class="grid">
      ${sel('siteStatus', 'Sur le site', { publie: 'Publiée', masque: 'Masquée (archivée)' })}
      ${sel('famille', 'Famille', { son: 'Son', lumiere: 'Lumière', scene: 'Scène', effets: 'Effets' })}
      ${inp('accroche', 'Accroche', 'Une phrase : « Colonne compacte au son clair, idéale pour les discours ».', 'text', 'maxlength="220"')}
      ${inp('slug', 'Adresse de la fiche', `${esc(OV.siteUrl)}/location-materiel/#${esc(o.slug)}`, 'text', `placeholder="${esc(o.slug)}"`)}
      ${ta('caracteristiques', 'Caractéristiques', 'Une par ligne : puissance, connectique, poids…', 6)}
    </div></div></details>
    <details class="card" open><summary><span class="num">2</span>Prix de location (affichés sur le site)</summary><div class="card-body"><div class="grid">
      ${inp('prixWeekend', 'Prix du week-end (€)', 'Du vendredi au lundi : le prix affiché en premier.', 'number', 'min="0" step="1"')}
      ${inp('prixSemaine', 'Prix à la semaine (€)', 'Vide : non affiché.', 'number', 'min="0" step="1"')}
      ${inp('caution', 'Caution (€)', 'Vide : non affichée.', 'number', 'min="0" step="1"')}
    </div></div></details>` : `    <details class="card" open><summary><span class="num">1</span>Présentation</summary><div class="card-body"><div class="grid">
      ${sel('siteStatus', 'Sur le site', { publie: 'Publiée', masque: 'Masquée (archivée)' })}
      <label class="check" style="align-self:end"><input type="checkbox" data-k="aLaUne" ${x.aLaUne ? 'checked' : ''}> Mettre à la une (accueil, pages saisonnières)</label>
      ${inp('accroche', 'Accroche', 'Une phrase qui donne envie : « Trois pirates maladroits embarquent le public dans une chasse au trésor burlesque ».', 'text', 'maxlength="220"')}
      ${inp('slug', 'Adresse de la fiche', `${esc(OV.siteUrl)}/spectacles/${esc(o.slug)}/`, 'text', `placeholder="${esc(o.slug)}"`)}
      ${ta('texte', 'Texte de la fiche', 'Laissez vide pour garder le texte importé du site actuel.', 8, o.summary || '')}
      ${inp('duree', 'Durée', '', 'text', 'placeholder="45 min, ou 2 × 30 min"')}
      ${inp('public', 'Public', '', 'text', 'placeholder="Tout public, dès 3 ans"')}
      ${sel('format', 'Format', { '': '—', fixe: 'Spectacle fixe', deambulation: 'Déambulation', 'les-deux': 'Fixe ou déambulation' })}
      ${sel('lieu', 'Lieu', { '': '—', interieur: 'Intérieur', exterieur: 'Extérieur', 'les-deux': 'Intérieur ou extérieur' })}
      ${inp('jauge', 'Jauge', '', 'text', 'placeholder="jusqu\'à 300 personnes"')}
      ${inp('nbArtistes', 'Artistes sur scène')}
      ${inp('compagnie', 'Compagnie', 'Usage interne : jamais affiché sur le site.')}
      ${sel('production', 'Rôle de CREANYX', { '': '—', production: 'Production CREANYX', diffusion: 'Diffusion' })}
      ${ta('besoins', 'Besoins techniques', 'Espace de jeu, électricité, loge, montage…', 4)}
    </div></div></details>
    <details class="card" open><summary><span class="num">2</span>Prix et équipe (jamais affichés, servent au devis)</summary><div class="card-body"><div class="grid">
      ${inp('prix1', '1re représentation (€)', '', 'number', 'min="0" step="1"')}
      ${inp('prixRepSupp', 'Représentation supplémentaire le même jour (€)', '', 'number', 'min="0" step="1"')}
      ${inp('prixJourSupp', 'Jour supplémentaire (€)', 'Vide : même prix que la 1re représentation.', 'number', 'min="0" step="1"')}
      ${inp('personnes', 'Personnes en tournée', 'Artistes et techniciens : sert aux repas et à l\'hébergement.', 'number', 'min="0" step="1"')}
      ${inp('vehicules', 'Véhicules', 'Vide : 1 véhicule.', 'number', 'min="0" step="1"')}
      <div class="f ac-wrap"><span>Ville de départ</span><input id="vd" value="${esc(x.villeDepart || '')}" placeholder="Commune (vide : ${esc(OV.settings.baseNom)})" autocomplete="off"><ul class="ac-pop" hidden></ul></div>
      <p class="note full">${esc(OV.company.mentionTVA)}</p>
    </div><div class="row"><button class="btn small" type="button" id="sim">Simuler un devis</button><span class="note" id="simR"></span></div></div></details>`}
    <details class="card" open><summary><span class="num">3</span>Photos, vidéo et visuels</summary><div class="card-body"><div class="grid">
      ${sel('visuel', 'Type de visuels', { '': 'À préciser', photo: 'Photos réelles', illustration: 'Visuels d\'illustration (IA, graphisme) : mention discrète affichée' })}
      <div class="f"><span id="coulL">Couleur de l'affiche</span><div class="row"><input type="color" id="coul" aria-labelledby="coulL" value="${esc(x.couleur || o.couleur)}"><button class="btn small" type="button" id="coulAuto" ${x.couleur ? '' : 'hidden'}>Reprendre la couleur de la photo</button></div><span class="note">Fond du titre sur le site. Choisissez une couleur foncée : le titre est écrit en blanc.</span></div>
      ${inp('video', 'Vidéo YouTube ou Vimeo', 'Chargée seulement au clic du visiteur.', 'url', 'placeholder="https://www.youtube.com/watch?v=…"')}
      <div class="f full"><span>Photos envoyées (affichées en premier)</span><div class="ph-list">${photos()}</div><div class="row"><button class="btn small" type="button" id="addPh">+ Envoyer une photo</button></div></div>
      <div class="f full"><span>Images importées du site actuel</span><div class="ph-list">${(o.images_site || []).filter((s) => !(x.photos || []).some((n) => s.endsWith(n))).map((s) => `<span class="ph-item"><img src="${esc(abs(s))}" alt="" style="${pos(s)}">${cad(s)}</span>`).join('') || '<span class="note">Aucune</span>'}</div></div>
    </div></div></details>`;
  const set = (k, v) => { f[k] = v; x[k] = v; app.querySelector('#save').classList.add('gold'); };
  app.querySelectorAll('[data-k]').forEach((el) => el.addEventListener(el.type === 'checkbox' || el.tagName === 'SELECT' ? 'change' : 'input', () => set(el.dataset.k, el.type === 'checkbox' ? el.checked : el.value)));
  if (!gear) {
  const coul = app.querySelector('#coul'), auto = app.querySelector('#coulAuto');
  coul.onchange = () => { set('couleur', coul.value); auto.hidden = false; };
  auto.onclick = () => { set('couleur', ''); auto.hidden = true; toast('Enregistrez : l\'affiche reprend la couleur de la photo.'); };
  // Ville de départ
  const vd = app.querySelector('#vd'), pop = app.querySelector('.ac-pop');
  const search = debounce(async () => {
    if (vd.value.trim().length < 2) { pop.hidden = true; return; }
    const L = await api('site_communes', { q: vd.value });
    pop.innerHTML = L.map((c) => `<li data-c="${esc(c.code)}" data-n="${esc(c.nom)}">${esc(c.nom)} <span class="note">${esc(c.dep)}</span></li>`).join(''); pop.hidden = !L.length;
  }, 200);
  vd.addEventListener('input', () => { if (!vd.value.trim()) set('villeDepartCode', ''); search(); });
  pop.addEventListener('mousedown', (e) => { const li = e.target.closest('li'); if (!li) return; e.preventDefault(); vd.value = li.dataset.n; set('villeDepartCode', li.dataset.c); pop.hidden = true; });
  vd.addEventListener('blur', () => setTimeout(() => { pop.hidden = true; }, 150));
  }
  // Photos
  app.querySelector('#addPh').onclick = () => uploadImage((src) => { set('photos', [...(x.photos || []), src.replace('/media/', '')]); app.querySelector('.ph-list').innerHTML = photos(); bindPh(); });
  const bindPh = () => app.querySelectorAll('[data-rmph]').forEach((b) => b.onclick = () => { set('photos', (x.photos || []).filter((n) => n !== b.dataset.rmph)); app.querySelector('.ph-list').innerHTML = photos(); bindPh(); });
  bindPh();
  // Cadrage : un choix prédéfini remplit le champ vertical ; les champs mettent à jour l'aperçu.
  app.addEventListener('input', (e) => {
    const w = e.target.closest('[data-cad]'); if (!w) return;
    const sel = w.querySelector('[data-cadp]'), vi = w.querySelector('[data-cadv]'), hi = w.querySelector('[data-cadh]');
    if (e.target === sel && sel.value !== '') vi.value = sel.value;
    const cl = (el) => Math.max(0, Math.min(100, Math.round(+el.value || 0)));
    const v = vi.value === '' ? 25 : cl(vi), h = hi.value === '' ? 50 : cl(hi);
    if (e.target !== sel) sel.value = ['25', '50', '85'].includes(String(v)) ? String(v) : '';
    const c = { ...(x.cadrage || {}) }; if (v === 25 && h === 50) delete c[w.dataset.cad]; else c[w.dataset.cad] = [h, v];
    set('cadrage', c); w.parentElement.querySelector('img').style.objectPosition = `${h}% ${v}%`;
  });
  app.querySelector('#save').onclick = async () => {
    const vw = videoWarning(f.video ?? x.video, f.compagnie ?? x.compagnie);
    if (vw && !confirm(`${vw}\n\nEnregistrer quand même ?`)) return;
    try {
      const r = await api('site_offer_save', { id, fields: f });
      Object.assign(o, r); Object.keys(f).forEach((k) => delete f[k]); OV = null; toast('Fiche enregistrée'); viewOfferEditor(id);
    } catch (e) { toast(e.message); }
  };
  if (!gear) app.querySelector('#sim').onclick = () => simulate(o);
}

function simulate(o) {
  modal(`<h3>Simuler un devis</h3><p class="note">Avec les prix enregistrés (enregistrez la fiche avant).</p>
    <div class="grid"><div class="f ac-wrap full"><span>Commune</span><input id="sc" autocomplete="off" placeholder="Ex. Vannes"><ul class="ac-pop" hidden></ul></div>
    <label class="f">Représentations par jour<input id="sr" type="number" value="1" min="1" max="6"></label><label class="f">Jours<input id="sj" type="number" value="1" min="1" max="7"></label>
    <label class="check"><input type="checkbox" id="srf"> Repas fournis</label><label class="check"><input type="checkbox" id="shf"> Hébergement fourni</label></div>
    <div id="sres" style="margin-top:12px"></div><div class="row" style="justify-content:flex-end"><button class="btn" data-close>Fermer</button></div>`, (m) => {
    const sc = m.querySelector('#sc'), pop = m.querySelector('.ac-pop'); let code = '';
    const run = async () => {
      if (!code) return;
      const e = await api('site_estimate', { items: [{ id: o.id, reps: +m.querySelector('#sr').value }], jours: +m.querySelector('#sj').value, commune: code, repasFournis: m.querySelector('#srf').checked, hebergementFourni: m.querySelector('#shf').checked });
      const l = e.lignes[0] || {};
      m.querySelector('#sres').innerHTML = `<table class="sim"><tr><td>Spectacle</td><td>${euros(l.prix)}</td></tr><tr><td>Voyages (${l.distance ?? '—'} km aller)</td><td>${euros(l.voyage)}</td></tr><tr><td>Repas</td><td>${euros(l.repas)}</td></tr><tr><td>Hébergement</td><td>${euros(l.hebergement)}</td></tr>
        <tr><th>Fourchette affichée</th><th>${e.bas ? `${euros(e.bas)} – ${euros(e.haut)}` : '« Prix sur mesure »'}</th></tr></table>${e.manque.length ? `<p class="alert warn">Manque : ${esc(e.manque.join(', '))}</p>` : ''}`;
    };
    const search = debounce(async () => {
      const L = await api('site_communes', { q: sc.value });
      pop.innerHTML = L.map((c) => `<li data-c="${esc(c.code)}" data-n="${esc(c.nom)}">${esc(c.nom)} <span class="note">${esc(c.dep)}</span></li>`).join(''); pop.hidden = !L.length;
    }, 200);
    sc.oninput = search;
    pop.addEventListener('mousedown', (e) => { const li = e.target.closest('li'); if (!li) return; e.preventDefault(); sc.value = li.dataset.n; code = li.dataset.c; pop.hidden = true; run(); });
    m.querySelectorAll('#sr,#sj,#srf,#shf').forEach((el) => el.onchange = run);
  });
}

// ------------------------------------------------------------ statistiques

async function tabStats(box, days = 30) {
  const S = await api('site_stats', { days });
  const max = Math.max(1, ...S.jours.map((d) => +d.n));
  const all = []; for (let t = new Date(S.depuis); t <= new Date(); t.setDate(t.getDate() + 1)) all.push(t.toISOString().slice(0, 10));
  const byDay = Object.fromEntries(S.jours.map((d) => [d.day, +d.n]));
  box.innerHTML = `<div class="toolbar"><p class="note" style="flex:1;margin:0">Pages vues, sans cookie ni adresse IP (robots exclus). Les demandes de devis et leur origine sont dans Affaires, étape Contact.</p>
      <select id="days">${[30, 90, 365].map((d) => `<option value="${d}" ${d === days ? 'selected' : ''}>${d} derniers jours</option>`).join('')}</select></div>
    <div class="kpis"><div><b>${S.total}</b><span>pages vues</span></div><div><b>${S.demandes}</b><span>demandes reçues par le site</span></div><div><b>${S.total ? (100 * S.demandes / S.total).toFixed(1).replace('.', ',') : '0'} %</b><span>demandes / pages vues</span></div></div>
    <div class="card"><div class="card-body" style="padding-top:14px"><div class="bars">${all.map((d) => `<span title="${d} : ${byDay[d] || 0}" style="height:${Math.round(100 * (byDay[d] || 0) / max)}%"></span>`).join('')}</div></div></div>
    <div class="card"><div class="card-body" style="padding-top:14px"><h3>Créateur de devis</h3>${tbl(S.devis, 'etape')}<p class="note">Du devis ouvert à la demande envoyée. L'étape où le nombre chute est celle à améliorer.</p></div></div>
    <div class="grid"><div class="card"><div class="card-body" style="padding-top:14px"><h3>Pages les plus vues</h3>${tbl(S.pages, 'path')}</div></div>
    <div class="card"><div class="card-body" style="padding-top:14px"><h3>D'où viennent les visiteurs</h3>${tbl(S.sources, 'ref') || '<p class="note">Accès direct uniquement pour l\'instant.</p>'}<p class="note">« campagne:… » : visites arrivées par un lien de mailing marqué ?c=…</p></div></div></div>
    <p class="note">Pour les mots-clés tapés dans Google, utilisez Google Search Console (gratuit).</p>`;
  box.querySelector('#days').onchange = (e) => tabStats(box, +e.target.value);
}
const tbl = (rows, k) => (rows.length ? `<table class="sim">${rows.map((r) => `<tr><td>${esc(r[k])}</td><td style="text-align:right">${r.n}</td></tr>`).join('')}</table>` : '');

// ------------------------------------------------------------ réglages

function tabSettings(box) {
  const S = OV.settings;
  const num = (k, l, h = '', step = '0.01') => `<label class="f">${l}${h ? `<span class="hint">${h}</span>` : ''}<input data-s="${k}" type="number" min="0" step="${step}" value="${esc(S[k])}"></label>`;
  const txt = (k, l, h = '', type = 'text') => `<label class="f">${l}${h ? `<span class="hint">${h}</span>` : ''}<input data-s="${k}" type="${type}" value="${esc(S[k])}"></label>`;
  const vhrMissing = ['kmTarif', 'repasPrix', 'nuitPrix'].filter((k) => S[k] === '' || S[k] == null);
  box.innerHTML = `${vhrMissing.length ? '<div class="alert warn">Frais de voyage, repas ou hébergement non renseignés : la fourchette du créateur de devis ne les comprend pas tant qu\'ils manquent.</div>' : ''}
    <details class="card" open><summary><span class="num">1</span>Créateur de devis : voyages, hébergement, repas</summary><div class="card-body"><div class="grid">
      ${num('kmTarif', 'Tarif au kilomètre (€)', 'Par véhicule, appliqué à l\'aller-retour.')}${num('coefRoute', 'Coefficient route', 'Distance réelle ≈ vol d\'oiseau × coefficient (1,25 en général).')}
      ${num('repasPrix', 'Prix d\'un repas (€)')}${num('repasParJour', 'Repas par personne et par jour', '', '1')}
      ${num('nuitPrix', 'Prix d\'une nuit par personne (€)')}${num('seuilNuitKm', 'Nuit sur place au-delà de (km)', 'Distance aller au-delà de laquelle l\'équipe dort sur place.', '1')}
      ${num('margePct', 'Marge de la fourchette (%)', 'Fourchette haute = basse + ce pourcentage (péages, trajets réels…).', '1')}
      ${txt('delaiReponse', 'Délai de réponse annoncé', 'Ex. « 48 heures », « 2 jours ouvrés ».')}
      ${num('relanceDemandesH', 'Rappel sur l\'accueil après (heures)', 'Une demande non traitée au-delà de ce délai passe en « Urgent ».', '1')}
      <p class="note full">Départ par défaut des trajets : ${esc(S.baseNom)} (siège). Chaque fiche peut avoir sa propre ville de départ.</p>
      ${num('livraisonKm', 'Livraison de matériel : € par km', 'Compté sur tous les trajets depuis le dépôt : 4 sans technicien (livraison puis reprise), 2 avec.')}${num('livraisonMin', 'Livraison de matériel : minimum (€)', '', '1')}
      ${txt('depotCommune', 'Dépôt du matériel : code INSEE de la commune', 'Point de départ des livraisons (91016 = Angerville).')}
    </div></div></details>
    <details class="card"><summary><span class="num">2</span>Coordonnées et réseaux</summary><div class="card-body"><div class="grid">
      ${txt('telephone', 'Téléphone affiché', '', 'tel')}${txt('email', 'E-mail affiché', `Vide : ${esc(OV.company.email || 'contact@creanyx.fr')}`, 'email')}
      ${txt('emailDemandes', 'E-mail qui reçoit les demandes', 'Vide : l\'e-mail de notification des réglages.', 'email')}
      ${txt('instagram', 'Instagram', '', 'url')}${txt('facebook', 'Facebook', '', 'url')}${txt('youtube', 'YouTube', '', 'url')}${txt('linkedin', 'LinkedIn', '', 'url')}${txt('pinterest', 'Pinterest', '', 'url')}
      ${txt('googleFiche', 'Fiche Google (lien public)', 'Relie le site à la fiche Google.', 'url')}${txt('googleAvis', 'Lien « Laisser un avis Google »', 'Affiché dans le pied de page.', 'url')}
    </div></div></details>
    <details class="card"><summary><span class="num">3</span>Offres</summary><div class="card-body"><div class="grid">
      ${num('commissionProduction', 'Taux de la production d\'artistes (%)', 'Affiché sur la page Production d\'artistes.', '0.5')}
      ${num('costumesPrixDes', 'Location de costumes : prix « à partir de » (€)', 'Seul prix public du site.')}${txt('costumesNbReferences', 'Nombre de références de costumes')}${txt('depotNom', 'Commune du dépôt de costumes')}
    </div></div></details>
    <details class="card"><summary><span class="num">4</span>Mentions légales et référencement</summary><div class="card-body"><div class="grid">
      ${txt('pinterestVerif', 'Code de vérification Pinterest', 'Valeur de content="…" de la balise p:domain_verify donnée par Pinterest.')}
      <label class="f">Capital social (mentions légales)<input data-s="capitalSocial" value="${esc(S.capitalSocial || '')}" placeholder="ex. 1 000 €"></label>
      <label class="f full">Hébergeur<input data-s="hebergeur" value="${esc(S.hebergeur)}"></label>
      <label class="f full">Médiateur de la consommation<span class="hint">Obligatoire si vous vendez à des particuliers (location de costumes, mariages).</span><input data-s="mediateur" value="${esc(S.mediateur)}"></label>
      <label class="check full"><input type="checkbox" data-s="noindex" ${S.noindex ? 'checked' : ''}> Masquer le site aux moteurs de recherche (préproduction)</label>
      <label class="f full">Adresse du site<span class="hint">Sert aux liens d'aperçu de l'outil.</span><input id="surl" value="${esc(OV.siteUrl)}"></label>
      <p class="note full">Identité, SIRET et licences : repris des réglages des contrats (Réglages → Général).</p>
    </div></div></details>
    <div class="row"><button class="btn primary" id="saveS">Enregistrer les réglages</button></div>
    <h3 class="site-group">Contenus repris du site actuel</h3>
    <div class="card"><div class="card-body" style="padding-top:14px"><p class="note">Dernier import des prestations : ${OV.lastImport ? new Date(OV.lastImport).toLocaleString('fr-FR') : 'jamais'} · ${OV.media} image(s) copiée(s) dans l'outil.</p>
      <div class="row"><button class="btn" id="imp">Importer les prestations de WordPress</button><button class="btn" id="med">Copier les images de WordPress</button></div>
      <p class="note">À refaire juste avant la mise en ligne : après la suppression de WordPress, seules les images copiées restent disponibles.</p></div></div>`;
  const changed = {};
  box.querySelectorAll('[data-s]').forEach((el) => el.addEventListener(el.type === 'checkbox' ? 'change' : 'input', () => { changed[el.dataset.s] = el.type === 'checkbox' ? el.checked : el.value; box.querySelector('#saveS').classList.add('gold'); }));
  box.querySelector('#saveS').onclick = async () => {
    try {
      OV.settings = await api('site_settings_save', { settings: changed });
      const u = box.querySelector('#surl').value.trim(); if (u && u !== OV.siteUrl) OV.siteUrl = await api('site_url_save', { url: u });
      toast('Réglages enregistrés'); box.querySelector('#saveS').classList.remove('gold');
    } catch (e) { toast(e.message); }
  };
  box.querySelector('#imp').onclick = async (e) => { e.target.disabled = true; try { const r = await api('site_import'); toast(`${r.added} ajoutée(s), ${r.updated} mise(s) à jour`); await load(true); tabSettings(box); } catch (err) { toast(err.message); e.target.disabled = false; } };
  box.querySelector('#med').onclick = async (e) => {
    e.target.disabled = true; e.target.textContent = 'Copie en cours (jusqu\'à quelques minutes)…';
    try { const r = await api('site_media_import'); toast(`${r.copiees} image(s) copiée(s)${r.echecs ? `, ${r.echecs} introuvable(s)` : ''}`); await load(true); tabSettings(box); } catch (err) { toast(err.message); e.target.disabled = false; }
  };
}
