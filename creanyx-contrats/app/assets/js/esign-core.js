// Signature de documents PDF : éléments communs à la gestion et à la page des signataires.
// - affichage des pages (pdf.js, hébergé avec l'outil) ;
// - zones de signature placées en proportion de la page (0 à 1, origine en haut à gauche de la page affichée) ;
// - pavé de signature ;
// - reconstruction de l'exemplaire signé (pdf-lib) : PDF d'origine + signatures, paraphes, textes + certificat final.

import { esc } from './util.js?v=dev';

export const COLORS = ['#2563eb', '#db2777', '#16a34a', '#ea580c', '#7c3aed', '#0891b2', '#ca8a04', '#dc2626'];
export const FIELD_LABEL = { signature: 'Signature', paraphe: 'Paraphe', date: 'Date', nom: 'Nom', texte: 'Texte', case: 'Case' };
export const FIELD_ICON = { signature: '✍︎', paraphe: '✎', date: '📅', nom: '👤', texte: 'T', case: '☑' };
/** Taille par défaut des zones, en points PDF (1/72 de pouce). */
export const FIELD_SIZE = { signature: [170, 55], paraphe: [62, 34], date: [95, 18], nom: [160, 18], texte: [160, 18], case: [14, 14] };

const VENDOR = new URL('../vendor/', import.meta.url);
let pdfjsPromise = null;
export function pdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import(new URL('pdfjs.min.js?v=dev', VENDOR).toString()).then((m) => {
      m.GlobalWorkerOptions.workerSrc = new URL('pdfjs.worker.min.js?v=dev', VENDOR).toString();
      return m;
    });
  }
  return pdfjsPromise;
}
let pdfLibPromise = null;
export function pdfLib() {
  if (!pdfLibPromise) pdfLibPromise = import(new URL('pdf-lib.min.js?v=dev', VENDOR).toString());
  return pdfLibPromise;
}

export async function fetchBytes(url) {
  const res = await fetch(url, { credentials: 'same-origin', cache: 'no-store' });
  if (!res.ok) throw new Error('Document introuvable ou lien expiré.');
  return new Uint8Array(await res.arrayBuffer());
}
export async function sha256Bytes(bytes) {
  const h = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export function readFileBytes(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(new Uint8Array(r.result));
    r.onerror = () => reject(new Error('Lecture du fichier impossible.'));
    r.readAsArrayBuffer(file);
  });
}
export function bytesToBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export async function countPages(bytes) {
  const lib = await pdfjs();
  const task = lib.getDocument({ data: bytes.slice() });
  try { return (await task.promise).numPages; } catch { throw new Error('Ce PDF ne peut pas être lu (fichier protégé ou endommagé).'); } finally { task.destroy(); }
}

/**
 * Affiche toutes les pages d'un PDF dans `box`. Chaque page est un bloc `.es-page` (position relative) dans lequel
 * on peut placer des zones en pourcentage. Renvoie [{ el, page, w, h }] (w, h : taille affichée en points).
 */
export async function renderPdf(box, bytes, { label = '' } = {}) {
  const lib = await pdfjs();
  const task = lib.getDocument({ data: bytes.slice() });
  let doc;
  try { doc = await task.promise; } catch { task.destroy(); throw new Error('Ce PDF ne peut pas être affiché (fichier protégé ou endommagé).'); }
  const pages = [];
  box.innerHTML = '';
  const width = Math.max(280, Math.min(box.clientWidth || 800, 900));
  for (let n = 1; n <= doc.numPages; n += 1) {
    const page = await doc.getPage(n);
    const vp1 = page.getViewport({ scale: 1 });
    const wrap = document.createElement('div');
    wrap.className = 'es-page';
    wrap.dataset.page = String(n);
    wrap.style.aspectRatio = `${vp1.width} / ${vp1.height}`;
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-label', `${label ? `${label} – ` : ''}page ${n} sur ${doc.numPages}`);
    wrap.appendChild(canvas);
    const tag = document.createElement('div'); tag.className = 'es-pagenum'; tag.textContent = `${n} / ${doc.numPages}`;
    wrap.appendChild(tag);
    box.appendChild(wrap);
    const scale = Math.min(3, (width / vp1.width) * (window.devicePixelRatio || 1));
    const vp = page.getViewport({ scale });
    canvas.width = Math.round(vp.width); canvas.height = Math.round(vp.height);
    await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
    pages.push({ el: wrap, page: n, w: vp1.width, h: vp1.height });
  }
  task.destroy();
  return pages;
}

