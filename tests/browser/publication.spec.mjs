import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { expect, test as base } from '@playwright/test';
import JSZip from 'jszip';
import { jsPDF } from 'jspdf';
import LZString from 'lz-string';
import { preview } from 'vite';

const test = base.extend({
  origine: [async ({}, use) => {
    if (process.env.CHARACGEN_TEST_ORIGIN) {
      await use(process.env.CHARACGEN_TEST_ORIGIN);
      return;
    }
    const serveur = await preview({
      configFile: false,
      publicDir: false,
      build: { outDir: process.env.CHARACGEN_PUBLISH_DIR || 'dist' },
      preview: {
        host: '127.0.0.1',
        port: 0,
        headers: JSON.parse(process.env.CHARACGEN_PREVIEW_HEADERS || '{}'),
      },
    });
    try {
      await use(`http://127.0.0.1:${serveur.httpServer.address().port}`);
    } finally {
      await serveur.close();
    }
  }, { scope: 'worker' }],
  page: async ({ page, origine }, use) => {
    const erreurs = [];
    page.on('pageerror', (erreur) => erreurs.push(erreur.message));
    page.on('console', (message) => {
      if (message.type() === 'error' && !/vide\.txt.*ne contient aucun octet|Ce PDF ne contient pas de texte lisible/.test(message.text())) {
        erreurs.push(message.text());
      }
    });
    page.on('response', (reponse) => {
      if (reponse.status() >= 400) erreurs.push(`${reponse.status()} ${reponse.url()}`);
    });
    await page.route('**/*', (route) => {
      const requete = route.request();
      const url = new URL(requete.url());
      if (url.origin === origine && url.pathname === '/api/compte' && requete.method() === 'GET') {
        return route.fulfill({ json: { compte: null } });
      }
      if (url.origin === origine && !/^\/(?:api\/|\.netlify\/)/.test(url.pathname)) {
        return route.continue();
      }
      erreurs.push(`Requête inattendue : ${requete.method()} ${url.origin}${url.pathname}`);
      return route.abort();
    });
    await use(page);
    expect(erreurs).toEqual([]);
  },
});

test('importe un manuscrit et lit le texte extrait sans IA', async ({ page, origine }) => {
  const texte = 'À l’aube, le facteur aperçut une lumière derrière la verrière.';
  await page.goto(origine);
  const choix = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Importer mon texte' }).click();
  await page.getByRole('button', { name: 'Importer', exact: true }).click();
  await (await choix).setFiles({ name: 'verriere.txt', mimeType: 'text/plain', buffer: Buffer.from(texte) });
  await expect(page.getByRole('dialog')).toContainText('Fournisseur et type d’accès à choisir');
  await expect(page.getByRole('dialog')).toContainText(texte);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Vérifier et analyser' }).click();
  const dialogue = page.getByRole('dialog');
  await expect(dialogue).toContainText(texte);
  await page.keyboard.press('Escape');
  await expect(dialogue).toBeHidden();
});

test('enregistre puis applique une seed visuelle dans un autre récit du compte', async ({ page, origine }) => {
  const { getStore, setEnvironmentContext } = await import('@netlify/blobs');
  const { BlobsServer } = await import('@netlify/blobs/server');
  const { creerSession, ouvrirDonneesCompte } = await import('../../netlify/shared/compte.ts');
  const { default: projets } = await import('../../netlify/functions/projets-compte.mts');
  const { default: seeds } = await import('../../netlify/functions/seeds-compte.mts');
  const espace = await mkdtemp(join(tmpdir(), 'characgen-seeds-browser-'));
  const serveur = new BlobsServer({ directory: espace, logger() {} });
  const { port } = await serveur.start();
  const urlBlobs = `http://localhost:${port}`;
  setEnvironmentContext({ siteID: 'characgen-tests', token: 'factice', edgeURL: urlBlobs, uncachedEdgeURL: urlBlobs });
  const ancienSecret = process.env.CHARACGEN_ACCOUNT_SECRET;
  process.env.CHARACGEN_ACCOUNT_SECRET = 'f'.repeat(64);
  const compte = { id: '11111111-1111-4111-8111-111111111111', email: 'seeds@example.test' };
  const travaux = [];
  try {
    const magasin = ouvrirDonneesCompte(getStore, process.env.CHARACGEN_ACCOUNT_SECRET);
    const cookie = (await creerSession(new Request(origine), magasin, compte)).split(';')[0];
    await page.route(url => url.origin === origine && url.pathname === '/api/compte', route => route.fulfill({ json: { compte } }));
    await page.route(url => url.origin === origine && ['/api/projets-compte', '/api/seeds-compte'].includes(url.pathname), async route => {
      const entree = route.request();
      const req = new Request(entree.url(), { method: entree.method(),
        headers: { ...await entree.allHeaders(), cookie }, body: entree.postDataBuffer() ?? undefined });
      const resultat = req.url.includes('/api/seeds-compte') ? await seeds(req)
        : await projets(req, { waitUntil: promesse => travaux.push(promesse) });
      await route.fulfill({ status: resultat.status, headers: Object.fromEntries(resultat.headers), body: Buffer.from(await resultat.arrayBuffer()) });
    });
    const demo = JSON.parse(await readFile('public/demonstration.json', 'utf8'));
    const imageFichier = demo.project.scenes[0].fichierImage;
    const type = imageFichier.endsWith('.jpg') ? 'jpeg' : imageFichier.split('.').at(-1);
    const image = `data:image/${type};base64,${(await readFile(join('public/images-demonstration', imageFichier))).toString('base64')}`;
    const nora = { id: 'nora', name: 'Nora', role: 'Gardienne', physicalDescription: 'Un manteau jaune', status: 'completed', imageUrl: image };
    const charger = async (titre, characters, stylePrompt) => {
      await page.locator('input[accept=".json"]').setInputFiles({ name: 'projet.json', mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify({ version: '2.0', project: { titre, characters, stylePrompt, scenes: [],
          environments: [], fullText: 'Nora veille au port.', currentStep: 2 } })) });
      await expect(page.getByRole('button', { name: 'Seeds visuelles', exact: true })).toBeVisible();
    };
    const ouvrir = async () => {
      await page.getByRole('button', { name: 'Seeds visuelles', exact: true }).click();
      const panneau = page.getByRole('dialog', { name: 'Seeds visuelles' });
      await expect(panneau).toBeVisible();
      return panneau;
    };
    await page.goto(origine);
  await page.locator('.menu-accueil summary').click();
    await expect(page.getByRole('button', { name: 'Mon compte', exact: true })).toBeVisible();
    await charger('Le premier port', [nora], 'Aquarelle lavée');
    let panneau = await ouvrir();
    const source = panneau.getByLabel('Enregistrer depuis ce projet');
    await source.selectOption({ label: 'Personnage · Nora' });
    await panneau.getByRole('button', { name: 'Enregistrer la seed' }).click();
    await expect(panneau.getByRole('status')).toContainText('Nora');
    await source.selectOption({ label: 'Style · Le premier port' });
    await panneau.getByRole('button', { name: 'Enregistrer la seed' }).click();
    await expect(panneau.getByRole('status')).toContainText('Le premier port');
    await panneau.getByRole('button', { name: 'Fermer', exact: true }).click();
    const projetSauve = async titre => {
      const req = new Request(`${origine}/api/projets-compte`, { headers: { Cookie: cookie, 'X-CharacGen-Compte': compte.id } });
      return (await (await projets(req, {})).json()).find(fiche => fiche.titre === titre)?.id;
    };
    await expect.poll(() => projetSauve('Le premier port')).toBeTruthy();

    const noraDest = { ...nora, id: 'nora-suite', physicalDescription: 'Des bottes de marin', status: 'pending', imageUrl: undefined };
    await charger('Le deuxième port', [noraDest], 'Gravure');
    panneau = await ouvrir();
    const bibliotheque = panneau.getByLabel('Bibliothèque du compte');
    await bibliotheque.selectOption({ label: 'Personnage · Nora' });
    await expect(panneau.getByLabel('Fiche du projet')).toHaveValue('nora-suite');
    await expect(panneau.getByRole('img', { name: 'Nora' })).toBeVisible();
    await panneau.getByRole('button', { name: 'Remplacer l’image de référence' }).click();
    await expect(panneau.getByRole('status')).toContainText('appliquée à ce projet');
    await bibliotheque.selectOption({ label: 'Style · Le premier port' });
    await panneau.getByRole('button', { name: 'Appliquer le style' }).click();
    await expect(panneau.getByRole('status')).toContainText('appliquée à ce projet');
    await panneau.getByRole('button', { name: 'Fermer', exact: true }).click();
    await expect.poll(() => projetSauve('Le deuxième port')).toBeTruthy();
    await page.reload();
    await expect(page.locator('.reprise')).toContainText('Le deuxième port');
    await page.getByRole('button', { name: 'Reprendre le récit', exact: true }).click();
    panneau = await ouvrir();
    await expect(panneau.getByText('Style actif · Le premier port')).toBeVisible();
    await expect(panneau.getByLabel('Enregistrer depuis ce projet').getByRole('option', { name: 'Personnage · Nora' })).toHaveCount(1);
    await panneau.getByLabel('Bibliothèque du compte').selectOption({ label: 'Personnage · Nora' });
    await panneau.getByRole('button', { name: 'Retirer de la bibliothèque' }).click();
    await panneau.getByRole('button', { name: 'Confirmer le retrait' }).click();
    await expect(panneau.getByLabel('Enregistrer depuis ce projet').getByRole('option', { name: 'Personnage · Nora' })).toHaveCount(1);
  } finally {
    await Promise.allSettled(travaux);
    if (ancienSecret === undefined) delete process.env.CHARACGEN_ACCOUNT_SECRET;
    else process.env.CHARACGEN_ACCOUNT_SECRET = ancienSecret;
    await serveur.stop();
    await rm(espace, { recursive: true, force: true });
  }
});

