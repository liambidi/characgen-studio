import { v4 as uuidv4 } from "uuid";
import type { Character, Environment, AnalysisResult, Scene, SceneAnalysisResult, GenConfig } from "../types";
import type { PersonnagePourScene } from "../netlify/shared/analyse";
import { REFERENCES_PERSONNAGE_MAX, referencesScene } from "../netlify/shared/analyse.ts";
import { composerReferencesGroupe, optimiserReference, portraitDeReference } from "./images.ts";
import { momentDansExtrait } from "./validationIllustration.ts";
import { attendreAccesGemini, entetesCompteGemini, entetesGemini, erreurAnnulation, signalerAccesGeminiRefuse, type AccesGemini } from "./accesGemini.ts";
import { empreinteAnalyse, type DemandeAnalyse, type EtatAnalyse, type FinAnalyse, type SuiviAnalyse } from "./tachesAnalyse.ts";
import type { SuiviImageOptions } from "./suiviImages";
import {
  MESSAGE_TRANSFERT_TROP_VOLUMINEUX, OCTETS_ANALYSE_DIRECTE_MAX, OCTETS_TRANSFERT_ANALYSE_MAX, TAILLE_TEXTE_MAX,
} from "./limitesAnalyse.ts";
import { langueCourante, t } from './langue.ts';

/**
 * Le navigateur appelle les fonctions Netlify sur la même origine.
 * La clé propriétaire reste côté serveur.
 *
 * L’Edge Function vérifie les accès, prépare les travaux d’image et répond aux
 * demandes courtes. Les analyses de récit et les générations d’image sont
 * suivies séparément après leur lancement dans des fonctions d’arrière-plan.
 */

/** Contexte du projet transmis a l'assistant, pour qu'il sache de quoi on parle. */
export interface ContexteProjet {
  etape?: string;
  style?: string;
  personnages?: Pick<Character, "name" | "role" | "physicalDescription">[];
  decors?: Pick<Environment, "name" | "type" | "description">[];
  scenes?: Pick<Scene, "title" | "description">[];
  extraitTexte?: string;
}

/**
 * Duree au dela de laquelle une coupure ressemble a un depassement de temps.
 *
 * Netlify arrete une Edge Function aux alentours de 35 secondes. Le seuil est
 * place en dessous pour attraper aussi les coupures un peu plus precoces. Il ne
 * prouve rien : c'est un indice de duree, pas un diagnostic, et le message
 * ecrit plus bas prend soin de le dire a l'utilisateur.
 */
const SEUIL_COUPURE_MS = 25_000;

/**
 * Message affiche quand le serveur n'a rien repondu du tout.
 *
 * Ce cas se reconnait sans ambiguite : la reponse porte un code d'erreur mais
 * son corps ne contient aucun message. Or toutes les erreurs que le serveur
 * sait nommer, cle API absente, frein anti-abus, texte trop long, arrivent avec
 * leur phrase en francais et sont affichees telles quelles. Une reponse muette
 * signifie donc que la fonction est morte avant d'avoir pu ecrire quoi que ce soit.
 *
 * Regle d'ecriture de ce message : ce qui est constate est affirme, ce qui ne
 * l'est pas est annonce comme une piste.
 */
const messageServeurMuet = (statut: number, dureeMs: number): string => {
  const secondes = Math.max(1, Math.round(dureeMs / 1000));
  const desole = t("Désolé, cette étape n'a pas pu aller au bout.");
  const rassurer = t("Rien n'est perdu : votre récit, vos personnages et vos décors sont intacts.");

  if (statut >= 500 && dureeMs >= SEUIL_COUPURE_MS) {
    return [
      desole,
      t("Le serveur a travaillé {0} secondes, puis il s'est arrêté sans rien renvoyer. ", secondes) +
        t("C'est ce qui arrive quand une opération dépasse le temps qui lui est accordé."),
      rassurer,
      t("Vous pouvez réessayer. La cause exacte n'a pas été établie, il est possible que cela passe au second essai."),
    ].join("\n");
  }

  if (statut >= 500) {
    return [
      desole,
      t("Le serveur s'est arrêté au bout de {0} seconde{1}, sans dire pourquoi.", secondes, secondes > 1 ? "s" : ""),
      rassurer,
      t("Réessayez dans un instant. Si l'erreur revient à l'identique, c'est que le problème vient du serveur et non de votre récit."),
    ].join("\n");
  }

  return [
    desole,
    t("Le serveur a refusé la demande (code {0}) sans donner de motif.", statut),
    rassurer,
    t("Réessayez. Si l'erreur revient à l'identique, c'est que le problème vient du serveur et non de votre récit."),
  ].join("\n");
};

