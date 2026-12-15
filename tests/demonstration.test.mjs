/** Intégrité du récit illustré utilisé par le tutoriel. */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");

const DEMO = JSON.parse(lire("../public/demonstration.json"));
const MODULE = lire("../services/demonstration.ts");

// ---------------------------------------------------------------------------
// Le jeu de donnees
// ---------------------------------------------------------------------------

test("le projet de demonstration a bien la forme d'echange attendue", () => {
  assert.ok(DEMO.project, "pas de cle `project` : le lecteur d'import la refuserait");
  assert.ok(DEMO.project.fullText, "sans texte, l'ecran de lecture n'a rien a montrer");
  assert.ok(DEMO.project.stylePrompt, "sans style, les planches n'ont pas d'unite");
});

test("les 59 planches du Grand Baobab couvrent le récit dans l’ordre", () => {
  const { titre, characters, environments, scenes, fullText } = DEMO.project;
  assert.equal(titre, "Les Récits du Grand Baobab");
  assert.ok(characters.length >= 3, `personnages : ${characters.length}`);
  assert.ok(environments.length >= 2, `decors : ${environments.length}`);
  assert.equal(scenes.length, 59);
  const personnages = new Set(characters.map(personnage => personnage.name));
  let curseur = 0;
  for (const { originalTextExcerpt, plageRecit, charactersPresent } of scenes) {
    const [debut, fin] = plageRecit;
    assert.equal(fullText.slice(curseur, debut).trim(), "");
    assert.equal(fullText.slice(debut, fin), originalTextExcerpt);
    assert.ok(originalTextExcerpt.trim());
    assert.ok(charactersPresent.every(nom => personnages.has(nom)));
    curseur = fin;
  }
  assert.equal(fullText.slice(curseur).trim(), "");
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
// Le chargement du tutoriel
// ---------------------------------------------------------------------------

test("la demonstration ne genere rien : aucun appel au modele", () => {
  // `/api/gemini` est l'adresse de l'Edge Function, et les services de
  // generation sont l'autre porte d'entree. Ni l'une ni l'autre n'a sa place ici.
  assert.ok(!MODULE.includes("/api/gemini"), "le module appelle l'Edge Function");
  assert.ok(!/from ["'].*geminiService/.test(MODULE), "le module importe le service de generation");
});
