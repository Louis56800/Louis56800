// Test de bout en bout avec le vrai serveur PHP et un authentificateur virtuel (simule Face ID / Windows Hello).
// Préparation :
//   ADMIN_SLUG=gestion-test SETUP_CODE=TEST-CODE-1234 OUT=/tmp/crx/dist ./build.sh
//   rm -rf /tmp/crx/creanyx-contrats-data && php -S localhost:8765 -t /tmp/crx/dist &
//   node tests/e2e.mjs /tmp/crx/out
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const OUT = process.argv[2] || '/tmp';
const ROOT = process.env.BASE || 'http://localhost:8765/contrat/';
const ADMIN = `${ROOT}gestion-test/`;
const PASSWORD = 'MotDePasse-Tres-Solide-2026';

const net = require('net');
const { execFileSync } = require('child_process');
const DATA = process.env.DATA || `${OUT}/../creanyx-contrats-data`;
const sql = (q) => {
  const r = execFileSync('php', ['-r', '$p=new PDO("sqlite:".$argv[1]);$s=$p->query($argv[2]);echo json_encode($s?$s->fetchAll(PDO::FETCH_ASSOC):[]);', `${DATA}/contrats.sqlite`, q]).toString();
  if (process.env.CHOWN) execFileSync('chown', ['-R', process.env.CHOWN, DATA]); // Apache : la base doit rester à www-data
  return r;
};
const pdfText = (f) => execFileSync('pdftotext', ['-layout', f, '-']).toString();

// ------------------------------------------------------------------ faux serveur SMTP (reçoit les e-mails de l'outil)
const mails = [];
const smtp = net.createServer((sock) => {
  let buf = '', inData = false, cur = { rcpt: [], auth: [] };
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
          const subj = (raw.match(/^Subject: (.*)$/m) || [])[1] || '';
          const dec = subj.replace(/=\?UTF-8\?B\?([^?]+)\?=/g, (_, b) => Buffer.from(b, 'base64').toString('utf8'));
          mails.push({ ...cur, raw, text: parts[0] || '', html: parts[1] || '', subject: dec });
          cur = { rcpt: [], auth: cur.auth };
          say('250 OK');
        } else cur.data.push(line.startsWith('..') ? line.slice(1) : line);
        continue;
      }
      const u = line.toUpperCase();
      if (u.startsWith('EHLO')) { sock.write('250-test\r\n250-AUTH LOGIN PLAIN\r\n250 OK\r\n'); } else if (u === 'AUTH LOGIN') { cur.auth = []; say('334 VXNlcm5hbWU6'); } else if (cur.auth && cur.auth.length < 2 && !u.startsWith('MAIL') && !u.startsWith('RCPT') && u !== 'DATA' && u !== 'QUIT') {
        cur.auth.push(Buffer.from(line, 'base64').toString());
        if (cur.auth.length === 1) say('334 UGFzc3dvcmQ6');
        else say(cur.auth[1] === 'mdp-boite-mail' ? '235 OK' : '535 refus');
      } else if (u.startsWith('MAIL FROM')) { cur.from = line.slice(10); say('250 OK'); } else if (u.startsWith('RCPT TO')) { cur.rcpt.push(line.slice(8).replace(/[<>]/g, '')); say('250 OK'); } else if (u === 'DATA') { inData = true; cur.data = []; say('354 go'); } else if (u === 'QUIT') { say('221 bye'); sock.end(); } else say('250 OK');
    }
  });
});
await new Promise((r) => smtp.listen(2525, '127.0.0.1', r));
// Téléchargement PDF : direct sur ordinateur, via la fenêtre « Votre PDF est prêt » sur mobile.
const dlPdf = async (pg, sel) => {
  const ev = pg.waitForEvent('download');
  await pg.click(sel);
  const modal = await pg.waitForSelector('.pdf-ready a[download]', { timeout: 4000 }).catch(() => null);
  if (modal) { await modal.click(); }
  const d = await ev;
  if (modal) { await pg.click('.pdf-ready [data-act=close]'); await pg.waitForSelector('.pdf-ready', { state: 'detached' }); }
  return d;
};

