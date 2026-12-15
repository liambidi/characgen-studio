/**
 * Les sorties du livre fini : PDF, Web, EPUB.
 *
 * Depuis le 2026-12-10, le livre n'a plus qu'un format, 16 x 24 cm, et ses
 * illustrations sont toutes en 2:3. Ce qui se choisit encore, c'est la forme du
 * livre une fois fini, selon ce qu'on veut en faire :
 *
 * - PDF : des pages de 16 x 24 cm, avec l'illustration et le texte en vis-à-vis ;
 * - Web : un HTML autonome ou un ZIP avec les images séparées ;
 * - EPUB : pour une liseuse, le texte s'adapte a la taille de l'ecran.
 *
 * Ces fonctions vivaient dans `components/BookViewer.tsx`, melees aux boutons.
 * Elles en sont sorties pour que l'ecran ne garde que l'affichage. Elles ne
 * notifient rien et laissent remonter leurs erreurs : c'est l'ecran qui dit a
 * l'utilisateur ce qui s'est passe.
 *
 * Les bibliotheques (jsPDF, JSZip, file-saver) sont chargees seulement au
 * moment de l'export : elles pesent lourd et n'ont aucune raison de ralentir le
 * premier affichage.
 */

import type { Scene } from '../types';
import { detailImage } from './images.ts';
import { FORMAT_LIVRE } from './formats.ts';
import { construireEpub, remplirArchiveEpub } from './epub.ts';
import type { PlancheEpub } from './epub.ts';
import { langueCourante, t } from './langue.ts';
import { sceneARevoirPourLivre } from './validationIllustration.ts';
import { contenuPageNumerique, estimerMesure, paginerNumerique, repartirLignes, STYLE_PAGE_NUMERIQUE, type PaginationNumerique } from './pagesLivre.ts';

/** Dimensions reelles d'une image encodee, necessaires pour la placer sans la deformer. */
const mesurerImage = (url: string): Promise<{ largeur: number; hauteur: number }> =>
  new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ largeur: img.naturalWidth, hauteur: img.naturalHeight });
    img.onerror = () => resolve({ largeur: 1024, hauteur: 1536 });
    img.src = url;
  });

/**
 * Correspondance entre l'extension reelle d'une image et le nom que jsPDF attend.
 * Tout ce qui n'est pas liste retombe sur PNG.
 */
const FORMATS_JSPDF: Record<string, string> = {
  jpg: 'JPEG',
  jpeg: 'JPEG',
  png: 'PNG',
  webp: 'WEBP',
};

/** Garde les alphabets et accents dans un nom compatible avec les systèmes de fichiers. */
const nomDeFichier = (titre: string): string =>
  (Array.from(titre.normalize('NFC').replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, '').trim().replace(/\s+/g, '_')).slice(0, 60).join('') || t("Livre"))
    .replace(/^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i, '$&_');

/** Le titre affiche, jamais vide. */
const titreDuLivre = (titre: string): string => titre.trim() || t("Sans titre");

/** Le texte d'une planche : le passage du recit, ou a defaut la description. */
const texteDe = (scene: Scene): string => scene.originalTextExcerpt?.trim() || scene.description || '';

export const aUnePlanche = (scene: Scene): boolean => scene.status === 'completed' && Boolean(scene.imageUrl);

export const exportEstVersionTravail = (scenes: Scene[]): boolean =>
  scenes.some(scene => !aUnePlanche(scene) || sceneARevoirPourLivre(scene));

