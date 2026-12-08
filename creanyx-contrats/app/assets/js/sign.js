// Page publique de signature (ouverte par le client via le lien secret).

import { store } from './store.js?v=dev';
import { buildFromSnapshot } from './contract.js?v=dev';
import { contractHTML, contractPDF, downloadPDF, fileName, signedFromRequest } from './render.js?v=dev';
import { esc, canonicalJSON, sha256Hex, urlToDataURL } from './util.js?v=dev';
import { SIGN_FONTS, typedSignaturePNG } from './esign-core.js?v=dev';

window.__crxStarted = true;
const root = document.getElementById('root');
const token = decodeURIComponent(window.location.hash.replace(/^#/, '').trim());
const IMG = { logo: new URL('../img/logo.png', import.meta.url).toString(), signature: new URL('../img/signature.png', import.meta.url).toString() };
const fmtDT = (iso) => (iso ? new Date(iso).toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' }) : '—');

function message(title, text, kind = 'info') {
  root.innerHTML = `<div class="sign-card"><h2 style="margin-top:0">${esc(title)}</h2><div class="alert ${kind}">${text}</div></div>`;
}

async function imagesFor(snap) {
  return {
    logo: snap.settings.logo || await urlToDataURL(IMG.logo),
    signature: snap.settings.signature || await urlToDataURL(IMG.signature),
  };
}

// --------------------------------------------------------- pavé de signature

function signaturePad(canvas, onChange) {
  const ctx = canvas.getContext('2d');
  let drawing = false, last = null, empty = true;
  function resize() {
    const r = canvas.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    const data = empty ? null : canvas.toDataURL();
    canvas.width = r.width * dpr; canvas.height = r.height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#111'; ctx.lineWidth = 2.4;
    if (data) { const img = new Image(); img.onload = () => ctx.drawImage(img, 0, 0, r.width, r.height); img.src = data; }
  }
  const pos = (e) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault(); canvas.setPointerCapture(e.pointerId); drawing = true; last = pos(e);
    ctx.beginPath(); ctx.arc(last.x, last.y, 1.2, 0, Math.PI * 2); ctx.fillStyle = '#111'; ctx.fill();
    if (empty) { empty = false; onChange(false); }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drawing) return; e.preventDefault();
    const p = pos(e);
    ctx.beginPath(); ctx.moveTo(last.x, last.y);
    const mx = (last.x + p.x) / 2, my = (last.y + p.y) / 2;
    ctx.quadraticCurveTo(last.x, last.y, mx, my); ctx.lineTo(p.x, p.y); ctx.stroke();
    last = p;
  });
  const end = () => { drawing = false; };
  canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end); canvas.addEventListener('pointerleave', end);
  window.addEventListener('resize', resize);
  resize();
  return {
    isEmpty: () => empty,
    clear() { ctx.clearRect(0, 0, canvas.width, canvas.height); empty = true; onChange(true); },
    /** PNG recadré sur le tracé, fond transparent. */
    toPNG() {
      const w = canvas.width, h = canvas.height;
      const px = ctx.getImageData(0, 0, w, h).data;
      let x0 = w, y0 = h, x1 = 0, y1 = 0;
      for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
        if (px[(y * w + x) * 4 + 3] > 10) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      }
      if (x1 <= x0 || y1 <= y0) return null;
      const pad = 8, cw = x1 - x0 + pad * 2, ch = y1 - y0 + pad * 2;
      const scale = Math.min(1, 700 / cw);
      const out = document.createElement('canvas');
      out.width = Math.round(cw * scale); out.height = Math.round(ch * scale);
      out.getContext('2d').drawImage(canvas, x0 - pad, y0 - pad, cw, ch, 0, 0, out.width, out.height);
      return out.toDataURL('image/png');
    },
  };
}

// --------------------------------------------------------- rendu

