/**
 * Le format du livre, unique depuis le 2026-12-10.
 *
 * CE QUI A CHANGE
 *
 * Jusqu'ici l'utilisateur choisissait parmi dix formats de page et quatre
 * cadrages d'illustration. Un seul de ces quarante couples donnait un livre
 * sans marge blanche ni image rognee : Moyen, 16 x 24 cm, en pleine page.
 * C'etait aussi le seul que le liseur savait feuilleter. Les trente-neuf autres
 * etaient des pieges qu'on signalait par des avertissements.
 *
 * Le choix a donc ete retire. Le livre fait toujours 16 x 24 cm, et chaque
 * illustration est demandee a Gemini en 2:3, la proportion exacte de cette
 * page : 160 / 240 = 2 / 3. Ce qui varie desormais, ce n'est plus le format
 * des images, c'est la sortie du livre fini (PDF, Web, EPUB), voir
 * `services/exports.ts`.
 *
 * Seule exception, decidee le 2026-08-26 : la planche a trois vues des
 * personnages reste en 3:2, voir `RATIO_PLANCHE` dans `App.tsx`.
 *
 * Ce fichier n'importe que des types, pour rester lisible directement par le
 * lanceur de tests de Node.
 */

import type { BookFormat, RatioImage } from '../types';

/** Largeur divisee par hauteur, pour un ratio ecrit « l:h ». */
export const valeurDuRatio = (ratio: RatioImage): number => {
  const [l, h] = ratio.split(':').map(Number);
  return l / h;
};

/** Largeur divisee par hauteur, pour une page physique. */
export const ratioDeLaPage = (format: BookFormat): number =>
  format.largeurMm / format.hauteurMm;

/** Le livre : 16 cm de large, 24 cm de haut. */
export const FORMAT_LIVRE: BookFormat = {
  id: 'moyen_p',
  nom: 'Moyen',
  dimensions: '16 x 24 cm',
  largeurMm: 160,
  hauteurMm: 240,
};

/**
 * La proportion demandee a Gemini pour les decors et les scenes.
 *
 * Elle tombe exactement sur la page, donc le PDF et le liseur montrent
 * l'illustration entiere, sans marge et sans rognage. Un test verifie que cette
 * egalite tient toujours.
 */
export const RATIO_ILLUSTRATION: RatioImage = '2:3';

/** Proportion de la double page ouverte dans le liseur : deux pages cote a cote. */
export const RATIO_DOUBLE_PAGE = (FORMAT_LIVRE.largeurMm * 2) / FORMAT_LIVRE.hauteurMm;

/** Libelle complet, pour les sorties et les messages. */
export const libelleFormat = (format: BookFormat = FORMAT_LIVRE): string =>
  `${format.nom} (${format.dimensions})`;

/** Ce que chaque resolution coute, dit en clair au lieu d'etre passe sous silence. */
export const LIBELLE_RESOLUTION: Record<'1K' | '2K' | '4K', { titre: string; explication: string }> = {
  '1K': { titre: '1K', explication: 'Rapide. Suffisant à l\'écran, un peu juste à l\'impression.' },
  '2K': { titre: '2K', explication: 'Deux fois plus long. Le bon choix pour un livre imprimé.' },
  '4K': { titre: '4K', explication: 'Le plus long, et un PDF nettement plus lourd.' },
};
