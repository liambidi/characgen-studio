import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { preview } from 'vite';

let serveur;
let origine;
test.beforeAll(async () => {
  serveur = await preview({
    configFile: false, publicDir: false,
    build: { outDir: process.env.CHARACGEN_PUBLISH_DIR || 'dist' },
    preview: { host: '127.0.0.1', port: 0 },
  });
  origine = 'http://127.0.0.1:' + serveur.httpServer.address().port;
});
test.afterAll(async () => { await serveur?.close(); });

test('modifie les références après défilement, conserve les saisies et confirme les régénérations', async ({ page, isMobile }, testInfo) => {
  test.setTimeout(90_000);
  if (isMobile) await page.setViewportSize({ width: 320, height: 640 });
  else await page.setViewportSize({ width: 1366, height: 768 });
  const erreurs = [];
  page.on('pageerror', e => erreurs.push(e.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origine && url.pathname === '/api/compte') return route.fulfill({ json: { compte: null } });
    if (url.origin === origine && !/^\/(?:api|\.netlify)\//.test(url.pathname)) return route.continue();
    erreurs.push(url.pathname);
    return route.abort();
  });
  const projet = JSON.parse(await readFile('public/demonstration.json', 'utf8'));
  projet.project.currentStep = 2;
  for (const elem of [...projet.project.characters, ...projet.project.environments, ...projet.project.scenes]) {
    const image = await readFile(join('public/images-demonstration', elem.fichierImage));
    elem.imageUrl = 'data:image/webp;base64,' + image.toString('base64');
    delete elem.fichierImage;
  }
  const bouton = name => page.getByRole('button', { name, exact: true });
  const boite = page.getByRole('dialog');
  const capture = async nom => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize().width);
    await page.screenshot({ path: testInfo.outputPath(nom + '.png'), animations: 'disabled', scale: 'css' });
  };
  await page.goto(origine);
  const ouverture = page.waitForEvent('filechooser');
  if (!await page.locator('.ouvrir-copie').isVisible()) await page.locator('.menu-accueil summary').click();
  await bouton('Ouvrir une sauvegarde').click();
  await (await ouverture).setFiles({ name: 'gaston.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(projet)) });

  for (const [type, action, champ] of [
    ['personnage', 'Modifier la fiche de Gaston', 'Rôle'],
    ['decor', 'Modifier le décor Le bureau de Madame Odette', 'Ambiance'],
  ]) {
    const commande = bouton(action);
    await commande.waitFor();
    await commande.evaluate(e => e.scrollIntoView({ block: 'center' }));
    await capture(type);
    await commande.click();
    await expect(boite).toBeVisible();
    await expect(bouton('Fermer la fenêtre')).toBeFocused();
    await expect(bouton('Confirmer')).toBeInViewport({ ratio: 1 });
    await capture(type + '-edition');
    await page.keyboard.press('Shift+Tab');
    await expect(bouton('Confirmer')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(bouton('Fermer la fenêtre')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(boite.getByRole('textbox', { name: 'Nom', exact: true })).toBeFocused();
    const texte = boite.getByRole('textbox', { name: champ, exact: true });
    const original = await texte.inputValue();
    const saisie = 'Une phrase longue. '.repeat(20);
    await texte.fill(saisie);
    expect(await texte.evaluate(e => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(1);
    await page.keyboard.press('Escape');
    await expect(commande).toBeFocused();
    await commande.click();
    await expect(texte).toHaveValue(saisie);
    await bouton('Confirmer').click();
    await expect(boite).toBeHidden();
    await commande.click();
    await expect(texte).toHaveValue(saisie);
    await texte.fill(original);
    await bouton('Confirmer').click();
    await expect(boite).toBeHidden();
    if (isMobile) {
      await page.setViewportSize({ width: 390, height: 844 });
      await commande.evaluate(e => e.scrollIntoView({ block: 'center' }));
      await commande.click();
      await expect(bouton('Confirmer')).toBeInViewport({ ratio: 1 });
      await capture(type + '-edition-390');
      await page.keyboard.press('Escape');
      await expect(commande).toBeFocused();
      const reglage = page.locator('.preferences-fiches > summary');
      await reglage.click();
      const style = page.getByRole('textbox', { name: 'Direction Artistique' });
      await expect(style).toBeVisible();
      await expect.poll(() => style.evaluate(e => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(1);
      await reglage.click();
      const vue = page.getByRole('combobox', { name: 'Vue' });
      await vue.selectOption('liste');
      await commande.evaluate(e => e.scrollIntoView({ block: 'center' }));
      await capture(type + '-liste-390');
      await vue.selectOption('cartes');
      await page.setViewportSize({ width: 320, height: 640 });
    }
    const inclusion = page.getByRole('checkbox', { name: /Inclure dans les illustrations/ }).first();
    await inclusion.uncheck();
    await expect(inclusion).not.toBeChecked();
    await inclusion.check();
    await expect(inclusion).toBeChecked();
    await bouton(type === 'personnage' ? 'Ajouter un personnage' : 'Ajouter un décor').click();
    const consigne = boite.getByRole('textbox', { name: 'Prompt rapide' });
    await consigne.fill('Demande interrompue sans envoi.');
    await bouton('Confirmer').click();
    await expect(page.getByRole('dialog', { name: 'Accès IA' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(boite.getByRole('alert')).toContainText('impossible');
    await expect(consigne).toHaveValue('Demande interrompue sans envoi.');
    await bouton('Manuel').click();
    await boite.getByRole('textbox', { name: 'Nom', exact: true }).fill('Fiche sans image');
    await boite.getByRole('textbox', { name: type === 'personnage' ? 'Physique' : 'Description', exact: true }).fill('Description de test.');
    await bouton('Confirmer').click();
    await expect(boite).toBeHidden();
    const decision = page.getByRole('checkbox', { name: /Inclure dans les illustrations · Fiche sans image/ });
    await decision.uncheck();
    await expect(decision).not.toBeChecked();
    await bouton(type === 'personnage' ? 'Passer aux décors' : 'Ouvrir la galerie').click();
  }
  await expect(bouton('Revoir les scènes')).toBeVisible();
  await expect(page.getByText(/Hors de cette galerie · 2 fiches/)).toBeVisible();
  const agrandir = bouton("Agrandir l'image de Gaston");
  await agrandir.evaluate(e => e.scrollIntoView({ block: 'center' }));
  await capture('galerie');
  if (isMobile) {
    await page.setViewportSize({ width: 390, height: 844 });
    await agrandir.evaluate(e => e.scrollIntoView({ block: 'center' }));
    await capture('galerie-390');
  }
  await agrandir.click();
  await expect(boite.getByRole('img')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(agrandir).toBeFocused();
  await bouton('Actions pour Gaston').click();
  await bouton("Régénérer l'image de Gaston").click();
  await expect(boite).toContainText('Des frais peuvent s’appliquer');
  await bouton('Annuler').click();
  await expect(bouton('Actions pour Gaston')).toBeFocused();
  expect(erreurs).toEqual([]);
});
