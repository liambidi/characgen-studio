import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import {
  accesGeminiActif,
  annulerAccesGemini,
  lireDemandeAcces,
  oublierAccesGemini,
  suivreDemandeAcces,
  validerAccesGemini,
  verifierAccesGemini,
  type AccesGemini,
} from "../services/accesGemini";
import { sauvegarderCle, supprimerCle, type EtatCompte } from "../services/compteService";

type Props = { etat: EtatCompte; onChangerCompte: (etat: EtatCompte) => void; onOuvrirCompte?: () => void };

function AccesOpenAI({ message }: { message: string }) {
  const dialogue = useRef<HTMLDialogElement>(null);
  const requete = useRef<AbortController | null>(null);
  const [verification, setVerification] = useState(false);
  const [etat, setEtat] = useState({ message, erreur: Boolean(message) });
  useEffect(() => {
    const element = dialogue.current;
    element?.showModal();
    return () => { requete.current?.abort(); element?.close(); };
  }, []);

  const verifier = async () => {
    if (requete.current) return;
    const controleur = new AbortController();
    requete.current = controleur;
    setVerification(true);
    setEtat({ message: "", erreur: false });
    try {
      await verifierAccesGemini({ type: "openai", images: true }, controleur.signal);
      setEtat({ message: "OpenAI reconnaît la clé pour les deux modèles.", erreur: false });
    } catch (e) {
      if (!controleur.signal.aborted) {
        setEtat({ message: e instanceof Error ? e.message : "La vérification OpenAI a échoué.", erreur: true });
      }
    } finally {
      requete.current = null;
      if (!controleur.signal.aborted) setVerification(false);
    }
  };

  return (
    <dialog
      ref={dialogue}
      aria-labelledby="titre-acces-openai"
      className="w-[calc(100%-2rem)] max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-5 text-slate-100 shadow-2xl backdrop:bg-slate-950/85 sm:p-6"
      onCancel={(event) => { event.preventDefault(); annulerAccesGemini(); }}
    >
      <h2 id="titre-acces-openai" className="text-xl font-bold">Accès OpenAI</h2>
      <p className="mt-3 text-sm text-slate-300">OpenAI traite le texte et les illustrations pour ce compte. La clé reste sur le serveur et les générations sont facturées au projet OpenAI associé.</p>
      {etat.message && <p role={etat.erreur ? "alert" : "status"} className={`mt-3 text-sm ${etat.erreur ? "text-red-300" : "text-sky-200"}`}>{etat.message}</p>}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button type="button" className="min-h-11 rounded-lg px-3 text-sm text-slate-300 hover:bg-slate-800" onClick={annulerAccesGemini}>Fermer</button>
        <button type="button" className="min-h-11 rounded-lg bg-sky-300 px-4 text-sm font-semibold text-slate-950 disabled:opacity-60"
          disabled={verification} onClick={() => { void verifier(); }}>
          {verification ? "Vérification…" : "Vérifier l’accès"}
        </button>
      </div>
    </dialog>
  );
}

