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

test('lecture continue intégrale, sommaire et reprise des réserves à l’export', async ({ page, origine, isMobile }, infos) => {
  test.setTimeout(75_000);
  if (isMobile) await page.setViewportSize({ width: 320, height: 640 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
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
  projet.project.currentStep = 9;
  scenes[3].validationImage = 'a-corriger';
  const bouton = name => page.getByRole('button', { name, exact: true });
  const verifierLargeur = async nom => {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: infos.outputPath(nom + '.png') });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  };
  await page.goto(origine);
  await page.locator('input[accept=".json"]').setInputFiles({
    name: 'projet.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(projet)),
  });
  const livre = page.locator('.liseur-scene');
  await expect(livre).toHaveAttribute('aria-label', isMobile ? /Début du livre$/ : /Couverture$/);
  await bouton('Page suivante').click();
  if (isMobile) {
    await bouton('Page suivante').click();
    await bouton('Inverser dans l’aperçu').click();
  }
  await expect(bouton('Suite du passage')).toBeVisible();
  expect(await page.locator('.liseur-recit').evaluate(e => parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(16);
  await verifierLargeur('feuilletage');
  await bouton('Suite du passage').click();
  const lecture = page.getByRole('dialog', { name: 'Lecture continue' });
  const texte = lecture.getByRole('region', { name: 'Texte du livre' });
  await expect(texte).toHaveCSS('font-size', '18px');
  expect(await texte.locator('article p').allTextContents()).toEqual(scenes.map(s => s.originalTextExcerpt));
  await verifierLargeur('lecture');
  await lecture.getByRole('button', { name: 'Sommaire', exact: true }).click();
  await page.getByRole('searchbox', { name: 'Numéro ou titre de scène' }).fill('leger');
  await bouton('Aller à la planche 59, Un pas plus léger').click();
  await expect(lecture).toBeVisible();
  await bouton('Réglages de lecture').click();
  await page.getByRole('slider', { name: /Taille du texte/ }).press('ArrowRight');
  await page.getByRole('slider', { name: /Interligne/ }).press('ArrowRight');
  await expect(texte).toHaveCSS('font-size', '19px');
  expect(await texte.evaluate(e => Math.abs(e.scrollTop - e.lastElementChild.offsetTop))).toBeLessThan(30);
  await bouton('Retour au feuilletage').click();
  await expect(livre).toHaveAttribute('aria-label', /Planche 59 sur 59$/);
  await bouton('Sommaire').click();
  await expect(page.getByRole('dialog', { name: 'Sommaire' }).locator('[aria-current=page]')).toBeInViewport();
  await verifierLargeur('sommaire');
  await page.keyboard.press('Escape');
  await expect(livre).toHaveAttribute('aria-label', /Planche 59 sur 59$/);
  await bouton('Exporter le livre').click();
  const dialogue = page.getByRole('dialog', { name: 'Exporter le livre' });
  const formats = dialogue.getByRole('list', { name: 'Formats de téléchargement' }).getByRole('button');
  const consentement = dialogue.getByRole('checkbox', { name: /^Exporter une version de travail/ });
  await expect(formats).toHaveCount(5);
  for (let index = 0; index < 5; index++) await expect(formats.nth(index)).toBeDisabled();
  await verifierLargeur('export');
  expect(await dialogue.evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThan(2);
  await consentement.check();
  await expect(formats.nth(1)).toBeEnabled();
  await bouton('Revoir la scène 4 · ' + scenes[3].title).click();
  await expect(page.locator('.storyboard__detail-entete h3')).toHaveText(scenes[3].title);
  await bouton('Revenir à l’export').click();
  await expect(dialogue).toBeVisible();
  await expect(consentement).not.toBeChecked();
  await expect(formats.nth(1)).toBeDisabled();
  expect(erreurs).toEqual([]);
});
