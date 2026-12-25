// Test de bout en bout de « Qui contacter » : registre des licences, agenda des fêtes, recherche des adresses, fichier pour CyberMailer.
// Tout est faux : compagnies, communes, sites et services publics (aucun appel à l'extérieur).
// Préparation : comme tests/e2e.mjs, puis DIST=<dossier du build> node tests/e2e-radar.mjs <dossier des captures>
import { createRequire } from 'module';
import assert from 'node:assert/strict';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const http = require('http');
const { execFile, execFileSync } = require('child_process');
const OUT = process.argv[2] || '/tmp';
const ROOT = process.env.BASE || 'http://localhost:8765/contrat/';
const ADMIN = `${ROOT}gestion-test/`;
const DIST = process.env.DIST || '/tmp/crx/dist';
const PASSWORD = 'MotDePasse-Tres-Solide-2026';
fs.mkdirSync(OUT, { recursive: true });
const errors = [];
const step = (s) => console.log('•', s);
process.on('exit', () => { if (errors.length) console.log('ERREURS NAVIGATEUR:\n' + errors.join('\n')); });

/** Exécute du PHP avec les fichiers de l'outil ; renvoie la valeur de l'expression. */
const php = (expr) => new Promise((ok, ko) => execFile('php', ['-r', `require '${DIST}/contrat/lib/db.php'; require '${DIST}/contrat/lib/mailer.php'; require '${DIST}/contrat/lib/radar.php'; require_once '${DIST}/contrat/lib/conseils.php'; echo json_encode(${expr});`],
  (e, out, err) => { if (e || err) ko(new Error(`${err || e} ${out}`)); else ok(JSON.parse(out)); }));
