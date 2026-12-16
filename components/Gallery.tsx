import { DialogueReference } from './DialogueReference';
import { OngletsGalerie } from './FichesReference';
import React, { useState } from 'react';
import { Character, Environment, LIBELLE_TYPE_DECOR } from '../types';
import { exportAssetsToZip, detailImage } from '../services/dataService';
import { notifier, notifierErreur } from '../services/notifications';
import BarreVue, { useCollectionFiltree, useReglagesVue } from './BarreVue';
import VueCompacte, { focaliserFiche, type LigneCompacte } from './VueCompacte';
import { ancre } from '../services/vue';
import { t } from '../services/langue';

interface GalleryProps {
  characters: Character[];
  environments?: Environment[];
  titre?: string;
  scenesExistantes: boolean;
  onNextStep: () => void;
  onRetry: (id: string, type: 'char' | 'env') => void;
  onEditImage?: (id: string, type: 'char' | 'env') => void;
  onStop?: () => void;
  isGenerating: boolean;
}

const Gallery: React.FC<GalleryProps> = ({
  characters: casting, environments: lieux = [], titre = '', scenesExistantes, onNextStep, onRetry, onEditImage, onStop, isGenerating
}) => {
  const characters = casting.filter(c => c.inclureIllustration !== false);
  const environments = lieux.filter(e => e.inclureIllustration !== false);
  const exclus = casting.length + lieux.length - characters.length - environments.length;
  const [roleOuvert, setRoleOuvert] = useState<string | null>(null);
  const [action, setAction] = useState<{ item: Character | Environment; type: 'char' | 'env'; confirmer: boolean } | null>(null);
  const [selectedImage, setSelectedImage] = useState<{ url: string; nom: string } | null>(null);
  const [activeTab, setActiveTab] = useState<'chars' | 'envs'>(characters.length === 0 && environments.length > 0 ? 'envs' : 'chars');
  const [isZipping, setIsZipping] = useState(false);
  const [erreurOuverte, setErreurOuverte] = useState<string | null>(null);

  const downloadImage = (url: string, name: string) => {
    if (!url) return;
    // L'extension suit le type réel de l'image, qui n'est pas toujours du PNG.
    const { extension } = detailImage(url);
    const link = document.createElement('a');
    link.href = url;
    link.download = `CharacGen_${name.replace(/\s+/g, '_')}.${extension}`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleDownloadAll = async () => {
      setIsZipping(true);
      try {
        await exportAssetsToZip(characters, environments, [], titre);
        notifier(t("Images téléchargées."));
      } catch (e) {
        notifierErreur(t("Téléchargement impossible."), e);
      } finally {
        setIsZipping(false);
      }
  };

  const allCompleted = !isGenerating &&
    characters.every(c => c.status === 'completed' || c.status === 'error') &&
    environments.every(e => e.status === 'completed' || e.status === 'error');
  const anyImages = characters.some(c => c.imageUrl) || environments.some(e => e.imageUrl);

  const tousLesItems: (Character | Environment)[] = activeTab === 'chars' ? characters : environments;

  /*
   * La galerie est l'ecran ou les images arrivent une par une : la recherche y
   * sert moins que le filtre d'etat, qui repond a « qu'est-ce qui a rate » sans
   * avoir a chercher un carre ambre au milieu de quarante vignettes.
   */
  const vue = useReglagesVue('galerie');
  const { visibles: currentItems, comptes } = useCollectionFiltree(
    tousLesItems,
    vue.recherche,
    vue.etat,
    (item: any) => [
      item.name,
      item.role,
      item.type ? t(LIBELLE_TYPE_DECOR[item.type as Environment['type']] || item.type) : undefined,
      item.shortDescription,
      item.description,
    ],
  );

  const ouvrirActions = (item: Character | Environment, confirmer = false) => {
    setAction({ item, type: activeTab === 'chars' ? 'char' : 'env', confirmer });
  };

  const lignes: LigneCompacte[] = currentItems.map((item: any) => ({
    id: item.id,
    nom: item.name,
    sousTitre: activeTab === 'chars'
      ? item.role
      : t(LIBELLE_TYPE_DECOR[item.type as Environment['type']] || item.type),
    vignette: item.imageUrl,
    statut: item.status,
    detail: item.status === 'error' ? item.errorMessage : undefined,
    etiquettes: item.status === 'error' ? [{ texte: t('a relancer'), ton: 'alerte' as const }] : [],
    actions: (
      <>
        {item.imageUrl && (
          <button type="button" className="size-11 rounded-lg text-slate-200 hover:bg-white/10"
            onClick={() => setSelectedImage({ url: item.imageUrl, nom: item.name })}
            aria-label={t("Agrandir l'image de {0}", item.name)}>
            <i className="fas fa-magnifying-glass-plus" aria-hidden="true" />
          </button>
        )}
        <button type="button" className="size-11 rounded-lg text-slate-200 hover:bg-white/10"
          onClick={() => ouvrirActions(item, !item.imageUrl)} aria-label={t('Actions pour {0}', item.name)}
          disabled={!item.imageUrl && (isGenerating || item.status === 'generating')}>
          <i className="fas fa-ellipsis" aria-hidden="true" />
        </button>
      </>
    ),
  }));

  /** La regle unique de l'application : un clic ramene a la carte, et la designe. */
  const ouvrirElement = (id: string) => {
    vue.setDensite('cartes');
    focaliserFiche('asset', id);
  };

  // Progression réelle, pour ne pas laisser l'utilisateur devant une attente aveugle.
  const total = characters.length + environments.length;
  const faits = characters.filter(c => c.status === 'completed' || c.status === 'error').length
              + environments.filter(e => e.status === 'completed' || e.status === 'error').length;
  const enErreur = characters.filter(c => c.status === 'error').length + environments.filter(e => e.status === 'error').length;

  return (
    <div className="collection w-full space-y-8 animate-fade-in pb-20">

      <div className="actions-images flex flex-col md:flex-row justify-between md:items-end gap-6 pb-6 border-b border-white/5">
        <div>
          <h2 className="text-3xl font-heading font-bold text-white mb-2">{t("Galerie de production")}</h2>
          <p className="text-slate-300 max-w-xl">
            {isGenerating
              ? t("Génération en cours, {0} sur {1} terminées.", faits, total)
              : t('Références illustrées · {0} sur {1}', faits - enErreur, total)}
          </p>
          {exclus > 0 && (
            <p className="mt-1 text-sm text-slate-300">
              {exclus === 1
                ? t('Une fiche est conservée en dehors de cette galerie.')
                : t('Hors de cette galerie · {0} fiches conservées dans Personnages et Décors.', exclus)}
            </p>
          )}

          {isGenerating && (
            <div className="mt-4 max-w-md">
              <div className="h-1.5 bg-white/10 rounded-full overflow-hidden">
                <div className="h-full bg-primary rounded-full transition-all duration-500" style={{ width: `${total > 0 ? (faits / total) * 100 : 0}%` }}></div>
              </div>
            </div>
          )}

          {!isGenerating && enErreur > 0 && (
            <p className="text-amber-300 text-sm mt-3">
              <i className="fas fa-triangle-exclamation mr-2" aria-hidden="true"></i>
              {t("Échecs de génération · {0}. Consultez les détails sur les cartes.", enErreur)}
            </p>
          )}
        </div>

        <div className="flex flex-wrap gap-3">
          {isGenerating && onStop && (
            <button
              onClick={onStop}
              className="px-5 py-2.5 min-h-[44px] bg-red-500/15 border border-red-500/30 hover:bg-red-500/25 text-red-300 rounded-xl transition text-sm font-bold flex items-center gap-2"
            >
              <i className="fas fa-stop" aria-hidden="true"></i>{" " + t("Arrêter")}
            </button>
          )}

          {anyImages && (
              <button
                onClick={handleDownloadAll}
                disabled={isZipping || isGenerating}
                className="px-5 py-2.5 min-h-[44px] bg-surface border border-white/10 hover:bg-white/5 text-emerald-300 rounded-xl transition text-sm font-medium disabled:opacity-50"
              >
                 {isZipping
                    ? <i className="fas fa-spinner fa-spin mr-2" aria-hidden="true"></i>
                    : <i className="fas fa-file-zipper mr-2" aria-hidden="true"></i>}
                 {t("Tout télécharger")}
              </button>
          )}

          {allCompleted && (
            <button
              onClick={onNextStep}
              className="suite-originale action-principale px-5 py-2.5 min-h-11 bg-indigo-600 text-white rounded-xl text-sm font-bold flex items-center gap-2"
            >
              {scenesExistantes ? t('Revoir les scènes') : t('Découper le récit en scènes')}<i className="fas fa-arrow-right" aria-hidden="true"></i>
            </button>
          )}
        </div>
      </div>

      <OngletsGalerie activeTab={activeTab} setActiveTab={onglet => {
        if (onglet !== activeTab) {
          vue.setRecherche('');
          vue.setEtat('tous');
          setErreurOuverte(null);
          setActiveTab(onglet);
        }
      }} characters={characters} environments={environments} />

      {/* Recherche, filtre d'état et densité. Voir components/BarreVue.tsx. */}
      <BarreVue
        recherche={vue.recherche}
        onRecherche={vue.setRecherche}
        etat={vue.etat}
        onEtat={vue.setEtat}
        densite={vue.densite}
        onDensite={vue.setDensite}
        comptes={comptes}
        visibles={currentItems.length}
        nom={activeTab === 'chars' ? t('personnage') : t("décor")}
        exemple={activeTab === 'chars' ? t("Chercher un nom, un rôle") : t("Chercher un lieu, une ambiance")}
        planchesPossibles={tousLesItems.some((e) => Boolean(e.imageUrl))}
      />

      {tousLesItems.length === 0 ? (
        <p className="text-slate-400 text-center py-16">
          {activeTab === 'chars' ? t("Aucun personnage inclus dans cette galerie.") : t("Aucun décor inclus dans cette galerie.")}
        </p>
      ) : vue.densite !== 'cartes' ? (
        <VueCompacte
          lignes={lignes}
          densite={vue.densite}
          onOuvrir={ouvrirElement}
          ratioImage={activeTab === 'envs' ? '16 / 9' : '3 / 2'}
          vide={t("Rien ne correspond à cette recherche.")}
        />
      ) : currentItems.length === 0 ? (
        <p className="text-slate-400 text-center py-16">{t("Rien ne correspond à cette recherche.")}</p>
      ) : (
      <div className="planches-ref grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-5">
        {currentItems.map((item: any) => (
          <div
            key={item.id}
            id={ancre('asset', item.id)}
            className={`group bg-surface-highlight/30 border border-white/5 rounded-2xl overflow-hidden shadow-lg transition-all duration-500 hover:shadow-2xl hover:border-white/10
              ${item.status === 'generating' ? 'ring-1 ring-primary/50' : ''}`}
          >
            {item.imageUrl && (
              <img src={item.imageUrl}
                alt={activeTab === 'chars' ? t("Fiche du personnage {0}", item.name) : t("Décor {0}", item.name)}
                loading="lazy"
                className={'w-full object-contain bg-dark ' + (activeTab === 'chars' ? 'aspect-[3/2]' : 'aspect-video')} />
            )}
            <div className="p-4 space-y-3 [overflow-wrap:anywhere]">
              <div>
                <h3 className="font-heading font-bold text-white text-lg">{item.name}</h3>
                <p className="text-sm leading-relaxed text-slate-200">
                  {activeTab === 'chars'
                    ? item.role?.length > 120 && roleOuvert !== item.id ? item.role.slice(0, 120).trimEnd() + '…' : item.role
                    : t(LIBELLE_TYPE_DECOR[item.type as Environment['type']] || item.type)}
                </p>
                {activeTab === 'chars' && item.role?.length > 120 && (
                  <button type="button" className="min-h-11 text-sm text-indigo-200 underline underline-offset-2"
                    aria-expanded={roleOuvert === item.id} onClick={() => setRoleOuvert(roleOuvert === item.id ? null : item.id)}>
                    {roleOuvert === item.id ? t('Réduire le rôle') : t('Lire le rôle complet')}
                  </button>
                )}
              </div>
              {item.status === 'generating' && (
                <p role="status" className="text-indigo-200 text-sm">
                  <i className="fas fa-circle-notch fa-spin mr-2" aria-hidden="true" />{t('Génération...')}
                </p>
              )}
              {item.status === 'pending' && <p className="text-sm text-slate-300">{t('En attente')}</p>}
              {item.status === 'error' && (
                <div className="text-sm">
                  <p className="text-amber-200 font-semibold">{t('Génération impossible')}</p>
                  {item.errorMessage && <>
                    <button className="min-h-11 text-slate-200 underline" aria-expanded={erreurOuverte === item.id}
                      onClick={() => setErreurOuverte(erreurOuverte === item.id ? null : item.id)}>
                      {erreurOuverte === item.id ? t('Masquer la raison') : t('Pourquoi ?')}
                    </button>
                    {erreurOuverte === item.id && <p className="text-slate-200">{item.errorMessage}</p>}
                  </>}
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                {item.imageUrl ? (
                  <>
                    <button type="button" className="agrandir-ref min-h-11 flex-1 px-2 rounded-lg text-sm text-white bg-white/10 hover:bg-white/20"
                      onClick={() => setSelectedImage({ url: item.imageUrl, nom: item.name })}
                      aria-label={t("Agrandir l'image de {0}", item.name)}>
                      <i className="fas fa-expand mr-2" aria-hidden="true" /><span>{t('Agrandir')}</span>
                    </button>
                    <button type="button" className="min-h-11 flex-1 px-2 rounded-lg text-sm text-slate-100 border border-white/20 hover:bg-white/10"
                      onClick={() => ouvrirActions(item)} aria-label={t('Actions pour {0}', item.name)}>
                      <i className="fas fa-ellipsis mr-2" aria-hidden="true" />{t('Actions')}
                    </button>
                  </>
                ) : !isGenerating && item.status !== 'generating' && (
                  <button type="button" onClick={() => ouvrirActions(item, true)} className="min-h-11 px-4 rounded-lg text-sm text-indigo-100 bg-indigo-500/20 hover:bg-indigo-500/30">
                    {item.status === 'error' ? t('Réessayer') : t('Générer cette image')}
                  </button>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
      )}

      {selectedImage && (
        <DialogueReference titre={t("Image agrandie : {0}", selectedImage.nom)} fermer={() => setSelectedImage(null)} enfantsLarges>
          <img src={selectedImage.url} alt={selectedImage.nom} className="mx-auto max-w-full max-h-[75dvh] object-contain" />
        </DialogueReference>
      )}
      {action && (
        <DialogueReference key={action.confirmer ? 'confirmation' : 'actions'} titre={t('Actions pour {0}', action.item.name)} fermer={() => setAction(null)}
          actions={action.confirmer && <>
            <button type="button" className="min-h-11 px-3 text-sm text-slate-200" onClick={() => setAction(null)}>{t('Annuler')}</button>
            <button type="button" className="min-h-11 px-4 rounded-lg text-sm text-white bg-indigo-600"
              disabled={isGenerating || action.item.status === 'generating'} onClick={() => {
                setAction(null);
                onRetry(action.item.id, action.type);
              }}>{t('Confirmer')}</button>
          </>}>
          {action.confirmer ? (
            <p className="text-base leading-relaxed">
              {action.item.imageUrl
                ? t('Régénérer cette référence remplace son image si la demande réussit. Les planches existantes restent inchangées.')
                : t('Créer uniquement cette référence, sans modifier les autres images.')}
              {' '}{t('Une demande sera envoyée au fournisseur IA. Des frais peuvent s’appliquer.')}
            </p>
          ) : (
            <div className="flex flex-col gap-3">
              {action.item.imageUrl && (
                <button type="button" onClick={() => downloadImage(action.item.imageUrl!, action.item.name)}
                  className="min-h-11 px-3 rounded-lg bg-white/10 text-left text-white hover:bg-white/20">
                  <i className="fas fa-download mr-3" aria-hidden="true" />{t("Télécharger l'image de {0}", action.item.name)}
                </button>
              )}
              {onEditImage && (
                <button type="button" disabled={isGenerating || action.item.status === 'generating'}
                  className="min-h-11 px-3 rounded-lg bg-white/10 text-left text-white hover:bg-white/20 disabled:opacity-60"
                  onClick={() => { setAction(null); onEditImage(action.item.id, action.type); }}>
                  <i className="fas fa-wand-magic-sparkles mr-3" aria-hidden="true" />{t("Retoucher l'image de {0} avec l'IA", action.item.name)}
                </button>
              )}
              <div className="border-t border-white/15 pt-3">
                <button type="button" className="w-full min-h-11 px-3 rounded-lg text-left text-amber-100 hover:bg-white/10 disabled:opacity-60"
                  disabled={isGenerating || action.item.status === 'generating'} onClick={() => setAction({ ...action, confirmer: true })}>
                  <i className="fas fa-rotate-right mr-3" aria-hidden="true" />{t("Régénérer l'image de {0}", action.item.name)}
                </button>
              </div>
            </div>
          )}
        </DialogueReference>
      )}
    </div>
  );
};

export default Gallery;
