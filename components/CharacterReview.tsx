import { FichePersonnage } from './FichesReference';
import React, { useMemo, useState } from 'react';
import { Character, Importance, LIBELLE_IMPORTANCE, Scene } from '../types';
import FiltreImportance, { filtrerParImportance } from './FiltreImportance';
import BarreVue, { useCollectionFiltree, useReglagesVue } from './BarreVue';
import VueCompacte, { focaliserFiche, type LigneCompacte } from './VueCompacte';
import { ancre, detailScenes, resumeScenes, scenesParPersonnage } from '../services/vue';
import { t } from '../services/langue';
import { EditionReference, useEditionReference } from './EditionReference';
import { BilanReferences, InclusionReference, ReglagesReferences, type ReglagesReferencesProps } from './ReglagesReferences';

interface CharacterReviewProps extends ReglagesReferencesProps {
  characters: Character[];
  /**
   * Le sequencier, quand il existe deja.
   *
   * Il ne sert pas a afficher les scenes ici, mais a repondre a « dans combien
   * de scenes ce personnage apparait-il », question qu'aucun ecran ne savait
   * trancher alors que la donnee existe depuis toujours dans
   * `Scene.charactersPresent`. Sur un casting de quarante fiches, c'est ce qui
   * distingue un role d'un figurant mieux que n'importe quelle etiquette.
   */
  scenes?: Scene[];
  onRemoveCharacter: (id: string) => void;
  onAddCharacter: (method: 'manual' | 'ai', data: any) => Promise<false | void>;
  onUpdateCharacter: (id: string, data: Partial<Character>) => void;
  onFindMoreCharacters: (count?: number, hints?: string) => Promise<void>;
  onRegenerateText: (id: string, name: string) => Promise<Partial<Character>>;
  relecture?: { id: string; proposition: Partial<Character> };
  onArreterRelecture?: () => void;
  onGenerate: () => void;
}