const jour = (n, m = 0, a = 0) => { const d = new Date(); d.setUTCFullYear(d.getUTCFullYear() + a, d.getUTCMonth() + m, d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

// ------------------------------------------------------------------ faux services publics
const TETE = 'numero_recepisse;date_validite;date_depot_dossier;statut_recepisse;categorie;type_declaration;type_declarant;raison_sociale;code_postal_siret;siren_siret;nom_lieu;code_postal_lieu;code_naf_ape;geoloc_cp_siret;region_siret;departement_siret;date_expire_licence;date_retrait_licence';
const licence = (siren, nom, x = {}) => { const v = { cat: '2', statut: 'Valide', naf: '90.01Z', dep: 'Seine-et-Marne', cp: '77000', type: 'Première demande', validite: '', depot: '', expire: '', ...x };
  return ['P', v.validite, v.depot, v.statut, v.cat, v.type, 'Association', nom, v.cp, `${siren}00011`, '', '', v.naf, '', '', v.dep, v.expire, ''].join(';'); };
const finDans = (n) => ({ validite: jour(n, 0, -5) });
let LICENCES = [
  licence('900000001', 'COMPAGNIE DU TEST BLEU', finDans(20)),
  licence('900000002', 'THEATRE DES ESSAIS', { ...finDans(40), dep: 'Seine-Saint-Denis', cp: '93100' }),
  licence('900000003', 'LES FICTIFS ASSOCIES', { ...finDans(60), dep: 'Morbihan', cp: '56000' }),
  licence('900000004', 'RENOUVELLEMENT EN COURS', finDans(25)), licence('900000004', 'RENOUVELLEMENT EN COURS', { statut: 'En instruction', type: 'Renouvellement', depot: jour(-5) }),
  licence('900000005', 'DEJA RENOUVELEE', finDans(15)), licence('900000005', 'DEJA RENOUVELEE', finDans(1800)),
  licence('900000006', 'HORS ZONE', { ...finDans(15), dep: 'Bouches-du-Rhône', cp: '13001' }),
  licence('900000007', 'AUTRE METIER', { ...finDans(15), naf: '59.11A' }),
  licence('900000008', 'LA TERMINEE', { statut: 'Expiré', expire: jour(-60), validite: jour(-60, 0, -5) }),
  licence('900000009', 'TROP ANCIENNE', { statut: 'Expiré', expire: jour(0, 0, -2) }),
  licence('900000010', '@LA REFUSEE', { statut: 'Invalide', depot: jour(-90) }),
  licence('900000011', 'LA DEBUTANTE', { statut: 'En instruction', depot: jour(-10) }),
  licence('900000012', 'PLUS TARD', finDans(150)), licence('900000017', 'DEMANDE ABANDONNEE', { statut: 'En instruction', depot: jour(0, -14) }),
  licence('900000013', 'EXPLOITANT DE LIEU', { ...finDans(15), cat: '1' }),
  licence('900000014', 'LA FERMEE', finDans(50)),
  // Le registre écrit le code métier de trois façons ; une association qui a une licence de producteur est une compagnie, une MJC non.
  licence('900000015', 'ASSOCIATION DU CODE ANCIEN', { ...finDans(70), naf: '9499Z - Autres organisations' }), licence('900000016', 'MJC DU TEST', { ...finDans(70), naf: '94.99Z' }),
  // Licence 3 : premières demandes récentes seulement, hors métiers du spectacle, et jamais deux fois la même structure.
  licence('900000020', 'BAR DU TEST', { cat: '3', naf: '56.30Z', validite: jour(-30) }), licence('900000021', 'COMMUNE DE TESTVILLE', { cat: '3', naf: '8411Z', statut: 'En instruction', depot: jour(-12) }),
  licence('900000022', 'BAR ANCIEN', { cat: '3', naf: '5630Z', validite: jour(-200) }), licence('900000023', 'STUDIO DE FILMS', { cat: '3', naf: '5911A', validite: jour(-10) }),
  licence('900000024', 'BAR RENOUVELE', { cat: '3', naf: '56.30Z', type: 'Renouvellement', validite: jour(-10) }), licence('900000015', 'ASSOCIATION DU CODE ANCIEN', { cat: '3', naf: '94.99Z', validite: jour(-10) }),
];
const fiche = (siren, nom, ville, cp, x = {}) => ({ siren, nom_raison_sociale: nom, sigle: null, etat_administratif: 'A', opposition_diffusion_commerciale: false, siege: { adresse: `1 RUE DU TEST ${cp} ${ville}`, code_postal: cp, libelle_commune: ville, statut_diffusion_etablissement: 'O' }, ...x });
const FICHES = Object.fromEntries([
  fiche('900000001', 'COMPAGNIE DU TEST BLEU', 'MELUN', '77000'), fiche('900000002', 'THEATRE DES ESSAIS', 'MONTREUIL', '93100', { opposition_diffusion_commerciale: true }),
  fiche('900000003', 'LES FICTIFS ASSOCIES', 'VANNES', '56000'), fiche('900000008', 'LA TERMINEE', 'MELUN', '77000'), fiche('900000010', '@LA REFUSEE', 'MELUN', '77000'),
  fiche('900000011', 'LA DEBUTANTE', 'MELUN', '77000'), fiche('900000014', 'LA FERMEE', 'MELUN', '77000', { etat_administratif: 'C' }),
  fiche('900000015', 'ASSOCIATION DU CODE ANCIEN', 'MELUN', '77000'), fiche('900000020', 'BAR DU TEST', 'MELUN', '77000'),
  fiche('900000021', 'COMMUNE DE TESTVILLE', 'TESTVILLE', '77100', { activite_principale: '84.11Z', siege: { adresse: '1 PLACE DE LA MAIRIE', code_postal: '77100', libelle_commune: 'TESTVILLE', commune: '77002', statut_diffusion_etablissement: 'O' } }),
].map((f) => [f.siren, f]));
const fete = (titre, n, insee, ville, dep, x = {}) => ({ title_fr: titre, firstdate_begin: `${jour(n, 0, -1)}T14:00:00+00:00`, location_insee: insee, location_city: ville, location_postalcode: `${insee.slice(0, 2)}000`, location_department: dep, originagenda_title: 'Agenda de la ville', canonicalurl: `https://agenda.test/${insee}`, registration: null, ...x });
const FETES = [
  fete('Fête de la Saint-Test', 120, '77001', 'Villetest', 'Seine-et-Marne'), fete('Carnaval de Villetest', 200, '77001', 'Villetest', 'Seine-et-Marne'),
  fete('Marché de Noël', 250, '56001', 'Portessai', 'Morbihan', { registration: JSON.stringify([{ type: 'email', value: 'Comite@portessai.test' }]) }),
  fete('Concert de Noël de la chorale', 150, '45001', 'Autreville', 'Loiret'), fete('Fête des mères', 150, '45002', 'Encoreville', 'Loiret'),
  fete('Le carnaval des animaux', 150, '45004', 'Musiqueville', 'Loiret'), fete('Fête du livre', 150, '45003', 'Livreville', 'Loiret'), fete('Fête du village', 160, '28001', 'Sansadresse', 'Eure-et-Loir'),
];
const MAIRIES = { 77002: { nom: 'Mairie - Testville', adresse_courriel: 'mairie@testville.test', telephone: '[]', site_internet: '[]' }, 77001: { nom: 'Mairie - Villetest', adresse_courriel: 'mairie@villetest.test', telephone: '[{"valeur":"01 00 00 00 00"}]', site_internet: '[{"valeur":"https://villetest.test"}]' }, 28001: { nom: 'Mairie - Sansadresse', adresse_courriel: null, telephone: '[]', site_internet: '[]' } };
const appels = []; let muet = false;
const services = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'); appels.push(u.pathname + u.search);
  if (muet) { res.writeHead(503); return res.end(); }
  const json = (o) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u.pathname === '/licences') { res.writeHead(200, { 'Content-Type': 'text/csv' }); return res.end([TETE, ...LICENCES].join('\n')); }
  if (u.pathname === '/entreprises') { const f = FICHES[u.searchParams.get('q')]; return json({ results: f ? [f] : [] }); }
  if (u.pathname === '/mairies') { const m = MAIRIES[u.searchParams.get('where').match(/commune="(\w+)"/)[1]]; return json({ total_count: m ? 1 : 0, results: m ? [m] : [] }); }
  if (u.pathname === '/fetes') return json({ total_count: FETES.length, results: Number(u.searchParams.get('offset')) ? [] : FETES });
  res.writeHead(404); return res.end();
});
await new Promise((r) => { services.listen(8797, '127.0.0.1', r); });

