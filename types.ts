import type { CitationVisuelle, DescriptionDuMoment } from './netlify/shared/analyse';

/**
 * Poids d'un personnage ou d'un décor dans le récit.
 *
 * POURQUOI CE CHAMP EXISTE
 *
 * Les consignes envoyées au modèle demandaient « TOUS les personnages
 * importants » et « les décors récurrents ». Ces deux adjectifs lui confiaient
 * le tri, et un modèle qui trie sur un roman entier écarte beaucoup. On lui
 * demande maintenant l'inventaire complet, et c'est l'interface qui filtre :
 * le tri revient à celui qui connaît le récit.
 */
export type Importance = 'principal' | 'secondaire' | 'figurant';

export const LIBELLE_IMPORTANCE: Record<Importance, string> = {
  principal: 'Principal',
  secondaire: 'Secondaire',
  figurant: 'Figurant',
};

export interface Character {
  inclureIllustration?: boolean;
  id: string;
  name: string;
  anciensNoms?: string[];
  role: string;
  /** Absent des projets enregistrés avant le 2026-08-26, d'où l'optionnel. */
  importance?: Importance;
  shortDescription: string; // One liner
  personality: string; // New: Deeper psychological traits
  physicalDescription: string; // Detailed for AI
  /**
   * Résumé court de `physicalDescription`, 300 caractères au plus, rédigé par
   * l'analyse (variante B, 2026-12-10). Il ne part vers le générateur d'image
   * que si le texte long dépasse la limite de la fonction d'image : un résumé
   * vaut mieux qu'une phrase coupée net. Absent des projets plus anciens.
   */
  promptImage?: string;
  customVisualPrompt?: string; // New: Manual override for image generation
  imageUrl?: string;
  status: 'pending' | 'generating' | 'completed' | 'error';
  /** Raison de l'echec, conservee pour etre affichee au lieu d'un simple carre rouge. */
  errorMessage?: string;
}

export interface Environment {
  inclureIllustration?: boolean;
  id: string;
  name: string;
  /** Même raison que pour les personnages, voir `Importance`. */
  importance?: Importance;
  type: 'indoor' | 'outdoor' | 'space' | 'abstract';
  description: string; // Detailed visual description
  mood: string; // Lighting, atmosphere
  /** Résumé court de `description`, même rôle que pour un personnage. */
  promptImage?: string;
  customVisualPrompt?: string;
  imageUrl?: string;
  status: 'pending' | 'generating' | 'completed' | 'error';
  errorMessage?: string;
}

/**
 * Libellé français des types de décor.
 *
 * Le modèle répond en anglais, parce que le schéma envoyé chez Google impose
 * ces quatre valeurs. Elles étaient affichées telles quelles sur les cartes :
 * on lisait « indoor » au milieu d'une interface entièrement en français.
 */
export const LIBELLE_TYPE_DECOR: Record<Environment['type'], string> = {
  indoor: 'Intérieur',
  outdoor: 'Extérieur',
  space: 'Espace',
  abstract: 'Abstrait',
};

export interface Scene {
  id: string;
  title: string;
  location: string; // Nom du lieu (ex: "Cuisine du Château")
  environmentId?: string; // Une liaison impose ce décor à la génération de la scène.
  environmentDetail: string; // Description visuelle du décor (sans persos)
  description: string; // Description visuelle complète du passage.
  /** Champ historique des projets et des travaux d’image déjà lancés. */
  promptImage?: string;
  originalTextExcerpt: string; // Le texte original du livre/PDF correspondant à la scène
  plageRecit?: [debut: number, fin: number];
  extraitEnAttente?: boolean;
  /** Citations originales sur lesquelles la description a été reformulée. */
  sourcesVisuelles?: CitationVisuelle[];
  /** Le Script affiche un brouillon tiré du récit ou des informations de la scène. */
  descriptionProvisoire?: boolean;
  /**
   * Le repérage de cette scène n'était pas franc : citation introuvable dans le
   * récit, ou passage anormalement long, signe qu'une autre scène s'y cache.
   *
   * L'information existait déjà côté serveur mais ne sortait qu'en `console.warn`,
   * donc nulle part pour l'utilisateur. Un découpage douteux se voit désormais
   * sur la carte de la scène.
   */
  reperageIncertain?: boolean;
  charactersPresent: string[]; // List of character names present in scene
  referencesPrioritaires?: string[];
  momentIllustration?: string;
  descriptionDuMoment?: DescriptionDuMoment;
  validationImage?: "generee" | "a-verifier" | "a-corriger" | "validee";
  imagePrecedente?: string;
  customVisualPrompt?: string; // New: Manual override for image generation
  imageUrl?: string;
  status: 'pending' | 'generating' | 'completed' | 'error';
  errorMessage?: string;
}

export enum AppStep {
  UPLOAD = 0,
  ANALYZING = 1,
  REVIEW_CHARS = 2,
  REVIEW_ENVIRONMENTS = 3, // New Step
  GENERATION_HUB = 4, // Combined Gallery (Chars + Envs)
  EXTRACTING_SCENES = 5,
  SCENE_REVIEW = 6,
  GENERATING_SCENES = 7,
  SCENE_GALLERY = 8,
  FINAL_BOOK = 9
}

export interface AnalysisResult {
  characters: Omit<Character, 'id' | 'status' | 'imageUrl'>[];
  environments: Omit<Environment, 'id' | 'status' | 'imageUrl'>[];
  suggestedStyle: string;
}

export interface SceneAnalysisResult {
  scenes: Omit<Scene, 'id' | 'status' | 'imageUrl'>[];
}

export interface GenConfig {
  resolution: '1K' | '2K' | '4K';
  aspectRatio: RatioImage;
}

/**
 * Ratios acceptés par l'API Gemini, champ `ImageConfig.aspectRatio`.
 *
 * Vérifié le 2026-08-26 dans la documentation du SDK Google Gen AI : il y en a
 * huit, et non cinq comme le déclarait ce fichier. Les deux qui manquaient,
 * `2:3` et `3:2`, sont justement celles qui collent aux formats de livre
 * courants. Le format Digest, annoncé en 3:4 alors qu'il vaut 0,648, tombait à
 * 16 % d'écart ; en 2:3 il n'en fait plus que 3.
 */
export type RatioImage = '1:1' | '2:3' | '3:2' | '3:4' | '4:3' | '9:16' | '16:9' | '21:9';

// Types pour le Chatbot
export interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  image?: string; // Base64 image pour l'analyse
  timestamp: number;
}

/**
 * Un format de livre, c'est-à-dire une page physique et rien d'autre.
 *
 * Depuis le 2026-12-10, il n'en existe plus qu'un, `FORMAT_LIVRE` dans
 * `services/formats.ts`. Le type reste pour décrire cette page aux exports.
 */
export interface BookFormat {
  id: string;
  /** Nom court, celui qu'on lit sur la vignette. */
  nom: string;
  /** Dimensions lisibles, par exemple « 21 x 29,7 cm ». */
  dimensions: string;
  /** Largeur et hauteur en millimètres, pour fabriquer un PDF au bon format. */
  largeurMm: number;
  hauteurMm: number;
}

// Global definition for PDF.js loaded via CDN
declare global {
  interface Window {
    pdfjsLib: any;
  }
}
