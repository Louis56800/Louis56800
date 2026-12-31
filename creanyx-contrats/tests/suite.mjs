// Gagner plus avec une date signée : communes autour, date de l'an prochain, espace d'une compagnie. Sans navigateur : node tests/suite.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';

// Tout est inventé, sauf la liste publique des communes.
const racine = fs.mkdtempSync(path.join(os.tmpdir(), 'crx-suite-')), lib = `${racine}/public_html/contrat/lib`;
fs.cpSync(new URL('../app/lib', import.meta.url), lib, { recursive: true });
const FILES = "['db', 'mailer', 'catalog', 'devis', 'veille', 'radar', 'site', 'suite']";
const php = (code) => new Promise((ok, ko) => { execFile('php', ['-r', `class ApiError extends Exception {} foreach (${FILES} as $f) require_once "${lib}/$f.php"; $r = (function () { ${code} })(); echo json_encode($r);`], { maxBuffer: 1e8 }, (e, out, err) => { if (e) ko(new Error(`${err}${out}${e}`)); else ok(JSON.parse(out)); }); });

let demande = '', panne = false;
const annuaire = http.createServer((q, r) => {
  demande = new URL(q.url, 'http://x').searchParams.get('where');
  if (panne) { r.writeHead(503).end(); return; }
  const codes = [...demande.matchAll(/commune="(\w+)"/g)].map((m) => m[1]);
  r.setHeader('Content-Type', 'application/json');
  r.end(JSON.stringify({ results: codes.slice(1).map((c) => ({ nom: 'Mairie', code_insee_commune: c, adresse_courriel: c === codes[1] ? 'refus@test.fr' : `Mairie-${c}@test.fr;autre@test.fr` })) }));
});
await new Promise((r) => { annuaire.listen(0, '127.0.0.1', r); });

const j = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const contrat = (id, x = {}, interne = {}, statut = 'signe') => `db()->prepare('INSERT INTO contracts(id, ref, status, version, is_test, data, interne, created_at, updated_at) VALUES(?,?,?,1,0,?,?,?,?)')->execute(['${id}', 'CRX-${id}', '${statut}', '${JSON.stringify({ org: { nom: 'Mairie du Test', cp: '77000', ville: 'Melun', email: 'm@test.fr', representant: 'Alix Test' }, presta: { titre: 'Les Lanternes' }, repr: { dates: [j(60)], lieuNom: 'Place du Test', lieuAdresse: '77000 Melun' }, prix: { montant: '2000' }, ...x })}', '${JSON.stringify(interne)}', now(), now()]);`;
await php(`meta_set('radar_test', json_encode(['mairies' => 'http://127.0.0.1:${annuaire.address().port}/'])); ${contrat('a')} ${contrat('b', { repr: { dates: [j(61)] } })} return 1;`);

// --- autour d'une date
const A = await php("return autour_get('a');");
assert.equal(A.lieu, 'Melun'); assert.ok(A.communes.length > 20 && A.communes.length <= 60);
assert.ok(A.communes.every((c, i, l) => c.km <= 40 && c.hab >= 1000 && c.nom !== 'Melun' && (!i || l[i - 1].km <= c.km)), 'les plus proches d\'abord, sans la commune elle-même');
assert.deepEqual(A.jours, [j(58), j(59), j(62)], 'un jour déjà pris par le même spectacle n\'est pas proposé');
assert.equal((demande.match(/code_insee_commune/g) || []).length, A.communes.length, 'une seule demande à l\'annuaire');
assert.equal(A.communes[0].email, ''); assert.match(A.communes[2].email, /^mairie-\w+@test\.fr$/);
const lignes = A.csv.trim().split('\n'); assert.equal(lignes.length, A.communes.filter((c) => c.email).length + 1); assert.match(lignes[1], /;"?Le .*« Les Lanternes » se joue à Melun, à \d+ km de chez vous\.?"?;/);
assert.ok(A.corps.includes('{{nom}}') && !/option|remplac/i.test(A.corps));
await php("db()->exec(\"INSERT INTO radar(id, type, motif, nom, dep, quand, etat, email, vu_at, created_at) VALUES('x', 'fete', 'fete', 'X', '77', '2027-01-01', 'ignore', 'refus@test.fr', '', '')\"); return 1;");
assert.equal((await php("return autour_get('a');")).communes[1].email, '', 'une mairie qui refuse la prospection reste sans adresse');
panne = true; const P = await php("return autour_get('a');"); assert.equal(P.annuaire, false); assert.equal(P.communes.length, A.communes.length);
await assert.rejects(php(`${contrat('z', { org: {}, repr: { dates: [j(9)], lieuAdresse: 'Place du Test' } })} return autour_get('z');`), /code postal/);
assert.deepEqual(await php("return array_map(fn($t) => suite_commune(['repr' => ['lieuAdresse' => $t]])['nom'] ?? null, ['Salle des fêtes, 56800 Ploërmel', '1 rue de Paris 91670 Angerville', '99999 Nulle part']);"), ['Ploërmel', 'Angerville', null]);

