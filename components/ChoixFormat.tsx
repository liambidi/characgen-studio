import React from 'react';
import { FORMAT_LIVRE, LIBELLE_RESOLUTION, RATIO_ILLUSTRATION } from '../services/formats';
import { t } from '../services/langue';

/**
 * Finesse des images, et rappel du format du livre.
 *
 * Jusqu'au 2026-12-10, ce composant faisait choisir un format de page parmi
 * dix et un cadrage parmi quatre. Un seul couple ne rognait rien et pouvait se
 * feuilleter : Moyen 16 x 24 cm en pleine page. Le choix a donc ete retire, le
 * livre a toujours ce format et les illustrations sont toujours en 2:3.
 *
 * Reste la resolution, qui est un vrai arbitrage : plus elle monte, plus le
 * livre imprime est net, et plus chaque image est longue a produire.
 *
 * Le nom du fichier est garde pour ne pas toucher aux imports.
 */

type Resolution = '1K' | '2K' | '4K';

interface ChoixFormatProps {
  resolution: Resolution;
  onResolutionChange: (resolution: Resolution) => void;
  /**
   * Nombre d'images deja produites. Sert a prevenir : changer la resolution
   * maintenant ne les reprend pas.
   */
  imagesDejaGenerees?: number;
  /** Titre de la carte, pour dire pourquoi le reglage apparait a cet endroit. */
  titre?: string;
  sousTitre?: string;
}

const RESOLUTIONS: Resolution[] = ['1K', '2K', '4K'];

const ChoixFormat: React.FC<ChoixFormatProps> = ({
  resolution,
  onResolutionChange,
  imagesDejaGenerees = 0,
  titre = t("Finesse des images"),
  sousTitre = t("Plus la finesse monte, plus le livre imprimé est net, et plus chaque image est longue à produire."),
}) => (
  <section className="bg-surface border border-white/5 rounded-2xl p-6 sm:p-8 flex flex-col gap-5">
    <div className="flex flex-col gap-1">
      <h3 className="text-lg font-bold text-white font-heading flex items-center gap-2">
        <i className="fas fa-book-open text-primary" aria-hidden="true"></i> {titre}
      </h3>
      <p className="text-sm text-slate-400 max-w-2xl">{sousTitre}</p>
    </div>

    <div role="radiogroup" aria-label={t("Résolution des images")} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
      {RESOLUTIONS.map((r) => {
        const actif = r === resolution;
        return (
          <button
            key={r}
            type="button"
            role="radio"
            aria-checked={actif}
            onClick={() => onResolutionChange(r)}
            className={`flex flex-col gap-1 p-3 rounded-xl border text-left transition-colors duration-200
              ${actif
                ? 'bg-primary/15 border-primary text-white'
                : 'bg-black/20 border-white/5 text-slate-300 hover:border-white/25 hover:text-white'}`}
          >
            <span className="text-sm font-semibold font-mono">{LIBELLE_RESOLUTION[r].titre}</span>
            <span className="text-[11px] text-slate-400 leading-snug">{t(LIBELLE_RESOLUTION[r].explication)}</span>
          </button>
        );
      })}
    </div>

    <p className="text-sm text-slate-300 border-t border-white/5 pt-4">
      {t("Livre en") + " "}<span className="font-mono text-white">{FORMAT_LIVRE.dimensions}</span>{t(", illustrations en") + " "}<span className="font-mono text-white">{RATIO_ILLUSTRATION}</span>{t(", la proportion exacte de la page : rien n'est rogné, ni dans le PDF, ni dans le liseur.")}
    </p>

    {imagesDejaGenerees > 0 && (
      <p role="status" className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-lg px-3 py-2">
        <i className="fas fa-triangle-exclamation mr-2" aria-hidden="true"></i>
        {imagesDejaGenerees === 1
          ? t("Une image a déjà été générée. Changer la résolution ne l’affecte pas. Régénérez-la si nécessaire.")
          : t("{0} images ont déjà été générées. Changer la résolution ne les affecte pas. Régénérez-les une par une si nécessaire.", imagesDejaGenerees)}
      </p>
    )}
  </section>
);

export default ChoixFormat;
