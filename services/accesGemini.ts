import type { FournisseurCle } from "../netlify/shared/compte";
import { t } from './langue.ts';

export type AccesGemini =
  | { type: "personnel"; secret: string; images: boolean }
  | { type: "proprietaire"; secret: string; images: false }
  | { type: "openai"; images: true }
  | { type: "openai-personnel"; secret: string; images: true }
  | { type: "openai-compte"; images: true }
  | { type: "compte"; images: boolean };

type DemandeAcces = { images: boolean; message: string };

let acces: AccesGemini | null = null;
let compteId: string | null = null;
let demande: DemandeAcces | null = null;
const changements = new Set<() => void>();
const operations = new Set<(acces: AccesGemini | null) => void>();

export const lireDemandeAcces = () => demande;
export const lireTypeAcces = () => acces?.type;
export const estAccesOpenAI = (selection: AccesGemini) =>
  selection.type === "openai" || selection.type === "openai-personnel" || selection.type === "openai-compte";

export const setCompteGemini = (id: string | null, gemini: boolean, images: boolean, openai = false, fournisseurCle?: FournisseurCle) => {
  if (compteId !== id) oublierAccesGemini();
  compteId = id;
  if (id && (gemini || openai || fournisseurCle === "openai")) {
    if (fournisseurCle === "openai") acces = { type: "openai-compte", images: true };
    else if (openai && fournisseurCle !== "gemini") acces = { type: "openai", images: true };
    else acces = { type: "compte", images };
    if (!demande?.images || acces.images) fermerAccesGemini(acces);
  } else if (acces?.type === "compte" || acces?.type === "openai" || acces?.type === "openai-compte") {
    oublierAccesGemini();
  }
};
export const entetesCompteGemini = (): Record<string, string> =>
  compteId ? { "X-CharacGen-Compte": compteId } : {};
export const suivreDemandeAcces = (ecouteur: () => void) => {
  changements.add(ecouteur);
  return () => { changements.delete(ecouteur); };
};

const publierDemande = (suivante: DemandeAcces | null) => {
  demande = suivante;
  for (const ecouteur of changements) ecouteur();
};

export const ouvrirAccesGemini = (images = false, message = "") => {
  publierDemande({ images: images || demande?.images === true, message });
};

const fermerAccesGemini = (selection: AccesGemini | null) => {
  publierDemande(null);
  for (const continuer of operations) continuer(selection);
};

export const annulerAccesGemini = () => fermerAccesGemini(null);

export const oublierAccesGemini = () => {
  acces = null;
  annulerAccesGemini();
};

export const erreurAnnulation = () => new DOMException(t("Opération annulée."), "AbortError");

export const attendreAccesGemini = (images: boolean, signal?: AbortSignal): Promise<AccesGemini> => {
  if (signal?.aborted) return Promise.reject(erreurAnnulation());
  if (acces && (!images || acces.images)) return Promise.resolve(acces);

  return new Promise((resolve, reject) => {
    const continuer = (selection: AccesGemini | null) => {
      operations.delete(continuer);
      signal?.removeEventListener("abort", arreter);
      if (selection) resolve(selection);
      else reject(erreurAnnulation());
    };
    const arreter = () => continuer(null);
    operations.add(continuer);
    signal?.addEventListener("abort", arreter, { once: true });
    ouvrirAccesGemini(images, demande?.message);
  });
};

export const entetesGemini = (selection: AccesGemini): HeadersInit => ({
  "Content-Type": "application/json",
  ...entetesCompteGemini(),
  Authorization: selection.type === "openai" ? "OpenAI" : selection.type === "compte" ? "Compte"
    : selection.type === "openai-compte" ? "OpenAI-Compte"
    : `${selection.type === "openai-personnel" ? "OpenAI" : selection.type === "personnel" ? "Gemini" : "Bearer"} ${selection.secret}`,
  ...(selection.type === "personnel" && selection.images ? { "X-CharacGen-Paid": "1" } : {}),
});

export const verifierAccesGemini = async (selection: AccesGemini, signal: AbortSignal) => {
  if (!globalThis.isSecureContext) {
    throw new Error(t("Ouvrez CharacGen en HTTPS ou sur localhost pour saisir votre accès."));
  }
  if (selection.type === "personnel" && selection.secret.startsWith("sk-")) {
    throw new Error(t("Choisissez OpenAI pour utiliser cette clé API."));
  }
  const reponse = await fetch("/api/gemini", {
    method: "POST",
    headers: entetesGemini(selection),
    body: JSON.stringify({ fn: "verifierAcces" }),
    redirect: "error",
    cache: "no-store",
    signal,
  });
  const donnees = await reponse.json().catch(() => null);
  if (!reponse.ok || donnees?.result !== true) {
    throw new Error(t(donnees?.error || "La vérification de l’accès IA est indisponible sur ce serveur."));
  }
  if (signal.aborted) throw erreurAnnulation();
  if (demande?.images && !selection.images) {
    throw new Error(t("Activez les modèles payants pour continuer avec les illustrations."));
  }
};

export const validerAccesGemini = async (selection: AccesGemini, signal: AbortSignal) => {
  await verifierAccesGemini(selection, signal);
  acces = selection;
  fermerAccesGemini(selection);
};

/** Une réponse à un ancien appel ne doit pas déconnecter le nouvel accès. */
export const signalerAccesGeminiRefuse = (selection: AccesGemini, code: unknown, message: string, images = false) => {
  if (selection !== acces || !["acces_requis", "acces_refuse", "cle_refusee", "openai_cle", "openai_permissions", "openai_indisponible"].includes(String(code))) return;
  acces = null;
  ouvrirAccesGemini(images, message);
};