// --- après
assert.deepEqual(await php("return array_map('suite_an', ['2027-07-14', '2027-06-19', '2027-12-31', '2028-02-29']);"), ['2028-07-14', '2028-06-17', '2028-12-31', '2029-02-27'], '14 juillet : même date ; samedi : samedi');
const M = await php("return apres_get('a');"); assert.match(M.corps, /^Bonjour Alix Test,/); assert.match(M.corps, /g\.page/); assert.equal(M.article, null);
const slug = await php("return apres_article('a');"); assert.match(slug, /^actualites\/les-lanternes-melun-\d{4}-\d\d-\d\d$/);
assert.deepEqual(await php(`site_page_save('${slug}', ['title' => 'Repris', 'status' => 'brouillon', 'blocks' => []]); return [apres_article('a'), site_page('${slug}', true)['title'], site_page('${slug}')];`), [slug, 'Repris', null], 'un article commencé est gardé, un brouillon reste invisible');

// --- espace d'une compagnie
const K = await php(`$a = compagnie_save(['nom' => 'Compagnie du Test']); $b = compagnie_save(['nom' => 'Autre', 'part' => '12,5']);
  ${contrat('c', {}, { compagnie: { id: 'IDA' }, facture: { payee: j(-1) }, cout: { qui: 'creanyx', autres: 777 } }).replace('"IDA"', `"' . $a . '"`)}
  ${contrat('d', { prix: { montant: 9999 } }, { compagnie: { id: 'IDA' }, cout: { qui: 'compagnie', achat: 800 } }).replace('"IDA"', `"' . $a . '"`)}
  $t = fn($id) => db()->query("SELECT token FROM compagnies WHERE id = '$id'")->fetchColumn(); return [$a, $t($a), $t($b)];`);
const vue = await php(`return compagnie_public('compagnie_get', '${K[1]}', []);`), par = Object.fromEntries(vue.dates.map((x) => [x.ref, x]));
assert.deepEqual([par['CRX-c'].vente, par['CRX-c'].nous, par['CRX-c'].reste, par['CRX-c'].payee], [2000, 200, 1800, j(-1)]);
assert.equal(par['CRX-d'].achat, 800); assert.ok(!JSON.stringify(vue).includes('9999') && !JSON.stringify(vue).includes('777'), 'ni prix de revente, ni feuille de coût');
assert.deepEqual((await php(`return compagnie_public('compagnie_get', '${K[2]}', []);`)).dates, [], 'une compagnie ne voit jamais les dates d\'une autre');
const date = (x = {}) => `compagnie_public('compagnie_date', '${K[1]}', json_decode('${JSON.stringify({ spectacle: 'Les Lanternes', org: 'Comité du Test', place: '77000 Melun', date: j(30), prix: '1 500,50 €', ...x })}', true))`;
assert.equal(await php(`return ${date()};`), true);
assert.deepEqual((await php(`return compagnie_public('compagnie_get', '${K[1]}', []);`)).attente, [{ titre: 'Les Lanternes', client: 'Comité du Test', date: j(30), lieu: '77000 Melun' }]);
assert.equal((await php("return json_decode(db()->query(\"SELECT payload FROM leads\")->fetchColumn(), true);")).prix, 1500.5);
for (const x of [{ date: j(0) }, { date: '2027-02-31' }, { prix: 'cher' }, { org: '' }, { email: 'non' }, { spectacle: ['x'] }]) await assert.rejects(php(`return ${date(x)};`), /ApiError/, JSON.stringify(x));
await php(`compagnie_save(['id' => '${K[0]}', 'actif' => false]); return 1;`); assert.equal(await php(`return compagnie_public('compagnie_get', '${K[1]}', []);`), null); await assert.rejects(php(`return ${date()};`), /plus valide/);
await php(`compagnie_save(['id' => '${K[0]}', 'lien' => true]); return 1;`); assert.equal(await php(`return compagnie_public('compagnie_get', '${K[1]}', []);`), null, 'l\'ancien lien reste fermé');
await assert.rejects(php("return compagnie_save(['nom' => 'X', 'part' => '150']);"), /0 à 100/);

annuaire.close(); fs.rmSync(racine, { recursive: true });
console.log('✓ autour d\'une date, après le spectacle, espace d\'une compagnie');