export class ErreurGenerationImage extends Error {
  readonly code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.code = code;
  }
}

export const erreurFacturationImage = (erreur: unknown) =>
  erreur instanceof ErreurGenerationImage && (
    erreur.code === "openai_quota" || /facturation|crédit|credit.balance/i.test(erreur.message));

const demanderGemini = async (fn: string, args: unknown[], acces: AccesGemini, signal?: AbortSignal): Promise<any> => {
  const images = fn === "editGeneratedImage" || /^generate.*Image$/.test(fn);
  const headers = entetesGemini(acces);
  let res: Response;
  const depart = Date.now();

  try {
    res = await fetch("/api/gemini", {
      method: "POST",
      headers,
      body: JSON.stringify({ fn, args }),
      redirect: "error",
      cache: "no-store",
      signal,
    });
  } catch (e: any) {
    if (e?.name === "AbortError") throw e;
    throw new Error(t("Le serveur est injoignable. Verifiez votre connexion internet."));
  }

  const data = await res.json().catch(() => ({}));

  // Le serveur a nomme son erreur : c'est sa phrase qui compte, elle est plus
  // precise que tout ce qu'on pourrait deviner ici.
  if (data.error) {
    signalerAccesGeminiRefuse(acces, data.code, data.error, images);
    throw images ? new ErreurGenerationImage(t(data.error), data.code) : new Error(t(data.error));
  }

  if (!res.ok) throw new Error(messageServeurMuet(res.status, Date.now() - depart));

  return data.result;
};

const argumentsImage = (args: unknown[]) => args.map(arg => {
  if (!arg || typeof arg !== "object" || Array.isArray(arg)) return arg;
  const { status, errorMessage, validationImage, imageUrl, imagePrecedente, ...contenu } = arg as Record<string, unknown>;
  return contenu;
});

const callGemini = async (
  fn: string,
  args: unknown[],
  signal?: AbortSignal,
  suivi?: SuiviImageOptions,
  argumentsPrecedents?: () => Promise<unknown[]>,
): Promise<any> => {
  const images = fn === "editGeneratedImage" || /^generate.*Image$/.test(fn);
  if (!images) return demanderGemini(fn, args, await attendreAccesGemini(false, signal), signal);

  const lancer = async () => {
    signal?.throwIfAborted();
    const stockage = suivi ? await import("./suiviImages.ts") : undefined;
    const empreinte = suivi ? await empreinteAnalyse([fn, argumentsImage(args)]) : "";
    let travail = suivi && stockage ? await stockage.lireSuiviImage(suivi.cle) : null;
    if (travail && travail.empreinte !== empreinte && !(suivi?.reprise && suivi.conserverEntrees)) {
      // Une scène lancée avant la nouvelle présentation des références reste reprenable.
      const compatibles = argumentsPrecedents &&
        travail.empreinte === await empreinteAnalyse([fn, argumentsImage(await argumentsPrecedents())]);
      if (!compatibles) travail = null;
    }
    if (suivi?.reprise && !travail) return;
    let acces: AccesGemini | undefined;
    const headersCompte = entetesCompteGemini();
    const sauvegarder = async (resultat: string) => {
      signal?.throwIfAborted();
      if (typeof resultat !== "string" || !resultat) throw new ErreurGenerationImage(t("L’illustration est absente."));
      if (suivi) {
        await suivi.sauvegarder(resultat);
        await stockage?.effacerSuiviImage(suivi.cle);
      }
      return resultat;
    };

    try {
      if (!travail) {
        acces = await attendreAccesGemini(true, signal);
        const resultat = await demanderGemini(fn, args, acces, signal);
        const jobId = resultat?.travailImage ?? resultat?.travailImageOpenAI;
        if (typeof jobId !== "string") return sauvegarder(resultat);
        travail = { id: jobId, empreinte, creeLe: Date.now(), envoiConfirme: false };
        if (suivi) await stockage?.ecrireSuiviImage(suivi.cle, travail);
      }
      if (Date.now() - travail.creeLe > SUIVI_PERIME_MS) {
        throw new ErreurGenerationImage(t("Ce travail d’illustration a expiré. Relancez la génération."));
      }
      if (!travail.envoiConfirme) {
        acces ??= await attendreAccesGemini(true, signal);
        await lancerTache(URL_IMAGE, JSON.stringify({ jobId: travail.id }), entetesGemini(acces), signal);
        if (suivi) await stockage?.ecrireSuiviImage(suivi.cle, { ...travail, envoiConfirme: true });
      }
      const resultat = await attendreTache(travail.id, acces, headersCompte, signal);
      return await sauvegarder(resultat);
    } catch (e) {
      if (suivi && e instanceof ErreurGenerationImage) await stockage?.effacerSuiviImage(suivi.cle);
      throw e;
    }
  };
  if (!suivi || !navigator.locks) return lancer();
  return navigator.locks.request(`characgen:${suivi.cle}`, { ifAvailable: true }, verrou => {
    if (verrou) return lancer();
    if (!suivi.reprise) throw new Error(t("Cette illustration est déjà suivie dans un autre onglet."));
  });
};

