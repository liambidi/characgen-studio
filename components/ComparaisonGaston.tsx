import { useRef } from 'react';
import { t } from '../services/langue';
import type { Scene } from '../types';

// Coordonnées en pourcentage de la planche baobab-04, affichée sans recadrage.
const reperes = [
  { nom: 'Gaston', extrait: 'Il', description: 'Gaston', x: 25, y: 34, taille: 32,
    explication: 'Le pronom « Il » devient « Gaston » pour préciser qui fait le geste.' },
  { nom: 'Le geste', extrait: 'tendit', description: 'tend', x: 42, y: 44, taille: 30,
    explication: 'Le verbe « tend » se traduit dans l’image par les bras tendus de Gaston.' },
  { nom: 'Le panier', extrait: 'un petit panier tressé', description: 'un petit panier tressé', x: 57, y: 41, taille: 23,
    explication: 'Le tressage décrit dans le récit reste visible sur le panier.' },
  { nom: 'Madame Odette', extrait: 'la chouette', description: 'Madame Odette', x: 84, y: 33, taille: 31,
    explication: 'La fiche du casting permet de reconnaître Madame Odette derrière « la chouette ».' },
];

function souligner(texte: string, mot: string) {
  const debut = texte.indexOf(mot);
  if (debut < 0) return texte;
  return <>{texte.slice(0, debut)}<mark>{mot}</mark>{texte.slice(debut + mot.length)}</>;
}

export default function ComparaisonGaston({ scene, extrait, selection, choisir }: {
  scene: Scene;
  extrait: string;
  selection?: number;
  choisir: (index: number) => void;
}) {
  const actif = reperes[selection ?? 0];
  const grille = useRef<HTMLDivElement>(null);
  const examiner = (index: number) => {
    choisir(index);
    grille.current?.scrollIntoView({ block: 'nearest' });
  };
  return (
    <section className="comparaison" aria-label={t("Du manuscrit à l’illustration")}>
      <div className="comparaison__choix">
        {reperes.map(({ nom }, index) => (
          <button key={nom} type="button" className="tutoriel__choix-bouton"
            aria-pressed={actif === reperes[index]} onClick={() => examiner(index)}>{t(nom)}</button>
        ))}
      </div>
      <div className="comparaison__grille" ref={grille}>
        <div>
          <h4>{t("Manuscrit original")}</h4>
          <blockquote>{souligner(extrait, actif.extrait)}</blockquote>
          <h4>{t("Description d’origine")}</h4>
          <p>{souligner(scene.description, actif.description)}</p>
        </div>
        <figure>
          <img src={scene.imageUrl} alt={t("Gaston tend un petit panier tressé à Madame Odette.")} />
          <span aria-hidden="true" style={{ left: actif.x + '%', top: actif.y + '%', width: actif.taille + '%' }} />
        </figure>
      </div>
      <p className="comparaison__legende" aria-live="polite">{t(actif.explication)}</p>
    </section>
  );
}
