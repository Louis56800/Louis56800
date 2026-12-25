// Rendus du contrat : HTML (aperçu à l'écran) et PDF (pdfmake).

import { esc } from './util.js?v=dev';
import { richSegments as rich } from './contract.js?v=dev';

function richHTML(text) {
  return rich(text).map((s) => (s.bold ? `<strong>${esc(s.text)}</strong>` : esc(s.text))).join('');
}

function blockHTML(b) {
  if (b.h) return `<h3 class="c-h">${esc(b.h)}</h3>`;
  if (b.p) return `<p>${richHTML(b.p)}</p>`;
  if (b.ul) return `<ul>${b.ul.map((li) => `<li>${richHTML(li)}</li>`).join('')}</ul>`;
  return '';
}

const refLine = (doc) => (doc.kind === 'avenant' ? `Réf. ${doc.displayRef} – ` : (doc.ref ? `Réf. ${doc.ref} – version ${doc.version} – ` : ''));
const docSigners = (doc) => doc.signers || [{ ...doc.buyerSign, party: 'organisateur' }];

/**
 * Normalise une demande de signature (serveur ou archive) pour le rendu :
 * { signedAt, complete, signers: [{ name, qualite, email, signature, signedAt, viewedAt, ip, userAgent } | null], audit }.
 * Les anciennes demandes (un seul signataire, champs intégrés) sont reprises telles quelles.
 */
export function signedFromRequest(req, fmt) {
  const list = req.signers?.length ? req.signers : [{
    name: req.signer_name, quality: req.signer_quality, email: req.signer_email, signature_png: req.signature_png,
    signed_at: req.signed_at, viewed_at: req.viewed_at, signer_ip: req.signer_ip, signer_ua: req.signer_ua, status: req.status === 'signe' ? 'signe' : 'en_attente',
  }];
  return {
    complete: req.status === 'signe',
    signedAt: req.status === 'signe' ? fmt(req.signed_at) : '',
    signers: list.map((x) => (x.status === 'signe' ? {
      name: x.name, qualite: x.quality, email: x.email, signature: x.signature_png, signedAt: fmt(x.signed_at),
      viewedAt: fmt(x.viewed_at), ip: x.signer_ip, userAgent: x.signer_ua, organisme: x.organisme,
    } : null)),
    audit: { hash: req.doc_hash, requestId: req.id, createdAt: fmt(req.created_at) },
  };
}

/**
 * @param doc  résultat de buildContract / buildAvenant
 * @param img  { logo, signature } (URL ou data URL)
 * @param signed  résultat de signedFromRequest (facultatif)
 */
