# CharacGen Studio

Transforme un récit en livre illustré. On importe un PDF ou un fichier texte,
l'outil en extrait les personnages, les décors et les scènes, génère les
illustrations correspondantes, puis compose un livre exportable en PDF, en EPUB ou en page Web.

## Ce dont vous avez besoin

- Node.js 24.16.0, défini dans `.node-version` et utilisé sur GitHub Actions et Netlify
- Une clé API Gemini ou OpenAI pour les fonctions IA. La démonstration et les projets déjà générés restent consultables sans clé.

## Démarrer

```bash
npm ci
npm run dev
```

Ouvrez `http://localhost:3000`. Le plugin Netlify pour Vite sert les fonctions
IA sur la même adresse que l’interface.

## Comment l'analyse d'un récit fonctionne

Les fonctions Netlify se partagent le travail selon sa durée.

| Serveur | Budget | Ce qu'il fait |
|---|---|---|
| Edge Function `netlify/edge-functions/gemini.ts` | 40 s pour les en-têtes | Validation des accès, fiches courtes, discussion et préparation des travaux d’image |
| Fonction d'arrière-plan `netlify/functions/analyse-background.mts` | 15 min | Analyse du récit, bible graphique et découpage en scènes |
| Fonction d'arrière-plan `netlify/functions/openai-image-background.mts` | 15 min | Génération et retouche des illustrations Gemini et OpenAI |

L'analyse vivait au départ dans l'Edge Function. Elle en a été sortie le
25 août 2026 : le seul appel final au modèle demande une trentaine de secondes,
même sur un texte court, et le résumé des tranches d'un vrai PDF faisait déborder.
L'import échouait alors en `Erreur serveur (500)`, dont le corps disait
`the edge function timed out`.

Une fonction d'arrière-plan ne peut rien renvoyer à celui qui l'appelle : Netlify
lui répond `202` tout de suite. Elle dépose donc son avancement puis son résultat
dans Netlify Blobs, et le navigateur vient les lire à intervalles croissants via
`netlify/functions/analyse-statut.mts`. C'est ce qui alimente le texte
« Lecture du récit : 4 tranches sur 12 » pendant l'attente.

L’import présente le texte extrait avant le lancement. Les PDF scannés
nécessitent une couche de texte et l’import lit jusqu’à 500 pages. Un PDF
bref et lisible peut être analysé. Les fichiers texte prennent en charge
UTF-8, les fichiers UTF-16 avec marque d’ordre des octets et les textes Windows-1252.
Le corps JSON d’une analyse est mesuré en octets. S’il dépasse le seuil d’envoi direct,
le navigateur effectue un dépôt temporaire privé et transmet son identifiant
au traitement d’arrière-plan.

Le projet garde le nombre de pages PDF lues et la liste des pages sans texte.
Quand une partie de l’inventaire échoue, les fiches obtenues restent visibles
et « Reprendre les parties manquantes » relance les tranches en défaut.
Le livre affiche les passages sans scène, les scènes hors ordre et les
extraits absents. Si le texte source est incomplet, l’export demande une
confirmation et indique la sélection sur la couverture et dans le nom.

Après un rechargement, rouvrez le récit dans le même navigateur pour retrouver
le suivi et récupérer le résultat disponible. Le navigateur conserve l’identifiant
du travail par récit. Le serveur exécute une seule fois les livraisons portant
le même identifiant et conserve leur état pendant environ une heure. Une
tâche planifiée recherche les travaux et dépôts expirés toutes les 15 minutes.
Les journaux techniques comptent les traitements, les appels au fournisseur
et leur durée sans enregistrer le contenu des récits ni les clés.

« Arrêter l’analyse » envoie une demande au serveur. Celui-ci empêche le
démarrage s’il reçoit la demande en premier. Si le traitement a débuté, il
confirme l’interruption après la fin des appels IA déjà envoyés. L’interface
indique aussi quand le serveur avait terminé ou quand l’interruption reste
non confirmée.

Les consignes d’analyse et les modèles Gemini vivent dans
`netlify/shared/analyse.ts`. Les modèles OpenAI sont définis dans
`netlify/shared/openai.ts`.

