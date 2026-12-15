export type TacheLongue =
  | "recit"
  | "scenes"
  | "scenesManquantes"
  | "relectureScene"
  | "personnagesManquants"
  | "decorsManquants"
  | "relecturePersonnage";

export type SuiviAnalyse = {
  jobId: string;
  tache: TacheLongue;
  lanceLe: number;
  cible?: { id: string; empreinte: string };
  remplacement?: boolean;
  debutSuite?: number;
  arretDemande?: boolean;
};

export type DemandeAnalyse = Record<string, unknown> & { tache: TacheLongue; text: string };

export type EtatAnalyse =
  | { etat: "attente" }
  | { etat: "encours"; etape?: string; partiel?: { scenes: any[] } }
  | { etat: "arret-demande" }
  | { etat: "arrete"; interruption: "avant-demarrage" | "en-cours"; partiel?: { scenes: any[] } }
  | { etat: "termine"; resultat: any; partiel?: { scenes: any[] } }
  | { etat: "erreur"; message?: string; code?: string; partiel?: { scenes: any[] } }
  | { etat: "indisponible" }
  | { etat: "expire"; arretDemande: boolean; partiel?: { scenes: any[] } };

export type FinAnalyse = Extract<EtatAnalyse, { etat: "arrete" | "termine" | "erreur" | "expire" | "indisponible" }>;

export const empreinteAnalyse = async (contenu: unknown) =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(contenu)))),
    (octet) => octet.toString(16).padStart(2, "0")).join("");
