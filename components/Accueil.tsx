import {Ouverture,mots} from './Epreuves';
import React from 'react';
import type { FicheBrouillonCompte, FicheProjet } from '../services/dataService';
import { AppStep } from '../types';
import { confirmer } from '../services/notifications';
import { langueCourante, localeCourante, t } from '../services/langue';
import BoutonLangue from './BoutonLangue';


interface AccueilProps {
  retour?:number;
  listeOuverte?:boolean;
  exempleId?:string | null;
  dernierOuvert?:string | null;
  onExemple:(rang?:number)=>Promise<void>;
  fiches: FicheProjet[];
  brouillons: FicheBrouillonCompte[];
  onRecupererBrouillon: (fiche: FicheBrouillonCompte) => void;
  onSupprimerBrouillon: (fiche: FicheBrouillonCompte) => void;
  onOuvrir: (id: string) => void;
  onNouveau: () => void;
  onImporter: () => void;
  onCorbeille: () => void;
  assistant: React.ReactNode;
  onTutoriel: () => void;
  onAide: () => void;
  onAccesGemini: () => void;
  enLigne: boolean;
  changementCompteBloque: boolean;
  onCompte: () => void;
  erreurListe: string;
  onRecharger: () => void;
  onSupprimer: (id: string) => void;
  libelleEtape: (etape: AppStep) => string;
  rangEtape: (etape: AppStep) => number;
  nbEtapes: number;
}

const dateCourte = (t: number) => {
  try { return new Date(t).toLocaleDateString(localeCourante(), { day: 'numeric', month: 'long' }); }
  catch { return ''; }
};

const pluriel = (nombre: number, singulier: string) => {
  const plusieurs = langueCourante() === 'en' ? nombre !== 1 : nombre > 1;
  return `${nombre} ${t(plusieurs ? singulier + 's' : singulier)}`;
};

function Couverture({fiche}:{fiche:FicheProjet}) {
  const [echec, signaler] = React.useState(false);
  return <span aria-hidden="true" className="couverture-recit">
    {fiche.apercu && !echec
      ? <img src={fiche.apercu} alt="" onError={()=>signaler(true)} />
      : <span className="couverture-texte"><b>{Array.from(fiche.titre.trim())[0]?.toLocaleUpperCase(localeCourante()) || '✦'}</b>
          <span>{fiche.extrait?.slice(0,80) || fiche.titre}</span></span>}
  </span>;
}

