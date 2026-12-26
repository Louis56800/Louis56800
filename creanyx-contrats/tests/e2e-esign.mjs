// Test de bout en bout de la rubrique « Signatures » (documents PDF) avec le vrai serveur PHP.
// Préparation (comme tests/e2e.mjs) :
//   ADMIN_SLUG=gestion-test SETUP_CODE=TEST-CODE-1234 OUT=/tmp/crx/dist ./build.sh
//   rm -rf /tmp/crx/creanyx-contrats-data && php -S localhost:8765 -t /tmp/crx/dist &
//   PDFLIB=<chemin de pdf-lib.esm.js> node tests/e2e-esign.mjs /tmp/crx/out
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const net = require('net');
const { execFileSync } = require('child_process');
const OUT = process.argv[2] || '/tmp';
const ROOT = process.env.BASE || 'http://localhost:8765/contrat/';
const ADMIN = `${ROOT}gestion-test/`;
const PASSWORD = 'MotDePasse-Tres-Solide-2026';
const DATA = process.env.DATA || `${OUT}/../creanyx-contrats-data`;
fs.mkdirSync(OUT, { recursive: true });
const sql = (q) => execFileSync('php', ['-r', 'try{$p=new PDO("sqlite:".$argv[1]);$p->setAttribute(PDO::ATTR_ERRMODE,PDO::ERRMODE_EXCEPTION);$s=$p->query($argv[2]);echo json_encode($s?$s->fetchAll(PDO::FETCH_ASSOC):[]);}catch(Throwable $e){echo json_encode(["error"=>$e->getMessage()]);}', `${DATA}/contrats.sqlite`, q]).toString();
const pdfText = (f) => execFileSync('pdftotext', ['-layout', f, '-']).toString();
const pdfPages = (f) => Number((execFileSync('pdfinfo', [f]).toString().match(/Pages:\s+(\d+)/) || [])[1]);
const errors = [];
const step = (s) => console.log('•', s);
process.on('exit', () => { if (errors.length) console.log('ERREURS NAVIGATEUR:\n' + errors.join('\n')); });

// ------------------------------------------------------------------ PDF d'essai (pdf-lib)
const { PDFDocument, StandardFonts, degrees } = await import(process.env.PDFLIB);
async function makePdf(title, pages, { rotate = 0, landscape = false } = {}) {
  const d = await PDFDocument.create(); const f = await d.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= pages; i++) {
    const p = d.addPage(landscape ? [842, 595] : [595, 842]);
    if (rotate) p.setRotation(degrees(rotate));
    p.drawText(`${title} - page ${i}`, { x: 60, y: p.getHeight() - 80, size: 20, font: f });
    p.drawText('Le salarie reconnait avoir pris connaissance des conditions.', { x: 60, y: p.getHeight() - 120, size: 11, font: f });
  }
  const file = `${OUT}/${title.replace(/\W+/g, '_')}.pdf`;
  fs.writeFileSync(file, await d.save());
  return file;
}
const pdfA = await makePdf('Contrat de travail Moving Motion', 3);
const pdfB = await makePdf('Feuille de presence', 1, { rotate: 90 });
fs.writeFileSync(`${OUT}/faux.pdf`, 'pas un pdf');

