import React, { useId, useRef, useState } from 'react';
import { t } from '../services/langue';
import { personnageDuCasting, memeLieu } from '../netlify/shared/analyse';
import type { Character, Environment, Scene } from '../types';

type Fiche = Character | Environment;
type Props = {
  scene: Scene;
  scenes: Scene[];
  personnages: Character[];
  decors: Environment[];
  onOuvrir: (id: string) => void;
};

function decorScene(scene: Scene, decors: Environment[]) {
  return decors.find(decor => decor.id === scene.environmentId) ??
    decors.find(decor => scene.location && memeLieu(scene.location, decor.name));
}

function personnagesScene(scene: Scene, personnages: Character[]) {
  return [...new Set((scene.charactersPresent || []).filter(nom => typeof nom === 'string')
    .map(nom => personnageDuCasting(nom, personnages)).filter(Boolean))] as Character[];
}

export default function ReferencesScene({ scene, scenes, personnages, decors, onOuvrir }: Props) {
  const dialogue = useRef<HTMLDialogElement>(null);
  const titre = useId();
  const [fiche, choisir] = useState<Fiche>();
  const decor = decorScene(scene, decors);
  const presents = personnagesScene(scene, personnages);
  const liens = fiche ? scenes.flatMap((autre, i) => {
    const liee = 'role' in fiche ? personnagesScene(autre, personnages).includes(fiche)
      : decorScene(autre, decors) === fiche;
    return liee ? [{ autre, numero: i + 1 }] : [];
  }) : [];

  function bouton(reference: Fiche, icone: string) {
    return (
      <button key={reference.id} type="button" className="scene-reference" aria-haspopup="dialog"
        aria-label={t("Consulter la fiche · {0}", reference.name)}
        onClick={() => {
          choisir(reference);
          dialogue.current?.showModal();
          dialogue.current?.scrollTo(0, 0);
        }}>
        <i className={`fas ${icone}`} aria-hidden="true" />
        {reference.name}
      </button>
    );
  }
  return (
    <div className="references-liees flex flex-wrap gap-2">
      <span>{t("Personnages")}</span><div>{presents.map(personnage => bouton(personnage, 'fa-user'))}
      {!presents.length && <span className="self-center text-sm text-slate-400">{t("Aucun personnage identifié")}</span>}
      </div>{decor && <><span>{t('Lieu')}</span><div>{bouton(decor, 'fa-location-dot')}</div></>}
      <dialog ref={dialogue} aria-labelledby={titre} className="scene-volet" onClose={() => choisir(undefined)}>
        <header className="sticky top-0 flex items-center justify-between gap-2 border-b border-white/10 bg-surface px-5 py-3">
          <h3 id={titre} className="text-xl font-bold">{fiche?.name}</h3>
          <form method="dialog" className="shrink-0">
            <button type="submit" className="scene-reference">{t("Fermer")}</button>
          </form>
        </header>
        {fiche && (
          <div className="space-y-4 p-5 leading-relaxed">
            {fiche.imageUrl && <img className="max-h-[36dvh] w-full rounded-lg bg-dark object-contain"
              src={fiche.imageUrl} alt={t("Référence · {0}", fiche.name)} />}
            {'role' in fiche ? (
              <>
                <p className="font-semibold text-indigo-200">{fiche.role}</p>
                <p>{fiche.shortDescription}</p>
                <p>{fiche.physicalDescription}</p>
                {fiche.personality && <p>{fiche.personality}</p>}
              </>
            ) : (
              <>
                <p>{fiche.description}</p>
                {fiche.mood && <p><strong>{t("Ambiance")}</strong> · {fiche.mood}</p>}
              </>
            )}
            {fiche.customVisualPrompt && <p><strong>{t("Consigne imposée")}</strong> · {fiche.customVisualPrompt}</p>}
            <h4 className="font-bold">{t("Scènes liées")} · {liens.length}</h4>
            <ol>
              {liens.map(({ autre, numero }) => (
                <li key={autre.id} className="border-t border-white/10">
                  <button type="button" className="min-h-11 w-full py-2 text-left text-indigo-200 enabled:hover:underline disabled:text-white"
                    aria-current={autre.id === scene.id || undefined}
                    onClick={() => {
                      dialogue.current?.close();
                      onOuvrir(autre.id);
                    }}>
                    {numero} · {autre.title} {autre.id === scene.id && <strong>({t("Scène actuelle")})</strong>}
                  </button>
                </li>
              ))}
            </ol>
          </div>
        )}
      </dialog>
    </div>
  );
}
