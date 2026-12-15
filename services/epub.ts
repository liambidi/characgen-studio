import { t } from './langue.ts';
import { contenuPageNumerique, HAUTEUR_PAGE, LARGEUR_PAGE, paginerNumerique, STYLE_PAGE_NUMERIQUE, type PaginationNumerique } from './pagesLivre.ts';
/**
 * Fabrication d'un livre EPUB 3, le format des liseuses.
 *
 * POURQUOI UN EPUB « RECOMPOSABLE »
 *
 * Un EPUB peut figer chaque page comme une image, ou laisser la liseuse
 * recomposer le texte a la taille de son ecran. Le second est retenu (choix de
 * Liam, 2026-12-10) : sur une liseuse de 6 pouces, une page 16 x 24 figee
 * rendrait le texte illisible. Chaque planche devient donc un chapitre :
 * l'illustration en pleine largeur, puis le lieu, le titre et le texte.
 *
 * CE QU'UNE LISEUSE EXIGE, ET QUI EST VERIFIE PAR tests/epub.test.mjs
 *
 * Un EPUB est une archive ZIP, mais pas n'importe laquelle :
 * 1. le premier fichier s'appelle `mimetype`, contient exactement
 *    `application/epub+zip`, et n'est pas compresse. C'est ce qui permet a une
 *    liseuse de reconnaitre le format en lisant les premiers octets ;
 * 2. `META-INF/container.xml` indique ou se trouve la description du livre ;
 * 3. cette description, `content.opf`, liste chaque fichier (le manifeste) et
 *    l'ordre de lecture (le spine) ;
 * 4. chaque page est du XHTML, donc du XML strict : un seul `&` non echappe
 *    dans le texte d'un recit, et la liseuse refuse tout le livre.
 *
 * Ce fichier n'importe que des types, comme `services/formats.ts`, pour etre
 * teste directement par Node. JSZip lui est donc passe en parametre au lieu
 * d'etre importe.
 */

/** Une planche du livre, deja preparee pour l'EPUB. */
export interface PlancheEpub {
  titre: string;
  lieu?: string;
  texte: string;
  aVerifier?: boolean;
  /** L'illustration, en base64, avec son type, par exemple « image/png ». */
  image?: { donnees: string; type: string; extension: string };
  pagination?: PaginationNumerique;
}

export interface LivreEpub {
  titre: string;
  /** Identifiant unique du livre, exige par la norme. Un UUID suffit. */
  identifiant: string;
  /** Date de fabrication, inscrite dans les metadonnees. */
  date: Date;
  planches: PlancheEpub[];
  mentionPartielle?: string;
  mentionTravail?: string;
  policeFixe?: string;
}

/** Un fichier de l'archive, texte ou image en base64. */
export interface FichierEpub {
  chemin: string;
  contenu: string;
  base64?: boolean;
}

/**
 * Rend un texte sur pour le XML.
 *
 * Deux operations. Echapper les cinq caracteres reserves, sinon un « & » ou un
 * « < » dans le recit casse la page. Et retirer les caracteres de controle
 * invisibles qu'un PDF importe laisse parfois passer : ils sont interdits en
 * XML, et une seule occurrence suffit a faire refuser le fichier.
 */
