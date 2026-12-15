import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { LIMITES, relireDescriptionScene } from '../../netlify/shared/analyse.ts';

const geste = 'Nora dépose deux clés de cuivre sur le banc de pierre.';
const suite = 'Elle relève ensuite le volet vert.';
const plaque = 'Une plaque émaillée indique SORTIE.';
const pensee = 'Elle espère que la marée attendra.';
const scene = [geste, plaque, suite, pensee].join(' ');
const preuves = [geste, plaque, suite];
const rediger = (phrases, decor = []) => ({ action: phrases, decor });
const avec = (texte, ...citations) => ({ texte, citations });
const descriptionFidele = rediger(
  [avec('Nora pose deux clés de cuivre sur le banc de pierre.', 1), avec('Elle lève ensuite le volet vert.', 3)],
  [avec('La plaque émaillée porte le mot SORTIE.', 2)],
);

const examiner = async ({ recit = scene, extrait = scene, moment = '', casting = [], knownCharacters, relever, decrire, verifier }) => {
  const appels = { controle: [], redaction: [] };
  const outils = {
    Type: { OBJECT: 'OBJECT', ARRAY: 'ARRAY', STRING: 'STRING', INTEGER: 'INTEGER', BOOLEAN: 'BOOLEAN' },
    async generer(_role, requete) {
      const texte = requete.contents;
      let resultat;
      if (texte.startsWith('Fais l’inventaire')) {
        appels.inventaire = texte;
        resultat = relever(texte);
      } else if (texte.startsWith('Contrôle de fidélité')) {
        const [{ dossier }] = JSON.parse(texte.split('DOSSIERS À CONTRÔLER :\n')[1]);
        appels.controle.push(dossier);
        resultat = { verdicts: [{ numero: 1, fidele: verifier?.(dossier) ?? true }] };
      } else {
        const citations = JSON.parse(texte.split('CITATIONS VÉRIFIÉES :\n')[1]);
        appels.redaction.push({ texte, citations });
        resultat = decrire(citations, texte);
      }
      return { text: JSON.stringify(resultat) };
    },
  };
  try {
    const resultat = await relireDescriptionScene(outils, recit, {
      title: 'Sous l’auvent', originalTextExcerpt: extrait, momentIllustration: moment, charactersPresent: casting, knownCharacters,
    });
    return { appels, resultat };
  } catch (erreur) {
    if (erreur.name === 'AssertionError') throw erreur;
    return { appels, erreur: erreur.message };
  }
};

// 1. Comparer une description fidèle et une copie du passage entier.
const r1 = { relever: () => ({ extrait: preuves }), decrire: () => descriptionFidele };
const fidele = await examiner(r1);
const motPourMot = await examiner({
  relever: () => ({ extrait: [scene] }), decrire: () => rediger([avec(scene, 1)]),
  verifier: ({ description }) => !description.includes(pensee),
});
assert.equal(fidele.appels.controle.length, 1);
assert.ok(!fidele.resultat.description.includes(pensee));
assert.equal(motPourMot.appels.controle.length, 1);
assert.match(motPourMot.erreur, /incomplète/u);
console.log('1. Filtrage : la version fidèle est livrée et la recopie qui conserve la pensée est contrôlée puis refusée.');

