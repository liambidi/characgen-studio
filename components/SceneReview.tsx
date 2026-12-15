import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Scene, Character, Environment } from '../types';
import { notifier } from '../services/notifications';
// La même règle de rapprochement des noms que le serveur, prise à sa source.
// Le fichier partagé ne fait aucun import et n'a aucun effet de bord.
import { indicesDescriptionsIdentiques, personnageDuCasting, textesDeLaSceneIllustree } from '../netlify/shared/analyse';
import AvertissementPlanche from './AvertissementPlanche';
import BarreVue, { useCollectionFiltree, useReglagesVue } from './BarreVue';
import VueCompacte, { focaliserFiche, type LigneCompacte } from './VueCompacte';
import { ancre } from '../services/vue';
import { t } from '../services/langue';
import { calculerBilanScript } from '../services/bilanScript';
import { illustrationAAchever, momentDansExtrait, planAConfirmer } from '../services/validationIllustration';

const BilanScript = ({ recit, scenes }: { recit: string; scenes: Scene[] }) => {
  const bilan = useMemo(() => calculerBilanScript(recit, scenes), [recit, scenes]);
  if (!recit.trim() || !scenes.length) return null;
  return (
    <dl className="relative mt-5 grid gap-2 border-t border-white/10 pt-4 text-sm sm:grid-cols-2" aria-label={t("Bilan du storyboard")}>
      <div>
        <dt>{t("Texte couvert par les extraits retrouvés dans l’ordre")}</dt>
        <dd className="font-semibold">{t("{0} % · {1}/{2} scènes", bilan.couverture, bilan.extraitsRetrouves, scenes.length)}</dd>
      </div>
      <div>
        <dt>{t("Scènes à vérifier")}</dt>
        <dd>{t("{0} provisoires · {1} repérages incertains · {2} sans source visuelle", bilan.provisoires, bilan.incertaines, bilan.sansSource)}</dd>
      </div>
      <div>
        <dt>{t("Changements de lieu repérés entre les scènes")}</dt>
        <dd>{bilan.transitions}</dd>
      </div>
    </dl>
  );
};

