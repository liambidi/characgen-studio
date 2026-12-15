export type UsageFournisseur = { entree?: number; sortie?: number };

export const lireUsageFournisseur = (usage: unknown): UsageFournisseur | undefined => {
  const u = usage as Record<string, unknown> | null;
  const nombre = (v: unknown) => typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : undefined;
  const entree = nombre(u?.input_tokens ?? u?.promptTokenCount);
  const sortie = nombre(u?.output_tokens ?? u?.candidatesTokenCount);
  if (entree !== undefined || sortie !== undefined) return { entree, sortie };
};

type MesureTravail = {
  operation: string;
  fournisseur?: "openai" | "gemini";
  etat: "debut" | "termine" | "erreur" | "arrete";
  dureeMs?: number;
  octets?: number;
  appels?: number;
  resolution?: string;
  cause?: string;
  modele?: string;
  usage?: UsageFournisseur;
};

export const noterTravail = (mesure: MesureTravail) => {
  console.info(JSON.stringify({ evenement: "characgen.travail", ...mesure }));
};
