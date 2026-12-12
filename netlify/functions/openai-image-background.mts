import { getStore } from "@netlify/blobs";
import { ErreurAccesGemini } from "../shared/acces-gemini.ts";
import { empreinteAccesOpenAI, exigerAccesOpenAI } from "../shared/acces-openai.ts";
import { MAGASIN_ANALYSES } from "../shared/analyse.ts";
import { FORMAT_UUID } from "../shared/compte.ts";
import { genererImageOpenAI, type DemandeImageOpenAI } from "../shared/openai.ts";

type Travail = { etat: string; demande?: DemandeImageOpenAI; maj: number; empreinte?: string };
const MAX_AGE_DEMANDE_MS = 5 * 60_000;
const travauxEnCours = new Set<string>();

export default async (req: Request) => {
  if (req.method !== "POST") return;
  const corps = await req.json().catch(() => null);
  if (typeof corps?.jobId !== "string" || !FORMAT_UUID.test(corps.jobId)) return;

  const acces = await exigerAccesOpenAI(req, (nom) => process.env[nom], getStore).catch(() => null);
  if (!acces) return;
  const magasin = getStore({ name: MAGASIN_ANALYSES, consistency: "strong" });
  const id = acces.compteId ? `${acces.compteId}/${corps.jobId}` : corps.jobId;
  const entree = await magasin.getWithMetadata(id, { type: "json" });
  const travail: Travail | null = entree?.data ?? null;
  if (!travail?.demande || travail.etat !== "image-en-attente" || Date.now() - travail.maj > MAX_AGE_DEMANDE_MS) return;
  // Les travaux de l’accès serveur en cours de déploiement peuvent précéder cette liaison.
  if (travail.empreinte === undefined) {
    if (!acces.compteId || req.headers.get("Authorization") !== "OpenAI") return;
  } else if (travail.empreinte !== await empreinteAccesOpenAI(corps.jobId, acces.apiKey)) return;

  // Le cache local de Netlify Dev simule l’ETag avec des opérations disque séparées.
  if (travauxEnCours.has(id)) return;
  travauxEnCours.add(id);
  try {
    const verrou = await magasin.setJSON(id, { etat: "encours", maj: Date.now() }, { onlyIfMatch: entree!.etag });
    if (!verrou.modified) return;
    try {
      const resultat = await genererImageOpenAI(acces.apiKey, travail.demande, acces.compteId);
      await magasin.setJSON(id, { etat: "termine", resultat, maj: Date.now() });
    } catch (e) {
      const message = e instanceof ErreurAccesGemini ? e.message : "La génération OpenAI n’a pas abouti.";
      const code = e instanceof ErreurAccesGemini ? e.code : "openai_erreur";
      await magasin.setJSON(id, { etat: "erreur", message, code, maj: Date.now() });
    }
  } finally {
    travauxEnCours.delete(id);
  }
};
