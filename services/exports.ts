/**
 * Les sorties du livre fini : PDF, Web, EPUB.
 *
 * Depuis le 2026-12-10, le livre n'a plus qu'un format, 16 x 24 cm, et ses
 * illustrations sont toutes en 2:3. Ce qui se choisit encore, c'est la forme du
 * livre une fois fini, selon ce qu'on veut en faire :
 *
 * - PDF : pour imprimer ou envoyer, une page de 16 x 24 cm par planche ;
 * - Web : une archive ZIP avec une page HTML, lisible hors connexion ;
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

import { Scene } from '../types';
import { detailImage } from './dataService';
import { FORMAT_LIVRE } from './formats';
import { construireEpub, remplirArchiveEpub, PlancheEpub } from './epub';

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

/** Le titre transforme en nom de fichier sans accent ni espace. */
const nomDeFichier = (titre: string): string =>
  titre.replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '_') || 'Livre';

/** Le titre affiche, jamais vide. */
const titreDuLivre = (titre: string): string => titre.trim() || 'Sans titre';

/** Le texte d'une planche : le passage du recit, ou a defaut la description. */
const texteDe = (scene: Scene): string => scene.originalTextExcerpt?.trim() || scene.description || '';

// ---------------------------------------------------------------------------
// PDF
// ---------------------------------------------------------------------------

/**
 * Fabrique le PDF page par page, en 16 x 24 cm.
 *
 * `surProgression` recoit un pourcentage de 0 a 100, pour la barre du bouton.
 */