test('préserve les accents et la ponctuation des manuscrits Windows-1252 et UTF-16', async ({ page, origine }) => {
  const texte = 'À l’aube, Zoë ouvre la fenêtre.';
  await page.goto(origine);
  await page.getByRole('button', { name: 'Importer mon texte' }).click();
  const fichier = page.locator('#file-upload');
  for (const [name, buffer] of [
    ['windows.txt', Buffer.from(texte.replace('’', '\x92'), 'latin1')],
    ['unicode.txt', Buffer.from('\uFEFF' + texte, 'utf16le')],
  ]) {
    await fichier.setInputFiles({ name, mimeType: 'text/plain', buffer });
    if (name === 'unicode.txt') await page.getByRole('dialog').getByRole('button', {name:'Remplacer le fichier', exact:true}).click();
    const dialogue = page.getByRole('dialog');
    await expect(dialogue).toContainText(texte);
    await page.keyboard.press('Escape');
    await expect(dialogue).toBeHidden();
  }
});

test('lit un PDF par colonne et signale une page dont l’ordre reste ambigu', async ({ page, origine }) => {
  const document = new jsPDF();
  document.text('Titre du récit', 105, 18, { align: 'center' });
  for (let rang = 1; rang <= 3; rang++) {
    document.text(`G${rang} Nora avance vers la porte.`, 15, 30 + rang * 8);
    document.text(`D${rang} Nadir la rejoint au bord du quai.`, 108, 30 + rang * 8);
  }
  document.addPage();
  for (let rang = 1; rang <= 2; rang++) {
    document.text(`A${rang} Un chemin longe la fenêtre.`, 15, 30 + rang * 8);
    document.text(`B${rang} Le village apparaît plus loin.`, 108, 30 + rang * 8);
  }
  await page.goto(origine);
  await page.getByRole('button', { name: 'Importer mon texte' }).click();
  await page.locator('#file-upload').setInputFiles({
    name: 'colonnes.pdf', mimeType: 'application/pdf', buffer: Buffer.from(document.output('arraybuffer')),
  });
  const apercu = page.getByRole('dialog');
  await expect(apercu).toContainText('Ordre de lecture à vérifier · pages 2.');
  const extrait = await apercu.getByRole('article', { name: 'Texte du document' }).innerText();
  expect(extrait.trimStart()).toMatch(/^Titre du récit/);
  expect(extrait.match(/[GD][123]/gu)).toEqual(['G1', 'G2', 'G3', 'D1', 'D2', 'D3']);
});

test('préserve le manuscrit des projets JSON bruts et compressés', async ({ page, origine }) => {
  const texte = 'À l’aube, la gardienne ouvre la fenêtre au-dessus du fleuve.';
  for (const [version, fullText] of [
    ['2.0', texte],
    ['2.0', LZString.compressToBase64(texte)],
    ['1.0', LZString.compressToUTF16(texte)],
  ]) {
    await page.goto(origine);
    await page.locator('input[accept=".json"]').setInputFiles({
      name: 'projet.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ version, project: { fullText, currentStep: 0 } })),
    });
    await page.getByRole('button', { name: 'Vérifier et analyser', exact: true }).click();
    await expect(page.getByRole('article', { name: 'Texte du document' })).toHaveText(texte);
  }
});

test('transforme un PDF bref sans personnage en livre', async ({ page, origine }) => {
  const texte = 'La lune monte derrière le mur.';
  const pdf = new jsPDF();
  pdf.text(texte, 20, 20);
  const demo = JSON.parse(await readFile('public/demonstration.json', 'utf8'));
  const exemple = demo.project.scenes[0].fichierImage;
  const image = (await readFile(join('public/images-demonstration', exemple))).toString('base64');
  const formatImage = exemple.endsWith('.jpg') ? 'jpeg' : exemple.split('.').at(-1);
  const compte = { id: '11111111-1111-4111-8111-111111111111', email: 'audit@example.test' };
  const appels = new Map();
  const demandesImage = [];
  const decor = { name: 'Le mur', type: 'outdoor', description: 'Un mur sous le ciel nocturne.' };
  const scene = {
    title: 'Lever de lune', originalTextExcerpt: texte, description: 'La lune monte au-dessus du mur.',
    location: decor.name, charactersPresent: [], sourcesVisuelles: [{ texte, origine: 'extrait' }],
  };
  const routeLocale = (chemin) => (url) => url.origin === origine && url.pathname === chemin;
  await page.route(routeLocale('/api/compte'), route => route.fulfill({ json: { compte, gemini: true, images: true } }));
  await page.route(routeLocale('/api/projets-compte'), route => route.fulfill({
    json: route.request().method() === 'GET' ? [] : { ok: true, revision: 'audit' },
  }));
  await page.route(routeLocale('/.netlify/functions/analyse-background'), route => {
    const { jobId, tache, text } = route.request().postDataJSON();
    expect(text.trim()).toBe(texte);
    appels.set(jobId, tache);
    return route.fulfill({ status: 202 });
  });
  await page.route(routeLocale('/.netlify/functions/analyse-statut'), route => {
    const tache = appels.get(new URL(route.request().url()).searchParams.get('id'));
    const resultat = tache === 'recit'
      ? { characters: [], environments: [decor], suggestedStyle: 'Aquarelle' }
      : { scenes: [scene] };
    return route.fulfill({ json: { etat: 'termine', resultat } });
  });
  await page.route(routeLocale('/api/gemini'), route => {
    demandesImage.push(route.request().postDataJSON().fn);
    return route.fulfill({ json: { result: `data:image/${formatImage};base64,${image}` } });
  });

  const bouton = name => page.getByRole('button', { name, exact: typeof name === 'string' });
  await page.goto(origine);
  await bouton('Importer mon texte').click();
  await page.locator('#file-upload').setInputFiles({
    name: 'lune.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdf.output('arraybuffer')),
  });
  await expect(page.getByRole('dialog')).toContainText(texte);
  await bouton('Lancer l’analyse').click();
  await bouton(/Générer les Fiches Personnages|Passer aux décors|Valider le casting/i).click();
  await bouton('Générer les références').click();
  await expect(page.getByRole('tab', { name: 'Décors (1)' })).toHaveAttribute('aria-selected', 'true');
  await bouton('Découper le récit en scènes').click();
  await bouton('Lancer le découpage').click();
  await bouton(/Générer le Storyboard/).click();
  await bouton('Valider la planche').click();
  await expect(page.getByText('Illustration validée')).toBeVisible();
  await page.locator('.prochaine').click();
  await bouton('Exporter le livre').click();
  const telechargement = page.waitForEvent('download');
  await page.getByRole('dialog').getByRole('button', { name: /^Web/ }).click();
  const livre = await JSZip.loadAsync(await readFile(await (await telechargement).path()), { checkCRC32: true });
  expect(await livre.file('livre.html').async('string')).toContain(texte);
  expect([...appels.values()]).toEqual(['recit', 'scenes']);
  expect(demandesImage).toEqual(['generateEnvironmentImage', 'generateSceneImage']);
});

