import React, { useCallback, useRef, useState } from 'react';
import { verifierFichierRecit, EXTENSIONS_RECIT, LIBELLE_FORMATS_RECIT } from '../services/fichiers';
import { t } from '../services/langue';
import { PAGES_MAX_PDF } from '../services/pdfService';

interface FileUploadProps {
  /**
   * Recoit le fichier et les octets deja lus par la verification. Ils sont
   * transmis plutot que relus : le fichier peut disparaitre entre les deux, et
   * une seconde lecture d'un roman de 20 Mo ne sert a rien.
   */
  onFileSelect: (file: File, octets: Uint8Array) => Promise<void>;
  onOuvrirExemple?: () => void;
  isLoading: boolean;
  remplacement?: boolean;
  /**
   * Etape en cours de l'analyse, par exemple "Lecture du recit : 4 tranches sur 12".
   * L'analyse d'un roman entier peut durer plusieurs minutes : sans ce texte,
   * l'attente ressemble a une application figee.
   */
  progression?: string;
}

const FileUpload: React.FC<FileUploadProps> = ({ onFileSelect, onOuvrirExemple, isLoading, progression, remplacement }) => {
  const [coller, setColler] = useState(false);
  const [texte, setTexte] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const champFichier = useRef<HTMLInputElement>(null);
  /**
   * Vrai pendant la lecture du fichier. La verification n'est plus instantanee
   * depuis qu'elle lit reellement les octets : sans cet indicateur, un double
   * clic lancerait deux lectures concurrentes.
   */
  const [lectureEnCours, setLectureEnCours] = useState(false);
  const [erreurFichier, setErreurFichier] = useState("");
  const lectureActive = useRef(false);

  /**
   * Filtre unique pour les deux chemins d'entree.
   *
   * L'attribut `accept` du champ ne s'applique PAS au glisser-deposer : un
   * fichier .docx lache sur la zone etait lu comme du texte brut, puis envoye
   * chez Google en caracteres illisibles, et facture. Le poids n'etait pas
   * verifie non plus : un PDF de plusieurs centaines de megaoctets figeait
   * l'onglet sans un mot d'explication.
   */
  const accepter = useCallback(async (file: File | undefined | null) => {
    if (!file || isLoading || lectureActive.current) return;
    lectureActive.current = true;
    setLectureEnCours(true);
    setErreurFichier("");
    try {
      const octets = await verifierFichierRecit(file);
      await onFileSelect(file, octets);
    } catch (erreur) {
      setErreurFichier(erreur instanceof Error ? erreur.message : t("Fichier refusé."));
    } finally {
      lectureActive.current = false;
      setLectureEnCours(false);
    }
  }, [isLoading, onFileSelect]);

  const handleDrag = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setIsDragging(true);
    } else if (e.type === 'dragleave') {
      setIsDragging(false);
    }
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (onOuvrirExemple) onOuvrirExemple();
    else void accepter(e.dataTransfer.files?.[0]);
  }, [accepter, onOuvrirExemple]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Vide le champ avant tout : sans cela, rechoisir le meme fichier apres un
    // refus ne declencherait plus aucun evenement.
    e.target.value = '';
    void accepter(file);
  };

  /** L'analyse et la lecture bloquent toutes deux une nouvelle selection. */
  const occupe = isLoading || lectureEnCours;

  return (
    <div id="upload-area" className="w-full max-w-2xl mx-auto px-4">
      {remplacement ? <><button type="button" className="min-h-11 underline" onClick={() => champFichier.current?.click()} disabled={occupe}>
        {t("Remplacer le fichier")}
      </button>
        <input ref={champFichier} type="file" id="file-upload" className="hidden" accept={EXTENSIONS_RECIT.join(',')} onClick={e => e.stopPropagation()} onChange={handleChange} />
      </> : <div
        onClick={e=>{if(!occupe&&!(e.target as HTMLElement).closest('button,input')){if(onOuvrirExemple)onOuvrirExemple();else champFichier.current?.click()}}}
        onDragEnter={handleDrag}
        onDragLeave={handleDrag}
        onDragOver={handleDrag}
        onDrop={handleDrop}
        className={`
          zone-depot relative group cursor-pointer overflow-hidden rounded-3xl transition-all duration-500 ease-out
          ${isDragging
            ? 'bg-primary/5 ring-2 ring-primary scale-[1.02]'
            : 'bg-surface-highlight/30 hover:bg-surface-highlight/50 ring-1 ring-white/10 hover:ring-white/20'}
          ${occupe ? 'opacity-50 pointer-events-none' : ''}
        `}
      >
        <input
          ref={champFichier}
          type="file"
          id="file-upload"
          className="hidden"
          accept={EXTENSIONS_RECIT.join(',')}
          onChange={handleChange}
          disabled={occupe}
        />

        {/* Decorative Grid Background */}
        <div className="absolute inset-0 z-0 opacity-[0.03] pointer-events-none"
             style={{ backgroundImage: 'radial-gradient(circle, #fff 1px, transparent 1px)', backgroundSize: '24px 24px' }}>
        </div>

        <div className={`relative z-10 flex flex-col items-center justify-center text-center ${onOuvrirExemple ? 'px-4 py-8' : 'px-4 py-6 sm:py-12'}`}>

          {/* Icon Container with Glow */}
          <div className={`
             relative ${onOuvrirExemple ? 'w-14 h-14 mb-4' : 'w-24 h-24 mb-8'} rounded-full flex items-center justify-center transition-all duration-500
             ${isDragging ? 'bg-primary/20 shadow-[0_0_40px_rgba(99,102,241,0.3)]' : 'bg-white/5 group-hover:bg-white/10'}
          `}>
            {occupe ? (
               <div className="absolute inset-0 rounded-full border-t-2 border-primary animate-spin"></div>
            ) : null}

            <i className={`fas fa-file-lines text-4xl transition-colors duration-300 ${isDragging || occupe ? 'text-primary' : 'text-slate-400 group-hover:text-white'}`} aria-hidden="true"></i>
          </div>

          <h2 className="text-3xl font-heading font-bold text-white mb-3 tracking-tight">
            {isLoading ? t("Analyse en cours...") : lectureEnCours ? t("Lecture du fichier...") : onOuvrirExemple ? "Gaston le Gibbon" : t("Importer le manuscrit")}
          </h2>

          <p className="text-slate-400 max-w-sm mx-auto text-base leading-relaxed mb-8">
            {isLoading
              ? progression || t("Préparation de l'analyse...")
              : lectureEnCours
              ? t("Extraction du texte avant l'analyse.")
              : onOuvrirExemple ? t("Manuscrit fourni pour cet exercice.")
              : <>{t("Glissez-déposez votre récit ici.") + " "}<br/>{t(LIBELLE_FORMATS_RECIT)}.<br/>
                {t("PDF avec texte sélectionnable · {0} premières pages.", PAGES_MAX_PDF)}</>}
          </p>

          <button
            type="button"
            data-repere="importer"
            disabled={occupe}
            onClick={onOuvrirExemple ?? (() => champFichier.current?.click())}
            className="action-principale px-8 py-3.5 bg-white hover:bg-slate-200 text-dark font-bold rounded-full transition-all duration-300 transform hover:scale-105 shadow-lg shadow-white/5 flex items-center gap-2 focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-4 focus-visible:ring-offset-dark"
          >
            <i className="fas fa-plus" aria-hidden="true"></i>
            {t("Importer")}
          </button>
        </div>
      </div>}
      {!onOuvrirExemple && <div className="collage mt-2 text-center">
        <button type="button" aria-expanded={coller} className="min-h-11 underline" disabled={occupe}
          onClick={() => setColler(!coller)}>{t("Coller du texte")}</button>
        {coller && <div className="space-y-2">
          <textarea autoFocus aria-label={t("Texte du récit")} rows={7} className="w-full rounded-xl bg-slate-900 p-3 text-base"
            value={texte} onChange={event => setTexte(event.target.value)} />
          <button type="button" className="action-principale" disabled={occupe || !texte.trim()} onClick={() =>
            void accepter(new File([texte], t("Mon récit.txt"), { type: 'text/plain' }))}>{t("Vérifier le texte")}</button>
        </div>}
      </div>}
      {erreurFichier && <p role="alert" className="mt-4 rounded-lg border border-red-500/30 bg-red-500/15 p-3 text-sm text-red-200">
        {erreurFichier}
      </p>}
    </div>
  );
};

export default FileUpload;
