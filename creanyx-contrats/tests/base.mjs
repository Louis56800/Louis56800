// Copie horaire de la base (lib/archive.php), sans navigateur : node tests/base.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const racine = fs.mkdtempSync(path.join(os.tmpdir(), 'crx-base-')), data = `${racine}/creanyx-contrats-data`, dossier = `${data}/copies`;
fs.cpSync(new URL('../app/lib', import.meta.url), `${racine}/public_html/contrat/lib`, { recursive: true });
const php = (code) => execFileSync('php', ['-r', `foreach (['db', 'archive'] as $f) require "${racine}/public_html/contrat/lib/$f.php"; ${code}`]).toString();
const lire = (fichier, q) => execFileSync('php', ['-r', 'echo (new PDO("sqlite:" . $argv[1]))->query($argv[2])->fetchColumn();', fichier, q]).toString();
const jour = new Date().toISOString().slice(0, 10), temoin = "SELECT v FROM meta WHERE k = 'temoin'";

// copie faite pendant que la base est ouverte et que son dernier changement est encore dans le journal
const nom = php("meta_set('temoin', 'premier'); echo base_copier();");
assert.match(nom, new RegExp(`^contrats-${jour}-v\\d+\\.sqlite$`));
assert.deepEqual([fs.readdirSync(dossier), lire(`${dossier}/${nom}`, temoin), lire(`${dossier}/${nom}`, 'PRAGMA integrity_check')], [[nom], 'premier', 'ok'], 'copie complète, aucun fichier provisoire');

php("meta_set('temoin', 'second'); base_copier();");
assert.deepEqual([fs.readdirSync(dossier), lire(`${dossier}/${nom}`, temoin)], [[nom], 'second'], 'même jour : la copie est remplacée');

const avant = nom.replace(/v\d+/, 'v1'); fs.renameSync(`${dossier}/${nom}`, `${dossier}/${avant}`);
for (const j of [6, 8]) { const f = `${dossier}/contrats-${j}.sqlite`, d = Date.now() / 1000 - j * 86400; fs.writeFileSync(f, ''); fs.utimesSync(f, d, d); }
php('base_copier();');
assert.deepEqual(fs.readdirSync(dossier).sort(), [avant, nom, 'contrats-6.sqlite'].sort(), "la copie d'avant une mise à jour reste, celles de plus de 7 jours partent");

assert.match(php("db()->beginTransaction(); try { base_copier(); } catch (Throwable $e) { echo $e->getMessage(); }"), /VACUUM/);
assert.equal(fs.readdirSync(dossier).length, 3, 'copie refusée : rien ne reste sur le disque');

fs.rmSync(racine, { recursive: true });
console.log('✓ copie de la base : complète, une par jour et par version, gardée 7 jours');
