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
const site = (fichier, nom, appel, arg = '') => execFileSync('php', ['-r', `$s = file_get_contents($argv[1]); $i = strpos($s, 'function ${nom}('); eval(substr($s, $i, strpos($s, "\\n}", $i) + 2 - $i)); echo ${appel};`, new URL(`../site/inc/${fichier}.php`, import.meta.url).pathname, arg]).toString();
const typo = (html) => site('render', 'typo_fr', 'typo_fr($argv[2])', html);
for (const [avant, apres] of [
  ["<p title=\"l'un ?\">C'est l&#039;heure : « oui » ?</p>", "<p title=\"l'un ?\">C’est l’heure\u00a0: «\u00a0oui\u00a0»\u00a0?</p>"],
  ['<b>1 200 € et 10 %</b>', '<b>1\u00a0200\u00a0€ et 10\u00a0%</b>'],
  ["<script>a ? 'b' : c</script><textarea>d'ici !</textarea>", "<script>a ? 'b' : c</script><textarea>d'ici !</textarea>"],
  ['Sous 48 heures, 06 39 98 00 00', 'Sous 48\u00a0heures, 06\u00a039\u00a098\u00a000\u00a000'],
  ['2 × 45 min ou 3 × 30 min', '2\u00a0×\u00a045\u00a0min ou 3\u00a0×\u00a030\u00a0min'],
  ['Préparer son 14 juillet, le 5 août 2027', 'Préparer son 14\u00a0juillet, le 5\u00a0août 2027'],
  ['<h2>Le rendez-vous</h2><p class="small">Tir F4-T2, L2 PLATESV-D-2024-000000</p>', '<h2>Le <span class="nb">rendez-vous</span></h2><p class="small">Tir <span class="nb">F4-T2</span>, L2 <span class="nb">PLATESV-D-2024-000000</span></p>'],
  ['<p>post-apocalyptique</p><summary>Peut-on venir</summary><a class="btn">Prendre rendez-vous</a>', '<p>post-apocalyptique</p><summary>Peut-on venir</summary><a class="btn">Prendre rendez-vous</a>'],
]) assert.equal(typo(avant), apres);

// grilles sur ordinateur : la dernière ligne la mieux remplie (affiches en 4, 5 ou 6 colonnes, photos en 4 ou 3)
const colonnes = (choix, ...n) => n.map((k) => +site('blocks', 'colonnes', `colonnes(${k}, [${choix}])`));
assert.deepEqual(colonnes([4, 5, 6], 3, 6, 8, 9, 10, 19, 21), [4, 6, 4, 5, 5, 4, 4]);
assert.deepEqual(colonnes([4, 3], 4, 5, 6, 7, 9), [4, 3, 3, 4, 3]);

// cadrage : le réglage habituel (50, 25) vient de la feuille de style, un centrage choisi est respecté
assert.equal(php("foreach ([null, [50, 25], [50, 50], [10, 0]] as $c) echo site_img_pos(['extra' => ['cadrage' => ['/a.jpg' => $c]]], '/a.jpg'), '|';"), '||50% 50%|10% 0%|');

