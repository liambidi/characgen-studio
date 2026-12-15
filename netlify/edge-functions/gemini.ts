import type { Config, Context } from "@netlify/edge-functions";
import { GoogleGenAI, Type, type GenerateContentResponse } from "https://esm.sh/@google/genai@1.52.0";
// Meme magasin que la fonction d'arriere-plan, charge par URL comme le SDK
// Google : sous Deno, il n'y a pas de node_modules a interroger.
import { getStore } from "https://esm.sh/@netlify/blobs@11.1.13";
import {
  ErreurDeSaisie,
  LIMITES,
  MAGASIN_ANALYSES,
  PREFIXE_LIMITE_EDGE,
  REFERENCES_PERSONNAGE_GROUPE_MAX,
  REFERENCES_PERSONNAGE_MAX,
  anciensNomsDuCasting,
  construireSchemas,
  decouperImage,
  referencesScene,
  estModeleIntrouvable,
  imageValide,
  listeValide,
  lireJson,
  messageLisible,
  modelesGemini,
  textesDeLaSceneIllustree,
  texteValide,
} from "../shared/analyse.ts";
import { ErreurAccesGemini } from "../shared/acces-gemini.ts";
import { demandeOpenAI, empreinteAccesOpenAI, exigerAccesOpenAI } from "../shared/acces-openai.ts";
import { lireAccesGeminiAvecCompte } from "../shared/gemini-compte.ts";
import { genererTexteOpenAI, verifierModelesOpenAI } from "../shared/openai.ts";
import { empreinteImageGemini, exigerImagesGemini, type RoleImage } from "../shared/image-gemini.ts";

type Character = any;
type Environment = any;
type Scene = any;
type AnalysisResult = any;
type SceneAnalysisResult = any;
type GenConfig = any;

type Acces =
  | { ai: GoogleGenAI; modeGratuit: boolean; apiKey: string; compteId?: string }
  | { openai: { apiKey: string; compteId?: string } };
type TravailImage = { travailImage: string; travailImageOpenAI?: string };
type RequeteGeneration = { contents: any; config?: any };

// Les modeles, la traduction des erreurs, le decoupage du texte, les plafonds de
// saisie et la lecture des reponses vivent tous dans netlify/shared/analyse.ts,
// partages avec la fonction d'arriere-plan qui analyse les recits.
//
// Ils y ont ete deplaces le 2026-08-25 : ce fichier en gardait sa propre copie,
// et les deux avaient deja diverge. Le decoupage en paragraphes n'etait pas le
// meme des deux cotes, et le bug de troncature silencieuse devait donc etre
// corrige deux fois. Une seule definition rend cette classe de panne impossible.

/**
 * Lance une generation en essayant chaque modele du role jusqu'a ce que l'un
 * reponde. Seule une erreur "modele introuvable" declenche l'essai suivant :
 * un quota depasse ou un filtre de contenu doit remonter tel quel.
 */
async function genererAvecRepli(
  acces: Acces,
  role: "texteExpert" | "texteRapide",
  requete: RequeteGeneration,
): Promise<GenerateContentResponse | { text: string }> {
  if ("openai" in acces) {
    const { apiKey, compteId } = acces.openai;
    return genererTexteOpenAI(apiKey, requete, compteId, { rapide: true });
  }
  const { ai, modeGratuit } = acces;
  const modeles = modelesGemini(role, modeGratuit);
  let derniereErreur: any;

  for (const model of modeles) {
    try {
      return await ai.models.generateContent({ ...requete, model });
    } catch (e: any) {
      derniereErreur = e;
      if (!estModeleIntrouvable(e)) throw e;
      console.warn(`Modele ${model} indisponible, essai du suivant.`);
    }
  }
  throw new Error(
    `Aucun modele disponible pour cette tache. Modeles essayes : ${modeles.join(", ")}. ` +
      `Derniere reponse de Google : ${derniereErreur?.message || "inconnue"}`
  );
}

// ---------------------------------------------------------------------------
// Schemas de reponse
// ---------------------------------------------------------------------------

const { SCHEMA_PERSONNAGE, SCHEMA_ENVIRONNEMENT, SCHEMA_SCENE } = construireSchemas(Type);

// CE QUI N'EST PLUS ICI, ET POURQUOI
//
// Netlify coupe une Edge Function aux alentours de 35 secondes, sans lui laisser
// le temps de repondre : le navigateur recoit un 500 vide, impossible a
// expliquer a l'utilisateur. Toute tache qui lit le recit entier a donc migre
// vers netlify/functions/analyse-background.mts et ses 15 minutes :
// l'analyse a l'import le 2026-08-25 au matin, puis le decoupage en scenes, les
// trois recherches d'elements manquants et la relecture d'un personnage le meme
// jour. Elles enchainaient plusieurs appels au modele sur un budget unique, et
// le depassaient des que le recit etait un peu long.