const preparerExport = (scenes: Scene[], partiel: boolean, sourceIncomplete: boolean) => {
  const incluses = partiel
    ? scenes.filter(aUnePlanche)
    : scenes.map(scene => aUnePlanche(scene) ? scene : { ...scene, imageUrl: undefined });
  const mentionPartielle = sourceIncomplete
    ? t("Export partiel · sélection du manuscrit")
    : incluses.length < scenes.length
    ? t("Export partiel · {0} {1} sur {2}", incluses.length, incluses.length === 1 ? t("scène illustrée") : t("scènes illustrées"), scenes.length)
    : '';
  const mentionTravail = incluses.some(scene => !aUnePlanche(scene))
    ? t("Version de travail · illustrations manquantes")
    : incluses.some(sceneARevoirPourLivre) ? t("Version de travail · scènes à vérifier")
    : '';
  const suffixe = (mentionPartielle ? '_partiel' : '') + (mentionTravail ? '_travail' : '');
  return { incluses, mentionPartielle, mentionTravail, suffixe };
};

// ---------------------------------------------------------------------------
// PDF
// ---------------------------------------------------------------------------

const NOM_POLICE_PDF = "characgen-lecture.ttf";
const FAMILLE_PDF = "CharacGenLecture";
let fichierPolicePdf: Promise<string> | undefined;

const chargerPolicePdf = () => fichierPolicePdf ??= (async () => {
  const reponse = await fetch(`${import.meta.env.BASE_URL}polices/${NOM_POLICE_PDF}`);
  if (!reponse.ok) throw new Error(t("La police du livre PDF n’a pas pu être chargée."));
  const octets = new Uint8Array(await reponse.arrayBuffer());
  let police = '';
  for (let debut = 0; debut < octets.length; debut += 8_192) {
    police += String.fromCharCode(...octets.subarray(debut, debut + 8_192));
  }
  return police;
})().catch(erreur => { fichierPolicePdf = undefined; throw erreur; });

const creerDocumentPdf = async (largeur = FORMAT_LIVRE.largeurMm, hauteur = FORMAT_LIVRE.hauteurMm) => {
  const [{ jsPDF }, police] = await Promise.all([import('jspdf'), chargerPolicePdf()]);
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [largeur, hauteur],
    compress: true,
    putOnlyUsedFonts: true,
  });
  pdf.addFileToVFS(NOM_POLICE_PDF, police);
  pdf.addFont(NOM_POLICE_PDF, FAMILLE_PDF, 'normal');
  pdf.setFont(FAMILLE_PDF, 'normal');
  return pdf;
};

const caracteresAbsentsPdf = (pdf: Awaited<ReturnType<typeof creerDocumentPdf>>, titre: string, scenes: Scene[]): string[] => {
  const police = pdf.getFont().metadata as { characterToGlyph?: (code: number) => number } | undefined;
  if (typeof police?.characterToGlyph !== "function") throw new Error(t("La police du livre PDF n’a pas pu être chargée."));
  const textes = [titre.normalize('NFC'),
    ...scenes.flatMap(scene => [scene.title || '', scene.location || '', texteDe(scene)])];
  const manquants = new Set<string>();
  const vus = new Set<string>();
  for (const texte of textes) {
    for (const caractere of texte.normalize('NFC')) {
      if (vus.has(caractere) || "\r\n\t".includes(caractere)) continue;
      vus.add(caractere);
      // Le moteur encode les caractères de cette police sur une unité UTF-16.
      if (caractere.length > 1 || !police.characterToGlyph(caractere.charCodeAt(0))) manquants.add(caractere);
    }
  }
  return [...manquants];
};

export const verifierTextePdf = async (scenes: Scene[], titre: string, partiel: boolean): Promise<string[]> => {
  const { incluses } = preparerExport(scenes, partiel, false);
  return caracteresAbsentsPdf(await creerDocumentPdf(), titreDuLivre(titre), incluses);
};

/**
 * Fabrique le PDF page par page, en 16 x 24 cm.
 *
 * `surProgression` recoit un pourcentage de 0 a 100, pour la barre du bouton.
 */

