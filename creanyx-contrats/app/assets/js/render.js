// Rendus du contrat : HTML (aperçu à l'écran) et PDF (pdfmake).

import { esc } from './util.js';
import { richSegments as rich } from './contract.js';

function richHTML(text) {
  return rich(text).map((s) => (s.bold ? `<strong>${esc(s.text)}</strong>` : esc(s.text))).join('');
}

function blockHTML(b) {
  if (b.h) return `<h3 class="c-h">${esc(b.h)}</h3>`;
  if (b.p) return `<p>${richHTML(b.p)}</p>`;
  if (b.ul) return `<ul>${b.ul.map((li) => `<li>${richHTML(li)}</li>`).join('')}</ul>`;
  return '';
}

/**
 * @param doc  résultat de buildContract
 * @param img  { logo, signature } (URL ou data URL)
 * @param signed  { name, qualite, signature, signedAt } facultatif
 */
export function contractHTML(doc, img, signed = null) {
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
    <div class="c-meta">${doc.ref ? `Réf. ${esc(doc.ref)} – version ${doc.version} – ` : ''}Rédigé le ${esc(doc.redaction)}</div>
    ${doc.intro.slice(0, 3).map(blockHTML).join('')}
    ${doc.intro.slice(3).map(blockHTML).join('')}
    <table class="c-recap">${doc.recap.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</table>
    ${doc.articles.map((a) => `<section class="c-art"><h2>${esc(a.title)}</h2>${a.blocks.map(blockHTML).join('')}</section>`).join('')}
    <section class="c-sign">
      <p>Fait à ${esc(doc.lieuSignature)}${signed?.signedAt ? `, le ${esc(signed.signedAt)}` : ''}, par voie électronique.</p>
      <div class="c-sign-grid">
        <div>
          <div class="c-strong">Pour CREANYX</div>
          <div class="c-small">${esc(doc.sellerSign.name)}, ${esc(doc.sellerSign.qualite)}</div>
          <div class="c-sign-box"><img src="${esc(img.signature)}" alt="Signature CREANYX"><img class="c-sign-logo" src="${esc(img.logo)}" alt=""></div>
        </div>
        <div>
          <div class="c-strong">Pour ${esc(doc.buyerSign.company)}</div>
          <div class="c-small">${esc(signed?.name || doc.buyerSign.name)}${(signed?.qualite || doc.buyerSign.qualite) ? `, ${esc(signed?.qualite || doc.buyerSign.qualite)}` : ''}</div>
          <div class="c-sign-box">${signed?.signature ? `<img src="${esc(signed.signature)}" alt="Signature organisateur">` : '<span class="c-placeholder">Signature électronique de l\'organisateur</span>'}</div>
        </div>
      </div>
    </section>
    <footer class="c-foot">${esc(doc.footer)}</footer>
  </article>`;
}

// ------------------------------------------------------------------ PDF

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
    text: `${doc.ref ? `Réf. ${doc.ref} – version ${doc.version} – ` : ''}Rédigé le ${doc.redaction}`,
    style: 'tiny', alignment: 'center', margin: [0, 0, 0, 12],
  });
  doc.intro.forEach((b) => content.push(blockPDF(b)));
  content.push({
    table: {
      widths: [150, '*'],
      body: doc.recap.map(([k, v]) => [{ text: k, style: 'recapKey' }, { text: v, style: 'recapVal' }]),
    },
    layout: {
      hLineWidth: () => 0.5, vLineWidth: () => 0, hLineColor: () => '#cccccc',
      fillColor: (i) => (i % 2 === 0 ? '#f6f6f4' : null),
      paddingTop: () => 3, paddingBottom: () => 3,
    },
    margin: [0, 4, 0, 14],
  });
  doc.articles.forEach((a) => {
    content.push({ text: a.title, style: 'h2', margin: [0, 8, 0, 4], headlineLevel: 1 });
    a.blocks.forEach((b) => content.push(blockPDF(b)));
  });

  const signedAt = signed?.signedAt;
  content.push({
    unbreakable: true,
    margin: [0, 16, 0, 0],
    stack: [
      { text: `Fait à ${doc.lieuSignature}${signedAt ? `, le ${signedAt}` : ''}, par voie électronique.`, style: 'body', margin: [0, 0, 0, 10] },
      {
        columns: [
          {
            width: '*',
            stack: [
              { text: 'Pour CREANYX', style: 'party' },
              { text: `${doc.sellerSign.name}, ${doc.sellerSign.qualite}`, style: 'tiny', margin: [0, 0, 0, 6] },
              {
                columns: [
                  { image: img.signature, width: 130 },
                  { image: img.logo, width: 55, margin: [8, 4, 0, 0] },
                ],
              },
            ],
          },
          {
            width: '*',
            stack: [
              { text: `Pour ${doc.buyerSign.company}`, style: 'party' },
              {
                text: [signed?.name || doc.buyerSign.name, signed?.qualite || doc.buyerSign.qualite].filter(Boolean).join(', ') || ' ',
                style: 'tiny', margin: [0, 0, 0, 6],
              },
              signed?.signature
                ? { image: signed.signature, fit: [190, 75] }
                : { text: 'Signature :\n\n\n', style: 'tiny', color: '#999999' },
              signed ? { text: `Signé électroniquement le ${signed.signedAt}`, style: 'tiny', color: '#555555', margin: [0, 4, 0, 0] } : '',
            ],
          },
        ],
        columnGap: 30,
      },
    ],
  });

  if (signed?.audit) {
    const a = signed.audit;
    content.push({ text: 'Certificat de signature électronique', style: 'title', pageBreak: 'before', margin: [0, 0, 0, 12] });
    content.push({ text: 'Dossier de preuve établi conformément aux articles 1366 et 1367 du Code civil (signature électronique simple au sens du règlement (UE) n° 910/2014 « eIDAS »).', style: 'body', margin: [0, 0, 0, 10] });
    content.push({
      table: {
        widths: [160, '*'],
        body: [
          ['Document', `${doc.title} – réf. ${doc.ref} – version ${doc.version}`],
          ['Empreinte SHA-256 du contenu', a.hash],
          ['Identifiant de la demande', a.requestId || '—'],
          ['Lien émis le', a.createdAt || '—'],
          ['Document consulté le', a.viewedAt || '—'],
          ['Signataire', `${signed.name}${signed.qualite ? `, ${signed.qualite}` : ''}`],
          ['E-mail déclaré', signed.email || '—'],
          ['Organisme', doc.buyerSign.company],
          ['Signé le', signed.signedAt],
          ['Adresse IP', a.ip || '—'],
          ['Navigateur', a.userAgent || '—'],
          ['Consentement', "Le signataire a coché « J'ai lu l'intégralité du contrat et j'en accepte les termes » avant de signer."],
        ].map(([k, v]) => [{ text: k, style: 'recapKey' }, { text: String(v), style: 'recapVal' }]),
      },
      layout: 'lightHorizontalLines',
    });
    content.push({ text: "L'empreinte SHA-256 identifie de manière unique le contenu du contrat présenté au signataire ; toute modification ultérieure du contenu produirait une empreinte différente.", style: 'tiny', margin: [0, 10, 0, 0] });
  }

  return {
    watermark: doc.test ? { text: 'SPÉCIMEN – TEST', color: '#b3261e', opacity: 0.12, bold: true, angle: -45 } : undefined,
    pageSize: 'A4',
    pageMargins: [50, 45, 50, 55],
    info: { title: `${doc.title} – ${doc.ref}`, author: 'CREANYX', subject: doc.buyerSign.company },
    content,
    footer: (page, count) => ({
      margin: [50, 15, 50, 0],
      columns: [
        { text: doc.footer, style: 'foot', width: '*' },
        { text: `${doc.ref ? `${doc.ref} v${doc.version} – ` : ''}${page}/${count}`, style: 'foot', alignment: 'right', width: 90 },
      ],
    }),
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
    pageBreakBefore: (node, following) => node.headlineLevel === 1 && following.length === 0,
  };
}

/** Génère et télécharge (ou ouvre) le PDF. Sur iOS, l'ouverture dans un onglet permet « Partager ». */
export function downloadPDF(def, filename) {
  return new Promise((resolve) => {
    // eslint-disable-next-line no-undef
    pdfMake.createPdf(def).getBlob((blob) => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      resolve(blob);
    });
  });
}

export function pdfBlob(def) {
  // eslint-disable-next-line no-undef
  return new Promise((resolve) => pdfMake.createPdf(def).getBlob(resolve));
}

export function fileName(doc, suffix = '') {
  const safe = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '');
  return `${doc.test ? 'TEST_' : ''}Contrat_${safe(doc.ref || 'CREANYX')}_${safe(doc.buyerSign.company)}${suffix}.pdf`;
}
