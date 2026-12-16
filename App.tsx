import { lirePreference as lireChoix, ecrirePreference as choixLocal } from './services/dataService';
import { BarreLecture, exemple, parcours, mots } from './components/Epreuves';
import React, { lazy, Suspense, useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { v4 as uuidv4 } from 'uuid';
import {
    creerIdProjet, archiverVersion, bilanVersion, lireVersion, oublierVersion, type VersionRecit,
    ecrireBrouillonCompte,
    effacerBrouillonCompte,
    lireBrouillonCompte,
    listerBrouillonsCompte,
    type FicheBrouillonCompte,
    type FicheProjet,
    type ProjetEnregistre,
    exportProjectToJSON,
    importProjectFromJSON,
    exportAssetsToZip,
    mesurerEspace,
    purgerSuivisImages,
    formaterOctets,
    estimerPoidsProjet,
    type EspaceDisque
} from './services/dataService';
import { notifier, notifierErreur, confirmer } from './services/notifications';
import { masquerAncienneDemonstration } from './services/ancienneDemonstration';

import FileUpload from './components/FileUpload';
import type { LienCompte } from './components/CompteModal';
import { lireDemandeAcces, lireTypeAcces, ouvrirAccesGemini, suivreDemandeAcces } from './services/accesGemini';
import { ErreurServiceCompte, type EtatCompte } from './services/compteService';
import { ConflitProjetCompte, projetsDuCompte, projetsLocaux } from './services/projetsCompte';
import CentreNotifications from './components/CentreNotifications';
import ChoixFormat from './components/ChoixFormat';
import Rail from './components/Rail';
import Accueil from './components/Accueil';
import BoutonLangue from './components/BoutonLangue';
import type { SeedVisuelle, StyleVisuel } from './services/seeds';

import { AppStep, Character, Environment, Scene, GenConfig } from './types';
import { TAILLE_CONTEXTE_REPERAGE, cleDescriptionScene, completerDescriptionScene, indicesDescriptionsIdentiques, localiserExtraitExact, memeLieu, personnageDuCasting } from './netlify/shared/analyse';
import { extractTextFromFile } from './services/importRecit';
import type { PerimetrePdf } from './services/perimetreRecit';
import { MAX_PARTIES, OCTETS_PAR_PARTIE } from './services/limitesCompte';
import { RATIO_ILLUSTRATION } from './services/formats';
import { useSuiviAnalyse } from './services/useSuiviAnalyse';
import { empreinteAnalyse, type SuiviAnalyse, type FinAnalyse } from './services/tachesAnalyse';
import { appliquerDecoupage, completerDecoupageAnalyse, finDuPrefixeDecoupe, identifierSceneConservee, reordonnerScenes, restituerExtrait, sceneDuDecoupage } from './services/decoupageAnalyse';
import { appliquerSuggestionScanner, couvertureDuScript, integrerResultatsScanner, scenesRecouvertes } from './services/scannerScript';
import {
  generateCharacterImage,
  generateEnvironmentImage,
  generateSceneImage,
  createCharacterFromPrompt,
  createSceneFromPrompt,
  createEnvironmentFromPrompt, erreurFacturationImage, ErreurGenerationImage
} from './services/geminiService';
import { sceneActive } from './components/useVueScenes';
import { t, localeCourante } from './services/langue';
const Historique = lazy(() => import('./components/Historique'));
import './styles/atelier.css';
import { cleSuiviImage, lireSuiviImage, type SuiviImageOptions } from './services/suiviImages';
import { sceneARevoirPourLivre, appliquerCorrectionsScene, champsVisuelsScene, illustrationAAchever, imageARevoir, planAConfirmer } from './services/validationIllustration';

const LectureDocument = lazy(() => import('./components/LectureDocument'));
const CharacterReview = lazy(() => import('./components/CharacterReview'));
const EnvironmentReview = lazy(() => import('./components/EnvironmentReview'));
const Gallery = lazy(() => import('./components/Gallery'));
const SceneReview = lazy(() => import('./components/SceneReview'));
const SceneGallery = lazy(() => import('./components/SceneGallery'));
const BookViewer = lazy(() => import('./components/BookViewer'));
const HelpModal = lazy(() => import('./components/HelpModal'));
const AccesGeminiModal = lazy(() => import('./components/AccesGeminiModal'));
const CompteModal = lazy(() => import('./components/CompteModal'));
const SeedsModal = lazy(() => import('./components/SeedsModal'));
import OnboardingTour from './components/OnboardingTour';
const TutorielGaston = lazy(() => import('./components/TutorielGaston'));
const AnalysisConfigModal = lazy(() => import('./components/AnalysisConfigModal'));
const ChatAssistant = lazy(() => import('./components/ChatAssistant'));
const ImageEditorModal = lazy(() => import('./components/ImageEditorModal'));

/**
 * Le livre n'a plus qu'un format depuis le 2026-12-10 : 16 x 24 cm, avec des
 * illustrations en 2:3. Voir `services/formats.ts`.
 */

/**
 * Proportion des planches personnage, indépendante du format du livre.
 *
 * Une planche montre le personnage trois fois côte à côte : elle a besoin de
 * largeur. Elle était pourtant demandée en 1:1, alors que le prompt réclamait
 * un format large, et l'écran la recadrait ensuite en 3:4. Trois choix qui se
 * contredisaient, et à l'arrivée on ne voyait qu'un tiers de la planche.
 */
const RATIO_PLANCHE: GenConfig['aspectRatio'] = '3:2';
const libelleAccesAnalyse = () => {
  switch (lireTypeAcces()) {
    case "compte": return t("Gemini · clé du compte");
    case "personnel": return t("Gemini · clé personnelle");
    case "proprietaire": return t("Gemini · accès propriétaire");
    case "openai": return t("OpenAI · accès fourni par CharacGen");
    case "openai-compte": return t("OpenAI · clé du compte");
    case "openai-personnel": return t("OpenAI · clé personnelle");
    default: return t("Fournisseur et type d’accès à choisir avant l’envoi.");
  }
};

/** Message d'erreur lisible, quelle que soit la forme de l'exception. */
const messageDe = (e: unknown): string =>
    e instanceof Error ? e.message : typeof e === 'string' ? e : t("Erreur inconnue");

/** Ce qu'une sauvegarde enregistre, sans la date, ajoutée au moment de l'écriture. */
type ProjetASauvegarder = Parameters<typeof projetsLocaux.enregistrerProjet>[1];

const reprendreElements = <T extends { status: string }>(elements: T[]): T[] =>
  elements.map((element) => element.status === 'generating' ? { ...element, status: 'pending' } : element);

const descriptionDejaUtilisee = (scenes: Scene[], description: unknown, id?: string): boolean => {
    const cle = cleDescriptionScene(description);
    return Boolean(cle) && scenes.some(scene => scene.id !== id && cleDescriptionScene(scene.description) === cle);
};

const empreinteSceneRelue = (scene: Scene) => {
    const { title, description, environmentDetail, location, charactersPresent, originalTextExcerpt, environmentId, plageRecit, momentIllustration } = scene;
    return empreinteAnalyse({ title, description, environmentDetail, location, charactersPresent, originalTextExcerpt, environmentId, plageRecit, momentIllustration });
};

const nomAnalyse: Record<SuiviAnalyse['tache'], string> = {
    recit: "Analyse du récit",
    scenes: "Découpage du récit",
    scenesManquantes: "Recherche de scènes",
    personnagesManquants: "Recherche de personnages",
    decorsManquants: "Recherche de décors",
    relectureScene: "Relecture de la scène",
    relecturePersonnage: "Relecture du personnage",
};

/**
 * Nombre d'images générées de front.
 *
 * Les générations se faisaient strictement une par une : la boucle attendait la
 * fin de chaque image avant de lancer la suivante. Une image demande couramment
 * vingt secondes, ce qui faisait plus de dix minutes d'attente pour un projet de
 * trente illustrations, l'onglet devant rester ouvert du début à la fin.
 *
 * Trois, et pas davantage : le frein du serveur accepte trente requêtes par
 * minute, mais chaque image occupe aussi de la mémoire dans le navigateur, et
 * une rafale trop large ferait tomber le quota Google d'un coup, transformant
 * un ralentissement en série d'échecs.
 */
const GENERATIONS_SIMULTANEES = 3;

/**
 * Fait passer une liste dans une file à plusieurs voies.
 *
 * Chaque voie prend l'élément suivant dès qu'elle est libre, plutôt que de
 * traiter la liste par paquets : une image lente ne fait donc pas attendre
 * celles qui la suivent. Le travail s'arrête dès que `doitSArreter` répond oui,
 * ce qui rend le bouton « Arrêter » aussi réactif qu'avant.
 */
const traiterEnParallele = async <T,>(
  elements: T[],
  voies: number,
  traiter: (element: T) => Promise<void>,
  doitSArreter: () => boolean
): Promise<void> => {
  let prochain = 0;

  const uneVoie = async () => {
    while (!doitSArreter()) {
      const index = prochain++;
      if (index >= elements.length) return;
      await traiter(elements[index]);
    }
  };

  await Promise.all(Array.from({ length: Math.min(voies, elements.length) }, uneVoie));
};

/** Délai d'inactivité avant d'enregistrer automatiquement. */
const DELAI_SAUVEGARDE_MS = 1_500;
/** Le même, pendant une génération : l'état change à chaque image terminée. */
const DELAI_SAUVEGARDE_GENERATION_MS = 8_000;

type Props = {
  etatCompte: EtatCompte;
  lienCompte: LienCompte | null;
  onConsommerLien: () => void;
  onChangerCompte: (etat: EtatCompte) => void;
  compteHorsLigne?: string;
};

const App: React.FC<Props> = ({ etatCompte, lienCompte, onConsommerLien, onChangerCompte, compteHorsLigne }) => {
  const demandeAcces = useSyncExternalStore(suivreDemandeAcces, lireDemandeAcces);
  const [step, setStep] = useState<AppStep>(AppStep.UPLOAD);
  const compteId = etatCompte.compte?.id ?? compteHorsLigne;
  const espaceCompte = useMemo(() => compteId ? projetsDuCompte(compteId) : null, [compteId]);
  const { listerProjets, chargerProjet, enregistrerProjet: ecrireProjet, supprimerProjet } = espaceCompte ?? projetsLocaux;
  const [compteOuvert, setCompteOuvert] = useState(!!lienCompte);
  useEffect(() => {
    const fermerMenus = (event: Event) => {
      for (const menu of document.querySelectorAll<HTMLDetailsElement>('.outils-mobile[open], .menu-accueil[open]')) {
        if (event instanceof KeyboardEvent && event.key === 'Escape') {
          if (document.querySelector('dialog[open]')) continue;
          menu.open = false;
          menu.querySelector('summary')?.focus();
        } else if (event.type === 'pointerdown' && !menu.contains(event.target as Node) &&
          !document.querySelector('dialog[open]')) menu.open = false;
      }
    };
    document.addEventListener('pointerdown', fermerMenus);
    document.addEventListener('keydown', fermerMenus);
    return () => {
      document.removeEventListener('pointerdown', fermerMenus);
      document.removeEventListener('keydown', fermerMenus);
    };
  }, []);
  const [historique, setHistorique] = useState(false);
  const [sceneCible, setSceneCible] = useState<string>();
  const [retourExport, setRetourExport] = useState(false);
  const [ouvrirExport, setOuvrirExport] = useState(false);
  const [dateSauvegarde, setDateSauvegarde] = useState<number>();
  const [seedsOuvertes, setSeedsOuvertes] = useState(false);

  /* Quel ecran est a l'affiche, et quel recit est ouvert. */
  const [ecran, setEcran] = useState<'accueil' | 'travail'>('accueil');
  const [projetId, setProjetId] = useState<string>(creerIdProjet);
  const [fiches, setFiches] = useState<FicheProjet[]>([]);
  const [brouillons, setBrouillons] = useState<FicheBrouillonCompte[]>([]);
  const [erreurListe, setErreurListe] = useState("");

  const listerRecits = useCallback(async () => masquerAncienneDemonstration(await listerProjets(), chargerProjet),
    [listerProjets, chargerProjet]);
  const revisionFiches = useRef(0);
  const rafraichirFiches = useCallback(async () => {
    const revision = ++revisionFiches.current;
    try {
      const liste = await listerRecits();
      if(revision !== revisionFiches.current) return;
      setFiches(liste);
      setErreurListe("");
    } catch {
      if(revision === revisionFiches.current) setErreurListe(t("Vos récits en ligne n’ont pas pu être chargés."));
    }
  }, [listerRecits]);
  const rafraichirBrouillons = useCallback(() => {
    if (compteId) void listerBrouillonsCompte(compteId)
      .then(liste => masquerAncienneDemonstration(liste, id => lireBrouillonCompte(compteId, id)))
      .then(setBrouillons).catch(() => {});
  }, [compteId]);
  const [titre, setTitre] = useState<string>("");
  const [fullText, setFullText] = useState<string>("");
  const [perimetrePdf, setPerimetrePdf] = useState<PerimetrePdf>();
  const [suiviInventaire, setSuiviInventaire] = useState<ProjetEnregistre['suiviInventaire']>();
  const [nombreScenesDemande, setNombreScenesDemande] = useState<number>();
  const [decoupagePrecedent, setDecoupagePrecedent] = useState<Scene[]>();
  const motsRecit = useMemo(() => fullText.match(/\S+/gu)?.length ?? 0, [fullText]);
  const [lectureDocumentOuverte, setLectureDocumentOuverte] = useState(false);
  const [characters, setCharacters] = useState<Character[]>([]);
  const [environments, setEnvironments] = useState<Environment[]>([]);
  const [scenes, setScenes] = useState<Scene[]>([]);
  const [propositionDecoupage, setPropositionDecoupage] = useState<ProjetEnregistre['propositionDecoupage']>();
  const [propositionsScanner, setPropositionsScanner] = useState<Scene[]>([]);
  const [premierDecoupageIncomplet, setPremierDecoupageIncomplet] = useState(false);
  const [analyseAppliquee, setAnalyseAppliquee] = useState<ProjetEnregistre['analyseAppliquee']>();
  const [decoupageSuivi, setDecoupageSuivi] = useState<ProjetEnregistre['decoupageSuivi']>();
  const [relecturePersonnage, setRelecturePersonnage] = useState<ProjetEnregistre['relecturePersonnage']>();
  const [stylePrompt, setStylePrompt] = useState<string>("");
  const [styleVisuel, setStyleVisuel] = useState<StyleVisuel>();
  const [chargementInterface, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /**
   * Réglage d'image. Seule la résolution se choisit encore : la proportion est
   * celle du livre, fixe, voir `RATIO_ILLUSTRATION`.
   */
  const [resolution, setResolution] = useState<GenConfig['resolution']>('1K');

  const [showHelpModal, setShowHelpModal] = useState(false);
  const [tutorielOuvert, setTutorielOuvert] = useState(false);
  const [showSaveMenu, setShowSaveMenu] = useState(false);
  const [espace, setEspace] = useState<EspaceDisque | null>(null);
  const [sauvegardeAuto, setSauvegardeAuto] = useState<'inactive' | 'en-cours' | 'faite' | 'echec'>('inactive');
  const [erreurSauvegarde, setErreurSauvegarde] = useState("");

  const fileInputRef = useRef<HTMLInputElement>(null);
  const menuSauvegardeRef = useRef<HTMLDivElement>(null);

  const [editingImage, setEditingImage] = useState<{url: string, type: 'char' | 'scene' | 'env', id: string} | null>(null);
  const [showSceneAnalysisConfig, setShowSceneAnalysisConfig] = useState(false);

  // Génération en cours : permet de tout arrêter proprement sans fermer l'onglet.
  const [generationEnCours, setGenerationEnCours] = useState(false);
  const travauxImageActifs = useRef(new Set<string>());
  const controleurRef = useRef<AbortController | null>(null);
  useEffect(() => () => controleurRef.current?.abort(), []);
  /**
   * Rend le contrôleur d'annulation, mais seulement s'il est encore le nôtre.
   *
   * Le champ était remis à null sans condition en fin d'opération. Relancer une
   * vignette pendant une génération de série suffisait donc à faire perdre au
   * bouton « Arrêter » la requête qu'il devait interrompre : le clic marquait
   * bien l'arrêt, mais l'image en cours continuait jusqu'au bout.
   */
  const relacherControleur = useCallback((controleur: AbortController) => {
      if (controleurRef.current === controleur) controleurRef.current = null;
  }, []);


  /**
   * La configuration envoyée au modèle d’image pour les décors et les scènes.
   *
   * La proportion est toujours celle de la page du livre, 2:3, pour que le
   * PDF, le liseur et l'EPUB montrent l'illustration entière. La planche à
   * trois vues remplace cette proportion par `RATIO_PLANCHE`.
   */
  const genConfig: GenConfig = useMemo(
    () => ({ resolution, aspectRatio: RATIO_ILLUSTRATION }),
    [resolution]
  );

  /** Sert à prévenir avant un changement de résolution qui ne reprendra rien. */
  const imagesDejaGenerees =
    characters.filter(c => c.status === 'completed').length +
    environments.filter(e => e.status === 'completed').length +
    scenes.filter(s => s.status === 'completed').length;

  useEffect(() => {
    rafraichirFiches();
    rafraichirBrouillons();
    if (!espaceCompte) mesurerEspace().then(setEspace).catch(() => setEspace(null));
  }, [espaceCompte, rafraichirFiches, rafraichirBrouillons]);

  // --- Sauvegarde automatique -------------------------------------------------
  // Le travail était perdu au moindre rechargement : plus rien n'était enregistré
  // pendant les quinze minutes que dure une génération complète.

  const projetVide = step === AppStep.UPLOAD && !fullText && !styleVisuel && characters.length === 0 && environments.length === 0 && scenes.length === 0;

  // Reprendre le dernier récit consulté sans toucher à sa date de modification.
  const cleReprise = 'characgen-dernier-ouvert:' + (compteId || 'local');
  const derniereLecture = useRef<{cle:string; id:string} | null>(null);
  useLayoutEffect(() => {
    if (ecran !== 'travail' || projetVide) return;
    derniereLecture.current = {cle:cleReprise,id:projetId};
    choixLocal(cleReprise,projetId);
  },[cleReprise, ecran, projetId, projetVide]);
  const dernierOuvert = derniereLecture.current?.cle === cleReprise
    ? derniereLecture.current.id : lireChoix(cleReprise);

  // Photographie du projet, tenue à jour après chaque rendu. L'écriture s'en sert
  // au lieu de capturer les variables : elle repart ainsi toujours de l'état le
  // plus récent, même si elle a été mise en attente.
  const projetASauvegarder = useMemo<ProjetASauvegarder>(
    () => ({
      titre, characters, environments, scenes, stylePrompt, styleVisuel, fullText, perimetrePdf, suiviInventaire, nombreScenesDemande, decoupagePrecedent, currentStep: step, resolution,
      propositionDecoupage, propositionsScanner, premierDecoupageIncomplet, analyseAppliquee, decoupageSuivi, relecturePersonnage,
    }),
    [titre, characters, environments, scenes, stylePrompt, styleVisuel, fullText, perimetrePdf, suiviInventaire, nombreScenesDemande, decoupagePrecedent, step, resolution,
      propositionDecoupage, propositionsScanner, premierDecoupageIncomplet, analyseAppliquee, decoupageSuivi, relecturePersonnage],
  );
  const projetRef = useRef({ id: projetId, donnees: projetASauvegarder });
  type Instantane = typeof projetRef.current;
  const ouvertureEnregistree = useRef<string | null>(null);
  const dernierLocal = useRef<{ instantane: Instantane; idBrouillon?: string; version?: string } | null>(null);
  const dernierInstantane = useRef<Instantane | null>(null);
  const brancheBrouillon = useRef<{ projet: string; id: string } | null>(null);
  const conflits = useRef(new Set<string>());
  const [echecLocal, setEchecLocal] = useState(false);

  useLayoutEffect(() => {
    projetRef.current = { id: projetId, donnees: projetASauvegarder };
    if (ouvertureEnregistree.current === projetId) {
      dernierLocal.current = { instantane: projetRef.current };
      dernierInstantane.current = projetRef.current;
      ouvertureEnregistree.current = null;
    }
  }, [projetId, projetASauvegarder]);

  // Le stockage local et le réseau ont chacun leur file. Un transfert lent
  // laisse la file locale enregistrer les corrections faites entre-temps.
  const ecritureLocale = useRef<{ id: string; promesse: Promise<boolean> } | null>(null);
  const synchronisation = useRef<Promise<boolean> | null>(null);

  const enregistrerLocalement = useCallback((): Promise<boolean> => {
    const id = projetRef.current.id;
    const enCours = ecritureLocale.current;
    if (enCours) {
      return enCours.id === id ? enCours.promesse
        : enCours.promesse.then(() => projetRef.current.id === id && enregistrerLocalement());
    }
    if (projetRef.current === dernierLocal.current?.instantane) return Promise.resolve(true);
    const promesse = (async () => {
      try {
        do {
          const instantane = projetRef.current;
          if (compteId) {
            if (brancheBrouillon.current?.projet !== id) {
              brancheBrouillon.current = { projet: id, id: creerIdProjet() };
            }
            const idBrouillon = brancheBrouillon.current.id;
            const version = await ecrireBrouillonCompte(compteId, idBrouillon, instantane.donnees);
            if (projetRef.current.id !== id) return false;
            dernierLocal.current = { instantane, idBrouillon, version };
          } else {
            await projetsLocaux.enregistrerProjet(id, instantane.donnees);
            if (projetRef.current.id !== id) return false;
            dernierLocal.current = { instantane };
            dernierInstantane.current = instantane;
          }
        } while (projetRef.current.id === id && projetRef.current !== dernierLocal.current.instantane);

        if (projetRef.current.id === id) {
          setEchecLocal(false);
          if (!compteId) {
            setSauvegardeAuto('faite');
            setDateSauvegarde(Date.now());
            setErreurSauvegarde("");
          }
        }
        return true;
      } catch (e) {
        if (projetRef.current.id === id) {
          setEchecLocal(true);
          setSauvegardeAuto('echec');
          setErreurSauvegarde(t("La sauvegarde dans ce navigateur a échoué. {0}", messageDe(e)));
        }
        return false;
      } finally {
        ecritureLocale.current = null;
      }
    })();
    ecritureLocale.current = { id, promesse };
    return promesse;
  }, [compteId]);

  const enregistrerProjet = useCallback(async (): Promise<boolean> => {
    const id = projetRef.current.id;
    if (!await enregistrerLocalement() || projetRef.current.id !== id) return false;
    if (!compteId) {
      rafraichirFiches();
      void mesurerEspace().then(setEspace).catch(() => {});
      return true;
    }
    if (synchronisation.current) await synchronisation.current;
    if (projetRef.current.id !== id) return false;
    if (projetRef.current === dernierInstantane.current) return true;
    if (!await enregistrerLocalement() || projetRef.current.id !== id) return false;
    if (synchronisation.current) return synchronisation.current;
    if (projetRef.current === dernierInstantane.current) return true;
    const brouillon = dernierLocal.current;
    if (!brouillon?.idBrouillon || !brouillon.version || brouillon.instantane.id !== id) return false;
    const { instantane, idBrouillon, version } = brouillon;
    const signaler = (message: string) => {
      if (projetRef.current.id !== id || projetRef.current !== dernierLocal.current?.instantane) return;
      setSauvegardeAuto('echec');
      setErreurSauvegarde(message);
    };
    const messageConflit = t("Ce récit a changé dans votre compte. Vos corrections sont disponibles dans les brouillons locaux de l’accueil.");
    if (conflits.current.has(id)) {
      signaler(messageConflit);
      return false;
    }
    const messageAttente = t("Synchronisation en attente. Vos corrections sont enregistrées dans ce navigateur.");
    if (!navigator.onLine) {
      signaler(messageAttente);
      return false;
    }
    synchronisation.current = (async () => {
      try {
        await ecrireProjet(id, instantane.donnees);
        if (projetRef.current.id === id) dernierInstantane.current = instantane;
        await effacerBrouillonCompte(compteId, idBrouillon, version).catch(() => {});
        if (projetRef.current === instantane) {
          setSauvegardeAuto('faite');
          setDateSauvegarde(Date.now());
          setErreurSauvegarde("");
        }
        rafraichirFiches();
        return true;
      } catch (e) {
        if (e instanceof ConflitProjetCompte) {
          conflits.current.add(id);
          signaler(messageConflit);
        } else {
          signaler(messageAttente);
        }
        return false;
      } finally {
        synchronisation.current = null;
        rafraichirBrouillons();
      }
    })();
    return synchronisation.current;
  }, [compteId, ecrireProjet, enregistrerLocalement, rafraichirBrouillons, rafraichirFiches]);

  const debutAnalyse = (travail: SuiviAnalyse) => {
    const projet = projetRef.current.donnees;
    if (projet.analyseAppliquee === travail.jobId) return;
    if (travail.tache === 'recit') setStep(AppStep.ANALYZING);
    if (travail.tache === 'scenes') {
      if (travail.remplacement) {
        setPropositionDecoupage({
          etat: 'en-cours',
          scenes: projet.decoupageSuivi?.id === travail.jobId ? projet.propositionDecoupage?.scenes ?? [] : [],
        });
      } else {
        setPremierDecoupageIncomplet(true);
        setStep(projet.scenes.length ? AppStep.SCENE_REVIEW : AppStep.EXTRACTING_SCENES);
      }
    }
  };

  const livrerScenes = (travail: SuiviAnalyse, arrivees: any[]) => {
    const projet = projetRef.current.donnees;
    if (projet.analyseAppliquee === travail.jobId) return;
    const livrees = projet.decoupageSuivi?.id === travail.jobId ? projet.decoupageSuivi.livrees : 0;
    const nouvelles = arrivees.slice(livrees).map((scene, rang) =>
      sceneDuDecoupage(travail.jobId, restituerExtrait(scene, projet.fullText, travail.debutSuite), livrees + rang));
    if (!nouvelles.length) return;
    setDecoupageSuivi({ id: travail.jobId, livrees: arrivees.length });
    if (travail.remplacement) {
      setPropositionDecoupage({ etat: 'en-cours', scenes: [...projet.propositionDecoupage?.scenes ?? [], ...nouvelles] });
    } else {
      setScenes(prev => [...prev, ...nouvelles]);
      setStep(AppStep.SCENE_REVIEW);
    }
  };

  const terminerAnalyse = async (travail: SuiviAnalyse, fin: FinAnalyse, signal: AbortSignal) => {
    if (projetRef.current.donnees.analyseAppliquee !== travail.jobId) {
      if (travail.tache === 'scenes' && fin.etat !== 'termine' && 'partiel' in fin && fin.partiel) {
        const arrivees = fin.partiel.scenes;
        flushSync(() => livrerScenes(travail, arrivees));
      }
      const { jobId, tache, cible } = travail;
      const projet = projetRef.current.donnees;
      const completerFiches = <T extends Character | Environment>(fiches: any[], type: 'personnage' | 'decor'): T[] =>
        fiches.map((fiche, rang) => ({ ...fiche, id: `${jobId}-${type}-${rang}`, status: 'pending' }));
      const sceneRelue = fin.etat === 'termine' && tache === 'relectureScene'
        ? projet.scenes.find(s => s.id === cible?.id) : undefined;
      const sceneCorrespond = sceneRelue && await empreinteSceneRelue(sceneRelue) === cible?.empreinte;
      signal.throwIfAborted();

      // Appliquer le résultat et son reçu dans le même rendu avant de sauvegarder.
      flushSync(() => {
        if (fin.etat === 'termine') {
          const resultat = fin.resultat;
          switch (tache) {
            case 'recit': {
              const persos = completerFiches<Character>(resultat.characters || [], 'personnage');
              const decors = completerFiches<Environment>(resultat.environments || [], 'decor');
              if (projet.suiviInventaire) {
                setCharacters(prev => [...prev, ...persos.filter(p => !personnageDuCasting(p.name, prev))]);
                setEnvironments(prev => [...prev, ...decors.filter(d => !prev.some(e => memeLieu(e.name, d.name)))]);
              } else {
                const personnagesReutilises = projet.characters.filter(fiche => fiche.id.startsWith('seed-'));
                const decorsReutilises = projet.environments.filter(fiche => fiche.id.startsWith('seed-'));
                setCharacters([...personnagesReutilises, ...persos.filter(p => !personnageDuCasting(p.name, personnagesReutilises))]);
                setEnvironments([...decorsReutilises, ...decors.filter(d => !decorsReutilises.some(e => memeLieu(e.name, d.name)))]);
                if (!projet.styleVisuel) setStylePrompt(resultat.suggestedStyle || "Concept art réaliste");
              }
              setSuiviInventaire(resultat.suiviInventaire);
              setStep(AppStep.REVIEW_CHARS);
              if (resultat.suiviInventaire) notifier(t("Inventaire partiel. Vous pouvez reprendre les parties manquantes."), 'info');
              else notifier(t("{0} personnages et {1} décors détectés.", persos.length, decors.length));
              break;
            }
            case 'scenes': {
              const hydrater = (scene: Parameters<typeof restituerExtrait>[0]) =>
                restituerExtrait(scene, projet.fullText, travail.debutSuite);
              const completes = (resultat.scenes ?? []).map(hydrater);
              if (!completes.length) {
                if (travail.remplacement) setPropositionDecoupage({ etat: 'interrompue', scenes: projet.propositionDecoupage?.scenes ?? [] });
                else if (!projet.scenes.length) setStep(AppStep.GENERATION_HUB);
                notifier(t("L’analyse n’a renvoyé aucune scène."), 'info');
              } else if (travail.remplacement) {
                setPropositionDecoupage({ etat: 'prete', scenes: completes.map((s, i) => sceneDuDecoupage(jobId, s, i)), nombreDemande: resultat.nombreDemande });
                notifier(t("Le nouveau découpage est prêt à être vérifié."));
              } else {
                const livrees = projet.decoupageSuivi?.id === jobId ? projet.decoupageSuivi.livrees : 0;
                const partielles = (fin.partiel?.scenes ?? []).map(hydrater);
                setScenes(prev => completerDecoupageAnalyse(jobId, prev, livrees, completes, partielles));
                setStep(AppStep.SCENE_REVIEW);
                setPremierDecoupageIncomplet(false);
                setNombreScenesDemande(resultat.nombreDemande);
                const doublons = indicesDescriptionsIdentiques(completes).size;
                notifier(doublons
                  ? t("{0} scènes ont des descriptions identiques. Leur découpage reste à vérifier.", doublons)
                  : t("{0} scènes extraites du récit.", completes.length), doublons ? 'info' : 'succes');
              }
              break;
            }
            case 'personnagesManquants': {
              const ajoutes = completerFiches<Character>(resultat.characters || [], 'personnage');
              setCharacters(prev => [...prev, ...ajoutes.filter(fiche => !prev.some(c => c.id === fiche.id))]);
              notifier(ajoutes.length ? t("{0} personnage(s) ajouté(s).", ajoutes.length) : t("Aucun nouveau personnage trouvé dans le texte."), ajoutes.length ? 'succes' : 'info');
              break;
            }
            case 'decorsManquants': {
              const ajoutes = completerFiches<Environment>(resultat.environments || [], 'decor');
              setEnvironments(prev => [...prev, ...ajoutes.filter(fiche => !prev.some(d => d.id === fiche.id))]);
              notifier(ajoutes.length ? t("{0} décor(s) ajouté(s).", ajoutes.length) : t("Aucun nouveau décor trouvé dans le texte."), ajoutes.length ? 'succes' : 'info');
              break;
            }
            case 'scenesManquantes': {
              const nouvelles: Scene[] = (resultat.scenes || []).map((scene: Parameters<typeof restituerExtrait>[0], rang: number) =>
                sceneDuDecoupage(jobId, restituerExtrait(scene, projet.fullText), rang));
              const { scenes: ordre, aExaminer, ajoutees, doublons } = integrerResultatsScanner(
                projet.fullText, projet.scenes, nouvelles, projet.propositionsScanner,
              );
              if (ajoutees) setScenes(ordre);
              setPropositionsScanner(aExaminer);
              if (doublons || aExaminer.length) {
                notifier(t("Scènes ajoutées · {0}. Doublons écartés · {1}. Propositions à examiner · {2}.", ajoutees, doublons, aExaminer.length), 'info');
              } else {
                notifier(ajoutees ? t("{0} scène(s) ajoutée(s).", ajoutees) : t("Aucune nouvelle scène trouvée dans le texte."), ajoutees ? 'succes' : 'info');
              }
              break;
            }
            case 'relecturePersonnage':
              if (projet.characters.some(perso => perso.id === cible?.id)) {
                setRelecturePersonnage({ id: cible!.id, proposition: resultat });
              }
              break;
            case 'relectureScene': {
              const scene = sceneRelue;
              if (!scene || !sceneCorrespond || projetRef.current.donnees.scenes.find(s => s.id === scene.id) !== scene) {
                notifier(t("La scène a été modifiée pendant la relecture. Relancez la reformulation si nécessaire."), 'info');
                break;
              }
              if (descriptionDejaUtilisee(projetRef.current.donnees.scenes, resultat.description, scene.id)) {
                notifier(t("La reformulation reproduit la description d’une autre scène. Vérifiez le découpage."), 'info');
                break;
              }
              const title = scene.sourcesVisuelles && scene.descriptionProvisoire && !resultat.descriptionProvisoire
                ? scene.title.replace(/ \(à reprendre\)$/u, '') : scene.title;
              setScenes(prev => prev.map(s => s === scene
                ? imageARevoir({ ...s, ...resultat, title, promptImage: undefined, descriptionDuMoment: resultat.descriptionDuMoment,
                  descriptionProvisoire: resultat.descriptionProvisoire }) : s));
              notifier(resultat.descriptionProvisoire ? t("Description provisoire à relire avant l’illustration.")
                : scene.imageUrl ? t("Description reformulée. Régénérez l’illustration pour l’appliquer.")
                : t("Description reformulée depuis le récit."), resultat.descriptionProvisoire ? 'info' : 'succes');
              break;
            }
          }
        } else if (tache === 'recit') {
          setStep(AppStep.UPLOAD);
        } else if (tache === 'scenes') {
          if (travail.remplacement) setPropositionDecoupage({ etat: 'interrompue', scenes: projet.propositionDecoupage?.scenes ?? [] });
          else if (!projet.scenes.length) setStep(AppStep.GENERATION_HUB);
        }
        if (tache === 'scenes') setDecoupageSuivi(undefined);
        setAnalyseAppliquee(jobId);
      });
    }
    if (!await enregistrerLocalement()) throw new Error(t("L’état final a été reçu. Reprenez le suivi pour terminer la sauvegarde locale."));
  };

  const analyse = useSuiviAnalyse({
    id: projetId, compte: compteId, ouvert: ecran === 'travail',
    sauvegarder: enregistrerLocalement, debut: debutAnalyse, partiel: livrerScenes, fin: terminerAnalyse,
  });
  const loading = chargementInterface || analyse.occupe;
  const extractionEnCours = analyse.occupe && analyse.travail?.tache === 'scenes';
  const premierDecoupageEnCours = extractionEnCours && !analyse.travail?.remplacement;
  const sceneEnRelecture = analyse.occupe && analyse.travail?.tache === 'relectureScene' ? analyse.travail.cible?.id : null;

  useEffect(() => {
    if (projetVide) return;
    if (projetRef.current !== dernierLocal.current?.instantane) {
      setSauvegardeAuto('en-cours');
      void enregistrerLocalement().then(() => {
        rafraichirBrouillons();
        if (!compteId) rafraichirFiches();
      });
    }
    if (!compteId || projetRef.current === dernierInstantane.current) return;
    const delai = generationEnCours ? DELAI_SAUVEGARDE_GENERATION_MS : DELAI_SAUVEGARDE_MS;
    const minuterie = setTimeout(() => { void enregistrerProjet(); }, delai);

    return () => clearTimeout(minuterie);
  }, [projetASauvegarder, projetVide, generationEnCours, compteId, enregistrerLocalement,
    enregistrerProjet, rafraichirBrouillons, rafraichirFiches]);

  useEffect(() => {
    if (!compteId) return;
    const reconnecter = () => {
      rafraichirFiches();
      if (!projetVide) void enregistrerProjet();
    };
    window.addEventListener('online', reconnecter);
    return () => window.removeEventListener('online', reconnecter);
  }, [compteId, projetVide, enregistrerProjet, rafraichirFiches]);

  useEffect(() => {
    if (!generationEnCours && (projetVide || projetRef.current === dernierLocal.current?.instantane ||
        !['en-cours', 'echec'].includes(sauvegardeAuto))) return;
    const avantFermeture = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', avantFermeture);
    return () => window.removeEventListener('beforeunload', avantFermeture);
  }, [generationEnCours, projetVide, sauvegardeAuto, projetASauvegarder]);

  // Fermeture du menu de sauvegarde à la touche Échap et au clic extérieur.
  useEffect(() => {
    if (!showSaveMenu) return;
    const auClavier = (e: KeyboardEvent) => { if (e.key === 'Escape') setShowSaveMenu(false); };
    const auClic = (e: MouseEvent) => {
      if (menuSauvegardeRef.current && !menuSauvegardeRef.current.contains(e.target as Node)) setShowSaveMenu(false);
    };
    window.addEventListener('keydown', auClavier);
    window.addEventListener('mousedown', auClic);
    return () => { window.removeEventListener('keydown', auClavier); window.removeEventListener('mousedown', auClic); };
  }, [showSaveMenu]);

  // --- Sauvegarde et fichiers -------------------------------------------------

  const handleSaveLocal = async () => {
    if (projetVide) { notifier(t("Il n'y a rien à sauvegarder pour l'instant."), 'info'); return; }
    if (await enregistrerProjet()) {
        notifier(espaceCompte ? t("Projet sauvegardé dans votre compte.") : t("Projet sauvegardé dans ce navigateur."));
        setShowSaveMenu(false);
    }
  };

  const handleExportJSON = async () => {
      if (projetVide) { notifier(t("Il n'y a rien à exporter pour l'instant."), 'info'); return; }
      try {
        await exportProjectToJSON(projetASauvegarder);
        const poids = estimerPoidsProjet(characters, environments, scenes, fullText);
        notifier(t("Fichier projet téléchargé ({0} environ).", formaterOctets(poids)));
        setShowSaveMenu(false);
      } catch (e) {
        notifierErreur(t("Export impossible."), e);
      }
  };

  const handleExportZIP = async () => {
      if (projetVide) { notifier(t("Il n'y a rien à télécharger pour l'instant."), 'info'); return; }
      setLoading(true);
      try {
        await exportAssetsToZip(characters, environments, scenes, titre);
        notifier(t("Images téléchargées au format ZIP."));
        setShowSaveMenu(false);
      } catch (e) {
        notifierErreur(t("Téléchargement impossible."), e);
      } finally {
        setLoading(false);
      }
  };

  const handleImportClick = () => {
      fileInputRef.current?.click();
      setShowSaveMenu(false);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;

      // La demande de confirmation qui se trouvait ici avertissait que le
      // projet ouvert allait etre remplace. Ce n'est plus vrai : un import
      // ouvre un recit de plus, l'ancien reste dans la liste. Une confirmation
      // qui annonce un danger inexistant apprend a cliquer sans lire.

      setLoading(true);
      try {
          if (ecran === 'travail' && !projetVide && !await enregistrerLocalement()) return;
          const data = await importProjectFromJSON(file);
          // Un fichier importe devient un recit a part entiere, avec son
          // identifiant : il ne remplace plus celui qui etait ouvert.
          const id = creerIdProjet();
          setProjetId(id);
          appliquerProjet(data);
          setEcran('travail');
          notifier(t("Projet importé."));
      } catch (err) {
          notifierErreur(t("Import impossible."), err);
      } finally {
          setLoading(false);
          if (fileInputRef.current) fileInputRef.current.value = "";
      }
  };

  /**
   * Pose un projet charge sur l'ecran.
   *
   * Ce bloc etait recopie mot pour mot dans l'import de fichier et dans la
   * restauration, et les deux copies avaient deja diverge une fois sur le
   * cadrage. Il n'existe plus qu'ici.
   */
  const appliquerProjet = (data: ProjetEnregistre) => {
      setSceneCible(undefined);
      setRetourExport(false);
      setLectureDocumentOuverte(false);
      setError(null);
      setAnalyseAppliquee(data.analyseAppliquee);
      setDecoupageSuivi(data.decoupageSuivi);
      setRelecturePersonnage(data.relecturePersonnage);
      setTitre(data.titre || "");
      setCharacters(reprendreElements(data.characters || []));
      const decoupageInterrompu = data.premierDecoupageIncomplet ?? (data.currentStep === AppStep.EXTRACTING_SCENES);
      setScenes(reprendreElements(data.scenes || []).map(scene => completerDescriptionScene(
        decoupageInterrompu && !scene.originalTextExcerpt?.trim() ? restituerExtrait(scene, data.fullText || '') : scene,
      )));
      const proposition = data.propositionDecoupage;
      setPropositionDecoupage(proposition && {
        ...proposition,
        etat: proposition.etat === 'prete' ? 'prete' : 'interrompue',
      });
      setPropositionsScanner(data.propositionsScanner ?? []);
      setPremierDecoupageIncomplet(decoupageInterrompu);
      setEnvironments(reprendreElements(data.environments || []));
      setStylePrompt(data.stylePrompt || "");
      setStyleVisuel(data.styleVisuel);
      setFullText(data.fullText || "");
      setPerimetrePdf(data.perimetrePdf);
      setSuiviInventaire(data.suiviInventaire);
      setNombreScenesDemande(data.nombreScenesDemande);
      setDecoupagePrecedent(data.decoupagePrecedent);
      // Sans cette ligne, un projet rouvert repartait en 1K sans le signaler.
      setResolution(data.resolution ?? '1K');
      switch (data.currentStep) {
          case AppStep.ANALYZING: setStep(AppStep.UPLOAD); break;
          case AppStep.EXTRACTING_SCENES: setStep(data.scenes?.length ? AppStep.SCENE_REVIEW : AppStep.GENERATION_HUB); break;
          case AppStep.GENERATING_SCENES: setStep(AppStep.SCENE_GALLERY); break;
          default: setStep(data.currentStep ?? AppStep.REVIEW_CHARS);
      }
  };

  /** Vide l'ecran et prend un identifiant neuf, sans rien detruire. */
  const nouveauProjet = () => {
      setSceneCible(undefined);
      setRetourExport(false);
      setLectureDocumentOuverte(false);
      arreterGeneration();
      const id = creerIdProjet();
      setProjetId(id);
      setTitre("");
      setFullText("");
      setPerimetrePdf(undefined);
      setSuiviInventaire(undefined);
      setNombreScenesDemande(undefined);
      setDecoupagePrecedent(undefined);
      setCharacters([]);
      setEnvironments([]);
      setScenes([]);
      setPropositionsScanner([]);
      setPropositionDecoupage(undefined);
      setPremierDecoupageIncomplet(false);
      setAnalyseAppliquee(undefined);
      setDecoupageSuivi(undefined);
      setRelecturePersonnage(undefined);
      setStylePrompt("");
      setStyleVisuel(undefined);
      setError(null);
      setLoading(false);
      setSauvegardeAuto('inactive');
      setErreurSauvegarde("");
      setEchecLocal(false);
      setStep(AppStep.UPLOAD);
      setEcran('travail');
  };

  /**
   * Enregistre le récit ouvert avant de revenir à l’accueil ou d’en ouvrir un autre.
   *
   * Le logo, le titre du projet et l'entree « Tous mes recits » passent tous
   * par ici. Avant, ils changeaient d'ecran sans rien ecrire et comptaient sur
   * la sauvegarde automatique, qui attend 1,5 s d'inactivite (8 s pendant une
   * generation). Ouvrir un autre recit dans ce delai annulait l'ecriture en
   * attente, et les dernieres modifications etaient perdues.
   *
   * Une generation en cours n'est pas arretee : elle continue en fond et
   * s'enregistre au fil des images.
   */
  const sauvegarderAvantDeQuitter = async () => {
      if (!projetVide) {
          const enregistre = await enregistrerLocalement();
          if (!enregistre) {
              // On reste sur le recit : partir montrerait une fiche perimee
              // et laisserait croire que le travail est a l'abri.
              notifier(t("Enregistrement impossible, le récit reste ouvert pour ne rien perdre."), 'erreur');
              return false;
          }
          if (compteId) void enregistrerProjet();
      }
      return true;
  };

  const [retourGuide,indiquerRetour]=useState<number|undefined>();
  const [ouvrirBibliotheque,afficherBibliotheque]=useState(false);
  const revenirAccueil = async (rang?:number, liste=false) => {
      if (!await sauvegarderAvantDeQuitter()) return;
      indiquerRetour(rang);
      afficherBibliotheque(liste);
      await rafraichirFiches();
      rafraichirBrouillons();
      setEcran('accueil');
  };

  const importerDepuisTutoriel = async () => {
      if (ecran === 'travail' && !await sauvegarderAvantDeQuitter()) return false;
      nouveauProjet();
      setTutorielOuvert(false);
      return true;
  };

  const ouvrirProjet = async (id: string) => {
      try {
          setLoading(true);
          if (id === projetId) await synchronisation.current;
          const data = await chargerProjet(id);
          if (!data) {
              notifier(t("Ce récit est introuvable."), 'info');
              rafraichirFiches();
              return;
          }
          arreterGeneration();
          appliquerProjet(data);
          brancheBrouillon.current = null;
          ouvertureEnregistree.current = id;
          conflits.current.delete(id);
          setProjetId(id);
          setSauvegardeAuto('faite');
          setDateSauvegarde(data.misAJourLe);
          setErreurSauvegarde("");
          setEchecLocal(false);
          setEcran('travail');
      } catch (e) {
          notifierErreur(t("Ouverture impossible."), e);
      } finally {
          setLoading(false);
      }
  };

  const recupererBrouillon = async (fiche: FicheBrouillonCompte) => {
      if (!compteId) return;
      try {
          setLoading(true);
          const data = await lireBrouillonCompte(compteId, fiche.id);
          if (!data) {
              notifier(t("Ce brouillon n’est plus disponible."), 'info');
              return;
          }
          const id = creerIdProjet();
          const suffixe = t(" (copie récupérée)");
          const titreOriginal = data.titre || fiche.titre;
          const donnees = { ...data, titre: titreOriginal.endsWith(suffixe) ? titreOriginal : titreOriginal + suffixe };
          // La copie est durable avant de retirer le brouillon de l'accueil.
          await ecrireBrouillonCompte(compteId, id, donnees);
          brancheBrouillon.current = { projet: id, id };
          await effacerBrouillonCompte(compteId, fiche.id, fiche.version).catch(() => {});
          arreterGeneration();
          appliquerProjet(donnees);
          setProjetId(id);
          setEcran('travail');
          notifier(t("Copie récupérée dans ce navigateur."));
      } catch (e) {
          notifierErreur(t("Récupération du brouillon impossible."), e);
      } finally {
          setLoading(false);
          rafraichirBrouillons();
      }
  };

  const supprimerBrouillon = async (fiche: FicheBrouillonCompte) => {
      if (!compteId || !await confirmer(
          t("Supprimer ce brouillon local ?"),
          t("Les modifications présentes uniquement dans ce brouillon seront effacées de ce navigateur."),
          { libelleConfirmer: t("Supprimer"), dangereux: true },
      )) return;
      try {
          await effacerBrouillonCompte(compteId, fiche.id, fiche.version);
          rafraichirBrouillons();
      } catch (e) {
          notifierErreur(t("Suppression du brouillon impossible."), e);
      }
  };

  const restaurerVersion = async (version: VersionRecit) => {
    if (loading || generationEnCours || analyse.travail) throw new Error(t("Attendez la fin du travail en cours."));
    if (ecran === 'travail' && !await sauvegarderAvantDeQuitter()) throw new Error(t("Sauvegarde interrompue."));
    const data = await lireVersion(compteId, version.id);
    if (!data) throw new Error(t("Ce récit est introuvable."));
    const id = creerIdProjet();
    const suffixe = t(" (copie restaurée)");
    const copie = { ...data, titre: version.titre.endsWith(suffixe) ? version.titre : version.titre + suffixe };
    // Écrire la copie avant de toucher à la corbeille. Les versions nommées restent disponibles.
    if (compteId) {
      await ecrireBrouillonCompte(compteId, id, copie);
      brancheBrouillon.current = { projet: id, id };
    } else await projetsLocaux.enregistrerProjet(id, copie);
    if (version.corbeille) await oublierVersion(compteId, version.id).catch(() => {});
    setProjetId(id);
    appliquerProjet(copie);
    setEcran('travail');
    setHistorique(false);
    notifier(t("Copie restaurée."));
  };

  const effacerProjet = async (id: string) => {
      if (id === projetId) await synchronisation.current;
      try {
          const contenu = await chargerProjet(id);
          if (!contenu) throw new Error(t("Ce récit est introuvable."));
          await archiverVersion(compteId, id, contenu, t("Récit supprimé"), true);
          await supprimerProjet(id);
          await purgerSuivisImages(compteId, id).catch(() => {});
      } catch (e) {
          notifierErreur(t("Suppression impossible."), e);
          return;
      }
      const liste = await listerRecits().catch(() => [] as FicheProjet[]);
      ++revisionFiches.current;
      setFiches(liste);
      notifier(t("Récit supprimé."), 'info');

      // Le recit efface etait celui qu'on avait sous les yeux : le laisser a
      // l'ecran donnerait un projet qui n'existe plus et que la sauvegarde
      // automatique recreerait aussitot.
      if (id === projetId) {
          nouveauProjet();
          setEcran('accueil');
      }
  };

  /**
   * Repart d'un recit neuf.
   *
   * Cette action effacait la sauvegarde locale. Elle n'a plus de raison de
   * detruire quoi que ce soit : le recit en cours reste dans la liste, et
   * l'ecran repart simplement sur un identifiant neuf.
   */
  const handleRestart = async () => {
      const confirme = await confirmer(
          t("Commencer un nouveau récit ?"),
          t("Le récit en cours est conservé : vous le retrouverez dans la liste de vos projets."),
          { libelleConfirmer: t("Nouveau récit") }
      );
      if (!confirme) return;
      if (!projetVide && !await enregistrerLocalement()) return;
      if (!projetVide && compteId) void enregistrerProjet();
      nouveauProjet();
      notifier(t("Nouveau récit."), 'info');
  };

  const quitterSansSauvegarder = async () => {
    const confirme = await confirmer(
      t("Quitter ce récit ?"),
      t("Les modifications qui n’ont pas été sauvegardées seront perdues. Vous pouvez d’abord les exporter."),
      { libelleConfirmer: t("Quitter le récit"), dangereux: true }
    );
    if (!confirme) return;
    await ecritureLocale.current?.promesse;
    nouveauProjet();
    setSauvegardeAuto('inactive');
    setErreurSauvegarde("");
    setEcran('accueil');
    rafraichirFiches();
  };

  // --- Import du récit --------------------------------------------------------

  // `octets` a deja ete lu par la verification d'import : on ne relit pas le
  // fichier, qui peut avoir change d'etat entre-temps.
  const handleFileSelect = async (file: File, octets: Uint8Array) => {
    if (analyse.travail || analyse.occupe) return;
    try {
      setLoading(true);
      setError(null);
      let pdf: PerimetrePdf | undefined;
      const text = await extractTextFromFile(file, octets, bilan => { pdf = bilan; });
      if (!text.trim()) throw new Error(t("Le récit ne contient pas de texte."));

      if (fullText) {
        const remplacer = await confirmer(t("Remplacer le fichier ?"),
          t("Votre récit actuel restera disponible dans Mes récits. Le nouveau texte sera ouvert dans un récit séparé."),
          { libelleConfirmer: t("Remplacer le fichier") });
        if (!remplacer || !await sauvegarderAvantDeQuitter()) return;
      }

      // Le nom du fichier sert de titre de départ, modifiable ensuite.
      const titreDeduit = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      flushSync(() => {
        if (fullText) nouveauProjet();
        setTitre(titreDeduit);
        setFullText(text);
        setPerimetrePdf(pdf);
        setSuiviInventaire(undefined);
        setNombreScenesDemande(undefined);
      });
      setLectureDocumentOuverte(true);
    } catch (err) {
      setError(messageDe(err));
      notifierErreur(t("Lecture du fichier impossible."), err);
    } finally {
      setLoading(false);
    }
  };

  const handleStartAnalysis = async (count: number | null, textOverride?: string) => {
    if (!suiviInventaire && (characters.length || environments.length || scenes.length)) {
      if (!await confirmer(t("Recommencer l’inventaire ?"),
        t("L’analyse remplacera les fiches et le style proposé. Une version locale sera créée avant l’envoi."),
        { libelleConfirmer: t("Lancer l’analyse") })) return;
      try {
        await archiverVersion(compteId, projetId, projetRef.current.donnees, t("Avant le nouvel inventaire"));
      } catch (e) {
        notifierErreur(t("Version impossible à créer. Le récit est conservé."), e);
        return;
      }
    }
    setError(null);
    await analyse.executer({
      tache: 'recit', text: textOverride || fullText,
      charCount: suiviInventaire?.nombreDemande ?? (count || undefined),
      repriseInventaire: suiviInventaire,
    });
  };

  // --- Personnages ------------------------------------------------------------

  /**
   * Supprime un personnage, après confirmation.
   *
   * Remplacer un projet, restaurer une sauvegarde et repartir de zéro demandaient
   * tous confirmation ; supprimer une fiche ne demandait rien, et emportait
   * pourtant l'image déjà générée avec elle. Le bouton est une petite croix qui
   * apparaît au survol, juste à côté du crayon.
   */
  const handleRemoveCharacter = async (id: string) => {
      const perso = characters.find(c => c.id === id);
      if (!perso) return;

      const avecImage = Boolean(perso.imageUrl);
      const confirme = await confirmer(
          t("Supprimer « {0} » ?", perso.name),
          avecImage
              ? t("Sa fiche et l'illustration déjà générée seront effacées. Cette action ne peut pas être annulée.")
              : t("Sa fiche sera effacée. Cette action ne peut pas être annulée."),
          { libelleConfirmer: t("Supprimer"), dangereux: true }
      );
      if (!confirme) return;

      setCharacters(prev => prev.filter(c => c.id !== id));
      setScenes(prev => prev.map(s => s.charactersPresent?.some(nom => personnageDuCasting(nom, characters)?.id === id) ? imageARevoir(s) : s));
      notifier(t("Personnage « {0} » supprimé.", perso.name), 'info');
  };
  const handleUpdateCharacter = (id: string, data: Partial<Character>) => {
      const ancienCasting = projetRef.current.donnees.characters;
      const ancienNom = ancienCasting.find(c => c.id === id)?.name;
      const nouveauNom = data.name?.trim();
      setCharacters(prev => prev.map(c => {
        if (c.id !== id) return c;
        const name = nouveauNom || c.name;
        const anciensNoms = name !== c.name
          ? [...new Set([c.name, ...(Array.isArray(c.anciensNoms) ? c.anciensNoms : [])])].filter(nom => nom !== name).slice(0, 12)
          : c.anciensNoms;
        return { ...c, ...data, name, anciensNoms };
      }));
      setRelecturePersonnage(prev => prev?.id === id ? undefined : prev);
      if (['name', 'physicalDescription', 'promptImage', 'customVisualPrompt'].some(cle => cle in data)) {
        const concerne = (nom: string) => personnageDuCasting(nom, ancienCasting)?.id === id;
        const mettreAJour = (liste: Scene[]) => liste.map(scene => {
          if (!scene.charactersPresent?.some(concerne)) return scene;
          const charactersPresent = nouveauNom && nouveauNom !== ancienNom
            ? [...new Set(scene.charactersPresent.map(nom => concerne(nom) ? nouveauNom : nom))]
            : scene.charactersPresent;
          return imageARevoir({ ...scene, charactersPresent });
        });
        setScenes(mettreAJour);
        setDecoupagePrecedent(prev => prev && mettreAJour(prev));
        setPropositionDecoupage(prev => prev && { ...prev, scenes: mettreAJour(prev.scenes) });
        setPropositionsScanner(mettreAJour);
      }
  };

  const handleAddCharacter = async (method: 'manual'|'ai', data: any) => {
      setLoading(true);
      try {
          const nouveau: Character = method === 'manual'
              ? { ...data, id: uuidv4(), status: 'pending' }
              : { ...(await createCharacterFromPrompt(data.prompt)), id: uuidv4(), status: 'pending' };
          setCharacters(prev => [...prev, nouveau]);
          notifier(t("Personnage « {0} » ajouté.", nouveau.name));
      } catch (e) {
          notifierErreur(t("Ajout du personnage impossible."), e);
          return false as const;
      } finally {
          setLoading(false);
      }
  };

  const handleRegenerateCharacterText = async (id: string, name: string) =>
    await analyse.executer({ tache: 'relecturePersonnage', text: fullText, characterName: name },
      { cible: { id, empreinte: '' } }) || {};

  const handleFindMoreCharacters = async (countHint?: number, hints?: string) => {
    await analyse.executer({ tache: 'personnagesManquants', text: fullText, existingNames: characters.map(c => c.name), countHint, hints });
  };

  // --- Décors -----------------------------------------------------------------

  /**
   * Supprime un décor, après confirmation.
   *
   * Un décor n'est pas isolé : les scènes le désignent par son identifiant pour
   * s'en servir d'image de référence. Le message dit donc combien de scènes
   * perdent leur décor, information que l'écran ne donnait nulle part.
   */
  const handleRemoveEnvironment = async (id: string) => {
      const decor = environments.find(e => e.id === id);
      if (!decor) return;

      const scenesLiees = scenes.filter(s => s.environmentId === id).length;
      const detail = [
          decor.imageUrl ? t("L'illustration déjà générée sera effacée.") : null,
          scenesLiees > 0
              ? t("{0} scène{1} qui s'y déroule{2} perdra{3} son décor de référence.", scenesLiees, scenesLiees > 1 ? 's' : '', scenesLiees > 1 ? 'nt' : '', scenesLiees > 1 ? 'ont' : '')
              : null,
          t("Cette action ne peut pas être annulée."),
      ].filter(Boolean).join(' ');

      const confirme = await confirmer(
          t("Supprimer le décor « {0} » ?", decor.name),
          detail,
          { libelleConfirmer: t("Supprimer"), dangereux: true }
      );
      if (!confirme) return;

      setEnvironments(prev => prev.filter(e => e.id !== id));
      // Les scènes gardent leur description écrite du lieu, elles perdent seulement
      // le renvoi vers une fiche qui n'existe plus.
       setScenes(prev => prev.map(s => s.environmentId === id ? imageARevoir({ ...s, environmentId: undefined }) : s));
      notifier(t("Décor « {0} » supprimé.", decor.name), 'info');
  };
  const handleUpdateEnvironment = (id: string, data: Partial<Environment>) => {
    setEnvironments(prev => prev.map(e => e.id === id ? { ...e, ...data } : e));
    if (['name', 'description', 'mood', 'promptImage', 'customVisualPrompt'].some(cle => cle in data)) {
      setScenes(prev => prev.map(s => s.environmentId === id ? imageARevoir(s) : s));
    }
  };

  const handleAddEnvironment = async (method: 'manual'|'ai', data: any): Promise<string | false> => {
      setLoading(true);
      try {
          const nouveau: Environment = method === 'manual'
              ? { ...data, id: uuidv4(), status: 'pending' }
              : { ...(await createEnvironmentFromPrompt(data.prompt)), id: uuidv4(), status: 'pending' };
          setEnvironments(prev => [...prev, nouveau]);
          notifier(t("Décor « {0} » ajouté.", nouveau.name));
          return nouveau.id;
      } catch(e) {
          notifierErreur(t("Ajout du décor impossible."), e);
          return false as const;
      } finally {
          setLoading(false);
      }
  };

  const handleFindMoreEnvironments = async (countHint?: number, hints?: string) => {
    await analyse.executer({ tache: 'decorsManquants', text: fullText, existingNames: environments.map(e => e.name), countHint, hints });
  };

  // --- Génération des images --------------------------------------------------

  /** Interrompt la file d'attente en cours, en gardant ce qui est déjà produit. */
  const arreterGeneration = useCallback(() => {
      controleurRef.current?.abort();
      controleurRef.current = null;
      setGenerationEnCours(false);
      setCharacters(p => p.map(c => c.status === 'generating' ? { ...c, status: 'pending' } : c));
      setEnvironments(p => p.map(e => e.status === 'generating' ? { ...e, status: 'pending' } : e));
      setScenes(p => p.map(s => s.status === 'generating' ? { ...s, status: 'pending' } : s));
  }, []);

  const handleArretDemande = () => {
      arreterGeneration();
      notifier(t("File de génération arrêtée. Un appel déjà envoyé peut encore se terminer côté serveur."), 'info');
  };

  type CibleIllustration = { type: 'char' | 'env' | 'scene'; id: string };
  const genererIllustration = async (cible: CibleIllustration, signal: AbortSignal, reprise = false) => {
    const instantane = projetRef.current;
    const cle = cleSuiviImage(compteId, instantane.id, cible.type, cible.id);
    if (travauxImageActifs.current.has(cle)) return;
    travauxImageActifs.current.add(cle);
    const decrire = (projet: ProjetASauvegarder) => {
      const element = cible.type === 'char' ? projet.characters.find(c => c.id === cible.id)
        : cible.type === 'env' ? projet.environments.find(e => e.id === cible.id) : projet.scenes.find(s => s.id === cible.id);
      if (!element || ('inclureIllustration' in element && element.inclureIllustration === false)) return;
      const entree = cible.type === 'scene' ? champsVisuelsScene.map(champ => (element as Scene)[champ])
        : Object.entries(element).filter(([champ]) => !['status', 'imageUrl', 'errorMessage'].includes(champ));
      return { element, empreinte: JSON.stringify([projet.stylePrompt, projet.styleVisuel, projet.resolution, entree]) };
    };
    const attendu = decrire(instantane.donnees);
    const maj = (status: Scene['status'], imageUrl?: string, erreur?: string) => {
      if (projetRef.current.id !== instantane.id) return;
      const actualiser = <T extends Character | Environment | Scene>(elements: T[]): T[] => elements.map(element => {
        if (element.id !== cible.id) return element;
        const image = imageUrl ? { imageUrl, ...(cible.type === 'scene'
          ? { imagePrecedente: element.imageUrl === imageUrl ? (element as Scene).imagePrecedente : element.imageUrl,
              validationImage: 'generee' as const } : {}) } : {};
        return { ...element, ...image, status, errorMessage: erreur };
      });
      if (cible.type === 'char') setCharacters(actualiser);
      else if (cible.type === 'env') setEnvironments(actualiser);
      else setScenes(actualiser);
    };
    try {
      if (!attendu || (reprise && !await lireSuiviImage(cle))) return;
      if (!reprise && cible.type === 'scene' && planAConfirmer(attendu.element as Scene)) return;
      signal.throwIfAborted();
      if (!reprise && !await enregistrerLocalement()) throw new Error(t("Enregistrez le récit avant de lancer une illustration."));
      signal.throwIfAborted();
      const suivi: SuiviImageOptions = {
        cle, reprise,
        sauvegarder: async url => {
          signal.throwIfAborted();
          if (projetRef.current.id !== instantane.id || decrire(projetRef.current.donnees)?.empreinte !== attendu.empreinte) {
            throw new ErreurGenerationImage(t("La fiche a changé pendant la génération. Relancez l’illustration avec les réglages actuels."));
          }
          flushSync(() => maj('completed', url));
          if (!await enregistrerLocalement()) throw new Error(t("Le résultat reste disponible. Rouvrez ce récit pour terminer sa sauvegarde."));
        },
      };
      maj('generating');
      const { stylePrompt, styleVisuel, characters, environments } = instantane.donnees;
      const styleImage = styleVisuel?.imageUrl;
      if (cible.type === 'char') await generateCharacterImage(attendu.element as Character, stylePrompt, { ...genConfig, aspectRatio: RATIO_PLANCHE }, signal, suivi, styleImage);
      else if (cible.type === 'env') await generateEnvironmentImage(attendu.element as Environment, stylePrompt, genConfig, signal, suivi, styleImage);
      else await generateSceneImage(attendu.element as Scene, stylePrompt,
        characters.filter(c => c.inclureIllustration !== false), environments.filter(e => e.inclureIllustration !== false),
        genConfig, signal, suivi, styleImage);
      if (reprise && decrire(projetRef.current.donnees)?.element.status === 'generating') maj('pending');
    } catch (e) {
      if (signal.aborted || (e as Error)?.name === 'AbortError') return;
      maj('error', undefined, messageDe(e));
      throw e;
    } finally {
      travauxImageActifs.current.delete(cle);
    }
  };

  useEffect(() => {
    if (ecran !== 'travail') return;
    const controleur = new AbortController();
    const { characters, environments, scenes } = projetRef.current.donnees;
    const cibles: CibleIllustration[] = [
      ...characters.map(({ id }) => ({ id, type: 'char' as const })),
      ...environments.map(({ id }) => ({ id, type: 'env' as const })),
      ...scenes.map(({ id }) => ({ id, type: 'scene' as const })),
    ];
    void traiterEnParallele(cibles, GENERATIONS_SIMULTANEES, async cible => {
      await genererIllustration(cible, controleur.signal, true).catch(() => {});
    }, () => controleur.signal.aborted);
    return () => controleur.abort();
  }, [compteId, projetId, ecran]);

  const lancerLotImages = async (cibles: CibleIllustration[], etape: AppStep) => {
    if (controleurRef.current) return;
    if (compteId && cibles.length >= 5) {
      const poids = estimerPoidsProjet(characters, environments, [...scenes, ...(decoupagePrecedent ?? [])], fullText);
      const plafond = MAX_PARTIES * OCTETS_PAR_PARTIE;
      if (poids >= plafond * 0.75) {
        const id = projetRef.current.id;
        const continuer = await confirmer(t("Espace du récit à vérifier"),
          t("Poids estimé · {0}. Limite de synchronisation · {1}. Le lot contient {2} illustrations supplémentaires.",
            formaterOctets(poids), formaterOctets(plafond), cibles.length),
          { libelleConfirmer: t("Lancer le lot") });
        if (!continuer || projetRef.current.id !== id || controleurRef.current) return;
      }
    }
    const controleur = new AbortController();
    controleurRef.current = controleur;
    setStep(etape);
    setGenerationEnCours(true);
    let echecs = 0;
    let facturation = false;
    try {
      await traiterEnParallele(cibles, GENERATIONS_SIMULTANEES, async cible => {
        try {
          await genererIllustration(cible, controleur.signal);
        } catch (e) {
          echecs++;
          if (erreurFacturationImage(e)) facturation = true;
        }
      }, () => controleur.signal.aborted || facturation);
      if (facturation) notifier(t("Lot suspendu à cause de la facturation. Les images déjà reçues sont conservées."), 'info');
      else if (!controleur.signal.aborted) {
        notifier(echecs ? t("Génération terminée · {0} illustration(s) en échec.", echecs) : t("Génération terminée."), echecs ? 'info' : 'succes');
      }
    } finally {
      if (controleurRef.current === controleur) setGenerationEnCours(false);
      relacherControleur(controleur);
    }
  };

  const handleGenerateAssets = () => lancerLotImages([
    ...characters.filter(c => c.inclureIllustration !== false && c.status !== 'completed').map(({ id }) => ({ id, type: 'char' as const })),
    ...environments.filter(e => e.inclureIllustration !== false && e.status !== 'completed').map(({ id }) => ({ id, type: 'env' as const })),
  ], AppStep.GENERATION_HUB);

  const handleRetryAsset = async (id: string, type: CibleIllustration['type']) => {
    if (controleurRef.current) return;
    const controleur = new AbortController();
    controleurRef.current = controleur;
    try {
      await genererIllustration({ type, id }, controleur.signal);
    } catch (e) {
      notifierErreur(t("Génération impossible."), e);
    } finally {
      relacherControleur(controleur);
    }
  };

  // --- Scènes -----------------------------------------------------------------

  const handleStartSceneExtraction = async (count: number | null, debutSuite?: number, nomVersion?: string) => {
    if (loading || generationEnCours || !fullText.trim()) return;
    setShowSceneAnalysisConfig(false);
    if (scenes.length && debutSuite === undefined) {
      try {
        setLoading(true);
        await archiverVersion(compteId, projetId, projetRef.current.donnees, nomVersion?.trim() || t("Avant le nouveau découpage"));
      } catch (e) {
        notifierErreur(t("Version impossible à créer. Le découpage est conservé."), e);
        return;
      } finally { setLoading(false); }
    }
    setError(null);
    await analyse.executer({
      tache: 'scenes', text: fullText.slice(debutSuite ?? 0), sceneCount: count || undefined,
      contexteReprise: debutSuite === undefined ? undefined : fullText.slice(Math.max(0, debutSuite - TAILLE_CONTEXTE_REPERAGE), debutSuite),
      knownCharacters: characters.map(({ name, anciensNoms, role, shortDescription }) => ({ name, anciensNoms, role, shortDescription })),
      knownEnvironments: environments.map(({ id, name }) => ({ id, name })),
    }, { remplacement: scenes.length > 0 && debutSuite === undefined, debutSuite });
  };
  const debutSuiteDecoupage = useMemo(() => premierDecoupageIncomplet ? finDuPrefixeDecoupe(fullText, scenes) : undefined,
    [premierDecoupageIncomplet, fullText, scenes]);

  const appliquerProposition = async () => {
    if (propositionDecoupage?.etat !== 'prete' || loading || generationEnCours || editingImage || sceneEnRelecture) return;
    const id = projetId;
    const valide = await confirmer(
      t("Appliquer le nouveau découpage ?"),
      t("Les scènes portant le même extrait gardent leurs corrections et illustrations. Le découpage actuel reste restaurable."),
      { libelleConfirmer: t("Remplacer les scènes"), dangereux: true },
    );
    if (!valide || projetRef.current.id !== id ||
        projetRef.current.donnees.propositionDecoupage !== propositionDecoupage) return;
    setDecoupagePrecedent(projetRef.current.donnees.scenes);
    setScenes(appliquerDecoupage(projetRef.current.donnees.scenes, propositionDecoupage.scenes));
    setNombreScenesDemande(propositionDecoupage.nombreDemande);
    setPropositionDecoupage(undefined);
    setPremierDecoupageIncomplet(false);
    setStep(AppStep.SCENE_REVIEW);
    notifier(t("Nouveau découpage appliqué."));
  };

  const restaurerDecoupage = async () => {
    if (!decoupagePrecedent || loading || generationEnCours) return;
    const id = projetRef.current.id;
    if (!await confirmer(t("Restaurer le découpage précédent ?"), t("Le découpage actuel restera disponible pour restauration."),
      { libelleConfirmer: t("Restaurer") }) || projetRef.current.id !== id) return;
    setDecoupagePrecedent(projetRef.current.donnees.scenes);
    setScenes(decoupagePrecedent);
    setNombreScenesDemande(undefined);
  };

  const ouvrirReglagesDecoupage = () => {
    if (propositionDecoupage) {
      document.getElementById('proposition-decoupage')?.scrollIntoView({ block: 'center' });
    } else if (!loading && !generationEnCours && !extractionEnCours) {
      setShowSceneAnalysisConfig(true);
    }
  };

  const handleAddScene = async (method: 'manual'|'ai', data: any, insertIndex?: number) => {
      setLoading(true);
      try {
          const scene = method === 'manual' ? data : await createSceneFromPrompt(data.prompt, characters.map(c => c.name));
          const nouvelle: Scene = {
              ...completerDescriptionScene(scene, method === 'ai' ? data.prompt : ''),
              id: uuidv4(),
              status: 'pending',
          };
          if (descriptionDejaUtilisee(projetRef.current.donnees.scenes, nouvelle.description)) {
              notifier(t("Cette description existe déjà. Vérifiez le découpage de la scène."), 'info');
              return false;
          }

          setScenes(prev => {
              const liste = [...prev];
              if (insertIndex !== undefined && insertIndex >= 0) liste.splice(insertIndex, 0, nouvelle);
              else liste.push(nouvelle);
              return liste;
          });
          notifier(t("Scène « {0} » ajoutée.", nouvelle.title));
          return true;
      } catch(e) {
          notifierErreur(t("Ajout de la scène impossible."), e);
          return false;
      } finally {
          setLoading(false);
      }
  };

  const handleFindMoreScenes = async (countHint?: number, hints?: string) => {
    await analyse.executer({
      tache: 'scenesManquantes', text: fullText, existingTitles: scenes.map(s => s.title), countHint, hints,
      couvertureConnue: couvertureDuScript(fullText, scenes),
      knownCharacters: characters.map(({ name, anciensNoms, role, shortDescription }) => ({ name, anciensNoms, role, shortDescription })),
      knownEnvironments: environments.map(({ id, name }) => ({ id, name })),
    });
  };

  const examinerSuggestionScanner = (proposee: Scene) => {
    if (loading || generationEnCours || sceneEnRelecture) return;
    const projet = projetRef.current.donnees;
    const recouvertes = scenesRecouvertes(projet.fullText, proposee, projet.scenes);
    if (!recouvertes.length) {
      const { scenes: ordre, ajoutees } = integrerResultatsScanner(projet.fullText, projet.scenes, [proposee]);
      if (ajoutees) setScenes(ordre);
      else { notifier(t("La proposition doit être vérifiée dans le manuscrit."), 'info'); return; }
    } else {
      const actuelle = recouvertes.length === 1 ? recouvertes[0] : undefined;
      if (actuelle && descriptionDejaUtilisee(projet.scenes, proposee.description, actuelle.id)) {
        notifier(t("Cette description existe déjà. Vérifiez le découpage de la scène."), 'info');
        return;
      }
      const remplacement = actuelle && appliquerSuggestionScanner(projet.fullText, actuelle, proposee);
      if (!remplacement || !actuelle) {
        notifier(t("Comparez les extraits indiqués et ajustez leurs limites dans le découpage."), 'info');
        return;
      }
      setDecoupagePrecedent(projet.scenes);
      setScenes(prev => prev.flatMap(scene => scene.id === actuelle.id ? remplacement : [scene]));
    }
    setPropositionsScanner(prev => prev.filter(scene => scene.id !== proposee.id));
  };

  const handleUpdateScene = (id: string, corrections: Partial<Scene>) => {
    const actuelles = projetRef.current.donnees.scenes;
    const actuelle = actuelles.find(scene => scene.id === id);
    if ('description' in corrections && corrections.description !== actuelle?.description &&
        descriptionDejaUtilisee(actuelles, corrections.description, id)) {
      notifier(t("Cette description existe déjà. Vérifiez les extraits des deux scènes."), 'info');
      return false;
    }
    setScenes(prev => prev.map(scene => scene.id === id ? appliquerCorrectionsScene(scene, corrections) : scene));
    return true;
  };

  const handleRelireDescription = async (id: string) => {
    if (loading || generationEnCours || sceneEnRelecture) return;
    const idProjet = projetRef.current.id;
    const scene = projetRef.current.donnees.scenes.find(s => s.id === id);
    if (!scene?.originalTextExcerpt?.trim() || !fullText.trim()) return;
    const { title, location, charactersPresent, originalTextExcerpt, plageRecit, momentIllustration } = scene;
    const position = localiserExtraitExact(fullText, originalTextExcerpt, plageRecit);
    if (position.etat !== 'trouve') {
      notifier(t(position.etat === 'ambigu' ? "Cet extrait figure plusieurs fois dans le manuscrit. Précisez le passage avant de reformuler la scène."
        : "L’extrait de la scène est introuvable dans le manuscrit. Corrigez-le avant de le reformuler."), 'info');
      return;
    }
    const empreinte = await empreinteSceneRelue(scene);
    if (projetRef.current.id !== idProjet) return;
    await analyse.executer({ tache: 'relectureScene', text: fullText, scene: {
      title, location, charactersPresent, originalTextExcerpt, plageRecit: [position.debut, position.fin], momentIllustration,
      knownCharacters: projetRef.current.donnees.characters.map(({ name, anciensNoms }) => ({ name, anciensNoms })),
    } },
      { cible: { id, empreinte } });
  };

  /**
   * Supprime une scène, après confirmation. Une scène porte le passage du récit
   * qui lui correspond, en plus de son illustration : les deux disparaissent.
   */
  const handleRemoveScene = async (id: string) => {
      const scene = scenes.find(s => s.id === id);
      if (!scene) return;

      const confirme = await confirmer(
          t("Supprimer la scène « {0} » ?", scene.title),
          scene.imageUrl
              ? t("Le passage du récit et l'illustration déjà générée seront effacés. Cette action ne peut pas être annulée.")
              : t("Le passage du récit qu'elle contient sera effacé. Cette action ne peut pas être annulée."),
          { libelleConfirmer: t("Supprimer"), dangereux: true }
      );
      if (!confirme) return;

      setScenes(prev => prev.filter(s => s.id !== id));
      notifier(t("Scène « {0} » supprimée.", scene.title), 'info');
  };

  const handleMoveScene = (id: string, direction: 'up' | 'down') => {
      setScenes(prev => {
          const index = prev.findIndex(s => s.id === id);
          if (index < 0) return prev;
          const newIndex = direction === 'up' ? index - 1 : index + 1;
          if (newIndex < 0 || newIndex >= prev.length) return prev;

          const liste = [...prev];
          const [deplacee] = liste.splice(index, 1);
          liste.splice(newIndex, 0, deplacee);
          return liste;
      });
  };

  const handleAutoSort = () => {
      if (!fullText) { notifier(t("Aucun texte de référence : importez d'abord un récit."), 'info'); return; }

      const { ordre, ambigues, introuvables } = reordonnerScenes(fullText, scenes);
      const change = ordre.some((scene, i) => scene !== scenes[i]);
      if (change) setScenes(ordre);
      if (ambigues || introuvables) {
        notifier(t("Vérifiez les scènes dont la position reste incertaine · {0} répétées ou ambiguës · {1} sans extrait retrouvé.", ambigues, introuvables), 'info');
      } else {
        notifier(change ? t("Scènes remises dans l'ordre du récit.") : t("Les scènes sont déjà dans l'ordre du texte."), change ? 'succes' : 'info');
      }
  };

  const handleGenerateScenes = async () => {
    if (premierDecoupageEnCours || sceneEnRelecture || controleurRef.current) return;
    if (indicesDescriptionsIdentiques(scenes).size) {
      notifier(t("Vérifiez le découpage des scènes aux descriptions identiques avant de les illustrer."), 'info');
      setStep(AppStep.SCENE_REVIEW);
      return;
    }
    if (scenes.length && !scenes.some(s => illustrationAAchever(s) && !planAConfirmer(s)) && scenes.some(s => s.imageUrl)) {
      changerEtapeDepuisNavigation(AppStep.SCENE_GALLERY);
      return;
    }
    const restants = scenes.filter(illustrationAAchever);
    const aFaire = restants.filter(scene => !planAConfirmer(scene));
    const aConfirmer = restants.length - aFaire.length;
    if (aConfirmer > 0) {
      notifier(t("Scènes à vérifier dans le découpage avant génération · {0}", aConfirmer), 'info');
      if (!aFaire.length && !scenes.some(scene => scene.imageUrl)) return;
    }
    const essais = scenes.filter(scene => scene.validationImage === 'generee').length;
    const grandeSerie = aFaire.length > 0 && aFaire.length + essais >= 8 && !scenes.some(scene => scene.validationImage === 'validee');
    if (grandeSerie && scenes.some(scene => scene.validationImage === 'generee')) {
      notifier(t("Validez une planche d’essai dans le storyboard pour continuer la série."), 'info');
      setStep(AppStep.SCENE_GALLERY);
      return;
    }
    const lot = grandeSerie ? aFaire.slice(0, 2) : aFaire;
    if (lot.length >= 8 || grandeSerie) {
      const projet = projetRef.current.id;
      const accord = await confirmer(t("Lancer {0} illustrations ?", lot.length),
        t("Prévision · {0} demandes en résolution {1}. Le coût dépend du fournisseur et de votre projet.", lot.length, genConfig.resolution),
        { libelleConfirmer: grandeSerie ? t("Générer les planches d’essai") : t("Lancer le lot") });
      if (!accord || projetRef.current.id !== projet) return;
    }
    await lancerLotImages(lot.map(({ id }) => ({ id, type: 'scene' })), AppStep.SCENE_GALLERY);
    if (grandeSerie) notifier(t("Validez une planche d’essai dans le storyboard pour continuer la série."), 'info');
  };

  const handleRetryScene = (id: string) => {
    const scene = scenes.find(s => s.id === id);
    if (!scene) return;
    if (descriptionDejaUtilisee(scenes, scene.description, id)) {
      notifier(t("Vérifiez la description de cette scène avant de l’illustrer."), 'info');
      setStep(AppStep.SCENE_REVIEW);
      return;
    }
    if (planAConfirmer(scene)) {
      notifier(t("Vérifiez l’extrait et la description dans le découpage avant de générer cette planche."), 'info');
      setStep(AppStep.SCENE_REVIEW);
      return;
    }
    return handleRetryAsset(id, 'scene');
  };

  // --- Retouche d'image -------------------------------------------------------

  const handleEditImageRequest = (url: string, type: 'char'|'scene'|'env', id: string) => {
      if (!url) { notifier(t("Cette image n'a pas encore été générée."), 'info'); return; }
      setEditingImage({ url, type, id });
  };

  const handleSaveEditedImage = async (newUrl: string): Promise<boolean> => {
      if (!editingImage) return false;
      if (editingImage.url !== newUrl) {
        flushSync(() => {
          if (editingImage.type === 'char') {
            setCharacters(p => p.map(c => c.id === editingImage.id ? { ...c, imageUrl: newUrl } : c));
            setScenes(p => p.map(s => s.charactersPresent?.some(nom => personnageDuCasting(nom, characters)?.id === editingImage.id) ? imageARevoir(s) : s));
          } else if (editingImage.type === 'env') {
            setEnvironments(p => p.map(e => e.id === editingImage.id ? { ...e, imageUrl: newUrl } : e));
            setScenes(p => p.map(s => s.environmentId === editingImage.id ? imageARevoir(s) : s));
          } else {
            setScenes(p => p.map(s => s.id === editingImage.id && s.imageUrl !== newUrl
              ? { ...s, imageUrl: newUrl, imagePrecedente: s.imageUrl, status: 'completed', validationImage: 'generee' } : s));
          }
        });
        if (!await enregistrerLocalement()) return false;
      }
      setEditingImage(null);
      notifier(t("Image mise à jour."));
      return true;
  };

  // --- Navigation -------------------------------------------------------------

  const livreDisponible = scenes.length > 0;
  const inventaireDisponible = characters.length > 0 || environments.length > 0 || livreDisponible ||
    Boolean(fullText.trim() && (stylePrompt.trim() || step >= AppStep.REVIEW_CHARS));

  const isStepAccessible = (targetStep: AppStep) => {
      if (chargementInterface || (analyse.occupe && !analyse.travail?.remplacement)) return false;
      if (targetStep === AppStep.UPLOAD) return true;
      if (targetStep === AppStep.REVIEW_CHARS || targetStep === AppStep.REVIEW_ENVIRONMENTS ||
          targetStep === AppStep.GENERATION_HUB) return inventaireDisponible;
      if (targetStep === AppStep.SCENE_REVIEW) return scenes.length > 0;
      if (targetStep === AppStep.SCENE_GALLERY) return scenes.length > 0;
      if (targetStep === AppStep.FINAL_BOOK) return livreDisponible;
      return false;
  };

  const trajet = parcours();
  const navItems = trajet.map((p,i)=>({label:p.nom,value:p.id,icon:['fa-file-lines','fa-users','fa-tree','fa-images','fa-list-ol','fa-film','fa-book-open'][i]}));
  const etapeRailCourante = step === AppStep.ANALYZING ? AppStep.UPLOAD
    : step === AppStep.EXTRACTING_SCENES ? AppStep.SCENE_REVIEW
    : step === AppStep.GENERATING_SCENES ? AppStep.SCENE_GALLERY : step;
  const indexEtape = navItems.findIndex(item => item.value === etapeRailCourante);
  const etapeCourante = navItems[indexEtape]?.label ?? '';
  const actionMobile = ecran === 'travail' && livreDisponible && (
    step === AppStep.FINAL_BOOK || (step === AppStep.SCENE_GALLERY && !generationEnCours)
  );
  const changerEtapeDepuisNavigation = (suivante: AppStep, cible?: string) => {
    const depuisScene = step === AppStep.SCENE_REVIEW && suivante === AppStep.SCENE_GALLERY
      ? sceneActive('sequencier', projetId) : step === AppStep.SCENE_GALLERY && suivante === AppStep.SCENE_REVIEW
      ? sceneActive('storyboard', projetId) : undefined;
    setSceneCible(cible ?? (scenes.some(s => s.id === depuisScene) ? depuisScene : undefined));
    if (suivante !== AppStep.SCENE_REVIEW && suivante !== AppStep.SCENE_GALLERY) setRetourExport(false);
    if (step === suivante) return;
    setStep(suivante);
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  /*
    Ce que le rail affiche en plus d'un simple libelle : ce qui est fait, et
    combien il y a dedans.

    Une étape de préparation reste accessible après l’inventaire, même lorsque
    le récit emploie peu de personnages ou de décors. Le compteur indique la
    quantité de fiches disponibles.
  */
  const references = [...characters, ...environments].filter(f => f.inclureIllustration !== false);
  const imagesTotal = references.length;
  const imagesFaites = references.filter(f => f.status === 'completed').length;
  const scenesFaites = scenes.filter(s => s.status === 'completed' && s.imageUrl).length;
  const reserves = scenes.filter(sceneARevoirPourLivre);
  const corrections = reserves.filter(s => s.validationImage === 'a-corriger').length;

  const etapeFaite = (valeur: AppStep): boolean => {
    switch (valeur) {
      case AppStep.UPLOAD: return fullText.length > 0;
      case AppStep.REVIEW_CHARS: return characters.length > 0;
      case AppStep.REVIEW_ENVIRONMENTS: return environments.length > 0;
      case AppStep.GENERATION_HUB: return imagesTotal > 0 && imagesFaites === imagesTotal;
      case AppStep.SCENE_REVIEW: return scenes.length > 0;
      case AppStep.SCENE_GALLERY: return scenes.length > 0 && scenesFaites === scenes.length && !reserves.length;
      // Le livre n'est jamais « fait » : on y revient autant qu'on veut, et
      // lui coller une coche laisserait croire que le travail est termine.
      default: return false;
    }
  };

  const compteEtape = (valeur: AppStep): string | undefined => {
    switch (valeur) {
      case AppStep.REVIEW_CHARS: return characters.length ? String(characters.length) : undefined;
      case AppStep.REVIEW_ENVIRONMENTS: return environments.length ? String(environments.length) : undefined;
      case AppStep.GENERATION_HUB: return imagesTotal ? `${imagesFaites}/${imagesTotal}` : undefined;
      case AppStep.SCENE_REVIEW: return scenes.length ? String(scenes.length) : undefined;
      case AppStep.SCENE_GALLERY: return corrections ? t("{0} à corriger", corrections)
        : reserves.length ? t("{0} à vérifier", reserves.length)
        : scenes.length ? `${scenesFaites}/${scenes.length}` : undefined;
      case AppStep.FINAL_BOOK: return scenesFaites ? String(scenesFaites) : undefined;
      default: return undefined;
    }
  };

  const etapesRail = navItems.map(item => ({
    value: item.value,
    label: item.label,
    icon: item.icon,
    accessible: isStepAccessible(item.value),
    faite: etapeFaite(item.value),
    compte: compteEtape(item.value),
  }));

  /** Contexte transmis à l'assistant pour qu'il connaisse le projet en cours. */
  const contexteAssistant = {
      etape: etapeCourante,
      style: stylePrompt,
      personnages: characters.map(c => ({ name: c.name, role: c.role, physicalDescription: c.physicalDescription })),
      decors: environments.map(e => ({ name: e.name, type: e.type, description: e.description })),
      scenes: scenes.map(s => ({ title: s.title, description: s.description })),
      extraitTexte: fullText.slice(0, 4000),
  };

  const fermerCompte = () => {
    setCompteOuvert(false);
    onConsommerLien();
  };
  const copierProjets = async () => {
    if (!espaceCompte) return "";
    let copies = 0;
    let echecs = 0;
    for (const { id } of await projetsLocaux.listerProjets()) {
      try {
        const projet = await projetsLocaux.chargerProjet(id);
        if (projet && await espaceCompte.copierProjetLocal(id, projet)) copies++;
      } catch (e) {
        if (e instanceof ErreurServiceCompte && e.status === 401) throw e;
        echecs++;
      }
    }
    rafraichirFiches();
    return echecs ? t("{0} récit(s) copié(s), {1} transfert(s) en échec. Les originaux sont sur cet appareil.", copies, echecs)
      : copies ? t("{0} récit(s) copié(s) dans votre compte.", copies) : t("Aucun nouveau récit local à copier.");
  };

  const ouvrirSeeds = () => setSeedsOuvertes(true);
  const appliquerSeed = async (seed: SeedVisuelle, cible?: string) => {
    const projet = projetRef.current.donnees;
    const id = cible ?? `seed-${uuidv4()}`;
    let concerne: (scene: Scene) => boolean;
    let appliquer: () => void;
    if (seed.type === 'personnage') {
      const fiche = seed.fiche;
      const destination = cible && projet.characters.find(item => item.id === cible);
      if (!destination && personnageDuCasting(fiche.name, projet.characters)) throw new Error(t('Choisis la fiche existante pour cette référence.'));
      appliquer = () => setCharacters(liste => destination
        ? liste.map(item => item.id === id ? { ...item, imageUrl: fiche.imageUrl, status: 'completed', errorMessage: undefined } : item)
        : [...liste, { ...fiche, id, status: 'completed' }]);
      const casting = destination ? projet.characters : [...projet.characters, { ...fiche, id, status: 'completed' as const }];
      concerne = scene => scene.charactersPresent?.some(nom => personnageDuCasting(nom, casting)?.id === id);
    } else if (seed.type === 'decor') {
      const fiche = seed.fiche;
      const destination = cible && projet.environments.find(item => item.id === cible);
      if (!destination && projet.environments.some(item => memeLieu(item.name, fiche.name))) throw new Error(t('Choisis la fiche existante pour cette référence.'));
      appliquer = () => setEnvironments(liste => destination
        ? liste.map(item => item.id === id ? { ...item, imageUrl: fiche.imageUrl, status: 'completed', errorMessage: undefined } : item)
        : [...liste, { ...fiche, id, status: 'completed' }]);
      concerne = scene => scene.environmentId === id;
    } else {
      appliquer = () => {
        setStylePrompt(seed.prompt);
        setStyleVisuel({ nom: seed.nom, imageUrl: seed.imageUrl });
      };
      concerne = () => true;
    }
    const actualiser = (scenes: Scene[]) => scenes.map(scene => concerne(scene) ? imageARevoir(scene) : scene);
    flushSync(() => {
      appliquer();
      setScenes(actualiser);
      setDecoupagePrecedent(precedent => precedent && actualiser(precedent));
      setPropositionDecoupage(precedent => precedent && { ...precedent, scenes: actualiser(precedent.scenes) });
    });
    if (!await enregistrerProjet()) throw new Error(t('Le projet attend sa sauvegarde. Réessaie depuis le menu Sauvegarder.'));
  };

  const accesVersions = <button type="button" className="min-h-11 px-3 text-left hover:bg-white/10"
    disabled={loading || generationEnCours || Boolean(analyse.travail)}
    onClick={event => {
      event.currentTarget.closest('details')?.removeAttribute('open');
      setShowSaveMenu(false);
      setHistorique(true);
    }}>{t("Versions du récit")}</button>;
  const cleExemple = compteId ? 'parcours-exemple-id:' + compteId : 'parcours-exemple-id';
  const exempleId = lireChoix(cleExemple);
  const demonstration = projetId === exempleId;
  const lancerExemple = async (rang = 0) => {
    setLoading(true);
    try {
      const sauvegarde = lireChoix(cleExemple);
      // Vérifier le projet lui-même, même si les fiches sont encore en cours de chargement.
      const existant = sauvegarde ? await chargerProjet(sauvegarde) : null;
      const data = existant ?? await exemple();
      const id = existant && sauvegarde ? sauvegarde : creerIdProjet();
      const destination = rang >= 4 && !data.scenes.length ? 0 : rang;
      arreterGeneration();
      brancheBrouillon.current = null;
      choixLocal(cleExemple, id);
      setProjetId(id);
      appliquerProjet({ ...data, currentStep: trajet[destination].id });
      if (destination === 5 && data.scenes[3]) setSceneCible(data.scenes[3].id);
      setEcran('travail');
    } catch (error) {
      notifierErreur(t("Import impossible."), error);
    } finally {
      setLoading(false);
    }
  };
  const [barreExport, setBarreExport] = useState<HTMLDivElement | null>(null);
  const suivante = etapesRail[indexEtape + 1];
  const precedente = etapesRail[indexEtape - 1];
  // Quand une génération ou une validation est nécessaire, conserver la commande
  // de l’étape avec ses contrôles et ses confirmations.
  const voirSuite = suivante?.accessible && !generationEnCours &&
    (demonstration || ![1, 2, 3, 4].includes(indexEtape));
  const guidance = indexEtape !== 0 ? trajet[indexEtape]?.action
    : !fullText ? mots('Choisissez un fichier ou collez votre texte.','Choose a file or paste your text.')
    : demonstration ? mots('Le texte est déjà analysé. Relisez-le ou passez aux personnages.','The sample is already analysed. Read it or move on to the characters.')
    : mots('Relisez le texte avant de préparer les personnages.','Review the manuscript before preparing the characters.');
  React.useLayoutEffect(()=>{
    document.title=(ecran==='travail' ? etapeCourante+' · '+(titre||mots('Nouveau récit','New story'))+' — ' : '')+'CharacGen Studio';
  },[ecran,etapeCourante,titre]);
  React.useLayoutEffect(()=>{
    window.scrollTo({top:0,behavior:'instant'});
    if(ecran==='travail')document.getElementById('intitule-etape')?.focus({preventScroll:true});
  },[ecran,step]);
  const assistant = <ChatAssistant contexte={contexteAssistant} />;
  const reglerStyle = (style: string) => {
    if (style !== stylePrompt) setScenes(prev => prev.map(imageARevoir));
    setStylePrompt(style);
  };
  return (
    <div data-suite={voirSuite?"oui":"non"} data-page={ecran==="travail"?indexEtape+1:0} className={`coquille bg-dark font-sans text-slate-200${ecran === 'accueil' ? ' coquille--accueil' : ''}${actionMobile ? ' coquille--action-mobile' : ''}`}>
      <BarreLecture id={ecran+step}/><a href="#contenu-principal" className="sr-only focus:not-sr-only focus:absolute focus:top-3 focus:left-3 focus:z-[200] focus:px-4 focus:py-2 focus:bg-primary focus:text-white focus:rounded-lg focus:font-bold">
        {t("Aller au contenu")}
      </a>

      {ecran === 'travail' && (
        <Rail
          etapes={etapesRail}
          courante={etapeRailCourante}
          onEtape={changerEtapeDepuisNavigation}
          titreProjet={titre}
          sousTitre={t("Étape {0} sur {1} · {2}", indexEtape + 1, navItems.length, etapeCourante)}
          onAccueil={() => { void revenirAccueil(); }}
          pied={
            <>
              {generationEnCours && (
                <button
                  onClick={handleArretDemande}
                  aria-label={t("Arrêter la génération en cours")}
                  className="w-full min-h-[38px] px-3 bg-red-500/15 hover:bg-red-500/25 text-red-300 hover:text-red-200 rounded-lg transition font-bold text-xs border border-red-500/30 flex items-center justify-center gap-2"
                >
                  <i className="fas fa-stop" aria-hidden="true"></i> <span className="rail-mot">{t("Arrêter")}</span>
                </button>
              )}

              <div className="relative sauvegarde-rail" ref={menuSauvegardeRef}>
                <button
                  onClick={() => setShowSaveMenu(!showSaveMenu)}
                  aria-expanded={showSaveMenu}
                  aria-haspopup="menu"
                  aria-label={t("Sauvegarder le projet")}
                  className="w-full min-h-[38px] px-3 flex items-center justify-center gap-2 bg-primary/20 hover:bg-primary/30 text-primary hover:text-white rounded-lg transition font-bold text-xs border border-primary/20"
                >
                  <i className="fas fa-save" aria-hidden="true"></i>
                  <span className="rail-mot">{t("Sauvegarder")}</span>
                  {sauvegardeAuto === 'faite' && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" title={t("Projet enregistré")} aria-hidden="true"></span>}
                </button>

                 {showSaveMenu && (
                     /* Le menu s'ouvrait vers le bas depuis un bandeau. Depuis le
                        pied du rail, il doit remonter, sans quoi il sortirait par
                        le bas de la fenetre. */
                     <div role="menu" className="absolute bottom-full left-0 mb-2 w-[min(17rem,calc(100vw-2rem))] bg-surface border border-white/10 rounded-xl shadow-2xl overflow-hidden z-[60] animate-fade-in">
                         <div className="p-3 border-b border-white/5 bg-white/5">
                             <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t("Projet")}</p>
                             {sauvegardeAuto === 'echec' ? (
                                <p className="text-xs text-red-300 mt-1" role="status">{erreurSauvegarde}</p>
                             ) : sauvegardeAuto !== 'inactive' && (
                                <p className="text-[11px] text-emerald-400 mt-1">
                                    <i className="fas fa-circle-check mr-1" aria-hidden="true"></i>
                                    {sauvegardeAuto === 'faite' ? (espaceCompte ? t("Enregistré dans votre compte") : t("Enregistré automatiquement")) : t("Enregistrement…")}
                                </p>
                             )}
                         </div>
                         <button role="menuitem" onClick={handleSaveLocal} className="w-full text-left px-4 py-3 min-h-[44px] hover:bg-white/10 flex items-center gap-3 text-sm text-slate-200 hover:text-white transition">
                             <i className="fas fa-hdd w-5" aria-hidden="true"></i>{" " + t("Enregistrer maintenant")}
                         </button>
                         <div className="grid text-sm">
                           {accesVersions}
                           <button type="button" className="min-h-11 px-3 text-left hover:bg-white/10" disabled={loading || generationEnCours}
                             onClick={() => { setShowSaveMenu(false); void handleRestart(); }}>{t("Nouveau récit")}</button>
                         </div>
                         {etatCompte.compte && (
                            <button role="menuitem" onClick={() => { setShowSaveMenu(false); setCompteOuvert(true); }} className="w-full text-left px-4 py-3 min-h-[44px] hover:bg-white/10 flex items-center gap-3 text-sm text-slate-200 hover:text-white">
                                <i className="fas fa-user w-5" aria-hidden="true"></i>{" " + t("Mon compte")}
                            </button>
                         )}
                         {/* « Restaurer la sauvegarde » a disparu d'ici : il n'y a plus
                             une sauvegarde unique a restaurer mais une liste de recits,
                             et elle s’ouvre sur l’accueil. */}
                         <button role="menuitem" onClick={() => { setShowSaveMenu(false); void revenirAccueil(undefined,true); }} className="w-full text-left px-4 py-3 min-h-[44px] hover:bg-white/10 flex items-center gap-3 text-sm text-slate-200 hover:text-white transition">
                             <i className="fas fa-layer-group w-5" aria-hidden="true"></i>{" " + t("Tous mes récits")}
                         </button>
                         <button role="menuitem" onClick={handleExportJSON} className="w-full text-left px-4 py-3 min-h-[44px] hover:bg-white/10 flex items-center gap-3 text-sm text-slate-200 hover:text-white transition">
                             <i className="fas fa-file-export w-5" aria-hidden="true"></i>{" " + t("Télécharger une sauvegarde JSON")}
                         </button>
                         <button role="menuitem" onClick={handleImportClick} className="w-full text-left px-4 py-3 min-h-[44px] hover:bg-white/10 flex items-center gap-3 text-sm text-slate-200 hover:text-white transition">
                             <i className="fas fa-file-import w-5" aria-hidden="true"></i>{" " + t("Importer un projet (.json)")}
                         </button>

                         <div className="p-3 border-t border-b border-white/5 bg-white/5 mt-1">
                             <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t("Téléchargement")}</p>
                         </div>
                         <button role="menuitem" onClick={handleExportZIP} className="w-full text-left px-4 py-3 min-h-[44px] hover:bg-white/10 flex items-center gap-3 text-sm text-emerald-400 hover:text-emerald-300 transition">
                             <i className="fas fa-file-zipper w-5" aria-hidden="true"></i>{" " + t("Toutes les images (.zip)")}
                         </button>

                         {espace && espace.disponibleOctets > 0 && (
                            <div className="px-4 py-3 border-t border-white/5">
                                <div className="flex justify-between text-[10px] text-slate-400 mb-1.5">
                                    <span>{t("Espace utilisé")}</span>
                                    <span className="tabular-nums">{formaterOctets(espace.utiliseOctets)}{" " + t("sur") + " "}{formaterOctets(espace.disponibleOctets)}</span>
                                </div>
                                <div className="h-1.5 bg-white/10 rounded-full overflow-hidden">
                                    <div
                                        className={`h-full rounded-full transition-all ${espace.pourcentage > 85 ? 'bg-red-500' : espace.pourcentage > 60 ? 'bg-amber-500' : 'bg-emerald-500'}`}
                                        style={{ width: `${Math.max(2, espace.pourcentage)}%` }}
                                    ></div>
                                </div>
                            </div>
                         )}
                     </div>
                 )}
              </div>

              <button
                type="button"
                onClick={() => ouvrirAccesGemini()}
                className="w-[38px] h-[38px] flex items-center justify-center shrink-0 text-slate-300 hover:text-white hover:bg-white/5 rounded-lg transition"
                aria-label={t("Configurer l’accès IA")}
                title={t("Accès IA")}
              >
                <i className="fas fa-key" aria-hidden="true"></i>
              </button>
              <button
                onClick={() => setShowHelpModal(true)}
                className="w-[38px] h-[38px] flex items-center justify-center shrink-0 text-slate-300 hover:text-white hover:bg-white/5 rounded-lg transition"
                aria-label={t("Ouvrir l'aide")}
              >
                <i className="fas fa-question" aria-hidden="true"></i>
              </button>
              <BoutonLangue className="bouton-langue-rail" />
            </>
          }
        />
      )}

      <input type="file" ref={fileInputRef} className="hidden" accept=".json" onChange={handleImportFile} aria-label={t("Choisir un fichier projet à importer")} />

      <Suspense fallback={<p role="status" className="p-6 text-slate-300">{t("Chargement de l’espace de travail…")}</p>}>
      <div className="coquille__contenu">
      <CentreNotifications />
      {ecran === 'accueil' ? (
        <Accueil dernierOuvert={dernierOuvert} retour={retourGuide} listeOuverte={ouvrirBibliotheque} exempleId={exempleId} onExemple={lancerExemple}
          fiches={fiches}
          brouillons={brouillons}
          onRecupererBrouillon={recupererBrouillon}
          onSupprimerBrouillon={supprimerBrouillon}
          onOuvrir={ouvrirProjet}
          onNouveau={() => {
            nouveauProjet();
          }}
          assistant={assistant}
          onCorbeille={() => setHistorique(true)}
          onImporter={handleImportClick}
          onTutoriel={() => setTutorielOuvert(true)}
          onAide={() => setShowHelpModal(true)}
          onAccesGemini={() => ouvrirAccesGemini()}
          enLigne={!!espaceCompte}
          changementCompteBloque={loading || generationEnCours}
          onCompte={() => setCompteOuvert(true)}
          erreurListe={erreurListe}
          onRecharger={() => { rafraichirFiches(); rafraichirBrouillons(); }}
          onSupprimer={effacerProjet}
          libelleEtape={(valeur) => navItems.find(item => item.value === valeur)?.label ?? t("Analyse")}
          rangEtape={(valeur) => { const i = navItems.findIndex(item => item.value === valeur); return i >= 0 ? i + 1 : 1; }}
          nbEtapes={navItems.length}
        />
      ) : (
      <main tabIndex={-1} key={projetId} id="contenu-principal" className="flex-1 flex flex-col relative z-10 w-full max-w-[1400px] mx-auto px-5 sm:px-8">
          <header className="entete-atelier">
            <div className="min-w-0">
              <button type="button" className="retour-recits" onClick={() => void revenirAccueil()}>← {mots("Accueil","Home")}</button>
              {step !== AppStep.FINAL_BOOK && <strong className="block truncate text-white" title={titre}>{demonstration&&<span className="exemple-indice">{mots("Exemple","Sample")} · </span>}{titre || t("Nouveau récit")}</strong>}
              {!projetVide && sauvegardeAuto !== 'echec' && <p className="text-sm text-slate-300">
                {sauvegardeAuto === 'faite' ? <>
                  {espaceCompte ? t("Enregistré dans votre compte") : t("Enregistré dans ce navigateur")}
                  {dateSauvegarde && ' · ' + new Date(dateSauvegarde).toLocaleTimeString(localeCourante(), { hour: '2-digit', minute: '2-digit' })}
                </> : t("Enregistrement…")}
              </p>}
            </div>
            <div className="flex flex-wrap items-center gap-x-4">
              {demonstration && <button className="retour-guide" onClick={()=>void revenirAccueil(indexEtape)}><i className="fas fa-book-open" aria-hidden="true"/> {mots("Guide","Guide")}</button>}
              {!demonstration && step !== AppStep.FINAL_BOOK && <OnboardingTour key={step} step={step} />}
              <div hidden={step === AppStep.FINAL_BOOK || demonstration}>{assistant}</div>
              <details className="outils-mobile" key={projetId}>
                <summary><i className="fas fa-ellipsis" aria-hidden="true"/> {mots("Options","Options")}</summary>
                <div>
                  {demonstration && <p className="px-3 py-2 text-sm text-indigo-200">{mots("Récit d’exemple","Sample story")} · {titre}</p>}
                  {accesVersions}
                  <button type="button" disabled={projetVide} onClick={() => void handleExportJSON()}>{t("Télécharger une sauvegarde JSON")}</button>
                  <button type="button" onClick={handleImportClick}>{t("Ouvrir une sauvegarde")}</button>
                  <button type="button" disabled={loading || generationEnCours} onClick={() => void handleRestart()}>{t("Nouveau récit")}</button>
                  <button type="button" onClick={() => ouvrirAccesGemini()}>{t("Accès IA")}</button>
                  {espaceCompte && <button type="button" onClick={() => setCompteOuvert(true)}>{t("Mon compte")}</button>}
                  <button type="button" onClick={() => setShowHelpModal(true)}>{t("Aide")}</button>
                  <BoutonLangue className="bouton-langue-mobile" />
                </div>
              </details>
            </div>
          </header>

          <section className="fil-etape" aria-labelledby="intitule-etape">
            <div className="situation">
              <h1 id="intitule-etape" tabIndex={-1}><span>{mots('Étape','Step')} {indexEtape+1} / 7</span>{etapeCourante}</h1>
              <p>{guidance}</p>
            </div>
            <div className="trajet">
            {precedente?.accessible && <button type="button" className="precedente" aria-label={mots('Revenir à ','Back to ')+precedente.label} title={precedente.label} onClick={()=>changerEtapeDepuisNavigation(precedente.value)}><i className="fas fa-arrow-left"/></button>}
            {voirSuite && <button type="button" className="action-principale prochaine" onClick={()=>changerEtapeDepuisNavigation(suivante.value)}>{suivante.label} <i className="fas fa-arrow-right"/></button>}
            {indexEtape === 6 && <div ref={setBarreExport} />}
            </div>
          </section>
          {retourExport && <button type="button" className="action-principale self-start my-2" onClick={() => {
            setOuvrirExport(true);
            changerEtapeDepuisNavigation(AppStep.FINAL_BOOK);
          }}>{t("Revenir à l’export")}</button>}
          {compteId && (
            <div className="mt-3 flex justify-end">
              <button type="button" className="min-h-11 rounded-lg border border-slate-600 px-3 text-sm hover:bg-white/10 disabled:opacity-50"
                aria-haspopup="dialog" disabled={loading || generationEnCours || Boolean(analyse.travail)} onClick={ouvrirSeeds}>
                <i className="fas fa-bookmark mr-2" aria-hidden="true"></i>{t('Seeds visuelles')}
              </button>
            </div>
          )}
          {sauvegardeAuto === 'echec' && (
            <div className="mb-3 rounded-xl border border-red-500/30 bg-red-500/15 p-3 text-sm text-red-200" role="status">
              <p>{erreurSauvegarde}</p>
              {!conflits.current.has(projetId) && <button type="button" className="mr-3 min-h-11 underline" onClick={() => { void enregistrerProjet(); }}>{t("Réessayer")}</button>}
              {espaceCompte && !conflits.current.has(projetId) && <button type="button" className="mr-3 min-h-11 underline" onClick={() => setCompteOuvert(true)}>{t("Renouveler la connexion")}</button>}
              <button type="button" className="mr-3 min-h-11 underline" onClick={() => { void handleExportJSON(); }}>{t("Télécharger une sauvegarde JSON")}</button>
              <button type="button" className="min-h-11 underline" onClick={() => {
                void (echecLocal ? quitterSansSauvegarder() : revenirAccueil());
              }}>{echecLocal ? t("Quitter le récit") : t("Retrouver les brouillons locaux")}</button>
            </div>
          )}
          {(analyse.travail || analyse.message || analyse.progression) && (
            <section className="mb-4 space-y-2 rounded-xl border border-sky-300/30 bg-sky-300/10 p-4 text-sm text-sky-100" aria-label={t("Suivi de l’analyse IA")}>
              <div role="status">
                {analyse.travail && <p className="font-semibold">{t(nomAnalyse[analyse.travail.tache])}</p>}
                {analyse.progression && <p>{analyse.progression}</p>}
                {analyse.message && <p>{analyse.message}</p>}
              </div>
              <div className="flex flex-wrap gap-3">
                {analyse.travail && !analyse.occupe && (
                  <button type="button" className="min-h-11 underline" onClick={() => { void analyse.executer(); }}>{t("Reprendre le suivi")}</button>
                )}
                {analyse.travail && !analyse.arretEnCours && (
                  <button type="button" className="min-h-11 underline" onClick={() => { void analyse.arreter(); }}>{t("Arrêter l’analyse")}</button>
                )}
                {analyse.sessionExpiree && (
                  <button type="button" className="min-h-11 underline" onClick={() => setCompteOuvert(true)}>{t("Renouveler la connexion")}</button>
                )}
              </div>
            </section>
          )}
          {error && (
            <div role="alert" className="bg-red-500/15 border border-red-500/30 text-red-200 p-4 rounded-xl mt-4 flex items-start gap-3">
                <i className="fas fa-circle-exclamation mt-0.5" aria-hidden="true"></i>
                <div className="flex-1">
                    {/* Un message d'erreur qui explique tient rarement sur une ligne.
                        Chaque retour a la ligne devient un paragraphe, sinon tout
                        arrive en un seul bloc que personne ne lit jusqu'au bout. */}
                    {error.split('\n').map((ligne, i) => (
                        <p key={i} className={`text-sm ${i > 0 ? 'mt-2' : ''}`}>{ligne}</p>
                    ))}
                </div>
                <button onClick={() => setError(null)} className="w-11 h-11 -m-2 flex items-center justify-center text-red-300 hover:text-white transition" aria-label={t("Masquer ce message")}>
                    <i className="fas fa-times text-xs" aria-hidden="true"></i>
                </button>
            </div>
          )}

          {suiviInventaire && (
            <section className="my-4 space-y-2 rounded-xl border border-amber-300/40 p-4 text-amber-100">
              <p>{t("Inventaire partiel · {0} sur {1} parties traitées",
                suiviInventaire.tranches.filter(Boolean).length, suiviInventaire.tranches.length)}</p>
              <p>{t("Parties à reprendre · {0}", suiviInventaire.tranches.flatMap((partie, index) => partie ? [] : [index + 1]).join(", "))}</p>
              <button type="button" className="min-h-11 underline" onClick={() => setLectureDocumentOuverte(true)}
                disabled={loading || generationEnCours}>{t("Reprendre les parties manquantes")}</button>
            </section>
          )}
          {step === AppStep.SCENE_REVIEW && nombreScenesDemande && scenes.length !== nombreScenesDemande && (
            <p className="my-3 text-sm text-amber-100">
              {t("Découpage · {0} scènes disponibles sur {1} demandées.", scenes.length, nombreScenesDemande)}
            </p>
          )}
          {step === AppStep.SCENE_REVIEW && decoupagePrecedent && (
            <button type="button" className="self-start min-h-11 underline" onClick={() => { void restaurerDecoupage(); }}
              disabled={loading || generationEnCours}>{t("Restaurer le découpage précédent")}</button>
          )}
          {propositionDecoupage && (
            <section id="proposition-decoupage" aria-labelledby="titre-proposition-decoupage"
              className="my-4 space-y-3 rounded-xl border border-primary/40 bg-primary/10 p-4">
              <h2 id="titre-proposition-decoupage" className="font-heading text-lg font-bold text-white">{t("Nouveau découpage")}</h2>
              <p role="status" className="text-sm">
                {propositionDecoupage.etat === 'en-cours' ? analyse.progression || t("Lecture du récit en cours.")
                  : propositionDecoupage.etat === 'prete' ? t("Vérifiez la proposition avant de remplacer les scènes actuelles.")
                  : propositionDecoupage.scenes.length ? t("Découpage interrompu. Les scènes reçues restent consultables.")
                  : t("Découpage interrompu.")}
              </p>
              {propositionDecoupage.nombreDemande && propositionDecoupage.scenes.length !== propositionDecoupage.nombreDemande && (
                <p className="text-sm text-amber-100">
                  {t("Découpage · {0} scènes disponibles sur {1} demandées.", propositionDecoupage.scenes.length, propositionDecoupage.nombreDemande)}
                </p>
              )}
              {propositionDecoupage.scenes.length > 0 && (
                <details>
                  <summary className="cursor-pointer">{t("Voir les scènes proposées (")}{propositionDecoupage.scenes.length})</summary>
                  <ol className="mt-2 list-decimal space-y-3 pl-6">
                    {propositionDecoupage.scenes.map(scene => {
                      const actuelle = identifierSceneConservee(scene, scenes, propositionDecoupage.scenes);
                      return (
                      <li key={scene.id}>
                        <strong>{scene.title}</strong>
                        <p className="text-indigo-200">{actuelle?.imageUrl ? t("Illustration réutilisable") : actuelle ? t("Extrait conservé") : t("Passage nouveau ou modifié")}</p>
                        <p className="text-sm">{scene.description}</p>
                        {actuelle && propositionDecoupage.etat === 'prete' && (
                          <div className="space-y-1 text-sm text-slate-300">
                            <p>{t("Scène actuelle · {0}", actuelle.title)}. {actuelle.description}</p>
                            <button type="button" className="min-h-11 underline" disabled={loading || generationEnCours}
                              onClick={() => {
                                setDecoupagePrecedent(scenes);
                                handleUpdateScene(actuelle.id, {
                                  description: scene.description, environmentDetail: scene.environmentDetail,
                                  location: scene.location, environmentId: scene.environmentId, charactersPresent: scene.charactersPresent,
                                  sourcesVisuelles: scene.sourcesVisuelles, momentIllustration: scene.momentIllustration,
                                  descriptionProvisoire: scene.descriptionProvisoire, reperageIncertain: scene.reperageIncertain,
                                });
                              }}>{t("Appliquer à cette scène")}</button>
                          </div>
                        )}
                        {scene.originalTextExcerpt && <details className="mt-1 text-sm">
                          <summary className="cursor-pointer">{t("Extrait du récit")}</summary>
                          <blockquote className="whitespace-pre-wrap">{scene.originalTextExcerpt}</blockquote>
                        </details>}
                      </li>
                      );
                    })}
                  </ol>
                </details>
              )}
              <div className="flex flex-wrap gap-3">
                {propositionDecoupage.etat === 'prete' && (
                  <button type="button" className="min-h-11 rounded-lg bg-primary px-4 font-semibold text-slate-950 disabled:opacity-50"
                    disabled={loading || generationEnCours || Boolean(editingImage || sceneEnRelecture)}
                    onClick={() => { void appliquerProposition(); }}>{t("Appliquer ce découpage")}</button>
                )}
                {propositionDecoupage.etat !== 'en-cours' && (
                  <button type="button" className="min-h-11 underline" onClick={() => setPropositionDecoupage(undefined)}>{t("Écarter la proposition")}</button>
                )}
              </div>
            </section>
          )}

          {step === AppStep.UPLOAD || step === AppStep.ANALYZING ? (
            <div className="depot flex flex-col items-center gap-4 py-6">
              {fullText && <section className="texte-importe">
                {scenes.find(s=>s.imageUrl) && <img className="initiale" src={scenes.find(s=>s.imageUrl)?.imageUrl} alt=""/>}
                <p className="text-emerald-300"><i className="fas fa-check mr-2" />{t("Texte importé")}</p>
                <h1 className="font-heading text-2xl font-bold break-words">{titre}</h1>
                <p>{t(motsRecit === 1 ? "{0} mot" : "{0} mots", motsRecit)}</p>
                <blockquote className="line-clamp-4 break-words">{fullText.slice(0, 360)}</blockquote>
                <button type="button" aria-haspopup="dialog" className="action-principale" onClick={() => setLectureDocumentOuverte(true)}>
                  {demonstration ? mots("Lire le manuscrit","Read manuscript") : t("Vérifier et analyser")}
                </button>
              </section>}
              {(!demonstration||!fullText)&&<FileUpload key={projetId + Boolean(fullText)} remplacement={Boolean(fullText)}
                onFileSelect={handleFileSelect} isLoading={chargementInterface || generationEnCours || Boolean(analyse.travail)} progression={analyse.progression} />}
            </div>
          ) : step === AppStep.REVIEW_CHARS ? (
            <div className="py-8">
                <CharacterReview
                    characters={characters}
                    stylePrompt={stylePrompt}
                    onStyleChange={reglerStyle}
                    scenes={scenes} resolution={resolution} onResolutionChange={setResolution} imagesDejaGenerees={imagesDejaGenerees}
                    onRemoveCharacter={handleRemoveCharacter}
                    onAddCharacter={handleAddCharacter}
                    onUpdateCharacter={handleUpdateCharacter}
                    onRegenerateText={handleRegenerateCharacterText}
                    relecture={relecturePersonnage}
                    onArreterRelecture={analyse.travail?.tache === 'relecturePersonnage' && !analyse.arretEnCours ? analyse.arreter : undefined}
                    onFindMoreCharacters={handleFindMoreCharacters}
                    onGenerate={() => setStep(AppStep.REVIEW_ENVIRONMENTS)}
                />
            </div>
          ) : step === AppStep.REVIEW_ENVIRONMENTS ? (
            <div className="py-8 flex flex-col gap-8">
                <EnvironmentReview
                    characters={characters} stylePrompt={stylePrompt} onStyleChange={reglerStyle}
                    scenes={scenes} resolution={resolution} onResolutionChange={setResolution} imagesDejaGenerees={imagesDejaGenerees}
                    environments={environments}
                    onRemoveEnvironment={handleRemoveEnvironment}
                    onUpdateEnvironment={handleUpdateEnvironment}
                    onAddEnvironment={handleAddEnvironment}
                    onFindMoreEnvironments={handleFindMoreEnvironments}
                    onNext={handleGenerateAssets}
                />
            </div>
          ) : step === AppStep.GENERATION_HUB ? (
            <div className="py-8">
                <Gallery
                    characters={characters}
                    environments={environments}
                    titre={titre}
                    scenesExistantes={scenes.length > 0}
                    onNextStep={scenes.length ? () => changerEtapeDepuisNavigation(AppStep.SCENE_REVIEW) : ouvrirReglagesDecoupage}
                    onRetry={handleRetryAsset}
                    isGenerating={generationEnCours}
                    onStop={handleArretDemande}
                    onEditImage={(id, type) => handleEditImageRequest(
                        (type === 'char' ? characters.find(c => c.id === id) : environments.find(e => e.id === id))?.imageUrl || '', type, id
                    )}
                />
            </div>
          ) : (step === AppStep.EXTRACTING_SCENES || step === AppStep.SCENE_REVIEW) ? (
              step === AppStep.EXTRACTING_SCENES ? (
                <div className="flex-1 flex flex-col items-center justify-center p-20 text-center gap-4">
                    <div className="w-12 h-12 border-2 border-primary border-t-transparent rounded-full animate-spin" aria-hidden="true"></div>
                    <p className="text-white font-heading text-lg">{t("Découpage du récit en scènes")}</p>
                    {/* L'avancement vient du serveur : sans lui, l'écran restait
                        muet pendant plusieurs minutes et rien ne distinguait un
                        travail en cours d'une panne. */}
                    <p className="text-primary text-sm font-mono min-h-[1.25rem]" aria-live="polite">
                        {analyse.progression || t("Lecture du récit en entier")}
                    </p>
                    <p className="text-slate-400 text-sm max-w-sm">
                        {t("L’IA repère chaque scène, son lieu et son casting dans le récit. Elle reformule ensuite les détails visibles à partir de citations vérifiées.")}
                    </p>
                </div>
              ) : (
                <div className="py-8">
                    {!premierDecoupageEnCours && (
                      <>
                        {premierDecoupageIncomplet && (
                          <>
                            <p className="mb-3 text-sm text-amber-200" role="status">
                              {t("Le découpage est incomplet. Les scènes reçues et vos corrections sont conservées. Vérifiez leurs extraits avant de créer le livre.")}
                            </p>
                            {debutSuiteDecoupage !== undefined && !propositionDecoupage && (
                              <button type="button" className="mb-4 mr-3 min-h-11 rounded-lg bg-primary px-4 font-semibold text-slate-950 disabled:opacity-50"
                                disabled={loading || generationEnCours || Boolean(analyse.travail)}
                                onClick={() => { void handleStartSceneExtraction(null, debutSuiteDecoupage); }}>
                                {t("Reprendre le découpage à la suite")}
                              </button>
                            )}
                          </>
                        )}
                        {fullText.trim() && !propositionDecoupage && (
                          <details className="reglage-decoupe text-sm text-slate-300">
                            <summary className="cursor-pointer py-3">{t("Options de découpage")}</summary>
                            <p>{t("Une version locale sera enregistrée avant la nouvelle analyse. Le remplacement reste à confirmer.")}</p>
                            <p>{bilanVersion(scenes.length, scenesFaites)}</p>
                            {accesVersions}
                          <button type="button" className="mb-4 min-h-11 rounded-lg border border-white/20 px-4 disabled:opacity-50"
                            disabled={loading || generationEnCours} onClick={ouvrirReglagesDecoupage}>{t("Relancer le découpage")}</button>
                          </details>
                        )}
                      </>
                    )}
                    {propositionsScanner.length > 0 && (
                      <section className="mb-5 space-y-3 rounded-xl border border-amber-400/40 bg-amber-400/5 p-4" aria-label={t("Propositions du Scanner à examiner")}>
                        <h2 className="font-semibold text-amber-100">{t("Propositions du Scanner à examiner")}</h2>
                        <p className="text-sm text-slate-200">{t("Vérifiez les passages déjà couverts avant d’ajouter ces moments au découpage.")}</p>
                        {propositionsScanner.map(proposee => {
                          const voisines = scenesRecouvertes(fullText, proposee, scenes);
                          const changements = voisines.length === 1 ? appliquerSuggestionScanner(fullText, voisines[0], proposee) : undefined;
                          return (
                            <article key={proposee.id} className="space-y-2 border-t border-white/10 pt-3">
                              <h3 className="font-semibold text-white">{proposee.title}</h3>
                              <p className="text-sm text-slate-200">{proposee.description}</p>
                              <blockquote className="whitespace-pre-wrap border-l border-amber-300/50 pl-3 text-sm text-slate-300">{proposee.originalTextExcerpt}</blockquote>
                              {voisines.length > 0 && <p className="text-sm text-amber-100">{t("Scènes concernées · {0}", voisines.map(scene => scene.title).join(', '))}</p>}
                              <div className="flex flex-wrap gap-3">
                                {(!voisines.length || changements) && (
                                  <button type="button" className="min-h-11 rounded-lg bg-primary px-4 font-semibold text-slate-950 disabled:opacity-50"
                                    disabled={loading || generationEnCours || Boolean(sceneEnRelecture)}
                                    onClick={() => examinerSuggestionScanner(proposee)}>
                                    {voisines.length ? changements?.length === 1 ? t("Retenir ce moment") : t("Scinder la scène ici") : t("Insérer dans le découpage")}
                                  </button>
                                )}
                                {voisines.length > 0 && !changements && (
                                  <p className="self-center text-xs text-slate-300">{t("Ajustez les limites des extraits concernés pour insérer cette proposition.")}</p>
                                )}
                                <button type="button" className="min-h-11 px-2 underline"
                                  onClick={() => setPropositionsScanner(prev => prev.filter(scene => scene.id !== proposee.id))}>{t("Écarter cette proposition")}</button>
                              </div>
                            </article>
                          );
                        })}
                      </section>
                    )}
                    <SceneReview
                        projetId={projetId} sceneCible={sceneCible}
                        onVoirPlanche={id => changerEtapeDepuisNavigation(AppStep.SCENE_GALLERY, id)}
                        scenes={scenes}
                        recit={fullText}
                        enCours={premierDecoupageEnCours ? analyse.progression || t("Analyse du récit en cours") : ""}
                        decoupageIncomplet={premierDecoupageIncomplet}
                        allCharacters={characters}
                        allEnvironments={environments}
                        onRemoveScene={handleRemoveScene}
                        onAddScene={handleAddScene}
                        onUpdateScene={handleUpdateScene}
                        onRelireDescription={fullText.trim() ? handleRelireDescription : undefined}
                        sceneEnRelecture={sceneEnRelecture}
                        relectureIndisponible={loading || generationEnCours}
                        onFindMoreScenes={handleFindMoreScenes}
                        onGenerateScenes={handleGenerateScenes}
                        onMoveScene={handleMoveScene}
                        onAutoSort={handleAutoSort}
                        onAddEnvironment={async data => (await handleAddEnvironment('manual', data)) || ''}
                        onUpdateEnvironment={handleUpdateEnvironment}
                        reglagesFormat={
                            <ChoixFormat
                                resolution={resolution}
                                onResolutionChange={setResolution}
                                imagesDejaGenerees={imagesDejaGenerees}
                                titre="Finesse des images, dernière vérification"
                                sousTitre={t("Le réglage est celui choisi avant les décors. Le changer ici ne touchera que les images qui restent à produire.")}
                            />
                        }
                    />
                </div>
              )
          ) : step === AppStep.FINAL_BOOK ? (
             <div className="py-4 sm:py-8">
                <BookViewer
                  barreExport={barreExport}
                    ouvrirExport={ouvrirExport} onExportOuvert={() => setOuvrirExport(false)}
                    onRevoirScene={(id, destination) => {
                      setRetourExport(true);
                      changerEtapeDepuisNavigation(destination === 'script' ? AppStep.SCENE_REVIEW : AppStep.SCENE_GALLERY, id);
                    }}
                    scenes={scenes}
                    fullText={fullText}
                    pdf={perimetrePdf}
                    titre={titre}
                    onTitreChange={setTitre}
                />
             </div>
          ) : (
             <div className="py-4 sm:py-8">
                <SceneGallery
                    projetId={projetId} sceneCible={sceneCible}
                    allCharacters={characters} allEnvironments={environments}
                    onVoirDecoupage={id => changerEtapeDepuisNavigation(AppStep.SCENE_REVIEW, id)}
                    scenes={scenes}
                    ratioImage={genConfig.aspectRatio}
                    onRetry={handleRetryScene}
                    onNextStep={() => changerEtapeDepuisNavigation(AppStep.FINAL_BOOK)}
                    isGenerating={generationEnCours}
                    onStop={handleArretDemande}
                    onValider={(id, validationImage) =>
                      setScenes(prev => prev.map(s => s.id === id ? { ...s, validationImage } : s))}
                    onRestaurer={id => setScenes(prev => prev.map(s => s.id === id && s.imagePrecedente
                      ? { ...s, imageUrl: s.imagePrecedente, imagePrecedente: s.imageUrl, status: 'completed', validationImage: 'a-verifier' } : s))}
                    onEditImage={(id) => handleEditImageRequest(scenes.find(s => s.id === id)?.imageUrl || '', 'scene', id)}
                />
             </div>
          )}
      </main>
      )}

      {historique && <Suspense fallback={null}><Historique compte={compteId} projet={ecran === 'travail' ? projetId : undefined}
        donnees={ecran === 'travail' && !projetVide ? projetASauvegarder : undefined}
        fermer={() => setHistorique(false)} restaurer={restaurerVersion} /></Suspense>}
      {demandeAcces && <AccesGeminiModal
        etat={etatCompte}
        onChangerCompte={onChangerCompte}
        onOuvrirCompte={ecran === 'accueil' && !loading && !generationEnCours ? () => setCompteOuvert(true) : undefined}
      />}
      {(compteOuvert || lienCompte) && (
        <CompteModal key={lienCompte?.action ?? 'compte'} etat={etatCompte} lien={lienCompte} depuisAccueil={ecran === 'accueil'}
          onFermer={fermerCompte}
          onCopier={copierProjets}
          onSeeds={ouvrirSeeds}
          avantDeconnexion={async () => {
            if (!projetVide && !await enregistrerLocalement()) {
              throw new Error(t("Un récit attend sa sauvegarde. Rouvrez-le pour réessayer ou exporter vos modifications."));
            }
          }}
          onChangerCompte={(nouveau) => {
            onChangerCompte(nouveau);
            if (nouveau.compte && nouveau.compte.id === compteId) {
              if (!projetVide && sauvegardeAuto === 'echec') void enregistrerProjet();
              else rafraichirFiches();
            }
          }}
        />
      )}
      {seedsOuvertes && compteId && (
        <SeedsModal key={`${compteId}:${ecran}:${projetId}`} compte={compteId}
          projet={ecran === 'travail' && !loading && !generationEnCours && !analyse.travail ? projetASauvegarder : undefined}
          onAppliquer={appliquerSeed} onFermer={() => setSeedsOuvertes(false)}
          onRetirerStyle={async () => {
            flushSync(() => {
              setStyleVisuel(undefined);
              setScenes(prev => prev.map(imageARevoir));
              setDecoupagePrecedent(prev => prev?.map(imageARevoir));
              setPropositionDecoupage(prev => prev && { ...prev, scenes: prev.scenes.map(imageARevoir) });
            });
            if (!await enregistrerProjet()) throw new Error(t('Le projet attend sa sauvegarde. Réessaie depuis le menu Sauvegarder.'));
          }} />
      )}
      {showHelpModal && <HelpModal onClose={() => setShowHelpModal(false)} onTutoriel={() => setTutorielOuvert(true)} />}
      {tutorielOuvert && <Suspense fallback={null}>
        <TutorielGaston onFermer={() => setTutorielOuvert(false)} onImporter={importerDepuisTutoriel} />
      </Suspense>}
      {ecran === 'travail' && lectureDocumentOuverte && fullText.trim() && (
        <LectureDocument titre={titre} texte={fullText} pdf={perimetrePdf} onFermer={() => setLectureDocumentOuverte(false)}
          avantAnalyse={(!demonstration && step === AppStep.UPLOAD || Boolean(suiviInventaire)) && !loading && !generationEnCours && !analyse.travail
            ? { acces: libelleAccesAnalyse(), lancer: () => { void handleStartAnalysis(null); } } : undefined} />
      )}
      {showSceneAnalysisConfig && <AnalysisConfigModal type="scene" longueurRecit={fullText.length} version={scenes.length ? bilanVersion(scenes.length, scenesFaites) : undefined}
        onConfirm={(count, nom) => handleStartSceneExtraction(count, undefined, nom)} onCancel={() => setShowSceneAnalysisConfig(false)} />}
      {editingImage && <ImageEditorModal imageUrl={editingImage.url}
        cleSuivi={cleSuiviImage(compteId, projetId, `retouche-${editingImage.type}`, editingImage.id)}
        config={{ ...genConfig, aspectRatio: editingImage.type === 'char' ? RATIO_PLANCHE : RATIO_ILLUSTRATION }}
        onClose={() => setEditingImage(null)} onSave={handleSaveEditedImage} />}
      </div>
      </Suspense>
    </div>
  );
};

export default App;
