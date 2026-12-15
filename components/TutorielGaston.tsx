import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { chargerDemonstration } from '../services/demonstration';
import { t } from '../services/langue';
import CommandesValidationPlanche from './CommandesValidationPlanche';
import ComparaisonGaston from './ComparaisonGaston';
import { DescriptionScene, LieuScene } from './ChampsScript';
import { FicheDecor, FichePersonnage, OngletsGalerie, type OngletGalerie } from './FichesReference';
import VueCompacte from './VueCompacte';
import FileUpload from './FileUpload';
import LienRecueil from './LienRecueil';
import Liseur from './Liseur';
import '../styles/tutoriel.css';

const SCENE_PANIER = 'baobab-04';
const imageEnPremier = () => true;
const sansImport = async () => {};

const parcours = [
  {
    id: 'texte', nom: 'Le texte', titre: 'Importer et vérifier le manuscrit',
    consigne: 'Cliquez sur « Importer » pour charger le manuscrit de Gaston et retrouver le passage du panier.',
  },
  {
    id: 'casting', nom: 'Casting', titre: 'Vérifier qui apparaît dans le récit',
    consigne: 'Ouvrez les fiches de Gaston et de Madame Odette. Repérez qui tend le panier et qui le reçoit.',
    terme: 'Casting',
    definition: 'L’ensemble des personnages du récit. Chaque fiche décrit le rôle, les traits et l’apparence d’un personnage.',
  },
  {
    id: 'decors', nom: 'Décors', titre: 'Retrouver le lieu de la scène',
    consigne: 'Sélectionnez le lieu où Gaston tend le panier à Madame Odette pour afficher sa fiche et son image.',
  },
  {
    id: 'galerie', nom: 'Galerie', titre: 'Examiner les images de référence',
    consigne: 'Ouvrez un portrait, puis passez à l’onglet « Décors » pour examiner le bureau.',
    terme: 'Galerie de références',
    definition: 'Les portraits et les images de lieux que CharacGen réutilise pour garder les personnages et les décors cohérents.',
  },
  {
    id: 'script', nom: 'Découpage en scènes', titre: 'Choisir ce que la planche doit montrer',
    consigne: 'Choisissez un détail pour le retrouver dans le texte et sur l’image. Vous pouvez ensuite modifier et confirmer la description dans le découpage.',
    terme: 'Découpage en scènes',
    definition: 'Le récit découpé en scènes. Chaque scène associe un extrait du manuscrit, les personnages, le lieu et la description de l’image à produire.',
  },
  {
    id: 'storyboard', nom: 'Storyboard', titre: 'Vérifier la planche du panier',
    consigne: 'Regardez à qui Gaston tend le panier. Validez la planche si le geste est lisible, ou marquez-la à corriger.',
    terme: 'Storyboard',
    definition: 'La suite des illustrations du récit. On y vérifie chaque planche avant de composer le livre.',
  },
  {
    id: 'livre', nom: 'Livre', titre: 'Retrouver la scène dans le livre',
    consigne: 'Ouvrez le « Sommaire ». Sélectionnez une planche pour y accéder, puis retrouvez « Un panier pour Odette ».',
  },
] as const;

type Etape = typeof parcours[number];
type ChoixValidation = 'validee' | 'a-corriger';
type EtatExercice = {
  texteImporte?: boolean;
  personnage?: string;
  fichesLues?: string[];
  onglet?: OngletGalerie;
  comparaison?: number;
  description?: string;
  decor?: string;
  reference?: string;
  descriptionConfirmee?: boolean;
  validation?: ChoixValidation;
  plancheLue?: string;
};

async function chargerExercice(signal: AbortSignal) {
  const projet = await chargerDemonstration(signal);
  const scene = projet.scenes.find(({ id }) => id === SCENE_PANIER);
  const bureau = projet.environments.find(({ id }) => id === scene?.environmentId);
  if (!scene?.imageUrl || !bureau?.imageUrl) throw new Error(t("Le tutoriel n’a pas pu être chargé."));
  const personnages = projet.characters.filter(({ name }) => scene.charactersPresent.includes(name));
  const passagePanier = scene.originalTextExcerpt.split(/(Il tendit à la chouette un petit panier[^.]*\.)/u);
  return { projet, scene, bureau, personnages, passagePanier };
}

