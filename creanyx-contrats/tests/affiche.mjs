// Affiches du site : couleur tirée de la photo, typographie française, réglages repris à la mise à jour. Sans navigateur : node tests/affiche.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const racine = fs.mkdtempSync(path.join(os.tmpdir(), 'crx-affiche-')), lib = `${racine}/public_html/contrat/lib`;
fs.cpSync(new URL('../app/lib', import.meta.url), lib, { recursive: true });
const php = (code) => execFileSync('php', ['-r', `foreach (['db', 'catalog', 'site'] as $f) require_once "${lib}/$f.php"; ${code}`]).toString();

// couleur : la teinte vive de la photo, toujours assez foncée pour un titre blanc ; photo grise ou absente, rouge de la maison
const photo = (nom, fond, tache) => `$i = imagecreatetruecolor(200, 200); imagefill($i, 0, 0, imagecolorallocate($i, ${fond})); imagefilledrectangle($i, 0, 0, 200, 80, imagecolorallocate($i, ${tache})); imagejpeg($i, site_media_dir() . '/${nom}.jpg');`;
const couleur = (nom, fond, tache) => php(`${photo(nom, fond, tache)} $c = site_photo_color(site_media_dir() . '/${nom}.jpg'); echo $c, ' ', (int)(site_contraste($c) >= 7);`).split(' ');
const [bleu, luBleu] = couleur('bleu', '200, 160, 130', '40, 90, 220'), [jaune, luJaune] = couleur('jaune', '250, 220, 40', '250, 230, 90');
const rvb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
assert.ok(rvb(bleu)[2] > rvb(bleu)[0] && rvb(bleu)[2] > rvb(bleu)[1], `bleu sur fond de peau : ${bleu}`);
assert.deepEqual([luBleu, luJaune], ['1', '1'], `titre blanc lisible, même sur une photo jaune (${jaune})`);
assert.equal(couleur('gris', '90, 90, 90', '180, 180, 180')[0], '#8b112a');
assert.equal(php("echo site_photo_color(site_media_dir() . '/absente.jpg');"), '#8b112a');
assert.ok(JSON.parse(php("echo file_get_contents(site_media_dir() . '/couleurs.json');"))['bleu.jpg'] === bleu, 'couleur gardée : la photo n\'est relue qu\'une fois');

// typographie : le texte affiché, jamais les balises, les scripts ni les champs
const typo = (html) => execFileSync('php', ['-r', `$s = file_get_contents($argv[1]); $i = strpos($s, 'function typo_fr('); eval(substr($s, $i, strpos($s, "\\n}", $i) + 2 - $i)); echo typo_fr($argv[2]);`, new URL('../site/inc/render.php', import.meta.url).pathname, html]).toString();
for (const [avant, apres] of [
  ["<p title=\"l'un ?\">C'est l&#039;heure : « oui » ?</p>", "<p title=\"l'un ?\">C’est l’heure\u00a0: «\u00a0oui\u00a0»\u00a0?</p>"],
  ['<b>1 200 € et 10 %</b>', '<b>1\u00a0200\u00a0€ et 10\u00a0%</b>'],
  ["<script>a ? 'b' : c</script><textarea>d'ici !</textarea>", "<script>a ? 'b' : c</script><textarea>d'ici !</textarea>"],
  ['Sous 48 heures, 06 39 98 00 00', 'Sous 48\u00a0heures, 06\u00a039\u00a098\u00a000\u00a000'],
]) assert.equal(typo(avant), apres);

// mise à jour : les réglages de Louis restent, le reste reçoit l'affiche validée
const fiche = (id, titre, extra) => `$db->prepare("INSERT INTO offers(id, source, kind, title, images, extra, sort, updated_at) VALUES(?, 'manuel', 'spectacle', ?, '[\\"/a.jpg\\"]', ?, 5, '')")->execute(['${id}', '${titre}', '${JSON.stringify(extra)}']);`;
const apres = JSON.parse(php(`$db = db(); $db->exec('DELETE FROM offers'); ${fiche('a', 'Les kobolds', {})} ${fiche('b', 'Eva & Viktor', { couleur: '#112233', cadrage: { '/a.jpg': [10, 10] } })}
  ${fiche('c', 'Rémi Arteur Chantiste', { cadrage: { '/a.jpg': [50, 15] } })} ${fiche('d', 'Une autre fiche', {})} site_affiches_v16($db); site_affiches_v16($db);
  echo json_encode($db->query('SELECT id, title, extra, sort FROM offers ORDER BY sort, id')->fetchAll(PDO::FETCH_NUM));`)).map(([id, t, x]) => [id, t, JSON.parse(x)]);
assert.deepEqual(apres, [
  ['a', 'Les Kobolds', { couleur: '#1a6c71', cadrage: { '/a.jpg': [50, 30] } }], ['c', 'Rémi Arteur Chantiste', { cadrage: { '/a.jpg': [50, 0] }, couleur: '#8b112a' }],
  ['b', 'Eva & Viktor', { couleur: '#112233', cadrage: { '/a.jpg': [10, 10] } }], ['d', 'Une autre fiche', {}],
]);
for (const c of JSON.parse(php('echo json_encode(array_values(array_filter(array_map(fn($a) => $a[0] === "" ? 0 : (site_contraste($a[0]) < 6 ? $a[0] : 0), AFFICHES_V16))));'))) assert.fail(`couleur validée trop claire : ${c}`);

// commune : par nom, par code postal ou les deux ; le nom exact passe avant une ville plus peuplée (Bey, Beynost), la métropole avant l'outre-mer
for (const [q, code] of [['melun', '77288'], ['Melun (77)', '77288'], ['melun 77', '77288'], ['77000', '77288'], ['77288', '77288'], ['Ajaccio (2A)', '2A004'], ['Bey (01)', '01042'], ['bey', '71033'], ['saint-denis', '93066'], ['Saint-Denis (974)', '97411'], ['melun 56', ''], ['!!', '']])
  assert.equal(php(`echo site_communes_search('${q}')[0]['code'] ?? '';`), code, `commune cherchée : ${q}`);

fs.rmSync(racine, { recursive: true });
console.log('✓ affiches : couleur tirée de la photo, typographie, réglages gardés à la mise à jour ; communes par nom et code postal');