// ---------------------------------------------------------------------------
// Generation d'images
// ---------------------------------------------------------------------------

const preparerImage = async (acces: Acces, role: RoleImage, libelle: string, requete: RequeteGeneration): Promise<TravailImage> => {
  const openai = "openai" in acces;
  if (!openai) exigerImagesGemini(acces.modeGratuit);
  const { apiKey, compteId } = openai ? acces.openai : acces;
  const travailImage = crypto.randomUUID();
  const magasin = getStore({ name: MAGASIN_ANALYSES, consistency: "strong" });
  const chemin = compteId ? `${compteId}/${travailImage}` : travailImage;
  const empreinte = await (openai ? empreinteAccesOpenAI : empreinteImageGemini)(travailImage, apiKey);
  await magasin.setJSON(chemin, {
    etat: "image-en-attente", demande: { ...requete, role, libelle }, maj: Date.now(),
    fournisseur: openai ? "openai" : "gemini", empreinte,
  }, { onlyIfNew: true });
  return openai ? { travailImage, travailImageOpenAI: travailImage } : { travailImage };
};

/**
 * Consignes communes a toutes les images du livre.
 *
 * Elles sont placees en TETE du prompt, et non en queue comme avant. Un modele
 * d'image pondere davantage le debut de la consigne : le style arrivait en
 * derniere ligne, apres l'action et les references, et derivait d'une image a
 * l'autre.
 */
const enTeteArtistique = (style: string): string =>
  `ART DIRECTION, identical for every image of this book, never drift from it:\n${style}\n`;

const CONSIGNE_STYLE = "Use the style reference only for drawing technique, textures, color treatment and rendering. Never copy its subjects, poses, composition, setting or text.";
const partieStyle = (url: unknown) => ({ inlineData: decouperImage(imageValide(url, 'La référence de style')) });

/** Ce qu'aucune image du livre ne doit etre, quelle que soit la scene. */
const INTERDITS_COMMUNS =
  `Output a single finished illustration. NO caption, NO watermark, NO panel border, ` +
  `NO collage, NO split screen, NO grid of thumbnails, NO character sheet layout, ` +
  `NO multiple views of the same moment.`;

/**
 * Le texte long d'une fiche, ou son resume s'il ne tient pas (variante B).
 *
 * Les fiches sont desormais exhaustives, sans limite de longueur, et portent
 * un resume court, `promptImage`. Le texte long part tel quel quand il tient
 * dans `max` : c'est lui qui a ete teste. Au dela, le resume prend le relais,
 * au lieu d'une coupure au caractere pres qui laissait une phrase en plan.
 * Sans resume (projet ancien, fiche ecrite a la main), on coupe comme avant.
 */
const texteOuResume = (long: unknown, resume: unknown, max: number = LIMITES.prompt): string => {
  const texte = String(long || "");
  if (texte.length <= max) return texte;
  const court = String(resume || "").trim();
  return court.length > 0 ? court.slice(0, max) : texte.slice(0, max);
};

/**
 * Ce que veut dire « non precise » dans une fiche.
 *
 * L'analyse ecrit « non precise » (avec accents) pour un trait que le recit ne
 * donne pas, au lieu de l'inventer : une invention de fiche finissait dessinee,
 * comme le phare raye de la demonstration. C'est l'image de reference qui fixe
 * ce trait, la meme pour toutes les scenes.
 */
const TRAITS_NON_PRECISES_REFERENCE =
  `Any trait written "non précisé" in the texts above is not given by the story: ` +
  `take it from the matching REFERENCE image, and never draw it differently from that reference.`;

const TRAITS_NON_PRECISES_CREATION =
  `Any trait written "non précisé" is not given by the story: choose one sober option that fits ` +
  `the art direction. This image becomes the reference for that trait in every scene.`;