// ---------------------------------------------------------------------------
// Le rail des taches longues : lancement, puis attente
//
// Netlify coupe une Edge Function au bout d'environ 35 secondes, sans lui
// laisser le temps de repondre : le navigateur recevait un 500 vide. Or six
// taches lisent le recit entier et demandent bien davantage, le decoupage en
// scenes plus que toutes les autres puisqu'il enchaine un appel par scene.
//
// Elles passent donc par une fonction d'arriere-plan, qui dispose de 15
// minutes. En echange cette fonction ne peut rien renvoyer directement : elle
// repond 202 tout de suite, puis depose son avancement, ses resultats partiels
// et son resultat final dans un tiroir que l'on vient consulter toutes les deux
// secondes.
// ---------------------------------------------------------------------------

const URL_LANCEMENT = "/.netlify/functions/analyse-background";
const URL_TRANSFERT = "/.netlify/functions/analyse-transfert";
const URL_IMAGE = "/.netlify/functions/openai-image-background";
const URL_STATUT = "/.netlify/functions/analyse-statut";

const DELAI_SONDAGE_MS = 2_000;
/** Au dela, on considere que la fonction d'arriere-plan n'a jamais demarre. */
const ATTENTE_DEMARRAGE_MS = 90_000;
/** Budget total de la fonction d'arriere-plan chez Netlify. */
const ATTENTE_MAX_MS = 15 * 60 * 1_000;
/** La conservation d'une heure commence à la dernière écriture sur le serveur. */
const SUIVI_PERIME_MS = 60 * 60_000 + ATTENTE_MAX_MS + ATTENTE_DEMARRAGE_MS;
/**
 * Nombre de sondages rates d'affilee tolere. Un trou de reseau passager ne doit
 * pas jeter un travail en cours, mais une connexion reellement coupee ne doit
 * pas non plus laisser tourner une barre de progression pendant un quart d'heure.
 */
const ECHECS_SONDAGE_MAX = 10;

/** Pause interruptible : une annulation ne doit pas attendre la fin du delai. */
const patienter = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(erreurAnnulation());
    const minuteur = setTimeout(() => {
      signal?.removeEventListener("abort", stop);
      resolve();
    }, ms);
    function stop() {
      clearTimeout(minuteur);
      reject(erreurAnnulation());
    }
    signal?.addEventListener("abort", stop, { once: true });
  });

/** Ce que le navigateur peut demander au rail des taches longues. */
export interface SuiviTacheLongue {
  signal?: AbortSignal;
  /** Recoit l'etape en cours, par exemple "Redaction des scenes : 4 sur 12". */
  onProgress?: (etape: string) => void;
  /** Recoit les scenes deja pretes, avant la fin du travail. */
  onPartial?: (partiel: { scenes: any[] }) => void;
}

/**
 * Lance une tache longue et attend son resultat.
 *
 * Le même mécanisme sert à toutes les tâches. Seul le corps de la requête change.
 */
