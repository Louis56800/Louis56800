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
        mails.push({ rcpt: cur.rcpt, raw, text: plat(text || ''), html: plat(html || ''), subject: plat(subject) }); cur = { rcpt: [] }; say('250 OK'); continue;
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
  p.on('console', (m) => { if (m.type() === 'error' && !/status of (400|401|404|409)/.test(m.text())) errors.push(`${tag} console: ${m.text()}`); });
};
const page = await ctx.newPage(); watch(page, 'admin');
const cdp = await ctx.newCDPSession(page);
await cdp.send('WebAuthn.enable');
await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
await page.goto(ADMIN);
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
recule(q1.id, 'emailed_at', 3); recule(q1.id, 'sent_at', 3); assert.equal((await relance()).sent, 1);
const r1 = mails.at(-1); assert.match(r1.subject, /^Votre devis pour « Les Lanternes du Test »$/); assert.match(r1.text, /Avez-vous pu regarder le devis/); assert.match(r1.text, /Si vous m'avez déjà répondu/); assert.ok(r1.text.includes(q1.url));
assert.equal((await relance()).sent, 0, 'une seule fois');
recule(q1.id, 'last_reminder_at', 6.9); assert.equal((await relance()).sent, 0, 'pas avant 10 jours');
recule(q1.id, 'last_reminder_at', 7); assert.equal((await relance()).sent, 1);
assert.match(mails.at(-1).subject, /^Dernier message/); assert.match(mails.at(-1).text, /je ne peux pas garder la date tant que je n'ai pas votre accord/); assert.ok(!/option/i.test(mails.at(-1).text + r1.text + m1.text), 'jamais « option »');
recule(q1.id, 'last_reminder_at', 30); assert.equal((await relance()).sent, 0, 'jamais plus de deux'); assert.ok(parti(3));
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
assert.match((await waitMail((m) => /^Votre accord est bien enregistré/.test(m.subject), 'confirmation')).text, /est bien enregistré : 1 500 €\./);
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

await browser.close(); smtp.close();
assert.deepEqual(errors, []);
console.log('Tous les contrôles passent.');
