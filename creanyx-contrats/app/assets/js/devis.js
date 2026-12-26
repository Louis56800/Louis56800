// Devis : contenu, mise en page à l'écran (aperçu et page du client) et PDF.
// `p` a la forme renvoyée par devis_client() dans app/lib/devis.php : rien d'interne n'y figure.

import { DEFAULT_SETTINGS, buyerLines, sellerLines, pageFooter, listeDates, computeDates } from './contract.js?v=dev';
import { PDF_BASE, PDF_LIGNES, pdfFooter, downloadPDF, safeName } from './render.js?v=dev';
import { esc, euros, dateLongue, dateFr, parseISO, capitalize } from './util.js?v=dev';

/** Montant d'une ligne, calculé en centimes entiers : même arrondi que devis_montant() sur le serveur. */
const cents = (v) => Math.round((Number(v) || 0) * 100);
export const montantLigne = (l) => Math.round((cents(l.qte) * cents(l.pu)) / 100) / 100;
export const totalDevis = (lignes) => lignes.reduce((t, l) => t + cents(montantLigne(l)), 0) / 100;

/** « 5 janvier 2027 », à l'heure de Paris, depuis un instant enregistré en temps universel. */
export const jourParis = (iso) => dateFr(iso ? new Date(iso) : new Date(), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' });

/** Texte pour la page : échappé, sans signe double seul en début de ligne. */
const t = (s) => esc(s).replace(/ ([:;?!»€])/g, '\u00a0$1').replace(/« /g, '«\u00a0');

/** Montant qui ne se coupe jamais en fin de ligne. */
export const prix = (n) => euros(n).replace(/ /g, '\u00a0');

const QUI = { inclus: 'Compris dans le prix', creanyx: 'Compris dans le prix', organisateur: 'À votre charge' }; // « sans objet » n'est pas écrit

export function contenuDevis(p) {
  const { org, presta, repr, vhr, lignes, paiement, note, valable } = p.data;
  const dates = computeDates(p.data), s = { ...DEFAULT_SETTINGS, ...p.company };
  const remplies = (rows) => rows.filter(([, v]) => v);
  const accord = p.status === 'accepte' && (p.signer?.name
    ? `Accepté en ligne le ${jourParis(p.closed_at)} par ${[p.signer.name, p.signer.quality].filter(Boolean).join(', ')}.` : `Accord reçu le ${jourParis(p.closed_at)}.`);
  return {
    ref: `Devis n° ${p.number}${p.version > 1 ? `, version ${p.version}` : ''}`,
    etabli: `Établi le ${jourParis(p.sent_at)}`,
    valable: valable ? `Valable jusqu'au ${dateLongue(parseISO(valable), { jour: false })}` : '',
    titre: presta.titre || 'Prestation à préciser',
    quand: dates.first ? capitalize(listeDates(dates)) : '',
    lieu: [repr.lieuNom, repr.lieuAdresse].map((x) => (x || '').trim()).filter(Boolean).join(', '),
    details: remplies([['Horaires', repr.horaires], ['Durée', repr.duree], ['Représentations', repr.nbRepresentations > 1 && String(repr.nbRepresentations)]]),
    conditions: remplies([['Transport', QUI[vhr.transport]], ['Repas', QUI[vhr.repas]], ['Hébergement', QUI[vhr.hebergement]], ['Sonorisation', QUI[repr.sono]], ['Lumière', QUI[repr.lumiere]]]),
    textes: [vhr.precisions, paiement, note].map((x) => (x || '').trim()).filter(Boolean),
    description: (presta.description || '').trim(), accord,
    lignes: lignes.map((l) => ({ ...l, montant: montantLigne(l) })), total: totalDevis(lignes), tva: s.mentionTVA,
    client: buyerLines(org), vendeur: sellerLines(s), pied: pageFooter(s).split(' – Licence')[0], email: s.email,
  };
}

export function devisHTML(p, logo) {
  const q = contenuDevis(p);
  const texte = (x) => (x ? `<p class="dv-texte">${t(x)}</p>` : '');
  const liste = (rows) => (rows.length ? `<dl>${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${t(v)}</dd></div>`).join('')}</dl>` : '');
  const bloc = (titre, html) => (html ? `<section><h2>${titre}</h2>${html}</section>` : '');
  const partie = (titre, lignes) => `<div><h2>${titre}</h2>${lignes.map((l, i) => (i ? `<p>${t(l)}</p>` : `<p><b>${t(l)}</b></p>`)).join('')}</div>`;
  return `<article class="dv">
    <header><img src="${esc(logo)}" alt="CREANYX"><p>${esc(q.ref)}<br>${esc(q.etabli)}</p></header>
    <h1>${t(q.titre)}</h1>
    ${[q.quand, q.lieu].filter(Boolean).map((x) => `<p class="dv-quand">${t(x)}</p>`).join('')}
    <p class="dv-total"><b>${prix(q.total)}</b><span>${esc(q.accord || q.valable)}</span></p>
    ${bloc('Détail du prix', `<table><thead><tr><th scope="col">Désignation</th><th scope="col">Montant</th></tr></thead>
      <tbody>${q.lignes.map((l) => `<tr><th scope="row">${t(l.titre)}${l.detail ? `<span>${t(l.detail)}</span>` : ''}${l.qte === 1 ? '' : `<span>${String(l.qte).replace('.', ',')} × ${prix(l.pu)}</span>`}</th><td>${prix(l.montant)}</td></tr>`).join('')}</tbody>
      <tfoot><tr><th scope="row">Total</th><td>${prix(q.total)}</td></tr></tfoot></table><p class="note">${esc(q.tva)}</p>`)}
    ${bloc('La prestation', texte(q.description) + liste(q.details))}
    ${bloc('Conditions', liste(q.conditions) + q.textes.map(texte).join(''))}
    <section class="dv-parties">${partie('Pour', q.client)}${partie('Proposé par', q.vendeur)}</section>
  </article>`;
}

export function devisPDF(p, logo) {
  const q = contenuDevis(p);
  const partie = (l, i) => ({ text: l, style: i ? 'tiny' : 'party' });
  const h2 = (text) => ({ text, style: 'h2', margin: [0, 8, 0, 4] });
  const texte = (text) => ({ text, style: 'body', margin: [0, 0, 0, 6] });
  const cle = ([k, v] = ['', '']) => [{ text: k, style: 'recapKey' }, { text: v, style: 'recapVal' }];
  /** Tableau « nom, valeur » : les grandes valeurs seules sur leur ligne, les courtes par deux, pour tenir sur une page. */
  const recap = (seules, courtes) => (seules.length + courtes.length ? [{ table: { widths: [80, '*', 90, '*'], body: [
    ...seules.map((r) => [cle(r)[0], { ...cle(r)[1], colSpan: 3 }, '', '']),
    ...courtes.flatMap((r, i) => (i % 2 ? [] : [[...cle(r), ...cle(courtes[i + 1])]])),
  ] }, layout: PDF_LIGNES, margin: [0, 2, 0, 8] }] : []);
  const droite = (text, bold = false) => ({ text, bold, alignment: 'right', noWrap: true });
  return {
    ...PDF_BASE,
    info: { title: `${q.ref} – ${q.titre}`, author: 'CREANYX' },
    footer: pdfFooter(q.pied, `${p.number} v${p.version}`),
    ...(p.status === 'brouillon' ? { watermark: { text: 'BROUILLON', color: '#999999', opacity: 0.15, bold: true } } : {}),
    content: [
      { columns: [{ width: '*', stack: [{ image: logo, width: 95, margin: [0, 0, 0, 8] }, ...q.vendeur.flatMap((l) => l.split(/(?: –)? (?=cat\. \d)/)).map(partie)] }, { width: 210, margin: [0, 40, 0, 0], stack: [{ text: 'Pour :', style: 'tiny' }, ...q.client.map(partie)] }], columnGap: 20 },
      { text: q.ref.toUpperCase(), style: 'title', margin: [0, 12, 0, 4] },
      { text: [q.etabli, q.valable].filter(Boolean).join('. '), style: 'tiny', alignment: 'center', margin: [0, 0, 0, 12] },
      ...recap([['Prestation', q.titre], ['Date', q.quand], ['Lieu', q.lieu]].filter(([, v]) => v), q.details),
      ...(q.description ? [texte(q.description)] : []),
      h2('Détail du prix'),
      { table: { headerRows: 1, dontBreakRows: true, widths: ['*', 45, 80, 80], body: [
        [{ text: 'Désignation', bold: true }, droite('Quantité', true), droite('Prix unitaire', true), droite('Montant', true)],
        ...q.lignes.map((l) => [{ stack: [l.titre, ...(l.detail ? [{ text: l.detail, style: 'tiny' }] : [])] }, droite(String(l.qte).replace('.', ',')), droite(euros(l.pu)), droite(euros(l.montant))]),
        [{ text: 'Total', bold: true, fontSize: 11, colSpan: 3 }, '', '', { ...droite(euros(q.total), true), fontSize: 11 }],
      ] }, layout: PDF_LIGNES, margin: [0, 2, 0, 4] },
      { text: q.tva, style: 'tiny', margin: [0, 0, 0, 4] },
      ...(q.conditions.length || q.textes.length ? [h2('Conditions'), ...recap([], q.conditions), ...q.textes.map(texte)] : []),
      q.accord ? { text: q.accord, bold: true, margin: [0, 10, 0, 0] } : { unbreakable: true, margin: [0, 6, 0, 0], table: { widths: ['*'], body: [[{ margin: [8, 4, 8, 4], stack: [
        { text: 'Pour accepter ce devis', bold: true }, { text: `En ligne, depuis le lien reçu par e-mail. Ou sur papier : écrivez « Bon pour accord », datez, signez et renvoyez ce devis${q.email ? ` à ${q.email}` : ''}.`, style: 'tiny', margin: [0, 2, 0, 8] },
        { columns: ['Bon pour accord, le :', 'Nom et qualité :', 'Signature :'].map((text) => ({ text, style: 'tiny' })), margin: [0, 0, 0, 34] }] }]] },
        layout: { hLineWidth: () => 0.5, vLineWidth: () => 0.5, hLineColor: () => '#999999', vLineColor: () => '#999999' } },
    ],
  };
}

/** Outil de PDF (2 Mo) chargé seulement si on demande le PDF : la page du client s'ouvre vite, même en 4G. */
const script = (nom) => new Promise((ok, ko) => {
  const s = document.createElement('script'); s.src = new URL(`../vendor/${nom}?v=dev`, import.meta.url);
  s.onload = ok; s.onerror = () => { s.remove(); ko(new Error('Le PDF ne peut pas être préparé : vérifiez votre connexion, puis réessayez.')); };
  document.head.append(s);
});
export async function telechargeDevis(p, logo) {
  if (!window.pdfMake) await script('pdfmake.min.js');
  if (!window.vfs) await script('vfs_fonts.js');
  return downloadPDF(devisPDF(p, logo), `Devis_${safeName(p.number)}_${safeName(p.data.org.nom || 'CREANYX')}.pdf`);
}
