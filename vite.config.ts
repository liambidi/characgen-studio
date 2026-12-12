import path from 'path';
import { cpSync, existsSync, readdirSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const SOURCE_CMAPS = path.resolve(__dirname, 'node_modules/pdfjs-dist/cmaps');
const CIBLE_CMAPS = path.resolve(__dirname, 'public/cmaps');

/**
 * Recopie les tables cmaps de pdf.js dans les fichiers statiques du site.
 *
 * Ces tables servent a decoder les polices non latines d'un PDF. Le code les
 * demandait auparavant a l'adresse `new URL('pdfjs-dist/cmaps/', import.meta.url)`,
 * mais Vite ne transforme ce genre d'appel que pour un chemin relatif, jamais pour
 * un nom de paquet : la chaine partait telle quelle dans le bundle et l'adresse
 * obtenue n'existait pas, d'ou un 404 silencieux sur les PDF en cyrillique,
 * en grec, en arabe ou en CJK.
 *
 * En les copiant ici, elles sont servies a `/cmaps/` en developpement comme en
 * production. Le dossier est regenere a chaque demarrage, il n'est donc pas versionne.
 */
const copierLesCmaps = () => ({
  name: 'copier-les-cmaps-de-pdfjs',
  buildStart() {
    if (!existsSync(SOURCE_CMAPS)) {
      this.warn("Tables cmaps de pdfjs-dist introuvables : les PDF non latins seront mal decodes.");
      return;
    }
    const dejaCopiees =
      existsSync(CIBLE_CMAPS) && readdirSync(CIBLE_CMAPS).length === readdirSync(SOURCE_CMAPS).length;
    if (!dejaCopiees) cpSync(SOURCE_CMAPS, CIBLE_CMAPS, { recursive: true });
  },
});

export default defineConfig({
  server: {
    port: 3000,
    host: '0.0.0.0',
  },
  // Netlify Dev ex?cute les fonctions localement, sur la m?me origine.
  plugins: [react(), copierLesCmaps()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),

      // jsPDF importe ces trois bibliotheques pour sa methode `.html()`, qui
      // fabrique un PDF en photographiant une page web. Le projet ne s'en sert
      // pas : le livre est compose page par page avec `addImage` et `text`.
      // Elles representaient pourtant environ 390 ko telecharges au premier clic
      // sur « Telecharger en PDF », pour du code jamais execute.
      // Voir services/module-vide.ts, qui explique quoi faire pour les retablir.
      html2canvas: path.resolve(__dirname, 'services/module-vide.ts'),
      dompurify: path.resolve(__dirname, 'services/module-vide.ts'),
      canvg: path.resolve(__dirname, 'services/module-vide.ts'),
    }
  }
});
