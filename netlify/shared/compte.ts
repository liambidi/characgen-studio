import type { Store } from "@netlify/blobs";

export type Compte = { id: string; email: string };
export type OuvrirMagasin = (options: { name: string; consistency: "strong"; region: "eu-central-1" }) => Store;
export const FORMAT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const NOM_COOKIE = "__Host-characgen";
const DUREE_SESSION = 14 * 24 * 60 * 60;
const utf8 = new TextEncoder();
const hex = (octets: Uint8Array) => Array.from(octets, (octet) => octet.toString(16).padStart(2, "0")).join("");
const sha256 = async (texte: string) => hex(new Uint8Array(await crypto.subtle.digest("SHA-256", utf8.encode(texte))));
const encoder64 = (octets: Uint8Array) => btoa(String.fromCharCode(...octets));
const decoder64 = (valeur: string) => Uint8Array.from(atob(valeur), (caractere) => caractere.charCodeAt(0));

export class ErreurCompte extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const entetesPrives = {
  "Cache-Control": "private, no-store",
  "Netlify-CDN-Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Cross-Origin-Resource-Policy": "same-origin",
};

export const jsonPrive = (data: unknown, status = 200, cookie?: string) =>
  Response.json(data, { status, headers: { ...entetesPrives, ...(cookie ? { "Set-Cookie": cookie } : {}) } });

export const verifierOrigine = (req: Request) => {
  if (req.headers.get("Origin") !== new URL(req.url).origin) {
    throw new ErreurCompte(403, "Requête provenant d’une autre origine.");
  }
};

export const ouvrirDonneesCompte = (ouvrir: OuvrirMagasin, secret: string | undefined) => {
  if (!secret || !/^[a-f0-9]{64}$/.test(secret)) {
    throw new ErreurCompte(503, "Les comptes en ligne restent à configurer sur ce serveur.");
  }
  return ouvrir({ name: "characgen-comptes-v1", consistency: "strong", region: "eu-central-1" });
};

const cookie = (valeur: string, duree: number) =>
  `${NOM_COOKIE}=${valeur}; Path=/; Max-Age=${duree}; Secure; HttpOnly; SameSite=Lax`;
export const cookieDeconnexion = () => cookie("", 0);

const jetonSession = (req: Request) =>
  req.headers.get("Cookie")?.split(";").map((partie) => partie.trim())
    .find((partie) => partie.startsWith(`${NOM_COOKIE}=`))?.slice(NOM_COOKIE.length + 1);

const cheminSession = async (req: Request) => {
  const jeton = jetonSession(req);
  if (!jeton) return null;
  const [id, expiration, secret, ...reste] = jeton.split(".");
  if (reste.length || !FORMAT_UUID.test(id) || !/^\d{13}$/.test(expiration) || !/^[a-f0-9]{64}$/.test(secret)) return null;
  return { id, chemin: `${id}/sessions/${expiration}/${await sha256(jeton)}`, expiration: Number(expiration) };
};

export const lireSession = async (req: Request, magasin: Store): Promise<Compte | null> => {
  const session = await cheminSession(req);
  if (!session || session.expiration <= Date.now()) return null;
  const [compte, revoqueLe] = await Promise.all([
    magasin.get(session.chemin, { type: "json" }),
    magasin.get(`${session.id}/sessions-revoquees`, { type: "json" }),
  ]);
  return revoqueLe && session.expiration - DUREE_SESSION * 1000 <= revoqueLe ? null : compte;
};

export const revoquerSessions = (magasin: Store, compte: Compte) =>
  magasin.setJSON(`${compte.id}/sessions-revoquees`, Date.now());

export const exigerSession = async (req: Request, magasin: Store): Promise<Compte> => {
  const compte = await lireSession(req, magasin);
  if (!compte || compte.id !== req.headers.get("X-CharacGen-Compte")) {
    throw new ErreurCompte(401, "Reconnectez-vous au compte de ce projet.");
  }
  return compte;
};

export const detruireSession = async (req: Request, magasin: Store) => {
  const session = await cheminSession(req);
  if (session) await magasin.delete(session.chemin);
};

export const creerSession = async (req: Request, magasin: Store, compte: Compte) => {
  await detruireSession(req, magasin);
  const expiration = Date.now() + DUREE_SESSION * 1000;
  const jeton = `${compte.id}.${expiration}.${hex(crypto.getRandomValues(new Uint8Array(32)))}`;
  await magasin.setJSON(`${compte.id}/sessions/${expiration}/${await sha256(jeton)}`, compte);
  return cookie(jeton, DUREE_SESSION);
};

export type FournisseurCle = "gemini" | "openai";
type Coffre = { iv: string; chiffre: string; images: boolean; fournisseur?: FournisseurCle };
const cheminCoffre = (compte: Compte) => `${compte.id}/gemini`;
const contexteCoffre = (compte: Compte, images: boolean, fournisseur?: FournisseurCle) =>
  utf8.encode(`${cheminCoffre(compte)}:${images}${fournisseur === "openai" ? ":openai" : ""}`);
const cleChiffrement = (secret: string) => {
  const octets = Uint8Array.from(secret.match(/.{2}/g) ?? [], (paire) => parseInt(paire, 16));
  return crypto.subtle.importKey("raw", octets, "AES-GCM", false, ["encrypt", "decrypt"]);
};

export const etatCoffre = async (magasin: Store, compte: Compte) => {
  const coffre: Coffre | null = await magasin.get(cheminCoffre(compte), { type: "json" });
  return {
    gemini: !!coffre && coffre.fournisseur !== "openai",
    images: coffre?.images ?? false,
    fournisseurCle: coffre?.fournisseur,
  };
};

export const ecrireCoffre = async (
  magasin: Store, compte: Compte, secret: string, apiKey: string, images: boolean, fournisseur?: FournisseurCle,
) => {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const algorithme = { name: "AES-GCM", iv, additionalData: contexteCoffre(compte, images, fournisseur) };
  const chiffre = await crypto.subtle.encrypt(algorithme, await cleChiffrement(secret), utf8.encode(apiKey));
  await magasin.setJSON(cheminCoffre(compte), { iv: encoder64(iv), chiffre: encoder64(new Uint8Array(chiffre)), images, fournisseur });
};

export const effacerCoffre = (magasin: Store, compte: Compte) => magasin.delete(cheminCoffre(compte));

export const lireCoffre = async (magasin: Store, compte: Compte, secret: string) => {
  const coffre: Coffre | null = await magasin.get(cheminCoffre(compte), { type: "json" });
  if (!coffre) return null;
  const algorithme = {
    name: "AES-GCM",
    iv: decoder64(coffre.iv),
    additionalData: contexteCoffre(compte, coffre.images, coffre.fournisseur),
  };
  const clair = await crypto.subtle.decrypt(algorithme, await cleChiffrement(secret), decoder64(coffre.chiffre));
  return { apiKey: new TextDecoder().decode(clair), modeGratuit: !coffre.images, fournisseur: coffre.fournisseur ?? "gemini" };
};
