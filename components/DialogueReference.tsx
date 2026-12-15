import React, { useId, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { t } from '../services/langue';

interface DialogueReferenceProps {
  titre: string;
  fermer: () => void;
  actions?: React.ReactNode;
  enfantsLarges?: boolean;
  children: React.ReactNode;
}

/** Le dialogue reste dans le viewport même si la carte est sous un parent animé. */
export function DialogueReference({ titre, fermer, actions, enfantsLarges, children }: DialogueReferenceProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titreId = useId();
  useLayoutEffect(() => {
    const element = ref.current!;
    const origine = document.activeElement;
    const defilement = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    element.showModal();
    return () => {
      element.close();
      document.documentElement.style.overflow = defilement;
      if (origine instanceof HTMLElement && origine.isConnected) origine.focus({ preventScroll: true });
    };
  }, []);

  // showModal rend le reste de la page inerte. On boucle également avant la barre du navigateur.
  function bouclerTab(event: React.KeyboardEvent<HTMLDialogElement>) {
    if (event.key !== 'Tab') return;
    const choix = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(
      'button:enabled, input:enabled, textarea:enabled, select:enabled, summary, [tabindex="0"]'
    )).filter(c => c.getClientRects().length);
    const cible = event.shiftKey ? choix.at(-1) : choix[0];
    if (cible && document.activeElement === (event.shiftKey ? choix[0] : choix.at(-1))) {
      event.preventDefault();
      cible.focus();
    }
  }

  return createPortal(
    <dialog ref={ref} aria-labelledby={titreId} aria-modal="true"
      onCancel={e => { e.preventDefault(); fermer(); }} onKeyDown={bouclerTab}
      className={'m-auto w-[calc(100%-1rem)] max-h-[calc(100dvh-1rem)] p-0 rounded-2xl bg-surface border border-white/15 text-slate-100 shadow-2xl backdrop:bg-black/80 open:flex flex-col overflow-hidden ' + (enfantsLarges ? 'max-w-6xl' : 'max-w-2xl')}>
      <header className="shrink-0 flex items-center justify-between gap-2 border-b border-white/10 pl-4 pr-2 py-2">
        <h2 id={titreId} className="font-heading text-lg font-bold text-white line-clamp-2 break-words">{titre}</h2>
        <button type="button" className="size-11 shrink-0 rounded-lg text-slate-200 hover:bg-white/10"
          onClick={fermer} aria-label={t('Fermer la fenêtre')}>
          <i className="fas fa-xmark text-xl" aria-hidden="true" />
        </button>
      </header>
      <div className="min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-4 [overflow-wrap:anywhere]">
        {children}
      </div>
      {actions && (
        <footer className="shrink-0 border-t border-white/10 p-3 flex flex-wrap justify-end items-center gap-3">
          {actions}
        </footer>
      )}
    </dialog>, document.body,
  );
}

export const classeChamp = 'block w-full mt-1 rounded-lg border border-white/20 bg-dark p-3 text-base font-normal text-white placeholder:text-slate-400 focus:border-indigo-300 focus:outline-indigo-300';

/** Les textes longs grandissent avec la saisie et à la rotation du téléphone. */
export function ChampLong({ libelle, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { libelle: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const champ = ref.current!;
    let largeur = 0;
    function mesurer() {
      if (!champ.clientWidth) return;
      largeur = champ.clientWidth;
      champ.style.height = 'auto';
      champ.style.height = (champ.scrollHeight + 2) + 'px';
    }
    mesurer();
    const observer = new ResizeObserver(() => {
      if (largeur !== champ.clientWidth) mesurer();
    });
    observer.observe(champ);
    return () => observer.disconnect();
  }, [props.value]);
  return (
    <label className="block text-sm font-medium text-slate-200">
      {libelle}
      <textarea ref={ref} rows={2} {...props} className={classeChamp + ' resize-none overflow-y-hidden'} />
    </label>
  );
}
