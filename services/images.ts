/** Extension, type MIME et données d'une image encodée en base64. */
export const detailImage = (dataUrl?: string): { extension: string; donnees: string; type: string } => {
  const correspondance = /^data:(image\/([a-z+]+));base64,(.*)$/s.exec(dataUrl || "");
  if (!correspondance) {
    return { extension: "png", donnees: (dataUrl || "").split(",")[1] || "", type: "image/png" };
  }
  const sousType = correspondance[2];
  return {
    extension: sousType === "jpeg" ? "jpg" : sousType,
    donnees: correspondance[3],
    type: correspondance[1],
  };
};
/** Les originaux restent dans le projet et les exports. */
const referencesOptimisees = new Map<string, Promise<string>>();
const fabriquerReference = async (url: string): Promise<string> => {
  if (typeof document === "undefined" || url.length < 190_000) return url;
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
    const echelle = Math.min(1, 1024 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * echelle));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * echelle));
    const contexte = canvas.getContext("2d");
    if (!contexte) return url;
    contexte.drawImage(image, 0, 0, canvas.width, canvas.height);
    const compressee = canvas.toDataURL("image/webp", 0.83);
    return compressee.length < url.length ? compressee : url;
  } catch {
    return url;
  }
};

export const optimiserReference = (url: string): Promise<string> => {
  const existante = referencesOptimisees.get(url);
  if (existante) return existante;
  if (referencesOptimisees.size >= 24) {
    const ancienne = referencesOptimisees.keys().next().value;
    if (ancienne !== undefined) referencesOptimisees.delete(ancienne);
  }
  const nouvelle = fabriquerReference(url);
  referencesOptimisees.set(url, nouvelle);
  return nouvelle;
};

type Portrait = { url: string; vueUnique: boolean };
const portraitsOptimises = new Map<string, Promise<Portrait>>();
const typeReference = /^data:image\/(?:png|jpeg|webp);base64,/i;

const separerVues = (image: HTMLImageElement): number | undefined => {
  const largeur = 180;
  const hauteur = 120;
  const analyse = document.createElement("canvas");
  analyse.width = largeur;
  analyse.height = hauteur;
  const ctx = analyse.getContext("2d", { willReadFrequently: true });
  if (!ctx) return;
  ctx.drawImage(image, 0, 0, largeur, hauteur);
  const pixels = ctx.getImageData(0, 0, largeur, hauteur).data;
  const encre = Array.from({ length: largeur }, (_, x) => {
    let compte = 0;
    for (let y = 0; y < hauteur; y++) {
      const i = (y * largeur + x) * 4;
      if (pixels[i + 3] > 128 && Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) < 226) compte++;
    }
    return compte;
  });
  const gouttiere = (centre: number) => {
    const rayon = 13;
    const blancs = encre.slice(centre - rayon, centre + rayon).map(compte => compte < 3);
    // Au moins cinq colonnes claires consécutives près de la séparation prévue.
    const debut = blancs.findIndex((blanc, i) => blanc && blancs.slice(i, i + 5).filter(Boolean).length === 5);
    return debut < 0 ? undefined : centre - rayon + debut + 2;
  };
  const gauche = gouttiere(60);
  const droite = gouttiere(120);
  if (gauche === undefined || droite === undefined) return;
  const bandes = [encre.slice(0, gauche), encre.slice(gauche, droite), encre.slice(droite)];
  if (bandes.some(bande => bande.reduce((a, b) => a + b, 0) < bande.length * hauteur * 0.035)) return;
  return Math.round(gauche * image.naturalWidth / largeur);
};

const preparerPortrait = async (url: string): Promise<Portrait> => {
  const repli = async () => ({ url: await optimiserReference(url), vueUnique: false });
  if (typeof document === "undefined" || !typeReference.test(url)) return repli();
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
    const ratio = image.naturalWidth / image.naturalHeight;
    if (ratio < 1.3 || ratio > 1.85 || image.naturalWidth < 360) return repli();
    const separation = separerVues(image);
    if (!separation) return repli();
    const echelle = Math.min(1, 900 / image.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(separation * echelle);
    canvas.height = Math.round(image.naturalHeight * echelle);
    const ctx = canvas.getContext("2d");
    if (!ctx) return repli();
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, separation, image.naturalHeight, 0, 0, canvas.width, canvas.height);
    return { url: canvas.toDataURL("image/jpeg", 0.86), vueUnique: true };
  } catch {
    return repli();
  }
};

/** Une fiche à trois vues reste intacte dans le projet. */
export const portraitDeReference = (url: string) => {
  const existant = portraitsOptimises.get(url);
  if (existant) return existant;
  if (portraitsOptimises.size >= 24) {
    const ancien = portraitsOptimises.keys().next().value;
    if (ancien !== undefined) portraitsOptimises.delete(ancien);
  }
  const nouveau = preparerPortrait(url);
  portraitsOptimises.set(url, nouveau);
  return nouveau;
};

/** Une mosaïque de références occupe l'emplacement d'une seule image fournisseur. */
export const composerReferencesGroupe = async (portraits: { id: string; url: string }[]) => {
  if (typeof document === "undefined") return;
  const charges = await Promise.all(portraits.map(async ({ id, url }) => {
    if (!typeReference.test(url)) return;
    const portrait = await portraitDeReference(url);
    const image = new Image();
    image.src = portrait.url;
    try {
      await image.decode();
      return { id, image };
    } catch {
      return undefined;
    }
  }));
  const disponibles = charges.filter(charge => charge !== undefined);
  if (disponibles.length < 2) return;
  const colonnes = Math.min(3, disponibles.length);
  const cellule = 300;
  const canvas = document.createElement("canvas");
  canvas.width = colonnes * cellule;
  canvas.height = Math.ceil(disponibles.length / colonnes) * cellule;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.fillStyle = "#ddd";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  disponibles.forEach(({ image }, i) => {
    const x = (i % colonnes) * cellule;
    const y = Math.floor(i / colonnes) * cellule;
    const echelle = (cellule - 16) / Math.max(image.naturalWidth, image.naturalHeight);
    const largeur = image.naturalWidth * echelle;
    const hauteur = image.naturalHeight * echelle;
    ctx.fillStyle = "#fff";
    ctx.fillRect(x + 2, y + 2, cellule - 4, cellule - 4);
    ctx.drawImage(image, x + (cellule - largeur) / 2, y + (cellule - hauteur) / 2, largeur, hauteur);
  });
  return { imageUrl: canvas.toDataURL("image/jpeg", 0.86), ids: disponibles.map(({ id }) => id) };
};