const CharacterReview: React.FC<CharacterReviewProps> = ({
  characters,
  scenes = [],
  onRemoveCharacter,
  onAddCharacter,
  onUpdateCharacter,
  onFindMoreCharacters,
  onRegenerateText,
  relecture,
  onArreterRelecture,
  onGenerate,
  ...reglages
}) => {
  const { ouvrir, dialogue } = useEditionReference<Character>();
  /** Sélection vide : tout le casting est visible. */
  const [importances, setImportances] = useState<Importance[]>([]);
  const parImportance = filtrerParImportance(characters, importances);

  /* Le mode compact vient APRÈS le filtre par importance : les deux se
     composent, on peut chercher « marie » parmi les seuls principaux. */
  const vue = useReglagesVue('casting');
  const { visibles, comptes } = useCollectionFiltree(
    parImportance,
    vue.recherche,
    vue.etat,
    (c) => [c.name, c.role, c.shortDescription, c.personality],
  );

  /** Le lien vers le séquencier, calculé une fois pour tout le casting. */
  const scenesDe = useMemo(() => scenesParPersonnage(scenes, characters), [scenes, characters]);

  const lignes: LigneCompacte[] = visibles.map((char) => {
    const numeros = scenesDe[char.id] || [];
    const resume = resumeScenes(numeros);
    return {
      id: char.id,
      nom: char.name,
      sousTitre: char.role,
      vignette: char.imageUrl,
      statut: char.status,
      detail: resume ? detailScenes(numeros) : undefined,
      etiquettes: [
        ...(char.importance ? [{ texte: t(LIBELLE_IMPORTANCE[char.importance]) }] : []),
        ...(resume ? [{ texte: resume, ton: 'lien' as const, titre: detailScenes(numeros) }] : []),
      ],
      actions: (
        <>
          <InclusionReference element={char} modifier={onUpdateCharacter} compacte />
          <button
            onClick={() => ouvrir(char)}
            aria-label={t("Modifier la fiche de {0}", char.name)}
            className="size-11 rounded-lg flex items-center justify-center text-slate-300 hover:text-white hover:bg-white/10 transition"
          >
            <i className="fas fa-pen text-xs" aria-hidden="true"></i>
          </button>
          <button
            onClick={() => onRemoveCharacter(char.id)}
            aria-label={t("Supprimer le personnage {0}", char.name)}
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
    focaliserFiche('perso', id);
  };

  return (
    <div className="collection w-full space-y-5 animate-fade-in pb-16">
      {relecture && characters.some(c => c.id === relecture.id) && (
        <button type="button" className="min-h-11 rounded-lg border border-sky-300/40 px-4 text-sky-200"
          onClick={() => ouvrir(characters.find(c => c.id === relecture.id), relecture.proposition)}>
          {t('Vérifier la fiche proposée par la relecture')}
        </button>
      )}
      <div className="outils-fiches">
        <details className="preferences-fiches"><summary><i aria-hidden="true" className="fas fa-sliders"/> Style · {reglages.resolution}</summary>
          <ReglagesReferences {...reglages} />
          <BilanReferences elements={characters} />
        </details>
        <button type="button" onClick={() => ouvrir()}
          className="min-h-11 shrink-0 px-4 py-2 bg-surface-highlight hover:bg-white/10 text-white rounded-xl text-sm font-semibold border border-white/10">
          <i className="fas fa-plus mr-2" aria-hidden="true" />{t('Ajouter un personnage')}
        </button>
      </div>
      <FiltreImportance elements={characters} actives={importances} onChange={setImportances} />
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
        nom={t("personnage")}
        exemple={t("Chercher un nom, un rôle, un trait")}
        planchesPossibles={characters.some((c) => Boolean(c.imageUrl))}
        sansEtat={comptes.faits === 0 && comptes.erreurs === 0}
      />

      {vue.densite !== 'cartes' ? (
        <VueCompacte
          lignes={lignes}
          densite={vue.densite}
          onOuvrir={ouvrirFiche}
          ratioImage="3 / 2"
          vide={t("Aucun personnage ne correspond à cette recherche.")}
        />
      ) : (
        <div className="planches-ref grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5 items-start">
          {!visibles.length&&<p className="vide-collection" role="status">{t("Aucun personnage ne correspond à cette recherche.")}</p>}
          {visibles.map(char => (
            <article key={char.id} id={ancre('perso', char.id)} className="min-w-0 bg-surface/75 border border-white/10 rounded-2xl p-4">
              <FichePersonnage char={char} avecImage />
              <div className="mt-2 border-t border-white/10 pt-2 flex flex-wrap gap-2 items-center justify-between">
                <InclusionReference element={char} modifier={onUpdateCharacter} />
                <div className="flex gap-3 ml-auto">
                  <button
                    onClick={() => ouvrir(char)}
                    aria-label={t("Modifier la fiche de {0}", char.name)}
                    className="size-11 rounded-lg flex items-center justify-center text-slate-200 hover:text-white hover:bg-white/10 transition"
                  >
                    <i className="fas fa-pen text-xs" aria-hidden="true"></i>
                  </button>
                  <button
                    onClick={() => onRemoveCharacter(char.id)}
                    aria-label={t("Supprimer le personnage {0}", char.name)}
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
        <button type="button" onClick={onGenerate}
          className="action-principale min-h-11 rounded-xl bg-indigo-600 px-6 py-3 text-white font-semibold">
          {t('Passer aux décors')}<i className="fas fa-arrow-right ml-2" aria-hidden="true" />
        </button>
      </div>

      {dialogue && (
        <EditionReference {...dialogue} nature='personnage'
          modifier={onUpdateCharacter} ajouter={onAddCharacter} chercher={onFindMoreCharacters}
          relire={onRegenerateText} arreter={onArreterRelecture}
        />
      )}
    </div>
  );
};

export default CharacterReview;
