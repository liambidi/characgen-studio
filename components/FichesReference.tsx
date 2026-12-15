import type { Character, Environment } from '../types';
import { LIBELLE_TYPE_DECOR } from '../types';
import { t } from '../services/langue';
import { PastilleImportance } from './FiltreImportance';

function EnteteReference({ element, sousTitre, avecImage }: {
  element: Character | Environment;
  sousTitre: string;
  avecImage?: boolean;
}) {
  return (
    <>
      {avecImage && element.imageUrl && (
        <img src={element.imageUrl} alt={t('Référence de {0}', element.name)} loading="lazy"
          className="w-full max-h-56 object-contain rounded-xl bg-black/20 mb-4" />
      )}
      <div className="flex items-start gap-3 mb-3">
        {!element.imageUrl && (
          <span aria-hidden="true" className="size-11 shrink-0 rounded-xl bg-white/10 grid place-items-center text-xl font-heading text-slate-200">
            {element.name.charAt(0)}
          </span>
        )}
        <div className="min-w-0 [overflow-wrap:anywhere]">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-heading font-bold text-xl text-white leading-tight">{element.name}</h3>
            <PastilleImportance importance={element.importance} />
          </div>
          <p className="text-sm text-slate-200 line-clamp-2 mt-1">{sousTitre}</p>
        </div>
      </div>
    </>
  );
}

const classeDetails = 'text-sm leading-relaxed text-slate-200 [overflow-wrap:anywhere]';
const classeResume = 'min-h-11 cursor-pointer py-3 font-semibold text-indigo-200 hover:text-white';
const classeTerme = 'mt-3 font-semibold text-white';

export function FichePersonnage({ char, avecImage }: { char: Character; avecImage?: boolean }) {
  return (
    <>
      <EnteteReference element={char} sousTitre={char.role} avecImage={avecImage} />
      {char.shortDescription && <p className="text-sm leading-relaxed text-slate-300 [overflow-wrap:anywhere]">{char.shortDescription}</p>}
      <details className={classeDetails}>
        <summary className={classeResume}>{t('Lire la fiche complète')}</summary>
        <dl>
          <dt className={classeTerme}>{t('Rôle')}</dt><dd>{char.role || t('Non défini')}</dd>
          <dt className={classeTerme}>{t('Traits')}</dt><dd>{char.personality || t('Non défini')}</dd>
          <dt className={classeTerme}>{t('Visuel')}</dt><dd>{char.physicalDescription || t('Non défini')}</dd>
          {char.customVisualPrompt && <>
            <dt className={classeTerme}>{t('Consigne prioritaire')}</dt><dd>{char.customVisualPrompt}</dd>
          </>}
        </dl>
      </details>
    </>
  );
}

export function FicheDecor({ env, avecImage }: { env: Environment; avecImage?: boolean }) {
  const contexte = [t(LIBELLE_TYPE_DECOR[env.type] || env.type), env.mood].filter(Boolean).join(' · ');
  return (
    <>
      <EnteteReference element={env} sousTitre={contexte} avecImage={avecImage} />
      {!avecImage && <p className="text-sm text-slate-200">{env.description}</p>}
      {avecImage && <details className={classeDetails}>
        <summary className={classeResume}>{t('Lire la fiche complète')}</summary>
        <p className="text-slate-200">{contexte}</p>
        <p className="mt-2">{env.description || t('Non défini')}</p>
        {env.customVisualPrompt && <>
          <h4 className={classeTerme}>{t('Consigne prioritaire')}</h4><p>{env.customVisualPrompt}</p>
        </>}
      </details>}
    </>
  );
}

export type OngletGalerie = 'chars' | 'envs';

export function OngletsGalerie({ activeTab, setActiveTab, characters, environments }: {
  activeTab: OngletGalerie;
  setActiveTab: (onglet: OngletGalerie) => void;
  characters: Character[];
  environments: Environment[];
}) {
  return (
    <div className="flex flex-wrap gap-2 sm:gap-4 border-b border-white/10" role="tablist">
        <button
          role="tab"
          aria-selected={activeTab === 'chars'}
          onClick={() => setActiveTab('chars')}
          className={`pb-3 pt-2 px-1 min-h-[44px] text-sm font-bold transition border-b-2 ${activeTab === 'chars' ? 'text-indigo-200 border-indigo-400' : 'text-slate-300 border-transparent hover:text-white'}`}
        >
            {t("Personnages (")}{characters.length})
        </button>
        <button
          role="tab"
          aria-selected={activeTab === 'envs'}
          onClick={() => setActiveTab('envs')}
          className={`pb-3 pt-2 px-1 min-h-[44px] text-sm font-bold transition border-b-2 ${activeTab === 'envs' ? 'text-emerald-400 border-emerald-400' : 'text-slate-300 border-transparent hover:text-white'}`}
        >
            {t("Décors (")}{environments.length})
        </button>
    </div>
  );
}
