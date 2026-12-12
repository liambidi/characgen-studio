import { ErreurAccesGemini } from "./acces-gemini.ts";
import { ErreurCompte, exigerSession, lireCoffre, ouvrirDonneesCompte, verifierOrigine, type Compte, type OuvrirMagasin } from "./compte.ts";

type LireVariable = (nom: string) => string | undefined;
const ENTETE_COFFRE = "OpenAI-Compte";
const PREFIXE_CLE = "OpenAI ";
export const formatCleOpenAIValide = (cle: unknown): cle is string =>
  typeof cle === "string" && /^sk-[A-Za-z0-9_-]{20,509}$/.test(cle);

export const cleOpenAICompte = (compte: Compte, lire: LireVariable) => {
  const adresse = lire("CHARACGEN_OPENAI_ACCOUNT_EMAIL")?.trim().toLowerCase();
  const cle = lire("OPENAI_API_KEY")?.trim();
  return adresse && compte.email.toLowerCase() === adresse && formatCleOpenAIValide(cle) ? cle : null;
};

export const demandeOpenAI = (req: Request) => {
  const entete = req.headers.get("Authorization");
  return entete === "OpenAI" || entete === ENTETE_COFFRE || entete?.startsWith(PREFIXE_CLE) === true;
};

// Le travail est lié à la clé présentée à sa création, sans stocker cette clé.
export const empreinteAccesOpenAI = async (jobId: string, apiKey: string) => {
  const donnees = new TextEncoder().encode(`characgen:image-openai:${jobId}:${apiKey}`);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", donnees));
  return btoa(String.fromCharCode(...digest));
};

export async function exigerAccesOpenAI(req: Request, lire: LireVariable, ouvrir: OuvrirMagasin): Promise<{ apiKey: string; compteId?: string }> {
  try {
    verifierOrigine(req);
    if (!demandeOpenAI(req)) throw new ErreurCompte(403, "Un accès OpenAI autorisé est nécessaire.");
    const entete = req.headers.get("Authorization")!;
    const personnelle = entete.startsWith(PREFIXE_CLE);
    const secret = lire("CHARACGEN_ACCOUNT_SECRET");
    const magasin = !personnelle || req.headers.has("X-CharacGen-Compte") ? ouvrirDonneesCompte(ouvrir, secret) : null;
    const compte = magasin ? await exigerSession(req, magasin) : null;
    if (personnelle) {
      const apiKey = entete.slice(PREFIXE_CLE.length);
      if (!formatCleOpenAIValide(apiKey)) throw new ErreurAccesGemini("openai_cle", "Vérifiez la clé API copiée depuis OpenAI.", 401);
      return { apiKey, compteId: compte?.id };
    }
    if (!compte || !magasin) throw new ErreurCompte(401, "Reconnectez-vous au compte de ce projet.");
    if (entete === ENTETE_COFFRE) {
      const coffre = await lireCoffre(magasin, compte, secret!);
      if (coffre?.fournisseur !== "openai" || !formatCleOpenAIValide(coffre.apiKey)) {
        throw new ErreurAccesGemini("openai_cle", "Enregistrez une clé OpenAI dans ce compte.", 401);
      }
      return { apiKey: coffre.apiKey, compteId: compte.id };
    }
    const apiKey = cleOpenAICompte(compte, lire);
    if (!apiKey) throw new ErreurCompte(403, "L’accès OpenAI est indisponible pour ce compte.");
    return { apiKey, compteId: compte.id };
  } catch (e) {
    if (e instanceof ErreurAccesGemini) throw e;
    if (e instanceof ErreurCompte) throw new ErreurAccesGemini("openai_indisponible", e.message, e.status);
    throw new ErreurAccesGemini("openai_indisponible", "La session OpenAI est momentanément indisponible.", 503);
  }
}
