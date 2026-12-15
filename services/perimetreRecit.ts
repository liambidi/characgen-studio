import { t } from "./langue.ts";

export type PerimetrePdf = { total: number; lues: number; sansTexte: number[]; ordreIncertain?: number[] };

export const lirePerimetrePdf = (valeur: unknown): PerimetrePdf | undefined => {
  const pdf = valeur as Partial<PerimetrePdf> | null;
  if (!pdf || !Number.isSafeInteger(pdf.total) || !Number.isSafeInteger(pdf.lues)
      || pdf.lues! < 1 || pdf.lues! > pdf.total! || !Array.isArray(pdf.sansTexte)) return;
  const filtrerPages = (pages: unknown): number[] => Array.isArray(pages)
    ? [...new Set(pages.filter(page => Number.isInteger(page) && page >= 1 && page <= pdf.lues!))].sort((a, b) => a - b)
    : [];
  const ordreIncertain = filtrerPages(pdf.ordreIncertain);
  return { total: pdf.total!, lues: pdf.lues!, sansTexte: filtrerPages(pdf.sansTexte),
    ...(ordreIncertain.length ? { ordreIncertain } : {}) };
};

export const pdfPartiel = (pdf?: PerimetrePdf): boolean =>
  Boolean(pdf && (pdf.lues < pdf.total || pdf.sansTexte.length || pdf.ordreIncertain?.length));

export const plagesPages = (pages: number[]): string => {
  const plages: [number, number][] = [];
  for (const page of pages) {
    const derniere = plages.at(-1);
    if (derniere && derniere[1] + 1 === page) derniere[1] = page;
    else plages.push([page, page]);
  }
  return plages.map(([a, b]) => a === b ? String(a) : `${a}–${b}`).join(", ");
};

export const bilanPdf = (pdf: PerimetrePdf): string[] => [
  pdf.lues < pdf.total
    ? t("Ce PDF compte {0} pages : seules les {1} premières ont été lues. Découpez le document pour analyser la suite.", pdf.total, pdf.lues)
    : t("Pages PDF lues · {0} sur {1}", pdf.lues, pdf.total),
  ...(pdf.sansTexte.length
    ? [t("Pages sans texte extrait · {0}. Si elles contiennent du texte scanné, utilisez la reconnaissance de caractères.", plagesPages(pdf.sansTexte))]
    : []),
  ...(pdf.ordreIncertain?.length
    ? [t("Ordre de lecture à vérifier · pages {0}. Comparez le texte avec le PDF.", plagesPages(pdf.ordreIncertain))]
    : []),
];