type Exercice = Awaited<ReturnType<typeof chargerExercice>>;

function RetourExercice({ children, aRevoir }: { children?: ReactNode; aRevoir?: boolean }) {
  return <div className="tutoriel__retour-exercice" data-a-revoir={aRevoir} role="status">{children}</div>;
}

function ExerciceEtape({ etape, exercice, etat, actualiser }: {
  etape: Etape;
  exercice: Exercice;
  etat: EtatExercice;
  actualiser: (modification: Partial<EtatExercice>) => void;
}) {
  const { projet, scene, bureau, personnages, passagePanier } = exercice;
  const personnage = personnages.find(({ id }) => id === etat.personnage);
  const decor = projet.environments.find(({ id }) => id === etat.decor);
  const onglet = etat.onglet ?? 'chars';
  const lieux = [bureau];
  const references = onglet === 'chars' ? personnages : lieux;
  const reference = references.find(({ id }) => id === etat.reference);
  const aLire = personnages.find(({ id }) => !etat.fichesLues?.includes(id));
  const numeroScene = projet.scenes.indexOf(scene) + 1;
  const modifiee = etat.description !== undefined && etat.description !== scene.description;
  const plancheLue = projet.scenes.find(({ id }) => id === etat.plancheLue);
  const texteImporte = useRef<HTMLHeadingElement>(null);


  useLayoutEffect(() => {
    if (etape.id === 'texte' && etat.texteImporte) texteImporte.current?.focus({ preventScroll: true });
  }, [etat.texteImporte, etape.id]);

  switch (etape.id) {
    case 'texte':
      return etat.texteImporte ? (
        <div className="tutoriel__document">
          <h4 data-repere="texte-importe" ref={texteImporte} tabIndex={-1}>{t("Texte importé · Gaston le Gibbon")}</h4>
          <RetourExercice>{t("Le texte du manuscrit est maintenant disponible pour l’analyse du casting et des décors.")}</RetourExercice>
          <blockquote className="tutoriel__extrait">
            {passagePanier[0]}{passagePanier[1] && <mark>{passagePanier[1]}</mark>}{passagePanier[2]}
          </blockquote>
          <details className="tutoriel__details">
            <summary>{t("Lire tout le manuscrit de Gaston")}</summary>
            <div className="tutoriel__manuscrit">
              {projet.fullText.split('\n\n').map((passage, index) => <p key={index}>{passage}</p>)}
            </div>
          </details>
        </div>
      ) : <FileUpload onFileSelect={sansImport} onOuvrirExemple={() => actualiser({ texteImporte: true })} isLoading={false} />;
    case 'casting':
      return (
        <div className="tutoriel__document" data-fiche={aLire?.id}>
          <VueCompacte densite="liste" vide={t("Aucun personnage dans ce projet.")}
            lignes={personnages.map(char => ({
              id: char.id, nom: char.name, sousTitre: char.role, vignette: char.imageUrl, statut: char.status,
            }))}
            onOuvrir={id => actualiser({ personnage: id, fichesLues: [...new Set([...(etat.fichesLues ?? []), id])] })} />
          <RetourExercice>{personnage && t(personnage.id === 'gaston'
            ? "La fiche de Gaston indique qu’il tient le panier tressé, un accessoire à conserver dans la scène."
            : "La fiche de Madame Odette identifie la chouette qui reçoit le panier.")}</RetourExercice>
          {personnage && (
            <section className="tutoriel__fiche" aria-label={personnage.name}>
              <FichePersonnage char={personnage} />
            </section>
          )}
        </div>
      );
    case 'decors':
      return (
        <div className="tutoriel__document" data-guidage={decor !== bureau ? 'lieu' : undefined}>
          <h4>{t("Lieu de la scène {0}", numeroScene)}</h4>
          <LieuScene scene={{ ...scene, environmentId: decor?.id, location: decor?.name ?? '' }}
            allEnvironments={projet.environments} numero={numeroScene}
            onUpdateScene={(_, modification) => actualiser({ decor: modification.environmentId })} />
          <RetourExercice aRevoir={Boolean(decor && decor !== bureau)}>{decor && t(decor === bureau
            ? "Le bureau est associé à la scène. Son image servira de référence au moment de créer la planche."
            : "Ce décor apparaît ailleurs dans le récit. Dans la scène du panier, Gaston est reçu dans le bureau de Madame Odette.")}</RetourExercice>
          {decor && (
            <div className="tutoriel__fiche">
              <FicheDecor env={decor} />
              <div className="tutoriel__media"><img src={decor.imageUrl} alt={t(decor.name)} /></div>
            </div>
          )}
        </div>
      );
    case 'galerie':
      return (
        <div className="tutoriel__document" data-guidage={!reference ? 'vignette' : onglet === 'chars' ? 'onglet' : undefined}>
          <OngletsGalerie activeTab={onglet} setActiveTab={choix => actualiser({ onglet: choix })}
            characters={personnages} environments={lieux} />
          <VueCompacte densite="planches" ratioImage={onglet === 'chars' ? '3 / 2' : '16 / 9'} vide=""
            lignes={references.map(item => ({
              id: item.id, nom: item.name, vignette: item.imageUrl, statut: item.status,
            }))}
            onOuvrir={id => actualiser({ reference: id })} />
          <RetourExercice>{reference && t(reference.id === bureau.id
            ? "Cette image fixe l’apparence de la pièce pour les scènes qui s’y déroulent."
            : "Ce portrait sert à retrouver le même personnage d’une illustration à l’autre.")}</RetourExercice>
          {reference && <div className="tutoriel__media">
            <img src={reference.imageUrl} alt={onglet === 'chars' ? t("Portrait de {0}", reference.name) : t(reference.name)} />
          </div>}
        </div>
      );
    case 'script':
      return (
        <div className="tutoriel__document" data-guidage={etat.descriptionConfirmee ? undefined
          : etat.comparaison === undefined && !modifiee ? 'comparer' : 'confirmer'}>
          <ComparaisonGaston scene={scene} extrait={passagePanier[1] ?? scene.originalTextExcerpt}
            selection={etat.comparaison} choisir={comparaison => actualiser({ comparaison })} />
          <div className="tutoriel__script">
            <DescriptionScene numero={numeroScene}
              scene={{ ...scene, description: etat.description ?? scene.description, descriptionProvisoire: !etat.descriptionConfirmee }}
              onUpdateScene={(_, modification) => {
                if (modification.description !== undefined) {
                  actualiser({ description: modification.description, descriptionConfirmee: false });
                } else if (modification.descriptionProvisoire === false) {
                  actualiser({ descriptionConfirmee: true });
                }
              }} />
            {modifiee && <button type="button" className="tutoriel__retour"
              onClick={() => actualiser({ description: undefined, descriptionConfirmee: false })}>
              {t("Rétablir la description d’origine")}
            </button>}
          </div>
          <RetourExercice>{etat.descriptionConfirmee && !modifiee
            ? t("Description confirmée. La planche du storyboard montre ce geste avec les personnages et le décor choisis.")
            : modifiee && t(etat.descriptionConfirmee
              ? "Description confirmée pour cet exercice. L’illustration d’origine reste inchangée."
              : "Votre essai reste dans le tutoriel. Aucune nouvelle image ne sera générée.")}</RetourExercice>
        </div>
      );
    case 'storyboard':
      return (
        <div className="tutoriel__document">
          <figure className="tutoriel__media" data-repere="planche">
            <img src={scene.imageUrl} alt={t("Illustration de la scène {0}", t(scene.title))} />
          </figure>
          <RetourExercice aRevoir={etat.validation === 'a-corriger'}>{etat.validation && t(etat.validation === 'validee'
            ? "Illustration validée. Dans un projet, ce statut signale une planche prête pour le livre."
            : "Illustration à corriger. Dans un projet, ce statut permet de retrouver la planche pour la retoucher.")}</RetourExercice>
          <div className="tutoriel__choix tutoriel__validation" data-guidage={!etat.validation ? 'validation' : undefined}>
            <CommandesValidationPlanche choix={etat.validation} onChoisir={validation => actualiser({ validation })} />
          </div>
        </div>
      );
    case 'livre':
      return (
        <div data-guidage={etat.plancheLue !== SCENE_PANIER ? 'sommaire' : undefined}>
          <h4 data-repere="resultat-gaston" className="tutoriel__resultat">{t("Aperçu de Gaston le Gibbon · 7 planches")}</h4>
          <RetourExercice>{plancheLue && t("Planche ouverte · {0}", t(plancheLue.title))}</RetourExercice>
          <Liseur scenes={projet.scenes} titre={projet.titre} reperesAutomatiques={false} imageEnPremier={imageEnPremier}
            sceneInitiale={etat.plancheLue ?? SCENE_PANIER} plancheReperee={SCENE_PANIER}
            onChoisirPlanche={planche => actualiser({ plancheLue: planche.id })}
            indicationSortie={<strong>{t("Ouvrir le recueil · PDF de 119 pages")}</strong>} />
        </div>
      );
  }
}

