import React, { useEffect, useRef, useState } from 'react';
import { t } from '../services/langue';
import { momentDansExtrait } from '../services/validationIllustration';
import { notifier } from '../services/notifications';
import type { Scene } from '../types';
import { ChampDiffere } from './ChampsScript';

type Props = {
  scene: Scene;
  numero: number;
  indisponible: boolean;
  onModifier: () => void;
  onUpdateScene: (id: string, corrections: Partial<Scene>) => boolean;
};

export function ExtraitMarque({ texte, moment }: { texte: string; moment?: string }) {
  if (!moment?.trim()) return <>{texte}</>;
  // Les citations reçues par analyse peuvent normaliser des sauts de ligne.
  // Une correspondance conserve les espaces et la ponctuation du manuscrit.
  const mots = moment.trim().split(/\s+/u).map(mot => mot.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const trouve = new RegExp(mots.join('\\s+'), 'u').exec(texte);
  if (!trouve) return <>{texte}</>;
  return <>{texte.slice(0, trouve.index)}<mark className="scene-citation">{trouve[0]}</mark>{texte.slice(trouve.index + trouve[0].length)}</>;
}

export default function ExtraitScene({ scene, numero, onUpdateScene, onModifier, indisponible }: Props) {
  const champ = useRef<HTMLTextAreaElement>(null);
  const [selection, choisir] = useState('');
  const texte = (scene.originalTextExcerpt || '').replace(/\r\n?/g, '\n');
  useEffect(() => {
    const zone = champ.current;
    if (!zone) return;
    const suivre = () => choisir(zone.value.substring(zone.selectionStart, zone.selectionEnd).trim());
    zone.addEventListener('select', suivre);
    zone.addEventListener('selectionchange', suivre);
    return () => {
      zone.removeEventListener('select', suivre);
      zone.removeEventListener('selectionchange', suivre);
    };
  }, [texte]);
  const enregistrer = (valeur: string) => {
    const moment = valeur.trim();
    if (moment && !momentDansExtrait(moment, texte)) {
      notifier(t("Reprenez les mots exacts de l’extrait pour indiquer le moment à illustrer."), 'info');
      return false;
    }
    return onUpdateScene(scene.id, { momentIllustration: moment || undefined });
  };
  return (
    <div className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <h4 className="text-sm font-bold text-emerald-300">{t("Extrait du récit")}</h4>
        <span className="text-sm text-slate-300">{texte.trim().split(/\s+/).filter(Boolean).length} {t("mots")}</span>
      </div>
      {texte.trim() && <>
        <p className="text-sm text-slate-300">{t("Sélectionnez le passage à illustrer dans l’extrait.")}</p>
        <div className="scene-extrait">
          <div aria-hidden="true"><ExtraitMarque texte={texte} moment={scene.momentIllustration} />{'\u200b'}</div>
          <textarea readOnly ref={champ} aria-label={t("Texte original de la scène {0}", numero)}
            value={texte} />
        </div>
        <button type="button" className="scene-reference" disabled={!selection}
          onClick={() => {
            const zone = champ.current;
            if (zone && enregistrer(selection)) {
              zone.setSelectionRange(0, 0);
              choisir('');
            }
          }}>{t("Utiliser la sélection")}</button>
        <label className="block text-sm text-slate-200">
          {t("Moment à illustrer · citation de l’extrait")}
          <ChampDiffere multiligne valeur={scene.momentIllustration ?? ''}
            className="mt-1 min-h-16 w-full rounded-lg border border-white/15 bg-dark/50 px-3 py-2 text-base text-slate-100"
            aria-label={t("Moment à illustrer de la scène {0}", numero)} onValider={enregistrer} />
        </label>
        {scene.reperageIncertain && (
          <button type="button" className="min-h-11 text-amber-200 underline disabled:opacity-50"
            disabled={indisponible} onClick={() => onUpdateScene(scene.id, { reperageIncertain: false })}>
            {t("Confirmer cet extrait")}
          </button>
        )}
      </>}
      {scene.extraitEnAttente && <p className="text-sm text-amber-200">
        {t("Extrait à récupérer. Recopiez le passage du manuscrit avant de générer la planche.")}
      </p>}
      <button type="button" className="block min-h-11 text-sm text-indigo-200 underline" onClick={onModifier}>
        {t("Modifier l’extrait de cette scène")}
      </button>
    </div>
  );
}
