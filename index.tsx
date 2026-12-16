import React, { useEffect, useState, useSyncExternalStore } from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import FrontiereErreur from './components/FrontiereErreur';
import type { LienCompte } from './components/CompteModal';
import { lireCompte, type EtatCompte } from './services/compteService';
import { setCompteGemini } from './services/accesGemini';
import { ecrirePreference, lirePreference } from './services/dataService';
import './index.css';
import './styles/epreuves.css';
import './styles/parcours.css';
import './styles/reprise.css';
import { appliquerLangueAuDocument, chargerTraductions, langueCourante, suivreLangue, t } from './services/langue';

const extraireLien = (): LienCompte | null => {
  const fragment = new URLSearchParams(location.hash.slice(1));
  const confirmation = fragment.get('confirmation_token');
  const recuperation = fragment.get('recovery_token');
  if (!confirmation && !recuperation) return null;
  history.replaceState(null, '', location.pathname + location.search);
  return confirmation ? { action: 'confirmation', token: confirmation }
    : { action: 'nouveau-mot-de-passe', token: recuperation! };
};
const lienInitial = extraireLien();
const CLE_DERNIER_COMPTE = 'characgen_compte_brouillons';
const sessionInitiale = window.top === window
  ? lireCompte(AbortSignal.timeout(6000)).catch(() => null)
  : Promise.resolve<EtatCompte>({ compte: null });

function Studio() {
  useSyncExternalStore(suivreLangue, langueCourante);
  const [etat, setEtat] = useState<EtatCompte | null>(null);
  const [compteHorsLigne, setCompteHorsLigne] = useState<string>();
  const [lien, setLien] = useState(lienInitial);
  const changerCompte = (suivant: EtatCompte) => {
    if (window.top === window) ecrirePreference(CLE_DERNIER_COMPTE, suivant.compte?.id ?? '');
    setCompteHorsLigne(undefined);
    setCompteGemini(suivant.compte?.id ?? null, suivant.gemini === true, suivant.images === true, suivant.openai === true, suivant.fournisseurCle);
    setEtat(suivant);
  };
  useEffect(() => {
    void sessionInitiale.then(suivant => {
      if (suivant) changerCompte(suivant);
      else {
        setCompteHorsLigne(lirePreference(CLE_DERNIER_COMPTE) || undefined);
        setEtat({ compte: null });
      }
    });
    const suivreLien = () => {
      const nouveau = extraireLien();
      if (nouveau) setLien(nouveau);
    };
    window.addEventListener('hashchange', suivreLien);
    return () => window.removeEventListener('hashchange', suivreLien);
  }, []);
  useEffect(() => {
    if (!compteHorsLigne) return;
    const controleur = new AbortController();
    const verifierSession = () => {
      const signal = AbortSignal.any([controleur.signal, AbortSignal.timeout(6000)]);
      void lireCompte(signal).then(suivant => {
        if (!controleur.signal.aborted) changerCompte(suivant);
      }).catch(() => {});
    };
    window.addEventListener('online', verifierSession);
    return () => {
      controleur.abort();
      window.removeEventListener('online', verifierSession);
    };
  }, [compteHorsLigne]);
  if (!etat) return <p role="status" className="p-6 text-slate-200">{t("Ouverture de CharacGen…")}</p>;
  return <App key={etat.compte?.id ?? compteHorsLigne ?? 'local'} etatCompte={etat} lienCompte={lien} compteHorsLigne={compteHorsLigne}
    onConsommerLien={() => setLien(null)} onChangerCompte={changerCompte} />;
}

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Élément racine introuvable : la page n'a pas pu démarrer.");
}

const root = ReactDOM.createRoot(rootElement);
void chargerTraductions().catch(() => {}).then(() => {
  appliquerLangueAuDocument();
  root.render(
    <React.StrictMode>
      <FrontiereErreur>
        <Studio />
      </FrontiereErreur>
    </React.StrictMode>
  );
});
