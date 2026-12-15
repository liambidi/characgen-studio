import React, { useState } from 'react';
import { lirePreference, ecrirePreference } from '../services/dataService';
import { FORMAT_LIVRE } from '../services/formats';
import { AppStep } from '../types';
import { t } from '../services/langue';

interface OnboardingTourProps {
  step: AppStep;
}

/** Un conseil par étape du parcours. */
const TUTORIAL_CONTENT: Record<number, { title: string; content: string; icon: string; stepNumber: number }> = {
  [AppStep.UPLOAD]: {
    title: "Bienvenue dans le Studio",
    content: "Relisez le texte extrait, puis lancez l’inventaire des personnages et des lieux.",
    icon: "fa-file-import",
    stepNumber: 1
  },
  [AppStep.REVIEW_CHARS]: {
    title: "Le casting",
    content: "Voici les personnages détectés. C'est le moment le plus important : vérifiez leur description physique, car c'est elle qui sera dessinée. Choisissez aussi le style artistique du livre, en haut de l'écran.",
    icon: "fa-users",
    stepNumber: 2
  },
  [AppStep.REVIEW_ENVIRONMENTS]: {
    title: "Les décors",
    content: "Les lieux où l'action revient plusieurs fois. Ils serviront de référence de couleur et d'architecture aux illustrations de scènes. Le bouton Chercher relit votre texte si un lieu manque.",
    icon: "fa-tree",
    stepNumber: 3
  },
  [AppStep.GENERATION_HUB]: {
    title: "La galerie",
    content: "Les fiches de personnages et de décors se dessinent ici. Ces images servent de référence à toutes les scènes qui suivent. Un visage ne vous plaît pas : régénérez la fiche, ou retouchez-la à la baguette.",
    icon: "fa-images",
    stepNumber: 4
  },
  [AppStep.SCENE_REVIEW]: {
    title: "Découpage en scènes",
    content: "Votre récit est découpé en scènes. Vérifiez les personnages et le décor de chacune. Vous pouvez réordonner, insérer ou retirer des scènes.",
    icon: "fa-list-ol",
    stepNumber: 5
  },
  [AppStep.SCENE_GALLERY]: {
    title: "Le storyboard",
    content: "L'IA combine les visages de l'étape 4 avec les actions des scènes. Chaque illustration peut être téléchargée, régénérée ou retouchée. Le bouton Arrêter interrompt la série sans rien perdre.",
    icon: "fa-film",
    stepNumber: 6
  },
  [AppStep.FINAL_BOOK]: {
    title: "Votre livre",
    content: "Feuilletez le livre, puis choisissez « Exporter le livre » pour obtenir un PDF au format {0}, un EPUB ou une archive Web.",
    icon: "fa-book-open",
    stepNumber: 7
  }
};

const OnboardingTour: React.FC<OnboardingTourProps> = ({ step }) => {
  const contenu = TUTORIAL_CONTENT[step];
  const cle = `characgen_tuto_step_${step}`;
  const [ouvert, changer] = useState(() => step === AppStep.UPLOAD && !window.matchMedia('(max-width: 900px)').matches && !lirePreference(cle));
  if (!contenu) return null;
  return <details className="conseil-etape" open={ouvert} onToggle={event => changer(event.currentTarget.open)}>
    <summary><i className="fas fa-lightbulb mr-2" aria-hidden="true" />{t(contenu.title)}</summary>
    <div className="flex flex-wrap items-center gap-x-4">
      <p className="flex-1 basis-64">{t(contenu.content, FORMAT_LIVRE.dimensions)}</p>
      <button type="button" className="min-h-11 underline" onClick={() => {
        ecrirePreference(cle, 'true');
        changer(false);
      }}>{t("Compris")}</button>
    </div>
  </details>;
};

export default OnboardingTour;