interface SceneReviewProps {
  recit: string;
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

/**
 * Champ de saisie qui ne remonte sa valeur qu'en sortant.
 *
 * POURQUOI CE COMPOSANT EXISTE
 *
 * Les champs du séquencier écrivaient directement dans l'état du projet, à
 * chaque caractère tapé. Or cet état porte aussi les images encodées : sur un
 * projet de vingt scènes illustrées, taper une phrase dans le texte original
 * relançait le rendu complet de l'application vingt fois par seconde, et
 * remettait à zéro le minuteur de sauvegarde à chaque frappe.
 *
 * La frappe reste maintenant locale au champ. La valeur ne remonte qu'à la
 * sortie du champ, ou à la touche Entrée pour une ligne simple.
 */
const ChampDiffere: React.FC<{
  valeur: string;
  onValider: (valeur: string) => void | boolean;
  obligatoire?: boolean;
  multiligne?: boolean;
  className?: string;
  placeholder?: string;
  'aria-label'?: string;
}> = ({ valeur, onValider, obligatoire, multiligne, ...reste }) => {
  const [brouillon, setBrouillon] = useState(valeur);

  // La valeur peut changer sans passer par ce champ : réordonnancement des
  // scènes, import d'un projet, recherche de scènes manquantes.
  useEffect(() => setBrouillon(valeur), [valeur]);

  const valider = () => {
    if (brouillon === valeur) return;
    if (obligatoire && !brouillon.trim()) {
      setBrouillon(valeur);
      notifier(t("La description visuelle est obligatoire."), 'info');
      return;
    }
    if (onValider(brouillon) === false) setBrouillon(valeur);
  };

  if (multiligne) {
    return (
      <textarea
        {...reste}
        required={obligatoire}
        value={brouillon}
        onChange={(e) => setBrouillon(e.target.value)}
        onBlur={valider}
      />
    );
  }

  return (
    <input
      {...reste}
      value={brouillon}
      onChange={(e) => setBrouillon(e.target.value)}
      onBlur={valider}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
    />
  );
};

const SceneReview: React.FC<SceneReviewProps> = ({
  recit,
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
  const titreDialogueScene = useId();
  const titreDialogueDecor = useId();
  useLayoutEffect(() => {
    if (showModal && dialogueScene.current && !dialogueScene.current.open) dialogueScene.current.showModal();
  }, [showModal]);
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

  /*
   * Le séquencier peut facilement dépasser cent scènes. Les cartes restent
   * l'espace de correction, mais la liste et le mur permettent d'abord de
   * repérer une scène, puis de revenir exactement sur sa fiche.
   */
  const vue = useReglagesVue('sequencier');
  const numeroDe = new Map(scenes.map((scene, index) => [scene.id, index + 1]));
  const descriptionsIdentiques = indicesDescriptionsIdentiques(scenes);
  const plansEnAttente = scenes.filter(scene => illustrationAAchever(scene) && planAConfirmer(scene)).length;
  const peutOuvrirStoryboard = scenes.some(scene => scene.imageUrl || !planAConfirmer(scene));
  const { visibles, comptes } = useCollectionFiltree(
    scenes,
    vue.recherche,
    vue.etat,
    (scene) => [scene.title, scene.location, scene.description, ...(scene.charactersPresent || [])],
  );

  const lignes: LigneCompacte[] = visibles.map((scene) => {
    const personnages = (scene.charactersPresent || []).filter(Boolean);
    return {
      id: scene.id,
      rang: numeroDe.get(scene.id),
      nom: scene.title,
      sousTitre: scene.location,
      vignette: scene.imageUrl,
      statut: scene.status,
      detail: scene.status === 'error'
        ? scene.errorMessage
        : personnages.length > 0 ? `Avec ${personnages.join(', ')}` : undefined,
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
    vue.setDensite('cartes');
    focaliserFiche('sequence', id);
  };

  const openAddModal = (index?: number) => {
      setModalMode('add');
      setAddMethod('ai');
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

  const openEditModal = (scene: Scene) => {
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
    <div className="w-full space-y-8 animate-fade-in pb-32">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center border-b border-white/5 pb-6 gap-4">
        <div>
            <h2 className="text-xl font-bold text-white flex items-center gap-2">
                <i className="fas fa-list-ol text-primary" aria-hidden="true"></i>{" " + t("Séquencier Complet")}
            </h2>
            <p className="text-xs text-slate-400 font-mono mt-1">
                {scenes.length} {t('séquence')}{scenes.length !== 1 ? 's' : ''}
                {!decoupageIncomplet && t(' (Couverture intégrale)')}
            </p>
        </div>
        <div className="flex gap-2">
            {/* Auto Sort removed or kept based on user request - kept placeholder for now */}
            <button 
                onClick={onAutoSort}
                className="px-4 py-2 bg-surface border border-slate-700 hover:border-primary hover:text-primary text-slate-300 text-xs font-bold uppercase rounded-lg transition flex items-center gap-2"
                title={t("Remettre dans l'ordre du texte original")}
            >
                <i className="fas fa-sort-amount-down" aria-hidden="true"></i>{" " + t("Réordonner")}
            </button>
            <button 
                onClick={() => openAddModal()}
                disabled={Boolean(sceneEnRelecture)}
                className="px-4 py-2 border border-white/10 hover:border-white hover:bg-white/5 text-white text-xs font-bold uppercase rounded-lg transition flex items-center gap-2"
            >
                <i className="fas fa-plus" aria-hidden="true"></i>{" " + t("Ajouter / Scanner")}
            </button>
        </div>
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
                <p className="text-primary text-xs font-mono mt-0.5">{enCours}</p>
                <p className="text-slate-400 text-xs mt-1">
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
        onRecherche={vue.setRecherche}
        etat={vue.etat}
        onEtat={vue.setEtat}
        densite={vue.densite}
        onDensite={vue.setDensite}
        comptes={comptes}
        visibles={visibles.length}
        nom={t("scène")}
        exemple={t("Chercher un titre, un lieu, un personnage")}
        planchesPossibles={scenes.some((s) => Boolean(s.imageUrl))}
        sansEtat={comptes.faits === 0 && comptes.erreurs === 0}
      />

      {vue.densite !== 'cartes' ? (
        <VueCompacte
          lignes={lignes}
          densite={vue.densite}
          onOuvrir={ouvrirScene}
          vide={t("Aucune scène ne correspond à cette recherche.")}
        />
      ) : (

      <div className="space-y-4">
        {visibles.map((scene) => {
            const index = (numeroDe.get(scene.id) || 1) - 1;
            const safeCharsPresent = (scene.charactersPresent || []).filter(name => typeof name === 'string');
            const matchedChars = [...new Set(safeCharsPresent
                .map(name => personnageDuCasting(name, allCharacters))
                .filter(char => char !== undefined))];
            const decorLie = allEnvironments.find(env => env.id === scene.environmentId);
            const hasCustomPrompt = scene.customVisualPrompt && scene.customVisualPrompt.trim().length > 0;
            const wordCount = scene.originalTextExcerpt ? scene.originalTextExcerpt.trim().split(/\s+/).length : 0;
            const citations = Array.isArray(scene.sourcesVisuelles)
                ? scene.sourcesVisuelles.filter(source => typeof source?.texte === 'string')
                : [];
            const textePlan = textesDeLaSceneIllustree(scene.momentIllustration && momentDansExtrait(scene.momentIllustration, scene.originalTextExcerpt)
                ? scene : { ...scene, momentIllustration: undefined });
            const isEditingChars = inlineCharEditId === scene.id;

            return (
                <div key={scene.id} id={ancre('sequence', scene.id)} className="relative group/item">
                    {/* Insert Button (Hover) */}
                    <div className="h-6 -my-3 flex items-center justify-center opacity-0 group-hover/item:opacity-100 transition-opacity z-10 relative">
                        <button 
                            onClick={() => openAddModal(index)}
                            disabled={Boolean(sceneEnRelecture)}
                            className="w-6 h-6 rounded-full bg-primary text-white flex items-center justify-center shadow-lg hover:scale-110 transition transform"
                            title={t("Insérer une scène ici")}
                        >
                            <i className="fas fa-plus text-[10px]" aria-hidden="true"></i>
                        </button>
                        <div className="absolute left-0 right-0 h-[1px] bg-primary/30 -z-10"></div>
                    </div>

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
                            <p className="ml-6 mb-3 text-[11px] text-amber-300/90 flex items-start gap-2">
                                <i className="fas fa-scissors mt-0.5" aria-hidden="true"></i>
                                <span>
                                    {t("Vérifiez les limites de l’extrait et le moment à illustrer. Un changement d’action ou de temps peut demander une scène distincte.")}
                                </span>
                            </p>
                         )}
                         {/* Controls Sidebar */}
                         <div className="absolute left-0 top-0 bottom-0 w-8 flex flex-col items-center justify-center gap-1 border-r border-white/5 bg-black/20 rounded-l-xl">
                            <button
                                onClick={() => onMoveScene(scene.id, 'up')}
                                disabled={index === 0}
                                aria-label={t("Remonter la scène {0}", scene.title)}
                                className="w-full h-8 flex items-center justify-center text-slate-400 hover:text-white disabled:opacity-20 transition"
                            >
                                <i className="fas fa-chevron-up text-xs" aria-hidden="true"></i>
                            </button>
                            <span className="text-[10px] font-mono text-slate-400 font-bold">{index + 1}</span>
                            <button
                                onClick={() => onMoveScene(scene.id, 'down')}
                                disabled={index === scenes.length - 1}
                                aria-label={t("Descendre la scène {0}", scene.title)}
                                className="w-full h-8 flex items-center justify-center text-slate-400 hover:text-white disabled:opacity-20 transition"
                            >
                                <i className="fas fa-chevron-down text-xs" aria-hidden="true"></i>
                            </button>
                         </div>

                        {/* Boutons nommés pour un lecteur d'écran, et visibles sans survol
                            sur écran tactile, où le survol n'existe pas. */}
                        <div className="absolute top-4 right-4 flex gap-3 opacity-0 max-sm:opacity-100 group-hover/item:opacity-100 group-focus-within/item:opacity-100 transition-opacity z-20">
                            <button
                                onClick={() => openEditModal(scene)}
                                aria-label={t("Paramètres avancés de la scène {0}", scene.title)}
                                title={t("Paramètres avancés")}
                                className="w-8 h-8 rounded bg-black/50 text-slate-400 hover:text-white flex items-center justify-center hover:bg-black transition"
                            ><i className="fas fa-cog text-xs" aria-hidden="true"></i></button>
                            <button
                                onClick={() => onRemoveScene(scene.id)}
                                aria-label={t("Supprimer la scène {0}", scene.title)}
                                className="w-8 h-8 rounded bg-black/50 text-slate-400 hover:text-red-400 flex items-center justify-center hover:bg-black transition"
                            ><i className="fas fa-trash text-xs" aria-hidden="true"></i></button>
                        </div>

                        <div className="ml-8 flex flex-col gap-4">
                            {/* Header Inline Edit */}
                            <div className="flex flex-col sm:flex-row sm:items-center gap-3 border-b border-white/5 pb-3">
                                <ChampDiffere
                                    className="flex-1 bg-transparent border-none text-base font-bold text-white focus:ring-0 placeholder-slate-600 p-0"
                                    valeur={scene.title}
                                    onValider={(titre) => onUpdateScene(scene.id, { title: titre })}
                                    placeholder={t("Titre de la scène")}
                                    aria-label={t("Titre de la scène {0}", index + 1)}
                                />
                                <div className="relative group/env shrink-0 min-w-[200px]">
                                    <select
                                        className="w-full appearance-none bg-dark/50 border border-white/10 text-[10px] text-green-400 uppercase tracking-wider font-mono rounded-lg px-3 py-1.5 pr-8 cursor-pointer hover:border-green-500/50 focus:border-green-500 focus:outline-none"
                                        value={scene.environmentId || ''}
                                        aria-label={t("Lieu de la scène {0}", index + 1)}
                                        onChange={(e) => {
                                            const decor = allEnvironments.find(env => env.id === e.target.value);
                                            onUpdateScene(scene.id, { environmentId: decor?.id, location: decor?.name || "" });
                                        }}
                                    >
                                        <option value="">{t("Lieu libre")}{!scene.environmentId && scene.location ? ` · ${scene.location}` : ""}</option>
                                        {scene.environmentId && !decorLie && <option value={scene.environmentId}>{t("Décor introuvable")}</option>}
                                        {allEnvironments.map(env => (
                                            <option key={env.id} value={env.id}>{env.name}</option>
                                        ))}
                                    </select>
                                    <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
                                        <i className={`fas ${decorLie ? 'fa-lock' : 'fa-map-marker-alt'} text-[10px] text-green-500`} aria-hidden="true"></i>
                                    </div>
                                </div>
                            </div>

                            {decorLie && (
                                <span className="text-[11px] text-slate-400">
                                    {decorLie.imageUrl ? t("Décor verrouillé sur son image") : t("Décor verrouillé sur sa fiche")}
                                </span>
                            )}

                            <div className="grid lg:grid-cols-2 gap-6">
                                {/* Left Column: Visuals & Characters */}
                                <div className="space-y-4">
                                    {/* Description Inline Edit */}
                                    <div>
                                        <span className="text-[10px] font-bold text-slate-400 uppercase mb-1 block flex justify-between">
                                            {t("Description visuelle de la scène")}
                                            <span className="text-[9px] opacity-50"><i className="fas fa-pen mr-1" aria-hidden="true"></i>{" " + t("Editable")}</span>
                                        </span>
                                        <ChampDiffere
                                            multiligne
                                            obligatoire
                                            className="w-full bg-dark/50 rounded-lg p-3 border border-white/5 text-xs text-slate-300 leading-relaxed focus:border-primary focus:outline-none resize-none min-h-[100px] transition-colors hover:bg-dark/70"
                                            valeur={scene.description}
                                            onValider={(description) => onUpdateScene(scene.id, { description, promptImage: undefined })}
                                            placeholder={t("Décrivez l'action et le visuel...")}
                                            aria-label={t("Description visuelle de la scène {0}", index + 1)}
                                        />
                                        {scene.descriptionProvisoire && (
                                            <div className="mt-1 text-xs text-amber-200">
                                                <p>{t("Description provisoire à relire avant l’illustration.")}</p>
                                                <button type="button" className="min-h-11 underline disabled:opacity-50"
                                                    disabled={Boolean(enCours || sceneEnRelecture || !scene.description?.trim())}
                                                    onClick={() => onUpdateScene(scene.id, { descriptionProvisoire: false })}>
                                                    {t("Confirmer cette description")}
                                                </button>
                                            </div>
                                        )}
                                        {descriptionsIdentiques.has(index) && (
                                            <p className="mt-1 text-xs text-amber-200">{t("Description identique à celle d’une autre scène. Découpage à vérifier.")}</p>
                                        )}
                                        {onRelireDescription && scene.originalTextExcerpt?.trim() && (
                                            <button
                                                type="button"
                                                className="min-h-11 text-left text-xs font-semibold text-sky-300 enabled:hover:underline disabled:opacity-50"
                                                disabled={relectureIndisponible}
                                                onClick={() => onRelireDescription(scene.id)}
                                                title={t("Remplacer la description visuelle par une reformulation du récit")}
                                            >
                                                {sceneEnRelecture === scene.id ? t("Reformulation en cours…") : t("Reformuler depuis le récit")}
                                            </button>
                                        )}
                                        {citations.length > 0 && (
                                            <details className="rounded-lg border border-white/10 px-3 text-xs text-slate-300">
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
                                            <details className="rounded-lg border border-white/10 px-3 text-xs text-slate-300">
                                                <summary className="cursor-pointer py-3 font-semibold">{t("Texte transmis pour l’illustration")}</summary>
                                                <div className="space-y-2 pb-3 whitespace-pre-wrap break-words">
                                                    {textePlan.action && <p>{textePlan.action}</p>}
                                                    {textePlan.decor && <p>{textePlan.decor}</p>}
                                                </div>
                                            </details>
                                        )}
                                    </div>
                                    {scene.environmentDetail && (
                                        <ChampDiffere
                                            multiligne
                                            className="w-full bg-dark/50 rounded-lg p-3 border border-white/5 text-xs text-slate-300"
                                            valeur={scene.environmentDetail}
                                            onValider={(environmentDetail) => onUpdateScene(scene.id, { environmentDetail })}
                                            aria-label={t("Décor décrit dans la scène {0}", index + 1)}
                                        />
                                    )}
                                    
                                    {/* Characters Inline Toggle */}
                                    <div>
                                        <div className="flex justify-between items-center mb-2">
                                            <span className="text-[10px] font-bold text-slate-400 uppercase">{t("Casting Présent")}</span>
                                            <button 
                                                onClick={() => setInlineCharEditId(isEditingChars ? null : scene.id)} 
                                                className={`text-[9px] font-bold uppercase transition px-2 py-0.5 rounded ${isEditingChars ? 'bg-primary text-white' : 'text-primary hover:bg-primary/10'}`}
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
                                                            onClick={() => toggleCharInScene(scene, char.name)}
                                                            className={`px-3 py-1.5 text-[10px] rounded-full border transition-all flex items-center gap-2 ${isPresent ? 'bg-primary border-primary text-white shadow-lg shadow-primary/20' : 'bg-transparent border-slate-700 text-slate-400 hover:border-slate-500 hover:text-slate-300'}`}
                                                        >
                                                            <div className={`w-2 h-2 rounded-full ${isPresent ? 'bg-white' : 'bg-slate-600'}`}></div>
                                                            {char.name}
                                                        </button>
                                                     )
                                                 })}
                                            </div>
                                        ) : (
                                            <div className="flex flex-wrap gap-2">
                                                {matchedChars.length > 0 ? matchedChars.map(char => (
                                                    <span key={char.id} className="px-2 py-1 bg-black/30 border border-white/10 text-[10px] text-slate-300 rounded flex items-center gap-1">
                                                        <div className="w-2 h-2 rounded-full bg-primary/50"></div>
                                                        {char.name}
                                                    </span>
                                                )) : <span className="text-[10px] text-slate-400 italic px-2 py-1">{t("Aucun personnage identifié")}</span>}
                                            </div>
                                        )}
                                        {matchedChars.filter(char => char.imageUrl).length > 1 && (
                                            <details className="mt-2 text-xs">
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

                                {/* Right Column: Original Text (Editable) */}
                                <div className="h-full flex flex-col">
                                     <div className="flex justify-between items-center mb-1">
                                         <span className="text-[10px] font-bold text-emerald-500 uppercase flex items-center gap-2">
                                            <i className="fas fa-book-open" aria-hidden="true"></i>{" " + t("Texte Original (Integral)")}
                                         </span>
                                         <span className="text-[9px] text-slate-400 uppercase">
                                             {wordCount}{" " + t("mots")}
                                         </span>
                                     </div>
                                     <ChampDiffere
                                        multiligne
                                        className="w-full flex-1 min-h-[160px] bg-[#fffbf0]/5 hover:bg-[#fffbf0]/10 focus:bg-[#fffbf0]/10 border border-emerald-500/30 rounded-lg p-4 text-sm font-serif text-slate-300 focus:outline-none focus:border-emerald-500/50 transition-colors resize-none leading-relaxed"
                                        valeur={scene.originalTextExcerpt}
                                        onValider={(texte) => onUpdateScene(scene.id, { originalTextExcerpt: texte })}
                                        placeholder={t("Le texte complet doit apparaître ici...")}
                                        aria-label={t("Texte original de la scène {0}", index + 1)}
                                     />
                                     {scene.extraitEnAttente && (
                                         <p className="mt-2 text-xs text-amber-200">
                                             {t("Extrait à récupérer. Recopiez le passage du manuscrit avant de générer la planche.")}
                                         </p>
                                     )}
                                     {scene.originalTextExcerpt?.trim() && (
                                         <div className="mt-3 text-xs">
                                             <p className="mb-1 text-slate-300">{t("Moment à illustrer · citation de l’extrait")}</p>
                                             <ChampDiffere
                                                 multiligne
                                                 valeur={scene.momentIllustration ?? ''}
                                                 className="w-full min-h-11 rounded border border-white/10 bg-dark/50 px-3 py-2 text-slate-100"
                                                 aria-label={t("Moment à illustrer de la scène {0}", index + 1)}
                                                 onValider={(texte) => {
                                                     const moment = texte.trim();
                                                     if (moment && !momentDansExtrait(moment, scene.originalTextExcerpt)) {
                                                         notifier(t("Reprenez les mots exacts de l’extrait pour indiquer le moment à illustrer."), 'info');
                                                         return false;
                                                     }
                                                     return onUpdateScene(scene.id, { momentIllustration: moment || undefined });
                                                 }}
                                             />
                                             {scene.reperageIncertain && (
                                                 <button type="button" className="min-h-11 text-amber-200 underline disabled:opacity-50"
                                                     disabled={Boolean(enCours || sceneEnRelecture)}
                                                     onClick={() => onUpdateScene(scene.id, { reperageIncertain: false })}>
                                                     {t("Confirmer cet extrait")}
                                                 </button>
                                             )}
                                         </div>
                                     )}
                                </div>
                            </div>
                        </div>
                    </div>
                    
                    {/* Insert Button (Bottom of last item) */}
                    {index === scenes.length - 1 && (
                         <div className="h-6 mt-2 flex items-center justify-center opacity-0 group-hover/item:opacity-100 transition-opacity z-10 relative">
                             <button 
                                 onClick={() => openAddModal(index + 1)}
                                 disabled={Boolean(sceneEnRelecture)}
                                 className="w-6 h-6 rounded-full bg-primary text-white flex items-center justify-center shadow-lg hover:scale-110 transition transform"
                             >
                                 <i className="fas fa-plus text-[10px]" aria-hidden="true"></i>
                             </button>
                             <div className="absolute left-0 right-0 h-[1px] bg-primary/30 -z-10"></div>
                         </div>
                    )}
                </div>
            )
        })}
      </div>
      )}

