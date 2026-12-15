import type { Config } from "@netlify/functions";
import { AGE_MAX_ANALYSE_MS, PREFIXE_LIMITE, PREFIXE_LIMITE_EDGE } from "../shared/analyse.ts";
import { ouvrirTransfertsAnalyse, referenceAnalyseExpiree } from "../shared/analyse-transfert.ts";
import { ouvrirTravauxAnalyse } from "../shared/analyse-travail.ts";

type Magasin = ReturnType<typeof ouvrirTravauxAnalyse>;

const nettoyer = async (magasin: Magasin, estPerime: (key: string) => boolean | Promise<boolean>) => {
  let supprimes = 0;
  let echecs = 0;
  for await (const page of magasin.list({ paginate: true })) {
    for (let debut = 0; debut < page.blobs.length; debut += 12) {
      const actions = await Promise.allSettled(page.blobs.slice(debut, debut + 12).map(async ({ key }) => {
        if (!await estPerime(key)) return;
        await magasin.delete(key);
        supprimes++;
      }));
      echecs += actions.filter(({ status }) => status === "rejected").length;
    }
  }
  return { supprimes, echecs };
};

export default async () => {
  const travaux = ouvrirTravauxAnalyse();
  const maintenant = Date.now();
  const resultats = await Promise.allSettled([
    nettoyer(ouvrirTransfertsAnalyse(), (key) => referenceAnalyseExpiree(key.split("/").at(-1)!, maintenant)),
    nettoyer(travaux, async (key) => {
      const entree = await travaux.get(key, { type: "json" });
      if (!entree) return false;
      const compteur = key.startsWith(PREFIXE_LIMITE) || key.startsWith(PREFIXE_LIMITE_EDGE);
      const date = Array.isArray(entree) ? Math.max(0, ...entree) : Number(entree.maj) || 0;
      return maintenant - date > (compteur ? 60_000 : AGE_MAX_ANALYSE_MS);
    }),
  ]);
  const bilan = resultats.map((r) => r.status === "fulfilled" ? r.value : { echecs: 1 });
  console.info(JSON.stringify({ evenement: "characgen.menage", transferts: bilan[0], travaux: bilan[1] }));
  if (bilan.some(({ echecs }) => echecs)) throw new Error("Nettoyage incomplet des travaux CharacGen.");
  return new Response(null, { status: 204 });
};

export const config: Config = { schedule: "*/15 * * * *" };
