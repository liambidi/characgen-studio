import React, { useEffect, useRef, useState } from 'react';
import { t } from '../services/langue';

interface AnalysisConfigModalProps {
  type: 'character' | 'scene';
  /** Longueur du récit importé, en caractères. Sert à proposer un nombre de scènes. */
  longueurRecit?: number;
  version?: string;
  onConfirm: (count: number | null, nomVersion?: string) => void;
  onCancel: () => void;
}

/**
 * Le serveur ramène silencieusement toute demande hors bornes dans cet
 * intervalle. Les afficher ici évite qu'on saisisse 500 scènes et qu'on en
 * obtienne 60 sans comprendre pourquoi.
 *
 * Le plafond de 9 scènes qui figurait ici a disparu le 2026-08-25. Il gardait
 * l'ancien découpage, qui tournait sur une fonction coupée vers 35 secondes.
 * Depuis que l'étape est passée sur la fonction d'arrière-plan et ses 15
 * minutes, ce seuil n'avait plus de fondement : le laisser aurait fait dire à
 * l'interface le contraire de ce que le serveur sait faire.
 */
const QUANTITE_MIN = 1;
const QUANTITE_MAX = 60;

/** Ordre de grandeur pour la valeur initiale du champ manuel. */
const CARACTERES_PAR_SCENE = 7_000;

const nombreInitialDeScenes = (longueur: number) =>
  Math.max(4, Math.min(QUANTITE_MAX, Math.round(longueur / CARACTERES_PAR_SCENE)));

