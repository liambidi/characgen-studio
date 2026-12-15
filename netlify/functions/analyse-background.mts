/**
 * Les taches longues, en arriere-plan.
 *
 * POURQUOI CETTE FONCTION EXISTE
 *
 * Tout ce qui lit le recit entier passait par l'Edge Function `/api/gemini`, que
 * Netlify coupe au bout d'environ 35 secondes. Or le seul appel au modele le
 * plus fin coute deja une trentaine de secondes sur un texte court. L'import
 * tombait en "the edge function timed out", que le navigateur affichait en
 * "Erreur serveur (500)", et le decoupage en scenes, qui enchaine un appel par
 * scene, echouait des la dizaine de scenes.
 *
 * Une fonction dont le nom se termine par `-background` dispose de 15 minutes au
 * lieu de 35 secondes. En echange elle ne peut rien renvoyer a celui qui l'appelle :
 * Netlify repond 202 immediatement, et le travail continue tout seul. On depose
 * donc l'avancement, les resultats partiels puis le resultat final dans Netlify
 * Blobs, et le navigateur vient les lire via `analyse-statut`.
 *
 * Les tâches partagent le lancement, la limite de débit, l’avancement et les
 * messages d’erreur.
 */
import type { Context } from "@netlify/functions";
import { GoogleGenAI, Type } from "@google/genai";
import {
  analyserRecit,
  decouperEnScenes,
  estModeleIntrouvable,
  messageLisible,
  modelesGemini,
  relireDescriptionScene,
  relirePersonnage,
  trouverDecorsManquants,
  trouverPersonnagesManquants,
  trouverScenesManquantes,
} from "../shared/analyse.ts";
import { ErreurAccesGemini } from "../shared/acces-gemini.ts";
import {
  estReferenceAnalyse, identifiantAnalyse, limiterAnalyses, lireAccesAnalyse,
  prendreTransfertAnalyse, verifierDemandeAnalyse,
} from "../shared/analyse-transfert.ts";
import { ErreurCompte, verifierOrigine } from "../shared/compte.ts";
import { genererTexteOpenAI, MODELE_TEXTE_OPENAI } from "../shared/openai.ts";
import { lireUsageFournisseur, noterTravail, type UsageFournisseur } from "../shared/mesures-travaux.ts";
import {
  IDENTIFIANT_ANALYSE_VALIDE, modifierTravailAnalyse, ouvrirTravauxAnalyse, type TravailAnalyse,
} from "../shared/analyse-travail.ts";

class AnalyseInterrompue extends Error {}

/**
 * Lance une generation en essayant chaque modele du role jusqu'a ce que l'un
 * reponde. Seule une erreur "modele introuvable" declenche l'essai suivant :
 * un quota depasse ou un filtre de contenu doit remonter tel quel.
 */
const genererAvecRepli = async (
  ai: GoogleGenAI,
  apiKey: string,
  modeGratuit: boolean,
  verifierArret: () => Promise<void>,
  compterAppel: (modele: string) => void,
  mesurer: (usage?: UsageFournisseur) => void,
  role: "texteExpert" | "texteRapide",
  requete: { contents: any; config?: any }
) => {
  const modeles = modelesGemini(role, modeGratuit);
  let derniereErreur: any;

  for (const model of modeles) {
    await verifierArret();
    try {
      compterAppel(model);
      const reponse = await ai.models.generateContent({ ...requete, model });
      mesurer(lireUsageFournisseur(reponse.usageMetadata));
      return reponse;
    } catch (e: any) {
      derniereErreur = e;
      if (!estModeleIntrouvable(e)) {
        const { message, status, code } = messageLisible(e, apiKey);
        throw code ? new ErreurAccesGemini(code, message, status) : Object.assign(new Error(message), { status });
      }
      console.warn(`Modele ${model} indisponible, essai du suivant.`);
    }
  }
  throw new Error(
    `Aucun modele disponible pour cette tache. Modeles essayes : ${modeles.join(", ")}. ` +
    `Derniere reponse de Google : ${messageLisible(derniereErreur, apiKey).message}`
  );
};