/** Place une zone (élément) dans sa page, en pourcentage. */
export function placeBox(el, z) {
  el.style.left = `${z.x * 100}%`; el.style.top = `${z.y * 100}%`;
  el.style.width = `${z.w * 100}%`; el.style.height = `${z.h * 100}%`;
}

export const fmtDateFR = (iso) => (iso ? new Date(iso).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' }) : '');
export const fmtDateTimeFR = (iso) => (iso ? new Date(iso).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'long', timeStyle: 'medium' }) : '—');

export function downloadBytes(bytes, name) {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  const a = document.createElement('a'); a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export function safeFileName(s) {
  return (String(s || 'document').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9 ._-]+/g, '_').replace(/\s+/g, '_').slice(0, 80) || 'document');
}

// --------------------------------------------------------- pavé de signature

export function signaturePad(canvas, onChange) {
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
    if (empty) { empty = false; onChange?.(false); }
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
  resize();
  return {
    isEmpty: () => empty,
    clear() { ctx.clearRect(0, 0, canvas.width, canvas.height); empty = true; onChange?.(true); },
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

// Signatures « toutes faites » : le nom tapé, écrit dans une police manuscrite (fichiers dans assets/fonts, licence OFL).
export const SIGN_FONTS = [
  { id: 'gv', family: 'CRX Great Vibes', label: 'Élégante' },
  { id: 'ds', family: 'CRX Dancing Script', label: 'Simple' },
  { id: 'al', family: 'CRX Allura', label: 'Fine' },
];
// Dernier choix (dessin ou police), repris pour le paraphe après la signature.
const lastChoice = { mode: 'draw', font: 'gv' };

/** Initiales d'un nom : « Louis CALMEAU » → « L.C. », « Jean-Pierre Durand » → « J-P.D. ». */
export function initialsOf(name) {
  return String(name || '').trim().split(/\s+/).filter(Boolean)
    .map((w) => w.split('-').filter(Boolean).map((p) => p[0].toUpperCase()).join('-') + '.').join('');
}

/** Image PNG (fond transparent) du texte écrit dans la police choisie. */
export async function typedSignaturePNG(text, fontId, small = false) {
  const f = SIGN_FONTS.find((x) => x.id === fontId) || SIGN_FONTS[0];
  const size = small ? 72 : 96;
  const font = `${size}px "${f.family}"`;
  try { await document.fonts.load(font, text); } catch { /* police indisponible : police cursive du système */ }
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  ctx.font = `${font}, cursive`;
  const w = Math.ceil(ctx.measureText(text).width);
  const padX = Math.round(size * 0.45), padY = Math.round(size * 0.35);
  c.width = Math.min(1400, w + padX * 2); c.height = Math.round(size * 1.3) + padY * 2;
  ctx.font = `${font}, cursive`; ctx.fillStyle = '#111'; ctx.textBaseline = 'middle';
  ctx.fillText(text, padX, c.height / 2, c.width - padX * 2);
  return c.toDataURL('image/png');
}

/**
 * Fenêtre de signature (ou de paraphe) : dessiner à la main, ou choisir une signature toute faite à partir du nom.
 * Renvoie une image PNG (data URL) ou null si annulé.
 */
export function drawDialog({ title, hint, small = false, name = '' }) {
  const preset = small ? initialsOf(name) : String(name || '').trim();
  return new Promise((resolve) => {
    const back = document.createElement('div'); back.className = 'modal-back';
    back.innerHTML = `<div class="modal" role="dialog" aria-modal="true"><h3 style="margin-top:0">${esc(title)}</h3>
      <p class="note" style="margin-top:0">${esc(hint)}</p>
      <div class="es-tabs es-sigmode" role="tablist">
        <button type="button" role="tab" class="es-tab" data-mode="draw">✍︎ Dessiner</button>
        <button type="button" role="tab" class="es-tab" data-mode="type">Aa Toute faite</button></div>
      <div data-pane="draw"><div class="pad-wrap${small ? ' small' : ''}"><canvas></canvas><div class="pad-hint">${small ? 'Vos initiales ici' : 'Signez ici avec le doigt ou la souris'}</div></div>
        <div class="row" style="margin-top:8px"><button class="btn small" data-a="clear">Effacer</button></div></div>
      <div data-pane="type" hidden>
        <label class="f">${small ? 'Vos initiales' : 'Votre prénom et nom'}
          <input type="text" class="es-typed-in" maxlength="${small ? 12 : 60}" autocomplete="off" value="${esc(preset)}"></label>
        <div class="es-fonts" role="radiogroup" aria-label="Style de signature">${SIGN_FONTS.map((f) => `<button type="button" role="radio" class="es-font" data-font="${f.id}" aria-label="${esc(f.label)}"><span style="font-family:'${f.family}',cursive"></span></button>`).join('')}</div>
        <p class="note" style="margin:6px 0 0">Choisissez un style. ${small ? '' : 'Elle a la même valeur qu\'une signature dessinée : c\'est le code reçu par e-mail qui vous identifie.'}</p></div>
      <div class="row" style="margin-top:12px"><span class="spacer"></span>
      <button class="btn" data-a="cancel">Annuler</button><button class="btn primary" data-a="ok" disabled>Valider</button></div></div>`;
    document.body.appendChild(back);
    const m = back.querySelector('.modal');
    const ok = m.querySelector('[data-a=ok]');
    const inp = m.querySelector('.es-typed-in');
    let mode = lastChoice.mode, font = lastChoice.font;
    const pad = signaturePad(m.querySelector('canvas'), () => refresh());
    function refresh() {
      m.querySelectorAll('[data-mode]').forEach((b) => { b.classList.toggle('on', b.dataset.mode === mode); b.setAttribute('aria-selected', b.dataset.mode === mode); });
      m.querySelector('[data-pane=draw]').hidden = mode !== 'draw';
      m.querySelector('[data-pane=type]').hidden = mode !== 'type';
      m.querySelector('.pad-hint').hidden = !pad.isEmpty();
      const txt = inp.value.trim();
      m.querySelectorAll('.es-font').forEach((b) => { b.firstChild.textContent = txt || (small ? 'A.B.' : 'Prénom Nom'); b.classList.toggle('on', b.dataset.font === font); b.setAttribute('aria-checked', b.dataset.font === font); });
      ok.disabled = mode === 'draw' ? pad.isEmpty() : !txt;
    }
    m.querySelectorAll('[data-mode]').forEach((b) => { b.onclick = () => { mode = b.dataset.mode; refresh(); if (mode === 'type') inp.focus(); }; });
    m.querySelectorAll('.es-font').forEach((b) => { b.onclick = () => { font = b.dataset.font; refresh(); }; });
    inp.addEventListener('input', refresh);
    const close = (v) => { back.remove(); resolve(v); };
    m.querySelector('[data-a=clear]').onclick = () => pad.clear();
    m.querySelector('[data-a=cancel]').onclick = () => close(null);
    ok.onclick = async () => {
      lastChoice.mode = mode; lastChoice.font = font;
      close(mode === 'draw' ? pad.toPNG() : await typedSignaturePNG(inp.value.trim(), font, small));
    };
    refresh();
  });
}

// --------------------------------------------------------- exemplaire signé (pdf-lib)

function dataUrlBytes(u) {
  const b = atob(u.slice(u.indexOf(',') + 1));
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i += 1) out[i] = b.charCodeAt(i);
  return out;
}

/**
 * Convertit une zone (proportions de la page affichée, rotation comprise) en placement pdf-lib :
 * point d'ancrage (coin bas-gauche tel qu'affiché), largeur, hauteur et rotation à appliquer.
 */
function boxToPdf(page, z) {
  const cb = page.getCropBox();
  const rot = ((page.getRotation().angle % 360) + 360) % 360;
  const { x, y, width: W, height: H } = cb;
  const map = (u, v) => {
    if (rot === 90) return [x + v * W, y + u * H];
    if (rot === 180) return [x + (1 - u) * W, y + v * H];
    if (rot === 270) return [x + (1 - v) * W, y + (1 - u) * H];
    return [x + u * W, y + (1 - v) * H];
  };
  const [ax, ay] = map(z.x, z.y + z.h);
  const swap = rot === 90 || rot === 270;
  return { x: ax, y: ay, w: z.w * (swap ? H : W), h: z.h * (swap ? W : H), rot };
}

/**
 * Exemplaire signé d'un document : PDF d'origine (empreinte vérifiée), zones remplies, mention d'envoi en pied de page
 * et certificat de signature en dernière page.
 * ctx : { envelope: {id, title, completed_at}, files: [...tous les documents de l'envoi], signers: [...avec preuves], company }
 */
export async function buildSignedPdf(bytes, file, ctx) {
  if ((await sha256Bytes(bytes)) !== file.sha256) throw new Error(`Le fichier « ${file.title} » ne correspond pas à l'original signé.`);
  const { PDFDocument, StandardFonts, rgb, degrees } = await pdfLib();
  const pdf = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ok = new Map();
  const safe = (s, f = font) => [...String(s ?? '').replace(/[\r\n\t]+/g, ' ')].map((c) => {
    const k = `${f === bold ? 'b' : 'r'}${c}`;
    if (!ok.has(k)) { try { f.encodeText(c); ok.set(k, true); } catch { ok.set(k, false); } }
    return ok.get(k) ? c : '?';
  }).join('');
  const bySigner = new Map(ctx.signers.map((s) => [s.key, s]));
  const images = new Map();
  const img = async (dataUrl) => {
    if (!images.has(dataUrl)) images.set(dataUrl, await pdf.embedPng(dataUrlBytes(dataUrl)));
    return images.get(dataUrl);
  };
  const pages = pdf.getPages();
  const ink = rgb(0.07, 0.09, 0.2);

  for (const z of file.fields) {
    const s = bySigner.get(z.s);
    const page = pages[z.page - 1];
    if (!s || s.status !== 'signe' || !page) continue;
    const b = boxToPdf(page, z);
    const rotate = degrees(b.rot);
    const rad = (b.rot * Math.PI) / 180;
    // déplacement « vers le haut » de la zone affichée (pour centrer verticalement le texte)
    const up = (d) => [b.x - Math.sin(rad) * d, b.y + Math.cos(rad) * d];
    if (z.type === 'signature' || z.type === 'paraphe') {
      const src = z.type === 'signature' ? s.signature : s.initials;
      if (!src) continue;
      const im = await img(src);
      const k = Math.min(b.w / im.width, b.h / im.height);
      const w = im.width * k, h = im.height * k;
      const dx = (b.w - w) / 2, dy = (b.h - h) / 2;
      page.drawImage(im, { x: b.x + Math.cos(rad) * dx - Math.sin(rad) * dy, y: b.y + Math.sin(rad) * dx + Math.cos(rad) * dy, width: w, height: h, rotate });
    } else if (z.type === 'case') {
      if (!s.values?.[z.id]) continue;
      const size = Math.min(b.w, b.h) * 0.95;
      const [tx, ty] = up((b.h - size * 0.72) / 2);
      page.drawText('X', { x: tx + Math.cos(rad) * (b.w - size * 0.66) / 2, y: ty + Math.sin(rad) * (b.w - size * 0.66) / 2, size, font: bold, color: ink, rotate });
    } else {
      const text = z.type === 'date' ? fmtDateFR(s.signed_at) : z.type === 'nom' ? s.name : String(s.values?.[z.id] ?? '');
      if (!text) continue;
      let size = Math.min(11, b.h * 0.8);
      const t = safe(text);
      while (size > 5 && font.widthOfTextAtSize(t, size) > b.w) size -= 0.5;
      const [tx, ty] = up((b.h - size * 0.7) / 2);
      page.drawText(t, { x: tx, y: ty, size, font, color: ink, rotate });
    }
  }

  // Mention discrète en pied de chaque page.
  const ref = `Signé électroniquement · envoi ${ctx.envelope.id.slice(0, 8).toUpperCase()}`;
  pages.forEach((page, i) => {
    const b = boxToPdf(page, { x: 0.03, y: 0.975, w: 0.94, h: 0.02 });
    page.drawText(safe(`${ref} · page ${i + 1}/${pages.length} · certificat en dernière page`), { x: b.x, y: b.y + 2, size: 6.5, font, color: rgb(0.45, 0.45, 0.45), rotate: degrees(b.rot) });
  });

  await addCertificate(pdf, { font, bold, safe, img, rgb }, file, ctx);
  const done = ctx.envelope.completed_at ? new Date(ctx.envelope.completed_at) : new Date();
  pdf.setModificationDate(done);
  pdf.setProducer('CREANYX – signature électronique');
  return pdf.save();
}

async function addCertificate(pdf, { font, bold, safe, img, rgb }, file, ctx) {
  const W = 595.28, H = 841.89, M = 48;
  let page = pdf.addPage([W, H]);
  let y = H - M;
  const grey = rgb(0.4, 0.4, 0.4), dark = rgb(0.1, 0.1, 0.1), gold = rgb(0.69, 0.48, 0.16);
  const line = (text, { size = 9.5, f = font, color = dark, indent = 0, gap = 4 } = {}) => {
    const words = safe(text, f).split(' ');
    let cur = '';
    const flush = () => { if (y < M + 20) { page = pdf.addPage([W, H]); y = H - M; } page.drawText(cur, { x: M + indent, y, size, font: f, color }); y -= size + gap; cur = ''; };
    for (const w of words) {
      const next = cur ? `${cur} ${w}` : w;
      if (f.widthOfTextAtSize(next, size) > W - 2 * M - indent && cur) { flush(); cur = w; } else cur = next;
    }
    if (cur) flush();
  };
  const rule = () => { page.drawLine({ start: { x: M, y: y + 4 }, end: { x: W - M, y: y + 4 }, thickness: 0.6, color: rgb(0.85, 0.82, 0.76) }); y -= 10; };

  line('CERTIFICAT DE SIGNATURE ÉLECTRONIQUE', { size: 15, f: bold, color: gold, gap: 10 });
  line(`Envoi : ${ctx.envelope.title}`, { size: 11, f: bold });
  line(`Référence de l'envoi : ${ctx.envelope.id}`, { color: grey });
  line(`Émis par : ${ctx.company}`, { color: grey });
  line(`Signé par toutes les parties le : ${fmtDateTimeFR(ctx.envelope.completed_at)} (heure de Paris)`, { color: grey, gap: 10 });
  rule();
  line('Documents signés ensemble dans cet envoi', { size: 11, f: bold, gap: 6 });
  ctx.files.forEach((f, i) => {
    line(`${i + 1}. ${f.title}${f.id === file.id ? '  (ce document)' : ''} – ${f.pages} page(s)`, { f: f.id === file.id ? bold : font });
    line(`Empreinte SHA-256 du document d'origine : ${f.sha256}`, { size: 7.5, color: grey, indent: 12, gap: 6 });
  });
  y -= 4; rule();
  line('Signataires', { size: 11, f: bold, gap: 8 });
  for (const s of ctx.signers) {
    if (y < M + 150) { page = pdf.addPage([W, H]); y = H - M; }
    line(`${s.name}${s.quality ? ` – ${s.quality}` : ''}${s.owner ? ` (${ctx.company})` : ''}`, { f: bold, size: 10.5 });
    if (s.email) line(`E-mail : ${s.email}`, { indent: 12 });
    if (s.owner) line('Identité : signature depuis l\'espace de gestion sécurisé (mot de passe et clé d\'accès de l\'appareil).', { indent: 12 });
    else if (s.otp_verified_at) line(`Identité : code à usage unique envoyé à l'adresse ci-dessus, validé le ${fmtDateTimeFR(s.otp_verified_at)}.`, { indent: 12 });
    if (s.viewed_at) line(`Documents ouverts le : ${fmtDateTimeFR(s.viewed_at)}`, { indent: 12 });
    line(`Signé le : ${fmtDateTimeFR(s.signed_at)}`, { indent: 12 });
    if (s.ip) line(`Adresse IP : ${s.ip}`, { indent: 12 });
    if (s.ua) line(`Navigateur : ${s.ua}`, { indent: 12, size: 7.5, color: grey });
    if (s.signature) {
      const im = await img(s.signature);
      const k = Math.min(150 / im.width, 50 / im.height);
      page.drawImage(im, { x: M + 12, y: y - im.height * k + 6, width: im.width * k, height: im.height * k });
      if (s.initials) {
        const ii = await img(s.initials);
        const ki = Math.min(60 / ii.width, 34 / ii.height);
        page.drawImage(ii, { x: M + 190, y: y - ii.height * ki + 6, width: ii.width * ki, height: ii.height * ki });
      }
      y -= 58;
    }
    y -= 6; rule();
  }
  line('Signature électronique au sens du règlement (UE) n° 910/2014 (eIDAS) et des articles 1366 et 1367 du Code civil. '
    + 'L\'empreinte SHA-256 permet de vérifier que le document d\'origine n\'a pas été modifié : elle est conservée par '
    + `${ctx.company} avec les preuves ci-dessus (dates, adresses IP, code de vérification, images des signatures).`, { size: 8, color: grey });
}
