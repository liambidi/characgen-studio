import { AppStep, type Character, type Environment, type Scene } from "../types";
import { projetDepuisJSON } from "./dataService";
import type { ProjetEnregistre } from "./dataService";
import { t } from './langue.ts';

/**
 * La démonstration : CharacGen se pilote lui-même sur un récit déjà analysé.
 *
 * POURQUOI ELLE EXISTE
 * --------------------
 * Un visiteur qui arrive sur CharacGen doit importer un manuscrit et attendre
 * plusieurs minutes avant de voir la moindre image. Il repart donc avant d'avoir
 * compris à quoi sert l'outil. La démonstration lui montre le résultat en une
 * quinzaine de secondes, sans rien importer.
 *
 * POURQUOI ELLE REJOUE AU LIEU D'AFFICHER LE RÉSULTAT
 * ---------------------------------------------------
 * Poser le livre fini d'un seul coup aurait été plus simple, et aurait raté le
 * sujet : ce que fait CharacGen n'est pas d'afficher un livre, c'est de le
 * fabriquer à partir d'un texte. Le chemin est le produit. On rejoue donc les
 * étapes, dans le vrai ordre, sur les vrais écrans.
 *
 * POURQUOI AUCUN APPEL AU MODÈLE
 * ------------------------------
 * Tout est déjà calculé dans `public/demonstration.json`. Une démonstration qui
 * générerait pour de bon consommerait le quota Gemini commun à chaque visiteur,
 * mettrait plusieurs minutes, et tomberait en panne le jour où le quota est
 * épuisé, c'est à dire le jour où quelqu'un regarde. Elle ne dépense rien et ne
 * peut pas échouer.
 */

/** Le récit et ses illustrations sont téléchargés à la demande. */
const ADRESSE_DEMONSTRATION = "demonstration.json";

export interface PiloteDemonstration {
  setTitre: (v: string) => void;
  setFullText: (v: string) => void;
  setCharacters: (v: Character[]) => void;
  setEnvironments: (v: Environment[]) => void;
  setScenes: (v: Scene[]) => void;
  setStylePrompt: (v: string) => void;
  setStep: (v: AppStep) => void;
  setProgression: (v: string) => void;
}

/** Interruption demandée par le visiteur, ou démontage de l'écran. */
export class DemonstrationInterrompue extends Error {
  constructor() {
    super(t("Démonstration interrompue."));
    this.name = "DemonstrationInterrompue";
  }
}

export const chargerDemonstration = async (signal?: AbortSignal): Promise<ProjetEnregistre> => {
  // `import.meta.env.BASE_URL` et non une adresse absolue : la copie servie par
  // le portfolio vit sous un sous-chemin, et `/demonstration.json` y viserait la
  // racine du portfolio, pas celle de CharacGen.
  const base = import.meta.env.BASE_URL;
  const reponse = await fetch(`${base}${ADRESSE_DEMONSTRATION}`, { signal });
  if (!reponse.ok) throw new Error(t("Démonstration introuvable ({0}).", reponse.status));
  const donnees = await reponse.json();
  const projet = projetDepuisJSON(donnees);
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
  return projet;
};

/** Attente interruptible. Un `setTimeout` nu continuerait après l'arrêt. */
const patienter = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new DemonstrationInterrompue());
    const minuterie = setTimeout(() => {
      signal.removeEventListener("abort", arreter);
      resolve();
    }, ms);
    function arreter() {
      clearTimeout(minuterie);
      reject(new DemonstrationInterrompue());
    }
    signal.addEventListener("abort", arreter, { once: true });
  });

/**
 * Rythme, en millisecondes.
 *
 * Les valeurs ne sont pas décoratives : elles décident si le visiteur lit ou
 * subit. Trop court, les fiches défilent sans qu'on ait le temps d'en voir une ;
 * trop long, il part avant le livre. Le total vise une quinzaine de secondes,
 * durée au bout de laquelle une démonstration non demandée devient une attente.
 */
const RYTHME = {
  ouverture: 500,
  tranche: 480,
  bascule: 800,
  personnage: 340,
  decor: 300,
  scene: 330,
  respiration: 900,
};

/** Nombre de tranches annoncées pendant la lecture, comme le fait le vrai
 *  serveur d'analyse sur un texte de cette longueur. */
const TRANCHES = 4;

/**
 * Déroule la démonstration sur les écrans réels.
 *
 * Les éléments arrivent un par un en `generating` puis passent `completed` :
 * c'est exactement le cycle que les écrans savent déjà afficher, avec leur
 * squelette d'attente et leur apparition. Rien n'est simulé côté vue, on ne fait
 * que rejouer les états par lesquels un vrai projet passe.
 */