const waitMail = async (pred, what) => {
  for (let i = 0; i < 50; i++) { const m = mails.find(pred); if (m) return m; await new Promise((r) => setTimeout(r, 100)); }
  throw new Error(`e-mail non reçu : ${what}`);
};
const linkIn = (m) => (m.text.match(new RegExp(`${ROOT.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}#[A-Za-z0-9_-]+`)) || [])[0];

const browser = await chromium.launch();
const errors = [];
const watch = (p, tag) => {
  p.on('pageerror', (e) => errors.push(`${tag} pageerror: ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error' && !/401|403|409|429/.test(m.text())) errors.push(`${tag} console: ${m.text()}`); });
  p.on('console', (m) => { if (/Content.Security.Policy|Refused to/i.test(m.text())) errors.push(`${tag} CSP: ${m.text()}`); });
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
async function drawSignature(signer) {
  await signer.waitForSelector('#signCard');
  await signer.locator('#pad').scrollIntoViewIfNeeded();
  const b = await signer.locator('#pad').boundingBox();
  await signer.mouse.move(b.x + 30, b.y + 100); await signer.mouse.down();
  for (let i = 0; i < 20; i++) await signer.mouse.move(b.x + 30 + i * 10, b.y + 100 - Math.sin(i / 3) * 30);
  await signer.mouse.up();
  await signer.check('#consent');
  await signer.click('#sign');
}
async function signAt(signer, lnk) {
  await signer.goto('about:blank'); await signer.goto(lnk);
  await drawSignature(signer);
}
async function createLinks(p) {
  await p.click('#send');
  await p.getByRole('button', { name: 'Créer le lien' }).click();
  await p.waitForSelector('.modal [data-lnk]');
  return p.locator('.modal [data-lnk]').evaluateAll((els) => els.map((e) => e.value));
}
async function sendAndSign(p, signer) {
  const [lnk] = await createLinks(p);
  await p.locator('.modal [data-close]').last().click();
  await signAt(signer, lnk);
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

// ------------------------------------------------------------------ configuration e-mail (boîte @creanyx.fr simulée)
await page.goto(`${ADMIN}#/parametres`);
await page.waitForSelector('#smtpF');
await page.fill('[data-k="emailNotification"]', 'louis@example.org');
await page.waitForTimeout(900);
await page.fill('[data-s="user"]', 'contact@creanyx.test');
await page.fill('[data-s="pass"]', 'mauvais');
await page.fill('[data-s="host"]', '127.0.0.1');
await page.fill('[data-s="port"]', '2525');
await page.selectOption('[data-s="secure"]', 'none');
await page.click('#smtpTest');
await page.waitForSelector('#smtpRes .alert.err');
step(`mauvais mot de passe SMTP signalé : « ${(await page.textContent('#smtpRes')).trim()} »`);
await page.fill('[data-s="pass"]', 'mdp-boite-mail');
await page.click('#smtpTest');
await page.waitForSelector('#smtpRes .alert.ok');
const tm = await waitMail((m) => m.subject.includes('Test d'), 'test');
if (tm.auth[0] !== 'contact@creanyx.test' || !tm.rcpt.includes('louis@example.org')) throw new Error('e-mail de test incorrect');
await page.click('#smtpSave'); await page.waitForSelector('text=actif');
const mailCfg = await page.evaluate(async () => (await fetch('../api.php?a=mail_get', { method: 'POST', headers: { 'X-CRX': '1', 'Content-Type': 'application/json' }, body: '{}' })).json());
if (JSON.stringify(mailCfg).includes('mdp-boite-mail')) throw new Error('mot de passe SMTP renvoyé au navigateur');
const stored = sql("SELECT v FROM meta WHERE k='smtp'");
if (stored.includes('mdp-boite-mail')) throw new Error('mot de passe SMTP stocké en clair');
await page.screenshot({ path: `${OUT}/9-reglages-email.png`, fullPage: true });
step('SMTP configuré : e-mail de test reçu, mot de passe chiffré et jamais renvoyé');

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

const dl = await dlPdf(page, '#pdf');
await dl.saveAs(`${OUT}/contrat.pdf`);
step(`PDF : ${dl.suggestedFilename()}`);

const [shownLink] = await createLinks(page);
await page.screenshot({ path: `${OUT}/2-envoi-email.png` });
await page.click('#mSend');
await page.waitForSelector('text=E-mail envoyé');
const m1 = await waitMail((m) => m.rcpt.includes('mairie@example.org'), 'envoi client');
const link = linkIn(m1);
if (link !== shownLink) throw new Error(`lien de l'e-mail inattendu : ${link} / ${shownLink}`);
if (!m1.text.startsWith('Bonjour Jean DUPONT') || !m1.html.includes('Lire et signer le contrat') || !m1.rcpt.includes('contact@creanyx.test')) throw new Error('contenu de l\'e-mail client incorrect');
step(`lien envoyé par e-mail depuis la boîte CREANYX (copie cachée à soi) : ${link}`);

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
await page.waitForSelector('.modal [data-lnk]');
const link2 = await page.inputValue('.modal [data-lnk]');
await page.locator('.modal [data-close]').last().click();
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
const dl2 = await dlPdf(client, '#dl');
await dl2.saveAs(`${OUT}/contrat-signe.pdf`);
step(`client : signé, PDF ${dl2.suggestedFilename()}`);

await waitMail((m) => m.rcpt.includes('louis@example.org') && m.subject.startsWith('Signé'), 'notification de signature');
const cp = await waitMail((m) => m.rcpt.includes('mairie@example.org') && m.subject.startsWith('Signé – votre exemplaire'), 'exemplaire signé au client');
if (!linkIn(cp)) throw new Error('lien absent de l’e-mail d’exemplaire');
await page.reload();
await page.waitForSelector('[data-dlreq]');
step('statut Signé côté gestion, notification reçue');

// contrat signé : suppression refusée par le serveur
const cid = page.url().split('/c/')[1];
const del = await page.evaluate(async (id) => (await fetch('../api.php?a=contract_delete', { method: 'POST', headers: { 'X-CRX': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) })).json(), cid);
if (del.ok) throw new Error('un contrat signé a pu être supprimé');
step(`suppression d'un contrat signé refusée : « ${del.data} »`);


// ------------------------------------------------------------------ avenant n°1 (prix et horaire modifiés)
await page.click('#amend'); await page.click('.modal #ok');
await page.waitForSelector('.avenant-card');
await page.fill('[data-path="avenantNote"]', "À la demande de L'ORGANISATEUR, le spectacle est prolongé.");
await page.locator('summary:has-text("Prix et paiement")').click();
await page.fill('[data-path="prix.montant"]', '700');
await page.waitForTimeout(1500);
if (!(await page.textContent('#avChanges')).includes('Prix de cession')) throw new Error('modification non détectée');
if (!(await page.textContent('#preview')).includes('Avenant n°1')) throw new Error("aperçu de l'avenant absent");
await page.screenshot({ path: `${OUT}/4-avenant.png`, fullPage: true });
const [avLink] = await createLinks(page);
await page.click('#mSend'); await page.waitForSelector('text=E-mail envoyé');
const mAv = await waitMail((m) => m.subject.startsWith('Avenant n°1'), 'avenant');
if (linkIn(mAv) !== avLink) throw new Error("lien de l'avenant incorrect");
await signAt(client, avLink);
await client.waitForSelector('text=Avenant n°1 signé');
const avText = await client.textContent('#root');
if (!avText.includes('« 700,00 € (sept-cents euros) » au lieu de « 550,00 €')) throw new Error("texte de l'avenant inattendu");
const dlAv = await dlPdf(client, '#dl');
await dlAv.saveAs(`${OUT}/avenant-signe.pdf`);
if (!/^Avenant1_/.test(dlAv.suggestedFilename())) throw new Error(`nom du PDF d'avenant : ${dlAv.suggestedFilename()}`);
if (!pdfText(`${OUT}/avenant-signe.pdf`).includes('AVENANT N°1')) throw new Error('PDF avenant incorrect');
await page.reload(); await page.waitForSelector('text=1 avenant signé');
if ((await page.locator('[data-dlreq]').count()) !== 2) throw new Error('les 2 documents signés devraient être listés');
step(`avenant n°1 rédigé automatiquement, envoyé par e-mail, signé (${dlAv.suggestedFilename()})`);

// ------------------------------------------------------------------ plusieurs signataires (maire + régisseur + partenaire)
await page.goto(`${ADMIN}#/contrats`);
await page.getByRole('button', { name: '+ Nouveau contrat' }).click();
await fillContract(page, { nom: 'Commune de Tripartite', date: '2027-05-08', type: 'public', horaires: '18h30 – 20h' });
await page.fill('[data-path="org.email"]', 'maire@example.org');
await page.click('#addSigner');
await page.fill('[data-path="signataires.0.nom"]', 'Claire RÉGIE');
await page.fill('[data-path="signataires.0.qualite"]', 'Régisseuse');
await page.fill('[data-path="signataires.0.email"]', 'regie@example.org');
await page.click('#addSigner');
await page.selectOption('[data-path="signataires.1.partie"]', 'tiers');
await page.fill('[data-path="signataires.1.organisme"]', 'Comité des fêtes');
await page.fill('[data-path="signataires.1.role"]', 'co-organisateur prenant en charge les repas');
await page.fill('[data-path="signataires.1.nom"]', 'Paul PARTENAIRE');
await page.fill('[data-path="signataires.1.email"]', 'comite@example.org');
await page.waitForTimeout(1500);
if (!(await page.textContent('#preview')).includes('Intervient également au présent contrat : Comité des fêtes')) throw new Error('clause de la partie intervenante absente');
const links3 = await createLinks(page);
if (links3.length !== 3 || new Set(links3).size !== 3) throw new Error('3 liens distincts attendus');
await page.screenshot({ path: `${OUT}/5-trois-signataires.png` });
await page.click('#mSend'); await page.waitForSelector('text=E-mail envoyé (3)');
const ms = await Promise.all(['maire@example.org', 'regie@example.org', 'comite@example.org'].map((e) => waitMail((m) => m.rcpt.includes(e), e)));
if (ms.map(linkIn).join() !== links3.join()) throw new Error('chaque signataire doit recevoir son propre lien');
await signAt(client, links3[0]);
await client.waitForSelector('text=Vous avez signé');
await signAt(client, links3[2]);
await client.waitForSelector('text=Vous avez signé');
const partial = await waitMail((m) => m.subject.startsWith('Signature 2/3'), 'notification partielle');
await page.reload(); await page.waitForSelector('#dlPartial');
step(`signatures partielles : 2/3 (notification « ${partial.subject} »)`);

// relances automatiques : on vieillit l'envoi de 4 jours
sql("UPDATE signers SET emailed_at = '2020-01-01T00:00:00Z' WHERE email = 'regie@example.org'");
const rr = await page.evaluate(async () => (await fetch('../api.php?a=reminders_run', { method: 'POST', headers: { 'X-CRX': '1', 'Content-Type': 'application/json' }, body: '{}' })).json());
if (rr.data.sent !== 1) throw new Error(`1 relance attendue : ${JSON.stringify(rr)}`);
const rem = await waitMail((m) => m.subject.startsWith('Rappel') && m.rcpt.includes('regie@example.org'), 'relance');
if (linkIn(rem) !== links3[1] || !rem.text.includes('Je me permets de vous relancer')) throw new Error('relance incorrecte');
const rr2 = await page.evaluate(async () => (await fetch('../api.php?a=reminders_run', { method: 'POST', headers: { 'X-CRX': '1', 'Content-Type': 'application/json' }, body: '{}' })).json());
if (rr2.data.sent !== 0) throw new Error('pas de 2e relance immédiate attendue');
step('relance automatique envoyée au seul signataire en retard, une seule fois');

await signAt(client, links3[1]);
await client.waitForSelector('text=signé par toutes les parties');
const dl3 = await dlPdf(client, '#dl');
await dl3.saveAs(`${OUT}/contrat-3-signataires.pdf`);
const t3 = pdfText(`${OUT}/contrat-3-signataires.pdf`);
for (const x of ['Signataire 1', 'Signataire 2', 'Signataire 3 – Comité des fêtes', 'Paul PARTENAIRE', 'Claire RÉGIE']) if (!t3.includes(x)) throw new Error(`certificat : « ${x} » absent`);
await waitMail((m) => m.subject.startsWith('Signé') && m.subject.includes('Tripartite'), 'notification finale');
step('3 signatures recueillies : PDF avec 3 blocs de signature et certificat par signataire');

// ------------------------------------------------------------------ agenda (.ics) et tâche planifiée
const cfg = (await page.evaluate(async () => (await fetch('../api.php?a=mail_get', { method: 'POST', headers: { 'X-CRX': '1', 'Content-Type': 'application/json' }, body: '{}' })).json())).data;
const ics = await (await ap.request.get(cfg.agenda.url)).text();
if (!ics.includes('BEGIN:VCALENDAR') || !ics.includes('DTSTART;TZID=Europe/Paris:20270508T183000') || !ics.includes('DTEND;TZID=Europe/Paris:20270508T200000')) throw new Error(`agenda incorrect :\n${ics}`);
if ((await ap.request.get(cfg.agenda.url.replace(/k=.*/, 'k=mauvaise-cle-123456'))).status() !== 404) throw new Error('agenda accessible sans clé');
const cronRes = await ap.request.get(cfg.cron.url);
if (!(await cronRes.text()).includes('Relances envoyées')) throw new Error('tâche planifiée en échec');
if ((await ap.request.get(`${ROOT}cron.php`)).status() !== 404) throw new Error('cron accessible sans clé');
step(`agenda : ${(ics.match(/BEGIN:VEVENT/g) || []).length} représentation(s), protégé par clé ; tâche planifiée OK`);

// ------------------------------------------------------------------ export CSV
await page.goto(`${ADMIN}#/contrats`); await page.waitForSelector('#csv');
await page.click('#csv'); await page.selectOption('#cy', '');
const [dlC] = await Promise.all([page.waitForEvent('download'), page.click('.modal #go')]);
await dlC.saveAs(`${OUT}/export.csv`);
const csv = require('fs').readFileSync(`${OUT}/export.csv`, 'utf8');
if (!csv.startsWith('\ufeffRéférence;Statut;Client') || !csv.includes('Mairie de Chéronnac') || !csv.includes(';700,00;') || !csv.includes('Commune de Tripartite') || !csv.includes('TOTAL')) throw new Error(`CSV incorrect :\n${csv}`);
step(`export CSV : ${csv.trim().split('\n').length - 2} contrats signés`);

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
const dlT = await dlPdf(signer2, '#dl');
await dlT.saveAs(`${OUT}/test-signe.pdf`);
await page.reload(); await page.waitForSelector('[data-dlreq]');
await page.click('#del'); await page.click('.modal #ok');
await page.waitForSelector('#list');
step(`contrat test ${testRef} : filigrane, signé puis supprimé`);

// ------------------------------------------------------------------ archivage
await page.getByRole('button', { name: '+ Nouveau contrat' }).click();
await fillContract(page, { nom: 'Association Ancienne', date: '2025-06-21', type: 'association' });
await sendAndSign(page, signer2);
await page.reload(); await page.waitForSelector('[data-dlreq]');
const oldRef = (await page.textContent('.editor-head h1')).trim();
await page.goto(`${ADMIN}#/archives`);
await page.waitForSelector('#runArchive');
await page.click('#runArchive');
await page.waitForSelector('text=contrats-2025.zip');
await page.click('text=contrats-2025.zip');
await page.waitForSelector(`text=${oldRef}`);
await page.screenshot({ path: `${OUT}/6-archives.png` });
const dlA = await dlPdf(page, '[data-pdf]');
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
smtp.close();
// une seule erreur 400 attendue : le test volontaire d'un mauvais mot de passe SMTP
const i400 = errors.findIndex((e) => e.includes('status of 400')); if (i400 >= 0) errors.splice(i400, 1);
if (errors.length) { console.log('ERREURS:\n' + errors.join('\n')); process.exit(1); }
console.log('OK');
