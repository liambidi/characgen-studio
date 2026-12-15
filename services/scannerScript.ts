import type { Scene } from "../types";
import { cleDescriptionScene, localiserExtraitExact, type CouvertureScanner } from "../netlify/shared/analyse.ts";
import { imageARevoir, momentDansExtrait } from "./validationIllustration.ts";
import { t } from "./langue.ts";

const position = (recit: string, scene: Scene) => {
  const trouvee = localiserExtraitExact(recit, scene.originalTextExcerpt || "", scene.plageRecit);
  return trouvee.etat === "trouve" ? trouvee : undefined;
};

export const couvertureDuScript = (recit: string, scenes: Scene[]): CouvertureScanner[] => scenes.flatMap(scene => {
  const plage = position(recit, scene);
  return plage ? [{ titre: scene.title, plageRecit: [plage.debut, plage.fin], momentIllustration: scene.momentIllustration }] : [];
});

export const scenesRecouvertes = (recit: string, scene: Scene, actuelles: Scene[]): Scene[] => {
  const passage = position(recit, scene);
  if (!passage) return [];
  return actuelles.filter(actuelle => {
    const autre = position(recit, actuelle);
    if (autre) return passage.debut < autre.fin && autre.debut < passage.fin;
    const extrait = actuelle.originalTextExcerpt?.trim();
    return Boolean(extrait && (extrait.includes(scene.originalTextExcerpt.trim()) ||
      scene.originalTextExcerpt.includes(extrait)));
  });
};

export const integrerResultatsScanner = (recit: string, actuelles: Scene[], candidates: Scene[], propositions: Scene[] = []) => {
  const scenes = actuelles.slice();
  const aExaminer = propositions.slice();
  let ajoutees = 0;
  let doublons = 0;
  const descriptions = new Set([...actuelles, ...aExaminer].map(scene => cleDescriptionScene(scene.description)).filter(Boolean));
  for (const scene of candidates) {
    const plage = position(recit, scene);
    if (!plage) continue;
    const cle = cleDescriptionScene(scene.description);
    const moment = cleDescriptionScene(scene.momentIllustration);
    const voisines = scenesRecouvertes(recit, scene, [...scenes, ...aExaminer]);
    if ((cle && descriptions.has(cle)) || (moment && voisines.some(s => cleDescriptionScene(s.momentIllustration) === moment))) {
      doublons++;
      continue;
    }
    if (cle) descriptions.add(cle);
    if (voisines.length) {
      aExaminer.push(scene);
      continue;
    }
    const index = scenes.findIndex(existante => (position(recit, existante)?.debut ?? -1) > plage.debut);
    scenes.splice(index < 0 ? scenes.length : index, 0, scene);
    ajoutees++;
  }
  return { scenes, aExaminer, ajoutees, doublons };
};

/** Un chevauchement est résolu en conservant chaque portion du passage une seule fois. */
export const appliquerSuggestionScanner = (recit: string, actuelle: Scene, proposee: Scene): Scene[] | undefined => {
  const avant = position(recit, actuelle);
  const choix = position(recit, proposee);
  if (!avant || !choix || choix.debut < avant.debut || choix.fin > avant.fin) return;
  if (avant.debut === choix.debut && avant.fin === choix.fin) {
    return [imageARevoir({
      ...actuelle,
      description: proposee.description, environmentDetail: proposee.environmentDetail,
      location: proposee.location, environmentId: proposee.environmentId, charactersPresent: proposee.charactersPresent,
      momentIllustration: proposee.momentIllustration, descriptionDuMoment: proposee.descriptionDuMoment, sourcesVisuelles: proposee.sourcesVisuelles,
      descriptionProvisoire: proposee.descriptionProvisoire, reperageIncertain: proposee.reperageIncertain,
      promptImage: undefined, customVisualPrompt: undefined,
    })];
  }
  const morceaux: { debut: number; fin: number; proposition?: boolean }[] = [
    { debut: avant.debut, fin: choix.debut },
    { debut: choix.debut, fin: choix.fin, proposition: true },
    { debut: choix.fin, fin: avant.fin },
  ].filter(({ debut, fin }) => recit.slice(debut, fin).trim());
  const momentConserve = morceaux.find(morceau => !morceau.proposition && actuelle.momentIllustration &&
    momentDansExtrait(actuelle.momentIllustration, recit.slice(morceau.debut, morceau.fin)));
  const garde = momentConserve ?? morceaux.find(morceau => !morceau.proposition);
  return morceaux.map(({ debut, fin, proposition }, index) => {
    const attache = { originalTextExcerpt: recit.slice(debut, fin), plageRecit: [debut, fin] as [number, number] };
    if (proposition) return { ...proposee, ...attache };
    if (morceaux[index] === garde) return imageARevoir({
      ...actuelle, ...attache, descriptionProvisoire: true, sourcesVisuelles: undefined, descriptionDuMoment: undefined,
      momentIllustration: momentConserve ? actuelle.momentIllustration : undefined,
    });
    return {
      ...actuelle, ...attache, id: `${proposee.id}-reste-${index}`, title: t("Autre partie de « {0} »", actuelle.title),
      description: attache.originalTextExcerpt.trim(), descriptionProvisoire: true, status: "pending",
      momentIllustration: undefined, descriptionDuMoment: undefined, sourcesVisuelles: undefined, imageUrl: undefined, imagePrecedente: undefined,
      validationImage: undefined, errorMessage: undefined, promptImage: undefined, customVisualPrompt: undefined,
    };
  });
};
