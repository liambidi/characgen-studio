import React from 'react';
import type { FicheBrouillonCompte, FicheProjet } from '../services/dataService';
import { AppStep } from '../types';
import { confirmer } from '../services/notifications';
import { langueCourante, localeCourante, t } from '../services/langue';
import BoutonLangue from './BoutonLangue';
import LienRecueil from './LienRecueil';

interface AccueilProps {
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

/** Une image manque parfois sur un projet encore au début de sa fabrication. */
const Vignette: React.FC<{ apercu?: string; classe: string }> = ({ apercu, classe }) =>
  apercu ? <img src={apercu} alt="" className={`${classe} object-cover`} /> : (
    <div className={`${classe} accueil__vignette-vide`}><i className="fas fa-book-open" aria-hidden="true"></i></div>
  );

const ActionNouvelle: React.FC<{ onClick: () => void }> = ({ onClick }) => (
  <button onClick={onClick} aria-label={t("Créer mon livre")} className="accueil__bouton accueil__bouton--nouveau">
    <i className="fas fa-plus" aria-hidden="true"></i><span>{t("Créer mon livre")}</span>
  </button>
);

const ActionTutoriel: React.FC<{ onClick: () => void }> = ({ onClick }) => (
  <button type="button" onClick={onClick} aria-haspopup="dialog" className="accueil__bouton accueil__bouton--tutoriel">
    <i className="fas fa-route" aria-hidden="true"></i>
    {t("Essayer avec Gaston")}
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
  onOuvrir, onNouveau, onImporter, onCorbeille, assistant, onTutoriel, onAide, onAccesGemini, enLigne, changementCompteBloque,
  onCompte, erreurListe, onRecharger, onSupprimer, libelleEtape, rangEtape, nbEtapes }) => {
  const [recent, ...autres] = fiches;
  const progression = recent?.nbScenes ? Math.round((recent.nbPlanches / recent.nbScenes) * 100) : 0;
  const stockage = enLigne ? t("Vos récits sont sauvegardés dans votre compte.") : t("Vos récits sont enregistrés dans ce navigateur.");

  const demanderSuppression = async (fiche: FicheProjet) => {
    const oui = await confirmer(
      t("Supprimer « {0} » ?", fiche.titre),
      t("Une copie du récit sera conservée dans la corbeille de ce navigateur. Le récit sera retiré {0}.", enLigne ? t("de votre compte") : t("de ce navigateur")),
      { libelleConfirmer: t("Supprimer"), dangereux: true }
    );
    if (oui) onSupprimer(fiche.id);
  };

  const actionsRecit = (fiche: FicheProjet) => (
    <details className="options-recit">
      <summary>{t("Options du récit")}</summary>
      <button onClick={() => demanderSuppression(fiche)} className="accueil__supprimer">{t("Supprimer ce récit")}</button>
    </details>
  );

  return (
    <main id="contenu-principal" className={`accueil ${recent ? 'accueil--avec-recits' : 'accueil--vide'}`}>
      <header className="accueil__entete">
        <div className="accueil__marque" aria-label="CharacGen Studio">
          <span className="accueil__sceau" aria-hidden="true"><i className="fas fa-feather-pointed"></i></span>
          <span>CharacGen <em>Studio</em></span>
        </div>
        {fiches.length > 0 && <ActionNouvelle onClick={onNouveau} />}
        <details className="menu-accueil">
          <summary><i className="fas fa-bars mr-2" aria-hidden="true" />{t("Menu")}</summary>
          <div className="accueil__entete-actions">
          <button type="button" onClick={onCompte} className="accueil__aide disabled:opacity-50" disabled={changementCompteBloque}>
            <i className="fas fa-user" aria-hidden="true"></i><span>{enLigne ? t("Mon compte") : t("Connexion")}</span>
          </button>
          <button type="button" onClick={onAccesGemini} className="accueil__aide">
            <i className="fas fa-key" aria-hidden="true"></i><span>{t("Accès IA")}</span>
          </button>
          <button onClick={onAide} className="accueil__aide"><i className="fas fa-circle-question" aria-hidden="true"></i><span>{t("Aide")}</span></button>
          <BoutonLangue className="accueil__aide" />
          <button className="accueil__aide" type="button" onClick={onCorbeille}>{t("Corbeille et versions")}</button>
          {assistant}
          </div>
        </details>
      </header>

      {erreurListe && (
        <p className="text-sm text-red-300" role="status">
          {erreurListe} <button type="button" className="ml-2 min-h-11 underline" onClick={onRecharger}>{t("Réessayer")}</button>
        </p>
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
                {recent.extrait && !recent.apercu ? <blockquote className="extrait-accueil">{recent.extrait}</blockquote>
                  : <Vignette apercu={recent.apercu} classe="accueil__image" />}
                <div className="accueil__image-voile" aria-hidden="true"></div>
                <span className="accueil__date">{t("Modifié le") + " "}{dateCourte(recent.misAJourLe)}</span>
              </div>
              <div className="accueil__recit-corps">
                <div><p className="accueil__etape">{t("Étape") + " "}{rangEtape(recent.etape)}{" " + t("sur") + " "}{nbEtapes}</p><h2 title={recent.titre}>{recent.titre}</h2><p className="accueil__etape-nom">{libelleEtape(recent.etape)}</p></div>
                {!recent.nbScenes && recent.etape === AppStep.UPLOAD && <p className="text-indigo-200">{t("Texte importé · prochaine étape, vérifier le texte")}</p>}
                {recent.nbScenes > 0 && <div className="accueil__avancement">
                  <div className="accueil__avancement-ligne"><span>{t("Planches illustrées")}</span><strong>{recent.nbScenes ? t("{0} sur {1}", recent.nbPlanches, recent.nbScenes) : t("À venir")}</strong></div>
                  <div className="accueil__jauge" aria-label={recent.nbScenes ? t("{0}% des scènes illustrées", progression) : t("Aucune scène à illustrer")}><span style={{ width: `${Math.max(recent.nbScenes ? 0 : 4, Math.min(100, progression))}%` }}></span></div>
                </div>}
                {recent.nbPersonnages + recent.nbDecors + recent.nbPlanches > 0 && <ul className="accueil__faits" aria-label={t("Contenu du récit")}>
                  <li><i className="fas fa-user" aria-hidden="true"></i>{pluriel(recent.nbPersonnages, 'personnage')}</li>
                  <li><i className="fas fa-mountain-sun" aria-hidden="true"></i>{pluriel(recent.nbDecors, 'décor')}</li>
                  <li><i className="fas fa-images" aria-hidden="true"></i>{pluriel(recent.nbPlanches, 'planche')}</li>
                </ul>}
                <div className="accueil__actions-recits">
                  <button onClick={() => onOuvrir(recent.id)} className="accueil__bouton accueil__bouton--principal">{t("Reprendre le récit") + " "}<i className="fas fa-arrow-right" aria-hidden="true"></i></button>
                  {actionsRecit(recent)}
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
                    {actionsRecit(fiche)}
                  </article>)}
                </div>
              </section>
            </aside>}

            <footer className="accueil__pied">
              <div><h2>{t("Un récit de plus ?")}</h2><p>{t("Commencez avec un nouveau texte ou reprenez une sauvegarde exportée.")}</p><p className="accueil__stockage"><i className="fas fa-hard-drive" aria-hidden="true"></i> {stockage}</p></div>
              <div className="accueil__pied-actions"><ActionNouvelle onClick={onNouveau} /><button onClick={onImporter} className="accueil__bouton accueil__bouton--secondaire"><i className="fas fa-file-import" aria-hidden="true"></i>{" " + t("Ouvrir une sauvegarde")}</button></div>
            </footer>
          </div>
          <section className="accueil__decouverte" aria-labelledby="accueil-decouverte">
            <div>
              <h2 id="accueil-decouverte">{t("Apprendre avec Gaston le Gibbon")}</h2>
              <p>{t("7 étapes guidées, sans crédit et sans modifier votre récit.")}</p>
            </div>
            <div className="accueil__pied-actions">
              <ActionTutoriel onClick={onTutoriel} />
              <LienRecueil className="accueil__bouton accueil__bouton--secondaire" />
            </div>
          </section>

        </>
      ) : (
        <>
          <section className="accueil__vide" aria-labelledby="accueil-titre">
            <div className="accueil__vide-intro">
              <h1 id="accueil-titre">{t("Du récit au livre illustré")}</h1>
              <p>{t("Importez votre manuscrit, vérifiez les personnages et les scènes, puis composez votre livre.")}</p>
              <div className="accueil__vide-actions">
                <button type="button" onClick={onNouveau} className="accueil__bouton accueil__bouton--nouveau">
                  <i className="fas fa-file-arrow-up" aria-hidden="true"></i>{" " + t("Créer mon livre")}
                </button>
                <button type="button" onClick={onImporter} className="accueil__bouton accueil__bouton--secondaire">{t("Ouvrir une sauvegarde")}</button>
              </div>
              <section className="accueil__invitation" aria-labelledby="accueil-decouverte">
                <h2 id="accueil-decouverte">{t("Apprendre avec Gaston le Gibbon")}</h2>
                <p>{t("7 étapes guidées, sans crédit et sans modifier votre récit.")}</p>
                <ActionTutoriel onClick={onTutoriel} />
              </section>
              <p className="accueil__stockage"><i className="fas fa-hard-drive" aria-hidden="true"></i> {stockage}</p>
            </div>
            <section className="accueil__apercu" aria-labelledby="titre-demonstration">
              <img
                className="accueil__apercu-image"
                src={`${import.meta.env.BASE_URL}apercu-demonstration.webp`}
                alt={t("La couverture du recueil, avec le Grand Baobab au cœur de la forêt.")}
                width="960"
                height="720"
              />
              <div className="accueil__apercu-legende">
                <div>
                  <h2 id="titre-demonstration">Les Récits du Grand Baobab</h2>
                  <p>{t("Exemple de livre terminé · 8 récits illustrés en PDF")}</p>
                </div>
                <LienRecueil className="accueil__bouton accueil__bouton--secondaire" />
              </div>
            </section>
          </section>
          <RepereParcours onAide={onAide} />
        </>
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
    </main>
  );
};

export default Accueil;
