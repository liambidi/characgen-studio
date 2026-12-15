# Audit du workflow CharacGen Studio

12 décembre 2026 · Copie de travail locale basée sur `e52c418`, avec les changements en cours.

## Verdict

La compilation, les tests et la fabrication des archives Netlify passent. Les risques les plus immédiats se situent dans le parcours utilisateur. Un manuscrit accepté peut dépasser le plafond de la fonction d’analyse. Un livre peut être exporté en omettant les scènes dont l’illustration manque. Le chantier suivant concerne la reprise du travail après une interruption et le contrôle de l’artefact effectivement publié.

## Vérifications effectuées

| Vérification | Résultat |
|---|---|
| TypeScript, contrôle Edge Deno, tests et Vite | `npm run verify` réussi, 160 tests sur 160. Node 24.16.0, Deno 2.9.4. |
| Installation propre et build Netlify | `npm ci` et `netlify build --offline` réussis dans une copie sans fichier `.env`. Les 207 fichiers statiques ont les mêmes empreintes que le build de la copie de travail. |
| Archives de déploiement | Six fonctions Node empaquetées et importées individuellement depuis leurs ZIP extraits. Bundle Edge Gemini généré. |
| Navigateur | Chrome isolé, build local avec la CSP du dépôt. Démo et accès au livre à 1 440 et 360 px, sans défilement horizontal sur le livre. |
| Import du manuscrit | Extraction et affichage dans « Lire le document » en TXT, Markdown, PDF, DOCX et ODT sur des fichiers de test. Vérification du worker PDF et de la fermeture du dialogue par Échap. |
| Exports | Téléchargement PDF, EPUB et Web sur la démo. Signature et taille de page du PDF vérifiées, `mimetype` de l’EPUB et présence de `livre.html` contrôlés. |
| Export incomplet | Avec 7 scènes illustrées sur 8, le texte de la huitième scène était absent de l’archive Web téléchargée. |
| Manuscrit volumineux | 301 000 caractères ont produit un corps JSON de 335 474 octets. L’interface l’a envoyé et a affiché l’erreur générique du serveur après un rejet 413 simulé. |
| Dépendances | `npm audit --omit=dev` a signalé quatre paquets transitifs, dont trois de sévérité élevée. Leur présence dans le lockfile est confirmée. L’exposition des parcours de CharacGen reste à établir. |

Les contrôles ont porté sur la copie actuelle, y compris les changements locaux d’import et de découpage. Les tests de comptes utilisent des services simulés. Les réglages GitHub et Netlify déployés, les courriels réels d’Identity, la synchronisation réelle entre appareils et les appels réels aux fournisseurs IA restent à vérifier.

## P0 · Éviter les manuscrits bloqués et les exports incomplets

### 1. Aligner la taille acceptée sur le transport Netlify

