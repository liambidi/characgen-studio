import { getStore } from "@netlify/blobs";
import { ErreurAccesGemini } from "../shared/acces-gemini.ts";
import { exigerAccesOpenAI } from "../shared/acces-openai.ts";
import { MAGASIN_ANALYSES } from "../shared/analyse.ts";
import { FORMAT_UUID } from "../shared/compte.ts";
import { genererImageOpenAI, type DemandeImageOpenAI } from "../shared/openai.ts";

type Travail = { etat: string; demande?: DemandeImageOpenAI; maj: number };
const MAX_AGE_DEMANDE_MS = 5 * 60_000;

export default async (req: Request) => {
  if (req.method !== "POST") return;
  const corps = await req.json().catch(() => null);
  if (typeof corps?.jobId !== "string" || !FORMAT_UUID.test(corps.jobId)) return;

  const acces = await exigerAccesOpenAI(req, (nom) => process.env[nom], getStore).catch(() => null);
  if (!acces) return;
  const magasin = getStore({ name: MAGASIN_ANALYSES, consistency: "strong" });
  const id = `${acces.compte.id}/${corps.jobId}`;
  const entree = await magasin.getWithMetadata(id, { type: "json" });
  const travail: Travail | null = entree?.data ?? null;
  if (!travail?.demande || travail.etat !== "image-en-attente" || Date.now() - travail.maj > MAX_AGE_DEMANDE_MS) return;

  const verrou = await magasin.setJSON(id, { etat: "encours", maj: Date.now() }, { onlyIfMatch: entree!.etag });
  if (!verrou.modified) return;
  try {
    const resultat = await genererImageOpenAI(acces.apiKey, travail.demande, acces.compte.id);
    await magasin.setJSON(id, { etat: "termine", resultat, maj: Date.now() });
  } catch (e) {
    const message = e instanceof ErreurAccesGemini ? e.message : "La génération OpenAI n’a pas abouti.";
    const code = e instanceof ErreurAccesGemini ? e.code : "openai_erreur";
    await magasin.setJSON(id, { etat: "erreur", message, code, maj: Date.now() });
  }
};
