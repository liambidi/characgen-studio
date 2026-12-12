import type { ManifesteProjet } from "../netlify/shared/projets-compte";
import { enteteCompte, requetePrivee } from "./compteService";
import { construireFiche, chargerProjet, enregistrerProjet, listerProjets, supprimerProjet, type ProjetEnregistre, type FicheProjet } from "./dataService";
import { MAX_PARTIES, OCTETS_PAR_PARTIE } from "./limitesCompte";

export const projetsLocaux = { listerProjets, chargerProjet, enregistrerProjet, supprimerProjet };

export const projetsDuCompte = (compteId: string): typeof projetsLocaux & {
  copierProjetLocal: (id: string, projet: ProjetEnregistre) => Promise<boolean>;
} => {
  const headers = enteteCompte(compteId);
  const etats = new Map<string, ManifesteProjet | null>();
  const tentatives = new Map<string, string>();
  const url = (id: string, revision?: string, partie?: number) => {
    const params = new URLSearchParams({ id });
    if (revision !== undefined) params.set("revision", revision);
    if (partie !== undefined) params.set("partie", String(partie));
    return `/api/projets-compte?${params}`;
  };
  const lireManifeste = async (id: string): Promise<ManifesteProjet | null> =>
    (await requetePrivee(url(id), { headers })).json();

  const ecrireProjet = async (id: string, projet: ProjetEnregistre, ancien: ManifesteProjet | null) => {
    const source = new Blob([JSON.stringify(projet)]);
    const flux = source.stream().pipeThrough(new CompressionStream("gzip"));
    const blob = await new Response(flux).blob();
    const parties = Math.ceil(blob.size / OCTETS_PAR_PARTIE);
    if (parties > MAX_PARTIES) throw new Error("Ce récit dépasse la limite de 96 Mio compressés. Vous pouvez l’exporter depuis le menu Sauvegarder.");
    const revision = `${Date.now()}-${crypto.randomUUID()}`;

    for (let debut = 0; debut < parties; debut += 3) {
      const numeros = Array.from({ length: Math.min(3, parties - debut) }, (_, i) => debut + i);
      await Promise.all(numeros.map((i) => requetePrivee(url(id, revision, i), {
        method: "PUT",
        headers: { ...headers, "Content-Type": "application/octet-stream" },
        body: blob.slice(i * OCTETS_PAR_PARTIE, (i + 1) * OCTETS_PAR_PARTIE),
      })));
    }

    const fiche = await construireFiche(id, projet, ancien?.fiche);
    if (fiche.apercu && fiche.apercu.length > 150_000) delete fiche.apercu;
    tentatives.set(id, revision);
    const manifeste = await (await requetePrivee(url(id, revision), {
      method: "PUT",
      headers: { ...headers, "Content-Type": "application/json", "X-CharacGen-Version": ancien?.revision ?? "nouveau" },
      body: JSON.stringify({ parties, fiche }),
    })).json();
    etats.set(id, manifeste);
    tentatives.delete(id);
  };

  return {
    listerProjets: async () => (await requetePrivee("/api/projets-compte", { headers })).json(),
    chargerProjet: async (id) => {
      const manifeste = await lireManifeste(id);
      if (!manifeste) return null;
      const morceaux: ArrayBuffer[] = [];
      for (let debut = 0; debut < manifeste.parties; debut += 3) {
        const numeros = Array.from({ length: Math.min(3, manifeste.parties - debut) }, (_, i) => debut + i);
        morceaux.push(...await Promise.all(numeros.map(async (i) =>
          (await requetePrivee(url(id, manifeste.revision, i), { headers })).arrayBuffer())));
      }
      const flux = new Blob(morceaux).stream().pipeThrough(new DecompressionStream("gzip"));
      const projet: ProjetEnregistre = await new Response(flux).json();
      etats.set(id, manifeste);
      return projet;
    },
    enregistrerProjet: async (id, projet) => {
      let ancien = etats.get(id) ?? null;
      if (tentatives.has(id)) {
        const distant = await lireManifeste(id);
        if (distant?.revision === tentatives.get(id)) {
          ancien = distant;
          etats.set(id, distant);
        }
        tentatives.delete(id);
      }
      await ecrireProjet(id, { ...projet, misAJourLe: Date.now() }, ancien);
    },
    supprimerProjet: async (id) => {
      const ancien = await lireManifeste(id);
      if (!ancien) return;
      await requetePrivee(url(id), { method: "DELETE", headers: { ...headers, "X-CharacGen-Version": ancien.revision } });
      etats.delete(id);
    },
    copierProjetLocal: async (id, projet) => {
      if (await lireManifeste(id)) return false;
      await ecrireProjet(id, projet, null);
      return true;
    },
  };
};
