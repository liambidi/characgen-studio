import React from 'react';
import type { FicheBrouillonCompte, FicheProjet } from '../services/dataService';
import { AppStep } from '../types';
import { confirmer } from '../services/notifications';
import { langueCourante, localeCourante, t } from '../services/langue';
import BoutonLangue from './BoutonLangue';

interface AccueilProps {
  fiches: FicheProjet[];
  brouillons: FicheBrouillonCompte[];
  onRecupererBrouillon: (fiche: FicheBrouillonCompte) => void;
  onSupprimerBrouillon: (fiche: FicheBrouillonCompte) => void;
  onOuvrir: (id: string) => void;
  onNouveau: () => void;
  onImporter: () => void;
  onDemonstration: () => void;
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

/** Une image manque parfois sur un projet encore au début de sa fabrication. */
const Vignette: React.FC<{ apercu?: string; classe: string }> = ({ apercu, classe }) =>
  apercu ? <img src={apercu} alt="" className={`${classe} object-cover`} /> : (
    <div className={`${classe} accueil__vignette-vide`}><i className="fas fa-book-open" aria-hidden="true"></i></div>
  );

const ActionNouvelle: React.FC<{ onClick: () => void }> = ({ onClick }) => (
  <button onClick={onClick} aria-label={t("Nouveau récit")} className="accueil__bouton accueil__bouton--nouveau">
    <i className="fas fa-plus" aria-hidden="true"></i><span>{t("Nouveau récit")}</span>
  </button>
);

/**
 * L'entree en matiere d'un visiteur qui ne connait pas l'outil.
 *
 * Elle est posee AVANT « Nouveau récit », et c'est le point : importer un
 * manuscrit puis attendre plusieurs minutes est une demande enorme faite a
 * quelqu'un qui ne sait pas encore ce qu'il obtiendra. La demonstration inverse
 * l'ordre, montrer d'abord, demander ensuite.
 *
 * La duree est annoncee parce qu'elle est la vraie promesse : sans elle, le
 * visiteur ne sait pas s'il s'engage pour quinze secondes ou pour un quart
 * d'heure, et dans le doute il ne clique pas.
 */
const ActionDemonstration: React.FC<{ onClick: () => void }> = ({ onClick }) => (
  <button type="button" onClick={onClick} className="accueil__bouton accueil__bouton--demo">
    <i className="fas fa-wand-magic-sparkles" aria-hidden="true"></i>
    <span>{t("Voir un exemple") + " "}<span className="accueil__bouton-duree">{t("15 secondes")}</span></span>
  </button>
);

const RepereParcours: React.FC<{ onAide: () => void }> = ({ onAide }) => (
  <section className="accueil__repere" aria-labelledby="parcours-titre">
    <div className="accueil__repere-intro">
      <h2 id="parcours-titre">{t("Votre texte garde le premier rôle")}</h2>
      <p>{t("CharacGen vous accompagne de la lecture du récit jusqu’au livre illustré, en vous laissant vérifier chaque étape.")}</p>
    </div>
    <ol className="accueil__parcours">
      <li><i className="fas fa-file-arrow-up" aria-hidden="true"></i><span><strong>{t("Importer")}</strong>{" " + t("un roman, une nouvelle ou des notes.")}</span></li>
      <li><i className="fas fa-people-group" aria-hidden="true"></i><span><strong>{t("Vérifier")}</strong>{" " + t("les personnages, les décors et les scènes.")}</span></li>
      <li><i className="fas fa-book-open" aria-hidden="true"></i><span><strong>{t("Composer")}</strong>{" " + t("le livre à partir des illustrations.")}</span></li>
    </ol>
    <button onClick={onAide} className="accueil__lien-aide">{t("Voir le parcours complet") + " "}<i className="fas fa-arrow-right" aria-hidden="true"></i></button>
  </section>
);

const Accueil: React.FC<AccueilProps> = ({ fiches, brouillons, onRecupererBrouillon, onSupprimerBrouillon,
  onOuvrir, onNouveau, onImporter, onDemonstration, onAide, onAccesGemini, enLigne, changementCompteBloque,
  onCompte, erreurListe, onRecharger, onSupprimer, libelleEtape, rangEtape, nbEtapes }) => {
  const [recent, ...autres] = fiches;
  const progression = recent?.nbScenes ? Math.round((recent.nbPlanches / recent.nbScenes) * 100) : 0;
  const stockage = enLigne ? t("Vos récits sont sauvegardés dans votre compte.") : t("Vos récits sont enregistrés dans ce navigateur.");

  const demanderSuppression = async (fiche: FicheProjet) => {
    const oui = await confirmer(
      t("Supprimer « {0} » ?", fiche.titre),
      t("Le récit, ses personnages et toutes ses planches seront effacés {0}. Cette action est définitive.", enLigne ? t("de votre compte") : t("de ce navigateur")),
      { libelleConfirmer: t("Supprimer"), dangereux: true }
    );
    if (oui) onSupprimer(fiche.id);
  };

  return (
    <main id="contenu-principal" className={`accueil ${recent ? 'accueil--avec-recits' : 'accueil--vide'}`}>
      <header className="accueil__entete">
        <div className="accueil__marque" aria-label="CharacGen Studio">
          <span className="accueil__sceau" aria-hidden="true"><i className="fas fa-feather-pointed"></i></span>
          <span>CharacGen <em>Studio</em></span>
        </div>
        <div className="accueil__entete-actions">
          <button type="button" onClick={onCompte} className="accueil__aide disabled:opacity-50" disabled={changementCompteBloque}>
            <i className="fas fa-user" aria-hidden="true"></i><span>{enLigne ? t("Mon compte") : t("Connexion")}</span>
          </button>
          <button type="button" onClick={onAccesGemini} className="accueil__aide">
            <i className="fas fa-key" aria-hidden="true"></i><span>{t("Accès IA")}</span>
          </button>
          <button onClick={onAide} className="accueil__aide"><i className="fas fa-circle-question" aria-hidden="true"></i><span>{t("Aide")}</span></button>
          <BoutonLangue className="accueil__aide" />
          {fiches.length > 0 && <ActionNouvelle onClick={onNouveau} />}
        </div>
      </header>

      {erreurListe && (
        <p className="text-sm text-red-300" role="status">
          {erreurListe} <button type="button" className="ml-2 min-h-11 underline" onClick={onRecharger}>{t("Réessayer")}</button>
        </p>
      )}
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
      {recent ? (
        <>
          <section className="accueil__introduction" aria-labelledby="accueil-titre">
            <div><h1 id="accueil-titre">{t("Reprendre votre récit")}</h1><p>{t("Retrouvez son avancement et les éléments déjà créés.")}</p></div>
            <span className="accueil__compteur">{pluriel(fiches.length, 'récit')}</span>
          </section>

          <div className={`accueil__tableau ${autres.length ? '' : 'accueil__tableau--sans-colonne'}`}>
            <article className="accueil__recit-principal">
              <div className="accueil__image-principale">
                <Vignette apercu={recent.apercu} classe="accueil__image" />
                <div className="accueil__image-voile" aria-hidden="true"></div>
                <span className="accueil__date">{t("Modifié le") + " "}{dateCourte(recent.misAJourLe)}</span>
              </div>
              <div className="accueil__recit-corps">
                <div><p className="accueil__etape">{t("Étape") + " "}{rangEtape(recent.etape)}{" " + t("sur") + " "}{nbEtapes}</p><h2 title={recent.titre}>{recent.titre}</h2><p className="accueil__etape-nom">{libelleEtape(recent.etape)}</p></div>
                <div className="accueil__avancement">
                  <div className="accueil__avancement-ligne"><span>{t("Planches illustrées")}</span><strong>{recent.nbScenes ? t("{0} sur {1}", recent.nbPlanches, recent.nbScenes) : t("À venir")}</strong></div>
                  <div className="accueil__jauge" aria-label={recent.nbScenes ? t("{0}% des scènes illustrées", progression) : t("Aucune scène à illustrer")}><span style={{ width: `${Math.max(recent.nbScenes ? 0 : 4, Math.min(100, progression))}%` }}></span></div>
                </div>
                <ul className="accueil__faits" aria-label={t("Contenu du récit")}>
                  <li><i className="fas fa-user" aria-hidden="true"></i>{pluriel(recent.nbPersonnages, 'personnage')}</li>
                  <li><i className="fas fa-mountain-sun" aria-hidden="true"></i>{pluriel(recent.nbDecors, 'décor')}</li>
                  <li><i className="fas fa-images" aria-hidden="true"></i>{pluriel(recent.nbPlanches, 'planche')}</li>
                </ul>
                <div className="accueil__actions-recits">
                  <button onClick={() => onOuvrir(recent.id)} className="accueil__bouton accueil__bouton--principal">{t("Continuer") + " "}<i className="fas fa-arrow-right" aria-hidden="true"></i></button>
                  <button onClick={() => demanderSuppression(recent)} className="accueil__supprimer">{t("Supprimer ce récit")}</button>
                </div>
              </div>
            </article>

            {autres.length > 0 && <aside className="accueil__colonne-laterale">
              <section className="accueil__bibliotheque" aria-labelledby="autres-recits">
                <div className="accueil__section-titre"><h2 id="autres-recits">{t("Autres récits")}</h2><span>{pluriel(autres.length, 'récit')}</span></div>
                <div className="accueil__grille">
                  {autres.map(fiche => <article key={fiche.id} className="accueil__carte">
                    <button onClick={() => onOuvrir(fiche.id)} className="accueil__carte-ouverture" aria-label={t("Ouvrir {0}", fiche.titre)}>
                      <Vignette apercu={fiche.apercu} classe="accueil__carte-image" />
                      <div className="accueil__carte-corps"><h3 title={fiche.titre}>{fiche.titre}</h3><p>{t("Étape") + " "}{rangEtape(fiche.etape)}{" " + t("sur") + " "}{nbEtapes} · {libelleEtape(fiche.etape)}</p><span>{pluriel(fiche.nbPlanches, 'planche')}</span></div>
                      <i className="fas fa-arrow-up-right-from-square accueil__carte-fleche" aria-hidden="true"></i>
                    </button>
                    <button onClick={() => demanderSuppression(fiche)} className="accueil__carte-supprimer">{t("Supprimer")}</button>
                  </article>)}
                </div>
              </section>
            </aside>}

            <footer className="accueil__pied">
              <div><h2>{t("Un récit de plus ?")}</h2><p>{t("Commencez avec un nouveau texte ou reprenez une sauvegarde exportée.")}</p><p className="accueil__stockage"><i className="fas fa-hard-drive" aria-hidden="true"></i> {stockage}</p></div>
              <div className="accueil__pied-actions"><ActionNouvelle onClick={onNouveau} /><button onClick={onImporter} className="accueil__bouton accueil__bouton--secondaire"><i className="fas fa-file-import" aria-hidden="true"></i>{" " + t("Ouvrir une sauvegarde")}</button></div>
            </footer>
          </div>
        </>
      ) : (
        <>
          <section className="accueil__vide" aria-labelledby="accueil-titre">
            <div className="accueil__vide-intro">
              <h1 id="accueil-titre">{t("Du récit au livre illustré")}</h1>
              <p>{t("Importez votre manuscrit, vérifiez les personnages et les scènes, puis composez votre livre.")}</p>
              <div className="accueil__vide-actions">
                <button type="button" onClick={onNouveau} className="accueil__bouton accueil__bouton--nouveau">
                  <i className="fas fa-file-arrow-up" aria-hidden="true"></i>{" " + t("Importer un manuscrit")}
                </button>
                <button type="button" onClick={onImporter} className="accueil__bouton accueil__bouton--secondaire">{t("Ouvrir une sauvegarde")}</button>
              </div>
              <p className="accueil__stockage"><i className="fas fa-hard-drive" aria-hidden="true"></i> {stockage}</p>
            </div>
            <section className="accueil__apercu" aria-labelledby="titre-demonstration">
              <img
                className="accueil__apercu-image"
                src={`${import.meta.env.BASE_URL}apercu-demonstration.webp`}
                alt={t("Deux personnages sur une jetée devant un phare dans le brouillard.")}
                width="960"
                height="644"
              />
              <div className="accueil__apercu-legende">
                <div>
                  <h2 id="titre-demonstration">La maison de la douane</h2>
                  <p>{t("Récit de démonstration")}</p>
                </div>
                <ActionDemonstration onClick={onDemonstration} />
              </div>
            </section>
          </section>
          <RepereParcours onAide={onAide} />
        </>
      )}
    </main>
  );
};

export default Accueil;
