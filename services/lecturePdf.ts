type FragmentPdf = {
  str: string;
  transform: number[];
  width: number;
  height: number;
  dir: string;
};

type FragmentPlace = { texte: string; gauche: number; droite: number; y: number; hauteur: number };
type Ligne = { y: number; fragments: FragmentPlace[] };
type Coupure = { ligne: Ligne; gauche: number; droite: number; finGauche: number; hauteur: number };

const texteLigne = (fragments: FragmentPlace[]) => fragments.map(({ texte }) => texte).join(" ");
const texteCourant = (items: (FragmentPdf | object)[]) =>
  items.map(item => "str" in item ? String(item.str) : "").join(" ");

/** Reconstitue les colonnes lorsqu’un même couloir sépare plusieurs rangées de texte. */
export const lirePagePdf = (items: (FragmentPdf | object)[], largeur: number) => {
  const texteBrut = texteCourant(items);
  const fragments = items.filter((item): item is FragmentPdf => "str" in item && typeof item.str === "string" && Boolean(item.str.trim()));
  const places = fragments.flatMap((f): FragmentPlace[] => {
    const [a, b, c, d, x, y] = f.transform;
    if (![a, b, c, d, x, y, f.width, f.height].every(Number.isFinite) || f.width <= 0 ||
        Math.abs(b) > Math.abs(a) * 0.1 || Math.abs(c) > Math.abs(d) * 0.1 || f.dir !== "ltr") return [];
    return [{ texte: f.str.trim(), gauche: x, droite: x + f.width, y, hauteur: f.height || Math.abs(d) }];
  });
  const lignes: Ligne[] = [];
  for (const fragment of places.sort((a, b) => b.y - a.y || a.gauche - b.gauche)) {
    const ligne = lignes.at(-1);
    if (ligne && ligne.y - fragment.y <= Math.max(1, Math.min(3, fragment.hauteur / 4))) ligne.fragments.push(fragment);
    else lignes.push({ y: fragment.y, fragments: [fragment] });
  }
  const coupures = lignes.flatMap((ligne): Coupure[] => {
    ligne.fragments.sort((a, b) => a.gauche - b.gauche);
    const premier = ligne.fragments[0];
    let finGauche = premier.droite;
    let meilleur: Coupure | undefined;
    for (const suivant of ligne.fragments.slice(1)) {
      const espace = suivant.gauche - finGauche;
      if (suivant.gauche - premier.gauche > largeur * 0.24 && espace >= Math.max(14, premier.hauteur * 2) &&
          (!meilleur || espace > meilleur.droite - meilleur.finGauche)) {
        meilleur = { ligne, gauche: premier.gauche, droite: suivant.gauche, finGauche, hauteur: premier.hauteur };
      }
      finGauche = Math.max(finGauche, suivant.droite);
    }
    return meilleur ? [meilleur] : [];
  });
  if (!coupures.length) return { texte: texteBrut, ordreIncertain: false };

  // Regrouper les lignes séparées par une gouttière aux mêmes marges.
  const groupes: Coupure[][] = [];
  for (const coupure of coupures) {
    const groupe = groupes.find(([a]) =>
      Math.abs(coupure.gauche - a.gauche) <= Math.max(8, a.hauteur * 1.5) &&
      Math.abs(coupure.droite - a.droite) <= Math.max(8, a.hauteur * 1.5));
    if (groupe) groupe.push(coupure);
    else groupes.push([coupure]);
  }
  groupes.sort((a, b) => b.length - a.length);
  const [colonne, autre] = groupes;
  if (places.length !== fragments.length || colonne.length < 3 || (autre && autre.length >= 3)) {
    return { texte: texteBrut, ordreIncertain: true };
  }
  const bordGauche = Math.max(...colonne.map(c => c.finGauche));
  const bordDroit = Math.min(...colonne.map(c => c.droite));
  if (bordDroit - bordGauche < 8) return { texte: texteBrut, ordreIncertain: true };
  const separation = (bordGauche + bordDroit) / 2;
  const margeGauche = Math.min(...colonne.map(c => c.gauche));
  const titreCentre = (ligne: Ligne) => {
    const premier = ligne.fragments[0];
    return premier.gauche > margeGauche + (bordDroit - margeGauche) * 0.55 &&
      premier.gauche < bordDroit - premier.hauteur / 2;
  };
  const cote = (f: FragmentPlace) => f.droite <= separation ? "gauche" : f.gauche >= separation ? "droite" : "travers";
  const groupesConfirmes = new Set(colonne.map(c => c.ligne));
  const blocs: string[] = [];
  let section: Ligne[] = [];
  let reordonne = false;
  let ordreIncertain = false;
  const cloreSection = () => {
    if (!section.length) return;
    const preuves = section.filter(ligne => groupesConfirmes.has(ligne)).length;
    if (preuves >= 3) {
      for (const colonne of ["gauche", "droite"]) {
        const texte = section.map(l => texteLigne(l.fragments.filter(f => cote(f) === colonne))).filter(Boolean).join("\n");
        if (texte) blocs.push(texte);
      }
      reordonne = true;
    } else {
      ordreIncertain ||= preuves > 0;
      blocs.push(section.map(l => texteLigne(l.fragments)).join("\n"));
    }
    section = [];
  };
  for (const ligne of lignes) {
    if (titreCentre(ligne) || ligne.fragments.some(f => cote(f) === "travers")) {
      cloreSection();
      blocs.push(texteLigne(ligne.fragments));
    } else {
      section.push(ligne);
    }
  }
  cloreSection();
  return reordonne ? { texte: blocs.join("\n\n"), ordreIncertain } : { texte: texteBrut, ordreIncertain: true };
};