test('change la langue sans perdre le manuscrit et mémorise le choix', async ({ page, origine }) => {
  const texte = 'À l’aube, le facteur aperçut une lumière derrière la verrière.';
  await page.goto(origine);
  await page.locator('.menu-accueil summary').click();
  const bouton = page.getByRole('button', { name: 'Passer le site en anglais' });
  await bouton.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page).toHaveURL(/\?lang=en$/);
  await expect(page.getByRole('button', { name: 'Switch the site to French' })).toBeFocused();

  await page.locator('.menu-accueil').getByRole('button', { name: 'Help', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('Help center');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Close', exact: true }).click();

  await page.goto(origine);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  const choix = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Import my text' }).click();
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await (await choix).setFiles({ name: 'verriere.txt', mimeType: 'text/plain', buffer: Buffer.from(texte) });
  await expect(page.getByRole('dialog')).toContainText(texte);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Review and analyse' })).toBeVisible();

  if (await page.locator('.outils-mobile summary').isVisible()) await page.locator('.outils-mobile summary').click();
  await page.getByRole('button', { name: 'Switch the site to French' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  await page.getByRole('button', { name: 'Vérifier et analyser' }).click();
  await expect(page.getByRole('dialog')).toContainText(texte);
  await page.keyboard.press('Escape');

  await page.goto(`${origine}/?lang=en`);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await page.locator('.menu-accueil summary').click();
  await expect(page.getByRole('button', { name: 'Switch the site to French' })).toBeVisible();
  expect(await page.locator('body').evaluate(body => body.scrollWidth)).toBeLessThanOrEqual(page.viewportSize().width);
});

async function ouvrirProjetIllustre(page, libelleOuvrir) {
  const exemple = JSON.parse(await readFile('public/demonstration.json', 'utf8'));
  exemple.project.currentStep = 9;
  for (const element of [...exemple.project.characters, ...exemple.project.environments, ...exemple.project.scenes]) {
    const fichier = element.fichierImage;
    const type = fichier.split('.').at(-1).replace('jpg', 'jpeg');
    element.imageUrl = `data:image/${type};base64,${(await readFile(join('public/images-demonstration', fichier))).toString('base64')}`;
    delete element.fichierImage;
  }
  const choix = page.waitForEvent('filechooser');
  if (!await page.locator('.ouvrir-copie').isVisible()) await page.locator('.menu-accueil summary').click();
  await page.getByRole('button', { name: libelleOuvrir, exact: true }).click();
  await (await choix).setFiles({
    name: 'récit-illustré.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(exemple)),
  });
}

test('ouvre un livre illustré et ses exports en anglais', async ({ page, origine }) => {
  await page.goto(`${origine}/?lang=en`);
  await ouvrirProjetIllustre(page, 'Open a backup');
  await expect(page.getByRole('button', { name: 'Contents', exact: true })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Next page' })).toBeEnabled();
  await page.getByRole('button', { name: 'Export book', exact: true }).click();
  const exportLivre = page.getByRole('dialog', { name: 'Export book' });
  await expect(exportLivre).toContainText('double-sided printing');
  await expect(exportLivre).toContainText('One stand-alone file');
});

test('guide Gaston avec sept exercices et ouvre le PDF exact du recueil', async ({ page, origine, request }) => {
  test.setTimeout(75_000);
  const nomPdf = 'Les-Recits-du-Grand-Baobab-impression-16x24.pdf';
  const cheminPdf = `/recits/${nomPdf}`;
  const fichiers = [];
  page.on('request', requete => fichiers.push(new URL(requete.url()).pathname));
  await page.addInitScript(() => {
    localStorage.setItem('characgen_densite_casting', 'liste');
    localStorage.setItem('characgen_densite_storyboard', 'planches');
  });
  await page.goto(origine);
  const lancement = page.getByRole('button', { name: 'Suivre le tutoriel avec Gaston' });
  const ouvrirRecueil = async (entree) => {
    const lien = entree.getByRole('link', { name: /^Ouvrir le recueil · PDF de 119 pages/ });
    await expect(lien).toHaveAttribute('href', cheminPdf);
    await expect(lien).toHaveAttribute('target', '_blank');
    const [sortie, onglet] = await Promise.all([
      page.context().waitForEvent('request', requete => new URL(requete.url()).pathname === cheminPdf),
      page.waitForEvent('popup'),
      lien.click(),
    ]);
    expect(sortie.isNavigationRequest()).toBe(true);
    await onglet.close();
  };
  await expect(page.getByRole('button', {name:'Essayer avec un exemple'})).toBeInViewport();
  await expect(lancement).toBeVisible();
  await expect(page.getByRole('button', { name: /Voir un exemple/ })).toHaveCount(0);
  await ouvrirRecueil(page);
  const avantTutoriel = fichiers.length;
  await lancement.click();
  const guide = page.getByRole('dialog', { name: 'Tutoriel · Gaston le Gibbon' });
  const verifierEtape = async (numero) => {
    await expect(guide.locator('[aria-current="step"]')).toContainText(String(numero), { timeout: 15_000 });
    const repere = guide.locator('.tutoriel__repere');
    await expect(repere).toHaveCount(1);
    await expect(repere).toBeInViewport();
    await expect(guide.locator('.tutoriel__fil')).toHaveText('Un panier pour Odette');
  };
  await expect(guide.getByText(/Aucun crédit utilisé/)).toBeVisible();
  await expect(guide.getByRole('button', { name: /Passer cet exercice/ })).toBeVisible();
  await verifierEtape(1);
  await page.screenshot({path:test.info().outputPath('tutoriel.png'), scale:'css'});
  const annotation = guide.locator('.tutoriel__annotation');
  const cible = guide.locator('.tutoriel__repere');
  const a = await annotation.boundingBox();
  const c = await cible.boundingBox();
  if (test.info().project.name === 'mobile') expect(a.y + a.height).toBeLessThan(c.y);
  else expect(c.x + c.width).toBeLessThan(a.x);
  const suivant = guide.getByRole('button', { name: /^(Suivant|Passer cet exercice)/ });
  const precedent = guide.getByRole('button', { name: 'Précédent', exact: true });
  const revenirImport = guide.getByRole('button', { name: 'Étape 1 · Le texte', exact: true });
  const revenirLivre = guide.getByRole('button', { name: 'Étape 7 · Livre', exact: true });
  const retour = guide.locator('.tutoriel__retour-exercice');
  await expect(precedent).toBeDisabled();
  await expect(revenirLivre).toBeDisabled();
  await expect(suivant).toBeInViewport();
  const halo = async element => expect(element).toHaveCSS('outline-color', 'rgb(255, 202, 82)');
  await halo(guide.getByRole('button', { name: 'Importer', exact: true }));
  await guide.getByRole('button', { name: 'Importer', exact: true }).click();
  await expect(guide.getByRole('heading', { name: 'Texte importé · Gaston le Gibbon' })).toBeFocused();
  await expect(retour).toContainText('disponible pour l’analyse');
  await expect(guide.locator('blockquote')).toContainText('un petit panier tressé');
  await guide.getByText('Lire tout le manuscrit de Gaston').click();
  await expect(guide).toContainText('Le soleil était haut dans le ciel');
  await expect(guide).toContainText('Que je peux choisir ma cadence');
  await suivant.click();
  await verifierEtape(2);
  await guide.getByText('Que signifie « Casting » ?', { exact: true }).click();
  await expect(guide.getByText('L’ensemble des personnages du récit.', { exact: false })).toBeVisible();
  const gaston = guide.getByRole('button', { name: /^Gaston,.*Ouvrir la fiche/ });
  const odette = guide.getByRole('button', { name: /^Madame Odette,.*Ouvrir la fiche/ });
  await halo(gaston);
  await gaston.click();
  await halo(odette);
  await guide.getByText('Lire la fiche complète', {exact:true}).click();
  await expect(guide.getByText('Traits', { exact: true })).toBeVisible();
  await expect(retour).toContainText('un accessoire à conserver');
  await odette.click();
  await expect(retour).toContainText('la chouette qui reçoit le panier');
  await suivant.click();
  await verifierEtape(3);
  const lieu = guide.getByLabel('Lieu de la scène 4', { exact: true });
  await halo(lieu);
  await lieu.selectOption('abords');
  await expect(retour).toContainText('Ce décor apparaît ailleurs');
  await lieu.selectOption('bureau');
  await expect(retour).toContainText('Son image servira de référence');
  await expect(guide.getByRole('img', { name: 'Le bureau de Madame Odette', exact: true })).toBeVisible();
  await suivant.click();
  await verifierEtape(4);
  await guide.getByText('Que signifie « Galerie de références » ?', { exact: true }).click();
  await expect(guide.getByText('Les portraits et les images de lieux que CharacGen réutilise', { exact: false })).toBeVisible();
  await gaston.click();
  await expect(guide.getByRole('img', { name: 'Portrait de Gaston', exact: true })).toBeVisible();
  await expect(retour).toContainText('le même personnage');
  const decors = guide.getByRole('tab', { name: /Décors/ });
  await halo(decors);
  await decors.click();
  await guide.getByRole('button', { name: /^Le bureau de Madame Odette,.*Ouvrir la fiche/ }).click();
  await expect(retour).toContainText('l’apparence de la pièce');
  await suivant.click();
  await verifierEtape(5);
  await guide.getByText('Que signifie « Découpage en scènes » ?', { exact: true }).click();
  await expect(guide.getByText('Le récit découpé en scènes.', { exact: false })).toBeVisible();
  const comparaison = guide.locator('.comparaison');
  for (const [nom, extrait, description, x] of [
    ['Gaston', 'Il', 'Gaston', 25], ['Le geste', 'tendit', 'tend', 42],
    ['Madame Odette', 'la chouette', 'Madame Odette', 84],
    ['Le panier', 'un petit panier tressé', 'un petit panier tressé', 57],
  ]) {
    await comparaison.getByRole('button', { name: nom, exact: true }).click();
    await expect(comparaison.locator('mark')).toHaveText([extrait, description]);
    await expect(comparaison.locator('figure span')).toHaveAttribute('style', new RegExp('left: ' + x + '%'));
  }
  const champ = guide.getByRole('textbox', { name: 'Description visuelle de la scène 4' });
  const confirmer = guide.getByRole('button', { name: 'Confirmer cette description' });
  await halo(confirmer);
  await guide.getByRole('button', { name: 'Aller à la description' }).click();
  await expect(champ).toBeFocused();
  await expect(champ).toBeInViewport();
  await champ.fill('Gaston tend son panier à Odette.');
  await confirmer.click();
  await expect(retour).toContainText('L’illustration d’origine reste inchangée');
  await guide.getByRole('button', { name: 'Rétablir la description d’origine' }).click();
  await expect(champ).toHaveValue('Gaston tend un petit panier tressé à Madame Odette.');
  await confirmer.click();
  await expect(retour).toContainText('Description confirmée');
  await suivant.click();
  await verifierEtape(6);
  await expect(guide.locator('.tutoriel__repere img')).toHaveAttribute('alt', /Un panier pour Odette/);
  await guide.getByRole('button', { name: 'Marquer à corriger' }).click();
  await expect(retour).toContainText('Illustration à corriger');
  const valider = guide.getByRole('button', { name: 'Valider la planche' });
  await valider.click();
  await expect(retour).toContainText('Illustration validée');
  await precedent.click();
  await verifierEtape(5);
  await expect(retour).toContainText('Description confirmée');
  await revenirImport.click();
  await verifierEtape(1);
  await expect(guide.getByRole('heading', { name: 'Texte importé · Gaston le Gibbon' })).toBeVisible();
  await guide.getByRole('button', { name: 'Étape 6 · Storyboard', exact: true }).click();
  await verifierEtape(6);
  await expect(valider).toHaveAttribute('aria-pressed', 'true');
  await suivant.click();
  await verifierEtape(7);
  await expect(guide.locator('.liseur-scene')).toHaveAttribute('aria-label', /Planche 4 sur 7$/);
  const sommaire = guide.getByRole('button', { name: 'Sommaire', exact: true });
  await halo(sommaire);
  await guide.getByRole('button', { name: 'Repérer le sommaire' }).click();
  await expect(sommaire).toBeInViewport();
  await sommaire.click();
  const panier = guide.getByRole('button', { name: 'Aller à la planche 4, Un panier pour Odette' });
  await halo(panier);
  await expect(panier).toBeInViewport();
  await guide.getByRole('button', { name: 'Aller à la planche 7, Sa propre cadence' }).click();
  await expect(retour).toContainText('Planche ouverte · Sa propre cadence');
  await expect(guide.locator('.liseur-scene')).toHaveAttribute('aria-label', /Planche 7 sur 7$/);
  await expect(guide.getByRole('button', { name: 'Exporter le livre' })).toHaveCount(0);
  expect(fichiers.slice(avantTutoriel).filter(chemin => chemin.startsWith('/images-demonstration/'))).toHaveLength(11);
  expect(fichiers).not.toContain(cheminPdf);

  await ouvrirRecueil(guide);
  const pdf = await request.get(new URL(cheminPdf, origine).href);
  expect(pdf.ok()).toBe(true);
  expect(pdf.headers()['content-type']).toContain('application/pdf');
  expect(createHash('sha256').update(await pdf.body()).digest('hex')).toBe(
    'c74e2180ea51075531df54ed32bf3afdc76cc373ed4eb24c426a2686f1b34d86',
  );
  const importer = guide.getByRole('button', { name: 'Importer mon manuscrit' });
  await expect(importer).toBeInViewport();
  await importer.click();
  await expect(guide).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Importer le manuscrit' })).toBeVisible();
  const choix = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Importer', exact: true }).click();
  await (await choix).setFiles({
    name: 'mon-manuscrit.txt', mimeType: 'text/plain', buffer: Buffer.from('Un manuscrit personnel à relire.'),
  });
  await expect(page.getByRole('dialog')).toContainText('Un manuscrit personnel à relire.');
  await page.keyboard.press('Escape');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Reprendre le récit' })).toBeVisible();
  await expect(page.locator('.reprise strong').filter({ hasText: /mon manuscrit/i })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Gaston le Gibbon', exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('characgen_densite_casting'))).toBe('liste');
  await page.locator('.menu-accueil summary').click();
  await page.locator('.menu-accueil').getByRole('button', { name: 'Aide', exact: true }).click();
  await page.getByRole('dialog', { name: 'Centre d’aide' })
    .getByRole('button', { name: 'Suivre le tutoriel avec Gaston' }).click();
  await verifierEtape(1);
  await expect(revenirLivre).toBeDisabled();
  await expect(guide.getByRole('button', { name: 'Importer', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(guide).toBeHidden();
  await page.getByRole('button', { name: 'Suivre le tutoriel avec Gaston', exact: true }).click();
  await verifierEtape(1);
  await suivant.click();
  await verifierEtape(2);
  await page.keyboard.press('Escape');
  await expect(guide).toBeHidden();
});

test('préserve le récit ouvert en passant du tutoriel à un nouvel import', async ({ page, origine }) => {
  const texte = 'Au bout du sentier, le jardinier a trouvé un carnet orange.';
  await page.goto(origine);
  await page.getByRole('button', { name: 'Importer mon texte' }).click();
  await page.locator('#file-upload').setInputFiles({
    name: 'Carnet du jardinier.txt', mimeType: 'text/plain', buffer: Buffer.from(texte),
  });
  await expect(page.getByRole('dialog')).toContainText(texte);
  await page.keyboard.press('Escape');
  if (test.info().project.name === 'mobile') {
    await page.locator('.outils-mobile summary').click();
    await page.getByRole('button', { name: 'Aide', exact: true }).click();
  } else await page.getByRole('button', { name: "Ouvrir l'aide" }).click();
  await page.getByRole('dialog', { name: 'Centre d’aide' })
    .getByRole('button', { name: 'Suivre le tutoriel avec Gaston' }).click();
  const guide = page.getByRole('dialog', { name: 'Tutoriel · Gaston le Gibbon' });
  for (let etape = 1; etape < 7; etape += 1) {
    await guide.getByRole('button', { name: /^(Suivant|Passer cet exercice)/ }).click();
  }
  await guide.getByRole('button', { name: 'Importer mon manuscrit' }).click();
  await expect(page.getByRole('heading', { name: 'Importer le manuscrit' })).toBeVisible();
  await page.reload();
  await expect(page.locator('.reprise strong')).toHaveText('Carnet du jardinier');
  await page.getByRole('button', { name: 'Reprendre le récit', exact: true }).click();
  await page.getByRole('button', { name: 'Vérifier et analyser' }).click();
  await expect(page.getByRole('dialog')).toContainText(texte);
});

test('importe un projet illustré, feuillette et télécharge les trois formats', async ({ page, origine }) => {
  await page.goto(origine);
  await expect(page.locator('.demo-livre')).toContainText('Extrait du Grand Baobab');
  await ouvrirProjetIllustre(page, 'Ouvrir une sauvegarde');

  await page.emulateMedia({ reducedMotion: 'reduce' });
  const precedente = page.getByRole('button', { name: 'Page précédente' });
  const suivante = page.getByRole('button', { name: 'Page suivante' });
  await expect(precedente).toBeDisabled();
  const liseur = page.locator('.liseur-scene');
  const positionInitiale = await liseur.getAttribute('aria-label');
  await suivante.click();
  await expect(liseur).not.toHaveAttribute('aria-label', positionInitiale);
  await page.keyboard.press('ArrowLeft');
  await expect(liseur).toHaveAttribute('aria-label', positionInitiale);
  await page.keyboard.press('ArrowRight');
  await expect(precedente).toBeEnabled();
  await precedente.click();
  await expect(liseur).toHaveAttribute('aria-label', positionInitiale);
  await page.getByRole('button', { name: 'Sommaire', exact: true }).click();
  await page.getByRole('button', { name: 'Aller à la planche 59, Un pas plus léger' }).click();
  await expect(page.locator('.liseur-gauche .liseur-illustration')).toBeVisible();
  await expect(liseur).toHaveAttribute('aria-label', /Planche 59 sur 59$/);

  const exporter = async (nom, extension) => {
    await page.getByRole('button', { name: 'Exporter le livre', exact: true }).click();
    const dialogue = page.getByRole('dialog', { name: 'Exporter le livre' });
    const selection = dialogue.getByRole('checkbox', { name: 'Exporter cette sélection de scènes en tant que livre partiel' });
    const travail = dialogue.getByRole('checkbox', { name: /^Exporter une version de travail/ });
    await expect(dialogue).toContainText('59 scènes illustrées sur 59.');
    await expect(dialogue).toContainText('Toutes les scènes seront incluses.');
    await expect(selection).toHaveCount(0);
    await expect(travail).toHaveCount(0);
    const telechargement = page.waitForEvent('download', { timeout: 30_000 });
    await dialogue.getByRole('button', { name: new RegExp(`^${nom}`) }).click();
    const fichier = await telechargement;
    expect(fichier.suggestedFilename()).toMatch(extension);
    expect(fichier.suggestedFilename()).not.toMatch(/_partiel|_travail/);
    return readFile(await fichier.path());
  };

  const pdf = await exporter('PDF', /\.pdf$/);
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  const epub = await JSZip.loadAsync(await exporter('EPUB', /\.epub$/), { checkCRC32: true });
  expect(await epub.file('mimetype')?.async('string')).toBe('application/epub+zip');
  expect(epub.file('META-INF/container.xml')).toBeTruthy();
  const web = await JSZip.loadAsync(await exporter('Web', /\.zip$/), { checkCRC32: true });
  expect(await web.file('livre.html')?.async('string')).toContain('<html');
  expect(web.file(/^images\/[^/]+$/)).toHaveLength(59);
});

test('mesure le chargement à froid sur un réseau mobile simulé', async ({ page, origine }) => {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false, latency: 150, downloadThroughput: 200_000, uploadThroughput: 90_000,
  });
  const ressources = [];
  page.on('response', (reponse) => {
    if (['stylesheet', 'script'].includes(reponse.request().resourceType())) ressources.push(reponse);
  });
  await page.goto(origine, { waitUntil: 'networkidle' });
  await expect(page.getByRole('button', { name: 'Suivre le tutoriel avec Gaston' })).toBeVisible();
  const tailles = await Promise.all(ressources.map(async (reponse) => {
    const corps = await reponse.body();
    return { bruts: corps.length, gzip: gzipSync(corps).length };
  }));
  const bruts = tailles.reduce((total, taille) => total + taille.bruts, 0);
  const gzip = tailles.reduce((total, taille) => total + taille.gzip, 0);
  console.log(`Accueil ${test.info().project.name}, réseau mobile simulé · JS/CSS ${bruts} octets bruts, ${gzip} gzip`);
  expect(bruts).toBeLessThan(625_000);
  expect(gzip).toBeLessThan(167_000);

  const demo = [];
  page.on('response', (reponse) => {
    if (/\/(?:demonstration\.json$|images-demonstration\/)/.test(new URL(reponse.url()).pathname)) demo.push(reponse);
  });
  const debut = Date.now();
  await page.getByRole('button', { name: 'Suivre le tutoriel avec Gaston' }).click();
  const guide = page.getByRole('dialog', { name: 'Tutoriel · Gaston le Gibbon' });
  await expect(guide.getByText('Étape 1 sur 7 · Le texte')).toBeVisible();
  const duree = Date.now() - debut;
  const taillesDemo = await Promise.all(demo.map(async (reponse) => (await reponse.body()).length));
  const volume = taillesDemo.reduce((total, taille) => total + taille, 0);
  console.log(`Démo ${test.info().project.name}, réseau mobile simulé · ${demo.length} ressources, ${volume} octets, ${duree} ms`);
  expect(demo).toHaveLength(12);
  for (let etape = 1; etape < 7; etape += 1) {
    await guide.getByRole('button', { name: /^(Suivant|Passer cet exercice)/ }).click();
  }
  await guide.getByRole('button', { name: 'Sommaire', exact: true }).click();
  await guide.getByRole('button', { name: /^Aller à la planche 1,/ }).click();
  await expect(page.locator('.liseur-gauche .liseur-illustration')).toBeVisible();
  const lectureMs = Date.now() - debut;
  console.log(`Première lecture du livre ${test.info().project.name} · ${lectureMs} ms`);
  expect(lectureMs).toBeLessThan(20_000);
  expect(volume).toBeLessThan(2_250_000);
});

test('signale un fichier vide et un PDF sans couche texte, puis affiche un manuscrit multilingue', async ({ page, origine }) => {
  await page.goto(origine);
  await page.getByRole('button', { name: 'Importer mon texte' }).click();
  const fichier = page.locator('#file-upload');
  const pdf = new jsPDF();
  pdf.rect(40, 40, 60, 60, 'F');
  await fichier.setInputFiles({ name: 'vide.txt', mimeType: 'text/plain', buffer: Buffer.alloc(0) });
  await expect(page.getByText(/ne contient aucun octet/i).first()).toBeVisible();
  await fichier.setInputFiles({ name: 'scan.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdf.output('arraybuffer')) });
  await expect(page.getByText(/reconnaissance de caractères/i).first()).toBeVisible();
  const texte = 'À l’aube, Αθήνα s’éveille. Потом начался дождь. Lise traverse la place.';
  await fichier.setInputFiles({ name: 'atlas.txt', mimeType: 'text/plain', buffer: Buffer.from(texte) });
  await expect(page.getByRole('dialog')).toContainText(texte);
});

test('conserve trois scènes sur trois dans les exports, y compris sans illustration', async ({ browser, page, origine }) => {
  const demo = JSON.parse(await readFile('public/demonstration.json', 'utf8'));
  const dossier = await mkdtemp(join(tmpdir(), 'characgen-export-'));
  const contexteLecture = await browser.newContext({ offline: true });
  try {
    const titre = 'Récit d’Élise — Αθήνα';
    const extraits = ['Pêche à l’aube près d’Αθήνα.', 'Scène sans planche. Снег идёт.', 'Élise retrouve les pêcheurs. Quai → village. Tiếng Việt.'];
    const projet = {
      ...demo,
      project: { ...demo.project, titre, fullText: extraits.join("\n\n"), currentStep: 9, scenes: await Promise.all(
        demo.project.scenes.slice(0, 3).map(async (scene, i) => {
          const image = i === 1 ? undefined : await readFile(join('public/images-demonstration', scene.fichierImage));
          const type = scene.fichierImage.endsWith('.jpg') ? 'jpeg' : scene.fichierImage.split('.').at(-1);
          return { ...scene, originalTextExcerpt: extraits[i], plageRecit: undefined, status: image ? 'completed' : 'pending',
            imageUrl: image && `data:image/${type};base64,${image.toString('base64')}` };
        }),
      ) },
    };
    await page.goto(origine);
    await page.locator('input[accept=".json"]').setInputFiles({
      name: 'projet.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(projet)),
    });
    const exporter = async (nom) => {
      await page.getByRole('button', { name: 'Exporter le livre', exact: true }).click();
      const dialogue = page.getByRole('dialog', { name: 'Exporter le livre' });
      await expect(dialogue).toContainText('Illustrations manquantes · 1');
      await expect(dialogue.getByRole('button', { name: new RegExp(`^${nom}`) })).toBeDisabled();
      await dialogue.getByRole('checkbox', { name: 'Exporter une version de travail', exact: true }).check();
      const attente = page.waitForEvent('download');
      await dialogue.getByRole('button', { name: new RegExp(`^${nom}`) }).click();
      const fichier = await attente;
      expect(fichier.suggestedFilename()).toContain('Récit');
      expect(fichier.suggestedFilename()).toContain('_travail.');
      return readFile(await fichier.path());
    };
    const pdf = await exporter('PDF');
    const { getDocument, OPS } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const lecturePdf = getDocument({ data: new Uint8Array(pdf), verbosity: 0 });
    const document = await lecturePdf.promise;
    try {
      const textePdf = [];
      for (let i = 1; i <= document.numPages; i++) {
        const pagePdf = await document.getPage(i);
        textePdf.push((await pagePdf.getTextContent()).items.map(({ str }) => str).join(' '));
      }
      expect(document.numPages).toBe(7);
      expect(textePdf[0]).toContain('Version de travail · illustrations manquantes');
      for (const [image, extrait] of [[2, extraits[0]], [6, extraits[2]]]) {
        const pageImage = await document.getPage(image);
        const cadre = pageImage.getViewport({ scale: 1 });
        expect(cadre.width * 25.4 / 72).toBeCloseTo(160);
        expect(cadre.height * 25.4 / 72).toBeCloseTo(240);
        expect(textePdf[image - 1]).toBe('');
        expect(textePdf[image]).toContain(extrait);
        const { fnArray, argsArray } = await pageImage.getOperatorList();
        const peinture = fnArray.indexOf(OPS.paintImageXObject);
        expect(peinture).toBeGreaterThan(0);
        const matrice = argsArray[fnArray.lastIndexOf(OPS.transform, peinture)];
        const [largeur, , , hauteur, x, y] = matrice;
        expect(largeur).toBeGreaterThanOrEqual(cadre.width - 0.05);
        expect(hauteur).toBeGreaterThanOrEqual(cadre.height - 0.05);
        expect(x + largeur / 2).toBeCloseTo(cadre.width / 2, 1);
        expect(y + hauteur / 2).toBeCloseTo(cadre.height / 2, 1);
      }
      for (const extrait of extraits) expect(textePdf.join(' ')).toContain(extrait);
      expect((await (await document.getPage(1)).getOperatorList()).fnArray).toContain(OPS.paintImageXObject);
    } finally {
      await lecturePdf.destroy();
    }

    const pdfEcran = await exporter('Lecture PDF');
    const lectureEcran = getDocument({ data: new Uint8Array(pdfEcran), verbosity: 0 });
    const documentEcran = await lectureEcran.promise;
    try {
      const ouverture = await documentEcran.getPage(2);
      expect(ouverture.getViewport({ scale: 1 }).width / 72 * 25.4).toBeCloseTo(108);
      expect((await ouverture.getOperatorList()).fnArray).toContain(OPS.paintImageXObject);
      expect((await (await documentEcran.getPage(3)).getTextContent()).items.map(({ str }) => str).join(' ')).toContain(extraits[0]);
      const texte = [];
      for (let i = 1; i <= documentEcran.numPages; i++) {
        texte.push((await (await documentEcran.getPage(i)).getTextContent()).items.map(({ str }) => str).join(' '));
      }
      for (const extrait of extraits) expect(texte.join(' ')).toContain(extrait);
    } finally {
      await lectureEcran.destroy();
    }

    const epub = await exporter('EPUB');
    const archiveEpub = await JSZip.loadAsync(epub, { checkCRC32: true });
    const chapitres = await Promise.all(archiveEpub.file(/planche.*\.xhtml$/).map((fichier) => fichier.async('string')));
    const opf = await archiveEpub.file('OEBPS/content.opf').async('string');
    expect(opf).toContain('pre-paginated');
    expect(chapitres).toHaveLength(extraits.length);
    expect(opf.match(/properties="page-spread-left"/g)).toHaveLength(extraits.length);
    expect(opf.match(/properties="page-spread-right"/g)).toHaveLength(extraits.length + 1);
    expect(await archiveEpub.file('OEBPS/illustration_01.xhtml').async('string')).toContain('href="planche_01.xhtml" rel="next"');
    expect(chapitres[0]).toContain('href="illustration_02.xhtml" rel="next"');
    expect(chapitres.at(-1)).not.toContain('rel="next"');
    for (const extrait of extraits) expect(chapitres.join(' ').replaceAll('</span><span>', '')).toContain(extrait);
    if (process.env.CHARACGEN_EPUBCHECK_JAR) {
      const chemin = join(dossier, 'livre.epub');
      await writeFile(chemin, epub);
      execFileSync(process.env.CHARACGEN_JAVA || 'java', ['-jar', process.env.CHARACGEN_EPUBCHECK_JAR, chemin],
        { stdio: 'inherit', timeout: 25_000 });
    }

    const web = await JSZip.loadAsync(await exporter('Web'), { checkCRC32: true });
    for (const fichier of Object.values(web.files)) {
      if (fichier.dir) continue;
      const chemin = resolve(dossier, fichier.name);
      expect(relative(dossier, chemin)).not.toMatch(/^\.\./);
      await mkdir(dirname(chemin), { recursive: true });
      await writeFile(chemin, await fichier.async('nodebuffer'));
    }
    const lecture = await contexteLecture.newPage();
    await lecture.route(/^https?:/, (route) => route.abort());
    await lecture.goto(pathToFileURL(join(dossier, 'livre.html')).href);
    for (const extrait of extraits) await expect(lecture.getByText(extrait)).toBeVisible();
    await writeFile(join(dossier, 'autonome.html'), await exporter('HTML'));
    await lecture.goto(pathToFileURL(join(dossier, 'autonome.html')).href);
    for (const largeur of [1280, 360]) {
      await lecture.setViewportSize({ width: largeur, height: 780 });
      await lecture.evaluate(() => window.scrollTo(0, 0));
      const avant = lecture.getByRole('button', { name: 'Page précédente' });
      const apres = lecture.getByRole('button', { name: 'Page suivante' });
      const pageEnHaut = selecteur => expect.poll(() => lecture.locator(selecteur).evaluate(page =>
        Math.abs(page.getBoundingClientRect().top - 16))).toBeLessThan(3);
      await expect(avant).toBeDisabled();
      await apres.click();
      await pageEnHaut('#planche-1 > .page-image');
      await lecture.keyboard.press('ArrowRight');
      await pageEnHaut(largeur > 800 ? '#planche-2 > .page-image' : '#planche-1 > .page-lecture');
      await avant.click();
      await pageEnHaut('#planche-1 > .page-image');
      await lecture.keyboard.press('ArrowLeft');
      await expect(avant).toBeDisabled();
      await lecture.getByRole('link', { name: 'Commencer la lecture' }).click();
      const disposition = await lecture.locator('.planche').first().evaluate(scene => ({
        colonnes: getComputedStyle(scene).gridTemplateColumns.split(' ').length,
        deborde: document.documentElement.scrollWidth > window.innerWidth,
      }));
      expect(disposition).toEqual({ colonnes: largeur > 800 ? 2 : 1, deborde: false });
      for (const image of await lecture.locator('img').all()) {
        await image.scrollIntoViewIfNeeded();
        await expect.poll(() => image.evaluate(element => element.complete && element.naturalWidth > 0)).toBe(true);
      }
      expect(await lecture.locator('.recit').allTextContents()).toEqual(extraits);
      expect(await lecture.locator('.planche').evaluateAll(planches => planches.every(planche =>
        planche.querySelectorAll('.page-image').length === 1 && planche.querySelectorAll('.page-lecture').length === 1
      ))).toBe(true);
      const tailles = await lecture.locator('.planche .page').evaluateAll(pages => pages.map(page => {
        const { width, height } = page.getBoundingClientRect();
        return [Math.round(width), Math.round(height)];
      }));
      expect(new Set(tailles.map(String)).size).toBe(1);
      await lecture.locator('h1').scrollIntoViewIfNeeded();
    }
  } finally {
    await contexteLecture.close();
    await rm(dossier, { recursive: true, force: true });
  }
});

test('demande confirmation puis marque la version de travail dans les trois formats', async ({ page, origine }) => {
  const demo = JSON.parse(await readFile('public/demonstration.json', 'utf8'));
  const exemple = demo.project.scenes[0];
  const image = await readFile(join('public/images-demonstration', exemple.fichierImage));
  const type = exemple.fichierImage.endsWith('.jpg') ? 'jpeg' : exemple.fichierImage.split('.').at(-1);
  const texte = 'À l’aube, la gardienne ouvre la fenêtre au-dessus du fleuve.';
  const titre = 'Le fleuve';
  const avertissementCouverture = 'Version de travail · scènes à vérifier';
  const avertissementScene = 'Scène à vérifier';
  const projet = {
    ...demo,
    project: {
      ...demo.project, titre, fullText: LZString.compressToBase64(texte), currentStep: 9,
      scenes: [{
        ...exemple, originalTextExcerpt: texte, status: 'completed', validationImage: 'a-corriger',
        imageUrl: `data:image/${type};base64,${image.toString('base64')}`,
      }],
    },
  };
  await page.goto(origine);
  await page.locator('input[accept=".json"]').setInputFiles({
    name: 'projet.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(projet)),
  });

  const formats = ['PDF', 'EPUB', 'Web'];
  const exportLivre = async (nom, versionTravail) => {
    await page.getByRole('button', { name: 'Exporter le livre', exact: true }).click();
    const dialogue = page.getByRole('dialog', { name: 'Exporter le livre' });
    const choixFormat = format => dialogue.getByRole('button', { name: new RegExp(`^${format}`) });
    const confirmation = dialogue.getByRole('checkbox', {
      name: 'Exporter une version de travail avec les scènes à vérifier',
    });
    if (versionTravail) {
      await expect(confirmation).not.toBeChecked();
      for (const format of formats) await expect(choixFormat(format)).toBeDisabled();
      await confirmation.check();
    } else {
      await expect(confirmation).toHaveCount(0);
    }
    await expect(choixFormat(nom)).toBeEnabled();
    const attente = page.waitForEvent('download');
    await choixFormat(nom).click();
    const fichier = await attente;
    expect(/_travail\./u.test(fichier.suggestedFilename())).toBe(versionTravail);
    return readFile(await fichier.path());
  };

  const { getDocument, OPS } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  for (const versionTravail of [true, false]) {
    if (!versionTravail) {
      const menuMobile = page.locator('.rail__etapes-mobile');
      if (await menuMobile.isVisible()) await menuMobile.click();
      const navigation = page.getByRole('navigation', { name: 'Étapes du projet' });
      await navigation.getByRole('button', { name: /^Illustrations,/ }).click();
      await page.getByRole('button', { name: 'Valider la planche', exact: true }).click();
      await expect(page.getByText('Illustration validée')).toBeVisible();
      await page.locator('.prochaine').click();
    }

    for (const format of formats) {
      const octets = await exportLivre(format, versionTravail);
      let couverture;
      let contenuScene;
      if (format === 'PDF') {
        const lecture = getDocument({ data: new Uint8Array(octets), verbosity: 0 });
        const document = await lecture.promise;
        try {
          expect(document.numPages).toBe(3);
          const textePDF = async pdfPage => (await pdfPage.getTextContent()).items.map(({ str }) => str).join(' ');
          couverture = await textePDF(await document.getPage(1));
          const planche = await document.getPage(2);
          contenuScene = await textePDF(await document.getPage(3));
          expect((await planche.getOperatorList()).fnArray).toContain(OPS.paintImageXObject);
        } finally {
          await lecture.destroy();
        }
      } else {
        const archive = await JSZip.loadAsync(octets, { checkCRC32: true });
        const fichiersImage = archive.file(/(?:^|\/)images\/[^/]+$/u);
        expect(fichiersImage).toHaveLength(1);
        expect(await fichiersImage[0].async('nodebuffer')).toEqual(image);
        if (format === 'EPUB') {
          couverture = await archive.file('OEBPS/titre.xhtml').async('string');
          contenuScene = await archive.file(/\/planche[^/]+\.xhtml$/u)[0].async('string');
        } else {
          const html = await archive.file('livre.html').async('string');
          couverture = html.match(/<header class="couverture">[\s\S]*?<\/header>/u)?.[0];
          contenuScene = html.match(/<section class="planche"[^>]*>[\s\S]*?<\/section>/u)?.[0];
        }
      }
      expect(couverture).toBeTruthy();
      expect(contenuScene.replaceAll('</span><span>', '')).toContain(texte);
      expect(couverture.includes(avertissementCouverture)).toBe(versionTravail);
      expect(contenuScene.includes(avertissementScene)).toBe(versionTravail);
    }
  }
});

test('empêche un PDF qui perdrait des caractères et conserve le récit dans EPUB et Web', async ({ page, origine }) => {
  const texte = 'À l’aube, Nora ouvre la fenêtre. 夜が明けた。舟が戻る。 ثم عاد القارب إلى الميناء.';
  const demo = JSON.parse(await readFile('public/demonstration.json', 'utf8'));
  const project = {
    ...demo.project, titre: 'Récit multilingue', fullText: LZString.compressToBase64(texte),
    currentStep: 9, characters: [], environments: [],
    scenes: [{ id: 'ouverture', title: 'Ouverture', description: 'Nora à la fenêtre.', originalTextExcerpt: texte, status: 'pending' }],
  };
  await page.goto(origine);
  await page.locator('input[accept=".json"]').setInputFiles({
    name: 'récit.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ ...demo, project })),
  });
  for (const [format, chemin] of [['EPUB', 'OEBPS/planche_01.xhtml'], ['Web', 'livre.html']]) {
    await page.getByRole('button', { name: 'Exporter le livre', exact: true }).click();
    const dialogue = page.getByRole('dialog', { name: 'Exporter le livre' });
    await expect(dialogue.getByText(/Caractères absents de la police PDF/)).toContainText('夜');
    await expect(dialogue.getByRole('button', { name: /^PDF/ })).toBeDisabled();
    await dialogue.getByRole('checkbox', { name: 'Exporter une version de travail', exact: true }).check();
    const attente = page.waitForEvent('download');
    await dialogue.getByRole('button', { name: new RegExp(`^${format}`) }).click();
    const fichier = await attente;
    const archive = await JSZip.loadAsync(await readFile(await fichier.path()));
    expect((await archive.file(chemin).async('string')).replaceAll('</span><span>', '')).toContain(texte);
  }
});

test('garde le périmètre d’un PDF mixte après réouverture et laisse le bouton Importer utilisable', async ({ page, origine }) => {
  const pdf = new jsPDF();
  const texte = 'Cette premiere page contient un texte assez long pour valider la lecture du manuscrit.';
  pdf.text(texte, 20, 20);
  pdf.addPage();
  for (let i = 3; i <= 501; i++) {
    pdf.addPage();
    pdf.text(i === 501 ? 'MARQUEUR DE FIN' : `Page ${i} du manuscrit`, 20, 20);
  }
  await page.goto(origine);
  const choix = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Importer mon texte' }).click();
  await page.getByRole('button', { name: 'Importer', exact: true }).click();
  await (await choix).setFiles({
    name: 'mixte.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdf.output('arraybuffer')),
  });
  const dialogue = page.getByRole('dialog');
  await expect(dialogue).toContainText('Ce PDF compte 501 pages');
  await expect(dialogue).toContainText('Pages sans texte extrait · 2.');
  await expect(dialogue).not.toContainText('MARQUEUR DE FIN');
  await page.keyboard.press('Escape');
  await expect(page.locator('.conseil-etape summary')).toBeVisible();
  await page.getByRole('button', { name: 'Remplacer le fichier', exact: true }).click({ trial: true });
  await page.getByRole('button', { name: 'Vérifier et analyser' }).click();
  await expect(dialogue).toContainText('Ce PDF compte 501 pages');
});


test('restaure une version illustrée dans une copie puis récupère le récit supprimé', async ({ page, origine, isMobile }, infos) => {
  if (isMobile) await page.setViewportSize({width: 320, height: 640});
  const bouton = (name, racine = page) => racine.getByRole('button', { name, exact: true });
  const histoire = 'Le renard attend dans la forêt.';
  const demo = JSON.parse(await readFile('public/demonstration.json', 'utf8'));
  const image = await readFile(join('public/images-demonstration', demo.project.scenes[0].fichierImage));
  const imageUrl = 'data:image/webp;base64,' + image.toString('base64');
  const projet = {
    version: '2.0',
    project: {
      titre: 'Les bois', fullText: LZString.compressToBase64(histoire), currentStep: 8,
      characters: [], environments: [],
      scenes: [{ id: 'bois', title: 'Sous les arbres', originalTextExcerpt: histoire,
        description: histoire, status: 'completed', imageUrl, validationImage: 'a-corriger' }],
    },
  };
  const capture = async nom => {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({path: infos.outputPath(nom + '.png')});
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize().width);
  };
  await page.goto(origine);
  await page.locator('input[accept=".json"]').setInputFiles({
    name: 'bois.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(projet)),
  });
  const ouvrirHistorique = async () => {
    if (isMobile) {
      const menu = page.locator('.outils-mobile');
      if (!await menu.evaluate(e => e.open)) await menu.locator('summary').click();
    } else await bouton('Sauvegarder le projet').click();
    await bouton('Versions du récit').click();
  };
  const dialogue = page.getByRole('dialog');
  await expect(page.getByText('Illustration à corriger', {exact:true})).toBeVisible();
  await ouvrirHistorique();
  await dialogue.getByRole('textbox').fill('Avant validation');
  await bouton('Créer une version', dialogue).click();
  await expect(dialogue).toContainText('Avant validation');
  await capture('historique');
  await bouton('Fermer', dialogue).focus();
  await page.keyboard.press('Alt+1');
  await expect(page.locator('.storyboard')).toBeAttached();
  await bouton('Fermer', dialogue).click();
  await bouton('Valider la planche').click();
  await expect(page.getByText('Illustration validée', {exact:true})).toBeVisible();
  await expect(page.locator('.entete-atelier')).toContainText('Enregistré dans ce navigateur');
  await page.reload();
  await expect(bouton('Reprendre le récit')).toBeInViewport({ratio: 1});
  await capture('reprise');
  await bouton('Reprendre le récit').click();
  await expect(page.getByText('Illustration validée', {exact:true})).toBeVisible();
  await ouvrirHistorique();
  await bouton('Restaurer une copie', dialogue).click();
  await expect(page.locator('.entete-atelier')).toContainText('Les bois (copie restaurée)');
  await expect(page.getByText('Illustration à corriger', {exact:true})).toBeVisible();
  await expect(page.getByRole('img', {name:'Illustration de la scène Sous les arbres'}).first()).toHaveAttribute('src', imageUrl);
  await expect(page.locator('.entete-atelier')).toContainText('Enregistré dans ce navigateur');
  await page.reload();
  await page.locator('.voir-recits').click();
  await expect(page.locator('.ouvrir-recit strong').filter({hasText:/^Les bois$/})).toBeVisible();
  const recent = page.locator('.bibliotheque li').first();
  await recent.locator('summary').click();
  await bouton('Supprimer ce récit', recent).click();
  await bouton('Supprimer', dialogue).click();
  await expect(recent.locator('strong')).toHaveText('Les bois');
  await page.locator('.fermer-recits').click();
  await page.locator('.menu-accueil summary').click();
  await bouton('Corbeille et versions').click();
  await bouton('Restaurer une copie', dialogue).click();
  await expect(page.getByText('Illustration à corriger', {exact:true})).toBeVisible();
  if (isMobile) await page.locator('.rail__etapes-mobile').click();
  await page.getByRole('button', {name:/^Manuscrit, etape/}).click();
  await bouton('Vérifier et analyser').click();
  await expect(dialogue).toContainText(histoire);
});

test('colle un texte et configure l’accès sans lancement implicite', async ({ page, origine, isMobile }, infos) => {
  if (isMobile) await page.setViewportSize({width:320,height:640});
  const bouton = name => page.getByRole('button', {name, exact:true});
  await page.goto(origine);
  await expect(bouton('Importer mon texte')).toBeVisible();
  await page.screenshot({path: infos.outputPath('accueil.png')});
  await bouton('Importer mon texte').click();
  await bouton('Coller du texte').click();
  await page.getByLabel('Texte du récit').fill('Une marmotte attend devant la porte.');
  await bouton('Vérifier le texte').click();
  await expect(page.getByRole('dialog')).toContainText('6 mots');
  await bouton('Configurer l’accès IA').last().click();
  await expect(page.locator('dialog[open]')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog[open]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(bouton('Vérifier et analyser')).toBeInViewport();
  await page.screenshot({path: infos.outputPath('import.png')});
  await expect(bouton('Importer')).toHaveCount(0);
  await expect(page.locator('.texte-importe')).toContainText('Une marmotte');
  await page.reload();
  await expect(page.locator('.reprise .couverture-texte')).toContainText('Une marmotte');
  await expect(bouton('Reprendre le récit')).toBeInViewport({ratio: 1});
});


test('garde la sauvegarde accessible dans la navigation repliée et le menu mobile', async ({page, origine, isMobile}, infos) => {
  await page.setViewportSize(isMobile ? {width:390,height:844} : {width:1366,height:768});
  await page.goto(origine);
  await page.getByRole('button', {name:'Importer mon texte'}).click();
  await page.locator('#file-upload').setInputFiles({
    name: 'papier.txt', mimeType:'text/plain', buffer:Buffer.from('Une histoire à conserver.'),
  });
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.entete-atelier')).toContainText('Enregistré dans ce navigateur');
  const ouvrirMenu = isMobile ? page.locator('.outils-mobile summary') : page.getByRole('button',{name:'Sauvegarder le projet'});
  if (!isMobile) {
    await expect(ouvrirMenu).toBeInViewport({ratio:1});
    expect(await ouvrirMenu.evaluate(e => e.scrollWidth <= e.clientWidth)).toBe(true);
    await page.locator('.rail__replier').click();
    await expect(page.locator('.rail--replie')).toHaveCSS('width','62px');
  }
  await ouvrirMenu.click();
  const sauvegarde = page.getByText('Télécharger une sauvegarde JSON',{exact:true}).filter({visible:true});
  await expect(sauvegarde).toBeInViewport({ratio:1});
  await page.screenshot({path:infos.outputPath('navigation.png'),scale:'css'});
  const attente = page.waitForEvent('download');
  await sauvegarde.click();
  const fichier = await attente;
  const json = JSON.parse(await readFile(await fichier.path(),'utf8'));
  expect(LZString.decompressFromBase64(json.project.fullText)).toBe('Une histoire à conserver.');
});

test('conserve le même accueil et reprend le dernier récit ouvert avec sa propre couverture', async ({page, origine, isMobile}, infos) => {
  await page.setViewportSize(isMobile ? {width:390, height:844} : {width:1557, height:930});
  await page.goto(origine);
  const reprise = page.getByRole('button', { name: 'Reprendre le récit', exact: true });
  const retour = page.locator(isMobile ? '.retour-recits' : '.rail__projet');
  const accueil = async () => {
    await expect(page.locator('#accueil-titre')).toBeVisible();
    await expect(page.locator('.demo-livre img')).toBeVisible();
    await expect(page.locator('.parcours-toggle')).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    return page.locator('#accueil-titre,.depart').evaluateAll(elements => elements.map(el => Math.round(el.getBoundingClientRect().top)));
  };
  const initial = await accueil();
  await expect(reprise).toHaveCount(0);
  await page.getByRole('button', { name: 'Essayer avec un exemple' }).click();
  await expect(page.locator('.texte-importe')).toContainText('Gaston');
  await retour.click();
  await expect(reprise).toContainText('Les Récits du Grand Baobab');
  await expect(reprise).toContainText('Étape 1 / 7');
  await expect(reprise).toBeInViewport({ratio: 1});
  await expect.poll(() => reprise.locator('img').evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
  expect(await accueil()).toEqual(initial);
  await page.screenshot({path:infos.outputPath('accueil-reprise.png'), scale:'css'});
  await reprise.click();
  await page.locator('.prochaine').click();
  await expect(page.locator('#intitule-etape')).toContainText('Personnages');
  await retour.click();
  await page.reload();
  await expect(reprise).toContainText('Étape 2 / 7');
  await page.getByRole('button', { name: 'Importer mon texte' }).click();
  await page.getByRole('button', { name: 'Coller du texte' }).click();
  await page.getByLabel('Texte du récit').fill('Au loin, une barque revient au port.');
  await page.getByRole('button', { name: 'Vérifier le texte' }).click();
  await expect(page.getByRole('dialog')).toContainText('une barque');
  await page.keyboard.press('Escape');
  await retour.click();
  await expect(reprise.locator('.couverture-texte')).toContainText('une barque');
  await page.locator('.voir-recits').click();
  await expect(page.locator('.ouvrir-recit')).toHaveCount(2);
  await page.locator('.ouvrir-recit').filter({ hasText: 'Grand Baobab' }).click();
  await expect(page.locator('#intitule-etape')).toContainText('Personnages');
  await retour.click();
  await page.reload();
  await expect(reprise).toContainText('Grand Baobab');
  await expect(reprise.locator('img')).toBeVisible();
  expect(await accueil()).toEqual(initial);
  await page.locator('.parcours-toggle').click();
  await page.locator('.sommaire-guide button').nth(5).click();
  await page.locator('.ouvrir-etape').click();
  await expect(page.locator('.storyboard__detail-entete h3')).toContainText('panier');
  await page.locator('.retour-guide').click();
  await expect(page.locator('.sommaire-guide button').nth(5)).toHaveAttribute('aria-current','step');
  await page.reload();
  await page.locator('.voir-recits').click();
  await expect(page.locator('.ouvrir-recit')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(page.locator('.voir-recits')).toBeFocused();
  await reprise.click();
  await expect(page.locator('.storyboard__detail-entete h3')).toContainText('panier');
});