const generateEnvironmentImage = async (acces: Acces, env: Environment, stylePrompt: string, config: GenConfig, styleImage?: string): Promise<TravailImage> => {
  if (!env || typeof env !== "object") throw new Error("Le decor transmis est invalide.");
  const style = texteValide(stylePrompt, "Le style artistique", LIMITES.prompt, false) || (styleImage ? "" : "Concept art realiste");

  let descriptionPart = texteOuResume(env.description, env.promptImage);
  if (env.customVisualPrompt && env.customVisualPrompt.trim().length > 0) {
    descriptionPart = `CUSTOM USER INSTRUCTION (PRIORITY):\n${env.customVisualPrompt.slice(0, LIMITES.prompt)}\n\n(Context: ${descriptionPart})`;
  }

  const fullPrompt = `
    ${enTeteArtistique(style)}
    ${styleImage ? CONSIGNE_STYLE : ''}
    ENVIRONMENT DESIGN for: "${env.name}".
    VISUAL DESCRIPTION: ${descriptionPart}
    MOOD/ATMOSPHERE: ${env.mood}
    TYPE: ${env.type}
    Quality: High detailed, cinematic, production background art.
    NO CHARACTERS. JUST THE SCENERY.
    ${TRAITS_NON_PRECISES_CREATION}
    ${INTERDITS_COMMUNS} NO text.
  `;

  // Le decor suit le cadrage demande, sans exception. Cette ligne remplacait
  // silencieusement un cadrage carre par du 16:9, et retombait sur 4:3 des que
  // rien n'etait transmis. Comme le format n'etait choisi que deux ecrans plus
  // loin, ce repli etait le cas courant : tous les decors sortaient en 4:3,
  // quel que soit le format du livre choisi ensuite.
  const aspectRatio = config?.aspectRatio || "4:3";

  return preparerImage(acces, "image", "Décor", {
    contents: { parts: [...(styleImage ? [partieStyle(styleImage)] : []), { text: fullPrompt }] },
    config: { imageConfig: { imageSize: config?.resolution || "1K", aspectRatio } },
  });

};

const generateCharacterImage = async (
  acces: Acces,
  character: Character,
  stylePrompt: string,
  config: GenConfig = { resolution: "1K", aspectRatio: "1:1" },
  styleImage?: string,
): Promise<TravailImage> => {
  if (!character || typeof character !== "object") throw new Error("Le personnage transmis est invalide.");
  const style = texteValide(stylePrompt, "Le style artistique", LIMITES.prompt, false) || (styleImage ? "" : "Concept art realiste");

  let descriptionPart = texteOuResume(character.physicalDescription, character.promptImage);
  if (character.customVisualPrompt && character.customVisualPrompt.trim().length > 0) {
    descriptionPart = `CUSTOM USER VISUAL INSTRUCTION (PRIORITY OVERRIDE):\n${character.customVisualPrompt.slice(0, LIMITES.prompt)}\n\n(Base physical description for context if needed: ${descriptionPart})`;
  }

  // La planche est explicitement decrite comme UNE personne vue trois fois.
  // C'est la meme formulation que celle envoyee aux scenes : le modele doit
  // comprendre des deux cotes qu'il n'y a qu'un individu sur cette image.
  const fullPrompt = `
    ${enTeteArtistique(style)}
    ${styleImage ? CONSIGNE_STYLE : ''}
    CHARACTER MODEL SHEET for ONE single person named "${character.name}".
    Draw THE SAME PERSON three times, side by side on one wide horizontal image:
    1. Front view, neutral standing. 2. Side profile view. 3. Action pose reflecting personality.
    These are three views of ONE individual, not three different characters.
    PHYSICAL APPEARANCE & CLOTHING, strictly identical in the three views: ${descriptionPart}
    PERSONALITY VIBE: ${character.personality}
    BACKGROUND: plain white (#FFFFFF), no scenery, no props beyond what the person wears or holds.
    LAYOUT: the three figures aligned horizontally, full body, evenly spaced, none cropped.
    ${TRAITS_NON_PRECISES_CREATION}
    Output only the image, no text labels, no name plate, no annotation.
  `;

  return preparerImage(acces, "image", "Personnage", {
    contents: { parts: [...(styleImage ? [partieStyle(styleImage)] : []), { text: fullPrompt }] },
    // Une planche a trois figures cote a cote a besoin de largeur. Elle etait
    // demandee en 1:1 alors que le prompt reclamait un format large, et les
    // trois vues se marchaient dessus.
    config: { imageConfig: { imageSize: config?.resolution || "1K", aspectRatio: config?.aspectRatio || "3:2" } },
  });

};