      {/* Réglages du format, puis lancement du storyboard */}
      <div className="mt-12 flex flex-col gap-6">
         {reglagesFormat}

         <div className="p-8 bg-surface border border-white/5 rounded-2xl relative overflow-hidden">
            <div className="absolute top-0 right-0 w-64 h-64 bg-primary/5 rounded-full blur-3xl -translate-y-1/2 translate-x-1/2 pointer-events-none"></div>

            <div className="relative z-10 flex flex-col md:flex-row items-center justify-between gap-8">
                <AvertissementPlanche className="flex-1 w-full" />

                <div className="flex flex-col items-center gap-4 shrink-0">
                   <button
                       onClick={onGenerateScenes}
                       disabled={Boolean(enCours || sceneEnRelecture || descriptionsIdentiques.size || !peutOuvrirStoryboard)}
                       className="group relative px-8 py-4 bg-white text-black font-bold text-sm uppercase tracking-wide rounded-full overflow-hidden shadow-2xl hover:scale-105 transition-transform disabled:opacity-50 disabled:hover:scale-100"
                   >
                       <div className="absolute inset-0 w-full h-full bg-gradient-to-r from-transparent via-slate-200 to-transparent translate-x-[-100%] group-hover:animate-[shimmer_1.5s_infinite]"></div>
                       <span className="relative flex items-center gap-2">
                           <i className="fas fa-film text-lg" aria-hidden="true"></i>{" " + t("Générer le Storyboard")}
                       </span>
                   </button>
                   {plansEnAttente > 0 && (
                       <p className="max-w-[200px] text-center text-xs text-amber-200">
                           {t("Scènes à vérifier dans le Script avant génération · {0}", plansEnAttente)}
                       </p>
                   )}
                   <p className="text-[10px] text-slate-400 text-center max-w-[200px]">
                       {t("Toutes les images sortent en 2:3, au format du livre, avec la finesse réglée ci-dessus.")}
                   </p>
                </div>
            </div>
            <BilanScript recit={recit} scenes={scenes} />
         </div>
      </div>

