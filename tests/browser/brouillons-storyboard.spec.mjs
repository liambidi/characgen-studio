import { expect, test as base } from '@playwright/test';
import { createHash } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';
import { preview } from 'vite';

const compte = { id: '11111111-1111-4111-8111-111111111111', email: 'alice@example.test' };
const texte = 'À l’aube, la gardienne traverse le pont de pierre et rejoint le moulin avant la pluie.';
const scene = (title, originalTextExcerpt = texte) => ({
  title, originalTextExcerpt, description: `Vue du moulin pour ${title}.`, location: 'Moulin',
  charactersPresent: [], environmentDetail: 'Le pont de pierre.',
});
const illustration = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRuoAAAAASUVORK5CYII=';
const projet = {
  titre: 'Récit du moulin', fullText: texte, stylePrompt: '', currentStep: 6, resolution: '1K',
  characters: [], environments: [],
  scenes: [{ ...scene('Scène actuelle'), id: 'scene-actuelle', status: 'completed', imageUrl: illustration }],
};

const test = base.extend({
  origine: [async ({}, use) => {
    const serveur = await preview({
      configFile: false, publicDir: false,
      build: { outDir: process.env.CHARACGEN_PUBLISH_DIR || 'dist' },
      preview: { host: '127.0.0.1', port: 0, headers: JSON.parse(process.env.CHARACGEN_PREVIEW_HEADERS || '{}') },
    });
    try {
      await use(`http://127.0.0.1:${serveur.httpServer.address().port}`);
    } finally {
      await serveur.close();
    }
  }, { scope: 'worker' }],
  scenario: async ({ page, origine }, use) => {
    const scenario = {
      horsLigne: false,
      compte,
      distant: structuredClone(projet),
      revision: 'revision-initiale',
      analyse: { etat: 'encours', partiel: { scenes: [scene('Proposition partielle', '')] } },
      envois: 0,
      imagesEnvoyees: [],
      conflits: 0,
      lancements: [],
      demandes: [],
      suivis: [],
      arrets: 0,
    };
    const fiche = { id: 'projet-moulin', titre: projet.titre, etape: 6, misAJourLe: Date.now(),
      nbPersonnages: 0, nbDecors: 0, nbScenes: 1, nbPlanches: 1 };
    const manifeste = () => ({ parties: 1, revision: scenario.revision, fiche, images: scenario.images });
    const morceaux = new Map();
    const erreurs = [];
    page.on('pageerror', erreur => erreurs.push(erreur.message));
    await page.route('**/*', route => {
      const requete = route.request();
      const url = new URL(requete.url());
      if (url.origin !== origine) return route.abort();
      if (url.pathname === '/api/compte') {
        return scenario.horsLigne ? route.abort() : route.fulfill({ json: { compte: scenario.compte, gemini: true, images: true } });
      }
      if (url.pathname === '/api/projets-compte') {
        if (scenario.horsLigne) return route.abort();
        const id = url.searchParams.get('id');
        const image = url.searchParams.get('image');
        if (requete.method() === 'GET') {
          if (!id) return route.fulfill({ json: [fiche] });
          if (id !== fiche.id) return route.fulfill({ json: null });
          if (!url.searchParams.has('partie')) return route.fulfill({ json: manifeste() });
          if (image) return route.fulfill({ body: morceaux.get(scenario.images[image].revision + '/' + image) });
          return route.fulfill({ body: gzipSync(JSON.stringify(scenario.distant)) });
        }
        scenario.envois++;
        const revision = url.searchParams.get('revision');
        if (url.searchParams.has('partie')) {
          morceaux.set(image ? revision + '/' + image : revision, requete.postDataBuffer());
          if (image) scenario.imagesEnvoyees.push(requete.postDataBuffer().length);
          return route.fulfill({ json: { ok: true } });
        }
        if (id === fiche.id && requete.headers()['x-characgen-version'] !== scenario.revision) {
          scenario.conflits++;
          return route.fulfill({ status: 409, json: { error: 'Ce récit a changé sur un autre appareil.' } });
        }
        if (id === fiche.id) {
          scenario.distant = JSON.parse(gunzipSync(morceaux.get(revision)));
          scenario.revision = revision;
          scenario.images = requete.postDataJSON().images;
        }
        return route.fulfill({ json: { ...manifeste(), revision } });
      }
      if (url.pathname === '/.netlify/functions/analyse-background') {
        const demande = requete.postDataJSON();
        scenario.lancements.push(demande.jobId);
        scenario.demandes.push(demande);
        return route.fulfill({ status: 202 });
      }
      if (url.pathname === '/.netlify/functions/analyse-statut') {
        scenario.suivis.push(url.searchParams.get('id'));
        if (url.searchParams.has('arret')) {
          expect(requete.method()).toBe('POST');
          scenario.arrets++;
          scenario.analyse = { etat: 'arret-demande' };
        }
        return route.fulfill({ json: scenario.analyse });
      }
      return route.continue();
    });
    await use(scenario);
    expect(erreurs).toEqual([]);
  },
});

