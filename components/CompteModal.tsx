import { useEffect, useRef, useState, type FormEvent, type Ref } from "react";
import { agirSurCompte, deconnecterCompte, supprimerCle, type ActionCompte, type EtatCompte } from "../services/compteService";
import { ouvrirAccesGemini } from "../services/accesGemini";

export type LienCompte = { action: "confirmation" | "nouveau-mot-de-passe"; token: string };
const bouton = "min-h-11 rounded-lg border border-slate-600 px-3 text-sm text-slate-200 hover:bg-slate-800 disabled:opacity-60";
const boutonPrincipal = "min-h-11 rounded-lg bg-sky-300 px-4 text-sm font-semibold text-slate-950 disabled:opacity-60";
const champ = "min-h-11 w-full rounded-lg border border-slate-600 bg-slate-950 px-3 text-white";

type ChampMotDePasseProps = {
  nom: "motDePasse" | "confirmationMotDePasse";
  libelle: string;
  renouvellement: boolean;
  occupe: boolean;
  champRef?: Ref<HTMLInputElement>;
  onChange?: () => void;
};

function ChampMotDePasse({ nom, libelle, renouvellement, occupe, champRef, onChange }: ChampMotDePasseProps) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="space-y-1">
      <label htmlFor={nom} className="block text-sm">{libelle}</label>
      <div className="flex items-center gap-2">
        <input ref={champRef} id={nom} name={nom} className={`${champ} min-w-0`}
          type={visible ? "text" : "password"} autoComplete={renouvellement ? "new-password" : "current-password"}
          autoCapitalize="none" spellCheck={false} minLength={renouvellement ? 12 : 1} maxLength={72}
          aria-describedby={renouvellement ? "consigne-mot-de-passe" : undefined}
          readOnly={occupe} onChange={onChange} required />
        <button type="button" className={`${bouton} shrink-0`} aria-controls={nom}
          aria-label={`${visible ? "Masquer" : "Afficher"} ${nom === "motDePasse" ? "le mot de passe" : "la confirmation"}`}
          onClick={() => setVisible((precedent) => !precedent)}>
          {visible ? "Masquer" : "Afficher"}
        </button>
      </div>
    </div>
  );
}

type Props = {
  etat: EtatCompte;
  lien: LienCompte | null;
  depuisAccueil: boolean;
  onFermer: () => void;
  onChangerCompte: (etat: EtatCompte) => void;
  onCopier: () => Promise<string>;
  avantDeconnexion: () => Promise<void>;
};

