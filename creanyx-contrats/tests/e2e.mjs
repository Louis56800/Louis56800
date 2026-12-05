// Test de bout en bout en mode local : création d'un contrat, PDF, lien de signature,
// demande de modification, nouvelle version, signature, PDF signé.
// Usage : (cd app && python3 -m http.server 8765) puis  node tests/e2e.mjs [dossier_sortie]
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const OUT = process.argv[2] || '/tmp';
const BASE = 'http://localhost:8765/';
const fs = require('fs');

const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices['iPhone 13'], acceptDownloads: true });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
const step = (s) => console.log('•', s);

await page.goto(BASE);
await page.getByRole('button', { name: '+ Nouveau contrat' }).click();
await page.waitForSelector('#form');
step('contrat créé');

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
await page.waitForTimeout(1200);
const pay = await page.textContent('#computedPay');
step(`échéance : ${pay}`);
if (!pay.includes('13 février 2027')) throw new Error('échéance inattendue');

await page.click('#openPreview');
await page.waitForTimeout(400);
await page.screenshot({ path: `${OUT}/1-apercu-mobile.png` });
await page.click('#closePreview');

const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#pdf')]);
await dl.saveAs(`${OUT}/contrat.pdf`);
step(`PDF : ${dl.suggestedFilename()}`);

await page.click('#send');
await page.getByRole('button', { name: 'Créer le lien' }).click();
const link = await page.inputValue('#lnk');
step(`lien : ${link}`);
await page.screenshot({ path: `${OUT}/2-lien.png` });
await page.locator('.modal [data-close]').last().click();

// --- côté client : demande de modification
const client = await ctx.newPage();
client.on('pageerror', (e) => errors.push(`client pageerror: ${e.message}`));
await client.goto(link);
await client.waitForSelector('#signCard');
await client.click('#askChange');
await client.fill('#cM', "L'horaire est 16h et non 15h.");
await client.click('#cS');
await client.waitForSelector('text=Votre demande a été transmise');
step('demande de modification envoyée');

// --- admin : modification + nouvelle version
await page.reload();
await page.waitForSelector('.change');
await page.screenshot({ path: `${OUT}/3-demande-modif.png`, fullPage: false });
await page.locator('summary:has-text("Date, lieu")').click();
await page.fill('[data-path="repr.horaires"]', '16h00');
await page.waitForTimeout(1000);
await page.click('[data-handled]');
await page.click('#send');
await page.getByRole('button', { name: 'Créer le lien' }).click();
const link2 = await page.inputValue('#lnk');
if (link2 === link) throw new Error('le lien aurait dû changer');
step('version 2 envoyée');

// ancien lien désactivé
await client.goto(link); await client.reload();
await client.waitForSelector('text=Lien remplacé');
step('ancien lien bien désactivé');

// --- signature
await client.goto(link2); await client.reload();
await client.waitForSelector('#signCard');
await client.locator('#pad').scrollIntoViewIfNeeded();
const box = await client.locator('#pad').boundingBox();
await client.mouse.move(box.x + 30, box.y + 120);
await client.mouse.down();
for (let i = 0; i < 30; i++) await client.mouse.move(box.x + 30 + i * 8, box.y + 120 - Math.sin(i / 4) * 40);
await client.mouse.up();
await client.check('#consent');
await client.screenshot({ path: `${OUT}/4-signature.png` });
await client.click('#sign');
await client.waitForSelector('text=Contrat signé par');
const [dl2] = await Promise.all([client.waitForEvent('download'), client.click('#dl')]);
await dl2.saveAs(`${OUT}/contrat-signe.pdf`);
step(`PDF signé : ${dl2.suggestedFilename()}`);

await page.reload();
await page.waitForSelector('text=Signé par');
await page.screenshot({ path: `${OUT}/5-admin-signe.png` });
await page.goto(BASE + '#/');
await page.waitForSelector('.item');
await page.screenshot({ path: `${OUT}/6-liste.png` });

// desktop
const desk = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const dp = await desk.newPage();
dp.on('pageerror', (e) => errors.push(`desk pageerror: ${e.message}`));
await dp.goto(BASE);
await dp.getByRole('button', { name: '+ Nouveau contrat' }).click();
await dp.waitForSelector('#preview .paper');
await dp.screenshot({ path: `${OUT}/7-desktop.png` });

await browser.close();
if (errors.length) { console.log('ERREURS:\n' + errors.join('\n')); process.exit(1); }
console.log('OK');
