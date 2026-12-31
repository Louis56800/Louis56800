// Gagner plus avec une date signée : communes à prévenir autour, remerciement, date de l'an prochain, compagnie concernée. Calculs : lib/suite.php.

import { api } from './store.js?v=dev';
import { esc, dateLongue, parseISO, todayISO, toISO } from './util.js?v=dev';
import { toast, copyText, occupe, field, bindForm } from './ui.js?v=dev';
import { computeDates, isSigned } from './contract.js?v=dev';
import { carte, enregistreur } from './dossier.js?v=dev';

const jour = (iso) => dateLongue(parseISO(iso), { jour: false });
const liste = (l) => new Intl.ListFormat('fr').format(l);
const texte = (id, objet, corps) => `<p><b>Objet</b><br>${esc(objet)}</p><textarea id="${id}" rows="12" readonly aria-label="Message">${esc(corps)}</textarea>`;
const copie = (box, x) => box.querySelector('[data-copie-msg]').addEventListener('click', () => copyText(`${x.objet}\n\n${x.corps}`));

/** Cartes du bas d'un contrat. `versDevis` : crée le devis de l'an prochain. */
export async function suiteContrat(box, contrat, { versDevis }) {
  const { interne } = contrat, enregistre = enregistreur('contracts', contrat.id, interne), { first, last } = computeDates(contrat.data), midi = new Date().setHours(12, 0, 0, 0);
  const signe = isSigned(contrat), C = await api('compagnies_list');
  box.innerHTML = '<div data-autour></div><div data-apres></div><div data-compagnie></div>';
  const [autour, apres, compagnie] = box.children, note = (cle, x) => { interne[cle] = { ...interne[cle], ...x }; enregistre(cle); };

  if (signe && first && first > midi) {
    autour.innerHTML = carte('autour', 'Remplir autour de cette date', `<p class="note">L'équipe se déplace déjà. Une deuxième date, à moins de 40 km et dans les jours voisins, partage la route : le prix baisse, votre part monte.</p>
      <button type="button" class="btn gold" data-cherche-communes>Voir les communes proches</button><div data-res aria-live="polite"></div>`);
    autour.querySelector('[data-cherche-communes]').addEventListener('click', (e) => occupe(e.currentTarget, async () => {
      const A = await api('autour_get', { id: contrat.id }), avec = A.communes.filter((c) => c.email), res = autour.querySelector('[data-res]');
      res.innerHTML = `<p><b>${A.communes.length} communes autour de ${esc(A.lieu)}</b>${A.jours.length ? `<br>Jours libres : ${esc(liste(A.jours.map(jour)))}.` : '<br>Aucun jour voisin n\'est libre pour ce spectacle.'}</p>
        ${A.annuaire ? '' : '<div class="alert warn">L\'annuaire des mairies ne répond pas : les adresses manquent. Réessayez plus tard.</div>'}
        <div class="rows autour">${A.communes.map((c) => `<div><span class="when">${c.km} km</span><span class="grow"><b>${esc(c.nom)}</b><br><span class="note">${c.hab.toLocaleString('fr-FR')} habitants. ${c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : 'Pas d\'adresse'}</span></span></div>`).join('')}</div>
        ${avec.length ? `${texte('msgAutour', A.objet, A.corps)}<p class="note">Dans votre outil d'envoi, {{nom}} est remplacé par la colonne « phrase » du fichier.</p>
        <div class="row"><button type="button" class="btn" data-copie-msg>Copier le message</button><button type="button" class="btn" data-fichier>Télécharger ${avec.length} adresse${avec.length > 1 ? 's' : ''}</button></div>` : ''}`;
      if (!avec.length) return;
      copie(res, A);
      res.querySelector('[data-fichier]').addEventListener('click', () => {
        const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([A.csv], { type: 'text/csv;charset=utf-8' })); a.download = A.nom; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1e4);
        note('autour', { fait: todayISO() });
      });
    }));
  }

  if (signe && last && last < midi) {
    const A = await api('apres_get', { id: contrat.id }), fait = () => { apres.querySelector('[data-merci]').textContent = interne.apres?.merci ? `Remerciement envoyé le ${jour(interne.apres.merci)}.` : 'Remerciement pas encore envoyé.'; };
    apres.innerHTML = carte('apres', 'Après le spectacle', `<p data-merci></p>${texte('msgApres', A.objet, A.corps)}
      <div class="row">${A.email ? `<a class="btn gold" data-envoi href="mailto:${encodeURIComponent(A.email)}?subject=${encodeURIComponent(A.objet)}&body=${encodeURIComponent(A.corps)}">Écrire au client</a>` : ''}<button type="button" class="btn" data-copie-msg>Copier le message</button></div>
      <p><b>L'an prochain</b><br>La même fête tombera le ${esc(liste(A.an.map(jour)))}.</p><button type="button" class="btn" data-an>Préparer le devis de l'an prochain</button>
      <p><b>Une page sur cette date</b><br><span class="note">Un article en brouillon, à compléter avec vos photos. Rien n'est visible avant que vous le publiiez.</span></p><button type="button" class="btn" data-article>${A.article ? 'Ouvrir l\'article' : 'Préparer l\'article'}</button>`, !interne.apres?.merci);
    fait(); copie(apres, A);
    apres.querySelectorAll('[data-envoi], [data-copie-msg]').forEach((b) => b.addEventListener('click', () => { note('apres', { merci: todayISO() }); fait(); }));
    apres.querySelector('[data-an]').addEventListener('click', (e) => occupe(e.currentTarget, () => versDevis(A.an)));
    apres.querySelector('[data-article]').addEventListener('click', (e) => occupe(e.currentTarget, async () => { window.location.hash = `#/site/page/${encodeURIComponent(await api('apres_article', { id: contrat.id }))}`; }));
  }

  if (C.length) {
    const d = { compagnie: { id: '', verse: '', ...interne.compagnie } };
    compagnie.innerHTML = carte('compagnie', 'Compagnie', `<form class="grid"><label class="f full">Cette date apparaît dans l'espace de<select data-path="compagnie.id"><option value="">Aucune compagnie</option>${C.map((c) => `<option value="${esc(c.id)}">${esc(c.nom)}</option>`).join('')}</select></label>
      ${field('compagnie.verse', 'Part versée à la compagnie le', { type: 'date', attrs: `max="${todayISO()}"` })}</form><p class="note">La compagnie voit la date, l'état du contrat, le paiement et sa part. Jamais votre feuille de coût.</p>`);
    bindForm(compagnie.querySelector('form'), d, () => { interne.compagnie = d.compagnie; enregistre('compagnie'); })();
  }
}

