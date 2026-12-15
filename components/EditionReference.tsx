import { useRef, useState } from 'react';
import { LIMITES } from '../netlify/shared/analyse';
import { t } from '../services/langue';
import type { Character, Environment } from '../types';
import { ChampLong, classeChamp, DialogueReference } from './DialogueReference';

type Mode = 'manual' | 'ai' | 'scan';

function donneesInitiales(fiche?: Character | Environment) {
  const perso = fiche && !('type' in fiche) ? fiche : undefined;
  const lieu = fiche && 'type' in fiche ? fiche : undefined;
  return {
    mode: 'ai' as Mode, nombre: 1, indices: '', consigne: '',
    nom: fiche?.name ?? '', role: perso?.role ?? '', accroche: perso?.shortDescription ?? '',
    psychologie: perso?.personality ?? '', physique: perso?.physicalDescription ?? '',
    typeLieu: lieu?.type ?? 'indoor', ambiance: lieu?.mood ?? '', description: lieu?.description ?? '',
    consigneVisuelle: fiche?.customVisualPrompt ?? '',
  };
}
type Donnees = ReturnType<typeof donneesInitiales>;

/** Échap et la croix permettent de reprendre une saisie sur le même écran. Seul « Annuler » la jette. */
export function useEditionReference<T extends Character | Environment>() {
  const brouillons = useRef(new Map<string, Donnees>());
  const [edition, setEdition] = useState<{ fiche?: T; proposition?: Partial<T> }>();
  const cle = edition?.fiche ? (edition.proposition ? 'proposition-' : 'fiche-') + edition.fiche.id : 'ajout';
  return {
    ouvrir: (fiche?: T, proposition?: Partial<T>) => setEdition({ fiche, proposition }),
    dialogue: edition && {
      fiche: edition.fiche,
      proposition: edition.proposition,
      brouillon: brouillons.current.get(cle),
      fermer: (saisie?: Donnees) => {
        if (saisie) brouillons.current.set(cle, saisie);
        else brouillons.current.delete(cle);
        setEdition(actuelle => actuelle === edition ? undefined : actuelle);
      },
    },
  };
}

interface EditionReferenceProps {
  nature: 'personnage' | 'decor';
  fiche?: Character | Environment;
  brouillon?: Donnees;
  proposition?: Partial<Character> | Partial<Environment>;
  fermer: (saisie?: Donnees) => void;
  ajouter: (mode: 'manual' | 'ai', contenu: Partial<Character> | Partial<Environment> | { prompt: string }) => Promise<string | false | void>;
  modifier: (id: string, contenu: Partial<Character> & Partial<Environment>) => void;
  chercher: (nombre: number, indices: string) => Promise<void>;
  relire?: (id: string, nom: string) => Promise<Partial<Character>>;
  arreter?: () => void;
}