// ------------------------------------------------------------------ faux sites de compagnies
const cf = (e, k = 0x2a) => [k, ...[...e].map((c) => c.charCodeAt(0) ^ k)].map((x) => x.toString(16).padStart(2, '0')).join('');
const page = (titre, corps) => `<!doctype html><html><head><meta charset="utf-8"><title>${titre}</title><style>.a{color:red}</style></head><body>${corps}</body></html>`;
const SITES = {
  'compagniedutestbleu.fr': {
    '/': page('Compagnie du Test Bleu', '<h1>Compagnie du Test Bleu</h1><p>Théâtre et cirque pour les fêtes.</p><a href="/contact">Contact</a> <a href="mentions-legales">Mentions légales</a> <a href="/prive/contact">Contact presse</a>'),
    '/contact': page('Contact', `<p>Écrivez-nous : <a href="/cdn-cgi/l/email-protection" class="__cf_email__" data-cfemail="${cf('contact@compagniedutestbleu.fr')}">[email protected]</a></p><p>Site créé par studio@agence-web.test</p>`),
    '/mentions-legales': page('Mentions légales', '<p>Association loi 1901, SIREN 900 000 001. Directrice : diffusion@compagniedutestbleu.fr</p>'),
    '/robots.txt': 'User-agent: *\nDisallow: /prive/\n',
    '/prive/contact': page('Privé', 'secret@compagniedutestbleu.fr'),
  },
  // Même nom, autre ville : à vérifier à la main. Le bon site est en .com, prouvé par le nom, le métier et la commune.
  'lesfictifsassocies.fr': { '/': page('Les Fictifs Associés', '<p>Les Fictifs Associés, spectacle à Toulouse. bureau@lesfictifsassocies.fr</p>') },
  'lesfictifsassocies.com': { '/': page('Les Fictifs Associés', '<p>Les Fictifs Associés : théâtre, danse et cirque à Vannes (56000).</p><a href="contact.html">Nous écrire</a>'), '/contact.html': page('Contact', '<a href="mailto:lesfictifs.associes%40gmail.com?subject=Bonjour">Écrire</a>') },
  'laterminee.fr': { '/': page('laterminee.fr', '<p>Ce domaine est à vendre. This domain is for sale. contact@laterminee.fr</p>') },
  'larefusee.fr': { '/': page('La Refusée', '<p>La Refusée, spectacle de marionnettes. Écrire : larefusee.fictive [at] gmail [dot] com</p>') },
  'ladebutante.fr': { '/': 302 },
  'bardutest.fr': { '/': page('Bar du Test', '<p>Bar du Test, SIRET 900 000 020 00011. bonjour@bardutest.fr</p>') },
  'interdit.fr': { '/': page('Interdit', '<p>contact@interdit.fr</p>'), '/robots.txt': 'User-agent: *\nDisallow: /' },
};
const visites = [];
const sites = http.createServer((req, res) => {
  const h = req.headers.host.replace(/:\d+$/, ''); visites.push(`${h}${req.url}`);
  const x = SITES[h]?.[req.url];
  if (x === 302) { res.writeHead(302, { Location: 'http://127.0.0.1:8798/interne' }); return res.end(); }
  if (!x) { res.writeHead(404, { 'Content-Type': 'text/html' }); return res.end('Introuvable'); }
  res.writeHead(200, { 'Content-Type': req.url.endsWith('.txt') ? 'text/plain' : 'text/html; charset=utf-8' }); return res.end(x);
});
await new Promise((r) => { sites.listen(8798, '127.0.0.1', r); });
const FAUX = JSON.stringify({ licences: 'http://127.0.0.1:8797/licences', entreprises: 'http://127.0.0.1:8797/entreprises', mairies: 'http://127.0.0.1:8797/mairies', fetes: 'http://127.0.0.1:8797/fetes',
  sites: Object.fromEntries(Object.keys(SITES).map((h) => [h, '127.0.0.1:8798'])) });
const phpStr = (s) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

// ------------------------------------------------------------------ sécurité : jamais une adresse interne
for (const h of ['localhost', '127.0.0.1', '169.254.169.254', '10.0.0.1', '[::1]', '0x7f000001', '2130706433', '127.1', 'exemple', 'a..fr', 'métier.fr'])
  assert.equal(await php(`radar_ip(${phpStr(h)})`), null, `adresse interne ou invalide acceptée : ${h}`);
