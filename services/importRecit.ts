import { formatDuRecit } from './fichiers';
import { t } from './langue.ts';
import type { PerimetrePdf } from './perimetreRecit.ts';

const decoderTexte = (octets: Uint8Array): string => {
  const bomUtf8 = octets[0] === 0xef && octets[1] === 0xbb && octets[2] === 0xbf;
  const utf16LE = octets[0] === 0xff && octets[1] === 0xfe;
  const utf16BE = octets[0] === 0xfe && octets[1] === 0xff;
  const encodages = utf16LE ? ['utf-16le'] : utf16BE ? ['utf-16be'] :
    bomUtf8 ? ['utf-8'] : ['utf-8', 'windows-1252'];

  for (const encodage of encodages) {
    try {
      const texte = new TextDecoder(encodage, { fatal: true }).decode(octets);
      if (!/[\u0000-\u0008\u000B\u000E-\u001F\u007F-\u009F]/u.test(texte)) return texte;
      break;
    } catch (erreur) {
      if (!(erreur instanceof TypeError)) throw erreur;
    }
  }
  throw new Error(t("L’encodage du fichier texte est illisible. Enregistrez-le en UTF-8 puis importez-le de nouveau."));
};

/** Les octets ont déjà été lus par la vérification commune de l'import. */
export const extractTextFromFile = async (file: File, octets: Uint8Array, perimetre?: (bilan: PerimetrePdf) => void): Promise<string> => {
  const format = formatDuRecit(file);
  switch (format) {
    case 'pdf': {
      const { extraireDepuisPdf } = await import('./pdfService');
      return extraireDepuisPdf(octets, perimetre);
    }
    case 'docx':
    case 'odt': {
      const { extraireDepuisDocument } = await import('./documentsTexte');
      return extraireDepuisDocument(format, octets);
    }
    case 'texte':
      return decoderTexte(octets);
    default:
      throw new Error(t("« {0} » n'est pas un format accepté.", file.name));
  }
};