export default function CompteModal({ etat, lien, depuisAccueil, onFermer, onChangerCompte, onCopier, avantDeconnexion }: Props) {
  const [mode, setMode] = useState<ActionCompte | "gestion">(lien?.action ?? (etat.compte ? "gestion" : "connexion"));
  const [occupe, setOccupe] = useState(false);
  const [erreur, setErreur] = useState("");
  const [message, setMessage] = useState("");
  const dialogue = useRef<HTMLDialogElement>(null);
  const confirmation = useRef<HTMLInputElement>(null);
  const dansCadre = window.top !== window;
  const demandeEmail = ["connexion", "inscription", "recuperation"].includes(mode);
  const nouveauMotDePasse = mode === "inscription" || mode === "nouveau-mot-de-passe";
  const demandeMotDePasse = mode === "connexion" || nouveauMotDePasse;

  useEffect(() => {
    const element = dialogue.current;
    element?.showModal();
    return () => { element?.close(); };
  }, []);

  const choisir = (suivant: typeof mode) => {
    setErreur("");
    setMessage("");
    setMode(suivant);
  };

  const executer = async (traiter: () => Promise<void>) => {
    if (occupe) return;
    setOccupe(true);
    setErreur("");
    setMessage("");
    try {
      await traiter();
    } catch (e) {
      setErreur(e instanceof Error && !(e instanceof TypeError) ? e.message : "Le service de compte est injoignable.");
    } finally {
      setOccupe(false);
    }
  };

  const envoyer = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (mode === "gestion") return;
    const formulaire = event.currentTarget;
    const champs = new FormData(formulaire);
    const motDePasse = String(champs.get("motDePasse") ?? "");
    if (nouveauMotDePasse && motDePasse !== champs.get("confirmationMotDePasse")) {
      confirmation.current?.setCustomValidity("Les deux mots de passe doivent être identiques.");
      confirmation.current?.reportValidity();
      return;
    }
    if (demandeMotDePasse && new TextEncoder().encode(motDePasse).length > 72) {
      setErreur("Le mot de passe est trop long. Choisissez un mot de passe plus court.");
      return;
    }
    void executer(async () => {
      const resultat = await agirSurCompte(mode, {
        email: String(champs.get("email") ?? ""),
        motDePasse,
        token: lien?.token,
        idAttendu: mode === "connexion" ? etat.compte?.id : undefined,
      });
      formulaire.reset();
      if (mode === "connexion") {
        onChangerCompte(resultat);
        onFermer();
        return;
      }
      if (mode === "nouveau-mot-de-passe" && etat.compte) {
        onChangerCompte({ compte: null });
        onFermer();
        return;
      }
      setMode("connexion");
      setMessage({
        inscription: "Si l’inscription peut aboutir, vous recevrez un lien de confirmation par e-mail.",
        recuperation: "Si cette adresse est associée à un compte, vous recevrez un lien de réinitialisation.",
        confirmation: "Adresse confirmée. Vous pouvez vous connecter.",
        "nouveau-mot-de-passe": "Mot de passe modifié. Vous pouvez vous reconnecter.",
      }[mode]);
    });
  };

  const effacerErreurConfirmation = () => confirmation.current?.setCustomValidity("");

  const titre = {
    gestion: "Mon compte", connexion: "Connexion", inscription: "Créer un compte",
    recuperation: "Mot de passe oublié", confirmation: "Confirmer votre adresse",
    "nouveau-mot-de-passe": "Choisir un nouveau mot de passe",
  }[mode];

  return (
    <dialog
      ref={dialogue}
      aria-labelledby="titre-compte"
      className="w-[calc(100%-2rem)] max-w-md max-h-[calc(100%-2rem)] rounded-2xl border border-slate-700 bg-slate-900 p-5 text-slate-100 shadow-2xl backdrop:bg-slate-950/85 sm:p-6"
      onCancel={(event) => { event.preventDefault(); if (!occupe) onFermer(); }}
    >
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 id="titre-compte" className="text-xl font-bold">{titre}</h2>
        <button type="button" className={bouton} onClick={onFermer} disabled={occupe}>Fermer</button>
      </div>
      {dansCadre ? (
        <p className="text-sm text-slate-300">Les comptes sont disponibles dans l’application ouverte directement. <a href={window.location.origin} target="_blank" rel="noopener noreferrer" className="text-sky-300 underline">Ouvrir CharacGen</a></p>
      ) : mode === "gestion" && etat.compte ? (
        <div className="space-y-4">
          <div className="space-y-1 break-words text-sm text-slate-300">
            <p className="font-medium text-white">{etat.compte.email}</p>
            <p>Les récits créés dans ce compte sont sauvegardés en ligne.</p>
            <p>{etat.openai ? "OpenAI est actif pour ce compte." : etat.gemini ? "Clé Gemini enregistrée." : "Aucune clé Gemini enregistrée."}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={bouton} disabled={occupe} onClick={() => { onFermer(); ouvrirAccesGemini(); }}>
              {etat.openai ? "Accès OpenAI" : "Gérer la clé Gemini"}
            </button>
            {etat.openai && etat.gemini && (
              <button type="button" className={bouton} disabled={occupe} onClick={() => void executer(async () => {
                onChangerCompte(await supprimerCle(etat.compte!.id, AbortSignal.timeout(10_000)));
                setMessage("Clé Gemini retirée.");
              })}>Retirer la clé Gemini</button>
            )}
            <button type="button" className={bouton} disabled={occupe} onClick={() => choisir("connexion")}>Renouveler la connexion</button>
            {depuisAccueil && (
              <>
                <button type="button" className={bouton} disabled={occupe} onClick={() => void executer(async () => setMessage(await onCopier()))}>Copier mes récits locaux</button>
                <button type="button" className={bouton} disabled={occupe} onClick={() => void executer(async () => {
                  await avantDeconnexion();
                  await deconnecterCompte(etat.compte!.id);
                  onChangerCompte({ compte: null });
                  onFermer();
                })}>Se déconnecter</button>
              </>
            )}
          </div>
        </div>
      ) : (
        <form key={mode} onSubmit={envoyer} className="space-y-4">
          {mode === "inscription" && <p className="text-sm text-slate-300">Un lien de confirmation sera envoyé à cette adresse.</p>}
          {demandeEmail && (
            <label className="block space-y-1 text-sm">
              <span>Adresse e-mail</span>
              <input className={champ} name="email" type="email" maxLength={254} autoComplete="email" defaultValue={etat.compte?.email} readOnly={occupe || !!etat.compte} required />
            </label>
          )}
          {demandeMotDePasse && (
            <ChampMotDePasse nom="motDePasse" libelle="Mot de passe" renouvellement={nouveauMotDePasse}
              occupe={occupe} onChange={effacerErreurConfirmation} />
          )}
          {nouveauMotDePasse && (
            <>
              <p id="consigne-mot-de-passe" className="text-sm text-slate-400">12 caractères minimum.</p>
              <ChampMotDePasse nom="confirmationMotDePasse" libelle="Confirmer le mot de passe" renouvellement
                occupe={occupe} champRef={confirmation} onChange={effacerErreurConfirmation} />
            </>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" className={boutonPrincipal} disabled={occupe}>
              {occupe ? "En cours…" : { connexion: "Se connecter", inscription: "Créer le compte", recuperation: "Envoyer un lien", confirmation: "Confirmer", "nouveau-mot-de-passe": "Changer le mot de passe" }[mode]}
            </button>
            {mode === "connexion" ? (
              <>
                {!etat.compte && <button type="button" className={bouton} disabled={occupe} onClick={() => choisir("inscription")}>Créer un compte</button>}
                <button type="button" className={bouton} disabled={occupe} onClick={() => choisir("recuperation")}>Mot de passe oublié</button>
              </>
            ) : <button type="button" className={bouton} disabled={occupe} onClick={() => choisir("connexion")}>Connexion</button>}
          </div>
        </form>
      )}
      {message && <p className="mt-4 text-sm text-sky-200" role="status">{message}</p>}
      {erreur && <p className="mt-4 text-sm text-red-300" role="alert">{erreur}</p>}
    </dialog>
  );
}
