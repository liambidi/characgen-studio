import { ChampDiffere, LieuScene, DescriptionScene } from './ChampsScript';
import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Scene, Character, Environment } from '../types';
import { notifier } from '../services/notifications';
// La même règle de rapprochement des noms que le serveur, prise à sa source.
// Le fichier partagé ne fait aucun import et n'a aucun effet de bord.
import { indicesDescriptionsIdentiques, personnageDuCasting, textesDeLaSceneIllustree } from '../netlify/shared/analyse';
import AvertissementPlanche from './AvertissementPlanche';
import BarreVue, { useCollectionFiltree } from './BarreVue';
import VueCompacte, { type LigneCompacte } from './VueCompacte';
import ExtraitScene from './ExtraitScene';
import ReferencesScene from './ReferencesScene';
import { useVueScenes } from './useVueScenes';
import '../styles/scenes.css';
import { ancre } from '../services/vue';
import { t } from '../services/langue';
import { calculerBilanScript } from '../services/bilanScript';
import { illustrationAAchever, momentDansExtrait, planAConfirmer } from '../services/validationIllustration';

type FiltreBilan = 'retrouves' | 'manquants' | 'citations' | 'sansCitation' | 'produites' | 'sansImage' | 'plans';

interface SceneReviewProps {
  recit: string;
  projetId?: string;
  sceneCible?: string;
  onVoirPlanche?: (id: string) => void;
  scenes: Scene[];
  /**
   * Etape en cours quand des scenes arrivent encore, chaine vide sinon.
   *
   * L'ecran s'ouvre des la premiere scene prete : sans ce bandeau, on croirait
   * que le decoupage n'a trouve que trois scenes alors qu'il en fabrique encore.
   */
  enCours?: string;
  decoupageIncomplet?: boolean;
  allCharacters: Character[];
  allEnvironments: Environment[];
  onRemoveScene: (id: string) => void;
  onAddScene: (method: 'manual' | 'ai', data: any, insertIndex?: number) => Promise<boolean>;
  onUpdateScene: (id: string, data: Partial<Scene>) => boolean;
  onRelireDescription?: (id: string) => void;
  sceneEnRelecture?: string | null;
  relectureIndisponible?: boolean;
  onFindMoreScenes: (count?: number, hints?: string) => Promise<void>;
  onGenerateScenes: () => void;
  onMoveScene: (id: string, direction: 'up' | 'down') => void;
  onAutoSort: () => void;
  // New props for environment editing
  onAddEnvironment: (data: any) => Promise<string>; 
  onUpdateEnvironment: (id: string, data: Partial<Environment>) => void;
  /**
   * Le bloc de réglage du format, fourni tel quel par l'application.
   *
   * Trois props le décrivaient auparavant, `selectedFormat`, `onFormatChange`
   * et `bookFormats`, et cet écran dessinait lui-même la grille de dix boutons.
   * Il n'a aucune raison de connaître les formats : le réglage est désormais un
   * composant à part, posé aussi avant la génération des décors, et ce fichier
   * se contente de lui faire une place.
   */
  reglagesFormat?: React.ReactNode;
}

