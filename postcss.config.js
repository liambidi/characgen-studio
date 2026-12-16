import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import tailwindcss from 'tailwindcss';
import autoprefixer from 'autoprefixer';

// Font Awesome livre aussi les règles de milliers de pictogrammes inutilisés.
// Conserver les classes citées dans le code, y compris les alias et les menus.
const iconesUtilisees = {
  postcssPlugin: 'characgen-icones',
  Once(root) {
    if (!root.source?.input.file?.endsWith('index.css')) return;
    const fichiers = ['App.tsx', 'index.tsx', 'index.html', 'index.css'];
    for (const dossier of ['components', 'services', 'styles']) {
      for (const nom of readdirSync(dossier, { recursive: true })) {
        if (/\.(?:tsx?|css)$/.test(nom)) fichiers.push(join(dossier, nom));
      }
    }
    const icones = new Set(fichiers.flatMap(f => readFileSync(f, 'utf8').match(/\bfa-[\w-]+/g) ?? []));
    root.walkRules(/^\.fa-[\w-]+$/, regle => {
      if (regle.first?.prop === '--fa' && !icones.has(regle.selector.slice(1))) regle.remove();
    });
  },
};

export default {
  plugins: [tailwindcss(), autoprefixer(), iconesUtilisees],
};