const bouton = (page, nom) => page.getByRole('button', { name: nom, exact: true });
const titreScene = page => page.getByRole('textbox', { name: 'Titre de la scène 1' });
const corriger = async (page, titre) => {
  await titreScene(page).fill(titre);
  await titreScene(page).press('Enter');
};
const ouvrir = async (page, origine) => {
  await page.goto(origine);
  await bouton(page, 'Reprendre le récit').click();
  await expect(titreScene(page)).toHaveValue('Scène actuelle');
};
const relancer = async page => {
  if (!await bouton(page, 'Relancer le découpage').isVisible()) await page.getByText('Options de découpage', {exact:true}).click();
  await bouton(page, 'Relancer le découpage').click();
  await page.getByRole('dialog').getByRole('button', { name: /Lancer/ }).click();
};

test('retrouve une image en cours sans relancer le fournisseur', async ({ page, origine, scenario }) => {
  scenario.distant.scenes[0].status = 'pending';
  delete scenario.distant.scenes[0].imageUrl;
  const id = '66666666-6666-4666-8666-666666666666';
  let preparations = 0;
  let lancements = 0;
  let suivis = 0;
  let fin = false;
  await page.route('**/api/gemini', route => {
    preparations++;
    return route.fulfill({ json: { result: { travailImage: id } } });
  });
  await page.route('**/.netlify/functions/openai-image-background', route => {
    expect(route.request().postDataJSON().jobId).toBe(id);
    lancements++;
    return route.fulfill({ status: 202 });
  });
  await page.route(`**/.netlify/functions/analyse-statut?id=${id}`, route => {
    suivis++;
    return route.fulfill({ json: fin ? { etat: 'termine', resultat: illustration } : { etat: 'encours' } });
  });
  await ouvrir(page, origine);
  await page.getByRole('button', { name: /Générer le Storyboard|Voir le storyboard/ }).click();
  await expect.poll(() => suivis).toBeGreaterThan(0);
  await page.reload();
  fin = true;
  await bouton(page, 'Reprendre le récit').click();
  await expect.poll(() => scenario.distant.scenes[0].validationImage).toBe('generee');
  expect(preparations).toBe(1);
  expect(lancements).toBe(1);
});

test('reprend une illustration lancée avec la présentation précédente des références', async ({ page, origine, scenario }) => {
  const fiche = scenario.distant.scenes[0];
  fiche.status = 'pending';
  delete fiche.imageUrl;
  fiche.momentIllustration = 'la gardienne traverse le pont de pierre';
  const empreinteDe = valeur => createHash('sha256').update(JSON.stringify(valeur)).digest('hex');
  const ancienPlan = {
    description: fiche.description,
    location: fiche.location,
    environmentDetail: fiche.environmentDetail,
    charactersPresent: fiche.charactersPresent,
    empreinteExtrait: empreinteDe(fiche.originalTextExcerpt),
  };
  const configuration = { resolution: '1K', aspectRatio: '2:3' };
  const empreinte = empreinteDe(['generateSceneImage', [ancienPlan, '', [], [], configuration]]);
  const id = '66666666-6666-4666-8666-666666666667';
  const cle = `image:${compte.id}:projet-moulin:scene:${fiche.id}`;
  let nouvellesDemandes = 0;
  await page.route('**/api/gemini', route => {
    nouvellesDemandes++;
    return route.fulfill({ json: { result: illustration } });
  });
  await page.route(`**/.netlify/functions/analyse-statut?id=${id}`, route =>
    route.fulfill({ json: { etat: 'termine', resultat: illustration } }));
  await page.goto(origine);
  await page.evaluate(({ cle, travail }) => new Promise((resolve, reject) => {
    const demande = indexedDB.open('characgen');
    demande.onupgradeneeded = () => demande.result.createObjectStore('projets');
    demande.onerror = () => reject(demande.error);
    demande.onsuccess = () => {
      const base = demande.result;
      const transaction = base.transaction('projets', 'readwrite');
      transaction.objectStore('projets').put(travail, cle);
      transaction.oncomplete = () => { base.close(); resolve(); };
      transaction.onerror = () => { base.close(); reject(transaction.error); };
    };
  }), { cle, travail: { id, empreinte, creeLe: Date.now(), envoiConfirme: true } });
  await bouton(page, 'Reprendre le récit').click();
  await expect.poll(() => scenario.distant.scenes[0].validationImage).toBe('generee');
  expect(nouvellesDemandes).toBe(0);
});