const executerEnArrierePlan = async (
  corps: DemandeAnalyse,
  suivi: SuiviTacheLongue = {}
): Promise<any> => {
  const preparation = await preparerAnalyse(corps, suivi);
  await preparation.lancer();
  const fin = await suivreAnalyse(preparation.travail, preparation.headersCompte, suivi);
  if (fin.etat === "termine") return fin.resultat;
  if (fin.etat === "erreur") {
    signalerAccesGeminiRefuse(preparation.acces, fin.code, fin.message);
    throw new Error(t(fin.message || "L’analyse a échoué."));
  }
  if (fin.etat === "arrete") throw erreurAnnulation();
  throw new Error(t("L’analyse a dépassé le temps maximal."));
};

export const preparerAnalyse = async (corps: DemandeAnalyse, { signal, onProgress }: SuiviTacheLongue = {}) => {
  const text = corps.text;

  if (!text?.trim()) {
    throw new Error(t("Le récit ne contient pas de texte."));
  }
  if (text.length > TAILLE_TEXTE_MAX) {
    throw new Error(
      t("Ce recit fait {0} caracteres, au dela des ", text.length.toLocaleString("fr-FR")) +
        t("{0} acceptes. Importez-le en plusieurs parties.", TAILLE_TEXTE_MAX.toLocaleString("fr-FR"))
    );
  }

  let jobId = uuidv4();
  const json = JSON.stringify({ ...corps, jobId });
  const octets = new TextEncoder().encode(json).byteLength;
  if (octets > OCTETS_TRANSFERT_ANALYSE_MAX) throw new Error(MESSAGE_TRANSFERT_TROP_VOLUMINEUX);

  const acces = await attendreAccesGemini(false, signal);
  const headersCompte = entetesCompteGemini();
  const headers = entetesGemini(acces);
  let lancement = json;
  if (octets > OCTETS_ANALYSE_DIRECTE_MAX) {
    onProgress?.(t("Transfert du manuscrit…"));
    jobId = await transfererAnalyse(json, acces, headers, signal);
    lancement = JSON.stringify({ jobId });
  }
  return {
    travail: { jobId, tache: corps.tache, lanceLe: Date.now() } satisfies SuiviAnalyse,
    headersCompte,
    acces,
    lancer: () => lancerTache(URL_LANCEMENT, lancement, headers, signal),
  };
};

export class ErreurSuiviAnalyse extends Error {
  readonly status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.status = status;
  }
}

const lireEtatAnalyse = async (id: string, headers: HeadersInit, signal?: AbortSignal, arret = false): Promise<EtatAnalyse> => {
  const reponse = await fetch(`${URL_STATUT}?id=${encodeURIComponent(id)}${arret ? "&arret=1" : ""}`, {
    method: arret ? "POST" : "GET",
    headers,
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(12_000)]) : AbortSignal.timeout(12_000),
    cache: "no-store",
    redirect: "error",
  });
  if (reponse.status === 401 || reponse.status === 403) {
    throw new ErreurSuiviAnalyse(t("Votre session ne donne plus accès à cette analyse. Reconnectez-vous pour reprendre le suivi."), reponse.status);
  }
  if (!reponse.ok) {
    throw new ErreurSuiviAnalyse(t("Le serveur ne peut pas communiquer l’état de l’analyse."), reponse.status);
  }
  const etat = await reponse.json();
  if (!["attente", "encours", "arret-demande", "arrete", "termine", "erreur", "expire"].includes(etat?.etat)) {
    throw new ErreurSuiviAnalyse(t("Le serveur a renvoyé un état d’analyse illisible."));
  }
  return etat;
};

export const demanderArretAnalyse = (id: string, headers: HeadersInit, signal?: AbortSignal) =>
  lireEtatAnalyse(id, headers, signal, true);

