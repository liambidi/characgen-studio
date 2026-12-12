import { formatDuRecit } from './fichiers';

/** Les octets ont déjà été lus par la vérification commune de l'import. */
export const extractTextFromFile = async (file: File, octets: Uint8Array): Promise<string> => {
  const format = formatDuRecit(file);
  switch (format) {
    case 'pdf': {
      const { extraireDepuisPdf } = await import('./pdfService');
      return extraireDepuisPdf(octets);
    }
    case 'docx':
    case 'odt': {
      const { extraireDepuisDocument } = await import('./documentsTexte');
      return extraireDepuisDocument(format, octets);
    }
    case 'texte':
      return new TextDecoder().decode(octets);
    default:
      throw new Error(`« ${file.name} » n'est pas un format accepté.`);
  }
};
