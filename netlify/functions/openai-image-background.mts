import { getStore } from "@netlify/blobs";
import { GoogleGenAI } from "@google/genai";
import { ErreurAccesGemini } from "../shared/acces-gemini.ts";
import { demandeOpenAI, empreinteAccesOpenAI, exigerAccesOpenAI } from "../shared/acces-openai.ts";
import { MAGASIN_ANALYSES, messageLisible } from "../shared/analyse.ts";
import { FORMAT_UUID } from "../shared/compte.ts";
import { lireAccesGeminiAvecCompte } from "../shared/gemini-compte.ts";
import { empreinteImageGemini, exigerImagesGemini, genererImageGemini, type DemandeImage } from "../shared/image-gemini.ts";
import { genererImageOpenAI, MODELE_IMAGE_OPENAI } from "../shared/openai.ts";
import { lireUsageFournisseur, noterTravail, type UsageFournisseur } from "../shared/mesures-travaux.ts";

type Travail = { etat: string; demande?: DemandeImage; maj: number; empreinte?: string; fournisseur?: "openai" | "gemini" };
const MAX_AGE_DEMANDE_MS = 5 * 60_000;
const travauxEnCours = new Set<string>();

export default async (req: Request) => {
  if (req.method !== "POST") return;
  const corps = await req.json().catch(() => null);
  if (typeof corps?.jobId !== "string" || !FORMAT_UUID.test(corps.jobId)) return;

  const fournisseur = demandeOpenAI(req) ? "openai" : "gemini";
  const acces = await (async () => {
    const lire = (nom: string) => process.env[nom];
    if (fournisseur === "openai") return exigerAccesOpenAI(req, lire, getStore);
    const gemini = await lireAccesGeminiAvecCompte(req, lire, getStore);
    exigerImagesGemini(gemini.modeGratuit);
    return { apiKey: gemini.apiKey, compteId: "compteId" in gemini ? gemini.compteId : undefined };
  })().catch(() => null);
  if (!acces) return;
  const magasin = getStore({ name: MAGASIN_ANALYSES, consistency: "strong" });
  const id = acces.compteId ? `${acces.compteId}/${corps.jobId}` : corps.jobId;
  const entree = await magasin.getWithMetadata(id, { type: "json" });
  const travail: Travail | null = entree?.data ?? null;
  if (!travail?.demande || travail.etat !== "image-en-attente" || Date.now() - travail.maj > MAX_AGE_DEMANDE_MS) return;
  if ((travail.fournisseur ?? "openai") !== fournisseur) return;
  const calculerEmpreinte = fournisseur === "openai" ? empreinteAccesOpenAI : empreinteImageGemini;
  // Les anciens travaux OpenAI de l’accès serveur peuvent précéder cette liaison.
  if (travail.empreinte === undefined) {
    if (!acces.compteId || req.headers.get("Authorization") !== "OpenAI") return;
  } else if (travail.empreinte !== await calculerEmpreinte(corps.jobId, acces.apiKey)) return;

  // Le cache local de Netlify Dev simule l’ETag avec des opérations disque séparées.
  if (travauxEnCours.has(id)) return;
  travauxEnCours.add(id);
  try {
    const verrou = await magasin.setJSON(id, { etat: "encours", maj: Date.now() }, { onlyIfMatch: entree!.etag });
    if (!verrou.modified) return;
    const debut = Date.now();
    const taille = travail.demande.config?.imageConfig?.imageSize;
    const resolution = taille && ["1K", "2K", "4K"].includes(taille) ? taille : "defaut";
    const mesure = { operation: travail.demande.role === "imageEdition" ? "retouche" : "image", fournisseur, resolution } as const;
    let appels = 0;
    let modele: string | undefined;
    let usage: UsageFournisseur | undefined;
    noterTravail({ ...mesure, etat: "debut", octets: Buffer.byteLength(JSON.stringify(travail.demande)) });
    try {
      let resultat: string;
      if (fournisseur === "openai") {
        appels++;
        modele = MODELE_IMAGE_OPENAI;
        resultat = await genererImageOpenAI(acces.apiKey, travail.demande, acces.compteId, mesure => { usage = mesure; });
      } else {
        const ai = new GoogleGenAI({ apiKey: acces.apiKey });
        resultat = await genererImageGemini(travail.demande, async (model, demande) => {
          appels++;
          modele = model;
          const reponse = await ai.models.generateContent({ model, ...demande });
          usage = lireUsageFournisseur(reponse.usageMetadata);
          return reponse;
        });
      }
      await magasin.setJSON(id, { etat: "termine", resultat, maj: Date.now() });
      noterTravail({ ...mesure, etat: "termine", dureeMs: Date.now() - debut, appels, modele, usage });
    } catch (e) {
      const { message, code } = e instanceof ErreurAccesGemini ? e : messageLisible(e, acces.apiKey);
      await magasin.setJSON(id, { etat: "erreur", message, code, maj: Date.now() });
      noterTravail({ ...mesure, etat: "erreur", dureeMs: Date.now() - debut, appels, modele, usage, cause: code || "generation" });
    }
  } finally {
    travauxEnCours.delete(id);
  }
};
