import type { Character, Environment } from '../types';
import { enteteCompte, requetePrivee } from './compteService';
import { optimiserReference } from './images';
import { t } from './langue';

export type StyleVisuel = { nom: string; imageUrl?: string };
export type SeedVisuelle =
  | { type: 'personnage'; fiche: Omit<Character, 'id' | 'status' | 'errorMessage'> }
  | { type: 'decor'; fiche: Omit<Environment, 'id' | 'status' | 'errorMessage'> }
  | { type: 'style'; nom: string; prompt: string; imageUrl?: string };
export type FicheSeed = { id: string; nom: string; type: SeedVisuelle['type']; creeLe: number };

export const seedsDuCompte = (compteId: string) => {
  const headers = enteteCompte(compteId);
  const chemin = '/api/seeds-compte';
  const item = (id: string) => `${chemin}?id=${encodeURIComponent(id)}`;
  return {
    lister: async (signal?: AbortSignal): Promise<FicheSeed[]> =>
      (await requetePrivee(chemin, { headers, signal })).json(),
    lire: async (id: string, signal?: AbortSignal): Promise<SeedVisuelle> =>
      (await requetePrivee(item(id), { headers, signal })).json(),
    enregistrer: async (seed: SeedVisuelle): Promise<FicheSeed> => {
      const source = seed.type === 'style' ? seed : seed.fiche;
      const imageUrl = source.imageUrl && await optimiserReference(source.imageUrl);
      if (imageUrl && imageUrl.length > 1_500_000) throw new Error(t("Cette image est trop volumineuse pour la bibliothèque."));
      const entree = seed.type === 'style' ? { ...seed, imageUrl } : { ...seed, fiche: { ...seed.fiche, imageUrl } };
      return (await requetePrivee(chemin, {
        method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(entree),
      })).json();
    },
    supprimer: async (id: string) => { await requetePrivee(item(id), { method: 'DELETE', headers }); },
  };
};