// 2. Déplacer le repère à texte et relevé identiques, puis comparer chaque appel.
const momentCles = 'dépose deux clés de cuivre';
const momentVolet = 'relève ensuite le volet vert';
const decrireAuMoment = (_citations, prompt) => ({ ...descriptionFidele, instant: rediger([
  prompt.includes(`Repère de l’instant à illustrer : ${JSON.stringify(momentCles)}`)
    ? avec('Nora pose deux clés de cuivre sur le banc de pierre.', 1) : avec('Nora relève le volet vert.', 3),
], [avec('La plaque émaillée porte le mot SORTIE.', 2)]) });
const avant = await examiner({ ...r1, moment: momentCles, decrire: decrireAuMoment });
const apres = await examiner({ ...r1, moment: momentVolet, decrire: decrireAuMoment });
assert.match(avant.appels.inventaire, /Repère de l'instant : "dépose deux clés de cuivre"/u);
assert.match(apres.appels.inventaire, /Repère de l'instant : "relève ensuite le volet vert"/u);
assert.notEqual(avant.appels.redaction[0].texte, apres.appels.redaction[0].texte);
assert.equal(avant.appels.controle[0].moment, momentCles);
assert.equal(apres.appels.controle[0].moment, momentVolet);
assert.equal(avant.resultat.description, apres.resultat.description);
assert.equal(avant.appels.controle[0].descriptionDuMoment.description, 'Nora pose deux clés de cuivre sur le banc de pierre.');
assert.equal(apres.resultat.descriptionDuMoment.description, 'Nora relève le volet vert.');
const instantIncoherent = await examiner({ ...r1, moment: momentCles,
  decrire: () => ({ ...descriptionFidele, instant: rediger([avec('Nora relève le volet vert.', 3)]) }),
  verifier: dossier => !dossier.descriptionDuMoment.description.includes('volet'),
});
assert.match(instantIncoherent.erreur, /incomplète/u);
console.log('2. Repère : les clés et le volet donnent deux plans distincts et une seule description complète du passage.');

// 3. Faire varier uniquement les guillemets d’une inscription réellement visible.
const plaqueAvecGuillemets = 'Une plaque émaillée indique « SORTIE ».';
const testerInscription = (citation) => examiner({
  recit: [geste, citation].join(' '), extrait: [geste, citation].join(' '),
  relever: () => ({ extrait: [geste, citation] }),
  decrire: () => rediger([avec(geste, 1)], [avec('La plaque émaillée porte « SORTIE ». ', 2)]),
});
const sansGuillemets = await testerInscription(plaque);
const avecGuillemets = await testerInscription(plaqueAvecGuillemets);
assert.equal(sansGuillemets.appels.redaction[0].citations[1].dansDialogue, false);
assert.equal(avecGuillemets.appels.redaction[0].citations[1].dansDialogue, false);
assert.equal(avecGuillemets.appels.redaction[0].citations[1].inscription, true);
assert.equal(sansGuillemets.resultat.environmentDetail, 'La plaque émaillée porte « SORTIE ».');
assert.equal(avecGuillemets.resultat.environmentDetail, sansGuillemets.resultat.environmentDetail);
const parole = 'Nora dit « SORTIE ».';
const vraiDialogue = await examiner({ recit: [geste, parole].join(' '), extrait: [geste, parole].join(' '),
  relever: () => ({ extrait: [geste, parole] }), decrire: () => rediger([avec(geste, 1), avec(parole, 2)]) });
assert.equal(vraiDialogue.appels.redaction[0].citations[1].dansDialogue, true);
assert.match(vraiDialogue.erreur, /incomplète/u);
console.log('3. Inscription : SORTIE est conservé sur la plaque, la réplique brute est écartée.');

// 4. Même extrait dans un récit court ou long, avec le nom ou le surnom dans le contexte éloigné.
const surnom = 'La Passeuse a une cicatrice blanche au sourcil gauche.';
const nom = surnom.replace('La Passeuse', 'Nora Valin');
const lienIdentite = 'Ici, on appelle Nora Valin la Passeuse.';
const pages = 'La pluie creuse un sillon sur le talus. '.repeat(810);
const testerContexte = (citation, remplissage, lien = lienIdentite, knownCharacters) => examiner({
  recit: [citation, remplissage, lien, geste].filter(Boolean).join('\n\n'), extrait: geste, casting: ['Nora Valin'], knownCharacters,
  relever: (inventaire) => ({ extrait: [geste], contexte: [citation, lien].filter(texte => texte && inventaire.includes(texte)) }),
  decrire: (citations) => rediger([citations.some(source => source.texte === citation)
    ? avec('Nora Valin, une cicatrice blanche au sourcil gauche, pose deux clés de cuivre sur le banc de pierre.',
      ...citations.map(source => source.numero)) : avec('Nora Valin pose deux clés de cuivre sur le banc de pierre.', 1)]),
});
const court = await testerContexte(surnom, '');
const longSurnom = await testerContexte(surnom, pages);
const longNom = await testerContexte(nom, pages);
const ancienNom = { name: 'Nora Valin', anciensNoms: ['La Passeuse'] };
const longCasting = await testerContexte(surnom, pages, '', [ancienNom]);
const longHomonyme = await testerContexte(surnom, pages, '', [ancienNom, { name: 'La Passeuse' }]);
assert.ok(court.appels.inventaire.includes(surnom));
assert.ok(longSurnom.appels.inventaire.includes(surnom));
assert.ok(longSurnom.appels.inventaire.includes(lienIdentite));
assert.ok(longNom.appels.inventaire.includes(nom));
assert.ok(court.resultat.description.includes('cicatrice blanche'));
assert.equal(longSurnom.resultat.description, court.resultat.description);
assert.equal(longNom.resultat.description, court.resultat.description);
assert.equal(longCasting.resultat.description, court.resultat.description);
assert.ok(!longHomonyme.appels.inventaire.includes(surnom));
console.log('4. Contexte distant : la cicatrice de la Passeuse est retrouvée après 32 400 caractères grâce au lien d’identité.');

// 5. Exécuter l’Edge Function réelle et lire la demande d’image préparée en mémoire.
const stockage = 'data:text/javascript,' + encodeURIComponent(`
  export const memoire = new Map();
  export const getStore = () => ({ get: (cle) => memoire.get(cle), setJSON: (cle, valeur) => memoire.set(cle, valeur) });
`);
const modules = registerHooks({
  resolve(specifier, contexte, suivant) {
    if (specifier === 'https://esm.sh/@google/genai@1.52.0') return suivant('@google/genai', contexte);
    if (specifier === 'https://esm.sh/@netlify/blobs@11.1.13') return { url: stockage, shortCircuit: true };
    return suivant(specifier, contexte);
  },
});
const { default: edge } = await import(new URL('../../netlify/edge-functions/gemini.ts', import.meta.url).href);
const { memoire } = await import(stockage);
modules.deregister();
globalThis.Netlify = { env: { get: () => undefined } };
globalThis.fetch = () => { throw new Error('Cet audit utilise exclusivement les réponses simulées.'); };
const preparerDepuisArguments = async (args) => {
  const requete = new Request('https://characgen.invalid/api/gemini', {
    method: 'POST', headers: { Authorization: 'Gemini gemini-factice-images-123456', 'X-CharacGen-Paid': '1' },
    body: JSON.stringify({ fn: 'generateSceneImage', args }),
  });
  const reponse = await edge(requete, { ip: '127.0.0.1' });
  const corps = await reponse.json();
  assert.equal(reponse.status, 200, JSON.stringify(corps));
  return memoire.get(corps.result.travailImage).demande.contents.parts.at(-1).text;
};
const preparerImage = (description, promptImage, descriptionDuMoment) => preparerDepuisArguments([{ description, promptImage, momentIllustration: momentCles, descriptionDuMoment,
  location: 'Auvent', charactersPresent: [] }, 'Encre et aquarelle', [], [], { resolution: '1K', aspectRatio: '2:3' }]);
const descriptionLimite = geste.padEnd(LIMITES.prompt - plaque.length, ' ') + plaque;
const plusUn = descriptionLimite + '!';
const masque = 'Une lampe bleue pend au mur.';
const promptCourt = await preparerImage(descriptionLimite, masque);
const promptLong = await preparerImage(plusUn, masque);
const promptLongSansResume = await preparerImage(geste.padEnd(LIMITES.prompt - 2, ' ') + plaque);
assert.ok(promptCourt.includes(plaque));
assert.ok(promptLong.includes(plaque) && promptLong.includes(geste));
assert.ok(!promptLong.includes(masque));
assert.ok(promptLong.includes(momentCles));
assert.ok(promptLongSansResume.includes(plaque));
const promptCles = await preparerImage(scene, masque, avant.resultat.descriptionDuMoment);
assert.ok(promptCles.includes(avant.resultat.descriptionDuMoment.description));
assert.ok(!promptCles.includes(suite));
assert.ok(!promptCles.includes(masque));
console.log('5. Consigne d’image : la description de 4 001 caractères et l’inscription restent complètes. Un plan vérifié ne transmet que l’instant choisi.');

if (process.argv.includes('--navigateur')) {
  const { gzipSync } = await import('node:zlib');
  const { chromium, devices, expect } = await import('@playwright/test');
  const { preview } = await import('vite');
  const serveur = await preview({ configFile: false, publicDir: false,
    build: { outDir: process.env.CHARACGEN_PUBLISH_DIR || 'dist' }, preview: { host: '127.0.0.1', port: 0 } });
  const origine = `http://127.0.0.1:${serveur.httpServer.address().port}`;
  try {
    const navigateur = await chromium.launch();
    try {
      for (const [profil, appareil] of [['ordinateur', 'Desktop Chrome'], ['mobile', 'Pixel 7']]) {
        const contexte = await navigateur.newContext({ ...devices[appareil], locale: 'fr-FR', serviceWorkers: 'block' });
        const page = await contexte.newPage();
        const fichier = { id: 'audit-description', titre: 'Récit de Nora', etape: 6, misAJourLe: Date.now(),
          nbPersonnages: 0, nbDecors: 0, nbScenes: 1, nbPlanches: 0 };
        const projet = { titre: fichier.titre, fullText: scene, currentStep: 6, stylePrompt: 'Encre et aquarelle',
          characters: [], environments: [], scenes: [{ id: 'nora', title: 'Sous l’auvent', description: plusUn, promptImage: masque,
            originalTextExcerpt: scene, momentIllustration: momentCles, charactersPresent: [], status: 'pending', location: 'Auvent' }] };
        let consigne;
        await page.route('**/*', async route => {
          const requete = route.request();
          const url = new URL(requete.url());
          if (url.origin !== origine) return route.abort();
          if (url.pathname === '/api/compte') {
            return route.fulfill({ json: { compte: { id: '11111111-1111-4111-8111-111111111111', email: 'audit@example.test' }, gemini: true, images: true } });
          }
          if (url.pathname === '/api/projets-compte') {
            if (requete.method() !== 'GET') return route.fulfill({ json: { ok: true, revision: 'revision-audit' } });
            if (!url.searchParams.has('id')) return route.fulfill({ json: [fichier] });
            if (!url.searchParams.has('partie')) return route.fulfill({ json: { parties: 1, fiche: fichier, revision: 'revision-audit' } });
            return route.fulfill({ body: gzipSync(JSON.stringify(projet)) });
          }
          if (url.pathname === '/api/gemini') {
            const { fn, args } = requete.postDataJSON();
            assert.equal(fn, 'generateSceneImage');
            consigne = await preparerDepuisArguments(args);
            return route.fulfill({ json: { result: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRuoAAAAASUVORK5CYII=' } });
          }
          if (/^\/(?:api\/|\.netlify\/)/u.test(url.pathname)) return route.abort();
          return route.continue();
        });
        await page.goto(origine);
        await page.getByRole('button', { name: 'Continuer', exact: true }).click();
        await expect(page.getByRole('textbox', { name: 'Description visuelle de la scène 1' })).toHaveValue(plusUn);
        await expect(page.getByText(masque, { exact: true })).toHaveCount(0);
        const apercu = page.locator('details').filter({ hasText: 'Texte transmis pour l’illustration' });
        await apercu.locator('summary').click();
        await expect(apercu.locator('p')).toBeVisible();
        assert.equal(await apercu.locator('p').textContent(), plusUn);
        await page.getByRole('button', { name: /Générer le Storyboard/u }).click();
        await expect.poll(() => consigne?.includes(`SCENE ACTION: ${JSON.stringify(plusUn)}`)).toBe(true);
        assert.ok(!consigne.includes(masque));
        console.log(`5. Rejeu ${profil} : le texte visible dans l’aperçu est envoyé intégralement à l’illustration.`);
        await contexte.close();
      }
    } finally { await navigateur.close(); }
  } finally { await serveur.close(); }
}
