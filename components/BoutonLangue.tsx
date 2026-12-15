import { changerLangue, langueCourante, t } from '../services/langue';

export default function BoutonLangue({ className }: { className: string }) {
  const cible = langueCourante() === 'fr' ? 'en' : 'fr';
  const libelle = t('Passer le site en anglais');

  return (
    <button type="button" className={className} aria-label={libelle} title={libelle}
      onClick={() => changerLangue(cible)}>
      <i className="fas fa-globe" aria-hidden="true"></i>
      <span lang={cible}>{cible.toUpperCase()}</span>
    </button>
  );
}
