import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { AppStep } from '../types';
import { lirePreference, ecrirePreference } from '../services/dataService';
import '../styles/rail.css';
import { langueCourante,t } from '../services/langue';

/**
 * La navigation du projet, en colonne.
 *
 * CE QU'ELLE REMPLACE
 *
 * Un bandeau colle en haut, haut de 64 pixels, qui portait sept gelules dans
 * une barre a defilement horizontal. Sur une fenetre etroite, quatre etapes
 * sur sept sortaient du cadre et un degrade servait a le signaler.
 *
 * CE QU'ELLE AJOUTE, ET QUE LE BANDEAU NE POUVAIT PAS PORTER
 *
 * L'etat de chaque etape. Une rangee de gelules dit ou l'on est ; une colonne
 * dit en plus ce qui est fait, ce qui est encore ferme, et combien il y a de
 * choses dans chaque etape. L'information ne repose jamais sur la seule
 * couleur : une etape faite porte une coche, une etape fermee porte un cadenas
 * et l'attribut disabled, l'etape en cours porte une barre et aria-current.
 */

export interface EtapeRail {
  value: AppStep;
  label: string;
  /** Classe Font Awesome, affichee quand le rail est replie. */
  icon: string;
  accessible: boolean;
  faite: boolean;
  /** Combien il y a dans cette etape. Jamais une repetition de l'etat. */
  compte?: string;
}

export interface SousActionRail {
  libelle: string;
  compte?: string;
  actif: boolean;
  onClick: () => void;
}

interface RailProps {
  etapes: EtapeRail[];
  courante: AppStep;
  onEtape: (etape: AppStep) => void;
  titreProjet: string;
  sousTitre: string;
  onAccueil: () => void;
  /** Sous-actions de l'etape en cours, depliees sous elle. */
  sousActions?: SousActionRail[];
  /** Boutons du bas : sauvegarde, aide, arret de generation. */
  pied: React.ReactNode;
}

const CLE_REPLI = 'characgen_rail_replie';

