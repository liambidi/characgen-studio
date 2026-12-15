/**
 * Etat d'une analyse lancee en arriere-plan.
 *
 * La fonction `analyse-background` ne peut rien renvoyer a celui qui l'appelle :
 * Netlify lui repond 202 tout de suite. Elle depose donc son avancement puis son
 * resultat dans Netlify Blobs. Le navigateur suit ce résultat et peut demander
 * un arrêt par POST. Les analyses terminées restent disponibles jusqu'au
 * nettoyage pour permettre leur reprise et dédupliquer les relivraisons.
 * Les anciens suivis et les images utilisent encore `?fin=1`.
 */
import { getStore } from "@netlify/blobs";
import { ErreurCompte, exigerSession, ouvrirDonneesCompte, verifierOrigine } from "../shared/compte.ts";
import { etatPublicAnalyse, IDENTIFIANT_ANALYSE_VALIDE, modifierTravailAnalyse, ouvrirTravauxAnalyse } from "../shared/analyse-travail.ts";

const json = (corps: unknown, status = 200) =>
  new Response(JSON.stringify(corps), {
    status,
    headers: {
      "Content-Type": "application/json",
      // Une reponse mise en cache figerait l'avancement a sa premiere valeur.
      "Cache-Control": "no-store",
    },
  });

export default async (req: Request) => {
  const parametres = new URL(req.url).searchParams;
  let identifiant = parametres.get("id") || "";
  const aFini = parametres.get("fin") === "1";
  const demandeArret = parametres.get("arret") === "1";

  if (!IDENTIFIANT_ANALYSE_VALIDE.test(identifiant)) {
    return json({ etat: "erreur", message: "Identifiant d'analyse invalide." }, 400);
  }

  try {
    if (demandeArret) {
      if (req.method !== "POST") return json({ message: "Méthode non autorisée." }, 405);
      verifierOrigine(req);
    }
    if (req.headers.has("X-CharacGen-Compte")) {
      if (aFini) verifierOrigine(req);
      const comptes = ouvrirDonneesCompte(getStore, process.env.CHARACGEN_ACCOUNT_SECRET);
      const compte = await exigerSession(req, comptes);
      identifiant = `${compte.id}/${identifiant}`;
    }
    const magasin = ouvrirTravauxAnalyse();

    if (demandeArret) {
      const maintenant = Date.now();
      const { etat } = await modifierTravailAnalyse(magasin, identifiant, (travail) => {
        if (!travail) {
          return { analyse: true, etat: "arrete", debut: maintenant, maj: maintenant, interruption: "avant-demarrage" };
        }
        if (travail.etat === "encours") return { ...travail, etat: "arret-demande", maj: maintenant };
      });
      return json(etatPublicAnalyse(etat));
    }

    // Le navigateur a fini d'exploiter le resultat : on libere la place.
    // L'expression est validee plus haut, elle ne peut designer qu'un travail,
    // jamais un compteur de debit (qui porte un prefixe avec une barre oblique).
    if (aFini) {
      const etat = await magasin.get(identifiant, { type: "json" });
      // Garder les analyses jusqu'à leur expiration protège aussi des livraisons
      // tardives du worker, une fois le résultat appliqué au projet.
      if (etat?.analyse) return json(etatPublicAnalyse(etat));
      if (etat?.etat === "termine" || etat?.etat === "erreur") await magasin.delete(identifiant);
      return json({ etat: "efface" });
    }

    const etat = await magasin.get(identifiant, { type: "json" });
    return json(etatPublicAnalyse(etat));
  } catch (e: any) {
    if (e instanceof ErreurCompte) return json({ etat: "erreur", message: e.message }, e.status);
    console.error("Lecture de l'analyse impossible.");
    return json(
      { etat: "erreur", message: "L'etat de l'analyse est illisible. Relancez l'import." },
      500
    );
  }
};
