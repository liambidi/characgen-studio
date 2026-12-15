import { ecrireValeur, relireValeur, supprimerValeur } from "./dataService";

export type SuiviImage = { id: string; empreinte: string; creeLe: number; envoiConfirme: boolean };
export type SuiviImageOptions = {
  cle: string;
  reprise?: boolean;
  conserverEntrees?: boolean;
  sauvegarder: (url: string) => Promise<void>;
};

export const cleSuiviImage = (compte: string | undefined, projet: string, type: string, id: string) =>
  `image:${compte ?? "local"}:${projet}:${type}:${id}`;

export const lireSuiviImage = (cle: string) => relireValeur<SuiviImage>(cle);
export const ecrireSuiviImage = (cle: string, suivi: SuiviImage) => ecrireValeur(cle, suivi);
export const effacerSuiviImage = (cle: string) => supprimerValeur(cle);
export const lireApercuRetouche = (cle: string) => relireValeur<string>(`${cle}:apercu`);
export const sauvegarderApercuRetouche = (cle: string, url: string) => ecrireValeur(`${cle}:apercu`, url);
export const effacerApercuRetouche = (cle: string) => supprimerValeur(`${cle}:apercu`);
