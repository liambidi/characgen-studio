import { useLayoutEffect, useRef, useState } from "react";
import { signalerAccesGeminiRefuse } from "./accesGemini";
import { lireSuiviAnalyse, modifierSuiviAnalyse } from "./dataService";
import { demanderArretAnalyse, ErreurSuiviAnalyse, preparerAnalyse, suivreAnalyse } from "./geminiService";
import type { DemandeAnalyse, FinAnalyse, SuiviAnalyse } from "./tachesAnalyse";
import { t } from './langue.ts';

type Options = {
  id: string;
  compte?: string;
  ouvert: boolean;
  sauvegarder: () => Promise<boolean>;
  debut: (travail: SuiviAnalyse) => void;
  partiel: (travail: SuiviAnalyse, scenes: any[]) => void;
  fin: (travail: SuiviAnalyse, etat: FinAnalyse, signal: AbortSignal) => Promise<void>;
};

const messageDe = (e: unknown) => e instanceof Error ? e.message : t("Le suivi de l’analyse est indisponible.");

const messageFinal = (fin: FinAnalyse, arretDemande: boolean): string => {
  switch (fin.etat) {
    case "arrete":
      return fin.interruption === "avant-demarrage"
        ? t("Le serveur a confirmé l’arrêt avant le démarrage de l’analyse.")
        : t("Le serveur a confirmé l’interruption de l’analyse.");
    case "expire":
      return fin.arretDemande || arretDemande
        ? t("Le délai du serveur est dépassé. L’interruption du traitement reste non confirmée.")
        : t("Le traitement a dépassé le délai du serveur.");
    case "indisponible":
      return t("Le résultat de cette analyse n’est plus disponible.");
    case "erreur":
      return [t(fin.message || "L’analyse a échoué."), arretDemande ? t("L’interruption reste non confirmée.") : ""].filter(Boolean).join(" ");
    case "termine":
      return arretDemande ? t("Le serveur a terminé l’analyse malgré la demande d’arrêt.") : "";
  }
};