export const exporterPdf = async (
  scenes: Scene[],
  titre: string,
  surProgression: (pourcent: number) => void = () => {}
): Promise<void> => {
  const { jsPDF } = await import('jspdf');
  const titreAffiche = titreDuLivre(titre);

  const largeur = FORMAT_LIVRE.largeurMm;
  const hauteur = FORMAT_LIVRE.hauteurMm;
  const marge = Math.round(Math.min(largeur, hauteur) * 0.08);

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [largeur, hauteur],
    compress: true,
  });

  // --- Couverture ---
  pdf.setFillColor(252, 251, 249);
  pdf.rect(0, 0, largeur, hauteur, 'F');

  pdf.setDrawColor(24, 24, 27);
  pdf.setLineWidth(1.2);
  pdf.rect(marge * 0.6, marge * 0.6, largeur - marge * 1.2, hauteur - marge * 1.2);

  pdf.setFont('times', 'bold');
  pdf.setTextColor(24, 24, 27);
  const tailleTitre = Math.min(42, Math.max(20, largeur / 6));
  pdf.setFontSize(tailleTitre);

  const lignesTitre = pdf.splitTextToSize(titreAffiche.toUpperCase(), largeur - marge * 3);
  const hauteurTitre = lignesTitre.length * tailleTitre * 0.4;
  pdf.text(lignesTitre, largeur / 2, hauteur * 0.38 - hauteurTitre / 2, { align: 'center' });

  pdf.setFillColor(178, 34, 34);
  pdf.rect(largeur / 2 - 15, hauteur * 0.38 + hauteurTitre / 2 + 6, 30, 1.5, 'F');

  pdf.setFont('times', 'italic');
  pdf.setFontSize(11);
  pdf.setTextColor(90, 90, 95);
  pdf.text('Une création graphique assistée par IA', largeur / 2, hauteur * 0.86, { align: 'center' });

  // --- Planches ---
  for (let i = 0; i < scenes.length; i++) {
    const scene = scenes[i];
    surProgression(Math.round(((i + 1) / (scenes.length + 1)) * 100));

    pdf.addPage([largeur, hauteur], 'portrait');
    pdf.setFillColor(255, 255, 255);
    pdf.rect(0, 0, largeur, hauteur, 'F');

    // L'image occupe les deux tiers hauts, sans deformation.
    const zoneImageHauteur = hauteur * 0.62 - marge;
    const zoneImageLargeur = largeur - marge * 2;

    if (scene.imageUrl) {
      const { largeur: lNat, hauteur: hNat } = await mesurerImage(scene.imageUrl);
      const echelle = Math.min(zoneImageLargeur / lNat, zoneImageHauteur / hNat);
      const lFinale = lNat * echelle;
      const hFinale = hNat * echelle;

      // Le format annonce doit correspondre au contenu reel, sinon l'insertion
      // echoue. Google renvoie parfois du WebP.
      const formatImage = FORMATS_JSPDF[detailImage(scene.imageUrl).extension] || 'PNG';

      pdf.addImage(
        scene.imageUrl,
        formatImage,
        (largeur - lFinale) / 2,
        marge + (zoneImageHauteur - hFinale) / 2,
        lFinale,
        hFinale,
        undefined,
        'MEDIUM'
      );
    }

    // Lieu, en petites capitales
    let curseurY = hauteur * 0.62 + marge * 0.5;
    if (scene.location) {
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(7);
      pdf.setTextColor(120, 120, 125);
      pdf.text(scene.location.toUpperCase(), largeur / 2, curseurY, { align: 'center' });
      curseurY += 6;
    }

    // Titre de la planche
    pdf.setFont('times', 'bold');
    pdf.setFontSize(Math.min(20, largeur / 12));
    pdf.setTextColor(24, 24, 27);
    const lignesTitrePlanche = pdf.splitTextToSize(scene.title, largeur - marge * 2);
    pdf.text(lignesTitrePlanche.slice(0, 2), largeur / 2, curseurY, { align: 'center' });
    curseurY += lignesTitrePlanche.slice(0, 2).length * 7 + 4;

    // Texte original du passage
    const texte = texteDe(scene);
    if (texte) {
      pdf.setFont('times', 'normal');
      pdf.setFontSize(9.5);
      pdf.setTextColor(45, 45, 50);

      const lignes = pdf.splitTextToSize(texte, largeur - marge * 2.4);
      const lignesDisponibles = Math.max(0, Math.floor((hauteur - marge - curseurY) / 4.6));
      const aAfficher = lignes.slice(0, lignesDisponibles);
      if (lignes.length > lignesDisponibles && aAfficher.length > 0) {
        aAfficher[aAfficher.length - 1] = aAfficher[aAfficher.length - 1] + ' [...]';
      }
      pdf.text(aAfficher, largeur / 2, curseurY, { align: 'center', lineHeightFactor: 1.45 });
    }

    // Numero de planche
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7);
    pdf.setTextColor(150, 150, 155);
    pdf.text(String(i + 1), largeur / 2, hauteur - marge * 0.35, { align: 'center' });
  }

  pdf.save(`${nomDeFichier(titreAffiche)}_16x24.pdf`);
  surProgression(100);
};

// ---------------------------------------------------------------------------
// Web
// ---------------------------------------------------------------------------

/**
 * Exporte le livre en HTML dans une archive ZIP : images a part, page legere.
 * En un seul fichier, les images encodees produisaient plusieurs dizaines de
 * megaoctets.
 */
