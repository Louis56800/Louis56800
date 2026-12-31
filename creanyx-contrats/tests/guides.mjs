// Pages de référencement : liens, tableaux, tests à questions et articles programmés. Sans navigateur : node tests/guides.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const racine = fs.mkdtempSync(path.join(os.tmpdir(), 'crx-guides-')), lib = `${racine}/public_html/contrat/lib`;
fs.cpSync(new URL('../app/lib', import.meta.url), lib, { recursive: true });
const php = (code) => JSON.parse(execFileSync('php', ['-r', `foreach (['db', 'catalog', 'site', 'site-content'] as $f) require_once "${lib}/$f.php"; echo json_encode(${code});`], { maxBuffer: 1e8 }).toString());
const pages = php('site_default_pages()'), propres = php("array_map(fn($p) => site_blocks_clean($p['blocks']), site_default_pages())");
const routes = new Set([...Object.keys(pages), 'spectacles', 'plan-du-site', 'fiche-fournisseur', 'actualites'].map((s) => `/${s}/`)).add('/');

for (const [slug, p] of Object.entries(pages)) {
  const texte = JSON.stringify(p.blocks);
  // chaque lien interne mène à une page, une fiche ou un fichier du site
  for (const [, u] of texte.replaceAll('\\/', '/').matchAll(/(?:\]\(|"href":")(\/[^)"#?]*)/g))
    assert.ok(routes.has(u) || /^\/spectacles\/[a-z0-9-]+\/$/.test(u) || (u.startsWith('/assets/') && fs.existsSync(new URL(`../site${u}`, import.meta.url))), `${slug} : lien vers ${u}`);
  // une page ouverte puis enregistrée dans l'éditeur ne perd rien
  p.blocks.forEach((b, i) => Object.entries(b).forEach(([k, v]) => { if (typeof v === 'string' && k in propres[slug][i]) assert.equal(propres[slug][i][k], v.trim(), `${slug} : ${k} coupé`); }));
  for (const b of p.blocks.filter((x) => x.type === 'tableau')) {
    const n = b.lignes.split('\n').map((l) => l.split('|').length);
    assert.ok(n.length > 1 && n.every((x) => x === n[0]), `${slug} : tableau « ${b.title} » bancal`);
  }
  for (const b of p.blocks.filter((x) => x.type === 'test')) {
    const nb = b.questions.map((q) => q.options.split('|').length), cond = b.reponses.map((r) => [...r.si.matchAll(/(\d+)=(\d+)/g)].map((m) => [m[1] - 1, +m[2]]));
    assert.ok(cond.flat().every(([q, c]) => c >= 1 && c <= nb[q]), `${slug} : condition sans question ou sans choix`);
    let cas = [[]]; for (const n of nb) cas = cas.flatMap((c) => Array.from({ length: n }, (_, i) => [...c, i + 1]));
    const servies = new Set();
    for (const c of cas) { const i = cond.findIndex((l) => l.every(([q, v]) => c[q] === v)); assert.notEqual(i, -1, `${slug} : aucune réponse pour ${c}`); servies.add(i); }
    assert.equal(servies.size, cond.length, `${slug} : une réponse ne peut jamais s'afficher`);
  }
}
for (const s of ['prix-feu-artifice', 'licence-entrepreneur-spectacles', 'arbre-de-noel-entreprise', 'costumes/medieval']) assert.ok(pages[s], s);

// article : visible à sa date, pas avant ; en brouillon, jamais
const article = (slug, jours, statut = 'publie') => `site_page_save('actualites/${slug}', ['title' => '${slug}', 'status' => '${statut}', 'blocks' => [['type' => 'article', 'title' => 'T', 'date' => date('Y-m-d', time() + ${jours} * 86400)]]])`;
assert.deepEqual(php(`[${article('hier', -1)} && ${article('demain', 1)} && ${article('cache', -1, 'brouillon')}, array_column(site_articles(), 'title'), (bool)site_page('actualites/hier'), (bool)site_page('actualites/demain'), (bool)site_page('actualites/demain', true), array_column(array_filter(site_pages_all(), fn($p) => $p['slug'] === 'actualites/demain'), 'status')]`),
  [true, ['hier'], true, false, true, ['programme']]);
assert.deepEqual(php("array_column(site_blocks_clean([['type' => 'article', 'date' => '2027-02-31'], ['type' => 'article', 'date' => '2027-02-28']]), 'date')"), ['', '2027-02-28']);

fs.rmSync(racine, { recursive: true });
console.log(`✓ ${Object.keys(pages).length} pages : liens, tableaux et tests complets ; un article paraît à sa date`);