export const suivreAnalyse = async (
  travail: SuiviAnalyse,
  headers: HeadersInit,
  { signal, onProgress, onPartial }: SuiviTacheLongue,
): Promise<FinAnalyse> => {
  let delai = 0;
  let echecs = 0;
  let dernierEtat = "";
  let dernierPartiel = 0;
  for (;;) {
    if (delai) await patienter(delai, signal);
    signal?.throwIfAborted();
    let statut: EtatAnalyse;
    try {
      statut = await lireEtatAnalyse(travail.jobId, headers, signal);
      echecs = 0;
    } catch (e) {
      signal?.throwIfAborted();
      if (e instanceof ErreurSuiviAnalyse && e.status && e.status < 500 && e.status !== 429) throw e;
      if (++echecs >= 5) throw new ErreurSuiviAnalyse(t("Le suivi est indisponible. Reprenez-le pour retrouver l’état du traitement."));
      delai = Math.min(10_000, Math.max(DELAI_SONDAGE_MS, delai * 2));
      continue;
    }

    if (statut.etat === "termine" || statut.etat === "erreur" || statut.etat === "arrete" || statut.etat === "expire") return statut;
    if (statut.etat === "attente" && Date.now() - travail.lanceLe > SUIVI_PERIME_MS) return { etat: "indisponible" };

    const partiel = statut.etat === "encours" ? statut.partiel : undefined;
    const nombre = partiel?.scenes.length ?? 0;
    const etape = statut.etat === "encours" ? libelleProgressionAnalyse(statut.etape)
      : statut.etat === "arret-demande" ? t("Arrêt demandé. En attente de la confirmation du serveur.")
      : t("En attente du démarrage sur le serveur…");
    const signature = JSON.stringify([statut.etat, etape, nombre]);
    delai = signature === dernierEtat ? Math.min(10_000, Math.round(delai * 1.5)) : DELAI_SONDAGE_MS;
    dernierEtat = signature;
    onProgress?.(etape);
    if (partiel && nombre > dernierPartiel) {
      dernierPartiel = nombre;
      onPartial?.(partiel);
    }
    if (statut.etat === "attente" && Date.now() - travail.lanceLe > ATTENTE_DEMARRAGE_MS) {
      throw new ErreurSuiviAnalyse(t("Le démarrage du traitement reste incertain. Reprenez le suivi ou demandez l’arrêt avant de relancer."));
    }
  }
};

// Les traitements déjà lancés continuent de transmettre les messages français.
// Les nombres et les noms restent distincts des libellés de progression.
const progresAnalyse: Array<[RegExp, string]> = [
  [/^Lecture du recit, (\d+) parties a inventorier$/, "Lecture du recit, {0} parties a inventorier"],
  [/^Inventaire : (\d+) (parties?) sur (\d+)$/, "Inventaire : {0} {1} sur {2}"],
  [/^Reperage des scenes, (\d+) parties a parcourir$/, "Reperage des scenes, {0} parties a parcourir"],
  [/^Reperage des scenes : (\d+) (parties?) sur (\d+)$/, "Reperage des scenes : {0} {1} sur {2}"],
  [/^Relecture des passages longs \((\d+)\)$/, "Relecture des passages longs ({0})"],
  [/^Vérification des moments à illustrer \((\d+) passages\)$/, "Vérification des moments à illustrer ({0} passages)"],
  [/^Descriptions visuelles : (\d+) sur (\d+)$/, "Descriptions visuelles : {0} sur {1}"],
  [/^Relecture du recit pour "(.*)"$/, 'Relecture du recit pour "{0}"'],
];

function libelleProgressionAnalyse(etape?: string): string {
  if (!etape) return t("Analyse en cours");
  if (langueCourante() === "en") {
    for (const [motif, source] of progresAnalyse) {
      const resultat = motif.exec(etape);
      if (resultat) return t(source, ...resultat.slice(1));
    }
  }
  return t(etape);
}

const envoyerTache = async (url: string, body: string, headers: HeadersInit, signal?: AbortSignal) => {
  try {
    return await fetch(url, {
      method: "POST",
      headers,
      body,
      redirect: "error",
      cache: "no-store",
      signal,
    });
  } catch (e: any) {
    if (e?.name === "AbortError") throw e;
    throw new Error(t("Le serveur est injoignable. Verifiez votre connexion internet."));
  }
};

