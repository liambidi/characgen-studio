import { useEffect, useRef, useState, type FormEvent, type Ref } from "react";
import { agirSurCompte, deconnecterCompte, type ActionCompte, type EtatCompte } from "../services/compteService";
import { ouvrirAccesGemini } from "../services/accesGemini";
import { t } from '../services/langue';

export type LienCompte = { action: "confirmation" | "nouveau-mot-de-passe"; token: string };
const bouton = "min-h-11 rounded-lg border border-slate-600 px-3 text-sm text-slate-200 hover:bg-slate-800 disabled:opacity-60";
const boutonPrincipal = "min-h-11 rounded-lg confirmation-atelier px-4 text-sm font-semibold text-white disabled:opacity-60";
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
          aria-label={`${visible ? t("Masquer") : t("Afficher")} ${nom === "motDePasse" ? t("le mot de passe") : t("la confirmation")}`}
          onClick={() => setVisible((precedent) => !precedent)}>
          {visible ? t("Masquer") : t("Afficher")}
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
  onSeeds: () => void;
  avantDeconnexion: () => Promise<void>;
};

export default function CompteModal({ etat, lien, depuisAccueil, onFermer, onChangerCompte, onCopier, onSeeds, avantDeconnexion }: Props) {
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
      setErreur(e instanceof Error && !(e instanceof TypeError) ? e.message : t("Le service de compte est injoignable."));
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
      confirmation.current?.setCustomValidity(t("Les deux mots de passe doivent être identiques."));
      confirmation.current?.reportValidity();
      return;
    }
    if (demandeMotDePasse && new TextEncoder().encode(motDePasse).length > 72) {
      setErreur(t("Le mot de passe est trop long. Choisissez un mot de passe plus court."));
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
        inscription: t("Si l’inscription peut aboutir, vous recevrez un lien de confirmation par e-mail."),
        recuperation: t("Si cette adresse est associée à un compte, vous recevrez un lien de réinitialisation."),
        confirmation: t("Adresse confirmée. Vous pouvez vous connecter."),
        "nouveau-mot-de-passe": t("Mot de passe modifié. Vous pouvez vous reconnecter."),
      }[mode]);
    });
  };

  const effacerErreurConfirmation = () => confirmation.current?.setCustomValidity("");

  const titre = {
    gestion: t("Mon compte"), connexion: t("Connexion"), inscription: t("Créer un compte"),
    recuperation: t("Mot de passe oublié"), confirmation: t("Confirmer votre adresse"),
    "nouveau-mot-de-passe": t("Choisir un nouveau mot de passe"),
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
        <button type="button" className={bouton} onClick={onFermer} disabled={occupe}>{t("Fermer")}</button>
      </div>
      {dansCadre ? (
        <p className="text-sm text-slate-300">{t("Les comptes sont disponibles dans l’application ouverte directement.") + " "}<a href={window.location.origin} target="_blank" rel="noopener noreferrer" className="text-indigo-200 underline">{t("Ouvrir CharacGen")}</a></p>
      ) : mode === "gestion" && etat.compte ? (
        <div className="space-y-4">
          <div className="space-y-1 break-words text-sm text-slate-300">
            <p className="font-medium text-white">{etat.compte.email}</p>
            <p>{t("Les récits créés dans ce compte sont sauvegardés en ligne.")}</p>
            <p>{etat.fournisseurCle === "openai" ? t("Clé OpenAI enregistrée.") : etat.gemini ? t("Clé Gemini enregistrée.") : t("Aucune clé API personnelle enregistrée.")}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={bouton} disabled={occupe} onClick={() => { onFermer(); ouvrirAccesGemini(); }}>
              {t("Accès IA")}
            </button>
            <button type="button" className={bouton} disabled={occupe} onClick={() => choisir("connexion")}>{t("Renouveler la connexion")}</button>
            <button type="button" className={bouton} disabled={occupe} onClick={() => { onFermer(); onSeeds(); }}>{t('Seeds visuelles')}</button>
            {depuisAccueil && (
              <>
                <button type="button" className={bouton} disabled={occupe} onClick={() => void executer(async () => setMessage(await onCopier()))}>{t("Copier mes récits locaux")}</button>
                <button type="button" className={bouton} disabled={occupe} onClick={() => void executer(async () => {
                  await avantDeconnexion();
                  await deconnecterCompte(etat.compte!.id);
                  onChangerCompte({ compte: null });
                  onFermer();
                })}>{t("Se déconnecter")}</button>
              </>
            )}
          </div>
        </div>
      ) : (
        <form key={mode} onSubmit={envoyer} className="space-y-4">
          {mode === "inscription" && <p className="text-sm text-slate-300">{t("Un lien de confirmation sera envoyé à cette adresse.")}</p>}
          {demandeEmail && (
            <label className="block space-y-1 text-sm">
              <span>{t("Adresse e-mail")}</span>
              <input className={champ} name="email" type="email" maxLength={254} autoComplete="email" defaultValue={etat.compte?.email} readOnly={occupe || !!etat.compte} required />
            </label>
          )}
          {demandeMotDePasse && (
            <ChampMotDePasse nom="motDePasse" libelle={t("Mot de passe")} renouvellement={nouveauMotDePasse}
              occupe={occupe} onChange={effacerErreurConfirmation} />
          )}
          {nouveauMotDePasse && (
            <>
              <p id="consigne-mot-de-passe" className="text-sm text-slate-400">{t("12 caractères minimum.")}</p>
              <ChampMotDePasse nom="confirmationMotDePasse" libelle={t("Confirmer le mot de passe")} renouvellement
                occupe={occupe} champRef={confirmation} onChange={effacerErreurConfirmation} />
            </>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" className={boutonPrincipal} disabled={occupe}>
              {occupe ? t("En cours…") : { connexion: t("Se connecter"), inscription: t("Créer le compte"), recuperation: t("Envoyer un lien"), confirmation: t("Confirmer"), "nouveau-mot-de-passe": t("Changer le mot de passe") }[mode]}
            </button>
            {mode === "connexion" ? (
              <>
                {!etat.compte && <button type="button" className={bouton} disabled={occupe} onClick={() => choisir("inscription")}>{t("Créer un compte")}</button>}
                <button type="button" className={bouton} disabled={occupe} onClick={() => choisir("recuperation")}>{t("Mot de passe oublié")}</button>
              </>
            ) : mode !== "inscription" && (
              <button type="button" className={bouton} disabled={occupe} onClick={() => choisir("connexion")}>{t("Connexion")}</button>
            )}
          </div>
        </form>
      )}
      {message && <p className="mt-4 text-sm text-sky-200" role="status">{message}</p>}
      {erreur && <p className="mt-4 text-sm text-red-300" role="alert">{erreur}</p>}
    </dialog>
  );
}
