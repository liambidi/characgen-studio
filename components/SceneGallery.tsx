import React, { useEffect, useId, useRef, useState } from 'react';
import type { Scene, Character, Environment } from '../types';
import { detailImage } from '../services/dataService';
import AvertissementPlanche from './AvertissementPlanche';
import CommandesValidationPlanche from './CommandesValidationPlanche';
import BarreVue, { useCollectionFiltree } from './BarreVue';
import VueCompacte, { PastilleEtat, type LigneCompacte } from './VueCompacte';
import { planAConfirmer, sceneARevoirPourLivre } from '../services/validationIllustration';
import ReferencesScene from './ReferencesScene';
import { ExtraitMarque } from './ExtraitScene';
import { useVueScenes } from './useVueScenes';
import '../styles/storyboard.css';
import '../styles/scenes.css';
import { t } from '../services/langue';

interface SceneGalleryProps {
  scenes: Scene[];
  projetId?: string;
  sceneCible?: string;
  allCharacters?: Character[];
  allEnvironments?: Environment[];
  onVoirDecoupage?: (id: string) => void;
  onRetry: (id: string) => void;
  onNextStep?: () => void;
  onEditImage?: (id: string) => void;
  onStop?: () => void;
  onValider?: (id: string, etat: 'validee' | 'a-corriger') => void;
  onRestaurer?: (id: string) => void;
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

function Passage({extrait,citation}:{extrait:string;citation?:string}){
  const [tout,voir]=useState(false);
  const position=citation?extrait.indexOf(citation):-1;
  const debut=position>165 ? Math.max(0,extrait.lastIndexOf(' ',position-115)) : 0;
  const fin=position>=0 ? position+citation!.length : Math.min(extrait.length,extrait.indexOf(' ',205)>0?extrait.indexOf(' ',205):extrait.length);
  const tronque=debut>0||fin<extrait.length;
  return <section className="source-livre">
  <h4>{t("Extrait du récit")}</h4>
  <blockquote>{tout? <ExtraitMarque texte={extrait} moment={citation}/> : <>
    {debut>0?'… ':''}{position>=0?<>{extrait.slice(debut,position)}<mark>{citation}</mark></>:extrait.slice(0,fin)}{position<0&&tronque?'…':''}
  </>}</blockquote>
  {citation&&position<0&&<blockquote><mark>{citation}</mark></blockquote>}
  {tronque&&<button className="lien" aria-expanded={tout} onClick={()=>voir(!tout)}>{tout?t("Réduire"):t("Lire la suite")}</button>}
  </section>
}
type Decision = 'a-verifier' | 'a-corriger' | 'validee';
const decision = (s: Scene): Decision | undefined =>
  s.imageUrl && s.status === 'completed' ? s.validationImage === 'generee' ? 'a-verifier' : s.validationImage : undefined;
const libelleDecision = (etat: Decision) => etat === 'validee' ? t("Validée") : etat === 'a-corriger' ? t("À corriger") : t("À vérifier");

const SceneGallery: React.FC<SceneGalleryProps> = ({
  scenes, projetId, sceneCible, allCharacters = [], allEnvironments = [], onVoirDecoupage, onRetry, onNextStep, onEditImage, onStop, onValider, onRestaurer, isGenerating, ratioImage = '16:9',
}) => {
  const vue = useVueScenes<Decision>('storyboard', scenes, projetId, sceneCible);
  const { selection, setSelection } = vue;
  const detail = vue.densite === 'cartes' || Boolean(selection);
  const [panneau, setPanneau] = useState<'illustration' | 'texte'>('illustration');
  const [outilsVisibles, setOutilsVisibles] = useState(Boolean(vue.recherche || vue.etat !== 'tous'));
  const titreScene = useRef<HTMLHeadingElement>(null);
  const agrandissement = useRef<HTMLDialogElement>(null);
  const titreSceneId = useId();
  const agrandissementId = useId();
  const filtresId = useId();
  const numeroDe = new Map(scenes.map((scene, index) => [scene.id, index + 1]));

  const { visibles: production, comptes } = useCollectionFiltree(
    scenes,
    vue.recherche,
    vue.etat,
    (scene) => [scene.title, scene.location, scene.description, ...(scene.charactersPresent || [])],
  );
  const decisions = (['a-verifier', 'a-corriger', 'validee'] as const);
  const reserves = scenes.filter(sceneARevoirPourLivre);
  const visibles = vue.filtre ? production.filter(s => decision(s) === vue.filtre) : production;
  const position = Math.max(0, visibles.findIndex(scene => scene.id === selection));
  const scene = visibles[position];
  const image = scene?.imageUrl;
  const extrait = scene?.originalTextExcerpt?.trim();
  const citation = scene?.momentIllustration || scene?.sourcesVisuelles?.find(c => c?.origine === 'extrait')?.texte;
  const deplacement = (direction: -1 | 1) => {
    const voisine = visibles[position + direction];
    if (voisine) setSelection(voisine.id);
  };
  const repere = useRef<HTMLElement>(null);
  const montrerScene = () => {
    titreScene.current?.focus({ preventScroll: true });
    repere.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
  };
  const ouvrirScene = (id: string) => {
    if (!visibles.some(s => s.id === id)) vue.effacer();
    vue.ouvrir(id);
    setPanneau('illustration');
    requestAnimationFrame(montrerScene);
  };
  useEffect(() => {
    if (!sceneCible) return;
    if (!visibles.some(s => s.id === sceneCible)) vue.effacer();
    const frame = requestAnimationFrame(()=>{if(repere.current && repere.current.getBoundingClientRect().top>window.innerHeight*.65)montrerScene()});
    return () => cancelAnimationFrame(frame);
    // Le lien s'applique à l'arrivée, jamais après une décision de l'utilisateur.
  }, [sceneCible]);
  const navigation = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = navigation.current;
    const bouton = nav?.querySelector<HTMLElement>('[aria-current=true]');
    if (!nav || !bouton) return;
    if(nav.scrollWidth>nav.clientWidth+4 && (bouton.offsetLeft<nav.scrollLeft||bouton.offsetLeft+bouton.offsetWidth>nav.scrollLeft+nav.clientWidth)){
     nav.scrollLeft=bouton.offsetLeft-(nav.clientWidth-bouton.offsetWidth)/2;
    }
    if (bouton.offsetTop < nav.scrollTop || bouton.offsetTop + bouton.offsetHeight > nav.scrollTop + nav.clientHeight) {
      nav.scrollTop = bouton.offsetTop - (nav.clientHeight - bouton.offsetHeight) / 2;
    }
  }, [scene?.id, detail, vue.filtre]);
  const suivante = !detail ? reserves[0] : reserves.find(s => numeroDe.get(s.id) > (numeroDe.get(scene?.id) || 0)) ||
    reserves.find(s => s.id !== scene?.id);
  const aCorriger = scenes.filter(s => decision(s) === 'a-corriger').length;

  const illustrees = scenes.filter(scene => scene.status === 'completed' && scene.imageUrl).length;
  const erreurs = scenes.filter(scene => scene.status === 'error').length;
  const generationActive = isGenerating || scenes.some(scene => scene.status === 'generating');

  const lignes: LigneCompacte[] = detail ? [] : visibles.map((scene) => {
    const presents = (scene.charactersPresent || []).filter(Boolean);
    return {
      id: scene.id,
      rang: numeroDe.get(scene.id),
      nom: scene.title,
      sousTitre: scene.location,
      vignette: scene.imageUrl,
      statut: scene.status ?? 'pending',
      validationImage: scene.imageUrl ? scene.validationImage : undefined,
      detail: scene.status === 'error'
        ? scene.errorMessage
        : presents.length > 0 ? t("Avec {0}", presents.join(', ')) : undefined,
      etiquettes: [
        ...(presents.length > 0 ? [{ texte: `${presents.length} pers.`, ton: 'lien' as const, titre: presents.join(', ') }] : []),
        ...(scene.reperageIncertain ? [{ texte: t("Repérage incertain"), ton: 'alerte' as const }] : []),
      ],
      actions: (
        <>
          {scene.status === 'error' && (
            <button type="button" onClick={() => onRetry(scene.id)} disabled={generationActive}
              aria-label={t("Relancer l’illustration de {0}", scene.title)}
              className="storyboard__outil text-amber-300">
              <i className="fas fa-rotate-right" aria-hidden="true"></i>
            </button>
          )}
          {scene.imageUrl && (
            <button type="button" onClick={() => telechargerImage(scene)}
              aria-label={t("Télécharger l’illustration de {0}", scene.title)} className="storyboard__outil">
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
            {isGenerating ? t("Illustration en cours · ") : ''}
            {t(illustrees === 1 ? "{0} scène illustrée sur {1}" : "{0} scènes illustrées sur {1}", illustrees, scenes.length)}
            {aCorriger > 0 && <span className="text-amber-200"> · {t("{0} à corriger", aCorriger)}</span>}
            {erreurs > 0 && <span className="text-amber-300"> · {erreurs}{" " + t("en erreur")}</span>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 print:hidden">
          {isGenerating && onStop && (
            <button type="button" onClick={onStop} className="storyboard__outil border-red-500/30 text-red-300">
              <i className="fas fa-stop" aria-hidden="true"></i>{" " + t("Arrêter")}
            </button>
          )}
          {!isGenerating && scenes.length > 0 && onNextStep && (
            <div className="flex flex-wrap items-center gap-2">
              {reserves.length > 0 && <span className="text-sm text-amber-200">{t("{0} à revoir avant export", reserves.length)}</span>}
              <button type="button" onClick={onNextStep} className="storyboard__outil action-principale suite-originale">
                <i className="fas fa-book-open" aria-hidden="true" />{t("Voir le livre")}
              </button>
            </div>
          )}
        </div>
      </header>

      <div className="commandes-lecture">
      <button type="button" className="storyboard__outils-mobile storyboard__outil"
        aria-expanded={outilsVisibles} aria-controls={filtresId} onClick={() => setOutilsVisibles(ouverts => !ouverts)}>
        <i className="fas fa-sliders" aria-hidden="true"></i>{" " + t("Recherche et vues")}
        {(vue.recherche.trim() || vue.etat !== 'tous') && <span> · {visibles.length}{" " + t("résultat")}{visibles.length !== 1 ? 's' : ''}</span>}
        <i className={`fas ${outilsVisibles ? 'fa-chevron-up' : 'fa-chevron-down'}`} aria-hidden="true"></i>
      </button>
      <div id={filtresId} className="storyboard__filtres">
        <BarreVue
          recherche={vue.recherche}
          onRecherche={valeur => { vue.setRecherche(valeur); vue.setSelection(undefined); }}
          etat={vue.etat}
          onEtat={valeur => { vue.setEtat(valeur); vue.setSelection(undefined); }}
          densite={vue.densite}
          onDensite={vue.setDensite}
          comptes={comptes}
          visibles={visibles.length}
          nom={t("scène")}
          exemple={t("Titre, lieu ou personnage")}
          libelleRecherche={t("Rechercher une scène")}
          libelleCartes={t("Scène")}
          masquerTotal
          planchesPossibles={scenes.some(scene => Boolean(scene.imageUrl))}
        />
      </div>

      <details className="decisions"><summary><i className="fas fa-sliders"/> {t('Décision de relecture')}{vue.filtre && ' · '+libelleDecision(vue.filtre)}</summary><div className="storyboard-decisions" onClick={e=>{const d=e.currentTarget.closest('details');if(d&&(e.target as HTMLElement).closest('button')){d.open=false;d.querySelector('summary')?.focus()}}} role="group" aria-label={t("Décision de relecture")}>
        <button type="button" className="scene-filtre" aria-pressed={!vue.filtre && vue.etat === 'tous' && !vue.recherche}
          onClick={() => { vue.effacer(); setSelection(undefined); }}>{t("Toutes les scènes")} <strong>{scenes.length}</strong></button>
        {decisions.map(etat => {
          const nombre = production.filter(s => decision(s) === etat).length;
          return <button type="button" key={etat} className="scene-filtre" aria-pressed={vue.filtre === etat}
            disabled={nombre === 0 && vue.filtre !== etat}
            onClick={() => { vue.setFiltre(vue.filtre === etat ? '' : etat); setSelection(undefined); }}>
            {etat === 'validee' ? t("Validées") : libelleDecision(etat)} <strong>{nombre}</strong>
          </button>;
        })}
        {suivante && <button type="button" className="scene-reference" onClick={() => ouvrirScene(suivante.id)}>
          {t("Prochaine planche à revoir")} <i className="fas fa-arrow-right" aria-hidden="true" />
        </button>}
      </div>
      </details>
      </div>
      {detail && vue.densite !== 'cartes' && (
        <button type="button" className="scene-reference justify-self-start" onClick={vue.revenir}>
          <i className="fas fa-arrow-left" aria-hidden="true" />
          {vue.densite === 'planches' ? t("Retour aux planches") : t("Retour à la liste")}
        </button>
      )}

      {!detail && vue.densite !== 'cartes' ? (
        <VueCompacte lignes={lignes} densite={vue.densite} onOuvrir={ouvrirScene} ratioImage={ratioImage}
          vide={t("Aucune scène ne correspond à cette recherche.")} />
      ) : scene ? (
        <div className="storyboard__grille">
          <nav ref={navigation} className="storyboard__scenes" aria-label={t("Scènes du storyboard")}>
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
                      <span className="storyboard__numero">{String(numeroDe.get(element.id)).padStart(2,'0')}</span>
                      {element.title}
                      {decision(element) && <span className={decision(element) === 'validee' ? 'block font-normal text-emerald-200' : 'block text-amber-200'}>
                        {libelleDecision(decision(element))}
                      </span>}
                    </span>
                    <PastilleEtat statut={element.status ?? 'pending'} validationImage={element.validationImage} />
                  </button>
                </li>
              ))}
            </ol>
          </nav>

          <article ref={repere} className="storyboard__detail" aria-labelledby={titreSceneId}>
            <header className="storyboard__detail-entete">
              <label className="storyboard__select-scene">
            <span className="sr-only">{t("Choisir une scène")}</span>
            <span className="scene-courante" aria-hidden="true">
              <strong>{numeroDe.get(scene.id)}. {scene.title}</strong>
              {decision(scene) && <small>{libelleDecision(decision(scene)!)}</small>}
              <i className="fas fa-chevron-down" />
            </span>
            <select value={scene.id} onChange={(event) => setSelection(event.target.value)}>
              {visibles.map(element => (
                <option key={element.id} value={element.id}>{numeroDe.get(element.id)}. {element.title}{decision(element) && ' · ' + libelleDecision(decision(element))}</option>
              ))}
            </select>
          </label>
              <div aria-live="polite">

                <h3 ref={titreScene} id={titreSceneId} tabIndex={-1}>{scene.title}</h3>
              </div>
              <div className="storyboard__navigation"><i className="pagination">{numeroDe.get(scene.id)} / {scenes.length}</i>
                <button type="button" className="storyboard__outil" onClick={() => deplacement(-1)}
                  disabled={position === 0} aria-label={t("Scène précédente parmi les résultats")}>
                  <i className="fas fa-chevron-left" aria-hidden="true"></i>
                </button>
                <button type="button" className="storyboard__outil" onClick={() => deplacement(1)}
                  disabled={position === visibles.length - 1} aria-label={t("Scène suivante parmi les résultats")}>
                  <i className="fas fa-chevron-right" aria-hidden="true"></i>
                </button>
              </div>
            </header>

            <div className="storyboard__panneaux" role="group" aria-label={t("Contenu de la scène")}>
              <button type="button" className="storyboard__outil" aria-pressed={panneau === 'illustration'}
                onClick={() => setPanneau('illustration')}>Illustration</button>
              <button type="button" className="storyboard__outil" aria-pressed={panneau === 'texte'}
                onClick={() => setPanneau('texte')}>{t("Texte source")}</button>
            </div>

            <div className={panneau === 'texte' ? 'storyboard-visuel storyboard__masque-mobile' : 'storyboard-visuel'}>
              {image ? (
                <>
                  <button key={scene.id} type="button" aria-label={t("Agrandir")+" · "+scene.title} title={t("Agrandir")} className="storyboard__illustration" data-repere="planche" onClick={()=>agrandissement.current?.showModal()}>
                    <img src={image} alt={t("Illustration de la scène {0}", scene.title)} />
                  </button>
                  {citation && <blockquote className="storyboard-citation-mobile">{citation}</blockquote>}
                  <p role="status" className="mt-2 text-base font-semibold text-slate-100">
                    {scene.status === 'generating' ? t("Nouvelle illustration en cours") :
                      scene.status === 'error' ? scene.errorMessage || t("Illustration impossible") :
                      scene.validationImage === 'validee' ? t("Illustration validée") :
                      decision(scene) === 'a-verifier' ? t("Illustration à vérifier") :
                      scene.validationImage === 'a-corriger' ? t("Illustration à corriger") : t("Illustration générée")}
                  </p>
                  <div className="validation-mobile">
                    {onValider && scene.status === 'completed' && (
                      <CommandesValidationPlanche choix={scene.validationImage} disabled={generationActive}
                        onChoisir={etat => onValider(scene.id, etat)} />
                    )}
                  </div>
                  <div className="storyboard__actions-image" role="group" aria-label={t("Outils de l’image")}>
                    {scene.imagePrecedente && onRestaurer &&
                      <button type="button" className="storyboard__outil" onClick={() => onRestaurer(scene.id)}
                        disabled={generationActive}>{t("Restaurer la planche précédente")}</button>}
                    <button type="button" className="storyboard__outil" onClick={() => agrandissement.current?.showModal()}>
                      <i className="fas fa-expand" aria-hidden="true"></i>{" " + t("Agrandir")}
                    </button>
                    {onEditImage && (
                      <button type="button" className="storyboard__outil" onClick={() => onEditImage(scene.id)} disabled={generationActive}>
                        <i className="fas fa-wand-magic-sparkles" aria-hidden="true"></i>{" " + t("Retoucher")}
                      </button>
                    )}
                    <button type="button" className="storyboard__outil" onClick={() => onRetry(scene.id)} disabled={generationActive}>
                      <i className="fas fa-rotate-right" aria-hidden="true"></i>{" " + t("Régénérer")}
                    </button>
                    <button type="button" className="storyboard__outil" onClick={() => telechargerImage(scene)}>
                      <i className="fas fa-download" aria-hidden="true"></i>{" " + t("Télécharger")}
                    </button>
                  </div>
                  <dialog ref={agrandissement} aria-labelledby={agrandissementId} className="storyboard__agrandissement">
                    <form method="dialog">
                      <h4 id={agrandissementId}>{scene.title}</h4>
                      <button type="submit" className="storyboard__outil" aria-label={t("Fermer l’illustration agrandie")}>
                        <i className="fas fa-xmark" aria-hidden="true"></i>
                      </button>
                    </form>
                    <img src={image} alt={t("Illustration de la scène {0}", scene.title)} />
                  </dialog>
                </>
              ) : (
                <div className="storyboard__attente">
                  {scene.status === 'generating' ? (
                    <p role="status"><i className="fas fa-spinner fa-spin mr-2" aria-hidden="true"></i>{" " + t("Illustration en cours")}</p>
                  ) : scene.status === 'error' ? (
                    <>
                      <p className="font-semibold text-red-300">{t("Illustration impossible")}</p>
                      {scene.errorMessage && <details key={scene.id}><summary>{t("Voir la raison")}</summary><p>{scene.errorMessage}</p></details>}
                      <button type="button" className="storyboard__outil" onClick={() => onRetry(scene.id)} disabled={generationActive}>
                        <i className="fas fa-rotate-right" aria-hidden="true"></i>{" " + t("Réessayer")}
                      </button>
                    </>
                  ) : (
                    <p>{t("Aucune illustration pour cette scène.")}</p>
                  )}
                </div>
              )}
            </div>

            <div className="storyboard__texte">
              <div className={panneau === 'illustration' ? 'storyboard__masque-mobile' : undefined}>
              {extrait ? <Passage key={scene.id} extrait={extrait} citation={citation}/> : <p>{t("Aucun extrait du récit n’est associé à cette scène.")}</p>}
              </div>
              {planAConfirmer(scene) && <p className="mt-2 font-semibold text-amber-200">{t("Vérifiez aussi l’extrait et la description dans le découpage.")}</p>}
              <ReferencesScene scene={scene} scenes={scenes} personnages={allCharacters} decors={allEnvironments} onOuvrir={ouvrirScene} />
              {onVoirDecoupage && (
                <button type="button" className="scene-reference my-3" onClick={() => onVoirDecoupage(scene.id)}>
                  <i className="fas fa-pen" aria-hidden="true" />{t("Modifier la description")}
                </button>
              )}
              <div className="validation-large">
                {onValider && scene.status === 'completed' && (
                      <CommandesValidationPlanche choix={scene.validationImage} disabled={generationActive}
                        onChoisir={etat => onValider(scene.id, etat)} />
                    )}
              </div>
              <details className="storyboard__description" key={scene.id}>
                <summary>{t("Détails de la scène")}</summary>
                {scene.description && <p>{scene.description}</p>}
                {scene.location && <p><strong>{t("Lieu")}</strong> · {scene.location}</p>}
                <p><strong>{t("Personnages présents")}</strong> · {scene.charactersPresent?.filter(Boolean).join(', ') || t("Aucun identifié")}</p>
                {scene.reperageIncertain && <p className="text-amber-300">{t("Repérage incertain")}</p>}
              </details>
            </div>
          </article>
        </div>
      ) : (
        <p className="vue-vide" role="status">
          {scenes.length ? t("Aucune scène ne correspond à cette recherche.") : t("Le storyboard ne contient encore aucune scène.")}
        </p>
      )}

      <details className="storyboard__avertissement">
        <summary>{t("À vérifier dans les illustrations")}</summary>
        <AvertissementPlanche avecRelance />
      </details>
    </section>
  );
};

export default SceneGallery;