## Comptes et récits privés

Dans le menu de l’accueil, choisissez « Connexion » puis « Créer un compte ».
Confirmez votre adresse e-mail et connectez-vous. Les récits ouverts dans le
compte se synchronisent automatiquement sur vos appareils. « Mon compte » →
« Copier mes récits locaux » permet de transférer les récits de cet appareil
en gardant leurs originaux. Les modifications sont gardées dans un brouillon
IndexedDB avant la synchronisation. Les illustrations sont transférées à leur
ajout ou à leur remplacement. Le reste du récit est envoyé en gzip, dans une
limite totale de 96 Mio par récit. En cas de conflit, « Brouillons locaux »
permet de récupérer une copie de vos modifications depuis l’accueil.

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
ces valeurs dans `.env` et lancez `npm run dev`. Pour la production, configurez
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

« Importer mon texte » permet de choisir un fichier ou de coller un manuscrit.
« Essayer avec un exemple » ouvre le Grand Baobab à la première étape.
Les sept étapes se déplient sur l’accueil. On peut parcourir le guide avec
les flèches ou par balayage, puis ouvrir directement une étape de l’exemple.

Une fois un récit enregistré, « Reprendre le récit » affiche son visuel, son titre
et l’étape enregistrée. Le dernier récit ouvert est proposé en premier.
« Mes récits » ouvre la bibliothèque par-dessus le même accueil.

| Étape | Ce qui se passe |
|---|---|
| Manuscrit | Extraction du texte depuis un PDF, un fichier Word (.docx), LibreOffice (.odt), texte (.txt, .text) ou Markdown (.md, .markdown), puis analyse du récit |
| Personnages | Révision des personnages détectés, choix du style artistique |
| Décors | Révision des lieux détectés |
| Références | Génération des fiches personnages et des décors |
| Scènes | Découpage et révision des scènes |
| Illustrations | Génération des illustrations de chaque scène |
| Livre | Feuilletage et exports PDF (16 x 24 cm), EPUB ou archive Web |

Le projet s’enregistre automatiquement dans le compte connecté ou, en mode
visiteur, dans le navigateur.
Le menu *Sauvegarder* permet en plus d'exporter un fichier `.json` rechargeable
et une archive `.zip` de toutes les images.

