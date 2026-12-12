# CharacGen Studio

Transforme un récit en livre illustré. On importe un PDF ou un fichier texte,
l'outil en extrait les personnages, les décors et les scènes, génère les
illustrations correspondantes, puis compose un livre exportable en PDF, en EPUB ou en page Web.

## Ce dont vous avez besoin

- Node.js 22.12 ou plus récent
- Une clé API Gemini ou OpenAI pour les fonctions IA. La démonstration et les projets déjà générés restent consultables sans clé.

## Démarrer

```bash
npm install
npm run dev               # démarre l'interface
```

L'application s'ouvre sur `http://localhost:3000`.

Pour tester les fonctions IA en local, démarrez Netlify Dev. Les appels
restent sur la même origine et sont traités par les fonctions locales.

```bash
npx netlify dev           # interface et fonctions sur http://localhost:8888
```

## Comment l'analyse d'un récit fonctionne

Les fonctions Netlify se partagent le travail selon sa durée.

| Serveur | Budget | Ce qu'il fait |
|---|---|---|
| Edge Function `netlify/edge-functions/gemini.ts` | environ 35 s | Validation des accès, fiches courtes, discussion, images Gemini, préparation des images OpenAI |
| Fonction d'arrière-plan `netlify/functions/analyse-background.mts` | 15 min | Analyse du récit, bible graphique et découpage en scènes |
| Fonction d'arrière-plan `netlify/functions/openai-image-background.mts` | 15 min | Génération et retouche des illustrations OpenAI |

L'analyse vivait au départ dans l'Edge Function. Elle en a été sortie le
25 août 2026 : le seul appel final au modèle demande une trentaine de secondes,
même sur un texte court, et le résumé des tranches d'un vrai PDF faisait déborder.
L'import échouait alors en `Erreur serveur (500)`, dont le corps disait
`the edge function timed out`.

Une fonction d'arrière-plan ne peut rien renvoyer à celui qui l'appelle : Netlify
lui répond `202` tout de suite. Elle dépose donc son avancement puis son résultat
dans Netlify Blobs, et le navigateur vient les lire toutes les deux secondes via
`netlify/functions/analyse-statut.mts`. C'est ce qui alimente le texte
« Lecture du récit : 4 tranches sur 12 » pendant l'attente.

Les consignes d’analyse et les modèles Gemini vivent dans
`netlify/shared/analyse.ts`. Les modèles OpenAI sont définis dans
`netlify/shared/openai.ts`.

## Comptes et récits privés

Depuis l’accueil, choisissez « Connexion » puis « Créer un compte ».
Confirmez votre adresse e-mail et connectez-vous. Les récits ouverts dans le
compte se synchronisent automatiquement sur vos appareils. « Mon compte » →
« Copier mes récits locaux » permet de transférer les récits de cet appareil
en gardant leurs originaux. Une sauvegarde de compte accepte jusqu’à 96 Mio
compressés par récit. En cas de conflit entre deux appareils, exportez vos
modifications avant de rouvrir le récit.

Dans « Accès IA », une clé personnelle saisie après connexion est vérifiée
puis enregistrée dans le coffre du compte avec un chiffrement AES-256-GCM.
Le compte conserve une clé personnelle à la fois. Vous pouvez changer de
fournisseur, remplacer la clé ou la retirer depuis la même boîte de dialogue.
Le compte utilise un cookie de session HttpOnly, Secure et SameSite. Les
fonctions vérifient la session et le propriétaire du récit à chaque accès.
Les sessions sont valides 14 jours, avec révocation lors de la déconnexion
ou après une réinitialisation du mot de passe.

Depuis « Connexion » → « Mot de passe oublié », demandez un lien à votre
adresse e-mail. Netlify Identity envoie le lien de réinitialisation. Après
avoir choisi le nouveau mot de passe, reconnectez-vous.

### Activer les comptes sur Netlify