for (const u of ['file:///etc/passwd', 'gopher://site.fr/', 'ftp://site.fr/', 'http://user:pass@site.fr/', 'http://site.fr:22/', 'http://127.0.0.1/', 'http://localhost/', 'http://[::1]/', 'site.fr', ''])
  assert.equal(await php(`radar_page(${phpStr(u)})`), null, `adresse interdite lue : ${u}`);
await php(`meta_set('radar_test', ${phpStr(FAUX)})`);
assert.equal(await php("radar_page('http://ladebutante.fr/')"), null);
assert.ok(!visites.some((v) => v.includes('interne')), 'une redirection vers une adresse interne a été suivie');
step('adresses internes, ports, protocoles et redirections piégées refusés');

// ------------------------------------------------------------------ mise à jour depuis les registres
const lignes = async (t) => Object.fromEntries((await php(`db()->query("SELECT * FROM radar WHERE type = '${t}'")->fetchAll()`)).map((r) => [r.id.split(':')[1], { ...r, info: JSON.parse(r.info) }]));
assert.deepEqual(await php('radar_run()'), { compagnies: 8, fetes: 3 });
let C = await lignes('compagnie');
assert.deepEqual(Object.fromEntries(Object.entries(C).map(([k, r]) => [k, r.motif])), { 900000001: 'fin', 900000002: 'fin', 900000003: 'fin', 900000008: 'expiree', 900000010: 'refusee', 900000011: 'attente', 900000014: 'fin', 900000015: 'fin' });
assert.equal(C[900000001].quand, jour(20)); assert.equal(C[900000001].nom, 'Compagnie du Test Bleu');
let B = await lignes('organisateur');
assert.deepEqual(Object.fromEntries(Object.entries(B).map(([k, r]) => [k, r.info.licence])), { 900000020: 'accordée', 900000021: 'demandée' });
let F = await lignes('fete');
assert.deepEqual(Object.fromEntries(Object.entries(F).map(([k, r]) => [k, r.motif])), { 28001: 'fete', 56001: 'noel', 77001: 'fete' });
assert.equal(F[77001].info.titre, 'Fête de la Saint-Test'); assert.deepEqual(F[77001].info.autres, ['Carnaval de Villetest']);
assert.equal(F[56001].email, 'comite@portessai.test'); assert.equal(F[56001].preuve, 'annonce');
const vues = appels.length;
assert.deepEqual(await php('radar_run()'), [], 'une deuxième lecture le même jour est inutile'); assert.equal(appels.length, vues);
step('registre des licences : 4 situations retenues, renouvellements et autres départements écartés, nouveaux organisateurs ; fêtes : une ligne par commune');

// ------------------------------------------------------------------ recherche des adresses
muet = true;
assert.deepEqual(await php('radar_chercher(5)'), { cherches: 0, trouves: 0, reste: 13 }, 'service public muet : rien n\'est perdu');
muet = false;
assert.deepEqual(await php('radar_chercher(60)'), { cherches: 13, trouves: 6, reste: 0 });
C = await lignes('compagnie'); F = await lignes('fete'); B = await lignes('organisateur');
const vu = (r) => [r.email, r.preuve, r.source];
assert.deepEqual(vu(C[900000001]), ['contact@compagniedutestbleu.fr', 'siren', 'http://compagniedutestbleu.fr/contact']);
assert.ok(!visites.includes('compagniedutestbleu.fr/prive/contact'), 'page interdite par robots.txt lue');
assert.deepEqual(vu(C[900000003]), ['lesfictifs.associes@gmail.com', 'nom_ville', 'http://lesfictifsassocies.com/contact.html']);
assert.equal(C[900000003].ville, 'Vannes');
assert.deepEqual(vu(C[900000010]), ['larefusee.fictive@gmail.com', 'nom', 'http://larefusee.fr/']);
assert.equal(C[900000008].email, null, 'domaine à vendre');
assert.equal(C[900000002].etat, 'ignore'); assert.equal(C[900000002].info.raison, 'opposition'); assert.equal(C[900000002].email, null);
assert.equal(C[900000014].info.raison, 'fermee');
assert.deepEqual(vu(F[77001]).slice(0, 2), ['mairie@villetest.test', 'officiel']); assert.equal(F[77001].info.tel, '01 00 00 00 00'); assert.equal(F[28001].email, null);
assert.deepEqual(vu(B[900000020]).slice(0, 2), ['bonjour@bardutest.fr', 'siren']);
assert.deepEqual([...vu(B[900000021]).slice(0, 2), B[900000021].nom, B[900000021].ville], ['mairie@testville.test', 'officiel', 'Mairie - Testville', 'Testville'], 'commune : annuaire officiel, pas une recherche de site');
assert.equal(await php("radar_site('http://interdit.fr/', ['id' => 'cie:900000099', 'nom' => 'Interdit', 'ville' => '', 'cp' => ''], true)"), null, 'site qui refuse les robots');
step('adresses trouvées avec leur preuve ; opposition, fermeture, domaine à vendre et robots.txt respectés');

