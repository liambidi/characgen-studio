/**
 * Lecture des PDF importés.
 *
 * La bibliothèque PDF est chargée à la demande, au moment où l'on ouvre
 * réellement un PDF : elle pèse plusieurs centaines de kilooctets et n'a pas
 * à ralentir le premier affichage de la page.
 */

import { t } from './langue.ts';
import type { PerimetrePdf } from './perimetreRecit.ts';
import { lirePagePdf } from './lecturePdf.ts';

/** Nombre de pages lues au maximum, pour ne pas saturer la mémoire du navigateur. */
export const PAGES_MAX_PDF = 500;

export const extraireDepuisPdf = async (octets: Uint8Array, perimetre?: (bilan: PerimetrePdf) => void): Promise<string> => {
  try {
    const pdfjsLib = await import('pdfjs-dist');
    // Le "worker" décode le PDF en arrière-plan, sans figer la page.
    // Vite l'intègre au projet ; il était auparavant téléchargé sur un CDN.
    // Le fichier porte l'extension .mjs depuis la version 4 de pdf.js, qui est
    // passée aux modules ES : le chemin en .js ne existe plus.
    const { default: urlWorker } = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
    pdfjsLib.GlobalWorkerOptions.workerSrc = urlWorker;

    const tache = pdfjsLib.getDocument({
      data: octets,
      // NOTE DE SÉCURITÉ, à ne pas effacer par mégarde.
      //
      // La version 3, installée ici jusqu'au 25 août 2026, était concernée par
      // CVE-2024-4367 : un PDF fabriqué exprès pouvait faire exécuter du
      // JavaScript de son choix dans la page, par le chemin de rendu des
      // polices. Or l'application consiste précisément à ouvrir un PDF fourni
      // par l'utilisateur. Le contournement était alors `isEvalSupported: false`.
      //
      // La faille est corrigée à la source depuis la version 4, et l'option a
      // disparu de l'interface en version 6 : la passer est maintenant une
      // erreur de typage. C'est donc la version installée qui protège, et rien
      // d'autre. Un test vérifie que pdfjs-dist reste au-delà de la version 4.
      // Ces tables servent à décoder les polices non latines : elles évitent
      // que les accents ressortent en caractères illisibles. Elles sont copiées
      // dans les fichiers statiques du site par un greffon de vite.config.ts,
      // et servies à cette adresse en développement comme en production.
      cMapUrl: '/cmaps/',
      cMapPacked: true,
    });

    const pdf = await tache.promise;
    const total = pdf.numPages;
    const pages = Math.min(total, PAGES_MAX_PDF);
    const morceaux: string[] = [];
    const sansTexte: number[] = [];
    const ordreIncertain: number[] = [];

    try {
      for (let i = 1; i <= pages; i++) {
        const page = await pdf.getPage(i);
        const contenu = await page.getTextContent();
        const { texte, ordreIncertain: incertain } = lirePagePdf(contenu.items, page.view[2] - page.view[0]);
        morceaux.push(texte);
        if (!texte.trim()) sansTexte.push(i);
        if (incertain) ordreIncertain.push(i);
        page.cleanup();
      }
    } finally {
      await tache.destroy();
    }
    perimetre?.({ total, lues: pages, sansTexte, ordreIncertain: ordreIncertain.length ? ordreIncertain : undefined });

    const texte = morceaux.join('\n');

    if (!texte.trim()) {
      throw new Error(
        t("Ce PDF ne contient pas de texte lisible. S'il s'agit d'un document scanné, il faut d'abord le passer par un outil de reconnaissance de caractères.")
      );
    }

    return texte;
  } catch (erreur: any) {
    console.error('Lecture du PDF impossible :', erreur);

    const brut = String(erreur?.message || '');
    if (/password/i.test(brut)) throw new Error(t("Ce PDF est protégé par un mot de passe."));
    if (/Invalid PDF|corrupt/i.test(brut)) throw new Error(t("Ce fichier PDF est illisible ou endommagé."));

    throw new Error(brut || t("Impossible de lire ce fichier PDF."));
  }
};