export default function TutorielGaston({ onFermer, onImporter }: { onFermer: () => void; onImporter: () => Promise<boolean> }) {
  const dialogue = useRef<HTMLDialogElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const titreEtape = useRef<HTMLHeadingElement>(null);
  const titreId = useId();
  const etapeId = useId();
  const consigneId = useId();
  const [{ numero, derniereVisitee }, setNavigation] = useState({ numero: 0, derniereVisitee: 0 });
  const [exercice, setExercice] = useState<Exercice>();
  const [erreur, setErreur] = useState(false);
  const [tentative, setTentative] = useState(0);
  const [etat, setEtat] = useState<EtatExercice>({});
  const [importEnCours, setImportEnCours] = useState(false);
  const [erreurSauvegarde, setErreurSauvegarde] = useState(false);
  const phase = parcours[numero];
  const accompli = [etat.texteImporte, etat.fichesLues?.length === exercice?.personnages.length,
    etat.decor === exercice?.bureau.id, etat.reference && etat.onglet === 'envs',
    etat.comparaison !== undefined || etat.descriptionConfirmee, etat.validation, etat.plancheLue][numero];
  const resultat = phase.id === 'livre';
  const actualiser = (modification: Partial<EtatExercice>) => setEtat(etat => ({ ...etat, ...modification }));

  useLayoutEffect(() => {
    const element = dialogue.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  useEffect(() => {
    const arret = new AbortController();
    chargerExercice(arret.signal).then(exemple => {
      if (!arret.signal.aborted) setExercice(exemple);
    }).catch(() => {
      if (!arret.signal.aborted) setErreur(true);
    });
    return () => arret.abort();
  }, [tentative]);

  useLayoutEffect(() => {
    if (!exercice) return;
    if (surface.current) surface.current.scrollTop = 0;
    titreEtape.current?.focus({ preventScroll: true });
  }, [numero, exercice]);

  const changerEtape = (destination: number) => {
    setErreurSauvegarde(false);
    setNavigation(({ derniereVisitee }) => ({
      numero: destination,
      derniereVisitee: Math.max(destination, derniereVisitee),
    }));
  };

  const montrerCommande = () => {
    const commande = surface.current?.querySelector<HTMLElement>(
      resultat ? '[data-repere="sommaire"]' : '.tutoriel__script textarea',
    );
    commande?.focus({ preventScroll: true });
    commande?.scrollIntoView({ block: 'center' });
  };

  const importer = async () => {
    setImportEnCours(true);
    setErreurSauvegarde(false);
    if (!await onImporter()) {
      setImportEnCours(false);
      setErreurSauvegarde(true);
    }
  };

  return (
    <dialog ref={dialogue} className="tutoriel" aria-labelledby={titreId}
      onCancel={event => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        if (!importEnCours) onFermer();
      }}>
      <header className="tutoriel__entete">
        <h2 id={titreId}>{t("Tutoriel · Gaston le Gibbon")}</h2>
        <button type="button" className="tutoriel__fermer" onClick={onFermer} disabled={importEnCours}>
          <i className="fas fa-xmark" aria-hidden="true" /> {t("Quitter le tutoriel")}
        </button>
      </header>
      {exercice ? (
        <>
          <aside className="tutoriel__guide" aria-labelledby={etapeId}>
            <ol className="tutoriel__progression" aria-label={t("Étapes du tutoriel")}>
              {parcours.map((etape, index) => (
                <li key={etape.id} aria-current={index === numero ? 'step' : undefined} data-visitee={index <= derniereVisitee}>
                  <button type="button" disabled={index === numero || index > derniereVisitee || importEnCours}
                    aria-label={t("Étape {0} · {1}", index + 1, t(etape.nom))} onClick={() => changerEtape(index)}>
                    <span aria-hidden="true">{index + 1}</span> <span>{t(etape.nom)}</span>
                  </button>
                </li>
              ))}
            </ol>
            <div className="tutoriel__titre">
              <p className="tutoriel__compteur">{t("Étape {0} sur {1} · {2}", numero + 1, parcours.length, t(phase.nom))}</p>
              <h3 id={etapeId} ref={titreEtape} tabIndex={-1}>{t(phase.titre)}</h3>
            </div>
          </aside>
          <div className="tutoriel__surface" ref={surface} tabIndex={0} role="region" aria-label={t("Exercice de l’étape")}>
            <div className="tutoriel__exercice" key={phase.id}>
              <aside className="tutoriel__annotation">
                <p className="tutoriel__fil"><i className="fas fa-bookmark" aria-hidden="true" /> {t(exercice.scene.title)}</p>
                {numero === 0 && <p className="text-sm text-slate-300">{t("Suivez le halo doré. Aucun crédit utilisé, votre récit reste intact.")}</p>}
                <p id={consigneId}>{t(phase.id === 'texte' && etat.texteImporte
                  ? "Relisez le passage du panier. Vous pouvez aussi ouvrir le manuscrit entier."
                  : phase.consigne)}</p>
                {(resultat || phase.id === 'script') && <button type="button" className="tutoriel__raccourci" onClick={montrerCommande}>
                  <i className="fas fa-arrow-down" aria-hidden="true" /> {resultat ? t("Repérer le sommaire") : t("Aller à la description")}
                </button>}
                {'terme' in phase && (
                  <details className="tutoriel__details">
                    <summary>{t("Que signifie « {0} » ?", t(phase.terme))}</summary>
                    <p>{t(phase.definition)}</p>
                  </details>
                )}
              </aside>
              <section className="tutoriel__cible tutoriel__repere" aria-labelledby={etapeId} aria-describedby={consigneId}>
                <ExerciceEtape etape={phase} exercice={exercice} etat={etat} actualiser={actualiser} />
              </section>
            </div>
          </div>
          <footer className="tutoriel__actions">
            {erreurSauvegarde && <p className="tutoriel__erreur" role="alert">{t("Votre récit en cours attend sa sauvegarde. Réessayez avant d’en ouvrir un nouveau.")}</p>}
            <button type="button" className="tutoriel__retour" disabled={!numero || importEnCours} onClick={() => changerEtape(numero - 1)}>
              <i className="fas fa-arrow-left" aria-hidden="true" /> {t("Précédent")}
            </button>
            {resultat ? (
              <div className="tutoriel__sorties">
                <LienRecueil className="tutoriel__action" />
                <button type="button" className="tutoriel__retour" onClick={() => { void importer(); }} disabled={importEnCours}>
                  <i className="fas fa-file-arrow-up" aria-hidden="true" /> {importEnCours ? t("Préparation de l’import…") : t("Importer mon manuscrit")}
                </button>
              </div>
            ) : (
              <button type="button" className={accompli ? "tutoriel__action" : "tutoriel__retour"} onClick={() => changerEtape(numero + 1)}>
                {accompli ? t("Suivant") : t("Passer cet exercice")} <i className="fas fa-arrow-right" aria-hidden="true" />
                <span className="block text-xs">{t(parcours[numero + 1].nom)}</span>
              </button>
            )}
          </footer>
        </>
      ) : (
        <div className="tutoriel__chargement">
          {erreur ? <>
            <p role="alert">{t("Le tutoriel n’a pas pu être chargé.")}</p>
            <button type="button" className="tutoriel__action" onClick={() => { setErreur(false); setTentative(n => n + 1); }}>
              {t("Réessayer")}
            </button>
          </> : <p role="status">{t("Chargement de Gaston le Gibbon…")}</p>}
        </div>
      )}
    </dialog>
  );
}