export const useSuiviAnalyse = (options: Options) => {
  const { id, compte, ouvert } = options;
  const headersCompte = compte ? { "X-CharacGen-Compte": compte } : {};
  const optionsRef = useRef(options);
  useLayoutEffect(() => { optionsRef.current = options; }, [options]);
  const operation = useRef<AbortController | null>(null);
  const demandeArret = useRef<AbortController | null>(null);
  const arret = useRef(false);
  const [travail, setTravail] = useState<SuiviAnalyse | null>(null);
  const [occupe, setOccupe] = useState(false);
  const [arretEnCours, setArretEnCours] = useState(false);
  const [progression, setProgression] = useState("");
  const [message, setMessage] = useState("");
  const [sessionExpiree, setSessionExpiree] = useState(false);

  const executer = async (demande?: DemandeAnalyse, contexte?: Pick<SuiviAnalyse, "cible" | "remplacement" | "debutSuite">) => {
    if (operation.current) return;
    const controleur = new AbortController();
    const { signal } = controleur;
    operation.current = controleur;
    setOccupe(true);
    setMessage("");
    setSessionExpiree(false);
    setProgression(demande ? t("Préparation de l’analyse…") : "");

    const suivre = async () => {
      let suivi = await lireSuiviAnalyse(compte, id);
      signal.throwIfAborted();
      let acces: Awaited<ReturnType<typeof preparerAnalyse>>["acces"] | undefined;
      if (!suivi && demande) {
        const preparation = await preparerAnalyse(demande, { signal, onProgress: setProgression });
        if (preparation.headersCompte["X-CharacGen-Compte"] !== compte) {
          throw new ErreurSuiviAnalyse(t("Reconnectez-vous au compte de ce récit pour lancer l’analyse."), 401);
        }
        if (!await optionsRef.current.sauvegarder()) {
          throw new Error(t("Enregistrez le récit pour pouvoir retrouver l’analyse avant de la lancer."));
        }
        signal.throwIfAborted();
        const nouveau = { ...preparation.travail, ...contexte, lanceLe: Date.now() };
        suivi = await modifierSuiviAnalyse(compte, id, (actuel) => actuel ? undefined : nouveau);
        signal.throwIfAborted();
        if (suivi?.jobId === nouveau.jobId) {
          acces = preparation.acces;
          setTravail(suivi);
          try {
            await preparation.lancer();
          } catch (e) {
            signal.throwIfAborted();
            // Une coupure pendant l'envoi ne permet pas de savoir si Netlify
            // l'a reçu. Le suivi conserve l'identifiant de cette tentative.
            setMessage(t("{0} Vérification du démarrage sur le serveur…", messageDe(e)));
          }
        }
      }

      signal.throwIfAborted();
      setTravail(suivi);
      if (!suivi) return;
      const suiviCourant = suivi;
      optionsRef.current.debut(suiviCourant);
      const fin = await suivreAnalyse(suiviCourant, headersCompte, {
        signal,
        onProgress: setProgression,
        onPartial: ({ scenes }) => optionsRef.current.partiel(suiviCourant, scenes),
      });
      signal.throwIfAborted();
      if (fin.etat === "erreur" && acces) signalerAccesGeminiRefuse(acces, fin.code, fin.message || "");
      const suiviFinal = await lireSuiviAnalyse(compte, id);
      signal.throwIfAborted();
      const arretDemande = arret.current || (suiviFinal?.jobId === suiviCourant.jobId && suiviFinal.arretDemande);
      const conclusion = messageFinal(fin, Boolean(arretDemande));
      setMessage(conclusion);
      try {
        await optionsRef.current.fin(suiviCourant, fin, signal);
      } catch (e) {
        throw new ErreurSuiviAnalyse([conclusion, messageDe(e)].filter(Boolean).join(" "));
      }
      signal.throwIfAborted();
      await modifierSuiviAnalyse(compte, id, (actuel) => actuel?.jobId === suiviCourant.jobId ? null : undefined);
      if (signal.aborted) return;
      setTravail(null);
      setMessage(messageFinal(fin, Boolean(arretDemande || arret.current)));
      return demande?.tache === suiviCourant.tache && contexte?.cible?.id === suiviCourant.cible?.id && fin.etat === "termine"
        ? fin.resultat : undefined;
    };

    try {
      // L'enregistrement atomique empêche un deuxième envoi. Le verrou du
      // navigateur évite aussi que deux onglets appliquent le même résultat.
      if (!navigator.locks) return await suivre();
      return await navigator.locks.request(`characgen-analyse:${compte ?? "local"}:${id}`, { ifAvailable: true }, async (verrou) => {
        signal.throwIfAborted();
        if (verrou) return suivre();
        const suivi = await lireSuiviAnalyse(compte, id);
        signal.throwIfAborted();
        setTravail(suivi);
        setMessage(t("Ce récit est déjà suivi dans un autre onglet."));
      });
    } catch (e) {
      if (!signal.aborted && (e as Error)?.name !== "AbortError") {
        setMessage(messageDe(e));
        setSessionExpiree(e instanceof ErreurSuiviAnalyse && (e.status === 401 || e.status === 403));
      }
    } finally {
      if (operation.current === controleur) {
        operation.current = null;
        setOccupe(false);
        setProgression("");
        setArretEnCours(false);
        arret.current = false;
      }
    }
  };

  useLayoutEffect(() => {
    if (ouvert) void executer();
    return () => {
      operation.current?.abort();
      operation.current = null;
      demandeArret.current?.abort();
      demandeArret.current = null;
      arret.current = false;
      setTravail(null);
      setOccupe(false);
      setArretEnCours(false);
      setProgression("");
      setMessage("");
      setSessionExpiree(false);
    };
  }, [compte, id, ouvert]);

  const arreter = async () => {
    if (!travail || arret.current) return;
    arret.current = true;
    const demande = new AbortController();
    demandeArret.current = demande;
    setArretEnCours(true);
    setMessage(t("Envoi de la demande d’arrêt…"));
    const controleur = operation.current;
    try {
      await modifierSuiviAnalyse(compte, id, (actuel) =>
        actuel?.jobId === travail.jobId ? { ...actuel, arretDemande: true } : undefined);
      demande.signal.throwIfAborted();
      const etat = await demanderArretAnalyse(travail.jobId, headersCompte, demande.signal);
      if (demande.signal.aborted || (controleur && controleur !== operation.current)) return;
      setMessage(etat.etat === "arret-demande" ? t("Arrêt demandé. Le serveur termine les appels IA déjà envoyés.")
        : etat.etat === "termine" ? t("L’analyse était terminée quand la demande d’arrêt est arrivée.")
          : "");
      if (!operation.current) void executer();
    } catch (e) {
      if (demande.signal.aborted || (controleur && controleur !== operation.current)) return;
      arret.current = false;
      setArretEnCours(false);
      setMessage(t("L’arrêt reste non confirmé. {0}", messageDe(e)));
      setSessionExpiree(e instanceof ErreurSuiviAnalyse && (e.status === 401 || e.status === 403));
    } finally {
      if (demandeArret.current === demande) demandeArret.current = null;
    }
  };

  return { travail, occupe, arretEnCours, progression, message, sessionExpiree, executer, arreter };
};