const transfererAnalyse = async (json: string, acces: AccesGemini, headers: HeadersInit, signal?: AbortSignal) => {
  const transfert = await envoyerTache(URL_TRANSFERT, json, headers, signal);
  const donnees = await transfert.json().catch(() => null);
  if (transfert.ok && typeof donnees?.jobId === "string") return donnees.jobId;
  const message = donnees?.error || (transfert.status === 413 ? MESSAGE_TRANSFERT_TROP_VOLUMINEUX
    : transfert.status === 429 ? t("Trop de requêtes. Réessayez dans une minute.")
      : t("Le manuscrit n’a pas pu être transféré. Réessayez dans un instant."));
  signalerAccesGeminiRefuse(acces, donnees?.code, message);
  throw new Error(t(message));
};

const lancerTache = async (url: string, body: string, headers: HeadersInit, signal?: AbortSignal) => {
  const lancement = await envoyerTache(url, body, headers, signal);

  // Netlify repond 202 sans corps. Tout autre code signifie que la fonction n'a
  // meme pas ete jointe, il est inutile d'aller sonder un resultat inexistant.
  if (!lancement.ok) {
    throw new Error(t("L'operation n'a pas pu etre lancee (erreur {0}).", lancement.status));
  }
};

const attendreTache = async (jobId: string, acces: AccesGemini | undefined, headersCompte: Record<string, string>, signal?: AbortSignal) => {
  const debut = Date.now();
  let demarree = false;
  let echecsDaffilee = 0;

  while (true) {
    const ecoule = Date.now() - debut;
    if (ecoule > ATTENTE_MAX_MS) {
      throw new ErreurGenerationImage(t("La génération a dépassé le temps maximal."));
    }

    let statut: any;
    try {
      statut = await lireEtatAnalyse(jobId, headersCompte, signal);
      echecsDaffilee = 0;
    } catch (e: any) {
      if (e?.name === "AbortError" || (e instanceof ErreurSuiviAnalyse && [401, 403].includes(e.status ?? 0))) throw e;
      // Un trou de reseau passager ne doit pas jeter un travail en cours,
      // mais une connexion coupee ne doit pas non plus faire attendre un quart d'heure.
      echecsDaffilee += 1;
      if (echecsDaffilee >= ECHECS_SONDAGE_MAX) {
        throw new Error(t("La connexion au serveur est perdue. Verifiez votre reseau puis relancez."));
      }
      await patienter(DELAI_SONDAGE_MS, signal);
      continue;
    }

    if (statut?.etat === "termine") {
      return statut.resultat;
    }
    if (statut?.etat === "erreur") {
      if (acces) signalerAccesGeminiRefuse(acces, statut.code, statut.message, true);
      throw new ErreurGenerationImage(t(statut.message || "L'operation a echoue."), statut.code);
    }
    if (statut?.etat === "expire" || statut?.etat === "arrete") {
      throw new ErreurGenerationImage(t("La génération a dépassé le temps maximal."));
    }

    if (statut?.etat === "encours") demarree = true;

    if (!demarree && ecoule > ATTENTE_DEMARRAGE_MS) {
      throw new ErreurGenerationImage(t("Ce travail d’illustration n’est plus disponible. Relancez la génération."));
    }
    await patienter(demarree ? 5_000 : DELAI_SONDAGE_MS, signal);
  }
};

// ---------------------------------------------------------------------------
// Les tâches longues
// ---------------------------------------------------------------------------

/**
 * Analyse un recit et renvoie la bible graphique.
 *
 * `onProgress` recoit l'etape en cours, pour que l'attente reste lisible : sur
 * un roman entier elle peut durer plusieurs minutes.
 */
export const analyzeStory = async (
  text: string,
  charCount?: number,
  signal?: AbortSignal,
  onProgress?: (etape: string) => void
): Promise<AnalysisResult> =>
  executerEnArrierePlan({ tache: "recit", text, charCount }, { signal, onProgress });

/**
 * Decoupe le recit en scenes, en deux passes cote serveur.
 *
 * `knownEnvironments` sert a relier chaque scene au decor deja genere qui lui
 * correspond : sans cette liste, la liaison resterait a faire a la main, scene
 * par scene, et l'illustration ne s'appuierait pas sur l'image du decor.
 *
 * `onPartial` recoit les scenes au fur et a mesure qu'elles sont pretes.
 */
