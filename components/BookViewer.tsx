import React, { useCallback, useState } from 'react';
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
  const [autresSorties, setAutresSorties] = useState(false);

  const titreAffiche = titre.trim() || "Sans titre";

  /** Lance une sortie, et dit a l'utilisateur ce qui s'est passe. */
  const lancerExport = async (
    nom: string,
    action: () => Promise<void>,
    reussite: string
  ) => {
    if (completedScenes.length === 0 || exportEnCours) return;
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
    <div className="w-full animate-fade-in pb-16">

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

        <div className="relative flex flex-wrap items-center gap-2">
          <button onClick={onRestart} className="px-4 py-2.5 min-h-[44px] bg-transparent border border-white/10 hover:bg-white/5 text-slate-300 rounded-lg text-sm font-medium transition">
            Nouveau projet
          </button>

          <button
            onClick={handleDownloadPDF}
            disabled={exportEnCours}
            className="px-5 py-2.5 min-h-[44px] bg-primary hover:bg-primary-hover text-white rounded-lg text-sm font-bold shadow-lg shadow-primary/20 flex items-center gap-2 transition disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {exportEnCours
              ? <><i className="fas fa-circle-notch fa-spin" aria-hidden="true"></i> {progression > 0 ? `${progression}%` : 'Préparation'}</>
              : <><i className="fas fa-file-pdf" aria-hidden="true"></i> Télécharger en PDF</>}
          </button>

          <div className="lg:relative">
            <button
              onClick={() => setAutresSorties(o => !o)}
              aria-expanded={autresSorties}
              className="w-11 h-11 flex items-center justify-center bg-transparent border border-white/10 hover:bg-white/5 text-slate-300 rounded-lg transition"
              aria-label="Autres façons de sortir le livre"
            >
              <i className="fas fa-ellipsis" aria-hidden="true"></i>
            </button>

            {autresSorties && (
              <div className="absolute right-0 top-full mt-2 z-40 w-64 max-w-full lg:max-w-none bg-surface border border-white/10 rounded-xl shadow-2xl p-1.5 animate-fade-in">
                <button
                  onClick={() => { setAutresSorties(false); handleDownloadEpub(); }}
                  disabled={exportEnCours}
                  className="w-full text-left px-3 py-2.5 rounded-lg hover:bg-white/5 transition flex items-start gap-3 disabled:opacity-60"
                >
                  <i className="fas fa-tablet-screen-button text-slate-400 mt-1 w-4 text-center" aria-hidden="true"></i>
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-white">EPUB, pour liseuse</span>
                    <span className="block text-[11px] text-slate-400 leading-snug">Le texte s'adapte à l'écran de la liseuse.</span>
                  </span>
                </button>
                <button
                  onClick={() => { setAutresSorties(false); handleDownloadWeb(); }}
                  disabled={exportEnCours}
                  className="w-full text-left px-3 py-2.5 rounded-lg hover:bg-white/5 transition flex items-start gap-3 disabled:opacity-60"
                >
                  <i className="fas fa-file-code text-slate-400 mt-1 w-4 text-center" aria-hidden="true"></i>
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-white">Page Web</span>
                    <span className="block text-[11px] text-slate-400 leading-snug">Archive ZIP, images à part, lisible hors connexion.</span>
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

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