// ------------------------------------------------------------------ décisions, messages et fichier pour CyberMailer
const refus = async (expr, re) => { await assert.rejects(php(expr), (e) => re.test(e.message), `accepté à tort : ${expr}`); };
const nb = async () => Object.fromEntries(Object.entries((await php('radar_list()')).n).map(([g, v]) => [g, Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x.n]))]));
assert.deepEqual(await nb(), { attente: { sans: 1 }, fete: { pret: 1, sans: 1 }, licence: { ignore: 2, pret: 2, sans: 2 }, noel: { pret: 1 }, organisateur: { pret: 2 }, refusee: { verifier: 1 } });
assert.equal((await php('radar_list()')).n.licence.pret.prochaine, jour(20), 'date de la première licence qui se termine');
await refus("radar_save(['id' => 'cie:900000002', 'email' => 'a@b.fr'])", /refuse la prospection/);
await refus("radar_save(['id' => 'cie:900000002', 'etat' => 'a_ecrire'])", /refuse la prospection/);
await refus("radar_save(['id' => 'cie:900000014', 'email' => 'a@b.fr'])", /est fermée/);
await refus("radar_save(['id' => 'cie:900000008', 'email' => 'pas une adresse'])", /pas valide/);
await refus("radar_save(['id' => 'cie:900000008', 'site' => 'http://127.0.0.1/'])", /ne répond pas/);
await refus("radar_save(['id' => 'cie:900000008', 'site' => 'javascript:alert(1)'])", /ne répond pas/);
await refus("radar_save(['id' => 'cie:900000008', 'site' => 'interdit.fr'])", /refuse la lecture automatique/);
await refus("radar_save(['id' => \"x' OR 1=1 --\", 'etat' => 'ignore'])", /plus dans la liste/);
await refus("radar_export('inconnu')", /Groupe inconnu/);
assert.equal((await php("radar_save(['id' => 'cie:900000008', 'site' => 'bardutest.fr'])")).preuve, 'saisie', 'site indiqué par Louis');
await php("radar_save(['id' => 'cie:900000010', 'confirme' => 1])");
await php("radar_save(['id' => 'fete:77001', 'etat' => 'ignore'])");
assert.equal((await lignes('fete'))[77001].email, null, 'ne plus contacter : adresse effacée');
await php("radar_save(['id' => 'fete:77001', 'etat' => 'a_ecrire'])");
assert.equal((await php('radar_chercher(20)')).trouves, 1, 'remise dans la liste : adresse cherchée à nouveau');
step('décisions : confirmer, saisir, indiquer un site, ne plus contacter ; oppositions et adresses internes refusées');

