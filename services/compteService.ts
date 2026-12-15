import type { Compte, FournisseurCle } from "../netlify/shared/compte";
import { t } from './langue.ts';

export type EtatCompte = { compte: Compte | null; gemini?: boolean; images?: boolean; openai?: boolean; fournisseurCle?: FournisseurCle };
export type ActionCompte = "connexion" | "inscription" | "recuperation" | "confirmation" | "nouveau-mot-de-passe";

export class ErreurServiceCompte extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const enteteCompte = (id: string): HeadersInit => ({ "X-CharacGen-Compte": id });

export const requetePrivee = async (url: string, init?: RequestInit): Promise<Response> => {
  if (!globalThis.isSecureContext) throw new Error(t("Ouvrez CharacGen en HTTPS pour utiliser un compte."));
  const reponse = await fetch(url, { ...init, credentials: "same-origin", redirect: "error", cache: "no-store" });
  const pageHtml = reponse.headers.get("Content-Type")?.includes("text/html");
  if (reponse.ok && !pageHtml) return reponse;
  if (pageHtml && url === "/api/compte" && [200, 404].includes(reponse.status)) {
    throw new ErreurServiceCompte(503, t("Cette version de CharacGen sert la page sans le service de comptes. Ouvrez la version où les fonctions Netlify sont actives."));
  }
  if (reponse.status === 429) throw new ErreurServiceCompte(429, t("Trop de tentatives. Réessayez dans quelques minutes."));
  const message = (await reponse.json().catch(() => null))?.error;
  throw new ErreurServiceCompte(reponse.status, t(typeof message === "string" && message ? message : "Le service de compte est momentanément indisponible."));
};

const modifier = async <T>(action: string, champs: object = {}, compteId?: string, signal?: AbortSignal): Promise<T> =>
  (await requetePrivee("/api/compte", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(compteId && enteteCompte(compteId)) },
    body: JSON.stringify({ action, ...champs }),
    signal,
  })).json();

export const lireCompte = async (signal?: AbortSignal): Promise<EtatCompte> => (await requetePrivee("/api/compte", { signal })).json();

export const agirSurCompte = (action: ActionCompte, champs: { email?: string; motDePasse?: string; token?: string; idAttendu?: string }) =>
  modifier<EtatCompte & { ok?: boolean }>(action, champs);

export const deconnecterCompte = (id: string) => modifier<EtatCompte>("deconnexion", {}, id);
export const sauvegarderCle = (id: string, fournisseur: FournisseurCle, cle: string, images: boolean, signal: AbortSignal) =>
  modifier<EtatCompte>("enregistrer-cle", { fournisseur, cle, images }, id, signal);
export const supprimerCle = (id: string, signal: AbortSignal) => modifier<EtatCompte>("supprimer-cle", {}, id, signal);
