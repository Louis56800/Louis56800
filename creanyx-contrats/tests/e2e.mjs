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
// ------------------------------------------------------------------ faux site WordPress (import des prestations)
const WP = 'http://127.0.0.1:8766';
const IMG_PATH = '/wp-content/uploads/2026/01/noel-800x600.png';
const IMG = `${WP}${IMG_PATH}`; // même hôte que le site : enregistrée en chemin relatif, servie par le même domaine que l'outil (CSP 'self')
const PNG1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==', 'base64');
const wpData = {
  categories: [{ id: 2, name: 'Spectacles de No&euml;l' }, { id: 3, name: 'Location matériel' }, { id: 4, name: 'Jeunesse' }],
  posts: [
    { id: 10, link: `${WP}/noel-enchante/`, title: { rendered: 'Le No&euml;l enchanté' }, categories: [2, 4], content: { rendered: `
      <div class="elementor-widget-text-editor"><p>Un conte musical pour toute la famille.</p><p>Avec le Père Noël en personne.</p></div>
      <ul><li><span class="elementor-icon-list-text">45 minutes</span></li><li><span class="elementor-icon-list-text">3 comédiens</span></li><li><span class="elementor-icon-list-text">contact@exemple.fr</span></li></ul>
      <img data-src="${IMG}" src="data:image/gif;base64,R0lGOD" alt="Le Père Noël"><iframe src="https://www.youtube.com/embed/abcdefghijk"></iframe>
      <script>alert(1)</script>` } },
    { id: 11, link: `${WP}/sono/`, title: { rendered: 'Sonorisation 500 W' }, categories: [3], content: { rendered: '<p>Location</p>' } },
    { id: 12, link: `${WP}/bal/`, title: { rendered: 'Bal &lt;img src=x onerror=alert(1)&gt; masqué' }, categories: [4], content: { rendered: '<div class="elementor-widget-text-editor"><p><b onmouseover="alert(1)">Bal</b> costumé "<script>"</p></div>' } },
  ],
  pages: {
    pyrotechnie: [{ id: 50, link: `${WP}/pyrotechnie/`, title: { rendered: 'Pyrotechnie' }, content: { rendered: '<h2 class="elementor-heading-title">Feux d\'artifice</h2><div class="elementor-widget-text-editor"><p>Tirés par nos artificiers certifiés.</p></div>' } }],
    'location-costumes': [{ id: 51, link: `${WP}/location-costumes/`, title: { rendered: 'Location de costumes' }, content: { rendered: '<div class="elementor-widget-text-editor"><p>Plus de 500 costumes.</p></div>' } }],
  },
};
const WEBROOT = process.env.WEBROOT || `${OUT}/../dist`;
require('fs').mkdirSync(`${WEBROOT}/wp-content/uploads/2026/01`, { recursive: true });
require('fs').writeFileSync(`${WEBROOT}${IMG_PATH}`, PNG1);
const wpHits = [];
const wpServer = require('http').createServer((req, res) => {
  const u = new URL(req.url, WP); wpHits.push(u.pathname + u.search);
  const json = (o) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u.pathname.startsWith('/wp-content/uploads/')) { res.writeHead(200, { 'Content-Type': 'image/png' }); return res.end(PNG1); }
  if (u.pathname === '/wp-json/wp/v2/categories') return json(wpData.categories);
  if (u.pathname === '/wp-json/wp/v2/posts') return json(u.searchParams.get('page') === '1' ? wpData.posts : []);
  if (u.pathname === '/wp-json/wp/v2/pages') return json(wpData.pages[u.searchParams.get('slug')] || []);
  res.writeHead(404); res.end('not found');
});
await new Promise((r) => wpServer.listen(8766, '127.0.0.1', r));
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
async function drawSignature(signer, typed = false) {
  await signer.waitForSelector('#signCard');
  if (typed) { // signature toute faite : le nom saisi, dans le style choisi
    await signer.click('#signCard [data-mode=type]');
    await signer.click('#signCard .es-font[data-font=al]');
    await signer.check('#consent');
    await signer.click('#sign');
    return;
  }
  await signer.locator('#pad').scrollIntoViewIfNeeded();
  const b = await signer.locator('#pad').boundingBox();
  await signer.mouse.move(b.x + 30, b.y + 100); await signer.mouse.down();
  for (let i = 0; i < 20; i++) await signer.mouse.move(b.x + 30 + i * 10, b.y + 100 - Math.sin(i / 3) * 30);
  await signer.mouse.up();
  await signer.check('#consent');
  await signer.click('#sign');
}
async function signAt(signer, lnk, typed = false) {
  await signer.goto('about:blank'); await signer.goto(lnk);
  await drawSignature(signer, typed);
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
await page.waitForSelector('h1:has-text("aujourd\'hui")');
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
await page.waitForSelector('h1:has-text("aujourd\'hui")');
step('reconnexion mot de passe + Face ID OK, vue d\'ensemble affichée');

// page lente quittée avant d'être affichée : elle ne recouvre pas la page suivante
await page.route('**/api.php?a=dashboard', async (r) => { await new Promise((ok) => { setTimeout(ok, 1200); }); await r.continue(); });
await page.goto(`${ADMIN}#/contrats`);
await page.goto(`${ADMIN}#/`);
await page.goto(`${ADMIN}#/parametres`);
await page.waitForTimeout(2500);
if (!(await page.isVisible('#smtpF'))) throw new Error("la vue d'ensemble, arrivée en retard, a recouvert les réglages");
await page.unroute('**/api.php?a=dashboard');
step('page lente quittée en cours de chargement : la page suivante reste affichée');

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

// solution prévue si les autorités interdisent la date : champs affichés selon le choix, clause dans l'aperçu
await page.locator('summary:has-text("Annulation et interdiction")').click();
if (await page.isVisible('[data-path="planB.date"]') || await page.isVisible('[data-path="planB.partie"]')) throw new Error('champs du plan B affichés sans choix');
await page.selectOption('[data-path="planB.type"]', 'forfait');
if (await page.isVisible('[data-path="planB.date"]')) throw new Error('date de report affichée pour un forfait');
if (await page.inputValue('[data-path="planB.pct"]') !== '50') throw new Error('part à payer non pré-remplie à 50 %');
await page.waitForFunction(() => /verse à CREANYX 50 % du prix de cession/.test(document.querySelector('#preview').textContent));
await page.locator('details:has(#computedCancel)').screenshot({ path: `${OUT}/1c-forfait.png` });
await page.selectOption('[data-path="planB.type"]', 'report');
await page.fill('[data-path="planB.date"]', '2027-01-21');
await page.fill('[data-path="planB.partie"]', 'le conte en plein air');
await page.fill('[data-path="planB.part"]', '200');
await page.waitForFunction(() => /reportée au jeudi 21 janvier 2027.*correspondante, soit 200,00/.test(document.querySelector('#preview').textContent));
await page.locator('details:has(#computedCancel)').screenshot({ path: `${OUT}/1c-interdiction.png` });
step('interdiction par les autorités : report écrit au contrat');

const dl = await dlPdf(page, '#pdf');
await dl.saveAs(`${OUT}/contrat.pdf`);
if (!/Interdiction par les autorités[\s\S]*21 janvier 2027/.test(pdfText(`${OUT}/contrat.pdf`))) throw new Error('clause absente du PDF');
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
await signAt(client, links3[2], true);
await client.waitForSelector('text=Vous avez signé');
const partial = await waitMail((m) => m.subject.startsWith('Signature 2/3'), 'notification partielle');
await page.reload(); await page.waitForSelector('#dlPartial');
step(`signatures partielles : 2/3, dont une signature toute faite (notification « ${partial.subject} »)`);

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
if (!ics.replace(/\r\n /g, '').includes('[Report si interdiction] Contes de Noël') || !ics.includes('DTSTART;TZID=Europe/Paris:20270121T')) throw new Error(`date de report absente de l'agenda :\n${ics}`);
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
await page.waitForSelector('.arg');
await page.screenshot({ path: `${OUT}/7-accueil-mobile.png`, fullPage: true });
// bureau : connexion avec le même mot de passe + code de secours n°2 (autre appareil)
await dp.goto(ADMIN); await dp.fill('#pw', PASSWORD); await dp.click('button:has-text("Continuer")');
await dp.click('#useCode'); await dp.fill('#rc', codes[1]); await dp.click('button:has-text("Se connecter")');
await dp.waitForSelector("text=Sécurité de l'accès");
await dp.goto(`${ADMIN}#/`); await dp.waitForSelector('.arg');
await dp.click('#yNext'); await dp.locator('#chart rect[data-i="0"]').hover();
await dp.screenshot({ path: `${OUT}/8-accueil-bureau.png`, fullPage: true });
step('vue d\'ensemble (mobile + bureau) capturée');

{ // ------------------------------------------------------------------ commercial : import du site, coffre-fort, espaces programmateurs, demandes
const capi = (pg, a, p = {}) => pg.evaluate(async ([a, p]) => {
  const r = await fetch(`../api.php?a=${a}`, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-CRX': '1' }, body: JSON.stringify(p) });
  return { status: r.status, ...(await r.json()) };
}, [a, p]);
{
  const st = (await capi(dp, 'settings_get')).data;
  await capi(dp, 'settings_save', { data: { ...st, siteUrl: WP } });
}
// Catalogue → import
await dp.goto(`${ADMIN}#/catalogue`);
await dp.waitForSelector('#imp');
await dp.click('#imp');
await dp.waitForSelector('[data-offer]');
await dp.waitForSelector('text=4 ajoutée(s)');
const offersA = (await capi(dp, 'offers_list')).data.offers.filter((o) => o.kind !== 'materiel'); // les 9 fiches matériel viennent de la migration v9
const byT = (t) => offersA.find((o) => o.title.includes(t));
const noel = byT('enchanté');
if (offersA.length !== 4 || byT('Sonorisation')) throw new Error(`import : ${offersA.map((o) => o.title).join(', ')}`);
if (noel.title !== 'Le Noël enchanté' || !noel.categories.includes('Spectacles de Noël')) throw new Error(`import : titre/catégories ${noel.title} ${noel.categories}`);
if (noel.features.join('|') !== '45 minutes|3 comédiens') throw new Error(`import : points forts ${noel.features}`);
if (noel.images[0]?.src !== IMG_PATH || noel.videos[0]?.url !== 'https://www.youtube.com/watch?v=abcdefghijk') throw new Error('import : photos / vidéos');
if (/alert|<script/.test(noel.summary)) throw new Error('import : script conservé');
if (!byT('Pyrotechnie') || byT('Pyrotechnie').kind !== 'pyrotechnie' || !/▸ Feux d'artifice/.test(byT('Pyrotechnie').summary)) throw new Error('import : page pyrotechnie');
if (byT('Location de costumes')?.kind !== 'costumes') throw new Error('import : page costumes');
await dp.screenshot({ path: `${OUT}/9-catalogue-import.png`, fullPage: true });
// prix « à partir de » et durée, conservés à la mise à jour suivante
const card = dp.locator(`[data-offer="${noel.id}"]`);
await card.locator('summary').click();
await card.locator('[data-x="prixDes"]').fill('1200');
await card.locator('[data-x="duree"]').fill('2 × 45 min');
await card.locator('[data-x="intervenants"]').fill('Cie des Lutins');
await card.locator('[data-save]').click();
await dp.waitForSelector('text=Enregistré');
const ficheFile = `${OUT}/fiche.pdf`;
require('fs').writeFileSync(ficheFile, '%PDF-1.4\n% fiche technique\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
await card.locator('[data-fiche]').setInputFiles(ficheFile);
await dp.waitForSelector('text=Fiche technique ajoutée');
wpData.posts[0].title.rendered = 'Le Noël enchanté (nouvelle version)';
wpData.posts.pop(); // le bal disparaît du site
await dp.click('#imp');
await dp.waitForSelector('text=1 absente(s) du site');
const offersB = (await capi(dp, 'offers_list')).data.offers;
const noel2 = offersB.find((o) => o.id === noel.id);
if (noel2.title !== 'Le Noël enchanté (nouvelle version)' || noel2.extra.prixDes != 1200 || noel2.extra.duree !== '2 × 45 min') throw new Error('mise à jour : saisies perdues');
if (!offersB.find((o) => /Bal/.test(o.title)).extra.siteMissing) throw new Error('mise à jour : prestation retirée non signalée');
// création sur mesure
await dp.click('#addOffer');
await dp.fill('#nT', 'Conte de Noël sur mesure');
await dp.fill('#nC', 'Noël, Contes');
await dp.fill('#nS', 'Un conte écrit pour votre commune.');
await dp.click('#nOk');
await dp.waitForSelector('text=Conte de Noël sur mesure');
step('catalogue : import du site (4 prestations, location de matériel exclue), prix et fiche technique conservés à la mise à jour, création sur mesure');

// éditeur : prestation du site → contrat
await dp.goto(`${ADMIN}#/contrats`);
await dp.getByRole('button', { name: '+ Nouveau contrat' }).click();
await dp.waitForSelector('#form');
await dp.fill('[data-path="org.nom"]', 'Mairie de Kervignac');
await dp.locator('[data-path="org.nom"]').dispatchEvent('input');
await dp.waitForTimeout(300);
if (await dp.locator('[data-path="org.segment"]').inputValue() !== 'mairie') throw new Error('type de client non deviné');
await dp.locator('summary:has-text("Spectacle / prestation")').click();
await dp.selectOption('#fromCatalogue', `site:${noel.id}`);
await dp.waitForTimeout(300);
if (await dp.inputValue('[data-path="presta.titre"]') !== 'Le Noël enchanté (nouvelle version)') throw new Error('prestation du site non reprise');
if (await dp.inputValue('[data-path="presta.intervenants"]') !== 'Cie des Lutins') throw new Error('intervenants non repris');
await dp.waitForTimeout(1200);
step('contrat : type de client deviné (mairie), prestation importée reprise dans le contrat');

// coffre-fort
await dp.goto(`${ADMIN}#/documents`);
await dp.waitForSelector('#uOk');
if (!(await dp.locator('text=À ajouter au coffre-fort').count())) throw new Error('alerte document manquant absente');
const assFile = `${OUT}/assurance.pdf`;
require('fs').writeFileSync(assFile, '%PDF-1.4\n% assurance\n%%EOF\n');
await dp.selectOption('#uK', 'assurance');
await dp.setInputFiles('#uF', assFile);
await dp.click('#uOk');
await dp.waitForSelector('text=Document ajouté');
// attestation de vigilance expirée : signalée, jamais transmise
const vigFile = `${OUT}/vigilance.pdf`;
require('fs').writeFileSync(vigFile, '%PDF-1.4\n% vigilance\n%%EOF\n');
await dp.selectOption('#uK', 'vigilance');
await dp.fill('#uV', '2026-01-01');
await dp.setInputFiles('#uF', vigFile);
await dp.click('#uOk');
await dp.waitForSelector('text=expiré(e) depuis');
// faux PDF (HTML déguisé) refusé
const fake = `${OUT}/faux.pdf`;
require('fs').writeFileSync(fake, '<html><script>alert(1)</script></html>');
await dp.selectOption('#uK', 'autre');
await dp.setInputFiles('#uF', fake);
await dp.click('#uOk');
await dp.waitForSelector('text=Format non accepté');
const svg = await capi(dp, 'doc_upload', { kind: 'autre', filename: 'x.svg', content: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>').toString('base64') });
if (svg.ok) throw new Error('SVG accepté');
await dp.screenshot({ path: `${OUT}/10-documents.png`, fullPage: true });
const docs = (await capi(dp, 'docs_list')).data.docs;
const ass = docs.find((d) => d.kind === 'assurance'), vig = docs.find((d) => d.kind === 'vigilance'), fiche = docs.find((d) => d.kind === 'fiche_technique');
// téléchargement : connecté OK, sans session 404
const anonDoc = await browser.newContext();
const ap = await anonDoc.newPage();
let r = await dp.request.get(`${ROOT}doc.php?d=${ass.id}`);
if (r.status() !== 200 || !(await r.text()).startsWith('%PDF') || r.headers()['x-content-type-options'] !== 'nosniff') throw new Error('doc.php connecté');
r = await ap.request.get(`${ROOT}doc.php?d=${ass.id}`);
if (r.status() !== 404) throw new Error(`doc.php sans session : ${r.status()}`);
// page de signature : l'assurance est proposée, pas l'attestation expirée ni la fiche d'une autre prestation
const [{ token: stok }] = JSON.parse(sql("SELECT s.token FROM signers s JOIN sign_requests r ON r.id = s.request_id WHERE r.status = 'signe' AND r.snapshot NOT LIKE '%\"test\":true%' LIMIT 1"));
await ap.goto(`${ROOT}#${stok}`);
await ap.waitForSelector('.sign-docs');
const docLinks = await ap.locator('.sign-docs a').evaluateAll((els) => els.map((e) => e.textContent));
if (docLinks.length !== 1 || !/assurance/i.test(docLinks[0])) throw new Error(`documents client : ${docLinks}`);
r = await ap.request.get(`${ROOT}doc.php?t=${stok}&d=${ass.id}`);
if (r.status() !== 200) throw new Error('doc client refusé');
for (const d of [vig, fiche]) { r = await ap.request.get(`${ROOT}doc.php?t=${stok}&d=${d.id}`); if (r.status() !== 404) throw new Error(`doc non partagé servi au client : ${d.kind}`); }
r = await ap.request.get(`${ROOT}doc.php?t=${'x'.repeat(32)}&d=${ass.id}`);
if (r.status() !== 404) throw new Error('doc avec faux jeton');
r = await ap.request.get(`${ROOT}../creanyx-contrats-data/documents/${ass.id}`);
if (r.status() === 200) throw new Error('fichier du coffre accessible directement');
step('coffre-fort : alertes (manquant, expiré), faux PDF et SVG refusés, assurance proposée au client, vigilance expirée et fiche non liée jamais servies');

// conseils du mois → mailing, relance et espace programmateur
await dp.goto(`${ADMIN}#/`);
await dp.waitForSelector('.arg');
await dp.goto(`${ADMIN}#/commercial/calendrier`);
await dp.waitForSelector('.month-grid .mact');
const nCal = await dp.locator('.month-grid .mact').count();
await dp.goto(`${ADMIN}#/commercial/clients`);
await dp.waitForSelector('text=Qui décide');
await dp.goto(`${ADMIN}#/commercial/mois/mairie-noel`);
await dp.waitForSelector('#scCreate');
const pre = await dp.locator('.offer-pick input:checked').evaluateAll((els) => els.map((e) => e.value));
if (!pre.includes(noel.id)) throw new Error('conseil Noël : le spectacle de Noël n\'est pas pré-sélectionné');
for (const id of ['#mBody', '#rBody']) if (!(await dp.inputValue(id)).includes('https://creanyx.fr/spectacle-marche-de-noel/?c=mairie-noel\n')) throw new Error(`mailing : lien vers la page du site (${id})`);
if (!(await dp.inputValue('#rObj')) || !(await dp.inputValue('#rBody'))) throw new Error('relance absente');
await dp.click('#scCreate');
await dp.waitForSelector('#scBox .linkbox input');
const progUrl = await dp.inputValue('#scBox .linkbox input');
if (!progUrl.startsWith(`${ROOT}programmation/#`) || !(await dp.inputValue('#mBody')).includes(progUrl) || !(await dp.inputValue('#rBody')).includes(progUrl)) throw new Error('lien non inséré dans le mailing et la relance');
await dp.screenshot({ path: `${OUT}/11-conseil-mailing.png` });
await dp.locator('.modal [data-close]').last().click();
step(`conseils : ${nCal} actions au calendrier, mailing + relance avec lien de l'espace (${progUrl.slice(0, 60)}…)`);

// chances de réussite : pourcentage sur chaque conseil, détail sourcé, recalage par les résultats saisis
{
  if (!(await dp.locator('.advice .badge.chance').first().textContent()).match(/🎯 \d+ %/)) throw new Error('chances : badge absent sur le conseil');
  if (!(await dp.locator('.chance-detail').first().textContent()).includes('Sources')) throw new Error('chances : détail non sourcé');
  const dl = await dp.locator('.advice .deadline').first().textContent();
  if (!/À envoyer avant le 15 avril 20\d\d/.test(dl)) throw new Error(`date limite absente ou fausse : ${dl}`);
  // PDF : une image WebP (logo enregistré depuis un site) ou illisible ne doit plus bloquer la génération
  const pdfOk = await dp.evaluate(async () => {
    const v = [...document.scripts].map((x) => x.src).find((x) => x.includes('admin.js')).split('?')[1];
    const R = await import(`../assets/js/render.js?${v}`);
    const c = document.createElement('canvas'); c.width = 40; c.height = 20; c.getContext('2d').fillRect(0, 0, 40, 20);
    const webp = c.toDataURL('image/webp');
    const def = { content: [{ image: webp, width: 40 }, { columns: [{ image: 'data:image/png;base64,AAAA', width: 30 }, { text: 'ok' }] }] };
    const conv = !R.isPdfImage(webp) && R.isPdfImage(await R.toPdfImage(webp));
    const b = await R.pdfBlob(def);
    return { size: b.size, conv, dropped: !('image' in def.content[1].columns[0]) };
  });
  if (!(pdfOk.size > 500 && pdfOk.conv && pdfOk.dropped)) throw new Error(`PDF avec image WebP / illisible : ${JSON.stringify(pdfOk)}`);
  await dp.goto(`${ADMIN}#/commercial/chances`);
  await dp.waitForSelector('table.chances');
  const cell = () => dp.locator('table.chances tr', { hasText: 'Mailing Noël auprès des mairies' }).locator('.badge.chance').textContent();
  const before = await cell();
  await dp.selectOption('#cpForm select[name=action_id]', 'mairie-noel');
  await dp.fill('#cpForm [name=envoyes]', '300'); await dp.fill('#cpForm [name=reponses]', '30');
  await dp.fill('#cpForm [name=devis]', '20'); await dp.fill('#cpForm [name=contrats]', '8');
  await dp.click('#cpForm button');
  await dp.waitForSelector('[data-cpdel]');
  const after = await cell();
  if (parseInt(after.replace(/\D/g, ''), 10) <= parseInt(before.replace(/\D/g, ''), 10)) throw new Error(`chances non recalées : ${before} → ${after}`);
  await dp.fill('#chN', '20'); await dp.dispatchEvent('#chN', 'change');
  await dp.waitForFunction(() => document.querySelector('#chN').value === '20');
  await dp.screenshot({ path: `${OUT}/11b-chances.png`, fullPage: true });
  const c = await (await dp.request.post(`${ROOT}api.php?a=advice_get`, { headers: { 'X-CRX': '1', 'Content-Type': 'application/json' }, data: {} })).json();
  if (!c.data?.chances?.actions?.['mairie-noel']?.obs) throw new Error('chances : observations non prises en compte côté serveur');
  await dp.click('[data-cpdel]'); await dp.click('.modal .btn.danger, .modal button:has-text("Supprimer")');
  await dp.waitForSelector('text=Aucune campagne saisie');
  step(`chances : ${before} → ${after} après une campagne saisie (300 contactés, 8 contrats), détail sourcé ; date limite affichée ; PDF généré malgré une image WebP ou illisible`);
}

// espace programmateur (côté client, sans session)
await ap.goto('about:blank'); await ap.goto(progUrl);
await ap.waitForSelector('.prog-card');
const cards = await ap.locator('.prog-card h2').allTextContents();
if (!cards.includes('Le Noël enchanté (nouvelle version)')) throw new Error(`espace : ${cards}`);
if (!(await ap.locator('text=À partir de 1 200 €').count())) throw new Error('prix « à partir de » absent');
if (!(await ap.locator('text=VHR').count())) throw new Error('mention VHR absente');
await ap.screenshot({ path: `${OUT}/12-espace-programmateur.png`, fullPage: true });
await ap.locator('.prog-card', { hasText: 'Le Noël enchanté' }).locator('[data-open]').click();
await ap.waitForSelector('.prog-detail');
const fLink = await ap.locator('.prog-detail a:has-text("Fiche technique")').getAttribute('href');
r = await ap.request.get(new URL(fLink, progUrl).toString());
if (r.status() !== 200) throw new Error('fiche technique non servie dans l\'espace');
const ptok = progUrl.split('#')[1];
r = await ap.request.get(`${ROOT}doc.php?p=${ptok}&d=${ass.id}`);
if (r.status() !== 404) throw new Error('espace : document hors fiche technique servi');
await ap.click('.prog-detail [data-want]');
await ap.waitForSelector('#lead');
await ap.fill('#lead [name=org]', 'Mairie de Plouay <script>alert(1)</script>');
await ap.fill('#lead [name=name]', 'Camille Le Goff');
await ap.fill('#lead [name=email]', 'culture@plouay.example');
await ap.fill('#lead [name=date]', '13 décembre 2027');
await ap.fill('#lead [name=place]', 'Salle des fêtes');
await ap.fill('#lead [name=message]', 'Pour le marché de Noël.\n<img src=x onerror=alert(1)>');
await ap.click('#lead button[type=submit]');
await ap.waitForSelector('text=Votre demande a bien été envoyée');
const leadMail = await waitMail((m) => m.subject.startsWith('Nouvelle demande'), 'notification de demande');
if (!leadMail.text.includes('Camille Le Goff') || !leadMail.subject.includes('Noël enchanté')) throw new Error('notification de demande incomplète');
// robot (champ piège) : ignoré ; prix masqués si l'espace le demande
const bot = await ap.evaluate(async (t) => (await fetch('../api.php?a=prog_lead', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: t, name: 'Bot', email: 'b@b.fr', website: 'http://spam' }) })).json(), ptok);
if (!bot.ok) throw new Error('piège à robots');
const bad = await ap.evaluate(async () => (await fetch('../api.php?a=prog_get', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: 'A'.repeat(32) }) })).json());
if (bad.data !== null) throw new Error('espace : faux jeton');
step('espace programmateur : prix « à partir de » + mention VHR, fiche technique, demande envoyée et notifiée par e-mail, robot ignoré');

// gestion : demandes, statistiques de l'espace, contrat créé depuis la demande
await dp.goto(`${ADMIN}#/commercial/espaces`);
await dp.waitForSelector('text=1 consultation');
await dp.waitForSelector('text=1 demande');
await dp.goto(`${ADMIN}#/commercial/demandes`); // ancienne adresse
await dp.waitForSelector('.act'); if (!dp.url().endsWith('#/affaires/contact')) throw new Error('ancienne adresse des demandes'); await dp.click('.act summary');
if ((await dp.locator('[data-contract]').count()) !== 1) throw new Error('le robot a créé une demande');
if (await dp.locator('.act img').count()) throw new Error('XSS dans la demande');
await dp.screenshot({ path: `${OUT}/13-demandes.png` });
await dp.click('[data-contract]');
await dp.waitForSelector('#form');
await dp.waitForTimeout(500);
if (await dp.inputValue('[data-path="org.representant"]') !== 'Camille Le Goff' || await dp.inputValue('[data-path="presta.titre"]') !== 'Le Noël enchanté (nouvelle version)') throw new Error('contrat depuis la demande');
if (await dp.inputValue('[data-path="org.segment"]') !== 'mairie') throw new Error('type de client (demande)');
await dp.waitForTimeout(1200);
// désactivation du lien
await dp.goto(`${ADMIN}#/commercial/espaces`);
await dp.click('[data-rev]');
await dp.getByRole('button', { name: 'Désactiver', exact: true }).click();
await dp.waitForSelector('text=désactivé');
await ap.goto('about:blank'); await ap.goto(progUrl);
await ap.waitForSelector('text=Lien expiré');
r = await ap.request.get(new URL(fLink, progUrl).toString());
if (r.status() !== 404) throw new Error('fiche servie après désactivation');
// alertes du coffre-fort et demandes sur la vue d'ensemble
await dp.goto(`${ADMIN}#/`);
await dp.waitForSelector('.arg');
if (!(await dp.locator('.act:has-text("expiré(e) depuis")').count())) throw new Error('alerte coffre-fort absente de l\'accueil');
await dp.screenshot({ path: `${OUT}/14-accueil-conseils.png`, fullPage: true });
await anonDoc.close();
step('demandes : contrat pré-rempli depuis la demande, lien désactivé, alertes sur l\'accueil');
}

await browser.close();
smtp.close(); wpServer.close();
// erreurs 400 attendues : mauvais mot de passe SMTP, faux PDF et SVG refusés au coffre-fort
const n400 = errors.filter((e) => e.includes('status of 400')).length;
if (n400 !== 3) errors.push(`${n400} erreur(s) 400 au lieu des 3 attendues`);
for (let i = errors.length - 1; i >= 0; i--) if (errors[i].includes('status of 400')) errors.splice(i, 1);
if (errors.length) { console.log('ERREURS:\n' + errors.join('\n')); process.exit(1); }
console.log('OK');
