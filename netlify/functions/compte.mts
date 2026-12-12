import { getStore } from "@netlify/blobs";
import type { Context } from "@netlify/functions";
import { cleOpenAICompte, formatCleOpenAIValide } from "../shared/acces-openai.ts";
import { ErreurAccesGemini, formatCleGeminiValide } from "../shared/acces-gemini.ts";
import { verifierModelesOpenAI } from "../shared/openai.ts";
import {
  cookieDeconnexion, creerSession, detruireSession, effacerCoffre, ecrireCoffre, ErreurCompte,
  etatCoffre, exigerSession, FORMAT_UUID, jsonPrive, lireSession,
  ouvrirDonneesCompte, revoquerSessions, verifierOrigine, type Compte,
} from "../shared/compte.ts";

type ParametresIdentite = { email?: string; password?: string; token?: string; type?: string };

const estLocal = (url: URL) => ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);

function urlIdentite(context: Context) {
  if (process.env.CHARACGEN_IDENTITY_URL) return process.env.CHARACGEN_IDENTITY_URL;
  const origine = context.site?.url || process.env.URL;
  if (!origine) return;
  const url = new URL("/.netlify/identity", origine);
  if (url.protocol === "http:" && !estLocal(url)) url.protocol = "https:";
  return url.href;
}

