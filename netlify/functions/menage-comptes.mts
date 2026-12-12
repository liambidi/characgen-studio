import { getStore } from "@netlify/blobs";
import type { Config } from "@netlify/functions";
import { ouvrirDonneesCompte } from "../shared/compte.ts";
import { cheminManifeste, revisionValide } from "../shared/projets-compte.ts";

const RETENTION_VERSIONS_MS = 24 * 60 * 60 * 1000;

export default async () => {
  const secret = process.env.CHARACGEN_ACCOUNT_SECRET;
  if (!secret) return new Response(null, { status: 204 });
  const magasin = ouvrirDonneesCompte(getStore, secret);
  const maintenant = Date.now();
  for await (const page of magasin.list({ paginate: true })) {
    const manifestes = new Map<string, Promise<string | undefined>>();
    for (let debut = 0; debut < page.blobs.length; debut += 12) {
      await Promise.all(page.blobs.slice(debut, debut + 12).map(async ({ key }) => {
        const [compte, type, id, revision] = key.split("/");
        if (type === "sessions" && Number(id) < maintenant) {
          await magasin.delete(key);
        }
        if (type !== "versions" || !revisionValide(revision ?? "")
          || maintenant - Number(revision.slice(0, 13)) < RETENTION_VERSIONS_MS) return;
        const manifeste = cheminManifeste(compte, id);
        if (!manifestes.has(manifeste)) {
          manifestes.set(manifeste, magasin.get(manifeste, { type: "json" }).then((etat) => etat?.revision));
        }
        if (await manifestes.get(manifeste) !== revision) await magasin.delete(key);
      }));
    }
  }
  return new Response(null, { status: 204 });
};

export const config: Config = { schedule: "@hourly" };
