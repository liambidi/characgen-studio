import { ErreurAccesGemini, formatCleGeminiValide, lireAccesGemini } from "./acces-gemini.ts";
import { ErreurCompte, exigerSession, lireCoffre, ouvrirDonneesCompte, verifierOrigine, type OuvrirMagasin } from "./compte.ts";

export const lireAccesGeminiAvecCompte = async (
  req: Request,
  lireVariable: (nom: string) => string | undefined,
  ouvrirMagasin: OuvrirMagasin,
) => {
  const entete = req.headers.get("Authorization");
  if (!req.headers.has("X-CharacGen-Compte") && entete !== "Compte") {
    return lireAccesGemini(req, lireVariable);
  }
  try {
    verifierOrigine(req);
    const secret = lireVariable("CHARACGEN_ACCOUNT_SECRET");
    const magasin = ouvrirDonneesCompte(ouvrirMagasin, secret);
    const compte = await exigerSession(req, magasin);
    if (entete !== "Compte") return lireAccesGemini(req, lireVariable);
    const acces = await lireCoffre(magasin, compte, secret!);
    if (acces?.fournisseur !== "gemini") throw new ErreurAccesGemini("acces_requis", "Enregistrez une clé Gemini dans ce compte.", 401);
    if (!formatCleGeminiValide(acces.apiKey)) throw new ErreurAccesGemini("cle_refusee", "La clé enregistrée ne correspond pas à Gemini.", 401);
    return { apiKey: acces.apiKey, modeGratuit: acces.modeGratuit };
  } catch (e) {
    if (e instanceof ErreurAccesGemini) throw e;
    if (e instanceof ErreurCompte) throw new ErreurAccesGemini("compte_indisponible", e.message, e.status);
    throw new ErreurAccesGemini("acces_refuse", "La clé enregistrée est illisible. Saisissez-la de nouveau.", 503);
  }
};
