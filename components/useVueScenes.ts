import { useLayoutEffect, useRef, useState } from 'react';
import { lirePreference, ecrirePreference } from '../services/dataService';
import type { Scene } from '../types';
import type { Densite, EtatVue } from '../services/vue';

type Ecran = 'sequencier' | 'storyboard';
type Position = {
  projetId?: string;
  recherche: string;
  etat: EtatVue;
  filtre: string;
  selection?: string;
  y: number;
  yListe: number;
};

// La recherche peut contenir du texte du récit. Elle reste en mémoire pour le projet actif.
// La densité est une préférence durable. La scène est mémorisée dans cet onglet seulement.
const dernier: Partial<Record<Ecran, Position>> = {};
export function sceneActive(ecran: Ecran, projetId: string) {
  const etat = dernier[ecran];
  return etat?.projetId === projetId ? etat.selection : undefined;
}

export function useVueScenes<F extends string>(
  ecran: Ecran, scenes: Scene[], projetId?: string, cible?: string,
) {
  const cle = `characgen_densite_${ecran}`;
  const [precedent] = useState(() => {
    const position = dernier[ecran];
    if (!projetId || projetId !== position?.projetId) return;
    if (position.selection && !scenes.some(s => s.id === position.selection)) return;
    return position;
  });
  const [recherche, setRecherche] = useState(precedent?.recherche ?? '');
  const [etat, setEtat] = useState<EtatVue>(precedent?.etat ?? 'tous');
  const [filtre, setFiltre] = useState((precedent?.filtre ?? '') as F | '');
  // Seul le repère de scène survit à un rechargement du même onglet.
  // Les recherches et les extraits ne sont jamais inscrits dans ce repère.
  const marquePage=projetId ? 'characgen-scene:'+ecran+':'+projetId : null;
  const [selection, setSelection] = useState<string|undefined>(() => {
    if (cible || precedent || !marquePage) return cible || precedent?.selection;
    try {
      const id=sessionStorage.getItem(marquePage);
      return scenes.find(s=>s.id===id)?.id;
    } catch { return undefined }
  });
  useLayoutEffect(()=>{
    if(!marquePage) return;
    try {
      if(selection) sessionStorage.setItem(marquePage,selection);
      else sessionStorage.removeItem(marquePage);
    } catch { /* La lecture reste possible même si le stockage est interdit. */ }
  },[marquePage,selection]);
  const [preference, choisir] = useState(() => lirePreference(cle));
  const images = scenes.some(s => s.imageUrl);
  const densite: Densite = preference === 'planches' ? (images ? 'planches' : 'liste')
    : preference === 'liste' || (!preference && ecran === 'sequencier' && scenes.length >= 8) ? 'liste' : 'cartes';
  const setDensite = (valeur: Densite) => {
    choisir(valeur);
    ecrirePreference(cle, valeur);
    setSelection(undefined);
  };
  const yListe = useRef(precedent?.yListe ?? 0);
  useLayoutEffect(() => {
    if (projetId) {
      dernier[ecran] = { projetId, recherche, etat, filtre, selection, y: window.scrollY, yListe: yListe.current };
    }
  }, [projetId, ecran, recherche, etat, filtre, selection]);
  useLayoutEffect(() => {
    const suivre = () => {
      const repere = dernier[ecran];
      if (projetId && repere?.projetId === projetId) repere.y = window.scrollY;
    };
    window.addEventListener('scroll', suivre, { passive: true });
    const frame = requestAnimationFrame(() => {
      if (precedent && !cible) window.scrollTo({ top: precedent.y, behavior: 'instant' });
    });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', suivre);
    };
  }, [projetId, ecran, precedent, cible]);

  function ouvrir(id: string) {
    if (!selection && densite !== 'cartes') yListe.current = window.scrollY;
    setSelection(id);
  }

  function revenir() {
    setSelection(undefined);
    requestAnimationFrame(() => {
      window.scrollTo({ top: yListe.current, behavior: 'instant' });
      const ligne = [...document.querySelectorAll<HTMLButtonElement>('button[data-element]')]
        .find(bouton => bouton.dataset.element === selection);
      ligne?.focus({ preventScroll: true });
      ligne?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    });
  }

  function effacer() {
    setFiltre('');
    setRecherche('');
    setEtat('tous');
  }

  return { recherche, setRecherche, etat, setEtat, densite, setDensite, selection, setSelection, filtre, setFiltre,
    ouvrir, revenir, effacer };
}