// photos : des versions WebP jamais plus larges que l'original, annoncées à leur vraie largeur ; deux points par pixel suffisent aux écrans très fins
const rendu = new URL('../site/inc/render.php', import.meta.url).pathname, image = (nom, l, h) => `$i = imagecreatetruecolor(${l}, ${h}); imagefilledrectangle($i, 0, 0, ${l}, 20, 0x3060c0); imagejpeg($i, site_media_dir() . '/${nom}.jpg');`;
const balise = (nom, l, h) => php(`const SITE_DIR = ''; require_once '${rendu}'; ${image(nom, l, h)} echo img_tag('/media/${nom}.jpg', '', '', true, '(min-width: 900px) 300px, 47vw');`);
assert.match(balise('aaaaaaaaaaaaaaaa', 600, 450), /^<picture><source type="image\/webp" srcset="\/media\/a{16}-360\.webp 360w, \/media\/a{16}-480\.webp 480w, \/media\/a{16}-800\.webp 600w" sizes="\(min-width: 900px\) 300px, \(min-resolution: 2\.5dppx\) 31vw, 47vw"><img src="\/media\/a{16}\.jpg" alt="" width="600" height="450" loading="lazy"/);
assert.match(balise('bbbbbbbbbbbbbbbb', 2000, 1000), /-800\.webp 800w, \/media\/b{16}-1600\.webp 1600w" sizes/);
assert.equal(php("foreach ([360, 480, 800] as $w) { $f = site_media_small('aaaaaaaaaaaaaaaa.jpg', $w, 'webp'); $i = getimagesize($f); echo $i['mime'], ' ', $i[0], 'x', $i[1], ', '; } foreach ([160, 800] as $w) echo ($f = site_media_small('aaaaaaaaaaaaaaaa.jpg', $w)) ? getimagesize($f)[0] : 'original', ' '; echo var_export(site_media_small('absente.jpg', 480, 'webp'), true);"),
  'image/webp 360x270, image/webp 480x360, image/webp 600x450, 160 original NULL');

// accroche : des phrases entières, sinon une coupure à une virgule, jamais au milieu d'un groupe de mots
const accroche = (texte, max) => site('blocks', 'offer_text', `offer_accroche(['extra' => ['texte' => $argv[2]]], ${max})`, texte);
const suite = ' Et la suite est bien plus longue que la place disponible sur la fiche.';
assert.equal(accroche('Un homme arrive avec sa remorque et sourit au public.' + suite, 53), 'Un homme arrive avec sa remorque et sourit au public.');
assert.equal(accroche('Un homme, un brin original mais classique, arrive, sourit, puis ouvre enfin sa remorque devant les passants.' + suite, 80), 'Un homme, un brin original mais classique, arrive, sourit…');
assert.equal(accroche('Voici un texte sans aucune virgule ni point pour couper la phrase au bon endroit' + suite, 60), 'Voici un texte sans aucune virgule ni point pour couper la…');

// fiche : le paragraphe qui ouvre déjà la page n'est pas répété en tête du texte ; un texte d'un seul paragraphe reste entier
const corps = (texte, ouverture) => php(`const SITE_DIR = ''; require_once '${rendu}'; foreach (['blocks', 'views'] as $f) require_once dirname('${rendu}') . "/$f.php"; echo offer_body_html(['extra' => ['texte' => ${JSON.stringify(texte)}]], '${ouverture}');`);
assert.equal(corps('Trois  pirates en fuite.\n\nIls ont volé un coffre.', 'Trois pirates en fuite.'), '<p>Ils ont volé un coffre.</p>');
assert.equal(corps('Trois pirates en fuite. Un coffre volé.\n\nLa suite.', 'Trois pirates en fuite.'), '<p>Trois pirates en fuite. Un coffre volé.</p><p>La suite.</p>');
assert.equal(corps('Trois pirates en fuite.', 'Trois pirates en fuite.'), '<p>Trois pirates en fuite.</p>');

// coquilles : corrigées une fois, sans effet sur un texte déjà juste
assert.equal(php('echo json_encode(array_values(array_filter(SITE_TYPO_FIXES, fn($p) => site_fix_typos($p[0]) !== $p[1] || site_fix_typos($p[1]) !== $p[1])));'), '[]');

// mise à jour, jouée deux fois : les réglages de Louis restent, le reste reçoit l'affiche validée
const fiche = (id, titre, extra) => `$db->prepare("INSERT INTO offers(id, source, kind, title, images, extra, sort, updated_at) VALUES(?, 'manuel', 'spectacle', ?, '[\\"/a.jpg\\"]', ?, 5, '')")->execute(['${id}', '${titre}', '${JSON.stringify(extra)}']);`;
php(`$db = db(); $db->exec('DELETE FROM offers'); ${fiche('a', 'Les kobolds', {})} ${fiche('b', 'Eva & Viktor', { couleur: '#112233', cadrage: { '/a.jpg': [10, 10] } })}
  ${fiche('c', 'Rémi Arteur Chantiste', { cadrage: { '/a.jpg': [50, 15] } })} ${fiche('d', 'Une autre fiche', { texte: 'Animation déambulatoir', photos: ['9cefea1096e1a6a5.jpg'], cadrage: { '/media/9cefea1096e1a6a5.jpg': [20, 20] } })}
  $i = imagecreatetruecolor(300, 400); imagefilledrectangle($i, 0, 0, 299, 399, 0xffffff); imagefilledrectangle($i, 52, 52, 247, 347, 0); imagefilledrectangle($i, 64, 64, 235, 335, 0x3060c0); imagejpeg($i, site_media_dir() . '/9cefea1096e1a6a5.jpg'); $db->exec('PRAGMA user_version = 15');`);
php("db()->exec('PRAGMA user_version = 15');");
const apres = JSON.parse(php("echo json_encode(db()->query('SELECT id, title, extra FROM offers ORDER BY sort, id')->fetchAll(PDO::FETCH_NUM));")).map(([id, t, x]) => [id, t, JSON.parse(x)]);
assert.deepEqual(apres, [
  ['a', 'Les Kobolds', { couleur: '#1a6c71', cadrage: { '/a.jpg': [50, 30] } }], ['c', 'Rémi Arteur Chantiste', { cadrage: { '/a.jpg': [50, 0] }, couleur: '#8b112a' }],
  ['b', 'Eva & Viktor', { couleur: '#112233', cadrage: { '/a.jpg': [10, 10] } }], ['d', 'Une autre fiche', { texte: 'Animation déambulatoire', photos: ['0467418bf0b4ac16.jpg'], cadrage: { '/media/0467418bf0b4ac16.jpg': [20, 20] } }],
]);
assert.equal(php("$i = imagecreatefromjpeg(site_media_dir() . '/0467418bf0b4ac16.jpg'); $c = imagecolorat($i, 0, 0); echo imagesx($i), ' ', imagesy($i), ' ', ($c & 255) > 150 && ($c >> 16) < 90 ? 'photo' : 'cadre', ' ', (int)is_file(site_media_dir() . '/9cefea1096e1a6a5.jpg');"), '168 268 photo 1', 'cadre imprimé enlevé, original gardé');
for (const c of JSON.parse(php('echo json_encode(array_values(array_filter(array_map(fn($a) => $a[0] === "" ? 0 : (site_contraste($a[0]) < 6 ? $a[0] : 0), AFFICHES_V16))));'))) assert.fail(`couleur validée trop claire : ${c}`);

// commune : par nom, par code postal ou les deux ; le nom exact passe avant une ville plus peuplée (Bey, Beynost), la métropole avant l'outre-mer
for (const [q, code] of [['melun', '77288'], ['Melun (77)', '77288'], ['melun 77', '77288'], ['77000', '77288'], ['77288', '77288'], ['Ajaccio (2A)', '2A004'], ['Bey (01)', '01042'], ['bey', '71033'], ['saint-denis', '93066'], ['Saint-Denis (974)', '97411'], ['melun 56', ''], ['!!', '']])
  assert.equal(php(`echo site_communes_search('${q}')[0]['code'] ?? '';`), code, `commune cherchée : ${q}`);

fs.rmSync(racine, { recursive: true });
console.log('✓ affiches : couleur tirée de la photo, typographie, réglages gardés à la mise à jour ; communes par nom et code postal');
