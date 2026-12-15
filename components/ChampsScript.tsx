import React, { useEffect, useState } from 'react';
import { t } from '../services/langue';
import { notifier } from '../services/notifications';
import type { Scene, Environment } from '../types';

/**
 * Champ de saisie qui ne remonte sa valeur qu'en sortant.
 *
 * POURQUOI CE COMPOSANT EXISTE
 *
 * Les champs du séquencier écrivaient directement dans l'état du projet, à
 * chaque caractère tapé. Or cet état porte aussi les images encodées : sur un
 * projet de vingt scènes illustrées, taper une phrase dans le texte original
 * relançait le rendu complet de l'application vingt fois par seconde, et
 * remettait à zéro le minuteur de sauvegarde à chaque frappe.
 *
 * La frappe reste maintenant locale au champ. La valeur ne remonte qu'à la
 * sortie du champ, ou à la touche Entrée pour une ligne simple.
 */
export const ChampDiffere: React.FC<{
  valeur: string;
  onValider: (valeur: string) => void | boolean;
  obligatoire?: boolean;
  multiligne?: boolean;
  className?: string;
  placeholder?: string;
  'aria-label'?: string;
}> = ({ valeur, onValider, obligatoire, multiligne, ...reste }) => {
  const [brouillon, setBrouillon] = useState(valeur);

  // La valeur peut changer sans passer par ce champ : réordonnancement des
  // scènes, import d'un projet, recherche de scènes manquantes.
  useEffect(() => setBrouillon(valeur), [valeur]);

  const valider = () => {
    if (brouillon === valeur) return;
    if (obligatoire && !brouillon.trim()) {
      setBrouillon(valeur);
      notifier(t("La description visuelle est obligatoire."), 'info');
      return;
    }
    if (onValider(brouillon) === false) setBrouillon(valeur);
  };

  if (multiligne) {
    return (
      <textarea
        {...reste}
        required={obligatoire}
        value={brouillon}
        onChange={(e) => setBrouillon(e.target.value)}
        onBlur={valider}
      />
    );
  }

  return (
    <input
      {...reste}
      value={brouillon}
      onChange={(e) => setBrouillon(e.target.value)}
      onBlur={valider}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
    />
  );
};


export function LieuScene({ scene, allEnvironments, numero, onUpdateScene }: {
  scene: Scene;
  allEnvironments: Environment[];
  numero: number;
  onUpdateScene: (id: string, modification: Partial<Scene>) => void;
}) {
  const decorLie = allEnvironments.find(env => env.id === scene.environmentId);
  return (
    <div className="relative min-w-0">
        <select
            className="w-full appearance-none bg-dark/50 border border-white/10 text-base min-h-11 text-green-300 rounded-lg px-3 py-1.5 pr-8 cursor-pointer hover:border-green-500/50 focus:border-green-500 focus:outline-none"
            value={scene.environmentId || ''}
            aria-label={t("Lieu de la scène {0}", numero)}
            onChange={(e) => {
                const decor = allEnvironments.find(env => env.id === e.target.value);
                onUpdateScene(scene.id, { environmentId: decor?.id, location: decor?.name || "" });
            }}
        >
            <option value="">{t("Lieu libre")}{!scene.environmentId && scene.location ? ` · ${scene.location}` : ""}</option>
            {scene.environmentId && !decorLie && <option value={scene.environmentId}>{t("Décor introuvable")}</option>}
            {allEnvironments.map(env => (
                <option key={env.id} value={env.id}>{env.name}</option>
            ))}
        </select>
        <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
            <i className={`fas ${decorLie ? 'fa-lock' : 'fa-map-marker-alt'} text-sm text-green-300`} aria-hidden="true"></i>
        </div>
    </div>
  );
}

export function DescriptionScene({ scene, numero, indisponible, onUpdateScene }: {
  scene: Scene;
  numero: number;
  indisponible?: boolean;
  onUpdateScene: (id: string, modification: Partial<Scene>) => void | boolean;
}) {
  return (
    <>
      <span className="text-sm font-bold text-slate-300 mb-1 flex flex-wrap justify-between gap-1">
          {t("Description visuelle de la scène")}
          <span className="text-sm font-normal"><i className="fas fa-pen mr-1" aria-hidden="true"></i>{" " + t("Editable")}</span>
      </span>
      <ChampDiffere
          multiligne
          obligatoire
          className="w-full bg-dark/50 rounded-lg p-3 border border-white/5 text-base text-slate-100 leading-relaxed focus:border-primary focus:outline-none resize-y min-h-[160px] transition-colors hover:bg-dark/70"
          valeur={scene.description}
          onValider={(description) => onUpdateScene(scene.id, { description, promptImage: undefined })}
          placeholder={t("Décrivez l'action et le visuel...")}
          aria-label={t("Description visuelle de la scène {0}", numero)}
      />
      {scene.descriptionProvisoire && (
          <div className="mt-1 text-sm text-amber-200">
              <p>{t("Description provisoire à relire avant l’illustration.")}</p>
              <button type="button" className="min-h-11 underline disabled:opacity-50"
                  disabled={Boolean(indisponible || !scene.description?.trim())}
                  onClick={() => onUpdateScene(scene.id, { descriptionProvisoire: false })}>
                  {t("Confirmer cette description")}
              </button>
          </div>
      )}
    </>
  );
}