export function contractHTML(doc, img, signed = null) {
  const sg = docSigners(doc);
  return `
  <article class="paper ${doc.test ? 'is-test' : ''}">
    ${doc.test ? '<div class="c-test-banner">🧪 CONTRAT DE TEST – SPÉCIMEN SANS VALEUR JURIDIQUE</div>' : ''}
    <header class="c-head">
      <div class="c-seller">
        <img class="c-logo" src="${esc(img.logo)}" alt="CREANYX">
        <div class="c-small">Établi par :</div>
        ${doc.seller.map((l, i) => `<div class="${i === 0 ? 'c-strong' : 'c-small'}">${esc(l)}</div>`).join('')}
        <div class="c-small">Ci-après dénommée « CREANYX ».</div>
      </div>
      <div class="c-buyer">
        <div class="c-small">À l'attention de :</div>
        ${doc.buyer.map((l, i) => `<div class="${i === 0 ? 'c-strong' : 'c-small'}">${esc(l)}</div>`).join('')}
        <div class="c-small">Ci-après dénommé(e) « L'ORGANISATEUR ».</div>
      </div>
    </header>
    <h1 class="c-title">${esc(doc.title)}</h1>
    <div class="c-meta">${esc(refLine(doc))}Rédigé le ${esc(doc.redaction)}</div>
    ${doc.intro.slice(0, 3).map(blockHTML).join('')}
    ${doc.intro.slice(3).map(blockHTML).join('')}
    <table class="c-recap">${doc.recap.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</table>
    ${(doc.afterRecap || []).map(blockHTML).join('')}
    ${doc.articles.map((a) => `<section class="c-art"><h2>${esc(a.title)}</h2>${a.blocks.map(blockHTML).join('')}</section>`).join('')}
    <section class="c-sign">
      <p>Fait à ${esc(doc.lieuSignature)}${signed?.signedAt ? `, le ${esc(signed.signedAt)}` : ''}, par voie électronique, en ${sg.length + 1} exemplaires électroniques.</p>
      <div class="c-sign-grid">
        <div>
          <div class="c-strong">Pour CREANYX</div>
          <div class="c-small">${esc(doc.sellerSign.name)}, ${esc(doc.sellerSign.qualite)}</div>
          <div class="c-sign-box"><img src="${esc(img.signature)}" alt="Signature CREANYX"><img class="c-sign-logo" src="${esc(img.logo)}" alt=""></div>
        </div>
        ${sg.map((p, i) => {
    const x = signed?.signers?.[i];
    const qual = x?.qualite || p.qualite;
    return `<div>
          <div class="c-strong">Pour ${esc(p.company)}${p.party === 'tiers' ? ' <span class="c-small">(partie intervenante)</span>' : ''}</div>
          <div class="c-small">${esc(x?.name || p.name)}${qual ? `, ${esc(qual)}` : ''}</div>
          <div class="c-sign-box">${x?.signature ? `<img src="${esc(x.signature)}" alt="Signature ${esc(x.name)}">` : '<span class="c-placeholder">Signature électronique</span>'}</div>
          ${x ? `<div class="c-small">Signé le ${esc(x.signedAt)}</div>` : ''}
        </div>`;
  }).join('')}
      </div>
    </section>
    <footer class="c-foot">${esc(doc.footer)}</footer>
  </article>`;
}

// ------------------------------------------------------------------ PDF

/** Page, polices et styles communs au contrat et au devis. */
export const PDF_BASE = {
  pageSize: 'A4',
  pageMargins: [50, 45, 50, 55],
  defaultStyle: { font: 'Roboto', fontSize: 9.5, lineHeight: 1.25, color: '#1a1a1a' },
  styles: {
    title: { fontSize: 13, bold: true, alignment: 'center', characterSpacing: 0.5 },
    intro: { fontSize: 10, bold: true },
    h2: { fontSize: 10.5, bold: true, color: '#000000' },
    body: { fontSize: 9.5, alignment: 'justify' },
    party: { fontSize: 10.5, bold: true, margin: [0, 2, 0, 1] },
    tiny: { fontSize: 8.5, color: '#333333' },
    recapKey: { fontSize: 8.5, bold: true },
    recapVal: { fontSize: 9 },
    foot: { fontSize: 7, color: '#777777' },
  },
};
export const PDF_LIGNES = {
  hLineWidth: () => 0.5, vLineWidth: () => 0, hLineColor: () => '#cccccc',
  fillColor: (i) => (i % 2 === 0 ? '#f6f6f4' : null),
  paddingTop: () => 3, paddingBottom: () => 3,
};
export const pdfFooter = (text, ref) => (page, count) => ({
  margin: [50, 15, 50, 0],
  columns: [{ text, style: 'foot', width: '*' }, { text: `${ref ? `${ref} – ` : ''}${page}/${count}`, style: 'foot', alignment: 'right', width: 90 }],
});

function richPDF(text) { return rich(text).map((s) => (s.bold ? { text: s.text, bold: true } : s.text)); }

function blockPDF(b) {
  if (b.h) return { text: b.h, style: 'intro', margin: [0, 10, 0, 6] };
  if (b.p) return { text: richPDF(b.p), style: 'body', margin: [0, 0, 0, 6] };
  if (b.ul) return { ul: b.ul.map(richPDF), style: 'body', margin: [10, 0, 0, 6] };
  return null;
}

