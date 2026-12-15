import { getStore } from "@netlify/blobs";
import { MAGASIN_ANALYSES } from "./analyse.ts";

export const IDENTIFIANT_ANALYSE_VALIDE = /^[0-9a-f-]{16,64}$/i;
// Laisse une marge au démarrage et à la dernière écriture d'une fonction de 15 minutes.
export const DUREE_MAX_TRAVAIL_MS = 16 * 60_000;

export type TravailAnalyse = {
  analyse: true;
  etat: "encours" | "arret-demande" | "arrete" | "termine" | "erreur";
  debut: number;
  maj: number;
  etape?: string;
  partiel?: { scenes: any[] };
  resultat?: unknown;
  message?: string;
  code?: string;
  interruption?: "avant-demarrage" | "en-cours";
};

export const ouvrirTravauxAnalyse = () => getStore({ name: MAGASIN_ANALYSES, consistency: "strong" });

// La condition Blobs protège entre instances. On sérialise aussi dans une instance
// pour le serveur de développement, qui émule les écritures conditionnelles.
const ecritures = new Map<string, Promise<unknown>>();

export const modifierTravailAnalyse = async (
  magasin: ReturnType<typeof ouvrirTravauxAnalyse>,
  id: string,
  modifier: (etat: TravailAnalyse | null) => TravailAnalyse | undefined,
) => {
  const operation = (ecritures.get(id) ?? Promise.resolve()).catch(() => {}).then(async () => {
    for (let tentative = 0; tentative < 8; tentative++) {
      const entree = await magasin.getWithMetadata(id, { type: "json" });
      // Ce magasin contient aussi des travaux d'image et des analyses d'anciennes versions.
      if (entree && !entree.data?.analyse) return { etat: entree.data, modifie: false };
      const etat: TravailAnalyse | null = entree?.data ?? null;
      const suivant = modifier(etat);
      if (!suivant) return { etat, modifie: false };
      if (entree && !entree.etag) throw new Error("État d’analyse sans version.");
      const ecriture = entree
        ? await magasin.setJSON(id, suivant, { onlyIfMatch: entree.etag })
        : await magasin.setJSON(id, suivant, { onlyIfNew: true });
      if (ecriture.modified) return { etat: suivant, modifie: true };
    }
    throw new Error("Écritures concurrentes sur l’analyse.");
  });
  ecritures.set(id, operation);
  try {
    return await operation;
  } finally {
    if (ecritures.get(id) === operation) ecritures.delete(id);
  }
};

export const etatPublicAnalyse = (etat: any) => {
  if (!etat) return { etat: "attente" };
  if (etat.etat === "image-en-attente") {
    return { etat: Date.now() - etat.maj > 5 * 60_000 ? "expire" : "attente" };
  }
  if (!etat.analyse) {
    if (etat.etat === "encours" && Date.now() - etat.maj > DUREE_MAX_TRAVAIL_MS) return { etat: "expire" };
    const { etat: statut, resultat, message, code } = etat;
    return { etat: statut, resultat, message, code };
  }
  const { etat: statut, debut, etape, partiel, resultat, message, code, interruption } = etat as TravailAnalyse;
  if ((statut === "encours" || statut === "arret-demande") && Date.now() - debut > DUREE_MAX_TRAVAIL_MS) {
    return { etat: "expire", arretDemande: statut === "arret-demande", partiel };
  }
  return { etat: statut, etape, partiel, resultat, message, code, interruption };
};
