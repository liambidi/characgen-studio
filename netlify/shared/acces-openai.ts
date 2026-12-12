import { ErreurAccesGemini } from "./acces-gemini.ts";
import { ErreurCompte, exigerSession, ouvrirDonneesCompte, verifierOrigine, type Compte, type OuvrirMagasin } from "./compte.ts";

type LireVariable = (nom: string) => string | undefined;

export const cleOpenAICompte = (compte: Compte, lire: LireVariable) => {
  const adresse = lire("CHARACGEN_OPENAI_ACCOUNT_EMAIL")?.trim().toLowerCase();
  const cle = lire("OPENAI_API_KEY")?.trim();
  return adresse && compte.email.toLowerCase() === adresse && cle && /^sk-[A-Za-z0-9_-]{20,}$/.test(cle) ? cle : null;
};

export const demandeOpenAI = (req: Request) => req.headers.get("Authorization") === "OpenAI";

export async function exigerAccesOpenAI(req: Request, lire: LireVariable, ouvrir: OuvrirMagasin) {
  try {
    verifierOrigine(req);
    if (!demandeOpenAI(req)) throw new ErreurCompte(403, "Un accès OpenAI autorisé est nécessaire.");
    const compte = await exigerSession(req, ouvrirDonneesCompte(ouvrir, lire("CHARACGEN_ACCOUNT_SECRET")));
    const apiKey = cleOpenAICompte(compte, lire);
    if (!apiKey) throw new ErreurCompte(403, "L’accès OpenAI est indisponible pour ce compte.");
    return { apiKey, compte };
  } catch (e) {
    if (e instanceof ErreurCompte) throw new ErreurAccesGemini("openai_indisponible", e.message, e.status);
    throw new ErreurAccesGemini("openai_indisponible", "La session OpenAI est momentanément indisponible.", 503);
  }
}
