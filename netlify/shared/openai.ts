import { ErreurAccesGemini } from "./acces-gemini.ts";
import { lireUsageFournisseur, type UsageFournisseur } from "./mesures-travaux.ts";

export const MODELE_TEXTE_OPENAI = "gpt-6.1-terra";
export const MODELE_IMAGE_OPENAI = "gpt-image-2.6-flare";

type Partie = { text?: string; inlineData?: { data: string; mimeType: string } };
type Historique = { role?: string; parts?: Partie[] };
type Schema = { type: string; properties?: Record<string, Schema>; required?: string[]; items?: Schema; enum?: string[] };
type Demande = { contents: string | { parts: Partie[] }; config?: { maxOutputTokens?: number; responseSchema?: Schema } };
type Format = { imageSize?: string; aspectRatio?: string };
export type DemandeImageOpenAI = { contents: { parts: Partie[] }; config?: { imageConfig?: Format } };

const erreurOpenAI = (status: number, code: string, contexte: "texte" | "image" | "verification") => {
  if (code === "insufficient_quota" || code === "billing_hard_limit_reached") {
    return new ErreurAccesGemini("openai_quota", "Le crédit ou le plafond de facturation du projet OpenAI est atteint.", 429);
  }
  if (status === 429) return new ErreurAccesGemini("openai_debit", "La limite de requêtes OpenAI est atteinte. Réessayez dans une minute.", 429);
  if (status === 401) return new ErreurAccesGemini("openai_cle", "OpenAI a refusé cette clé API.", 401);
  if (status === 403 || status === 404) {
    const operation = contexte === "image" ? "le modèle d’illustration" : contexte === "texte" ? "le modèle de texte" : "la vérification des modèles";
    return new ErreurAccesGemini("openai_permissions", `Le projet OpenAI n’autorise pas ${operation}. Vérifiez les permissions de la clé et du projet.`, 403);
  }
  if (["content_policy_violation", "moderation_blocked", "content_filter"].includes(code)) {
    return new ErreurAccesGemini("openai_contenu", "OpenAI a refusé ce contenu. Reformulez la demande.", 422);
  }
  if (status === 413 || code === "context_length_exceeded") {
    return new ErreurAccesGemini("openai_volume", "La demande est trop volumineuse pour OpenAI.", 413);
  }
  return new ErreurAccesGemini("openai_erreur", "OpenAI n’a pas pu traiter cette demande.", status >= 500 ? 502 : 400);
};

async function requeteOpenAI(apiKey: string, chemin: string, contexte: "texte" | "image" | "verification", donnees?: FormData | object) {
  const formulaire = donnees instanceof FormData;
  let reponse: Response;
  try {
    reponse = await fetch(`https://api.openai.com/v1${chemin}`, {
      method: donnees ? "POST" : "GET",
      redirect: "error",
      headers: { Authorization: `Bearer ${apiKey}`, ...(donnees && !formulaire ? { "Content-Type": "application/json" } : {}) },
      body: donnees && (formulaire ? donnees : JSON.stringify(donnees)),
      signal: AbortSignal.timeout(contexte === "image" ? 4 * 60_000 : contexte === "texte" ? 80_000 : 10_000),
    });
  } catch {
    throw new ErreurAccesGemini("openai_reseau", "Le service OpenAI est injoignable ou a mis trop de temps à répondre.", 504);
  }
  const corps = await reponse.json().catch(() => null);
  if (!reponse.ok) throw erreurOpenAI(reponse.status, corps?.error?.code, contexte);
  if (!corps) throw new ErreurAccesGemini("openai_reponse", "La réponse d’OpenAI est illisible.", 502);
  return corps;
}

export async function verifierModelesOpenAI(apiKey: string) {
  await Promise.all([MODELE_TEXTE_OPENAI, MODELE_IMAGE_OPENAI].map((modele) =>
    requeteOpenAI(apiKey, `/models/${modele}`, "verification")));
  return true;
}

// Le schéma strict d’OpenAI exige tous les champs. Un champ optionnel reçoit
// null, puis disparaît du résultat pour conserver le contrat de CharacGen.
function schemaOpenAI(schema: Schema): object {
  const type = schema.type.toLowerCase();
  if (schema.properties) {
    const entries = Object.entries(schema.properties);
    return {
      type, additionalProperties: false, required: Object.keys(schema.properties),
      properties: Object.fromEntries(entries.map(([nom, proprete]) => {
        const definition = schemaOpenAI(proprete);
        return [nom, schema.required?.includes(nom) ? definition : { anyOf: [definition, { type: "null" }] }];
      })),
    };
  }
  return { type, ...(schema.items && { items: schemaOpenAI(schema.items) }), ...(schema.enum && { enum: schema.enum }) };
}

function contenuOpenAI(parties: Partie[]) {
  return parties.flatMap<Record<string, string>>((partie) => {
    if (typeof partie.text === "string" && partie.text) return [{ type: "input_text", text: partie.text }];
    if (partie.inlineData) {
      const { mimeType, data } = partie.inlineData;
      return [{ type: "input_image", image_url: `data:${mimeType};base64,${data}`, detail: "auto" }];
    }
    return [];
  });
}

