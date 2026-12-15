import React, { useId, useLayoutEffect, useRef, useState } from 'react';
import type { Scene } from '../types';
import { ecrirePreference, lirePreference } from '../services/dataService';
import { t } from '../services/langue';

interface SommaireProps {
  scenes: Scene[];
  indexActif: number;
  plancheReperee?: string;
  onAller: (index: number) => void;
  onFermer: () => void;
}

const normaliser = (valeur: string) => valeur.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

export function SommaireLivre({ scenes, indexActif, plancheReperee, onAller, onFermer }: SommaireProps) {
  const titreId = useId();
  const dialogue = useRef<HTMLDialogElement>(null);
  const cible = useRef<HTMLButtonElement>(null);
  const [recherche, setRecherche] = useState('');
  const filtre = normaliser(recherche);
  const liste = scenes.map((scene, index) => ({ scene, index })).filter(({ scene, index }) =>
    !filtre || String(index + 1) === filtre || normaliser(scene.title || '').includes(filtre));

  useLayoutEffect(() => {
    dialogue.current?.showModal();
    cible.current?.scrollIntoView({ block: 'center' });
  }, []);

  return (
    <dialog ref={dialogue} onCancel={event => event.stopPropagation()}
      onClose={event => { event.stopPropagation(); onFermer(); }} aria-labelledby={titreId}
      className="m-auto w-[calc(100%-1rem)] max-w-lg rounded-xl border border-slate-600 bg-surface p-0 text-slate-100 shadow-2xl backdrop:bg-black/80">
      <div className="flex max-h-[85dvh] flex-col gap-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <h3 id={titreId} className="text-xl font-bold">{t('Sommaire')}</h3>
          <button type="button" className="size-11 rounded-lg hover:bg-white/10" onClick={() => dialogue.current?.close()}
            aria-label={t('Fermer le sommaire')}>
            <i className="fas fa-xmark" aria-hidden="true" />
          </button>
        </div>
        <input type="search" className="min-h-11 w-full rounded-lg border border-slate-500 bg-dark px-3 text-base placeholder:text-slate-400"
          value={recherche} onChange={event => setRecherche(event.target.value)} aria-label={t('Numéro ou titre de scène')}
          placeholder={t('Numéro ou titre de scène')} />
        <ol className="min-h-0 space-y-1 overflow-y-auto overscroll-contain p-1.5">
          {liste.map(({ scene, index }) => (
            <li key={scene.id}>
              <button type="button" ref={(plancheReperee ? scene.id === plancheReperee : index === indexActif) ? cible : undefined}
                data-repere={scene.id === plancheReperee ? 'planche-sommaire' : undefined}
                className="flex min-h-14 w-full items-center gap-3 rounded-lg border border-transparent p-2 text-left hover:bg-white/10 aria-[current=page]:border-indigo-300 aria-[current=page]:bg-indigo-500/20"
                aria-label={t('Aller à la planche {0}, {1}', index + 1, scene.title)}
                aria-current={indexActif === index ? 'page' : undefined}
                onClick={() => { dialogue.current?.close(); onAller(index); }}>
                <span className="min-w-6 text-right text-sm tabular-nums text-indigo-200">{index + 1}</span>
                {scene.imageUrl && <img src={scene.imageUrl} className="h-12 w-8 shrink-0 rounded-sm object-contain" alt="" loading="lazy" />}
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {scene.title}
                  {indexActif === index && <span className="block text-sm text-indigo-200">{t('En cours de lecture')}</span>}
                </span>
              </button>
            </li>
          ))}
          {!liste.length && <li role="status">{t('Aucune scène trouvée.')}</li>}
        </ol>
      </div>
    </dialog>
  );
}

interface LectureProps {
  scenes: Scene[];
  indexInitial: number;
  allerAuTexte: boolean;
  onFermer: (index: number) => void;
}

function preferenceLecture(cle: string, initial: number, min: number, max: number) {
  const valeur = Number(lirePreference(cle));
  return valeur >= min && valeur <= max ? valeur : initial;
}

