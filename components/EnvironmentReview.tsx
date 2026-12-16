import { FicheDecor } from './FichesReference';
import React, { useMemo, useState } from 'react';
import { Character, Environment, Importance, LIBELLE_IMPORTANCE, LIBELLE_TYPE_DECOR, Scene } from '../types';
import FiltreImportance, { filtrerParImportance } from './FiltreImportance';
import BarreVue, { useCollectionFiltree, useReglagesVue } from './BarreVue';
import VueCompacte, { focaliserFiche, type LigneCompacte } from './VueCompacte';
import { ancre, detailScenes, resumeScenes, scenesParDecor } from '../services/vue';
import { t } from '../services/langue';
import { EditionReference, useEditionReference } from './EditionReference';
import { aProduire, BilanReferences, InclusionReference, ReglagesReferences, type ReglagesReferencesProps } from './ReglagesReferences';

interface EnvironmentReviewProps extends ReglagesReferencesProps {
  characters: Character[];
  environments: Environment[];
  /**
   * Le sequencier, quand il existe deja, pour repondre a « combien de scenes se
   * deroulent dans ce decor ». Voir la meme prop dans CharacterReview.
   */
  scenes?: Scene[];
  onRemoveEnvironment: (id: string) => void;
  onUpdateEnvironment: (id: string, data: Partial<Environment>) => void;
  onAddEnvironment: (method: 'manual'|'ai', data: any) => Promise<string | false | void>;
  onFindMoreEnvironments: (count?: number, hints?: string) => Promise<void>;
  onNext: () => void;
}