export function EditionReference({ nature, fiche, brouillon, proposition, fermer, ajouter, modifier, chercher, relire, arreter }: EditionReferenceProps) {
  const personnage = nature === 'personnage';
  const [saisie, setSaisie] = useState(() => brouillon ?? donneesInitiales(fiche && { ...fiche, ...proposition }));
  const [occupe, setOccupe] = useState(false);
  const [erreur, setErreur] = useState('');
  const mode = fiche ? 'manual' : saisie.mode;
  const modifierSaisie = (patch: Partial<Donnees>) => {
    setSaisie(prev => ({ ...prev, ...patch }));
    setErreur('');
  };
  const reprendre = () => {
    const modifie = JSON.stringify(saisie) !== JSON.stringify(donneesInitiales(fiche && { ...fiche, ...proposition }));
    fermer(modifie ? saisie : undefined);
  };
  const relecture = async () => {
    if (!fiche || !relire || !saisie.nom.trim() || occupe) return;
    setOccupe(true);
    setErreur('');
    try {
      const lu = await relire(fiche.id, saisie.nom);
      setSaisie(prev => ({
        ...prev,
        role: lu.role || prev.role, accroche: lu.shortDescription || prev.accroche,
        psychologie: lu.personality || prev.psychologie, physique: lu.physicalDescription || prev.physique,
      }));
    } catch {
      setErreur(t('Relecture du texte impossible.'));
    } finally {
      setOccupe(false);
    }
  };

  const confirmer = async () => {
    if (occupe) return;
    if (mode === 'scan') {
      if (!Number.isInteger(saisie.nombre) || saisie.nombre < 1) {
        setErreur(t('Indiquez un nombre entier positif.'));
        return;
      }
      fermer();
      await chercher(saisie.nombre, saisie.indices);
      return;
    }
    const donnees = personnage
      ? { name: saisie.nom.trim(), role: saisie.role, shortDescription: saisie.accroche, personality: saisie.psychologie,
          physicalDescription: saisie.physique, customVisualPrompt: saisie.consigneVisuelle }
      : { name: saisie.nom.trim(), type: saisie.typeLieu, description: saisie.description, mood: saisie.ambiance };
    if (mode === 'manual') {
      if (!personnage && (!donnees.name || !saisie.description.trim())) return setErreur(t('Le nom et la description sont obligatoires.'));
      if (personnage && !donnees.name) return setErreur(t('Le nom du personnage est obligatoire.'));
      if (personnage && !fiche && !saisie.physique.trim()) return setErreur(t('Le nom et la description physique sont obligatoires.'));
    }
    if (fiche) {
      // Ne pas invalider une planche si seul le texte secondaire de la fiche change.
      const changement = Object.fromEntries(Object.entries(donnees).filter(([cle, valeur]) =>
        (fiche[cle as keyof typeof fiche] ?? '') !== valeur
      ));
      if (proposition || Object.keys(changement).length) modifier(fiche.id, changement);
      fermer();
      return;
    }
    if (mode === 'ai' && !saisie.consigne.trim()) return setErreur(t('Décrivez la référence à créer.'));
    setOccupe(true);
    try {
      const ajout = await ajouter(mode, mode === 'manual' ? donnees : { prompt: saisie.consigne });
      if (ajout === false) {
        setErreur(personnage ? t('Ajout du personnage impossible.') : t('Ajout du décor impossible.'));
        return;
      }
      fermer();
    } catch {
      setErreur(personnage ? t('Ajout du personnage impossible.') : t('Ajout du décor impossible.'));
    } finally {
      setOccupe(false);
    }
  };

  // Même sélection que texteOuResume dans la fonction de génération des références.
  const resume = fiche?.promptImage?.trim();
  const description = personnage ? saisie.physique : saisie.description;
  const base = (description.length > LIMITES.prompt && resume ? resume : description).slice(0, LIMITES.prompt);
  const consigne = saisie.consigneVisuelle.trim() && saisie.consigneVisuelle.slice(0, LIMITES.prompt);
  const titre = personnage
    ? fiche ? t('Modifier le personnage') : t('Nouveau personnage')
    : fiche ? t('Modifier le décor') : t('Nouveau décor');

  return (
    <DialogueReference titre={titre} fermer={reprendre} actions={<>
      {erreur && <p role="alert" className="w-full text-sm text-amber-200">{erreur}</p>}
      <button type="button" onClick={() => fermer()} className="min-h-11 px-3 text-sm text-slate-200 hover:text-white">{t('Annuler')}</button>
      <button type="button" onClick={confirmer} disabled={occupe}
        className="action-principale min-h-11 rounded-lg bg-indigo-600 px-4 text-sm font-bold text-white disabled:opacity-60">
        {occupe && <i className="fas fa-circle-notch fa-spin mr-2" aria-hidden="true" />}
        {mode === 'scan' ? t('Lancer la recherche') : t('Confirmer')}
      </button>
    </>}>
      {brouillon && <p role="status" className="text-sm text-sky-200">{t('Saisie reprise. Confirmez pour enregistrer ou annulez pour la supprimer.')}</p>}
      {!fiche && (
        <div className="grid grid-cols-3 gap-1">
          {(['manual', 'ai', 'scan'] as const).map(choix => (
            <button type="button" key={choix} aria-pressed={mode === choix} disabled={occupe}
              className={'min-h-11 rounded-lg text-sm font-semibold ' + (mode === choix ? 'bg-indigo-600 text-white' : 'bg-white/5 text-slate-200 hover:bg-white/10')}
              onClick={() => modifierSaisie({ mode: choix })}>
              {choix === 'ai' ? t('IA rapide') : choix === 'scan' ? t('Chercher') : t('Manuel')}
            </button>
          ))}
        </div>
      )}
      {mode === 'scan' ? (
        <>
          <h3 className="font-bold">{t('Chercher dans le récit')}</h3>
          <p className="text-sm text-slate-300">{t("Indiquez ce qui manque, l'IA relit votre texte pour le trouver.")}</p>
          <label className="block text-sm">{t('Quantité')}
            <input type="number" min={1} step={1} className={classeChamp} value={saisie.nombre || ''}
              onChange={e => modifierSaisie({ nombre: Number(e.target.value) })} />
          </label>
          <label className="block text-sm">{personnage ? t('Noms / Indices') : t('Mots-clés / Type')}
            <input type="text" className={classeChamp} value={saisie.indices}
              placeholder={personnage ? t('Ex: Le frère du héros...') : t('Ex: extérieurs, forêt...')}
              onChange={e => modifierSaisie({ indices: e.target.value })} />
          </label>
        </>
      ) : mode === 'ai' ? (
        <ChampLong libelle={t('Prompt rapide')} value={saisie.consigne} rows={4} maxLength={LIMITES.prompt}
          placeholder={personnage ? t('Décrivez le personnage en quelques mots...') : t('Décrivez le lieu en quelques mots (ex: Une station spatiale abandonnée et rouillée)...')}
          onChange={e => modifierSaisie({ consigne: e.target.value })} />
      ) : (
        <>
          <label className="block text-sm font-medium">{t('Nom')}
            <input type="text" className={classeChamp} value={saisie.nom} required
              onChange={e => modifierSaisie({ nom: e.target.value })} />
          </label>
          {personnage ? (
            <>
              <ChampLong libelle={t('Rôle')} value={saisie.role} onChange={e => modifierSaisie({ role: e.target.value })} />
              <ChampLong libelle={t('Accroche')} value={saisie.accroche} onChange={e => modifierSaisie({ accroche: e.target.value })} />
              <ChampLong libelle={t('Psychologie')} value={saisie.psychologie} onChange={e => modifierSaisie({ psychologie: e.target.value })} />
              <ChampLong libelle={t('Physique')} value={saisie.physique} onChange={e => modifierSaisie({ physique: e.target.value })} />
              {fiche && relire && (
                <button type="button" className="min-h-11 px-3 rounded-lg bg-white/5 hover:bg-white/10 text-indigo-200 text-sm"
                  disabled={occupe || !saisie.nom.trim()} onClick={relecture}>
                  <i className="fas fa-sync-alt mr-2" aria-hidden="true" />{t('Re-scanner le texte pour ce perso')}
                </button>
              )}
              {occupe && arreter && <button type="button" onClick={arreter} className="min-h-11 text-sky-200 underline">{t('Arrêter la relecture')}</button>}
              <p id="aide-consigne" className="pt-4 border-t border-white/10 text-amber-100 text-sm">
                {t('Une consigne personnalisée est prioritaire. La description physique reste transmise comme contexte.')}
              </p>
              <ChampLong libelle={t("Consigne imposée à l'IA")} value={saisie.consigneVisuelle} aria-describedby="aide-consigne"
                maxLength={LIMITES.prompt} onChange={e => modifierSaisie({ consigneVisuelle: e.target.value })} />
            </>
          ) : (
            <>
              <label className="block text-sm font-medium">{t('Type')}
                <select className={classeChamp} value={saisie.typeLieu}
                  onChange={e => modifierSaisie({ typeLieu: e.target.value as Environment['type'] })}>
                  <option value="indoor">{t('Intérieur')}</option>
                  <option value="outdoor">{t('Extérieur')}</option>
                  <option value="space">{t('Espace / SF')}</option>
                  <option value="abstract">{t('Abstrait')}</option>
                </select>
              </label>
              <ChampLong libelle={t('Ambiance')} value={saisie.ambiance} onChange={e => modifierSaisie({ ambiance: e.target.value })} />
              <ChampLong libelle={t('Description')} value={saisie.description} onChange={e => modifierSaisie({ description: e.target.value })} />
            </>
          )}
          <details className="rounded-lg bg-white/5 px-3 text-sm text-slate-200">
            <summary className="cursor-pointer min-h-11 py-3 font-semibold">{t('Description transmise pour cette référence')}</summary>
            {consigne && <>
              <strong className="text-amber-200">{t('Consigne prioritaire')}</strong>
              <p className="whitespace-pre-wrap pb-3">{consigne}</p>
            </>}
            <strong>{description.length > LIMITES.prompt && resume ? t('Résumé de la description') : t('Description')}</strong>
            <p className="whitespace-pre-wrap pb-3">{base || t('Non défini')}</p>
          </details>
        </>
      )}
    </DialogueReference>
  );
}
