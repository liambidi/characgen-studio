export const LARGEUR_PAGE = 480;
export const HAUTEUR_PAGE = 720;
const LARGEUR_TEXTE = 388;
const HAUTEUR_TEXTE = 596;
const TAILLE_MINIMALE = 16;

/** Avance toujours, favorise la fin d'un paragraphe ou d'une phrase et évite les suites de deux lignes. */
export function repartirLignes(lignes: string[], ouverture: number, suite: number): string[][] {
  const pages: string[][] = [];
  for (let debut = 0; debut < lignes.length;) {
    const place = Math.max(1, pages.length ? suite : ouverture);
    const restant = lignes.length - debut;
    let fin = debut + Math.min(place, restant);
    if (restant > place && place >= 8) {
      fin = Math.min(fin, lignes.length - Math.min(4, restant));
      const limite = Math.max(debut + 4, fin - 4);
      for (let apres = fin; apres > limite; apres--) {
        if (/[.!?…][»”"’')\]]*\s*$/u.test(lignes[apres - 1]) || /\n\s*\n/u.test(lignes[apres - 1])) {
          fin = apres;
          break;
        }
      }
    }
    pages.push(lignes.slice(debut, fin));
    debut = fin;
  }
  return pages.length ? pages : [[]];
}

type Mesurer = (texte: string, taille: number) => number;
export const estimerMesure: Mesurer = (texte, taille) => Array.from(texte).reduce((total, lettre) =>
  total + (/\s/u.test(lettre) ? 0.30 : /[ilI.,'’]/u.test(lettre) ? 0.31 : /[MW@]/u.test(lettre) ? 0.90 : 0.59), 0) * taille;

/** Conserve les espaces et les retours du manuscrit lors de la composition. */
function lignesDe(texte: string, taille: number, mesurer: Mesurer): string[] {
  const lignes: string[] = [];
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  let ligne = '';
  for (const bloc of texte.match(/[^\s]+|[^\S\n]+|\n/g) ?? []) {
    if (bloc === '\n') {
      lignes.push(ligne + bloc);
      ligne = '';
    } else if (bloc.trim() && mesurer(ligne + bloc, taille) > LARGEUR_TEXTE) {
      if (ligne) lignes.push(ligne);
      ligne = '';
      if (mesurer(bloc, taille) <= LARGEUR_TEXTE) ligne = bloc;
      else for (const { segment } of segmenter.segment(bloc)) {
        if (ligne && mesurer(ligne + segment, taille) > LARGEUR_TEXTE) {
          lignes.push(ligne);
          ligne = '';
        }
        ligne += segment;
      }
    } else ligne += bloc;
  }
  if (ligne) lignes.push(ligne);
  return lignes;
}

export type PaginationNumerique = ReturnType<typeof paginerNumerique>;
export function paginerNumerique(titre: string, lieu: string, texte: string, mesurer = estimerMesure) {
  let tailleTitre = 36;
  let entete = lignesDe(titre, tailleTitre, mesurer);
  while (entete.length > 3 && tailleTitre > 22) entete = lignesDe(titre, --tailleTitre, mesurer);
  const titreLong = entete.length > 9;
  const contexte = lignesDe(lieu, 15, mesurer);
  const lignesLieu = contexte.slice(0, 3);
  const titreAffiche = titreLong ? entete.slice(0, 8).concat('…') : entete;
  const hauteurEntete = (lignesLieu.length ? lignesLieu.length * 22 + 10 : 0)
    + titreAffiche.length * Math.ceil(tailleTitre * 1.16) + 22;
  let taille = 23;
  const courant = texte.replace(/\r\n?/g, '\n');
  let corps = lignesDe(courant, taille, mesurer);
  let pas = Math.ceil(taille * 1.38);
  while (corps.length * pas > HAUTEUR_TEXTE - hauteurEntete && taille > TAILLE_MINIMALE) {
    corps = lignesDe(courant, --taille, mesurer);
    pas = Math.ceil(taille * 1.30);
  }
  return {
    titre: titreAffiche, tailleTitre, contexte: lignesLieu, taille, pas, corps,
    tientSurUnePage: corps.length * pas + hauteurEntete <= HAUTEUR_TEXTE,
  };
}

export function contenuPageNumerique(page: PaginationNumerique, titre: string, folio: number, echapper: (texte: string) => string) {
  const lignes = (contenu: string[]) => contenu.map(ligne => `<span>${echapper(ligne.replace(/\n$/, ''))}${ligne.endsWith('\n') ? '&#10;' : ''}</span>`).join('');
  return `<div class="texte">
    ${page.contexte.length ? `<p class="lieu">${lignes(page.contexte)}</p>` : ''}
    <h2 style="--taille:${page.tailleTitre};--pas:${Math.ceil(page.tailleTitre * 1.16)}" aria-label="${echapper(titre)}">${lignes(page.titre)}</h2>
    <p class="recit" style="--taille:${page.taille};--pas:${page.pas}">${lignes(page.corps)}</p>
  </div><span class="folio" aria-hidden="true">${folio}</span>`;
}

/** Les mêmes coordonnées relatives en HTML autonome et en EPUB. */
export const STYLE_PAGE_NUMERIQUE = `
  .page { position: relative; background: #fffcf5; color: #233531; }
  .page-image { margin: 0; overflow: hidden; background: #e9e1d6; }
  .page-image img { display: block; width: 100%; height: 100%; object-fit: cover; }
  .planche-manquante { display: grid; place-items: center; text-align: center; font-size: 1rem; }
  .texte { position: absolute; inset: 9% 9% 8%; }
  .texte h2, .texte p { margin: 0; font-weight: normal; }
  .texte h2 { font-size: calc(var(--u) * var(--taille)); line-height: calc(var(--u) * var(--pas)); margin-bottom: calc(var(--u) * 16); }
  .texte .lieu { font-size: calc(var(--u) * 15); line-height: calc(var(--u) * 22); color: #79472f; margin-bottom: calc(var(--u) * 10); }
  .texte h2 span, .texte .lieu span, .recit span { display: block; white-space: pre; }
  .texte h2 span, .recit span { min-height: calc(var(--u) * var(--pas)); }
  .texte .lieu span { min-height: calc(var(--u) * 22); }
  .recit { font-size: calc(var(--u) * var(--taille)); line-height: calc(var(--u) * var(--pas)); color: #342a24; }
  .folio { position: absolute; right: 9%; bottom: 3%; font-size: calc(var(--u) * 13); color: #79472f; }
`;
