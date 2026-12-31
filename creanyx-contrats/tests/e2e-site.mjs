// Test de bout en bout du site public et de la rubrique Site de la gestion.
// Préparation : ADMIN_SLUG=gestion-test SETUP_CODE=TEST-CODE-1234 OUT=/tmp/crx/dist ./build.sh
//   php -S localhost:8770 -t <dist>/www <dist>/www/index.php   (base vierge + import des prestations)
//   node tests/e2e-site.mjs /tmp/crx/shots

import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const net = require('net');
const OUT = process.argv[2] || '/tmp/crx/shots-e2e';
require('fs').mkdirSync(OUT, { recursive: true });
const B = 'http://localhost:8770/', ADMIN = B + 'contrat/gestion-test/', PW = 'MotDePasse-Tres-Solide-2026';
const errs = [];
const step = (s) => console.log('✓', s);
// faux SMTP
const mails = [];
net.createServer((sock) => { let buf = '', data = null; const say = (l) => sock.write(l + '\r\n'); say('220 t');
  sock.on('data', (c) => { buf += c.toString('latin1'); let i; while ((i = buf.indexOf('\r\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 2);
    if (data) { if (l === '.') { const raw = data.join('\n'); const s = (raw.match(/^Subject: (.*)$/m) || [])[1] || ''; mails.push({ raw, subject: s.replace(/=\?UTF-8\?B\?([^?]+)\?=/g, (_, b) => Buffer.from(b, 'base64').toString()), to: raw.match(/^To: (.*)$/m)?.[1] }); data = null; say('250 OK'); } else data.push(l); continue; }
    const u = l.toUpperCase(); if (u.startsWith('EHLO')) sock.write('250-t\r\n250-AUTH LOGIN PLAIN\r\n250 OK\r\n'); else if (u === 'AUTH LOGIN') say('334 VXNlcm5hbWU6'); else if (u === 'DATA') { data = []; say('354 go'); } else if (u === 'QUIT') { say('221 bye'); sock.end(); } else if (/^[A-Za-z0-9+/=]+$/.test(l) && !u.startsWith('RSET')) say(l.length > 0 && sock.n ? '235 OK' : (sock.n = 1, '334 UGFzc3dvcmQ6')); else say('250 OK'); } }); }).listen(2525, '127.0.0.1');
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
const page = await ctx.newPage();
const watch = (p, t) => { p.on('pageerror', (e) => errs.push(`${t} pageerror ${e.message}`)); p.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) errs.push(`${t} console ${m.text()}`); }); };
watch(page, 'admin');
const cdp = await ctx.newCDPSession(page); await cdp.send('WebAuthn.enable');
await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
await page.goto(ADMIN);
await page.waitForSelector('text=Installation');
await page.fill('#code', 'TEST-CODE-1234'); await page.fill('#pw', PW); await page.fill('#pw2', PW);
await page.click('button:has-text("Continuer")'); await page.waitForSelector('text=Vos codes de secours');
await page.click('#next'); await page.waitForSelector('#go'); await page.click('#go');
await page.waitForSelector('h1:has-text("aujourd\'hui")'); step('installation gestion');
const api = (a, body = {}) => page.evaluate(async ([a, body]) => (await fetch(`../api.php?a=${a}`, { method: 'POST', headers: { 'X-CRX': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json(), [a, body]).then((j) => (j.ok ? j.data : { error: j.error || JSON.stringify(j) }));
// SMTP de test
await page.goto(`${ADMIN}#/parametres`); await page.waitForSelector('#smtpF');
await page.fill('[data-k="emailNotification"]', 'louis@example.org'); await page.waitForTimeout(900);
await page.fill('[data-s="user"]', 'contact@creanyx.test'); await page.fill('[data-s="pass"]', 'x');
await page.fill('[data-s="host"]', '127.0.0.1'); await page.fill('[data-s="port"]', '2525'); await page.selectOption('[data-s="secure"]', 'none');
await page.click('#smtpSave'); await page.waitForTimeout(800); step('SMTP de test');
// réglages de test (base de dev seulement)
const st = await api('site_settings_save', { settings: { kmTarif: 0.6, repasPrix: 18, nuitPrix: 70, emailDemandes: 'demandes@example.org', pinterestVerif: 'abc123def4567890abc123def4567890' } });
if (st.error) throw new Error(JSON.stringify(st));
// rubrique Site
for (const [h, sel, f] of [['#/site', 'text=Pages', 'site-pages'], ['#/site/prestations', 'text=Prestations', 'site-presta'], ['#/site/statistiques', 'text=Statistiques', 'site-stats'], ['#/site/reglages', 'text=Réglages', 'site-reglages']]) {
  await page.goto(ADMIN + h); await page.waitForSelector(sel); await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/${f}.png`, fullPage: true });
}
step('onglets Site affichés');
// sur téléphone, l'explication passe au-dessus des boutons (régression : colonne de 79 px, une phrase sur 15 lignes)
{ const vp = page.viewportSize(); await page.setViewportSize({ width: 390, height: 664 }); await page.goto(ADMIN + '#/site'); await page.waitForSelector('.toolbar .note');
  const w = await page.$eval('.toolbar .note', (e) => e.offsetWidth); if (w < 240) throw new Error(`explication écrasée sur téléphone : ${w} px`);
  if (vp) await page.setViewportSize(vp); }
step('écran Site lisible sur téléphone');
// édition d'une page
await page.goto(ADMIN + '#/site/page/' + encodeURIComponent('a-propos')); await page.waitForSelector('#blocks'); await page.waitForTimeout(400);
await page.screenshot({ path: `${OUT}/site-page-edit.png`, fullPage: true });
const t0 = await page.locator('#blocks [data-f="title"]').first().inputValue().catch(() => null);
await page.click('text=Texte et image'); await page.waitForTimeout(300);
const titleField = page.locator('[data-p="blocks.1.title"]');
const old = await titleField.inputValue();
await titleField.fill(old + ' TESTMARK'); await page.click('#save'); await page.waitForTimeout(800);
let html = await (await fetch(B + 'a-propos/')).text();
if (!html.includes('TESTMARK')) errs.push('page a-propos : modification non publiée');
else step('édition de page publiée');
await titleField.fill(old); await page.click('#save'); await page.waitForTimeout(600);
// prestation
const ov = await api('site_overview');
const offer = ov.offers.find((o) => o.siteStatus !== 'masque' && o.pole !== 'costumes') || ov.offers[0];
console.log('offres', ov.offers.length, 'test sur', offer.title, offer.id);
await page.goto(ADMIN + '#/site/prestation/' + offer.id); await page.waitForTimeout(800);
await page.screenshot({ path: `${OUT}/site-presta-edit.png`, fullPage: true });
const sv = await api('site_offer_save', { id: offer.id, fields: { prix1: 1200, personnes: 3, vehicules: 1, villeDepart: 'Ploërmel', jauge: 'Tout public' } });
if (sv.error) errs.push('offer save ' + sv.error); else step('prestation enregistrée (prix test 1200 €)');
// plusieurs prix d'un coup : une ligne fausse bloque tout, puis l'ancien et le nouveau prix sont montrés avant d'enregistrer
{
  await api('site_offer_save', { id: offer.id, fields: { prixJourSupp: 1200 } });
  await page.goto(ADMIN + '#/site/prestations'); await page.reload(); await page.click('#prixListe');
  await page.fill('#pxT', `${offer.title} ; 1 450 €\nSpectacle inconnu ; 900\n${offer.title} : 12\nsans prix`);
  if (await page.locator('#pxV li:has-text("À corriger")').count() !== 3 || !(await page.isDisabled('#pxOk'))) errs.push('liste de prix : une ligne fausse ne bloque pas');
  await page.fill('#pxT', `${offer.title.toUpperCase()} ; 1 450 €`);
  if (!/1.200 €, puis 1.450 €/.test(await page.textContent('#pxV'))) errs.push('liste de prix : ancien et nouveau prix absents');
  await page.screenshot({ path: `${OUT}/site-prix.png` });
  await page.click('#pxOk'); await page.waitForSelector('.modal-back', { state: 'detached' });
  const x = (await api('site_overview')).offers.find((o) => o.id === offer.id).extra;
  if (x.prix1 !== 1450 || x.prixJourSupp !== 1450) errs.push('liste de prix mal enregistrée : ' + x.prix1 + ' / ' + x.prixJourSupp); else step('plusieurs prix changés d\'un coup');
  await api('site_offer_save', { id: offer.id, fields: { prix1: 1200, prixJourSupp: '' } });
}
// cadrage par image : enregistré pour une image de la fiche, ignoré pour une image étrangère, appliqué en object-position
if (offer.images_site?.length) {
  const src0 = offer.images_site[0];
  await page.goto(ADMIN + '#/site/prestation/' + offer.id); await page.waitForSelector('[data-cadp]');
  await page.locator(`[data-cad="${src0}"] [data-cadp]`).first().selectOption('85').catch(() => errs.push('cadrage : réglage absent de la fiche'));
  const cs = await api('site_offer_save', { id: offer.id, fields: { cadrage: { [src0]: [50, 10], '/media/0000000000000000.jpg': [0, 0] } } });
  if (cs.error || JSON.stringify(cs.extra.cadrage) !== JSON.stringify({ [src0]: [50, 10] })) errs.push('cadrage mal enregistré : ' + JSON.stringify(cs.extra?.cadrage || cs.error));
  const fiche = await (await fetch(B + 'spectacles/' + cs.slug + '/')).text();
  if (!/class="ph"><picture><source [^>]*><img [^>]*style="object-position:50% 10%"/.test(fiche)) errs.push('cadrage absent de la fiche publique');
  else step('cadrage 50 % 10 % appliqué sur la fiche');
  await api('site_offer_save', { id: offer.id, fields: { cadrage: {} } });
}
// compagnie : gardée dans l'outil, jamais publiée (fiche, fiche imprimable, catalogue)
{
  const cp = await api('site_offer_save', { id: offer.id, fields: { compagnie: 'Cie Secrète Test' } });
  if (cp.error || cp.extra.compagnie !== 'Cie Secrète Test') errs.push('compagnie non enregistrée');
  const pages = await Promise.all(['spectacles/' + cp.slug + '/', 'spectacles/' + cp.slug + '/fiche/', 'spectacles/catalogue/', 'spectacles/'].map(async (p) => [p, await (await fetch(B + p)).text()]));
  const leak = pages.filter(([, h]) => /Secr[eè]te Test|<small>Compagnie</i.test(h)).map(([p]) => p);
  if (leak.length) errs.push('compagnie publiée : ' + leak.join(', ')); else step('compagnie absente des pages publiques');
  if (!pages[0][1].includes('Pourquoi passer par CREANYX') || !pages[3][1].includes('Pourquoi passer par CREANYX')) errs.push('encadré « Pourquoi passer par CREANYX ? » absent');
  await api('site_offer_save', { id: offer.id, fields: { compagnie: '' } });
}
// devis public : une question par écran, le bouton Retour revient à la question d'avant
const pub = await ctx.newPage(); watch(pub, 'public');
const ecran = '.d-etape:not([hidden])', suite = (p = pub) => p.click(`${ecran} [type=submit]`), question = (p = pub) => p.textContent(`${ecran} h2`);
const ouvre = async (u, p = pub) => { await p.goto(B + u); await p.waitForSelector(ecran); };
const envoie = async (nom, email) => { // coordonnées, puis demande envoyée (jeton anti-robot : 4 s min.)
  await pub.waitForSelector('[name=nom]'); await pub.waitForTimeout(4200); await pub.fill('[name=nom]', nom); await pub.fill('[name=email]', email); await suite();
  return pub.waitForSelector('.devis-done', { timeout: 8000 }).catch(async () => { errs.push(`devis de ${nom} : ` + await pub.textContent(`${ecran} .form-msg`)); });
};
await ouvre('devis/?s=' + encodeURIComponent(sv.slug));
if (!/Quand et où/.test(await question())) errs.push('devis : le spectacle est choisi, la date et le lieu ne sont pas demandés d\'abord');
await suite(); if (!/Indiquez la commune/.test(await pub.textContent(`${ecran} .form-msg`)) || await pub.evaluate(() => document.activeElement.name) !== 'commune') errs.push('devis : commune vide non signalée');
const d = new Date(); d.setDate(d.getDate() + 60); const ds = d.toISOString().slice(0, 10);
await pub.fill('[name=date]', ds); await pub.click('.d-etape .gear-specs summary'); await pub.selectOption('[name=jours]', '2');
// ville tapée puis Tab, sans attendre ni cliquer la liste : la 1re commune doit être retenue (sinon prix sans déplacement)
await pub.fill('[name=commune]', 'Quimper'); await pub.keyboard.press('Tab');
await pub.waitForFunction(() => document.querySelector('[name=commune]').value.includes('(29)'), null, { timeout: 15000 }).catch(() => errs.push('commune tapée non retenue'));
await suite(); await pub.waitForSelector('.est-range');
const est = await pub.textContent('[data-est]'); console.log('estimation:', est.replace(/\s+/g, ' ').slice(0, 300));
if (!/Tout compris/.test(est) || !/Artistes, voyages, repas, hébergement, assurance/.test(est) || !/Aucun acompte/.test(est)) errs.push('devis : prix sans ce qu\'il comprend');
await pub.screenshot({ path: `${OUT}/devis-estimation.png`, fullPage: true });
await pub.goBack(); if (!/Quand/.test(await question()) || await pub.inputValue('[name=date]') !== ds) errs.push('devis : retour, réponses perdues');
await pub.goForward(); await pub.waitForSelector('.est-range'); await pub.reload(); await pub.waitForSelector('.est-range');
if (!/Quimper \(29\)/.test(await pub.textContent('.mini'))) errs.push('devis rechargé : réponses perdues');
// devis pas fini : rappelé en haut des autres pages, repris là où il en était
await pub.goto(B); await pub.click('.rappel a'); await pub.waitForSelector('.est-range').catch(() => errs.push('devis pas repris depuis le rappel'));
await suite(); await pub.fill('[name=org]', 'Mairie de Quimper'); await pub.fill('[name=message]', 'Place centrale, 15h');
if (/Quimper"|Place centrale|Mairie/.test((await pub.evaluate(() => localStorage.getItem('crx_devis'))).replace('"nom":"Quimper"', ''))) errs.push('devis : coordonnées gardées dans le navigateur');
await envoie('Camille Test', 'camille@example.org');
if (!/Votre date est notée/.test(await pub.textContent('h1'))) errs.push('devis : page de fin sans la date');
{ // rendez-vous à ajouter à l'agenda : deux jours, titre et commune de nos données ; adresse inventée refusée
  const u = await pub.getAttribute('a[href^="/api/agenda"]', 'href').catch(() => ''), r = await fetch(new URL(u, B)), t = await r.text(), fin = new Date(ds + 'T00:00Z'); fin.setUTCDate(fin.getUTCDate() + 2);
  const lignes = ['BEGIN:VCALENDAR', 'DTSTART;VALUE=DATE:' + ds.replaceAll('-', ''), 'DTEND;VALUE=DATE:' + fin.toISOString().slice(0, 10).replaceAll('-', ''), 'LOCATION:Quimper', 'END:VCALENDAR'];
  if (!/text\/calendar/.test(r.headers.get('content-type')) || lignes.some((l) => !t.split('\r\n').includes(l)) || !/SUMMARY:.+date demandée/.test(t)) errs.push('agenda : ' + t.slice(0, 400));
  for (const q of ['s=inconnu&d=' + ds, `s=${sv.slug}&d=2027-02-31`, `s=${sv.slug}`]) { const x = await fetch(B + 'api/agenda?' + q); if (x.status !== 404) errs.push(`agenda ${q} : ${x.status}`); }
}
step('demande de devis envoyée');
await pub.goto(B); if (await pub.locator('.rappel').isVisible() || await pub.evaluate(() => localStorage.getItem('crx_devis'))) errs.push('devis envoyé encore rappelé');
// commune introuvable (faute de frappe, étranger) et date inconnue : la demande part quand même, avec le lieu tapé
await ouvre('devis/?s=' + encodeURIComponent(sv.slug)); await pub.check('[name=sansDate]'); await pub.fill('[name=commune]', 'Zzyzx'); await suite();
await pub.click(`${ecran} .form-msg button`); await pub.waitForSelector('.est-range'); if (!/Hors voyages et repas/.test(await pub.textContent('[data-est]'))) errs.push('devis sans commune : frais absents non signalés');
await suite(); await envoie('Dominique Sanscommune', 'dominique@example.org');
if (!/Votre demande est notée/.test(await pub.textContent('h1')) || await pub.locator('a[href^="/api/agenda"]').count()) errs.push('devis sans date : page de fin');
{ const l = (await api('leads_list')).find((x) => x.name === 'Dominique Sanscommune'); if (l?.place !== 'Zzyzx') errs.push('devis sans commune : lieu tapé perdu (' + l?.place + ')'); else step('demande de devis sans commune envoyée'); }
// « Oublier ce devis » ; adresse d'une question sans rien de choisi : on repart du spectacle, le bouton avance
await ouvre('devis/?s=' + encodeURIComponent(sv.slug)); await pub.fill('[name=commune]', 'Melun'); await pub.goto(B); await pub.click('[data-oublier]');
if (await pub.locator('.rappel').isVisible() || await pub.evaluate(() => localStorage.getItem('crx_devis'))) errs.push('devis pas oublié');
await ouvre('devis/#date'); if (!/Quel spectacle/.test(await question())) errs.push('devis : question du spectacle sautée');
await suite(); if (!/au moins un spectacle/.test(await pub.textContent(`${ecran} .form-msg`))) errs.push('devis : spectacle oublié non signalé');
await pub.locator('[data-pick] input').first().check(); await suite(); if (!/Quand/.test(await question())) errs.push('devis : bouton Continuer sans effet');
await pub.evaluate(() => localStorage.clear()); step('devis : une question par écran, repris, oublié');
// location de matériel : prix au week-end, frais de livraison et technicien calculés depuis le dépôt
await pub.goto(B + 'location-materiel/'); await pub.waitForSelector('.gear-card');
if (!(await pub.textContent('.gear-price')).includes('Week-end')) errs.push('matériel : prix du week-end absent');
await pub.fill('[name=gqCommune]', 'Chartres'); await pub.waitForSelector('#gq-list option', { state: 'attached' });
await pub.fill('[name=gqCommune]', await pub.$eval('#gq-list option', (o) => o.value));
await pub.waitForSelector('.gq-total'); const sans = await pub.textContent('.gq-total');
await pub.check('[name=gqTech]'); await pub.waitForFunction((t) => document.querySelector('.gq-total')?.textContent !== t, sans);
if (!/cachet/.test(await pub.textContent('.gq-out'))) errs.push('matériel : technicien non chiffré');
step('location de matériel : livraison et technicien calculés (' + sans.replace(/\s+/g, ' ') + ')');
// contact
await pub.goto(B + 'contact/'); await pub.waitForSelector('[data-form=contact]'); await pub.waitForTimeout(4200);
const cf = pub.locator('[data-form=contact]');
await cf.locator('[name=nom]').fill('Alex Contact'); await cf.locator('[name=email]').fill('alex@example.org');
await cf.locator('[name=message]').fill('Bonjour, une question sur vos costumes.');
await cf.locator('button[type=submit]').click(); await pub.waitForTimeout(1500);
console.log('contact:', (await cf.locator('.form-msg').textContent().catch(() => '?')));
await pub.screenshot({ path: `${OUT}/contact-envoye.png`, fullPage: false });
await pub.waitForTimeout(1500);
console.log('mails:', mails.map((m) => `${m.to} | ${m.subject}`));
// gestion : demande -> contrat
await page.goto(ADMIN + '#/'); await page.waitForTimeout(800);
await page.screenshot({ path: `${OUT}/dashboard.png`, fullPage: true });
await page.goto(ADMIN + '#/affaires/contact'); await page.waitForTimeout(1000); await page.locator('.act summary').first().click();
await page.screenshot({ path: `${OUT}/demandes.png`, fullPage: true });
const btn = page.locator('button:has-text("Créer le contrat")').first();
if (await btn.count()) { await btn.click(); await page.waitForSelector('#form', { timeout: 6000 }).catch(() => errs.push('formulaire contrat non ouvert')); await page.waitForTimeout(800);
  await page.screenshot({ path: `${OUT}/contrat-prerempli.png`, fullPage: true });
  const vals = await page.evaluate(() => [...document.querySelectorAll('#form input, #form textarea')].filter((i) => i.value && i.type !== 'radio' && i.type !== 'checkbox').map((i) => `${(i.closest("label,.field")?.querySelector("span,label")?.textContent || i.name || i.id).trim().slice(0,25)}=${i.value.slice(0, 60)}`));
  console.log('prérempli:', vals.join(' | '));
} else errs.push('pas de bouton Créer le contrat');
// catalogue : un filtre de catégorie masque vraiment les autres cartes
await pub.goto(B + 'spectacles/'); const chip = pub.locator('.chip[data-theme]:not([data-theme=""])').first();
if (await chip.count()) { await chip.click(); const n = parseInt(await pub.textContent('[data-count]'), 10), vis = await pub.locator('.grid-offers .offer-card:visible').count(); if (n !== vis) errs.push(`filtre catalogue : ${n} annoncé(s), ${vis} affiché(s)`); }
// anciennes adresses WordPress et médias absents : page 404, jamais d'erreur 500
for (const u of ['wp-login.php', 'wp-admin/', 'media/0000000000000000-800.jpg', 'page-qui-n-existe-pas/']) { const r = await fetch(B + u); if (r.status !== 404) errs.push(`/${u} : ${r.status} au lieu de 404`); }
// redirections des anciennes adresses et résumé pour les IA
for (const [u, to] of [['lapocalypse-selon-st-patrick/', '/spectacles/'], ['sitemap_index.xml', '/sitemap.xml']]) { const r = await fetch(B + u, { redirect: 'manual' }); if (r.status !== 301 || !r.headers.get('location').endsWith(to)) errs.push(`/${u} : ${r.status} ${r.headers.get('location')}`); }
{ const t = await (await fetch(B + 'llms.txt')).text(); if (!t.startsWith('# CREANYX') || !t.includes('/spectacles/')) errs.push('llms.txt incomplet'); }
// pages départementales publiées et liées au profil Google
for (const u of ['spectacles-seine-et-marne/', 'spectacles-eure-et-loir/', 'spectacles-essonne/', 'spectacles-yvelines/', 'spectacles-loiret/', 'zones-intervention/', 'guides/', 'spectacle-de-rue/', 'animation-medievale/', 'spectacle-marche-de-noel/', 'guide-organiser-fete-de-village/', 'guide-budget-spectacle/', 'guide-demarches-spectacle/', 'guide-preparer-14-juillet/', 'feu-artifice-interdit/', 'feux-hiver-voeux-du-maire/']) { const r = await fetch(B + u); if (r.status !== 200 || (await r.text()).includes('[[')) errs.push(`/${u} : ${r.status}`); }
{ const t = await (await fetch(B)).text(); if (!t.includes('p:domain_verify" content="abc123def4567890abc123def4567890"') || !t.includes('"sameAs":[') || !t.includes('Laisser un avis Google')) errs.push('sameAs ou lien d\'avis absent'); }
// pages citées dans les messages de prospection : elles répondent, et leur filtre laisse des spectacles
for (const p of JSON.parse(require('child_process').execFileSync('php', ['-r', 'require "app/lib/conseils.php"; echo json_encode(array_values(array_unique(array_filter(array_column(conseils_actions(), "page")))));'], { cwd: new URL('..', import.meta.url) }))) {
  const res = await fetch(B + p.slice(1)), t = await res.text(), theme = new URL(p, B).searchParams.get('theme');
  if (res.status !== 200 || (theme && !new RegExp(`offer-card" data-themes="[^"]*\\b${theme}\\b`).test(t))) errs.push(`page d'un message ${p} : ${res.status}`);
}
// bouton de l'en-tête adapté au métier de la page ; absent du devis (il effacerait la saisie en cours)
for (const [u, label, href] of [['', 'Créer mon devis', '/devis/'], ['spectacles/', 'Créer mon devis', '/devis/'], [`spectacles/${sv.slug}/`, 'Créer mon devis', `/devis/?s=${sv.slug}`],
  ['feux-artifice/', 'Demander une étude', '#demande'], ['costumes/', 'Réserver', '/costumes/location/#demande'], ['costumes/location/', 'Réserver', '#demande'], ['costumes/creation/', 'Créer mon costume', '#demande'],
  ['feu-artifice-interdit/', 'Créer mon devis', '/devis/'], ['feux-hiver-voeux-du-maire/', 'Créer mon devis', '/devis/?theme=noel'],
  ['location-materiel/', 'Réserver', '#demande'], ['production-artistes/', 'Calculer ma part', '#ma-part'], ['devis/', null, null]]) {
  await pub.goto(B + u); const cta = pub.locator('.header-actions .btn');
  const got = await cta.count() ? [(await cta.textContent()).trim(), await cta.getAttribute('href')] : [null, null];
  if (got[0] !== label || got[1] !== href) errs.push(`bouton de l'en-tête /${u} : ${got}`);
  const id = href && href.split('#')[1];
  if (id && !(await (await fetch(new URL(href, B + u))).text()).includes(`id="${id}"`)) errs.push(`bouton de l'en-tête /${u} : cible #${id} absente`);
}
{ // bloc visé retiré dans l'éditeur : le bouton ne mène jamais dans le vide
  const { page: p } = await api('site_page_get', { slug: 'production-artistes' });
  await api('site_page_save', { ...p, blocks: p.blocks.filter((b) => b.type !== 'part') });
  if (!/header-actions">\s*<a class="btn btn-gold" href="\/devis\/"/.test(await (await fetch(B + 'production-artistes/')).text())) errs.push('bouton de l\'en-tête : cible retirée, bouton mort');
  await api('site_page_reset', { slug: 'production-artistes' });
}
step('bouton de l\'en-tête par métier');
{ // test à questions : rien avant la dernière réponse, puis la bonne ; sans JavaScript, tous les cas se lisent
  const p = await browser.newPage(); await p.goto(B + 'licence-entrepreneur-spectacles/');
  const vu = () => p.$$eval('.test-rep > div', (l) => l.filter((x) => x.offsetHeight).map((x) => x.querySelector('h3').textContent));
  const avant = await vu(); await p.check('[name=q1][value="1"]'); await p.check('[name=q2][value="1"]'); const milieu = await vu(); await p.check('[name=q3][value="1"]'); const un = await vu();
  await p.check('[name=q1][value="2"]'); await p.check('[name=q2][value="2"]'); const deux = await vu();
  if (avant.length || milieu.length || un.length !== 1 || !/licence 2/.test(un[0]) || deux.length !== 1 || !/^Non/.test(deux[0])) errs.push('test de la licence : ' + JSON.stringify([avant, milieu, un, deux]));
  await p.close();
  const c = await browser.newContext({ javaScriptEnabled: false }), q = await c.newPage(); await q.goto(B + 'licence-entrepreneur-spectacles/');
  if (await q.locator('.test-rep h3:visible').count() !== 5) errs.push('test de la licence : réponses invisibles sans JavaScript'); await c.close();
  for (const f of ['docx', 'pdf']) if ((await fetch(B + `assets/modeles/contrat-cession-spectacle.${f}`)).status !== 200) errs.push('modèle de contrat introuvable : ' + f);
  if (!/href="[^"]+\.docx" download>/.test(await (await fetch(B + 'modele-contrat-cession-spectacle/')).text())) errs.push('le modèle Word doit se télécharger, pas s\'afficher');
}
step('test à questions et modèle de contrat');
{ // article créé dans l'outil : programmé il est absent partout, paru il entre dans la liste, le pied de page et le plan du site
  const jour = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10), txt = async (u) => { const r = await fetch(B + u); return r.status === 200 ? r.text() : String(r.status); };
  const pose = (date) => api('site_page_save', { slug: 'actualites/essai', title: "L'essai", description: '', status: 'publie', blocks: [{ type: 'article', title: "L'essai", text: 'Phrase.', image: '', date }] });
  await pose(jour(2)); const avant = [await txt('actualites/'), await txt('actualites/essai/'), (await txt('sitemap.xml')).includes('actualites')];
  await pose(jour(-1)); const [liste, art, plan, acc] = [await txt('actualites/'), await txt('actualites/essai/'), await txt('sitemap.xml'), await txt('')];
  if (JSON.stringify(avant) !== '["404","404",false]' || !liste.includes('/actualites/essai/') || !art.includes('"@type":"Article"') || !plan.includes('/actualites/essai/') || !acc.includes('href="/actualites/"')) errs.push('article programmé puis paru : ' + JSON.stringify(avant));
  await api('site_page_reset', { slug: 'actualites/essai' });
}
step('article programmé puis paru');
// le devis garde le spectacle de la fiche, sinon les favoris
{
  const shows = (await api('site_overview')).offers.filter((o) => o.kind === 'spectacle' && o.visible && o.slug !== sv.slug).slice(-2);
  const checked = () => pub.$$eval('[data-pick] input:checked', (l) => l.map((i) => i.value).sort().join());
  await pub.goto(B + 'spectacles/'); for (const o of shows) await pub.click(`.sel-btn[data-sel="${o.slug}"]`);
  await ouvre('devis/');
  if (await checked() !== shows.map((o) => o.id).sort().join()) errs.push('devis : favoris non repris (' + await checked() + ')');
  if (!await pub.$eval('[data-pick] input', (i) => i.checked)) errs.push('devis : favoris pas en tête de liste');
  await pub.goto(B + `spectacles/${sv.slug}/`); await pub.click('.header-actions .btn'); await pub.waitForSelector(ecran);
  if (await checked() !== offer.id) errs.push('devis : spectacle de la fiche non repris (' + await checked() + ')');
  // fiche : commune et date données sur place, le prix s'affiche sans autre question ; « Retour » mène à la date
  await pub.goto(B + `spectacles/${sv.slug}/`); const or = () => pub.$eval('[data-prix] .btn', (b) => getComputedStyle(b).backgroundColor !== 'rgba(0, 0, 0, 0)'), avant = await or(); await pub.fill('[data-prix] [name=commune]', 'melun 77'); if (avant || !await or()) errs.push('fiche : le bouton du prix devient or quand la commune est remplie'); await pub.fill('[data-prix] [name=date]', ds); await pub.click('[data-prix] [type=submit]');
  await pub.waitForSelector('.est-range').catch(() => errs.push('fiche : prix non affiché')); if (!/Melun \(77\)/.test(await pub.textContent('.mini')) || new URL(pub.url()).search) errs.push('fiche : commune non reprise, ou adresse non nettoyée');
  await pub.click('[data-retour]'); await pub.waitForFunction((e) => /Quand/.test(document.querySelector(`${e} h2`).textContent), ecran, { timeout: 3000 }).catch(() => errs.push('devis : flèche Retour'));
  if (await pub.inputValue('[name=commune]') !== 'Melun (77)') errs.push('devis : flèche Retour, commune perdue');
  await pub.evaluate(() => localStorage.clear()); step('devis prérempli par la fiche et par les favoris');
}
// feu interdit : aucun spectacle de feu ni de Noël proposé à la place ; hiver : devis ouvert sur les spectacles de Noël, rien de coché d'office
{
  const html = async (u) => (await fetch(B + u)).text(), themes = (t) => [...t.matchAll(/offer-card" data-themes="([^"]*)"/g)].map((m) => m[1].split(' '));
  const feu = themes(await html('feu-artifice-interdit/')), hiver = themes(await html('feux-hiver-voeux-du-maire/'));
  if (!feu.length || feu.some((t) => t.includes('feu') || t.includes('noel'))) errs.push('feu interdit, spectacles proposés : ' + JSON.stringify(feu));
  if (!hiver.length || hiver.some((t) => !t.includes('noel'))) errs.push('feux d\'hiver, spectacles proposés : ' + JSON.stringify(hiver));
  const noel = (await api('site_overview')).offers.filter((o) => o.kind === 'spectacle' && o.visible && o.categories.includes('Noël')).map((o) => o.id);
  await pub.goto(B + 'feux-hiver-voeux-du-maire/'); await pub.click('.hero .btn-gold').catch(() => {}); await pub.waitForSelector('[data-pick]', { timeout: 5000 }).catch(() => {});
  const pick = await pub.$$eval('[data-pick] input', (l) => l.map((i) => [i.value, i.checked]));
  if (!noel.length || pick.slice(0, noel.length).map((x) => x[0]).sort().join() !== [...noel].sort().join() || pick.some((x) => x[1])) errs.push('devis d\'hiver : spectacles de Noël pas en tête, ou spectacle coché d\'office');
  // les deux pages se trouvent depuis le menu, les feux, les fêtes d'été, les collectivités, le guide du 14 juillet et la page de Noël
  for (const [u, to] of [['', '/feu-artifice-interdit/'], ['', '/feux-hiver-voeux-du-maire/'], ['feux-artifice/', '/feu-artifice-interdit/'], ['feux-artifice/', '/feux-hiver-voeux-du-maire/'], ['fetes-ete-14-juillet/', '/feu-artifice-interdit/'],
    ['collectivites/', '/feu-artifice-interdit/'], ['guide-preparer-14-juillet/', '/feu-artifice-interdit/'], ['spectacle-marche-de-noel/', '/feux-hiver-voeux-du-maire/']]) {
    const t = await html(u), where = u ? t.slice(t.indexOf('<main'), t.indexOf('</main>')) : t.slice(t.indexOf('id="menu"'), t.indexOf('</nav>'));
    if (!where.includes(`href="${to}"`)) errs.push(`lien vers ${to} absent de /${u}`);
  }
  step('pages feu interdit et feux d\'hiver');
}
// étapes du devis comptées sans cookie ni identifiant, robots exclus, sans gonfler les pages vues
{
  const before = await api('site_stats'), n = (S, e) => +(S.devis?.find((x) => x.etape === e)?.n ?? NaN);
  const human = await browser.newContext({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1', viewport: { width: 390, height: 664 } });
  const v = await human.newPage(); watch(v, 'visiteur');
  await ouvre('devis/?s=' + sv.slug, v); await v.check('[name=sansDate]'); await v.fill('[name=commune]', 'Quimper'); await suite(v); await v.waitForSelector('.est-range');
  await v.goBack(); await v.click('.d-etape .gear-specs summary'); await v.selectOption('[name=jours]', '3'); await suite(v); await v.waitForFunction(() => /Prix|fourchette/.test(document.querySelector('.d-etape:not([hidden]) h2').textContent)); await v.waitForTimeout(700); // un second calcul ne compte pas deux fois
  const cookies = await human.cookies(); if (cookies.length) errs.push('cookie déposé : ' + cookies.map((c) => c.name));
  const kept = await v.evaluate(() => Object.keys(localStorage).concat(Object.keys(sessionStorage)).filter((k) => k !== 'crx_devis')); if (kept.length) errs.push('compteur gardé dans le navigateur : ' + kept);
  await human.close();
  const bad = await fetch(B + 'api/etape', { method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0 Safari/605' }, body: '{"etape":"<script>"}' });
  if (bad.status !== 400) errs.push(`étape inconnue acceptée : ${bad.status}`);
  const after = await api('site_stats');
  const d = ['Ouverts', 'Commencés', 'Prix affiché', 'Envoyés'].map((e) => n(after, e) - n(before, e)).join();
  if (d !== '1,1,1,0') errs.push(`étapes du devis : ${d} au lieu de 1,1,1,0`);
  if (after.total - before.total !== 1 || after.pages.some((p) => p.path.startsWith('~'))) errs.push(`étapes mêlées aux pages vues : ${after.total - before.total}`);
  else step('étapes du devis comptées');
}
// part de l'artiste : la commission et le reste font toujours le prix saisi
{
  await pub.goto(B + 'production-artistes/'); const read = () => pub.$$eval('#ma-part [data-nous], #ma-part [data-vous]', (l) => l.map((x) => x.textContent.replace(/\s/g, '')).join(' '));
  const d0 = await read(); await pub.fill('#part-prix', '1235'); const d1 = await read();
  await pub.focus('#ma-part [type=range]'); await pub.keyboard.press('End'); const d2 = await read(), champ = await pub.inputValue('#part-prix');
  if (d0 !== '200€ 1800€' || d1 !== '124€ 1111€' || d2 !== '500€ 4500€' || champ.replace(/\s/g, '') !== '5000') errs.push(`part de l'artiste : ${d0} puis ${d1} puis ${d2} (${champ})`); else step('part de l\'artiste calculée');
}
// téléphone : aucun champ sous 16 px (sinon l'iPhone zoome), en-tête sans débordement à 320 px
{
  const m = await browser.newPage({ viewport: { width: 320, height: 640 } });
  for (const u of ['devis/', 'spectacles/', 'contact/', 'feux-artifice/', 'costumes/location/', 'costumes/creation/', 'location-materiel/', 'production-artistes/', 'feu-artifice-interdit/', 'feux-hiver-voeux-du-maire/', '']) {
    await m.goto(B + u); if (u === 'devis/') await m.waitForSelector(ecran);
    for (let i = 0; i < (u === 'devis/' ? 4 : 1); i++) {
      if (i === 1) { await m.locator('[data-pick] input').first().check(); await suite(m); }
      if (i === 2) { await m.check('[name=sansDate]'); await m.fill('[name=commune]', 'Melun'); await suite(m); await m.waitForSelector('.est-range'); }
      if (i === 3) await suite(m);
      const r = await m.evaluate(() => ({ small: [...document.querySelectorAll('input:not([type=checkbox]):not([type=hidden]), select, textarea')].filter((i) => parseFloat(getComputedStyle(i).fontSize) < 16).map((i) => i.name || i.type), w: document.documentElement.scrollWidth,
        head: !!document.querySelector('.site-header').offsetHeight && ([...document.querySelectorAll('.header-in > *, .header-actions > *')].some((x) => x.getBoundingClientRect().right > innerWidth)
          || document.querySelector('.brand img').getBoundingClientRect().width < 80 || [...document.querySelectorAll('.burger svg')].every((x) => x.getBoundingClientRect().width < 24)),
        petit: [...document.querySelectorAll('.btn, .ico-btn, .chip, .lien')].map((x) => [x.textContent.trim() || x.getAttribute('aria-label'), x.getBoundingClientRect()]).filter(([, b]) => b.height && b.height < 44).map(([t]) => t),
        coupes: [...document.querySelectorAll('h1, h2, h3')].filter((h) => h.offsetWidth > 1).flatMap((h) => h.textContent.trim().split(/[ \n-]+/).filter((mot) => {
          const s = document.createElement('span'); s.style.cssText = 'position:absolute;white-space:nowrap'; s.textContent = mot; h.append(s); const w = s.offsetWidth; s.remove(); return w > h.clientWidth + 1; })),
        eclate: [...document.querySelectorAll('.nb')].filter((x) => /flex|grid/.test(getComputedStyle(x.parentElement).display)).map((x) => x.textContent),
        faute: (document.querySelector('main').innerText.match(/.{0,20}(\p{L}'\p{L}|[^\s] [?!:;»€%]|« ).{0,12}/u) || [])[0] }));
      const ou = `/${u}${i ? ` question ${i + 1}` : ''}`;
      if (r.petit.length) errs.push(`${ou} : cibles de moins de 44 px : ${[...new Set(r.petit)].slice(0, 6)}`);
      if (r.small.length) errs.push(`${ou} : champs sous 16 px : ${[...new Set(r.small)]}`);
      if (r.w > 320 || r.head) errs.push(`${ou} : en-tête ou page à 320 px (${r.w}px, en-tête écrasé ${r.head})`);
      if (r.faute) errs.push(`${ou} : typographie : ${r.faute}`);
      if (r.coupes.length) errs.push(`${ou} : mots de titre coupés : ${r.coupes}`);
      if (r.eclate.length) errs.push(`${ou} : mot composé isolé dans une ligne flexible : ${r.eclate}`);
    }
  }
  await m.setViewportSize({ width: 390, height: 664 }); await m.goto(B);
  const pied = await m.evaluate(() => [document.querySelector('.site-footer').offsetHeight, [...document.querySelectorAll('.site-footer :is(li, .f-bas) > a')].filter((a) => a.offsetHeight < 44).map((a) => a.textContent.trim())]);
  if (pied[0] > 800 || pied[1].length) errs.push(`pied de page sur téléphone : ${pied[0]} px, liens de moins de 44 px : ${pied[1]}`);
  // liste à glisser : pas de conteneur mesuré dedans (régression : Safari l'ouvrait sur une affiche au hasard, ce que Chrome ne montre pas)
  const mesures = await m.$$eval('.rail > *', (l) => l.filter((x) => getComputedStyle(x).containerType !== 'normal').length);
  if (mesures) errs.push(`liste à glisser : ${mesures} affiches mesurées par conteneur`);
  await m.close(); step('champs de 16 px, en-tête à 320 px, pied de page court');
}
// photo de partage : une vraie photo sur toutes les pages, assez légère pour WhatsApp (600 Ko)
{
  const urls = [...(await (await fetch(B + 'sitemap.xml')).text()).matchAll(/<loc>([^<]+)/g)].map((m) => m[1]);
  const seen = new Map();
  await Promise.all(urls.map(async (u) => {
    const t = await (await fetch(u)).text(), src = t.match(/og:image" content="([^"]+)"/)?.[1] || '';
    const texte = t.replace(/<(script|style|textarea)\b[\s\S]*?<\/\1>|<[^>]+>/g, '|'), faute = texte.match(/.{0,20}(\p{L}(?:'|&#0?39;)\p{L}| [?!:;»€%]|« ).{0,12}/u);
    if (faute) errs.push(`typographie ${u} : ${faute[0].trim()}`);
    if (/&amp;(#\d+|\w+);|"text":"[^"]*&(#\d+|\w+);/.test(t)) errs.push(`caractère codé deux fois ${u}`);
    if (!/\/(media|photos)\/[\w-]+\.jpg$/.test(src) || !/og:image:width" content="[1-9]/.test(t)) { errs.push(`photo de partage ${u} : ${src}`); return; }
    if (!seen.has(src)) seen.set(src, fetch(src).then(async (r) => [r.status, r.headers.get('content-type'), (await r.arrayBuffer()).byteLength]));
  }));
  for (const [src, r] of seen) { const [st, ct, len] = await r; if (st !== 200 || ct !== 'image/jpeg' || len > 600_000) errs.push(`photo de partage ${src} : ${st} ${ct} ${len}`); }
  step(`photo de partage sur ${urls.length} pages`);
}
// titre de l'accueil lisible en entier dans Google
{ const t = (await (await fetch(B)).text()).match(/<title>([^<]+)/)[1].replace(/&#039;/g, "'"); if (t.length > 60 || !/spectacles/i.test(t) || !/production/i.test(t)) errs.push(`titre de l'accueil : ${t.length} caractères, ${t}`); }
// Ankou : bonne adresse, anciennes adresses redirigées
for (const [u, to] of [['spectacles/anjou-lexperience/', '/spectacles/ankou-lexperience/'], ['spectacles/anjou-lexperience/fiche/', '/spectacles/ankou-lexperience/fiche/'], ['anjou-lexperience/', '/spectacles/ankou-lexperience/'], ['devis/?s=anjou-lexperience', '/devis/?s=ankou-lexperience']]) {
  const r = await fetch(B + u, { redirect: 'manual' }); if (r.status !== 301 || r.headers.get('location') !== to) errs.push(`/${u} : ${r.status} ${r.headers.get('location')}`);
  const r2 = await fetch(new URL(to, B), { redirect: 'manual' }); if (r2.status !== 200) errs.push(`${to} : ${r2.status}`);
}
{ const t = await (await fetch(B + 'sitemap.xml')).text(); if (t.includes('anjou-lexperience') || !t.includes('/spectacles/ankou-lexperience/')) errs.push('plan du site : adresse Ankou'); }
// devis : les artistes d'Île-de-France partent de Paris, pas du siège de Ploërmel (régression : 475 km pour aller à Melun)
for (const s of ['lfm', 'manas', 'flavio-cipriano']) {
  const o = JSON.parse((await (await fetch(B + 'devis/')).text()).match(/\{"offers":.*\}/)[0]).offers.find((x) => x.slug === s);
  const e = await (await fetch(B + 'api/estimation', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: [{ id: o.id, reps: 1 }], jours: 1, commune: '77288' }) })).json();
  if (!(e.estimation?.lignes[0]?.distance < 100)) errs.push(`devis ${s} à Melun : ${e.estimation?.lignes[0]?.distance} km`);
}
// menu mobile : s'ouvre en plein écran (régression : le flou de l'en-tête l'enfermait dans la barre)
{ const m = await browser.newPage({ viewport: { width: 390, height: 844 } }); await m.goto(B);
  await m.evaluate((s) => { localStorage.setItem('crx_devis', JSON.stringify({ items: [['x', 1]], t: Date.now() })); localStorage.setItem('crx_selection', JSON.stringify([{ slug: s, title: 'x' }])); }, sv.slug); await m.reload(); await m.click('.burger');
  const [h, ecart, sw] = await m.evaluate(async () => { const menu = document.querySelector('#menu'); await Promise.all(menu.getAnimations().map((x) => x.finished)); const r = menu.getBoundingClientRect(); return [r.height, r.top - document.querySelector('.site-header').getBoundingClientRect().bottom, document.documentElement.scrollWidth]; });
  if (h < 300) errs.push(`menu mobile trop petit : ${h}px`); if (sw > 390) errs.push(`débordement horizontal mobile : ${sw}px`);
  if (!await m.locator('.rappel').isVisible() || Math.abs(ecart) > 1) errs.push(`menu mobile : à ${ecart}px de la barre quand un devis est rappelé`);
  // un seul favori : son affiche prend toute la largeur ; catalogue imprimé : la couverture garde sa couleur, son titre est blanc
  await m.goto(B + 'ma-selection/'); const favoris = await m.$$eval('[data-selection] > :not([hidden])', (l) => l.map((x) => x.offsetWidth)); if (favoris.length !== 1 || favoris[0] < 300) errs.push(`ma sélection : ${favoris}`);
  await m.goto(B + 'spectacles/catalogue/'); await m.emulateMedia({ media: 'print' });
  const papier = await m.$eval('.sheet-cover', (x) => { const c = getComputedStyle(x); return c.backgroundColor + ' ' + c.printColorAdjust; }); if (!/^rgb\(.*exact$/.test(papier)) errs.push('catalogue imprimé : couverture sans couleur, ' + papier);
  const pages = (await m.pdf({ preferCSSPageSize: true, printBackground: true })).toString('latin1').match(/\/Type *\/Page\b/g).length, prevues = 1 + await m.locator('.sheet-cat').count(); if (pages !== prevues) errs.push(`catalogue imprimé : ${pages} pages au lieu de ${prevues}, quatre spectacles ne tiennent plus sur une page`);
  await m.close(); step('menu, sélection et catalogue imprimé'); }
console.log(errs.length ? 'ERREURS:\n' + errs.join('\n') : 'aucune erreur JS');
await browser.close(); process.exit(0);