test('récupère la retouche dans son aperçu avant de la valider', async ({ page, origine, scenario }) => {
  scenario.distant.currentStep = 8;
  const id = '77777777-7777-4777-8777-777777777777';
  let preparations = 0;
  let lancements = 0;
  let suivis = 0;
  let fin = false;
  const retouche = 'data:image/png;base64,' + Buffer.concat([
    Buffer.from(illustration.split(',')[1], 'base64'), Buffer.from([0]),
  ]).toString('base64');
  await page.route('**/api/gemini', route => {
    expect(route.request().postDataJSON().fn).toBe('editGeneratedImage');
    preparations++;
    return route.fulfill({ json: { result: { travailImage: id } } });
  });
  await page.route('**/.netlify/functions/openai-image-background', route => {
    lancements++;
    return route.fulfill({ status: 202 });
  });
  await page.route(`**/.netlify/functions/analyse-statut?id=${id}`, route => {
    suivis++;
    return route.fulfill({ json: fin ? { etat: 'termine', resultat: retouche } : { etat: 'encours' } });
  });
  await page.goto(origine);
  await bouton(page, 'Reprendre le récit').click();
  await bouton(page, 'Retoucher').click();
  const fenetre = page.getByRole('dialog', { name: "Retouche de l'image" });
  await fenetre.getByRole('textbox', { name: 'Consigne' }).fill('Changez la couleur du manteau.');
  await fenetre.getByRole('button', { name: 'Appliquer la retouche' }).click();
  await expect.poll(() => suivis).toBeGreaterThan(0);
  await page.reload();
  fin = true;
  await bouton(page, 'Reprendre le récit').click();
  await bouton(page, 'Retoucher').click();
  await expect(fenetre.getByAltText('Image après 1 retouche')).toHaveAttribute('src', retouche);
  expect(scenario.distant.scenes[0].validationImage).toBeUndefined();
  await fenetre.getByRole('button', { name: 'Enregistrer et fermer' }).click();
  await expect(fenetre).toBeHidden();
  await expect.poll(() => scenario.distant.scenes[0].validationImage).toBe('generee');
  expect(scenario.distant.scenes[0].imagePrecedente).toMatch(/^characgen-image:/);
  expect(preparations).toBe(1);
  expect(lancements).toBe(1);
});

test('envoie la référence de style et uniquement le personnage présent dans la scène', async ({ page, origine, scenario }) => {
  scenario.distant.characters = Array.from({length: 10}, (_, i) =>
    ({ id: `personnage-${i}`, name: `Témoin ${i}`, status: 'completed', imageUrl: illustration }));
  scenario.distant.styleVisuel = { nom: 'Aquarelle', imageUrl: illustration };
  scenario.distant.stylePrompt = 'Pigments sur papier';
  scenario.distant.scenes[0] = { ...scenario.distant.scenes[0], charactersPresent: ['Témoin 0'], status: 'pending', imageUrl: undefined };
  let donnees;
  await page.route('**/api/gemini', route => {
    donnees = route.request().postDataJSON();
    return route.fulfill({ json: { result: illustration } });
  });
  await ouvrir(page, origine);
  await page.getByRole('button', { name: /Générer le Storyboard|Voir le storyboard/ }).click();
  await expect.poll(() => donnees?.args[2]?.map(fiche => fiche.name)).toEqual(['Témoin 0']);
  expect(donnees.args[1]).toBe('Pigments sur papier');
  expect(donnees.args[5]).toBe(illustration);
});

test('prépare quatre identités et un moment vérifié pour une scène de groupe', async ({ page, origine, scenario }) => {
  const planches = await page.evaluate(() => {
    const surface = document.createElement('canvas');
    surface.width = 600;
    surface.height = 400;
    const ctx = surface.getContext('2d');
    return ['#d12b12', '#b44910', '#ae2512', '#a81f19', '#aa2416'].map(couleur => {
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, surface.width, surface.height);
      ctx.fillStyle = couleur;
      ctx.fillRect(60, 55, 80, 290);
      ctx.fillStyle = '#2534c2';
      ctx.fillRect(260, 55, 80, 290);
      ctx.fillRect(460, 55, 80, 290);
      return surface.toDataURL();
    });
  });
  scenario.distant.characters = planches.map((imageUrl, i) => ({
    id: `p${i}`, name: `Personnage ${i + 1}`, status: 'completed', imageUrl,
  }));
  const moment = 'la gardienne traverse le pont de pierre';
  Object.assign(scenario.distant.scenes[0], {
    charactersPresent: scenario.distant.characters.slice(0, 4).map(c => c.name),
    referencesPrioritaires: ['p3'], momentIllustration: moment, status: 'pending', imageUrl: undefined,
  });
  let donnees;
  await page.route('**/api/gemini', route => {
    donnees = route.request().postDataJSON();
    return route.fulfill({ json: { result: illustration } });
  });
  await ouvrir(page, origine);
  await page.getByRole('button', { name: /Générer le Storyboard|Voir le storyboard/ }).click();
  await expect.poll(() => donnees?.fn).toBe('generateSceneImage');
  const [plan, , fiches] = donnees.args;
  expect(plan.momentIllustration).toBe(moment);
  expect(plan.referenceGroupe.ids).toEqual(['p1', 'p2']);
  expect(fiches.map(c => c.id)).toEqual(['p0', 'p1', 'p2', 'p3']);
  const individuelles = fiches.filter(c => c.imageUrl);
  expect(individuelles.map(c => c.id)).toEqual(['p0', 'p3']);
  expect(individuelles.every(c => c.referenceVueUnique)).toBe(true);
  const dimensions = await page.evaluate(async ({ portrait, groupe }) => {
    const lire = async src => {
      const img = new Image();
      img.src = src;
      await img.decode();
      return [img.naturalWidth, img.naturalHeight];
    };
    return Promise.all([lire(portrait), lire(groupe)]);
  }, { portrait: individuelles[0].imageUrl, groupe: plan.referenceGroupe.imageUrl });
  expect(dimensions[0][0]).toBeLessThan(dimensions[0][1]);
  expect(dimensions[1]).toEqual([600, 300]);
});

