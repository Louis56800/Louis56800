// Test de bout en bout du suivi des ventes : devis, acceptation en ligne, relances, contrat pré-rempli, écran « Aujourd'hui ».
// Tout est inventé : clients, spectacles, adresses. Les e-mails arrivent dans un faux serveur SMTP.
// Préparation : comme tests/e2e.mjs, puis DIST=<dossier du build> node tests/e2e-devis.mjs <dossier des captures>
import { createRequire } from 'module';
import assert from 'node:assert/strict';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const net = require('net');
const { execFile, execFileSync } = require('child_process');
const OUT = process.argv[2] || '/tmp';
const ROOT = process.env.BASE || 'http://localhost:8765/contrat/';
const ADMIN = `${ROOT}gestion-test/`;
const DIST = process.env.DIST || '/tmp/crx/dist';
const DATA = process.env.DATA || `${OUT}/../creanyx-contrats-data`;
const PASSWORD = 'MotDePasse-Tres-Solide-2026';
fs.mkdirSync(OUT, { recursive: true });
const errors = [];
const step = (s) => console.log('•', s);
process.on('exit', () => { if (errors.length) console.log('ERREURS NAVIGATEUR:\n' + errors.join('\n')); });
const sql = (q) => JSON.parse(execFileSync('php', ['-r', '$p=new PDO("sqlite:".$argv[1]);$p->setAttribute(PDO::ATTR_ERRMODE,PDO::ERRMODE_EXCEPTION);$p->exec("PRAGMA busy_timeout=5000");$s=$p->query($argv[2]);echo json_encode($s->fetchAll(PDO::FETCH_ASSOC));', `${DATA}/contrats.sqlite`, q], { stdio: 'pipe' }).toString());
/** Exécute du PHP avec les fichiers de l'outil ; renvoie la valeur de l'expression. */
const php = (expr) => new Promise((ok, ko) => { execFile('php', ['-r', `foreach (['db', 'mailer', 'esign', 'devis'] as $f) require_once '${DIST}/contrat/lib/' . $f . '.php'; echo json_encode(${expr});`],
  (e, out, err) => { if (e || err) ko(new Error(`${err || e} ${out}`)); else ok(JSON.parse(out)); }); });
const jour = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const plat = (s) => s.replace(/[\u00a0\u202f]/g, ' ');
const pdfText = (f) => plat(execFileSync('pdftotext', ['-layout', f, '-']).toString());

