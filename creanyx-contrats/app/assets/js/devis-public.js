// Page du client : lire le devis, le télécharger, l'accepter, poser une question ou ne pas donner suite.

import { api } from './store.js?v=dev';
import { esc, dateLongue, parseISO } from './util.js?v=dev';
import { modal, toast } from './ui.js?v=dev';
import { devisHTML, jourParis, prix, telechargeDevis, totalDevis } from './devis.js?v=dev';

window.__crxStarted = true;
const root = document.getElementById('root');
const token = decodeURIComponent(window.location.hash.replace(/^#/, '').trim());
const apercu = new URLSearchParams(window.location.search).has('apercu'); // « voir comme le client » depuis l'outil : ni compté, ni acceptable
const LOGO = new URL('../img/logo.png', import.meta.url).toString();

function message(titre, texte, c = {}) {
  root.innerHTML = `<div class="sign-top"><img src="${esc(c.logo || LOGO)}" alt="CREANYX"></div><div class="sign-card"><h1 style="margin-top:0">${esc(titre)}</h1><p>${esc(texte)}</p>${joindre(c)}</div>`;
}
const joindre = (c) => (c.telephone || c.email ? `<p class="row">${c.telephone ? `<a class="btn" href="tel:${esc(c.telephone.replace(/\s/g, ''))}">Appeler le ${esc(c.telephone)}</a>` : ''}${c.email ? `<a class="btn" href="mailto:${esc(c.email)}">Écrire un e-mail</a>` : ''}</p>` : '');

/** Fenêtre avec un formulaire : `envoyer(champs)` renvoie le devis à jour ; une erreur s'affiche sans rien perdre de la saisie. */
function formulaire(titre, champs, bouton, envoyer) {
  modal(`<h2 style="margin-top:0">${titre}</h2><form class="dv-form">${champs}<div role="alert"></div>
    <button class="btn gold" type="submit">${bouton}</button><button class="btn" type="button" data-close>Retour</button></form>`, (m, close) => {
    const f = m.querySelector('form'), b = f.querySelector('[type=submit]');
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (apercu) { toast('Aperçu : seul votre client peut répondre ici.'); return; }
      b.disabled = true;
      try { const p = await envoyer(Object.fromEntries(new FormData(f))); close(); draw(p); window.scrollTo(0, 0); root.querySelector('[role=status]')?.focus(); } catch (err) {
        f.querySelector('[role=alert]').innerHTML = `<div class="alert err">${esc(err.message)}</div>`; b.disabled = false;
      }
    });
  });
}

const accepter = (p) => formulaire(`Accepter le devis <span style="white-space:nowrap">${esc(p.number)}</span>`, `
  <label class="f">Votre nom et prénom<input name="name" autocomplete="name" required maxlength="200" value="${esc(p.data.org.representant)}"></label>
  <label class="f">Votre qualité <span class="hint">maire, présidente, responsable du CSE…</span><input name="quality" autocomplete="organization-title" maxlength="200" value="${esc(p.data.org.qualite)}"></label>
  <label class="check"><input type="checkbox" name="agree" required> J'accepte le devis ${esc(p.number)} d'un montant de ${prix(totalDevis(p.data.lignes))}, aux conditions indiquées.</label>
  <p class="note">Nous enregistrons votre nom, la date, l'heure et l'adresse IP de votre connexion : ils prouvent votre accord. Nous vous envoyons ensuite le contrat à signer en ligne.</p>`,
"J'accepte ce devis", (x) => api('devis_accept', { token, version: p.version, name: x.name, quality: x.quality, agree: x.agree === 'on' }));

const question = (p) => formulaire('Votre question', `
  <label class="f">Horaire, durée, budget, matériel : dites-nous ce qui vous arrangerait.<textarea name="message" rows="5" required minlength="3" maxlength="4000"></textarea></label>
  <p class="note">Nous vous répondons ${p.data.org.email ? `à ${esc(p.data.org.email)}` : 'par e-mail ou par téléphone'}.</p>`,
'Envoyer ma question', async (x) => { const q = await api('devis_question', { token, message: x.message }); return { ...q, merci: true }; });

const refuser = (p) => formulaire('Ne pas donner suite', `
  <label class="f">Pour quelle raison ? <span class="hint">facultatif, cela nous aide à mieux vous répondre la prochaine fois</span><textarea name="reason" rows="3" maxlength="1000"></textarea></label>`,
'Je ne donne pas suite', (x) => api('devis_refuse', { token, version: p.version, reason: x.reason }));

function draw(p) {
  const c = p.company, ouvert = p.status === 'envoye';
  document.title = `Devis ${p.number} – CREANYX`;
  if (p.status === 'brouillon') { message('Ce devis est en cours de modification', 'Nous vous envoyons bientôt la nouvelle version.', c); return; }
  if (!p.data) { message("Ce devis n'est plus disponible", 'Contactez-nous pour en recevoir un nouveau.', c); return; }
  const etat = {
    accepte: ['ok', `Votre accord est enregistré depuis le ${jourParis(p.closed_at)}. Nous vous envoyons le contrat à signer en ligne.`],
    refuse: ['info', `Vous n'avez pas donné suite à ce devis le ${jourParis(p.closed_at)}. Si vous changez d'avis, écrivez-nous ici.`],
    expire: ['warn', `Ce devis était valable jusqu'au ${dateLongue(parseISO(p.data.valable), { jour: false })}. Demandez-nous de le mettre à jour.`],
  }[p.status];
  root.innerHTML = `${apercu ? '<div class="alert info">Aperçu : voici ce que voit votre client. Les réponses sont coupées.</div>' : ''}
    ${p.merci ? '<div class="alert ok" role="status" tabindex="-1">Votre question est envoyée. Nous vous répondons vite.</div>' : ''}${etat ? `<div class="alert ${etat[0]}" role="status" tabindex="-1">${esc(etat[1])}</div>` : ''}
    ${devisHTML(p, c.logo || LOGO)}
    <div class="dv-suite"><button class="btn" data-act="pdf">Télécharger le PDF</button>${ouvert ? '<button class="btn" data-act="non">Je ne donne pas suite</button>' : ''}</div>
    <div class="actionbar">${ouvert ? "<button class=\"btn gold\" data-act=\"oui\">J'accepte ce devis</button>" : ''}<button class="btn" data-act="question">J'ai une question</button></div>`;
  const agir = { oui: () => accepter(p), question: () => question(p), non: () => refuser(p),
    pdf: async (b) => { b.disabled = true; b.textContent = 'Préparation du PDF…'; try { await telechargeDevis(p, c.logo || LOGO); } catch (e) { toast(e.message); } b.disabled = false; b.textContent = 'Télécharger le PDF'; } };
  root.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => agir[b.dataset.act](b)));
}

async function main() {
  if (token.length < 24) { message('Lien incomplet', 'Copiez le lien en entier depuis le message reçu.'); return; }
  try {
    const p = await api('devis_get', { token, apercu });
    if (p) draw(p); else message('Devis introuvable', "Ce lien n'est plus valable. Contactez-nous pour en recevoir un nouveau.");
  } catch (e) { message('Le devis ne peut pas être affiché', e.message); }
}
main();
