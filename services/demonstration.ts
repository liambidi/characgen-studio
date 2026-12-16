import { projetDepuisJSON, type ProjetEnregistre } from "./dataService";
import { t } from './langue.ts';

/** Le texte et les illustrations de l'exercice sont téléchargés à la demande. */
const ADRESSE_DEMONSTRATION = "demonstration.json";
let exempleCharge: ProjetEnregistre | undefined;

export const chargerDemonstration = async (
  signal?: AbortSignal,
): Promise<ProjetEnregistre> => {
  signal?.throwIfAborted();
  if (exempleCharge) return exempleCharge;
  // `import.meta.env.BASE_URL` et non une adresse absolue : la copie servie par
  // le portfolio vit sous un sous-chemin, et `/demonstration.json` y viserait la
  // racine du portfolio, pas celle de CharacGen.
  exempleCharge = await chargerRecueil(signal, true);
  return exempleCharge;
};

export async function chargerRecueil(signal?: AbortSignal, gastonSeul = false): Promise<ProjetEnregistre> {
  const base = import.meta.env.BASE_URL;
  const reponse = await fetch(`${base}${ADRESSE_DEMONSTRATION}`, { signal });
  if (!reponse.ok) throw new Error(t("Démonstration introuvable ({0}).", reponse.status));
  const donnees = await reponse.json();
  const recueil = projetDepuisJSON(donnees);
  const projet = gastonSeul ? selectionnerGaston(recueil) : recueil;

  const elements = [...projet.characters, ...projet.environments, ...projet.scenes];
  await Promise.all(elements.map(async (element: typeof elements[number] & { fichierImage?: string }) => {
    const nom = element.fichierImage;
    if (!nom || !/^[a-f0-9]{20}\.(?:jpg|png|webp)$/.test(nom)) return;
    const image = await fetch(`${base}images-demonstration/${nom}`, { signal });
    if (!image.ok) throw new Error(t("Une illustration de démonstration est indisponible."));
    const blob = await image.blob();
    const mime = nom.endsWith('.jpg') ? 'image/jpeg' : nom.endsWith('.png') ? 'image/png' : 'image/webp';
    const fichier = new Blob([blob], { type: mime });
    element.imageUrl = await new Promise<string>((resolve, reject) => {
      const lecteur = new FileReader();
      lecteur.onerror = () => reject(lecteur.error);
      lecteur.onload = () => resolve(String(lecteur.result));
      lecteur.readAsDataURL(fichier);
    });
    delete element.fichierImage;
  }));
  signal?.throwIfAborted();
  return projet;
}

function selectionnerGaston(recueil: ProjetEnregistre): ProjetEnregistre {
  const scenes = recueil.scenes.slice(0, 7);
  const personnages = new Set(scenes.flatMap(scene => scene.charactersPresent));
  const decors = new Set(scenes.map(scene => scene.environmentId));
  return {
    ...recueil,
    titre: 'Gaston le Gibbon',
    fullText: scenes.map(scene => scene.originalTextExcerpt).join('\n\n'),
    characters: recueil.characters.filter(personnage => personnages.has(personnage.name)),
    environments: recueil.environments.filter(decor => decors.has(decor.id)),
    scenes,
  };
}
