# Pourquoi CharacGen peine à transformer un récit en livre illustré

14 décembre 2026 · Copie de travail locale basée sur `e52c418`, avec les changements en cours.

CharacGen peut produire un fichier lisible à partir d’un nouveau récit. Il reste deux défaillances qui touchent directement sa promesse. Certains récits ne peuvent pas atteindre le découpage. D’autres atteignent le livre même si des moments à illustrer ont été absorbés, qu’une description contredit le manuscrit ou qu’une planche est signalée à corriger. Les contrôles techniques du dépôt passent dans ces cas.

## 1. Parcours utilisateur depuis un nouveau manuscrit

Deux récits synthétiques ont été importés depuis l’accueil dans des sessions Chromium isolées, avec les profils ordinateur et mobile. Le fournisseur simulé a fourni des réponses différentes à l’inventaire.

- **Un récit sans personnage s’arrête à la Galerie.** La pluie et la marée modifient un paysage. L’inventaire renvoie un décor et aucun personnage. La création du décor aboutit, puis « Étape suivante » reste absente sur les deux profils. Sur ordinateur, la navigation rend aussi les étapes Casting, Décors et Galerie inaccessibles dès que le casting est vide. La Galerie exige expressément au moins un personnage pour considérer le travail terminé, alors que le storyboard accepte une scène sans personnage. [Condition de la Galerie](../components/Gallery.tsx#L54) · [Navigation des étapes](../App.tsx#L1591)
- **Avec un personnage, le même parcours va jusqu’au téléchargement Web.** Le test déclenche l’inventaire, les images du personnage et du décor, le découpage, puis l’image de scène. La description est explicitement marquée provisoire dans le Script. Le bouton de génération reste actif et l’archive est téléchargée avec son nom habituel. Le test confirme le passage de bout en bout avec réponses simulées et montre que l’avertissement du Script n’a pas d’effet en aval. [Avertissement](../components/SceneReview.tsx#L581) · [Lancement du storyboard](../App.tsx#L1516)
- **L’import altère certains textes avant l’analyse.** Un TXT français encodé en ISO-8859-1 est accepté avec cinq caractères de remplacement `�` visibles dans l’aperçu, sur les deux profils. Le décodeur utilise UTF-8 et remplace les octets invalides par défaut. Un PDF d’une seule page contenant la phrase « La lune monte derrière le mur. » affiche « Ce PDF ne contient pas de texte lisible », alors que son texte est sélectionnable. La détection PDF assimile un texte de moins de 50 caractères à une absence de texte. [Décodage TXT](../services/importRecit.ts#L13) · [Seuil PDF](../services/pdfService.ts#L65)

## 2. Comparaison du script avec les moments du récit

Le récit de 199 caractères contient un geste présent au moulin, une action passée au port rapportée dans le dialogue, puis une ellipse vers le phare. Le moteur de découpage réel reçoit des réponses de modèle contrôlées pour vérifier ce que l’application détecte après une omission ou une erreur du fournisseur.

> Au moulin, Lise pose une lanterne jaune sur la table. « Hier, au port, Nadir portait des gants rouges », dit-elle en fermant la fenêtre. Deux jours plus tard, près du phare, Nadir récupère une corde.

- **Une scène peut absorber les autres moments avec un bilan de 100 %.** La simulation ne livre que le début du moulin et une description de la lanterne. Le moteur conserve tout le texte dans un seul extrait, sans relecture automatique sur ce segment inférieur au seuil minimal de 500 caractères. Résultat mesuré après trois appels de texte, une scène, 100 % du texte retrouvé, zéro transition et zéro description provisoire. Le bilan répond correctement à la question de la présence du texte. Il n’évalue pas si chaque moment distinct a un plan. [Choix des segments relus](../netlify/shared/analyse.ts#L1745) · [Calcul du bilan](../services/bilanScript.ts#L5)
- **Une citation exacte peut accompagner un contresens.** Dans un second essai, la reformulation simulée produit « Lise enfile des gants bleus au moulin » et référence le dialogue sur Nadir, ses gants rouges et le port. Le moteur accepte la description comme définitive. Il vérifie la présence de la citation et son numéro, puis comptabilise cette citation comme couverte. L’attribution, la couleur, le lieu et le temps de l’action ne font pas l’objet d’un contrôle indépendant. [Contrôle des phrases et des citations](../netlify/shared/analyse.ts#L838)

## 3. Cohérence visuelle et références

Un essai du sélecteur avec quatre personnes présentes et quatre portraits produits en retient trois. Par défaut, la quatrième personne garde sa place dans le casting demandé, avec une description écrite. La prioriser fait sortir une autre référence du groupe de trois. Ce test prouve une différence dans les références transmises entre les personnages. Il ne mesure pas combien de fois cette différence devient visible dans une planche. [Sélection des références](../netlify/shared/analyse.ts#L210) · [Construction de la demande d’image](../netlify/edge-functions/gemini.ts#L286)

L’essai OpenAI consigné lors de l’audit précédent documente déjà un résultat visuel problématique. Sa planche 1K mélange plusieurs moments et répète des personnages. La retouche ciblée montre une seule remise de lanterne avec deux personnes. Les deux opérations ont des consignes et des résolutions différentes, ce qui empêche d’isoler l’effet de la résolution, de la consigne ou de la retouche. La fréquence des défauts avec OpenAI et Gemini reste à mesurer sur les mêmes passages, notamment pour le casting, le décor et les détails de dialogue. [Essai OpenAI documenté](audit-workflow-2026-12-14.md#essai-réel-openai-avec-un-plafond-de-1-)

## 4. Volume de travail et panne en cours de découpage

Le moteur a découpé un texte synthétique de 4 738 caractères en 60 scènes demandées. Le modèle simulé a fourni une borne propre et une description distincte pour chacune. Le traitement a effectué **121 appels de texte** avant la moindre génération d’image, avec un appel de repérage, 60 extractions de citations et 60 reformulations. Dans cet essai forcé, le rapport entre le nombre de scènes et les appels explique l’augmentation du travail. Les durées et coûts réels dépendent encore du récit, des relectures et du fournisseur. [Deux passes par description](../netlify/shared/analyse.ts#L756) · [Quatre scènes traitées en parallèle](../netlify/shared/analyse.ts#L1515)

Lorsqu’une erreur 503 est injectée pendant l’extraction des citations de la scène 16, les 60 scènes sont rendues et le bilan reste à 100 %. La scène en échec reçoit son extrait brut et un statut provisoire. Conserver le travail déjà fait est utile. Le parcours de l’approche 1 montre cependant qu’une telle scène peut ensuite partir en génération. L’essai quantifie les appels et vérifie le comportement en panne, avec un modèle simulé. [Repli sur le texte brut](../netlify/shared/analyse.ts#L1526)

## 5. Contrôle du livre téléchargé

Le projet de test contient une scène dont le texte reprend intégralement le manuscrit et dont la planche est marquée « à corriger ». La boîte d’export signale « Illustrations à revoir · 1 ». Sur ordinateur et mobile, les trois formats sont téléchargés avec leur nom ordinaire. Le PDF contient un objet image. Le contrôle CRC des archives EPUB et Web passe et les octets de la planche à corriger s’y retrouvent à l’identique. Le périmètre du manuscrit est bien protégé par une confirmation lorsque du texte manque. La validation de la planche influence le message affiché dans l’interface et le traitement d’export se fonde sur la présence d’une image avec un statut technique terminé. Le lecteur du fichier reçoit donc la version à corriger sans mention de cet état. [Dialogue d’export](../components/BookViewer.tsx#L209) · [Sélection des planches](../services/exports.ts#L60)

## Ordre de correction proposé

| Priorité | Changement | Vérification attendue |
|---|---|---|
| 1 | Autoriser un casting vide et préserver le texte à l’import. | Un récit décrivant un paysage va de l’import au livre sur les deux profils. Le TXT non UTF-8 est préservé ou signalé avant analyse. Un PDF bref est identifié comme tel. |
| 2 | Contrôler les moments à illustrer et la fidélité des descriptions. | Le récit annoté retrouve les gestes, le détail rapporté dans le dialogue et l’ellipse selon leur contexte. Le scénario du gant bleu est refusé ou marqué à corriger malgré sa référence valide. Le bilan du texte donne son propre résultat. |
| 3 | Répercuter la validation du Script et des planches sur les opérations suivantes. | Une scène provisoire peut être reprise seule. Un livre qui intègre une planche rejetée demande un choix explicite et sa version de travail est identifiable après téléchargement, dans chaque format. |
| 4 | Finir la qualification sur une série d’images et un manuscrit long. | Exécuter le parcours sur un corpus annoté, avec les mêmes passages pour les deux fournisseurs. Relever les erreurs de casting, de décor et de continuité, le taux de planches acceptées à la première génération, le temps et le coût jusqu’au téléchargement. |

## Vérifications et périmètre

`npm run verify` a passé le contrôle TypeScript et Deno, **173 tests Node** et le build Vite. `npm run test:browser -- --reporter=line` a passé **44 scénarios Playwright**. Les essais complémentaires ont utilisé des récits synthétiques, des services IA simulés et des contextes Chromium isolés, avec accès réseau limité au serveur local. La qualité des images réelles est documentée par l’essai OpenAI antérieur. L’état de la version publique, les délais et la qualité sur Gemini et OpenAI en conditions réelles restent à établir pour cette copie du code.

## Corrections appliquées après le diagnostic

| Constat | Comportement vérifié localement |
|---|---|
| Parcours sans personnage et texte altéré à l’import | Un PDF bref avec un décor et aucun personnage atteint l’export Web. Les essais couvrent les textes Windows-1252 et UTF‑16 avec BOM, ainsi que le réimport de projets JSON avec manuscrit brut ou compressé. |
| Moments absorbés et descriptions infidèles | Les indices de dialogue et d’ellipse déclenchent une deuxième lecture de passages courts. La scène conserve une citation précise pour le moment à illustrer. Un contrôle séparé compare les reformulations à l’extrait et aux citations. En cas de rejet ou d’échec de ce contrôle, le Script conserve l’extrait et demande une relecture. |
| Personnages de groupe et moments mélangés | Jusqu’à huit identités tiennent dans trois références visuelles de personnages. Les autres personnes gardent leur description écrite. Le générateur reçoit la consigne d’illustrer un seul instant, avec le repère textuel disponible. |
| Nombre d’appels et échec ponctuel | Le contrôle de fidélité regroupe les descriptions. Douze reformulations mobilisent deux appels de contrôle dans le test. Le test de 60 scènes recopiées garde ses 121 appels. Le Script permet de relire la scène concernée et de générer les autres scènes prêtes. |
| Planche à corriger dans le livre | Les trois formats exigent une confirmation pour une version de travail et signalent son état dans le nom, sur la couverture et dans les scènes concernées. Après validation de la planche dans le storyboard, le livre retrouve son nom habituel. |

Les contrôles du Script et les demandes d’image ont été testés avec des réponses de fournisseurs simulées. La mesure de la fidélité visuelle, du délai et du coût par livre sur Gemini et OpenAI reste à faire avec des essais réels.

La vérification de prépublication `npm run verify:publication` a réussi hors ligne après installation propre dans une copie isolée. Elle a contrôlé TypeScript, Deno, **182 tests Node**, **58 scénarios Chromium** sur ordinateur et mobile simulé, les **247 fichiers statiques**, les **huit archives Netlify** et le bundle de la fonction Edge. Les contrôles de lecture ont inspecté le texte, les images et les mentions des exports PDF, EPUB et Web.