L’analyse accepte jusqu’à 400 000 caractères et envoie le texte intégral avec les métadonnées du travail. Netlify documente un plafond de 256 KB pour le corps d’une Background Function. Les accents, les autres alphabets et l’échappement JSON augmentent la taille en octets. Le navigateur a envoyé un JSON de 335 474 octets avec un manuscrit situé sous le plafond applicatif. [Limites Netlify Functions](https://docs.netlify.com/build/functions/configuration/#default-values)

**Amélioration.** À court terme, mesurer le JSON complet en octets et expliquer la limite avant le lancement. Pour garder la capacité de traiter des romans longs, créer un travail côté serveur, stocker temporairement le texte dans un espace privé à expiration, puis transmettre uniquement l’identifiant à la fonction d’arrière-plan. Vérifier la réouverture et le nettoyage du travail pour le mode visiteur comme pour le mode connecté. [Client d’analyse](../services/geminiService.ts#L201) · [Fonction d’analyse](../netlify/functions/analyse-background.mts#L123)

### 2. Rendre explicite le périmètre d’un export

Le livre s’ouvre dès qu’une planche est prête. L’aperçu et les trois formats d’export reçoivent uniquement les scènes qui ont une illustration terminée. Le contrôle dans le navigateur a confirmé l’absence du texte de la huitième scène dans l’archive Web d’un récit dont sept scènes étaient illustrées.

**Amélioration.** Afficher le nombre de scènes incluses et de scènes sans planche. Permettre l’export du récit complet avec des emplacements pour les illustrations manquantes, ou proposer un export des seules scènes illustrées clairement identifié dans le dialogue et le fichier. Valider que le texte reste disponible dans chaque format lorsque deux scènes sur trois sont illustrées. [Accès au livre](../App.tsx#L1353) · [Filtre et exports](../components/BookViewer.tsx#L24)

## P1 · Protéger les modifications et maîtriser l’exécution

| Amélioration | Constat et résultat attendu |
|---|---|
| **Conserver les scènes révisées quand on relance le découpage** | Le lancement vide les scènes avant le résultat. Un arrêt ou un échec vide aussi les scènes partielles, même si elles ont été corrigées. Préparer le nouveau découpage à part, conserver le précédent jusqu’à validation, puis proposer l’application ou la comparaison. Tester l’échec après l’affichage d’une première scène corrigée. [Découpage](../App.tsx#L971) |
| **Rendre les tâches IA reprenables et idempotentes** | L’identifiant de suivi reste en mémoire. L’arrêt interrompt le suivi côté navigateur et peut laisser un traitement déjà lancé continuer. L’image OpenAI possède déjà un verrou conditionnel. Étendre cette protection à l’analyse, enregistrer l’identifiant de suivi avec le projet et distinguer l’arrêt demandé de l’arrêt effectif. Traiter explicitement les erreurs HTTP de suivi, notamment la session expirée, et ralentir les sondages quand le statut stagne. Vérifier qu’une reprise après rechargement réutilise le travail et qu’un double lancement produit une seule exécution. [Suivi](../services/geminiService.ts#L224) · [Verrou OpenAI](../netlify/functions/openai-image-background.mts#L29) · [Exécution et relances Netlify](https://docs.netlify.com/build/functions/background-functions/#how-background-functions-work) |
| **Appliquer le suivi d’arrière-plan aux images Gemini lentes** | Les images OpenAI passent par l’arrière-plan. La route Gemini attend la réponse du modèle dans l’Edge Function, dont le délai d’envoi des en-têtes est de 40 s. Mesurer chaque résolution et tester un fournisseur simulé qui dépasse ce délai, puis réutiliser le suivi d’arrière-plan pour les opérations qui peuvent le dépasser. [Appels Gemini et OpenAI](../netlify/edge-functions/gemini.ts#L57) · [Limites Edge Netlify](https://docs.netlify.com/build/edge-functions/limits/#operation-limits) |
| **Sauvegarder un brouillon local, puis synchroniser les différences** | L’enregistrement est retardé de 1,5 s ou 8 s et le projet connecté est transféré en entier, images comprises. En cas de conflit, l’export manuel sert de récupération. Écrire un brouillon de reprise dans IndexedDB, envoyer les images ajoutées indépendamment du texte et proposer une copie de conflit récupérable. Mesurer les octets transmis après une petite retouche sur un projet illustré et vérifier la reprise hors ligne. [Sauvegarde automatique](../App.tsx#L274) · [Transfert du compte](../services/projetsCompte.ts#L22) |
| **Suivre les erreurs et la durée de conservation des travaux** | La purge des analyses est déclenchée par la consultation du statut et limitée par passage. Prévoir un nettoyage planifié avec remontée des échecs. Enregistrer des compteurs par étape et fournisseur, la durée, la taille et la cause d’arrêt, en excluant les clés et le contenu du récit. Vérifier qu’un travail abandonné est purgé après son délai même si personne ne revient sur le site. [Suivi et purge](../netlify/functions/analyse-statut.mts#L33) · [Tâche planifiée des comptes](../netlify/functions/menage-comptes.mts#L8) |
| **Mettre à jour les dépendances signalées** | Quatre paquets transitifs sont signalés par le registre. `ws@8.21.0` est présent dans le ZIP de la fonction d’analyse. `dompurify` est une dépendance optionnelle de jsPDF, remplacée dans le build Vite par un module local. Vérifier l’utilisation effective des paquets signalés, mettre à jour les dépendances parentes et revalider imports, exports et fonctions. [Alias Vite](../vite.config.ts#L73) · [Avis busboy](https://github.com/advisories/GHSA-x8mw-p69m-v3mx) · [Avis DOMPurify](https://github.com/advisories/GHSA-hrxw-jjj6-2g2j) · [Avis protobufjs](https://github.com/advisories/GHSA-vr58-973w-rrxh) · [Avis ws](https://github.com/advisories/GHSA-37g9-w4hg-h9qr) |

## P1 · Fiabiliser les versions publiées

| Amélioration | Constat et résultat attendu |
|---|---|
| **Conditionner la publication aux contrôles de la même révision** | GitHub Actions lance les types, les tests et Vite. Côté dépôt, Netlify lance seulement Vite. Rendre le contrôle obligatoire sur `main`, ajouter le build Netlify et le test d’import de chaque archive, puis assurer la traçabilité du SHA entre contrôle et publication. L’état réel de la protection de branche et de la publication automatique reste à vérifier. [Workflow GitHub](../.github/workflows/verification.yml) · [Build Netlify](../netlify.toml#L1) · [Contrôles GitHub obligatoires](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches#require-status-checks-before-merging) · [Publication automatique Netlify](https://docs.netlify.com/build/configure-builds/stop-or-activate-builds/) |
| **Tester le parcours complet sur une préversion isolée** | Les 160 tests couvrent notamment les comptes simulés, le découpage et les formats. Le dépôt ne lance aucun test de navigateur en continu. Ajouter un scénario sur ordinateur et mobile avec import, modifications, rechargement, reprise, export et isolation entre deux comptes de test. Exercer les cas de blocage cités dans ce rapport. Tester la réception d’un message de confirmation et les autorisations réelles des fournisseurs sur une préversion séparée. [Tests des comptes](../tests/comptes.test.mjs) · [Tests du storyboard](../tests/storyboard.test.mjs) |
| **Aligner les versions et les commandes de démarrage** | Le README annonce Node 22.12, pdf.js exige au moins 22.13 dans cette branche et la CI utilise Node 24. Le SDK Gemini utilisé dans la fonction Edge est en 1.34.0, contre 1.52.0 dans la fonction Node installée, et le contrôle Deno désactive le lockfile. Fixer la version Node utilisée partout, documenter `npm ci` et Deno, verrouiller le contrôle Edge et qualifier les mises à jour des SDK ensemble. [README](../README.md#L7) · [SDK Edge](../netlify/edge-functions/gemini.ts#L2) · [Configuration Deno](../netlify/edge-functions/deno.check.json) |

## P2 · Fluidifier l’import, le storyboard et la lecture

| Amélioration | Résultat attendu |
|---|---|
| **Prévisualiser le document avant de déclencher l’IA** | Présenter le texte extrait, sa taille, le fournisseur et le type d’accès avant le lancement. Expliquer le cas d’un PDF scanné, dont l’extraction suppose une couche texte, et rendre le plafond PDF de 500 pages visible à l’import. Tester le document vide, le PDF scanné et le manuscrit multilingue. [Import](../App.tsx#L655) · [Extraction PDF](../services/pdfService.ts#L14) |
| **Mesurer la fidélité du storyboard au récit** | Les descriptions provisoires, les rapprochements incertains et les sources visuelles sont déjà représentés. Afficher un bilan avant de lancer un lot d’images et constituer des récits de référence comprenant ellipses, dialogues, changements de lieu et personnages récurrents. Comparer couverture du texte, descriptions redondantes, cohérence des illustrations, durée et volume d’appels lors d’un changement de modèle. [Relecture](../components/SceneReview.tsx) · [Analyse](../netlify/shared/analyse.ts) |
| **Réduire le chargement à l’accueil et au lancement de la démo** | Au premier chargement, le navigateur demande environ 635 kB de JS/CSS bruts, soit 172 kB gzip calculés localement, hors polices et images. Le JSON de démonstration représente 2,82 Mo et arrive à la demande. Charger les outils de travail par étape et séparer les images de démonstration de la structure du récit. Mesurer sur un réseau mobile simulé et suivre le budget des ressources en CI. [Application](../App.tsx) · [Chargement de la démo](../services/demonstration.ts#L54) |
| **Vérifier la lecture des exports et les noms de fichier** | Les trois téléchargements ont abouti. Le nom français de la démo perd le `é` de « démonstration » dans les trois sorties. Conserver les caractères Unicode compatibles ou les translittérer. Ajouter une vérification de contenu PDF, EPUBCheck et l’ouverture de l’archive HTML hors connexion sur un jeu de textes avec accents et alphabets variés. [Noms d’export](../services/exports.ts#L48) |

## Ordre de réalisation proposé

1. Mesurer le corps réel à l’import et rendre le contenu de l’export explicite.
2. Conserver le découpage actuel jusqu’à réception d’un nouveau résultat et ajouter les tests de navigateur qui couvrent ces trois cas.
3. Raccorder le contrôle des archives à la publication, aligner les versions, puis traiter les dépendances signalées dans la même chaîne.
4. Introduire les travaux reprenables, le brouillon local et la synchronisation incrémentale. Mesurer ensuite les délais et le volume d’appels sur des manuscrits variés.

## Suivi de mise en œuvre · 14 décembre 2026

| Action | Mise en œuvre et contrôle |
|---|---|
| Transport des manuscrits | Mesure du JSON UTF-8. Dépôt temporaire privé et transmission de l’identifiant au-delà de 250 000 octets. Les essais locaux couvrent le dépôt, sa consommation et l’expiration. |
| Exports incomplets | Les trois formats incluent par défaut toutes les scènes. L’export des seules scènes illustrées porte la mention « partiel ». Le test à trois scènes vérifie une illustration manquante, y compris dans le PDF et l’EPUB. |
| Découpage et reprise | Le découpage existant reste ouvert pendant la préparation de la proposition. Les tests de navigateur couvrent l’échec après correction d’une première scène, le rechargement, le double lancement et la confirmation de l’arrêt côté serveur. |
| Images Gemini | La génération et les retouches passent en arrière-plan. Les tests simulent une réponse après 45 s en 1K, 2K et 4K. Deux livraisons du même identifiant produisent un seul appel au fournisseur. |
| Brouillons et synchronisation | Un brouillon IndexedDB précède l’envoi. En cas de conflit, la copie locale reste récupérable depuis l’accueil. Les illustrations sont adressées par empreinte. Une deuxième retouche de texte transfère zéro octet d’illustration. La route est aussi testée avec deux sessions distinctes sur Blobs local. |
| Conservation et journaux | Le ménage planifié couvre les transferts temporaires, les résultats et les compteurs expirés. Les tests suppriment un travail abandonné sans consulter son statut. Les journaux comptent les opérations, les appels, leur état et leur durée. |
| Dépendances et versions | Node 24.16.0, Google GenAI 1.52.0 et Netlify Blobs 11.1.13 sont alignés. Le contrôle Deno utilise un verrou. L’audit npm des dépendances de production retourne zéro vulnérabilité. |
| Publication | GitHub applique le contrôle obligatoire « Types, tests et compilation » à `main`. Le build Netlify vérifie les archives, le navigateur et la révision. Le site de production est en publication manuelle et le dépôt GitHub ne contient pas le secret `NETLIFY_AUTH_TOKEN` attendu par le workflow. |
| Aperçu de l’import | Le texte apparaît avant l’envoi, avec sa taille et l’accès sélectionné ou à choisir. L’interface indique que le PDF doit avoir une couche de texte et que l’import lit jusqu’à 500 pages. |
| Fidélité du storyboard | L’écran Script indique la part du texte couverte dans l’ordre et compte les fiches provisoires, les repérages incertains et les scènes sans source visuelle. Un récit de test couvre les dialogues, l’ellipse, deux changements de lieu et un personnage récurrent. |
| Chargement et lecture | Les outils s’ouvrent à la demande. Les 18 images de la démonstration sont servies en fichiers séparés. Un budget JS/CSS et un budget de démonstration sont vérifiés en réseau mobile simulé. Le PDF testé contient des passages en latin, grec et cyrillique, l’EPUB passe EPUBCheck et l’archive HTML s’ouvre hors connexion. |

Le build local et celui d’une copie propre hors dépôt produisent les mêmes
245 fichiers statiques. L’accueil charge 566 606 octets de JavaScript et de
CSS, soit 163 822 octets gzip calculés, hors polices et images. Le récit de
démonstration passe à 12 823 octets. Avec ses 18 images, il totalise
2 120 251 octets et se charge en environ 12 secondes sur le réseau simulé
à 200 ko/s et 150 ms de latence. Les 18 images sont identiques octet pour
octet à celles du récit d’origine.

Les contrôles locaux utilisent des comptes et des fournisseurs simulés. La
réception de courriels Identity, les échanges entre appareils via Netlify
et la comparaison de la qualité, du volume d’appels et des délais entre
modèles réels restent à vérifier sur un site de préversion autorisé.
