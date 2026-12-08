// Page publique des signataires de documents PDF (ouverte par le lien personnel reçu par e-mail).

import { api } from './store.js?v=dev';
import { esc } from './util.js?v=dev';
import { fetchBytes, sha256Bytes, buildSignedPdf, downloadBytes, safeFileName, fmtDateTimeFR } from './esign-core.js?v=dev';
import { signingView } from './esign-sign.js?v=dev';

window.__crxStarted = true;
const root = document.getElementById('root');
const token = decodeURIComponent(window.location.hash.replace(/^#/, '').trim());
const fileUrl = (id) => new URL(`../esign-file.php?t=${encodeURIComponent(token)}&f=${encodeURIComponent(id)}`, window.location.href).toString();
const PROOF_KEY = `crx-esign-proof-${token.slice(0, 12)}`;

function message(title, text, kind = 'info') {
  root.innerHTML = `<div class="sign-card"><h2 style="margin-top:0">${esc(title)}</h2><div class="alert ${kind}">${text}</div></div>`;
}

async function loadFiles(files) {
  return Promise.all(files.map(async (f) => {
    const bytes = await fetchBytes(fileUrl(f.id));
    if ((await sha256Bytes(bytes)) !== f.sha256) throw new Error(`Le document « ${f.title} » ne correspond pas à celui envoyé. Ne signez pas et contactez l'expéditeur.`);
    return { ...f, bytes };
  }));
}

function signersHTML(env) {
  return `<div class="note" style="margin-top:8px">Signataires : ${env.signers.map((s) => `${s.status === 'signe' ? '✔' : '○'} ${esc(s.name)}${s.owner ? ` (${esc(env.company)})` : ''}`).join(' · ')}</div>`;
}

/** Code à 6 chiffres envoyé par e-mail : renvoie la preuve de vérification (valable 2 heures). */
function verifyIdentity(env) {
  const saved = sessionStorage.getItem(PROOF_KEY);
  if (saved) return Promise.resolve(saved);
  return new Promise((resolve, reject) => {
    const back = document.createElement('div'); back.className = 'modal-back';
    back.innerHTML = `<div class="modal" role="dialog" aria-modal="true"><h3>Vérification de votre identité</h3>
      <p id="otpInfo">Envoi d'un code à 6 chiffres à <b>${esc(env.emailMasked)}</b>…</p>
      <label class="f">Code reçu par e-mail<input id="otp" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]*" style="font-size:22px;letter-spacing:.3em;text-align:center"></label>
      <div id="otpErr"></div>
      <div class="row" style="margin-top:12px"><button class="btn small" id="otpAgain">Renvoyer un code</button><span class="spacer"></span>
      <button class="btn" id="otpX">Annuler</button><button class="btn gold" id="otpGo">Valider</button></div>
      <p class="note" style="margin-bottom:0">Pensez à regarder dans les courriers indésirables. Le code est valable 10 minutes.</p></div>`;
    document.body.appendChild(back);
    const $ = (s) => back.querySelector(s);
    const err = (m) => { $('#otpErr').innerHTML = m ? `<div class="alert err" style="margin-top:10px">${esc(m)}</div>` : ''; };
    const send = async () => {
      err('');
      try { const r = await api('esig_code', { token }); $('#otpInfo').innerHTML = `Un code à 6 chiffres vient d'être envoyé à <b>${esc(r.sentTo)}</b>.`; $('#otp').focus(); } catch (e) { $('#otpInfo').textContent = 'Le code n\'a pas pu être envoyé.'; err(e.message); }
    };
    $('#otpAgain').onclick = send;
    $('#otpX').onclick = () => { back.remove(); reject(new Error('Signature non finalisée : le code de vérification n\'a pas été saisi.')); };
    const go = async () => {
      const code = $('#otp').value.replace(/\D/g, '');
      if (code.length !== 6) { err('Saisissez les 6 chiffres du code.'); return; }
      $('#otpGo').disabled = true;
      try {
        const r = await api('esig_verify', { token, code });
        sessionStorage.setItem(PROOF_KEY, r.proof);
        back.remove(); resolve(r.proof);
      } catch (e) { err(e.message); $('#otpGo').disabled = false; }
    };
    $('#otpGo').onclick = go;
    $('#otp').addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    send();
  });
}

async function downloadSigned(env, f) {
  const bytes = await fetchBytes(fileUrl(f.id));
  const out = await buildSignedPdf(bytes, f, { envelope: { id: env.envelope, title: env.title, completed_at: env.completed_at }, files: env.files, signers: env.signers, company: env.company });
  downloadBytes(out, `${safeFileName(f.title)}_SIGNE.pdf`);
}

async function main(notice = '') {
  if (!token || token.length < 24) { message('Lien incomplet', 'Le lien est incomplet. Copiez-le en entier depuis l\'e-mail reçu.', 'err'); return; }
  let env;
  try { env = await api('esig_get', { token }); } catch (e) { message('Erreur', esc(e.message), 'err'); return; }
  if (!env) { message('Lien introuvable', 'Ce lien n\'existe pas ou a été supprimé.', 'err'); return; }
  if (env.status === 'brouillon') { message('Pas encore disponible', 'Ces documents n\'ont pas encore été envoyés pour signature.', 'warn'); return; }
  if (env.status === 'revoque') { message('Envoi annulé', 'Cet envoi a été annulé par l\'expéditeur. Si vous avez reçu un nouveau lien, utilisez-le.', 'warn'); return; }
  if (env.status === 'expire') { message('Lien expiré', 'Ce lien a expiré. Contactez l\'expéditeur pour recevoir un nouvel envoi.', 'warn'); return; }
  const me = env.signers.find((s) => s.key === env.me);
  const n = env.files.length;
  const test = env.is_test ? '<div class="alert warn" style="margin:0 0 10px">🧪 Envoi de TEST : sans valeur juridique.</div>' : '';
  const ok = notice ? `<div class="alert ok">${esc(notice)}</div>` : '';

  if (env.status === 'signe') {
    root.innerHTML = `${ok}<div class="sign-card">${test}<div class="alert ok" style="margin:0">✔ « ${esc(env.title)} » est signé par tous les signataires (le ${fmtDateTimeFR(env.completed_at)}).</div>
      <p style="margin-bottom:6px"><b>Vos exemplaires signés</b> (avec certificat de signature) :</p>
      <div class="es-dl">${env.files.map((f) => `<button class="btn primary" data-dl="${f.id}">⬇ ${esc(f.title)}</button>`).join('')}</div>
      <div id="dlErr"></div>
      <p class="note" style="margin-top:10px">Ce lien reste valable : vous pourrez retélécharger vos exemplaires à tout moment. Si rien ne se passe, ouvrez le lien dans Safari ou Chrome (et non dans l'application de messagerie).</p></div>`;
    root.querySelectorAll('[data-dl]').forEach((b) => {
      b.onclick = async () => {
        const label = b.textContent; b.disabled = true; b.textContent = 'Préparation du PDF…';
        try { await downloadSigned(env, env.files.find((f) => f.id === b.dataset.dl)); } catch (e) { root.querySelector('#dlErr').innerHTML = `<div class="alert err" style="margin-top:10px">${esc(e.message)}</div>`; }
        b.disabled = false; b.textContent = label;
      };
    });
    return;
  }
  if (me?.status === 'signe') {
    root.innerHTML = `${ok}<div class="sign-card">${test}<div class="alert ok" style="margin:0">✔ Vous avez signé le ${fmtDateTimeFR(me.signed_at)}. Vous recevrez un e-mail dès que tous les signataires auront signé, pour télécharger vos exemplaires.</div>${signersHTML(env)}</div>`;
    return;
  }

  root.innerHTML = `<div class="steps"><span><b>1.</b> Lisez ${n > 1 ? `les ${n} documents` : 'le document'}</span><span>·</span><span><b>2.</b> Remplissez les zones en couleur</span><span>·</span><span><b>3.</b> Signez avec le code reçu par e-mail</span></div>
    <div class="sign-card" style="margin-top:12px">${test}
      <b>${esc(env.title)}</b><div class="note">Envoyé par ${esc(env.company)} à ${esc(me?.name || '')}</div>
      ${env.message ? `<p style="white-space:pre-line;margin:10px 0 0">${esc(env.message)}</p>` : ''}
      ${signersHTML(env)}
    </div>
    <div id="docs" style="margin-top:14px"><p class="note">Chargement des documents…</p></div>
    <p class="note" style="margin-top:14px">Signature électronique (règlement eIDAS, art. 1366 et 1367 du Code civil). La date, l'heure, votre adresse IP, la validation du code reçu par e-mail et l'empreinte de chaque document sont enregistrées comme preuve.</p>`;
  let files;
  try { files = await loadFiles(env.files); } catch (e) { root.querySelector('#docs').innerHTML = `<div class="alert err">${esc(e.message)}</div>`; return; }
  await signingView(root.querySelector('#docs'), {
    files, signers: env.signers, me: env.me,
    onSubmit: async (payload) => {
      const proof = await verifyIdentity(env);
      try {
        const res = await api('esig_submit', { token, proof, ...payload });
        sessionStorage.removeItem(PROOF_KEY);
        window.scrollTo(0, 0);
        await main(res.status === 'signe' ? 'Merci ! Tous les documents sont signés. Téléchargez vos exemplaires ci-dessous.' : 'Merci ! Votre signature est enregistrée.');
      } catch (e) {
        if (/code/i.test(e.message)) sessionStorage.removeItem(PROOF_KEY);
        throw e;
      }
    },
  });
}

main();