/**
 * Définition pdfmake.
 * @param signed { name, qualite, email, signature, signedAt, audit: {...} } facultatif
 */
export function contractPDF(doc, img, signed = null) {
  const content = [];
  content.push({
    columns: [
      {
        width: '*',
        stack: [
          { image: img.logo, width: 95, margin: [0, 0, 0, 8] },
          { text: 'Établi par :', style: 'tiny' },
          ...doc.seller.map((l, i) => ({ text: l, style: i === 0 ? 'party' : 'tiny' })),
          { text: 'Ci-après dénommée « CREANYX ».', style: 'tiny', margin: [0, 2, 0, 0] },
        ],
      },
      {
        width: 210,
        margin: [0, 40, 0, 0],
        stack: [
          { text: "À l'attention de :", style: 'tiny' },
          ...doc.buyer.map((l, i) => ({ text: l, style: i === 0 ? 'party' : 'tiny' })),
          { text: "Ci-après dénommé(e) « L'ORGANISATEUR ».", style: 'tiny', margin: [0, 2, 0, 0] },
        ],
      },
    ],
    columnGap: 20,
  });
  content.push({ text: doc.title.toUpperCase(), style: 'title', margin: [0, 22, 0, 4] });
  content.push({
    text: `${refLine(doc)}Rédigé le ${doc.redaction}`,
    style: 'tiny', alignment: 'center', margin: [0, 0, 0, 12],
  });
  doc.intro.forEach((b) => content.push(blockPDF(b)));
  content.push({
    table: {
      widths: [150, '*'],
      body: doc.recap.map(([k, v]) => [{ text: k, style: 'recapKey' }, { text: v, style: 'recapVal' }]),
    },
    layout: PDF_LIGNES,
    margin: [0, 4, 0, 14],
  });
  (doc.afterRecap || []).forEach((b) => content.push(blockPDF(b)));
  doc.articles.forEach((a) => {
    content.push({ text: a.title, style: 'h2', margin: [0, 8, 0, 4], headlineLevel: 1 });
    a.blocks.forEach((b) => content.push(blockPDF(b)));
  });

  const signedAt = signed?.signedAt;
  const cells = [{
    stack: [
      { text: 'Pour CREANYX', style: 'party' },
      { text: `${doc.sellerSign.name}, ${doc.sellerSign.qualite}`, style: 'tiny', margin: [0, 0, 0, 6] },
      { columns: [{ image: img.signature, width: 130 }, { image: img.logo, width: 55, margin: [8, 4, 0, 0] }] },
    ],
  }];
  docSigners(doc).forEach((p, i) => {
    const x = signed?.signers?.[i];
    cells.push({
      stack: [
        { text: `Pour ${p.company}${p.party === 'tiers' ? ' (partie intervenante)' : ''}`, style: 'party' },
        { text: [x?.name || p.name, x?.qualite || p.qualite].filter(Boolean).join(', ') || ' ', style: 'tiny', margin: [0, 0, 0, 6] },
        x?.signature ? { image: x.signature, fit: [190, 75] } : { text: 'Signature :\n\n\n', style: 'tiny', color: '#999999' },
        x ? { text: `Signé électroniquement le ${x.signedAt}`, style: 'tiny', color: '#555555', margin: [0, 4, 0, 0] } : '',
      ],
    });
  });
  const rows = [];
  for (let i = 0; i < cells.length; i += 2) {
    rows.push({ unbreakable: true, columns: [{ width: '*', ...cells[i] }, cells[i + 1] ? { width: '*', ...cells[i + 1] } : { width: '*', text: '' }], columnGap: 30, margin: [0, 0, 0, 14] });
  }
  content.push({
    unbreakable: cells.length <= 2,
    margin: [0, 16, 0, 0],
    stack: [
      { text: `Fait à ${doc.lieuSignature}${signedAt ? `, le ${signedAt}` : ''}, par voie électronique, en ${cells.length} exemplaires électroniques.`, style: 'body', margin: [0, 0, 0, 10] },
      ...rows,
    ],
  });

  if (signed?.audit) {
    const a = signed.audit;
    content.push({ text: 'Certificat de signature électronique', style: 'title', pageBreak: 'before', margin: [0, 0, 0, 12] });
    content.push({ text: 'Dossier de preuve établi conformément aux articles 1366 et 1367 du Code civil (signature électronique simple au sens du règlement (UE) n° 910/2014 « eIDAS »).', style: 'body', margin: [0, 0, 0, 10] });
    const table = (body) => ({
      table: { widths: [160, '*'], body: body.map(([k, v]) => [{ text: k, style: 'recapKey' }, { text: String(v ?? '—'), style: 'recapVal' }]) },
      layout: 'lightHorizontalLines', margin: [0, 0, 0, 12],
    });
    content.push(table([
      ['Document', `${doc.title} – ${doc.kind === 'avenant' ? `réf. ${doc.displayRef}` : `réf. ${doc.ref} – version ${doc.version}`}`],
      ['Empreinte SHA-256 du contenu', a.hash],
      ['Identifiant de la demande', a.requestId || '—'],
      ['Liens émis le', a.createdAt || '—'],
      ['Statut', signed.complete ? `Signé par toutes les parties (${signedAt})` : 'Signatures en cours'],
    ]));
    docSigners(doc).forEach((p, i) => {
      const x = signed.signers?.[i];
      content.push({ text: `Signataire ${i + 1} – ${p.company}${p.party === 'tiers' ? ' (partie intervenante)' : ''}`, style: 'h2', margin: [0, 4, 0, 4] });
      content.push(table(x ? [
        ['Nom', `${x.name}${x.qualite ? `, ${x.qualite}` : ''}`],
        ['E-mail déclaré', x.email || '—'],
        ['Document consulté le', x.viewedAt || '—'],
        ['Signé le', x.signedAt],
        ['Adresse IP', x.ip || '—'],
        ['Navigateur', x.userAgent || '—'],
        ['Consentement', `Le signataire a coché « J'ai lu l'intégralité du document et j'en accepte les termes » avant de signer, via un lien personnel.`],
      ] : [['Statut', 'Non signé']]));
    });
    content.push({ text: "L'empreinte SHA-256 identifie de manière unique le contenu présenté aux signataires ; toute modification ultérieure du contenu produirait une empreinte différente.", style: 'tiny', margin: [0, 6, 0, 0] });
  }

  return {
    watermark: doc.test ? { text: 'SPÉCIMEN – TEST', color: '#b3261e', opacity: 0.12, bold: true, angle: -45 } : undefined,
    ...PDF_BASE,
    info: { title: `${doc.title} – ${doc.displayRef || doc.ref}`, author: 'CREANYX', subject: doc.buyerSign.company },
    content,
    footer: pdfFooter(doc.footer, doc.kind === 'avenant' ? doc.displayRef : (doc.ref ? `${doc.ref} v${doc.version}` : '')),
    pageBreakBefore: (node, following) => node.headlineLevel === 1 && following.length === 0,
  };
}

