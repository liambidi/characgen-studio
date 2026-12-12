import React, { useCallback, useId, useRef, useState } from 'react';
import { Scene } from '../types';
import { notifier, notifierErreur } from '../services/notifications';
import { libelleFormat } from '../services/formats';
import { exporterEpub, exporterPdf, exporterWeb } from '../services/exports';
import Liseur from './Liseur';

interface BookViewerProps {
  scenes: Scene[];
  titre: string;
  onTitreChange: (titre: string) => void;
  onRestart: () => void;
}

/**
 * L'etape Livre : le liseur, et les trois sorties du livre fini.
 *
 * Le livre a un seul format depuis le 2026-12-10, 16 x 24 cm. Ce qui se choisit
 * ici, c'est la forme de sortie : PDF, Web ou EPUB. Le code de chaque sortie
 * est dans `services/exports.ts`. Le bouton Imprimer a ete retire le meme jour :
 * le PDF fait le meme travail, au bon format.
 */
const BookViewer: React.FC<BookViewerProps> = ({ scenes, titre, onTitreChange, onRestart }) => {
  const completedScenes = scenes.filter(s => s.status === 'completed' && s.imageUrl);

  /*
    Mise en page alternée et stable : elle ne doit pas changer entre deux rendus.
    Seules les inversions demandées à la main sont mémorisées ; l'alternance de
    départ se déduit du rang de la planche. L'ancienne version figeait la liste
    au montage : une scène illustrée après coup n'y figurait pas et repassait
    toutes les suivantes de l'autre côté.

    Dans le liseur, « en premier » veut dire à gauche de la double page.
  */
  const [inversions, setInversions] = useState<Record<string, boolean>>({});

  const imageEnPremier = useCallback(
    (sceneId: string, index: number): boolean => {
      const parDefaut = index % 2 === 0;
      return inversions[sceneId] ? !parDefaut : parDefaut;
    },
    [inversions]
  );

  const inverser = useCallback((sceneId: string) => {
    setInversions(prev => ({ ...prev, [sceneId]: !prev[sceneId] }));
  }, []);

  const [exportEnCours, setExportEnCours] = useState(false);
  const [progression, setProgression] = useState(0);
  const [editionTitre, setEditionTitre] = useState(false);
  const dialogueExport = useRef<HTMLDialogElement>(null);
  const titreExportId = useId();

  const titreAffiche = titre.trim() || "Sans titre";

  /** Lance une sortie, et dit a l'utilisateur ce qui s'est passe. */
  const lancerExport = async (
    nom: string,
    action: () => Promise<void>,
    reussite: string
  ) => {
    if (completedScenes.length === 0 || exportEnCours) return;
    dialogueExport.current?.close();
    setExportEnCours(true);
    setProgression(0);
    try {
      await action();
      notifier(reussite);
    } catch (e) {
      notifierErreur(`Création du ${nom} impossible.`, e);
    } finally {
      setExportEnCours(false);
      setProgression(0);
    }
  };

  const handleDownloadPDF = () =>
    lancerExport('PDF', () => exporterPdf(completedScenes, titre, setProgression), `PDF créé au format ${libelleFormat()}.`);

  const handleDownloadWeb = () =>
    lancerExport('livre Web', () => exporterWeb(completedScenes, titre), 'Archive Web téléchargée. Ouvrez livre.html dans le dossier.');

  const handleDownloadEpub = () =>
    lancerExport('EPUB', () => exporterEpub(completedScenes, titre), 'EPUB téléchargé, prêt pour une liseuse.');

  const sorties = [
    { nom: 'PDF', description: `Mise en page fixe au format ${libelleFormat()}.`, icone: 'fa-file-pdf', lancer: handleDownloadPDF },
    { nom: 'EPUB', description: 'Le texte s’adapte à l’écran de la liseuse.', icone: 'fa-tablet-screen-button', lancer: handleDownloadEpub },
    { nom: 'Web', description: 'Archive ZIP avec une page HTML lisible hors connexion.', icone: 'fa-file-code', lancer: handleDownloadWeb },
  ];

  if (completedScenes.length === 0) {
    return (
      <div className="text-center text-slate-300 mt-20">
        <i className="fas fa-book-open text-4xl mb-4 opacity-30" aria-hidden="true"></i>
        <p className="text-lg">Le livre est vide.</p>
        <p className="text-sm text-slate-400 mt-2">Générez d'abord le storyboard pour voir les planches ici.</p>
      </div>
    );
  }

  return (
    <div className="w-full pb-16">

      {/* --- En-tête ---------------------------------------------------- */}

      <div className="flex flex-col lg:flex-row justify-between lg:items-end gap-5 mb-6 print:hidden max-w-5xl mx-auto px-4">
        <div className="min-w-0">
          {editionTitre ? (
            <input
              autoFocus
              value={titre}
              onChange={(e) => onTitreChange(e.target.value)}
              onBlur={() => setEditionTitre(false)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') setEditionTitre(false); }}
              placeholder="Titre du livre"
              aria-label="Titre du livre"
              className="text-2xl font-heading font-bold bg-dark/50 border border-primary/50 rounded-lg px-3 py-1.5 text-white focus:outline-none focus:ring-2 focus:ring-primary w-full max-w-md"
            />
          ) : (
            <h2 className="text-2xl font-heading font-bold text-white">
              <button
                type="button"
                onClick={() => setEditionTitre(true)}
                className="group flex max-w-full items-center gap-2 text-left"
                title="Modifier le titre du livre"
              >
                <span className="min-w-0 [overflow-wrap:anywhere]">{titreAffiche}</span>
                <i className="fas fa-pen shrink-0 text-xs text-slate-400 group-hover:text-primary transition" aria-hidden="true"></i>
              </button>
            </h2>
          )}
          <p className="text-slate-400 text-sm mt-1">
            {completedScenes.length} planche{completedScenes.length > 1 ? 's' : ''} · livre au format{' '}
            {libelleFormat()}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button onClick={onRestart} className="px-4 py-2.5 min-h-[44px] bg-transparent border border-white/10 hover:bg-white/5 text-slate-300 rounded-lg text-sm font-medium transition">
            Nouveau projet
          </button>

          <div className="action-fixe-mobile">
            <button
              type="button"
              onClick={() => dialogueExport.current?.showModal()}
              aria-haspopup="dialog"
              disabled={exportEnCours}
              className="min-h-11 rounded-lg bg-primary-hover px-5 py-2.5 text-sm font-bold text-white shadow-lg shadow-primary/20 transition hover:bg-indigo-700 disabled:cursor-wait disabled:opacity-75"
            >
              <i className={`fas mr-2 ${exportEnCours ? 'fa-circle-notch fa-spin' : 'fa-download'}`} aria-hidden="true"></i>
              {exportEnCours ? (progression > 0 ? `Export en cours · ${progression} %` : 'Export en cours') : 'Exporter le livre'}
            </button>
            <span className="sr-only" role="status">{exportEnCours ? 'Préparation du livre en cours.' : ''}</span>
          </div>
        </div>
      </div>

      <dialog ref={dialogueExport} aria-labelledby={titreExportId}
        className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-auto rounded-xl border border-slate-600 bg-surface p-4 text-slate-200 shadow-2xl backdrop:bg-black/80">
        <form method="dialog" className="mb-2 flex items-center justify-between gap-3">
          <h3 id={titreExportId} className="text-xl font-heading font-bold text-white">Exporter le livre</h3>
          <button type="submit" className="grid size-11 shrink-0 place-items-center rounded-lg text-slate-300 hover:bg-white/10" aria-label="Fermer les formats d’export">
            <i className="fas fa-xmark" aria-hidden="true"></i>
          </button>
        </form>
        <ul className="space-y-2">
          {sorties.map(sortie => (
            <li key={sortie.nom}>
              <button type="button" onClick={sortie.lancer}
                className="flex min-h-14 w-full items-center gap-3 rounded-lg border border-white/10 px-3 py-2.5 text-left hover:bg-white/5">
                <i className={`fas ${sortie.icone} w-5 shrink-0 text-center text-indigo-300`} aria-hidden="true"></i>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-white">{sortie.nom}</span>
                  <span className="block text-xs leading-snug text-slate-300">{sortie.description}</span>
                </span>
                <i className="fas fa-download text-slate-400" aria-hidden="true"></i>
              </button>
            </li>
          ))}
        </ul>
      </dialog>

      {/* --- Le liseur --------------------------------------------------- */}

      <Liseur
        scenes={completedScenes}
        titre={titreAffiche}
        imageEnPremier={imageEnPremier}
        onInverser={inverser}
      />
    </div>
  );
};

export default BookViewer;
