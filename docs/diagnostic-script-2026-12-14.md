# CharacGen Studio · Cinq nouveaux essais sur le Script

14 décembre 2026 · Copie locale basée sur `e52c418`, avec les corrections des deux diagnostics précédents.

Le Script relie le manuscrit, les descriptions et les demandes d’image. Les vérifications actuelles peuvent laisser passer un plan dont la description et le moment à illustrer concernent deux actions différentes. Les essais suivants examinent les opérations qui transforment le Script une fois les premières scènes disponibles. [Diagnostic initial](diagnostic-recit-livre-2026-12-14.md) · [Diagnostic de lecture et de révision](diagnostic-lecture-revision-2026-12-14.md)

## 1. Comparer les résultats du Scanner à un séquencier de référence

Le manuscrit de test contient une lanterne posée près d’une fenêtre, un coffre soulevé et un départ le lendemain. Le séquencier comporte déjà la fenêtre et le départ. Le Scanner reçoit comme réponse simulée une autre description de la lanterne et la scène du coffre, réellement absente.

Sur ordinateur et mobile, il ajoute les deux fiches à la fin. L’ordre du Script devient **fenêtre → départ → lanterne déjà couverte → coffre oublié**. Le passage de la lanterne est désormais cité deux fois. L’extrait du coffre est placé après le départ, dont il est censé précéder l’action. Le bilan ne retrouve plus que **68 %** du texte dans l’ordre et la génération du storyboard reste disponible.