const generateSceneImage = async (
  acces: Acces,
  scene: Scene,
  stylePrompt: string,
  allCharacters: Character[],
  allEnvironments: Environment[],
  config: GenConfig = { resolution: "1K", aspectRatio: "16:9" },
  styleImage?: string,
): Promise<TravailImage> => {
  if (!scene || typeof scene !== "object") throw new Error("La scene transmise est invalide.");
  if (scene.descriptionProvisoire === true || scene.reperageIncertain === true || scene.extraitEnAttente === true) {
    throw new ErreurDeSaisie("Relisez le script de cette scène avant de lancer son illustration.");
  }
  if (Array.isArray(scene.sourcesVisuelles) &&
      ![scene.description, scene.environmentDetail, scene.customVisualPrompt].some((texte) => typeof texte === "string" && texte.trim())) {
    throw new Error("Complétez la description visuelle de la scène dans le script avant de l’illustrer.");
  }
  const style = texteValide(stylePrompt, "Le style artistique", LIMITES.prompt, false) || (styleImage ? "" : "Concept art realiste");
  const personnages = Array.isArray(allCharacters) ? allCharacters : [];
  const decors = Array.isArray(allEnvironments) ? allEnvironments : [];

  const parts: any[] = [];
  const consignesReferences: string[] = [];
  let refIndex = 1;

  // --- Le casting ---------------------------------------------------------
  //
  // Les noms viennent du modele : rien ne garantit que ce sont tous des chaines.
  // Un `null` dans la liste faisait echouer toute la generation de la scene sur
  // un "Cannot read properties of null", que l'utilisateur voyait en erreur
  // technique incomprehensible sur sa vignette.
  const safeCharsPresent: string[] = Array.isArray(scene.charactersPresent)
    ? scene.charactersPresent.filter((n: unknown): n is string => typeof n === "string" && n.trim().length > 0)
    : [];

  const casting = personnages.filter((c) => typeof c?.name === "string" && c.name.trim());
  const { presents, images: individuelles, nomsDuPlan } = referencesScene(
    safeCharsPresent, casting, Array.isArray(scene.referencesPrioritaires) ? scene.referencesPrioritaires : []);
  const groupe = scene.referenceGroupe;
  const idsGroupe: unknown[] = Array.isArray(groupe?.ids) ? groupe.ids : [];
  const membresGroupe = idsGroupe.map((id) => presents.find(c => typeof id === "string" && c.id === id));
  if (groupe && (idsGroupe.length < 2 || idsGroupe.length > REFERENCES_PERSONNAGE_GROUPE_MAX ||
      new Set(idsGroupe).size !== idsGroupe.length || membresGroupe.some(c => !c))) {
    throw new ErreurDeSaisie("Les références de groupe ne correspondent pas au casting de la scène.");
  }
  const references = groupe
    ? individuelles.filter(c => !idsGroupe.includes(c.id)).slice(0, REFERENCES_PERSONNAGE_MAX - 1)
    : individuelles;
  const decrits = presents.filter((c) => !references.includes(c) && !membresGroupe.includes(c));

  references.forEach((char) => {
    parts.push({ inlineData: decouperImage(char.imageUrl) });
    // LA phrase qui manquait. La planche montre trois fois la meme personne, et
    // le prompt ne le disait nulle part : le modele recopiait donc parfois deux
    // de ces vues dans la scene, et le personnage se retrouvait dedouble.
    const identite = char.referenceVueUnique === true
      ? `REFERENCE #${refIndex} is a single IDENTIFICATION PORTRAIT of ${char.name}. `
      : `REFERENCE #${refIndex} is the CHARACTER MODEL SHEET of ${char.name}. ` +
        `It shows THE SAME SINGLE PERSON drawn three times (front, profile, action) for identification only. ` +
        `${char.name} is ONE person, not three. `;
    consignesReferences.push(
      identite +
        `Take from it the face, the hair and the clothing identity. ` +
        `Do NOT reproduce its poses, its white background, its layout, or its number of figures.`
    );
    refIndex++;
  });

  if (groupe) {
    parts.push({ inlineData: decouperImage(imageValide(groupe.imageUrl, "La planche de références du groupe")) });
    const noms = membresGroupe.map((c, i) => `tile ${i + 1} = ${c.name}`).join("; ");
    const colonnes = Math.min(3, membresGroupe.length);
    consignesReferences.push(
      `REFERENCE #${refIndex} is an identity reference board with ${colonnes} columns, read left to right then top to bottom. ` +
      `${noms}. Each tile belongs to exactly one character, even if the tile contains several views of that person. ` +
      "Keep the face, hair and individual clothing in that character’s tile. Never copy the grid, spacing, poses or background into the final scene."
    );
    refIndex++;
  }

  // Une liaison impose le lieu, sur son image quand elle existe et sur sa
  // fiche écrite sinon. Cela vaut aussi pour les anciennes scènes enregistrées.
  const decor = scene.environmentId ? decors.find((e) => e?.id === scene.environmentId) : undefined;
  if (scene.environmentId && !decor) {
    throw new Error("Le décor lié est introuvable. Choisissez un décor ou passez la scène en lieu libre.");
  }
  if (decor?.imageUrl) {
    parts.push({ inlineData: decouperImage(decor.imageUrl) });
    consignesReferences.push(
      `REFERENCE #${refIndex} is the LOCKED SET of "${decor.name}". ` +
      `Preserve the exact architecture, spatial layout, palette and materials of this place. ` +
      `Use a camera angle and staging that suit the SCENE ACTION.`
    );
    refIndex++;
  }
  if (styleImage) parts.push(partieStyle(styleImage));

  const lieu = decor?.name || scene.location;
  const decorEnMots = [
    lieu ? `Place: ${lieu}.` : "",
    decor && !decor.imageUrl ? texteOuResume(decor.description, decor.promptImage) : "",
  ].filter(Boolean).join(" ").slice(0, LIMITES.prompt);
  const planIllustre = textesDeLaSceneIllustree(scene);
  const action = texteValide(planIllustre.action, "L’action à illustrer", LIMITES.texte, false);
  const detailsLocaux = texteValide(planIllustre.decor, "Les détails du lieu à illustrer", LIMITES.texte, false);

  const regleCasting =
    nomsDuPlan.length > 0
      ? `CASTING RULE, non negotiable: this shot contains exactly ${nomsDuPlan.length} listed ` +
        `character${nomsDuPlan.length > 1 ? "s" : ""}: ${nomsDuPlan.join(", ")}. ` +
        `Each of them appears EXACTLY ONCE. No duplicate of the same person, no twin, no mirrored copy. ` +
        `Use the cast to resolve pronouns. Other figures appear only if the SCENE ACTION explicitly shows them.`
      : `CASTING RULE: no listed character in this shot. Only show figures explicitly present in the SCENE ACTION.`;
  const nomsDansLeRecit = presents.flatMap(perso => {
    const noms = anciensNomsDuCasting(perso.anciensNoms);
    return noms.length ? [`${JSON.stringify(perso.name)} is also called ${noms.map(nom => JSON.stringify(nom)).join(", ")} in the story. These names refer to the same person.`] : [];
  }).join("\n");

  const descriptionsEcrites =
    decrits.length > 0
      ? `NO REFERENCE IMAGE for the following characters, follow these written descriptions strictly:\n` +
        decrits
          .map((c) => `- ${c.name}: ${texteOuResume(c.physicalDescription, c.promptImage, 600)}`)
          .join("\n")
      : "";

  // --- La consigne de l'utilisateur ---------------------------------------
  //
  // Elle etait un REMPLACEMENT du prompt entier : ecrire trois mots dans ce
  // champ effacait la hierarchie de priorite, la regle de casting et les
  // consignes de référence. Elle peut préciser l'action ou le cadrage.
  const consigneUtilisateur = String(scene.customVisualPrompt || "").trim().slice(0, LIMITES.prompt);
  const moment = texteValide(scene.momentIllustration, "Le moment à illustrer", 600, false);

  const priorites = [
    decor ? "1. LOCKED SET below. Keep the same place and its permanent features." : "",
    "2. CASTING RULE and character references. Keep the cast and their identities.",
    consigneUtilisateur ? "3. USER INSTRUCTION. Follow it within the setting and casting constraints." : "",
    "4. SCENE ACTION and local details. Use the stated visual facts to stage the scene and frame the shot. Respect any explicit, temporary change of clothing, accessories or visible condition stated for a named character.",
  ].filter(Boolean);

  const textPrompt = `
${enTeteArtistique(style)}
ROLE: director of photography and cinematic concept artist.

PRIORITY ORDER, highest first:
${priorites.join("\n")}

SINGLE EXPOSURE: one camera, one place, one instant. Depict only the selected moment.
${moment ? `ILLUSTRATED MOMENT (source quotation, not text to print): ${JSON.stringify(moment)}`
    : "Select one concrete instant in SCENE ACTION that fits the setting and casting."}
Use the rest of the action only for details visible at this instant. Never combine successive actions,
separate settings, present action and a memory, or before-and-after views in one illustration.
When the selected moment is a memory or a story within dialogue, set the whole illustration at the moment being recalled.
Draw each named character once. Treat mirrors, shadows and background shapes as part of the one shot.
${consigneUtilisateur ? `\nUSER INSTRUCTION: ${consigneUtilisateur}\n` : ""}
SCENE ACTION: ${JSON.stringify(action)}
${decorEnMots ? `\n${decor ? "LOCKED SET" : "SETTING"}: ${decorEnMots}` : ""}
${detailsLocaux ? `\nLOCAL SCENE DETAILS: ${detailsLocaux}` : ""}

${regleCasting}
${nomsDansLeRecit}
Use references for each character's identity and lasting features. Apply explicit changes stated in SCENE ACTION to that character only when visible at the selected instant. Preserve the concrete details given for the illustrated moment, including details supplied through dialogue. Observe who or what each detail describes and when it applies. Treat a memory, plan or hypothetical event as such and keep it distinct from the present action.
${descriptionsEcrites}
${consignesReferences.length > 0 ? `\nREFERENCE IMAGES PROVIDED:\n${consignesReferences.join("\n")}\n${TRAITS_NON_PRECISES_REFERENCE}` : ""}
${styleImage ? `REFERENCE #${refIndex} is the STYLE REFERENCE. ${CONSIGNE_STYLE}` : ''}

${INTERDITS_COMMUNS}
No overlaid text or speech balloons. Visible inscriptions specified in the scene may appear.
  `;

  parts.push({ text: textPrompt });

  return preparerImage(acces, "image", "Scène", {
    contents: { parts },
    config: { imageConfig: { imageSize: config?.resolution || "1K", aspectRatio: config?.aspectRatio || "16:9" } },
  });

};

const editGeneratedImage = async (acces: Acces, base64Image: string, prompt: string, referenceImage?: string, config?: GenConfig): Promise<TravailImage> => {
  const image = imageValide(base64Image, "L'image a modifier");
  const consigne = texteValide(prompt, "La consigne de retouche", LIMITES.prompt);
  const reference = imageValide(referenceImage, "L'image de reference", false);

  const parts: any[] = [{ inlineData: decouperImage(image) }];
  let fullPrompt = consigne;

  if (reference) {
    parts.push({ inlineData: decouperImage(reference) });
    fullPrompt += "\n\n(Use the second image provided as a STYLE/VISUAL REFERENCE for this edit).";
  }
  parts.push({ text: fullPrompt });

  return preparerImage(acces, "imageEdition", "Retouche", {
    contents: { parts },
    ...(config && { config: { imageConfig: { imageSize: config.resolution, aspectRatio: config.aspectRatio } } }),
  });
};

// ---------------------------------------------------------------------------
// Fiches creees ou completees par l'IA
// ---------------------------------------------------------------------------

const createCharacterFromPrompt = async (acces: Acces, userPrompt: string): Promise<Omit<Character, "id" | "status" | "imageUrl">> => {
  const consigne = texteValide(userPrompt, "La description du personnage", LIMITES.prompt);
  const response = await genererAvecRepli(acces, "texteRapide", {
    contents: `Genere un profil de personnage JSON pour : "${consigne}". Invente les details manquants de facon coherente. La description physique doit etre tres precise et exploitable par un illustrateur.`,
    config: { maxOutputTokens: 2048, responseMimeType: "application/json", responseSchema: SCHEMA_PERSONNAGE },
  });
  return lireJson(response.text || "", "Creation du personnage");
};

const createSceneFromPrompt = async (
  acces: Acces,
  userPrompt: string,
  availableCharacters: string[]
): Promise<Omit<Scene, "id" | "status" | "imageUrl">> => {
  const consigne = texteValide(userPrompt, "La description de la scene", LIMITES.prompt);
  const persos = listeValide(availableCharacters, "La liste des personnages");
  const response = await genererAvecRepli(acces, "texteRapide", {
    contents: `Genere une scene JSON pour : "${consigne}". Personnages disponibles : ${persos.join(", ") || "aucun"}. N'utilise dans charactersPresent que des noms de cette liste.`,
    config: { maxOutputTokens: 2048, responseMimeType: "application/json", responseSchema: SCHEMA_SCENE },
  });
  return lireJson(response.text || "", "Creation de la scene");
};