test('un nouveau décor rend la planche existante à vérifier tandis que le titre la conserve', async ({ page, origine, scenario }) => {
  scenario.distant.environments = [{ id: 'port', name: 'Port', description: 'Un port', status: 'pending' }];
  await ouvrir(page, origine);
  await corriger(page, 'Nouveau titre');
  await expect.poll(() => scenario.distant.scenes[0].title).toBe('Nouveau titre');
  expect(scenario.distant.scenes[0].validationImage).toBeUndefined();
  await page.locator('select').filter({ has: page.getByRole('option', {name:'Port', exact:true}) }).selectOption('port');
  await expect.poll(() => scenario.distant.scenes[0].validationImage).toBe('a-verifier');
  expect(scenario.distant.scenes[0].imageUrl).toMatch(/^characgen-image:/);
});

test('une grande série commence par deux planches d’essai', async ({ page, origine, scenario }) => {
  scenario.distant.scenes = Array.from({ length: 8 }, (_, index) => ({
    ...scene(index === 0 ? 'Scène actuelle' : `Scène ${index + 1}`),
    id: `scene-${index}`, status: 'pending',
  }));
  let demandes = 0;
  await page.route('**/api/gemini', route => {
    demandes++;
    return route.fulfill({ json: { result: illustration } });
  });
  await page.goto(origine);
  await bouton(page, 'Reprendre le récit').click();
  await expect(page.locator('.ligne-compacte__ouvrir')).toHaveCount(8);
  await page.getByRole('button', { name: /Générer le Storyboard|Voir le storyboard/ }).click();
  await expect(page.getByRole('dialog')).toContainText('2 demandes');
  await bouton(page, 'Générer les planches d’essai').click();
  await expect.poll(() => scenario.distant.scenes.filter(s => s.validationImage === 'generee').length).toBe(2);
  expect(demandes).toBe(2);
});

test('suspend le reste du lot après une erreur de facturation', async ({ page, origine, scenario }) => {
  scenario.distant.scenes = Array.from({ length: 6 }, (_, index) => ({
    ...scene(index === 0 ? 'Scène actuelle' : `Scène ${index + 1}`),
    id: `scene-${index}`, status: 'pending',
  }));
  let demandes = 0;
  await page.route('**/api/gemini', route => {
    demandes++;
    return route.fulfill({ status: 429, json: { error: 'Le crédit est épuisé.', code: 'openai_quota' } });
  });
  await ouvrir(page, origine);
  await page.getByRole('button', { name: /Générer le Storyboard|Voir le storyboard/ }).click();
  await expect(page.getByText('Lot suspendu à cause de la facturation.', { exact: false })).toBeVisible();
  expect(demandes).toBeGreaterThan(0);
  expect(demandes).toBeLessThanOrEqual(3);
});

test('préserve le storyboard pendant un échec puis demande de valider la proposition', async ({ page, origine, scenario }) => {
  await ouvrir(page, origine);
  await relancer(page);
  await page.getByText('Voir les scènes proposées (1)', { exact: true }).click();
  await expect(page.getByText('Proposition partielle', { exact: true })).toBeVisible();
  const etapesMobile = page.locator('.rail__etapes-mobile');
  if (await etapesMobile.isVisible()) await etapesMobile.click();
  await page.getByRole('button', { name: /^Illustrations, etape/ }).click();
  await expect(page.locator('.storyboard__illustration img')).toHaveAttribute('src', illustration);
  if (await etapesMobile.isVisible()) await etapesMobile.click();
  await page.getByRole('button', { name: /^Scènes, etape/ }).click();
  await corriger(page, 'Correction pendant le découpage');
  scenario.analyse = { etat: 'erreur', message: 'Échec de découpage simulé.' };
  await expect(page.getByText('Découpage interrompu. Les scènes reçues restent consultables.')).toBeVisible();
  await expect(titreScene(page)).toHaveValue('Correction pendant le découpage');
  await bouton(page, 'Écarter la proposition').click();

  scenario.analyse = { etat: 'termine', resultat: { scenes: [scene('Proposition finale')] } };
  await relancer(page);
  await expect(bouton(page, 'Appliquer ce découpage')).toBeEnabled();
  await expect(titreScene(page)).toHaveValue('Correction pendant le découpage');
  await bouton(page, 'Appliquer ce découpage').click();
  await bouton(page, 'Annuler').click();
  await expect(titreScene(page)).toHaveValue('Correction pendant le découpage');
  await bouton(page, 'Appliquer ce découpage').click();
  await bouton(page, 'Remplacer les scènes').click();
  await expect(titreScene(page)).toHaveValue('Correction pendant le découpage');
  await expect(bouton(page, 'Restaurer le découpage précédent')).toBeVisible();
  await bouton(page, 'Restaurer le découpage précédent').click();
  await bouton(page, 'Restaurer').click();
  await expect(titreScene(page)).toHaveValue('Correction pendant le découpage');
  if (!await bouton(page, 'Relancer le découpage').isVisible()) await page.getByText('Options de découpage', {exact:true}).click();
  await bouton(page, 'Versions du récit').click();
  const historique = page.getByRole('dialog', { name: 'Versions du récit' });
  await expect(historique.getByRole('article')).toHaveCount(2);
  await expect(historique.getByRole('article').first()).toContainText('Avant le nouveau découpage');
  await historique.getByRole('button', {name:'Restaurer une copie'}).last().click();
  await expect(titreScene(page)).toHaveValue('Scène actuelle');
  await expect(page.locator('.entete-atelier')).toContainText('copie restaurée');
});