const Rail: React.FC<RailProps> = ({
  etapes, courante, onEtape, titreProjet, sousTitre, onAccueil, sousActions, pied,
}) => {
  const [replie, setReplie] = useState(() => lirePreference(CLE_REPLI) === 'oui');
  const [mobileOuvert, setMobileOuvert] = useState(false);
  const boutonEtapes = useRef<HTMLButtonElement>(null);
  const navigationId = useId();
  const fermerEtapes = () => {
    setMobileOuvert(false);
    boutonEtapes.current?.focus();
  };

  const basculerRepli = useCallback(() => {
    setReplie(prec => {
      ecrirePreference(CLE_REPLI, prec ? 'non' : 'oui');
      return !prec;
    });
  }, []);

  /**
   * Les raccourcis. Alt plutot que les chiffres nus : le projet est fait de
   * champs de saisie, et taper « 3 » dans la description d'un personnage ne
   * doit pas changer d'etape. Le filtre sur la cible reste malgre tout, parce
   * qu'un raccourci qui depend d'une seule condition finit toujours par se
   * declencher au mauvais moment.
   */
  useEffect(() => {
    const surTouche = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || document.querySelector('dialog[open], [aria-modal="true"]:not(dialog)')) return;
      const cible = e.target as HTMLElement | null;
      if (cible) {
        const balise = cible.tagName;
        if (balise === 'INPUT' || balise === 'TEXTAREA' || balise === 'SELECT' || cible.isContentEditable) return;
      }

      if (e.key.toLowerCase() === 'b') { e.preventDefault(); basculerRepli(); return; }

      const rang = Number(e.key);
      if (Number.isInteger(rang) && rang >= 1 && rang <= etapes.length) {
        const cherchee = etapes[rang - 1];
        if (cherchee.accessible) { e.preventDefault(); onEtape(cherchee.value); }
        return;
      }

      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const ouvertes = etapes.filter(et => et.accessible);
        const index = ouvertes.findIndex(et => et.value === courante);
        const suivante = ouvertes[index + (e.key === 'ArrowDown' ? 1 : -1)];
        if (suivante) { e.preventDefault(); onEtape(suivante.value); }
      }
    };
    window.addEventListener('keydown', surTouche);
    return () => window.removeEventListener('keydown', surTouche);
  }, [etapes, courante, onEtape, basculerRepli]);

  return (
    <div
      className={`rail${replie ? ' rail--replie' : ''}`}
      onBlur={(event) => {
        if (mobileOuvert && !event.currentTarget.contains(event.relatedTarget)) setMobileOuvert(false);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && mobileOuvert) fermerEtapes();
      }}
    >
      <button
        type="button"
        className="rail__replier"
        onClick={basculerRepli}
        aria-label={replie ? t("Deplier la navigation (Alt B)") : t("Replier la navigation (Alt B)")}
        title={replie ? t("Deplier, Alt B") : t("Replier, Alt B")}
      >
        <i className={`fas ${replie ? 'fa-angle-right' : 'fa-angle-left'}`} aria-hidden="true"></i>
      </button>

      {/* L'enseigne ramene a l'accueil, comme sur la plupart des sites. Le
          libelle accessible dit ce que fait le clic : un lecteur d'ecran
          n'annoncerait sinon que le nom du produit. */}
      <button
        type="button"
        className="rail__marque"
        onClick={onAccueil}
        aria-label={t("CharacGen Studio, enregistrer et revenir a l'accueil")}
        title={t("Enregistrer et revenir a l'accueil")}
      >
        <span className="rail__sceau" aria-hidden="true"><i className="fas fa-book-open"></i></span>
        <span className="rail__nom">CharacGen <span>Studio</span></span>
      </button>

      <button type="button" className="rail__projet" onClick={onAccueil} title={t("Enregistrer et revenir a l’accueil")}>
        <span className="text-indigo-200 text-sm">← {langueCourante()==="fr"?"Accueil":"Home"}</span>
        <b>{titreProjet || t("Recit sans titre")}</b>
        <small>{sousTitre}</small>
      </button>

      <button
        ref={boutonEtapes}
        type="button"
        className="rail__etapes-mobile"
        aria-expanded={mobileOuvert}
        aria-controls={navigationId}
        onClick={() => setMobileOuvert(ouvert => !ouvert)}
      >
        <i className="fas fa-list-ol" aria-hidden="true"></i>
        <span>{sousTitre}</span>
        <i className={`fas ${mobileOuvert ? 'fa-chevron-up' : 'fa-chevron-down'}`} aria-hidden="true"></i>
      </button>
      <nav id={navigationId} className="rail__nav" aria-label={t("Étapes du projet")}>
        {etapes.map((etape, i) => {
          const courant = etape.value === courante;
          const etat = !etape.accessible
            ? t(", pas encore accessible")
            : etape.faite ? t(", terminee") : '';
          return (
            <React.Fragment key={etape.value}>
              {[0,3,6].includes(i) && <span className="phase">{(langueCourante()==='fr'?['Préparer','Illustrer','Publier']:['Prepare','Illustrate','Publish'])[i/3]}</span>}
              <button
                type="button"
                className={`rail__etape${courant ? ' est-courante' : ''}${etape.faite && !courant ? ' est-faite' : ''}`}
                onClick={() => {
                  if (mobileOuvert) fermerEtapes();
                  onEtape(etape.value);
                }}
                disabled={!etape.accessible}
                aria-current={courant ? 'step' : undefined}
                aria-label={t("{0}, etape {1} sur {2}{3}{4}", etape.label, i + 1, etapes.length, etat, etape.compte ? `, ${etape.compte}` : '')}
                title={replie ? `${etape.label}${etape.compte ? ` · ${etape.compte}` : ''}` : undefined}
              >
                <span className="rail__rang" aria-hidden="true">
                  {replie
                    ? <i className={`fas ${etape.accessible ? etape.icon : 'fa-lock'}`}></i>
                    : String(i + 1).padStart(2, '0')}
                </span>
                <span className="rail__libelle">{etape.label}</span>
                <span className="rail__compte">{!etape.accessible ? <i className="fas fa-lock" aria-hidden="true"/> : etape.compte || (etape.faite ? <i className="fas fa-check" aria-hidden="true"/> : '')}</span>
              </button>

              {courant && sousActions && sousActions.length > 0 && (
                <div className="rail__sous">
                  {sousActions.map(action => (
                    <button
                      key={action.libelle}
                      type="button"
                      onClick={action.onClick}
                      aria-pressed={action.actif}
                    >
                      {action.libelle}
                      {action.compte !== undefined && <span>{action.compte}</span>}
                    </button>
                  ))}
                </div>
              )}
            </React.Fragment>
          );
        })}
      </nav>

      <div className="rail__pied">{pied}</div>
    </div>
  );
};

export default Rail;