1. Activez [Netlify Identity](https://docs.netlify.com/manage/security/secure-access-to-sites/identity/get-started/)
   sur ce projet, autorisez les inscriptions et conservez la confirmation
   par e-mail. Gardez les liens de confirmation et de récupération sur le
   domaine principal de CharacGen.
2. Créez `CHARACGEN_ACCOUNT_SECRET` comme variable secrète dans Netlify avec
   une valeur pour la production uniquement. Sélectionnez le périmètre
   *Functions* si le plan Netlify permet de choisir le périmètre.
   Générez-en la valeur dans un terminal privé avec la commande ci-dessous,
   puis sauvegardez-la dans votre gestionnaire de mots de passe. Un
   remplacement rend les clés API enregistrées illisibles jusqu’à leur
   ressaisie.
3. Redéployez pour appliquer les variables aux fonctions. Le stockage Netlify
   Blobs des comptes est provisionné automatiquement dans la région européenne.
   Pour les tests, utilisez une instance Identity et un stockage séparés.

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Le parcours des comptes est disponible dans la page CharacGen ouverte
directement. La démonstration et la sauvegarde locale restent disponibles
depuis le portfolio intégré.

### Accès OpenAI fourni par CharacGen

Renseignez `CHARACGEN_OPENAI_ACCOUNT_EMAIL` avec l’adresse confirmée du compte
CharacGen et `OPENAI_API_KEY` avec la clé du projet OpenAI. En local, placez
ces valeurs dans `.env` et lancez Netlify Dev. Pour la production, configurez
les deux variables avec le périmètre *Functions* et redéployez après avoir
activé Netlify Identity et le stockage des comptes.

Le compte associé peut sélectionner « OpenAI · accès fourni par CharacGen ».
L’accès vérifie les modèles sans générer de contenu. Les appels sont facturés
au projet associé à la clé de ce serveur.

## Accès IA avec votre propre clé

Ouvrez « Accès IA » depuis l’accueil ou depuis un projet, choisissez Gemini
ou OpenAI puis saisissez votre clé API. La fenêtre s’ouvre aussi au premier
appel IA si aucun accès compatible n’est actif.

Sans compte, la clé reste en mémoire dans l’onglet. Elle est envoyée au
serveur de CharacGen dans un en-tête HTTPS, puis utilisée pour appeler
le fournisseur choisi. Le rechargement de la page ou le bouton « Effacer mon
accès temporaire » la retire. Les projets et les exports ne contiennent pas la clé.

### OpenAI

Créez une clé sur la [plateforme OpenAI](https://platform.openai.com/api-keys).
Autorisez les appels payants puis validez. Les appels sont facturés au projet
associé à votre clé. CharacGen vérifie l’accès aux deux modèles avant usage.
Le texte utilise [GPT-6.1 Terra](https://developers.openai.com/api/docs/models/gpt-6.1-terra)
pour l’analyse, les fiches et l’assistant. [GPT-Image-2.6 Flare](https://developers.openai.com/api/docs/models/gpt-image-2.6-flare)
crée les planches et les retouche avec des références en PNG, JPEG ou WebP.

### Gemini

Créez une clé personnelle dans [Google AI Studio](https://aistudio.google.com/apikey).
Pour générer ou retoucher des illustrations, utilisez une clé liée à un projet
facturé et cochez l’autorisation des modèles payants. Les appels sont facturés au
projet associé à cette clé. Voir les [tarifs Gemini](https://ai.google.dev/gemini-api/docs/pricing).

**Propriétaire.** Créez une clé Gemini dans un projet Google au niveau gratuit,
sans activer la facturation. Dans Netlify, sous *Site configuration* puis
*Environment variables*, ajoutez ces deux secrets avec le périmètre *Functions*,
puis redéployez. Pour un essai local, placez-les dans le fichier ignoré `.env`,
en suivant `.env.example`.

- `GEMINI_API_KEY` contient votre clé Google.
- `CHARACGEN_OWNER_TOKEN` contient un code aléatoire de 64 caractères
  hexadécimaux minuscules. Générez-le dans un terminal privé avec
  `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`,
  puis conservez-le dans votre gestionnaire de mots de passe.

Dans « Accès IA », sélectionnez « Gemini · accès propriétaire » et saisissez ce
code. La clé serveur n’est utilisée qu’après vérification du code et reste
côté serveur. Les visiteurs peuvent utiliser leur propre clé même lorsqu’aucun
accès propriétaire n’est configuré.

Le niveau gratuit couvre le texte dans la limite du quota Google si le projet
est au niveau gratuit. Le coût des appels suit le niveau du projet Google
associé à la clé.

## Le parcours en sept étapes

| Étape | Ce qui se passe |
|---|---|
| Importer | Extraction du texte depuis un PDF, un fichier Word (.docx), LibreOffice (.odt), texte (.txt, .text) ou Markdown (.md, .markdown), puis analyse du récit |
| Casting | Révision des personnages détectés, choix du style artistique |
| Décors | Révision des lieux détectés |
| Galerie | Génération des fiches personnages et des décors |
| Script | Découpage et révision des scènes |
| Storyboard | Génération des illustrations de chaque scène |
| Livre | Feuilletage et exports PDF (16 x 24 cm), EPUB ou archive Web |

Le projet s’enregistre automatiquement dans le compte connecté ou, en mode
visiteur, dans le navigateur.
Le menu *Sauvegarder* permet en plus d'exporter un fichier `.json` rechargeable
et une archive `.zip` de toutes les images.

## Organisation des fichiers

```
App.tsx                       Parcours, état du projet, files de génération
index.css                     Styles globaux et Tailwind
tailwind.config.js            Palette, polices, animations
components/                   Un composant par écran, plus les fenêtres
services/
  geminiService.ts            Appels à la fonction serveur
  dataService.ts              Sauvegarde IndexedDB, imports et exports
  pdfService.ts               Lecture des PDF
  notifications.ts            Messages et confirmations
  fichiers.ts                 Gardes communes sur les fichiers importés
netlify/
  shared/analyse.ts           Découpage, validation, prompts, liste des modèles
  edge-functions/gemini.ts    Images, fiches courtes, discussion (Deno)
  functions/
    analyse-background.mts    Analyse d'un récit, 15 minutes de budget
    analyse-statut.mts        Avancement et résultat de l'analyse
tests/                        Tests des prompts et du découpage
```

`netlify/shared/analyse.ts` est importé par les deux serveurs. Il ne fait
**aucun import** lui-même, et cela ne doit pas changer : l'Edge Function tourne
sous Deno et charge le SDK Google depuis une URL, la fonction d'arrière-plan
tourne sous Node et le charge depuis `node_modules`. Un test garde cette règle.

## Commandes

```bash
npm run dev          # interface seule, sans les fonctions Netlify
npx netlify dev      # interface + Edge Function en local, pour modifier la fonction
npm run build        # compile dans dist/
npm run type-check   # vérifie les types du navigateur et des fonctions Node
npm run check:edge   # vérifie les types de l'Edge Function, sous Deno
npm test             # découpage du texte, prompts, gardes d'entrée
npm run verify       # les quatre d'affilée, avant de déployer
```

**`npm run check:edge` demande Deno.** Le `tsconfig.json` exclut
`netlify/edge-functions` : ce code tourne sous Deno, importe le SDK Google par
URL et utilise le global `Netlify`, trois choses que le TypeScript du navigateur
ne sait pas résoudre. Le fichier le plus sensible du projet, le seul à manipuler
la clé API, n'était donc vérifié par rien avant d'être mis en ligne. Deno le
vérifie avec la carte d'imports de `netlify/edge-functions/deno.check.json`,
qui reproduit celle que Netlify fournit à l'exécution. Ce fichier ne s'appelle
pas `deno.json` exprès : il ne doit rien changer au build ni au déploiement.

## À propos des tests

Ils ne testent pas l'intelligence artificielle, qui n'est pas prévisible, mais
la **construction des questions qu'on lui pose**. C'est là que se logent les
pannes silencieuses : pendant plusieurs mois, les trois fonctions de recherche
recevaient le texte du récit sans jamais le transmettre au modèle, qui répondait
donc en inventant. Le premier test du fichier détecte exactement ce cas.

Depuis le 25 août 2026, ils ne se contentent plus de relire le texte des
fichiers : ils appellent réellement les fonctions de `netlify/shared/analyse.ts`
et vérifient leur sortie. C'est ce qui permet de détecter une perte de contenu,
qu'une simple lecture de chaîne ne voit pas.

Lancez `npm run verify` après toute modification du dossier `netlify/`.

## Quand Google retire un modèle

C'est déjà arrivé, et cela avait mis toute l'application à l'arrêt. Les noms de
modèles sont maintenant regroupés en haut de `netlify/shared/analyse.ts`,
dans la constante `MODELES`, et chaque rôle liste plusieurs modèles par ordre de
préférence. Si le premier n'existe plus, le code bascule tout seul sur le
suivant et le signale dans les journaux.

Pour voir les modèles réellement disponibles avec votre clé :

```bash
node -e "import('@google/genai').then(async ({GoogleGenAI}) => {
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  for await (const m of await ai.models.list()) console.log(m.name);
})"
```
