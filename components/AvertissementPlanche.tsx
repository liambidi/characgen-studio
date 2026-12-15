import React from 'react';
import { t } from '../services/langue';

const AvertissementPlanche: React.FC<{ className?: string; avecRelance?: boolean }> = ({
  className = '',
  avecRelance = false,
}) => (
  <div
    className={`bg-amber-500/10 border border-amber-500/25 rounded-xl p-4 flex items-start gap-3 ${className}`}
  >
    <i className="fas fa-clone text-amber-300 mt-0.5" aria-hidden="true"></i>
    <div className="flex flex-col gap-1 min-w-0">
      <p className="text-sm font-semibold text-amber-200">
        {t("Un personnage peut apparaître en double")}
      </p>
      <p className="text-xs text-amber-100/80 leading-relaxed">
        {t("Vérifiez que chaque personnage apparaît une seule fois et que l’image représente le moment retenu dans le découpage.")}{' '}
        {avecRelance
          ? t("Si vous repérez un écart, marquez la planche à corriger et relancez cette vignette.")
          : t("Si cela arrive, la vignette concernée pourra être relancée seule, sans refaire tout le storyboard.")}
      </p>
    </div>
  </div>
);

export default AvertissementPlanche;
