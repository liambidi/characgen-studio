import assert from "node:assert/strict";
import { test } from "node:test";
import { calculerBilanScript } from "../services/bilanScript.ts";
import { appliquerCorrectionsScene, planAConfirmer } from "../services/validationIllustration.ts";
import { finDuPrefixeDecoupe, reordonnerScenes, restituerExtrait } from "../services/decoupageAnalyse.ts";

const recit = [
  "— Je reviens, dit Ana en fermant la porte du moulin.",
  "Trois ans plus tard, Ana retrouva la valise sur le quai.",
  "« Tu l’as gardée ? » demanda Noé. Dans le train, Ana lui rendit la lettre.",
];
const scenes = recit.map((originalTextExcerpt, i) => ({
  originalTextExcerpt,
  sourcesVisuelles: i === 1 ? [] : [{ citation: originalTextExcerpt }],
  reperageIncertain: i === 1,
  descriptionProvisoire: i === 2,
}));

test("le bilan relie les dialogues, l’ellipse et les changements de lieu au texte d’origine", () => {
  const bilan = calculerBilanScript(recit.join("\n\n"), scenes);
  assert.deepEqual(bilan, { couverture: 100, extraitsRetrouves: 3, passagesOmis: [], horsOrdre: [], sansExtrait: [], introuvables: [], transitions: 0, provisoires: 1, incertaines: 1, sansSource: 1 });
});

test("un extrait manquant, répété ou hors ordre ne gonfle pas la couverture", () => {
  const resultat = calculerBilanScript(recit.join("\n"), [scenes[0], scenes[0], scenes[2], scenes[1]]);
  assert.equal(resultat.extraitsRetrouves, 2);
  assert.deepEqual(resultat.passagesOmis, [recit[1]]);
  assert.deepEqual(resultat.horsOrdre, [2, 4]);
  assert.ok(resultat.couverture < 100);
});

test("changer l’extrait invalide un moment retiré et conserve la planche pour relecture", () => {
  const scene = {
    originalTextExcerpt: recit[0], momentIllustration: "en fermant la porte du moulin",
    description: "Ana ferme le moulin.", imageUrl: "ancienne-planche",
    validationImage: "validee", status: "completed",
  };
  const modifiee = appliquerCorrectionsScene(scene, { originalTextExcerpt: recit[1] });
  assert.equal(modifiee.momentIllustration, undefined);
  assert.equal(modifiee.descriptionProvisoire, true);
  assert.equal(modifiee.reperageIncertain, true);
  assert.equal(modifiee.imageUrl, scene.imageUrl);
  assert.equal(modifiee.validationImage, "a-verifier");
  assert.equal(planAConfirmer(appliquerCorrectionsScene(modifiee, {
    momentIllustration: "Ana retrouva la valise sur le quai",
    description: "Ana retrouve la valise.",
    reperageIncertain: false,
  })), false);
});

test("une priorité de portrait préserve les citations, un autre moment exige la relecture", () => {
  const scene = {
    originalTextExcerpt: recit[0], description: "Ana ferme le moulin.",
    imageUrl: "ancienne-planche", validationImage: "validee", status: "completed",
    sourcesVisuelles: [{ texte: recit[0], origine: "extrait" }], momentIllustration: "en fermant la porte du moulin",
    descriptionDuMoment: { repere: "en fermant la porte du moulin", description: "Ana ferme la porte.", decor: "" },
  };
  const priorisee = appliquerCorrectionsScene(scene, { referencesPrioritaires: ["ana"] });
  assert.deepEqual(priorisee.sourcesVisuelles, scene.sourcesVisuelles);
  assert.deepEqual(priorisee.descriptionDuMoment, scene.descriptionDuMoment);
  assert.equal(planAConfirmer(priorisee), false);
  assert.equal(priorisee.validationImage, "a-verifier");
  const nouveauMoment = appliquerCorrectionsScene(priorisee, { momentIllustration: "dit Ana" });
  assert.equal(planAConfirmer(nouveauMoment), true);
  assert.equal(nouveauMoment.sourcesVisuelles, undefined);
  assert.equal(nouveauMoment.descriptionDuMoment, undefined);
});

test("le tri départage les extraits au-delà d’un refrain commun et signale les répétitions intégrales", () => {
  const refrain = "Nora revient vers le quai, attentive aux voix et aux mouvements du port. ".repeat(3);
  const printemps = { originalTextExcerpt: refrain + "Elle cache un carnet bleu." };
  const automne = { originalTextExcerpt: refrain + "Elle retrouve un foulard gris." };
  assert.deepEqual(reordonnerScenes(printemps.originalTextExcerpt + "\n\n" + automne.originalTextExcerpt,
    [automne, printemps]), { ordre: [printemps, automne], ambigues: 0, introuvables: 0 });
  const reprise = "La cloche sonne.";
  const repetitif = reprise + "\n" + automne.originalTextExcerpt + "\n" + reprise;
  const sansRepere = { originalTextExcerpt: reprise };
  assert.deepEqual(reordonnerScenes(repetitif, [automne, sansRepere]).ambigues, 1);
  const debut = { ...sansRepere, plageRecit: [0, reprise.length] };
  const fin = { ...sansRepere, plageRecit: [repetitif.lastIndexOf(reprise), repetitif.length] };
  assert.deepEqual(reordonnerScenes(repetitif, [fin, automne, debut]).ordre, [debut, automne, fin]);
  assert.ok(calculerBilanScript(repetitif, [fin, automne, debut]).horsOrdre.length > 0);
});

test("les bornes d’une livraison partielle restituent le texte et permettent de reprendre le suffixe", () => {
  const texte = recit.join("\n\n");
  const prochain = texte.indexOf(recit[1]);
  const premiere = restituerExtrait({ originalTextExcerpt: "", plageRecit: [0, prochain] }, texte);
  assert.equal(premiere.originalTextExcerpt, recit[0] + "\n\n");
  assert.equal(finDuPrefixeDecoupe(texte, [premiere]), prochain);
  const suivante = restituerExtrait({ originalTextExcerpt: "", plageRecit: [0, recit[1].length] }, texte, prochain);
  assert.equal(suivante.originalTextExcerpt, recit[1]);
  assert.equal(suivante.plageRecit[0], prochain);
  assert.equal(restituerExtrait({ originalTextExcerpt: "", plageRecit: [0, texte.length + 1] }, texte).extraitEnAttente, true);
});