export function LectureContinue({ scenes, indexInitial, allerAuTexte, onFermer }: LectureProps) {
  const dialogue = useRef<HTMLDialogElement>(null);
  const recit = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(indexInitial);
  const [sommaire, setSommaire] = useState(false);
  const [reglages, setReglages] = useState(false);
  const [taille, setTaille] = useState(() => preferenceLecture('characgen_lecture_taille', 18, 16, 32));
  const [interligne, setInterligne] = useState(() => preferenceLecture('characgen_lecture_interligne', 1.7, 1.4, 2.2));
  const repere = useRef<{ scene: HTMLElement; fraction: number } | null>(null);

  const ajuster = (type: 'taille' | 'interligne', valeur: string) => {
    const conteneur = recit.current;
    const scene = conteneur?.children[index] as HTMLElement | undefined;
    if (conteneur && scene?.offsetHeight) {
      repere.current = { scene, fraction: Math.max(0, conteneur.scrollTop - scene.offsetTop) / scene.offsetHeight };
    }
    if (type === 'taille') setTaille(Number(valeur));
    else setInterligne(Number(valeur));
    ecrirePreference('characgen_lecture_' + type, valeur);
  };
  useLayoutEffect(() => {
    if (!repere.current || !recit.current) return;
    const { scene, fraction } = repere.current;
    recit.current.scrollTop = scene.offsetTop + fraction * scene.offsetHeight;
    repere.current = null;
  }, [taille, interligne]);

  const allerA = (rang: number, texte = false) => {
    const conteneur = recit.current;
    const scene = conteneur?.children[rang] as HTMLElement | undefined;
    if (!conteneur || !scene) return;
    const cible = texte ? scene.querySelector('h3') ?? scene : scene;
    conteneur.scrollTop = Math.max(0, cible.offsetTop - 16);
    setIndex(rang);
  };
  useLayoutEffect(() => {
    dialogue.current?.showModal();
    allerA(indexInitial, allerAuTexte);
    recit.current?.focus({ preventScroll: true });
  }, [indexInitial, allerAuTexte]);

  // Le défilement se fait sur une seule surface pour tout le récit. Les images
  // ont une place réservée dès le départ afin que leur chargement ne le décale pas.
  const actualiser = () => {
    const conteneur = recit.current;
    if (!conteneur) return;
    let debut = 0;
    let fin = conteneur.children.length;
    while (debut + 1 < fin) {
      const milieu = Math.floor((debut + fin) / 2);
      if ((conteneur.children[milieu] as HTMLElement).offsetTop <= conteneur.scrollTop + conteneur.clientHeight * 0.2) debut = milieu;
      else fin = milieu;
    }
    setIndex(debut);
  };
  const bouton = 'min-h-11 min-w-11 rounded-lg px-2 text-sm font-medium hover:bg-white/10 aria-expanded:bg-white/15';
  return (
    <dialog ref={dialogue} onCancel={event => event.stopPropagation()}
      onClose={event => { event.stopPropagation(); onFermer(index); }} aria-label={t('Lecture continue')}
      className="m-0 h-dvh max-h-none w-full max-w-none overflow-hidden bg-[#faf7f1] p-0 text-[#251f19]">
      <div className="flex h-full flex-col">
        <header className="max-h-[45dvh] overflow-y-auto bg-surface text-slate-100">
          <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-1 px-2 py-1">
            <button type="button" className={bouton} onClick={() => setSommaire(true)} aria-haspopup="dialog">
              <i className="fas fa-list mr-2" aria-hidden="true" />{t('Sommaire')}
            </button>
            <span className="text-sm tabular-nums text-slate-300">{index + 1} / {scenes.length}</span>
            <div className="flex gap-1">
              <button type="button" className={bouton} aria-label={t('Réglages de lecture')} aria-expanded={reglages}
                onClick={() => setReglages(!reglages)}><span className="font-serif text-lg">Aa</span></button>
              <button type="button" className={bouton} aria-label={t('Retour au feuilletage')} onClick={() => dialogue.current?.close()}>
                <i className="fas fa-xmark" aria-hidden="true" />
              </button>
            </div>
          </div>
          {reglages && (
            <div className="mx-auto grid max-w-3xl gap-2 px-4 pb-3 text-sm sm:grid-cols-2 sm:gap-x-5">
              <label>{t('Taille du texte')} · {taille} px
                <input type="range" min="16" max="32" value={taille} className="block h-8 w-full accent-indigo-300"
                  onChange={event => ajuster('taille', event.target.value)} />
              </label>
              <label>{t('Interligne')} · {interligne}
                <input type="range" min="1.4" max="2.2" step="0.1" value={interligne} className="block h-8 w-full accent-indigo-300"
                  onChange={event => ajuster('interligne', event.target.value)} />
              </label>
              <p className="text-slate-300 sm:col-span-2">{t('Affichage uniquement. Ces réglages ne modifient pas les fichiers exportés.')}</p>
            </div>
          )}
        </header>
        <div ref={recit} onScroll={actualiser} tabIndex={0} role="region" aria-label={t('Texte du livre')}
          className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-[30dvh] focus-visible:outline-offset-[-3px]"
          style={{ fontFamily: '"Literata Variable", Georgia, serif', fontSize: taille, lineHeight: interligne, overflowAnchor: 'none', transitionProperty: 'none' }}>
          {scenes.map((scene, rang) => (
            <article key={scene.id} className="mx-auto max-w-[60ch] border-b border-[#d9cdbf] py-7 text-left [overflow-wrap:anywhere]">
              {scene.imageUrl
                ? <img className="mx-auto mb-6 aspect-[2/3] w-full max-w-[36dvh] object-contain" loading="lazy" src={scene.imageUrl}
                    alt={t('Planche {0}, {1}', rang + 1, scene.title)} />
                : <p className="mb-4 italic">{t('Illustration manquante')}</p>}
              <h3 className="mb-4 font-bold leading-tight" style={{ fontFamily: 'inherit', fontSize: '1.3em' }}>
                {rang + 1}. {scene.title}
              </h3>
              <p className="whitespace-pre-wrap">{scene.originalTextExcerpt?.trim() ? scene.originalTextExcerpt : scene.description}</p>
            </article>
          ))}
        </div>
      </div>
      {sommaire && <SommaireLivre scenes={scenes} indexActif={index}
        onAller={rang => allerA(rang)} onFermer={() => setSommaire(false)} />}
    </dialog>
  );
}
