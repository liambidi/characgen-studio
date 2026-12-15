import { useEffect, useId, useRef } from 'react';
import { lireTypeAcces, ouvrirAccesGemini } from '../services/accesGemini';
import { t } from '../services/langue';
import { bilanPdf, type PerimetrePdf } from '../services/perimetreRecit';

interface LectureDocumentProps {
  titre: string;
  texte: string;
  pdf?: PerimetrePdf;
  onFermer: () => void;
  avantAnalyse?: { acces: string; lancer: () => void };
}

export default function LectureDocument({ titre, texte, pdf, onFermer, avantAnalyse }: LectureDocumentProps) {
  const acces = lireTypeAcces();
  const mots = texte.match(/\S+/gu)?.length ?? 0;
  const dialogue = useRef<HTMLDialogElement>(null);
  const titreId = useId();

  useEffect(() => {
    const element = dialogue.current;
    element?.showModal();
    return () => { element?.close(); };
  }, []);

  const fermer = () => {
    dialogue.current?.close();
    onFermer();
  };

  return (
    <dialog
      ref={dialogue}
      aria-labelledby={titreId}
      onCancel={(event) => { event.preventDefault(); fermer(); }}
      className="m-auto w-[calc(100%-1.5rem)] max-w-3xl max-h-[85dvh] flex-col overflow-hidden rounded-2xl border border-white/15 bg-surface p-0 text-slate-100 shadow-2xl open:flex backdrop:bg-black/80"
    >
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 px-4 py-2 sm:px-6">
        <h2 id={titreId} className="min-w-0 break-words font-heading text-lg font-semibold sm:text-xl">
          {titre.trim() || t("Document importé")}
        </h2>
        <button
          type="button"
          onClick={fermer}
          aria-label={t("Fermer la lecture")}
          className="grid size-11 shrink-0 place-items-center rounded-lg text-slate-300 transition hover:bg-white/10 hover:text-white"
        >
          <i className="fas fa-xmark" aria-hidden="true"></i>
        </button>
      </header>
      {pdf && (
        <ul className="max-h-[20dvh] shrink-0 space-y-1 overflow-y-auto border-b border-white/10 px-4 py-2 text-sm text-amber-100 sm:px-6">
          {bilanPdf(pdf).map(ligne => <li key={ligne}>{ligne}</li>)}
        </ul>
      )}
      <article
        aria-label={t("Texte du document")}
        tabIndex={0}
        className="min-h-[15dvh] overflow-y-auto overscroll-contain focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
      >
        <div className="mx-auto max-w-[65ch] whitespace-pre-wrap break-words px-5 py-5 font-['Literata_Variable',Georgia,serif] text-base leading-[1.8] sm:px-8 sm:py-7 sm:text-lg">
          {texte}
        </div>
      </article>
      {avantAnalyse && (
        <footer className="flex max-h-[34dvh] overflow-auto shrink-0 flex-wrap items-center justify-between gap-3 border-t border-white/10 px-4 py-3 sm:px-6">
          <div className="text-sm text-slate-300">
            <p>{t(mots === 1 ? "{0} mot" : "{0} mots", mots)} · {avantAnalyse.acces}</p>
            {acces && <p>{t("Le texte affiché sera transmis pour l’inventaire des personnages et des lieux.")} {acces === 'openai' || acces === 'proprietaire'
              ? t("Utilisation de l’accès fourni par le service.") : t("La tarification de la clé sélectionnée s’applique.")}</p>}
            <details><summary className="cursor-pointer">{t("Détails techniques")}</summary>
              {t("{0} caractères · {1} octets de texte", texte.length.toLocaleString(), new Blob([texte]).size.toLocaleString())}
            </details>
          </div>
          <button type="button" className="action-principale"
            onClick={() => {
              if (!lireTypeAcces()) { ouvrirAccesGemini(); return; }
              fermer();
              avantAnalyse.lancer();
            }}>{acces ? t("Lancer l’analyse") : t("Configurer l’accès IA")}</button>
        </footer>
      )}
    </dialog>
  );
}