const createEnvironmentFromPrompt = async (
  acces: Acces,
  userPrompt: string
): Promise<Omit<Environment, "id" | "status" | "imageUrl">> => {
  const consigne = texteValide(userPrompt, "La description du lieu", LIMITES.prompt);
  const response = await genererAvecRepli(acces, "texteRapide", {
    contents: `Genere un profil de lieu/decor JSON pour : "${consigne}". Invente les details visuels de facon coherente.`,
    config: { maxOutputTokens: 2048, responseMimeType: "application/json", responseSchema: SCHEMA_ENVIRONNEMENT },
  });
  return lireJson(response.text || "", "Creation du decor");
};

// ---------------------------------------------------------------------------
// Assistant de discussion
// Il recoit desormais l'etat du projet : sans cela, il ne savait pas qui etait
// "Paul" quand on lui posait une question sur un personnage.
// ---------------------------------------------------------------------------

const sendChatMessage = async (acces: Acces, history: any[], message: string, image?: string, projet?: any, langue?: unknown): Promise<string> => {
  const texte = texteValide(message, "Le message", LIMITES.prompt, false);
  const img = imageValide(image, "L'image jointe", false);
  if (!texte && !img) throw new Error("Le message est vide.");

  const historique = Array.isArray(history) ? history.slice(-LIMITES.messages) : [];

  const anglais = langue === "en";
  let contexte =
    "Tu es l'assistant creatif de CharacGen Studio, un outil qui transforme un recit en livre illustre. " +
    (anglais ? "Tu reponds en anglais, de facon concise et concrete. " : "Tu reponds en francais, de facon concise et concrete. ") +
    "Tu aides a affiner les descriptions de personnages, " +
    "de decors et de scenes pour obtenir de meilleures images.";

  if (projet && typeof projet === "object") {
    const persos = Array.isArray(projet.personnages) ? projet.personnages.slice(0, 40) : [];
    const decors = Array.isArray(projet.decors) ? projet.decors.slice(0, 40) : [];
    const scenes = Array.isArray(projet.scenes) ? projet.scenes.slice(0, 40) : [];

    contexte += "\n\nETAT ACTUEL DU PROJET DE L'UTILISATEUR :";
    if (projet.etape) contexte += `\nEtape en cours : ${String(projet.etape).slice(0, 80)}`;
    if (projet.style) contexte += `\nStyle artistique retenu : ${String(projet.style).slice(0, 500)}`;
    if (persos.length) {
      contexte += `\n\nPERSONNAGES (${persos.length}) :\n`;
      contexte += persos
        .map((c: any) => `- ${c.name} (${c.role || "role non defini"}) : ${String(c.physicalDescription || "").slice(0, 300)}`)
        .join("\n");
    }
    if (decors.length) {
      contexte += `\n\nDECORS (${decors.length}) :\n`;
      contexte += decors.map((e: any) => `- ${e.name} (${e.type}) : ${String(e.description || "").slice(0, 200)}`).join("\n");
    }
    if (scenes.length) {
      contexte += `\n\nSCENES (${scenes.length}) :\n`;
      contexte += scenes.map((s: any, i: number) => `${i + 1}. ${s.title} - ${String(s.description || "").slice(0, 160)}`).join("\n");
    }
    if (projet.extraitTexte) {
      contexte += `\n\nDEBUT DU RECIT IMPORTE :\n"${String(projet.extraitTexte).slice(0, 4000)}"`;
    }
    contexte += "\n\nAppuie-toi sur ces elements pour repondre. Si l'utilisateur parle d'un personnage, c'est l'un de ceux ci-dessus.";
  } else {
    contexte += "\n\nL'utilisateur n'a pas encore importe de recit.";
  }

  const parts: any[] = [{ text: texte || (anglais ? "Analyze this image." : "Analyse cette image.") }];
  if (img) parts.push({ inlineData: decouperImage(img) });

  if ("openai" in acces) {
    const resultat = await genererTexteOpenAI(acces.openai.apiKey, { contents: { parts } }, acces.openai.compteId, {
      instructions: contexte, historique, rapide: true,
    });
    return resultat.text;
  }
  const { ai, modeGratuit } = acces;
  for (const modele of modelesGemini("texteExpert", modeGratuit)) {
    try {
      const chat = ai.chats.create({
        model: modele,
        history: historique,
        config: { systemInstruction: contexte },
      });
      const res = await chat.sendMessage({ message: parts });
      return res.text || "";
    } catch (e: any) {
      if (!estModeleIntrouvable(e)) throw e;
    }
  }
  throw new Error("Aucun modele de discussion n'est disponible actuellement.");
};

