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
  onTitreChange?: (titre: string) => void;
  /** Le livre revient directement à la scène concernée par une réserve. */
  onRevoirScene?: (sceneId: string, destination: 'script' | 'storyboard') => void;
  ouvrirExport?: boolean;
  onExportOuvert?: () => void;
}

/** Le liseur et les cinq sorties du livre. Les fichiers sont composés dans services/exports.ts. */
const BookViewer: React.FC<BookViewerProps> = ({
  scenes, fullText, pdf, titre, onTitreChange, onRevoirScene, ouvrirExport, onExportOuvert,
}) => {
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
  const ouvrirDialogue = useCallback(() => {
    const dialogue = dialogueExport.current;
    if (!dialogue || dialogue.open) return;
    setExportPartiel(false);
    setSelectionAcceptee(false);
    setTravailAccepte(false);
    setControlePdf(null);
    setDialogueOuvert(true);
    dialogue.showModal();
    dialogue.scrollTop = 0;
  }, []);

  useEffect(() => {
    if (ouvrirExport && dialogueExport.current && !dialogueExport.current.open) {
      ouvrirDialogue();
      onExportOuvert?.();
    }
  }, [ouvrirExport, ouvrirDialogue, onExportOuvert, scenes.length]);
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
  const exemple = livre.find(aUnePlanche) ?? livre[0];
  const avertissementsTexte = new Set([...(bilan?.sansExtrait ?? []), ...(bilan?.introuvables ?? []), ...(bilan?.horsOrdre ?? [])]);
  function liensVersScenes(destination: 'script' | 'storyboard', condition: (scene: Scene, numero: number) => boolean) {
    if (!onRevoirScene) return null;
    const correspondances = scenes.map((scene, i) => ({ scene, numero: i + 1 })).filter(({ scene, numero }) => condition(scene, numero));
    if (!correspondances.length) return null;
    return (
      <ul className="max-h-40 divide-y divide-amber-200/20 overflow-y-auto overscroll-contain">
        {correspondances.map(({ scene, numero }) => (
          <li key={scene.id}>
            <button type="button" className="min-h-11 w-full py-2 text-left font-semibold underline underline-offset-4 [overflow-wrap:anywhere]"
              onClick={() => { dialogueExport.current?.close(); onRevoirScene(scene.id, destination); }}>
              {t(destination === 'script' ? 'Revoir le texte de la scène {0} · {1}' : 'Revoir la scène {0} · {1}', numero, scene.title)}
            </button>
          </li>
        ))}
      </ul>
    );
  }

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
    { usage: t('Lire à l’écran'), nom: t('Lecture PDF'), description: t('Un fichier PDF · 108 × 176 mm · lecture page par page sur téléphone ou ordinateur.'), icone: 'fa-book-open', lancer: handleDownloadLecture, pdf: true },
    { nom: 'HTML', description: t('Un fichier autonome · pages au ratio 2:3 · navigateur sur téléphone ou ordinateur.'), icone: 'fa-file-code', lancer: handleDownloadHtml },
    { usage: t('Imprimer'), nom: 'PDF', description: t('Un fichier PDF · 160 × 240 mm · impression recto verso, pages en regard.'), icone: 'fa-file-pdf', lancer: handleDownloadPDF, pdf: true },
    { usage: t('Lire sur liseuse'), nom: 'EPUB', description: t('Un fichier EPUB 3 · pages de 480 × 720 px · liseuse compatible avec la mise en page fixe.'), icone: 'fa-tablet-screen-button', lancer: handleDownloadEpub },
    { usage: t('Distribuer sur le Web'), nom: 'Web ZIP', description: t('Une archive à décompresser · une page HTML au ratio 2:3 et ses images séparées ({0}).', completedScenes.length), icone: 'fa-file-zipper', lancer: handleDownloadWeb },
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

      <div className="flex flex-col lg:flex-row justify-between lg:items-end gap-2 lg:gap-5 mb-3 lg:mb-6 print:hidden max-w-5xl mx-auto">
        <div className="min-w-0">
          {!onTitreChange ? (
            <h2 className="text-2xl font-heading font-bold text-white">{titreAffiche}</h2>
          ) : editionTitre ? (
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
          <p className="text-slate-300 text-sm mt-1">
            {t(completedScenes.length === 1 ? '{0} planche' : '{0} planches', completedScenes.length)} · 16 × 24 cm
          </p>
        </div>

        <div>
          <button
            type="button"
            data-repere="export-livre"
            onClick={ouvrirDialogue}
            aria-haspopup="dialog"
            disabled={exportEnCours}
            className="action-principale min-h-11 rounded-lg bg-primary-hover px-5 py-2.5 text-sm font-bold text-white shadow-lg shadow-primary/20 transition hover:bg-indigo-700 disabled:cursor-wait disabled:opacity-75"
          >
            <i className={`fas mr-2 ${exportEnCours ? 'fa-circle-notch fa-spin' : 'fa-download'}`} aria-hidden="true"></i>
            {exportEnCours ? (progression > 0 ? t("Export en cours · {0} %", progression) : t("Export en cours")) : t("Exporter le livre")}
          </button>
          <span className="sr-only" role="status">{exportEnCours ? t("Préparation du livre en cours.") : ''}</span>
        </div>
      </div>

      <dialog ref={dialogueExport} onClose={event => { if (!event.currentTarget.open) setDialogueOuvert(false); }}
        aria-labelledby={titreExportId} aria-describedby={perimetreExportId}
        className="m-auto max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-3xl overflow-auto overscroll-contain rounded-xl border border-slate-600 bg-surface px-4 pb-4 text-slate-200 shadow-2xl backdrop:bg-black/80">
        <form method="dialog" className="sticky top-0 z-10 mb-3 flex items-center justify-between gap-3 border-b border-white/10 bg-surface py-2">
          <h3 id={titreExportId} className="text-xl font-heading font-bold text-white">{t("Exporter le livre")}</h3>
          <button type="submit" className="grid size-11 shrink-0 place-items-center rounded-lg text-slate-300 hover:bg-white/10" aria-label={t("Fermer les formats d’export")}>
            <i className="fas fa-xmark" aria-hidden="true"></i>
          </button>
        </form>
        <div className="grid gap-3 md:grid-cols-2 md:gap-6">
          <div className="min-w-0">
            <p id={perimetreExportId} className="mb-3 text-sm text-slate-300">
              {t(completedScenes.length === 1 ? "{0} scène illustrée sur {1}" : "{0} scènes illustrées sur {1}", completedScenes.length, scenes.length)}.
              {sansPlanche > 0 && <> {sansPlanche} {libelleScene(sansPlanche)}{" " + t("sans planche.")}</>}
            </p>
            {sourceIncomplete && (
              <div className="mb-4 space-y-2 rounded-lg border border-amber-300/30 p-3 text-sm text-amber-100">
                {bilanSource}
                {liensVersScenes('script', (_, numero) => avertissementsTexte.has(numero))}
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
                      {t(completedScenes.length === 1 ? '{0} scène incluse.' : '{0} scènes incluses.', completedScenes.length)}
                      {' '}{t(sansPlanche === 1 ? '{0} scène exclue, texte compris.' : '{0} scènes exclues, texte compris.', sansPlanche)}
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
                {liensVersScenes('storyboard', scene => (!partiel && !aUnePlanche(scene)) || illustrationAValider(scene))}
                {plansARevoir > 0 && <p>{t("Découpage à vérifier · {0}", plansARevoir)}</p>}
                {liensVersScenes('script', scene => (!partiel || aUnePlanche(scene)) && planAConfirmer(scene))}
                <label className="flex min-h-11 items-center gap-3">
                  <input type="checkbox" checked={travailAccepte} onChange={event => setTravailAccepte(event.target.checked)} />
                  {planchesManquantes > 0 ? t("Exporter une version de travail") : t("Exporter une version de travail avec les scènes à vérifier")}
                </label>
              </div>
            )}
            <figure className="space-y-2 rounded-lg border border-slate-600 p-3 text-sm">
              <figcaption className="font-semibold">{t('Aperçu indicatif · {0} sur {1} scènes', selection.length, scenes.length)}</figcaption>
              <div className="flex items-center gap-3 rounded bg-[#faf7f1] p-2 text-[#251f19]">
                {aUnePlanche(exemple)
                  ? <img src={exemple.imageUrl} className="aspect-[2/3] w-1/3 shrink-0 object-contain" alt={exemple.title} />
                  : <i className="fas fa-image text-2xl" aria-hidden="true" />}
                <div className="min-w-0 [overflow-wrap:anywhere]">
                  <strong className="line-clamp-2">{exemple.title}</strong>
                  <p className="mt-1 line-clamp-4 font-serif">{exemple.originalTextExcerpt?.trim() || exemple.description}</p>
                </div>
              </div>
              <p className="text-slate-300">{t('À l’export, l’image précède le texte. La pagination varie selon le format.')}</p>
            </figure>
          </div>
          <ul className="min-w-0 space-y-2" aria-label={t("Formats de téléchargement")}>
            {sorties.map(sortie => (
              <li key={sortie.nom}>
                {sortie.usage && <h4 className="mb-1 text-base font-semibold text-indigo-200">{sortie.usage}</h4>}
                <button type="button" onClick={sortie.lancer} disabled={!exporterAutorise || (sortie.pdf && !pdfDisponible)}
                  className="flex min-h-14 w-full items-center gap-3 rounded-lg border border-white/20 px-3 py-2 text-left enabled:hover:bg-white/5 disabled:cursor-not-allowed disabled:border-dashed">
                  <i className={`fas ${sortie.icone} w-5 shrink-0 text-center text-indigo-300`} aria-hidden="true"></i>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-white">{sortie.nom}</span>
                    <span className="block text-sm leading-snug text-slate-300">{sortie.description}</span>
                  </span>
                  <i className={`fas ${!exporterAutorise || (sortie.pdf && !pdfDisponible) ? 'fa-lock' : 'fa-download'} text-slate-400`} aria-hidden="true"></i>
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
        </div>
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
