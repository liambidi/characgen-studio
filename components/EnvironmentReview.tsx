import React, { useMemo, useState } from 'react';
import { Environment, Importance, LIBELLE_IMPORTANCE, LIBELLE_TYPE_DECOR, Scene } from '../types';
import FiltreImportance, { PastilleImportance, filtrerParImportance } from './FiltreImportance';
import { notifier } from '../services/notifications';
import BarreVue, { useCollectionFiltree, useReglagesVue } from './BarreVue';
import VueCompacte, { focaliserFiche, type LigneCompacte } from './VueCompacte';
import { ancre, detailScenes, resumeScenes, scenesParDecor } from '../services/vue';
import { t } from '../services/langue';

interface EnvironmentReviewProps {
  environments: Environment[];
  /**
   * Le sequencier, quand il existe deja, pour repondre a « combien de scenes se
   * deroulent dans ce decor ». Voir la meme prop dans CharacterReview.
   */
  scenes?: Scene[];
  onRemoveEnvironment: (id: string) => void;
  onUpdateEnvironment: (id: string, data: Partial<Environment>) => void;
  onAddEnvironment: (method: 'manual'|'ai', data: any) => Promise<string | void>;
  onFindMoreEnvironments: (count?: number, hints?: string) => Promise<void>;
  onNext: () => void;
}