async function main() {
  if (!token || token.length < 24) { message('Lien incomplet', 'Le lien de signature est incomplet. Copiez-le en entier depuis l\'e-mail reçu.', 'err'); return; }
  let req;
  try { req = await store.getPublicRequest(token); } catch (e) { message('Erreur', esc(e.message), 'err'); return; }
  if (!req) {
    message('Lien introuvable', `Ce lien de signature n'existe pas ou a été supprimé.`, 'err');
    return;
  }
  if (req.status === 'revoque') { message('Lien remplacé', 'Ce lien a été désactivé : une nouvelle version du document vous a probablement été envoyée. Utilisez le lien le plus récent ou contactez CREANYX.', 'warn'); return; }
  if (req.status === 'expire') { message('Lien expiré', 'Ce lien de signature a expiré. Contactez CREANYX pour en recevoir un nouveau.', 'warn'); return; }

  const snap = req.snapshot;
  const integrity = (await sha256Hex(canonicalJSON(snap))) === req.doc_hash;
  if (!integrity) { message('Document non vérifiable', "L'empreinte du document ne correspond pas. Ne signez pas et contactez CREANYX.", 'err'); return; }
  const doc = buildFromSnapshot(snap);
  const isAv = doc.kind === 'avenant';
  const what = isAv ? `l'avenant n°${doc.number}` : 'le contrat';
  const previewImg = { logo: snap.settings.logo || IMG.logo, signature: snap.settings.signature || IMG.signature };
  const signed = signedFromRequest(req, fmtDT);
  const me = req.signers[req.me] || {};
  const others = req.signers.filter((x) => x.idx !== req.me);
  const othersHTML = others.length ? `<div class="note" style="margin-top:8px">Signataires : ${req.signers.map((x) => `${x.status === 'signe' ? '✔' : '○'} ${esc(x.name || 'signataire')}${x.organisme ? ` (${esc(x.organisme)})` : ''}`).join(' · ')}</div>` : '';
  const docsHTML = (req.docs || []).length ? `<div class="sign-docs"><b>Documents de CREANYX</b> <span class="note">(attestations, fiche technique)</span><br>
    ${req.docs.map((x) => `<a class="btn small" href="doc.php?t=${encodeURIComponent(token)}&amp;d=${encodeURIComponent(x.id)}" target="_blank" rel="noopener">📄 ${esc(x.label)}</a>`).join('')}</div>` : '';
  const dlSigned = async () => downloadPDF(contractPDF(doc, await imagesFor(snap), signed), fileName(doc, '_SIGNE'));

  if (req.status === 'signe') {
    root.innerHTML = `<div class="sign-card"><div class="alert ok" style="margin:0">✔ ${isAv ? `Avenant n°${doc.number}` : 'Contrat'} signé${req.signers.length > 1 ? ' par toutes les parties' : ` par <b>${esc(me.name)}</b>`} le ${fmtDT(req.signed_at)}.</div>
      <div class="row" style="margin-top:12px"><button class="btn primary" id="dl">⬇ Télécharger ${what} signé (PDF)</button></div>
      <p class="note" style="margin-top:10px">Ce lien reste valable : vous pourrez retélécharger votre exemplaire à tout moment. Si rien ne se passe, ouvrez le lien dans Safari ou Chrome (et non dans l'application de messagerie).</p>${docsHTML}</div>
      <div style="margin-top:18px">${contractHTML(doc, previewImg, signed)}</div>`;
    root.querySelector('#dl').onclick = dlSigned;
    return;
  }
  if (me.status === 'signe') {
    root.innerHTML = `<div class="sign-card"><div class="alert ok" style="margin:0">✔ Vous avez signé ${what} le ${fmtDT(me.signed_at)}.
      En attente ${others.filter((x) => x.status !== 'signe').length > 1 ? 'des autres signataires' : "de l'autre signataire"} : vous pourrez télécharger l'exemplaire complet depuis ce lien une fois toutes les signatures recueillies.</div>${othersHTML}${docsHTML}</div>
      <div style="margin-top:18px">${contractHTML(doc, previewImg, signed)}</div>`;
    return;
  }

  const org = me.organisme || snap.data.org.nom;
  root.innerHTML = `
    <div class="steps"><span><b>1.</b> Lisez ${isAv ? "l'avenant" : 'le contrat'}</span><span>·</span><span><b>2.</b> Signez en bas de page</span><span>·</span><span><b>3.</b> Téléchargez votre exemplaire</span></div>
    <div class="sign-card" style="margin-top:12px">
      <div class="row"><div><b>${esc(doc.title)}</b><div class="note">Réf. ${esc(isAv ? doc.displayRef : `${snap.ref} – version ${snap.version}`)} – proposé par CREANYX à ${esc(snap.data.org.nom)}</div></div>
      <span class="spacer"></span><button class="btn small" id="dlDraft">⬇ PDF</button></div>${othersHTML}${docsHTML}
    </div>
    <div style="margin-top:18px" id="doc">${contractHTML(doc, previewImg, signed)}</div>
    <div class="sign-card" id="signCard">
      <h2 style="margin-top:0">Signature${req.signers.length > 1 ? ` – ${esc(org)}` : ''}</h2>
      <div class="grid">
        <label class="f">Nom et prénom du signataire<input id="sName" value="${esc(me.name || '')}" autocomplete="name"></label>
        <label class="f">Qualité<input id="sQual" value="${esc(me.quality || '')}" placeholder="Maire, Président(e)…"></label>
        <label class="f full">E-mail<input id="sEmail" type="email" value="${esc(me.email || '')}" autocomplete="email"></label>
      </div>
      <div class="es-tabs es-sigmode" role="tablist" style="margin-top:14px">
        <button type="button" role="tab" class="es-tab on" data-mode="draw" aria-selected="true">✍︎ Dessiner</button>
        <button type="button" role="tab" class="es-tab" data-mode="type" aria-selected="false">Aa Signature toute faite</button></div>
      <div id="paneDraw">
        <p class="note" style="margin:0 0 6px">Signez dans le cadre ci-dessous (doigt, stylet ou souris) :</p>
        <div class="pad-wrap"><canvas id="pad"></canvas><div class="pad-hint" id="padHint">Signez ici</div></div>
        <div class="row" style="margin-top:6px"><button class="btn small" id="clear">Effacer</button></div></div>
      <div id="paneType" hidden>
        <p class="note" style="margin:0 0 6px">Votre nom ci-dessus, écrit dans le style choisi :</p>
        <div class="es-fonts" role="radiogroup" aria-label="Style de signature">${SIGN_FONTS.map((f, i) => `<button type="button" role="radio" class="es-font${i ? '' : ' on'}" data-font="${f.id}" aria-label="${esc(f.label)}" aria-checked="${!i}"><span style="font-family:'${f.family}',cursive"></span></button>`).join('')}</div></div>
      <label class="check" style="margin-top:12px"><input type="checkbox" id="consent"> J'ai lu l'intégralité du document et j'en accepte les termes. Je suis habilité(e) à signer au nom de ${esc(org)}.</label>
      <div id="err"></div>
      <div class="row" style="margin-top:12px">
        <button class="btn gold" id="sign" style="flex:1" disabled>✍︎ Signer ${isAv ? "l'avenant" : 'le contrat'}</button>
      </div>
      <p class="note" style="margin-top:14px">Une modification est nécessaire ? <a href="#" id="askChange">Demander une modification à CREANYX</a></p>
      <p class="note">Signature électronique (art. 1366 et 1367 du Code civil). La date, l'heure, votre adresse IP et l'empreinte du document sont enregistrées comme preuve.</p>
    </div>`;

  root.querySelector('#dlDraft').onclick = async () => downloadPDF(contractPDF(doc, await imagesFor(snap)), fileName(doc));

  const btn = root.querySelector('#sign');
  const consent = root.querySelector('#consent');
  const pad = signaturePad(root.querySelector('#pad'), (empty) => { root.querySelector('#padHint').hidden = !empty; refresh(); });
  // Dessiner, ou signature toute faite (le nom tapé, écrit dans une police manuscrite)
  let mode = 'draw', font = SIGN_FONTS[0].id;
  const nameVal = () => root.querySelector('#sName').value.trim();
  function refresh() {
    root.querySelectorAll('.es-font span').forEach((sp) => { sp.textContent = nameVal() || 'Prénom Nom'; });
    btn.disabled = (mode === 'draw' && pad.isEmpty()) || !consent.checked || nameVal().length < 2;
  }
  root.querySelectorAll('[data-mode]').forEach((b) => { b.onclick = () => {
    mode = b.dataset.mode;
    root.querySelectorAll('[data-mode]').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', x === b); });
    root.querySelector('#paneDraw').hidden = mode !== 'draw'; root.querySelector('#paneType').hidden = mode !== 'type';
    refresh();
  }; });
  root.querySelectorAll('.es-font').forEach((b) => { b.onclick = () => {
    font = b.dataset.font;
    root.querySelectorAll('.es-font').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', x === b); });
  }; });
  consent.addEventListener('change', refresh);
  root.querySelector('#sName').addEventListener('input', refresh);
  refresh();
  root.querySelector('#clear').onclick = () => pad.clear();

  btn.onclick = async () => {
    btn.disabled = true; btn.textContent = 'Signature en cours…';
    try {
      const res = await store.submitSignature(token, {
        name: root.querySelector('#sName').value.trim(), quality: root.querySelector('#sQual').value.trim(),
        email: root.querySelector('#sEmail').value.trim(), signature: mode === 'draw' ? pad.toPNG() : await typedSignaturePNG(nameVal(), font), docHash: req.doc_hash,
      });
      window.scrollTo(0, 0);
      await main();
      const ok = document.createElement('div');
      ok.className = 'alert ok';
      ok.textContent = res?.status === 'signe'
        ? `Merci ! ${isAv ? "L'avenant" : 'Le contrat'} est signé. CREANYX en est informé. Pensez à télécharger votre exemplaire.`
        : 'Merci ! Votre signature est enregistrée. CREANYX en est informé.';
      root.prepend(ok);
    } catch (e) {
      root.querySelector('#err').innerHTML = `<div class="alert err" style="margin-top:10px">${esc(e.message)}</div>`;
      btn.textContent = `✍︎ Signer ${isAv ? "l'avenant" : 'le contrat'}`; refresh();
    }
  };

  root.querySelector('#askChange').onclick = (e) => {
    e.preventDefault();
    const back = document.createElement('div'); back.className = 'modal-back';
    back.innerHTML = `<div class="modal"><h3>Demander une modification</h3>
      <label class="f">Votre nom<input id="cA" value="${esc(me.name || '')}"></label>
      <label class="f" style="margin-top:10px">Modification souhaitée<textarea id="cM" rows="5" placeholder="Ex. : l'horaire de passage est 19h et non 18h30…"></textarea></label>
      <div id="cErr"></div>
      <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn" id="cX">Annuler</button><button class="btn primary" id="cS">Envoyer la demande</button></div></div>`;
    document.body.appendChild(back);
    back.querySelector('#cX').onclick = () => back.remove();
    back.querySelector('#cS').onclick = async () => {
      try {
        await store.requestChanges(token, back.querySelector('#cA').value.trim(), back.querySelector('#cM').value.trim());
        back.remove();
        const ok = document.createElement('div'); ok.className = 'alert ok';
        ok.textContent = 'Votre demande a été transmise à CREANYX. Vous recevrez un nouveau lien avec le document mis à jour.';
        root.querySelector('#signCard').prepend(ok);
      } catch (err) { back.querySelector('#cErr').innerHTML = `<div class="alert err" style="margin-top:10px">${esc(err.message)}</div>`; }
    };
  };
}

main();
