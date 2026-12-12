import type { FicheProjet } from "../../services/dataService.ts";
import { FORMAT_UUID } from "./compte.ts";

export type ManifesteProjet = { revision: string; parties: number; fiche: FicheProjet };
export type ProjetSupprime = { supprime: true };
export const FORMAT_REVISION = /^\d{13}-[0-9a-f-]{36}$/;
export const DUREE_TRANSFERT_MS = 30 * 60 * 1000;
export const FORMAT_PROJET = /^[a-z0-9-]{8,64}$/i;
export const cheminManifeste = (compte: string, projet: string) => `${compte}/projets/${projet}`;
export const dossierVersions = (compte: string, projet: string) => `${compte}/versions/${projet}/`;
export const revisionValide = (revision: string) => FORMAT_REVISION.test(revision) && FORMAT_UUID.test(revision.slice(14));
export const revisionRecente = (revision: string) => {
  const age = Date.now() - Number(revision.slice(0, 13));
  return revisionValide(revision) && age > -DUREE_TRANSFERT_MS && age < DUREE_TRANSFERT_MS;
};
