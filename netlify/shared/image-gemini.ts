import { ErreurAccesGemini } from "./acces-gemini.ts";
import { estModeleIntrouvable, modelesGemini } from "./analyse.ts";
import type { DemandeImageOpenAI } from "./openai.ts";

export type RoleImage = "image" | "imageEdition";
export type DemandeImage = DemandeImageOpenAI & { role?: RoleImage; libelle?: string };

export const exigerImagesGemini = (modeGratuit: boolean) => {
  if (modeGratuit) throw new ErreurAccesGemini(
    "images_payantes",
    "Pour générer ou retoucher une illustration, ajoutez la clé d’un projet Google avec la facturation activée.",
    403,
  );
};

export const empreinteImageGemini = async (jobId: string, apiKey: string) => {
  const octets = new TextEncoder().encode(`characgen:image-gemini:${jobId}:${apiKey}`);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", octets));
  return btoa(String.fromCharCode(...digest));
};

type PartieImage = { inlineData?: { mimeType?: string; data?: string } };
type ReponseImage = { candidates?: { content?: { parts?: PartieImage[] }; finishReason?: string }[] };

export const genererImageGemini = async (
  demande: DemandeImage,
  generer: (modele: string, demande: DemandeImageOpenAI) => Promise<ReponseImage>,
): Promise<string> => {
  const { role = "image", libelle = "Illustration", contents, config } = demande;
  for (const modele of modelesGemini(role, false)) {
    let reponse: ReponseImage;
    try {
      reponse = await generer(modele, { contents, config });
    } catch (e) {
      if (estModeleIntrouvable(e)) continue;
      throw e;
    }
    const candidate = reponse.candidates?.[0];
    for (const partie of candidate?.content?.parts ?? []) {
      const { mimeType, data } = partie.inlineData ?? {};
      if (data && (!mimeType || /^image\/(?:png|jpeg|webp)$/.test(mimeType))) {
        return `data:${mimeType || "image/png"};base64,${data}`;
      }
    }
    const raison = candidate?.finishReason;
    if (raison === "SAFETY" || raison === "PROHIBITED_CONTENT") {
      throw new Error(`${libelle} : la description a ete refusee par le filtre de contenu de Google. Reformulez-la en termes moins explicites.`);
    }
    if (raison === "MAX_TOKENS") throw new Error(`${libelle} : la generation a ete interrompue, reessayez.`);
    throw new Error(`${libelle} : aucune image n'a ete produite.`);
  }
  throw new Error("Aucun modèle d’image Gemini n’est disponible actuellement.");
};
