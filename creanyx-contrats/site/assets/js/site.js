// CREANYX – comportements du site public (sans cookie : la sélection et le code de campagne restent dans ce navigateur).
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const euros = (v) => (v == null ? '—' : new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(v).replace(/\s/g, '\u00a0') + '\u00a0€');
  const store = {
    get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } }, // navigation privée : rien n'est gardé
  };

  // ---------- code de campagne (?c=…) gardé le temps de la visite
  const qs = new URLSearchParams(location.search);
  if (/^[a-z0-9-]{2,40}$/i.test(qs.get('c') || '')) try { sessionStorage.setItem('crx_c', qs.get('c').toLowerCase()); } catch { /* */ }
  const campaign = () => { try { return sessionStorage.getItem('crx_c') || ''; } catch { return ''; } };

  // ---------- devis commencé, gardé dans ce navigateur
  const DEVIS = 'crx_devis';
  const oublier = () => { try { localStorage.removeItem(DEVIS); } catch { /* */ } document.documentElement.classList.remove('devis-en-cours'); };
  $('[data-oublier]')?.addEventListener('click', oublier);

  // ---------- toast
  let toastT;
  function toast(html) {
    const t = $('.toast'); if (!t) return;
    t.innerHTML = html; t.hidden = false; clearTimeout(toastT);
    toastT = setTimeout(() => { t.hidden = true; }, 3800);
  }

  // ---------- menu : en plein écran sur téléphone ; ce qui est derrière ne reçoit plus ni toucher ni tabulation
  const burger = $('.burger'), menu = $('#menu'), tete = $('.site-header');
  if (burger) {
    const placer = () => { menu.style.top = `${tete.getBoundingClientRect().bottom}px`; }; // sous la barre, même quand le rappel du devis la repousse
    $('[data-oublier]')?.addEventListener('click', placer);
    const ouvrir = (on) => {
      menu.classList.toggle('open', on); tete.classList.toggle('menu-ouvert', on); placer();
      burger.setAttribute('aria-expanded', String(on)); burger.setAttribute('aria-label', on ? 'Fermer le menu' : 'Ouvrir le menu');
      document.body.style.overflow = on ? 'hidden' : '';
      $$('main, footer, .colle').forEach((n) => { n.inert = on; });
    };
    burger.addEventListener('click', () => ouvrir(!menu.classList.contains('open')));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && menu.classList.contains('open')) { ouvrir(false); burger.focus(); } });
    menu.addEventListener('click', (e) => {
      const b = e.target.closest('.sub-btn');
      if (b) b.setAttribute('aria-expanded', String(b.getAttribute('aria-expanded') !== 'true'));
      else if (e.target.closest('a')) ouvrir(false); // lien vers un endroit de la même page
    });
  }

  // ---------- barre du bas : cachée tant que le même geste est possible à l'écran
  const colle = $('[data-colle]');
  if (colle) {
    const vus = new Set();
    const io = new IntersectionObserver((es) => { es.forEach((e) => (e.isIntersecting ? vus.add(e.target) : vus.delete(e.target))); colle.classList.toggle('la', !vus.size); });
    $$('main .btn-gold, main form, .site-footer').forEach((n) => io.observe(n));
  }

  // ---------- grilles d'affiches : sur téléphone, la dernière d'une liste impaire prend toute la largeur
  const finir = (cartes) => {
    const vues = cartes.filter((c) => !c.hidden);
    cartes.forEach((c) => c.classList.toggle('large', vues.length % 2 === 1 && c === vues[vues.length - 1]));
    return vues.length;
  };

  // ---------- ma sélection
  const SEL = 'crx_selection';
  const sel = () => store.get(SEL, []).filter((x) => x && x.slug);
  function refreshSel() {
    const list = sel(), slugs = new Set(list.map((x) => x.slug));
    $$('[data-sel-count]').forEach((n) => { n.textContent = list.length; n.hidden = !list.length; });
    $$('.sel-link').forEach((n) => { n.hidden = !list.length; });
    $$('.sel-btn[data-sel]').forEach((b) => {
      const on = slugs.has(b.dataset.sel); b.setAttribute('aria-pressed', String(on));
      const lab = $('span', b); if (lab) lab.textContent = on ? 'Dans ma sélection' : 'Ajouter à ma sélection';
    });
    const box = $('[data-selection]');
    if (box) {
      const cartes = $$('[data-slug]', box); cartes.forEach((c) => { c.hidden = !slugs.has(c.dataset.slug); }); finir(cartes);
      $('[data-sel-empty]').hidden = !!list.length; $('[data-sel-actions]').hidden = !list.length;
    }
  }
  document.addEventListener('click', (ev) => {
    const b = ev.target.closest('.sel-btn[data-sel]');
    if (b) {
      const list = sel(), i = list.findIndex((x) => x.slug === b.dataset.sel);
      if (i >= 0) { list.splice(i, 1); toast('Retiré de votre sélection'); }
      else { list.push({ slug: b.dataset.sel, title: b.dataset.title }); toast(`Ajouté à votre sélection <a href="/ma-selection/">Voir</a>`); }
      store.set(SEL, list); refreshSel();
    }
    if (ev.target.closest('[data-sel-clear]')) { store.set(SEL, []); refreshSel(); }
    if (ev.target.closest('[data-print]')) window.print();
  });
  refreshSel();

  // ---------- filtres du catalogue
  const sansAccent = (t) => t.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  const filters = $('[data-filters]');
  if (filters) {
    const grille = filters.nextElementSibling, cards = $$('.offer-card', grille), plus = $('.chip-plein', filters), themes = $$('.chip[data-theme]', filters), nb = $('[data-count]', filters);
    const q = $('[data-q]', filters), fmt = $('[data-format]', filters), lieu = $('[data-lieu]', filters);
    let theme = themes.find((c) => c.getAttribute('aria-pressed') === 'true')?.dataset.theme || '';
    const apply = () => {
      const words = sansAccent(q.value).split(/\s+/).filter(Boolean);
      cards.forEach((c) => {
        const hay = sansAccent(c.dataset.search);
        c.hidden = !((!theme || c.dataset.themes.split(' ').includes(theme))
          && (!fmt.value || c.dataset.format === fmt.value || c.dataset.format === 'les-deux')
          && (!lieu.value || c.dataset.lieu === lieu.value || c.dataset.lieu === 'les-deux')
          && words.every((w) => hay.includes(w)));
      });
      const n = finir(cards);
      nb.textContent = `${n} spectacle${n > 1 ? 's' : ''}`; nb.classList.toggle('sr', n === cards.length);
      $('[data-empty]', filters.parentElement).hidden = n > 0;
    };
    themes.forEach((c) => c.addEventListener('click', () => {
      theme = theme === c.dataset.theme ? '' : c.dataset.theme; themes.forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.theme === theme)));
      const u = new URL(location.href); theme ? u.searchParams.set('theme', theme) : u.searchParams.delete('theme'); history.replaceState(null, '', u);
      apply();
    }));
    plus.addEventListener('click', () => { const on = plus.getAttribute('aria-expanded') !== 'true'; plus.setAttribute('aria-expanded', String(on)); $('#filtres').hidden = !on; if (on) q.focus(); });
    [q, fmt, lieu].forEach((el) => el.addEventListener('input', apply));
    themes.find((c) => c.dataset.theme === theme)?.scrollIntoView({ block: 'nearest', inline: 'center' });
    apply();
  }

  // ---------- filtres du matériel à louer
  const gear = $('[data-gear]');
  if (gear) $$('.chip', gear).forEach((c) => c.addEventListener('click', () => {
    $$('.chip', gear).forEach((x) => x.setAttribute('aria-pressed', String(x === c)));
    $$('.gear-card', gear).forEach((g) => { g.hidden = !!c.dataset.fam && g.dataset.fam !== c.dataset.fam; });
  }));

  const gq = $('[data-gear-quote]');
  if (gq) {
    const inp = $('[name=gqCommune]', gq), tech = $('[name=gqTech]', gq), out = $('.gq-out', gq), list = $('#gq-list', gq);
    const eur = (v) => Math.round(v).toLocaleString('fr-FR') + ' €';
    let found = [], t;
    const run = async () => {
      const c = found.find((x) => `${x.nom} (${x.dep})` === inp.value);
      if (!c) { out.innerHTML = ''; return; }
      try {
        const q = (await post('/api/livraison', { commune: c.code, technicien: tech.checked })).livraison;
        let h = `<p class="gq-dist">${esc(q.commune)} : environ ${q.distance} km de route depuis ${esc(q.depot)}.</p><ul class="gq-lines"><li><span>Livraison et reprise${q.technicien ? ' (avec le technicien)' : ''}</span><b>${eur(q.livraison)}</b></li>`;
        if (q.technicien) h += `<li><span>Technicien : 1 cachet par jour</span><b>${eur(q.technicien.cachet)}</b></li><li><span>Repas du technicien</span><b>${eur(q.technicien.repas)}</b></li>`
          + (q.technicien.nuit ? `<li><span>Nuit sur place</span><b>${eur(q.technicien.nuit)}</b></li>` : '');
        out.innerHTML = h + `<li class="gq-total"><span>Total, hors location du matériel</span><b>${eur(q.total)}</b></li></ul><p class="gq-note">Estimation pour un jour d'événement, confirmée dans notre réponse.</p>`;
      } catch (e) { out.textContent = e.message; }
    };
    inp.addEventListener('input', () => {
      clearTimeout(t);
      if (found.some((x) => `${x.nom} (${x.dep})` === inp.value)) { run(); return; }
      t = setTimeout(async () => {
        if (inp.value.trim().length < 2) return;
        try { found = (await (await fetch('/api/communes?q=' + encodeURIComponent(inp.value.trim()))).json()).communes || []; } catch { found = []; }
        list.innerHTML = found.map((x) => `<option value="${esc(x.nom)} (${esc(x.dep)})">`).join('');
      }, 200);
    });
    tech.addEventListener('change', run);
  }

  // ---------- production : part de l'artiste, commission déduite ; le curseur et le nombre tapé se suivent
  const part = $('[data-part]');
  if (part) {
    const [prix, curseur] = $$('input', part), lire = () => +prix.value.replace(/\D/g, '');
    const calcul = (n) => {
      const nous = Math.round(n * part.dataset.part / 100);
      $('[data-nous]', part).textContent = euros(nous); $('[data-vous]', part).textContent = euros(n - nous);
      curseur.style.setProperty('--p', (curseur.value - curseur.min) / (curseur.max - curseur.min));
    };
    prix.addEventListener('input', () => { curseur.value = lire(); calcul(lire()); });
    prix.addEventListener('change', () => { prix.value = lire().toLocaleString('fr-FR'); });
    curseur.addEventListener('input', () => { prix.value = (+curseur.value).toLocaleString('fr-FR'); calcul(+curseur.value); });
  }

  // ---------- test à questions : la première réponse dont toutes les conditions sont remplies ; rien tant qu'il manque une réponse
  $$('[data-test]').forEach((test) => {
    const reps = $$('[data-si]', test), nb = $$('fieldset', test).length;
    const montre = () => {
      const choix = Object.fromEntries(new FormData(test)), fini = Object.keys(choix).length === nb;
      const bon = fini && reps.find((r) => [...r.dataset.si.matchAll(/(\d+)=(\d+)/g)].every(([, q, c]) => choix['q' + q] === c));
      reps.forEach((r) => { r.hidden = r !== bon; });
    };
    test.addEventListener('change', montre); test.addEventListener('submit', (ev) => ev.preventDefault()); montre();
  });

  // ---------- vidéos chargées au clic
  document.addEventListener('click', (ev) => {
    const btn = ev.target.closest('.video-btn'); if (!btn) return;
    const box = btn.parentElement, f = document.createElement('iframe');
    f.src = box.dataset.video; f.title = box.dataset.title || 'Vidéo';
    f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen'; f.allowFullscreen = true;
    box.innerHTML = ''; box.appendChild(f);
  });

  // ---------- agrandissement des images
  document.addEventListener('click', (ev) => {
    const a = ev.target.closest('[data-lightbox]'); if (!a) return;
    ev.preventDefault();
    const d = document.createElement('dialog'); d.className = 'lightbox'; d.setAttribute('aria-label', 'Image agrandie');
    d.innerHTML = `<img src="${esc(a.getAttribute('href'))}" alt=""><button type="button" class="ico-btn" aria-label="Fermer"><svg class="ico" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg></button>`;
    d.addEventListener('click', () => d.close()); d.addEventListener('close', () => d.remove());
    document.body.appendChild(d); d.showModal();
  });

  // ---------- envoi des formulaires
  async function post(url, data) {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    let j = {}; try { j = await r.json(); } catch { /* */ }
    if (!r.ok || !j.ok) throw new Error(j.error || 'Envoi impossible pour le moment. Réessayez ou écrivez-nous.');
    return j;
  }
  $$('form[data-form="contact"]').forEach((f) => f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const msg = $('.form-msg', f), btn = $('button[type=submit]', f);
    if (!f.checkValidity()) { msg.className = 'form-msg err'; msg.textContent = 'Merci de remplir les champs marqués d\'un astérisque (*).'; f.reportValidity(); return; }
    const data = Object.fromEntries(new FormData(f)); data.campagne = campaign();
    btn.disabled = true; msg.className = 'form-msg'; msg.textContent = 'Envoi…';
    try { await post('/api/contact', data); f.reset(); msg.className = 'form-msg ok'; msg.textContent = 'Merci ! Votre message est bien parti. Un accusé de réception vous a été envoyé par e-mail.'; }
    catch (e) { msg.className = 'form-msg err'; msg.textContent = e.message; }
    finally { btn.disabled = false; }
  }));

  // ---------- commune : la liste se complète à la frappe ; ville tapée sans rien choisir, la première est retenue
  function villes(inp, change = () => {}) {
    const ul = inp.closest('.ac').appendChild(document.createElement('ul'));
    Object.entries({ id: 'villes', class: 'ac-list', role: 'listbox', 'aria-label': 'Communes trouvées', hidden: '' }).forEach(([k, v]) => ul.setAttribute(k, v));
    Object.entries({ role: 'combobox', 'aria-expanded': 'false', 'aria-autocomplete': 'list', 'aria-controls': 'villes' }).forEach(([k, v]) => inp.setAttribute(k, v));
    let liste = [], pour = null, choix = null, actif = -1, t;
    const fermer = () => { ul.hidden = true; actif = -1; inp.setAttribute('aria-expanded', 'false'); inp.removeAttribute('aria-activedescendant'); };
    const prendre = (c) => { choix = c; inp.value = `${c.nom} (${c.dep})`; fermer(); change(c); };
    const chercher = async () => {
      const q = inp.value.trim(); let r = [];
      if (q.length > 1) try { r = (await (await fetch('/api/communes?q=' + encodeURIComponent(q))).json()).communes || []; } catch { /* hors ligne : aucune commune */ }
      if (q === inp.value.trim()) { liste = r; pour = q; } // une réponse en retard ne remplace pas la suivante
    };
    inp.addEventListener('input', () => {
      choix = null; change(null); clearTimeout(t);
      if (inp.value.trim().length < 2) { fermer(); return; }
      t = setTimeout(async () => {
        await chercher(); if (choix || pour !== inp.value.trim() || document.activeElement !== inp) return;
        ul.innerHTML = liste.map((c, i) => `<li role="option" id="ville-${i}" aria-selected="false" data-i="${i}">${esc(c.nom)} (${esc(c.dep)})</li>`).join('') || '<li aria-disabled="true">Aucune commune trouvée</li>';
        ul.hidden = false; actif = -1; inp.setAttribute('aria-expanded', 'true');
      }, 80);
    });
    inp.addEventListener('keydown', (e) => {
      if (ul.hidden || !liste.length) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); actif = (actif + (e.key === 'ArrowDown' ? 1 : actif < 0 ? 0 : -1) + liste.length) % liste.length;
        $$('li', ul).forEach((li, i) => li.setAttribute('aria-selected', String(i === actif))); inp.setAttribute('aria-activedescendant', 'ville-' + actif);
      } else if (e.key === 'Enter' && actif >= 0) { e.preventDefault(); prendre(liste[actif]); } else if (e.key === 'Escape') fermer();
    });
    ul.addEventListener('mousedown', (e) => { e.preventDefault(); const li = e.target.closest('li[data-i]'); if (li) prendre(liste[+li.dataset.i]); });
    const valeur = async () => {
      if (!choix) { clearTimeout(t); if (pour !== inp.value.trim()) await chercher(); if (!choix && liste.length) prendre(liste[0]); fermer(); }
      return choix;
    };
    inp.addEventListener('blur', valeur);
    return { valeur, mettre: (c) => { choix = c; inp.value = c ? `${c.nom} (${c.dep})` : ''; } };
  }

  // ---------- fiche : la commune est retrouvée avant de partir vers le prix
  const prixForm = $('form[data-prix]');
  if (prixForm) {
    const v = villes($('[name=commune]', prixForm));
    prixForm.addEventListener('submit', async (e) => { e.preventDefault(); await v.valeur(); prixForm.submit(); });
  }

  // ---------- créateur de devis : une question par écran ; l'adresse suit (#date, #prix), donc le bouton Retour du téléphone aussi
  const root = $('[data-devis]'), dataEl = $('#devis-data');
  if (root && dataEl) devis(JSON.parse(dataEl.textContent));

  function devis(cfg) {
    const NB = '\u00a0', ETAPES = ['', 'spectacle', 'date', 'prix', 'envoi'];
    const byId = new Map(cfg.offers.map((o) => [o.id, o]));
    const enFrance = (d, long = true) => new Date(d + 'T12:00').toLocaleDateString('fr-FR', { ...(long && { weekday: 'long' }), day: 'numeric', month: 'long', year: 'numeric' }).replace(/(\d) /, `$1${NB}`);
    const maj = (t) => t.charAt(0).toUpperCase() + t.slice(1);
    const dans = (jours) => new Date(Date.now() + jours * 864e5).toISOString().slice(0, 10), min = dans(7), max = dans(3 * 365);

    // Devis gardé dans ce navigateur (jamais les coordonnées) ; ce que demande l'adresse passe avant, puis les favoris.
    const lu = store.get(DEVIS, null), garde = Array.isArray(lu?.items) ? lu : null, s = qs.get('s'), favs = sel().map((x) => x.slug), arrive = qs.get('commune');
    const D = { items: [], commune: null, date: '', sansDate: false, jours: 1, repas: false, hebergement: false, etape: 1, ...garde };
    const pris = s ? [s] : qs.has('theme') ? [] : !garde || qs.has('selection') ? favs : null;
    D.items = pris ? cfg.offers.filter((o) => pris.includes(o.slug)).map((o) => [o.id, 1]) : D.items.filter(([id]) => byId.has(id));
    if (arrive) Object.assign(D, { commune: null, date: qs.get('date') || '', sansDate: !qs.get('date') });
    let depart = !D.items.length ? 1 : arrive ? 3 : s || qs.has('selection') ? 2 : garde ? D.etape : 1;
    let etape = 0, est = null, seq = 0, envoye = false;
    const choisi = (id) => D.items.some((x) => x[0] === id);
    const rang = (o) => (choisi(o.id) ? 0 : favs.includes(o.slug) ? 1 : o.themes.includes(qs.get('theme')) ? 2 : 3);
    cfg.offers.sort((a, b) => rang(a) - rang(b));

    // étapes comptées une fois par page ouverte, sans lien avec le visiteur ; « prix » = prix complet, voyage compris
    const vues = new Set();
    const compter = (e) => { if (!vues.has(e)) { vues.add(e); post('/api/etape', { etape: e }).catch(() => {}); } };

    const barre = (txt, n) => `<div class="d-bas"><p class="form-msg" id="msg-${n}" role="status"></p><button class="btn btn-gold" type="submit">${txt}</button></div>`;
    const tel = cfg.tel ? `tel:${cfg.tel.replace(/[^\d+]/g, '')}` : '';
    const ico = (d) => `<svg class="ico" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
    root.innerHTML = `<div class="d-haut"><button class="ico-btn" type="button" data-retour aria-label="Retour">${ico('M16 4l-8 8 8 8')}</button><span class="note" data-garde hidden>Enregistré ${matchMedia('(min-width: 600px)').matches ? 'dans ce navigateur' : 'sur ce téléphone'}</span>
        ${tel ? `<a class="ico-btn" href="${tel}" aria-label="Appeler le ${esc(cfg.tel)}">${ico('M5 3h4l2 5-3 2a13 13 0 0 0 6 6l2-3 5 2v4a2 2 0 0 1-2 2A17 17 0 0 1 3 5a2 2 0 0 1 2-2z')}<span>${esc(cfg.tel)}</span></a>` : ''}</div>
      <div class="pas" role="img"></div><div class="mini"></div>
      <form class="d-etape" novalidate><h2 tabindex="-1">Quel spectacle${NB}?</h2>
        <label class="field pick-q"><span class="sr">Rechercher un spectacle</span><input type="search" placeholder="Rechercher" data-pick-q></label>
        <div class="pick" data-pick role="group" aria-label="Spectacles">${cfg.offers.map((o) => `<label>${o.img ? `<img src="${esc(o.img)}" alt="" width="55" height="55" loading="lazy" style="object-position:${esc(o.pos)}">` : '<span class="ph"></span>'}<span>${esc(o.title)}<small>${esc(o.sous)}</small></span><input type="checkbox" value="${esc(o.id)}"${choisi(o.id) ? ' checked' : ''}></label>`).join('')}</div><p class="note" data-vide hidden>Aucun spectacle à ce nom.</p>${barre('Continuer', 1)}</form>
      <form class="d-etape" novalidate><h2 tabindex="-1">Quand et où${NB}?</h2>
        <div class="ac"><label class="field"><span>Commune</span><input name="commune" placeholder="Nom ou code postal" autocomplete="off" enterkeyhint="next"></label></div>
        <label class="field"><span>Date</span><input type="date" name="date" min="${min}" max="${max}"><small data-jour></small></label>
        <div class="checks"><label><input type="checkbox" name="sansDate"> Ma date n’est pas encore fixée</label></div>
        <details class="gear-specs"><summary>Plusieurs jours, repas, hébergement</summary><div class="form">
          <label class="field"><span>Nombre de jours</span><select name="jours">${[1, 2, 3, 4, 5, 6, 7].map((n) => `<option value="${n}">${n} jour${n > 1 ? 's' : ''}</option>`).join('')}</select></label>
          <div class="form" data-reps></div>
          <div class="checks"><label><input type="checkbox" name="repas"> Nous fournissons les repas de l’équipe</label><label><input type="checkbox" name="hebergement"> Nous fournissons l’hébergement</label></div></div></details>${barre('Voir la fourchette', 2)}</form>
      <form class="d-etape" novalidate><h2 tabindex="-1">Votre fourchette</h2><div data-est role="status"></div>${barre('Recevoir le devis définitif', 3)}</form>
      <form class="d-etape" novalidate data-devis-form><h2 tabindex="-1">À qui l’envoyer${NB}?</h2><div class="hp" aria-hidden="true"><label>Ne pas remplir<input name="site_web" tabindex="-1" autocomplete="off"></label></div>
        <label class="field"><span>Nom et prénom</span><input name="nom" required maxlength="120" autocomplete="name"></label>
        <label class="field"><span>E-mail</span><input name="email" type="email" required maxlength="160" autocomplete="email"></label>
        <label class="field"><span>Téléphone (facultatif)</span><input name="telephone" type="tel" maxlength="40" autocomplete="tel"></label>
        <label class="field"><span>Vous êtes</span><select name="structure"><option value="commune">Une commune ou une collectivité</option><option value="association">Une association, un comité des fêtes</option><option value="entreprise">Une entreprise ou un CSE</option><option value="autre">Autre</option></select></label>
        <label class="field"><span>Nom de la structure (facultatif)</span><input name="org" maxlength="160" autocomplete="organization"></label>
        <label class="field"><span>Lieu précis, horaires, remarques (facultatif)</span><textarea name="message" rows="3" maxlength="4000"></textarea></label>
        <p class="rgpd">Vos coordonnées servent uniquement à établir votre devis. <a href="/confidentialite/">En savoir plus</a>.</p>${barre('Envoyer ma demande', 4)}</form>`;

    const forms = $$('.d-etape', root), champ = (n) => $(`[name=${n}]`, forms[1]), mini = $('.mini', root), box = $('[data-est]', root), pick = $('[data-pick]', root);
    const ville = villes(champ('commune'), (c) => { D.commune = c; });
    // message sous le champ en cause (le clavier du téléphone cache le bas de l'écran), sinon au-dessus du bouton
    const taire = () => $$('[aria-invalid]', root).forEach((x) => { x.removeAttribute('aria-invalid'); x.removeAttribute('aria-describedby'); });
    const dire = (txt, el, html = '') => {
      const f = forms[etape - 1], m = $('.form-msg', f); taire(); m.className = 'form-msg err'; m.textContent = txt; m.insertAdjacentHTML('beforeend', html);
      if (!el) { $('.d-bas', f).prepend(m); return; }
      (el.closest('.ac') || el.closest('.field')).after(m); el.setAttribute('aria-invalid', 'true'); el.setAttribute('aria-describedby', m.id); el.focus();
    };
    const garder = () => {
      if (!D.items.length || envoye) return;
      D.t = Date.now(); D.etape = etape; $('[data-garde]', root).hidden = !store.set(DEVIS, D) || etape > 3; // les coordonnées ne sont jamais gardées
      if (location.search) history.replaceState(null, '', location.pathname + location.hash); // rechargée, la page reprend le devis gardé
    };
    const demande = () => ({ items: D.items.map(([id, reps]) => ({ id, reps })), commune: D.commune?.code || '', date: D.sansDate ? '' : D.date, jours: D.jours, repasFournis: D.repas, hebergementFourni: D.hebergement });
    const quand = (long = true) => (D.date && !D.sansDate ? enFrance(D.date, long) : ''), ou = () => D.commune?.nom || champ('commune').value.trim();

    // réponses déjà données
    ville.mettre(D.commune); if (arrive) champ('commune').value = arrive;
    for (const k of ['date', 'jours']) champ(k).value = D[k];
    for (const k of ['sansDate', 'repas', 'hebergement']) champ(k).checked = D[k];
    const dater = () => { champ('date').disabled = D.sansDate; $('[data-jour]', root).textContent = quand(); };
    const resumer = () => {
      $('[data-reps]', root).innerHTML = D.items.map(([id, reps]) => `<label class="field"><span>${D.items.length > 1 ? esc(byId.get(id).title) + `${NB}: r` : 'R'}eprésentations par jour</span><select data-id="${esc(id)}">${[1, 2, 3, 4].map((n) => `<option${n === reps ? ' selected' : ''}>${n}</option>`).join('')}</select></label>`).join('');
      const o = byId.get(D.items[0]?.[0]), n = D.items.length - 1;
      mini.innerHTML = o ? `${o.grand ? `<img src="${esc(o.img)}" srcset="${esc(o.img)} 160w, ${esc(o.grand)} 800w" sizes="(min-width: 900px) 420px, 53px" alt="" style="object-position:${esc(o.pos)}">` : ''}<p><strong>${esc(o.title)}</strong><span class="note">${esc([n && `et ${n} autre${n > 1 ? 's' : ''}`, ...(etape > 2 ? [champ('commune').value.trim(), quand(false)] : [!n && 'Déjà choisi'])].filter(Boolean).join(', '))}</span></p><button class="lien" type="button" data-aller="1">Ajouter</button>` : '';
      if (o) mini.style.setProperty('--c', o.couleur);
    };

    const montrer = (n) => {
      etape = n > 1 && !D.items.length ? 1 : n;
      forms.forEach((f, i) => { f.hidden = i !== etape - 1; });
      $('.pas', root).innerHTML = '<i class="ok"></i>'.repeat(etape) + '<i></i>'.repeat(4 - etape); $('.pas', root).setAttribute('aria-label', `Étape ${etape} sur 4`);
      root.classList.toggle('avec-mini', etape > 1); dater(); resumer();
      if (etape === 3) prix();
    };
    const suivre = () => {
      if (envoye) { location.reload(); return; }
      montrer(Math.max(ETAPES.indexOf(location.hash.slice(1)), 0) || depart); if (vues.size) garder();
      scrollTo({ top: 0, behavior: 'instant' }); $('h2', forms[etape - 1]).focus({ preventScroll: true });
    };
    addEventListener('hashchange', suivre);
    const aller = (n) => { if (location.hash === '#' + ETAPES[n]) suivre(); else location.hash = ETAPES[n]; };

    let calcule = '';
    async function prix() {
      const n = ++seq; await ville.valeur();
      const q = demande(), cle = JSON.stringify(q);
      if (n !== seq || (est && cle === calcule)) return; // revenu en arrière : le même prix est déjà affiché
      box.innerHTML = '<p class="note">Calcul en cours…</p>'; let e = null;
      try { e = (await post('/api/estimation', q)).estimation; } catch { /* hors ligne ou serveur occupé : dit plus bas */ }
      if (n !== seq) return;
      est = e; calcule = cle; if (est?.bas && est.commune) compter('prix');
      if (vues.size) garder();
      resumer(); $('h2', forms[2]).textContent = est && !est.bas ? 'Prix sur mesure' : 'Votre fourchette';
      const L = est?.lignes || [], a = (k) => L.some((l) => l[k] != null), nom = (l) => `«${NB}${l.titre}${NB}»`;
      const montant = (k, sinon) => (a(k) ? euros(L.reduce((t, l) => t + (l[k] || 0), 0)) : sinon);
      const notes = [
        !est && `Le calcul n’a pas abouti. Envoyez votre demande${NB}: nous vous répondons avec le prix.`,
        est && !est.bas && `Nous vous envoyons le prix sous ${cfg.delai}.`,
        est?.bas && !est.commune && `Hors voyages et repas${NB}: ils dépendent de la commune.`,
        ...(est?.bas ? L.filter((l) => l.prix == null).map((l) => `Sans le prix de ${nom(l)}, donné dans le devis définitif.`) : []),
        est?.bas && est.commune && !est.complet && L.every((l) => l.prix != null) && 'Une partie des frais sera précisée dans le devis définitif.',
        ...L.filter((l) => l.dateAConfirmer).map((l) => `Date déjà demandée pour ${nom(l)}${NB}: nous vérifions avec les artistes.`),
      ].filter(Boolean);
      const lignes = [
        ['Compris', esc(maj(['artistes', a('voyage') && 'voyages', a('repas') && 'repas', a('hebergement') && 'hébergement', 'assurance'].filter(Boolean).join(', ')))],
        ['À payer aujourd’hui', 'Rien. Aucun acompte n’est demandé.'],
        ['Ensuite', `Devis définitif sous ${esc(cfg.delai)}, date vérifiée`],
        ['Où et quand', `${esc(maj([ou(), quand() || 'date à fixer'].filter(Boolean).join(', ')))}. <button class="lien" type="button" data-aller="2">Modifier</button>`],
      ];
      const detail = [
        ['Spectacle' + (L.length > 1 ? 's' : ''), montant('prix')],
        [a('distance') && (L.length > 1 ? 'Voyages' : `Voyages (environ ${L[0].distance} km)`), montant('voyage', 'précisé au devis')],
        ['Repas', montant('repas', D.repas && 'fournis par vous')], ['Hébergement', montant('hebergement', D.hebergement && 'fourni par vous')],
      ].filter(([t, v]) => t && v);
      box.innerHTML = (est?.bas ? `<p class="prix est-range">${euros(est.bas).slice(0, -2)} à ${euros(est.haut)}</p><p>${est.complet ? 'Tout compris. ' : ''}${esc(est.tva)}</p>` : '')
        + notes.map((t) => `<p>${esc(t)}</p>`).join('') + `<dl class="faits">${lignes.map(([t, d]) => `<div><dt>${t}</dt><dd>${d}</dd></div>`).join('')}</dl>`
        + (est?.bas ? `<details class="gear-specs"><summary>Voir le détail</summary><ul class="gq-lines">${detail.map(([t, v]) => `<li><span>${t}</span><b>${v}</b></li>`).join('')}</ul></details>` : '');
    }

    root.addEventListener('input', (e) => {
      const el = e.target, { name, value, checked } = el; compter('commence');
      if ('pickQ' in el.dataset) { const w = sansAccent(value); const l = $$('label', pick); l.forEach((x) => { x.hidden = !sansAccent(x.textContent).includes(w); }); $('[data-vide]', root).hidden = l.some((x) => !x.hidden); return; }
      if (etape === 1) D.items = checked ? [...D.items, [value, 1]] : D.items.filter((x) => x[0] !== value);
      else if (el.dataset.id) D.items = D.items.map((x) => (x[0] === el.dataset.id ? [x[0], +value] : x));
      else if (etape === 2 && name in D && name !== 'commune') D[name] = el.type === 'checkbox' ? checked : name === 'jours' ? +value : value;
      if (etape === 2) dater();
      $('.form-msg', forms[etape - 1]).textContent = ''; taire(); if (etape < 4) garder();
    });
    root.addEventListener('keydown', (e) => { // touche « Suivant » du clavier : le champ d'après, sans valider
      if (e.key !== 'Enter') return;
      if ('pickQ' in e.target.dataset) { e.preventDefault(); e.target.blur(); }
      if (e.target.name === 'commune' && !D.date && !D.sansDate) { e.preventDefault(); champ('date').focus(); }
    });
    root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-aller]'); if (b) aller(+b.dataset.aller);
      if (!e.target.closest('[data-retour]')) return;
      if (etape !== depart) history.back();
      else if (etape > 2) { depart = 2; location.replace('#date'); } // arrivé droit au prix : la question d'avant
      else if (document.referrer.startsWith(location.origin)) history.back(); else location.href = '/spectacles/';
    });
    root.addEventListener('submit', async (e) => {
      e.preventDefault(); compter('commence');
      if (etape === 1) { if (D.items.length) aller(2); else dire('Choisissez au moins un spectacle.'); } else if (etape === 2) {
        await ville.valeur();
        const c = champ('commune'), d = champ('date');
        if (!D.commune) { dire(c.value.trim() ? 'Commune introuvable. ' : `Indiquez la commune${NB}: le prix comprend le voyage. `, c, '<button class="lien" type="button" data-aller="3">Continuer quand même</button>'); return; }
        if (!D.sansDate && !D.date) { dire(`Choisissez la date, ou cochez «${NB}Ma date n’est pas encore fixée${NB}».`, d); return; }
        if (!D.sansDate && !d.validity.valid) { dire(`Choisissez une date entre le ${enFrance(min, false)} et le ${enFrance(max, false)}.${cfg.tel ? ` Plus tôt${NB}? Appelez-nous au ${cfg.tel}.` : ''}`, d); return; }
        garder(); aller(3);
      } else if (etape === 3) aller(4);
      else envoyer(forms[3]);
    });

    async function envoyer(form) {
      const msg = $('.form-msg', form), btn = $('button[type=submit]', form);
      const faux = $('input:invalid', form);
      if (faux) { dire(faux.name === 'nom' ? 'Indiquez votre nom.' : 'Indiquez une adresse e-mail valide.', faux); return; }
      btn.disabled = true; msg.className = 'form-msg'; msg.textContent = 'Envoi…'; $('.d-bas', form).prepend(msg);
      try { await post('/api/demande', { ...demande(), ...Object.fromEntries(new FormData(form)), lieu: D.commune ? '' : champ('commune').value, token: cfg.token, campagne: campaign() }); } catch (e) { btn.disabled = false; dire(e.message); return; }
      envoye = true; oublier();
      const os = D.items.map(([id]) => byId.get(id)), o = os[0], date = quand();
      document.body.classList.replace('etapes', 'fini'); $('meta[name=theme-color]').content = o.couleur;
      $('#contenu').innerHTML = `<section class="hero fin devis-done" style="--scene:${esc(o.couleur)}"><div class="ph">${o.grand ? `<img src="${esc(o.grand)}" alt="" style="object-position:${esc(o.pos)}">` : ''}</div>
          <div class="tx"><h1 tabindex="-1">${date ? 'Votre date est notée' : 'Votre demande est notée'}</h1><p class="lead">${esc(maj([date, ou()].filter(Boolean).join(', ')))}${date || ou() ? '. ' : ''}${esc(os.map((x) => x.title).join(', '))}.</p></div></section>
        <section class="sec"><div class="wrap duo"><ol class="suite"><li>Nous vérifions ${date ? 'la date' : 'les dates possibles'} avec les artistes.</li><li>Vous recevez le devis définitif sous ${esc(cfg.delai)}.</li><li>Vous signez le contrat en ligne.</li></ol>
          <div class="pile">${date ? `<a class="btn btn-gold" href="/api/agenda?${new URLSearchParams({ s: os.map((x) => x.slug).join(), d: D.date, j: D.jours, c: D.commune?.code || '' })}">Ajouter à mon agenda</a>` : ''}${tel ? `<a class="btn btn-line" href="${tel}">Appeler le ${esc(cfg.tel)}</a>` : ''}<p class="note">Un récapitulatif vient de partir vers votre boîte e-mail.</p><a class="lien" href="/spectacles/">Revoir les spectacles</a></div></div></section>`;
      history.replaceState(null, '', '#merci'); scrollTo({ top: 0, behavior: 'instant' }); $('h1').focus({ preventScroll: true });
    }

    const demandee = ETAPES.indexOf(location.hash.slice(1)); montrer(demandee > 0 ? demandee : depart);
    if (arrive) { compter('commence'); garder(); } else if (garde) $('[data-garde]', root).hidden = !D.items.length;
  }
})();