       {/* Modal - Aligned to Top */}
       {showModal && (
        <dialog ref={dialogueScene} aria-labelledby={titreDialogueScene} onClose={() => setShowModal(false)}
          className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-y-auto bg-transparent p-4 pt-12 text-slate-100 backdrop:bg-black/80 backdrop:backdrop-blur-sm open:flex open:items-start open:justify-center sm:pt-24">
          <div className="bg-surface border border-white/10 rounded-2xl w-full max-w-2xl shadow-2xl flex flex-col mb-20 animate-fade-in">
            <div className="p-4 border-b border-white/10 flex justify-between items-center bg-white/5">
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
                            className={`py-2.5 min-h-[44px] text-xs font-bold uppercase tracking-wide rounded-lg transition-all ${addMethod === m ? 'bg-primary text-white shadow-lg' : 'text-slate-300 hover:text-white hover:bg-white/5'}`}
                            onClick={() => setAddMethod(m)}
                        >
                            {m === 'ai' ? t("IA rapide") : m === 'scan' ? t("Scanner") : t("Manuel")}
                        </button>
                    ))}
                </div>
            )}

            <div className="p-6">
                {modalMode === 'add' && addMethod === 'ai' ? (
                     <div>
                         <label htmlFor="prompt-scene" className="text-xs font-bold text-slate-400 uppercase mb-2 block">{t("Décrivez la scène")}</label>
                         <textarea
                            id="prompt-scene"
                            className="w-full bg-dark border border-white/10 rounded-xl p-4 text-white h-40 focus:border-primary focus:outline-none resize-none"
                            placeholder={t("Ex : le héros découvre la lettre cachée sous le plancher, à la lueur d'une bougie...")}
                            value={aiPrompt}
                            onChange={e => setAiPrompt(e.target.value)}
                         ></textarea>
                         <p className="text-xs text-slate-400 mt-2">{t("L'IA invente cette scène à partir de votre description, sans chercher dans le texte.")}</p>
                     </div>
                ) : modalMode === 'add' && addMethod === 'scan' ? (
                    <div className="space-y-6">
                        <div className="bg-primary/10 p-4 rounded-xl border border-primary/20 flex gap-4">
                             <div className="text-2xl text-primary" aria-hidden="true"><i className="fas fa-search" aria-hidden="true"></i></div>
                             <div>
                                <h4 className="font-bold text-white text-sm">{t("Chercher dans le récit")}</h4>
                                <p className="text-xs text-slate-300 mt-1">{t("L'IA relit votre texte et propose des scènes qui ne sont pas encore dans le séquencier.")}</p>
                             </div>
                        </div>
                        <div className="grid sm:grid-cols-2 gap-4">
                            <div>
                                <label htmlFor="scan-nb-scenes" className="text-xs font-bold text-slate-400 uppercase mb-2 block">{t("Combien de scènes")}</label>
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
                                <label htmlFor="scan-indices" className="text-xs font-bold text-slate-400 uppercase mb-2 block">{t("Indices (facultatif)")}</label>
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
                        <div className="grid grid-cols-2 gap-4">
                            <div>
                                <label className="text-xs font-bold text-slate-400 uppercase mb-1 block">{t("Titre")}</label>
                                <input className="w-full bg-dark border border-white/10 rounded-lg p-3 text-white focus:border-primary focus:outline-none" placeholder={t("Titre de la scène")} value={manualForm.title} onChange={e => setManualForm({...manualForm, title: e.target.value})} />
                            </div>
                            <div>
                                <label className="text-xs font-bold text-slate-400 uppercase mb-1 block">{t("Lieu / Décor")}</label>
                                <div className="flex gap-2">
                                     <select 
                                        className="bg-dark border border-white/10 rounded-lg p-3 text-white text-xs w-full"
                                        value={manualForm.environmentId || ''}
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
                                         <i className="fas fa-pen text-xs" aria-hidden="true"></i>
                                     </button>
                                </div>
                                {!manualForm.environmentId && (
                                     <input className="w-full bg-dark border border-white/10 rounded-lg p-3 text-white focus:border-primary focus:outline-none mt-2" placeholder={t("Nom du lieu manuel")} value={manualForm.location} onChange={e => setManualForm({...manualForm, location: e.target.value})} />
                                )}
                            </div>
                        </div>
                        
                        <div>
                            <label className="text-xs font-bold text-slate-400 uppercase mb-1 block">{t("Personnages présents")}</label>
                            <div className="flex gap-2 flex-wrap pb-2 bg-dark/30 p-2 rounded-lg border border-white/5">
                            {allCharacters.map(char => (
                                <button 
                                    key={char.id} 
                                    onClick={() => toggleCharInManual(char.name)} 
                                    className={`px-3 py-1.5 text-xs rounded-full border transition-all ${manualForm.charactersPresent.includes(char.name) ? 'bg-primary text-white border-primary' : 'border-slate-700 text-slate-400 hover:border-slate-500 hover:text-white'}`}
                                >
                                    {char.name}
                                </button>
                            ))}
                            </div>
                        </div>

                        <div>
                            <label className="text-xs font-bold text-slate-400 uppercase mb-1 block">{t("Description Visuelle")}</label>
                            <textarea className="w-full bg-dark border border-white/10 rounded-lg p-3 text-white h-24 focus:border-primary focus:outline-none text-sm" placeholder={t("Action...")} value={manualForm.description} onChange={e => setManualForm({...manualForm, description: e.target.value})} />
                        </div>

                        <label className="block text-xs font-bold text-slate-400 uppercase">
                            {t("Décor dans cette scène")}
                            <textarea className="mt-1 w-full bg-dark border border-white/10 rounded-lg p-3 text-white h-20 text-sm font-normal normal-case" value={manualForm.environmentDetail} onChange={e => setManualForm({ ...manualForm, environmentDetail: e.target.value })} />
                        </label>

                        <div>
                            <label className="text-xs font-bold text-slate-400 uppercase mb-1 block">{t("Texte Original")}</label>
                            <textarea className="w-full bg-dark border border-white/10 rounded-lg p-3 text-white h-24 font-serif text-slate-400 mt-1 italic" placeholder={t("Passage du livre...")} value={manualForm.originalTextExcerpt} onChange={e => setManualForm({...manualForm, originalTextExcerpt: e.target.value})} />
                        </div>
                    </div>
                )}
            </div>

            <div className="p-4 border-t border-white/10 flex justify-end gap-3 bg-white/5">
                <button onClick={fermerScene} className="px-5 py-2 text-slate-400 hover:text-white text-sm font-medium transition">{t("Annuler")}</button>
                <button onClick={handleSubmit} disabled={isProcessing} className="px-6 py-2 bg-primary hover:bg-primary-hover text-white text-sm font-bold rounded-lg shadow-lg">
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
                       <input className="w-full bg-dark border border-white/10 rounded p-3 text-white" placeholder={t("Nom du lieu (ex: Le Salon)")} value={envForm.name} onChange={e => setEnvForm({...envForm, name: e.target.value})} />
                       <div className="grid grid-cols-2 gap-4">
                           <select className="bg-dark border border-white/10 rounded p-3 text-white" value={envForm.type} onChange={e => setEnvForm({...envForm, type: e.target.value})}>
                               <option value="indoor">{t("Intérieur")}</option>
                               <option value="outdoor">{t("Extérieur")}</option>
                               <option value="space">{t("Espace / SF")}</option>
                               <option value="abstract">{t("Abstrait")}</option>
                           </select>
                           <input className="w-full bg-dark border border-white/10 rounded p-3 text-white" placeholder={t("Ambiance")} value={envForm.mood} onChange={e => setEnvForm({...envForm, mood: e.target.value})} />
                       </div>
                       <textarea className="w-full bg-dark border border-white/10 rounded p-3 text-white h-32" placeholder={t("Description visuelle...")} value={envForm.description} onChange={e => setEnvForm({...envForm, description: e.target.value})} />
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