const isMobile = () => /iP(hone|ad|od)|Android/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/**
 * Génère le PDF puis le propose.
 * Ordinateur : téléchargement direct.
 * iPhone / iPad / Android : fenêtre « PDF prêt » avec Enregistrer/Partager (menu iOS), Télécharger et Ouvrir.
 * Le téléchargement direct échoue sans message dans une application ajoutée à l'écran d'accueil
 * et dans les navigateurs intégrés (Gmail, Messenger…).
 */
export async function downloadPDF(def, filename) {
  const blob = await pdfBlob(def);
  const url = URL.createObjectURL(blob);
  if (!isMobile()) {
    const a = document.createElement('a');
    a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return blob;
  }
  const file = typeof File === 'function' ? new File([blob], filename, { type: 'application/pdf' }) : null;
  const canShare = Boolean(file && navigator.canShare?.({ files: [file] }));
  document.querySelector('.pdf-ready')?.closest('.modal-back')?.remove();
  const back = document.createElement('div');
  back.className = 'modal-back';
  back.innerHTML = `<div class="modal pdf-ready" role="dialog"><h3 style="margin-top:0">📄 Votre PDF est prêt</h3>
    <p class="note" style="word-break:break-all">${esc(filename)} · ${Math.max(1, Math.round(blob.size / 1024))} Ko</p>
    <div class="pdf-actions">
      ${canShare ? '<button class="btn primary" data-act="share">Enregistrer / Partager…</button>' : ''}
      <a class="btn ${canShare ? '' : 'primary'}" href="${url}" download="${esc(filename)}">⬇ Télécharger</a>
      <a class="btn" href="${url}" target="_blank" rel="noopener">Ouvrir</a>
      <button class="btn" data-act="close">Fermer</button>
    </div>
    <p class="note" style="margin-top:10px">Sur iPhone : « Enregistrer / Partager » puis « Enregistrer dans Fichiers », Mail ou AirDrop.</p></div>`;
  const close = () => { back.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000); };
  back.addEventListener('click', (e) => { if (e.target === back) close(); });
  back.querySelector('[data-act="close"]').onclick = close;
  back.querySelector('[data-act="share"]')?.addEventListener('click', () => navigator.share({ files: [file], title: filename }).catch(() => {}));
  document.body.appendChild(back);
  return blob;
}