// ------------------------------------------------------------------ faux serveur SMTP
const mails = []; let boitePleine = false;
const smtp = net.createServer((sock) => {
  let buf = '', inData = false, cur = { rcpt: [] };
  const say = (l) => sock.write(`${l}\r\n`);
  say('220 test ESMTP');
  sock.on('error', () => {});
  sock.on('data', (chunk) => {
    buf += chunk.toString('latin1'); let i;
    while ((i = buf.indexOf('\r\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 2);
      if (inData) {
        if (line !== '.') { cur.data.push(line.startsWith('..') ? line.slice(1) : line); continue; }
        inData = false; const raw = cur.data.join('\n');
        const [text, html] = [...raw.matchAll(/Content-Transfer-Encoding: base64\n\n([A-Za-z0-9+/=\n]+)/g)].map((m) => Buffer.from(m[1].replace(/\n/g, ''), 'base64').toString('utf8'));
        const subject = ((raw.match(/^Subject: (.*)$/m) || [])[1] || '').replace(/=\?UTF-8\?B\?([^?]+)\?=/g, (_, b) => Buffer.from(b, 'base64').toString('utf8'));
        mails.push({ rcpt: cur.rcpt, raw, text: plat(text || ''), html: plat(html || ''), brut: html || '', subject: plat(subject) }); cur = { rcpt: [] }; say('250 OK'); continue;
      }
      const u = line.toUpperCase();
      if (u.startsWith('EHLO')) sock.write('250-test\r\n250-AUTH LOGIN PLAIN\r\n250 OK\r\n');
      else if (u === 'AUTH LOGIN') { cur.auth = 0; say('334 VXNlcm5hbWU6'); } else if (cur.auth === 0) { cur.auth = 1; say('334 UGFzc3dvcmQ6'); } else if (cur.auth === 1) { cur.auth = 2; say('235 OK'); }
      else if (u.startsWith('RCPT TO')) { if (boitePleine) say('452 boite pleine'); else { cur.rcpt.push(line.slice(8).replace(/[<>]/g, '')); say('250 OK'); } }
      else if (u === 'DATA') { inData = true; cur.data = []; say('354 go'); } else if (u === 'QUIT') { say('221 bye'); sock.end(); } else say('250 OK');
    }
  });
});
await new Promise((r) => { smtp.listen(2525, '127.0.0.1', r); });
const waitMail = async (pred, what) => {
  for (let i = 0; i < 80; i++) { const m = mails.find(pred); if (m) return m; await new Promise((r) => { setTimeout(r, 100); }); }
  throw new Error(`e-mail non reçu : ${what}`);
};

// ------------------------------------------------------------------ installation, connexion, e-mail
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
const watch = (p, tag) => {
  p.on('pageerror', (e) => errors.push(`${tag} pageerror: ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error' && !/status of (400|401|404|409)|net::ERR_PROXY/.test(m.text())) /* photos du catalogue : pas de réseau ici */ errors.push(`${tag} console: ${m.text()}`); });
};
const page = await ctx.newPage(); watch(page, 'admin'); page.setDefaultTimeout(10000);
const cdp = await ctx.newCDPSession(page);
await cdp.send('WebAuthn.enable');
await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
await page.goto(ADMIN); await page.waitForSelector('#code', { timeout: 60000 }); // première visite : la base se crée et la liste des 35 000 communes se prépare (3,5 s, bien plus quand toutes les suites démarrent ensemble)
await page.fill('#code', 'TEST-CODE-1234'); await page.fill('#pw', PASSWORD); await page.fill('#pw2', PASSWORD);
await page.click('button:has-text("Continuer")');
await page.waitForSelector('text=Vos codes de secours'); await page.click('#next'); await page.click('#go');
await page.waitForSelector('#topbar:not([hidden])');
/** Appel de l'API depuis la page : `ko` = message d'erreur attendu. */
const appel = (p, action, params = {}) => p.evaluate(async ([a, d]) => {
  const r = await fetch(`${window.location.pathname.replace(/(gestion-test|devis)\/$/, '')}api.php?a=${a}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CRX': '1' }, body: JSON.stringify(d) });
  return { code: r.status, ...(await r.json()) };
}, [action, params]);
const api = async (action, params) => { const r = await appel(page, action, params); assert.equal(r.ok, true, `${action} : ${JSON.stringify(r.data)}`); return r.data; };
const refus = async (re, action, params, p = page) => { const r = await appel(p, action, params); assert.equal(r.ok, false, `${action} aurait dû être refusé`); assert.match(String(r.data), re); return r; };
await api('settings_save', { data: { ...(await api('settings_get')), emailNotification: 'louis@example.org', telephone: '01 02 03 04 05', email: 'contact@creanyx.test' } });
await api('mail_save', { smtp: { host: '127.0.0.1', port: 2525, secure: 'none', user: 'contact@creanyx.test', pass: 'mdp-boite-mail' } });
step('installation, connexion et e-mail configurés');

// ------------------------------------------------------------------ serveur : brouillon, numéro, total
const fete = { titre: 'Les Lanternes du Test', nature: 'spectacle', genre: 'Déambulation', intervenants: 'Compagnie Secrète', description: 'Six personnages lumineux.', offerId: '' };
const donnees = (x = {}) => ({
  org: { type: 'public', nom: 'Mairie de Testville', representant: 'Camille Durand', qualite: 'Adjointe', email: 'mairie@testville.test', telephone: '', adresse: '1 place de la Mairie', cp: '91000', ville: 'Testville', siret: '', segment: 'mairie' },
  presta: fete, repr: { dates: [jour(200)], lieuNom: 'Place du marché', lieuAdresse: 'Testville', nbRepresentations: 2, horaires: '21 h', duree: '1 heure', sono: 'creanyx', lumiere: 'na' },
  vhr: { transport: 'inclus', repas: 'organisateur', hebergement: 'na', precisions: '' },
  lignes: [{ titre: 'Les Lanternes du Test', detail: '2 passages', qte: 1, pu: 1250.5 }, { titre: 'Frais de route', detail: '', qte: 2, pu: 100 }, { titre: 'Remise', detail: '', qte: 1, pu: -50.25 }, { titre: '', detail: '', qte: '', pu: '' }],
  valable: jour(30), paiement: 'Aucun acompte : vous réglez après la représentation.', note: 'Prévoir une prise 16 A.', ...x });
const an = new Date().toLocaleDateString('fr-FR', { year: 'numeric', timeZone: 'Europe/Paris' });
let q1 = await api('quote_save', { data: donnees(), total: 1 });
assert.equal(q1.number, `D-${an}-001`); assert.equal(q1.total, 1400.25); assert.equal(q1.data.lignes.length, 3); assert.equal(q1.status, 'brouillon');
const jeton = (q) => q.url.split('#')[1];
assert.ok(jeton(q1).length >= 32 && q1.url === `${ROOT}devis/#${jeton(q1)}`, q1.url);
q1 = await api('quote_save', { id: q1.id, data: donnees({ note: 'Prise 16 A à prévoir.' }) });
assert.equal(q1.number, `D-${an}-001`); assert.equal(q1.data.note, 'Prise 16 A à prévoir.');
const q2 = await api('quote_save', { data: donnees() });
assert.equal(q2.number, `D-${an}-002`);
await refus(/Quantité ou prix/, 'quote_save', { data: donnees({ lignes: [{ titre: 'x', qte: 1, pu: 'mille' }] }) });
await refus(/invalide/, 'quote_save', { data: 'texte' });
assert.equal((await api('quotes_list')).length, 2, 'un refus ne laisse aucun devis derrière lui');
step('brouillons numérotés, total recalculé par le serveur, nombres vérifiés');

// ------------------------------------------------------------------ serveur : envoi
const visiteur = await browser.newContext(); const client = await visiteur.newPage(); watch(client, 'client');
await client.goto(`${ROOT}devis/`);
const vue = async (q, extra = {}) => (await appel(client, 'devis_get', { token: jeton(q), ...extra })).data;
assert.deepEqual([(await vue(q1)).status, (await vue(q1)).data], ['brouillon', undefined], 'un brouillon ne montre rien au client');
for (const [re, x] of [[/nom du client/, { org: { ...donnees().org, nom: ' ' } }], [/spectacle/, { presta: { ...fete, titre: '' } }], [/libellé/, { lignes: [{ titre: '', detail: 'x', qte: 1, pu: 10 }] }], [/libellé/, { lignes: [{ titre: 'x', qte: '', pu: 10 }] }],
  [/supérieur à zéro/, { lignes: [] }], [/validité/, { valable: jour(-2) }], [/adresse e-mail/, { org: { ...donnees().org, email: '' } }]]) {
  await api('quote_save', { id: q2.id, data: donnees(x) }); await refus(re, 'quote_send', { id: q2.id, email: true });
}
await api('quote_save', { id: q2.id, data: donnees() });
boitePleine = true;
await refus(/n'est pas parti.*brouillon/s, 'quote_send', { id: q2.id, email: true });
boitePleine = false;
assert.equal((await api('quote_get', { id: q2.id })).status, 'brouillon', 'e-mail refusé : le devis reste en brouillon');
q1 = await api('quote_send', { id: q1.id, email: true, copy: true });
assert.equal(q1.status, 'envoye'); assert.ok(q1.emailed_at);
const m1 = await waitMail((m) => m.rcpt.includes('mairie@testville.test'), 'devis');
assert.match(m1.subject, /^Votre devis CREANYX : Les Lanternes du Test, /);
assert.match(m1.text, /Bonjour Camille Durand,/); assert.match(m1.text, /1 400,25 €, valable jusqu'au .*\. Aucun acompte : vous réglez après la représentation\./); assert.ok(m1.text.includes(q1.url)); assert.ok(m1.html.includes(`href="${q1.url}"`));
assert.ok(m1.html.indexOf(q1.url) < m1.html.indexOf('Bien cordialement'), 'le bouton prend la place du lien, avant la signature'); assert.equal(m1.html.split(q1.url).length, 2, 'un seul lien');
assert.doesNotMatch(m1.brut, / [?!:;»€]|« /, 'aucun signe seul en début de ligne'); assert.match(m1.html, /SASU CREANYX – Le Clos Havard, 56800 Ploërmel/);
assert.ok(m1.rcpt.includes('contact@creanyx.test'), 'copie cachée'); assert.ok(!/bcc/i.test(m1.raw));
await refus(/déjà parti/, 'quote_save', { id: q1.id, data: donnees() });
await refus(/Annulez d'abord/, 'quote_delete', { id: q1.id });
const v1 = await vue(q1, { apercu: true });
assert.equal(v1.total, 1400.25); assert.equal(v1.data.presta.titre, 'Les Lanternes du Test');
assert.ok(!/Secrète|segment|intervenants|campaign|reminders|lead_id/.test(JSON.stringify(v1)), 'ni la compagnie, ni les données internes');
assert.equal((await api('quote_get', { id: q1.id })).views, 0, "l'aperçu de Louis ne compte pas");
await vue(q1); await vue(q1);
assert.equal((await api('quote_get', { id: q1.id })).views, 1, 'une ouverture par heure au plus');
step('envoi contrôlé, e-mail et copie cachée, vue du client sans donnée interne');

// ------------------------------------------------------------------ serveur : relances à 3 puis 10 jours
const recule = (id, col, jours) => sql(`UPDATE quotes SET ${col} = strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-${jours} days') WHERE id = '${id}'`);
const relance = () => php('devis_reminders()');
const parti = (n) => mails.filter((m) => m.rcpt.includes('mairie@testville.test')).length === n;
assert.deepEqual(await relance(), { sent: 0, failed: 0 });
recule(q1.id, 'emailed_at', 2.9); assert.equal((await relance()).sent, 0, 'pas avant 3 jours');
recule(q1.id, 'emailed_at', 4); recule(q1.id, 'sent_at', 4); assert.equal((await relance()).sent, 1);
const r1 = mails.at(-1); assert.match(r1.subject, /^Votre devis pour « Les Lanternes du Test »$/); assert.match(r1.text, /Avez-vous pu regarder le devis/); assert.match(r1.text, /Si vous m'avez déjà répondu/); assert.ok(r1.text.includes(q1.url));
assert.equal((await relance()).sent, 0, 'une seule fois');
recule(q1.id, 'last_reminder_at', 6.9); assert.equal((await relance()).sent, 0, 'pas avant 10 jours');
recule(q1.id, 'last_reminder_at', 8); assert.equal((await relance()).sent, 1);
assert.match(mails.at(-1).subject, /^Dernier message/); assert.match(mails.at(-1).text, /je ne peux pas garder la date tant que je n'ai pas votre accord/); assert.ok(!/option/i.test(mails.at(-1).text + r1.text + m1.text), 'jamais « option »');
recule(q1.id, 'last_reminder_at', 30); assert.equal((await relance()).sent, 0, 'jamais plus de deux'); assert.ok(parti(3));
// 3 puis 10 jours exactement ; due la nuit, la relance attend 8 h, heure de Paris.
const prochaine = async (emailed, reminders = 0, last = null) => { const at = await php(`devis_next_reminder(['status' => 'envoye', 'expires_on' => null, 'event_date' => null, 'replied_at' => null, 'emailed_at' => '${emailed}', 'reminders' => ${reminders}, 'last_reminder_at' => ${last ? `'${last}'` : 'null'}])`); return at && new Date(at * 1000).toISOString().slice(0, 16); };
assert.deepEqual([await prochaine('2027-01-04T10:00:00Z'), await prochaine('2027-01-04T10:00:00Z', 1, '2027-01-07T10:00:00Z'), await prochaine('2027-01-04T21:30:00Z'), await prochaine('2027-01-04T04:30:00Z'), await prochaine('2027-01-04T10:00:00Z', 2, '2027-01-14T10:00:00Z')],
  ['2027-01-07T10:00', '2027-01-14T10:00', '2027-01-08T07:00', '2027-01-07T07:00', null]);
// Rien ne part quand le client a répondu, quand la date ou la validité est passée, ou si les relances sont coupées.
const remet = () => sql(`UPDATE quotes SET reminders = 0, last_reminder_at = NULL, replied_at = NULL, emailed_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-4 days') WHERE id = '${q1.id}'`);
remet(); await api('quote_mark', { id: q1.id, what: 'repondu' }); assert.equal((await relance()).sent, 0, 'il a répondu');
await api('quote_mark', { id: q1.id, what: 'relancer' }); assert.ok((await api('quote_get', { id: q1.id })).next_reminder, 'relances reprises');
sql(`UPDATE quotes SET event_date = '${jour(-3)}' WHERE id = '${q1.id}'`); assert.equal((await relance()).sent, 0, 'date passée'); sql(`UPDATE quotes SET event_date = '${jour(200)}' WHERE id = '${q1.id}'`);
sql(`UPDATE quotes SET expires_on = '${jour(-3)}' WHERE id = '${q1.id}'`); assert.equal((await relance()).sent, 0, 'devis expiré');
assert.equal((await vue(q1)).status, 'expire'); await refus(/plus valable/, 'devis_accept', { token: jeton(q1), version: 1, name: 'Camille Durand', agree: true }, client);
sql(`UPDATE quotes SET expires_on = '${jour(30)}' WHERE id = '${q1.id}'`);
await php("meta_set('reminders', json_encode(['actif' => false]))"); assert.equal((await relance()).sent, 0, 'relances coupées dans les réglages'); await php("meta_set('reminders', null)");
step('relances à 3 puis 10 jours, deux au plus, arrêtées dès la réponse');

// ------------------------------------------------------------------ serveur : question, modification, acceptation, refus
await refus(/Écrivez/, 'devis_question', { token: jeton(q1), message: ' ' }, client);
await appel(client, 'devis_question', { token: jeton(q1), message: 'Peut-on commencer à 22 h ?' });
assert.match((await waitMail((m) => /Question sur un devis/.test(m.subject), 'question')).text, /Peut-on commencer à 22 h \?/);
let g = await api('quote_get', { id: q1.id }); assert.equal(g.questions.length, 1); assert.ok(g.replied_at); assert.equal(g.next_reminder, null, 'une question arrête les relances');
g = await api('quote_mark', { id: q1.id, what: 'traite' }); assert.equal(g.questions.length, 0); assert.equal(g.messages.length, 1);
g = await api('quote_reopen', { id: q1.id }); assert.deepEqual([g.status, g.version, g.number], ['brouillon', 2, `D-${an}-001`]);
await refus(/plus valable/, 'devis_accept', { token: jeton(q1), version: 1, name: 'Camille Durand', agree: true }, client);
await api('quote_save', { id: q1.id, data: donnees({ lignes: [{ titre: 'Les Lanternes du Test', detail: '', qte: 1, pu: 1500 }] }) }); await api('quote_send', { id: q1.id, email: true });
await refus(/a changé/, 'devis_accept', { token: jeton(q1), version: 1, name: 'Camille Durand', agree: true }, client);
await refus(/nom/, 'devis_accept', { token: jeton(q1), version: 2, name: '', agree: true }, client);
await refus(/Cochez/, 'devis_accept', { token: jeton(q1), version: 2, name: 'Camille Durand' }, client);
const ok = await appel(client, 'devis_accept', { token: jeton(q1), version: 2, name: 'Camille Durand', quality: 'Adjointe', agree: true });
assert.deepEqual([ok.data.status, ok.data.signer.name], ['accepte', 'Camille Durand']); assert.ok(!('ip' in ok.data.signer));
assert.match((await waitMail((m) => /^Devis accepté – Mairie de Testville/.test(m.subject), 'avis à Louis')).text, /Camille Durand \(Adjointe\) vient d'accepter/);
assert.match((await waitMail((m) => /^Votre accord est bien enregistré/.test(m.subject), 'confirmation')).text, /Votre accord pour « Les Lanternes du Test », prévu le .* \d{4}, est bien enregistré : 1 500 €\./);
await refus(/plus valable/, 'devis_accept', { token: jeton(q1), version: 2, name: 'Autre Personne', agree: true }, client);
await refus(/repris/, 'quote_reopen', { id: q1.id });
assert.throws(() => sql(`UPDATE quotes SET total = 1 WHERE id = '${q1.id}'`), /ne peut pas/);
const sig = sql(`SELECT signer_name, signer_quality, signer_ip, signer_ua FROM quotes WHERE id = '${q1.id}'`)[0]; assert.ok(sig.signer_ip && sig.signer_ua); assert.equal(sig.signer_quality, 'Adjointe');
await api('quote_send', { id: q2.id, email: false }); assert.equal((await api('quote_get', { id: q2.id })).next_reminder, null, 'lien transmis à la main : aucune relance automatique');
await appel(client, 'devis_refuse', { token: jeton(q2), version: 1, reason: 'Budget voté autrement' });
g = await api('quote_get', { id: q2.id }); assert.deepEqual([g.status, g.reason], ['refuse', 'Budget voté autrement']);
for (const t of ['', 'court', 'x'.repeat(32)]) assert.ok([null, 'Lien invalide.'].includes((await appel(client, 'devis_get', { token: t })).data));
await api('quote_delete', { id: q2.id }); await refus(/introuvable/, 'quote_get', { id: q2.id });
const q3 = await api('quote_save', { data: donnees() }); assert.equal(q3.number, `D-${an}-003`, 'un numéro déjà envoyé à un client ne sert jamais deux fois');
const envois = await Promise.all([1, 2].map(() => appel(page, 'quote_send', { id: q3.id, email: true }))); assert.equal(envois.filter((r) => r.ok).length, 1, 'un double clic envoie un seul e-mail');
await api('quote_mark', { id: q3.id, what: 'annule' }); await refus(/plus disponible/, 'devis_question', { token: jeton(q3), message: 'Bonjour ?' }, client); await api('quote_delete', { id: q3.id });
step('question, nouvelle version, acceptation figée avec preuve, refus');

// ------------------------------------------------------------------ page du client, sur téléphone
const tel = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true }); const mob = await tel.newPage(); watch(mob, 'téléphone');
const envoye = async (x = {}) => { const q = await api('quote_save', { data: donnees(x) }); return api('quote_send', { id: q.id, email: false }); };
const ouvre = async (q, params = '') => { await mob.goto('about:blank'); await mob.goto(q.url.replace('#', `${params}#`)); await mob.waitForSelector('.dv, .sign-card'); };
const large = () => mob.evaluate(() => document.documentElement.scrollWidth - innerWidth);
const q4 = await envoye();
await ouvre(q4);
let vu = plat(await mob.innerText('main'));
for (const t of ['Les Lanternes du Test', 'Place du marché, Testville', '1 400,25 €', '2 × 100,00 €', '-50,25 €', 'Compris dans le prix', 'À votre charge', 'TVA non applicable', 'Mairie de Testville', 'Prévoir une prise 16 A.']) assert.ok(vu.includes(t), `page du client : ${t}`);
assert.ok(!/Secrète/.test(await mob.content()), 'la compagnie ne figure nulle part'); assert.ok(await large() <= 0);
assert.ok(!(await mob.evaluate(() => performance.getEntriesByType('resource').some((r) => /pdfmake|vfs_fonts/.test(r.name)))), "l'outil de PDF ne se charge qu'à la demande");
await mob.screenshot({ path: `${OUT}/client-devis.png`, fullPage: true });
const [dl] = await Promise.all([mob.waitForEvent('download'), mob.click('[data-act=pdf]')]); await dl.saveAs(`${OUT}/devis.pdf`);
assert.match(dl.suggestedFilename(), /^Devis_D_\d{4}_\d{3}_Mairie_de_Testville\.pdf$/);
const pdf = pdfText(`${OUT}/devis.pdf`); for (const t of ['Bon pour accord', '1 400,25 €', q4.number, 'Prévoir une prise 16 A.']) assert.ok(pdf.includes(t), `PDF : ${t}`); assert.ok(!/Secrète/.test(pdf));
await mob.click('[data-act=oui]'); assert.equal(await mob.inputValue('[name=name]'), 'Camille Durand');
await mob.keyboard.press('Escape'); assert.equal(await mob.locator('.modal').count(), 0); assert.equal(await mob.evaluate(() => document.activeElement.dataset.act), 'oui', 'le clavier revient au bouton');
await mob.click('[data-act=question]'); await mob.fill('[name=message]', 'Avez-vous une solution en cas de pluie ?'); await mob.click('.modal [type=submit]'); await mob.waitForSelector('text=Votre question est envoyée');
await mob.click('[data-act=oui]'); await mob.click('.modal [type=submit]'); assert.equal((await api('quote_get', { id: q4.id })).status, 'envoye', 'sans la case cochée, rien ne part');
await mob.check('[name=agree]'); await mob.screenshot({ path: `${OUT}/client-accord.png` }); await mob.click('.modal [type=submit]'); await mob.waitForSelector('text=Votre accord est enregistré');
assert.equal(await mob.locator('[data-act=oui], [data-act=non]').count(), 0); assert.match(plat(await mob.innerText('.dv-total')), /Accepté en ligne le .* par Camille Durand, Adjointe/);
const q5 = await envoye(); await ouvre(q5, '?apercu'); await mob.click('[data-act=oui]'); await mob.check('[name=agree]'); await mob.click('.modal [type=submit]'); await mob.waitForSelector('.toast');
assert.deepEqual([(await api('quote_get', { id: q5.id })).status, (await api('quote_get', { id: q5.id })).views], ['envoye', 0], "l'aperçu ne répond pas à la place du client");
await ouvre(q5); await mob.click('[data-act=non]'); await mob.fill('[name=reason]', 'Projet reporté'); await mob.click('.modal [type=submit]'); await mob.waitForSelector("text=Vous n'avez pas donné suite"); assert.equal((await api('quote_get', { id: q5.id })).reason, 'Projet reporté');
const q6 = await envoye(); sql(`UPDATE quotes SET expires_on = '${jour(-2)}' WHERE id = '${q6.id}'`); await ouvre(q6); await mob.waitForSelector("text=Ce devis était valable jusqu'au"); assert.equal(await mob.locator('[data-act=oui]').count(), 0); assert.equal(await mob.locator('[data-act=question]').count(), 1);
await api('quote_reopen', { id: q6.id }); await ouvre(q6); await mob.waitForSelector('text=en cours de modification');
await ouvre({ url: `${ROOT}devis/#abc` }); await mob.waitForSelector('text=Lien incomplet'); await ouvre({ url: `${ROOT}devis/#${'x'.repeat(32)}` }); await mob.waitForSelector('text=Devis introuvable');
for (const q of [q5, q6]) await api('quote_delete', { id: q.id });
step('page du client : lire, télécharger, demander, accepter, refuser');

// ------------------------------------------------------------------ écran de saisie : de la demande du site au contrat
const spectacle = async (title, extra, fields) => { const o = await api('offer_save', { title, kind: 'spectacle', summary: 'Résumé.', categories: ['Déambulation'], extra }); await api('site_offer_save', { id: o.id, fields }); return o; };
const lanternes = await spectacle('Les Lanternes du Test', { duree: '45 minutes', intervenants: 'Compagnie Secrète', sono: 'na' }, { accroche: 'Six personnages lumineux traversent la fête.', prix1: 900 });
const tambours = await spectacle('Tambours et compagnie', { duree: '1 heure', intervenants: 'Compagnie Cachée' }, { accroche: 'La fanfare qui réveille la rue.', prix1: 550 });
const demande = (id, payload, x = {}) => {
  const l = { id, offer_id: lanternes.id, org: 'Commune de Testville', name: 'Camille Durand', email: 'fetes@testville.test', phone: '06 39 98 00 01', event_date: jour(120), place: 'Testville (91)', message: "L'an dernier, il pleuvait.", created_at: new Date().toISOString(), ip: '', source: 'devis', campaign: 'juillet-communes', payload: JSON.stringify(payload), ...x };
  sql(`INSERT INTO leads(${Object.keys(l).join(', ')}) VALUES(${Object.values(l).map((v) => (v === null ? 'NULL' : `'${String(v).replace(/'/g, "''")}'`)).join(', ')})`);
};
const estimation = { lignes: [
  { id: lanternes.id, titre: 'Les Lanternes du Test', reps: 2, jours: 2, prix: 3000, voyage: 120.4, repas: 80, hebergement: null, distance: 60 },
  { id: tambours.id, titre: 'Tambours et compagnie', reps: 1, jours: 2, prix: 1100, voyage: 60.3, repas: 40, hebergement: 150, distance: 60 }],
commune: { nom: 'Testville', cp: '91000', dep: '91' }, bas: 4550, haut: 5230, complet: true, manque: [], tva: '' };
demande('L1', { type: 'devis', structure: 'commune', jours: 2, repasFournis: false, hebergementFourni: false, commune: { code: '91999', ...estimation.commune }, estimation, lieuPrecis: 'Parc du château', horaires: '21 h' });
const val = (path, p = page) => p.inputValue(`#form [data-path="${path}"]:not([type=radio])`);
const enregistre = async () => { await page.waitForFunction(() => /^Enregistré/.test(document.querySelector('#saveState')?.textContent)); };
const total = async () => plat(await page.innerText('#total'));
await page.goto(`${ADMIN}#/affaires/contact`); await page.click('[data-devis="L1"]'); await page.waitForSelector('#form [data-path="lignes.2.pu"]');
const saisi = {};
for (const k of ['org.nom', 'org.representant', 'org.email', 'org.telephone', 'org.ville', 'presta.titre', 'repr.lieuNom', 'repr.lieuAdresse', 'repr.horaires', 'repr.nbRepresentations', 'repr.duree', 'vhr.hebergement', 'lignes.0.titre', 'lignes.0.detail', 'lignes.0.pu', 'lignes.1.detail', 'lignes.1.pu', 'lignes.2.titre', 'lignes.2.pu', 'valable']) saisi[k] = await val(k);
assert.deepEqual(saisi, { 'org.nom': 'Commune de Testville', 'org.representant': 'Camille Durand', 'org.email': 'fetes@testville.test', 'org.telephone': '06 39 98 00 01', 'org.ville': 'Testville',
  'presta.titre': 'Les Lanternes du Test + Tambours et compagnie', 'repr.lieuNom': 'Parc du château', 'repr.lieuAdresse': '91000 Testville', 'repr.horaires': '21 h', 'repr.nbRepresentations': '6', 'repr.duree': '45 minutes ; Tambours et compagnie : 1 heure', 'vhr.hebergement': 'inclus',
  'lignes.0.titre': 'Les Lanternes du Test', 'lignes.0.detail': '2 représentations par jour, 2 jours', 'lignes.0.pu': '3000', 'lignes.1.detail': '1 représentation par jour, 2 jours', 'lignes.1.pu': '1100', 'lignes.2.titre': 'Frais de route, repas et hébergement', 'lignes.2.pu': '451', valable: jour(30) });
assert.ok(await page.isChecked('[data-path="org.type"][value="public"]')); assert.deepEqual(await page.$$eval('#dates input', (l) => l.map((x) => x.value)), [jour(120), jour(121)]);
assert.equal(await total(), '4 551,00 €'); const demandeVue = plat(await page.innerText('.demande')); assert.match(demandeVue, /L'an dernier, il pleuvait\./, 'la demande reste sous les yeux'); assert.match(demandeVue, /Les Lanternes du Test : 2 représentations par jour, 2 jours/); assert.match(demandeVue, /4 550 € à 5 230 €/);
const apercuTexte = plat(await page.innerText('#preview')); assert.match(apercuTexte, /Six personnages lumineux/); assert.match(apercuTexte, /réveille la rue/); assert.ok(!/Secrète|Cachée|pleuvait/.test(await page.innerHTML('#preview')), "l'aperçu ne montre ni les compagnies ni le message du client");
assert.equal((await api('leads_list')).find((l) => l.id === 'L1').handled, 1, 'la demande quitte la liste à traiter'); await page.screenshot({ path: `${OUT}/devis-saisie.png` });
await page.fill('[data-path="lignes.0.pu"]', '2800'); assert.equal(await total(), '4 351,00 €'); await enregistre();
await page.reload(); await page.waitForSelector('#form [data-path="lignes.0.pu"]'); assert.equal(await val('lignes.0.pu'), '2800', 'enregistré tout seul');
await page.click('#addLigne'); await page.fill('[data-path="lignes.3.titre"]', 'Remise fidélité'); await page.fill('[data-path="lignes.3.pu"]', '-51'); assert.equal(await total(), '4 300,00 €');
await page.click('#addLigne'); await page.click('[data-retire="4"]'); assert.equal(await page.locator('#lignes .ligne').count(), 4);
await page.click('summary:has-text("Client")'); await page.fill('[data-path="org.nom"]', ''); await page.click('#send'); await page.waitForSelector('.modal >> text=Indiquez le nom du client.'); await page.click('.modal [data-close]');
await page.fill('[data-path="org.nom"]', 'Commune de Testville'); await page.click('#send'); await page.waitForSelector('.modal [name=email]');
assert.equal(await page.inputValue('.modal [name=email]'), 'fetes@testville.test'); assert.match(plat(await page.inputValue('.modal [name=text]')), /Les Lanternes du Test \+ Tambours et compagnie.*4 300 €/s);
await page.fill('.modal [name=email]', 'mairie2@testville.test'); await page.click('.modal [type=submit]');
const m7 = await waitMail((m) => m.rcpt.includes('mairie2@testville.test'), 'devis envoyé depuis la saisie'); assert.match(m7.text, /4 300 €/);
await page.waitForSelector('#suivi'); const suivi = async () => plat(await page.innerText('#suivi'));
assert.match(await suivi(), /Envoyé le .*\. Pas encore ouvert\. Relance automatique le /);
await page.click('[data-mark=repondu]'); await page.waitForSelector('#suivi >> text=Relances arrêtées'); await page.click('[data-mark=relancer]'); await page.waitForSelector('#suivi >> text=Relance automatique le');
const id7 = page.url().split('/').pop(); assert.equal((await api('quote_get', { id: id7 })).campaign, 'juillet-communes', 'la campagne suit la demande');
await page.click('#modifier'); await page.click('.modal #ok'); await page.waitForSelector('#form'); assert.match(await page.innerText('h1'), /version 2/); assert.equal(await val('org.email'), 'mairie2@testville.test');
await page.click('#send'); await page.waitForSelector('.modal [name=text]'); assert.match(await page.inputValue('.modal [name=text]'), /nouvelle version de votre devis/); await page.click('.modal [data-lien]'); await page.waitForSelector('#suivi');
assert.match(await suivi(), /vous envoyez le lien vous-même/); const q7 = await api('quote_get', { id: id7 }); assert.equal(await page.inputValue('#suivi .linkbox input'), q7.url);
await appel(client, 'devis_question', { token: jeton(q7), message: 'Et sous la pluie ?' }); await page.reload(); await page.waitForSelector('#suivi >> text=Et sous la pluie ?'); await page.click('[data-mark=traite]'); await page.waitForFunction(() => !document.querySelector('[data-mark=traite]'));
await appel(client, 'devis_accept', { token: jeton(q7), version: 2, name: 'Camille Durand', quality: 'Adjointe', agree: true });
await page.reload(); await page.waitForSelector('#suivi >> text=/Accepté en ligne le .* par Camille Durand, Adjointe/'); await page.screenshot({ path: `${OUT}/devis-accepte.png` });
await page.click('#contrat'); await page.waitForSelector('#form [data-path="prix.montant"]', { state: 'attached' });
const contrat = {}; for (const k of ['org.nom', 'org.representant', 'org.qualite', 'presta.titre', 'presta.intervenants', 'prix.montant', 'repr.lieuNom', 'repr.nbRepresentations', 'vhr.hebergement']) contrat[k] = await val(k);
assert.deepEqual(contrat, { 'org.nom': 'Commune de Testville', 'org.representant': 'Camille Durand', 'org.qualite': 'Adjointe', 'presta.titre': 'Les Lanternes du Test + Tambours et compagnie', 'presta.intervenants': 'Compagnie Secrète, Compagnie Cachée', 'prix.montant': '4300', 'repr.lieuNom': 'Parc du château', 'repr.nbRepresentations': '6', 'vhr.hebergement': 'inclus' });
assert.ok((await val('clausesParticulieres')).startsWith(`Devis n° ${q7.number}, version 2, accepté le `)); assert.deepEqual(await page.$$eval('#dates input', (l) => l.map((x) => x.value)), [jour(120), jour(121)]);
const c7 = page.url().split('/').pop(); assert.equal((await api('quote_get', { id: id7 })).contract_id, c7);
await page.goto(`${ADMIN}#/devis/${id7}`); await page.waitForSelector('#suivi'); assert.equal(await page.getAttribute('#contrat', 'href'), `#/c/${c7}`, 'le devis mène à son contrat');
step('demande du site : devis pré-rempli, envoyé, modifié, accepté, contrat rempli sans rien recopier');

// demandes incomplètes : sans commune ni prix, venue d'un particulier, ou contact saisi à la main
demande('L2', { type: 'devis', structure: 'particulier', jours: 1, repasFournis: true, hebergementFourni: true, commune: { code: '' }, estimation: { lignes: [{ id: 'effacé', titre: 'Spectacle retiré', reps: 1, jours: 1, prix: null, voyage: null, repas: null, hebergement: null, distance: null }], commune: null, bas: null, haut: null, manque: ['tarif'], tva: '' }, lieuPrecis: '', horaires: '' }, { place: '', event_date: '', campaign: null });
const ouvreDemande = async (id) => { await page.goto(`${ADMIN}#/affaires/contact`); await page.click(`[data-devis="${id}"]`); await page.waitForSelector('#form [data-path="lignes.0.pu"]'); };
await ouvreDemande('L2'); assert.deepEqual([await val('presta.titre'), await val('lignes.0.pu'), await val('vhr.repas'), await page.locator('#lignes .ligne').count()], ['Spectacle retiré', '', 'organisateur', 1]); assert.match(plat(await page.innerText('.demande')), /particulier/i);
assert.match(plat(await page.innerText('main')), /médiateur de la consommation/);
await page.selectOption('#fromCatalogue', { label: 'Tambours et compagnie' }); assert.deepEqual([await val('presta.titre'), await val('lignes.1.titre'), await val('lignes.1.pu')], ['Spectacle retiré + Tambours et compagnie', 'Tambours et compagnie', '550']);
await enregistre(); await page.click('#send'); await page.waitForSelector('.modal >> text=/Spectacle retiré.* 0 €/'); await page.keyboard.press('Escape');
const l3 = await api('lead_add', { org: 'Camping du Test', name: 'Alix Martin', event_date: 'un samedi de juin' });
await ouvreDemande(l3.id); assert.deepEqual([await val('org.nom'), await val('repr.horaires'), await page.locator('#lignes .ligne').count()], ['Camping du Test', '', 1]); assert.match(plat(await page.innerText('.demande')), /un samedi de juin/);
// supprimer un brouillon remet la demande dans la liste
await page.click('#suppr'); await page.click('.modal #ok'); await page.waitForFunction(() => !window.location.hash.startsWith('#/devis/')); assert.equal((await api('leads_list')).find((l) => l.id === l3.id).handled, 0);
// téléphone : rien ne dépasse, l'aperçu s'ouvre et se ferme, la page reste défilable après un retour en arrière
await page.goto(`${ADMIN}#/devis/${id7}`); await page.waitForSelector('#suivi'); await ouvreDemande(l3.id);
for (const w of [320, 390]) { await page.setViewportSize({ width: w, height: 844 }); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `saisie du devis à ${w} px`); }
await page.screenshot({ path: `${OUT}/devis-saisie-390.png`, fullPage: true });
await page.click('#openPreview'); await page.waitForSelector('.preview-pane.open .dv'); await page.goBack(); await page.waitForFunction(() => window.location.hash.startsWith('#/affaires')); assert.equal(await page.evaluate(() => document.body.style.overflow), '', 'la page suivante défile');
await page.goto(`${ADMIN}#/devis/${id7}`); await page.waitForSelector('#suivi'); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'suivi du devis sur téléphone'); await page.screenshot({ path: `${OUT}/devis-suivi-390.png`, fullPage: true });
await page.setViewportSize({ width: 1280, height: 900 });
step('demandes incomplètes, contact saisi à la main, téléphone');

// ------------------------------------------------------------------ « Aujourd'hui » : une carte par affaire, un geste par carte
const piege = '<img src=x onerror="window.__xss=1">';
demande('L4', { type: 'devis', structure: 'association', jours: 1, repasFournis: true, hebergementFourni: true, commune: { code: '91999', ...estimation.commune }, estimation, lieuPrecis: '', horaires: '' }, { org: `Comité ${piege}`, created_at: new Date(Date.now() - 3 * 864e5).toISOString() });
demande('L5', { type: 'contact', sujet: 'autre', discipline: '', dates: '', video: '', budget: '', fin: '' }, { source: 'contact:autre', offer_id: null, org: '', name: 'Alix Martin', email: 'alix@exemple.test', phone: '', event_date: '', place: '', message: `Bonjour ${piege}`, campaign: null });
const q8 = await api('quote_send', { id: (await api('quote_save', { data: donnees({ org: { ...donnees().org, nom: 'Camping du Test' } }) })).id, email: true });
sql(`UPDATE quotes SET emailed_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-3 days', '+20 hours') WHERE id = '${q8.id}'`);
const accueil = async () => { await page.goto('about:blank'); await page.goto(`${ADMIN}#/`); await page.waitForFunction(() => document.querySelector('#titre')?.textContent); };
/** Titres des cartes du jour, dans l'ordre ; celles remises à plus tard n'y sont pas. */
const cartes = async () => (await page.$$eval('#actions .act', (l) => l.filter((x) => !x.closest('details')?.querySelector('summary').textContent.startsWith('Remises')).map((x) => x.querySelector('h2').textContent))).map(plat);
const carteDe = (titre) => page.locator('#actions .act', { has: page.locator(`h2:has-text("${titre}")`) });
await accueil();
let jourJ = await cartes(); assert.equal(await page.innerText('#titre'), `${jourJ.length} actions aujourd'hui`);
assert.deepEqual(jourJ.slice(0, 5).map((t) => t.split(' : ')[0]), ['Devis accepté avec une question', 'Contrat à envoyer', 'Devis accepté', 'Répondre à une demande du site', 'Répondre à un message du site'], jourJ.join('\n'));
for (const t of ['Devis à terminer : Commune de Testville', 'Devis à terminer : Camping du Test', 'Tâche automatique arrêtée']) assert.ok(jourJ.includes(t), `${t}\n${jourJ.join('\n')}`); assert.ok(jourJ.some((t) => /^Relance automatique (demain|aujourd'hui) : Camping du Test$/.test(t))); assert.ok(jourJ.some((t) => /documents à ajouter au coffre-fort$/.test(t)));
assert.equal(await page.locator('#actions img').count(), 0); assert.equal(await page.evaluate(() => window.__xss), undefined, 'un nom de client ne devient jamais du code');
assert.match(plat(await page.innerText('.arg')), /1 400,25 €\s*de devis en attente/); await page.screenshot({ path: `${OUT}/aujourdhui.png`, fullPage: true });
// « Plus tard » : la carte se range, le clavier passe à la suivante, un rechargement ne la ramène pas
await page.locator('#actions [data-tard]').first().focus(); await page.keyboard.press('Enter'); await page.waitForSelector('.toast >> text=/^Revient /');
assert.deepEqual(await cartes(), jourJ.slice(1)); assert.equal(await page.evaluate(() => document.activeElement === document.querySelector('#actions [data-tard]')), true); await page.waitForSelector('summary:has-text("Remises à plus tard (1)")');
await accueil(); assert.equal(await page.innerText('#titre'), `${jourJ.length - 1} actions aujourd'hui`);
await page.click('summary:has-text("Voir l")'); await page.click('[data-repondu]'); await page.waitForSelector('.toast >> text=Relances arrêtées'); await page.waitForFunction(() => !document.querySelector('[data-repondu]')); assert.ok((await api('quote_get', { id: q8.id })).replied_at);
await appel(client, 'devis_question', { token: jeton(q8), message: `Et la nuit ? ${piege}` }); await accueil(); assert.equal((await cartes())[0], 'Question sur un devis : Camping du Test'); assert.match(plat(await carteDe('Question sur un devis').innerText()), /Et la nuit \?/); assert.equal(await page.locator('#actions img').count(), 0);
await carteDe('Devis accepté').first().locator('[data-accepte]').click(); await page.waitForSelector('#form [data-path="prix.montant"]', { state: 'attached' }); assert.equal(await val('org.nom'), 'Mairie de Testville'); const c1 = page.url().split('/').pop();
await accueil(); assert.ok(!(await cartes()).some((t) => t.startsWith('Devis accepté')), 'une affaire passée au contrat change de carte'); assert.ok((await cartes()).includes('Contrat à envoyer : Mairie de Testville'));
await carteDe('Répondre à une demande du site').locator('[data-devis]').click(); await page.waitForSelector('#form [data-path="lignes.0.pu"]'); assert.equal(await val('org.nom'), `Comité ${piege}`);
await accueil(); const l6 = await api('lead_add', { org: 'Théâtre du Test' }); const revient = (h) => page.evaluate((n) => { const vrai = Date.now; Date.now = () => vrai() + n * 36e5; document.dispatchEvent(new Event('visibilitychange')); Date.now = vrai; }, h);
await revient(0.5); await page.waitForTimeout(300); assert.ok(!(await cartes()).some((t) => /Théâtre/.test(t)), 'revenu tout de suite : rien ne bouge');
await revient(2); await page.waitForSelector('#actions .act >> text=Recontacter le Théâtre du Test'); await api('lead_delete', { id: l6.id });
step("« Aujourd'hui » : cartes dans l'ordre, « Plus tard », relance arrêtée, contrat et devis en un geste");

// ------------------------------------------------------------------ « Affaires en cours », contact ajouté, recherche
const etapes = async () => plat(await page.innerText('.etapes')).split(/\s+/).join(' ');
await page.goto(`${ADMIN}#/affaires`); await page.waitForSelector('.etapes'); assert.equal(await etapes(), 'Contact 1 Devis 4 Accepté 1 Contrat 2'); assert.match(await page.innerText('.etapes [aria-current]'), /^Contact\s+1$/);
await page.waitForSelector('.act >> text=Faire un devis'); assert.equal(await page.getAttribute('.act .btn.gold', 'href'), 'mailto:alix%40exemple.test?subject=Votre%20message%20%C3%A0%20CREANYX');
await page.click('#neufContact'); await page.click('.modal .gold'); await page.waitForSelector('.modal .alert.err'); await page.fill('.modal [name=org]', 'École du Test'); await page.fill('.modal [name=phone]', '06 39 98 00 02'); await page.fill('.modal [name=event_date]', jour(90)); await page.click('.modal .gold');
await page.waitForSelector('.act:has-text("École du Test")'); assert.equal(await page.locator('.modal').count(), 0); assert.equal(await page.getAttribute('.act:has-text("École du Test") .duo a', 'href'), 'tel:0639980002'); assert.match(await page.innerText('.act:has-text("École du Test")'), /Contact ajouté aujourd'hui/);
await page.click('.act:has-text("École du Test") summary'); await page.click('.act:has-text("École du Test") label.check'); await page.waitForSelector('.etapes a:has-text("Contact 1")'); assert.equal(await etapes(), 'Contact 1 Devis 4 Accepté 1 Contrat 2');
await page.click('summary:has-text("Demandes traitées")'); await page.click('.act:has-text("École du Test") summary'); await page.click('.act:has-text("École du Test") [data-del]'); await page.click('.modal #ok'); await page.waitForFunction(() => !document.body.textContent.includes('École du Test'));
await page.click('.etapes a:has-text("Devis")'); await page.waitForSelector('.etapes [aria-current]:has-text("Devis")'); await page.waitForSelector('.act:has-text("Une question vous attend")'); await page.screenshot({ path: `${OUT}/affaires-devis.png`, fullPage: true });
await page.click('.etapes a:has-text("Accepté")'); await page.waitForSelector('.act [data-accepte]'); await page.click('.etapes a:has-text("Contrat")'); await page.waitForSelector(`.act a[href="#/c/${c1}"]`); assert.match(plat(await page.innerText('.somme')), /^5 800 € à faire signer/);
await page.click('[data-cherche]'); await page.fill('.modal input', 'lanternes VILLE'); await page.waitForSelector('.modal .rows a'); assert.ok(await page.locator('.modal .rows a:has-text("Contrat")').count()); await page.fill('.modal input', 'zzz'); await page.waitForSelector('.modal >> text=Rien trouvé'); await page.fill('.modal input', `D-${an}-001`); await page.click('.modal .rows a'); await page.waitForSelector('#suivi'); assert.equal(await page.locator('.modal').count(), 0, 'la fenêtre se ferme en changeant de page');
await page.goto(`${ADMIN}#/affaires/contact`); await page.waitForSelector('#neufContact'); await page.click('#neufContact'); await page.goBack(); await page.waitForSelector('#suivi'); assert.equal(await page.locator('.modal').count(), 0, 'un retour en arrière ferme la fenêtre');
step('affaires en cours : étapes et totaux, contact ajouté, traité puis supprimé, recherche');

// ------------------------------------------------------------------ ce que chaque courrier a rapporté
const visite = (path, ref, n, day = jour(0)) => sql(`INSERT INTO site_hits(day, path, ref, n) VALUES('${day}', '${path}', '${ref}', ${n})`);
visite('/feux-d-artifice/', 'campagne:pyro-14-juillet', 4); visite('/devis/', 'campagne:pyro-14-juillet', 1); visite('/devis/', 'campagne:pyro-14-juillet', 9, jour(-400)); visite('/', 'google.fr', 3);
await api('campaign_save', { action_id: 'pyro-14-juillet', sent_on: jour(0), envoyes: 2140, attente: true });
await page.goto(`${ADMIN}#/affaires/contact`); await page.click('#neufContact'); await page.waitForSelector('.modal [value=pyro-14-juillet]', { state: 'attached' });
assert.deepEqual((await page.$$eval('.modal [name=campaign] option', (l) => l.map((x) => x.value))).slice(0, 3), ['', 'juillet-communes', 'pyro-14-juillet'], 'les courriers partis en premier');
await page.fill('.modal [name=org]', 'Ville du Test'); await page.selectOption('.modal [name=campaign]', 'pyro-14-juillet'); await page.click('.modal .gold');
await page.click('.act:has-text("Ville du Test") summary'); await page.click('.act:has-text("Ville du Test") [data-contract]'); await page.waitForSelector('#form [data-path="prix.montant"]', { state: 'attached' }); const c8 = page.url().split('/').pop();
await page.goto('about:blank'); sql(`UPDATE contracts SET status = 'signe', data = json_set(data, '$.prix.montant', '2400') WHERE id = '${c8}'`); sql(`UPDATE contracts SET status = 'signe' WHERE id = '${c7}'`);
await page.goto(`${ADMIN}#/commercial`); await page.waitForSelector('.panel:has-text("Ce que vos courriers ont rapporté")'); const bilan = Object.fromEntries((await api('courriers')).map(({ code, titre, ...x }) => [code, x]));
assert.deepEqual(bilan['pyro-14-juillet'], { envoyes: 2140, visites: 5, demandes: 1, devis: 0, contrats: 1, montant: 2400 }, 'un an, sans les visites plus anciennes');
assert.deepEqual(bilan['juillet-communes'], { envoyes: 0, visites: 0, demandes: 2, devis: 1, contrats: 1, montant: 4300 }, 'devis accepté puis contrat signé ; un brouillon ne compte pas');
const rapport = plat(await page.innerText('.panel:has-text("Ce que vos courriers ont rapporté")'));
assert.match(rapport, /juillet-communes\s+2 demandes, 1 devis, 1 contrat signé : 4 300 €/); assert.match(rapport, /2 140 contacts, 5 visites, 1 demande, 1 contrat signé : 2 400 €/);
await page.locator('.panel:has-text("Ce que vos courriers ont rapporté")').screenshot({ path: `${OUT}/courriers.png` });
// un courrier peut mener à un espace programmateur au lieu du site : la visite, la demande et le clic vers le site comptent aussi
const espace = { token: (await api('showcase_save', { title: 'Espace du Test', offers: [lanternes.id], show_prices: true, advice_id: 'mairie-noel' })).url.split('#')[1] };
assert.match((await api('prog_get', espace)).offers[0].url, /\/spectacles\/[a-z-]+\/\?c=mairie-noel$/);
await api('prog_lead', { ...espace, name: 'Programmation du Test', email: 'prog@testville.test' });
const noel = (await api('courriers')).find((c) => c.code === 'mairie-noel');
assert.deepEqual([noel.visites, noel.demandes], [1, 1], 'espace programmateur compté comme le site');
assert.deepEqual((await api('semaine')).visites.map((v) => [v.code, v.day, +v.n]).sort(), [['mairie-noel', jour(0), 1], ['pyro-14-juillet', jour(0), 5]], 'visites par jour : de quoi cocher seul les envois partis');
step('résultat par courrier : visites, demandes, devis et contrats signés');

// ------------------------------------------------------------------ dossier d'une date : coût sur le devis, contrôle et facture sur le contrat signé
const interne = (t, id) => JSON.parse(sql(`SELECT interne FROM ${t} WHERE id = '${id}'`)[0].interne);
const ouvreDossier = async (hash, attend) => { await page.goto('about:blank'); await page.goto(`${ADMIN}#/${hash}`); await page.waitForSelector(attend, { state: 'attached' }); await page.$$eval('#dossier details', (l) => l.forEach((x) => { x.open = true; })); };
const dans = async (sel, re) => { await page.waitForFunction(([q, r]) => new RegExp(r).test(document.querySelector(q)?.innerText.replace(/[\u00a0\u202f]/g, ' ') || ''), [sel, re.source]); };
assert.equal(interne('contracts', c7).lignes.length, JSON.parse(sql(`SELECT data FROM quotes WHERE id = '${id7}'`)[0].data).lignes.length, 'les lignes du devis suivent dans le contrat');
await ouvreDossier(`devis/${id7}`, '#bilan table'); await dans('#bilan', /Calcul incomplet/);
await page.selectOption('[data-path="cout.personnes.0.emploi"]', { label: 'Artiste dramatique – rôle principal' }); assert.equal(await page.inputValue('[data-path="cout.personnes.0.brut"]'), '200.88', 'le minimum est proposé');
await page.fill('[data-path="cout.personnes.0.nb"]', '2'); await page.fill('[data-path="cout.personnes.0.cachets"]', '1'); for (const k of ['km', 'repas', 'nuits']) await page.fill(`[data-path="cout.${k}"]`, '');
await page.fill('[data-path="cout.autres"]', '100'); await dans('#bilan', /Coût de la date\s+742,82 €/);
await page.fill('[data-path="cout.personnes.0.brut"]', '150'); await dans('#personnes', /trop bas/); await page.locator('#cout').screenshot({ path: `${OUT}/cout.png` });
await page.waitForTimeout(900); assert.equal(interne('quotes', id7).cout.personnes[0].brut, 150, 'un devis accepté reste figé, son coût non');
assert.ok(!JSON.stringify(await api('devis_get', { token: sql(`SELECT token FROM quotes WHERE id = '${id7}'`)[0].token })).includes('interne'), 'le client ne reçoit rien du dossier');
for (const data of [{ autre: {} }, { cout: 'x' }, null, { cout: { x: 'x'.repeat(60001) } }]) await assert.rejects(api('interne_save', { table: 'contracts', id: c7, data }));
await assert.rejects(api('interne_save', { table: 'settings', id: '1', data: { cout: {} } })); await assert.rejects(api('interne_save', { table: 'contracts', id: 'inconnu', data: { cout: {} } }));
sql(`UPDATE contracts SET data = json_set(data, '$.repr.dates', json('["${jour(5)}"]')) WHERE id = '${c7}'`); await accueil();
assert.ok((await cartes()).some((t) => t.startsWith('Avant le spectacle')), 'contrôle annoncé 14 jours avant');
await ouvreDossier(`c/${c7}`, '#bilan table'); await dans('#controle', /Numéro d'objet reçu de France Travail\s+À faire/); await page.fill('[data-path="controle.objet"]', '99X0000'); await page.check('[data-path="controle.dpae"]');
await page.selectOption('[data-path="cout.qui"]', 'compagnie'); await dans('#controle', /Licence de la compagnie/); await page.fill('[data-path="cout.achat"]', '900'); await page.check('[data-path="controle.licence"]');
await dans('#controle', /en cours le jour du spectacle\s+Fait/); await page.locator('#facture').screenshot({ path: `${OUT}/facture.png` }); await page.locator('#controle').screenshot({ path: `${OUT}/controle.png` });
await page.waitForTimeout(900); assert.deepEqual([interne('contracts', c7).controle, interne('contracts', c7).cout.achat], [{ objet: '99X0000', dpae: true, licence: true }, 900]);
await accueil(); assert.ok(!(await cartes()).some((t) => t.startsWith('Avant le spectacle')), 'tout est prêt : la carte disparaît');
sql(`UPDATE contracts SET data = json_set(data, '$.repr.dates', json('["${jour(-3)}"]')) WHERE id = '${c7}'`); await accueil(); await page.click('.act:has-text("Facture à faire") [data-envoyee]');
await page.waitForFunction(() => !document.querySelector('#actions')?.innerText.includes('Facture à faire')); assert.equal(interne('contracts', c7).facture.envoyee, jour(0)); assert.equal(interne('contracts', c7).cout.achat, 900, 'le reste du dossier est intact');
await ouvreDossier(`c/${c7}`, '#facture form'); await dans('#facture', /Envoyée le .*Règlement attendu le/); await page.fill('[data-path="facture.payee"]', jour(0)); await dans('#etatFacture', /^Payée le/); await page.waitForTimeout(900); assert.equal(interne('contracts', c7).facture.payee, jour(0));
step("dossier d'une date : coût, contrôle avant spectacle, facture et paiement, rien côté client");

// ------------------------------------------------------------------ gagner plus : remerciement, communes proches, espace d'une compagnie
const annuaire = require('http').createServer((q, r) => { const c = [...new URL(q.url, 'http://x').searchParams.get('where').matchAll(/commune="(\w+)"/g)].map((m) => m[1]); r.setHeader('Content-Type', 'application/json'); r.end(JSON.stringify({ results: c.slice(0, 5).map((x) => ({ nom: 'Mairie', code_insee_commune: x, adresse_courriel: `mairie-${x}@testville.test` })) })); });
await new Promise((r) => { annuaire.listen(8798, '127.0.0.1', r); }); sql(`INSERT OR REPLACE INTO meta(k, v) VALUES('radar_test', '${JSON.stringify({ mairies: 'http://127.0.0.1:8798/' })}')`);
await accueil(); assert.ok((await cartes()).some((t) => t.startsWith('Remercier')), 'payée : il reste à remercier');
await ouvreDossier(`c/${c7}`, '#apres'); await page.$eval('#apres', (x) => { x.open = true; }); await dans('[data-merci]', /pas encore envoyé/); assert.match(await page.getAttribute('[data-envoi]', 'href'), /^mailto:.*body=Bonjour/);
await page.locator('#apres').screenshot({ path: `${OUT}/apres.png` }); await page.click('#apres [data-copie-msg]'); await dans('[data-merci]', /Remerciement envoyé le/); await page.waitForTimeout(900); assert.equal(interne('contracts', c7).apres.merci, jour(0));
await page.click('[data-an]'); await page.waitForSelector('#form [data-path="lignes.0.pu"]'); const suivant = JSON.parse(sql(`SELECT data FROM quotes ORDER BY rowid DESC LIMIT 1`)[0].data); assert.ok(suivant.repr.dates[0] > jour(330) && suivant.lignes.length, 'devis de l\'an prochain rempli');
await ouvreDossier(`c/${c7}`, '#apres'); await page.$eval('#apres', (x) => { x.open = true; }); await page.click('[data-article]'); await page.waitForFunction(() => location.hash.startsWith('#/site/page/actualites')); await page.waitForSelector('[name=date], input[type=date]', { state: 'attached' });
await page.goto(`${ADMIN}#/commercial/compagnies`); await page.fill('[data-form=""] [name=nom]', `Compagnie ${piege}`); await page.click('[data-form=""] button'); await page.waitForSelector('.linkbox input'); const lienCie = await page.inputValue('.linkbox input'); assert.match(lienCie, /\/compagnie\/#[\w-]{32}$/); await page.screenshot({ path: `${OUT}/compagnies.png`, fullPage: true });
await ouvreDossier(`c/${c7}`, '#compagnie'); await page.$eval('#compagnie', (x) => { x.open = true; }); await page.selectOption('[data-path="compagnie.id"]', { index: 1 }); await page.waitForTimeout(900); await accueil(); await page.click('.act:has-text("Part à verser") [data-versee]'); await page.waitForFunction(() => !document.querySelector('#actions')?.innerText.includes('Part à verser')); assert.equal(interne('contracts', c7).compagnie.verse, jour(0));
const pub = await browser.newContext({ viewport: { width: 360, height: 780 }, locale: 'fr-FR' }), cie = await pub.newPage(); cie.on('pageerror', (e) => errors.push(`compagnie : ${e.message}`)); await cie.goto(lienCie); await cie.waitForSelector('.sign-card table');
assert.match(plat(await cie.innerText('#root')), /Votre prix\s+900,00 €/); assert.equal(await cie.evaluate(() => document.documentElement.scrollWidth), 360);
await cie.click('form button'); await cie.waitForSelector('form .alert.err'); for (const [k, v] of Object.entries({ spectacle: 'Les Lanternes du Test', date: jour(60), org: 'Comité des fêtes du Test', place: 'Place du Test, 77000 Melun', prix: '1 500' })) await cie.fill(`form [name=${k}]`, v);
await cie.screenshot({ path: `${OUT}/compagnie.png`, fullPage: true }); await cie.click('form button'); await cie.waitForSelector('.alert.ok'); assert.match(await cie.innerText('#root'), /CREANYX prépare le contrat/);
await cie.goto('about:blank'); await cie.goto(`${lienCie.slice(0, -4)}zzzz`); await cie.waitForSelector('text=Ce lien ne marche plus'); await pub.close();
await accueil(); await page.click('.act:has-text("Contrat à faire pour Compagnie") a'); await page.click('.act:has-text("Comité des fêtes du Test") .duo [data-contract]'); await page.waitForSelector('#form [data-path="prix.montant"]', { state: 'attached' }); const c9 = page.url().split('/').pop();
await page.waitForTimeout(500); const d9 = JSON.parse(sql(`SELECT data FROM contracts WHERE id = '${c9}'`)[0].data); assert.deepEqual([d9.presta.titre, +d9.prix.montant, d9.repr.dates, d9.repr.lieuAdresse, interne('contracts', c9).compagnie.id.length], ['Les Lanternes du Test', 1500, [jour(60)], 'Place du Test, 77000 Melun', 36]);
await page.goto('about:blank'); sql(`UPDATE contracts SET status = 'signe' WHERE id = '${c9}'`); await accueil(); assert.ok((await cartes()).some((t) => t.startsWith('Une deuxième date près de')));
await ouvreDossier(`c/${c9}`, '#autour'); await page.$eval('#autour', (x) => { x.open = true; }); await page.click('[data-cherche-communes]'); await page.waitForSelector('.autour > div'); assert.equal(await page.locator('.autour a').count(), 5); await page.locator('#autour').screenshot({ path: `${OUT}/autour.png` });
{ const [f] = await Promise.all([page.waitForEvent('download'), page.click('[data-fichier]')]); assert.equal(fs.readFileSync(await f.path(), 'utf8').trim().split('\n').length, 6); } await page.waitForTimeout(900); assert.equal(interne('contracts', c9).autour.fait, jour(0)); annuaire.close();
step('gagner plus : remerciement, devis de l\'an prochain, article, communes proches, espace d\'une compagnie');

// ------------------------------------------------------------------ téléphone, au doigt : menu en bas, rien ne dépasse, rien sous 44 px
const doigt = await browser.newContext({ storageState: await ctx.storageState(), viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }); const petit = await doigt.newPage(); watch(petit, 'au doigt');
const ecrans = [['', '#actions .act'], ['affaires/contact', '.etapes'], ['affaires/devis', '.act'], ['affaires/contrat', '.act'], ['plus', '.item'], ['contrats', '#new'], [`devis/${id7}`, '#suivi'], [`c/${c7}`, '#facture'], ['catalogue', '.tabs'], ['commercial', '.tabs'], ['outils', '.tabs'], ['parametres', '.tabs'], ['site', '.tabs'],
  ...['commercial/contacts', 'commercial/mois', 'commercial/calendrier', 'commercial/clients', 'commercial/chances', 'commercial/espaces', 'outils/tarifs', 'outils/marches', 'outils/pyro', 'site/prestations', 'site/statistiques', 'site/reglages', 'parametres/documents'].map((r) => [r, '.tabs'])];
const ecarts = [];
for (const [route, attend] of ecrans) {
  await petit.goto('about:blank'); await petit.goto(`${ADMIN}#/${route}`); await petit.waitForSelector(attend); await petit.waitForTimeout(150); if (/^(c|devis)\//.test(route)) { await petit.waitForSelector('#bilan', { state: 'attached' }); await petit.$$eval('#dossier details', (l) => l.forEach((x) => { x.open = true; })); }
  assert.deepEqual([await petit.isVisible('.topbar'), await petit.isVisible('.onglets'), await petit.locator('.onglets [aria-current]').count()], [false, !(await petit.locator('.actionbar').count()), 1], `menu du bas : ${route}`);
  for (const width of [320, 360, 375, 390, 430]) {
    await petit.setViewportSize({ width, height: 844 }); const l = await petit.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)); if (l > width) ecarts.push(`${route || 'accueil'} à ${width} px : ${l}`);
  }
  await petit.setViewportSize({ width: 390, height: 844 });
  ecarts.push(...await petit.evaluate((r) => [...document.querySelectorAll('button, .btn, summary, .onglets a, .etapes a, .tabs a, .seg span, label.check, .rows > a, select, input:not([type=checkbox]):not([type=radio]):not([type=file])')].filter((x) => x.checkVisibility() && x.offsetWidth && x.getBoundingClientRect().height < 43.5).map((x) => `${r || 'accueil'} : ${x.tagName} « ${x.textContent.trim().slice(0, 30)} » ${Math.round(x.getBoundingClientRect().height)} px`), route));
  // sans cadre, deux cartes qui se touchent n'en font plus qu'une
  ecarts.push(...await petit.evaluate((r) => { const f = '.card, .item, .panel, .act'; return [...document.querySelectorAll(f)].filter((x) => x.checkVisibility() && !x.parentElement.closest('.card-body') && x.nextElementSibling?.matches(f) && x.nextElementSibling.getBoundingClientRect().top - x.getBoundingClientRect().bottom < 6)
    .map((x) => `${r || 'accueil'} : cartes collées après « ${x.textContent.trim().slice(0, 30)} »`); }, route));
  if (['', 'affaires/devis', 'plus'].includes(route)) await petit.screenshot({ path: `${OUT}/tel-${route.replace('/', '-') || 'aujourdhui'}.png` });
}
assert.deepEqual(ecarts, []);
await petit.goto(`${ADMIN}#/c/${c1}`); await petit.waitForSelector('.actionbar'); await petit.waitForFunction(() => document.body.classList.contains('plein')); assert.ok(await petit.isHidden('.onglets'), "dans l'éditeur, ses boutons prennent la place du menu"); await petit.goBack(); await petit.waitForSelector('.onglets >> visible=true');
await petit.click('.onglets a:has-text("Plus")'); await petit.click('.item:has-text("Outils")'); await petit.waitForSelector('.tabs'); assert.equal(await petit.innerText('.onglets [aria-current]'), 'Plus');
step('téléphone : menu du bas, 320 à 430 px sans débordement, boutons de 44 px');

await browser.close(); smtp.close();
assert.deepEqual(errors, []);
console.log('Tous les contrôles passent.');
