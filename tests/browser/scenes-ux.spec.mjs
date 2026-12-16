import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test as base } from '@playwright/test';
import { preview } from 'vite';

const test = base.extend({
  origine: [async ({}, use) => {
    const serveur = await preview({
      configFile: false, publicDir: false,
      build: { outDir: process.env.CHARACGEN_PUBLISH_DIR || 'dist' },
      preview: { host: '127.0.0.1', port: 0 },
    });
    try {
      await use(`http://127.0.0.1:${serveur.httpServer.address().port}`);
    } finally {
      await serveur.close();
    }
  }, { scope: 'worker' }],
});

test('la scène, sa citation, ses références et son état restent associés entre les vues', async ({ page, origine, isMobile }, infos) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 640 });
  const erreurs = [];
  page.on('pageerror', e => erreurs.push(e.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origine && url.pathname === '/api/compte') return route.fulfill({ json: { compte: null } });
    if (url.origin === origine && !/^\/(?:api\/|\.netlify\/)/.test(url.pathname)) return route.continue();
    erreurs.push(url.pathname);
    return route.abort();
  });
  const projet = JSON.parse(await readFile('public/demonstration.json', 'utf8'));
  const { characters, environments, scenes } = projet.project;
  for (const element of [...characters, ...environments, ...scenes]) {
    const image = await readFile(join('public/images-demonstration', element.fichierImage));
    element.imageUrl = 'data:image/webp;base64,' + image.toString('base64');
    delete element.fichierImage;
  }
  projet.project.currentStep = 6;
  scenes[3].validationImage = 'a-verifier';
  const bouton = name => page.getByRole('button', { name, exact: true });
  const largeur = async nom => {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({path: infos.outputPath(nom + '.png')});
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  };
  await page.goto(origine);
  await page.locator('input[accept=".json"]').setInputFiles({
    name: 'projet.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(projet)),
  });
  const lignes = page.locator('.ligne-compacte__ouvrir');
  await expect(lignes).toHaveCount(scenes.length);
  await largeur('liste');
  const recherche = page.getByRole('searchbox', { name: 'Rechercher une scène' });
  await recherche.fill('Gaston');
  await lignes.first().click();
  await expect(page.locator('.scene-editeur')).toHaveCount(1);
  const passage = page.getByRole('textbox', { name: 'Texte original de la scène 1', exact: true });
  await expect(passage).toHaveValue(scenes[0].originalTextExcerpt);
  await expect(passage).toHaveAttribute('readonly', '');
  const texte = 'il fit une série de culbutes';
  await passage.evaluate((champ, citation) => {
    champ.focus();
    const debut = champ.value.indexOf(citation);
    champ.setSelectionRange(debut, debut + citation.length);
  }, texte);
  await bouton('Utiliser la sélection').click();
  await expect(page.locator('.scene-extrait mark')).toHaveText(texte);
  await passage.scrollIntoViewIfNeeded();
  await largeur('citation');
  await bouton('Consulter la fiche · Gaston').click();
  const volet = page.getByRole('dialog', { name: 'Gaston', exact: true });
  await expect(volet.locator('img')).toBeVisible();
  expect(await volet.locator('li').count()).toBeGreaterThan(1);
  await page.keyboard.press('Escape');
  await bouton('Consulter la fiche · Le bureau de Madame Odette').click();
  await expect(page.getByRole('dialog').locator('img')).toBeVisible();
  await largeur('reference');
  await page.keyboard.press('Escape');
  await bouton('Confirmer cette description').click();
  await bouton('Voir la planche').click();
  await expect(page.locator('.storyboard__detail-entete h3')).toHaveText(scenes[0].title);
  await expect(page.locator(isMobile ? '.storyboard-citation-mobile' : '.source-livre mark')).toHaveText(texte);
  await bouton('Marquer à corriger').click();
  await expect(page.locator('.storyboard__entete')).toContainText('1 à corriger');
  await expect(page.locator('.storyboard__scene').first().locator('.fa-check')).toHaveCount(0);
  await largeur('planche');
  await bouton('Modifier la description').click();
  await expect(recherche).toHaveValue('Gaston');
  await expect(passage).toHaveValue(scenes[0].originalTextExcerpt);
  await expect(page.locator('.scene-extrait mark')).toHaveText(texte);
  await bouton('Retour à la liste').click();
  await expect(lignes.first()).toBeFocused();
  await lignes.first().click();
  await bouton('Voir la planche').click();
  await page.locator('.decisions > summary').click();
  await bouton('À corriger 1').click();
  await expect(page.locator('.storyboard__scene')).toHaveCount(1);
  await page.locator('.decisions > summary').click();
  await bouton('Prochaine planche à revoir').click();
  await expect(page.locator('.storyboard__detail-entete h3')).toHaveText(scenes[3].title);
  if (isMobile) await page.locator('.rail__etapes-mobile').click();
  await page.getByRole('button', {name:/^Scènes, etape/}).click();
  await expect(page.getByRole('textbox', {name:'Titre de la scène 4', exact:true})).toHaveValue(scenes[3].title);
  if (isMobile) await page.locator('.rail__etapes-mobile').click();
  await page.getByRole('button', {name:/^Illustrations, etape/}).click();
  await expect(page.locator('.storyboard__detail-entete h3')).toHaveText(scenes[3].title);
  expect(erreurs).toEqual([]);
});
