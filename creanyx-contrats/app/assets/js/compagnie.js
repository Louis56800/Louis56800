// Espace d'une compagnie : page à lien privé. Ses dates, l'état des contrats, sa part, et le formulaire d'une nouvelle date.

import { api } from './store.js?v=dev';
import { esc, dateLongue, parseISO, todayISO } from './util.js?v=dev';
import { prix } from './devis.js?v=dev';

window.__crxStarted = true;
const root = document.getElementById('root'), token = decodeURIComponent(window.location.hash.slice(1).trim());
const LOGO = new URL('../img/logo.png', import.meta.url).toString();
const jour = (iso) => dateLongue(parseISO(iso), { jour: false });
const tete = (titre, sous = '') => `<div class="prog-head"><img src="${LOGO}" alt="CREANYX"><h1>${esc(titre)}</h1>${sous ? `<p>${esc(sous)}</p>` : ''}</div>`;

/** Où en est l'argent d'une date. */
const paiement = (x) => (x.verse ? `Votre part a été versée le ${jour(x.verse)}.` : x.payee ? `Le client a payé le ${jour(x.payee)}. Votre part arrive sous 15 jours.`
  : !x.signe ? 'Le contrat doit être signé avant le spectacle.' : (x.dates.at(-1) || '9') < todayISO() ? 'En attente du paiement du client.' : 'Le client paie après le spectacle.');
const ligne = (t, v, fort) => `<tr><${fort ? 'th' : 'td'}>${t}</${fort ? 'th' : 'td'}><${fort ? 'th' : 'td'} class="n">${prix(v)}</${fort ? 'th' : 'td'}></tr>`;
const date = (x) => `<article class="sign-card"><h2>${esc(x.titre)}</h2><p>${esc([x.dates.map(jour).join(', '), x.lieu].filter(Boolean).join('. '))}<br><span class="note">${esc(x.client)}. Contrat ${esc(x.ref)}.</span></p>
  <p><b>${esc(x.etat)}.</b> ${esc(paiement(x))}</p>
  <table class="plain">${'achat' in x ? ligne('Votre prix', x.achat, true) : `${ligne('Prix de vente', x.vente)}${ligne(`CREANYX, ${x.taux.toLocaleString('fr-FR')} %`, x.nous)}${ligne('Votre part', x.reste, true)}`}</table>
  ${'achat' in x ? '' : '<p class="note">Votre part paie les salaires, les cotisations, les frais et la compagnie.</p>'}</article>`;

const champ = (nom, texte, attrs = '') => `<label class="f">${texte}<input name="${nom}" maxlength="200" ${attrs}></label>`;
function affiche(P, dit = '') {
  const titres = [...new Set(P.dates.map((x) => x.titre))], c = P.contact;
  document.title = `${P.nom}, votre espace CREANYX`;
  root.innerHTML = `${tete(P.nom, 'Vos dates, vos contrats et vos relevés.')}<div role="status">${dit ? `<div class="alert ok">${dit}</div>` : ''}</div>
    ${P.attente.length ? `<section class="sign-card"><h2>Dates reçues</h2><p class="note">CREANYX prépare le contrat.</p>${P.attente.map((x) => `<p><b>${esc(x.titre)}</b><br>${esc([jour(x.date), x.lieu, x.client].join(', '))}</p>`).join('')}</section>` : ''}
    ${P.dates.map(date).join('') || (P.attente.length ? '' : '<div class="sign-card"><p>Aucune date pour l\'instant. Déclarez la première ci-dessous.</p></div>')}
    ${P.dates.length ? '<p class="sans-papier"><button type="button" class="btn" id="imprime">Imprimer mes relevés</button></p>' : ''}
    <section class="sign-card sans-papier"><h2>Déclarer une date vendue</h2><p class="note">CREANYX fait le contrat, la facture et les déclarations.</p>
      <form class="grid" novalidate>${champ('spectacle', 'Spectacle', 'list="titres" required')}<datalist id="titres">${titres.map((t) => `<option value="${esc(t)}">`).join('')}</datalist>${champ('date', 'Date', `type="date" min="${todayISO()}" required`)}
        ${champ('org', 'Client', 'required placeholder="Mairie, association, entreprise"')}${champ('place', 'Lieu', 'required placeholder="Salle, code postal et ville"')}
        ${champ('prix', 'Prix de vente (€)', 'inputmode="decimal" required')}${champ('name', 'Personne à joindre chez le client')}
        ${champ('email', 'Son e-mail', 'type="email"')}${champ('phone', 'Son téléphone', 'type="tel"')}
        <label class="f full">À savoir<textarea name="message" rows="3" maxlength="4000" placeholder="Horaires, repas, hébergement, équipe"></textarea></label>
        <div class="full" role="alert"></div><div class="full"><button class="btn gold" style="width:100%">Envoyer la date</button></div></form></section>
    <p class="prog-foot">Une question ? ${c.telephone ? `<a href="tel:${esc(c.telephone.replace(/[^\d+]/g, ''))}">${esc(c.telephone)}</a>, ` : ''}<a href="mailto:${esc(c.email)}">${esc(c.email)}</a></p>`;
  root.querySelector('#imprime')?.addEventListener('click', () => window.print());
  const f = root.querySelector('form'), b = f.querySelector('button');
  f.addEventListener('submit', async (e) => {
    e.preventDefault(); b.disabled = true;
    try { await api('compagnie_date', { token, ...Object.fromEntries(new FormData(f)) }); affiche(await api('compagnie_get', { token }), 'Date envoyée. CREANYX prépare le contrat.'); window.scrollTo(0, 0); }
    catch (err) { f.querySelector('[role=alert]').innerHTML = `<div class="alert err">${esc(err.message)}</div>`; b.disabled = false; }
  });
}

const message = (t, d) => { root.innerHTML = `${tete(t)}<div class="sign-card"><p>${esc(d)}</p></div>`; };
if (token.length < 24) message('Lien incomplet', 'Copiez le lien en entier depuis le message reçu.');
else {
  try { const P = await api('compagnie_get', { token }); if (P) affiche(P); else message('Lien fermé', 'Ce lien ne marche plus. Demandez le nouveau à CREANYX.'); } catch (e) { message('Erreur', e.message); }
}