test('reprend le découpage après rechargement sans renvoyer le lancement', async ({ page, origine, scenario }) => {
  await ouvrir(page, origine);
  await relancer(page);
  await expect(page.getByText('Voir les scènes proposées (1)', { exact: true })).toBeVisible();
  expect(scenario.lancements).toHaveLength(1);
  const [id] = scenario.lancements;
  const sondages = scenario.suivis.length;

  await page.reload();
  await bouton(page, 'Reprendre le récit').click();
  await expect.poll(() => scenario.suivis.length).toBeGreaterThan(sondages);
  await expect(page.getByText('Voir les scènes proposées (1)', { exact: true })).toBeVisible();
  scenario.analyse = { etat: 'termine', resultat: { scenes: [scene('Proposition récupérée')] } };
  await expect(bouton(page, 'Appliquer ce découpage')).toBeEnabled();
  expect(scenario.lancements).toEqual([id]);
  expect(new Set(scenario.suivis)).toEqual(new Set([id]));
  await expect(titreScene(page)).toHaveValue('Scène actuelle');
});

test('retrouve l’analyse du récit après rechargement et ignore un double clic', async ({ page, origine, scenario }) => {
  scenario.distant.currentStep = 0;
  scenario.distant.scenes = [];
  scenario.analyse = { etat: 'encours', etape: 'Lecture du récit' };
  await page.goto(origine);
  await bouton(page, 'Reprendre le récit').click();
  await bouton(page, 'Vérifier et analyser').click();
  await bouton(page, 'Lancer l’analyse').evaluate(element => {
    element.click();
    element.click();
  });
  await expect.poll(() => scenario.lancements.length).toBe(1);
  const [id] = scenario.lancements;
  await page.reload();
  scenario.analyse = {
    etat: 'termine',
    resultat: {
      characters: [{ name: 'Lise', role: 'Gardienne', personality: 'Attentive', shortDescription: 'Gardienne du moulin', physicalDescription: 'Cape bleue' }],
      environments: [],
      suggestedStyle: 'Aquarelle',
    },
  };
  await bouton(page, 'Reprendre le récit').click();
  await expect(page.getByRole('heading', { name: /Personnages/ })).toBeVisible();
  await expect.poll(() => scenario.distant.characters.length).toBe(1);
  expect(scenario.distant.characters[0].name).toBe('Lise');
  expect(scenario.lancements).toEqual([id]);
  expect(new Set(scenario.suivis)).toEqual(new Set([id]));
});

test('envoie une seule fois les octets d’une illustration et la retrouve après rechargement', async ({ page, origine, scenario }) => {
  await ouvrir(page, origine);
  await corriger(page, 'Première correction');
  await expect.poll(() => scenario.distant.scenes[0].title).toBe('Première correction');
  const octetsImage = scenario.imagesEnvoyees.reduce((total, taille) => total + taille, 0);
  expect(octetsImage).toBeGreaterThan(0);
  await corriger(page, 'Deuxième correction');
  await expect.poll(() => scenario.distant.scenes[0].title).toBe('Deuxième correction');
  expect(scenario.imagesEnvoyees.reduce((total, taille) => total + taille, 0)).toBe(octetsImage);
  await page.reload();
  await bouton(page, 'Reprendre le récit').click();
  await expect(titreScene(page)).toHaveValue('Deuxième correction');
  expect(Object.keys(scenario.images)).toHaveLength(1);
});

test('attend un état terminal avant d’annoncer un arrêt côté serveur', async ({ page, origine, scenario }) => {
  await ouvrir(page, origine);
  await relancer(page);
  await bouton(page, 'Arrêter l’analyse').click();
  await expect(page.getByText('Arrêt demandé. Le serveur termine les appels IA déjà envoyés.', { exact: true })).toBeVisible();
  await expect(page.getByText('Le serveur a confirmé l’interruption de l’analyse.', { exact: true })).toHaveCount(0);
  scenario.analyse = { etat: 'arrete', interruption: 'en-cours' };
  await expect(page.getByText('Le serveur a confirmé l’interruption de l’analyse.', { exact: true })).toBeVisible();
  await expect(titreScene(page)).toHaveValue('Scène actuelle');
  expect(scenario.arrets).toBe(1);
  expect(scenario.lancements).toHaveLength(1);
});

