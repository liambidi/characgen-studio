import type { ImageProjet, ManifesteProjet } from "../netlify/shared/projets-compte";
import { enteteCompte, ErreurServiceCompte, requetePrivee } from "./compteService";
import { construireFiche, chargerProjet, enregistrerProjet, listerProjets, supprimerProjet, type ProjetEnregistre, type FicheProjet } from "./dataService";
import { MAX_PARTIES, OCTETS_PAR_PARTIE } from "./limitesCompte";
import { t } from './langue.ts';

export const projetsLocaux = { listerProjets, chargerProjet, enregistrerProjet, supprimerProjet };

export class ConflitProjetCompte extends Error {}

const PREFIXE_IMAGE = "characgen-image:";
const formatImage = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const memoriserEmpreintes = () => {
  const empreintes = new Map<string, Promise<string>>();
  return (image: string) => {
    let empreinte = empreintes.get(image);
    if (!empreinte) {
      empreinte = crypto.subtle.digest("SHA-256", new TextEncoder().encode(image))
        .then((digest) => Array.from(new Uint8Array(digest), (octet) => octet.toString(16).padStart(2, "0")).join(""));
      // Évite de recalculer la même empreinte à chaque édition de texte.
      if (empreintes.size >= 24) empreintes.delete(empreintes.keys().next().value!);
      empreintes.set(image, empreinte);
    }
    return empreinte;
  };
};

const parGroupes = async <T>(nombre: number, traiter: (indice: number) => Promise<T>) => {
  const resultats: T[] = [];
  for (let debut = 0; debut < nombre; debut += 3) {
    resultats.push(...await Promise.all(Array.from({ length: Math.min(3, nombre - debut) },
      (_, i) => traiter(debut + i))));
  }
  return resultats;
};

export const projetsDuCompte = (compteId: string): typeof projetsLocaux & {
  copierProjetLocal: (id: string, projet: ProjetEnregistre) => Promise<boolean>;
} => {
  const headers = enteteCompte(compteId);
  const identifierImage = memoriserEmpreintes();
  const etats = new Map<string, ManifesteProjet | null>();
  const tentatives = new Map<string, string>();
  const url = (id: string, revision?: string, partie?: number, image?: string) => {
    const params = new URLSearchParams({ id, format: "2" });
    if (revision !== undefined) params.set("revision", revision);
    if (partie !== undefined) params.set("partie", String(partie));
    if (image) params.set("image", image);
    return `/api/projets-compte?${params}`;
  };
  const lireManifeste = async (id: string): Promise<ManifesteProjet | null> =>
    (await requetePrivee(url(id), { headers })).json();

  const ecrireProjet = async (id: string, projet: ProjetEnregistre, ancien: ManifesteProjet | null) => {
    const images = new Map<string, string>();
    JSON.stringify(projet, (cle, valeur) => {
      if ((cle === "imageUrl" || cle === "imagePrecedente") && typeof valeur === "string" && formatImage.test(valeur)) images.set(valeur, "");
      return valeur;
    });
    for (const image of images.keys()) images.set(image, await identifierImage(image));
    const source = new Blob([JSON.stringify(projet, (cle, valeur) =>
      (cle === "imageUrl" || cle === "imagePrecedente") && images.has(valeur) ? PREFIXE_IMAGE + images.get(valeur) : valeur)]);
    const flux = source.stream().pipeThrough(new CompressionStream("gzip"));
    const blob = await new Response(flux).blob();
    const parties = Math.ceil(blob.size / OCTETS_PAR_PARTIE);
    const revision = `${Date.now()}-${crypto.randomUUID()}`;
    const ecrireParties = (contenu: Blob, nombre: number, image?: string) =>
      parGroupes(nombre, (i) => requetePrivee(url(id, revision, i, image), {
        method: "PUT",
        headers: { ...headers, "Content-Type": "application/octet-stream" },
        body: contenu.slice(i * OCTETS_PAR_PARTIE, (i + 1) * OCTETS_PAR_PARTIE),
      }));
    const references: Record<string, ImageProjet> = {};
    for (const [image, empreinte] of images) {
      const dejaPresente = ancien?.images?.[empreinte];
      if (dejaPresente) references[empreinte] = dejaPresente;
      else {
        const contenu = new Blob([image]);
        references[empreinte] = { revision, parties: Math.ceil(contenu.size / OCTETS_PAR_PARTIE), octets: contenu.size };
      }
    }
    if (blob.size + Object.values(references).reduce((total, image) => total + image.octets, 0) > MAX_PARTIES * OCTETS_PAR_PARTIE) {
      throw new Error(t("Ce récit dépasse la limite de stockage du compte. Vous pouvez l’exporter depuis le menu Sauvegarder."));
    }
    for (const [image, empreinte] of images) {
      if (references[empreinte].revision === revision) {
        await ecrireParties(new Blob([image]), references[empreinte].parties, empreinte);
      }
    }
    await ecrireParties(blob, parties);

    const fiche = await construireFiche(id, projet, ancien?.fiche);
    if (fiche.apercu && fiche.apercu.length > 150_000) delete fiche.apercu;
    tentatives.set(id, revision);
    const manifeste = await (await requetePrivee(url(id, revision), {
      method: "PUT",
      headers: { ...headers, "Content-Type": "application/json", "X-CharacGen-Version": ancien?.revision ?? "nouveau" },
      body: JSON.stringify({ parties, fiche, images: references }),
    })).json();
    etats.set(id, manifeste);
    tentatives.delete(id);
  };

  return {
    listerProjets: async () => (await requetePrivee("/api/projets-compte", { headers })).json(),
    chargerProjet: async (id) => {
      const manifeste = await lireManifeste(id);
      if (!manifeste) return null;
      const lireParties = (revision: string, parties: number, image?: string) =>
        parGroupes(parties, async (i) => (await requetePrivee(url(id, revision, i, image), { headers })).arrayBuffer());
      const morceaux = await lireParties(manifeste.revision, manifeste.parties);
      const images = new Map<string, string>();
      for (const [empreinte, ref] of Object.entries(manifeste.images ?? {})) {
        images.set(PREFIXE_IMAGE + empreinte, await new Blob(await lireParties(ref.revision, ref.parties, empreinte)).text());
      }
      const flux = new Blob(morceaux).stream().pipeThrough(new DecompressionStream("gzip"));
      const projet: ProjetEnregistre = JSON.parse(await new Response(flux).text(),
        (cle, valeur) => cle === "imageUrl" || cle === "imagePrecedente" ? images.get(valeur) ?? valeur : valeur);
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
      try {
        await ecrireProjet(id, { ...projet, misAJourLe: Date.now() }, ancien);
      } catch (e) {
        if (e instanceof ErreurServiceCompte && e.status === 409) {
          const distant = await lireManifeste(id);
          if (distant?.revision !== ancien?.revision) throw new ConflitProjetCompte(e.message);
        }
        throw e;
      }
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