export const echapperXml = (texte: string): string =>
  (texte || '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

/**
 * Decoupe le texte en paragraphes.
 *
 * Le recit arrive avec deux sortes de retours a la ligne. Une ligne vide separe
 * deux paragraphes. Un retour simple n'est qu'une coupure de mise en page, celle
 * du PDF d'origine, au milieu d'une phrase. Sur une liseuse, ou le texte se
 * recompose, garder ces coupures donnerait des phrases hachees a chaque ligne :
 * elles redeviennent donc des espaces.
 */
const enParagraphes = (texte: string): string =>
  (texte || '')
    .replace(/\r\n?/g, '\n')
    .split(/\n[ \t]*\n/)
    .map((paragraphe) => paragraphe.replace(/\s*\n\s*/g, ' ').trim())
    .filter(Boolean)
    .map((paragraphe) => `    <p>${echapperXml(paragraphe)}</p>`)
    .join('\n');

/** Nom d'une planche dans l'archive : planche_01, planche_02, etc. */
const nomPlanche = (index: number): string => `planche_${String(index + 1).padStart(2, '0')}`;
const nomIllustration = (index: number): string => `illustration_${String(index + 1).padStart(2, '0')}`;

const navigationEpub = (precedente?: string, suivante?: string): string => {
  if (!precedente && !suivante) return '';
  return `<nav class="navigation-epub" aria-label="${echapperXml(t('Navigation dans le livre'))}">
    ${precedente ? `<a href="${precedente}.xhtml" rel="prev" aria-label="${echapperXml(t('Page précédente'))}"><span aria-hidden="true">&#8249;</span></a>` : ''}
    ${suivante ? `<a href="${suivante}.xhtml" rel="next" aria-label="${echapperXml(t('Page suivante'))}"><span aria-hidden="true">&#8250;</span></a>` : ''}
  </nav>`;
};

/**
 * La date au format exige par `dcterms:modified` : sans millisecondes, en UTC.
 * Une date avec millisecondes est refusee par les validateurs.
 */
const dateEpub = (date: Date): string => date.toISOString().replace(/\.\d{3}Z$/, 'Z');

/** Enveloppe commune a toutes les pages XHTML. */
const pageXhtml = (titre: string, corps: string, fixe = false): string => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="fr" lang="fr">
<head>
  <meta charset="UTF-8"/>
  ${fixe ? `<meta name="viewport" content="width=${LARGEUR_PAGE}, height=${HAUTEUR_PAGE}"/>` : ''}
  <title>${echapperXml(titre)}</title>
  <link rel="stylesheet" type="text/css" href="style.css"/>
</head>
<body>
${corps}
</body>
</html>
`;

/**
 * La feuille de style. Volontairement legere : une liseuse applique ses propres
 * reglages de police et de taille, et un style trop directif l'en empeche.
 */
const STYLE = `body { margin: 0 5%; font-family: serif; line-height: 1.6; }
.titre-livre { text-align: center; margin-top: 30%; }
.titre-livre h1 { font-size: 2em; margin: 0 0 1em; }
.titre-livre p { font-style: italic; color: #555; }
figure { margin: 0 0 1.2em; text-align: center; page-break-inside: avoid; }
figure img { max-width: 100%; max-height: 95vh; }
.planche-manquante { padding: 4em 0.5em; border: 1px dashed currentColor; }
.lieu { font-family: sans-serif; font-size: 0.7em; letter-spacing: 0.15em; text-transform: uppercase; color: #666; text-align: center; margin: 0 0 0.5em; }
h2 { text-align: center; font-size: 1.4em; margin: 0 0 1em; }
p { margin: 0 0 0.8em; text-align: justify; }
`;

/**
 * Construit tous les fichiers de l'EPUB, dans l'ordre ou ils doivent entrer
 * dans l'archive. Le premier est toujours `mimetype`.
 */
export const construireEpub = (livre: LivreEpub): FichierEpub[] => {
  const titre = livre.titre.trim() || t("Sans titre");
  const fichiers: FichierEpub[] = [];
  const fixe = Boolean(livre.policeFixe);

  // 1. La signature du format, en premier et sans retour a la ligne.
  fichiers.push({ chemin: 'mimetype', contenu: 'application/epub+zip' });

  // 2. Ou trouver la description du livre.
  fichiers.push({
    chemin: 'META-INF/container.xml',
    contenu: `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>
`,
  });

  // 3. Les pages : un titre, puis une page par planche.
  const styleFixe = `@font-face { font-family: LivreCharacGen; src: url('lecture.ttf') format('truetype'); }
    html, body { margin: 0; padding: 0; --u: 1px; font-family: LivreCharacGen, Georgia, serif; }
    ${STYLE_PAGE_NUMERIQUE}
    .page, .titre-livre { width: ${LARGEUR_PAGE}px; height: ${HAUTEUR_PAGE}px; box-sizing: border-box; }
    .titre-livre { background: #20352e; color: #fffcf5; text-align: center; padding: 145px 40px 30px; overflow-wrap: anywhere; }
    .titre-livre h1 { font-size: 41px; font-weight: normal; }
    .planche-manquante { margin: 0; display: block; padding: 335px 16px 0; }
    .page-lecture .folio { left: 0; right: 0; text-align: center; }
    .navigation-epub { position: absolute; left: 0; right: 0; bottom: 10px; height: 36px; pointer-events: none; }
    .navigation-epub a { position: absolute; bottom: 0; width: 36px; height: 36px; border-radius: 50%; text-align: center; text-decoration: none; background: #20352e; color: #fffcf5; font: 26px/34px sans-serif; pointer-events: auto; }
    .navigation-epub a[rel="prev"] { left: 12px; }
    .navigation-epub a[rel="next"] { right: 12px; }
    #toc { padding: 25px; }`;
  fichiers.push({ chemin: 'OEBPS/style.css', contenu: fixe ? styleFixe : STYLE });
  if (livre.policeFixe) fichiers.push({ chemin: 'OEBPS/lecture.ttf', contenu: livre.policeFixe, base64: true });
  fichiers.push({
    chemin: 'OEBPS/titre.xhtml',
    contenu: pageXhtml(
      titre,
      `  <section class="titre-livre" epub:type="titlepage">
    <h1>${echapperXml(titre)}</h1>
    <p>${echapperXml(t("Une création graphique assistée par IA"))}</p>
    ${livre.mentionPartielle ? `<p>${echapperXml(livre.mentionPartielle)}</p>` : ''}
    ${livre.mentionTravail ? `<p>${echapperXml(livre.mentionTravail)}</p>` : ''}
  </section>${fixe && livre.planches.length ? navigationEpub(undefined, nomIllustration(0)) : ''}`, fixe,
    ),
  });

  const manifeste: string[] = [
    '    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
    '    <item id="style" href="style.css" media-type="text/css"/>',
    '    <item id="titre" href="titre.xhtml" media-type="application/xhtml+xml"/>',
  ];
  if (fixe) manifeste.push('    <item id="lecture" href="lecture.ttf" media-type="font/ttf"/>');
  const spine: string[] = [`    <itemref idref="titre"${fixe ? ' properties="page-spread-right"' : ''}/>`];
  const sommaire: string[] = [];
  let vignetteChoisie = false;
  let folio = 1;

  const ajouterPageFixe = (nom: string, intitule: string, contenu: string, cote: 'left' | 'right') => {
    fichiers.push({ chemin: `OEBPS/${nom}.xhtml`, contenu: pageXhtml(intitule, contenu, true) });
    manifeste.push(`    <item id="${nom}" href="${nom}.xhtml" media-type="application/xhtml+xml"/>`);
    spine.push(`    <itemref idref="${nom}" properties="page-spread-${cote}"/>`);
  };

  livre.planches.forEach((planche, index) => {
    const nom = nomPlanche(index);

    let figure = `    <figure class="planche-manquante">${echapperXml(t("Illustration manquante"))}</figure>\n`;
    if (planche.image) {
      const fichierImage = `images/${nom}.${planche.image.extension}`;
      fichiers.push({ chemin: `OEBPS/${fichierImage}`, contenu: planche.image.donnees, base64: true });
      // La premiere illustration sert de vignette dans la bibliotheque de la liseuse.
      const vignette = vignetteChoisie ? '' : ' properties="cover-image"';
      vignetteChoisie = true;
      manifeste.push(`    <item id="img-${nom}" href="${fichierImage}" media-type="${planche.image.type}"${vignette}/>`);
      figure = `    <figure${fixe ? ' class="page page-image"' : ''}><img src="${fichierImage}" alt="${echapperXml(planche.titre)}"/></figure>\n`;
    }

    if (fixe) {
      const lieu = [planche.lieu, planche.aVerifier ? t('Scène à vérifier') : ''].filter(Boolean).join(' · ');
      const pagination = planche.pagination ?? paginerNumerique(planche.titre, lieu, planche.texte);
      if (!pagination.tientSurUnePage) {
        throw new Error(t('Le texte de la scène {0} « {1} » dépasse une page. Scindez cette scène dans le découpage pour l’exporter en HTML ou EPUB.', index + 1, planche.titre));
      }
      const illustration = nomIllustration(index);
      const image = planche.image ? figure
        : `<div class="page page-image planche-manquante">${echapperXml(t('Illustration manquante'))}</div>`;
      const precedente = index ? nomPlanche(index - 1) : 'titre';
      const suivante = index + 1 < livre.planches.length ? nomIllustration(index + 1) : undefined;
      ajouterPageFixe(illustration, planche.titre, image + navigationEpub(precedente, nom), 'left');
      folio++;
      const texte = `<section class="page page-lecture" epub:type="chapter">${contenuPageNumerique(pagination, planche.titre, ++folio, echapperXml)}</section>`;
      ajouterPageFixe(nom, planche.titre, texte + navigationEpub(illustration, suivante), 'right');
      sommaire.push(`      <li><a href="${illustration}.xhtml">${echapperXml(planche.titre)}</a></li>`);
      return;
    }

    const lieu = planche.lieu ? `    <p class="lieu">${echapperXml(planche.lieu)}</p>\n` : '';
    const avertissement = planche.aVerifier ? `    <p class="lieu">${echapperXml(t("Scène à vérifier"))}</p>\n` : '';

    fichiers.push({
      chemin: `OEBPS/${nom}.xhtml`,
      contenu: pageXhtml(
        planche.titre,
        `  <section epub:type="chapter">
${figure}${lieu}${avertissement}    <h2>${echapperXml(planche.titre)}</h2>
${enParagraphes(planche.texte)}
  </section>`
      ),
    });

    manifeste.push(`    <item id="${nom}" href="${nom}.xhtml" media-type="application/xhtml+xml"/>`);
    spine.push(`    <itemref idref="${nom}"/>`);
    sommaire.push(`      <li><a href="${nom}.xhtml">${echapperXml(planche.titre)}</a></li>`);
  });

  // 4. La table des matieres, que la liseuse affiche dans son menu.
  fichiers.push({
    chemin: 'OEBPS/nav.xhtml',
    contenu: pageXhtml(
      titre,
      `  <nav epub:type="toc" id="toc">
    <h1>${echapperXml(t("Sommaire"))}</h1>
    <ol>
      <li><a href="titre.xhtml">${echapperXml(titre)}</a></li>
${sommaire.join('\n')}
    </ol>
  </nav>`
    ),
  });

  // 5. La description du livre : qui il est, ce qu'il contient, dans quel ordre.
  fichiers.push({
    chemin: 'OEBPS/content.opf',
    contenu: `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid" xml:lang="fr">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="uid">urn:uuid:${echapperXml(livre.identifiant)}</dc:identifier>
    <dc:title>${echapperXml(titre)}</dc:title>
    <dc:language>fr</dc:language>
    <dc:creator>CharacGen Studio</dc:creator>
    <meta property="dcterms:modified">${dateEpub(livre.date)}</meta>
    ${fixe ? '<meta property="rendition:layout">pre-paginated</meta>\n    <meta property="rendition:spread">auto</meta>' : ''}
  </metadata>
  <manifest>
${manifeste.join('\n')}
  </manifest>
  <spine>
${spine.join('\n')}
  </spine>
</package>
`,
  });

  return fichiers;
};

/**
 * Le strict necessaire de JSZip dont on a besoin ici. Le declarer evite
 * d'importer la bibliotheque, ce que le lanceur de tests ne saurait pas faire
 * depuis un fichier TypeScript.
 */
interface ZipMinimal {
  file(chemin: string, contenu: string, options?: { base64?: boolean; compression?: 'STORE' | 'DEFLATE' }): unknown;
}

/**
 * Range les fichiers dans une archive vide, dans l'ordre recu.
 *
 * `mimetype` est range sans compression, comme la norme l'exige. Les images
 * aussi : elles sont deja compressees, les recompresser coute du temps pour
 * rien.
 */
export const remplirArchiveEpub = (zip: ZipMinimal, fichiers: FichierEpub[]): void => {
  for (const f of fichiers) {
    const sansCompression = f.chemin === 'mimetype' || f.base64 === true;
    zip.file(f.chemin, f.contenu, {
      base64: f.base64 === true,
      compression: sansCompression ? 'STORE' : 'DEFLATE',
    });
  }
};
