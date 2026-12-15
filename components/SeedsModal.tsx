import { useEffect, useMemo, useRef, useState } from 'react';
import { memeLieu, personnageDuCasting } from '../netlify/shared/analyse';
import type { ProjetEnregistre } from '../services/dataService';
import { t } from '../services/langue';
import { seedsDuCompte, type FicheSeed, type SeedVisuelle } from '../services/seeds';

const bouton = 'min-h-11 rounded-lg border border-slate-600 px-3 text-sm hover:bg-white/10 disabled:opacity-50';
const champ = 'min-h-11 min-w-0 w-full rounded-lg border border-slate-600 bg-slate-950 px-2 text-sm text-white';
const libelleType = (type: SeedVisuelle['type']) => t({ personnage: 'Personnage', decor: 'Décor', style: 'Style' }[type]);

type Props = {
  compte: string;
  projet?: Pick<ProjetEnregistre, 'titre' | 'characters' | 'environments' | 'scenes' | 'stylePrompt' | 'styleVisuel'>;
  onAppliquer: (seed: SeedVisuelle, cible?: string) => Promise<void>;
  onRetirerStyle: () => Promise<void>;
  onFermer: () => void;
};

export default function SeedsModal({ compte, projet, onAppliquer, onRetirerStyle, onFermer }: Props) {
  const service = useMemo(() => seedsDuCompte(compte), [compte]);
  const dialogue = useRef<HTMLDialogElement>(null);
  const [fiches, setFiches] = useState<FicheSeed[] | null>(null);
  const [choixSource, setChoixSource] = useState('');
  const [selection, setSelection] = useState<{ id: string; seed: SeedVisuelle }>();
  const [cible, setCible] = useState('');
  const [supprimer, setSupprimer] = useState(false);
  const [occupe, setOccupe] = useState(false);
  const [erreur, setErreur] = useState('');
  const [message, setMessage] = useState('');

  const messageErreur = (e: unknown) => e instanceof Error && !(e instanceof TypeError)
    ? e.message : t("La bibliothèque de seeds est momentanément indisponible.");

  useEffect(() => {
    const element = dialogue.current;
    element?.showModal();
    return () => { element?.close(); };
  }, []);

  useEffect(() => {
    const arret = new AbortController();
    void service.lister(arret.signal).then(setFiches).catch(e => {
      if (!arret.signal.aborted) setErreur(messageErreur(e));
    });
    return () => { arret.abort(); };
  }, [service]);

  const executer = async (action: () => Promise<void>) => {
    setOccupe(true);
    setErreur('');
    setMessage('');
    try { await action(); }
    catch (e) { setErreur(messageErreur(e)); }
    finally { setOccupe(false); }
  };

  const sources: { id: string; nom: string; seed: SeedVisuelle }[] = [];
  if (projet) {
    for (const fiche of projet.characters) if (fiche.imageUrl) {
      sources.push({ id: `perso-${fiche.id}`, nom: fiche.name, seed: { type: 'personnage', fiche } });
    }
    for (const fiche of projet.environments) if (fiche.imageUrl) {
      sources.push({ id: `decor-${fiche.id}`, nom: fiche.name, seed: { type: 'decor', fiche } });
    }
    const style = projet.stylePrompt?.trim() || '';
    const direction = projet.styleVisuel;
    if (style || direction?.imageUrl) {
      sources.push({ id: 'style', nom: direction?.nom || projet.titre || t('Style du projet'),
        seed: { type: 'style', nom: direction?.nom || projet.titre || t('Style du projet'), prompt: style, imageUrl: direction?.imageUrl } });
    }
    for (const scene of projet.scenes) if (scene.imageUrl && scene.status === 'completed') {
      sources.push({ id: `style-${scene.id}`, nom: scene.title, seed: { type: 'style', nom: scene.title, prompt: style, imageUrl: scene.imageUrl } });
    }
  }
  const source = sources.find(item => item.id === choixSource);
  const seed = selection?.seed;
  const cibles = seed?.type === 'personnage' ? projet?.characters : seed?.type === 'decor' ? projet?.environments : undefined;
  const image = seed?.type === 'style' ? seed.imageUrl : seed?.fiche.imageUrl;
  const nom = seed?.type === 'style' ? seed.nom : seed?.fiche.name;

  return (
    <dialog ref={dialogue} aria-labelledby="titre-seeds" onCancel={event => { event.preventDefault(); if (!occupe) onFermer(); }}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-xl overflow-auto rounded-2xl border border-slate-600 bg-surface p-4 text-slate-200 shadow-2xl backdrop:bg-black/80 sm:p-6">
      <header className="mb-4 flex items-center justify-between gap-3">
        <h2 id="titre-seeds" className="text-xl font-heading font-bold text-white">{t('Seeds visuelles')}</h2>
        <button type="button" className={bouton} disabled={occupe} onClick={onFermer}>{t('Fermer')}</button>
      </header>
      {sources.length > 0 && (
        <form className="mb-5 space-y-3 rounded-xl border border-slate-600 p-3" onSubmit={event => {
          event.preventDefault();
          if (!source || occupe) return;
          void executer(async () => {
            const fiche = await service.enregistrer(source.seed);
            setFiches(liste => [fiche, ...(liste ?? []).filter(item => item.id !== fiche.id)]);
            setMessage(t('« {0} » est disponible dans le compte.', fiche.nom));
          });
        }}>
          <label className="block space-y-2">
            <span className="block text-sm font-semibold text-white">{t('Enregistrer depuis ce projet')}</span>
            <select className={champ} value={choixSource} onChange={event => setChoixSource(event.target.value)} disabled={occupe}>
              <option value="">{t('Choisir une référence')}</option>
              {sources.map(item => <option key={item.id} value={item.id}>{libelleType(item.seed.type)} · {item.nom}</option>)}
            </select>
          </label>
          <button type="submit" className={bouton} disabled={occupe || !source}>{t('Enregistrer la seed')}</button>
        </form>
      )}
      {projet?.styleVisuel && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2 text-sm">
          <p>{t('Style actif · {0}', projet.styleVisuel.nom)}</p>
          <button type="button" className={bouton} disabled={occupe} onClick={() => void executer(onRetirerStyle)}>{t('Détacher la seed de style')}</button>
        </div>
      )}
      {fiches?.length ? (
        <label className="block space-y-2">
          <span className="block text-sm font-semibold text-white">{t('Bibliothèque du compte')}</span>
          <select className={champ} value={selection?.id || ''} disabled={occupe} onChange={event => {
            const id = event.target.value;
            setSelection(undefined);
            setSupprimer(false);
            if (!id) return;
            void executer(async () => {
              const seed = await service.lire(id);
              setSelection({ id, seed });
              setCible(seed.type === 'personnage' ? personnageDuCasting(seed.fiche.name, projet?.characters ?? [])?.id ?? ''
                : seed.type === 'decor' ? projet?.environments.find(item => memeLieu(item.name, seed.fiche.name))?.id ?? '' : '');
            });
          }}>
            <option value="">{t('Choisir une référence')}</option>
            {fiches.map(fiche => <option key={fiche.id} value={fiche.id}>{libelleType(fiche.type)} · {fiche.nom}</option>)}
          </select>
        </label>
      ) : fiches ? <p className="text-sm text-slate-300">{t('Aucune seed enregistrée. Ouvre un projet illustré pour en enregistrer une.')}</p>
        : !erreur && <p role="status" className="text-sm">{t('Chargement de la bibliothèque…')}</p>}
      {selection && seed && (
        <div className="mt-4 space-y-3 rounded-xl border border-slate-600 p-3">
          {image && <img className="mx-auto max-h-48 max-w-full rounded-lg object-contain" src={image} alt={nom} />}
          {seed.type === 'style' && seed.prompt && <p className="line-clamp-4 break-words text-sm">{seed.prompt}</p>}
          {projet && cibles && (
            <label className="block space-y-2">
              <span className="block text-sm font-semibold text-white">{t('Fiche du projet')}</span>
              <select className={champ} value={cible} onChange={event => setCible(event.target.value)} disabled={occupe}>
                <option value="">{t('Créer une fiche · {0}', nom)}</option>
                {cibles.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
          )}
          <div className="flex flex-wrap gap-2">
            {projet && <button type="button" disabled={occupe} className="min-h-11 rounded-lg bg-sky-300 px-3 text-sm font-semibold text-slate-950 disabled:opacity-50"
              onClick={() => void executer(async () => {
                await onAppliquer(seed, cible || undefined);
                setMessage(t('« {0} » est appliquée à ce projet.', nom));
              })}>
              {seed.type === 'style' ? t('Appliquer le style') : cible ? t('Remplacer l’image de référence') : t('Ajouter au projet')}
            </button>}
            {!supprimer && <button type="button" className={bouton} disabled={occupe} onClick={() => setSupprimer(true)}>{t('Retirer de la bibliothèque')}</button>}
          </div>
          {supprimer && <div className="space-y-2 text-sm">
            <p>{t('Retirer « {0} » de la bibliothèque du compte ?', nom)}</p>
            <button type="button" className={bouton} disabled={occupe} onClick={() => void executer(async () => {
              await service.supprimer(selection.id);
              setFiches(liste => liste?.filter(item => item.id !== selection.id) ?? []);
              setSelection(undefined);
              setSupprimer(false);
              setMessage(t('Seed retirée de la bibliothèque.'));
            })}>{t('Confirmer le retrait')}</button>{' '}
            <button type="button" className={bouton} disabled={occupe} onClick={() => setSupprimer(false)}>{t('Annuler')}</button>
          </div>}
        </div>
      )}
      {erreur && <p className="mt-3 text-sm text-rose-200" role="alert">{erreur}</p>}
      {message && <p className="mt-3 text-sm text-emerald-200" role="status">{message}</p>}
    </dialog>
  );
}