// ------------------------------------------------------------------ faux serveur SMTP
const mails = [];
const smtp = net.createServer((sock) => {
  let buf = '', inData = false, cur = { rcpt: [] };
  const say = (l) => sock.write(`${l}\r\n`);
  say('220 test ESMTP');
  sock.on('data', (chunk) => {
    buf += chunk.toString('latin1');
    let i;
    while ((i = buf.indexOf('\r\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 2);
      if (inData) {
        if (line === '.') {
          inData = false;
          const raw = cur.data.join('\n');
          const parts = [...raw.matchAll(/Content-Transfer-Encoding: base64\n\n([A-Za-z0-9+/=\n]+)/g)].map((m) => Buffer.from(m[1].replace(/\n/g, ''), 'base64').toString('utf8'));
          const subj = ((raw.match(/^Subject: (.*)$/m) || [])[1] || '').replace(/=\?UTF-8\?B\?([^?]+)\?=/g, (_, b) => Buffer.from(b, 'base64').toString('utf8'));
          mails.push({ ...cur, raw, text: parts[0] || '', subject: subj });
          cur = { rcpt: [] }; say('250 OK');
        } else cur.data.push(line.startsWith('..') ? line.slice(1) : line);
        continue;
      }
      const u = line.toUpperCase();
      if (u.startsWith('EHLO')) sock.write('250-test\r\n250-AUTH LOGIN PLAIN\r\n250 OK\r\n');
      else if (u === 'AUTH LOGIN') { cur.auth = 0; say('334 VXNlcm5hbWU6'); }
      else if (cur.auth === 0) { cur.auth = 1; say('334 UGFzc3dvcmQ6'); }
      else if (cur.auth === 1) { cur.auth = 2; say('235 OK'); }
      else if (u.startsWith('MAIL FROM')) say('250 OK');
      else if (u.startsWith('RCPT TO')) { cur.rcpt.push(line.slice(8).replace(/[<>]/g, '')); say('250 OK'); }
      else if (u === 'DATA') { inData = true; cur.data = []; say('354 go'); }
      else if (u === 'QUIT') { say('221 bye'); sock.end(); }
      else say('250 OK');
    }
  });
});
await new Promise((r) => smtp.listen(2525, '127.0.0.1', r));
const waitMail = async (pred, what) => {
  for (let i = 0; i < 80; i++) { const m = mails.find(pred); if (m) return m; await new Promise((r) => setTimeout(r, 100)); }
  throw new Error(`e-mail non reçu : ${what}`);
};

const browser = await chromium.launch();

const watch = (p, tag) => {
  p.on('pageerror', (e) => errors.push(`${tag} pageerror: ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error' && !/status of (400|404|409|429)/.test(m.text())) errors.push(`${tag} console: ${m.text()}`); });
};
async function draw(p, sel = '.modal .pad-wrap canvas') {
  const b = await p.locator(sel).boundingBox();
  await p.mouse.move(b.x + 20, b.y + b.height / 2); await p.mouse.down();
  for (let i = 0; i < 18; i++) await p.mouse.move(b.x + 20 + i * 12, b.y + b.height / 2 - Math.sin(i / 2.5) * 25);
  await p.mouse.up();
}

// ------------------------------------------------------------------ installation, connexion, e-mail
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
const page = await ctx.newPage(); watch(page, 'admin');
const cdp = await ctx.newCDPSession(page);
await cdp.send('WebAuthn.enable');
await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
await page.goto(ADMIN);
await page.waitForSelector('text=Installation');
await page.fill('#code', 'TEST-CODE-1234');
await page.fill('#pw', PASSWORD); await page.fill('#pw2', PASSWORD);
await page.click('button:has-text("Continuer")');
await page.waitForSelector('text=Vos codes de secours');
await page.click('#next'); await page.click('#go');
await page.waitForSelector('h1:has-text("aujourd\'hui")');
await page.goto(`${ADMIN}#/parametres`);
await page.waitForSelector('#smtpF');
await page.fill('[data-k="emailNotification"]', 'louis@example.org');
await page.waitForTimeout(900);
await page.fill('[data-s="user"]', 'contact@creanyx.test');
await page.fill('[data-s="pass"]', 'mdp-boite-mail');
await page.fill('[data-s="host"]', '127.0.0.1');
await page.fill('[data-s="port"]', '2525');
await page.selectOption('[data-s="secure"]', 'none');
await page.click('#smtpSave'); await page.waitForSelector('text=actif');
step('installation, connexion et e-mail configurés');

// ------------------------------------------------------------------ brouillon : 2 PDF, 1 salarié + CREANYX
await page.goto(`${ADMIN}#/signatures`);
await page.waitForSelector('text=Aucun envoi');
await page.click('#new');
await page.waitForSelector('#title');
await page.fill('#title', 'Embauche Moving Motion – décembre');
await page.setInputFiles('#add', [`${OUT}/faux.pdf`]);
await page.waitForSelector('.toast');
await page.setInputFiles('#add', [pdfA, pdfB]);
await page.waitForFunction(() => document.querySelectorAll('.es-filerow').length === 2, null, { timeout: 20000 });
await page.waitForSelector('.es-doc:not([hidden]) .es-page canvas');
step('2 PDF ajoutés (un faux PDF refusé)');
await page.click('#addSigner');
await page.fill('.es-signer:last-child [data-f="name"]', 'Camille Durand');
await page.fill('.es-signer:last-child [data-f="email"]', 'camille@example.org');
await page.fill('.es-signer:last-child [data-f="quality"]', 'Artiste');
await page.waitForTimeout(800);
const visiblePage = (n) => page.locator('.es-doc:not([hidden]) .es-page').nth(n);
const place = async (tool, n, x, y) => { await page.click(`[data-tool="${tool}"]`); await visiblePage(n).click({ position: { x, y } }); };
// zones de Camille sur le contrat (3 pages) : signature, date, nom, texte, case en page 3 ; paraphe auto
await visiblePage(2).scrollIntoViewIfNeeded();
await place('signature', 2, 150, 600);
await place('date', 2, 150, 680);
await place('nom', 2, 150, 720);
await place('texte', 2, 450, 300);
await page.click('[data-tool="texte"]'); // outil coupé
await place('case', 2, 100, 300);
await page.click('#autoParaphe');
await page.waitForSelector('.toast:has-text("paraphe")');
// CREANYX signe le contrat page 3
await page.click('[data-who="moi"]');
await place('signature', 2, 500, 600);
await page.click('[data-tool="signature"]');
// feuille de présence (page tournée à 90°) : signature de Camille
await page.click('.es-tab:nth-child(2)');
await page.waitForSelector('.es-doc:not([hidden]) .es-page canvas');
await page.click(`[data-who]:not([data-who="moi"])`);
await place('signature', 0, 300, 300);
await page.click('[data-tool="signature"]');
await page.waitForTimeout(1000);
const fields = JSON.parse(sql("SELECT f.title, f.fields FROM esign_files f ORDER BY idx"));
const nA = JSON.parse(fields[0].fields).length, nB = JSON.parse(fields[1].fields).length;
if (nA !== 8 || nB !== 2) throw new Error(`zones enregistrées : ${nA} / ${nB}`); // A : 5 + 2 paraphes (pages 1-2) + 1 CREANYX ; B : signature + paraphe auto
await page.click('.es-tab:nth-child(1)');
await page.screenshot({ path: `${OUT}/s1-editeur.png`, fullPage: true });
step(`zones placées et enregistrées (contrat : ${nA}, feuille : ${nB}), paraphes automatiques`);

// glisser-déposer : déplacement d'une zone
const fieldsA = () => JSON.parse(JSON.parse(sql("SELECT fields FROM esign_files ORDER BY idx LIMIT 1"))[0].fields);
const fid = await page.locator('.es-doc:not([hidden]) .es-field').first().getAttribute('data-id');
const before = fieldsA().find((z) => z.id === fid);
await page.locator(`.es-field[data-id="${fid}"]`).scrollIntoViewIfNeeded();
const fb = await page.locator(`.es-field[data-id="${fid}"]`).boundingBox();
await page.mouse.move(fb.x + 10, fb.y + 5); await page.mouse.down(); await page.mouse.move(fb.x + 60, fb.y + 45, { steps: 5 }); await page.mouse.up();
await page.waitForTimeout(1000);
const after = fieldsA().find((z) => z.id === fid);
if (!(after.x > before.x && after.y > before.y)) throw new Error('déplacement de zone non enregistré');
step('déplacement d\'une zone à la souris enregistré');

// envoi
await page.click('#send');
await page.getByRole('button', { name: 'Envoyer', exact: true }).click();
await page.waitForSelector('text=À vous de signer');
const invite = await waitMail((m) => m.rcpt.includes('camille@example.org') && m.subject.includes('Documents à signer'), 'invitation');
const link = (invite.text.match(/http\S+signer\/#[A-Za-z0-9_-]+/) || [])[0];
if (!link || !invite.text.includes('Contrat de travail') || !invite.text.includes('Feuille de presence')) throw new Error('invitation incomplète');
if (invite.rcpt.length !== 2 || /^Bcc:/mi.test(invite.raw) || /^To:.*creanyx/mi.test(invite.raw)) throw new Error(`copie cachée à CREANYX absente ou visible : ${invite.rcpt.join(', ')}`);
let r = JSON.parse(sql("UPDATE esign_files SET title='piraté'"));
if (!r.error || !r.error.includes('ne peut pas être modifié')) throw new Error('document envoyé modifiable en base');
step(`envoi : invitation reçue avec les 2 documents, copie cachée à ${invite.rcpt.find((x) => x !== 'camille@example.org')}, documents figés en base`);

// ------------------------------------------------------------------ le salarié signe (iPhone)
const sctx = await browser.newContext({ ...devices['iPhone 13'], acceptDownloads: true });
const sp = await sctx.newPage(); watch(sp, 'salarié');
// le PDF n'est pas accessible sans lien ni session
r = await sp.request.get(`${ROOT}esign-file.php?f=${JSON.parse(sql('SELECT id FROM esign_files LIMIT 1'))[0].id}`);
if (r.status() !== 404) throw new Error('PDF accessible sans autorisation');
await sp.goto(link);
await sp.waitForSelector('.es-bar');
await sp.waitForFunction(() => document.querySelectorAll('.es-field.mine').length === 9);
if (await sp.isEnabled('#esSign')) throw new Error('signature possible sans remplir les zones');
await sp.screenshot({ path: `${OUT}/s2-signataire-iphone.png` });
await sp.waitForSelector('.es-field.mine.todo');
await sp.click('#esNext');
// signature toute faite : nom proposé, choix du style ; le paraphe reprend ce mode avec les initiales
await sp.locator('.es-field.mine.signature').first().click();
await sp.click('.modal [data-mode=type]');
if (await sp.inputValue('.modal .es-typed-in') !== 'Camille Durand') throw new Error('nom non proposé pour la signature toute faite');
if (await sp.locator('.modal .es-font').count() !== 3) throw new Error('styles de signature absents');
await sp.click('.modal .es-font[data-font=ds]');
await sp.waitForFunction(() => document.fonts.check('36px "CRX Dancing Script"'));
await sp.screenshot({ path: `${OUT}/s2b-signature-toute-faite.png` });
await sp.click('.modal [data-a=ok]');
await sp.locator('.es-field.mine.paraphe').first().click();
if (await sp.inputValue('.modal .es-typed-in') !== 'C.D.' || await sp.locator('.modal [data-pane=type]').isHidden()) throw new Error('initiales non proposées pour le paraphe');
await sp.click('.modal [data-a=ok]');
const sigW = await sp.locator('.es-field.mine.signature img').first().evaluate((i) => i.naturalWidth);
if (sigW < 300) throw new Error(`image de signature toute faite trop petite (${sigW}px)`);
await sp.fill('.es-field.mine.texte input', 'Ploërmel');
if (await sp.locator('.es-field.mine.signature img').count() !== 2 || await sp.locator('.es-field.mine.paraphe img').count() !== 3) throw new Error('signature non appliquée à toutes les zones');
if (!(await sp.isEnabled('#esSign'))) throw new Error('bouton Signer inactif alors que tout est rempli');
await sp.locator('.es-field.mine.case').click();
await sp.locator('.es-field.mine.signature').first().scrollIntoViewIfNeeded();
await sp.screenshot({ path: `${OUT}/s3-signataire-rempli.png` });
// sans code : refus côté serveur
r = await sp.evaluate(async (tok) => (await fetch('../api.php?a=esig_submit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: tok, proof: 'x' }) })).json(), link.split('#')[1]);
if (r.ok || !/code/.test(r.data)) throw new Error('signature acceptée sans code');
await sp.click('#esSign');
await sp.check('#esOk');
await sp.click('#esGo');
const codeMail = await waitMail((m) => m.rcpt.includes('camille@example.org') && m.subject.includes('code de signature'), 'code');
const code = codeMail.subject.match(/(\d{6})/)[1];
await sp.fill('#otp', code === '000000' ? '111111' : '000000');
await sp.click('#otpGo');
await sp.waitForSelector('#otpErr .alert');
await sp.fill('#otp', code);
await sp.screenshot({ path: `${OUT}/s4-code.png` });
await sp.click('#otpGo');
await sp.waitForSelector('text=Votre signature est enregistrée');
step('salarié : signature et paraphe « tout faits » (nom proposé, style choisi), zones remplies, mauvais code refusé, bon code accepté, signature enregistrée');
await waitMail((m) => m.subject.includes('Signature 1/2'), 'notification 1/2');

// ------------------------------------------------------------------ CREANYX signe depuis la gestion
await page.reload();
await page.waitForSelector('#ownerSign');
await page.click('#ownerSign');
await page.waitForSelector('.es-bar');
await page.locator('.es-field.mine.signature.todo').click(); // « todo » : tous les documents sont affichés, les zones répondent
if (await page.locator('.modal [data-pane=draw]').isHidden()) throw new Error('le dessin devrait être proposé par défaut');
await draw(page); await page.click('.modal [data-a=ok]');
await page.click('#esSign'); await page.check('#esOk'); await page.click('#esGo');
await page.waitForSelector('.badge.signe');
const done = await waitMail((m) => m.rcpt.includes('camille@example.org') && m.subject.includes('vos exemplaires'), 'exemplaires');
await page.screenshot({ path: `${OUT}/s5-suivi-signe.png`, fullPage: true });
r = JSON.parse(sql("DELETE FROM esign_envelopes"));
if (!r.error) throw new Error('envoi signé supprimable');
step('CREANYX signe sans code (session sécurisée) : envoi complet, exemplaires envoyés, suppression refusée');

// ------------------------------------------------------------------ téléchargement des PDF signés
await sp.goto('about:blank'); await sp.goto((done.text.match(/http\S+signer\/#[A-Za-z0-9_-]+/) || [])[0]);
await sp.waitForSelector('[data-dl]');
const files = [];
for (const b of await sp.locator('[data-dl]').all()) {
  const ev = sp.waitForEvent('download'); await b.click(); const d = await ev;
  const f = `${OUT}/${d.suggestedFilename()}`; await d.saveAs(f); files.push(f);
}
const tA = pdfText(files[0]), tB = pdfText(files[1]);
if (pdfPages(files[0]) !== 4 || pdfPages(files[1]) !== 2) throw new Error(`pages des PDF signés : ${pdfPages(files[0])}, ${pdfPages(files[1])}`);
for (const must of ['CERTIFICAT DE SIGNATURE', 'Camille Durand', 'Louis CALMEAU', 'Ploërmel', 'code à usage unique', 'Empreinte SHA-256', 'Feuille de presence']) if (!tA.includes(must)) throw new Error(`PDF signé : « ${must} » absent`);
if (!tB.includes('CERTIFICAT DE SIGNATURE') || !tB.includes('(ce document)')) throw new Error('certificat de la feuille');
execFileSync('pdftoppm', ['-png', '-r', '60', files[0], `${OUT}/s6-contrat-signe`]);
execFileSync('pdftoppm', ['-png', '-r', '60', files[1], `${OUT}/s6-feuille-signee`]);
step('PDF signés téléchargés : zones, paraphes, certificat avec empreintes et preuves');

// le lien du salarié ne permet plus rien d'autre
r = await sp.evaluate(async (tok) => (await fetch('../api.php?a=esig_code', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: tok }) })).json(), link.split('#')[1]);
if (r.ok) throw new Error('code envoyé après signature');

await browser.close(); smtp.close();
if (errors.length) { console.log('ERREURS:\n' + errors.join('\n')); process.exit(1); }
console.log('OK');