/** Vrai si la data URL contient réellement un PNG ou un JPEG (seuls formats lus par le générateur de PDF). */
export function isPdfImage(src) {
  const m = /^data:image\/[a-z+.-]+;base64,(.{0,16})/i.exec(String(src || ''));
  return Boolean(m && (m[1].startsWith('iVBORw0KGgo') || m[1].startsWith('/9j/')));
}

/**
 * Convertit n'importe quelle image lisible par le navigateur (WebP, HEIC sur iPhone, SVG, GIF, URL…) en PNG.
 * Renvoie null si l'image est illisible.
 */
export async function toPdfImage(src) {
  if (!src) return null;
  if (isPdfImage(src)) return src;
  try {
    const img = new Image();
    img.decoding = 'sync';
    await new Promise((ok, ko) => { img.onload = ok; img.onerror = ko; img.src = src; });
    const w = img.naturalWidth || 600, h = img.naturalHeight || 300;
    const k = Math.min(1, 1600 / Math.max(w, h));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const out = c.toDataURL('image/png');
    return isPdfImage(out) ? out : null;
  } catch { return null; }
}

/** Remplace dans la définition du PDF chaque image par un PNG/JPEG valide ; une image illisible est omise au lieu de bloquer le PDF. */
async function normalizeImages(def) {
  const nodes = [];
  const walk = (n) => {
    if (Array.isArray(n)) { n.forEach(walk); return; }
    if (!n || typeof n !== 'object') return;
    if (typeof n.image === 'string') nodes.push(n);
    Object.entries(n).forEach(([k, v]) => { if (k !== 'image' && v && typeof v === 'object') walk(v); });
  };
  walk(def.content); walk(def.header); walk(def.footer); walk(def.background);
  const cache = new Map();
  for (const n of nodes) {
    if (!cache.has(n.image)) cache.set(n.image, await toPdfImage(n.image));
    const ok = cache.get(n.image);
    if (ok) n.image = ok;
    else { delete n.image; delete n.width; delete n.fit; n.text = ''; }
  }
  return def;
}

export async function pdfBlob(def) {
  await normalizeImages(def);
  // eslint-disable-next-line no-undef
  return new Promise((resolve) => pdfMake.createPdf(def).getBlob(resolve));
}

/** Texte sans accent ni caractère spécial, pour un nom de fichier. */
export const safeName = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '');

export function fileName(doc, suffix = '') {
  return `${doc.test ? 'TEST_' : ''}${doc.kind === 'avenant' ? `Avenant${doc.number}` : 'Contrat'}_${safeName(doc.ref || 'CREANYX')}_${safeName(doc.buyerSign.company)}${suffix}.pdf`;
}