// ---------------------------------------------------------------------------
// Routage
// ---------------------------------------------------------------------------

// Les appels longs tournent dans les fonctions d’arrière-plan.
const handlers: Record<string, (acces: Acces, ...args: any[]) => Promise<any>> = {
  generateEnvironmentImage,
  generateCharacterImage,
  generateSceneImage,
  editGeneratedImage,
  createCharacterFromPrompt,
  createSceneFromPrompt,
  createEnvironmentFromPrompt,
  sendChatMessage,
  async verifierAcces(acces) {
    if ("openai" in acces) return verifierModelesOpenAI(acces.openai.apiKey);
    const [model] = modelesGemini("texteRapide", true);
    await acces.ai.models.get({ model });
    return true;
  },
};

// ---------------------------------------------------------------------------
// Limitation du nombre de requetes
//
// CE QUE CE COMPTEUR FAIT VRAIMENT
//
// Le commentaire qui figurait ici annoncait "un stockage partage entre toutes
// les instances de la fonction". C'etait faux : le code n'appelait que la table
// en memoire ci-dessous, locale au processus. Netlify fait tourner une Edge
// Function dans plusieurs regions et plusieurs instances, le plafond reel
// n'etait donc pas trente requetes par minute, mais trente par minute et par
// instance vivante. Un commentaire qui decrit une protection inexistante est
// pire que pas de commentaire du tout : il empeche de voir le trou.
//
// Le compteur passe maintenant par Netlify Blobs, comme celui de la fonction
// d'arriere-plan, avec la table en memoire conservee en premiere barriere. Si
// le stockage est indisponible, on laisse passer plutot que de bloquer quelqu'un
// de legitime : le plafond de depense fixe sur la console Google reste la seule
// protection qu'aucun contournement ne peut faire sauter.
// ---------------------------------------------------------------------------