export const exporterPdf = async (
  scenes: Scene[],
  titre: string,
  surProgression: (pourcent: number) => void = () => {},
  partiel = false,
  sourceIncomplete = false,
  lecture = false,
): Promise<void> => {
  const { incluses, mentionPartielle, mentionTravail, suffixe } = preparerExport(scenes, partiel, sourceIncomplete);
  const titreAffiche = titreDuLivre(titre);
  const largeur = lecture ? 108 : FORMAT_LIVRE.largeurMm;
  const hauteur = lecture ? 176 : FORMAT_LIVRE.hauteurMm;
  const pdf = await creerDocumentPdf(largeur, hauteur);
  if (caracteresAbsentsPdf(pdf, titreAffiche, incluses).length) {
    throw new Error(t("Le PDF ne peut pas représenter tous les caractères de cette sélection. Choisissez EPUB ou Web."));
  }

  const encre = [29, 47, 42] as const;
  const accent = [121, 71, 47] as const;
  const mat = [239, 230, 210] as const;
  const papier = [255, 252, 245] as const;
  const margeExterieure = lecture ? 9 : 15;
  const margeReliure = lecture ? 9 : 19;
  const margeHaute = lecture ? 12 : 20;
  const basTexte = hauteur - (lecture ? 13 : 20);
  const largeurUtile = largeur - margeReliure - margeExterieure;
  pdf.setProperties({ title: titreAffiche });
  pdf.setDisplayMode('fullpage', lecture ? 'single' : 'tworight');

  const imageDans = async (url: string, x: number, y: number, l: number, h: number) => {
    const { largeur: w, hauteur: p } = await mesurerImage(url);
    const echelle = Math.min(l / w, h / p);
    const format = FORMATS_JSPDF[detailImage(url).extension] || 'PNG';
    pdf.addImage(url, format, x + (l - w * echelle) / 2, y + (h - p * echelle) / 2,
      w * echelle, p * echelle, undefined, 'MEDIUM');
  };
  const imageAFondPerdu = async (url: string) => {
    const { largeur: w, hauteur: h } = await mesurerImage(url);
    const echelle = Math.max(largeur / w, hauteur / h);
    const format = FORMATS_JSPDF[detailImage(url).extension] || 'PNG';
    pdf.addImage(url, format, (largeur - w * echelle) / 2, (hauteur - h * echelle) / 2,
      w * echelle, h * echelle, undefined, 'MEDIUM');
  };
  const lignesDe = (texte: string, taille: number, mesure: number): string[] => {
    pdf.setFontSize(taille);
    return texte ? pdf.splitTextToSize(texte.normalize('NFC'), mesure) : [];
  };

  const couverture = incluses.find(scene => scene.imageUrl)?.imageUrl;
  pdf.setFillColor(...encre);
  pdf.rect(0, 0, largeur, hauteur, 'F');
  const mention = [mentionPartielle, mentionTravail].filter(Boolean).join(' · ');
  const lignesMention = lignesDe(mention, 9.5, largeur - 25);
  let tailleTitre = lecture ? 34 : 43;
  let lignesTitre = lignesDe(titreAffiche, tailleTitre, largeur - 27);
  const hauteurTitreMax = couverture ? hauteur * 0.21 : hauteur * 0.55;
  while (lignesTitre.length * tailleTitre * 0.39 > hauteurTitreMax && tailleTitre > 8) {
    tailleTitre -= 1;
    lignesTitre = lignesDe(titreAffiche, tailleTitre, largeur - 27);
  }
  const pasTitre = tailleTitre * 1.09 * 25.4 / 72;
  const hautTitre = couverture ? hauteur * 0.14 : hauteur * 0.48 - (lignesTitre.length - 1) * pasTitre / 2;
  pdf.setTextColor(...papier);
  pdf.text(lignesTitre, largeur / 2, hautTitre, { align: 'center', lineHeightFactor: 1.09 });
  if (couverture) {
    const cadreY = Math.max(hauteur * 0.245, hautTitre + (lignesTitre.length - 1) * pasTitre + 11);
    const pied = lignesMention.length ? 24 : 14;
    const cadreL = largeur * 0.73;
    const cadreH = hauteur - cadreY - pied;
    const cadreX = (largeur - cadreL) / 2;
    pdf.setDrawColor(173, 151, 110);
    pdf.setLineWidth(0.35);
    pdf.rect(cadreX, cadreY, cadreL, cadreH);
    await imageDans(couverture, cadreX + 3, cadreY + 3, cadreL - 6, cadreH - 6);
  }
  if (lignesMention.length) {
    pdf.setFontSize(9.5);
    pdf.setTextColor(...papier);
    pdf.text(lignesMention, largeur / 2, hauteur - 9 - (lignesMention.length - 1) * 4,
      { align: 'center', lineHeightFactor: 1.15 });
  }

  let page = 1;
  let x = margeReliure;
  let y = margeHaute;
  let chapitre = '';
  const ajouterPage = (folio = true) => {
    pdf.addPage([largeur, hauteur], 'portrait');
    page++;
    const verso = !lecture && page % 2 === 0;
    x = verso ? margeExterieure : margeReliure;
    y = margeHaute;
    if (!folio) return;
    if (!lecture) {
      pdf.setFillColor(...papier);
      pdf.rect(0, 0, largeur, hauteur, 'F');
    }
    pdf.setFontSize(8.5);
    pdf.setTextColor(...accent);
    const abscisse = lecture ? largeur / 2 : verso ? margeExterieure : largeur - margeExterieure;
    pdf.text(String(page), abscisse, hauteur - 6, { align: lecture ? 'center' : verso ? 'left' : 'right' });
  };

  const interligne = (taille: number, facteur: number) => taille * facteur * 25.4 / 72;
  const poserLignes = (lignes: string[], taille: number, facteur: number, couleur: readonly [number, number, number] = encre) => {
    const pas = interligne(taille, facteur);
    for (const ligne of lignes) {
      if (y > basTexte) {
        ajouterPage();
        const repere = lignesDe(chapitre, 9.5, largeurUtile)[0];
        if (repere) {
          pdf.setTextColor(...accent);
          pdf.text(repere, x, y);
          y += 9;
        }
      }
      pdf.setFontSize(taille);
      pdf.setTextColor(...couleur);
      if (ligne) pdf.text(ligne, x, y);
      y += pas;
    }
  };

  for (const [index, scene] of incluses.entries()) {
    surProgression(Math.round((index / Math.max(1, incluses.length)) * 100));
    const aVerifier = sceneARevoirPourLivre(scene) ? t('Scène à vérifier') : '';
    const contexte = [scene.location, aVerifier].filter(Boolean).join(' · ');
    chapitre = scene.title;
    const tailleContexte = lecture ? 9 : 10;
    const tailleEntete = lecture ? 20 : 29;
    const media = lignesDe(contexte, tailleContexte, largeurUtile);
    const entete = lignesDe(scene.title, tailleEntete, largeurUtile);
    const texte = texteDe(scene);
    let tailleCorps = lecture ? 13 : texte.length <= 420 ? 16 : 14;
    const minimum = lecture ? 12 : 11.5;
    const facteurCorps = 1.38;
    let corps = lignesDe(texte, tailleCorps, largeurUtile);
    const hautEntete = media.length * interligne(tailleContexte, 1.35) + entete.length * interligne(tailleEntete, 1.07) + 18;
    while (corps.length * interligne(tailleCorps, facteurCorps) + hautEntete > basTexte - margeHaute && tailleCorps > minimum) {
      tailleCorps = Math.max(minimum, tailleCorps - 0.5);
      corps = lignesDe(texte, tailleCorps, largeurUtile);
    }
    const pas = interligne(tailleCorps, facteurCorps);

    if (!lecture && page % 2 === 0) ajouterPage(false);
    ajouterPage(false);
    if (scene.imageUrl) await imageAFondPerdu(scene.imageUrl);
    else {
        const artH = hauteur - 2 * margeHaute;
        pdf.setFillColor(...mat);
        pdf.rect(x, margeHaute, largeurUtile, artH, 'F');
        pdf.setFontSize(10);
        pdf.setTextColor(...accent);
        pdf.text(t('Illustration manquante'), x + largeurUtile / 2, hauteur / 2, { align: 'center' });
    }
    ajouterPage();
    y = Math.max(margeHaute, Math.min(hauteur * 0.36, (hauteur - hautEntete - corps.length * pas) / 2));

    poserLignes(media, tailleContexte, 1.35, accent);
    if (media.length) y += lecture ? 2 : 4;
    poserLignes(entete, tailleEntete, 1.07);
    y += lecture ? 3 : 6;

    if (y + 8 <= basTexte) {
      pdf.setDrawColor(...accent);
      pdf.setLineWidth(0.34);
      pdf.line(x, y, x + 14, y);
      y += 8;
    }
    const lignesDisponibles = () => Math.floor((basTexte - y) / pas) + 1;
    const continuer = () => {
      ajouterPage();
      const repere = lignesDe(chapitre, 9.5, largeurUtile)[0];
      if (repere) {
        poserLignes([repere], 9.5, 1.2, accent);
        y += 5;
      }
    };
    if (corps.length && lignesDisponibles() < Math.min(4, corps.length)) continuer();
    const suite = Math.floor((basTexte - margeHaute - interligne(9.5, 1.2) - 5) / pas) + 1;
    for (const [i, bloc] of repartirLignes(corps, lignesDisponibles(), suite).entries()) {
      if (i) continuer();
      poserLignes(bloc, tailleCorps, facteurCorps);
    }
  }

  pdf.save(`${nomDeFichier(titreAffiche)}${lecture ? '_lecture' : '_16x24'}${suffixe}.pdf`);
  surProgression(100);
};