test('garde la correction d’une première scène reçue avant un échec', async ({ page, origine, scenario }) => {
  scenario.distant.currentStep = 4;
  scenario.distant.scenes = [];
  scenario.distant.characters = [{ id: 'gardienne', name: 'La gardienne', status: 'completed', imageUrl: illustration }];
  await page.goto(origine);
  await bouton(page, 'Reprendre le récit').click();
  await bouton(page, 'Découper le récit en scènes').click();
  await page.getByRole('dialog').getByRole('button', { name: /Lancer/ }).click();
  await expect(titreScene(page)).toHaveValue('Proposition partielle');
  await corriger(page, 'Première scène corrigée');
  scenario.analyse = { etat: 'erreur', message: 'Échec après la première scène.' };
  await expect(page.getByText(/Le découpage est incomplet/)).toBeVisible();
  await expect(titreScene(page)).toHaveValue('Première scène corrigée');
});

test('récupère un extrait livré avant l’échec puis ne redécoupe que la suite', async ({ page, origine, scenario }) => {
  const premiere = texte + '\n\n';
  const seconde = 'Deux jours plus tard, la gardienne revient avec la clé du moulin.';
  scenario.distant.fullText = premiere + seconde;
  scenario.distant.currentStep = 4;
  scenario.distant.scenes = [];
  scenario.analyse = {
    etat: 'erreur', message: 'Traitement interrompu.',
    partiel: { scenes: [{ ...scene('Le pont', ''), plageRecit: [0, premiere.length], momentIllustration: 'traverse le pont de pierre' }] },
  };
  await page.goto(origine);
  await bouton(page, 'Reprendre le récit').click();
  await bouton(page, 'Découper le récit en scènes').click();
  await page.getByRole('dialog').getByRole('button', { name: /Lancer/ }).click();
  const premiereZone = page.getByRole('textbox', { name: 'Texte original de la scène 1' });
  await expect(premiereZone).toHaveValue(premiere);
  await expect(page.getByRole('textbox', { name: 'Moment à illustrer de la scène 1' })).toHaveValue('traverse le pont de pierre');
  await corriger(page, 'Le pont de pierre');
  scenario.analyse = {
    etat: 'termine', resultat: { scenes: [{ ...scene('Le retour', seconde), plageRecit: [0, seconde.length] }] },
  };
  await bouton(page, 'Reprendre le découpage à la suite').click();
  await expect(page.getByRole('textbox', { name: 'Texte original de la scène 2' })).toHaveValue(seconde);
  await expect(premiereZone).toHaveValue(premiere);
  await expect(titreScene(page)).toHaveValue('Le pont de pierre');
  expect(scenario.demandes.map(demande => demande.text)).toEqual([premiere + seconde, seconde]);
  expect(scenario.demandes[1].contexteReprise).toBe(premiere);
  await expect.poll(() => scenario.distant.scenes[1]?.plageRecit).toEqual([premiere.length, premiere.length + seconde.length]);
});

test('une fiche renommée reste la référence de sa scène et le manuscrit reste intact', async ({ page, origine, scenario, isMobile }) => {
  const narration = 'Nora traverse le quai avec une lanterne éteinte.';
  scenario.distant.fullText = narration;
  scenario.distant.currentStep = 2;
  scenario.distant.characters = [{ id: 'nora', name: 'Nora', status: 'completed', imageUrl: illustration, role: 'Gardienne' }];
  scenario.distant.scenes = [{ ...scene('Le quai', narration), id: 'quai', status: 'pending', charactersPresent: ['Nora'] }];
  const rendus = [];
  await page.route('**/api/gemini', route => {
    rendus.push(route.request().postDataJSON());
    return route.fulfill({ json: { result: illustration } });
  });
  await page.goto(origine);
  await bouton(page, 'Reprendre le récit').click();
  await bouton(page, 'Modifier la fiche de Nora').click();
  await page.locator('input[value="Nora"]').fill('Mina');
  await bouton(page, 'Confirmer').click();
  await expect(bouton(page, 'Modifier la fiche de Mina')).toBeAttached();
  if (isMobile) await page.getByRole('button', { name: /Étape 2 sur 7/ }).click();
  await page.getByRole('button', { name: /^Scènes(?:, etape|$)/ }).click();
  await expect(page.getByRole('textbox', { name: 'Texte original de la scène 1' })).toHaveValue(narration);
  await page.getByRole('button', { name: /Générer le Storyboard|Voir le storyboard/ }).click();
  await expect.poll(() => rendus.length).toBe(1);
  expect(rendus[0].args[0].charactersPresent).toEqual(['Mina']);
  expect(rendus[0].args[2]).toEqual([expect.objectContaining({ id: 'nora', name: 'Mina', anciensNoms: ['Nora'], imageUrl: expect.any(String) })]);
});

test('réordonne deux scènes qui commencent par le même refrain', async ({ page, origine, scenario }) => {
  const refrain = 'Au retour, la vieille cloche rappelle le bruit du vent qui traversait les arbres derrière le moulin. '.repeat(2);
  const printemps = refrain + 'Au printemps, Nora enterre un carnet.';
  const automne = refrain + 'En automne, elle retrouve un foulard.';
  scenario.distant.fullText = printemps + '\n\n' + automne;
  scenario.distant.scenes = [
    { ...scene('Automne', automne), id: 'automne', status: 'pending' },
    { ...scene('Printemps', printemps), id: 'printemps', status: 'pending' },
  ];
  await page.goto(origine);
  await bouton(page, 'Reprendre le récit').click();
  await expect(titreScene(page)).toHaveValue('Automne');
  await page.locator('.details-scenes > summary').click();
  await bouton(page, 'Réordonner').click();
  await expect(titreScene(page)).toHaveValue('Printemps');
  await expect(page.getByRole('textbox', { name: 'Titre de la scène 2' })).toHaveValue('Automne');
});