La demande envoie les titres des scènes existantes sans leurs extraits ni leurs positions. L’interface compare ensuite les descriptions et ajoute les fiches acceptées à la fin. Une reformulation suffit donc à faire passer un doublon exact de passage et de moment. [Demande du Scanner](../App.tsx#L1462) · [Ajout des résultats](../App.tsx#L571)

**Critère de correction.** Le coffre est proposé entre la fenêtre et le départ. Une deuxième fiche employant le même extrait et le même moment est signalée. Si une suggestion détaille une action distincte dans un passage déjà couvert, l’auteur peut décider comment découper ce passage.

## 2. Contrôler les sources de « Reformuler depuis le récit »

Deux scènes contiennent exactement la même phrase. La première se déroule au moulin, avec un manteau rouge. La seconde se déroule au port, après que Nora a enfilé un manteau bleu. Le Script possède les bornes de la deuxième occurrence et un moment choisi par l’auteur dans la phrase.

Sur les deux profils, la demande envoyée au serveur omet les bornes et le moment choisi. L’essai du moteur confirme qu’il situe la relecture à la **première occurrence**, au caractère 49 au lieu du caractère 149. Le manteau bleu apparaît alors sous « Après l’extrait », alors que Nora l’a déjà enfilé au moment de la scène du port.

Un second essai du moteur fournit une phrase absente du manuscrit sur une boussole en nacre. Le fournisseur simulé la recopie. Le moteur la renvoie avec une citation d’origine `extrait` et sans marque provisoire. Il accepte donc l’extrait saisi comme support de preuve même quand il ne l’a retrouvé nulle part dans le texte source. Ce résultat porte sur le comportement du contrôle après réception de la réponse, indépendamment de la fréquence de l’erreur chez un fournisseur réel. [Données envoyées à la relecture](../App.tsx#L1482) · [Localisation et sources au serveur](../netlify/shared/analyse.ts#L1025)

**Critère de correction.** La reformulation de la scène du port utilise sa deuxième occurrence et son moment choisi. Un extrait introuvable est signalé avant qu’il puisse servir de citation vérifiée.

## 3. Faire arriver un découpage final pendant une correction d’auteur

Une première fiche publiée pendant l’analyse contient deux actions. L’auteur précise la seconde dans sa description. Le moteur répare ensuite une frontière de découpage. La deuxième action quitte la première fiche et rejoint la suivante.

L’essai direct fait fonctionner le moteur réel avec des réponses simulées. Il livre d’abord le coffre de Noé et la lanterne de Lina dans le même extrait, puis la vérification des doublons les sépare. Le rapprochement final conserve sur la fiche du coffre la phrase écrite par l’auteur sur la lanterne de Lina. Dans le navigateur, le cas analogue envoie une demande qui associe **le coffre de Lise dans la description** et **la lanterne de Nora comme moment à illustrer**. Aucun statut de vérification ne bloque cette demande, sur ordinateur ou mobile.

Le rapprochement conserve les modifications champ par champ et actualise l’extrait à partir du résultat final. Il ne soumet pas la description conservée à une nouvelle validation lorsque les limites de l’extrait changent. [Réparation des limites par le moteur](../netlify/shared/analyse.ts#L2040) · [Rapprochement des fiches livrées](../services/decoupageAnalyse.ts#L95)

**Critère de correction.** Une correction d’auteur reste récupérable après un changement de limites. Si le nouveau passage change l’action couverte, le Script affiche la version à vérifier avant de générer sa planche.

## 4. Comparer l’effet d’un réglage d’image et d’une modification du moment

Une scène possède deux personnages illustrés et une citation sur la lanterne. Donner la priorité au portrait de Lise fait passer le nombre de citations visibles de **un à zéro**, alors que ni l’extrait ni la description n’ont changé.

On remplace ensuite le moment « pose une lanterne jaune » par la citation exacte « Lise soulève le coffre noir sous un auvent ». La description reste « Nora pose une lanterne jaune. » Elle ne demande pas de relecture et le bouton de génération reste actif. La demande interceptée contient simultanément les deux consignes contradictoires. Les résultats se reproduisent sur les deux profils.

La priorité d’un portrait et le repère du moment sont rangés parmi les changements visuels qui effacent les sources. Changer le repère n’invalide toutefois pas une description écrite pour l’action précédente. [Formulaire du Script](../components/SceneReview.tsx#L669) · [Règles de mise à jour des scènes](../services/validationIllustration.ts#L3)

**Critère de correction.** Modifier la priorité d’un portrait conserve les citations. Choisir un autre moment demande de vérifier que la description lui correspond avant de générer l’image.

## 5. Parcourir « Ajouter / Scanner » uniquement au clavier

Entrée ouvre le panneau, mais le focus reste sur « Ajouter / Scanner », derrière celui-ci. Tab déplace le focus vers la recherche du Script, toujours derrière le panneau. Saisir « introuvable » modifie le filtre et retire les scènes visibles en arrière-plan. Échap laisse le panneau ouvert.

Les mêmes opérations fonctionnent ainsi en profil ordinateur et mobile avec clavier simulé. Le panneau ne s’annonce pas comme une boîte de dialogue et ne gère ni l’entrée du focus, ni son confinement, ni la fermeture par Échap. [Ouverture de l’outil d’ajout](../components/SceneReview.tsx#L385) · [Structure du panneau](../components/SceneReview.tsx#L799)

**Critère de correction.** À l’ouverture, le focus entre dans le panneau. Tab reste à l’intérieur et Échap ferme le panneau et rend le focus à son bouton d’ouverture.

## Priorités et vérifications

- **D’abord la fidélité des plans.** La relecture ciblée et l’arrivée d’un nouveau découpage peuvent faire valider une description dont le passage ou le moment ne correspond plus. Elles doivent contrôler ensemble les bornes, le repère et les preuves.
- **Ensuite les corrections du séquencier.** Le Scanner doit traiter la couverture et l’ordre du manuscrit. Les réglages d’illustration doivent garder à l’écran les citations encore valides. L’éditeur d’ajout doit isoler les actions du panneau de celles du Script.

Le build Vite et les **184 tests Node** passent. Les essais utilisent le build local, des manuscrits synthétiques et des contextes Chromium isolés, en profils ordinateur et mobile. Les réponses des modèles sont simulées. Les requêtes d’illustration citées sont celles réellement produites par l’application puis interceptées avant envoi. Ces essais vérifient les décisions du Script et les données qu’il transmet. La qualité des images produites par un fournisseur réel reste hors de ce périmètre.

## Corrections appliquées et test approfondi

1. Le Scanner insère les scènes manquantes à leur position dans le manuscrit. Il écarte les doublons de moment et présente les chevauchements à l’auteur pour qu’il choisisse le moment ou scinde la scène. Les propositions restent disponibles après réouverture du projet. [Intégration des propositions](../services/scannerScript.ts)
2. La reformulation exige un extrait retrouvé dans le manuscrit, utilise ses bornes et vérifie le moment choisi. Pour une phrase répétée, le Scanner peut maintenant utiliser une citation plus large qui désigne une seule occurrence. [Ancrage de la reformulation et du Scanner](../netlify/shared/analyse.ts)
3. Un découpage final qui déplace les limites conserve la correction d’auteur, puis marque la description comme provisoire et retire les citations et repères devenus caducs. [Rapprochement du découpage](../services/decoupageAnalyse.ts)
4. Les réglages de portrait et de cadrage conservent les citations. Un changement de moment demande de revoir ou de confirmer la description avant de relancer l’illustration. [Validation des scènes](../services/validationIllustration.ts)
5. Le panneau « Ajouter / Scanner » reçoit le focus, le garde à l’intérieur et rend le focus au bouton d’ouverture à la fermeture par Échap. [Panneau du Script](../components/SceneReview.tsx)

Le nouveau scénario enchaîne le rejet d’une lanterne proposée en double, l’insertion d’une scène oubliée, la réouverture du projet et la scission d’une scène existante. Il change ensuite le moment pendant qu’une première reformulation est en cours. Le Script écarte la réponse devenue obsolète, puis la demande d’illustration contient « Lise ouvre le placard » et le moment correspondant. Le projet sauvegardé préserve le texte du manuscrit et les quatre extraits dans l’ordre. Le scénario et le parcours clavier passent sur ordinateur et mobile avec des réponses de modèles simulées. [Parcours navigateur](../tests/browser/brouillons-storyboard.spec.mjs#L610)

Un essai serveur soumet aussi la phrase répétée avec quatre contextes. Le Scanner conserve uniquement la seconde occurrence, appuyée par un contexte exact et unique. Il écarte le passage déjà couvert, le contexte contenant les deux occurrences et la citation inventée. [Essai serveur](../tests/prompts.test.mjs#L448)

Un essai local sur un manuscrit synthétique de 1,1 million de caractères vérifie l’intégration des résultats du Scanner. Sur les 170 fiches initiales, la moitié utilise l’ancien format sans bornes. Le Script réinsère les 10 passages oubliés malgré une réponse en ordre inverse, écarte les 10 doublons et restitue les 180 scènes dans l’ordre du manuscrit.

La vérification Netlify hors ligne réussit avec 188 tests Node et 72 essais Chromium. Elle inclut les contrôles TypeScript et Deno, la compilation Vite et le chargement des archives des fonctions.