const RATE_LIMIT = 30; // requetes
const RATE_WINDOW_MS = 60_000; // par minute

const compteurLocal = new Map<string, number[]>();

const compterEnMemoire = (ip: string): boolean => {
  const now = Date.now();
  const marques = (compteurLocal.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
  marques.push(now);
  compteurLocal.set(ip, marques);

  // Purge des adresses inactives, sinon la table grossit indefiniment.
  if (compteurLocal.size > 500) {
    for (const [cle, valeurs] of compteurLocal) {
      if (valeurs.every((t) => now - t >= RATE_WINDOW_MS)) compteurLocal.delete(cle);
    }
  }
  return marques.length > RATE_LIMIT;
};

/**
 * Le magasin partage, obtenu une seule fois.
 *
 * `undefined` signifie "pas encore essaye", `null` "essaye, indisponible". Sans
 * cette distinction, une premiere tentative ratee serait rejouee a chaque
 * requete, sur une fonction appelee des centaines de fois par generation.
 */
let magasinPartage: ReturnType<typeof getStore> | null | undefined;

const obtenirMagasin = (): ReturnType<typeof getStore> | null => {
  if (magasinPartage !== undefined) return magasinPartage;
  try {
    magasinPartage = getStore(MAGASIN_ANALYSES);
  } catch (e) {
    console.error("Netlify Blobs indisponible, le compteur de débit reste local.");
    magasinPartage = null;
  }
  return magasinPartage;
};

const estLimite = async (ip: string): Promise<boolean> => {
  // Premiere barriere, instantanee : elle suffit a arreter une rafale venant
  // d'une meme instance, sans le moindre aller-retour reseau.
  if (compterEnMemoire(ip)) return true;

  const magasin = obtenirMagasin();
  if (!magasin) return false;

  try {
    const cle = `${PREFIXE_LIMITE_EDGE}${ip}`;
    const maintenant = Date.now();
    const anciennes: number[] = (await magasin.get(cle, { type: "json" })) || [];
    const recentes = anciennes.filter((t: number) => maintenant - t < RATE_WINDOW_MS);
    recentes.push(maintenant);
    await magasin.setJSON(cle, recentes);
    return recentes.length > RATE_LIMIT;
  } catch (e) {
    // Bloquer un utilisateur legitime serait pire que de rater un frein.
    console.error("Compteur de débit partagé indisponible.");
    return false;
  }
};

const json = (contenu: unknown, status = 200) =>
  new Response(JSON.stringify(contenu), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

export default async (req: Request, context: Context) => {
  if (req.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);
  const ip = context.ip || "unknown";
  if (await estLimite(ip)) {
    return json({ error: "Trop de requêtes, réessayez dans une minute." }, 429);
  }

  let apiKey = "";
  try {
    const lireVariable = (nom: string) => Netlify.env.get(nom);
    let acces: Acces;
    if (demandeOpenAI(req)) {
      const openai = await exigerAccesOpenAI(req, lireVariable, getStore);
      apiKey = openai.apiKey;
      acces = { openai };
    } else {
      const gemini = await lireAccesGeminiAvecCompte(req, lireVariable, getStore);
      apiKey = gemini.apiKey;
      acces = { ...gemini, ai: new GoogleGenAI({ apiKey }) };
    }
    const corps = await req.json().catch(() => null);
    if (!corps || typeof corps !== "object") {
      return json({ error: "Requête illisible." }, 400);
    }

    const { fn, args } = corps as { fn: string; args: unknown[] };

    if (typeof fn !== "string" || !Object.prototype.hasOwnProperty.call(handlers, fn)) {
      return json({ error: "Fonction inconnue." }, 400);
    }
    if (args !== undefined && !Array.isArray(args)) {
      return json({ error: "Arguments invalides." }, 400);
    }

    const result = await handlers[fn](acces, ...(args || []));
    return json({ result });
  } catch (e) {
    const { message, status, code } = e instanceof ErreurAccesGemini ? e : messageLisible(e, apiKey);
    return json({ error: message, code }, status);
  }
};

export const config: Config = {
  path: "/api/gemini",
};