test('récupère une copie après un conflit et conserve la version du compte', async ({ page, origine, scenario }) => {
  await ouvrir(page, origine);
  scenario.revision = 'revision-modifiee-sur-un-autre-appareil';
  scenario.distant.scenes[0].title = 'Version distante indépendante';
  await corriger(page, 'Correction locale en conflit');
  await bouton(page, 'Retrouver les brouillons locaux').click();
  expect(scenario.conflits).toBe(1);
  await bouton(page, 'Reprendre le récit').click();
  await expect(titreScene(page)).toHaveValue('Version distante indépendante');
  await page.reload();
  await bouton(page, 'Récupérer une copie').click();
  await expect(titreScene(page)).toHaveValue('Correction locale en conflit');
  expect(scenario.distant.scenes[0].title).toBe('Version distante indépendante');
});

test('rouvre le brouillon après un rechargement sans service de compte', async ({ page, origine, scenario }) => {
  await ouvrir(page, origine);
  scenario.horsLigne = true;
  await corriger(page, 'Correction hors connexion');
  await bouton(page, 'Retrouver les brouillons locaux').click();
  await expect(page.getByRole('heading', { name: 'Brouillons locaux' })).toBeVisible();
  await page.reload();
  await bouton(page, 'Récupérer une copie').click();
  await expect(titreScene(page)).toHaveValue('Correction hors connexion');
  expect(scenario.envois).toBe(0);
});

test('confirme le script provisoire avant de lancer sa planche', async ({ page, origine, scenario }) => {
  const plan = scenario.distant.scenes[0];
  plan.status = 'pending';
  delete plan.imageUrl;
  plan.descriptionProvisoire = true;
  plan.reperageIncertain = true;
  const demandes = [];
  await page.route('**/api/gemini', route => {
    demandes.push(route.request().postDataJSON().fn);
    return route.fulfill({ json: { result: illustration } });
  });
  await ouvrir(page, origine);
  const generer = page.getByRole('button', { name: /Générer le Storyboard|Voir le storyboard/ });
  await expect(generer).toBeDisabled();
  await bouton(page, 'Confirmer cette description').click();
  await expect(generer).toBeDisabled();
  const repere = page.getByRole('textbox', { name: 'Moment à illustrer de la scène 1' });
  await repere.fill('traverse le pont de pierre');
  await repere.blur();
  await bouton(page, 'Confirmer cet extrait').click();
  await expect(generer).toBeDisabled();
  await bouton(page, 'Confirmer cette description').click();
  await expect(generer).toBeEnabled();
  expect(demandes).toEqual([]);
  await generer.click();
  await expect.poll(() => scenario.distant.scenes[0].validationImage).toBe('generee');
  expect(demandes).toEqual(['generateSceneImage']);
  expect(scenario.distant.scenes[0].momentIllustration).toBe('traverse le pont de pierre');
});

