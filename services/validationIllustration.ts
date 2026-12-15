import type { Scene } from "../types";

export const champsVisuelsScene = [
  "description", "promptImage", "location", "environmentDetail", "environmentId",
  "charactersPresent", "customVisualPrompt", "referencesPrioritaires", "originalTextExcerpt", "momentIllustration",
  "descriptionDuMoment",
] as const;

// Une priorité de portrait ou une consigne de cadrage ne change pas les preuves textuelles.
const champsSourcesScene = [
  "description", "promptImage", "location", "environmentDetail", "environmentId",
  "charactersPresent", "originalTextExcerpt", "momentIllustration",
] as const;

export const planAConfirmer = (scene: Scene): boolean =>
  Boolean(scene.descriptionProvisoire || scene.reperageIncertain || scene.extraitEnAttente);

export const illustrationAValider = (scene: Scene): boolean =>
  Boolean(scene.imageUrl && scene.status === "completed" &&
    scene.validationImage && scene.validationImage !== "validee");

export const sceneARevoirPourLivre = (scene: Scene): boolean =>
  planAConfirmer(scene) || illustrationAValider(scene);

const normaliserCitation = (texte: string) => texte.normalize("NFC").replace(/\s+/gu, " ").trim();

export const momentDansExtrait = (moment: string, extrait?: string): boolean =>
  Boolean(moment.trim() && normaliserCitation(extrait || "").includes(normaliserCitation(moment)));

export const imageARevoir = (scene: Scene): Scene => scene.imageUrl
  ? { ...scene, validationImage: "a-verifier" }
  : scene;

export const illustrationAAchever = (scene: Scene): boolean =>
  scene.status !== "completed" || !scene.imageUrl || scene.validationImage === "a-verifier" || scene.validationImage === "a-corriger";

export const appliquerCorrectionsScene = (scene: Scene, corrections: Partial<Scene>): Scene => {
  const modifie = (champ: keyof Scene) => champ in corrections &&
    JSON.stringify(corrections[champ]) !== JSON.stringify(scene[champ]);
  const visuelModifie = champsVisuelsScene.some(modifie);
  const sourceModifiee = champsSourcesScene.some(modifie);
  const suivante = {
    ...scene, ...corrections,
    sourcesVisuelles: "sourcesVisuelles" in corrections ? corrections.sourcesVisuelles
      : sourceModifiee ? undefined : scene.sourcesVisuelles,
    descriptionDuMoment: "descriptionDuMoment" in corrections ? corrections.descriptionDuMoment
      : sourceModifiee ? undefined : scene.descriptionDuMoment,
  };
  if (!("descriptionProvisoire" in corrections)) {
    if (modifie("description")) suivante.descriptionProvisoire = undefined;
    else if ((["originalTextExcerpt", "momentIllustration", "charactersPresent", "location", "environmentId"] as const)
      .some(modifie)) suivante.descriptionProvisoire = true;
  }
  if (modifie("originalTextExcerpt")) {
    suivante.plageRecit = undefined;
    if (suivante.originalTextExcerpt?.trim()) suivante.extraitEnAttente = undefined;
  }
  if (suivante.momentIllustration && !momentDansExtrait(suivante.momentIllustration, suivante.originalTextExcerpt)) {
    suivante.momentIllustration = undefined;
    suivante.descriptionDuMoment = undefined;
    if (modifie("originalTextExcerpt")) suivante.reperageIncertain = true;
  }
  return visuelModifie ? imageARevoir(suivante) : suivante;
};
