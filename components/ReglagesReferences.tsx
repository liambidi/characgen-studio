import type { Character, Environment, GenConfig } from '../types';
import { LIMITES } from '../netlify/shared/analyse';
import { t } from '../services/langue';
import { ChampLong } from './DialogueReference';
import ChoixFormat from './ChoixFormat';

export interface ReglagesReferencesProps {
  stylePrompt: string;
  onStyleChange: (style: string) => void;
  resolution: GenConfig['resolution'];
  onResolutionChange: (resolution: GenConfig['resolution']) => void;
  imagesDejaGenerees: number;
}

const ART_STYLES = [
  { label: "Cinématique Réaliste", value: "Cinematic concept art, highly detailed, photorealistic, 8k, dramatic lighting, movie still" },
  { label: "Animation 3D (Pixar)", value: "3D render style, cute, expressive, Pixar style, Disney animation, vibrant colors, soft lighting, 4k" },
  { label: "Anime / Manga", value: "Anime style, Studio Ghibli inspired, detailed line art, vibrant colors, cel shaded" },
  { label: "Aquarelle & Encre", value: "Soft watercolor painting, storybook illustration, ink lines, pastel colors, whimsical" },
  { label: "Dark Fantasy", value: "Dark fantasy, oil painting style, grim, textured, Frank Frazetta style, mysterious atmosphere" },
  { label: "Cyberpunk", value: "Cyberpunk, neon lights, futuristic, high tech, digital art, sharp focus, synthwave colors" },
  { label: "Comics US", value: "Comic book style, bold outlines, flat colors, dynamic shading, Marvel/DC style illustration" },
  { label: "Croquis Fusain", value: "Charcoal sketch, pencil drawing, rough texture, artistic, monochrome with splash of color" }
];

export function ReglagesReferences({ stylePrompt, onStyleChange, ...format }: ReglagesReferencesProps) {
  return (
    <details open className="rounded-2xl border border-white/10 bg-surface/75 text-slate-200">
      <summary className="cursor-pointer rounded-2xl px-4 py-3 hover:bg-white/5">
        <span className="font-heading text-base font-semibold text-white">{t('Style et qualité du livre')} · {format.resolution}</span>
        <span className="block truncate text-sm text-slate-300 mt-1">{stylePrompt || t('Style par défaut')}</span>
      </summary>
      <div className="p-4 space-y-3">
        <p className="text-sm text-indigo-200">{t('Ces réglages concernent les prochaines images. Changer de style signale les planches existantes à revoir.')}</p>
        <ChampLong libelle={t('Direction Artistique')} value={stylePrompt} maxLength={LIMITES.prompt}
          placeholder={t("Ex: Cyberpunk 2077 style, neon lights...")} onChange={e => onStyleChange(e.target.value)} />
        <details>
          <summary className="min-h-11 cursor-pointer py-3 text-indigo-200 text-sm font-medium">{t('Exemples de styles')}</summary>
          <div className="flex flex-wrap gap-2">
            {ART_STYLES.map(style => (
              <button key={style.label} type="button" onClick={() => onStyleChange(style.value)}
                aria-pressed={stylePrompt === style.value}
                className="min-h-11 rounded-xl border border-slate-600 px-3 text-sm text-slate-200 hover:bg-white/10 aria-pressed:text-white aria-pressed:bg-indigo-600">
                {t(style.label)}
              </button>
            ))}
          </div>
        </details>
        <ChoixFormat {...format} />
      </div>
    </details>
  );
}

type Reference = Character | Environment;
export const aProduire = (element: Reference) => element.inclureIllustration !== false && element.status !== 'completed';

export function BilanReferences({ elements }: { elements: Reference[] }) {
  const inclus = elements.filter(element => element.inclureIllustration !== false).length;
  return (
    <div className="space-y-1 mb-3 text-sm">
      <p role="status" className="font-medium text-indigo-200">{t('Références incluses · {0} sur {1} · À générer · {2}', inclus, elements.length, elements.filter(aProduire).length)}</p>
      <p className="text-slate-300">{t('Les filtres changent seulement la vue. Décochez une fiche pour la conserver sans générer son image.')}</p>
    </div>
  );
}

export function InclusionReference({ element, modifier, compacte }: {
  element: Reference;
  modifier: (id: string, patch: { inclureIllustration: boolean }) => void;
  compacte?: boolean;
}) {
  return (
    <label className="inline-flex min-w-11 min-h-11 items-center gap-2 cursor-pointer text-sm text-slate-200">
      <input type="checkbox" className="size-5 shrink-0 accent-indigo-500" checked={element.inclureIllustration !== false}
        onChange={e => modifier(element.id, { inclureIllustration: e.target.checked })} />
      <span>
        {compacte ? t('Illustrer') : t('Inclure dans les illustrations')}<span className="sr-only"> · {element.name}</span>
      </span>
    </label>
  );
}
