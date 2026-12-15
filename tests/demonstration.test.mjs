/**
 * Tests de la demonstration.
 *
 * POURQUOI ILS EXISTENT
 * ---------------------
 * La demonstration est le premier ecran que voit quelqu'un qui ne connait pas
 * CharacGen. Elle echoue donc de la pire facon possible : devant un visiteur
 * qui ne reviendra pas, et sans que personne s'en apercoive, puisque celui qui
 * developpe ouvre toujours un projet a lui.
 *
 * Deux familles de risques sont couvertes ici.
 *
 * 1. Le jeu de donnees. Il vient d'un projet d'atelier qui contenait des
 *    elements sans image et des statuts d'echec, combles le 2026-09-06. Un trou
 *    qui reviendrait ne se verrait qu'a l'oeil, sur une planche vide au milieu
 *    du rejeu.
 * 2. Le module de rejeu. Le risque n'est pas qu'il plante, c'est qu'il se mette
 *    a generer pour de bon : le jour ou quelqu'un branchera un appel au modele
 *    dedans, chaque visiteur consommera le quota Gemini commun, et la
 *    demonstration tombera en panne le jour ou quelqu'un la regarde.
 *
 * Comme les autres tests du depot, ceux du module lisent son texte : le
 * TypeScript n'est pas importable ici. C'est une garde faible sur la forme, qui
 * attrape ce qui compte.
 *
 * Lancement : npm test
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");

const DEMO = JSON.parse(lire("../public/demonstration.json"));
const MODULE = lire("../services/demonstration.ts");
const ACCUEIL = lire("../components/Accueil.tsx");

// ---------------------------------------------------------------------------
// Le jeu de donnees
// ---------------------------------------------------------------------------

test("le projet de demonstration a bien la forme d'echange attendue", () => {
  assert.ok(DEMO.project, "pas de cle `project` : le lecteur d'import la refuserait");
  assert.ok(DEMO.project.fullText, "sans texte, l'ecran de lecture n'a rien a montrer");
  assert.ok(DEMO.project.stylePrompt, "sans style, les planches n'ont pas d'unite");
});

test("il contient de quoi remplir les trois etapes", () => {
  const { characters, environments, scenes } = DEMO.project;
  assert.ok(characters.length >= 3, `personnages : ${characters.length}`);
  assert.ok(environments.length >= 2, `decors : ${environments.length}`);
  assert.ok(scenes.length >= 4, `scenes : ${scenes.length}`);
});

test("aucun element sans image : un trou se verrait en pleine demonstration", () => {
  for (const cle of ["characters", "environments", "scenes"]) {
    for (const element of DEMO.project[cle]) {
      const nom = element.name ?? element.title;
      assert.match(element.fichierImage, /^[a-f0-9]{20}\.(?:jpg|png|webp)$/);
      assert.ok(readFileSync(new URL(`../public/images-demonstration/${element.fichierImage}`, import.meta.url)).length,
        `${cle} : « ${nom} » n'a pas d'image`);
    }
  }
});

test("aucun statut d'echec : le rejeu pose lui-meme pending puis completed", () => {
  // Un element laisse en `error` afficherait sa carte rouge a l'arrivee, apres
  // etre passe par `generating`. Le visiteur y lirait une panne.
  for (const cle of ["characters", "environments", "scenes"]) {
    for (const element of DEMO.project[cle]) {
      const nom = element.name ?? element.title;
      assert.equal(element.status, "completed", `${cle} : « ${nom} » est en ${element.status}`);
    }
  }
});

test("chaque scene renvoie a un decor qui existe", () => {
  const decors = new Set(DEMO.project.environments.map((d) => d.id));
  for (const scene of DEMO.project.scenes) {
    if (!scene.environmentId) continue;
    assert.ok(decors.has(scene.environmentId), `scene « ${scene.title} » : decor ${scene.environmentId} introuvable`);
  }
});

// ---------------------------------------------------------------------------
// Le module de rejeu
// ---------------------------------------------------------------------------

test("la demonstration ne genere rien : aucun appel au modele", () => {
  // `/api/gemini` est l'adresse de l'Edge Function, et les services de
  // generation sont l'autre porte d'entree. Ni l'une ni l'autre n'a sa place ici.
  assert.ok(!MODULE.includes("/api/gemini"), "le module appelle l'Edge Function");
  assert.ok(!/from ["'].*geminiService/.test(MODULE), "le module importe le service de generation");
});

test("les etapes sont rejouees dans l'ordre du produit", () => {
  const attendu = [
    "AppStep.UPLOAD",
    "AppStep.ANALYZING",
    "AppStep.REVIEW_CHARS",
    "AppStep.REVIEW_ENVIRONMENTS",
    "AppStep.GENERATION_HUB",
    "AppStep.EXTRACTING_SCENES",
    "AppStep.SCENE_REVIEW",
    "AppStep.GENERATING_SCENES",
    "AppStep.SCENE_GALLERY",
    "AppStep.FINAL_BOOK",
  ];
  // Le corps du deroule seul : `acheverDemonstration`, qui saute directement au
  // livre, citerait FINAL_BOOK hors de l'ordre et fausserait la lecture.
  const debut = MODULE.indexOf("export const deroulerDemonstration");
  const fin = MODULE.indexOf("export const acheverDemonstration");
  assert.ok(debut > 0 && fin > debut, "les deux fonctions attendues ne sont plus la");
  const corps = MODULE.slice(debut, fin);

  let curseur = -1;
  for (const etape of attendu) {
    const position = corps.indexOf(etape, curseur + 1);
    assert.ok(position > curseur, `${etape} manque, ou vient trop tot dans le deroule`);
    curseur = position;
  }
});

test("le rejeu est interruptible a chaque attente", () => {
  // Sans signal, un rejeu continue de poser des etapes sur un ecran que le
  // visiteur a quitte, et ecrase le projet qu'il vient d'ouvrir.
  assert.ok(MODULE.includes("AbortSignal"), "aucun signal d'interruption");
  const attente = MODULE.slice(MODULE.indexOf("const patienter ="), MODULE.indexOf("const RYTHME ="));
  assert.match(attente, /signal\.addEventListener\("abort"/, "l'attente n'ecoute pas l'interruption");
});

test("la duree annoncee sur le bouton correspond au rythme du module", () => {
  // Le chiffre affiche est une promesse. Il a ete mesure une fois, puis plus
  // personne ne le verifie : ce test le rattache aux valeurs du module.
  const annonce = ACCUEIL.match(/(\d+)\s*secondes/);
  assert.ok(annonce, "le bouton n'annonce plus de duree");

  const rythme = Object.fromEntries(
    [...MODULE.matchAll(/^\s{2}(\w+): (\d+),$/gm)].map(([, cle, valeur]) => [cle, Number(valeur)]),
  );
  const tranches = Number(MODULE.match(/const TRANCHES = (\d+)/)[1]);
  const { characters, environments, scenes } = DEMO.project;

  const totalMs =
    rythme.ouverture +
    tranches * rythme.tranche +
    rythme.bascule * 4 +
    characters.length * rythme.personnage +
    environments.length * rythme.decor +
    scenes.length * rythme.scene +
    rythme.respiration * 3;

  const annoncees = Number(annonce[1]);
  const reelles = totalMs / 1000;
  assert.ok(
    Math.abs(reelles - annoncees) <= 5,
    `le bouton annonce ${annoncees} s, le rejeu en dure ${reelles.toFixed(1)}`,
  );
});
