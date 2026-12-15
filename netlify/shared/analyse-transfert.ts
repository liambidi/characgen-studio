import { getStore } from "@netlify/blobs";
import { demandeOpenAI, exigerAccesOpenAI } from "./acces-openai.ts";
import { LIMITES, MAGASIN_ANALYSES, PREFIXE_LIMITE } from "./analyse.ts";
import { ErreurCompte, exigerSession, ouvrirDonneesCompte, verifierOrigine } from "./compte.ts";
import { lireAccesGeminiAvecCompte } from "./gemini-compte.ts";

export const TACHES_ANALYSE = [
  "recit", "scenes", "scenesManquantes", "relectureScene",
  "personnagesManquants", "decorsManquants", "relecturePersonnage",
] as const;
export type TacheAnalyse = typeof TACHES_ANALYSE[number];

const lireVariable = (nom: string) => process.env[nom];

export const identifiantAnalyse = async (req: Request, jobId: string) => {
  if (!req.headers.has("X-CharacGen-Compte")) return jobId;
  verifierOrigine(req);
  const comptes = ouvrirDonneesCompte(getStore, lireVariable("CHARACGEN_ACCOUNT_SECRET"));
  const compte = await exigerSession(req, comptes);
  return `${compte.id}/${jobId}`;
};

export const lireAccesAnalyse = async (req: Request) => {
  const openai = demandeOpenAI(req) ? await exigerAccesOpenAI(req, lireVariable, getStore) : null;
  const gemini = openai ? null : await lireAccesGeminiAvecCompte(req, lireVariable, getStore);
  return { openai, gemini, apiKey: openai?.apiKey ?? gemini!.apiKey };
};

export const verifierDemandeAnalyse = (tache: unknown, text: unknown): void => {
  if (!TACHES_ANALYSE.includes(tache as TacheAnalyse)) throw new ErreurCompte(400, "Tâche d’analyse inconnue.");
  if (typeof text !== "string" || !text.trim()) {
    throw new ErreurCompte(400, "Le récit ne contient pas de texte.");
  }
  if (text.length > LIMITES.texte) {
    throw new ErreurCompte(413, `Le récit dépasse la taille acceptée (${LIMITES.texte} caractères). Importez un extrait plus court.`);
  }
};

/** Le dépôt compte comme un lancement, même sans appel ultérieur au worker. */
export const limiterAnalyses = async (ip: string): Promise<void> => {
  let nombre: number;
  try {
    const magasin = getStore(MAGASIN_ANALYSES);
    const cle = `${PREFIXE_LIMITE}${ip}`;
    const maintenant = Date.now();
    const anciennes: number[] = (await magasin.get(cle, { type: "json" })) || [];
    const recentes = anciennes.filter((date) => maintenant - date < 60_000);
    recentes.push(maintenant);
    await magasin.setJSON(cle, recentes);
    nombre = recentes.length;
  } catch {
    console.error("Compteur de débit des analyses indisponible.");
    return;
  }
  if (nombre > 30) throw new ErreurCompte(429, "Trop de requêtes. Réessayez dans une minute.");
};

const FORMAT_REFERENCE = /^(\d{13})-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export const creerReferenceAnalyse = () => `${Date.now()}-${crypto.randomUUID()}`;
export const estReferenceAnalyse = (id: string) => FORMAT_REFERENCE.test(id);
export const referenceAnalyseExpiree = (id: string, maintenant: number) => {
  const date = Number(FORMAT_REFERENCE.exec(id)?.[1]);
  return maintenant - date >= 15 * 60_000;
};

// Les manuscrits en transit sont isolés du magasin exposé par analyse-statut.
export const ouvrirTransfertsAnalyse = () => getStore({ name: "analyses-transferts", consistency: "strong" });

export const empreinteTransfertAnalyse = async (req: Request, jobId: string) => {
  const donnees = JSON.stringify([jobId, req.headers.get("Authorization"), req.headers.get("X-CharacGen-Paid")]);
  const empreinte = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(donnees));
  return Buffer.from(empreinte).toString("base64");
};

type TransfertAnalyse = { demande?: Record<string, unknown>; empreinte?: string };
const prisesEnCours = new Set<string>();

export const prendreTransfertAnalyse = async (req: Request, jobId: string, identifiant: string) => {
  const indisponible = () => new ErreurCompte(410, "Le transfert du manuscrit a expiré ou est indisponible. Relancez l’analyse.");
  if (referenceAnalyseExpiree(jobId, Date.now())) throw indisponible();
  const magasin = ouvrirTransfertsAnalyse();
  const entree = await magasin.getWithMetadata(identifiant, { type: "json" });
  if (!entree) throw indisponible();
  const transfert: TransfertAnalyse = entree.data;
  if (!transfert.demande || transfert.empreinte !== await empreinteTransfertAnalyse(req, jobId)) return;
  if (!entree.etag) throw indisponible();

  // Netlify Dev simule l’ETag avec des opérations disque séparées. En production,
  // la condition protège aussi contre deux exécutions sur des instances distinctes.
  if (prisesEnCours.has(identifiant)) return;
  prisesEnCours.add(identifiant);
  try {
    // Consommer le dépôt efface le manuscrit même si le traitement s’interrompt.
    const prise = await magasin.setJSON(identifiant, {}, { onlyIfMatch: entree.etag });
    if (prise.modified) return transfert.demande;
  } finally {
    prisesEnCours.delete(identifiant);
  }
};