Le storyboard reprend les travaux d’illustration disponibles dans le même
navigateur. Une correction visuelle marque la planche à vérifier. Le panneau
de scène permet de valider, régénérer, retoucher ou restaurer une version.
Pour une grande série, relisez une planche d’essai avant de lancer le reste.
Un récit peut avancer jusqu’au Script avec un casting vide. Dans le Script,
vérifiez les descriptions provisoires et les extraits incertains pour lancer
leurs planches. Le Livre demande une confirmation pour exporter les scènes ou
illustrations encore à vérifier et identifie cette version de travail dans le
nom du fichier, sur la couverture et dans les scènes concernées.
Le découpage précédent reste restaurable et les scènes dont l’extrait est
identique gardent leur travail lors d’un remplacement.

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
npm run dev          # interface et fonctions Netlify sur localhost:3000
npm run build        # compile dans dist/
npm run type-check   # vérifie les types du navigateur et des fonctions Node
npm run check:edge   # vérifie les types de l'Edge Function, sous Deno
npm test             # découpage du texte, prompts, gardes d'entrée
npm run verify       # types, tests Node et compilation du site
```

**`npm ci` installe aussi Deno pour `npm run check:edge`.** Le `tsconfig.json` exclut
`netlify/edge-functions` : ce code tourne sous Deno, importe le SDK Google par
URL et utilise le global `Netlify`, trois choses que le TypeScript du navigateur
ne sait pas résoudre. Le fichier le plus sensible du projet, le seul à manipuler
la clé API, n'était donc vérifié par rien avant d'être mis en ligne. Deno le
vérifie avec la carte d'imports de `netlify/edge-functions/deno.check.json`
et le verrou `deno.check.lock`. Pour mettre à jour le SDK Google ou celui de
Netlify Blobs, alignez les versions npm et Deno, régénérez le verrou avec
`deno check --frozen=false --allow-import --config netlify/edge-functions/deno.check.json netlify/edge-functions/gemini.ts`
puis exécutez `npm run verify:publication`.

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

## Vérifier et publier une révision

```bash
npm ci
npx playwright install --only-shell chromium
npm audit --omit=dev
npm run verify:publication
```

Le build Netlify exécute `npm run verify`, puis le plugin local
contrôle les livrables avant leur envoi. Chaque ZIP déclaré dans le manifeste
est extrait hors du dépôt. Un processus Node charge le lanceur Lambda et sa
fonction applicative depuis le ZIP extrait. Les routes et les empreintes des
fichiers du bundle Edge sont vérifiées après l’empaquetage. Les scénarios
Playwright servent le dossier de publication et vérifient, sur ordinateur
et mobile, l’import, la reprise et l’arrêt d’une analyse, la sauvegarde en
cas de conflit, la démonstration et les trois formats d’export. Le PDF utilise
une police embarquée couvrant le latin, le grec, le cyrillique et le
vietnamien. Le Web est relu hors ligne et la CI valide aussi l’EPUB avec
EPUBCheck. Les comptes et fournisseurs de ces scénarios sont simulés.

Le contrôle GitHub **Types, tests et compilation** exécute également ces
vérifications et l’audit des dépendances de production. Dans le workflow
**Vérifications** sur `main`, choisissez le déploiement de préversion ou la
publication de production. La préversion utilise un projet Netlify distinct
(`NETLIFY_PREVIEW_SITE_ID`) et un alias déterminé par le SHA. La production
utilise `NETLIFY_SITE_ID`. Le job attend la réussite des contrôles et exige
le secret GitHub `NETLIFY_AUTH_TOKEN`.

Le même build contrôle les archives avant l’envoi et conserve leurs empreintes.
Après le déploiement, le job compare les fichiers servis, vérifie les routes
sans appel IA et confirme le runtime Node 24 des fonctions. Configurez
`AWS_LAMBDA_JS_RUNTIME=nodejs24.x` sur Netlify si le runtime observé diffère.
Les uploads manuels et la commande `netlify deploy --no-build` contournent le
plugin Netlify et la vérification GitHub. [Runtime des fonctions Netlify](https://docs.netlify.com/build/functions/configuration/#nodejs-version-for-runtime)

Pour comparer les essais, conservez leurs événements techniques et lancez
`node scripts/bilan-mesures.mjs journaux.log`. Le tableau donne les appels,
les unités retournées, la médiane et le 95e percentile des durées observées.
Le coût facturé se vérifie dans le relevé du prestataire.

### Dépendances de production examinées

| Paquet | Mise à jour | Usage dans CharacGen |
|---|---|---|
| `@fastify/busboy` | 3.2.0 → 3.2.7 | Analyse multipart dans la chaîne des utilitaires Netlify. Le paquet est absent des ZIP inspectés. [Avis GitHub](https://github.com/advisories/GHSA-x8mw-p69m-v3mx) |
| `dompurify` | 3.4.14 → 3.5.1 | Dépendance facultative de jsPDF, neutralisée par l’alias Vite. L’export compose les pages avec les primitives PDF. [Avis GitHub](https://github.com/advisories/GHSA-hrxw-jjj6-2g2j) |
| `protobufjs` | 7.6.5 → 7.6.6 | Dépendance du SDK Google sous Node, absente des ZIP inspectés. Le code appelle `models.generateContent`. [Avis GitHub](https://github.com/advisories/GHSA-vr58-973w-rrxh) |
| `ws` | 8.21.0 → 8.23.2 | Dépendance du SDK Google incluse dans l’archive de la fonction d’analyse. CharacGen utilise l’API de génération HTTP. [Avis GitHub](https://github.com/advisories/GHSA-37g9-w4hg-h9qr) |

`npm audit --omit=dev` couvre les paquets npm de production du lockfile.
La CI contrôle aussi les alertes élevées et critiques de l’outillage de
développement. Le contrôle Deno verrouille également les types Netlify
versionnés. Les imports Edge par URL et la chaîne du CLI déployé restent
distincts du rapport d’audit npm.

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
