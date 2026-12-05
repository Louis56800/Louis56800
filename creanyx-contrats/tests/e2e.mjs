// Test de bout en bout avec le vrai serveur PHP et un authentificateur virtuel (simule Face ID / Windows Hello).
// Préparation :
//   ADMIN_SLUG=gestion-test SETUP_CODE=TEST-CODE-1234 OUT=/tmp/crx/dist ./build.sh
//   rm -rf /tmp/crx/creanyx-contrats-data && php -S localhost:8765 -t /tmp/crx/dist &
//   node tests/e2e.mjs /tmp/crx/out
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const OUT = process.argv[2] || '/tmp';
const ROOT = 'http://localhost:8765/contrat/';
const ADMIN = `${ROOT}gestion-test/`;
const PASSWORD = 'MotDePasse-Tres-Solide-2026';

const browser = await chromium.launch();
const errors = [];
const watch = (p, tag) => {
  p.on('pageerror', (e) => errors.push(`${tag} pageerror: ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error' && !/401|403|409|429/.test(m.text())) errors.push(`${tag} console: ${m.text()}`); });
};
const step = (s) => console.log('•', s);

async function fillContract(p, { nom, date, type = 'entreprise', horaires = '20h00' }) {
  await p.waitForSelector('#form');
  await p.locator(`input[value="${type}"]`).check({ force: true });
  await p.fill('[data-path="org.nom"]', nom);
  await p.fill('[data-path="org.adresse"]', '1 rue du Test');
  await p.fill('[data-path="org.cp"]', '56000');
  await p.fill('[data-path="org.ville"]', 'Vannes');
  await p.fill('[data-path="org.representant"]', 'Alex MARTIN');
  await p.locator('summary:has-text("Spectacle / prestation")').click();
  await p.selectOption('#fromCatalogue', 'bal-eclipse');
  await p.locator('summary:has-text("Date, lieu")').click();
  await p.fill('[data-path="repr.lieuNom"]', 'Château');
  await p.fill('[data-di="0"]', date);
  await p.locator('[data-di="0"]').dispatchEvent('change');
  await p.fill('[data-path="repr.horaires"]', horaires);
  await p.waitForTimeout(1200);
}
async function sendAndSign(p, signer) {
  await p.click('#send');
  await p.getByRole('button', { name: 'Créer le lien' }).click();
  const lnk = await p.inputValue('#lnk');
  await p.locator('.modal [data-close]').last().click();
  await signer.goto('about:blank'); await signer.goto(lnk);
  await signer.waitForSelector('#signCard');
  await signer.locator('#pad').scrollIntoViewIfNeeded();
  const b = await signer.locator('#pad').boundingBox();
  await signer.mouse.move(b.x + 30, b.y + 100); await signer.mouse.down();
  for (let i = 0; i < 20; i++) await signer.mouse.move(b.x + 30 + i * 10, b.y + 100 - Math.sin(i / 3) * 30);
  await signer.mouse.up();
  await signer.check('#consent');
  await signer.click('#sign');
  await signer.waitForSelector('text=Contrat signé par');
  return lnk;
}

async function virtualAuthenticator(page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
}

// ------------------------------------------------------------------ installation & connexion (iPhone)
const ctx = await browser.newContext({ ...devices['iPhone 13'], acceptDownloads: true });
const page = await ctx.newPage(); watch(page, 'admin');
await virtualAuthenticator(page);

await page.goto(ADMIN);
await page.waitForSelector('text=Installation');
await page.fill('#code', 'MAUVAIS-CODE');
await page.fill('#pw', PASSWORD); await page.fill('#pw2', PASSWORD);
await page.click('button:has-text("Continuer")');
await page.waitForSelector("text=Code d'installation incorrect");
step('mauvais code d\'installation refusé');
await page.fill('#code', 'TEST-CODE-1234');
await page.click('button:has-text("Continuer")');
await page.waitForSelector('text=Vos codes de secours');
const codes = (await page.textContent('pre')).trim().split('\n');
step(`installation OK, ${codes.length} codes de secours`);
await page.screenshot({ path: `${OUT}/0-codes-secours.png` });
await page.click('#next');
await page.waitForSelector('#go');
await page.screenshot({ path: `${OUT}/0-activer-faceid.png` });
await page.click('#go');
await page.waitForSelector("text=Vue d'ensemble");
step('Face ID (virtuel) enregistré, accès à l\'application');

// déconnexion puis reconnexion : mot de passe + Face ID
await page.goto(`${ADMIN}#/parametres`);
await page.waitForSelector('text=Sécurité de l\'accès');
await page.click('#logout');
await page.waitForSelector('#pw');
await page.fill('#pw', 'mauvais mot de passe');
await page.click('button:has-text("Continuer")');
await page.waitForSelector('text=Mot de passe incorrect');
step('mauvais mot de passe refusé');
await page.fill('#pw', PASSWORD);
await page.click('button:has-text("Continuer")');
await page.waitForSelector('#pk');
await page.screenshot({ path: `${OUT}/0-connexion-faceid.png` });
await page.click('#pk');
await page.waitForSelector("text=Sécurité de l'accès"); // retour sur la page quittée
await page.goto(`${ADMIN}#/`);
await page.waitForSelector("text=Vue d'ensemble");
step('reconnexion mot de passe + Face ID OK, vue d\'ensemble affichée');

// accès direct à l'API sans session : refusé
const anon = await browser.newContext();
const ap = await anon.newPage();
const r = await ap.request.post(`${ROOT}api.php?a=contracts_list`, { headers: { 'X-CRX': '1', 'Content-Type': 'application/json' }, data: {} });
if (r.status() !== 401) throw new Error(`API accessible sans session (${r.status()})`);
step('API protégée sans session (401)');

// ------------------------------------------------------------------ contrat
await page.goto(`${ADMIN}#/contrats`);
await page.getByRole('button', { name: '+ Nouveau contrat' }).click();
await page.waitForSelector('#form');
await page.locator('input[value="public"]').check({ force: true });
await page.fill('[data-path="org.nom"]', 'Mairie de Chéronnac');
await page.fill('[data-path="org.adresse"]', '1 Place de la Mairie');
await page.fill('[data-path="org.cp"]', '87600');
await page.fill('[data-path="org.ville"]', 'Chéronnac');
await page.fill('[data-path="org.representant"]', 'Jean DUPONT');
await page.fill('[data-path="org.qualite"]', 'Maire');
await page.fill('[data-path="org.email"]', 'mairie@example.org');
await page.locator('summary:has-text("Spectacle / prestation")').click();
await page.selectOption('#fromCatalogue', 'contes-noel');
await page.locator('summary:has-text("Date, lieu")').click();
await page.fill('[data-path="repr.lieuNom"]', 'Salle des fêtes');
await page.fill('[data-path="repr.lieuAdresse"]', '87600 Chéronnac');
await page.fill('[data-di="0"]', '2027-01-14');
await page.locator('[data-di="0"]').dispatchEvent('change');
await page.fill('[data-path="repr.horaires"]', '15h00');
await page.waitForTimeout(1500);
if (!(await page.textContent('#computedPay')).includes('13 février 2027')) throw new Error('échéance inattendue');
step('contrat saisi, échéance calculée');

const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#pdf')]);
await dl.saveAs(`${OUT}/contrat.pdf`);
step(`PDF : ${dl.suggestedFilename()}`);

await page.click('#send');
await page.getByRole('button', { name: 'Créer le lien' }).click();
const link = await page.inputValue('#lnk');
if (!link.startsWith(ROOT + '#')) throw new Error(`lien inattendu : ${link}`);
step(`lien : ${link}`);
await page.locator('.modal [data-close]').last().click();

// ------------------------------------------------------------------ client (autre navigateur, sans session)
const cctx = await browser.newContext({ ...devices['iPhone 13'], acceptDownloads: true });
const client = await cctx.newPage(); watch(client, 'client');
await client.goto(link);
await client.waitForSelector('#signCard');
await client.click('#askChange');
await client.fill('#cM', "L'horaire est 16h et non 15h.");
await client.click('#cS');
await client.waitForSelector('text=Votre demande a été transmise');
step('demande de modification envoyée par le client');

await page.reload();
await page.waitForSelector('.change');
await page.screenshot({ path: `${OUT}/3-demande-modif.png` });
await page.locator('summary:has-text("Date, lieu")').click();
await page.fill('[data-path="repr.horaires"]', '16h00');
await page.waitForTimeout(1500);
await page.click('[data-handled]');
await page.click('#send');
await page.getByRole('button', { name: 'Créer le lien' }).click();
const link2 = await page.inputValue('#lnk');
if (link2 === link) throw new Error('le lien aurait dû changer');
step('version 2 envoyée');

await client.goto('about:blank'); await client.goto(link);
await client.waitForSelector('text=Lien remplacé');
step('ancien lien désactivé');

await client.goto('about:blank'); await client.goto(link2);
await client.waitForSelector('#signCard');
await client.locator('#pad').scrollIntoViewIfNeeded();
const box = await client.locator('#pad').boundingBox();
await client.mouse.move(box.x + 30, box.y + 120); await client.mouse.down();
for (let i = 0; i < 30; i++) await client.mouse.move(box.x + 30 + i * 8, box.y + 120 - Math.sin(i / 4) * 40);
await client.mouse.up();
await client.check('#consent');
await client.click('#sign');
await client.waitForSelector('text=Contrat signé par');
const [dl2] = await Promise.all([client.waitForEvent('download'), client.click('#dl')]);
await dl2.saveAs(`${OUT}/contrat-signe.pdf`);
step(`client : signé, PDF ${dl2.suggestedFilename()}`);

await page.reload();
await page.waitForSelector('text=Signé par');
step('statut Signé côté gestion');

// contrat signé : suppression refusée par le serveur
const cid = page.url().split('/c/')[1];
const del = await page.evaluate(async (id) => (await fetch('../api.php?a=contract_delete', { method: 'POST', headers: { 'X-CRX': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) })).json(), cid);
if (del.ok) throw new Error('un contrat signé a pu être supprimé');
step(`suppression d'un contrat signé refusée : « ${del.data} »`);


// ------------------------------------------------------------------ contrat de test
await page.goto(`${ADMIN}#/contrats`);
await page.getByRole('button', { name: '🧪 Contrat test' }).click();
await fillContract(page, { nom: 'Client Essai', date: '2027-03-01' });
if (!(await page.locator('#preview .paper.is-test').count()) && !(await page.locator('.paper.is-test').count())) throw new Error('filigrane test absent');
const testRef = (await page.textContent('.editor-head h1')).trim();
if (!testRef.startsWith('TEST-')) throw new Error(`référence test inattendue ${testRef}`);
const signer2 = await cctx.newPage(); watch(signer2, 'client2');
await sendAndSign(page, signer2);
if (!(await signer2.locator('.c-test-banner').count())) throw new Error('bandeau test absent côté client');
const [dlT] = await Promise.all([signer2.waitForEvent('download'), signer2.click('#dl')]);
await dlT.saveAs(`${OUT}/test-signe.pdf`);
await page.reload(); await page.waitForSelector('text=Signé par');
await page.click('#del'); await page.click('.modal #ok');
await page.waitForSelector('#list');
step(`contrat test ${testRef} : filigrane, signé puis supprimé`);

// ------------------------------------------------------------------ archivage
await page.getByRole('button', { name: '+ Nouveau contrat' }).click();
await fillContract(page, { nom: 'Association Ancienne', date: '2025-06-21', type: 'association' });
await sendAndSign(page, signer2);
const oldRef = (await page.textContent('.editor-head h1')).trim();
await page.goto(`${ADMIN}#/archives`);
await page.waitForSelector('#runArchive');
await page.click('#runArchive');
await page.waitForSelector('text=contrats-2025.zip');
await page.click('text=contrats-2025.zip');
await page.waitForSelector(`text=${oldRef}`);
await page.screenshot({ path: `${OUT}/6-archives.png` });
const [dlA] = await Promise.all([page.waitForEvent('download'), page.click('[data-pdf]')]);
await dlA.saveAs(`${OUT}/archive-signe.pdf`);
const [dlZ] = await Promise.all([page.waitForEvent('download'), page.click('#dlZip')]);
await dlZ.saveAs(`${OUT}/contrats-2025.zip`);
await page.goto(`${ADMIN}#/contrats`); await page.waitForSelector('#list');
if (await page.locator(`text=${oldRef}`).count()) throw new Error('contrat archivé encore dans la liste');
step(`archivage : ${oldRef} → contrats-2025.zip, PDF signé et ZIP téléchargés`);

// ------------------------------------------------------------------ vue d'ensemble (bureau)
const dctx = await browser.newContext({ viewport: { width: 1440, height: 1100 } });
const dp = await dctx.newPage(); watch(dp, 'desktop');
await virtualAuthenticator(dp);
// ------------------------------------------------------------------ code de secours
await page.goto(`${ADMIN}#/parametres`);
await page.waitForSelector('#logout');
await page.click('#logout');
await page.waitForSelector('#pw');
await page.fill('#pw', PASSWORD);
await page.click('button:has-text("Continuer")');
await page.click('#useCode');
await page.fill('#rc', codes[0]);
await page.click('button:has-text("Se connecter")');
await page.waitForSelector('text=Sécurité de l\'accès');
step('connexion par code de secours OK');
await page.goto(`${ADMIN}#/`);
await page.waitForSelector('.kpis');
await page.screenshot({ path: `${OUT}/7-accueil-mobile.png`, fullPage: true });
// bureau : connexion avec le même mot de passe + code de secours n°2 (autre appareil)
await dp.goto(ADMIN); await dp.fill('#pw', PASSWORD); await dp.click('button:has-text("Continuer")');
await dp.click('#useCode'); await dp.fill('#rc', codes[1]); await dp.click('button:has-text("Se connecter")');
await dp.waitForSelector("text=Sécurité de l'accès");
await dp.goto(`${ADMIN}#/`); await dp.waitForSelector('.kpis');
await dp.click('#yNext'); await dp.locator('#chart rect[data-i="0"]').hover();
await dp.screenshot({ path: `${OUT}/8-accueil-bureau.png`, fullPage: true });
step('vue d\'ensemble (mobile + bureau) capturée');

await browser.close();
if (errors.length) { console.log('ERREURS:\n' + errors.join('\n')); process.exit(1); }
console.log('OK');
