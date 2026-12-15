import { t } from '../services/langue';

type Choix = 'validee' | 'a-corriger';

export default function CommandesValidationPlanche({ choix, onChoisir, disabled }: {
  choix?: string;
  onChoisir: (choix: Choix) => void;
  disabled?: boolean;
}) {
  return (
    <div role="group" aria-label={t("Décision pour cette planche")} className="storyboard-choix">
      <button type="button" className="storyboard__outil" onClick={() => onChoisir('validee')}
        aria-pressed={choix === 'validee'} disabled={disabled}>{t("Valider la planche")}</button>
      <button type="button" className="storyboard__outil" onClick={() => onChoisir('a-corriger')}
        aria-pressed={choix === 'a-corriger'} disabled={disabled}>{t("Marquer à corriger")}</button>
    </div>
  );
}