// ---------------------------------------------------------------------------
// Web
// ---------------------------------------------------------------------------


const echapperHtml = (texte: string) => (texte || '').replace(/[&<>"]/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] || c));


let policeNumerique: Promise<{ base64: string; mesurer: typeof estimerMesure }> | undefined;
const preparerPoliceNumerique = () => {
  if (typeof document === 'undefined') return Promise.resolve({ base64: '', mesurer: estimerMesure });
  return policeNumerique ??= (async () => {
    const binaire = await chargerPolicePdf();
    const octets = Uint8Array.from(binaire, caractere => caractere.charCodeAt(0));
    const police = await new FontFace('LivreCharacGen', octets).load();
    document.fonts.add(police);
    const contexte = document.createElement('canvas').getContext('2d');
    return { base64: btoa(binaire), mesurer: contexte ? (texte: string, taille: number) => {
      contexte.font = taille + 'px LivreCharacGen, Georgia, serif';
      return contexte.measureText(texte).width;
    } : estimerMesure };
  })().catch(erreur => { policeNumerique = undefined; throw erreur; });
};

const paginationScene = (scene: Scene, mesurer: typeof estimerMesure, index: number): PaginationNumerique => {
  const titre = scene.title || t('Scène {0}', index + 1);
  const lieu = [scene.location, sceneARevoirPourLivre(scene) ? t('Scène à vérifier') : ''].filter(Boolean).join(' · ');
  const page = paginerNumerique(titre, lieu, texteDe(scene), mesurer);
  if (!page.tientSurUnePage) {
    throw new Error(t('Le texte de la scène {0} « {1} » dépasse une page. Scindez cette scène dans le découpage pour l’exporter en HTML ou EPUB.', index + 1, titre));
  }
  return page;
};

const navigationLivreWeb = () => `<nav class="navigation-livre" aria-label="${echapperHtml(t('Navigation dans le livre'))}" hidden>
  <button type="button" aria-label="${echapperHtml(t('Page précédente'))}"><span aria-hidden="true">‹</span></button>
  <button type="button" aria-label="${echapperHtml(t('Page suivante'))}"><span aria-hidden="true">›</span></button>
</nav>
<script>
  (() => {
    const navigation = document.querySelector('.navigation-livre');
    const [precedente, suivante] = navigation.querySelectorAll('button');
    const couverture = document.querySelector('.couverture');
    const planches = [...document.querySelectorAll('.planche')];
    const feuilles = [...document.querySelectorAll('.planche > .page')];
    const double = matchMedia('(min-width: 50rem)');
    const pages = () => [couverture, ...(double.matches ? planches : feuilles)];
    const position = liste => {
      if (scrollY + innerHeight >= document.documentElement.scrollHeight - 3) return liste.length - 1;
      return Math.max(0, liste.findLastIndex(page => page.getBoundingClientRect().top <= 20));
    };
    const actualiser = () => {
      const liste = pages();
      const courante = position(liste);
      precedente.disabled = courante === 0;
      suivante.disabled = courante === liste.length - 1;
    };
    const tourner = sens => {
      const liste = pages();
      const cible = liste[position(liste) + sens];
      if (cible) cible.scrollIntoView({ block: 'start' });
      actualiser();
    };
    precedente.addEventListener('click', () => tourner(-1));
    suivante.addEventListener('click', () => tourner(1));
    window.addEventListener('keydown', evenement => {
      if (evenement.defaultPrevented || evenement.altKey || evenement.ctrlKey || evenement.metaKey || evenement.shiftKey ||
          (evenement.target instanceof Element && evenement.target.closest('input, textarea, select, summary, [contenteditable="true"]'))) return;
      if (evenement.key !== 'ArrowLeft' && evenement.key !== 'ArrowRight') return;
      evenement.preventDefault();
      tourner(evenement.key === 'ArrowRight' ? 1 : -1);
    });
    window.addEventListener('scroll', actualiser, { passive: true });
    window.addEventListener('resize', actualiser);
    navigation.hidden = false;
    actualiser();
  })();
</script>`;

const fabriquerLivreWeb = async (
  titre: string, scenes: Scene[], partiel: string, travail: string,
  sourceImage: (image: ReturnType<typeof detailImage>, index: number) => string,
) => {
  const { base64, mesurer } = await preparerPoliceNumerique();
  const sommaire = scenes.map((scene, i) => `<li><a href="#planche-${i + 1}">${echapperHtml(scene.title || t('Scène {0}', i + 1))}</a></li>`).join('\n');
  let folio = 1;
  const planches = scenes.map((scene, i) => {
    const image = detailImage(scene.imageUrl);
    const valide = /^image\/(?:png|jpeg|webp)$/.test(image.type) && /^[A-Za-z0-9+/]+={0,2}$/.test(image.donnees);
    const figure = valide ? `<figure class="page page-image"><img src="${sourceImage(image, i)}" alt="${echapperHtml(scene.title)}" ${i > 1 ? 'loading="lazy"' : ''}></figure>`
      : `<figure class="page page-image planche-manquante">${echapperHtml(t('Illustration manquante'))}</figure>`;
    folio++;
    const pagination = paginationScene(scene, mesurer, i);
    const page = `<div class="page page-lecture">${contenuPageNumerique(pagination, scene.title, ++folio, echapperHtml)}</div>`;
    return `<section class="planche" id="planche-${i + 1}">${figure}
${page}
    </section>`;
  }).join('\n');

  return `<!DOCTYPE html>
<html lang="${langueCourante()}">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${echapperHtml(titre)}</title>
<style>
  ${base64 ? "@font-face { font-family: LivreCharacGen; src: url(data:font/ttf;base64," + base64 + ") format('truetype'); }" : ''}
  * { box-sizing: border-box; }
  body { margin: 0; background: #e9e1d6; font-family: LivreCharacGen, Georgia, serif; color: #233531; }
  a { color: inherit; text-underline-offset: .24em; }
  .livre { width: min(100% - 1rem, 480px); margin: 0 auto; }
  .couverture { background: #20352e; color: #fffcf5; display: grid; align-content: center; gap: .75rem; text-align: center; padding: 2rem; }
  .couverture h1 { font-size: clamp(1.7rem, 7vw, 3.8rem); margin: 0 0 .45rem; line-height: 1.06; overflow-wrap: anywhere; }
  .couverture p { margin: 0; }
  .debut { display: grid; min-height: 44px; margin: .5rem auto 0; padding: .3rem 1rem; align-items: center; border: 1px solid; border-radius: 2rem; }
  .sommaire { padding: .65rem 1rem; margin: 1rem auto 1.5rem; max-width: 480px; border-block: 1px solid #d7c8b7; overflow-wrap: anywhere; }
  .sommaire summary { cursor: pointer; min-height: 44px; align-content: center; }
  .sommaire ol { margin: .2rem 0 .65rem; padding-left: 1.6rem; }
  .sommaire a { display: block; padding: .48rem .25rem; }
  .planche { display: grid; gap: .3rem; margin-bottom: 1.25rem; scroll-margin-top: 1rem; }
  .planche > .page { scroll-margin-top: 1rem; }
  .couverture, .page { width: 100%; aspect-ratio: 2 / 3; }
  .couverture { width: min(100%, 480px); margin-inline: auto; overflow: auto; }
  .page { container-type: inline-size; --u: calc(100cqw / 480); }
  ${STYLE_PAGE_NUMERIQUE}
  .retour { display: block; text-align: center; margin: 1.75rem auto; padding: .75rem; }
  .navigation-livre { position: fixed; z-index: 1; bottom: .75rem; right: .75rem; display: flex; gap: .3rem; padding: .25rem; border-radius: 2rem; background: #20352e; color: #fffcf5; }
  .navigation-livre[hidden] { display: none; }
  .navigation-livre button { width: 44px; height: 44px; border: 0; border-radius: 100%; padding: 0; background: transparent; color: inherit; font: 28px/1 system-ui, sans-serif; cursor: pointer; }
  .navigation-livre button:is(:hover, :focus-visible) { background: #365046; }
  .navigation-livre button:disabled { opacity: .4; cursor: default; }
  body:has(.navigation-livre:not([hidden])) { padding-bottom: 4.5rem; }
  @media (min-width: 50rem) {
    .livre { width: min(100% - 3rem, 963px); }
    .planche { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .18rem; }
  }
  @media print {
    .livre { width: 160mm; }
    .couverture { width: 100%; }
    body:has(.navigation-livre:not([hidden])) { padding-bottom: 0; }
    .sommaire, .debut, .retour, .navigation-livre { display: none; }
    .planche { display: block; margin: 0; }
    .page { break-before: page; break-inside: avoid; }
  }
</style>
</head>
<body>
  <main class="livre" id="debut">
    <header class="couverture">
      <h1>${echapperHtml(titre)}</h1>
      ${partiel ? `<p>${echapperHtml(partiel)}</p>` : ''}
      ${travail ? `<p>${echapperHtml(travail)}</p>` : ''}
      ${scenes.length ? `<a class="debut" href="#planche-1">${echapperHtml(t('Commencer la lecture'))}</a>` : ''}
    </header>
    ${sommaire ? `<details class="sommaire"><summary>${echapperHtml(t('Sommaire'))}</summary><ol>${sommaire}</ol></details>` : ''}
${planches}
    ${scenes.length ? `<a class="retour" href="#debut">${echapperHtml(t('Revenir à la couverture'))}</a>` : ''}
  </main>
  ${scenes.length ? navigationLivreWeb() : ''}
</body>
</html>`;
};

export const construireArchiveWeb = async (scenes: Scene[], titre: string, partiel = false, sourceIncomplete = false) => {
  const { default: JSZip } = await import('jszip');
  const titreAffiche = titreDuLivre(titre);
  const { incluses, mentionPartielle, mentionTravail, suffixe } = preparerExport(scenes, partiel, sourceIncomplete);
  const zip = new JSZip();
  const html = await fabriquerLivreWeb(titreAffiche, incluses, mentionPartielle, mentionTravail, (image, index) => {
    const chemin = `images/planche_${String(index + 1).padStart(2, '0')}.${image.extension}`;
    zip.file(chemin, image.donnees, { base64: true });
    return chemin;
  });
  zip.file('livre.html', html);
  return {
    contenu: await zip.generateAsync({ type: 'blob', mimeType: 'application/zip' }),
    nom: `${nomDeFichier(titreAffiche)}_Web${suffixe}.zip`,
  };
};

export const exporterWeb = async (scenes: Scene[], titre: string, partiel = false, sourceIncomplete = false): Promise<void> => {
  const [{ contenu, nom }, { default: saveAs }] = await Promise.all([
    construireArchiveWeb(scenes, titre, partiel, sourceIncomplete),
    import('file-saver'),
  ]);
  saveAs(contenu, nom);
};

export const construireLivreHtml = async (scenes: Scene[], titre: string, partiel = false, sourceIncomplete = false) => {
  const titreAffiche = titreDuLivre(titre);
  const { incluses, mentionPartielle, mentionTravail, suffixe } = preparerExport(scenes, partiel, sourceIncomplete);
  const html = await fabriquerLivreWeb(titreAffiche, incluses, mentionPartielle, mentionTravail,
    image => `data:${image.type};base64,${image.donnees}`);
  return { contenu: new Blob([html], { type: 'text/html;charset=utf-8' }), nom: `${nomDeFichier(titreAffiche)}${suffixe}.html` };
};

export const exporterHtml = async (scenes: Scene[], titre: string, partiel = false, sourceIncomplete = false): Promise<void> => {
  const { default: saveAs } = await import('file-saver');
  const { contenu, nom } = await construireLivreHtml(scenes, titre, partiel, sourceIncomplete);
  saveAs(contenu, nom);
};


// ---------------------------------------------------------------------------
// EPUB
// ---------------------------------------------------------------------------

/**
 * Exporte le livre en EPUB 3, pour une liseuse. La fabrication elle-meme est
 * dans `services/epub.ts`, testee a part ; ici, on ne fait que preparer les
 * planches et telecharger le resultat.
 */
export const exporterEpub = async (scenes: Scene[], titre: string, partiel = false, sourceIncomplete = false): Promise<void> => {
  const [{ default: JSZip }, { default: saveAs }] = await Promise.all([
    import('jszip'),
    import('file-saver'),
  ]);
  const titreAffiche = titreDuLivre(titre);

  const { incluses, mentionPartielle, mentionTravail, suffixe } = preparerExport(scenes, partiel, sourceIncomplete);
  const { base64, mesurer } = await preparerPoliceNumerique();
  const planches: PlancheEpub[] = incluses.map((scene, index) => {
    const img = scene.imageUrl ? detailImage(scene.imageUrl) : null;
    return {
      titre: scene.title,
      lieu: scene.location,
      texte: texteDe(scene),
      aVerifier: sceneARevoirPourLivre(scene),
      pagination: paginationScene(scene, mesurer, index),
      image: img && img.donnees ? { donnees: img.donnees, type: img.type, extension: img.extension } : undefined,
    };
  });

  const fichiers = construireEpub({
    titre: titreAffiche,
    identifiant: crypto.randomUUID(),
    date: new Date(),
    planches,
    mentionPartielle,
    mentionTravail,
    policeFixe: base64,
  });

  const zip = new JSZip();
  remplirArchiveEpub(zip, fichiers);
  const contenu = await zip.generateAsync({ type: 'blob', mimeType: 'application/epub+zip' });
  saveAs(contenu, `${nomDeFichier(titreAffiche)}${suffixe}.epub`);
};
