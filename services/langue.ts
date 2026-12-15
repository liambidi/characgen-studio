type Langue = 'fr' | 'en';
const CLE_LANGUE = 'characgen_langue';

function lireLangue(): Langue {
  if (typeof window === 'undefined') return 'fr';
  const parametre = new URLSearchParams(window.location.search).get('lang');
  if (parametre === 'en' || parametre === 'fr') return parametre;
  try {
    return window.localStorage.getItem(CLE_LANGUE) === 'en' ? 'en' : 'fr';
  } catch {
    return 'fr';
  }
}

let langue = lireLangue();
let langueDemandee = langue;
let anglais: Record<string, string> | undefined;
const abonnes = new Set<() => void>();

export const langueCourante = () => langue;
export const localeCourante = () => langue === 'en' ? 'en-GB' : 'fr-FR';

export function suivreLangue(abonne: () => void) {
  abonnes.add(abonne);
  return () => { abonnes.delete(abonne); };
}

export function appliquerLangueAuDocument() {
  document.documentElement.lang = langue;
  document.title = t('CharacGen Studio, du roman au livre illustré');
  document.querySelector('meta[name="description"]')?.setAttribute('content', t(
    'Importez un roman ou une nouvelle, et CharacGen Studio en extrait les personnages, les décors et les scènes, puis les illustre pour composer un livre.',
  ));
  document.querySelector('meta[property="og:description"]')?.setAttribute('content', t(
    'Du roman au livre illustré : personnages, décors et storyboard générés à partir de votre texte.',
  ));
  document.querySelector('meta[property="og:locale"]')?.setAttribute('content', langue === 'en' ? 'en_GB' : 'fr_FR');
}

export async function chargerTraductions(suivante = langue) {
  if (suivante === 'en' && !anglais) anglais = (await import('./traductions.en.ts')).anglais;
}

export async function changerLangue(suivante: Langue) {
  langueDemandee = suivante;
  if (suivante === langue) return;
  try {
    await chargerTraductions(suivante);
  } catch {
    return;
  }
  if (langueDemandee !== suivante) return;
  langue = suivante;
  try {
    window.localStorage.setItem(CLE_LANGUE, langue);
  } catch {
    // Le choix reste actif dans cet onglet si le stockage est indisponible.
  }
  const url = new URL(window.location.href);
  url.searchParams.set('lang', langue);
  window.history.replaceState(window.history.state, '', url);
  appliquerLangueAuDocument();
  for (const abonne of abonnes) abonne();
}

/** Les repères numérotés permettent de réordonner les paramètres en anglais. */
export function t(source: string, ...valeurs: unknown[]): string {
  const texte = langue === 'en' && anglais && Object.hasOwn(anglais, source) ? anglais[source] : source;
  return valeurs.length ? texte.replace(/\{(\d+)\}/g, (repere, index) =>
    Number(index) < valeurs.length ? String(valeurs[Number(index)]) : repere,
  ) : texte;
}
