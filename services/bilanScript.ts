import type { Scene } from "../types";
import { normaliserExtrait, positionExtraitSource } from "./decoupageAnalyse.ts";

export const calculerBilanScript = (recit: string, scenes: Scene[]) => {
  const texte = normaliserExtrait(recit);
  let curseur = 0;
  let caracteresCouverts = 0;
  let extraitsRetrouves = 0;
  const passagesOmis: string[] = [];
  const horsOrdre: number[] = [];
  const sansExtrait: number[] = [];
  const introuvables: number[] = [];
  for (const [index, scene] of scenes.entries()) {
    const extrait = normaliserExtrait(scene.originalTextExcerpt ?? "");
    if (!extrait) {
      sansExtrait.push(index + 1);
      continue;
    }
    const debut = positionExtraitSource(recit, scene) ?? texte.indexOf(extrait, curseur);
    if (debut < curseur) {
      (texte.includes(extrait) ? horsOrdre : introuvables).push(index + 1);
      continue;
    }
    const passage = texte.slice(curseur, debut).trim();
    if (passage) passagesOmis.push(passage);
    caracteresCouverts += extrait.replaceAll(" ", "").length;
    extraitsRetrouves++;
    curseur = debut + extrait.length;
  }
  const fin = texte.slice(curseur).trim();
  if (fin) passagesOmis.push(fin);
  // Les espaces séparant deux extraits ne comptent pas comme du récit omis.
  const caracteresRecit = texte.replaceAll(" ", "").length;
  return {
    couverture: caracteresRecit ? Math.floor(caracteresCouverts * 100 / caracteresRecit) : 0,
    extraitsRetrouves,
    passagesOmis, horsOrdre, sansExtrait, introuvables,
    transitions: scenes.slice(1).filter((scene, i) => {
      const lieu = scene.environmentId || scene.location;
      const avant = scenes[i].environmentId || scenes[i].location;
      return lieu && avant && lieu !== avant;
    }).length,
    provisoires: scenes.filter(({ descriptionProvisoire }) => descriptionProvisoire).length,
    incertaines: scenes.filter(({ reperageIncertain }) => reperageIncertain).length,
    sansSource: scenes.filter(({ sourcesVisuelles }) => !sourcesVisuelles?.length).length,
  };
};