/** Onglet Commercial, Compagnies : un lien privé par compagnie. */
export async function tabCompagnies(box) {
  const C = await api('compagnies_list'), refait = () => tabCompagnies(box), saisie = (c) => `<form class="grid" data-form="${esc(c?.id || '')}"><label class="f">Compagnie<input name="nom" maxlength="160" required value="${esc(c?.nom || '')}"></label>
    <label class="f">Part de CREANYX (%)<input name="part" inputmode="decimal" value="${esc(c?.part ?? '')}" placeholder="Celle du site"></label><div class="full"><button class="btn ${c ? '' : 'gold'}">${c ? 'Enregistrer' : 'Ajouter la compagnie'}</button></div></form>`;
  box.innerHTML = `<p class="note">Chaque compagnie a son lien privé : elle y voit ses dates, ses contrats et ses relevés. Elle déclare une date vendue, et le contrat se remplit tout seul. Pour lui montrer une date, choisissez-la en bas du contrat.</p>
    <div class="card"><div class="card-body" style="padding-top:12px">${saisie()}</div></div>
    ${C.map((c) => `<div class="card" data-id="${esc(c.id)}"><div class="card-body" style="padding-top:12px"><div class="row"><b style="flex:1">${esc(c.nom)}</b>${c.actif ? '' : '<span class="badge revoque">fermé</span>'}</div>
      <p class="note">${c.last_view_at ? `Ouvert la dernière fois le ${jour(toISO(new Date(c.last_view_at)))}.` : 'Pas encore ouvert.'}</p>
      ${c.actif ? `<div class="linkbox"><input readonly aria-label="Lien privé de ${esc(c.nom)}" value="${esc(c.url)}"><button class="btn small" data-copie>Copier</button></div>` : ''}
      <details><summary>Modifier</summary>${saisie(c)}<div class="row" style="margin-top:12px"><button class="btn small" data-lien>Changer le lien</button><button class="btn small" data-actif="${c.actif ? '' : 1}">${c.actif ? 'Fermer l\'espace' : 'Rouvrir l\'espace'}</button></div></details></div></div>`).join('') || '<div class="empty">Aucune compagnie pour l\'instant.</div>'}`;
  box.querySelectorAll('form').forEach((f) => f.addEventListener('submit', (e) => { e.preventDefault(); occupe(f.querySelector('button'), async () => { await api('compagnie_save', { id: f.dataset.form, ...Object.fromEntries(new FormData(f)) }); toast('Enregistré'); await refait(); }); }));
  box.querySelectorAll('[data-id]').forEach((k) => {
    const id = k.dataset.id, agit = (sel, x, dit) => k.querySelector(sel).addEventListener('click', (e) => occupe(e.currentTarget, async () => { await api('compagnie_save', { id, ...x }); toast(dit); await refait(); }));
    k.querySelector('[data-copie]')?.addEventListener('click', () => copyText(k.querySelector('.linkbox input').value));
    agit('[data-lien]', { lien: true }, 'Nouveau lien créé : l\'ancien ne marche plus');
    agit('[data-actif]', { actif: Boolean(k.querySelector('[data-actif]').dataset.actif) }, 'C\'est fait');
  });
}
