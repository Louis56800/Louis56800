// Test de bout en bout de la rubrique « Outils » : tarifs minimum, veille des marchés publics (faux BOAMP), dossier pyrotechnie.
// Préparation (comme tests/e2e.mjs) :
//   ADMIN_SLUG=gestion-test SETUP_CODE=TEST-CODE-1234 OUT=/tmp/crx/dist ./build.sh
//   rm -rf /tmp/crx/creanyx-contrats-data && php -S localhost:8765 -t /tmp/crx/dist &
//   DIST=<dossier du build, défaut /tmp/crx/dist> node tests/e2e-outils.mjs /tmp/crx/out   (le test lance DIST/contrat/cron.php ; python3 + pypdf et poppler-utils pour lire le Cerfa)
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const http = require('http');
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


const iso = (d) => d.toISOString().slice(0, 10);
const inDays = (n) => iso(new Date(Date.now() + n * 864e5));
const api = (p, a, body = {}) => p.evaluate(async ([a, body]) => {
  const r = await fetch(`../api.php?a=${a}`, { method: 'POST', headers: { 'X-CRX': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return r.json();
}, [a, body]);

// ------------------------------------------------------------------ faux BOAMP (API opendatasoft)
const boampQueries = [];
const AVIS = [
  { idweb: '26-900001', objet: "Conception et tir d'un feu d'artifice pour la fête nationale 2027", code_departement: ['56'], nomacheteur: 'Ville de Josselin' },
  { idweb: '26-900002', objet: 'Spectacle de rue pour le carnaval', code_departement: ['75'], nomacheteur: 'Ville de Paris' },
  { idweb: '26-900003', objet: "Rénovation de la structure artificielle d'escalade", code_departement: ['56'], nomacheteur: 'Ville de Vannes' },
  { idweb: '26-900004', objet: 'Travaux de la salle de spectacle municipale', code_departement: ['56'], nomacheteur: 'Ville de Lorient' },
  { idweb: '26-900005', objet: 'Animations estivales et spectacles déambulatoires', code_departement: null, code_departement_prestation: ['56'], nomacheteur: 'Communauté de communes' },
].map((a) => ({ dateparution: inDays(-1), datelimitereponse: `${inDays(20)}T12:00:00+00:00`, url_avis: `https://www.boamp.fr/pages/avis/?q=idweb:${a.idweb}`,
  famille_libelle: 'Marchés inférieurs à 90 k€', type_marche: ['SERVICES'], code_departement_prestation: null, ...a }));
const boamp = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'); boampQueries.push(u.searchParams.get('where'));
  const off = Number(u.searchParams.get('offset') || 0);
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ total_count: AVIS.length, results: off ? [] : AVIS }));
});
await new Promise((r) => boamp.listen(8799, '127.0.0.1', r));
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

// ------------------------------------------------------------------ V1 : tarifs minimum
await page.goto(`${ADMIN}#/outils/tarifs`);
await page.waitForSelector('text=Techniciens en tournée');
let txt = await page.textContent('#sect');
for (const x of ['17,54', '121,04', 'IDCC 3090', '12,51', '107,58', '95,76']) if (!txt.includes(x)) throw new Error(`tarifs : « ${x} » absent`);
await page.fill('#tq', 'artificier');
await page.waitForFunction(() => document.querySelectorAll('#tTech tr').length === 3);
await page.fill('#tq', '');
await page.waitForFunction(() => document.querySelectorAll('#tTech tr').length === 5);
await page.click('[data-cal="artiste"]');
await page.fill('#cb', '132,08'); await page.fill('#cn', '150'); await page.fill('#cc', '211,30');
await page.click('#cok'); await page.waitForSelector('#ce .alert');
await page.fill('#cn', '101,70'); await page.click('#cok');
await page.waitForSelector('text=calé sur votre bulletin');
txt = await page.textContent('#sect');
if (!txt.includes('101,70') || !txt.includes('211,30')) throw new Error('coefficients du bulletin non appliqués au cachet d\'artiste de cirque');
await page.screenshot({ path: `${OUT}/o1-tarifs.png`, fullPage: true });
step('tarifs minimum : grille IDCC 3090 annexe 4, journée technicien 8 h, cachet calé sur un bulletin (net et coût exacts)');

