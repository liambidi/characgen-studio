import { useEffect, useRef, useState } from 'react';
import { archiverVersion, bilanVersion, listerVersions, oublierVersion, type ProjetEnregistre, type VersionRecit } from '../services/dataService';
import { localeCourante, t } from '../services/langue';

interface Props {
  compte?: string;
  projet?: string;
  donnees?: Omit<ProjetEnregistre, 'misAJourLe'>;
  fermer: () => void;
  restaurer: (version: VersionRecit) => Promise<void>;
}

export default function Historique({ compte, projet, donnees, fermer, restaurer }: Props) {
  const cadre = useRef<HTMLDialogElement>(null);
  const [versions, setVersions] = useState<VersionRecit[]>();
  const [nom, setNom] = useState('');
  const [supprimer, setSupprimer] = useState<string>();
  const [occupe, setOccupe] = useState(false);
  const [erreur, setErreur] = useState('');
  const [tout, setTout] = useState(false);
  useEffect(() => {
    const element = cadre.current!;
    element.showModal();
    listerVersions(compte).then(setVersions).catch(() => setErreur(t("Lecture impossible.")));
    return () => element.close();
  }, [compte]);

  const faire = async (operation: () => Promise<void>) => {
    if (occupe) return;
    setOccupe(true);
    setErreur('');
    try {
      await operation();
      setVersions(await listerVersions(compte));
      setSupprimer(undefined);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : t("Sauvegarde interrompue."));
    } finally { setOccupe(false); }
  };
  const affichees = versions?.filter(v => tout || (projet ? v.projet === projet : v.corbeille));
  return <dialog ref={cadre} aria-labelledby="titre-versions" className="historique"
    onCancel={event => { event.preventDefault(); if (!occupe) fermer(); }}>
    <header className="flex items-center justify-between gap-3">
      <h2 className="text-xl font-heading font-bold" id="titre-versions">{projet ? t("Versions du récit") : t("Corbeille")}</h2>
      <button disabled={occupe} onClick={fermer} aria-label={t("Fermer")}><i className="fas fa-xmark" /></button>
    </header>
    <div className="overflow-auto space-y-4 p-4">
      <p className="text-sm text-slate-300">{t("Les versions restent dans ce navigateur. Restaurer ouvre une copie indépendante et conserve le récit actuel.")}</p>
      {projet && donnees && <form className="flex flex-wrap gap-2" onSubmit={event => {
        event.preventDefault();
        void faire(async () => {
          await archiverVersion(compte, projet, donnees, nom.trim() || t("Version manuelle"));
          setNom('');
        });
      }}>
        <input aria-label={t("Nom de la version")} value={nom} maxLength={100} onChange={event => setNom(event.target.value)}
          placeholder={t("Nom de la version")} className="min-w-0 flex-1 basis-44 rounded-lg bg-slate-950 px-3 min-h-11" />
        <button disabled={occupe} className="action-principale">{t("Créer une version")}</button>
      </form>}
      <label className="flex items-center gap-2 min-h-11"><input type="checkbox" checked={tout} onChange={event => setTout(event.target.checked)} />
        {t("Toutes les versions de mes récits")}</label>
      {erreur && <p role="alert" className="text-red-200">{erreur}</p>}
      {affichees?.length === 0 && <p role="status">{t("Aucune version enregistrée ici.")}</p>}
      {affichees?.map(v => <article key={v.id} className="border-t border-white/15 pt-3 break-words">
        <h3 className="font-bold">{v.titre} · {v.nom}</h3>
        <p className="text-sm text-slate-300 my-1">{new Date(v.date).toLocaleString(localeCourante())} · {bilanVersion(v.scenes, v.images)}</p>
        <div className="flex flex-wrap gap-2">
          {supprimer === v.id ? <>
            <button disabled={occupe} onClick={() => setSupprimer(undefined)}>{t("Annuler")}</button>
            <button disabled={occupe} className="text-red-200" onClick={() => void faire(() => oublierVersion(compte, v.id))}>{t("Effacer définitivement cette version")}</button>
          </> : <>
            <button disabled={occupe} className="action-principale" onClick={() => void faire(() => restaurer(v))}>{t("Restaurer une copie")}</button>
            <button disabled={occupe} onClick={() => setSupprimer(v.id)}>{t("Supprimer")}</button>
          </>}
        </div>
      </article>)}
    </div>
  </dialog>;
}