export async function genererTexteOpenAI(
  apiKey: string, demande: Demande, identifiant?: string,
  options: { instructions?: string; historique?: Historique[]; rapide?: boolean; usage?: (usage?: UsageFournisseur) => void } = {},
) {
  const parties = typeof demande.contents === "string" ? [{ text: demande.contents }] : demande.contents.parts;
  const input = (options.historique ?? []).map(({ role, parts }) => ({
    role: role === "model" ? "assistant" : "user",
    content: role === "model" ? (parts ?? []).map(({ text }) => text ?? "").join("\n") : contenuOpenAI(parts ?? []),
  })).filter(({ content }) => !!content.length);
  input.push({ role: "user", content: contenuOpenAI(parties) });
  const schema = demande.config?.responseSchema;
  const reponse = await requeteOpenAI(apiKey, "/responses", "texte", {
    model: MODELE_TEXTE_OPENAI, input, store: false, safety_identifier: identifiant,
    reasoning: { effort: options.rapide ? "none" : "low" },
    max_output_tokens: demande.config?.maxOutputTokens ?? 4096,
    ...(options.instructions && { instructions: options.instructions }),
    ...(schema && { text: { format: { type: "json_schema", name: "characgen", strict: true, schema: schemaOpenAI(schema) } } }),
  });
  options.usage?.(lireUsageFournisseur(reponse.usage));
  const blocs = (reponse.output ?? []).filter((item: any) => item.type === "message").flatMap((item: any) => item.content ?? []);
  if (blocs.some((bloc: any) => bloc.type === "refusal") || reponse.incomplete_details?.reason === "content_filter") {
    throw erreurOpenAI(422, "content_filter", "texte");
  }
  const texte = blocs.filter((bloc: any) => bloc.type === "output_text" && typeof bloc.text === "string")
    .map((bloc: any) => bloc.text).join("");
  if (!texte.trim() || reponse.status !== "completed") {
    throw new ErreurAccesGemini("openai_incomplet", "OpenAI a renvoyé un résultat incomplet.", 502);
  }
  if (!schema) return { text: texte };
  try {
    return { text: JSON.stringify(JSON.parse(texte, (_nom, valeur) => valeur === null ? undefined : valeur)) };
  } catch {
    throw new ErreurAccesGemini("openai_json", "OpenAI a renvoyé une fiche illisible.", 502);
  }
}

export function tailleImageOpenAI(config?: Format) {
  const format = /^(\d{1,2}):(\d{1,2})$/.exec(config?.aspectRatio ?? "");
  const largeur = Number(format?.[1] ?? 1);
  const hauteur = Number(format?.[2] ?? 1);
  const ratio = largeur / hauteur;
  const cible = config?.imageSize === "4K" ? 3840 : config?.imageSize === "2K" ? 2048 : 1536;
  if (!Number.isFinite(ratio) || ratio < 1 / 3 || ratio > 3) return tailleImageOpenAI({ ...config, aspectRatio: "1:1" });
  let a = largeur;
  let b = hauteur;
  while (b) [a, b] = [b, a % b];
  const unitesLargeur = largeur / a;
  const unitesHauteur = hauteur / a;
  const echelle = 16 * Math.floor(Math.min(
    cible / Math.max(unitesLargeur, unitesHauteur),
    Math.sqrt(8_294_400 / (unitesLargeur * unitesHauteur)),
  ) / 16);
  if (echelle ** 2 * unitesLargeur * unitesHauteur < 655_360) {
    return tailleImageOpenAI({ ...config, aspectRatio: "1:1" });
  }
  return `${echelle * unitesLargeur}x${echelle * unitesHauteur}`;
}

export async function genererImageOpenAI(
  apiKey: string, demande: DemandeImageOpenAI, identifiant?: string, usage?: (usage?: UsageFournisseur) => void,
) {
  const parties = demande.contents.parts;
  const prompt = parties.map(({ text }) => text ?? "").filter(Boolean).join("\n\n");
  const references = parties.flatMap(({ inlineData }) => inlineData ? [inlineData] : []);
  const options = {
    model: MODELE_IMAGE_OPENAI, prompt, size: tailleImageOpenAI(demande.config?.imageConfig),
    quality: "medium", output_format: "jpeg", output_compression: 88, ...(identifiant && { safety_identifier: identifiant }),
  };
  let reponse;
  if (references.length) {
    const formulaire = new FormData();
    for (const [nom, valeur] of Object.entries(options)) formulaire.append(nom, String(valeur));
    for (const { data, mimeType } of references) {
      if (!/^image\/(png|jpe?g|webp)$/.test(mimeType)) {
        throw new ErreurAccesGemini("openai_image", "Pour une référence OpenAI, choisissez une image PNG, JPEG ou WebP.", 400);
      }
      const octets = Uint8Array.from(atob(data), (caractere) => caractere.charCodeAt(0));
      formulaire.append("image[]", new Blob([octets], { type: mimeType }), `reference.${mimeType.split("/")[1]}`);
    }
    reponse = await requeteOpenAI(apiKey, "/images/edits", "image", formulaire);
  } else {
    reponse = await requeteOpenAI(apiKey, "/images/generations", "image", options);
  }
  usage?.(lireUsageFournisseur(reponse.usage));
  const image = reponse.data?.[0]?.b64_json;
  if (typeof image !== "string" || !image || image.length > 4_000_000) {
    throw new ErreurAccesGemini("openai_image", "L’illustration est absente ou dépasse la taille que CharacGen peut recevoir.", 502);
  }
  return `data:image/jpeg;base64,${image}`;
}
