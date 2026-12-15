export const TAILLE_TEXTE_MAX = 400_000;

// Netlify limite les fonctions d’arrière-plan à 256 KB. Le seuil garde une marge.
export const OCTETS_ANALYSE_DIRECTE_MAX = 250_000;
export const OCTETS_TRANSFERT_ANALYSE_MAX = 4_000_000;
export const MESSAGE_TRANSFERT_TROP_VOLUMINEUX =
  "Le manuscrit et les données de l’analyse sont trop volumineux. Réduisez le texte ou analysez-le en plusieurs parties.";
