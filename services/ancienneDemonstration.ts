import type { ProjetEnregistre } from './dataService';

export const TITRE_ANCIENNE_DEMO = 'La maison de la douane, projet de démonstration';

// Empreintes du contenu livré dans les éditions publiques de l'ancien exemple.
// Les images pouvaient arriver progressivement pendant le rejeu.
const textes = ['192ab2401b2ba0f802f3c1f5', 'dedd8940e3b0d9f570083b26'];
const personnages = ['4cc4d40388adbf67d79e7179'];
const decors = ['19088259fcd89113303b9969'];
const scenes = ['5be56f7646a4446bcf0c5be5', 'df5cc6f45439b6f18a60fa17'];
const imagesPersonnages = [
  '46f755a4595db6c8f487ef67', 'e148f2df682151118a5fe955', '85eccd493e96124b647ad819',
  '824384a9df8e07977b4442ad', '9e81ade12873dd6cf3907807', '81718ad4b4f8632eead9acb5',
];
const imagesDecors = [
  'e3dd50d24b2d2b2e0f902cb9', '31514c181506334248a69034', '774689af7cfacb480afdca8b', '109d23d28290d471be46622b',
];
const imagesScenes = [
  '56cd7bdfcfa25b05fb6ea304', '9f36d5fabbf427adceb7b1d5', '869821d46a97e6c06fcc327d', 'dba8ba014769638072484e46',
  '29004e8d2230744b911a8191', '5128acbeb220e978b4ea9841', '1ac946896a300854539e4d0b', '60763ea8918596995e361505',
];

const empreinte = async (contenu: Uint8Array<ArrayBuffer>) => {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', contenu));
  return Array.from(digest.subarray(0, 12), octet => octet.toString(16).padStart(2, '0')).join('');
};

const empreinteDonnees = (donnees: unknown) => empreinte(new TextEncoder().encode(JSON.stringify(donnees,
  (_cle, valeur) => valeur && typeof valeur === 'object' && !Array.isArray(valeur)
    ? Object.fromEntries(Object.keys(valeur).sort().map(cle => [cle, valeur[cle]]))
    : valeur,
)));

const correspond = async (
  elements: ReadonlyArray<{ imageUrl?: string; status: string }>,
  empreintesDonnees: string[],
  empreintesImages: string[],
) => {
  if (!elements.length) return true;
  const donnees = elements.map(({ status, imageUrl, ...contenu }) => contenu);
  if (!empreintesDonnees.includes(await empreinteDonnees(donnees))) return false;
  const images = await Promise.all(elements.map(async ({ imageUrl, status }, index) => {
    if (!imageUrl) return status === 'pending' || status === 'generating';
    const base64 = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(imageUrl)?.[1];
    if (!base64 || status !== 'completed') return false;
    return await empreinte(Uint8Array.from(atob(base64), caractere => caractere.charCodeAt(0))) === empreintesImages[index];
  }));
  return images.every(Boolean);
};

export async function estAncienneDemonstration(projet: ProjetEnregistre | null) {
  if (!projet || projet.titre !== TITRE_ANCIENNE_DEMO || (projet.resolution && projet.resolution !== '2K')
    || projet.styleVisuel || projet.perimetrePdf || projet.suiviInventaire || projet.nombreScenesDemande
    || projet.decoupagePrecedent || projet.propositionDecoupage || projet.propositionsScanner?.length
    || projet.premierDecoupageIncomplet || projet.analyseAppliquee || projet.decoupageSuivi || projet.relecturePersonnage) return false;
  if (!textes.includes(await empreinteDonnees([projet.fullText, projet.stylePrompt]))) return false;

  const groupes = await Promise.all([
    correspond(projet.characters, personnages, imagesPersonnages),
    correspond(projet.environments, decors, imagesDecors),
    correspond(projet.scenes, scenes, imagesScenes),
  ]);
  return groupes.every(Boolean);
}

/** Une copie modifiée ou indisponible reste dans la liste. Aucune écriture de stockage. */
export async function masquerAncienneDemonstration<T extends { id: string; titre: string }>(
  fiches: T[], charger: (id: string) => Promise<ProjetEnregistre | null>,
): Promise<T[]> {
  const anciennes = await Promise.all(fiches.map(fiche => fiche.titre === TITRE_ANCIENNE_DEMO
    ? charger(fiche.id).then(estAncienneDemonstration).catch(() => false)
    : false));
  return fiches.filter((_fiche, index) => !anciennes[index]);
}
