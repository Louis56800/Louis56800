// CREANYX – comportements du site public (sans cookie : la sélection et le code de campagne restent dans ce navigateur).
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const euros = (v) => (v == null ? '—' : new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(v) + ' €');
  const store = {
    get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* navigation privée */ } },
  };

  // ---------- code de campagne (?c=…) gardé le temps de la visite
  const qs = new URLSearchParams(location.search);
  if (/^[a-z0-9-]{2,40}$/i.test(qs.get('c') || '')) try { sessionStorage.setItem('crx_c', qs.get('c').toLowerCase()); } catch { /* */ }
  const campaign = () => { try { return sessionStorage.getItem('crx_c') || ''; } catch { return ''; } };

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
    const ouvrir = (on) => {
      menu.classList.toggle('open', on); tete.classList.toggle('menu-ouvert', on);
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
      $$('[data-slug]', box).forEach((d) => { d.hidden = !slugs.has(d.dataset.slug); });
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
      let n = 0;
      cards.forEach((c) => {
        const hay = sansAccent(c.dataset.search);
        const ok = (!theme || c.dataset.themes.split(' ').includes(theme))
          && (!fmt.value || c.dataset.format === fmt.value || c.dataset.format === 'les-deux')
          && (!lieu.value || c.dataset.lieu === lieu.value || c.dataset.lieu === 'les-deux')
          && words.every((w) => hay.includes(w));
        c.hidden = !ok; if (ok) n++;
      });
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

  // ---------- créateur de devis
  const root = $('[data-devis]'), dataEl = $('#devis-data');
  if (root && dataEl) devis(root, JSON.parse(dataEl.textContent));

  function devis(root, cfg) {
    const byId = new Map(cfg.offers.map((o) => [o.id, o])), bySlug = new Map(cfg.offers.map((o) => [o.slug, o]));
    const state = { items: new Map(), commune: null, est: null };
    // spectacle de la fiche d'où vient le visiteur, sinon ses favoris ; les deux passent en tête de liste, puis le thème de l'adresse (?theme=noel)
    const favs = sel().map((x) => x.slug), pre = qs.get('s') ? [qs.get('s')] : favs;
    pre.forEach((s) => { const o = bySlug.get(s); if (o) state.items.set(o.id, 1); });
    const rank = (o) => (pre.includes(o.slug) ? 0 : favs.includes(o.slug) ? 1 : o.themes.includes(qs.get('theme')) ? 2 : 3);
    cfg.offers.sort((a, b) => rank(a) - rank(b));
    // étapes comptées une fois par page ouverte, sans rien garder dans le navigateur ; « prix » = prix complet, voyage compris
    const seen = new Set();
    const step = (etape) => { if (!seen.has(etape)) { seen.add(etape); post('/api/etape', { etape }).catch(() => {}); } };
    root.addEventListener('input', () => step('commence'), { once: true });
    const today = new Date(); today.setDate(today.getDate() + 7);
    const minDate = today.toISOString().slice(0, 10);

    root.innerHTML = `<div class="devis-steps">
      <section class="d-step"><h2><span class="n">1</span> Vos spectacles</h2>
        <label class="field"><span class="sr">Rechercher</span><input type="search" placeholder="Rechercher un spectacle" data-pick-q></label>
        <div class="pick" data-pick role="group" aria-label="Spectacles">${cfg.offers.map((o) => `<label><input type="checkbox" value="${esc(o.id)}">${o.img ? `<img src="${esc(o.img)}" alt="" loading="lazy">` : '<span class="ph"></span>'}<span>${esc(o.title)}</span></label>`).join('')}</div>
        <div class="chosen" data-chosen></div></section>
      <section class="d-step"><h2><span class="n">2</span> Date et lieu</h2>
        <div class="grid2"><label class="field"><span>Date de l'événement</span><input type="date" name="date" min="${minDate}"></label>
        <label class="field"><span>Nombre de jours</span><select name="jours">${[1, 2, 3, 4, 5, 6, 7].map((n) => `<option value="${n}">${n} jour${n > 1 ? 's' : ''}</option>`).join('')}</select></label></div>
        <div class="field ac" style="margin-top:16px"><span>Commune de l'événement</span><input type="text" name="communeTxt" placeholder="Nom ou code postal" autocomplete="off" role="combobox" aria-expanded="false" aria-autocomplete="list" aria-controls="ac-list"><ul class="ac-list" id="ac-list" role="listbox" hidden></ul></div>
        <div class="checks"><label><input type="checkbox" name="repasFournis"> Nous fournissons les repas de l'équipe</label><label><input type="checkbox" name="hebergementFourni"> Nous fournissons l'hébergement</label></div></section>
      <section class="d-step"><h2><span class="n">3</span> Votre structure</h2>
        <label class="field"><span>Vous êtes</span><select name="structure"><option value="commune">Une commune ou une collectivité</option><option value="association">Une association, un comité des fêtes</option><option value="entreprise">Une entreprise ou un CSE</option><option value="autre">Autre</option></select></label></section>
      <section class="d-step" data-contact><h2><span class="n">4</span> Recevoir mon devis</h2>
        <form data-devis-form novalidate><div class="hp" aria-hidden="true"><label>Ne pas remplir<input name="site_web" tabindex="-1" autocomplete="off"></label></div>
        <div class="fields"><label class="field"><span>Nom et prénom <em>*</em></span><input name="nom" required maxlength="120" autocomplete="name"></label>
        <label class="field"><span>Structure</span><input name="org" maxlength="160" autocomplete="organization" placeholder="Mairie de…, comité des fêtes…"></label>
        <label class="field"><span>E-mail <em>*</em></span><input name="email" type="email" required maxlength="160" autocomplete="email"></label>
        <label class="field"><span>Téléphone</span><input name="telephone" type="tel" maxlength="40" autocomplete="tel"></label></div>
        <label class="field full"><span>Lieu précis, horaires, remarques</span><textarea name="message" rows="3" maxlength="4000"></textarea></label>
        <p class="rgpd">Vos coordonnées servent uniquement à établir votre devis. <a href="/confidentialite/">En savoir plus</a>.</p>
        <button class="btn btn-gold" type="submit">Recevoir mon devis</button><p class="form-msg" role="status" aria-live="polite"></p></form></section>
      </div>
      <aside class="estimate" aria-live="polite"><h2>Votre estimation</h2><div data-est><p class="est-empty">Choisissez un spectacle pour commencer.</p></div></aside>
      <button type="button" class="est-bar" data-est-bar hidden><span><small>Votre estimation</small><b data-est-bar-txt></b></span><span class="est-bar-go">Voir le détail</span></button>`;

    const pick = $('[data-pick]', root), chosen = $('[data-chosen]', root);
    $$('input', pick).forEach((i) => { i.checked = state.items.has(i.value); });
    $('[data-pick-q]', root).addEventListener('input', (e) => {
      const w = e.target.value.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
      $$('label', pick).forEach((l) => { l.hidden = !l.textContent.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').includes(w); });
    });
    pick.addEventListener('change', (e) => { if (e.target.checked) state.items.set(e.target.value, 1); else state.items.delete(e.target.value); renderChosen(); update(); });
    function renderChosen() {
      chosen.innerHTML = [...state.items].map(([id, reps]) => `<div class="chosen-row"><strong>${esc(byId.get(id)?.title)}</strong><label>Représentations par jour <select data-reps="${esc(id)}">${[1, 2, 3, 4].map((n) => `<option ${n === reps ? 'selected' : ''}>${n}</option>`).join('')}</select></label></div>`).join('');
    }
    chosen.addEventListener('change', (e) => { const id = e.target.dataset.reps; if (id) { state.items.set(id, +e.target.value); update(); } });
    renderChosen();

    // Commune : liste qui se complète (API Géo de l'État, interrogée par le site).
    const cIn = $('[name=communeTxt]', root), cList = $('#ac-list', root);
    let acT, acP = Promise.resolve(), acItems = [], acIdx = -1;
    const closeAc = () => { cList.hidden = true; cIn.setAttribute('aria-expanded', 'false'); acIdx = -1; };
    const choose = (c) => { state.commune = c; cIn.value = `${c.nom} (${c.dep})`; closeAc(); update(); };
    cIn.addEventListener('input', () => {
      state.commune = null; clearTimeout(acT);
      const q = cIn.value.trim(); acItems = []; if (q.length < 2) { closeAc(); return; }
      let done; acP = new Promise((r) => { done = r; });
      acT = setTimeout(async () => {
        try {
          const r = await fetch('/api/communes?q=' + encodeURIComponent(q)); const j = await r.json();
          acItems = j.communes || []; acIdx = -1;
          cList.innerHTML = acItems.map((c, i) => `<li role="option" id="ac-${i}" data-i="${i}">${esc(c.nom)} <small>${esc(c.dep)}</small></li>`).join('') || '<li aria-disabled="true">Aucune commune trouvée</li>';
          cList.hidden = false; cIn.setAttribute('aria-expanded', 'true');
        } catch { closeAc(); }
        done();
      }, 220);
    });
    // ville tapée sans cliquer de suggestion : la première est retenue (après la réponse de l'API), sinon le prix ignorerait la distance
    const pickFirst = async () => { await acP; if (!state.commune && acItems.length && cIn.value.trim().length >= 2) choose(acItems[0]); };
    cIn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (cList.hidden || acIdx < 0)) { e.preventDefault(); pickFirst(); return; }
      if (cList.hidden || !acItems.length) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); acIdx = (acIdx + (e.key === 'ArrowDown' ? 1 : -1) + acItems.length) % acItems.length;
        $$('li', cList).forEach((li, i) => li.setAttribute('aria-selected', String(i === acIdx))); cIn.setAttribute('aria-activedescendant', 'ac-' + acIdx);
      } else if (e.key === 'Enter') { e.preventDefault(); choose(acItems[acIdx]); } else if (e.key === 'Escape') closeAc();
    });
    cList.addEventListener('mousedown', (e) => { const li = e.target.closest('li[data-i]'); if (li) { e.preventDefault(); choose(acItems[+li.dataset.i]); } });
    cIn.addEventListener('blur', () => setTimeout(() => { closeAc(); pickFirst(); }, 150));

    $$('[name=date],[name=jours],[name=repasFournis],[name=hebergementFourni],[name=structure]', root).forEach((el) => el.addEventListener('change', update));

    const params = () => ({
      items: [...state.items].map(([id, reps]) => ({ id, reps })), commune: state.commune?.code || '',
      date: $('[name=date]', root).value, jours: +$('[name=jours]', root).value,
      repasFournis: $('[name=repasFournis]', root).checked, hebergementFourni: $('[name=hebergementFourni]', root).checked,
      structure: $('[name=structure]', root).value,
    });
    let upT, seq = 0;
    function update() {
      clearTimeout(upT);
      upT = setTimeout(async () => {
        const p = params(), box = $('[data-est]', root);
        const bar = $('[data-est-bar]', root);
        if (!p.items.length) { box.innerHTML = '<p class="est-empty">Choisissez un spectacle pour commencer.</p>'; bar.hidden = true; return; }
        const my = ++seq;
        try { const j = await post('/api/estimation', p); if (my === seq) { state.est = j.estimation; box.innerHTML = renderEst(j.estimation, p);
          const e = j.estimation; if (e.bas && e.commune) step('prix'); $('[data-est-bar-txt]', bar).textContent = e.bas ? `${euros(e.bas)} – ${euros(e.haut)}` : (e.commune ? 'Estimation personnalisée' : 'Indiquez la commune'); bar.hidden = false; } }
        catch (e) { box.innerHTML = `<p class="est-empty">${esc(e.message)}</p>`; }
      }, 250);
    }
    function renderEst(est, p) {
      const sum = (k) => est.lignes.reduce((s, l) => s + (l[k] || 0), 0);
      const has = (k) => est.lignes.some((l) => l[k] != null);
      let h = '';
      if (!est.commune) h += '<p class="est-empty">Indiquez la commune pour estimer les voyages, repas et hébergement.</p>';
      if (est.bas) h += `<p class="est-range">${euros(est.bas)} – ${euros(est.haut)}<small>${esc(est.tva)}</small></p>`;
      else if (est.commune) h += `<p class="est-range" style="font-size:1.5rem">Estimation personnalisée<small>Les tarifs de ce spectacle sont en cours de mise à jour : nous vous envoyons le chiffrage sous ${esc(cfg.delai)}.</small></p>`;
      const lines = [];
      if (has('prix')) lines.push(['Spectacle' + (est.lignes.length > 1 ? 's' : ''), euros(sum('prix'))]);
      if (has('voyage')) lines.push([`Voyages (${est.lignes[0].distance} km env.)`, euros(sum('voyage'))]);
      else if (est.lignes[0]?.distance != null) lines.push([`Déplacement (${est.lignes[0].distance} km env.)`, 'précisé au devis']); // tarif au km pas encore réglé dans l'outil
      if (has('repas')) lines.push(['Repas', euros(sum('repas'))]);
      else if (p.repasFournis) lines.push(['Repas', 'fournis par vous']);
      if (has('hebergement')) lines.push(['Hébergement', euros(sum('hebergement'))]);
      else if (p.hebergementFourni) lines.push(['Hébergement', 'fourni par vous']);
      if (lines.length) h += `<ul class="est-lines">${lines.map(([k, v]) => `<li><span>${esc(k)}</span><strong>${esc(v)}</strong></li>`).join('')}</ul>`;
      est.lignes.filter((l) => l.dateAConfirmer).forEach((l) => { h += `<p class="est-warn">Date à confirmer pour « ${esc(l.titre)} » : nous vérifions la disponibilité.</p>`; });
      if (est.bas && !est.complet) h += '<p class="est-warn">Une partie des frais sera précisée dans le devis définitif.</p>';
      h += '<p class="est-note">Estimation indicative. Le devis définitif vous est envoyé après vérification de la date et des conditions techniques.</p>';
      h += '<a class="btn btn-gold btn-block" href="#recevoir" data-go-contact>Recevoir mon devis</a>';
      return h;
    }
    root.addEventListener('click', (e) => { if (e.target.closest('[data-est-bar]')) $('.estimate', root).scrollIntoView({ behavior: 'smooth', block: 'start' }); });
    root.addEventListener('click', (e) => { if (e.target.closest('[data-go-contact]')) { e.preventDefault(); const c = $('[data-contact]', root); c.scrollIntoView({ behavior: 'smooth' }); setTimeout(() => $('[name=nom]', c).focus(), 400); } });

    const form = $('[data-devis-form]', root);
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const msg = $('.form-msg', form), btn = $('button', form), p = params();
      if (!p.items.length) { msg.className = 'form-msg err'; msg.textContent = 'Choisissez au moins un spectacle (étape 1).'; return; }
      if (!form.checkValidity()) { msg.className = 'form-msg err'; msg.textContent = 'Indiquez votre nom et votre e-mail.'; form.reportValidity(); return; }
      const data = { ...p, ...Object.fromEntries(new FormData(form)), token: cfg.token, campagne: campaign() };
      btn.disabled = true; msg.className = 'form-msg'; msg.textContent = 'Envoi…';
      try {
        await post('/api/demande', data);
        root.innerHTML = `<div class="d-step devis-done"><svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="9"/><path d="M8 12.5l3 3 5-6"/></svg><h2>Merci, votre demande est envoyée</h2><p>Un récapitulatif vient de partir vers votre boîte e-mail. Nous vérifions la date et vous envoyons le devis définitif sous ${esc(cfg.delai)}.</p><a class="btn btn-line" href="/spectacles/">Retour aux spectacles</a></div>`;
        root.scrollIntoView({ behavior: 'smooth' });
      } catch (e) { msg.className = 'form-msg err'; msg.textContent = e.message; btn.disabled = false; }
    });
    update();
  }
})();
