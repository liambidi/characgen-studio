import { getStore, type SetOptions } from "@netlify/blobs";
import type { Context } from "@netlify/functions";
import { MAX_PARTIES, OCTETS_PAR_PARTIE } from "../../services/limitesCompte.ts";
import { entetesPrives, ErreurCompte, exigerSession, jsonPrive, ouvrirDonneesCompte, verifierOrigine } from "../shared/compte.ts";
import {
  cheminManifeste, dossierVersions, FORMAT_PROJET, revisionRecente, revisionValide,
  type ManifesteProjet, type ProjetSupprime,
} from "../shared/projets-compte.ts";

type EtatProjet = ManifesteProjet | ProjetSupprime;
const conflit = () => new ErreurCompte(409, "Ce récit a changé sur un autre appareil. Exportez vos modifications avant de rouvrir le récit.");

export default async (req: Request, context: Context) => {
  try {
    if (!["GET", "PUT", "DELETE"].includes(req.method)) return jsonPrive({ error: "Méthode non autorisée." }, 405);
    if (req.method !== "GET") verifierOrigine(req);
    const magasin = ouvrirDonneesCompte(getStore, process.env.CHARACGEN_ACCOUNT_SECRET);
    const compte = await exigerSession(req, magasin);
    const parametres = new URL(req.url).searchParams;
    const id = parametres.get("id");
    const revision = parametres.get("revision") ?? "";
    const index = parametres.get("partie");

    if (id === null && req.method === "GET") {
      const { blobs: manifestes } = await magasin.list({ prefix: `${compte.id}/projets/` });
      // On ne charge que les fiches et par petits groupes pour les bibliothèques longues.
      const resultats: ManifesteProjet[] = [];
      for (let debut = 0; debut < manifestes.length; debut += 12) {
        const groupe: (EtatProjet | null)[] = await Promise.all(manifestes.slice(debut, debut + 12)
          .map(({ key }) => magasin.get(key, { type: "json" })));
        resultats.push(...groupe.filter((entree): entree is ManifesteProjet => !!entree && !("supprime" in entree)));
      }
      return jsonPrive(resultats.map(({ fiche }) => fiche).sort((a, b) => b.misAJourLe - a.misAJourLe));
    }

    if (!id || !FORMAT_PROJET.test(id)) throw new ErreurCompte(400, "Identifiant de récit invalide.");
    const manifeste = cheminManifeste(compte.id, id);
    const dossier = dossierVersions(compte.id, id);
    const cheminVersion = `${dossier}${revision}/`;
    const entree = await magasin.getWithMetadata(manifeste, { type: "json" });
    const valeur: EtatProjet | null = entree?.data ?? null;
    if (valeur && "supprime" in valeur) {
      if (req.method === "DELETE") return jsonPrive({ ok: true });
      throw new ErreurCompte(404, "Ce récit a été supprimé.");
    }
    const etat = valeur as ManifesteProjet | null;

    if (index !== null) {
      if (!/^(0|[1-9]\d?)$/.test(index) || Number(index) >= MAX_PARTIES || !revisionValide(revision)) {
        throw new ErreurCompte(400, "Partie de récit invalide.");
      }
      const morceau = `${cheminVersion}${index}`;
      if (req.method === "GET") {
        const partie = etat && await magasin.get(morceau, { type: "arrayBuffer" });
        if (!partie) throw new ErreurCompte(404, "Cette version du récit est indisponible.");
        return new Response(partie, { headers: { ...entetesPrives, "Content-Type": "application/octet-stream" } });
      }
      if (req.method !== "PUT" || !revisionRecente(revision)) throw new ErreurCompte(400, "Ce transfert a expiré.");
      if (Number(req.headers.get("Content-Length")) > OCTETS_PAR_PARTIE) throw new ErreurCompte(413, "Partie de récit trop volumineuse.");
      const octets = await req.arrayBuffer();
      if (octets.byteLength === 0 || octets.byteLength > OCTETS_PAR_PARTIE) throw new ErreurCompte(413, "Partie de récit trop volumineuse.");
      await magasin.set(morceau, octets, { onlyIfNew: true });
      return jsonPrive({ ok: true });
    }

    if (req.method === "GET") return jsonPrive(etat);
    const condition: SetOptions = entree ? { onlyIfMatch: entree.etag } : { onlyIfNew: true };
    const attendue = req.headers.get("X-CharacGen-Version");
    if (req.method === "DELETE") {
      if (!etat) return jsonPrive({ ok: true });
      if (attendue !== etat.revision || !(await magasin.setJSON(manifeste, { supprime: true }, condition)).modified) throw conflit();
      const supprimerVersions = async () => {
        for await (const page of magasin.list({ prefix: dossier, paginate: true })) {
          for (let debut = 0; debut < page.blobs.length; debut += 12) {
            await Promise.all(page.blobs.slice(debut, debut + 12).map(({ key }) => magasin.delete(key)));
          }
        }
      };
      context.waitUntil(supprimerVersions().catch(() => {}));
      return jsonPrive({ ok: true });
    }

    if (etat?.revision === revision) return jsonPrive(etat);
    if (attendue !== (etat?.revision ?? "nouveau")) throw conflit();
    if (!revisionRecente(revision)) throw new ErreurCompte(400, "Ce transfert a expiré.");
    if (Number(req.headers.get("Content-Length")) > 220_000) throw new ErreurCompte(413, "Fiche de récit trop volumineuse.");
    const texte = await req.text();
    if (texte.length > 220_000) throw new ErreurCompte(413, "Fiche de récit trop volumineuse.");
    const { parties, fiche } = JSON.parse(texte);
    if (!Number.isInteger(parties) || parties < 1 || parties > MAX_PARTIES || typeof fiche?.titre !== "string"
      || !Number.isInteger(fiche.etape) || fiche.etape < 0 || fiche.etape > 9
      || ![fiche.nbPersonnages, fiche.nbDecors, fiche.nbScenes, fiche.nbPlanches].every((nombre) => Number.isSafeInteger(nombre) && nombre >= 0)
      || (fiche.apercu !== undefined && (typeof fiche.apercu !== "string" || !/^data:image\/(?:webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(fiche.apercu)))) {
      throw new ErreurCompte(400, "Fiche de récit invalide.");
    }
    const { blobs } = await magasin.list({ prefix: cheminVersion });
    const partiesRecues = new Set(blobs.map(({ key }) => key));
    if (partiesRecues.size !== parties || Array.from({ length: parties }, (_, i) => i)
      .some((i) => !partiesRecues.has(`${cheminVersion}${i}`))) {
      throw new ErreurCompte(409, "Transfert incomplet. Relancez l’enregistrement.");
    }
    const nouveau: ManifesteProjet = {
      revision, parties, fiche: {
        id, titre: fiche.titre.slice(0, 500), misAJourLe: Date.now(), etape: fiche.etape,
        nbPersonnages: fiche.nbPersonnages, nbDecors: fiche.nbDecors, nbScenes: fiche.nbScenes,
        nbPlanches: fiche.nbPlanches, apercu: fiche.apercu,
      },
    };
    if (!(await magasin.setJSON(manifeste, nouveau, condition)).modified) throw conflit();
    return jsonPrive(nouveau);
  } catch (erreur) {
    if (erreur instanceof ErreurCompte) return jsonPrive({ error: erreur.message }, erreur.status);
    if (erreur instanceof SyntaxError) return jsonPrive({ error: "Fiche de récit illisible." }, 400);
    return jsonPrive({ error: "Le stockage des récits est momentanément indisponible." }, 503);
  }
};

export const config = {
  path: "/api/projets-compte",
  rateLimit: { action: "rate_limit", aggregateBy: ["ip", "domain"], windowSize: 60, windowLimit: 300 },
};
