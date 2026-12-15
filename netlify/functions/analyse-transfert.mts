import type { Context } from "@netlify/functions";
import { MESSAGE_TRANSFERT_TROP_VOLUMINEUX, OCTETS_TRANSFERT_ANALYSE_MAX } from "../../services/limitesAnalyse.ts";
import { ErreurAccesGemini } from "../shared/acces-gemini.ts";
import {
  creerReferenceAnalyse, empreinteTransfertAnalyse, identifiantAnalyse, limiterAnalyses,
  lireAccesAnalyse, ouvrirTransfertsAnalyse, verifierDemandeAnalyse,
} from "../shared/analyse-transfert.ts";
import { ErreurCompte, jsonPrive, verifierOrigine } from "../shared/compte.ts";

export default async (req: Request, context: Context) => {
  if (req.method !== "POST") return jsonPrive({ error: "Méthode non autorisée." }, 405);

  try {
    verifierOrigine(req);
    const jobId = creerReferenceAnalyse();
    const identifiant = await identifiantAnalyse(req, jobId);
    await lireAccesAnalyse(req);
    await limiterAnalyses(context.ip || "inconnue");

    if (Number(req.headers.get("Content-Length")) > OCTETS_TRANSFERT_ANALYSE_MAX) {
      throw new ErreurCompte(413, MESSAGE_TRANSFERT_TROP_VOLUMINEUX);
    }
    const octets = await req.arrayBuffer();
    if (octets.byteLength > OCTETS_TRANSFERT_ANALYSE_MAX) {
      throw new ErreurCompte(413, MESSAGE_TRANSFERT_TROP_VOLUMINEUX);
    }
    let demande;
    try {
      demande = JSON.parse(new TextDecoder().decode(octets));
    } catch {
      throw new ErreurCompte(400, "Le transfert du manuscrit est illisible.");
    }
    const { tache = "recit", text } = demande ?? {};
    verifierDemandeAnalyse(tache, text);

    const empreinte = await empreinteTransfertAnalyse(req, jobId);
    await ouvrirTransfertsAnalyse().setJSON(identifiant, { demande, empreinte });
    return jsonPrive({ jobId }, 201);
  } catch (e) {
    if (e instanceof ErreurAccesGemini) return jsonPrive({ error: e.message, code: e.code }, e.status);
    if (e instanceof ErreurCompte) return jsonPrive({ error: e.message }, e.status);
    console.error("Échec du dépôt temporaire d’une analyse.");
    return jsonPrive({ error: "Le manuscrit n’a pas pu être transféré. Réessayez dans un instant." }, 503);
  }
};