export const exporterWeb = async (scenes: Scene[], titre: string): Promise<void> => {
  const [{ default: JSZip }, { default: saveAs }] = await Promise.all([
    import('jszip'),
    import('file-saver'),
  ]);
  const titreAffiche = titreDuLivre(titre);

  const zip = new JSZip();
  const dossierImages = zip.folder('images');

  const echapper = (t: string) => (t || '').replace(/[&<>"]/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] || c));

  const planches = scenes.map((scene, index) => {
    const img = detailImage(scene.imageUrl);
    const nomImage = `planche_${String(index + 1).padStart(2, '0')}.${img.extension}`;
    if (scene.imageUrl) dossierImages?.file(nomImage, img.donnees, { base64: true });

    return `
    <section class="planche">
      <figure><img src="images/${nomImage}" alt="${echapper(scene.title)}" loading="lazy"></figure>
      <div class="texte">
        ${scene.location ? `<p class="lieu">${echapper(scene.location)}</p>` : ''}
        <h2>${echapper(scene.title)}</h2>
        <p class="recit">${echapper(texteDe(scene))}</p>
      </div>
    </section>`;
  }).join('\n');

  // Les styles sont ecrits dans le fichier : il reste lisible sans connexion.
  const html = `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${echapper(titreAffiche)}</title>
<style>
  :root { --papier: #fcfbf9; --encre: #1a1a1d; --discret: #6b6b70; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #1c1917; font-family: Georgia, "Times New Roman", serif; color: var(--encre); }
  .livre { max-width: 900px; margin: 0 auto; background: var(--papier); }
  .couverture { min-height: 100vh; display: flex; flex-direction: column; align-items: center; justify-content: center;
                text-align: center; padding: 3rem 2rem; border-bottom: 1px solid #e5e3df; }
  .couverture h1 { font-size: clamp(2.5rem, 8vw, 5rem); margin: 0 0 1.5rem; letter-spacing: -0.02em; line-height: 1.05; }
  .filet { width: 120px; height: 4px; background: #b22222; margin: 0 auto 2rem; }
  .couverture p { font-style: italic; color: var(--discret); font-size: 1.1rem; }
  .planche { min-height: 100vh; display: flex; flex-direction: column; justify-content: center;
             padding: 2rem; border-bottom: 6px solid #f0eeea; page-break-after: always; }
  figure { margin: 0 0 2rem; }
  img { max-width: 100%; max-height: 85vh; height: auto; display: block; margin: 0 auto; box-shadow: 0 10px 40px rgba(0,0,0,.18); }
  .texte { max-width: 62ch; margin: 0 auto; text-align: center; }
  .lieu { font-family: system-ui, sans-serif; font-size: .7rem; letter-spacing: .2em; text-transform: uppercase;
          color: var(--discret); margin: 0 0 .75rem; }
  h2 { font-size: clamp(1.5rem, 4vw, 2.5rem); margin: 0 0 1.5rem; line-height: 1.15; }
  .recit { font-size: 1.05rem; line-height: 1.9; text-align: left; white-space: pre-wrap; }
  @media print { body { background: #fff; } .planche { min-height: auto; } }
</style>
</head>
<body>
  <div class="livre">
    <header class="couverture">
      <h1>${echapper(titreAffiche)}</h1>
      <div class="filet"></div>
      <p>Une création graphique assistée par IA</p>
    </header>
${planches}
  </div>
</body>
</html>`;

  zip.file('livre.html', html);
  const contenu = await zip.generateAsync({ type: 'blob' });
  saveAs(contenu, `${nomDeFichier(titreAffiche)}_Web.zip`);
};

// ---------------------------------------------------------------------------
// EPUB
// ---------------------------------------------------------------------------

/**
 * Exporte le livre en EPUB 3, pour une liseuse. La fabrication elle-meme est
 * dans `services/epub.ts`, testee a part ; ici, on ne fait que preparer les
 * planches et telecharger le resultat.
 */
export const exporterEpub = async (scenes: Scene[], titre: string): Promise<void> => {
  const [{ default: JSZip }, { default: saveAs }] = await Promise.all([
    import('jszip'),
    import('file-saver'),
  ]);
  const titreAffiche = titreDuLivre(titre);

  const planches: PlancheEpub[] = scenes.map((scene) => {
    const img = scene.imageUrl ? detailImage(scene.imageUrl) : null;
    return {
      titre: scene.title,
      lieu: scene.location,
      texte: texteDe(scene),
      image: img && img.donnees ? { donnees: img.donnees, type: img.type, extension: img.extension } : undefined,
    };
  });

  const fichiers = construireEpub({
    titre: titreAffiche,
    identifiant: crypto.randomUUID(),
    date: new Date(),
    planches,
  });

  const zip = new JSZip();
  remplirArchiveEpub(zip, fichiers);
  const contenu = await zip.generateAsync({ type: 'blob', mimeType: 'application/epub+zip' });
  saveAs(contenu, `${nomDeFichier(titreAffiche)}.epub`);
};