export const analyzeScenes = async (
  text: string,
  knownCharacters: PersonnagePourScene[],
  sceneCount?: number,
  signal?: AbortSignal,
  onProgress?: (etape: string) => void,
  onPartial?: (partiel: { scenes: any[] }) => void,
  knownEnvironments: Array<{ id: string; name: string }> = []
): Promise<SceneAnalysisResult> =>
  executerEnArrierePlan(
    { tache: "scenes", text, knownCharacters, knownEnvironments, sceneCount },
    { signal, onProgress, onPartial }
  );

export const findMissingScenes = async (
  text: string,
  existingTitles: string[],
  knownCharacters: PersonnagePourScene[],
  countHint?: number,
  contentHints?: string,
  knownEnvironments: Array<{ id: string; name: string }> = [],
  onProgress?: (etape: string) => void
): Promise<Omit<Scene, "id" | "status" | "imageUrl">[]> =>
  (
    await executerEnArrierePlan(
      {
        tache: "scenesManquantes",
        text,
        existingTitles,
        knownCharacters,
        knownEnvironments,
        countHint,
        hints: contentHints,
      },
      { onProgress }
    )
  ).scenes || [];

export const findMissingCharacters = async (
  text: string,
  existingNames: string[],
  countHint?: number,
  nameHints?: string,
  onProgress?: (etape: string) => void
): Promise<Omit<Character, "id" | "status" | "imageUrl">[]> =>
  (
    await executerEnArrierePlan(
      { tache: "personnagesManquants", text, existingNames, countHint, hints: nameHints },
      { onProgress }
    )
  ).characters || [];

export const findMissingEnvironments = async (
  text: string,
  existingNames: string[],
  countHint?: number,
  nameHints?: string,
  onProgress?: (etape: string) => void
): Promise<Omit<Environment, "id" | "status" | "imageUrl">[]> =>
  (
    await executerEnArrierePlan(
      { tache: "decorsManquants", text, existingNames, countHint, hints: nameHints },
      { onProgress }
    )
  ).environments || [];

export const regenerateCharacterDescription = async (
  text: string,
  characterName: string,
  onProgress?: (etape: string) => void
): Promise<Partial<Character>> =>
  executerEnArrierePlan({ tache: "relecturePersonnage", text, characterName }, { onProgress });

export const reformulerDescriptionScene = (
  text: string,
  scene: Pick<Scene, "title" | "location" | "charactersPresent" | "originalTextExcerpt">,
  signal: AbortSignal,
): Promise<Pick<Scene, "description" | "environmentDetail" | "sourcesVisuelles">> =>
  executerEnArrierePlan({ tache: "relectureScene", text, scene }, { signal });

// ---------------------------------------------------------------------------
// Les taches courtes, sur l'Edge Function
// ---------------------------------------------------------------------------

export const generateEnvironmentImage = (
  env: Environment,
  stylePrompt: string,
  config: GenConfig,
  signal?: AbortSignal,
  suivi?: SuiviImageOptions,
  styleImage?: string,
): Promise<string> => callGemini("generateEnvironmentImage", argumentsImage([env, stylePrompt, config, ...(styleImage ? [styleImage] : [])]), signal, suivi);

export const generateCharacterImage = (
  character: Character,
  stylePrompt: string,
  config: GenConfig = { resolution: "1K", aspectRatio: "1:1" },
  signal?: AbortSignal,
  suivi?: SuiviImageOptions,
  styleImage?: string,
): Promise<string> => callGemini("generateCharacterImage", argumentsImage([character, stylePrompt, config, ...(styleImage ? [styleImage] : [])]), signal, suivi);

