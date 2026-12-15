import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Scene } from '../types';
import { notifier, notifierErreur } from '../services/notifications';
import { libelleFormat } from '../services/formats';
import { aUnePlanche, exportEstVersionTravail, exporterEpub, exporterHtml, exporterPdf, exporterWeb, verifierTextePdf } from '../services/exports';
import Liseur from './Liseur';
import { t } from '../services/langue';
import { calculerBilanScript } from '../services/bilanScript';
import { bilanPdf, pdfPartiel, type PerimetrePdf } from '../services/perimetreRecit';
import { illustrationAValider, planAConfirmer } from '../services/validationIllustration';

interface BookViewerProps {
  scenes: Scene[];
  fullText: string;
  pdf?: PerimetrePdf;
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
const BookViewer: React.FC<BookViewerProps> = ({ scenes, fullText, pdf, titre, onTitreChange, onRestart }) => {
  const completedScenes = scenes.filter(aUnePlanche);
  const sansPlanche = scenes.length - completedScenes.length;
  const bilan = useMemo(() => fullText.trim() ? calculerBilanScript(fullText, scenes) : undefined, [fullText, scenes]);
  const sourceIncomplete = pdfPartiel(pdf) || Boolean(bilan &&
    (bilan.passagesOmis.length || bilan.horsOrdre.length || bilan.sansExtrait.length || bilan.introuvables.length));
  const [selectionAcceptee, setSelectionAcceptee] = useState(false);
  const [travailAccepte, setTravailAccepte] = useState(false);
  const extraitManquant = t("Extrait du manuscrit manquant.");
  const livre = useMemo(() => bilan ? scenes.map(scene => scene.originalTextExcerpt?.trim() ? scene
    : { ...scene, description: extraitManquant }) : scenes, [bilan, scenes, extraitManquant]);
  const bilanSource = (
    <>
      {bilan && <p>{t("Texte du manuscrit retrouvé dans l’ordre · {0} %", bilan.couverture)}</p>}
      {pdf && bilanPdf(pdf).map(ligne => <p key={ligne}>{ligne}</p>)}
      {bilan && bilan.sansExtrait.length > 0 && <p>{t("Scènes sans extrait · {0}", bilan.sansExtrait.join(", "))}</p>}
      {bilan && bilan.horsOrdre.length > 0 && <p>{t("Scènes déplacées ou répétées · {0}", bilan.horsOrdre.join(", "))}</p>}
      {bilan && bilan.introuvables.length > 0 && <p>{t("Extraits absents du manuscrit · scènes {0}", bilan.introuvables.join(", "))}</p>}
      {bilan && bilan.passagesOmis.length > 0 && (
        <details>
          <summary className="cursor-pointer">{t("Passages sans scène dans l’ordre du manuscrit · {0}", bilan.passagesOmis.length)}</summary>
          <ol className="my-2 max-h-44 list-decimal space-y-3 overflow-y-auto pl-6">
            {bilan.passagesOmis.map((passage, i) => <li key={i} className="break-words">{passage}</li>)}
          </ol>
        </details>
      )}
    </>
  );

  // Le liseur reprend l’ordre des exports. Les inversions sont des préférences de lecture.
  const [inversions, setInversions] = useState<Record<string, boolean>>({});

  const imageEnPremier = useCallback((sceneId: string) => !inversions[sceneId], [inversions]);

  const inverser = useCallback((sceneId: string) => {
    setInversions(prev => ({ ...prev, [sceneId]: !prev[sceneId] }));
  }, []);

  const [exportEnCours, setExportEnCours] = useState(false);
  const [exportPartiel, setExportPartiel] = useState(false);
  const [progression, setProgression] = useState(0);
  const [editionTitre, setEditionTitre] = useState(false);
  const [dialogueOuvert, setDialogueOuvert] = useState(false);
  const [controlePdf, setControlePdf] = useState<string[] | 'erreur' | null>(null);
  const dialogueExport = useRef<HTMLDialogElement>(null);
  const titreExportId = useId();
  const perimetreExportId = useId();

  const titreAffiche = titre.trim() || t("Sans titre");
  const partiel = exportPartiel && sansPlanche > 0 && completedScenes.length > 0;
  useEffect(() => {
    if (!dialogueOuvert) return;
    let actif = true;
    setControlePdf(null);
    verifierTextePdf(livre, titre, partiel).then(
      manquants => { if (actif) setControlePdf(manquants); },
      () => { if (actif) setControlePdf('erreur'); },
    );
    return () => { actif = false; };
  }, [dialogueOuvert, livre, titre, partiel]);
  const pdfDisponible = Array.isArray(controlePdf) && !controlePdf.length;
  const selection = partiel ? completedScenes : scenes;
  const planchesARevoir = selection.filter(illustrationAValider).length;
  const plansARevoir = selection.filter(planAConfirmer).length;
  const planchesManquantes = partiel ? 0 : sansPlanche;
  const versionTravail = exportEstVersionTravail(selection);
  const exporterAutorise = (!sourceIncomplete || selectionAcceptee) && (!versionTravail || travailAccepte);
  const libelleScene = (nombre: number) => nombre === 1 ? t("scène") : t("scènes");
  const plurielSansPlanche = sansPlanche === 1 ? '' : 's';

  /** Lance une sortie, et dit a l'utilisateur ce qui s'est passe. */
  const lancerExport = async (
    nom: string,
    action: () => Promise<void>,
    reussite: string
  ) => {
    if (scenes.length === 0 || exportEnCours || !exporterAutorise) return;
    dialogueExport.current?.close();
    setExportEnCours(true);
    setProgression(0);
    try {
      await action();
      notifier(versionTravail ? t("Version de travail téléchargée ({0}).", nom) : reussite);
    } catch (e) {
      notifierErreur(t("Création du {0} impossible.", nom), e);
    } finally {
      setExportEnCours(false);
      setProgression(0);
    }
  };

  const handleDownloadPDF = () =>
    lancerExport('PDF', () => exporterPdf(livre, titre, setProgression, partiel, sourceIncomplete), t("PDF {0}créé au format {1}.", partiel || sourceIncomplete ? t('partiel ') : '', libelleFormat()));

  const handleDownloadLecture = () =>
    lancerExport('PDF', () => exporterPdf(livre, titre, setProgression, partiel, sourceIncomplete, true), t('PDF de lecture téléchargé.'));

  const handleDownloadWeb = () =>
    lancerExport(t("livre Web"), () => exporterWeb(livre, titre, partiel, sourceIncomplete), t("Archive Web {0}téléchargée. Ouvrez livre.html dans le dossier.", partiel || sourceIncomplete ? t('partielle ') : ''));

  const handleDownloadHtml = () =>
    lancerExport(t("livre Web"), () => exporterHtml(livre, titre, partiel, sourceIncomplete), t('Livre HTML téléchargé. Ouvre-le dans ton navigateur.'));

  const handleDownloadEpub = () =>
    lancerExport('EPUB', () => exporterEpub(livre, titre, partiel, sourceIncomplete), t("EPUB {0}téléchargé, prêt pour une liseuse.", partiel || sourceIncomplete ? t('partiel ') : ''));

  const sorties = [
    { nom: t('Lecture PDF'), description: t('Pages étroites. Illustration pleine page et texte paginé.'), icone: 'fa-book-open', lancer: handleDownloadLecture, pdf: true },
    { nom: 'HTML', description: t('Téléphone et ordinateur · un fichier à ouvrir directement dans le navigateur.'), icone: 'fa-file-code', lancer: handleDownloadHtml },
    { nom: 'PDF', description: t('Impression recto verso · doubles pages au format {0}.', libelleFormat()), icone: 'fa-file-pdf', lancer: handleDownloadPDF, pdf: true },
    { nom: 'EPUB', description: t('Pages de taille fixe pour une liseuse compatible.'), icone: 'fa-tablet-screen-button', lancer: handleDownloadEpub },
    { nom: 'Web ZIP', description: t('Page HTML et images dans un dossier à décompresser.'), icone: 'fa-file-zipper', lancer: handleDownloadWeb },
  ];

  if (scenes.length === 0) {
    return (
      <div className="text-center text-slate-300 mt-20">
        <i className="fas fa-book-open text-4xl mb-4 opacity-30" aria-hidden="true"></i>
        <p className="text-lg">{t("Le livre est vide.")}</p>
        <p className="text-sm text-slate-400 mt-2">{t("Générez d'abord le storyboard pour voir les planches ici.")}</p>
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
              placeholder={t("Titre du livre")}
              aria-label={t("Titre du livre")}
              className="text-2xl font-heading font-bold bg-dark/50 border border-primary/50 rounded-lg px-3 py-1.5 text-white focus:outline-none focus:ring-2 focus:ring-primary w-full max-w-md"
            />
          ) : (
            <h2 className="text-2xl font-heading font-bold text-white">
              <button
                type="button"
                onClick={() => setEditionTitre(true)}
                className="group flex max-w-full items-center gap-2 text-left"
                title={t("Modifier le titre du livre")}
              >
                <span className="min-w-0 [overflow-wrap:anywhere]">{titreAffiche}</span>
                <i className="fas fa-pen shrink-0 text-xs text-slate-400 group-hover:text-primary transition" aria-hidden="true"></i>
              </button>
            </h2>
          )}
          <p className="text-slate-400 text-sm mt-1">
            {completedScenes.length}{" " + t("planche")}{completedScenes.length > 1 ? 's' : ''}{" " + t("· livre au format")}{' '}
            {libelleFormat()}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button onClick={onRestart} className="px-4 py-2.5 min-h-[44px] bg-transparent border border-white/10 hover:bg-white/5 text-slate-300 rounded-lg text-sm font-medium transition">
            {t("Nouveau projet")}
          </button>

          <div className="action-fixe-mobile">
            <button
              type="button"
              onClick={() => {
                setExportPartiel(false);
                setSelectionAcceptee(false);
                setTravailAccepte(false);
                setControlePdf(null);
                setDialogueOuvert(true);
                dialogueExport.current?.showModal();
              }}
              aria-haspopup="dialog"
              disabled={exportEnCours}
              className="min-h-11 rounded-lg bg-primary-hover px-5 py-2.5 text-sm font-bold text-white shadow-lg shadow-primary/20 transition hover:bg-indigo-700 disabled:cursor-wait disabled:opacity-75"
            >
              <i className={`fas mr-2 ${exportEnCours ? 'fa-circle-notch fa-spin' : 'fa-download'}`} aria-hidden="true"></i>
              {exportEnCours ? (progression > 0 ? t("Export en cours · {0} %", progression) : t("Export en cours")) : t("Exporter le livre")}
            </button>
            <span className="sr-only" role="status">{exportEnCours ? t("Préparation du livre en cours.") : ''}</span>
          </div>
        </div>
      </div>

      <dialog ref={dialogueExport} onClose={event => { if (!event.currentTarget.open) setDialogueOuvert(false); }}
        aria-labelledby={titreExportId} aria-describedby={perimetreExportId}
        className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-auto rounded-xl border border-slate-600 bg-surface p-4 text-slate-200 shadow-2xl backdrop:bg-black/80">
        <form method="dialog" className="mb-2 flex items-center justify-between gap-3">
          <h3 id={titreExportId} className="text-xl font-heading font-bold text-white">{t("Exporter le livre")}</h3>
          <button type="submit" className="grid size-11 shrink-0 place-items-center rounded-lg text-slate-300 hover:bg-white/10" aria-label={t("Fermer les formats d’export")}>
            <i className="fas fa-xmark" aria-hidden="true"></i>
          </button>
        </form>
        <p id={perimetreExportId} className="mb-3 text-sm text-slate-300">
          {t(completedScenes.length === 1 ? "{0} scène illustrée sur {1}" : "{0} scènes illustrées sur {1}", completedScenes.length, scenes.length)}.
          {' '}{sansPlanche} {libelleScene(sansPlanche)}{" " + t("sans planche.")}
        </p>
        {sourceIncomplete && (
          <div className="mb-4 space-y-2 rounded-lg border border-amber-300/30 p-3 text-sm text-amber-100">
            {bilanSource}
            <label className="flex min-h-11 items-center gap-3">
              <input type="checkbox" checked={selectionAcceptee} onChange={event => setSelectionAcceptee(event.target.checked)} />
              {t("Exporter cette sélection de scènes en tant que livre partiel")}
            </label>
          </div>
        )}
        {sansPlanche > 0 && completedScenes.length > 0 ? (
          <fieldset className="mb-4 space-y-2">
            <legend className="mb-2 text-sm font-semibold text-white">{t("Scènes à exporter")}</legend>
            <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-white/10 px-3 py-2 hover:bg-white/5 has-[:checked]:border-indigo-400">
              <input type="radio" name={perimetreExportId} checked={!partiel}
                onChange={() => { setExportPartiel(false); setTravailAccepte(false); setControlePdf(null); }}
                className="mt-1 shrink-0 accent-indigo-500" />
              <span>
                <span className="block text-sm font-semibold text-white">{sourceIncomplete ? t("Toutes les scènes disponibles") : t("Récit complet")}</span>
                <span className="block text-xs leading-snug text-slate-300">
                  {scenes.length} {libelleScene(scenes.length)}{" " + t("incluses. Un emplacement pour chaque planche manquante.")}
                </span>
              </span>
            </label>
            <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-white/10 px-3 py-2 hover:bg-white/5 has-[:checked]:border-indigo-400">
              <input type="radio" name={perimetreExportId} checked={partiel}
                onChange={() => { setExportPartiel(true); setTravailAccepte(false); setControlePdf(null); }}
                className="mt-1 shrink-0 accent-indigo-500" />
              <span>
                <span className="block text-sm font-semibold text-white">{t("Scènes illustrées uniquement · Export partiel")}</span>
                <span className="block text-xs leading-snug text-slate-300">
                  {completedScenes.length} {libelleScene(completedScenes.length)}{" " + t("incluse")}{completedScenes.length === 1 ? '' : 's'}.
                  {' '}{sansPlanche} {libelleScene(sansPlanche)}{" " + t("exclue")}{plurielSansPlanche}{t(", texte compris.")}
                </span>
              </span>
            </label>
          </fieldset>
        ) : (
          <p className="mb-4 text-sm text-slate-300">
            {t("Toutes les scènes seront incluses.")}
            {sansPlanche > 0 && t(" Un emplacement sera réservé pour chaque planche manquante.")}
          </p>
        )}
        {versionTravail && (
          <div className="mb-4 space-y-2 rounded-lg border border-amber-300/30 p-3 text-sm text-amber-100">
            {planchesManquantes > 0 && <p>{t("Illustrations manquantes · {0}", planchesManquantes)}</p>}
            {planchesARevoir > 0 && <p>{t("Illustrations à revoir · {0}", planchesARevoir)}</p>}
            {plansARevoir > 0 && <p>{t("Scènes à vérifier dans le Script · {0}", plansARevoir)}</p>}
            <label className="flex min-h-11 items-center gap-3">
              <input type="checkbox" checked={travailAccepte} onChange={event => setTravailAccepte(event.target.checked)} />
              {planchesManquantes > 0 ? t("Exporter une version de travail") : t("Exporter une version de travail avec les scènes à vérifier")}
            </label>
          </div>
        )}
        <ul className="space-y-2" aria-label={t("Formats de téléchargement")}>
          {sorties.map(sortie => (
            <li key={sortie.nom}>
              <button type="button" onClick={sortie.lancer} disabled={!exporterAutorise || (sortie.pdf && !pdfDisponible)}
                className="flex min-h-14 w-full items-center gap-3 rounded-lg border border-white/10 px-3 py-2.5 text-left hover:bg-white/5 disabled:opacity-50">
                <i className={`fas ${sortie.icone} w-5 shrink-0 text-center text-indigo-300`} aria-hidden="true"></i>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-white">{sortie.nom}</span>
                  <span className="block text-xs leading-snug text-slate-300">{sortie.description}</span>
                </span>
                <i className="fas fa-download text-slate-400" aria-hidden="true"></i>
              </button>
              {sortie.nom === 'PDF' && !pdfDisponible && (
                <p className="mt-1 px-2 text-xs text-amber-100" role="status">
                  {controlePdf === 'erreur' ? t("La police du livre PDF n’a pas pu être chargée.")
                    : controlePdf ? t("Caractères absents de la police PDF · {0}. Choisissez EPUB ou Web.", controlePdf.slice(0, 10).join(' '))
                    : t("Vérification des caractères du PDF…")}
                </p>
              )}
            </li>
          ))}
        </ul>
      </dialog>

      {/* --- Le liseur --------------------------------------------------- */}

      {sourceIncomplete && <div className="mx-auto mb-4 max-w-5xl space-y-1 px-4 text-sm text-amber-100">{bilanSource}</div>}
      <Liseur
          scenes={livre}
          titre={titreAffiche}
          imageEnPremier={imageEnPremier}
          onInverser={inverser}
      />
    </div>
  );
};

export default BookViewer;