// ------------------------------------------------------------------ V2 : veille des marchés publics
sql("INSERT OR REPLACE INTO meta(k, v) VALUES('veille_api', 'http://127.0.0.1:8799/records')");
await page.goto(`${ADMIN}#/outils/marches`);
await page.waitForSelector('#vrun');
if ((await page.inputValue('#vdep')) !== '28, 45, 56, 75, 77, 78, 91, 92, 93, 94, 95') throw new Error('veille : départements surveillés par défaut');
await page.locator('details.card summary').click();
await page.fill('#vdep', '56'); await page.click('#vsave'); await page.waitForSelector('text=Réglages enregistrés');
await page.click('#vrun');
await page.waitForFunction(() => document.querySelectorAll('#vlist .card').length === 2);
txt = await page.textContent('#vlist');
if (!txt.includes("feu d'artifice") || !txt.includes('déambulatoires') || txt.includes('escalade') || txt.includes('salle de spectacle') || txt.includes('carnaval')) throw new Error(`veille : mauvais tri\n${txt}`);
if (!/dateparution >= date'\d{4}-\d{2}-\d{2}'/.test(boampQueries[0]) || !boampQueries[0].includes('%artifice%')) throw new Error(`requête BOAMP inattendue : ${boampQueries[0]}`);
const vm = await waitMail((m) => m.subject.includes('Marchés publics : 2 nouveaux avis'), 'alerte veille');
if (!vm.text.includes('Ville de Josselin') || !vm.text.includes('boamp.fr')) throw new Error('alerte veille incomplète');
await page.screenshot({ path: `${OUT}/o2-marches.png`, fullPage: true });
await page.goto(ADMIN); await page.waitForSelector('text=2 nouveaux avis de marché public');
await page.goto(`${ADMIN}#/outils/marches`); await page.waitForSelector('#vrun');
await page.locator('[data-st="interesse"][data-id="26-900001"]').click();
await page.waitForFunction(() => document.querySelectorAll('#vlist .card').length === 1);
await page.click('#vrun'); await page.waitForSelector('text=Rien de nouveau');
await page.locator('details.card summary').click();
await page.fill('#vdep', '56, 75'); await page.click('#vsave'); await page.waitForSelector('text=Réglages enregistrés');
await page.click('#vrun');
await page.waitForFunction(() => document.querySelectorAll('#vlist .card').length === 2);
if (!(await page.textContent('#vlist')).includes('carnaval')) throw new Error('nouveau département non pris en compte');
step('marchés publics : faux BOAMP, mots-clés et exclusions, départements, alerte e-mail et accueil, statuts, pas de doublon');

// ------------------------------------------------------------------ V4 : pyrotechnie
const tir = inDays(50);
const c = await api(page, 'contract_save', { contract: { data: {
  org: { nom: 'Commune de Ploërmel', representant: 'Marie DUPONT', qualite: 'Maire', adresse: '1 place de la Mairie', cp: '56800', ville: 'Ploërmel', email: 'mairie@example.org', telephone: '02 97 00 00 00' },
  presta: { titre: "Feu d'artifice du 14 juillet", nature: 'spectacle' },
  repr: { lieuNom: "Étang au Duc", lieuAdresse: 'Route de Vannes, 56800 Ploërmel', dates: [tir], horaires: '23h00' },
} } });
if (!c.ok) throw new Error(`contrat : ${JSON.stringify(c)}`);
await page.goto(`${ADMIN}#/outils/pyro`);
await page.waitForSelector('text=Contrats pyrotechniques sans dossier');
await page.click('#pprof'); await page.waitForSelector('#psave');
await page.fill('[data-p="assurance.assureur"]', 'Assurances Exemple');
await page.fill('[data-p="assurance.police"]', 'POL-123');
await page.fill('[data-p="responsable.certificat"]', 'C4T2-N2-0042');
await page.click('#addm');
await page.fill('[data-p="equipe.0.nom"]', 'Jean ARTIFICIER');
await page.fill('[data-p="equipe.0.certificat"]', 'C4T2-N1-0099');
await page.fill('[data-p="fournisseurs.0"]', 'Fournisseur Pyro, 1 rue des Fusées, 56000 Vannes');
await page.click('#psave'); await page.waitForSelector('text=Informations enregistrées');
await page.click('[data-mk]');
await page.waitForSelector('#cerfa');
if (await page.inputValue('[data-p="tir.commune"]') !== 'Ploërmel' || await page.inputValue('[data-p="tir.prefecture"]') !== 'Morbihan'
  || await page.inputValue('[data-p="tir.heure"]') !== '23' || await page.inputValue('[data-p="organisateur.repNom"]') !== 'DUPONT') throw new Error('dossier mal pré-rempli depuis le contrat');