export default async (req: Request, context: Context) => {
  // Netlify a deja repondu 202 au navigateur. Tout ce qui suit ne peut donc plus
  // communiquer que par le magasin : la moindre sortie non ecrite serait un
  // navigateur qui attend indefiniment.
  if (req.method !== "POST") return;
  const magasin = ouvrirTravauxAnalyse();
  let identifiant = "";
  let apiKey = "";
  let reserve = false;
  const debut = Date.now();
  let operation = "analyse";
  let fournisseur: "openai" | "gemini" | undefined;
  let appels = 0;
  let modele: string | undefined;
  let usage: UsageFournisseur | undefined;
  const mesurer = (recu?: UsageFournisseur) => {
    if (!recu) return;
    usage ??= {};
    if (recu.entree !== undefined) usage.entree = (usage.entree ?? 0) + recu.entree;
    if (recu.sortie !== undefined) usage.sortie = (usage.sortie ?? 0) + recu.sortie;
  };
  let erreurAccesOpenAI: ErreurAccesGemini | undefined;
  let finalisation = false;
  const appelsEnCours = new Set<Promise<unknown>>();
  const reserver = async () => {
    const date = Date.now();
    const prise = await modifierTravailAnalyse(magasin, identifiant, (etat) => etat ? undefined
      : { analyse: true, etat: "encours", debut: date, maj: date, etape: "Démarrage" });
    reserve = prise.modifie;
    return reserve;
  };
  const verifierArret = async () => {
    const etat = await magasin.get(identifiant, { type: "json" });
    if (finalisation || etat?.etat !== "encours") throw new AnalyseInterrompue();
  };
  const ecrire = (donnees: Partial<TravailAnalyse>) =>
    modifierTravailAnalyse(magasin, identifiant, (etat) => etat?.etat === "encours"
      ? { ...etat, ...donnees, maj: Date.now() } : undefined);

  const terminer = async (donnees: Partial<TravailAnalyse>) => {
    // Un appel fournisseur déjà envoyé peut encore se terminer. On attend toutes
    // les réponses avant de confirmer l'arrêt, y compris si une branche a échoué.
    finalisation = true;
    await Promise.allSettled([...appelsEnCours]);
    const fin = await modifierTravailAnalyse(magasin, identifiant, (etat) => {
      if (etat?.etat === "arret-demande") {
        return { analyse: true, etat: "arrete", debut: etat.debut, maj: Date.now(), interruption: "en-cours", partiel: etat.partiel };
      }
      if (etat?.etat === "encours") return { ...etat, ...donnees, maj: Date.now() };
    });
    const etat = fin.etat?.etat;
    if (fin.modifie && (etat === "termine" || etat === "erreur" || etat === "arrete")) {
      noterTravail({ operation, fournisseur, etat, dureeMs: Date.now() - debut, appels, modele, usage,
        cause: etat === "arrete" ? "demande-utilisateur" : donnees.code });
    }
  };

  try {
    const corps = await req.json().catch(() => null);
    if (!corps || typeof corps !== "object") {
      console.error("Requete illisible, aucun identifiant a qui repondre.");
      return;
    }

    const { jobId } = corps;
    if (typeof jobId !== "string" || !IDENTIFIANT_ANALYSE_VALIDE.test(jobId)) {
      console.error("Identifiant de travail absent ou mal forme.");
      return;
    }
    const parReference = estReferenceAnalyse(jobId);
    if (parReference) verifierOrigine(req);
    identifiant = await identifiantAnalyse(req, jobId);

    let demande = corps;
    if (parReference) {
      // Un dépôt peut seulement être consommé avec l’accès qui l’a créé.
      if (await magasin.get(identifiant)) return;
      try {
        demande = await prendreTransfertAnalyse(req, jobId, identifiant);
      } catch (e) {
        if (await reserver()) throw e;
        return;
      }
      if (!demande) return;
    }
    if (!await reserver()) return;
    if (!parReference) await limiterAnalyses(context.ip || "inconnue");

    const {
      tache = "recit",
      text,
      charCount,
      sceneCount,
      contexteReprise,
      knownCharacters,
      knownEnvironments,
      existingNames,
      existingTitles,
      couvertureConnue,
      scene,
      characterName,
      countHint,
      hints,
      repriseInventaire,
    } = demande as Record<string, any>;

    verifierDemandeAnalyse(tache, text);
    operation = tache;
    const acces = await lireAccesAnalyse(req);
    const { openai, gemini } = acces;
    fournisseur = openai ? "openai" : "gemini";
    noterTravail({ operation, fournisseur, etat: "debut", octets: Buffer.byteLength(JSON.stringify(demande)) });
    apiKey = acces.apiKey;

    await verifierArret();

    // L'avancement est cosmetique : on n'ecrit qu'une fois par seconde au plus,
    // sinon quatre scenes qui finissent ensemble declenchent quatre ecritures.
    let derniereEcriture = 0;
    let dernierEtape = "Démarrage";
    const progres = async (etape: string) => {
      await verifierArret();
      dernierEtape = etape;
      const maintenant = Date.now();
      if (maintenant - derniereEcriture < 1000) return;
      derniereEcriture = maintenant;
      await ecrire({ etat: "encours", etape });
    };

    /**
     * Depose les scenes deja pretes, sans attendre les autres.
     *
     * C'est ce qui permet a l'ecran de relecture de s'ouvrir des la premiere
     * scene : l'utilisateur corrige les premieres pendant que les dernieres se
     * fabriquent. Ces ecritures ne sont pas freinees comme l'avancement, une
     * scene perdue en route ne se rattraperait qu'a la fin du travail.
     */
    const partiel = async (donnees: { scenes: any[] }) => {
      derniereEcriture = Date.now();
      await ecrire({ etat: "encours", etape: dernierEtape, partiel: donnees });
    };

    const appelerModele: import("../shared/analyse.ts").OutilsAnalyse["generer"] = openai
      ? async (role, requete) => {
        if (erreurAccesOpenAI) throw erreurAccesOpenAI;
        try {
          appels++;
          modele = MODELE_TEXTE_OPENAI;
          return await genererTexteOpenAI(apiKey, requete, openai.compteId, { rapide: role === "texteRapide", usage: mesurer });
        } catch (e) {
          // Une erreur d’accès concerne toutes les tranches du récit.
          if (e instanceof ErreurAccesGemini && ["openai_cle", "openai_permissions", "openai_quota"].includes(e.code)) {
            erreurAccesOpenAI = e;
          }
          throw e;
        }
      }
      : genererAvecRepli.bind(null, new GoogleGenAI({ apiKey }), apiKey, gemini!.modeGratuit, verifierArret,
        (nom) => { appels++; modele = nom; }, mesurer);
    const generer: typeof appelerModele = async (role, requete) => {
      if (finalisation) throw new AnalyseInterrompue();
      const appel = verifierArret().then(() => appelerModele(role, requete));
      appelsEnCours.add(appel);
      try {
        return await appel;
      } finally {
        appelsEnCours.delete(appel);
      }
    };
    const outils = {
      Type,
      generer,
      progres,
      partiel,
    };

    let resultat: unknown;

    switch (tache) {
      case "recit":
        resultat = await analyserRecit(outils, text, charCount, repriseInventaire);
        break;

      case "scenes":
        resultat = await decouperEnScenes(outils, text, knownCharacters, knownEnvironments, sceneCount, contexteReprise);
        break;

      case "scenesManquantes":
        resultat = {
          scenes: await trouverScenesManquantes(
            outils,
            text,
            existingTitles,
            knownCharacters,
            knownEnvironments,
            countHint,
            hints,
            couvertureConnue
          ),
        };
        break;

      case "relectureScene":
        resultat = await relireDescriptionScene(outils, text, scene);
        break;

      case "personnagesManquants":
        resultat = {
          characters: await trouverPersonnagesManquants(outils, text, existingNames, countHint, hints),
        };
        break;

      case "decorsManquants":
        resultat = {
          environments: await trouverDecorsManquants(outils, text, existingNames, countHint, hints),
        };
        break;

      case "relecturePersonnage":
        resultat = await relirePersonnage(outils, text, characterName);
        break;
    }

    if (erreurAccesOpenAI) throw erreurAccesOpenAI;
    await terminer({ etat: "termine", resultat });
  } catch (erreur) {
    if (!reserve) return;
    const e = erreurAccesOpenAI ?? erreur;
    const { message, code } = e instanceof ErreurAccesGemini ? e
      : e instanceof ErreurCompte ? { message: e.message, code: undefined }
      : messageLisible(e, apiKey);
    await terminer({ etat: "erreur", message, code });
  }
};