const Accueil: React.FC<AccueilProps> = ({ retour, listeOuverte, exempleId, dernierOuvert, onExemple, fiches, brouillons, onRecupererBrouillon, onSupprimerBrouillon,
  onOuvrir, onNouveau, onImporter, onCorbeille, assistant, onTutoriel, onAide, onAccesGemini, enLigne, changementCompteBloque,
  onCompte, erreurListe, onRecharger, onSupprimer, libelleEtape, rangEtape, nbEtapes }) => {
  // Un seul accueil, quelle que soit la taille de la bibliothèque.
  const recent = fiches.find(fiche=>fiche.id===dernierOuvert) ?? fiches[0];
  const parLecture = recent ? [recent,...fiches.filter(fiche=>fiche.id!==recent.id)] : [];
  const bibliotheque = React.useRef<HTMLDialogElement>(null);
  const boutonListe = React.useRef<HTMLButtonElement>(null);
  const etape = (fiche:FicheProjet) => mots("Étape ","Step ")+rangEtape(fiche.etape)+' / '+nbEtapes+' · '+libelleEtape(fiche.etape);
  const ouvrirListe = () => {
    const dialogue=bibliotheque.current;
    if(!dialogue || dialogue.open) return;
    dialogue.showModal();
    dialogue.scrollTop=0;
    dialogue.querySelector<HTMLButtonElement>('.fermer-recits')?.focus({preventScroll:true});
  };
  React.useEffect(()=>{ if(listeOuverte) ouvrirListe() },[listeOuverte]);
  const stockage = enLigne ? t("Vos récits sont sauvegardés dans votre compte.") : t("Vos récits sont enregistrés dans ce navigateur.");

  const demanderSuppression = async (fiche: FicheProjet) => {
    const oui = await confirmer(
      t("Supprimer « {0} » ?", fiche.titre),
      t("Une copie du récit sera conservée dans la corbeille de ce navigateur. Le récit sera retiré {0}.", enLigne ? t("de votre compte") : t("de ce navigateur")),
      { libelleConfirmer: t("Supprimer"), dangereux: true }
    );
    if (oui) onSupprimer(fiche.id);
  };

  const reprise=recent && (
    <button type="button" className="reprise" aria-labelledby="commande-reprise" aria-describedby="detail-reprise etape-reprise" onClick={()=>onOuvrir(recent.id)}>
      <Couverture key={recent.id} fiche={recent}/>
      <span className="repere-recit">
        <span id="commande-reprise" className="intention">{mots("Reprendre le récit","Resume story")}</span>
        <strong id="detail-reprise" title={recent.titre}>{recent.titre}</strong>
        <span id="etape-reprise" className="position-recit">{recent.id===exempleId && mots("Exemple · ","Sample · ")}{etape(recent)}</span>
      </span>
      <i className="fas fa-arrow-right" aria-hidden="true"/>
    </button>
  );

  return (
    <main tabIndex={-1} id="contenu-principal" className="accueil accueil--permanent">
      <header className="accueil__entete">
        <div className="accueil__marque" aria-label="CharacGen Studio">
          <span className="accueil__sceau" aria-hidden="true"><i className="fas fa-book-open"></i></span>
          <span>CharacGen <em>Studio</em></span>
        </div>
        <div className="entrees">
          {recent && <button className="lien voir-recits" ref={boutonListe} type="button" aria-haspopup="dialog" aria-controls="mes-recits"
            onClick={ouvrirListe}>{t("Mes récits")}<span>{fiches.length}</span></button>}
          <button className="lien ouvrir-copie" onClick={onImporter}>{t("Ouvrir une sauvegarde")}</button>
          <BoutonLangue className="lien langue-haut"/>
        </div>
        <details className="menu-accueil" onKeyDown={e=>{if(e.key==="Escape"){e.currentTarget.open=false;e.currentTarget.querySelector("summary")?.focus()}}}>
          <summary><i className="fas fa-bars mr-2" aria-hidden="true" />{t("Menu")}</summary>
          <div className="accueil__entete-actions">
          <button type="button" onClick={onCompte} className="accueil__aide disabled:opacity-50" disabled={changementCompteBloque}>
            <i className="fas fa-user" aria-hidden="true"></i><span>{enLigne ? t("Mon compte") : t("Connexion")}</span>
          </button>
          <button type="button" onClick={onAccesGemini} className="accueil__aide">
            <i className="fas fa-key" aria-hidden="true"></i><span>{t("Accès IA")}</span>
          </button>
          <button onClick={onAide} className="accueil__aide"><i className="fas fa-circle-question" aria-hidden="true"></i><span>{t("Aide")}</span></button>
          <BoutonLangue className="accueil__aide langue-petit" />
          <button className="accueil__aide" type="button" onClick={onCorbeille}>{t("Corbeille et versions")}</button>
          <button type="button" className="accueil__aide sauvegarde-menu" onClick={onImporter}>{t("Ouvrir une sauvegarde")}</button>
          {assistant}
          </div>
        </details>
      </header>

      {erreurListe && (
        <p className="text-sm text-red-300" role="status">
          {erreurListe} <button type="button" className="ml-2 min-h-11 underline" onClick={onRecharger}>{t("Réessayer")}</button>
        </p>
      )}
      <Ouverture reprise={reprise} retour={retour} creer={onNouveau} essayer={onTutoriel} ouvrir={onExemple} stockage={stockage} aide={onAide} />
      <dialog id="mes-recits" ref={bibliotheque} aria-labelledby="titre-liste"
        onClick={e=>{if(e.target===e.currentTarget) e.currentTarget.close()}}
        onClose={()=>{(boutonListe.current ?? document.querySelector<HTMLButtonElement>('.depart button'))?.focus({preventScroll:true})}}>
        <div className="bibliotheque">
          <header><h2 id="titre-liste">{t("Mes récits")}</h2>
            <button type="button" className="fermer-recits" aria-label={mots("Fermer et revenir à l’accueil","Close and return home")} onClick={()=>bibliotheque.current?.close()}><i className="fas fa-xmark"/></button>
          </header>
          <p>{stockage}</p>
          {!recent && <p>{mots('Vous n’avez pas encore de récit enregistré.','No saved stories yet.')}</p>}
          <ul>{parLecture.map(fiche=><li key={fiche.id}>
            <button className="ouvrir-recit" type="button" onClick={()=>onOuvrir(fiche.id)}>
              <Couverture fiche={fiche}/>
              <span className="repere-recit">
                <strong>{fiche.titre}</strong>
                <span className="position-recit">{fiche.id===exempleId && mots("Exemple · ","Sample · ")}{etape(fiche)}</span>
                {fiche.extrait && !fiche.apercu && <span className="extrait-liste">{fiche.extrait}</span>}
                <span className="date-recit">{t('Modifié le')} {dateCourte(fiche.misAJourLe)}
                  {fiche.nbScenes>0 && ' · '+fiche.nbPlanches+'/'+fiche.nbScenes+' '+mots('illustrées','illustrated')}</span>
              </span>
              <i className="fas fa-arrow-right" aria-hidden="true"/>
            </button>
            <details className="options-recit">
              <summary>{t("Options du récit")}</summary>
              <p>{pluriel(fiche.nbPersonnages,'personnage')} · {pluriel(fiche.nbDecors,'décor')} · {pluriel(fiche.nbPlanches,'planche')}</p>
              <button type="button" onClick={()=>demanderSuppression(fiche)} className="accueil__supprimer">{t("Supprimer ce récit")}</button>
            </details>
          </li>)}</ul>
          <footer><button className="lien" type="button" onClick={()=>{bibliotheque.current?.close();onImporter()}}>{t("Ouvrir une sauvegarde")}</button></footer>
        </div>
      </dialog>
      {brouillons.length > 0 && (
        <section className="space-y-2 rounded-xl border border-primary/40 bg-primary/10 p-4" aria-labelledby="titre-brouillons">
          <h2 id="titre-brouillons" className="font-heading text-lg font-bold text-white">{t("Brouillons locaux")}</h2>
          <p className="text-sm">{t("Récupérez les modifications enregistrées dans ce navigateur en créant un nouveau récit.")}</p>
          <ul className="divide-y divide-white/10">
            {brouillons.map(fiche => (
              <li key={fiche.id} className="flex flex-wrap items-center justify-between gap-x-4 py-2">
                <div>
                  <strong className="break-words">{fiche.titre}</strong>
                  <p className="text-xs text-slate-400">{new Date(fiche.misAJourLe).toLocaleString(localeCourante())}</p>
                </div>
                <div className="flex flex-wrap gap-x-4">
                  <button type="button" className="min-h-11 underline disabled:opacity-50" disabled={changementCompteBloque}
                    onClick={() => onRecupererBrouillon(fiche)}>{t("Récupérer une copie")}</button>
                  <button type="button" className="min-h-11 text-slate-300 underline disabled:opacity-50" disabled={changementCompteBloque}
                    aria-label={t("Supprimer le brouillon de {0}", fiche.titre)} onClick={() => onSupprimerBrouillon(fiche)}>{t("Supprimer")}</button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
};

export default Accueil;