const EnvironmentReview: React.FC<EnvironmentReviewProps> = ({
  characters,
  environments,
  scenes = [],
  onRemoveEnvironment,
  onUpdateEnvironment,
  onAddEnvironment,
  onFindMoreEnvironments,
  onNext,
  ...reglages
}) => {
  const { ouvrir, dialogue } = useEditionReference<Environment>();
  /** Sélection vide : tous les décors sont visibles. */
  const [importances, setImportances] = useState<Importance[]>([]);
  const parImportance = filtrerParImportance(environments, importances);

  /* Le mode compact se compose avec le filtre par importance, il ne le remplace pas. */
  const vue = useReglagesVue('decors');
  const { visibles, comptes } = useCollectionFiltree(
    parImportance,
    vue.recherche,
    vue.etat,
    (e) => [e.name, t(LIBELLE_TYPE_DECOR[e.type]), e.description, e.mood],
  );

  /** Le lien vers le séquencier, calculé une fois pour tous les décors. */
  const scenesDe = useMemo(() => scenesParDecor(scenes, environments), [scenes, environments]);

  const lignes: LigneCompacte[] = visibles.map((env) => {
    const numeros = scenesDe[env.id] || [];
    const resume = resumeScenes(numeros);
    return {
      id: env.id,
      nom: env.name,
      sousTitre: `${t(LIBELLE_TYPE_DECOR[env.type] || env.type)}${env.mood ? `, ${env.mood}` : ''}`,
      vignette: env.imageUrl,
      statut: env.status,
      detail: resume ? detailScenes(numeros) : undefined,
      etiquettes: [
        ...(env.importance ? [{ texte: t(LIBELLE_IMPORTANCE[env.importance]) }] : []),
        ...(resume ? [{ texte: resume, ton: 'lien' as const, titre: detailScenes(numeros) }] : []),
      ],
      actions: (
        <>
          <InclusionReference element={env} modifier={onUpdateEnvironment} compacte />
          <button
            onClick={() => ouvrir(env)}
            aria-label={t("Modifier le décor {0}", env.name)}
            className="size-11 rounded-lg flex items-center justify-center text-slate-300 hover:text-white hover:bg-white/10 transition"
          >
            <i className="fas fa-pen text-xs" aria-hidden="true"></i>
          </button>
          <button
            onClick={() => onRemoveEnvironment(env.id)}
            aria-label={t("Supprimer le décor {0}", env.name)}
            className="size-11 rounded-lg flex items-center justify-center text-slate-300 hover:text-white hover:bg-red-500 transition"
          >
            <i className="fas fa-trash text-xs" aria-hidden="true"></i>
          </button>
        </>
      ),
    };
  });

  const ouvrirFiche = (id: string) => {
    vue.setDensite('cartes');
    focaliserFiche('decor', id);
  };

  const aGenerer = characters.filter(aProduire).length + environments.filter(aProduire).length;

  return (
    <div className="collection w-full space-y-5 animate-fade-in pb-16">
      <div className="outils-fiches">
        <details className="preferences-fiches"><summary><i aria-hidden="true" className="fas fa-sliders"/> Style · {reglages.resolution}</summary>
          <ReglagesReferences {...reglages} />
          <BilanReferences elements={environments} />
        </details>
        <button type="button" onClick={() => ouvrir()}
          className="min-h-11 shrink-0 px-4 py-2 bg-surface-highlight hover:bg-white/10 text-white rounded-xl text-sm font-semibold border border-white/10">
          <i className="fas fa-plus mr-2" aria-hidden="true" />{t('Ajouter un décor')}
        </button>
      </div>
      <FiltreImportance elements={environments} actives={importances} onChange={setImportances} />
      {/* Recherche, filtre d'état et densité. Voir components/BarreVue.tsx. */}
       <BarreVue
         recherche={vue.recherche}
         onRecherche={vue.setRecherche}
         etat={vue.etat}
         onEtat={vue.setEtat}
         densite={vue.densite}
         onDensite={vue.setDensite}
         comptes={comptes}
         visibles={visibles.length}
         nom={t("décor")}
         exemple={t("Chercher un lieu, une ambiance")}
         planchesPossibles={environments.some((e) => Boolean(e.imageUrl))}
         sansEtat={comptes.faits === 0 && comptes.erreurs === 0}
       />

       {vue.densite !== 'cartes' ? (
         <VueCompacte
           lignes={lignes}
           densite={vue.densite}
           onOuvrir={ouvrirFiche}
           ratioImage="16 / 9"
           vide={t("Aucun décor ne correspond à cette recherche.")}
         />
       ) : (
        <div className="planches-ref grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5 items-start">
          {!visibles.length&&<p className="vide-collection" role="status">{t("Aucun décor ne correspond à cette recherche.")}</p>}
          {visibles.map(env => (
            <article key={env.id} id={ancre('decor', env.id)} className="min-w-0 bg-surface/75 border border-white/10 rounded-2xl p-4">
              <FicheDecor env={env} avecImage />
              <div className="mt-2 border-t border-white/10 pt-2 flex flex-wrap gap-2 items-center justify-between">
                <InclusionReference element={env} modifier={onUpdateEnvironment} />
                <div className="flex gap-3 ml-auto">
                  <button
                    onClick={() => ouvrir(env)}
                    aria-label={t("Modifier le décor {0}", env.name)}
                    className="size-11 rounded-lg flex items-center justify-center text-slate-200 hover:text-white hover:bg-white/10 transition"
                  >
                    <i className="fas fa-pen text-xs" aria-hidden="true"></i>
                  </button>
                  <button
                    onClick={() => onRemoveEnvironment(env.id)}
                    aria-label={t("Supprimer le décor {0}", env.name)}
                    className="size-11 rounded-lg flex items-center justify-center text-slate-200 hover:text-white hover:bg-red-500 transition"
                  >
                    <i className="fas fa-trash text-xs" aria-hidden="true"></i>
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      <div className="suite-originale flex flex-col items-center text-center gap-3 pt-4">
        {aGenerer > 0 && (
          <p className="text-sm text-slate-200">
            {aGenerer === 1
              ? t('Une image à créer en {0}. Le coût dépend du fournisseur.', reglages.resolution)
              : t('Personnages et décors · {0} images à créer en {1}. Le coût dépend du fournisseur.', aGenerer, reglages.resolution)}
          </p>
        )}
        <button type="button" onClick={onNext}
          className="action-principale min-h-11 rounded-xl bg-indigo-600 px-6 py-3 text-white font-semibold">
          {aGenerer > 0 ? t('Générer les références') : t('Ouvrir la galerie')}<i className="fas fa-arrow-right ml-2" aria-hidden="true" />
        </button>
      </div>

      {dialogue && (
        <EditionReference {...dialogue} nature='decor'
          modifier={onUpdateEnvironment} ajouter={onAddEnvironment} chercher={onFindMoreEnvironments}
        />
      )}
    </div>
  );
};

export default EnvironmentReview;
