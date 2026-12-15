import React, { useEffect, useRef, useState } from 'react';
import { FORMAT_LIVRE } from '../services/formats';
import { t } from '../services/langue';

interface HelpModalProps {
  onClose: () => void;
  onTutoriel: () => void;
}

const HelpModal: React.FC<HelpModalProps> = ({ onClose, onTutoriel }) => {
  const [activeTab, setActiveTab] = useState<'tuto' | 'tips' | 'faq'>('tuto');
  const dialogue = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const element = dialogue.current;
    element?.showModal();
    return () => { element?.close(); };
  }, []);

  const fermer = () => {
    dialogue.current?.close();
    onClose();
  };

  /**
   * Les sept étapes réelles du parcours, celles de la barre de navigation.
   * Cette liste n'en décrivait que cinq : Décors et Storyboard n'apparaissaient
   * nulle part, et le tutoriel flottant en annonçait six de son côté.
   */
  const steps = [
    {
      icon: "fa-file-lines",
      title: t("1. Le texte"),
      desc: t("Importez un récit au format PDF, Word (.docx), LibreOffice (.odt), texte ou Markdown. Une fois le fichier importé, « Vérifier et analyser » affiche le texte extrait. L’IA analyse ce texte pour repérer les personnages et les lieux. Pour les PDF, l’extraction est limitée à 500 pages.")
    },
    {
      icon: "fa-users",
      title: "2. Casting",
      desc: t("Vérifiez les fiches de personnages. C'est la description physique qui sera dessinée : plus elle est précise, plus l'image est fidèle. Le style artistique du livre se choisit ici aussi.")
    },
    {
      icon: "fa-tree",
      title: t("3. Décors"),
      desc: t("Les lieux où l'action revient. Ils donnent aux illustrations de scènes leur palette et leur architecture. Le bouton Chercher relit votre texte si un lieu manque.")
    },
    {
      icon: "fa-images",
      title: t("4. Galerie"),
      desc: t("Les fiches de personnages et de décors se dessinent. Ce sont ces images qui servent de référence à toutes les scènes, pour que les visages restent les mêmes d'une planche à l'autre.")
    },
    {
      icon: "fa-list-ol",
      title: t("5. Découpage en scènes"),
      desc: t("Le découpage automatique suit les actions et les descriptions, y compris celles des dialogues. Comparez les descriptions visuelles à leurs extraits, puis vérifiez les personnages présents et les décors.")
    },
    {
      icon: "fa-film",
      title: "6. Storyboard",
      desc: t("Sélectionnez une scène pour comparer son illustration au texte source. Vous pouvez agrandir, télécharger, régénérer ou retoucher la planche.")
    },
    {
      icon: "fa-book-open",
      title: t("7. Livre"),
      desc: t("Feuilletez le livre illustré, puis choisissez « Exporter le livre » pour obtenir un PDF au format {0}, un EPUB ou une archive Web.", FORMAT_LIVRE.dimensions)
    }
  ];

  return (
    <dialog
      ref={dialogue}
      aria-labelledby="titre-aide"
      onCancel={(event) => { event.preventDefault(); fermer(); }}
      className="m-auto w-[calc(100%-2rem)] max-w-4xl h-[80dvh] max-h-[calc(100dvh-2rem)] open:flex flex-col overflow-hidden rounded-2xl border border-slate-600 bg-surface p-0 text-slate-200 shadow-2xl animate-fade-in backdrop:bg-black/80 backdrop:backdrop-blur-sm"
    >
        
        {/* Header */}
        <div className="p-4 shrink-0 border-b border-slate-700 flex justify-between items-center bg-dark/50">
            <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-primary flex items-center justify-center">
                    <i className="fas fa-question text-white" aria-hidden="true"></i>
                </div>
                <h2 id="titre-aide" className="text-xl font-bold text-white">{t("Centre d’aide")}</h2>
            </div>
            <button type="button" onClick={fermer} aria-label={t("Fermer l’aide")} className="grid size-11 shrink-0 place-items-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-white transition">
                <i className="fas fa-times text-xl" aria-hidden="true"></i>
            </button>
        </div>

        {/* Tabs */}
        <div role="group" aria-label={t("Rubriques d’aide")} className="flex shrink-0 border-b border-slate-700 bg-dark/30">
            <button type="button"
                onClick={() => setActiveTab('tuto')}
                aria-pressed={activeTab === 'tuto'}
                className={`flex-1 py-4 font-bold text-sm transition border-b-2 ${activeTab === 'tuto' ? 'border-primary text-primary bg-primary/5' : 'border-transparent text-slate-400 hover:text-white'}`}
            >
                <i className="fas fa-graduation-cap mr-2" aria-hidden="true"></i>{" " + t("Tutoriel")}
            </button>
            <button type="button"
                onClick={() => setActiveTab('tips')}
                aria-pressed={activeTab === 'tips'}
                className={`flex-1 py-4 font-bold text-sm transition border-b-2 ${activeTab === 'tips' ? 'border-secondary text-secondary bg-secondary/5' : 'border-transparent text-slate-400 hover:text-white'}`}
            >
                <i className="fas fa-lightbulb mr-2" aria-hidden="true"></i>{" " + t("Astuces Pro")}
            </button>
            <button type="button"
                onClick={() => setActiveTab('faq')}
                aria-pressed={activeTab === 'faq'}
                className={`flex-1 py-4 font-bold text-sm transition border-b-2 ${activeTab === 'faq' ? 'border-green-500 text-green-400 bg-green-500/5' : 'border-transparent text-slate-400 hover:text-white'}`}
            >
                <i className="fas fa-life-ring mr-2" aria-hidden="true"></i> FAQ
            </button>
        </div>

        {/* Content */}
        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-8 custom-scrollbar bg-surface">
            
            {activeTab === 'tuto' && (
                <div className="space-y-8">
                    <div className="text-center mb-10">
                        <h3 className="text-2xl font-bold text-white mb-2">{t("Comment ça marche ?")}</h3>
                        <p className="text-slate-300">{t("Transformez votre texte en livre illustré, en sept étapes.")}</p>
                        <button type="button" className="mt-4 min-h-11 rounded-lg bg-primary px-4 font-semibold text-slate-950"
                          onClick={() => { fermer(); onTutoriel(); }}>{t("Suivre le tutoriel avec Gaston")}</button>
                    </div>
                    
                    <div className="space-y-6 relative before:absolute before:left-6 before:top-4 before:bottom-4 before:w-0.5 before:bg-slate-700">
                        {steps.map((step, idx) => (
                            <div key={idx} className="relative pl-20 group">
                                <div className="absolute left-0 top-0 w-12 h-12 bg-slate-800 border-2 border-slate-600 group-hover:border-primary rounded-full flex items-center justify-center z-10 transition-colors">
                                    <i className={`fas ${step.icon} text-slate-400 group-hover:text-white`} aria-hidden="true"></i>
                                </div>
                                <div className="bg-dark/40 p-5 rounded-xl border border-slate-700 group-hover:border-slate-600 transition">
                                    <h4 className="text-lg font-bold text-white mb-2">{step.title}</h4>
                                    <p className="text-sm text-slate-400 leading-relaxed">{step.desc}</p>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {activeTab === 'tips' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="bg-gradient-to-br from-slate-800 to-slate-900 p-6 rounded-xl border border-slate-700">
                        <div className="flex items-center gap-3 mb-4 text-yellow-400">
                            <i className="fas fa-star text-2xl" aria-hidden="true"></i>
                            <h3 className="font-bold text-lg text-white">{t("Cohérence des personnages")}</h3>
                        </div>
                        <p className="text-sm text-slate-300 leading-relaxed">
                            {t("Pour que l'IA reconnaisse bien vos personnages d'une scène à l'autre,") + " "}<strong>{t("ne changez pas leur nom")}</strong>{" " + t("et assurez-vous que la fiche personnage (étape 2) contient une description physique très précise (couleur cheveux, style vêtements, cicatrices).")}
                        </p>
                    </div>

                    <div className="bg-gradient-to-br from-slate-800 to-slate-900 p-6 rounded-xl border border-slate-700">
                        <div className="flex items-center gap-3 mb-4 text-blue-400">
                            <i className="fas fa-hdd text-2xl" aria-hidden="true"></i>
                            <h3 className="font-bold text-lg text-white">{t("Où va votre travail")}</h3>
                        </div>
                        <p className="text-sm text-slate-300 leading-relaxed">
                            {t("Votre projet s’enregistre automatiquement dans votre compte si vous êtes connecté, ou dans ce navigateur si vous travaillez sans compte. Vous pouvez aussi télécharger une copie avec") + " "}<strong>{t("Télécharger une sauvegarde JSON")}</strong>.
                        </p>
                    </div>

                    <div className="bg-gradient-to-br from-slate-800 to-slate-900 p-6 rounded-xl border border-slate-700">
                        <div className="flex items-center gap-3 mb-4 text-purple-400">
                            <i className="fas fa-magic text-2xl" aria-hidden="true"></i>
                            <h3 className="font-bold text-lg text-white">{t("Style Artistique")}</h3>
                        </div>
                        <p className="text-sm text-slate-300 leading-relaxed">
                            {t("À l'étape Casting, le champ « Direction artistique » s'applique à toutes les images du projet. Soyez précis : « aquarelle, couleurs pastel, traits doux » ou « cyberpunk, néons, sombre et contrasté ». Les huit boutons en dessous remplissent le champ pour vous.")}
                        </p>
                    </div>

                    <div className="bg-gradient-to-br from-slate-800 to-slate-900 p-6 rounded-xl border border-slate-700">
                        <div className="flex items-center gap-3 mb-4 text-red-400">
                            <i className="fas fa-file-pdf text-2xl" aria-hidden="true"></i>
                            <h3 className="font-bold text-lg text-white">{t("PDF volumineux")}</h3>
                        </div>
                        <p className="text-sm text-slate-300 leading-relaxed">
                            {t("La lecture s'arrête à 500 pages, et un message vous le dit quand c'est le cas : découpez alors le document pour analyser la suite. Un PDF scanné, fait d'images de pages, ne contient pas de texte lisible et sera refusé.")}
                        </p>
                    </div>
                </div>
            )}

            {activeTab === 'faq' && (
                 <div className="space-y-4">
                    <div className="bg-dark/30 rounded-lg p-4 border border-slate-700">
                        <h4 className="font-bold text-white mb-2 flex items-center gap-2">
                            <i className="fas fa-chevron-right text-xs text-primary" aria-hidden="true"></i>
                            {t("Est-ce gratuit ?")}
                        </h4>
                        <p className="text-sm text-slate-300 pl-6">
                            {t("La démonstration intégrée est gratuite. Pour créer vos propres illustrations ou analyser un récit, les quotas et frais dépendent du fournisseur et du projet associés à la clé API utilisée.")}
                        </p>
                    </div>
                    
                    <div className="bg-dark/30 rounded-lg p-4 border border-slate-700">
                        <h4 className="font-bold text-white mb-2 flex items-center gap-2">
                            <i className="fas fa-chevron-right text-xs text-primary" aria-hidden="true"></i>
                            {t("Mes données sont-elles privées ?")}
                        </h4>
                        <p className="text-sm text-slate-300 pl-6">
                            {t("Votre compte protège l’accès à vos récits en ligne, personnages et illustrations compris. Sans compte, la sauvegarde est locale. Pour une analyse ou une génération, CharacGen transmet le texte et les images nécessaires au fournisseur indiqué dans les paramètres d’accès.")}
                        </p>
                    </div>

                    <div className="bg-dark/30 rounded-lg p-4 border border-slate-700">
                        <h4 className="font-bold text-white mb-2 flex items-center gap-2">
                            <i className="fas fa-chevron-right text-xs text-primary" aria-hidden="true"></i>
                            {t("Puis-je imprimer le livre ?")}
                        </h4>
                        <p className="text-sm text-slate-300 pl-6">
                            {t("Oui. Dans « Exporter le livre », sélectionnez « Imprimer ». Ouvrez ensuite le fichier de") + " "}{FORMAT_LIVRE.dimensions}{" " + t("pour l’imprimer.")}
                        </p>
                    </div>
                 </div>
            )}

        </div>
        
        <div className="p-4 shrink-0 bg-dark/50 border-t border-slate-700 text-center">
             <button type="button"
                onClick={fermer}
                className="px-8 py-2 bg-slate-700 hover:bg-white hover:text-dark text-white rounded-full font-bold transition"
             >
                {t("J'ai compris !")}
             </button>
        </div>
    </dialog>
  );
};

export default HelpModal;
