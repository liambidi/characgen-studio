import { t } from '../services/langue';

export default function LienRecueil({ className }: { className: string }) {
  return (
    <a className={className}
      href={`${import.meta.env.BASE_URL}recits/Les-Recits-du-Grand-Baobab-impression-16x24.pdf`}
      target="_blank" rel="noopener">
      <i className="fas fa-file-pdf" aria-hidden="true" />
      {t("Ouvrir le recueil · PDF de 119 pages")}
      <span className="sr-only"> {t("(nouvel onglet)")}</span>
    </a>
  );
}