test('Ajouter et Scanner confine le clavier et rend le focus à son bouton', async ({ page, origine, scenario }) => {
  scenario.distant.scenes[0].status = 'pending';
  await ouvrir(page, origine);
  await page.locator('.details-scenes > summary').click();
  const ouvrirScanner = bouton(page, 'Ajouter une scène');
  await ouvrirScanner.focus();
  await page.keyboard.press('Enter');
  const dialogue = page.getByRole('dialog', { name: 'Ajouter une Scène' });
  await expect(dialogue).toBeVisible();
  await expect(dialogue.getByRole('button', { name: 'Fermer' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialogue.getByRole('tab', { name: 'IA rapide' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialogue).toBeHidden();
  await expect(ouvrirScanner).toBeFocused();
});

test('Scanner, scission et relecture concurrente conservent le bon moment jusqu’à la demande d’image', async ({ page, origine, scenario }) => {
  const lanterne = 'Nora pose une lanterne jaune près de la fenêtre.';
  const coffre = 'Lise soulève le coffre noir sous un auvent.';
  const arrivee = 'Au retour, Lise compte trois verres puis ouvre le placard.';
  const depart = 'Le lendemain, les deux femmes quittent le port avant la pluie.';
  const ouverture = [lanterne, coffre].join(' ');
  const recit = [ouverture, arrivee, depart].join('\n\n');
  const sceneDeTest = (titre, extrait, moment, description) => ({
    ...scene(titre, extrait), momentIllustration: moment, description,
    sourcesVisuelles: [{ texte: moment, origine: 'extrait' }],
  });
  scenario.distant.fullText = recit;
  scenario.distant.scenes = [
    { ...sceneDeTest('Scène actuelle', ouverture, 'pose une lanterne jaune', 'Nora dépose sa lampe.'), id: 'ouverture', status: 'pending' },
    { ...sceneDeTest('Départ', depart, 'quittent le port', 'Les deux femmes s’éloignent.'), id: 'depart', status: 'pending' },
  ];
  const images = [];
  await page.route('**/api/gemini', route => {
    const requete = route.request().postDataJSON();
    images.push(requete.args[0]);
    return route.fulfill({ json: { result: illustration } });
  });
  await ouvrir(page, origine);
  scenario.analyse = { etat: 'termine', resultat: { scenes: [
    sceneDeTest('Lanterne en double', lanterne, 'pose une lanterne jaune', 'Un fanal jaune sur un rebord.'),
    sceneDeTest('Le coffre', coffre, 'soulève le coffre noir', 'Lise hisse le coffre noir.'),
    sceneDeTest('Le retour', arrivee, 'compte trois verres', 'Lise compte trois verres.'),
  ] } };
  await page.locator('.details-scenes > summary').click();
  await bouton(page, 'Rechercher dans le récit avec l’IA').click();
  const scanner = page.getByRole('dialog', { name: 'Ajouter une Scène' });
  await scanner.getByRole('tab', { name: 'Scanner', exact: true }).click();
  await scanner.getByRole('spinbutton', { name: 'Combien de scènes' }).fill('3');
  await scanner.getByRole('button', { name: 'Confirmer', exact: true }).click();
  const titre = rang => page.getByRole('textbox', { name: `Titre de la scène ${rang}`, exact: true });
  const texteOriginal = rang => page.getByRole('textbox', { name: `Texte original de la scène ${rang}`, exact: true });
  await expect(titre(2)).toHaveValue('Le retour');
  await expect(titre(3)).toHaveValue('Départ');
  expect(scenario.demandes[0].couvertureConnue[0].plageRecit).toEqual([0, ouverture.length]);
  const suggestions = page.getByRole('region', { name: 'Propositions du Scanner à examiner' });
  await expect(suggestions.getByRole('heading', { name: 'Le coffre' })).toBeVisible();
  await expect(suggestions.getByRole('heading')).toHaveCount(2);
  await expect.poll(() => scenario.distant.propositionsScanner?.map(proposition => proposition.title)).toEqual(['Le coffre']);
  await ouvrir(page, origine);
  await expect(suggestions.getByRole('heading', { name: 'Le coffre' })).toBeVisible();
  await suggestions.getByRole('button', { name: 'Scinder la scène ici' }).click();
  await expect(texteOriginal(1)).toHaveValue(lanterne + ' ');
  await expect(texteOriginal(2)).toHaveValue(coffre);
  await expect(titre(3)).toHaveValue('Le retour');
  await expect(titre(4)).toHaveValue('Départ');

  const fiche = page.locator('[id^="fiche-sequence-"]').filter({ has: titre(3) });
  const relire = fiche.getByRole('button', { name: 'Reformuler depuis le récit', exact: true });
  const choixMoment = page.getByRole('textbox', { name: 'Moment à illustrer de la scène 3', exact: true });
  const description = page.getByRole('textbox', { name: 'Description visuelle de la scène 3', exact: true });
  scenario.analyse = { etat: 'encours', etape: 'Relecture de la scène' };
  await relire.click();
  await expect.poll(() => scenario.demandes.length).toBe(2);
  expect(scenario.demandes[1].scene.momentIllustration).toBe('compte trois verres');
  await choixMoment.fill('ouvre le placard');
  await choixMoment.blur();
  scenario.analyse = { etat: 'termine', resultat: { description: 'Lise dispose trois verres devant elle.',
    descriptionDuMoment: { repere: 'compte trois verres', description: 'Lise dispose trois verres.', decor: '' } } };
  await expect(page.getByText(/La scène a été modifiée pendant la relecture/)).toBeVisible();
  await expect(description).toHaveValue('Lise compte trois verres.');

  const planPlacard = { repere: 'ouvre le placard', description: 'Lise ouvre le placard.', decor: '' };
  const descriptionComplete = 'Lise compte trois verres puis ouvre le placard.';
  scenario.analyse = { etat: 'termine', resultat: {
    description: descriptionComplete, sourcesVisuelles: [{ texte: 'ouvre le placard', origine: 'extrait' }],
    descriptionDuMoment: planPlacard,
  } };
  await relire.click();
  await expect(description).toHaveValue(descriptionComplete);
  const apercu = fiche.locator('details').filter({ hasText: 'Texte transmis pour l’illustration' });
  await apercu.locator('summary').click();
  await expect(apercu.locator('p')).toHaveText(planPlacard.description);
  expect(scenario.demandes[2].scene.plageRecit).toEqual([recit.indexOf(arrivee), recit.indexOf(arrivee) + arrivee.length]);
  expect(scenario.demandes[2].scene.momentIllustration).toBe('ouvre le placard');
  await page.getByRole('button', { name: /Générer le Storyboard|Voir le storyboard/ }).click();
  await expect.poll(() => images.find(plan => plan.description === descriptionComplete)?.descriptionDuMoment).toEqual(planPlacard);
  expect(images.some(plan => plan.description === 'Lise dispose trois verres devant elle.')).toBe(false);
  await expect.poll(() => scenario.distant.scenes.map(s => s.originalTextExcerpt)).toEqual([lanterne + ' ', coffre, arrivee, depart]);
  expect(scenario.distant.fullText).toBe(recit);
});
