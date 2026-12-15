import { getStore } from "@netlify/blobs";
import type { Config } from "@netlify/functions";
import { ouvrirDonneesCompte } from "../shared/compte.ts";
import { cheminManifeste, revisionValide, type ManifesteProjet } from "../shared/projets-compte.ts";

const RETENTION_VERSIONS_MS = 24 * 60 * 60 * 1000;

export default async () => {
  const secret = process.env.CHARACGEN_ACCOUNT_SECRET;
  if (!secret) return new Response(null, { status: 204 });
  const magasin = ouvrirDonneesCompte(getStore, secret);
  const maintenant = Date.now();
  for await (const page of magasin.list({ paginate: true })) {
    const manifestes = new Map<string, Promise<ManifesteProjet | undefined>>();
    for (let debut = 0; debut < page.blobs.length; debut += 12) {
      await Promise.all(page.blobs.slice(debut, debut + 12).map(async ({ key }) => {
        const [compte, type, id, revision, dossier, empreinte] = key.split("/");
        if (type === "sessions" && Number(id) < maintenant) {
          await magasin.delete(key);
        }
        if (type !== "versions" || !revisionValide(revision ?? "")
          || maintenant - Number(revision.slice(0, 13)) < RETENTION_VERSIONS_MS) return;
        const manifeste = cheminManifeste(compte, id);
        if (!manifestes.has(manifeste)) {
          manifestes.set(manifeste, magasin.get(manifeste, { type: "json" }));
        }
        const courant = await manifestes.get(manifeste);
        if (courant?.revision === revision || (dossier === "images" && courant?.images?.[empreinte]?.revision === revision)) return;
        await magasin.delete(key);
      }));
    }
  }
  return new Response(null, { status: 204 });
};

export const config: Config = { schedule: "@hourly" };
