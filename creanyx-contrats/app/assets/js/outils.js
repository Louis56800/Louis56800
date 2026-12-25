// Outils : tarifs minimum de la paie (Movinmotion), veille des marchés publics (BOAMP), démarches pyrotechnie (Cerfa 14098*02).

import { viewSignatures } from './esign-admin.js?v=dev';
import { api, store } from './store.js?v=dev';
import { esc, euros, debounce } from './util.js?v=dev';
import { toast, modal, confirmBox, copyText } from './ui.js?v=dev';
import { pdfLib, downloadBytes, fetchBytes } from './esign-core.js?v=dev';

const app = () => document.getElementById('app');
const TABS = { signatures: 'Signatures', tarifs: 'Tarifs minimum', marches: 'Marchés publics', pyro: 'Pyrotechnie' };

/** En-tête de rubrique avec onglets ; le contenu va dans #sect. */
export function sectionShell(title, base, tabs, active) {
  app().innerHTML = `<div class="toolbar"><h1 style="margin:0;flex:1">${title}</h1></div>
    <nav class="tabs">${Object.entries(tabs).map(([k, v]) => `<a href="#/${base}${k ? `/${k}` : ''}" class="${k === active ? 'active' : ''}">${v}</a>`).join('')}</nav>
    <div id="sect"><p class="note">Chargement…</p></div>`;
  return app().querySelector('#sect');
}
const DAY = 864e5;
const fmtD = (iso) => (iso ? new Date(`${String(iso).slice(0, 10)}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const fmtDL = (iso) => (iso ? new Date(`${String(iso).slice(0, 10)}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : '—');
const ddmmyyyy = (iso) => (iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '');
const today = () => new Date().toISOString().slice(0, 10);
const daysTo = (iso) => Math.round((new Date(`${String(iso).slice(0, 10)}T12:00:00`) - new Date(`${today()}T12:00:00`)) / DAY);
const pct = (x) => `${Math.round(x * 100)} %`;
const plural = (n, w, p = `${w}s`) => `${n} ${n > 1 ? p : w}`;

export async function viewOutils(sub, arg) {
  const tab = TABS[sub] ? sub : 'signatures';
  const box = sectionShell('Outils', 'outils', TABS, tab);
  if (tab === 'signatures') return viewSignatures(arg);
  if (tab === 'marches') return tabMarches(box);
  if (tab === 'pyro') return arg ? pyroDossier(box, arg) : tabPyro(box);
  return tabTarifs(box);
}

// =================================================================== tarifs minimum

async function tabTarifs(box) {
  const { grille: G, coefs: C0 } = await api('tarifs_get');
  let C = C0;
  let col = 0; let q = '';
  const money = (n) => (n === null || n === undefined ? '—' : euros(Math.round(n * 100) / 100));
  const est = (brut, type) => ({ brut, net: brut * C[type].net, cout: brut * C[type].cout });
  const coefNote = (type) => (C[type].source === 'bulletin'
    ? `calé sur votre bulletin du ${fmtD(C[type].bulletin.date)} : net ${pct(C[type].net)} du brut, coût employeur ${pct(C[type].cout)}`
    : `<b>estimation par défaut</b> (net ≈ ${pct(C[type].net)} du brut, coût ≈ ${pct(C[type].cout)}) : calez-la sur un vrai bulletin`);
  const match = (...t) => !q || t.join(' ').toLowerCase().includes(q);

  const render = () => {
    const smicJour = G.smic.horaire * G.heuresTech;
    box.innerHTML = `
      <div class="alert info" style="margin-bottom:14px"><b>Minimums bruts officiels</b> (ce qui fait foi), avec le <b>coût employeur</b> pour vos devis et le <b>net</b> pour répondre aux artistes.
        <br><span class="note">${esc(G.convention)} · ${esc(G.annexe)} · ${esc(G.avenant)}.
        ${G.liens.map((l) => `<a href="${esc(l.u)}" target="_blank" rel="noopener">${esc(l.t)}</a>`).join(' · ')}</span></div>
      <div class="row" style="gap:10px;flex-wrap:wrap;margin-bottom:12px">
        <input id="tq" type="search" placeholder="Rechercher un emploi (artificier, régisseur, danseur…)" value="${esc(q)}" style="flex:1;min-width:220px">
        <button class="btn small" data-cal="artiste">Caler le net / coût artiste sur un bulletin</button>
        <button class="btn small" data-cal="technicien">Caler le net / coût technicien</button>
      </div>
      <section class="panel" style="margin-bottom:16px"><h2>Techniciens en tournée · journée de ${G.heuresTech} h</h2>
        <p class="note" style="margin-top:-6px">Net et coût employeur : ${coefNote('technicien')}.</p>
        <div style="overflow-x:auto"><table class="plain" id="tTech"><tr><th>Niveau et emplois</th><th class="n">Horaire brut</th><th class="n">Journée ${G.heuresTech} h brut</th><th class="n">Net estimé</th><th class="n">Coût employeur estimé</th></tr>
        ${G.techniciens.filter((t) => match(t.niveau, t.emplois)).map((t) => { const e = est(t.horaire * G.heuresTech, 'technicien'); return `<tr${t.pyro ? ' class="hl"' : ''}>
          <td><b>${t.pyro ? '🎆 ' : ''}${esc(t.niveau)}</b><br><span class="note">${esc(t.emplois)}</span></td><td class="n">${money(t.horaire)}</td>
          <td class="n"><b>${money(e.brut)}</b></td><td class="n">${money(e.net)}</td><td class="n"><b>${money(e.cout)}</b></td></tr>`; }).join('') || '<tr><td colspan="5" class="note">Aucun emploi trouvé.</td></tr>'}</table></div>
        <p class="note">SMIC : ${money(G.smic.horaire)} brut de l'heure depuis le ${fmtD(G.smic.depuis)} (${esc(G.smic.texte)}), soit ${money(smicJour)} pour ${G.heuresTech} h : aucun salaire ne peut être inférieur.</p>
      </section>
      <section class="panel" style="margin-bottom:16px"><h2>Artistes en tournée · cachet par représentation</h2>
        <p class="note" style="margin-top:-6px">Un cachet compte pour ${G.heuresCachet} heures pour France Travail (intermittents). Net et coût employeur : ${coefNote('artiste')}.</p>
        <div class="row" style="gap:8px;align-items:center;margin-bottom:6px"><span class="note">Représentations de l'artiste dans le mois :</span>
          <select id="tcol" style="width:auto">${['1 à 7', '8 à 11', '12 à 15', '16 et plus'].map((c, i) => `<option value="${i}" ${i === col ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
        ${G.artistes.map((g) => {
          const ci = g.cols.length === 3 ? [0, 1, 1, 2][col] : col;
          const rows = g.lignes.filter(([l]) => match(l, g.titre));
          if (!rows.length) return '';
          return `<h3 style="font-size:14px;margin:14px 0 0">${esc(g.titre)} <span class="note">(colonne « ${esc(g.cols[ci])} »)</span></h3>
          <div style="overflow-x:auto"><table class="plain"><tr><th>Emploi</th><th class="n">Cachet brut</th><th class="n">Net estimé</th><th class="n">Coût employeur estimé</th></tr>
          ${rows.map(([l, v]) => { const b = v[ci]; const e = b ? est(b, 'artiste') : null; return `<tr><td>${esc(l)}</td><td class="n"><b>${money(b)}</b></td><td class="n">${e ? money(e.net) : '—'}</td><td class="n">${e ? `<b>${money(e.cout)}</b>` : '—'}</td></tr>`; }).join('')}</table></div>`;
        }).join('')}
        <p class="note" style="margin-top:12px">${esc(G.repetition.t)} : <b>${money(G.repetition.montant)}</b> brut (coût ≈ ${money(G.repetition.montant * C.artiste.cout)}).</p>
      </section>
      <section class="panel"><h2>Défraiements en tournée</h2>
        <p>${esc(G.defraiement.t)} : <b>${money(G.defraiement.jour)}</b> par jour, dont chambre et petit déjeuner ${money(G.defraiement.chambre)} et chaque repas principal ${money(G.defraiement.repas)}.</p>
        <p class="note">Grille du ${fmtD(G.version)}. Les accords de salaires sont revus chaque année (en général au 1er septembre) : l'outil vous préviendra quand il faudra la mettre à jour.</p>
      </section>`;
    const tq = box.querySelector('#tq');
    tq.addEventListener('input', debounce(() => { q = tq.value.trim().toLowerCase(); render(); const n = box.querySelector('#tq'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250));
    box.querySelector('#tcol').addEventListener('change', (e) => { col = Number(e.target.value); render(); });
    box.querySelectorAll('[data-cal]').forEach((b) => b.addEventListener('click', () => calibrate(b.dataset.cal)));
  };

  const calibrate = (type) => {
    const c = C[type];
    modal(`<h3>Caler le ${type === 'artiste' ? 'cachet artiste' : 'salaire technicien'} sur un bulletin</h3>
      <p class="note">Prenez un bulletin Movinmotion récent d'un${type === 'artiste' ? ' artiste' : ' technicien'} et recopiez trois montants. L'outil en déduit les pourcentages et les applique à toute la grille.</p>
      <div class="grid"><label class="f">Salaire brut<input id="cb" inputmode="decimal" placeholder="ex. 132,08"></label>
        <label class="f">Net à payer (avant impôt)<input id="cn" inputmode="decimal" placeholder="ex. 101,70"></label>
        <label class="f full">Coût total employeur<input id="cc" inputmode="decimal" placeholder="ex. 211,30"></label></div>
      <p class="note">Actuellement : ${c.source === 'bulletin' ? `bulletin du ${fmtD(c.bulletin.date)} (brut ${euros(c.bulletin.brut)}, net ${euros(c.bulletin.net)}, coût ${euros(c.bulletin.cout)})` : 'estimation par défaut'}.</p>
      <div id="ce"></div>
      <div class="row" style="margin-top:12px">${c.source === 'bulletin' ? '<button class="btn small" id="creset">Revenir à l\'estimation</button>' : ''}<span class="spacer"></span>
        <button class="btn" data-close>Annuler</button><button class="btn primary" id="cok">Enregistrer</button></div>`, (m, close) => {
      const go = async (body) => {
        try { C = await api('tarifs_coefs_save', { type, ...body }); close(); toast('Pourcentages enregistrés'); render(); } catch (e) { m.querySelector('#ce').innerHTML = `<div class="alert err">${esc(e.message)}</div>`; }
      };
      m.querySelector('#cok').onclick = () => go({ brut: m.querySelector('#cb').value, net: m.querySelector('#cn').value, cout: m.querySelector('#cc').value });
      m.querySelector('#creset')?.addEventListener('click', () => go({ reset: true }));
    });
  };
  render();
}

// =================================================================== veille des marchés publics

async function tabMarches(box) {
  let V = await api('veille_list');
  let filter = 'nouveau';
  const render = () => {
    const cfg = V.config;
    const counts = { nouveau: 0, interesse: 0, ignore: 0 };
    V.avis.forEach((a) => { counts[a.status] = (counts[a.status] || 0) + 1; });
    const list = V.avis.filter((a) => filter === 'tous' || a.status === filter);
    box.innerHTML = `
      <p class="note" style="margin-top:0">Avis de marché du <b>BOAMP</b> (bulletin officiel des marchés publics) qui contiennent vos mots-clés, dans vos départements.
        Recherche automatique une fois par jour (tâche planifiée)${cfg.email ? ', avec un e-mail quand il y a du nouveau' : ''}.
        Dernière recherche : ${V.lastRun ? new Date(V.lastRun).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }) : 'jamais'}.
        <br>Les petits marchés (moins de 40 000 € environ) ne sont souvent pas publiés : votre prospection reste indispensable.</p>
      ${cfg.actif ? '' : '<div class="alert warn">Veille en pause : activez-la dans les réglages ci-dessous.</div>'}
      <div class="row" style="gap:8px;flex-wrap:wrap;margin-bottom:12px">
        ${[['nouveau', 'Nouveaux'], ['interesse', 'Intéressants'], ['ignore', 'Ignorés'], ['tous', 'Tous']].map(([k, l]) => `<button class="btn small ${filter === k ? 'primary' : ''}" data-f="${k}">${l}${k !== 'tous' ? ` (${counts[k] || 0})` : ''}</button>`).join('')}
        <span class="spacer"></span><button class="btn small gold" id="vrun">🔎 Rechercher maintenant</button></div>
      <div id="vlist">${list.length ? list.map(card).join('') : `<div class="empty">${filter === 'nouveau' ? 'Aucun nouvel avis. La recherche tourne chaque jour.' : 'Aucun avis.'}</div>`}</div>
      <details class="card" style="margin-top:16px"${cfg.departements.length ? '' : ' open'}><summary class="card-body" style="padding-top:12px;cursor:pointer"><b>Réglages de la veille</b> · ${cfg.departements.length ? `départements ${esc(cfg.departements.join(', '))}` : 'toute la France'} · ${plural(cfg.mots.length, 'mot-clé')}</summary>
        <div class="card-body"><div class="grid">
          <label class="check full"><input type="checkbox" id="vact" ${cfg.actif ? 'checked' : ''}> Veille active</label>
          <label class="check full"><input type="checkbox" id="vmail" ${cfg.email ? 'checked' : ''}> M'envoyer un e-mail quand il y a de nouveaux avis</label>
          <label class="f full">Départements (numéros séparés par des virgules ; vide = toute la France)<input id="vdep" value="${esc(cfg.departements.join(', '))}" placeholder="56, 35, 22, 29, 44"></label>
          <div class="row full" style="gap:6px;flex-wrap:wrap;align-items:center"><span class="note">Raccourcis :</span>
            ${[['Vos 11 départements', '28, 45, 56, 75, 77, 78, 91, 92, 93, 94, 95'], ['Morbihan', '56'], ['Bretagne', '22, 29, 35, 56'], ['Bretagne + Pays de la Loire', '22, 29, 35, 56, 44, 49, 53, 72, 85'], ['Grand Ouest', '22, 29, 35, 56, 44, 49, 53, 72, 85, 14, 50, 61, 27, 76'], ['France entière', '']]
    .map(([t, v]) => `<button type="button" class="btn small" data-dep="${v}">${t}</button>`).join('')}</div>
          <label class="f">Mots-clés (un par ligne)<textarea id="vmots" rows="9">${esc(cfg.mots.join('\n'))}</textarea></label>
          <label class="f">Mots à exclure (un par ligne)<textarea id="vexcl" rows="9">${esc(cfg.exclus.join('\n'))}</textarea></label>
        </div><div class="row" style="margin-top:10px"><span class="spacer"></span><button class="btn primary" id="vsave">Enregistrer les réglages</button></div></div></details>`;
    box.querySelectorAll('[data-f]').forEach((b) => b.addEventListener('click', () => { filter = b.dataset.f; render(); }));
    box.querySelectorAll('[data-st]').forEach((b) => b.addEventListener('click', async () => {
      await api('veille_status', { id: b.dataset.id, status: b.dataset.st });
      V.avis.find((a) => a.idweb === b.dataset.id).status = b.dataset.st; render();
    }));
    box.querySelector('#vrun').onclick = async (e) => {
      e.target.disabled = true; e.target.textContent = 'Recherche en cours…';
      try { const r = await api('veille_run'); V = r; toast(r.nouveaux.length ? `${plural(r.nouveaux.length, 'nouvel avis', 'nouveaux avis')}` : `Rien de nouveau (${r.lus} avis lus)`); filter = 'nouveau'; } catch (err) { toast(err.message); }
      render();
    };
    box.querySelectorAll('[data-dep]').forEach((b) => { b.onclick = () => { box.querySelector('#vdep').value = b.dataset.dep; }; });
    box.querySelector('#vsave').onclick = async () => {
      try {
        V.config = await api('veille_config_save', { actif: box.querySelector('#vact').checked, email: box.querySelector('#vmail').checked,
          departements: box.querySelector('#vdep').value, mots: box.querySelector('#vmots').value, exclus: box.querySelector('#vexcl').value });
        toast('Réglages enregistrés : ils s\'appliquent à la prochaine recherche'); render();
      } catch (err) { toast(err.message); }
    };
  };
  const card = (a) => {
    const dl = a.date_limite ? daysTo(a.date_limite) : null;
    const urgent = dl !== null && dl >= 0 && dl <= 7; const past = dl !== null && dl < 0;
    return `<div class="card ${a.status === 'ignore' || past ? 'muted' : ''}"><div class="card-body" style="padding-top:12px">
      <div class="row" style="align-items:flex-start;gap:10px"><b style="flex:1">${esc(a.objet)}</b>${a.status === 'interesse' ? '<span class="badge signe">Intéressant</span>' : ''}</div>
      <p class="note" style="margin:6px 0">${esc(a.acheteur)} · dép. ${esc(a.departements)} · publié le ${fmtD(a.date_parution)}${a.type_marche ? ` · ${esc(a.type_marche)}` : ''}${a.famille ? ` · ${esc(a.famille)}` : ''}
        <br>${a.date_limite ? `<span class="${urgent ? 'warn-text' : ''}">${past ? 'Date limite dépassée' : `Réponse avant le <b>${fmtDL(a.date_limite)}</b>${dl !== null ? ` (${dl === 0 ? 'aujourd\'hui' : `J-${dl}`})` : ''}`}</span>` : 'Date limite non indiquée'} · mots trouvés : ${esc(a.mots)}</p>
      <div class="row" style="gap:6px;flex-wrap:wrap"><a class="btn small primary" href="${esc(a.url)}" target="_blank" rel="noopener">Voir l'avis ↗</a>
        ${a.status !== 'interesse' ? `<button class="btn small" data-st="interesse" data-id="${esc(a.idweb)}">★ Intéressant</button>` : ''}
        ${a.status !== 'ignore' ? `<button class="btn small" data-st="ignore" data-id="${esc(a.idweb)}">Ignorer</button>` : ''}
        ${a.status !== 'nouveau' ? `<button class="btn small" data-st="nouveau" data-id="${esc(a.idweb)}">Remettre en nouveau</button>` : ''}</div>
    </div></div>`;
  };
  render();
}

// =================================================================== pyrotechnie

const CATS = ['F1', 'F2', 'F3', 'F4', 'T1', 'T2'];
const PYRO_RE = /artifice|pyro|feu(x)? d|embrasement/i;

async function tabPyro(box) {
  const [P, O, Of] = await Promise.all([api('pyro_list'), api('overview'), api('offers_list')]);
  const pyroOffers = new Set(Of.offers.filter((o) => o.kind === 'pyrotechnie').map((o) => o.id));
  const firstDate = (c) => (c.data.repr?.dates || []).filter(Boolean).sort().find((d) => d >= today());
  const withDossier = new Set(P.dossiers.map((d) => d.contract_id).filter(Boolean));
  const upcoming = O.contracts.filter((c) => !c.data.test && firstDate(c));
  const isPyro = (c) => pyroOffers.has(c.data.presta?.offerId) || PYRO_RE.test(`${c.data.presta?.titre} ${c.data.presta?.genre} ${c.data.presta?.description}`);
  const todo = upcoming.filter((c) => isPyro(c) && !withDossier.has(c.id));
  const futur = P.dossiers.filter((d) => d.tir_date >= today());
  const passes = P.dossiers.filter((d) => d.tir_date < today()).reverse();
  const who = (d) => esc(d.data.tir?.commune || d.data.organisateur?.nom || 'Tir');
  const progress = (d) => { const n = d.steps.filter((s) => s.done).length; return `${n}/${d.steps.length}`; };
  const dossierCard = (d) => `<a class="card" href="#/outils/pyro/${d.id}" style="display:block;text-decoration:none;color:inherit"><div class="card-body" style="padding-top:12px">
      <div class="row"><b style="flex:1">🎆 ${who(d)} · ${fmtDL(d.tir_date)}</b><span class="badge ${d.late ? 'test' : d.next ? 'envoye' : 'signe'}">${d.late ? 'En retard' : d.next ? `Étapes ${progress(d)}` : 'Complet'}</span></div>
      <p class="note" style="margin:6px 0 0">${esc(d.data.organisateur?.nom || '')}${d.data.tir?.titre ? ` · ${esc(d.data.tir.titre)}` : ''}
      ${d.next ? `<br>Prochaine étape : <b>${esc(d.next.t)}</b> avant le ${fmtD(d.next.due)}${d.late ? ' <b class="warn-text">(dépassé)</b>' : ''}` : ''}</p></div></a>`;
  box.innerHTML = `
    <div class="alert info" style="margin-bottom:14px"><b>Déclaration obligatoire</b> à la mairie <b>et</b> à la préfecture du département, <b>1 mois au moins avant le tir</b>,
      dès qu'un article <b>F4 ou T2</b> est tiré (ou plus de 35 kg de matière active en F2, F3, T1). Au plus tard <b>5 jours avant</b> : liste de l'équipe de tir, agréments et certificats F4/T2.
      <br><span class="note">${P.liens.map((l) => `<a href="${esc(l.u)}" target="_blank" rel="noopener">${esc(l.t)}</a>`).join(' · ')}</span></div>
    <div class="row" style="gap:8px;flex-wrap:wrap;margin-bottom:12px"><button class="btn gold" id="pnew">＋ Nouveau dossier de tir</button>
      <button class="btn" id="pprof">Vos informations de prestataire (volet 2)</button></div>
    ${todo.length ? `<section class="panel" style="margin-bottom:16px"><h2>Contrats pyrotechniques sans dossier <span class="count">${todo.length}</span></h2>
      <div class="rows">${todo.map((c) => `<div class="r"><span class="when">${fmtD(firstDate(c))}</span><span class="grow">${esc(c.data.org.nom)}<br><span class="note">${esc(c.data.presta?.titre || '')}</span></span>
        <button class="btn small primary" data-mk="${c.id}">Créer le dossier</button></div>`).join('')}</div></section>` : ''}
    <h2 style="font-size:16px">Tirs à venir</h2>
    ${futur.length ? futur.map(dossierCard).join('') : '<div class="empty">Aucun dossier de tir à venir.</div>'}
    ${passes.length ? `<details style="margin-top:14px"><summary class="note" style="cursor:pointer">Tirs passés (${passes.length})</summary>${passes.map(dossierCard).join('')}</details>` : ''}`;
  const create = async (body) => { try { const d = await api('pyro_create', body); window.location.hash = `#/outils/pyro/${d.id}`; } catch (e) { toast(e.message); } };
  box.querySelectorAll('[data-mk]').forEach((b) => b.addEventListener('click', () => create({ contractId: b.dataset.mk })));
  box.querySelector('#pprof').onclick = () => profileEditor(P.profile);
  box.querySelector('#pnew').onclick = () => modal(`<h3>Nouveau dossier de tir</h3>
    <label class="f">Contrat (pour reprendre l'organisateur, le lieu et l'horaire)<select id="nc"><option value="">— Aucun contrat (saisie libre) —</option>
      ${upcoming.map((c) => `<option value="${c.id}">${esc(fmtD(firstDate(c)))} · ${esc(c.data.org.nom)} · ${esc(c.data.presta?.titre || '')}</option>`).join('')}</select></label>
    <label class="f" style="margin-top:10px">Date du tir<input type="date" id="nd"></label>
    <p class="note">Avec un contrat, la date de la représentation est reprise si vous laissez ce champ vide.</p>
    <div class="row" style="margin-top:12px"><span class="spacer"></span><button class="btn" data-close>Annuler</button><button class="btn primary" id="nok">Créer</button></div>`,
  (m, close) => { m.querySelector('#nok').onclick = () => { close(); create({ contractId: m.querySelector('#nc').value, date: m.querySelector('#nd').value }); }; });
}

/** Champ de formulaire lié à un chemin de l'objet édité. */
const inp = (path, label, val, attrs = '') => `<label class="f">${label}<input data-p="${path}" value="${esc(val ?? '')}" ${attrs}></label>`;
const chk = (path, label, val) => `<label class="check"><input type="checkbox" data-p="${path}" ${val ? 'checked' : ''}> ${label}</label>`;
const radio = (path, opts, val) => `<span class="row" style="gap:12px;flex-wrap:wrap">${opts.map(([v, l]) => `<label class="check"><input type="radio" name="${path}" data-p="${path}" value="${v}" ${String(val) === v ? 'checked' : ''}> ${l}</label>`).join('')}</span>`;
function bindFields(root, obj, onChange) {
  root.querySelectorAll('[data-p]').forEach((el) => el.addEventListener(el.type === 'checkbox' || el.type === 'radio' || el.tagName === 'SELECT' ? 'change' : 'input', () => {
    const keys = el.dataset.p.split('.');
    let o = obj; keys.slice(0, -1).forEach((k) => { o[k] ??= {}; o = o[k]; });
    const k = keys.at(-1);
    if (el.type === 'checkbox') o[k] = el.checked;
    else if (el.type === 'radio') { if (el.checked) o[k] = el.value === 'true' ? true : el.value === 'false' ? false : el.value; } else o[k] = el.value;
    onChange();
  }));
}

function profileEditor(p0) {
  const p = JSON.parse(JSON.stringify(p0));
  const team = () => (p.equipe || []).map((m, i) => `<div class="grid" style="margin-top:8px;border-top:1px solid var(--line);padding-top:8px">
      ${inp(`equipe.${i}.nom`, 'Nom et prénom', m.nom)}${inp(`equipe.${i}.role`, 'Rôle', m.role, 'placeholder="Artificier"')}
      ${inp(`equipe.${i}.certificat`, 'Certificat F4/T2 n° et niveau', m.certificat)}${inp(`equipe.${i}.certificatValide`, 'Valable jusqu\'au', m.certificatValide, 'type="date"')}
      ${inp(`equipe.${i}.agrement`, 'Agrément préfectoral (n°, préfecture)', m.agrement)}${inp(`equipe.${i}.agrementValide`, 'Valable jusqu\'au', m.agrementValide, 'type="date"')}
      <div class="full"><button class="btn small danger" data-rm="${i}">Retirer</button></div></div>`).join('');
  const html = () => `<h3>Vos informations de prestataire</h3>
    <p class="note">Saisies une fois, reprises dans chaque Cerfa (volet 2). L'adresse, le téléphone et l'e-mail de CREANYX viennent des Réglages.</p>
    <h4>Représentant de CREANYX</h4><div class="grid">${radio('civilite', [['Mme', 'Mme'], ['M', 'M.']], p.civilite)}<span></span>
      ${inp('nom', 'Nom', p.nom)}${inp('prenoms', 'Prénoms', p.prenoms)}${inp('portable', 'Portable', p.portable, 'type="tel"')}</div>
    <h4>Responsable de la mise en œuvre</h4><div class="grid">${inp('responsable.nom', 'Nom et prénom', p.responsable.nom)}
      <label class="f">Niveau du certificat F4/T2 habituellement requis<select data-p="responsable.niveau">${['N1', 'N2', 'Aucun'].map((n) => `<option ${p.responsable.niveau === n ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      ${inp('responsable.certificat', 'Certificat F4/T2 n°', p.responsable.certificat)}${inp('responsable.certificatValide', 'Valable jusqu\'au', p.responsable.certificatValide, 'type="date"')}
      ${inp('responsable.agrement', 'Agrément préfectoral (n°, préfecture)', p.responsable.agrement)}${inp('responsable.agrementValide', 'Valable jusqu\'au', p.responsable.agrementValide, 'type="date"')}</div>
    <h4>Équipe de tir habituelle</h4><div id="team">${team()}</div><button class="btn small" id="addm" style="margin-top:8px">＋ Ajouter un artificier</button>
    <h4>Catégories habituellement tirées</h4><div class="row" style="gap:12px;flex-wrap:wrap">${CATS.map((c) => chk(`categories.${c}`, c, p.categories[c])).join('')}</div>
    <h4>Fournisseurs des articles (nom et adresse)</h4><div class="grid">${p.fournisseurs.map((f, i) => inp(`fournisseurs.${i}`, `Fournisseur ${i + 1}`, f)).join('')}</div>
    <h4>Dépôts qui conservent les articles</h4>${p.depots.map((d, i) => `<div class="grid" style="margin-bottom:8px">${inp(`depots.${i}.nom`, `Société ${i + 1}`, d.nom)}${inp(`depots.${i}.adresse`, 'Adresse', d.adresse)}
      ${inp(`depots.${i}.date`, 'Date de l\'arrêté ICPE / agrément du dépôt', d.date)}${inp(`depots.${i}.prefecture`, 'Délivré par la préfecture de', d.prefecture)}${inp(`depots.${i}.capacite`, 'Capacité autorisée (kg de matière active)', d.capacite)}</div>`).join('')}
    <h4>Préparation des articles (grappage, retards, inflammateurs)</h4><div class="grid">${inp('prepa.nom', 'Société', p.prepa.nom)}${inp('prepa.adresse', 'Adresse', p.prepa.adresse)}
      ${inp('prepa.agrement', 'Agrément technique du', p.prepa.agrement)}${inp('prepa.arrete', 'et/ou arrêté préfectoral du', p.prepa.arrete)}${inp('prepa.prefecture', 'Délivré par la préfecture de', p.prepa.prefecture)}</div>
    <h4>Conseiller à la sécurité transport (matières dangereuses)</h4>${radio('cst.soumis', [['false', 'Non soumis'], ['true', 'Soumis']], String(p.cst.soumis))}
      <div class="grid" style="margin-top:6px">${inp('cst.nom', 'Nom du conseiller', p.cst.nom)}${inp('cst.certificat', 'N° de certificat', p.cst.certificat)}${inp('cst.valable', 'Valable jusqu\'au', p.cst.valable)}
      ${inp('cst.pour', 'Agissant pour le compte de', p.cst.pour)}${inp('cst.adresse', 'Adresse', p.cst.adresse)}${inp('cst.cp', 'Code postal', p.cst.cp)}${inp('cst.ville', 'Ville', p.cst.ville)}</div>
    <h4>Assurance couvrant les spectacles pyrotechniques</h4><div class="grid">${inp('assurance.assureur', 'Assureur', p.assurance.assureur)}${inp('assurance.police', 'Police n°', p.assurance.police)}
      ${inp('assurance.du', 'Valable du', p.assurance.du)}${inp('assurance.au', 'au', p.assurance.au)}${inp('assurance.montant', 'Montant des risques couverts', p.assurance.montant)}${inp('assurance.autres', 'Autres risques couverts', p.assurance.autres)}</div>
      <div class="row" style="gap:12px;flex-wrap:wrap;margin-top:6px">${chk('assurance.conservation', 'Conservation d\'explosifs', p.assurance.conservation)}${chk('assurance.montage', 'Montage', p.assurance.montage)}
      ${chk('assurance.tir', 'Tir en présence du public', p.assurance.tir)}${chk('assurance.transport', 'Transport', p.assurance.transport)}</div>
    <div class="row" style="margin-top:14px;position:sticky;bottom:0;background:#fff;padding:8px 0"><span class="spacer"></span><button class="btn" data-close>Annuler</button><button class="btn primary" id="psave">Enregistrer</button></div>`;
  modal(html(), (m, close) => {
    m.style.maxWidth = '760px';
    const wire = () => {
      bindFields(m, p, () => {});
      m.querySelector('#addm').onclick = () => { (p.equipe ||= []).push({ nom: '', role: 'Artificier', certificat: '', certificatValide: '', agrement: '', agrementValide: '' }); m.innerHTML = html(); wire(); };
      m.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', () => { p.equipe.splice(Number(b.dataset.rm), 1); m.innerHTML = html(); wire(); }));
      m.querySelector('[data-close]').onclick = close;
      m.querySelector('#psave').onclick = async () => { try { await api('pyro_profile_save', { profile: p }); close(); toast('Informations enregistrées'); } catch (e) { toast(e.message); } };
    };
    wire();
  });
}

async function pyroDossier(box, id) {
  let D; let P; let S; let docs; let DEPTS;
  try {
    let L;
    [D, L, S, docs] = await Promise.all([api('pyro_get', { id }), api('pyro_list'), store.getSettings(), api('docs_list')]);
    ({ profile: P, depts: DEPTS } = L);
  } catch (e) {
    box.innerHTML = `<div class="alert err">${esc(e.message)}</div><a href="#/outils/pyro">← Retour</a>`; return;
  }
  const d = D.data;
  const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {}); // PHP renvoie [] pour un objet vide
  d.tir = obj(d.tir); d.organisateur = obj(d.organisateur); d.steps = obj(d.steps); d.stockage = obj(d.stockage); d.tir.categories = obj(d.tir.categories); d.equipe ??= (P.equipe || []).map((m) => m.nom);
  let tirDate = D.tir_date;
  const save = debounce(async () => {
    try { D = await api('pyro_save', { id, tir_date: tirDate, data: d }); renderSteps(); box.querySelector('#psaved').textContent = '✓ Enregistré'; } catch (e) { toast(e.message); }
  }, 600);
  const changed = () => { box.querySelector('#psaved').textContent = 'Enregistrement…'; save(); };
  const t = d.tir; const o = d.organisateur; const st = d.stockage;
  const vault = (kind) => docs.docs.filter((x) => x.kind === kind);
  const okDoc = (kind) => vault(kind).some((x) => !x.valid_until || x.valid_until >= tirDate);
  box.innerHTML = `
    <div class="row" style="align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px"><a href="#/outils/pyro" class="btn small">← Dossiers</a>
      <h2 style="margin:0;flex:1">🎆 Tir du <input type="date" id="tdate" value="${esc(tirDate)}" style="width:auto;display:inline-block"></h2>
      <span class="note" id="psaved">✓ Enregistré</span></div>
    <div class="row" style="gap:8px;flex-wrap:wrap;margin-bottom:14px">
      <button class="btn gold" id="cerfa">⬇ Cerfa 14098*02 pré-rempli</button><button class="btn" id="team">⬇ Liste de l'équipe de tir (J-5)</button>
      <button class="btn" id="mail">✉ Message à l'organisateur</button><span class="spacer"></span><button class="btn small danger" id="pdel">Supprimer</button></div>
    <section class="panel" style="margin-bottom:16px"><h2>Échéancier</h2><div class="rows" id="steps"></div></section>
    <section class="panel" style="margin-bottom:16px"><h2>Pièces à joindre</h2>
      <ul class="pieces">
        <li><b>Organisateur</b> : schéma de mise en œuvre (zone de tir, points d'eau, accueil des secours, distances de sécurité) et liste des dispositions pour limiter les risques pour le public et le voisinage</li>
        <li>${okDoc('assurance') ? '✅' : '⚠️'} Attestation d'assurance de CREANYX couvrant les spectacles pyrotechniques ${okDoc('assurance') ? '(coffre-fort)' : '<a href="#/parametres/documents">à ajouter au coffre-fort</a>'}</li>
        <li>${okDoc('pyro_certificat') ? '✅' : '⚠️'} Certificats de qualification F4/T2 ${okDoc('pyro_certificat') ? `(${vault('pyro_certificat').length} au coffre-fort)` : '<a href="#/parametres/documents">à ajouter au coffre-fort</a>'} · ${okDoc('pyro_agrement') ? '✅' : '⚠️'} agréments préfectoraux — à la préfecture au plus tard 5 jours avant</li>
        ${P.cst.soumis ? `<li>${okDoc('pyro_cst') ? '✅' : '⚠️'} Diplôme du conseiller à la sécurité transport ou déclaration annuelle</li>` : ''}
        ${st.orga ? '<li>Stockage momentané : conditions de stockage (masse stockée, description de l\'installation, distances d\'isolement) — 15 jours au plus avant le tir</li>' : ''}
        <li>Le jour du tir : liste des articles (catégorie et calibre) à disposition de l'administration</li>
      </ul></section>
    <section class="panel" style="margin-bottom:16px"><h2>Volet 1 · Organisateur</h2><div class="grid">
      <label class="f">Préfecture (département du tir)<select data-p="tir.prefecture"><option value="">—</option>${Object.values(DEPTS).map((n) => `<option ${t.prefecture === n ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
      ${inp('tir.commune', 'Commune concernée', t.commune)}
      ${inp('organisateur.nom', 'Nom de l\'organisateur', o.nom)}<div>${radio('organisateur.civilite', [['Mme', 'Mme'], ['M', 'M.']], o.civilite)}</div>
      ${inp('organisateur.repNom', 'Nom du représentant', o.repNom)}${inp('organisateur.repPrenoms', 'Prénoms', o.repPrenoms)}
      ${inp('organisateur.adresse', 'Adresse', o.adresse)}${inp('organisateur.cp', 'Code postal', o.cp)}${inp('organisateur.ville', 'Ville', o.ville)}
      ${inp('organisateur.telephone', 'Téléphone', o.telephone)}${inp('organisateur.portable', 'Portable', o.portable)}${inp('organisateur.email', 'E-mail', o.email, 'type="email"')}</div></section>
    <section class="panel" style="margin-bottom:16px"><h2>Le spectacle</h2><div class="grid">
      <label class="f full">Adresse du lieu du tir<input data-p="tir.lieu" value="${esc(t.lieu || '')}"></label>
      ${inp('tir.heure', 'Heure du tir', t.heure, 'inputmode="numeric" placeholder="22"')}${inp('tir.minutes', 'Minutes', t.minutes, 'inputmode="numeric" placeholder="30"')}
      <div class="full"><span class="note">Masse totale de matière active supérieure à 35 kg :</span> ${radio('tir.plus35', [['true', 'oui'], ['false', 'non']], String(!!t.plus35))}</div>
      ${inp('tir.kg', 'Masse en kg (± 10 %)', t.kg, 'inputmode="decimal"')}${inp('tir.calibre', 'Calibre maximum (mm)', t.calibre, 'inputmode="numeric"')}
      <div class="full"><span class="note">Catégories utilisées :</span> <span class="row" style="gap:12px;flex-wrap:wrap">${CATS.map((c) => chk(`tir.categories.${c}`, c, t.categories?.[c])).join('')}</span></div>
      <div><span class="note">Niveau du certificat F4/T2 requis :</span> ${radio('tir.niveau', [['N1', 'N1'], ['N2', 'N2'], ['Aucun', 'Aucun']], t.niveau)}</div>
      <div><span class="note">Agrément préfectoral requis :</span> ${radio('tir.agrement', [['true', 'oui'], ['false', 'non']], String(!!t.agrement))}</div></div></section>
    <section class="panel" style="margin-bottom:16px"><h2>Stockage momentané fourni par l'organisateur</h2>
      ${radio('stockage.orga', [['false', 'Non'], ['true', 'Oui']], String(!!st.orga))}
      <div class="grid" id="stk" style="margin-top:8px" ${st.orga ? '' : 'hidden'}>${inp('stockage.adresse', 'Adresse du lieu de stockage', st.adresse)}${inp('stockage.responsable', 'Responsable du stockage (nom, prénom)', st.responsable)}
        ${inp('stockage.responsableTel', 'Portable du responsable', st.responsableTel)}${inp('stockage.gardiennage', 'Société de gardiennage (nom, adresse)', st.gardiennage)}
        ${inp('stockage.gardiennageTel', 'Portable de la société', st.gardiennageTel)}${inp('stockage.surveillant', 'ou personne chargée de la surveillance', st.surveillant)}${inp('stockage.surveillantTel', 'Portable', st.surveillantTel)}</div></section>
    <section class="panel"><h2>Équipe de tir</h2>
      ${(P.equipe || []).length || P.responsable.nom ? `<p class="note">Responsable de la mise en œuvre : <b>${esc(P.responsable.nom)}</b>. Cochez les artificiers présents sur ce tir :</p>
        <div class="row" style="gap:12px;flex-wrap:wrap">${(P.equipe || []).map((m) => `<label class="check"><input type="checkbox" data-eq="${esc(m.nom)}" ${d.equipe.includes(m.nom) ? 'checked' : ''}> ${esc(m.nom)}</label>`).join('') || '<span class="note">Aucun artificier enregistré.</span>'}</div>`
        : '<p class="note">Renseignez le responsable et l\'équipe dans « Vos informations de prestataire ».</p>'}
      <label class="f" style="margin-top:10px">Notes<textarea data-p="notes" rows="3">${esc(d.notes || '')}</textarea></label></section>`;

  function renderSteps() {
    box.querySelector('#steps').innerHTML = D.steps.map((s) => {
      const late = !s.done && s.due && s.due < today(); const n = s.due ? daysTo(s.due) : null;
      return `<div class="r"><label class="check" style="min-height:0;flex:1;align-items:flex-start"><input type="checkbox" data-step="${s.k}" ${s.done ? 'checked' : ''}>
        <span><b>${esc(s.t)}</b>${s.due ? ` · <span class="${late ? 'warn-text' : 'note'}">${s.done ? `fait le ${fmtD(s.done)}` : `avant le ${fmtD(s.due)}${n !== null && n >= 0 ? ` (J-${n})` : ' — dépassé'}`}</span>` : (s.done ? ` · <span class="note">fait le ${fmtD(s.done)}</span>` : '')}
        <br><span class="note">${esc(s.aide)}</span></span></label></div>`;
    }).join('');
    box.querySelectorAll('[data-step]').forEach((c) => c.addEventListener('change', () => { d.steps[c.dataset.step] = c.checked ? today() : null; changed(); }));
  }
  renderSteps();
  bindFields(box, d, () => { box.querySelector('#stk').hidden = !st.orga; changed(); });
  box.querySelector('#tdate').addEventListener('change', (e) => { if (e.target.value) { tirDate = e.target.value; changed(); } });
  box.querySelectorAll('[data-eq]').forEach((c) => c.addEventListener('change', () => {
    d.equipe = d.equipe.filter((n) => n !== c.dataset.eq); if (c.checked) d.equipe.push(c.dataset.eq); changed();
  }));
  box.querySelector('#pdel').onclick = async () => {
    if (!(await confirmBox('Supprimer ce dossier de tir ?', 'Supprimer'))) return;
    await api('pyro_delete', { id }); window.location.hash = '#/outils/pyro';
  };
  const name = () => `${(t.commune || o.nom || 'tir').replace(/[^\p{L}\p{N}]+/gu, '_')}_${tirDate}`;
  box.querySelector('#cerfa').onclick = async (e) => {
    e.target.disabled = true;
    try { downloadBytes(await fillCerfa(d, tirDate, P, S), `Cerfa_14098_declaration_spectacle_pyrotechnique_${name()}.pdf`); } catch (err) { toast(`PDF impossible : ${err.message}`); }
    e.target.disabled = false;
  };
  box.querySelector('#team').onclick = async () => {
    try { downloadBytes(await teamPdf(d, tirDate, P, S), `Equipe_de_tir_${name()}.pdf`); } catch (err) { toast(`PDF impossible : ${err.message}`); }
  };
  box.querySelector('#mail').onclick = () => {
    const limite = new Date(`${tirDate}T12:00:00`); limite.setMonth(limite.getMonth() - 1);
    const subject = `Déclaration du spectacle pyrotechnique du ${ddmmyyyy(tirDate)}${t.commune ? ` – ${t.commune}` : ''}`;
    const body = `Bonjour${o.repPrenoms || o.repNom ? ` ${[o.repPrenoms, o.repNom].filter(Boolean).join(' ')}` : ''},

Le feu d'artifice du ${fmtDL(tirDate)} doit être déclaré à la mairie de ${t.commune || 'la commune du tir'} et à la préfecture ${t.prefecture ? `(${t.prefecture}) ` : ''}au plus tard le ${fmtDL(limite.toISOString())}.

Vous trouverez ci-joint le formulaire Cerfa 14098*02 pré-rempli :
- volet 1 (organisateur) : merci de vérifier les informations, de le dater et de le signer ;
- volet 2 (prestataire) : rempli et signé par CREANYX.

À joindre de votre côté :
- le schéma de mise en œuvre (zone de tir, points d'eau, accueil des secours, distances de sécurité) ;
- la liste des dispositions prévues pour limiter les risques pour le public et le voisinage.

Nous transmettrons à la préfecture, au plus tard 5 jours avant le tir, la liste de l'équipe de tir, les agréments et les certificats de qualification.

Je reste à votre disposition pour toute question.

${S.president || ''}
${S.raisonSociale || 'CREANYX'}${S.telephone ? ` · ${S.telephone}` : ''}`;
    modal(`<h3>Message à l'organisateur</h3><p class="note">Téléchargez d'abord le Cerfa pré-rempli, puis joignez-le au message.</p>
      <label class="f">Objet<input id="ms" value="${esc(subject)}"></label><label class="f" style="margin-top:8px">Message<textarea id="mb" rows="16">${esc(body)}</textarea></label>
      <div class="row" style="margin-top:12px;gap:8px;flex-wrap:wrap"><button class="btn" id="mcopy">Copier le message</button><span class="spacer"></span>
        <button class="btn" data-close>Fermer</button><a class="btn primary" id="mto" href="#">Ouvrir dans ma messagerie</a></div>`, (m) => {
      const href = () => `mailto:${encodeURIComponent(o.email || '')}?subject=${encodeURIComponent(m.querySelector('#ms').value)}&body=${encodeURIComponent(m.querySelector('#mb').value)}`;
      m.querySelector('#mto').addEventListener('click', (ev) => { ev.currentTarget.href = href(); });
      m.querySelector('#mcopy').onclick = () => copyText(`${m.querySelector('#ms').value}\n\n${m.querySelector('#mb').value}`);
    });
  };
}

// ------------------------------------------------------------------ PDF

/** Texte compatible avec la police standard du PDF (WinAnsi). */
const winAnsi = (s) => String(s ?? '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/[^\x20-\x7E\xA0-\xFFœŒ€]/g, '');

/** Remplit le Cerfa 14098*02 officiel (formulaire PDF remplissable de service-public.fr). Les signatures restent à apposer. */
export async function fillCerfa(d, tirDate, P, S) {
  const { PDFDocument } = await pdfLib();
  const bytes = await fetchBytes(new URL('../cerfa/cerfa_14098-02.pdf', import.meta.url).toString());
  const pdf = await PDFDocument.load(bytes);
  const form = pdf.getForm();
  const set = (name, v) => { try { form.getTextField(name).setText(winAnsi(v)); } catch { /* champ absent */ } };
  const tick = (name, on) => { try { const c = form.getCheckBox(name); if (on) c.check(); else c.uncheck(); } catch { /* champ absent */ } };
  const t = d.tir || {}; const o = d.organisateur || {}; const st = d.stockage || {};
  const split = (s, n) => { s = String(s || ''); if (s.length <= n) return [s, '']; const i = s.lastIndexOf(' ', n); const k = i > n * 0.5 ? i : n; return [s.slice(0, k), s.slice(k).trim()]; };
  // Volet 1 : organisateur
  set('Préfecture', t.prefecture); set('Commune', t.commune);
  set('Nom de lorganisateur public ou privé', o.nom);
  tick('Check Box3', o.civilite === 'Mme'); tick('Check Box4', o.civilite === 'M');
  set('Nom nom de naissance  nom dusage', o.repNom); set('Prénoms 1', o.repPrenoms);
  const [a1, a2] = split(o.adresse, 60); set('Adresse de lorganisateur public ou privé', a1); set('Prénoms 2', a2); // 2e ligne d'adresse (nom de champ erroné dans le Cerfa)
  set('Code postal', o.cp); set('Ville', o.ville); set('Téléphone', o.telephone); set('Portable', o.portable); set('Adresse mail', o.email);
  const [l1, l2] = split(t.lieu, 75); const [l2a, l2b] = split(l2, 24);
  set('Adresse du lieu du tir 1', l1); set('Adresse du lieu du tir 2', l2a); set('Adresse du lieu du tir 3', l2b);
  set('Date du tir_es_:date', tirDate ? tirDate.split('-').reverse().join('/') : ''); set('Text5', t.heure); set('Text6', t.minutes);
  tick('Check Box10', t.plus35 === true); tick('Check Box11', t.plus35 === false); set('kg', t.kg);
  const cats = t.categories || {};
  [['Check Box7', 'F1'], ['Check Box8', 'F2'], ['Check Box9', 'F3'], ['Check Box12', 'F4'], ['Check Box13', 'T1'], ['Check Box14', 'T2']].forEach(([f, c]) => tick(f, !!cats[c]));
  set('Calibre maximum mis en œuvre durant le spectacle pyrotechnique', t.calibre);
  tick('Check Box15', t.niveau === 'N1'); tick('Check Box16', t.niveau === 'N2'); tick('Check Box17', t.niveau === 'Aucun');
  tick('Check Box18', t.agrement === true); tick('Check Box19', t.agrement === false);
  // Cadre 3 : prestataire (CREANYX)
  set('Nom du prestataire', [S.forme, S.raisonSociale].filter(Boolean).join(' '));
  tick('Check Box20', P.civilite === 'Mme'); tick('Check Box21', P.civilite === 'M');
  set('Nom nom de naissance nm dusage', P.nom); set('Prénoms', P.prenoms);
  set('Adresse du prestataire', S.adresse); set('Code postal_2', S.cp); set('Ville_2', S.ville);
  set('Téléphone_2', S.telephone); set('Portable_2', P.portable); set('Adresse email', S.email);
  // Cadre 4 : stockage momentané fourni par l'organisateur
  tick('Check Box22', !!st.orga); tick('Check Box23', !st.orga);
  if (st.orga) {
    set('Adresse du lieu de stockage momentané', st.adresse); set('identité nomprénom', st.responsable); set('téléphone portable obligatoire', st.responsableTel);
    const [g1, g2] = split(st.gardiennage, 50); set('coordonnées de la société de gardiennage nom  adresse 1', g1); set('coordonnées de la société de gardiennage nom  adresse 2', g2);
    set('téléphone portable obligatoire_2', st.gardiennageTel); set('identité de la personne physique nom  prénom', st.surveillant); set('téléphone portable obligatoire_3', st.surveillantTel);
  }
  set('Je déclare sur lhonneur M ou Mme représentant de lorganisateur', [o.repPrenoms, o.repNom].filter(Boolean).join(' '));
  // Volet 2 : provenance, conservation, préparation
  (P.fournisseurs || []).forEach((f, i) => set(`Fournisseur ${i + 1}Row1`, f));
  (P.depots || []).forEach((x, i) => {
    const k = `Société ${i + 1}`;
    set(`${k}Nom de la ou des sociétés qui conservent les articles pyrotechniques dépôt`, x.nom); set(`${k}Adresse`, x.adresse);
    set(`${k}Date de délivrance darrêté préfectoral de lICPE etou Agrément technique du dépôt`, x.date); set(`${k}Délivré par la préfecture de`, x.prefecture);
    set(`${k}Capacité autorisée en kg matière active`, x.capacite);
  });
  set('Nom de la société qui prépare les articles pyrotechniques 1', P.prepa.nom);
  const [p1, p2] = split(P.prepa.adresse, 80); set('Adresse', p1); set('Nom de la société qui prépare les articles pyrotechniques 2', p2);
  set('Agrément technique du', P.prepa.agrement); set('etou arrêté préfectoral du', P.prepa.arrete); set('Délivré par la préfecture de', P.prepa.prefecture);
  // Conseiller sécurité transport
  tick('Check Box37', !P.cst.soumis); tick('Check Box36', !!P.cst.soumis);
  if (P.cst.soumis) {
    set('Nom du Conseiller à la Sécurité Transport', P.cst.nom); set('N de Certificat', P.cst.certificat); set('Valable jusquau', P.cst.valable);
    set('Agissant pour le compte de Expéditeur Transporteuretc', P.cst.pour); set('Adresse_2', P.cst.adresse); set('CP', P.cst.cp); set('Ville_3', P.cst.ville);
  }
  // Assurance
  const A = P.assurance;
  set('Nom de lAssureur', A.assureur); set('Police n', A.police); set('Valable du', A.du); set('au', A.au);
  tick('Check Box34', !!A.conservation); tick('Check Box35', !!A.montage); tick('Check Box31', !!A.tir); tick('Check Box32', !!A.transport);
  tick('Check Box33', !!A.autres); set('fill_17', A.autres); set('Montant des risques couverts', A.montant);
  set('Je déclare sur lhonneur M ou Mme Représentant du prestataire', [P.prenoms, P.nom].filter(Boolean).join(' '));
  return pdf.save();
}

/** Liste de l'équipe de tir (à transmettre à la préfecture au plus tard 5 jours avant le tir). */
async function teamPdf(d, tirDate, P, S) {
  const { PDFDocument, StandardFonts, rgb } = await pdfLib();
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595.28, 841.89]);
  const f = await pdf.embedFont(StandardFonts.Helvetica); const b = await pdf.embedFont(StandardFonts.HelveticaBold);
  let y = 790;
  const line = (txt, { font = f, size = 10, x = 50, gap = 15, color = rgb(0, 0, 0) } = {}) => { page.drawText(winAnsi(txt), { x, y, size, font, color, maxWidth: 495 }); y -= gap; };
  const t = d.tir || {};
  line('Composition de l\'équipe de tir', { font: b, size: 16, gap: 22 });
  line(`Spectacle pyrotechnique du ${tirDate.split('-').reverse().join('/')}${t.heure ? ` à ${t.heure}h${t.minutes || '00'}` : ''} – ${t.commune || ''}`, { font: b, size: 11 });
  line(`Lieu du tir : ${t.lieu || ''}`); line(`Organisateur : ${d.organisateur?.nom || ''}`);
  line(`Prestataire : ${[S.forme, S.raisonSociale].filter(Boolean).join(' ')}, ${[S.adresse, S.cp, S.ville].filter(Boolean).join(' ')}`, { gap: 24 });
  line('Liste des personnes placées sous l\'autorité du responsable de la mise en œuvre, qui manipulent les articles pyrotechniques', { size: 9, gap: 12, color: rgb(0.3, 0.3, 0.3) });
  line('durant au moins l\'une des phases de la mise en œuvre (décret n° 2010-580 du 31 mai 2010 ; transmise au plus tard 5 jours avant le tir).', { size: 9, gap: 22, color: rgb(0.3, 0.3, 0.3) });
  const people = [{ ...P.responsable, role: 'Responsable de la mise en œuvre' }, ...(P.equipe || []).filter((m) => (d.equipe || []).includes(m.nom))];
  people.forEach((m, i) => {
    line(`${i + 1}. ${m.nom || '—'} – ${m.role || 'Artificier'}`, { font: b, size: 11 });
    line(`Certificat de qualification F4/T2 : ${m.certificat || '—'}${m.niveau ? ` (niveau ${m.niveau})` : ''}${m.certificatValide ? `, valable jusqu'au ${m.certificatValide.split('-').reverse().join('/')}` : ''}`, { x: 64 });
    line(`Agrément préfectoral : ${m.agrement || '—'}${m.agrementValide ? `, valable jusqu'au ${m.agrementValide.split('-').reverse().join('/')}` : ''}`, { x: 64, gap: 20 });
  });
  y -= 10;
  line('Pièces jointes : agrément préfectoral et certificat de qualification de chaque personne listée.', { size: 9, gap: 30 });
  line(`Fait le ${new Date().toLocaleDateString('fr-FR')}, ${S.president || ''}, ${S.qualite || ''}`);
  return pdf.save();
}