export const deroulerDemonstration = async (
  projet: ProjetEnregistre,
  pilote: PiloteDemonstration,
  signal: AbortSignal,
): Promise<void> => {
  const enAttente = <T extends { status: string }>(x: T): T => ({ ...x, status: "pending", imageUrl: undefined } as T);

  // 1. Le récit est posé, comme s'il venait d'être importé.
  pilote.setTitre(projet.titre);
  pilote.setFullText(projet.fullText);
  pilote.setStylePrompt(projet.stylePrompt);
  pilote.setCharacters([]);
  pilote.setEnvironments([]);
  pilote.setScenes([]);
  pilote.setStep(AppStep.UPLOAD);
  await patienter(RYTHME.ouverture, signal);

  // 2. Lecture du récit, avec l'avancement par tranches du vrai serveur.
  pilote.setStep(AppStep.ANALYZING);
  for (let tranche = 1; tranche <= TRANCHES; tranche += 1) {
    pilote.setProgression(t("Lecture du récit : {0} tranche{1} sur {2}", tranche, tranche > 1 ? "s" : "", TRANCHES));
    await patienter(RYTHME.tranche, signal);
  }
  pilote.setProgression(t("Personnages et décors identifiés"));
  await patienter(RYTHME.bascule, signal);
  pilote.setProgression("");

  // 3. Les personnages apparaissent un par un, puis s'illustrent.
  const personnages = projet.characters.map(enAttente);
  pilote.setCharacters(personnages);
  pilote.setStep(AppStep.REVIEW_CHARS);
  await patienter(RYTHME.bascule, signal);

  for (let i = 0; i < projet.characters.length; i += 1) {
    personnages[i] = { ...personnages[i], status: "generating" };
    pilote.setCharacters([...personnages]);
    await patienter(RYTHME.personnage, signal);
    personnages[i] = projet.characters[i];
    pilote.setCharacters([...personnages]);
  }

  // 4. Les décors, même cycle.
  const decors = projet.environments.map(enAttente);
  pilote.setEnvironments(decors);
  pilote.setStep(AppStep.REVIEW_ENVIRONMENTS);
  await patienter(RYTHME.bascule, signal);

  for (let i = 0; i < projet.environments.length; i += 1) {
    decors[i] = { ...decors[i], status: "generating" };
    pilote.setEnvironments([...decors]);
    await patienter(RYTHME.decor, signal);
    decors[i] = projet.environments[i];
    pilote.setEnvironments([...decors]);
  }

  // 5. La bible graphique est complète : c'est le moment que l'application
  //    appelle le hub, et c'est là qu'on voit personnages et décors ensemble.
  pilote.setStep(AppStep.GENERATION_HUB);
  await patienter(RYTHME.respiration, signal);

  // 6. Découpage en scènes.
  pilote.setStep(AppStep.EXTRACTING_SCENES);
  await patienter(RYTHME.respiration, signal);

  const scenes = projet.scenes.map(enAttente);
  pilote.setScenes(scenes);
  pilote.setStep(AppStep.SCENE_REVIEW);
  await patienter(RYTHME.bascule, signal);

  // 7. Illustration des scènes.
  pilote.setStep(AppStep.GENERATING_SCENES);
  for (let i = 0; i < projet.scenes.length; i += 1) {
    scenes[i] = { ...scenes[i], status: "generating" };
    pilote.setScenes([...scenes]);
    await patienter(RYTHME.scene, signal);
    scenes[i] = projet.scenes[i];
    pilote.setScenes([...scenes]);
  }

  pilote.setStep(AppStep.SCENE_GALLERY);
  await patienter(RYTHME.respiration, signal);

  // 8. Le livre, qui est la raison d'être de tout ce qui précède.
  pilote.setStep(AppStep.FINAL_BOOK);
};

/**
 * Pose le projet fini sans le rejouer, pour le visiteur qui passe la
 * démonstration. Il atterrit sur le livre, pas sur un écran vide.
 */
export const acheverDemonstration = (projet: ProjetEnregistre, pilote: PiloteDemonstration): void => {
  pilote.setProgression("");
  pilote.setTitre(projet.titre);
  pilote.setFullText(projet.fullText);
  pilote.setStylePrompt(projet.stylePrompt);
  pilote.setCharacters(projet.characters);
  pilote.setEnvironments(projet.environments);
  pilote.setScenes(projet.scenes);
  pilote.setStep(AppStep.FINAL_BOOK);
};