await page.check('[data-p="organisateur.civilite"][value="Mme"]');
await page.fill('[data-p="tir.calibre"]', '150'); await page.fill('[data-p="tir.kg"]', '42');
await page.check('[data-p="tir.plus35"][value="true"]');
await page.waitForSelector('text=✓ Enregistré');
await page.waitForTimeout(900);
const dossierUrl = page.url();
// alerte (étape « volet 1 à l'organisateur » à moins de 10 jours) et rappel par e-mail de la tâche planifiée
await page.goto(ADMIN); await page.waitForSelector('text=Pyrotechnie – Ploërmel');
const cron = await new Promise((res, rej) => require('child_process').execFile('php', [`${process.env.DIST || '/tmp/crx/dist'}/contrat/cron.php`], (e, o) => (e ? rej(e) : res(o))));
if (!cron.includes('Pyrotechnie : 1 rappel')) throw new Error(`tâche planifiée : ${cron}`);
await waitMail((m) => m.subject.includes('Pyrotechnie : démarches à faire'), 'rappel pyro');
await page.goto(dossierUrl); await page.waitForSelector('#cerfa');
const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#cerfa')]);
const cerfa = `${OUT}/cerfa.pdf`; await dl.saveAs(cerfa);
const F = JSON.parse(execFileSync('python3', ['-c', 'import pypdf,json,sys;r=pypdf.PdfReader(sys.argv[1]);print(json.dumps({k:str(v.get("/V")) for k,v in r.get_fields().items()}))', cerfa]).toString());
const want = { 'Préfecture': 'Morbihan', Commune: 'Ploërmel', 'Nom de lorganisateur public ou privé': 'Commune de Ploërmel', 'Nom nom de naissance  nom dusage': 'DUPONT',
  'Prénoms 1': 'Marie', 'Date du tir_es_:date': tir.split('-').reverse().join('/'), Text5: '23', Text6: '00', 'Check Box3': '/Oui', 'Check Box12': '/Oui', 'Check Box14': '/Off',
  'Check Box10': '/Oui', kg: '42', 'Nom du prestataire': 'SASU CREANYX', 'Nom nom de naissance nm dusage': 'CALMEAU', 'Ville_2': 'Ploërmel', 'Check Box23': '/Oui',
  'Fournisseur 1Row1': 'Fournisseur Pyro, 1 rue des Fusées, 56000 Vannes', 'Nom de lAssureur': 'Assurances Exemple', 'Check Box37': '/Oui', 'Check Box31': '/Oui' };
for (const [k, v] of Object.entries(want)) if (F[k] !== v) throw new Error(`Cerfa : champ « ${k} » = ${F[k]} (attendu ${v})`);
execFileSync('pdftoppm', ['-r', '70', '-png', '-f', '1', '-l', '4', cerfa, `${OUT}/o4-cerfa`]);
const [dl2] = await Promise.all([page.waitForEvent('download'), page.click('#team')]);
await dl2.saveAs(`${OUT}/equipe.pdf`);
const te = pdfText(`${OUT}/equipe.pdf`);
if (!te.includes('Jean ARTIFICIER') || !te.includes('C4T2-N2-0042') || !te.includes('Responsable de la mise en')) throw new Error('liste de l\'équipe incomplète');
await page.locator('[data-step="organisateur"]').check();
await page.waitForSelector('text=fait le');
await page.waitForTimeout(900);
const row = JSON.parse(sql('SELECT data FROM pyro_dossiers'))[0];
if (!JSON.parse(row.data).steps.organisateur) throw new Error('étape non enregistrée');
await page.screenshot({ path: `${OUT}/o3-pyro.png`, fullPage: true });
await page.click('#mail'); await page.waitForSelector('#mb');
if (!(await page.inputValue('#mb')).includes('volet 1')) throw new Error('message à l\'organisateur');
step('pyrotechnie : contrat détecté, dossier pré-rempli, alerte et rappel par e-mail, Cerfa 14098*02 rempli, liste de l\'équipe, échéancier');

if (errors.length) throw new Error('erreurs dans le navigateur');
await browser.close(); smtp.close(); boamp.close();
console.log('OK');
