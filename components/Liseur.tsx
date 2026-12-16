import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Scene } from '../types';
import { RATIO_DOUBLE_PAGE } from '../services/formats';
import { Feuillet, construireFeuillets, disposerFeuillets, positionDeLaPlanche } from '../services/liseur';
import { lirePreference, ecrirePreference } from '../services/dataService';
import { localeCourante, t } from '../services/langue';
import { LectureContinue, SommaireLivre } from './NavigationLivre';
import './Liseur.css';

/** Le feuilletage est un aperçu. La lecture continue garde la même scène,
 * avec sa propre taille de texte, indépendante des formats de sortie. */
interface LiseurProps {
  /** Planches illustrees, deja filtrees par l'appelant. */
  scenes: Scene[];
  titre: string;
  reperesAutomatiques?: boolean;
  sceneInitiale?: string;
  onChoisirPlanche?: (scene: Scene) => void;
  plancheReperee?: string;
  indicationSortie?: React.ReactNode;
  /** L'illustration occupe-t-elle le premier feuillet de la double page. */
  imageEnPremier: (sceneId: string, index: number) => boolean;
  onInverser?: (sceneId: string) => void;
}

/** Largeur au-dessus de laquelle la double page tient sans devenir illisible. */
const SEUIL_DOUBLE_PAGE = 900;

/** Duree des deux animations de tour de page, en millisecondes. Doit suivre le CSS. */
const DUREE_TOUR = { double: 780, simple: 580 };

/**
 * Retient que les reperes de feuilletage ont ete lus.
 *
 * Ils ne se montrent qu'une fois, a la premiere ouverture d'un livre. Le
 * bouton en point d'interrogation, dans la barre de lecture, les rappelle
 * ensuite a la demande : sans lui, un lecteur qui decouvre le liseur sur la
 * machine de quelqu'un d'autre n'aurait aucun moyen de les retrouver.
 */
const CLE_REPERES = 'characgen_liseur_reperes';

const lireDouble = (): boolean =>
  typeof window === 'undefined' ? true : window.matchMedia(`(min-width: ${SEUIL_DOUBLE_PAGE}px)`).matches;

const mouvementReduit = (): boolean =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Le cadre réserve de la place aux commandes de lecture.
 */
const RESERVE_BARRE = 135;

