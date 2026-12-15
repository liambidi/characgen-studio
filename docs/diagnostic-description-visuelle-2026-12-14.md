# CharacGen Studio · Cinq essais sur la description visuelle

14 décembre 2026 · Audit de la copie locale après les corrections du Script. [Diagnostic précédent](diagnostic-script-2026-12-14.md#corrections-appliquées-et-test-approfondi)

La scène témoin se déroule sous un auvent. Nora pose deux clés de cuivre sur un banc de pierre. Une plaque émaillée indique SORTIE. Nora relève ensuite un volet vert et espère que la marée attendra. Cette scène permet de comparer un geste, une quantité, deux matières, une inscription, une action suivante et une pensée.

## 1. Comparer une description de référence à une reprise mot pour mot

La version de référence garde les deux clés, le cuivre, le banc de pierre, l’inscription et la couleur du volet. La pensée sur la marée disparaît. Le moteur soumet cette reformulation au contrôle de fidélité.

Avec les mêmes faits, le fournisseur simulé produit ensuite une copie intégrale de l’extrait dans le champ d’action. Le Script l’accepte comme description finale, pensée comprise. La première version déclenche **un contrôle**, la copie **zéro**. Le chemin rapide s’applique quand la description recopie l’extrait, sans détail de décor séparé ni dialogue détecté. La copie exacte prouve l’origine des mots, tandis que leur pertinence visuelle reste à vérifier. [Chemin de validation de la description](../netlify/shared/analyse.ts#L932)

**Critère de correction.** Une recopie contenant des pensées, des informations abstraites ou plusieurs séquences doit être soumise au même contrôle éditorial qu’une reformulation.

## 2. Faire varier uniquement le moment à illustrer

Le premier essai choisit « dépose deux clés de cuivre ». Le second choisit « relève ensuite le volet vert ». À texte et citations identiques, le moteur construit **exactement la même demande de rédaction**. Le moment est présent dans l’appel d’inventaire et dans le dossier du contrôle final. Le rédacteur ne le reçoit pas comme donnée distincte. Les deux résultats livrent la même description exhaustive.

Cette égalité peut convenir au Script, qui doit conserver les deux actions. Pour l’image, elle laisse au générateur le soin de déterminer quelles positions et quels détails correspondent à l’instant retenu. L’essai établit l’écart entre les données des trois appels. Il ne permet pas de mesurer la fréquence d’une illustration qui mêlerait les deux instants. [Rédaction de la description](../netlify/shared/analyse.ts#L846) · [Consigne d’un instant unique pour l’image](../netlify/edge-functions/gemini.ts#L388)

**Critère de correction.** Décrire tout le passage dans le Script et transmettre aussi à l’illustration les faits visibles au moment choisi, validés avec ce repère.

## 3. Faire varier seulement les guillemets d’une inscription

La même sortie, « La plaque émaillée porte “SORTIE” », est fournie au moteur pour deux citations originales. Lorsque le récit écrit `indique SORTIE`, la rédaction est acceptée. Lorsque le récit écrit `indique « SORTIE »`, la citation reçoit l’indicateur de dialogue. Le filtre supprime alors la phrase qui conserve l’inscription. Deux tentatives de rédaction produisent le même rejet, puis le moteur de reformulation renvoie un message d’incomplétude.

La détection classe les guillemets comme des répliques même quand le récit les attribue explicitement à une plaque. Cela contredit la consigne qui demande de reproduire les inscriptions fidèlement. [Détection des répliques](../netlify/shared/analyse.ts#L588) · [Filtrage des phrases](../netlify/shared/analyse.ts#L881)

**Critère de correction.** Conserver une inscription quand son support est attesté et continuer à traiter les véritables paroles comme du discours.

## 4. Éloigner un trait physique attesté sous un surnom

Le contexte proche indique que Nora Valin s’appelle aussi la Passeuse. Un autre passage indique que la Passeuse a une cicatrice blanche au sourcil gauche. Dans le récit court, les deux citations parviennent au modèle simulé, et la description conserve le trait avec son attribution. Après l’ajout de **32 400 caractères** entre les deux passages, le lien d’identité reste visible, mais le relevé ne reçoit plus la phrase sur la cicatrice. La même phrase redevient disponible si « La Passeuse » est remplacé par « Nora Valin » dans le passage lointain.

Pour les récits longs, la recherche sélectionne les passages distants par les mots du nom principal, sans élargir la recherche aux noms et surnoms établis. Le fait disparaît avant même la rédaction. [Recherche du contexte distant](../netlify/shared/analyse.ts#L614)

**Critère de correction.** Rechercher par les noms et surnoms attestés du casting, puis vérifier que le trait trouvé appartient à la bonne personne et vaut toujours à l’instant illustré.

## 5. Comparer le texte du Script à la consigne d’image préparée

| Description du projet | Champ d’action préparé pour l’image |
| --- | --- |
| 4 000 caractères, avec un ancien résumé | Le geste et l’inscription du Script figurent dans la demande. |
| 4 001 caractères, avec le même résumé | Le champ d’action devient « Une lampe bleue pend au mur. » Le geste et l’inscription disparaissent de ce champ. Le repère des clés reste transmis dans un autre champ. |
| Plus de 4 000 caractères, sans résumé | La limite coupe la fin du texte, ici au milieu de l’inscription. |

L’essai a utilisé un remplissage neutre pour repérer le seuil exact. Le cas avec un ancien résumé a ensuite été rejoué dans l’interface sur ordinateur et mobile, en ouvrant une fiche dans un projet enregistré simulé. Le Script affiche le texte avec la plaque. La demande qu’il produit, transmise à la fonction Edge réelle, remplace le champ d’action par le résumé de la lampe qui n’était pas visible sur la fiche. [Choix du texte envoyé](../netlify/edge-functions/gemini.ts#L148) · [Champ d’action de la consigne](../netlify/edge-functions/gemini.ts#L398)

**Critère de correction.** En cas de description longue, dériver le texte de la version actuelle et préserver les faits de l’instant choisi. Permettre à l’auteur de vérifier le texte qui sera transmis.

## Rejouer les comparaisons

Les cinq essais ont reproduit ces comportements avec les fonctions actuelles. Les réponses d’IA ont été simulées. La dernière comparaison vérifie le contenu de la demande d’illustration. La fidélité de l’image produite par un fournisseur reste à mesurer. La suite Node existante passe également avec **188 tests réussis**.

```powershell
node tests/diagnostics/description-visuelle.mjs
node tests/diagnostics/description-visuelle.mjs --navigateur
```

Le rejeu navigateur utilise `dist` ou le dossier indiqué par `CHARACGEN_PUBLISH_DIR`. Il lance Chromium en profils isolés et limite les requêtes à son serveur local. [Script d’essai](../tests/diagnostics/description-visuelle.mjs)

## Corrections appliquées et résultats du rejeu

| Essai | Résultat après correction |
| --- | --- |
| Recopier la scène avec la pensée sur la marée | Le même contrôle de fidélité s’applique à la copie mot pour mot et à la reformulation. La copie avec la pensée est refusée par le contrôle simulé. Le traitement par lots regroupe les verdicts de 60 scènes en huit appels. |
| Choisir les clés puis le volet | La rédaction reçoit le repère et fournit deux descriptions distinctes pour l’image. La description complète du passage reste dans le Script. Le contrôle vérifie aussi le plan de l’instant. Si la rédaction ne fournit pas de plan exploitable, la citation exacte du moment passe par ce même contrôle. |
| Écrire la plaque avec ou sans guillemets | L’inscription « SORTIE » est conservée dans les deux cas. Une véritable réplique portant le même mot est filtrée. |
| Éloigner le passage sur la cicatrice | La description conserve la cicatrice après 32 400 caractères de séparation. Le test réussit avec un surnom relié par le texte ou renseigné dans le casting. Une appellation qui désigne deux fiches est écartée. |
| Dépasser 4 000 caractères dans une ancienne fiche | La description de 4 001 caractères est transmise en entier, avec ou sans ancien résumé. Sur ordinateur et mobile, le texte affiché dans « Texte transmis pour l’illustration » correspond au champ d’action réellement préparé. |

Le plan associé à l’instant devient caduc quand l’auteur change le moment, l’extrait ou les faits de la scène. Un rejeu navigateur vérifie la réception tardive d’une reformulation pour un ancien moment, puis la transmission du nouveau plan après une seconde reformulation.

La vérification Netlify hors ligne réussit avec 188 tests Node et 72 essais Chromium. Les relectures et demandes d’image du scénario ont été comparées avec des réponses de modèles simulées.