function FormulaireAcces({ images, message, etat, onChangerCompte, onOuvrirCompte }: Props & { images: boolean; message: string }) {
  const [proprietaire, setProprietaire] = useState(false);
  const [usagePayant, setUsagePayant] = useState(etat.images ?? false);
  const [verification, setVerification] = useState(false);
  const [erreur, setErreur] = useState("");
  const dialogue = useRef<HTMLDialogElement>(null);
  const champ = useRef<HTMLInputElement>(null);
  const requete = useRef<AbortController | null>(null);
  const modeProprietaire = proprietaire && !images;

  useEffect(() => {
    const element = dialogue.current;
    element?.showModal();
    return () => {
      requete.current?.abort();
      element?.close();
    };
  }, []);

  const connecter = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (requete.current) return;
    const secret = champ.current?.value.trim();
    if (!secret) return;

    const controleur = new AbortController();
    requete.current = controleur;
    setErreur("");
    setVerification(true);
    try {
      const selection: AccesGemini = modeProprietaire
        ? { type: "proprietaire", secret, images: false }
        : { type: "personnel", secret, images: usagePayant };
      if (etat.compte && !modeProprietaire) {
        await verifierAccesGemini(selection, controleur.signal);
        const nouveau = await sauvegarderCle(etat.compte.id, secret, usagePayant, controleur.signal);
        onChangerCompte(nouveau);
      } else {
        await validerAccesGemini(selection, controleur.signal);
      }
    } catch (e) {
      if (controleur.signal.aborted) return;
      setErreur(e instanceof Error && !(e instanceof TypeError) ? e.message : "Le serveur Gemini est injoignable.");
      champ.current?.focus();
    } finally {
      requete.current = null;
      if (!controleur.signal.aborted) setVerification(false);
    }
  };

  const effacer = async () => {
    if (requete.current) return;
    if (!etat.compte || !etat.gemini || modeProprietaire) {
      oublierAccesGemini();
      return;
    }
    const controleur = new AbortController();
    requete.current = controleur;
    setVerification(true);
    setErreur("");
    try {
      onChangerCompte(await supprimerCle(etat.compte.id, controleur.signal));
      oublierAccesGemini();
    } catch (e) {
      if (!controleur.signal.aborted) setErreur(e instanceof Error ? e.message : "Impossible de retirer la clé.");
    } finally {
      requete.current = null;
      if (!controleur.signal.aborted) setVerification(false);
    }
  };

  const annuler = () => {
    requete.current?.abort();
    annulerAccesGemini();
  };

  return (
    <dialog
      ref={dialogue}
      aria-labelledby="titre-acces-gemini"
      className="w-[calc(100%-2rem)] max-w-md max-h-[calc(100%-2rem)] rounded-2xl border border-slate-700 bg-slate-900 p-5 text-slate-100 shadow-2xl backdrop:bg-slate-950/85 sm:p-6"
      onCancel={(event) => { event.preventDefault(); annuler(); }}
    >
      <form onSubmit={connecter} className="space-y-4" autoComplete="off">
        <h2 id="titre-acces-gemini" className="text-xl font-bold">Accès Gemini</h2>
        {images ? (
          <p className="text-sm text-slate-300">Les illustrations nécessitent une clé Gemini liée à un projet Google avec la facturation activée.</p>
        ) : (
          <div className="flex flex-wrap gap-2 text-sm" role="group" aria-label="Type d’accès">
            {[false, true].map((mode) => (
              <button
                key={String(mode)}
                type="button"
                aria-pressed={modeProprietaire === mode}
                disabled={verification}
                onClick={() => { setProprietaire(mode); setErreur(""); }}
                className="min-h-11 rounded-lg border border-slate-600 px-3 aria-pressed:border-sky-300 aria-pressed:bg-sky-400/15"
              >
                {mode ? "Accès propriétaire" : "Ma clé Gemini"}
              </button>
            ))}
          </div>
        )}

        <div>
          <label htmlFor="secret-gemini" className="mb-1.5 block text-sm font-medium">
            {modeProprietaire ? "Code d’accès propriétaire" : "Clé API Gemini"}
          </label>
          <input
            ref={champ}
            id="secret-gemini"
            key={String(modeProprietaire)}
            type="password"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            maxLength={512}
            required
            readOnly={verification}
            className="min-h-11 w-full rounded-lg border border-slate-600 bg-slate-950 px-3 text-white focus:border-sky-300 focus:outline-none"
          />
        </div>

        {modeProprietaire ? (
          <p className="text-sm text-slate-300">La clé du propriétaire reste sur le serveur et donne accès aux modèles de texte du quota gratuit.</p>
        ) : (
          <>
            <label className="flex items-start gap-2 text-sm text-slate-200">
              <input
                type="checkbox"
                checked={usagePayant}
                disabled={verification}
                required={images}
                onChange={(event) => setUsagePayant(event.target.checked)}
                className="mt-1 accent-sky-400"
              />
              <span>Autoriser les modèles payants, y compris pour les illustrations</span>
            </label>
            {!images && !usagePayant && (
              <p className="text-sm text-slate-400">Le quota gratuit s’applique aux projets Google sans facturation activée.</p>
            )}
            <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer" className="inline-block text-sm text-sky-300 underline underline-offset-2">
              Créer une clé dans Google AI Studio
            </a>
          </>
        )}

        <p className="text-sm text-slate-400">
          {etat.compte && !modeProprietaire
            ? etat.gemini ? "Une clé est enregistrée. Saisissez une nouvelle clé pour la remplacer ou modifier l’autorisation des modèles payants."
              : "Votre clé sera chiffrée et enregistrée dans ce compte."
            : "Cet accès reste en mémoire dans cet onglet jusqu’au rechargement."}
        </p>
        {!etat.compte && !modeProprietaire && onOuvrirCompte && (
          <button type="button" className="text-sm text-sky-300 underline" disabled={verification} onClick={() => { annuler(); onOuvrirCompte(); }}>
            Se connecter pour garder ma clé
          </button>
        )}
        {(erreur || message) && <p role="alert" className="text-sm text-red-300">{erreur || message}</p>}

        <div className="flex flex-wrap justify-end gap-2">
          {(accesGeminiActif() || (etat.gemini && !modeProprietaire)) && (
            <button
              type="button"
              className="mr-auto min-h-11 px-2 text-sm text-slate-300 underline"
              disabled={verification}
              onClick={() => { void effacer(); }}
            >
              {etat.gemini && !modeProprietaire ? "Retirer la clé du compte" : "Effacer mon accès"}
            </button>
          )}
          <button type="button" className="min-h-11 rounded-lg px-3 text-sm text-slate-300 hover:bg-slate-800" onClick={annuler}>Annuler</button>
          <button type="submit" disabled={verification} className="min-h-11 rounded-lg bg-sky-300 px-4 text-sm font-semibold text-slate-950 disabled:opacity-60">
            {verification ? "Vérification…" : etat.compte && !modeProprietaire ? "Vérifier et enregistrer" : "Vérifier et continuer"}
          </button>
        </div>
      </form>
    </dialog>
  );
}

export default function AccesGeminiModal(props: Props) {
  const demande = useSyncExternalStore(suivreDemandeAcces, lireDemandeAcces);
  if (!demande) return null;
  return props.etat.openai
    ? <AccesOpenAI message={demande.message} />
    : <FormulaireAcces {...props} images={demande.images} message={demande.message} />;
}