/** L'aperçu garde un corps lisible. Le lien signale toute suite hors champ. */
function Recit({ texte, ouvrir }: { texte: string; ouvrir: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [suite, setSuite] = useState(false);
  const mesurer = useCallback(() => {
    const bloc = ref.current;
    if (bloc) setSuite(bloc.scrollTop + bloc.clientHeight < bloc.scrollHeight - 1);
  }, []);
  useLayoutEffect(() => {
    const bloc = ref.current;
    if (!bloc) return;
    bloc.scrollTop = 0;
    mesurer();
    const observer = new ResizeObserver(mesurer);
    observer.observe(bloc);
    observer.observe(bloc.firstElementChild!);
    return () => observer.disconnect();
  }, [texte, mesurer]);

  return (
    <>
      <div className="min-h-0 flex-1">
        <div ref={ref} className="liseur-recit" onScroll={mesurer}>
          <p>{texte}</p>
        </div>
      </div>
      <button type="button" className="liseur-suite" onClick={ouvrir} aria-haspopup="dialog">
        {suite ? t('Suite du passage') : t('Lire ce passage')}
        <i className="fas fa-arrow-right ml-2" aria-hidden="true" />
      </button>
    </>
  );
}

/** Fleuron du colophon, dessine plutot qu'emprunte a une police de symboles. */
const Fleuron: React.FC = () => (
  <svg className="liseur-fleuron" viewBox="0 0 60 22" fill="none" aria-hidden="true">
    <path d="M30 3l4 8-4 8-4-8 4-8z" fill="currentColor" opacity="0.9" />
    <path d="M12 7l3 4-3 4-3-4 3-4z" fill="currentColor" opacity="0.55" />
    <path d="M48 7l3 4-3 4-3-4 3-4z" fill="currentColor" opacity="0.55" />
  </svg>
);

/**
 * L'aide a sa propre ligne, en dehors du livre.
 */
const Reperes: React.FC<{ double: boolean; onFermer: () => void }> = ({ double, onFermer }) => (
  <div className="mx-auto mt-2 flex max-w-3xl items-center justify-between gap-2 rounded-lg bg-white/5 px-3 text-sm text-slate-200"
    role="note" aria-label={t("Comment feuilleter ce livre")}>
    <p>{double
      ? t("Cliquez sur le bord gauche ou droit du livre ou utilisez les flèches.")
      : t("Glissez sur la page ou utilisez les flèches pour feuilleter.")}</p>
    <button type="button" className="min-h-11 shrink-0 font-semibold text-indigo-200 hover:underline" onClick={onFermer}>
      {t("Compris")}
    </button>
  </div>
);

const Liseur: React.FC<LiseurProps> = ({
  scenes, titre, imageEnPremier, onInverser, reperesAutomatiques = true, sceneInitiale, indicationSortie, onChoisirPlanche, plancheReperee,
}) => {
  const titreAffiche = titre.trim() || t("Sans titre");

  // --- La liste plate des feuillets --------------------------------------

  const feuillets = useMemo<Feuillet[]>(
    () => construireFeuillets(scenes, imageEnPremier),
    [scenes, imageEnPremier]
  );

  // --- Etat de lecture ----------------------------------------------------

  const [double, setDouble] = useState<boolean>(lireDouble);
  const [position, setPosition] = useState(() => {
    const index = scenes.findIndex(scene => scene.id === sceneInitiale);
    return index < 0 ? 0 : positionDeLaPlanche(index);
  });
  const [tour, setTour] = useState<1 | -1 | null>(null);
  const [sommaireOuvert, setSommaireOuvert] = useState(false);
  const [lecture, setLecture] = useState<{ index: number; texte: boolean } | null>(null);
  /*
    Les reperes de geste ne s'ouvrent qu'a la premiere visite, et le premier
    tour de page suffit a les fermer : quelqu'un qui a deja compris n'a pas a
    cliquer sur un bouton pour le prouver.
  */
  const [reperesOuverts, setReperesOuverts] = useState<boolean>(
    () => reperesAutomatiques && scenes.length > 0 && lirePreference(CLE_REPERES) !== 'vus'
  );
  const tourEnCours = useRef(false);
  /*
    Le sens du tour est double : une fois dans l'etat, pour declencher le rendu
    de la feuille mobile, une fois dans une reference, pour que `finDuTour`
    puisse le lire sans le chercher dans une fonction de mise a jour. React
    peut appeler ces fonctions deux fois en mode strict ; y loger un effet de
    bord, ici l'avancement de la position, ferait sauter deux pages au lieu
    d'une, une fois sur deux, et seulement en developpement.
  */
  const sensDuTour = useRef<1 | -1 | null>(null);

  /*
    L'ecriture de la preference est faite hors de la fonction de mise a jour,
    volontairement. React appelle ces fonctions deux fois en mode strict, et y
    loger un effet de bord est exactement l'erreur documentee plus haut a
    propos du sens du tour.
  */
  const fermerReperes = useCallback(() => {
    if (reperesAutomatiques) ecrirePreference(CLE_REPERES, 'vus');
    setReperesOuverts(false);
  }, [reperesAutomatiques]);

  const pas = double ? 2 : 1;
  const positionMax = double ? Math.max(0, feuillets.length - 2) : feuillets.length - 1;

  useEffect(() => {
    const mq = window.matchMedia(`(min-width: ${SEUIL_DOUBLE_PAGE}px)`);
    const surChangement = () => setDouble(mq.matches);
    mq.addEventListener('change', surChangement);
    return () => mq.removeEventListener('change', surChangement);
  }, []);

  /*
    La position se recale quand le mode change ou quand une planche apparait.
    En double page elle doit rester paire, sinon la feuille qui tourne prendrait
    un feuillet pour l'autre et le livre se lirait a contretemps.
  */
  useEffect(() => {
    setPosition((p) => {
      const alignee = double ? p - (p % 2) : p;
      return Math.min(Math.max(alignee, 0), double ? Math.max(0, feuillets.length - 2) : feuillets.length - 1);
    });
  }, [double, feuillets.length]);

  // --- Tourner la page ----------------------------------------------------

  const finDuTour = useCallback(() => {
    const sens = sensDuTour.current;
    if (sens === null) return;
    sensDuTour.current = null;
    setPosition((p) => Math.min(Math.max(p + sens * pas, 0), positionMax));
    setTour(null);
    tourEnCours.current = false;
  }, [pas, positionMax]);

  const tourner = useCallback(
    (sens: 1 | -1) => {
      if (tourEnCours.current) return;
      if (reperesOuverts) fermerReperes();
      const cible = position + sens * pas;
      if (cible < 0 || cible > positionMax) return;
      if (mouvementReduit()) {
        setPosition(cible);
        return;
      }
      tourEnCours.current = true;
      sensDuTour.current = sens;
      setTour(sens);
    },
    [position, pas, positionMax, reperesOuverts, fermerReperes]
  );

  const allerA = useCallback(
    (cible: number) => {
      if (tourEnCours.current) return;
      if (reperesOuverts) fermerReperes();
      const alignee = double ? cible - (cible % 2) : cible;
      setPosition(Math.min(Math.max(alignee, 0), positionMax));
    },
    [double, positionMax, reperesOuverts, fermerReperes]
  );

  /*
    Filet de securite. `animationend` ne se declenche pas si l'element est
    demonte en cours de route, par exemple quand l'ecran passe de la double
    page a la page simple pendant un tour. Sans ce delai, `tourEnCours`
    resterait vrai et le liseur se bloquerait definitivement.
  */
  useEffect(() => {
    if (tour === null) return;
    const duree = (double ? DUREE_TOUR.double : DUREE_TOUR.simple) + 400;
    const minuterie = window.setTimeout(finDuTour, duree);
    return () => window.clearTimeout(minuterie);
  }, [tour, double, finDuTour]);

  // --- Clavier ------------------------------------------------------------

  useEffect(() => {
    const surTouche = (evenement: KeyboardEvent) => {
      const cible = evenement.target as HTMLElement | null;
      if (evenement.defaultPrevented || evenement.altKey || evenement.ctrlKey || evenement.metaKey || evenement.shiftKey ||
        (cible instanceof Element && cible.closest('input, textarea, select, [contenteditable="true"], dialog[open]'))) return;

      if (evenement.key === 'ArrowRight' || evenement.key === 'PageDown') {
        evenement.preventDefault();
        tourner(1);
      } else if (evenement.key === 'ArrowLeft' || evenement.key === 'PageUp') {
        evenement.preventDefault();
        tourner(-1);
      } else if (evenement.key === 'Home') {
        evenement.preventDefault();
        allerA(0);
      } else if (evenement.key === 'End') {
        evenement.preventDefault();
        allerA(positionMax);
      }
    };
    window.addEventListener('keydown', surTouche);
    return () => window.removeEventListener('keydown', surTouche);
  }, [tourner, allerA, positionMax]);

  // --- Mesure du livre ----------------------------------------------------

  const cadreRef = useRef<HTMLDivElement>(null);
  const racineRef = useRef<HTMLDivElement>(null);
  const [taille, setTaille] = useState({ largeur: 0, hauteur: 0 });
  const [hauteurCadre, setHauteurCadre] = useState<number | null>(null);
  const [pleinEcran, setPleinEcran] = useState(false);

  useEffect(() => {
    const surChangement = () => setPleinEcran(document.fullscreenElement === racineRef.current);
    document.addEventListener('fullscreenchange', surChangement);
    return () => document.removeEventListener('fullscreenchange', surChangement);
  }, []);

  /*
    La hauteur du livre se mesure, elle ne se devine pas.

    Une valeur en vh ne sait pas ce qu'il y a au-dessus. Des qu'un avertissement
    de format s'inserait entre l'en-tete et le livre, la barre de lecture
    passait sous le bord de l'ecran : les boutons existaient mais on ne les
    voyait pas, ce qui est la pire des deux facons de perdre une commande.

    Le calcul part donc de la distance reelle entre le haut du document et le
    haut du cadre, a laquelle on retire la place de la barre. En plein ecran,
    la feuille de style reprend la main et le cadre occupe ce qui reste.
  */
  useEffect(() => {
    const cadre = cadreRef.current;
    if (!cadre) return;

    const proportionCadre = double ? RATIO_DOUBLE_PAGE : RATIO_DOUBLE_PAGE / 2;

    const mesurer = () => {
      if (!pleinEcran) {
        const hautDansLeDocument = cadre.getBoundingClientRect().top + window.scrollY;

        /*
          Trois bornes, dans cet ordre.

          1. Jamais plus haut que ce qu'il faut pour occuper toute la largeur
             disponible. C'est la borne qui a manque au premier essai : sur un
             telephone, ou la page est etroite et haute, reserver la place de la
             barre laissait un livre de 259 pixels de large sur un ecran de 420.
          2. Sur petit ecran, on s'autorise 72 % de la hauteur visible, quitte a
             ce que la barre demande un petit defilement. C'est le comportement
             normal d'une page mobile, et un livre lisible vaut mieux qu'une
             vignette entierement visible.
          3. Sur grand ecran, la place qui reste sous l'en-tete, avec un plancher
             a 58 % de la hauteur pour que le livre ne s'ecrase pas quand un
             avertissement de format s'ajoute au-dessus.
        */
        const pourOccuperLaLargeur = cadre.clientWidth / proportionCadre;
        const restant = window.innerHeight - hautDansLeDocument - RESERVE_BARRE;
        const plafond = double
          ? Math.max(restant, window.innerHeight * 0.51)
          : window.innerHeight * 0.72;

        setHauteurCadre(Math.round(Math.min(pourOccuperLaLargeur, Math.max(plafond, 300), 900)));
      } else {
        setHauteurCadre(null);
      }

      const boite = cadre.getBoundingClientRect();
      if (boite.width <= 0 || boite.height <= 0) return;
      const proportion = double ? RATIO_DOUBLE_PAGE : RATIO_DOUBLE_PAGE / 2;
      const largeur = Math.min(boite.width - (double ? 8 : 0), boite.height * proportion);
      setTaille({ largeur: Math.round(largeur), hauteur: Math.round(largeur / proportion) });
    };

    mesurer();
    const observateur = new ResizeObserver(mesurer);
    observateur.observe(cadre);
    window.addEventListener('resize', mesurer);
    return () => {
      observateur.disconnect();
      window.removeEventListener('resize', mesurer);
    };
  }, [double, pleinEcran]);

  const largeurPage = double ? taille.largeur / 2 : taille.largeur;

  // --- Prechargement des voisines ----------------------------------------

  /*
    Les illustrations sont des donnees encodees, parfois lourdes. Sans cette
    avance, la page suivante apparait blanche pendant le tour puis se remplit
    d'un coup, ce qui casse net l'illusion du papier.
  */
  useEffect(() => {
    [position + 2, position + 3, position - 1, position - 2].forEach((rang) => {
      const feuillet = feuillets[rang];
      if (feuillet && feuillet.nature === 'image' && feuillet.scene.imageUrl) {
        const image = new Image();
        image.src = feuillet.scene.imageUrl;
      }
    });
  }, [position, feuillets]);

  // --- Quels feuillets sont visibles, et ou -------------------------------

  const disposition = disposerFeuillets(position, double, tour);

  // --- Reperage pour l'utilisateur ----------------------------------------

  const feuilletsVisibles = double ? [feuillets[position], feuillets[position + 1]] : [feuillets[position]];

  const plancheCourante = feuilletsVisibles.find(
    (f): f is Extract<Feuillet, { nature: 'image' | 'texte' }> =>
      !!f && (f.nature === 'image' || f.nature === 'texte')
  );

  const reperage = plancheCourante
    ? t("Planche {0} sur {1}", plancheCourante.numero, scenes.length)
    : feuilletsVisibles.some((f) => f && f.nature === 'couverture')
      ? t("Couverture")
      : position === 0 ? t("Début du livre") : t("Fin du livre");

  const ouvrirLecture = (texte: boolean) => {
    if (tourEnCours.current) return;
    if (reperesOuverts) fermerReperes();
    setLecture({ index: plancheCourante ? plancheCourante.numero - 1 : position === 0 || position === 1 ? 0 : scenes.length - 1, texte });
  };

  const avancement = positionMax > 0 ? position / positionMax : 0;
  const epaisseur = Math.max(7, Math.min(24, feuillets.length * 0.8));
  const trancheGauche = 2 + epaisseur * avancement;
  const trancheDroite = 2 + epaisseur * (1 - avancement);

  // --- Glissement au doigt et clic sur les moities ------------------------

  const depart = useRef<{ x: number; y: number } | null>(null);
  const dernierGlissement = useRef(0);

  const surPointeurBas = (evenement: React.PointerEvent) => {
    depart.current = { x: evenement.clientX, y: evenement.clientY };
  };

  const surPointeurHaut = (evenement: React.PointerEvent) => {
    const origine = depart.current;
    depart.current = null;
    if (!origine) return;
    const dx = evenement.clientX - origine.x;
    const dy = evenement.clientY - origine.y;
    dernierGlissement.current = Math.abs(dx);
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy)) tourner(dx < 0 ? 1 : -1);
  };

  /** Un glissement vient de tourner la page ; le clic qui suit ne doit pas rejouer. */
  const clicUtile = () => dernierGlissement.current < 10;

  // --- Plein ecran ---------------------------------------------------------

  const basculerPleinEcran = () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
    else racineRef.current?.requestFullscreen().catch(() => undefined);
  };

  // --- Rendu d'un feuillet -------------------------------------------------

  const rendreFeuillet = (rang: number | null) => {
    const feuillet = rang === null ? undefined : feuillets[rang];
    if (!feuillet) return null;
    const cote = rang !== null && rang % 2 === 0 ? 'gauche' : 'droite';

    /*
      LES GARDES NE SONT PLUS MUETTES

      Dans un livre imprime, une garde est une page blanche : on la tourne sans
      la lire, et c'est tres bien ainsi. A l'ecran, c'est la premiere chose
      qu'un nouveau venu voit, puisque le livre s'ouvre garde a gauche et
      couverture a droite. Une page vide en guise d'accueil ne disait ni ou
      l'on etait, ni ce que le livre contenait, ni comment on avance : elle
      etait meme `aria-hidden`, donc invisible aussi aux lecteurs d'ecran.

      La garde avant devient donc un faux-titre : le contenu du livre, et le
      geste qui l'ouvre. C'est le seul endroit du papier ou le liseur parle
      d'un geste, et il y a une raison : cette page precede le livre, elle n'en
      fait pas partie. Une fois la couverture passee, plus aucune page ne donne
      d'instruction.
    */
    if (feuillet.nature === 'garde') {
      if (feuillet.cote === 'arriere') {
        return (
          <div className="liseur-page liseur-garde">
            <div className="liseur-garde-corps">
              <Fleuron />
              <p className="liseur-garde-mention">{t("Fin du livre")}</p>
            </div>
          </div>
        );
      }

      return (
        <div className="liseur-page liseur-garde">
          <div className="liseur-garde-corps">
            <p className="liseur-garde-sur-titre">CharacGen Studio</p>
            <h3 className="liseur-garde-titre">{titreAffiche}</h3>
            <span className="liseur-garde-filet" aria-hidden="true" />
            <p className="liseur-garde-detail">
              {t(scenes.length === 1 ? '{0} scène' : '{0} scènes', scenes.length)}
              {double
                ? t(". Le texte et l’image se font face.")
                : t(". L’image et le texte se suivent, une page à la fois.")}
            </p>
          </div>
        </div>
      );
    }

    if (feuillet.nature === 'couverture') {
      const vignette = scenes[0]?.imageUrl;
      return (
        <div className="liseur-page liseur-couverture">
          <span className="liseur-cadre-laiton" aria-hidden="true" />
          <div className="liseur-couverture-corps">
            {vignette && (
              <div className="liseur-vignette">
                <img src={vignette} alt="" aria-hidden="true" />
              </div>
            )}
            <div className="liseur-couverture-texte">
              <h3 className="liseur-couverture-titre">{titreAffiche}</h3>
              <span className="liseur-couverture-filet" aria-hidden="true" />
              <p className="liseur-couverture-mention">{t("Une création graphique assistée par IA")}</p>
              <p className="liseur-couverture-compte">
                {t(scenes.length === 1 ? "{0} scène" : "{0} scènes", scenes.length)}
              </p>
            </div>
          </div>
        </div>
      );
    }

    if (feuillet.nature === 'colophon') {
      return (
        <div className="liseur-page liseur-colophon liseur-papier">
          <div className="liseur-colophon-corps">
            <p className="liseur-fin">{t("Fin")}</p>
            <Fleuron />
            <h3 className="liseur-colophon-titre">{titreAffiche}</h3>
            <p className="liseur-colophon-detail">
              {t(scenes.length === 1 ? "{0} scène" : "{0} scènes", scenes.length)}
              <br />
              CharacGen Studio
              <br />
              {new Date().toLocaleDateString(localeCourante())}
            </p>
            <span className="liseur-colophon-filet" aria-hidden="true" />
            {/*
              Le colophon disait « Fin » et s'arretait la. Un lecteur arrive au
              bout du livre n'avait alors plus rien a faire, alors que c'est
              precisement le moment ou la sortie l'attend, sous le livre, hors
              de son champ de vision.
            */}
            <p className="liseur-colophon-suite">
              {indicationSortie ?? <><strong>{t("Exporter le livre")}</strong>{" " + t("ouvre les formats de téléchargement.")}</>}{' '}
              <strong>{t("Sommaire")}</strong>{" " + t("ramène à n'importe quelle planche.")}
            </p>
          </div>
        </div>
      );
    }

    /*
      LE FOLIO SUR L'ILLUSTRATION

      La page illustree ne portait aucun repere : ni numero, ni total. Sur un
      ecran ou l'image occupe le feuillet entier, un lecteur qui arrive au
      milieu du livre ne savait donc pas combien de planches il avait devant
      lui. En page simple, sur telephone, l'illustration est seule a l'ecran :
      il n'y avait plus rien du tout a lire.

      Le numero se pose donc sur l'image, au bord exterieur, comme le fait un
      album a fond perdu.
    */
    if (feuillet.nature === 'image') {
      return (
        <div className="liseur-page">
          <div className="liseur-illustration">
            {feuillet.scene.imageUrl ? <img
              src={feuillet.scene.imageUrl}
              alt={t("Planche {0}, {1}", feuillet.numero, feuillet.scene.title)}
              decoding="async"
            /> : <p className="grid h-full place-items-center px-4 text-center">{t("Illustration manquante")}</p>}
          </div>
          <p className={`liseur-folio-image liseur-folio-image-${cote}`}>
            {t("Planche") + " "}{feuillet.numero}{" " + t("sur") + " "}{scenes.length}
          </p>
        </div>
      );
    }

    const recit = feuillet.scene.originalTextExcerpt?.trim() || feuillet.scene.description || '';

    return (
      <div className={`liseur-page liseur-papier liseur-page-texte liseur-page-${cote}`}>
        {feuillet.scene.location && <p className="liseur-lieu">{feuillet.scene.location}</p>}
        <h3 className="liseur-titre">{feuillet.scene.title}</h3>
        <span className="liseur-filet" aria-hidden="true" />
        <Recit texte={recit} ouvrir={() => ouvrirLecture(true)} />
        {/*
          Le folio portait le numero seul. « Planche 3 » ne dit pas si le livre
          en compte quatre ou quarante, et c'est exactement ce qu'un lecteur
          cherche a savoir quand il decide de continuer ou de s'arreter.
        */}
        <p className="liseur-folio">
          <span>
            {t("Planche") + " "}{feuillet.numero}{" " + t("sur") + " "}{scenes.length}
          </span>
        </p>
      </div>
    );
  };

  // --- Rendu ---------------------------------------------------------------

  const dureeAnimation = double ? DUREE_TOUR.double : DUREE_TOUR.simple;

  const commandesEnHaut = !double && !plancheReperee;
  const commandes = (
    <div className="liseur-commandes">
      <p className="text-sm font-medium tabular-nums text-slate-200" aria-live="polite">{reperage}</p>
      <div className="flex flex-wrap items-center justify-center gap-1.5">
        <button type="button" onClick={() => tourner(-1)} disabled={position <= 0} aria-label={t("Page précédente")}>
          <i className="fas fa-chevron-left" aria-hidden="true" />
        </button>
        <button type="button" data-repere="sommaire" onClick={() => { fermerReperes(); setSommaireOuvert(true); }}
          aria-haspopup="dialog" aria-expanded={sommaireOuvert}>
          <i className="fas fa-list mr-2" aria-hidden="true" />{t("Sommaire")}
        </button>
        <button type="button" onClick={() => tourner(1)} disabled={position >= positionMax} aria-label={t("Page suivante")}>
          <i className="fas fa-chevron-right" aria-hidden="true" />
        </button>
      </div>
      <button type="button" className="liseur-lire" aria-haspopup="dialog" onClick={() => ouvrirLecture(false)}>
        <i className="fas fa-book-open mr-2" aria-hidden="true" />{t('Lecture continue')}
      </button>
      <div className="flex flex-wrap items-center justify-center gap-1.5">
        {plancheCourante && onInverser && (
          <button type="button" onClick={() => { fermerReperes(); onInverser(plancheCourante.scene.id); }}
            aria-pressed={!imageEnPremier(plancheCourante.scene.id, plancheCourante.numero - 1)}>
            <i className="fas fa-right-left mr-2" aria-hidden="true" />{t("Inverser dans l’aperçu")}
          </button>
        )}
        <button type="button" onClick={() => reperesOuverts ? fermerReperes() : setReperesOuverts(true)}
          aria-expanded={reperesOuverts} aria-label={t("Revoir comment feuilleter le livre")} title={t("Comment feuilleter ce livre")}>
          <i className="fas fa-circle-question" aria-hidden="true" />
        </button>
        {document.fullscreenEnabled && <button type="button" onClick={basculerPleinEcran}
          aria-label={pleinEcran ? t("Quitter le plein écran") : t("Lire en plein écran")}>
          <i className={`fas ${pleinEcran ? 'fa-compress' : 'fa-expand'}`} aria-hidden="true" />
        </button>}
      </div>
    </div>
  );

  return (
    <div ref={racineRef} className={`liseur ${double ? '' : 'liseur-simple'} print:hidden`}>
      {commandesEnHaut && commandes}
      <div
        ref={cadreRef}
        className="liseur-cadre"
        style={hauteurCadre !== null ? { height: hauteurCadre } : undefined}
      >
        <div
          className="liseur-scene"
          style={
            {
              width: taille.largeur || undefined,
              height: taille.hauteur || undefined,
              '--pw': `${largeurPage}px`,
            } as React.CSSProperties
          }
          onPointerDown={surPointeurBas}
          onPointerUp={surPointeurHaut}
          role="region"
          aria-roledescription={t("livre feuilletable")}
          aria-label={`${titreAffiche}, ${reperage}`}
        >
          <span className="liseur-socle" aria-hidden="true" />

          {double && (
            <>
              <span
                className="liseur-tranche liseur-tranche-gauche"
                style={{ width: trancheGauche }}
                aria-hidden="true"
              />
              <span
                className="liseur-tranche liseur-tranche-droite"
                style={{ width: trancheDroite }}
                aria-hidden="true"
              />
            </>
          )}

          <div className="liseur-feuillet liseur-gauche">{rendreFeuillet(disposition.gauche)}</div>
          {double && <div className="liseur-feuillet liseur-droite">{rendreFeuillet(disposition.droite)}</div>}

          {double && <span className="liseur-pliure" aria-hidden="true" />}

          {tour !== null && (
            <div
              key={`${position}-${tour}`}
              className={`liseur-mobile ${tour === 1 ? 'liseur-mobile-droite' : 'liseur-mobile-gauche'}`}
              style={{ animationDuration: `${dureeAnimation}ms` }}
              aria-hidden="true"
              onAnimationEnd={(evenement) => {
                // L'evenement remonte aussi depuis les voiles d'ombre, qui sont
                // animes eux aussi. Sans ce filtre, la page tournerait trois fois.
                if (evenement.target !== evenement.currentTarget) return;
                finDuTour();
              }}
            >
              <div className="liseur-face liseur-recto">
                {rendreFeuillet(disposition.recto)}
                <span className="liseur-ombre-face" style={{ animationDuration: `${dureeAnimation}ms` }} />
              </div>
              {double && (
                <div className="liseur-face liseur-verso">
                  {rendreFeuillet(disposition.verso)}
                  <span className="liseur-ombre-face" style={{ animationDuration: `${dureeAnimation}ms` }} />
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            className="liseur-zone liseur-zone-precedent"
            onClick={() => clicUtile() && tourner(-1)}
            tabIndex={-1}
            aria-hidden="true"
          />
          <button
            type="button"
            className="liseur-zone liseur-zone-suivant"
            onClick={() => clicUtile() && tourner(1)}
            tabIndex={-1}
            aria-hidden="true"
          />

        </div>
      </div>

      {!commandesEnHaut && commandes}
      {reperesOuverts && <Reperes double={double} onFermer={fermerReperes} />}
      {sommaireOuvert && <SommaireLivre scenes={scenes} indexActif={plancheCourante ? plancheCourante.numero - 1 : -1}
        plancheReperee={plancheReperee} onFermer={() => setSommaireOuvert(false)}
        onAller={index => {
          allerA(positionDeLaPlanche(index));
          onChoisirPlanche?.(scenes[index]);
        }} />}
      {lecture && <LectureContinue scenes={scenes} indexInitial={lecture.index} allerAuTexte={lecture.texte}
        onFermer={index => {
          setLecture(null);
          if (!plancheCourante || plancheCourante.numero !== index + 1) {
            allerA(positionDeLaPlanche(index));
            onChoisirPlanche?.(scenes[index]);
          }
        }} />}
    </div>
  );
};

export default Liseur;