const appelerIdentite = async (base: string | undefined, chemin: string, method: string, data?: ParametresIdentite | URLSearchParams, jwt?: string) => {
  if (!base) throw new ErreurCompte(503, "Netlify Identity reste à configurer sur ce serveur.");
  const url = new URL(base);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && estLocal(url))) {
    throw new ErreurCompte(503, "L’adresse de Netlify Identity doit utiliser HTTPS.");
  }
  const formulaire = data instanceof URLSearchParams;
  let reponse: Response;
  try {
    reponse = await fetch(`${base.replace(/\/$/, "")}${chemin}`, {
      method,
      redirect: "error",
      cache: "no-store",
      headers: {
        ...(data ? { "Content-Type": formulaire ? "application/x-www-form-urlencoded" : "application/json" } : {}),
        ...(jwt ? { Authorization: `Bearer ${jwt}` } : {}),
      },
      body: data && (formulaire ? data.toString() : JSON.stringify(data)),
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new ErreurCompte(503, "Le serveur de connexion Netlify Identity est injoignable. Réessayez dans quelques instants.");
  }
  const type = reponse.headers.get("Content-Type") ?? "";
  if (type.includes("text/html") || (reponse.status === 404 && !type.includes("json"))) {
    throw new ErreurCompte(503, "La création de comptes attend l’activation de Netlify Identity sur ce site.");
  }
  if (reponse.status === 429 && chemin !== "/recover") {
    throw new ErreurCompte(429, "Trop de tentatives. Réessayez dans quelques minutes.");
  }
  if (reponse.status >= 500) throw new ErreurCompte(503, "Netlify Identity est momentanément indisponible. Réessayez dans quelques instants.");
  return reponse;
};

const lireUtilisateurIdentite = async (base: string | undefined, jwt: string): Promise<Compte> => {
  const reponse = await appelerIdentite(base, "/user", "GET", undefined, jwt);
  const utilisateur = reponse.ok ? await reponse.json() : null;
  if (!FORMAT_UUID.test(utilisateur?.id ?? "") || typeof utilisateur?.email !== "string" || !utilisateur.confirmed_at) {
    throw new ErreurCompte(401, "Ce compte doit être confirmé par e-mail.");
  }
  return { id: utilisateur.id, email: utilisateur.email };
};

const extraireJeton = async (reponse: Response) => {
  const { access_token } = await reponse.json();
  if (typeof access_token !== "string") throw new ErreurCompte(503, "La session Netlify Identity est indisponible.");
  return access_token;
};

const echec = (erreur: unknown) => erreur instanceof ErreurCompte || erreur instanceof ErreurAccesGemini
  ? jsonPrive({ error: erreur.message }, erreur.status)
  : jsonPrive({ error: "Le service de compte est momentanément indisponible." }, 503);

const etatAcces = async (magasin: ReturnType<typeof getStore>, compte: Compte) => ({
  ...await etatCoffre(magasin, compte),
  openai: Boolean(cleOpenAICompte(compte, (nom) => process.env[nom])),
});

export default async (req: Request, context: Context) => {
  try {
    if (req.method !== "GET" && req.method !== "POST") return jsonPrive({ error: "Méthode non autorisée." }, 405);
    if (req.method === "POST") verifierOrigine(req);
    const secret = process.env.CHARACGEN_ACCOUNT_SECRET;
    const magasin = ouvrirDonneesCompte(getStore, secret);
    if (req.method === "GET") {
      const compte = await lireSession(req, magasin);
      return jsonPrive({ compte, ...(compte && await etatAcces(magasin, compte)) });
    }

    if (Number(req.headers.get("Content-Length")) > 8192) return jsonPrive({ error: "Requête trop volumineuse." }, 413);
    const texte = await req.text();
    if (texte.length > 8192) return jsonPrive({ error: "Requête trop volumineuse." }, 413);
    let corps;
    try { corps = JSON.parse(texte); }
    catch { throw new ErreurCompte(400, "Requête illisible."); }
    if (!corps || typeof corps !== "object") return jsonPrive({ error: "Requête illisible." }, 400);
    const { action, motDePasse, token, images, cle, fournisseur } = corps;
    const email = typeof corps.email === "string" ? corps.email.trim() : "";
    const identite = urlIdentite(context);

    if (action === "deconnexion") {
      const session = await lireSession(req, magasin);
      if (session && session.id !== req.headers.get("X-CharacGen-Compte")) {
        throw new ErreurCompte(409, "Un autre compte est actif dans ce navigateur. Actualisez cet onglet.");
      }
      await detruireSession(req, magasin);
      return jsonPrive({ compte: null }, 200, cookieDeconnexion());
    }
    if (action === "enregistrer-cle" || action === "supprimer-cle") {
      const compte = await exigerSession(req, magasin);
      if (action === "supprimer-cle") {
        await effacerCoffre(magasin, compte);
      } else if (fournisseur === "openai") {
        if (!formatCleOpenAIValide(cle)) throw new ErreurCompte(400, "Vérifiez la clé API copiée depuis OpenAI.");
        if (images !== true) throw new ErreurCompte(400, "Autorisez les appels payants pour utiliser OpenAI.");
        await verifierModelesOpenAI(cle);
        await ecrireCoffre(magasin, compte, secret!, cle, true, fournisseur);
      } else {
        if (fournisseur !== undefined && fournisseur !== "gemini") throw new ErreurCompte(400, "Fournisseur d’IA inconnu.");
        if (!formatCleGeminiValide(cle)) throw new ErreurCompte(400, "Vérifiez la clé copiée depuis Google AI Studio.");
        await ecrireCoffre(magasin, compte, secret!, cle, images === true, fournisseur);
      }
      return jsonPrive({ compte, ...await etatAcces(magasin, compte) });
    }

    if (["inscription", "connexion", "recuperation"].includes(action)) {
      if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new ErreurCompte(400, "Saisissez une adresse e-mail valide.");
      }
    }
    if (["inscription", "connexion", "nouveau-mot-de-passe"].includes(action)) {
      const minimum = action === "connexion" ? 1 : 12;
      if (typeof motDePasse !== "string" || motDePasse.length < minimum || new TextEncoder().encode(motDePasse).length > 72) {
        throw new ErreurCompte(400, "Saisissez un mot de passe de 12 caractères minimum et de 72 octets maximum.");
      }
    }
    if (action === "inscription" || action === "recuperation") {
      const inscription = action === "inscription";
      const reponse = await appelerIdentite(identite, inscription ? "/signup" : "/recover", "POST", {
        email,
        ...(inscription ? { password: motDePasse } : {}),
      });
      // Le fournisseur peut limiter les envois pour une adresse déjà connue.
      if (!inscription && reponse.status === 429) return jsonPrive({ ok: true });
      if (!reponse.ok) {
        const detail = await reponse.json().catch(() => null);
        const code = String(detail?.error_code ?? detail?.code ?? "");
        const message = String(detail?.msg ?? detail?.message ?? detail?.error_description ?? "");
        if (inscription && (code === "signup_disabled" || /signup.*(disabled|closed)|sign.?ups? (?:are )?not allowed|invite.only/i.test(message))) {
          throw new ErreurCompte(403, "Les inscriptions ne sont pas ouvertes sur ce site.");
        }
        // Une réponse indistinguable pour une adresse existante préserve la confidentialité.
        const adresseConnue = ["email_exists", "user_already_exists", "user_not_found"].includes(code)
          || /already (?:been )?(?:registered|exists)|user not found/i.test(message);
        if (!adresseConnue) throw new ErreurCompte(400, inscription
          ? "L’inscription a été refusée. Vérifiez l’adresse et choisissez un mot de passe de 12 caractères ou plus."
          : "L’envoi du lien a échoué. Vérifiez l’adresse ou réessayez plus tard.");
      }
      return jsonPrive({ ok: true });
    }

    let compte: Compte;
    if (action === "connexion") {
      const reponse = await appelerIdentite(identite, "/token", "POST", new URLSearchParams({
        grant_type: "password", username: email, password: motDePasse,
      }));
      if (!reponse.ok) throw new ErreurCompte(401, "Identifiants incorrects ou adresse e-mail à confirmer.");
      compte = await lireUtilisateurIdentite(identite, await extraireJeton(reponse));
      if (corps.idAttendu && compte.id !== corps.idAttendu) {
        throw new ErreurCompte(403, "Reconnectez-vous au compte auquel appartient ce récit.");
      }
    } else if (action === "confirmation" || action === "nouveau-mot-de-passe") {
      if (typeof token !== "string" || !/^[A-Za-z0-9._~+\/=-]{8,512}$/.test(token)) {
        throw new ErreurCompte(400, "Ce lien est invalide ou a expiré.");
      }
      const recuperation = action === "nouveau-mot-de-passe";
      const reponse = await appelerIdentite(identite, "/verify", "POST", { type: recuperation ? "recovery" : "signup", token });
      if (!reponse.ok) throw new ErreurCompte(400, "Ce lien est invalide ou a expiré.");
      const jwt = await extraireJeton(reponse);
      compte = await lireUtilisateurIdentite(identite, jwt);
      if (recuperation) {
        const modification = await appelerIdentite(identite, "/user", "PUT", { password: motDePasse }, jwt);
        if (!modification.ok) throw new ErreurCompte(400, "Demandez un nouveau lien de réinitialisation pour réessayer.");
        await revoquerSessions(magasin, compte);
        await detruireSession(req, magasin);
        return jsonPrive({ ok: true, compte: null }, 200, cookieDeconnexion());
      }
      // L’ouverture de session reste une action explicite après confirmation.
      return jsonPrive({ ok: true });
    } else {
      return jsonPrive({ error: "Action inconnue." }, 400);
    }

    const etat = await etatAcces(magasin, compte);
    return jsonPrive({ compte, ...etat }, 200, await creerSession(req, magasin, compte));
  } catch (erreur) {
    return echec(erreur);
  }
};

export const config = {
  path: "/api/compte",
  rateLimit: { action: "rate_limit", aggregateBy: ["ip", "domain"], windowSize: 60, windowLimit: 30 },
};