const M = (await php('radar_list()')).groupes;
for (const [g, m] of Object.entries(M)) for (const t of [m.objet, m.corps, m.relance.objet, m.relance.corps]) {
  assert.ok([...t.matchAll(/\{\{\s*(\w+)/g)].every((x) => ['nom', 'prenom', 'entreprise'].includes(x[1])), `${g} : variable refusée par CyberMailer`);
  assert.ok(!/\[\[|\]\]|\|/.test(t) && !/feu\b.*spectacle de feu/i.test(t), `${g} : caractère réservé`);
}
for (const m of Object.values(M)) assert.ok(m.corps.includes('{{nom}}') && m.corps.includes('{signature}') && /V(os coordonnées viennent|otre adresse vient)/.test(m.corps), 'phrase personnelle, signature et origine de l\'adresse');
for (const a of await php('conseils_actions()')) for (const t of [a.corps, a.relance.corps]) assert.equal(t.split('Votre adresse vient').length, 2, `${a.id} : origine de l'adresse`);
// Rien de faux dans un message : une seule vidéo au catalogue, pas de tarif dégressif annoncé, et toujours un lien.
for (const a of await php('conseils_actions()')) for (const t of [a.corps, a.relance.corps]) {
  assert.ok(!/vidéo|dégressi|cabaret|échassiers lumineux|dossiers/i.test(t), `${a.id} : promesse non vérifiée`);
  assert.ok(t.includes('{lien}'), `${a.id} : lien absent`);
  assert.ok([...`${a.objet}${a.relance.objet}${t}`.matchAll(/\{\{\s*(\w+)/g)].every((x) => ['nom', 'prenom', 'entreprise'].includes(x[1])), `${a.id} : variable refusée par CyberMailer`);
}
const csv = (x) => x.csv.replace(/^\uFEFF/, '').trim().split('\n').map((l) => [...l.matchAll(/("(?:[^"]|"")*"|[^;]*)(?:;|$)/g)].map((m2) => m2[1].replace(/^"|"$/g, '').replace(/""/g, '"')));
const longue = (d) => { const x = new Date(`${d}T12:00:00Z`); return `${x.getUTCDate() === 1 ? '1er' : x.getUTCDate()} ${x.toLocaleDateString('fr-FR', { month: 'long', timeZone: 'UTC' })} ${x.getUTCFullYear()}`; };
let X = await php("radar_export('licence')");
assert.equal(X.n, 3); assert.ok(X.csv.startsWith('\uFEFF')); let T = csv(X);
assert.deepEqual(T[0].slice(0, 6), ['email', 'phrase', 'entreprise', 'ville', 'code_postal', 'departement']);
let l1 = T.find((l) => l[0] === 'contact@compagniedutestbleu.fr');
assert.deepEqual(l1.slice(1, 6), [`Votre licence d'entrepreneur de spectacles se termine le ${longue(jour(20))}.`, 'Compagnie du Test Bleu', 'Melun', '77000', '77']);
assert.ok(T.some((l) => l[1].startsWith('Dans le registre public, votre licence')), 'licence déjà terminée');
await refus("radar_export('licence')", /Aucune adresse prête/);
assert.equal((await php("radar_export('licence', true)")).csv, X.csv, 'dernier fichier redonné à l\'identique');
assert.deepEqual(csv(await php("radar_export('refusee')"))[1].slice(0, 3), ['larefusee.fictive@gmail.com', `Dans le registre public, votre demande de licence déposée le ${longue(jour(-90))} est marquée « Invalide ».`, 'La Refusee'], 'aucune formule de tableur');
T = csv(await php("radar_export('fete')"));
assert.deepEqual(T[1].slice(0, 3), ['mairie@villetest.test', `Le ${longue(jour(120, 0, -1))}, Villetest accueillait « Fête de la Saint-Test ».`, 'Mairie - Villetest']);
assert.equal(await php("radar_phrase(['motif' => 'fete', 'quand' => '2026-07-01', 'ville' => 'V', 'info' => ['titre' => '🎄 Fête {{x}} [[a|b]] !']])"), 'Le 1er juillet 2026, V accueillait « Fête x ab ! ».');
step('messages : seulement les variables de CyberMailer ; fichier : une phrase personnelle par adresse, jamais deux fois la même structure');

// ------------------------------------------------------------------ relances des signataires : jamais la nuit
assert.deepEqual(await php("array_map('heure_envoi', [0, 7, 8, 19, 20, 23])"), [false, false, true, true, false, false]);
await php("meta_set('last_reminder_run', '')");
assert.equal((await php('run_reminders()')).skipped ?? false, !(await php('heure_envoi()')), 'tâche planifiée ou ouverture de l\'outil : rien ne part de 20 h à 8 h');
step('relances automatiques : de 8 h à 20 h, heure de Paris');

// ------------------------------------------------------------------ le registre change
const COMPLET = LICENCES; LICENCES = LICENCES.filter((l) => !/;900000003|;90000001[01]/.test(l)); // renouvelée, régularisée, accordée
await php('radar_run(true)'); C = await lignes('compagnie');
assert.equal(C[900000003].etat, 'prepare', 'déjà écrite : gardée'); assert.equal(C[900000011], undefined, 'situation réglée : retirée'); assert.equal(C[900000001].etat, 'prepare', 'pas proposée deux fois');
const avant = Object.keys(C).length; const tout = LICENCES; LICENCES = LICENCES.slice(0, 1);
assert.ok(!('compagnies' in (await php('radar_run(true)')))); assert.equal(Object.keys(await lignes('compagnie')).length, avant, 'fichier incomplet : liste gardée');
assert.match((await php('radar_etat()')).compagnies.erreur, /incomplet/);
muet = true; await php('radar_run(true)'); muet = false; const e = await php('radar_etat()');
assert.match(e.compagnies.erreur, /ne répond pas/); assert.match(e.fetes.erreur, /ne répond pas/); assert.ok(e.compagnies.ok, 'date de la dernière lecture réussie gardée');
LICENCES = tout; await php('radar_run(true)'); assert.equal((await php('radar_etat()')).compagnies.erreur, undefined);
await php("db()->exec(\"UPDATE radar SET prepare_at = '2020-01-01T00:00:00Z' WHERE id = 'cie:900000003'\")"); await php('radar_run(true)');
assert.equal((await lignes('compagnie'))[900000003], undefined, 'adresse effacée trois ans après');
const ancienne = (d) => php(`meta_set('radar_etat', json_encode(['compagnies' => ['ok' => gmdate('Y-m-d\\TH:i:s\\Z', strtotime('${d}')), 'n' => 100]] + radar_etat()))`);
await ancienne('-29 days'); assert.ok(!('compagnies' in (await php('radar_run(true)'))));
await ancienne('-31 days'); assert.ok('compagnies' in (await php('radar_run(true)')), 'après un mois sans lecture, la liste plus courte est acceptée : jamais bloquée pour toujours');
step('registre incomplet ou muet : rien n\'est perdu ; adresses effacées après trois ans');

// ------------------------------------------------------------------ dans l'outil : cette semaine, qui contacter
await php("db()->exec(\"DELETE FROM radar; DELETE FROM meta WHERE k = 'radar_etat'\")");
LICENCES = COMPLET;
const browser = await chromium.launch();
const ecran = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true })).newPage();
ecran.on('pageerror', (e) => errors.push(`pageerror : ${e.message}`));
ecran.on('console', (m) => { if (m.type() === 'error' && !/status of 400/.test(m.text())) errors.push(`console : ${m.text()}`); });
await ecran.clock.setFixedTime(new Date('2027-01-06T10:00:00')); // l'écran dépend du jour : 14 juillet en cours, premier envoi de l'année
const cdp = await ecran.context().newCDPSession(ecran);
await cdp.send('WebAuthn.enable');
await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
await ecran.goto(ADMIN);
await ecran.fill('#code', 'TEST-CODE-1234'); await ecran.fill('#pw', PASSWORD); await ecran.fill('#pw2', PASSWORD);
await ecran.click('button:has-text("Continuer")');
await ecran.waitForSelector('text=Vos codes de secours'); await ecran.click('#next'); await ecran.click('#go');
await ecran.waitForSelector('h2:has-text("Qui contacter cette semaine")');
await ecran.waitForSelector('.alert-row:has-text("Tâche automatique arrêtée")');
const photo = async (nom) => { for (const [t, w] of [['pc', 1280], ['tel', 390]]) {
  await ecran.setViewportSize({ width: w, height: 900 }); await ecran.screenshot({ path: `${OUT}/${nom}-${t}.png`, fullPage: true });
  const large = await ecran.evaluate(() => document.body.scrollWidth); assert.ok(large <= w, `${nom} déborde à ${w} px : ${large}`); // sur body : la page cache ce qui dépasse
} await ecran.setViewportSize({ width: 1280, height: 900 }); };

await ecran.goto(`${ADMIN}#/commercial/contacts`);
await ecran.click('#rMaj'); await ecran.waitForSelector('text=12 structures attendent');
await ecran.click('#rCherche'); await ecran.waitForSelector('text=Toutes les adresses ont été cherchées');
await photo('radar-1-groupes');
await ecran.click('a[href="#/commercial/contacts/licence"]');
await ecran.waitForSelector('.arow'); assert.equal(await ecran.locator('.arow').count(), 2);
assert.match(await ecran.textContent('.panel'), /Adresse certaine : le site affiche leur numéro SIREN/);
await photo('radar-2-licences');
await ecran.click('[data-vue="sans"]'); await ecran.waitForSelector('.arow [data-act="corriger"]:has-text("Ajouter")');
await ecran.click('.arow [data-act="corriger"]'); await ecran.fill('.modal input', 'pas une adresse@'); await ecran.click('.modal .btn.primary');
await ecran.waitForSelector('.toast:has-text("n\'est pas valide")'); await ecran.fill('.modal input', 'trouvee@parlouis.test'); await ecran.click('.modal .btn.primary');
await ecran.waitForSelector('[data-vue="pret"]:has-text("(3)")');
await ecran.click('[data-vue="pret"]'); await ecran.waitForSelector('.arow:has-text("trouvee@parlouis.test")');
await ecran.click('.arow:has-text("trouvee@parlouis.test") [data-act="ignore"]'); await ecran.click('.modal #ok');
await ecran.waitForSelector('[data-vue="pret"]:has-text("(2)")');
await ecran.click('#rPrep'); await ecran.waitForSelector('#gBody');
assert.match(await ecran.inputValue('#gBody'), /^Bonjour,\n\n\{\{nom\}\}\n/); assert.ok((await ecran.inputValue('#gBody')).includes('CREANYX'), 'signature');
await ecran.click('.modal details summary'); assert.match(await ecran.inputValue('.modal details textarea'), /Votre licence d'entrepreneur de spectacles se termine le \d/);
await photo('radar-3-envoi');
let [dl] = await Promise.all([ecran.waitForEvent('download'), ecran.click('#rFic')]);
let fichier = fs.readFileSync(await dl.path(), 'utf8');
assert.match(dl.suggestedFilename(), /^licence-\d{4}-\d\d-\d\d\.csv$/); assert.equal(fichier.trim().split('\n').length, 3); assert.ok(fichier.includes('contact@compagniedutestbleu.fr'));
await ecran.click('.modal .btn:has-text("Fermer")'); await ecran.waitForSelector('[data-vue="prepare"]:has-text("(2)")');
await ecran.click('#rPrep'); [dl] = await Promise.all([ecran.waitForEvent('download'), ecran.click('#rRefaire')]);
assert.equal(fs.readFileSync(await dl.path(), 'utf8'), fichier, 'le dernier fichier peut être repris'); await ecran.click('.modal .btn:has-text("Fermer")');
step('écran « Qui contacter » : registres relus, adresses cherchées, corrigées, refusées ; message, exemple et fichier');

await ecran.goto(`${ADMIN}#/commercial`);
await ecran.waitForSelector('h3:has-text("14 juillet")');
const etape = ecran.locator('.card', { has: ecran.locator('h3:has-text("14 juillet")') });
for (const t of ['\\d contacts', '14 juillet 2027', '15 avril 2027', '2027-01-05 – 14 juillet']) assert.match((await etape.textContent()).replace(/[\u202f\u00a0]/g, ' '), new RegExp(t), `étape sans « ${t} »`);
assert.ok(await ecran.locator('.card h3:has-text("Communes qui refont une fête")').count(), 'groupe du radar absent de la semaine');
await photo('radar-4-semaine');
await etape.locator('[data-prep]').click(); await ecran.waitForSelector('#mBody');
assert.match(await ecran.inputValue('#mObj'), /2027/); assert.ok((await ecran.inputValue('#mBody')).startsWith('{{prenom|Bonjour}},')); assert.ok((await ecran.inputValue('#rBody')).startsWith('{{prenom|Bonjour}},'));
await ecran.locator('.modal [data-close]').last().click();
await etape.locator('[data-fait]').click(); await ecran.fill('.modal [name=envoyes]', '2300'); await ecran.click('.modal .btn.primary');
await ecran.waitForSelector('h3:has-text("14 juillet")', { state: 'detached' });
const obs = () => ecran.evaluate(async () => (await (await fetch('../api.php?a=advice_get', { method: 'POST', headers: { 'X-CRX': '1', 'Content-Type': 'application/json' }, body: '{}' })).json()).data.chances.actions['pyro-14-juillet'].obs);
assert.ok(!(await obs()), 'un envoi sans résultat ne doit pas faire baisser les chances');
await ecran.goto(`${ADMIN}#/commercial/chances`); await ecran.click('[data-cped]');
await ecran.fill('#cpForm [name=reponses]', '60'); await ecran.fill('#cpForm [name=devis]', '12'); await ecran.fill('#cpForm [name=contrats]', '3'); await ecran.click('#cpForm button');
await ecran.waitForSelector('table.plain td:has-text("Résultats à noter")', { state: 'detached' }); await ecran.waitForSelector('td.n:text-is("60")');
assert.equal((await obs()).reponses, 60); assert.equal((await php('db()->query("SELECT COUNT(*) FROM campaigns")->fetchColumn()')), 1, 'la campagne est complétée, pas doublée');
await photo('radar-5-chances'); await ecran.goto(`${ADMIN}#/commercial/mois`); await ecran.waitForSelector('.advice'); await photo('radar-6-mois');
step('écran « Cette semaine » : bonne étape, bon message, envoi noté puis résultats complétés sans fausser les chances');

const calendrier = await ecran.evaluate(async () => {
  const v = [...document.scripts].map((x) => x.src).find((x) => x.includes('admin.js')).split('?')[1];
  const { etapes } = await import(`../assets/js/commercial.js?${v}`);
  const A = (await (await fetch('../api.php?a=advice_get', { method: 'POST', headers: { 'X-CRX': '1', 'Content-Type': 'application/json' }, body: '{}' })).json()).data;
  const vu = (jour, faits = []) => { const e = etapes(A, faits, new Date(`${jour}T10:00:00`)); return { cours: e.cours.map((x) => x.fichier), suite: e.suite[0]?.fichier }; };
  return {
    avant: vu('2026-12-25'), veille: vu('2027-01-03'), retard: vu('2027-02-05'), apres: vu('2027-04-16'),
    fait: vu('2027-02-05', [{ action_id: 'pyro-14-juillet', sent_on: '2027-01-05' }]).cours,
    noel: vu('2027-03-18', [{ action_id: 'mairie-noel', sent_on: '2027-03-08', note: '2027-03-08 – Noël, mairies écrites en janvier' }]).cours.filter((x) => x.includes('Noël')),
    deuxFois: vu('2028-01-26').cours.filter((x) => x.includes('Campings')), dejaNovembre: vu('2028-01-26', [{ action_id: 'camping-saison', sent_on: '2027-11-09', note: '2027-11-08 – Campings' }]).cours.filter((x) => x.includes('Campings')),
  };
});
assert.deepEqual(calendrier.avant, { cours: [], suite: '2027-01-05 – 14 juillet' }, 'rien n\'est « en retard » avant le début du calendrier');
assert.deepEqual(calendrier.veille.cours, ['2027-01-05 – 14 juillet']);
assert.deepEqual(calendrier.retard.cours, ['2027-01-05 – 14 juillet', '2027-01-25 – Agences événementielles', '2027-02-01 – Mairies, reste de la zone']);
assert.deepEqual(calendrier.fait, calendrier.retard.cours.slice(1)); assert.ok(!calendrier.apres.cours.some((x) => x.includes('14 juillet')), 'budget voté : trop tard');
assert.deepEqual(calendrier.noel, ['2027-03-17 – Noël, autres mairies'], 'un message en deux listes : la première envoyée ne cache pas la seconde');
assert.deepEqual(calendrier.deuxFois, ['2028-01-25 – Campings']); assert.deepEqual(calendrier.dejaNovembre, [], 'déjà écrit en novembre');
step('calendrier : début, retard, dernier jour utile, envoi fait, jamais deux fois la même liste');

await browser.close(); assert.deepEqual(errors, []);
services.close(); sites.close(); process.exit(0);
