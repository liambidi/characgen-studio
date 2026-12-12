import React, { useId, useRef, useState } from 'react';
import type { Scene } from '../types';
import { detailImage } from '../services/dataService';
import AvertissementPlanche from './AvertissementPlanche';
import BarreVue, { useCollectionFiltree, useReglagesVue } from './BarreVue';
import VueCompacte, { PastilleEtat, type LigneCompacte } from './VueCompacte';
import '../styles/storyboard.css';

interface SceneGalleryProps {
  scenes: Scene[];
  onRestart: () => void;
  onRetry: (id: string) => void;
  onNextStep?: () => void;
  onEditImage?: (id: string) => void;
  onStop?: () => void;
  isGenerating: boolean;
  ratioImage?: string;
}

const telechargerImage = (scene: Scene) => {
  if (!scene.imageUrl) return;
  const { extension } = detailImage(scene.imageUrl);
  const link = document.createElement('a');
  link.href = scene.imageUrl;
  link.download = `Scene_${scene.title.replace(/\s+/g, '_')}.${extension}`;
  document.body.appendChild(link);
  link.click();
  link.remove();
};

const SceneGallery: React.FC<SceneGalleryProps> = ({
  scenes, onRestart, onRetry, onNextStep, onEditImage, onStop, isGenerating, ratioImage = '16:9',
}) => {
  const vue = useReglagesVue('storyboard');
  const [selection, setSelection] = useState<string>();
  const [panneau, setPanneau] = useState<'illustration' | 'texte'>('illustration');
  const [outilsVisibles, setOutilsVisibles] = useState(false);
  const titreScene = useRef<HTMLHeadingElement>(null);
  const agrandissement = useRef<HTMLDialogElement>(null);
  const titreSceneId = useId();
  const agrandissementId = useId();
  const filtresId = useId();
  const numeroDe = new Map(scenes.map((scene, index) => [scene.id, index + 1]));

  const { visibles, comptes } = useCollectionFiltree(
    scenes,
    vue.recherche,
    vue.etat,
    (scene) => [scene.title, scene.location, scene.description, ...(scene.charactersPresent || [])],
  );
  const position = Math.max(0, visibles.findIndex(scene => scene.id === selection));
  const scene = visibles[position];
  const image = scene?.status === 'completed' ? scene.imageUrl : undefined;
  const extrait = scene?.originalTextExcerpt?.trim();
  const deplacement = (direction: -1 | 1) => {
    const voisine = visibles[position + direction];
    if (voisine) setSelection(voisine.id);
  };
  const ouvrirScene = (id: string) => {
    setSelection(id);
    vue.setDensite('cartes');
    requestAnimationFrame(() => titreScene.current?.focus());
  };

  const illustrees = scenes.filter(scene => scene.status === 'completed' && scene.imageUrl).length;
  const erreurs = scenes.filter(scene => scene.status === 'error').length;
  const generationActive = isGenerating || scenes.some(scene => scene.status === 'generating');

  const lignes: LigneCompacte[] = vue.densite === 'cartes' ? [] : visibles.map((scene) => {
    const presents = (scene.charactersPresent || []).filter(Boolean);
    return {
      id: scene.id,
      rang: numeroDe.get(scene.id),
      nom: scene.title,
      sousTitre: scene.location,
      vignette: scene.imageUrl,
      statut: scene.status ?? 'pending',
      detail: scene.status === 'error'
        ? scene.errorMessage
        : presents.length > 0 ? `Avec ${presents.join(', ')}` : undefined,
      etiquettes: [
        ...(presents.length > 0 ? [{ texte: `${presents.length} pers.`, ton: 'lien' as const, titre: presents.join(', ') }] : []),
        ...(scene.reperageIncertain ? [{ texte: 'Repérage incertain', ton: 'alerte' as const }] : []),
      ],
      actions: (
        <>
          {scene.status === 'error' && (
            <button type="button" onClick={() => onRetry(scene.id)} disabled={generationActive}
              aria-label={`Relancer l’illustration de ${scene.title}`}
              className="storyboard__outil text-amber-300">
              <i className="fas fa-rotate-right" aria-hidden="true"></i>
            </button>
          )}
          {scene.imageUrl && (
            <button type="button" onClick={() => telechargerImage(scene)}
              aria-label={`Télécharger l’illustration de ${scene.title}`} className="storyboard__outil">
              <i className="fas fa-download" aria-hidden="true"></i>
            </button>
          )}
        </>
      ),
    };
  });

  return (
    <section className="storyboard" aria-labelledby="titre-storyboard">
      <header className="storyboard__entete">
        <div>
          <h2 id="titre-storyboard" className="text-3xl font-heading font-bold text-white">Storyboard</h2>
          <p className="mt-1 text-sm text-slate-300" role="status">
            {isGenerating ? 'Illustration en cours · ' : ''}
            {illustrees} scène{illustrees !== 1 ? 's' : ''} illustrée{illustrees !== 1 ? 's' : ''} sur {scenes.length}
            {erreurs > 0 && <span className="text-amber-300"> · {erreurs} en erreur</span>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 print:hidden">
          {isGenerating && onStop && (
            <button type="button" onClick={onStop} className="storyboard__outil border-red-500/30 text-red-300">
              <i className="fas fa-stop" aria-hidden="true"></i> Arrêter
            </button>
          )}
          {!isGenerating && <button type="button" className="storyboard__outil" onClick={onRestart}>Nouveau projet</button>}
          {!isGenerating && illustrees > 0 && onNextStep && (
            <div className="action-fixe-mobile">
              <button type="button" onClick={onNextStep}
                className="min-h-11 rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-5 py-2 text-sm font-bold text-slate-950 hover:from-amber-300 hover:to-amber-400">
                <i className="fas fa-book-open mr-2" aria-hidden="true"></i> Voir le livre
              </button>
            </div>
          )}
        </div>
      </header>

      <button type="button" className="storyboard__outils-mobile storyboard__outil"
        aria-expanded={outilsVisibles} aria-controls={filtresId} onClick={() => setOutilsVisibles(ouverts => !ouverts)}>
        <i className="fas fa-sliders" aria-hidden="true"></i> Recherche et vues
        {(vue.recherche.trim() || vue.etat !== 'tous') && <span> · {visibles.length} résultat{visibles.length !== 1 ? 's' : ''}</span>}
        <i className={`fas ${outilsVisibles ? 'fa-chevron-up' : 'fa-chevron-down'}`} aria-hidden="true"></i>
      </button>
      <div id={filtresId} className="storyboard__filtres">
        <BarreVue
          recherche={vue.recherche}
          onRecherche={vue.setRecherche}
          etat={vue.etat}
          onEtat={vue.setEtat}
          densite={vue.densite}
          onDensite={vue.setDensite}
          comptes={comptes}
          visibles={visibles.length}
          nom="scène"
          exemple="Titre, lieu ou personnage"
          libelleRecherche="Rechercher une scène"
          libelleCartes="Scène"
          masquerTotal
          planchesPossibles={scenes.some(scene => Boolean(scene.imageUrl))}
        />
      </div>

      {vue.densite !== 'cartes' ? (
        <VueCompacte lignes={lignes} densite={vue.densite} onOuvrir={ouvrirScene} ratioImage={ratioImage}
          vide="Aucune scène ne correspond à cette recherche." />
      ) : scene ? (
        <div className="storyboard__grille">
          <nav className="storyboard__scenes" aria-label="Scènes du storyboard">
            <ol>
              {visibles.map(element => (
                <li key={element.id}>
                  <button type="button" className="storyboard__scene"
                    aria-current={element.id === scene.id ? 'true' : undefined}
                    onClick={() => setSelection(element.id)}>
                    <span className="storyboard__miniature" aria-hidden="true">
                      {element.imageUrl ? <img src={element.imageUrl} alt="" loading="lazy" decoding="async" />
                        : <i className="fas fa-image" />}
                    </span>
                    <span className="storyboard__nom-scene">
                      <span className="storyboard__numero">{numeroDe.get(element.id)}</span>
                      {element.title}
                    </span>
                    <PastilleEtat statut={element.status ?? 'pending'} />
                  </button>
                </li>
              ))}
            </ol>
          </nav>

          <label className="storyboard__select-scene">
            <span className="sr-only">Choisir une scène</span>
            <select value={scene.id} onChange={(event) => setSelection(event.target.value)}>
              {visibles.map(element => (
                <option key={element.id} value={element.id}>{numeroDe.get(element.id)}. {element.title}</option>
              ))}
            </select>
          </label>

          <article className="storyboard__detail" aria-labelledby={titreSceneId}>
            <header className="storyboard__detail-entete">
              <div aria-live="polite">
                <p className="storyboard__numero">Scène {numeroDe.get(scene.id)} sur {scenes.length}</p>
                <h3 ref={titreScene} id={titreSceneId} tabIndex={-1}>{scene.title}</h3>
              </div>
              <div className="storyboard__navigation">
                <button type="button" className="storyboard__outil" onClick={() => deplacement(-1)}
                  disabled={position === 0} aria-label="Scène précédente parmi les résultats">
                  <i className="fas fa-chevron-left" aria-hidden="true"></i>
                </button>
                <button type="button" className="storyboard__outil" onClick={() => deplacement(1)}
                  disabled={position === visibles.length - 1} aria-label="Scène suivante parmi les résultats">
                  <i className="fas fa-chevron-right" aria-hidden="true"></i>
                </button>
              </div>
            </header>

            <div className="storyboard__panneaux" role="group" aria-label="Contenu de la scène">
              <button type="button" className="storyboard__outil" aria-pressed={panneau === 'illustration'}
                onClick={() => setPanneau('illustration')}>Illustration</button>
              <button type="button" className="storyboard__outil" aria-pressed={panneau === 'texte'}
                onClick={() => setPanneau('texte')}>Texte source</button>
            </div>

            <div className={panneau === 'texte' ? 'storyboard__masque-mobile' : undefined}>
              {image ? (
                <>
                  <div className="storyboard__illustration">
                    <img src={image} alt={`Illustration de la scène ${scene.title}`} />
                  </div>
                  <div className="storyboard__actions-image">
                    <button type="button" className="storyboard__outil" onClick={() => agrandissement.current?.showModal()}>
                      <i className="fas fa-expand" aria-hidden="true"></i> Agrandir
                    </button>
                    {onEditImage && (
                      <button type="button" className="storyboard__outil" onClick={() => onEditImage(scene.id)} disabled={generationActive}>
                        <i className="fas fa-wand-magic-sparkles" aria-hidden="true"></i> Retoucher
                      </button>
                    )}
                    <button type="button" className="storyboard__outil" onClick={() => onRetry(scene.id)} disabled={generationActive}>
                      <i className="fas fa-rotate-right" aria-hidden="true"></i> Régénérer
                    </button>
                    <button type="button" className="storyboard__outil" onClick={() => telechargerImage(scene)}>
                      <i className="fas fa-download" aria-hidden="true"></i> Télécharger
                    </button>
                  </div>
                  <dialog ref={agrandissement} aria-labelledby={agrandissementId} className="storyboard__agrandissement">
                    <form method="dialog">
                      <h4 id={agrandissementId}>{scene.title}</h4>
                      <button type="submit" className="storyboard__outil" aria-label="Fermer l’illustration agrandie">
                        <i className="fas fa-xmark" aria-hidden="true"></i>
                      </button>
                    </form>
                    <img src={image} alt={`Illustration de la scène ${scene.title}`} />
                  </dialog>
                </>
              ) : (
                <div className="storyboard__attente">
                  {scene.status === 'generating' ? (
                    <p role="status"><i className="fas fa-spinner fa-spin mr-2" aria-hidden="true"></i> Illustration en cours</p>
                  ) : scene.status === 'error' ? (
                    <>
                      <p className="font-semibold text-red-300">Illustration impossible</p>
                      {scene.errorMessage && <details key={scene.id}><summary>Voir la raison</summary><p>{scene.errorMessage}</p></details>}
                      <button type="button" className="storyboard__outil" onClick={() => onRetry(scene.id)} disabled={generationActive}>
                        <i className="fas fa-rotate-right" aria-hidden="true"></i> Réessayer
                      </button>
                    </>
                  ) : (
                    <p>Aucune illustration pour cette scène.</p>
                  )}
                </div>
              )}
            </div>

            <div className={`storyboard__texte${panneau === 'illustration' ? ' storyboard__masque-mobile' : ''}`}>
              <h4>Extrait du récit</h4>
              {extrait ? <blockquote>{extrait}</blockquote> : <p>Aucun extrait du récit n’est associé à cette scène.</p>}
              <details className="storyboard__description" key={scene.id}>
                <summary>Détails de la scène</summary>
                {scene.description && <p>{scene.description}</p>}
                {scene.location && <p><strong>Lieu</strong> · {scene.location}</p>}
                <p><strong>Personnages présents</strong> · {scene.charactersPresent?.filter(Boolean).join(', ') || 'Aucun identifié'}</p>
                {scene.reperageIncertain && <p className="text-amber-300">Repérage incertain</p>}
              </details>
            </div>
          </article>
        </div>
      ) : (
        <p className="vue-vide" role="status">
          {scenes.length ? 'Aucune scène ne correspond à cette recherche.' : 'Le storyboard ne contient encore aucune scène.'}
        </p>
      )}

      <details className="storyboard__avertissement">
        <summary>À vérifier dans les illustrations</summary>
        <AvertissementPlanche avecRelance />
      </details>
    </section>
  );
};

export default SceneGallery;
