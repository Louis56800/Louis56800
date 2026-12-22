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
await page.waitForSelector("text=Vue d'ensemble"); step('installation gestion');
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
// cadrage par image : enregistré pour une image de la fiche, ignoré pour une image étrangère, appliqué en object-position
if (offer.images_site?.length) {
  const src0 = offer.images_site[0];
  await page.locator(`[data-cad="${src0}"] [data-cadp]`).first().selectOption('85').catch(() => errs.push('cadrage : réglage absent de la fiche'));
  const cs = await api('site_offer_save', { id: offer.id, fields: { cadrage: { [src0]: [50, 10], '/media/0000000000000000.jpg': [0, 0] } } });
  if (cs.error || JSON.stringify(cs.extra.cadrage) !== JSON.stringify({ [src0]: [50, 10] })) errs.push('cadrage mal enregistré : ' + JSON.stringify(cs.extra?.cadrage || cs.error));
  const fiche = await (await fetch(B + 'spectacles/' + cs.slug + '/')).text();
  if (!/class="offer-visual"><img [^>]*style="object-position:50% 10%"/.test(fiche)) errs.push('cadrage absent de la fiche publique');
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
// devis public
const pub = await ctx.newPage(); watch(pub, 'public');
await pub.goto(B + 'devis/?s=' + encodeURIComponent(sv.slug)); await pub.waitForSelector('[data-pick]');
const d = new Date(); d.setDate(d.getDate() + 60); const ds = d.toISOString().slice(0, 10);
await pub.fill('[name=date]', ds); await pub.selectOption('[name=jours]', '2');
// ville tapée puis Tab, sans attendre ni cliquer la liste : la 1re commune doit être retenue (sinon prix sans déplacement)
await pub.fill('[name=communeTxt]', 'Quimper'); await pub.keyboard.press('Tab');
await pub.waitForFunction(() => document.querySelector('[name=communeTxt]').value.includes('(29)'), null, { timeout: 15000 }).catch(() => errs.push('commune tapée non retenue'));
await pub.waitForSelector('.est-range'); await pub.waitForTimeout(600);
const est = await pub.textContent('[data-est]'); console.log('estimation:', est.replace(/\s+/g, ' ').slice(0, 300));
await pub.screenshot({ path: `${OUT}/devis-estimation.png`, fullPage: true });
await pub.waitForTimeout(4200); // jeton anti-robot (4 s min.)
await pub.fill('[data-devis-form] [name=nom]', 'Camille Test'); await pub.fill('[data-devis-form] [name=org]', 'Mairie de Quimper');
await pub.fill('[data-devis-form] [name=email]', 'camille@example.org'); await pub.fill('[data-devis-form] [name=message]', 'Place centrale, 15h');
await pub.click('[data-devis-form] button[type=submit]');
await pub.waitForSelector('.devis-done', { timeout: 8000 }).catch(async () => errs.push('devis: ' + await pub.textContent('.form-msg')));
step('demande de devis envoyée');
// location de matériel : prix au week-end, frais de livraison et technicien calculés depuis le dépôt
await pub.goto(B + 'location-materiel/'); await pub.waitForSelector('.gear-card');
if (!(await pub.textContent('.gear-price')).includes('Le week-end')) errs.push('matériel : prix du week-end absent');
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
await page.goto(ADMIN + '#/commercial/demandes'); await page.waitForTimeout(1000);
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
for (const u of ['spectacles-seine-et-marne/', 'spectacles-eure-et-loir/', 'spectacles-essonne/', 'spectacles-yvelines/', 'spectacles-loiret/', 'zones-intervention/', 'guides/', 'spectacle-de-rue/', 'animation-medievale/', 'spectacle-marche-de-noel/', 'guide-organiser-fete-de-village/', 'guide-budget-spectacle/', 'guide-demarches-spectacle/', 'guide-preparer-14-juillet/']) { const r = await fetch(B + u); if (r.status !== 200 || (await r.text()).includes('[[')) errs.push(`/${u} : ${r.status}`); }
{ const t = await (await fetch(B)).text(); if (!t.includes('p:domain_verify" content="abc123def4567890abc123def4567890"') || !t.includes('"sameAs":[') || !t.includes('Laisser un avis Google')) errs.push('sameAs ou lien d\'avis absent'); }
// menu mobile : s'ouvre en plein écran (régression : le flou de l'en-tête l'enfermait dans la barre)
{ const m = await browser.newPage({ viewport: { width: 390, height: 844 } }); await m.goto(B); await m.click('.burger');
  const h = await m.evaluate(() => document.querySelector('#menu').getBoundingClientRect().height);
  const sw = await m.evaluate(() => document.documentElement.scrollWidth);
  if (h < 300) errs.push(`menu mobile trop petit : ${h}px`); if (sw > 390) errs.push(`débordement horizontal mobile : ${sw}px`); await m.close(); }
console.log(errs.length ? 'ERREURS:\n' + errs.join('\n') : 'aucune erreur JS');
await browser.close(); process.exit(0);