const AnalysisConfigModal: React.FC<AnalysisConfigModalProps> = ({ type, version, longueurRecit, onConfirm, onCancel }) => {
  const pourScenes = type === 'scene';
  const longueur = longueurRecit ?? 0;
  const connaitLeRecit = pourScenes && longueur > 0;

  const [mode, setMode] = useState<'auto' | 'manual'>('auto');
  const [count, setCount] = useState<number>(
    type === 'character' ? 5 : connaitLeRecit ? nombreInitialDeScenes(longueur) : 10
  );

  const [nom, setNom] = useState('');
  const dialogue = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialogue.current!;
    element.showModal();
    return () => element.close();
  }, []);

  const borner = (valeur: number) => Math.min(QUANTITE_MAX, Math.max(QUANTITE_MIN, valeur));

  const handleConfirm = () => {
      onConfirm(mode === 'manual' ? borner(count) : null, nom);
  };

  const titre = type === 'character' ? t("Analyse des personnages") : t("Analyse des scènes");

  return (
    <dialog ref={dialogue}
      className="m-auto w-[94vw] max-w-md max-h-[90dvh] rounded-2xl bg-surface text-slate-100 backdrop:bg-black/80"
      onCancel={event => {event.preventDefault(); onCancel();}}
      aria-labelledby="titre-analyse"
    >
      <div className="bg-surface border border-slate-700 rounded-2xl w-full max-w-md shadow-2xl animate-bounce-short overflow-hidden">

        <div className="p-6 bg-gradient-to-r from-slate-800 to-slate-900 border-b border-slate-700 text-center">
            <div className={`w-14 h-14 rounded-full flex items-center justify-center mx-auto mb-4 ${type === 'character' ? 'bg-primary/20 text-primary' : 'bg-green-500/20 text-green-500'}`}>
                <i className={`fas ${type === 'character' ? 'fa-users' : 'fa-film'} text-2xl`} aria-hidden="true"></i>
            </div>
            <h3 id="titre-analyse" className="text-xl font-bold text-white">{titre}</h3>
            <p className="text-slate-400 text-sm mt-1">
                {t("Comment souhaitez-vous que l'IA procède ?")}
            </p>
        </div>

        {/* Des vrais boutons radio plutôt que des div cliquables : les anciennes
            options n'étaient atteignables ni au clavier ni au lecteur d'écran. */}
        <fieldset className="p-6 space-y-4 border-0">
            <legend className="sr-only">{t("Méthode d'analyse")}</legend>

            <label
                className={`p-4 rounded-xl border cursor-pointer transition flex items-center gap-4 ${mode === 'auto' ? 'bg-primary/10 border-primary' : 'bg-dark/50 border-slate-700 hover:border-slate-500'}`}
            >
                <input
                    type="radio"
                    name="mode-analyse"
                    value="auto"
                    checked={mode === 'auto'}
                    onChange={() => setMode('auto')}
                    className="sr-only peer"
                />
                <span className={`w-6 h-6 rounded-full border-2 flex items-center justify-center shrink-0 peer-focus-visible:ring-2 peer-focus-visible:ring-primary peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-surface ${mode === 'auto' ? 'border-primary' : 'border-slate-500'}`} aria-hidden="true">
                    {mode === 'auto' && <span className="w-3 h-3 rounded-full bg-primary"></span>}
                </span>
                <span>
                    <span className="text-white font-bold text-sm block">{t("Automatique (recommandé)")}</span>
                    <span className="text-xs text-slate-400">
                        {pourScenes
                            ? t("L’IA repère chaque action ou description distincte, y compris dans les dialogues, puis reformule les détails de chaque extrait.")
                            : t("L'IA détecte tous les éléments importants.")}
                    </span>
                </span>
            </label>

            <div
                className={`p-4 rounded-xl border transition ${mode === 'manual' ? 'bg-primary/10 border-primary' : 'bg-dark/50 border-slate-700 hover:border-slate-500'}`}
            >
                <label className="flex items-center gap-4 cursor-pointer">
                    <input
                        type="radio"
                        name="mode-analyse"
                        value="manual"
                        checked={mode === 'manual'}
                        onChange={() => setMode('manual')}
                        className="sr-only peer"
                    />
                    <span className={`w-6 h-6 rounded-full border-2 flex items-center justify-center shrink-0 peer-focus-visible:ring-2 peer-focus-visible:ring-primary peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-surface ${mode === 'manual' ? 'border-primary' : 'border-slate-500'}`} aria-hidden="true">
                        {mode === 'manual' && <span className="w-3 h-3 rounded-full bg-primary"></span>}
                    </span>
                    <span>
                        <span className="text-white font-bold text-sm block">{t("Définir une quantité")}</span>
                        <span className="text-xs text-slate-400">{t("Force l'IA à trouver un nombre précis.")}</span>
                    </span>
                </label>

                {mode === 'manual' && (
                    <div className="flex items-center gap-3 mt-3 pl-10">
                        <button
                            type="button"
                            onClick={() => setCount((c) => borner(c - 1))}
                            disabled={count <= QUANTITE_MIN}
                            className="w-9 h-9 rounded bg-slate-700 text-white hover:bg-slate-600 disabled:opacity-40 disabled:cursor-not-allowed"
                            aria-label={t("Un de moins")}
                        >-</button>

                        <label htmlFor="quantite-analyse" className="sr-only">
                            {t("Nombre d'éléments à trouver, entre") + " "}{QUANTITE_MIN}{" " + t("et") + " "}{QUANTITE_MAX}
                        </label>
                        <input
                            id="quantite-analyse"
                            type="number"
                            min={QUANTITE_MIN}
                            max={QUANTITE_MAX}
                            value={count}
                            onChange={(e) => setCount(parseInt(e.target.value, 10) || QUANTITE_MIN)}
                            // La correction se fait à la sortie du champ, sinon effacer
                            // le contenu pour retaper un nombre remettait 1 à chaque frappe.
                            onBlur={() => setCount((c) => borner(c))}
                            className="w-16 bg-dark border border-slate-600 rounded p-1 text-center text-white tabular-nums"
                        />

                        <button
                            type="button"
                            onClick={() => setCount((c) => borner(c + 1))}
                            disabled={count >= QUANTITE_MAX}
                            className="w-9 h-9 rounded bg-slate-700 text-white hover:bg-slate-600 disabled:opacity-40 disabled:cursor-not-allowed"
                            aria-label={t("Un de plus")}
                        >+</button>

                        <span className="text-[11px] text-slate-400">{t("sur") + " "}{QUANTITE_MAX}{" " + t("au maximum")}</span>
                    </div>
                )}

                {/* Un nombre imposé force le découpage à respecter le compte,
                    quitte à réunir deux scènes ou à en couper une. Le dire, sans
                    l'interdire : c'est parfois exactement ce qu'on veut. */}
                {pourScenes && mode === 'manual' && (
                    <p className="text-xs text-amber-300/90 mt-3 pl-10">
                        {t("Avec un nombre imposé, des actions ou des descriptions peuvent être regroupées dans un même extrait.")}
                    </p>
                )}
            </div>
        </fieldset>

        {version && <label className="block px-6 pb-4 text-sm">
          {t("Nom de la version")} · {version}
          <input className="mt-2 block w-full min-h-11 rounded-lg bg-slate-950 px-3 text-base" value={nom}
            maxLength={100} onChange={event => setNom(event.target.value)} placeholder={t("Avant le nouveau découpage")} />
        </label>}
        <div className="p-4 bg-dark/30 border-t border-slate-700 flex flex-wrap justify-end gap-3">
            <button onClick={onCancel} className="px-4 py-2.5 min-h-[44px] text-slate-300 hover:text-white text-sm">
                {t("Annuler")}
            </button>
            <button
                onClick={handleConfirm}
                className="action-principale px-6 py-2.5 min-h-[44px] bg-primary hover:bg-primary-hover text-white rounded-lg font-bold shadow-lg flex items-center gap-2"
            >
                {type === 'character' ? t("Lancer le casting") : t("Lancer le découpage")}
                <i className="fas fa-arrow-right" aria-hidden="true"></i>
            </button>
        </div>
      </div>
    </dialog>
  );
};

export default AnalysisConfigModal;
