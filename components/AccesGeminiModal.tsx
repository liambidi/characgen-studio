import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import {
  annulerAccesGemini, lireDemandeAcces, lireTypeAcces, oublierAccesGemini,
  suivreDemandeAcces, validerAccesGemini, verifierAccesGemini, type AccesGemini,
} from "../services/accesGemini";
import { sauvegarderCle, supprimerCle, type EtatCompte } from "../services/compteService";
import { t } from '../services/langue';

type Props = { etat: EtatCompte; onChangerCompte: (etat: EtatCompte) => void; onOuvrirCompte?: () => void };
type Mode = "gemini" | "openai" | "proprietaire" | "openai-serveur";

function FormulaireAcces({ images, message, etat, onChangerCompte, onOuvrirCompte }: Props & { images: boolean; message: string }) {
  const typeActif = lireTypeAcces();
  const cleEnregistree = etat.fournisseurCle ?? (etat.gemini ? "gemini" : undefined);
  const [choix, setChoix] = useState<Mode>(() => {
    if (typeActif === "openai" || (!typeActif && etat.openai && etat.fournisseurCle === undefined)) return "openai-serveur";
    if (typeActif === "openai-personnel" || typeActif === "openai-compte") return "openai";
    if (typeActif === "proprietaire" && !images) return "proprietaire";
    return cleEnregistree ?? "gemini";
  });
  const [usagePayant, setUsagePayant] = useState(cleEnregistree === "gemini" && etat.images === true);
  const [verification, setVerification] = useState(false);
  const [erreur, setErreur] = useState("");
  const dialogue = useRef<HTMLDialogElement>(null);
  const champ = useRef<HTMLInputElement>(null);
  const requete = useRef<AbortController | null>(null);
  const mode = choix === "proprietaire" && images ? "gemini" : choix;
  const fournisseur = mode === "openai" ? "openai" : "gemini";
  const personnel = mode === "openai" || mode === "gemini";
  const serveur = mode === "openai-serveur";
  const labelFournisseur = { openai: "OpenAI", gemini: "Gemini" };
  const nom = labelFournisseur[fournisseur];
  const cleDeCeFournisseur = personnel && cleEnregistree === fournisseur;
  const accesTemporaire = typeActif === "proprietaire" || typeActif === "personnel" || typeActif === "openai-personnel";

  useEffect(() => {
    const element = dialogue.current;
    element?.showModal();
    return () => { requete.current?.abort(); element?.close(); };
  }, []);

  const executer = async (action: (signal: AbortSignal) => Promise<void>) => {
    if (requete.current) return;
    const controleur = new AbortController();
    requete.current = controleur;
    setErreur("");
    setVerification(true);
    try {
      await action(controleur.signal);
    } catch (e) {
      if (controleur.signal.aborted) return;
      setErreur(e instanceof Error && !(e instanceof TypeError) ? e.message : t("Le service d’accès IA est injoignable."));
      champ.current?.focus();
    } finally {
      requete.current = null;
      if (!controleur.signal.aborted) setVerification(false);
    }
  };

  const connecter = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void executer(async (signal) => {
      if (serveur) {
        await validerAccesGemini({ type: "openai", images: true }, signal);
        return;
      }
      const secret = champ.current?.value.trim();
      if (!secret) return;
      if (mode === "openai" && !usagePayant) throw new Error(t("Autorisez les appels payants pour utiliser OpenAI."));
      const selection: AccesGemini = mode === "proprietaire"
        ? { type: "proprietaire", secret, images: false }
        : mode === "openai" ? { type: "openai-personnel", secret, images: true }
        : { type: "personnel", secret, images: usagePayant };
      if (etat.compte && personnel) {
        if (fournisseur === "gemini") await verifierAccesGemini(selection, signal);
        const nouveau = await sauvegarderCle(etat.compte.id, fournisseur, secret, selection.images, signal);
        onChangerCompte(nouveau);
      } else {
        await validerAccesGemini(selection, signal);
      }
    });
  };

  const utiliserCleEnregistree = () => {
    const selection: AccesGemini = fournisseur === "openai"
      ? { type: "openai-compte", images: true }
      : { type: "compte", images: etat.images === true };
    void executer((signal) => validerAccesGemini(selection, signal));
  };

  const retirerCle = () => {
    if (!etat.compte) return;
    const id = etat.compte.id;
    void executer(async (signal) => {
      const nouveau = await supprimerCle(id, signal);
      annulerAccesGemini();
      onChangerCompte(nouveau);
    });
  };

  const annuler = () => {
    requete.current?.abort();
    annulerAccesGemini();
  };

  return (
    <dialog
      ref={dialogue}
      aria-labelledby="titre-acces-ia"
      className="w-[calc(100%-2rem)] max-w-md max-h-[calc(100%-2rem)] rounded-2xl border border-slate-700 bg-slate-900 p-5 text-slate-100 shadow-2xl backdrop:bg-slate-950/85 sm:p-6"
      onCancel={(event) => { event.preventDefault(); annuler(); }}
    >
      <form onSubmit={connecter} className="space-y-4" autoComplete="off">
        <h2 id="titre-acces-ia" className="text-xl font-bold">{t("Accès IA")}</h2>
        <div>
          <label htmlFor="fournisseur-ia" className="mb-1.5 block text-sm font-medium">{t("Fournisseur")}</label>
          <select
            id="fournisseur-ia"
            value={mode}
            disabled={verification}
            onChange={(event) => {
              const suivant = event.target.value as Mode;
              setChoix(suivant);
              setUsagePayant(suivant === "gemini" && cleEnregistree === "gemini" && etat.images === true);
              setErreur("");
            }}
            className="min-h-11 w-full rounded-lg border border-slate-600 bg-slate-950 px-3 text-white focus:border-indigo-300 focus:outline-none"
          >
            <option value="gemini">Gemini</option>
            <option value="openai">OpenAI</option>
            {!images && <option value="proprietaire">{t("Gemini · accès propriétaire")}</option>}
            {etat.openai && <option value="openai-serveur">{t("OpenAI · accès fourni par CharacGen")}</option>}
          </select>
        </div>

        {serveur ? (
          <p className="text-sm text-slate-300">{t("Cet accès couvre le texte et les illustrations. Les appels sont facturés au projet OpenAI associé.")}</p>
        ) : (
          <div>
            <label htmlFor="secret-ia" className="mb-1.5 block text-sm font-medium">
              {personnel ? t("Clé API {0}", nom) : t("Code d’accès propriétaire")}
            </label>
            <input ref={champ} id="secret-ia" key={mode} type="password" autoComplete="off" autoCapitalize="off"
              spellCheck={false} maxLength={512} required readOnly={verification}
              className="min-h-11 w-full rounded-lg border border-slate-600 bg-slate-950 px-3 text-white focus:border-indigo-300 focus:outline-none" />
          </div>
        )}

        {mode === "proprietaire" && (
          <p className="text-sm text-slate-300">{t("L’accès propriétaire Gemini utilise les modèles de texte du quota gratuit.")}</p>
        )}
        {personnel && (
          <>
            <label className="flex items-start gap-2 text-sm text-slate-200">
              <input type="checkbox" checked={usagePayant} disabled={verification} required={images || mode === "openai"}
                onChange={(event) => setUsagePayant(event.target.checked)} className="mt-1 accent-indigo-400" />
              <span>{mode === "openai" ? t("Autoriser les appels facturés à mon projet OpenAI") : t("Autoriser les modèles payants, y compris pour les illustrations")}</span>
            </label>
            {mode === "gemini" && images && (
              <p className="text-sm text-slate-400">{t("Gemini exige un projet Google avec la facturation activée pour les illustrations.")}</p>
            )}
            {mode === "gemini" && !images && !usagePayant && (
              <p className="text-sm text-slate-400">{t("Le quota gratuit s’applique aux projets Google sans facturation activée.")}</p>
            )}
            <a href={mode === "openai" ? "https://platform.openai.com/api-keys" : "https://aistudio.google.com/apikey"}
              target="_blank" rel="noopener noreferrer" className="inline-block text-sm text-indigo-200 underline underline-offset-2">
              {mode === "openai" ? t("Créer une clé sur la plateforme OpenAI") : t("Créer une clé dans Google AI Studio")}
            </a>
          </>
        )}

        {!serveur && (
          <p className="text-sm text-slate-400">
            {etat.compte && personnel
              ? cleEnregistree && !cleDeCeFournisseur
                ? t("Votre nouvelle clé sera chiffrée et remplacera votre clé {0} enregistrée.", labelFournisseur[cleEnregistree])
                : t("Votre clé sera chiffrée et enregistrée dans ce compte.")
              : t("Cet accès reste en mémoire dans cet onglet jusqu’au rechargement.")}
          </p>
        )}
        {!etat.compte && personnel && onOuvrirCompte && (
          <button type="button" className="text-sm text-indigo-200 underline" disabled={verification} onClick={() => { annuler(); onOuvrirCompte(); }}>
            {t("Se connecter pour garder ma clé")}
          </button>
        )}
        {(erreur || message) && <p role="alert" className="text-sm text-red-300">{erreur || message}</p>}

        <div className="flex flex-wrap justify-end gap-2">
          {cleDeCeFournisseur && (
            <button type="button" className="mr-auto min-h-11 px-2 text-sm text-slate-300 underline" disabled={verification} onClick={retirerCle}>
              {t("Retirer la clé") + " "}{nom}
            </button>
          )}
          {accesTemporaire && !cleDeCeFournisseur && (
            <button type="button" className="mr-auto min-h-11 px-2 text-sm text-slate-300 underline" disabled={verification} onClick={oublierAccesGemini}>
              {t("Effacer mon accès temporaire")}
            </button>
          )}
          {cleDeCeFournisseur && (!images || etat.images) && (
            <button type="button" className="min-h-11 rounded-lg border border-slate-600 px-3 text-sm text-slate-300" disabled={verification} onClick={utiliserCleEnregistree}>
              {t("Utiliser la clé enregistrée")}
            </button>
          )}
          <button type="button" className="min-h-11 rounded-lg px-3 text-sm text-slate-300 hover:bg-slate-800" onClick={annuler}>{t("Annuler")}</button>
          <button type="submit" disabled={verification} className="min-h-11 rounded-lg confirmation-atelier px-4 text-sm font-semibold text-white disabled:opacity-60">
            {verification ? t("Vérification…") : etat.compte && personnel ? t("Vérifier et enregistrer") : t("Vérifier et continuer")}
          </button>
        </div>
      </form>
    </dialog>
  );
}

export default function AccesGeminiModal(props: Props) {
  const demande = useSyncExternalStore(suivreDemandeAcces, lireDemandeAcces);
  return demande && <FormulaireAcces {...props} images={demande.images} message={demande.message} />;
}