const SceneReview: React.FC<SceneReviewProps> = ({
  recit, projetId, sceneCible, onVoirPlanche,
  scenes,
  enCours = '',
  decoupageIncomplet = false,
  allCharacters,
  allEnvironments = [],
  onRemoveScene,
  onAddScene,
  onUpdateScene,
  onRelireDescription,
  sceneEnRelecture,
  relectureIndisponible,
  onFindMoreScenes,
  onGenerateScenes,
  onMoveScene,
  onAutoSort,
  onAddEnvironment,
  onUpdateEnvironment,
  reglagesFormat
}) => {
  const [modifierExtrait, setModifierExtrait] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [modalMode, setModalMode] = useState<'add' | 'edit'>('add');
  const [addMethod, setAddMethod] = useState<'manual' | 'ai' | 'scan'>('ai');
  const [isProcessing, setIsProcessing] = useState(false);
  
  const [editingSceneId, setEditingSceneId] = useState<string | null>(null);
  const [insertIndex, setInsertIndex] = useState<number | undefined>(undefined);

  // Inline Character Edit State
  const [inlineCharEditId, setInlineCharEditId] = useState<string | null>(null);

  // Environment Modal State
  const [showEnvModal, setShowEnvModal] = useState(false);
  const dialogueScene = useRef<HTMLDialogElement>(null);
  const dialogueDecor = useRef<HTMLDialogElement>(null);
  const champExtrait = useRef<HTMLTextAreaElement>(null);
  const titreDialogueScene = useId();
  const titreDialogueDecor = useId();
  useLayoutEffect(() => {
    if (showModal && dialogueScene.current && !dialogueScene.current.open) dialogueScene.current.showModal();
    if (showModal && modifierExtrait && modalMode === 'edit') {
      champExtrait.current?.focus();
      champExtrait.current?.scrollIntoView({ block: 'center', behavior: 'instant' });
    }
  }, [showModal, modifierExtrait, modalMode]);
  useLayoutEffect(() => {
    if (showEnvModal && dialogueDecor.current && !dialogueDecor.current.open) dialogueDecor.current.showModal();
  }, [showEnvModal]);
  const fermerScene = () => dialogueScene.current?.close();
  const fermerDecor = () => dialogueDecor.current?.close();
  const [envForm, setEnvForm] = useState<{id?: string, name: string, type: any, description: string, mood: string}>({
      name: '', type: 'indoor', description: '', mood: ''
  });

  // Scan State
  const [scanCount, setScanCount] = useState<number>(1);
  const [scanHints, setScanHints] = useState<string>('');

  const [manualForm, setManualForm] = useState<{
    title: string, 
    location: string,
    environmentId?: string, 
    environmentDetail: string, 
    description: string, 
    originalTextExcerpt: string,
    charactersPresent: string[],
    customVisualPrompt: string
  }>({
    title: '',
    location: '',
    environmentId: undefined,
    environmentDetail: '',
    description: '',
    originalTextExcerpt: '',
    charactersPresent: [],
    customVisualPrompt: ''
  });

  const [aiPrompt, setAiPrompt] = useState('');

  const vue = useVueScenes<FiltreBilan>('sequencier', scenes, projetId, sceneCible);
  const numeroDe = new Map(scenes.map((scene, index) => [scene.id, index + 1]));
  const descriptionsIdentiques = indicesDescriptionsIdentiques(scenes);
  const peutOuvrirStoryboard = scenes.some(scene => scene.imageUrl || !planAConfirmer(scene));
  const bilan = useMemo(() => calculerBilanScript(recit, scenes), [recit, scenes]);
  const groupes = useMemo(() => {
    const nonRetrouves = new Set([...bilan.sansExtrait, ...bilan.horsOrdre, ...bilan.introuvables]);
    const groupes: Record<FiltreBilan, Scene[]> = {
      retrouves: [], manquants: [], citations: [], sansCitation: [], produites: [], sansImage: [], plans: [],
    };
    scenes.forEach((s, i) => {
      groupes[nonRetrouves.has(i + 1) ? 'manquants' : 'retrouves'].push(s);
      const citation = s.momentIllustration && momentDansExtrait(s.momentIllustration, s.originalTextExcerpt);
      groupes[citation || s.sourcesVisuelles?.some(source => source?.texte?.trim()) ? 'citations' : 'sansCitation'].push(s);
      groupes[s.imageUrl && s.status === 'completed' ? 'produites' : 'sansImage'].push(s);
      if (planAConfirmer(s)) groupes.plans.push(s);
    });
    return groupes;
  }, [bilan, scenes]);
  const aGenerer = scenes.filter(scene => illustrationAAchever(scene) && !planAConfirmer(scene));
  const { visibles, comptes } = useCollectionFiltree(
    vue.filtre ? groupes[vue.filtre] : scenes, vue.recherche, vue.etat,
    (scene) => [scene.title, scene.location, scene.description, ...(scene.charactersPresent || [])],
  );
  const cible = vue.selection && scenes.find(s => s.id === vue.selection);
  const editionSeule = Boolean(cible && vue.densite !== 'cartes');
  const cartes = cible && (editionSeule || !visibles.includes(cible)) ? [cible] : visibles;

  const choisirGroupe = (groupe: FiltreBilan, libelle: string) => (
    <button type="button" className="scene-filtre" aria-pressed={vue.filtre === groupe}
      disabled={!groupes[groupe].length && vue.filtre !== groupe}
      onClick={() => {
        vue.setSelection(undefined);
        vue.effacer();
        if (vue.filtre !== groupe) vue.setFiltre(groupe);
      }}>
      {libelle} <strong>{groupes[groupe].length} / {scenes.length}</strong>
    </button>
  );

  const montrerFiche = (id: string) => {
    const bloc = document.getElementById(ancre('sequence', id));
    bloc?.focus({ preventScroll: true });
    bloc?.scrollIntoView({ block: 'start', behavior: 'instant' });
  };
  useEffect(() => {
    if (!sceneCible) return;
    const frame = requestAnimationFrame(() => {
      const bloc = document.getElementById(ancre('sequence', sceneCible));
      const cible = bloc?.querySelector<HTMLTextAreaElement>('[data-repere="description-visuelle"] textarea');
      if (!cible) return montrerFiche(sceneCible);
      cible.focus({ preventScroll: true });
      cible.scrollIntoView({ block: 'center', behavior: 'instant' });
    });
    return () => cancelAnimationFrame(frame);
  }, [sceneCible]);

  const lignes: LigneCompacte[] = visibles.map((scene) => {
    const personnages = (scene.charactersPresent || []).filter(Boolean);
    return {
      id: scene.id,
      rang: numeroDe.get(scene.id),
      nom: scene.title,
      sousTitre: scene.location,
      vignette: scene.imageUrl,
      statut: scene.status,
      validationImage: scene.imageUrl ? scene.validationImage : undefined,
      detail: scene.status === 'error'
        ? scene.errorMessage
        : personnages.length > 0 ? t("Avec {0}", personnages.join(', ')) : undefined,
      etiquettes: [
        ...(personnages.length > 0
          ? [{ texte: `${personnages.length} pers.`, ton: 'lien' as const, titre: personnages.join(', ') }]
          : []),
        ...(scene.reperageIncertain ? [{ texte: t("reperage incertain"), ton: 'alerte' as const }] : []),
        ...(descriptionsIdentiques.has((numeroDe.get(scene.id) || 1) - 1)
          ? [{ texte: t("Description identique"), ton: 'alerte' as const }] : []),
      ],
    };
  });

  const ouvrirScene = (id: string) => {
    vue.ouvrir(id);
    requestAnimationFrame(() => montrerFiche(id));
  };

  const openAddModal = (index?: number, methode: 'manual' | 'scan' = 'manual') => {
      setModalMode('add');
      setAddMethod(methode);
      setInsertIndex(index);
      setManualForm({ 
        title: '', 
        location: '', 
        environmentId: undefined,
        environmentDetail: '', 
        description: '', 
        originalTextExcerpt: '', 
        charactersPresent: [],
        customVisualPrompt: ''
      });
      setAiPrompt('');
      setScanCount(1);
      setScanHints('');
      setShowModal(true);
  };

  const openEditModal = (scene: Scene, extrait = false) => {
      setModifierExtrait(extrait);
      setModalMode('edit');
      setAddMethod('manual');
      setEditingSceneId(scene.id);
      setInsertIndex(undefined);
      setManualForm({
          title: scene.title,
          location: scene.location || '',
          environmentId: scene.environmentId,
          environmentDetail: scene.environmentDetail || '',
          description: scene.description,
          originalTextExcerpt: scene.originalTextExcerpt || '',
          // BUG FIX: Ensure charactersPresent is an array
          charactersPresent: [...(scene.charactersPresent || [])],
          customVisualPrompt: scene.customVisualPrompt || ''
      });
      setShowModal(true);
  };

  const openEnvModal = () => {
      if (manualForm.environmentId) {
          // Edit existing
          const env = allEnvironments.find(e => e.id === manualForm.environmentId);
          if (env) {
              setEnvForm({ id: env.id, name: env.name, type: env.type, description: env.description, mood: env.mood });
          }
      } else {
          // New
          setEnvForm({ name: manualForm.location || '', type: 'indoor', description: manualForm.environmentDetail || '', mood: '' });
      }
      setShowEnvModal(true);
  };

  const handleEnvSubmit = async () => {
      if (!envForm.name) { notifier(t("Donnez un nom à ce décor."), 'info'); return; }

      if (envForm.id) {
          onUpdateEnvironment(envForm.id, envForm);
          fermerDecor();
      } else {
          // Create new
          const newId = await onAddEnvironment(envForm);
          setManualForm(prev => ({ ...prev, environmentId: newId, location: envForm.name }));
          fermerDecor();
      }
  };

  const toggleCharInManual = (charName: string) => {
    setManualForm(prev => {
        const exists = prev.charactersPresent.includes(charName);
        return {
            ...prev,
            charactersPresent: exists 
                ? prev.charactersPresent.filter(c => c !== charName)
                : [...prev.charactersPresent, charName]
        };
    });
  };

  const toggleCharInScene = (scene: Scene, charName: string) => {
      const safeChars = (scene.charactersPresent || [])
          .filter(name => typeof name === 'string')
          .map(name => personnageDuCasting(name, allCharacters)?.name || name);
      const exists = safeChars.includes(charName);
      const newChars = exists 
          ? safeChars.filter(c => c !== charName)
          : [...safeChars, charName];
      onUpdateScene(scene.id, { charactersPresent: newChars });
  };

  const handleSubmit = async () => {
    if (modalMode === 'edit' && editingSceneId) {
        if (!manualForm.title.trim() || !manualForm.description.trim()) { notifier(t("Le titre et la description visuelle sont obligatoires."), 'info'); return; }
        const scene = scenes.find(({ id }) => id === editingSceneId);
        const enregistree = onUpdateScene(editingSceneId, {
            ...manualForm,
            promptImage: scene?.description === manualForm.description ? scene.promptImage : undefined,
        });
        if (enregistree) fermerScene();
        return;
    }

    if (addMethod === 'scan') {
        fermerScene();
        await onFindMoreScenes(scanCount, scanHints);
        return;
    }

    if (addMethod === 'manual') {
      if (!manualForm.title.trim() || !manualForm.description.trim()) { notifier(t("Le titre et la description visuelle sont obligatoires."), 'info'); return; }
      if (await onAddScene('manual', manualForm, insertIndex)) fermerScene();
    } else {
      if (!aiPrompt.trim()) { notifier(t("Décrivez la scène à créer."), 'info'); return; }
      setIsProcessing(true);
      const ajoutee = await onAddScene('ai', { prompt: aiPrompt }, insertIndex);
      setIsProcessing(false);
      if (ajoutee) fermerScene();
    }
  };

  return (
    <div className="decoupage-scenes w-full space-y-5 pb-16">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold text-white">{t("Découpage en scènes")} · {scenes.length}</h2>
        <button type="button" onClick={onGenerateScenes}
          disabled={Boolean(enCours || sceneEnRelecture || descriptionsIdentiques.size || !peutOuvrirStoryboard)}
          className="action-principale min-h-11 rounded-lg px-4 py-2 font-semibold disabled:opacity-50">
          {aGenerer.length || !groupes.produites.length ? t("Générer le Storyboard") : t("Voir le storyboard")}
        </button>
      </header>
      <section aria-label={t("Bilan du storyboard")} className="scene-bilan">
        {recit.trim() && <>
          {choisirGroupe('retrouves', t("Texte couvert · {0} %", bilan.couverture))}
          {groupes.manquants.length > 0 && choisirGroupe('manquants', t("Extrait à retrouver"))}
        </>}
        {choisirGroupe('citations', t("Citation visuelle renseignée"))}
        {groupes.sansCitation.length > 0 && choisirGroupe('sansCitation', t("Sans citation"))}
        {choisirGroupe('produites', t("Image produite"))}
        {groupes.sansImage.length > 0 && choisirGroupe('sansImage', t("Sans image"))}
        {groupes.plans.length > 0 && choisirGroupe('plans', t("Scènes à vérifier"))}
      </section>
      {aGenerer.some(s => s.imageUrl) && (
        <p className="text-sm text-amber-200">{t("La génération peut remplacer les planches à vérifier ou à corriger. Planches concernées · {0}", aGenerer.filter(s => s.imageUrl).length)}</p>
      )}
      {decoupageIncomplet && <p className="text-sm text-amber-200">{t("Découpage incomplet")}</p>}
      <details className="text-sm text-slate-300">
        <summary className="min-h-11 cursor-pointer py-3">{t("Qualité des images et détails du bilan")}</summary>
        <p>{t("{0} changements de lieu · {1} descriptions provisoires · {2} repérages incertains", bilan.transitions, bilan.provisoires, bilan.incertaines)}</p>
        <p className="my-2">{t("La couverture mesure la part du récit retrouvée dans les extraits, dans l’ordre du manuscrit. La citation identifie le passage choisi ou une source de la description.")}</p>
        {reglagesFormat}
        <AvertissementPlanche />
      </details>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="scene-reference" onClick={() => openAddModal()} disabled={Boolean(sceneEnRelecture)}>
          <i className="fas fa-plus" aria-hidden="true" />{t("Ajouter une scène")}
        </button>
        <button type="button" className="scene-reference" disabled={Boolean(sceneEnRelecture || !recit.trim())}
          onClick={() => openAddModal(undefined, 'scan')}>
          <i className="fas fa-search" aria-hidden="true" />{t("Rechercher dans le récit avec l’IA")}
        </button>
        <button type="button" className="scene-reference" onClick={onAutoSort} title={t("Remettre dans l'ordre du texte original")}>
          <i className="fas fa-sort-amount-down" aria-hidden="true" />{t("Réordonner")}
        </button>
      </div>

      {enCours && (
        <div
            className="flex items-center gap-3 p-4 rounded-xl bg-primary/10 border border-primary/40"
            role="status"
            aria-live="polite"
        >
            <div className="w-5 h-5 border-2 border-primary border-t-transparent rounded-full animate-spin shrink-0" aria-hidden="true"></div>
            <div>
                <p className="text-white text-sm font-bold">{t("D'autres scènes sont encore en cours d'écriture")}</p>
                <p className="text-primary text-sm font-mono mt-0.5">{enCours}</p>
                <p className="text-slate-400 text-sm mt-1">
                    {t("Vous pouvez déjà relire et corriger celles qui sont là, vos modifications sont conservées.")}
                </p>
            </div>
        </div>
      )}
      {descriptionsIdentiques.size > 0 && (
        <p role="status" className="rounded-xl border border-amber-400/40 p-4 text-sm text-amber-200">
          {t("Les scènes") + " "}{Array.from(descriptionsIdentiques).sort((a, b) => a - b).map(index => index + 1).join(', ')}
          {' '}{t("ont des descriptions identiques. Vérifiez leurs extraits et leur découpage avant de lancer le storyboard.")}
        </p>
      )}

      {/* Recherche, filtre d'état et densité. Voir components/BarreVue.tsx. */}
      <BarreVue
        recherche={vue.recherche}
        onRecherche={valeur => { vue.setSelection(undefined); vue.setRecherche(valeur); }}
        etat={vue.etat}
        onEtat={valeur => { vue.setSelection(undefined); vue.setEtat(valeur); }}
        densite={vue.densite}
        onDensite={vue.setDensite}
        comptes={comptes}
        visibles={visibles.length}
        nom={t("scène")}
        exemple={t("Rechercher une scène")}
        libelleRecherche={t("Rechercher une scène")}
        planchesPossibles={scenes.some((s) => Boolean(s.imageUrl))}
        sansEtat={comptes.faits === 0 && comptes.erreurs === 0}
      />

      <p className="text-sm text-slate-300">{t("Titre, lieu ou personnage")}</p>
      {(vue.filtre || vue.recherche || vue.etat !== 'tous') && (
        <button type="button" className="scene-reference" onClick={() => { vue.effacer(); vue.setSelection(undefined); }}>
          {t("Toutes les scènes")} · {scenes.length}
        </button>
      )}

      {vue.densite !== 'cartes' && !editionSeule ? (
        <VueCompacte
          lignes={lignes}
          densite={vue.densite}
          onOuvrir={ouvrirScene}
          vide={t("Aucune scène ne correspond à cette recherche.")}
        />
      ) : (

      <div className="space-y-4">
        {cartes.length === 0 && <p role="status">{t("Aucune scène ne correspond à cette recherche.")}</p>}
        {cartes.map((scene) => {
            const index = (numeroDe.get(scene.id) || 1) - 1;
            const safeCharsPresent = (scene.charactersPresent || []).filter(name => typeof name === 'string');
            const matchedChars = [...new Set(safeCharsPresent
                .map(name => personnageDuCasting(name, allCharacters))
                .filter(char => char !== undefined))];
            const decorLie = allEnvironments.find(env => env.id === scene.environmentId);
            const hasCustomPrompt = scene.customVisualPrompt && scene.customVisualPrompt.trim().length > 0;
            const citations = Array.isArray(scene.sourcesVisuelles)
                ? scene.sourcesVisuelles.filter(source => typeof source?.texte === 'string')
                : [];
            const textePlan = textesDeLaSceneIllustree(scene.momentIllustration && momentDansExtrait(scene.momentIllustration, scene.originalTextExcerpt)
                ? scene : { ...scene, momentIllustration: undefined });
            const isEditingChars = inlineCharEditId === scene.id;

            return (
                <div key={scene.id} id={ancre('sequence', scene.id)} tabIndex={-1} className="scene-editeur"
                  onFocusCapture={() => { if (vue.densite === 'cartes') vue.setSelection(scene.id); }}>
                    {editionSeule && (
                      <button type="button" className="scene-reference mb-3" onClick={vue.revenir}>
                        <i className="fas fa-arrow-left" aria-hidden="true" />
                        {vue.densite === 'planches' ? t("Retour aux planches") : t("Retour à la liste")}
                      </button>
                    )}
                    <div className={`
                        relative bg-surface border border-white/5 rounded-xl p-5 hover:border-white/20 transition-all duration-300
                        ${hasCustomPrompt ? 'border-amber-500/30' : ''}
                        ${scene.reperageIncertain ? 'border-l-2 border-l-amber-400/70' : ''}
                    `}>
                         {/* Le serveur savait déjà que la borne de cette scène était
                             estimée, faute d'avoir retrouvé la citation dans le récit.
                             L'information ne sortait qu'en console : elle se voit
                             maintenant là où on peut agir dessus. */}
                         {scene.reperageIncertain && (
                            <p className="mb-3 text-sm text-amber-300/90 flex items-start gap-2">
                                <i className="fas fa-scissors mt-0.5" aria-hidden="true"></i>
                                <span>
                                    {t("Vérifiez les limites de l’extrait et le moment à illustrer. Un changement d’action ou de temps peut demander une scène distincte.")}
                                </span>
                            </p>
                         )}
                        <div className="flex flex-col gap-4">
                            <div className="flex flex-wrap items-center gap-2">
                              {onVoirPlanche && (
                                <button type="button" className="scene-reference" onClick={() => {
                                  vue.setSelection(scene.id);
                                  onVoirPlanche(scene.id);
                                }}>
                                  <i className="fas fa-image" aria-hidden="true" />{t("Voir la planche")}
                                </button>
                              )}
                              <button type="button" className="scene-reference" onClick={() => openEditModal(scene)}
                                aria-label={t("Paramètres avancés de la scène {0}", scene.title)}>
                                <i className="fas fa-cog" aria-hidden="true" />{t("Paramètres avancés")}
                              </button>
                              <details className="w-full text-sm">
                                <summary className="w-fit cursor-pointer py-3 text-indigo-200">{t("Organiser la scène")}</summary>
                                <div className="flex flex-wrap items-center gap-2">
                                  <button className="scene-reference" disabled={index === 0} onClick={() => onMoveScene(scene.id, 'up')}
                                    aria-label={t("Remonter la scène {0}", scene.title)}><i className="fas fa-chevron-up" aria-hidden="true" /></button>
                                  <button className="scene-reference" disabled={index === scenes.length - 1} onClick={() => onMoveScene(scene.id, 'down')}
                                    aria-label={t("Descendre la scène {0}", scene.title)}><i className="fas fa-chevron-down" aria-hidden="true" /></button>
                                  <button className="scene-reference" onClick={() => openAddModal(index)} disabled={Boolean(sceneEnRelecture)}>
                                    {t("Insérer avant")}
                                  </button>
                                  <button className="scene-reference" onClick={() => openAddModal(index+1)} disabled={Boolean(sceneEnRelecture)}>
                                    {t("Insérer après")}
                                  </button>
                                  <button className="min-h-11 px-2 text-red-300 underline" onClick={() => onRemoveScene(scene.id)}
                                    aria-label={t("Supprimer la scène {0}", scene.title)}>{t("Supprimer")}</button>
                                </div>
                              </details>
                            </div>
                            <div className="grid items-center gap-3 border-b border-white/10 pb-3 md:grid-cols-2">
                              <label className="flex min-w-0 items-center gap-2 font-bold text-indigo-200">
                                {index + 1}.
                                <ChampDiffere
                                    className="w-full min-w-0 rounded-lg border border-white/15 bg-dark/50 p-2 text-base font-bold text-white"
                                    valeur={scene.title}
                                    onValider={(titre) => onUpdateScene(scene.id, { title: titre })}
                                    placeholder={t("Titre de la scène")}
                                    aria-label={t("Titre de la scène {0}", index + 1)}
                                />
                              </label>
                                <LieuScene scene={scene} allEnvironments={allEnvironments} numero={index + 1} onUpdateScene={onUpdateScene} />
                            </div>

                            {decorLie && (
                                <span className="text-sm text-slate-400">
                                    {decorLie.imageUrl ? t("Décor verrouillé sur son image") : t("Décor verrouillé sur sa fiche")} · {t("Vous pouvez changer de décor ou préciser les détails de cette scène sans modifier sa fiche.")}
                                </span>
                            )}

                            <div className="grid items-start gap-6 lg:grid-cols-2">
                                <ExtraitScene key={scene.originalTextExcerpt} scene={scene} numero={index + 1}
                                  onModifier={() => openEditModal(scene, true)} onUpdateScene={onUpdateScene}
                                  indisponible={Boolean(enCours || sceneEnRelecture)} />
                                {/* Left Column: Visuals & Characters */}
                                <div className="space-y-4">
                                    {/* Description Inline Edit */}
                                    <div data-repere="description-visuelle">
                                        <DescriptionScene scene={scene} numero={index + 1} onUpdateScene={onUpdateScene}
                                            indisponible={Boolean(enCours || sceneEnRelecture)} />
                                        {descriptionsIdentiques.has(index) && (
                                            <p className="mt-1 text-sm text-amber-200">{t("Description identique à celle d’une autre scène. Découpage à vérifier.")}</p>
                                        )}
                                        {onRelireDescription && scene.originalTextExcerpt?.trim() && (
                                            <button
                                                type="button"
                                                className="min-h-11 text-left text-sm font-semibold text-sky-300 enabled:hover:underline disabled:opacity-50"
                                                disabled={relectureIndisponible}
                                                onClick={() => onRelireDescription(scene.id)}
                                                title={t("Remplacer la description visuelle par une reformulation du récit")}
                                            >
                                                {sceneEnRelecture === scene.id ? t("Reformulation en cours…") : t("Reformuler depuis le récit")}
                                            </button>
                                        )}
                                        {citations.length > 0 && (
                                            <details className="rounded-lg border border-white/10 px-3 text-sm text-slate-300">
                                                <summary className="cursor-pointer py-3 font-semibold">{t("Citations du récit")}</summary>
                                                <ul className="space-y-3 pb-3">
                                                    {citations.map(({ texte, origine }, i) => (
                                                        <li key={i}>
                                                            <span className="text-slate-400">{origine === 'extrait' ? t("Extrait de la scène") : t("Autre passage du récit")}</span>
                                                            <blockquote className="mt-0.5 whitespace-pre-wrap break-words border-l border-white/20 pl-2 font-serif leading-relaxed">{texte}</blockquote>
                                                        </li>
                                                    ))}
                                                </ul>
                                            </details>
                                        )}
                                        {!planAConfirmer(scene) && (textePlan.action || textePlan.decor) && (
                                            <details className="rounded-lg border border-white/10 px-3 text-sm text-slate-300">
                                                <summary className="cursor-pointer py-3 font-semibold">{t("Texte transmis pour l’illustration")}</summary>
                                                <div className="space-y-2 pb-3 whitespace-pre-wrap break-words">
                                                    {textePlan.action && <p>{textePlan.action}</p>}
                                                    {textePlan.decor && <p>{textePlan.decor}</p>}
                                                </div>
                                            </details>
                                        )}
                                    </div>
                                    <label className="block text-sm font-bold text-slate-300">
                                        {t("Décor dans cette scène")}
                                        <ChampDiffere
                                            multiligne
                                            className="mt-1 w-full bg-dark/50 rounded-lg p-3 border border-white/15 text-base font-normal text-slate-200"
                                            valeur={scene.environmentDetail || ''}
                                            onValider={(environmentDetail) => onUpdateScene(scene.id, { environmentDetail })}
                                            aria-label={t("Décor décrit dans la scène {0}", index + 1)}
                                        />
                                    </label>
                                    
                                    {/* Characters Inline Toggle */}
                                    <div>
                                        <div className="flex justify-between items-center mb-2">
                                            <span className="text-sm font-bold text-slate-300">{t("Personnages présents")}</span>
                                            <button 
                                                onClick={() => setInlineCharEditId(isEditingChars ? null : scene.id)} 
                                                className={`text-sm min-h-11 font-bold transition px-2 py-0.5 rounded ${isEditingChars ? 'bg-primary text-white' : 'text-indigo-200 hover:bg-primary/10'}`}
                                            >
                                                {isEditingChars ? <><i className="fas fa-check mr-1" aria-hidden="true"></i>{" " + t("Terminé")}</> : <><i className="fas fa-user-plus mr-1" aria-hidden="true"></i>{" " + t("Modifier")}</>}
                                            </button>
                                        </div>
                                        
                                        {isEditingChars ? (
                                            <div className="flex flex-wrap gap-2 bg-black/40 p-3 rounded-lg border border-primary/30 animate-fade-in">
                                                 {allCharacters.map(char => {
                                                     const isPresent = matchedChars.includes(char);
                                                     return (
                                                        <button 
                                                            key={char.id}
                                                            onClick={() => toggleCharInScene(scene, char.name)} aria-pressed={isPresent}
                                                            className={`px-3 py-1.5 text-sm min-h-11 rounded-full border transition-all flex items-center gap-2 ${isPresent ? 'bg-primary border-primary text-white shadow-lg shadow-primary/20' : 'bg-transparent border-slate-700 text-slate-400 hover:border-slate-500 hover:text-slate-300'}`}
                                                        >
                                                            <div className={`w-2 h-2 rounded-full ${isPresent ? 'bg-white' : 'bg-slate-600'}`}></div>
                                                            {char.name}
                                                        </button>
                                                     )
                                                 })}
                                            </div>
                                        ) : (
                                            <ReferencesScene scene={scene} scenes={scenes}
                                              personnages={allCharacters} decors={allEnvironments} onOuvrir={ouvrirScene} />
                                        )}
                                        {matchedChars.filter(char => char.imageUrl).length > 1 && (
                                            <details className="mt-2 text-sm">
                                                <summary className="min-h-8 cursor-pointer">{t("Références visuelles prioritaires")}</summary>
                                                <p className="mb-1 text-slate-400">{t("Les références sélectionnées sont placées en premier.")}</p>
                                                {matchedChars.filter(char => char.imageUrl).map(char => {
                                                    const priorites = (scene.referencesPrioritaires ?? []).filter(id => matchedChars.some(c => c.id === id));
                                                    const selectionne = priorites.includes(char.id);
                                                    return <label key={char.id} className="flex min-h-8 items-center gap-2">
                                                        <input type="checkbox" checked={selectionne} disabled={!selectionne && priorites.length >= 3}
                                                            onChange={() => onUpdateScene(scene.id, {
                                                                referencesPrioritaires: selectionne ? priorites.filter(id => id !== char.id) : [...priorites, char.id],
                                                            })} />
                                                        {char.name}
                                                    </label>;
                                                })}
                                            </details>
                                        )}
                                    </div>
                                </div>

                            </div>
                        </div>
                    </div>
                </div>
            )
        })}
      </div>
      )}

       {/* Modal - Aligned to Top */}
       {showModal && (
        <dialog ref={dialogueScene} aria-labelledby={titreDialogueScene} onClose={() => setShowModal(false)}
          className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-y-auto bg-transparent p-4 pt-12 text-slate-100 backdrop:bg-black/80 backdrop:backdrop-blur-sm open:flex open:items-start open:justify-center sm:pt-24">
          <div className="bg-surface border border-white/10 rounded-2xl w-full max-w-2xl shadow-2xl flex flex-col mb-20 animate-fade-in">
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-white/10 bg-surface p-3">
              <h3 id={titreDialogueScene} className="text-white font-bold text-sm uppercase">
                  {modalMode === 'edit' ? t("Modifier la Scène") : (insertIndex !== undefined ? t("Insérer une Scène") : t("Ajouter une Scène"))}
              </h3>
              <button onClick={fermerScene} className="w-11 h-11 flex items-center justify-center rounded-lg hover:bg-white/10 transition" aria-label={t("Fermer")}>
                <i className="fas fa-times text-slate-400 hover:text-white" aria-hidden="true"></i>
              </button>
            </div>

            {/* Les trois modes d'ajout. Cette rangée manquait sur cet écran :
                le mode Scanner était codé mais restait inatteignable. */}
            {modalMode === 'add' && (
                <div className="grid grid-cols-3 border-b border-white/5 p-1 bg-black/20" role="tablist">
                    {(['ai', 'scan', 'manual'] as const).map((m) => (
                        <button
                            key={m}
                            role="tab"
                            aria-selected={addMethod === m}
                            className={`py-2.5 min-h-[44px] text-sm font-bold rounded-lg transition-all ${addMethod === m ? 'bg-primary-hover text-white shadow-lg' : 'text-slate-300 hover:text-white hover:bg-white/5'}`}
                            onClick={() => setAddMethod(m)}
                        >
                            {m === 'ai' ? t("IA rapide") : m === 'scan' ? t("Scanner") : t("Manuel")}
                        </button>
                    ))}
                </div>
            )}

            <div className="p-3 sm:p-6">
                {modalMode === 'add' && addMethod === 'ai' ? (
                     <div>
                         <label htmlFor="prompt-scene" className="text-sm font-bold text-slate-300 mb-2 block">{t("Décrivez la scène")}</label>
                         <textarea
                            id="prompt-scene"
                            className="w-full bg-dark border border-white/10 rounded-xl p-4 text-white h-40 focus:border-primary focus:outline-none resize-none"
                            placeholder={t("Ex : le héros découvre la lettre cachée sous le plancher, à la lueur d'une bougie...")}
                            value={aiPrompt}
                            onChange={e => setAiPrompt(e.target.value)}
                         ></textarea>
                         <p className="text-sm text-slate-400 mt-2">{t("L'IA invente cette scène à partir de votre description, sans chercher dans le texte.")}</p>
                     </div>
                ) : modalMode === 'add' && addMethod === 'scan' ? (
                    <div className="space-y-6">
                        <div className="bg-primary/10 p-4 rounded-xl border border-primary/20 flex gap-4">
                             <div className="text-2xl text-primary" aria-hidden="true"><i className="fas fa-search" aria-hidden="true"></i></div>
                             <div>
                                <h4 className="font-bold text-white text-sm">{t("Chercher dans le récit")}</h4>
                                <p className="text-sm text-slate-300 mt-1">{t("L’IA relit votre manuscrit et propose des scènes absentes du découpage.")}</p>
                             </div>
                        </div>
                        <div className="grid sm:grid-cols-2 gap-4">
                            <div>
                                <label htmlFor="scan-nb-scenes" className="text-sm font-bold text-slate-400 uppercase mb-2 block">{t("Combien de scènes")}</label>
                                <input
                                    id="scan-nb-scenes"
                                    type="number"
                                    min={1}
                                    max={30}
                                    value={scanCount}
                                    onChange={(e) => setScanCount(Math.min(30, Math.max(1, parseInt(e.target.value) || 1)))}
                                    className="w-full bg-dark border border-white/10 rounded-lg p-3 min-h-[44px] text-white focus:border-primary focus:outline-none"
                                />
                            </div>
                            <div>
                                <label htmlFor="scan-indices" className="text-sm font-bold text-slate-400 uppercase mb-2 block">{t("Indices (facultatif)")}</label>
                                <input
                                    id="scan-indices"
                                    type="text"
                                    className="w-full bg-dark border border-white/10 rounded-lg p-3 min-h-[44px] text-white focus:border-primary focus:outline-none"
                                    placeholder={t("Ex : la scène du naufrage...")}
                                    value={scanHints}
                                    onChange={(e) => setScanHints(e.target.value)}
                                />
                            </div>
                        </div>
                    </div>
                ) : (
                    <div className="space-y-4">
                        <div className="grid sm:grid-cols-2 gap-4">
                            <div>
                                <label htmlFor="titre-scene" className="text-sm font-bold text-slate-300 mb-1 block">{t("Titre")}</label>
                                <input id="titre-scene" className="w-full bg-dark border border-white/10 rounded-lg p-3 text-white focus:border-primary focus:outline-none" placeholder={t("Titre de la scène")} value={manualForm.title} onChange={e => setManualForm({...manualForm, title: e.target.value})} />
                            </div>
                            <div>
                                <label htmlFor="lieu-scene" className="text-sm font-bold text-slate-300 mb-1 block">{t("Lieu / Décor")}</label>
                                <div className="flex gap-2">
                                     <select 
                                        className="bg-dark border border-white/10 rounded-lg p-3 text-white text-sm w-full"
                                        id="lieu-scene" value={manualForm.environmentId || ''}
                                        onChange={e => {
                                            const decor = allEnvironments.find(env => env.id === e.target.value);
                                            setManualForm({ ...manualForm, environmentId: decor?.id, location: decor?.name || "" });
                                        }}
                                     >
                                        <option value="">{t("Lieu libre")}</option>
                                        {allEnvironments.map(env => (
                                            <option key={env.id} value={env.id}>{env.name}</option>
                                        ))}
                                     </select>
                                     <button 
                                        onClick={openEnvModal} 
                                        className="bg-surface-highlight border border-white/10 rounded-lg w-12 flex items-center justify-center hover:bg-white/10 text-white transition"
                                        title={manualForm.environmentId ? t("Modifier ce décor") : t("Créer un nouveau décor")}
                                     >
                                         <i className="fas fa-pen text-sm" aria-hidden="true"></i>
                                     </button>
                                </div>
                                {!manualForm.environmentId && (
                                     <input className="w-full bg-dark border border-white/10 rounded-lg p-3 text-white focus:border-primary focus:outline-none mt-2" placeholder={t("Nom du lieu manuel")} value={manualForm.location} onChange={e => setManualForm({...manualForm, location: e.target.value})} />
                                )}
                            </div>
                        </div>
                        
                        <div>
                            <label className="text-sm font-bold text-slate-400 uppercase mb-1 block">{t("Personnages présents")}</label>
                            <div className="flex gap-2 flex-wrap pb-2 bg-dark/30 p-2 rounded-lg border border-white/5">
                            {allCharacters.map(char => (
                                <button 
                                    key={char.id} 
                                    onClick={() => toggleCharInManual(char.name)} aria-pressed={manualForm.charactersPresent.includes(char.name)}
                                    className={`px-3 py-1.5 text-sm min-h-11 rounded-full border transition-all ${manualForm.charactersPresent.includes(char.name) ? 'bg-primary text-white border-primary' : 'border-slate-700 text-slate-400 hover:border-slate-500 hover:text-white'}`}
                                >
                                    {char.name}
                                </button>
                            ))}
                            </div>
                        </div>

                        <div>
                            <label htmlFor="description-scene" className="text-sm font-bold text-slate-300 mb-1 block">{t("Description Visuelle")}</label>
                            <textarea className="w-full bg-dark border border-white/10 rounded-lg p-3 text-white h-24 focus:border-primary focus:outline-none text-sm" id="description-scene" placeholder={t("Action...")} value={manualForm.description} onChange={e => setManualForm({...manualForm, description: e.target.value})} />
                        </div>

                        <label className="block text-sm font-bold text-slate-400 uppercase">
                            {t("Décor dans cette scène")}
                            <textarea className="mt-1 w-full bg-dark border border-white/10 rounded-lg p-3 text-white h-20 text-sm font-normal normal-case" value={manualForm.environmentDetail} onChange={e => setManualForm({ ...manualForm, environmentDetail: e.target.value })} />
                        </label>

                        <label className="block text-sm">
                            <strong>{t("Extrait du récit")}</strong>
                            {modalMode === 'edit' && <span className="mt-1 block text-amber-200">
                              {t("Cette correction modifie seulement l’extrait de la scène. Le manuscrit importé est conservé. Vérifiez ensuite la description et la planche.")}
                            </span>}
                            <textarea ref={champExtrait} readOnly={modalMode === 'edit' && !modifierExtrait}
                              className="mt-2 h-40 w-full rounded-lg border border-white/20 bg-dark p-3 font-serif text-base text-slate-100 read-only:text-slate-400"
                              placeholder={t("Passage du livre...")} value={manualForm.originalTextExcerpt}
                              onChange={e => setManualForm({...manualForm, originalTextExcerpt: e.target.value})} />
                        </label>
                        {modalMode === 'edit' && !modifierExtrait &&
                          <button type="button" className="scene-reference" onClick={() => setModifierExtrait(true)}>
                            {t("Modifier l’extrait de cette scène")}
                          </button>}
                    </div>
                )}
            </div>

            <div className="sticky bottom-0 flex flex-wrap justify-end gap-2 border-t border-white/10 bg-surface p-3">
                <button onClick={fermerScene} className="min-h-11 px-3 py-2 text-slate-300 hover:text-white text-sm font-medium transition">{t("Annuler")}</button>
                <button onClick={handleSubmit} disabled={isProcessing} className="min-h-11 px-3 py-2 bg-primary-hover text-white text-sm font-bold rounded-lg shadow-lg">
                    {isProcessing ? <i className="fas fa-circle-notch fa-spin" aria-hidden="true"></i> : t("Confirmer")}
                </button>
            </div>
          </div>
        </dialog>
      )}

      {/* Environment Quick Edit Modal */}
      {showEnvModal && (
          <dialog ref={dialogueDecor} aria-labelledby={titreDialogueDecor} onClose={() => setShowEnvModal(false)}
            className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-auto bg-transparent p-0 text-slate-100 backdrop:bg-black/90">
              <div className="bg-surface border border-white/10 rounded-xl w-full max-w-lg p-6 animate-fade-in shadow-2xl">
                  <h4 id={titreDialogueDecor} className="text-white font-bold mb-4">{envForm.id ? t("Modifier le Décor") : t("Nouveau Décor")}</h4>
                  <div className="space-y-4">
                       <input className="w-full bg-dark border border-white/10 rounded p-3 text-white" aria-label={t("Nom")} placeholder={t("Nom du lieu (ex: Le Salon)")} value={envForm.name} onChange={e => setEnvForm({...envForm, name: e.target.value})} />
                       <div className="grid sm:grid-cols-2 gap-4">
                           <select aria-label={t("Type")} className="bg-dark border border-white/10 rounded p-3 text-white" value={envForm.type} onChange={e => setEnvForm({...envForm, type: e.target.value})}>
                               <option value="indoor">{t("Intérieur")}</option>
                               <option value="outdoor">{t("Extérieur")}</option>
                               <option value="space">{t("Espace / SF")}</option>
                               <option value="abstract">{t("Abstrait")}</option>
                           </select>
                           <input className="w-full bg-dark border border-white/10 rounded p-3 text-white" aria-label={t("Ambiance")} placeholder={t("Ambiance")} value={envForm.mood} onChange={e => setEnvForm({...envForm, mood: e.target.value})} />
                       </div>
                       <textarea className="w-full bg-dark border border-white/10 rounded p-3 text-white h-32" aria-label={t("Description Visuelle")} placeholder={t("Description visuelle...")} value={envForm.description} onChange={e => setEnvForm({...envForm, description: e.target.value})} />
                  </div>
                  <div className="flex justify-end gap-3 mt-6">
                       <button onClick={fermerDecor} className="text-slate-400">{t("Annuler")}</button>
                       <button onClick={handleEnvSubmit} className="bg-green-600 text-white px-4 py-2 rounded">{t("Enregistrer")}</button>
                  </div>
              </div>
          </dialog>
      )}
    </div>
  );
};

export default SceneReview;
