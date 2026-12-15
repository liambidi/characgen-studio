import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, extname, join, relative, resolve, sep } from 'node:path';
import JSZip from 'jszip';

const source = resolve(process.env.CHARACGEN_FUNCTIONS_SRC || 'netlify/functions');
const fonctions = resolve(process.env.CHARACGEN_FUNCTIONS_DIST || '.netlify/functions');
const edge = resolve(process.env.CHARACGEN_EDGE_DIST || '.netlify/edge-functions-dist');
const site = resolve(process.env.CHARACGEN_PUBLISH_DIR || 'dist');
const lireJson = async (path) => JSON.parse(await readFile(path, 'utf8'));
const empreinte = (octets) => createHash('sha256').update(octets).digest('hex');
const nomFonction = (nom) => basename(nom, extname(nom));

const fichiersSite = (await readdir(site, { recursive: true, withFileTypes: true }))
  .filter((fichier) => fichier.isFile())
  .map(({ parentPath, name }) => relative(site, join(parentPath, name)).split(sep).join('/')).sort();
assert.ok(fichiersSite.includes('index.html'), 'Page d’entrée absente du dossier publié');
const empreinteSite = createHash('sha256');
const empreintesFichiers = {};
const empreintesFonctions = {};
const empreintesEdge = {};
for (const fichier of fichiersSite) {
  const hash = empreinte(await readFile(join(site, fichier)));
  empreintesFichiers[fichier] = hash;
  empreinteSite.update(JSON.stringify([fichier, hash]));
}
const empreinteStatique = empreinteSite.digest('hex');
console.log(`Site statique, ${fichiersSite.length} fichiers · SHA-256 ${empreinteStatique}`);

async function extraireZip(octets, dossier) {
  const zip = await JSZip.loadAsync(octets, { checkCRC32: true });
  for (const fichier of Object.values(zip.files)) {
    const chemin = resolve(dossier, fichier.name);
    assert.ok(chemin.startsWith(dossier + sep), `Entrée ZIP hors du dossier : ${fichier.name}`);
    if (fichier.dir) {
      await mkdir(chemin, { recursive: true });
    } else {
      assert.equal(fichier.name, fichier.unsafeOriginalName, 'Chemin ZIP normalisé à l’extraction');
      await mkdir(resolve(chemin, '..'), { recursive: true });
      await writeFile(chemin, await fichier.async('nodebuffer'));
    }
  }
}

const testerEntree = `
  import assert from 'node:assert/strict';
  import { readFile } from 'node:fs/promises';
  import { resolve } from 'node:path';
  import { pathToFileURL } from 'node:url';

  const [nom, statut] = process.argv.slice(1);
  const entree = './___netlify-entry-point.mjs';
  const contenu = await readFile(entree, 'utf8');
  const cible = contenu.match(/getLambdaHandler\\(['"](\\.\\/[^'"]+)['"]\\)/)?.[1];
  assert.ok(cible, 'Point d’entrée applicatif absent du lanceur Netlify');
  // AWS fournit ce global à l’ouverture du module. Le test appelle ensuite le handler applicatif.
  globalThis.awslambda = { streamifyResponse: (handler) => handler };
  const { handler } = await import(pathToFileURL(resolve(entree)));
  assert.equal(typeof handler, 'function', 'Handler Lambda Netlify');
  const { default: fonction } = await import(pathToFileURL(resolve(cible)));
  assert.equal(typeof fonction, 'function', 'Handler applicatif');
  if (statut) {
    const req = new Request('http://127.0.0.1/' + nom, { method: 'OPTIONS' });
    assert.equal((await fonction(req)).status, Number(statut), 'Réponse de la fonction extraite');
  }
`;

const controlesHttp = {
  'analyse-statut': 400,
  'analyse-transfert': 405,
  compte: 405,
  'projets-compte': 405,
};

const manifest = await lireJson(join(fonctions, 'manifest.json'));
const sources = await readdir(source, { withFileTypes: true });
const attendues = sources.filter((fichier) => fichier.isFile() && /\.[cm]?[jt]s$/.test(fichier.name))
  .map(({ name }) => nomFonction(name)).sort();
assert.ok(attendues.length, 'Aucune fonction Node à vérifier');
assert.deepEqual(manifest.functions.map(({ name }) => name).sort(), attendues, 'Fonctions Node du manifeste');

const temporaire = await mkdtemp(join(tmpdir(), 'characgen-netlify-'));
try {
  for (const fonction of manifest.functions) {
    const chemin = join(fonctions, `${fonction.name}.zip`);
    assert.equal(resolve(fonction.path), chemin, 'Archive référencée par Netlify');
    const archive = await readFile(chemin);
    const dossier = join(temporaire, fonction.name);
    await extraireZip(archive, dossier);

    // Hors du dépôt et sans NODE_PATH, un paquet manquant dans le ZIP fait échouer Node.
    const env = { ...process.env };
    delete env.NODE_PATH;
    delete env.NODE_OPTIONS;
    execFileSync(process.execPath, [
      '--input-type=module', '--eval', testerEntree, fonction.name, String(controlesHttp[fonction.name] || ''),
    ], { cwd: dossier, env, stdio: 'inherit', timeout: 15_000 });
    empreintesFonctions[fonction.name] = empreinte(archive);
    console.log(`ZIP ${fonction.name} extrait et chargé · SHA-256 ${empreintesFonctions[fonction.name]}`);
  }

  const manifesteEdge = await lireJson(join(edge, 'manifest.json'));
  const routes = [...manifesteEdge.routes, ...(manifesteEdge.post_cache_routes || [])];
  assert.ok(routes.some(({ function: nom, path }) => nom === 'gemini' && path === '/api/gemini'),
    'Route Edge /api/gemini absente');
  const dossierEdge = join(temporaire, 'edge');
  await mkdir(dossierEdge);
  assert.ok(manifesteEdge.bundles.some(({ format }) => ['eszip2', 'tar'].includes(format)), 'Bundle Edge absent');
  for (const { asset, format } of manifesteEdge.bundles) {
    const chemin = resolve(edge, asset);
    assert.equal(relative(edge, chemin), basename(asset), 'Chemin de bundle Edge inattendu');
    const octets = await readFile(chemin);
    const hash = empreinte(octets);
    assert.equal(asset.split('.')[0], hash, 'Empreinte annoncée du bundle Edge');
    if (format === 'tar') {
      execFileSync('tar', ['-xzf', chemin, '-C', dossierEdge], { stdio: 'inherit', timeout: 15_000 });
      await readFile(join(dossierEdge, 'edge-functions', 'gemini.ts'));
    } else {
      assert.equal(format, 'eszip2', 'Format Edge inattendu');
      assert.equal(octets.subarray(0, 8).toString(), 'ESZIP_V2', 'Signature du bundle Edge');
    }
    console.log(`Bundle Edge ${format} · SHA-256 ${hash}`);
    empreintesEdge[asset] = hash;
  }
  await writeFile(resolve(fonctions, '..', 'verification-characgen.json'), JSON.stringify({
    revision: process.env.GITHUB_SHA || process.env.COMMIT_REF, runtime: process.version,
    empreinteStatique, empreintesFichiers, empreintesFonctions, empreintesEdge,
  }, null, 2));
} finally {
  await rm(temporaire, { recursive: true, force: true });
}
