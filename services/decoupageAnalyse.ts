import type { Scene } from "../types";
import { momentDansExtrait } from "./validationIllustration.ts";

type SceneExtraite = Omit<Scene, "id" | "status" | "imageUrl">;

export const sceneDuDecoupage = (id: string, scene: SceneExtraite, rang: number): Scene =>
  ({ ...scene, id: `${id}-${rang}`, status: "pending" });

export const normaliserExtrait = (texte: string) => texte.normalize("NFC").replace(/\s+/gu, " ").trim();
const cleExtrait = (scene: Scene) => normaliserExtrait(scene.originalTextExcerpt ?? "");

const plageValide = (plage: Scene["plageRecit"], longueur: number): plage is NonNullable<Scene["plageRecit"]> =>
  Array.isArray(plage) && plage.length === 2 && plage.every(Number.isSafeInteger) &&
  plage[0] >= 0 && plage[1] > plage[0] && plage[1] <= longueur;

export const restituerExtrait = <T extends SceneExtraite>(scene: T, recit: string, decalage = 0): T => {
  const plage = scene.plageRecit;
  const valide = plageValide(plage, recit.length - decalage);
  const position: Scene["plageRecit"] = valide ? [plage[0] + decalage, plage[1] + decalage] : undefined;
  const passage = position ? recit.slice(...position) : "";
  const originalTextExcerpt = scene.originalTextExcerpt || passage;
  return {
    ...scene, originalTextExcerpt,
    plageRecit: position && normaliserExtrait(passage) === normaliserExtrait(originalTextExcerpt) ? position : undefined,
    extraitEnAttente: !originalTextExcerpt.trim() || undefined,
  };
};

const texteDePlage = (recit: string, scene: Scene) => plageValide(scene.plageRecit, recit.length)
  ? recit.slice(...scene.plageRecit) : undefined;

export const positionExtraitSource = (recit: string, scene: Scene): number | undefined => {
  const passage = texteDePlage(recit, scene);
  if (!scene.plageRecit || !passage?.trim() || normaliserExtrait(passage) !== cleExtrait(scene)) return;
  const debut = scene.plageRecit[0] + passage.search(/\S/u);
  return recit.slice(0, debut).normalize("NFC").replace(/\s+/gu, " ").trimStart().length;
};

export const finDuPrefixeDecoupe = (recit: string, scenes: Scene[]): number | undefined => {
  let fin = 0;
  for (const scene of scenes) {
    const extrait = texteDePlage(recit, scene);
    if (!scene.plageRecit || extrait === undefined || !cleExtrait(scene) ||
        normaliserExtrait(extrait) !== cleExtrait(scene) || scene.plageRecit[0] < fin ||
        recit.slice(fin, scene.plageRecit[0]).trim()) return;
    fin = scene.plageRecit[1];
  }
  return fin > 0 && recit.slice(fin).trim() ? fin : undefined;
};

/** Un extrait répété sans bornes fiables ne permet pas de choisir une occurrence. */
export const reordonnerScenes = (recit: string, scenes: Scene[]) => {
  const texte = normaliserExtrait(recit);
  let ambigues = 0;
  let introuvables = 0;
  const positions = new Map<number, { scene: Scene; index: number }[]>();
  for (const [index, scene] of scenes.entries()) {
    const extrait = cleExtrait(scene);
    const positionVerifiee = positionExtraitSource(recit, scene);
    const debut = positionVerifiee ?? (extrait ? texte.indexOf(extrait) : -1);
    if (debut < 0) { introuvables++; continue; }
    if (positionVerifiee === undefined && texte.indexOf(extrait, debut + 1) >= 0) { ambigues++; continue; }
    const groupes = positions.get(debut);
    if (groupes) groupes.push({ scene, index });
    else positions.set(debut, [{ scene, index }]);
  }
  const classees = [...positions.entries()].sort(([a], [b]) => a - b).flatMap(([, fiches]) => {
    if (fiches.length === 1) return fiches;
    ambigues += fiches.length;
    return [];
  });
  const emplacements = classees.map(({ index }) => index).sort((a, b) => a - b);
  const ordre = scenes.slice();
  classees.forEach(({ scene }, rang) => { ordre[emplacements[rang]] = scene; });
  return { ordre, ambigues, introuvables };
};

export const identifierSceneConservee = (proposee: Scene, actuelles: Scene[], proposees: Scene[]): Scene | undefined => {
  const cle = cleExtrait(proposee);
  if (!cle || proposees.filter(scene => cleExtrait(scene) === cle).length !== 1) return;
  const correspondances = actuelles.filter(scene => cleExtrait(scene) === cle);
  return correspondances.length === 1 ? correspondances[0] : undefined;
};

export const appliquerDecoupage = (actuelles: Scene[], proposees: Scene[]): Scene[] =>
  proposees.map(proposee => {
    const conservee = identifierSceneConservee(proposee, actuelles, proposees);
    return conservee ? { ...conservee, plageRecit: proposee.plageRecit ?? conservee.plageRecit } : proposee;
  });

const champs = [
  "title", "description", "environmentDetail", "location", "environmentId",
  "charactersPresent", "sourcesVisuelles", "descriptionProvisoire", "reperageIncertain", "momentIllustration", "descriptionDuMoment",
] as const;
const champsSource = ["description", "environmentDetail", "charactersPresent", "location", "environmentId", "momentIllustration"] as const;

export const completerDecoupageAnalyse = (
  id: string, actuelles: Scene[], livrees: number, completes: SceneExtraite[], partielles: SceneExtraite[],
): Scene[] => {
  const parId = new Map(partielles.map((scene, rang) => [`${id}-${rang}`, { initiale: scene, complete: completes[rang] }]));
  const misesAJour = actuelles.map((scene) => {
    const paire = parId.get(scene.id);
    if (!paire?.complete || scene.originalTextExcerpt !== paire.initiale.originalTextExcerpt) return scene;
    const { initiale, complete } = paire;
    // Les objets lus après rechargement n'ont plus les mêmes références.
    const aChange = (champ: typeof champs[number]) => JSON.stringify(scene[champ]) !== JSON.stringify(initiale[champ]);
    const corrections = Object.fromEntries(champs.filter(champ => !aChange(champ)).map(champ => [champ, complete[champ]]));
    if (champsSource.some(aChange)) delete corrections.sourcesVisuelles;
    if (aChange("description")) delete corrections.descriptionProvisoire;
    const suivante = { ...scene, ...corrections, originalTextExcerpt: complete.originalTextExcerpt || "",
      plageRecit: complete.plageRecit, extraitEnAttente: complete.extraitEnAttente };
    if (champsSource.some(aChange)) suivante.descriptionDuMoment = undefined;
    const extraitChange = normaliserExtrait(initiale.originalTextExcerpt || "") !== normaliserExtrait(suivante.originalTextExcerpt)
      || (initiale.plageRecit && complete.plageRecit && initiale.plageRecit[0] !== complete.plageRecit[0]);
    if (extraitChange && champsSource.some(aChange)) {
      suivante.descriptionProvisoire = true;
      suivante.sourcesVisuelles = undefined;
      if (suivante.momentIllustration && !momentDansExtrait(suivante.momentIllustration, suivante.originalTextExcerpt)) {
        suivante.momentIllustration = undefined;
        suivante.reperageIncertain = true;
      }
    }
    return suivante;
  });
  return [...misesAJour, ...completes.slice(livrees).map((scene, rang) => sceneDuDecoupage(id, scene, livrees + rang))];
};