const EnvironmentReview: React.FC<EnvironmentReviewProps> = ({
  environments,
  scenes = [],
  onRemoveEnvironment,
  onUpdateEnvironment,
  onAddEnvironment,
  onFindMoreEnvironments,
  onNext
}) => {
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
          <button
            onClick={() => openEdit(env)}
            aria-label={t("Modifier le décor {0}", env.name)}
            className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10 transition"
          >
            <i className="fas fa-pen text-xs" aria-hidden="true"></i>
          </button>
          <button
            onClick={() => onRemoveEnvironment(env.id)}
            aria-label={t("Supprimer le décor {0}", env.name)}
            className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-red-500 transition"
          >
            <i className="fas fa-times text-xs" aria-hidden="true"></i>
          </button>
        </>
      ),
    };
  });

  /** Un clic sur une ligne ramène aux cartes, puis désigne celle qu'on cherchait. */
  const ouvrirFiche = (id: string) => {
    vue.setDensite('cartes');
    focaliserFiche('decor', id);
  };

  const [showModal, setShowModal] = useState(false);
  const [modalMode, setModalMode] = useState<'add' | 'edit'>('add');
  const [addMethod, setAddMethod] = useState<'manual' | 'ai' | 'scan'>('ai');
  const [isProcessing, setIsProcessing] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  // Scan State
  const [scanCount, setScanCount] = useState<number>(1);
  const [scanHints, setScanHints] = useState<string>('');
  
  // AI Prompt
  const [aiPrompt, setAiPrompt] = useState('');
  
  const [form, setForm] = useState<{name: string, type: any, description: string, mood: string}>({
      name: '', type: 'indoor', description: '', mood: ''
  });

  const openAdd = () => {
      setModalMode('add');
      setAddMethod('ai');
      setEditingId(null);
      setForm({ name: '', type: 'indoor', description: '', mood: '' });
      setAiPrompt('');
      setScanCount(1);
      setScanHints('');
      setShowModal(true);
  };

  const openEdit = (env: Environment) => {
      setModalMode('edit');
      setEditingId(env.id);
      setForm({
          name: env.name,
          type: env.type,
          description: env.description,
          mood: env.mood
      });
      setShowModal(true);
  };

  const handleSubmit = async () => {
      if (modalMode === 'edit' && editingId) {
          if (!form.name || !form.description) { notifier(t("Le nom et la description sont obligatoires."), 'info'); return; }
          onUpdateEnvironment(editingId, form);
          setShowModal(false);
          return;
      }

      if (addMethod === 'scan') {
          setShowModal(false);
          await onFindMoreEnvironments(scanCount, scanHints);
          return;
      }

      if (addMethod === 'manual') {
          if (!form.name || !form.description) { notifier(t("Le nom et la description sont obligatoires."), 'info'); return; }
          await onAddEnvironment('manual', form);
          setShowModal(false);
      } else {
          if (!aiPrompt) return;
          setIsProcessing(true);
          await onAddEnvironment('ai', { prompt: aiPrompt });
          setIsProcessing(false);
          setShowModal(false);
      }
  };

  return (
    <div className="w-full space-y-10 animate-fade-in pb-32">
       <div className="flex justify-between items-end border-b border-white/5 pb-4">
            <div>
                <h2 className="text-3xl font-heading font-bold text-white mb-2">
                    {t("Lieux & Décors") + " "}<span className="text-xl text-slate-400 font-normal ml-2">
                      ({visibles.length === environments.length ? environments.length : `${visibles.length} sur ${environments.length}`})
                    </span>
                </h2>
                {/* « Récurrents » a disparu de cette phrase comme de la consigne
                    envoyée au modèle : un lieu traversé une seule fois peut très
                    bien mériter une illustration. */}
                <p className="text-slate-400 mb-4 max-w-xl">
                    {t("Tous les lieux du récit sont recensés, même ceux qui n'apparaissent qu'une fois. Le filtre ne change que l'affichage : supprimez un décor pour qu'il ne soit pas illustré.")}
                </p>
                <FiltreImportance elements={environments} actives={importances} onChange={setImportances} />
            </div>
            <button onClick={openAdd} className="px-6 py-3 bg-surface-highlight hover:bg-white/10 text-white rounded-xl text-sm font-semibold border border-white/10 transition flex items-center gap-2 group">
                <span className="w-6 h-6 rounded-full bg-green-500/20 text-green-500 flex items-center justify-center group-hover:bg-green-500 group-hover:text-white transition-colors">
                    <i className="fas fa-plus text-xs" aria-hidden="true"></i>
                </span>
                {t("Ajouter / Scanner")}
            </button>
       </div>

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

       <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
           {visibles.map(env => (
               <div key={env.id} id={ancre('decor', env.id)} className="bg-surface/50 border border-white/5 rounded-2xl p-6 hover:border-green-500/30 transition group relative">
                   {/* Boutons nommés pour un lecteur d'écran, et visibles sans survol
                       sur écran tactile, où le survol n'existe pas. */}
                   <div className="absolute top-4 right-4 flex gap-2 opacity-0 max-sm:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100 transition">
                       <button
                           onClick={() => openEdit(env)}
                           aria-label={t("Modifier le décor {0}", env.name)}
                           className="w-8 h-8 bg-black/50 hover:bg-white text-white hover:text-black rounded flex items-center justify-center"
                       ><i className="fas fa-pen text-xs" aria-hidden="true"></i></button>
                       <button
                           onClick={() => onRemoveEnvironment(env.id)}
                           aria-label={t("Supprimer le décor {0}", env.name)}
                           className="w-8 h-8 bg-black/50 hover:bg-red-500 text-white rounded flex items-center justify-center"
                       ><i className="fas fa-trash text-xs" aria-hidden="true"></i></button>
                   </div>
                   
                   <div className="flex items-center gap-3 mb-4">
                       <div className={`w-12 h-12 rounded-lg flex items-center justify-center text-xl ${env.type === 'indoor' ? 'bg-indigo-500/20 text-indigo-400' : 'bg-green-500/20 text-green-400'}`}>
                           <i className={`fas ${env.type === 'indoor' ? 'fa-home' : env.type === 'space' ? 'fa-rocket' : 'fa-tree'}`} aria-hidden="true"></i>
                       </div>
                       <div>
                           <div className="flex items-center gap-2 flex-wrap">
                              <h3 className="font-bold text-white text-lg leading-tight">{env.name}</h3>
                              <PastilleImportance importance={env.importance} />
                           </div>
                           <span className="text-xs text-slate-400 uppercase tracking-wider">{t(LIBELLE_TYPE_DECOR[env.type] || env.type)} • {env.mood}</span>
                       </div>
                   </div>
                   
                   <div className="bg-black/20 p-3 rounded-lg border border-white/5">
                       <p className="text-xs text-slate-300 line-clamp-4">{env.description}</p>
                   </div>
               </div>
           ))}
       </div>
       )}

       <div className="flex justify-center pt-8">
            <button onClick={onNext} className="px-8 py-3 bg-green-600 hover:bg-green-500 text-white font-bold rounded-full shadow-lg transition">
                {t("Valider & Aller à la Galerie") + " "}<i className="fas fa-arrow-right ml-2" aria-hidden="true"></i>
            </button>
       </div>

       {showModal && (
           <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[80] flex items-start justify-center pt-24 p-4 overflow-y-auto">
               <div className="bg-surface border border-white/10 rounded-2xl w-full max-w-lg shadow-2xl flex flex-col mb-20">
                   <div className="p-4 border-b border-white/10 flex justify-between items-center bg-white/5">
                       <h3 className="text-white font-bold mb-0">{modalMode === 'edit' ? t("Modifier le Lieu") : t("Nouveau Lieu")}</h3>
                       <button onClick={() => setShowModal(false)}><i className="fas fa-times text-slate-400 hover:text-white" aria-hidden="true"></i></button>
                   </div>
                   
                   {modalMode === 'add' && (
                        <div className="grid grid-cols-3 border-b border-white/5 p-1 bg-black/20">
                            {['ai', 'scan', 'manual'].map((m) => (
                                <button 
                                    key={m}
                                    className={`py-2 text-xs font-bold uppercase tracking-wide rounded-lg transition-all ${addMethod === m ? 'bg-green-600 text-white shadow-lg' : 'text-slate-400 hover:text-slate-300'}`}
                                    onClick={() => setAddMethod(m as any)}
                                >
                                    {m === 'ai' ? t("IA rapide") : m === 'scan' ? t("Chercher") : t("Manuel")}
                                </button>
                            ))}
                        </div>
                   )}

                   <div className="p-6">
                        {modalMode === 'add' && addMethod === 'scan' ? (
                             <div className="space-y-6">
                                <div className="bg-green-500/10 p-4 rounded-xl border border-green-500/20 flex gap-4">
                                     <div className="text-2xl text-green-400"><i className="fas fa-search" aria-hidden="true"></i></div>
                                     <div>
                                        <h4 className="font-bold text-white text-sm">{t("Chercher dans le récit")}</h4>
                                        <p className="text-xs text-slate-300 mt-1">{t("L'IA relit votre texte pour trouver les décors récurrents qui manquent.")}</p>
                                     </div>
                                </div>
                                <div className="grid grid-cols-2 gap-4">
                                    <div>
                                        <label className="text-xs font-bold text-slate-400 uppercase mb-2 block">{t("Quantité")}</label>
                                        <input 
                                            type="number" 
                                            value={scanCount} 
                                            onChange={(e) => setScanCount(parseInt(e.target.value) || 1)}
                                            className="w-full bg-dark border border-white/10 rounded-lg p-3 text-white focus:border-green-500 focus:outline-none"
                                        />
                                    </div>
                                    <div>
                                        <label className="text-xs font-bold text-slate-400 uppercase mb-2 block">{t("Mots-clés / Type")}</label>
                                        <input
                                            type="text"
                                            className="w-full bg-dark border border-white/10 rounded-lg p-3 text-white focus:border-green-500 focus:outline-none"
                                            placeholder={t("Ex: extérieurs, forêt...")}
                                            value={scanHints}
                                            onChange={(e) => setScanHints(e.target.value)}
                                        />
                                    </div>
                                </div>
                            </div>
                        ) : modalMode === 'add' && addMethod === 'ai' ? (
                             <div>
                                 <label className="text-xs font-bold text-slate-400 uppercase mb-2 block">{t("Prompt rapide")}</label>
                                 <textarea 
                                    className="w-full bg-dark border border-white/10 rounded-xl p-4 text-white h-40 focus:border-green-500 focus:outline-none resize-none" 
                                    placeholder={t("Décrivez le lieu en quelques mots (ex: Une station spatiale abandonnée et rouillée)...")}
                                    value={aiPrompt} 
                                    onChange={e => setAiPrompt(e.target.value)}
                                 ></textarea>
                             </div>
                        ) : (
                           <div className="space-y-4">
                               <input className="w-full bg-dark border border-white/10 rounded p-3 text-white" placeholder={t("Nom du lieu (ex: Le Salon)")} value={form.name} onChange={e => setForm({...form, name: e.target.value})} />
                               
                               <div className="grid grid-cols-2 gap-4">
                                   <select className="bg-dark border border-white/10 rounded p-3 text-white" value={form.type} onChange={e => setForm({...form, type: e.target.value})}>
                                       <option value="indoor">{t("Intérieur")}</option>
                                       <option value="outdoor">{t("Extérieur")}</option>
                                       <option value="space">{t("Espace / SF")}</option>
                                       <option value="abstract">{t("Abstrait")}</option>
                                   </select>
                                   <input className="w-full bg-dark border border-white/10 rounded p-3 text-white" placeholder={t("Ambiance et lumière")} value={form.mood} onChange={e => setForm({...form, mood: e.target.value})} />
                               </div>

                               <textarea className="w-full bg-dark border border-white/10 rounded p-3 text-white h-32" placeholder={t("Description visuelle...")} value={form.description} onChange={e => setForm({...form, description: e.target.value})} />
                           </div>
                        )}
                   </div>

                   <div className="p-4 bg-white/5 border-t border-white/5 flex justify-end gap-3">
                       <button onClick={() => setShowModal(false)} className="text-slate-400 hover:text-white px-4 py-2 text-sm">{t("Annuler")}</button>
                       <button onClick={handleSubmit} disabled={isProcessing} className="bg-green-600 hover:bg-green-500 text-white px-6 py-2 rounded font-bold text-sm flex items-center gap-2">
                           {isProcessing && <i className="fas fa-circle-notch fa-spin" aria-hidden="true"></i>}{" " + t("Confirmer")}
                       </button>
                   </div>
               </div>
           </div>
       )}
    </div>
  );
};

export default EnvironmentReview;
