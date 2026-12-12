import React, { useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import FrontiereErreur from './components/FrontiereErreur';
import type { LienCompte } from './components/CompteModal';
import { lireCompte, type EtatCompte } from './services/compteService';
import { setCompteGemini } from './services/accesGemini';
import './index.css';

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
const sessionInitiale = window.top === window
  ? lireCompte(AbortSignal.timeout(6000)).catch((): EtatCompte => ({ compte: null }))
  : Promise.resolve<EtatCompte>({ compte: null });

function Studio() {
  const [etat, setEtat] = useState<EtatCompte | null>(null);
  const [lien, setLien] = useState(lienInitial);
  const changerCompte = (suivant: EtatCompte) => {
    setCompteGemini(suivant.compte?.id ?? null, suivant.gemini === true, suivant.images === true, suivant.openai === true, suivant.fournisseurCle);
    setEtat(suivant);
  };
  useEffect(() => {
    void sessionInitiale.then(changerCompte);
    const suivreLien = () => {
      const nouveau = extraireLien();
      if (nouveau) setLien(nouveau);
    };
    window.addEventListener('hashchange', suivreLien);
    return () => window.removeEventListener('hashchange', suivreLien);
  }, []);
  if (!etat) return <p role="status" className="p-6 text-slate-200">Ouverture de CharacGen…</p>;
  return <App key={etat.compte?.id ?? 'local'} etatCompte={etat} lienCompte={lien}
    onConsommerLien={() => setLien(null)} onChangerCompte={changerCompte} />;
}

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Élément racine introuvable : la page n'a pas pu démarrer.");
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    {/* Une erreur de rendu donnait une page entièrement blanche, sans un mot.
        La frontière affiche le message et rappelle que le projet est sauvegardé. */}
    <FrontiereErreur>
      <Studio />
    </FrontiereErreur>
  </React.StrictMode>
);