export const generateSceneImage = async (
  scene: Scene,
  stylePrompt: string,
  allCharacters: Character[],
  allEnvironments: Environment[],
  config: GenConfig = { resolution: "1K", aspectRatio: "16:9" },
  signal?: AbortSignal,
  suivi?: SuiviImageOptions,
  styleImage?: string,
): Promise<string> => {
  const [personnages, decors, referenceGroupe] = await preparerReferencesScene(scene, allCharacters, allEnvironments);
  const {
    description, promptImage, location, environmentId, environmentDetail, customVisualPrompt,
    charactersPresent, referencesPrioritaires, originalTextExcerpt, sourcesVisuelles,
    descriptionProvisoire, reperageIncertain, extraitEnAttente,
  } = scene;
  const citation = scene.momentIllustration;
  const momentIllustration = typeof citation === "string" && momentDansExtrait(citation, originalTextExcerpt)
    ? citation.trim().slice(0, 600) : undefined;
  const plan = {
    description, promptImage, location, environmentId, environmentDetail, customVisualPrompt,
    charactersPresent, referencesPrioritaires,
    sourcesVisuelles: Array.isArray(sourcesVisuelles) ? [] : undefined,
    empreinteExtrait: originalTextExcerpt && await empreinteAnalyse(originalTextExcerpt),
  };
  const planIllustre = { ...plan, descriptionProvisoire, reperageIncertain, extraitEnAttente, momentIllustration,
    descriptionDuMoment: momentIllustration ? scene.descriptionDuMoment : undefined, referenceGroupe };
  const argumentsPrecedents = async () => {
    const [anciennesFiches, anciensDecors] = await preparerReferencesScene(scene, allCharacters, allEnvironments, true);
    return [plan, stylePrompt, anciennesFiches, anciensDecors, config];
  };
  return callGemini("generateSceneImage", [planIllustre, stylePrompt, personnages, decors, config, ...(styleImage ? [styleImage] : [])], signal, suivi,
    styleImage ? undefined : argumentsPrecedents);
};

const preparerReferencesScene = async (scene: Scene, characters: Character[], environments: Environment[], anciennePresentation = false) => {
  const { presents, images, imagesGroupe } = referencesScene(scene.charactersPresent ?? [], characters, scene.referencesPrioritaires);
  const referenceGroupe = !anciennePresentation && imagesGroupe.length > 0
    ? await composerReferencesGroupe(imagesGroupe.map(c => ({ id: c.id, url: c.imageUrl ?? "" }))) : undefined;
  const individuelles = referenceGroupe ? images.slice(0, REFERENCES_PERSONNAGE_MAX - 1) : images;
  const decor = environments.find(e => scene.environmentId && e.id === scene.environmentId);
  return Promise.all([
    Promise.all(presents.map(async c => {
      const image = individuelles.includes(c) ? c.imageUrl : undefined;
      const portrait = image && !anciennePresentation ? await portraitDeReference(image) : undefined;
      return {
        id: c.id, name: c.name, anciensNoms: anciennePresentation ? undefined : c.anciensNoms,
        status: c.imageUrl ? "completed" : c.status,
        physicalDescription: c.physicalDescription, promptImage: c.promptImage,
        imageUrl: portrait?.url ?? (image ? await optimiserReference(image) : undefined),
        referenceVueUnique: portrait?.vueUnique || undefined,
      };
    })),
    decor ? optimiserReference(decor.imageUrl ?? "").then(imageUrl => [{ ...decor, imageUrl: imageUrl || undefined }]) : [],
    referenceGroupe,
  ]);
};

export const editGeneratedImage = async (
  base64Image: string, prompt: string, referenceImage?: string, config?: GenConfig, signal?: AbortSignal, suivi?: SuiviImageOptions,
): Promise<string> =>
  callGemini("editGeneratedImage", [base64Image, prompt, referenceImage && await optimiserReference(referenceImage), config], signal, suivi);

export const reprendreRetouche = (signal: AbortSignal, suivi: SuiviImageOptions) =>
  callGemini("editGeneratedImage", [], signal, { ...suivi, reprise: true, conserverEntrees: true });

export const createCharacterFromPrompt = (userPrompt: string): Promise<Omit<Character, "id" | "status" | "imageUrl">> =>
  callGemini("createCharacterFromPrompt", [userPrompt]);

export const createSceneFromPrompt = (
  userPrompt: string,
  availableCharacters: string[]
): Promise<Omit<Scene, "id" | "status" | "imageUrl">> => callGemini("createSceneFromPrompt", [userPrompt, availableCharacters]);

export const createEnvironmentFromPrompt = (
  userPrompt: string
): Promise<Omit<Environment, "id" | "status" | "imageUrl">> => callGemini("createEnvironmentFromPrompt", [userPrompt]);

export const sendChatMessage = (
  history: any[],
  message: string,
  image?: string,
  projet?: ContexteProjet
): Promise<string> => callGemini("sendChatMessage", [history, message, image, projet, langueCourante()]);
