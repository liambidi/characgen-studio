# CharacGen Studio · Cinq nouveaux essais du manuscrit au livre

14 décembre 2026 · Copie locale basée sur `e52c418`, avec les corrections du premier diagnostic.

Le parcours peut aboutir à un livre dont le texte diffère du manuscrit. Les deux écarts les plus lourds apparaissent aux extrémités du parcours. Un PDF à deux colonnes peut entrer dans le mauvais ordre. Un texte japonais et arabe peut sortir amputé dans un PDF présenté comme ordinaire. Trois autres essais montrent pourquoi la révision du Script et la reprise d’une analyse interrompue peuvent aussi altérer le livre. [Premier diagnostic et corrections](diagnostic-recit-livre-2026-12-14.md)

## 1. Contrôle de l’ordre de lecture d’un PDF à deux colonnes

Un PDF synthétique d’une page présente trois lignes à gauche, `G1 G2 G3`, puis trois lignes à droite, `D1 D2 D3`. Les coordonnées des lignes définissent deux colonnes distinctes. Les objets texte sont écrits dans le fichier par rangée, ce qui dissocie l’ordre interne du fichier et l’ordre de lecture prévu.

Sur ordinateur et mobile, l’aperçu importé donne **G1 D1 G2 D2 G3 D3**. Il indique « Pages PDF lues · 1 sur 1 » sans signaler de doute sur l’ordre de lecture. L’extraction concatène les éléments de texte renvoyés par PDF.js et ne se sert pas de leurs coordonnées pour reconstruire les colonnes. Une analyse lancée depuis cet aperçu reçoit donc des scènes déjà mélangées dans le texte source. Ce cas concerne le PDF soumis à l’essai. D’autres PDF à colonnes peuvent contenir un ordre interne approprié. [Extraction PDF](../services/pdfService.ts#L51) · [Aperçu avant analyse](../components/LectureDocument.tsx#L43)

**Critère de correction.** Le même document importé dans l’application donne `G1 G2 G3 D1 D2 D3`. Si l’ordre est ambigu, l’aperçu le signale avant que le lecteur ne lance l’analyse.

## 2. Test par permutation des scènes à début identique

Deux extraits commencent par le même refrain de **179 caractères**. Le premier se termine au printemps avec un carnet bleu. Le second se termine en automne avec un foulard gris. Un troisième extrait est distinct. L’ordre dans le manuscrit est « Printemps », « Automne », « Dernier soir ». Le Script reçoit volontairement l’ordre « Automne », « Printemps », « Dernier soir ».

Le bouton « Réordonner » laisse la permutation en place sur les deux profils et annonce « Les scènes sont déjà dans l’ordre du texte. » Le bilan textuel du même ordre atteint seulement **55 %**. Le tri cherche la première occurrence des 150 premiers caractères de chaque extrait. Les deux refrains partagent donc la même position calculée, alors que leurs extraits entiers commencent aux positions 0 et 221. Le tri annoncé et le bilan de couverture se contredisent. [Tri du Script](../App.tsx#L1499) · [Bilan des passages dans l’ordre](../services/bilanScript.ts#L5)

**Critère de correction.** Réordonner restitue les trois passages à leur position dans le manuscrit. Si des copies intégrales d’un passage restent indiscernables, le Script affiche l’ambiguïté au lieu d’annoncer un ordre vérifié.

## 3. Comparaison avant et après le renommage d’un personnage

Le même projet est ouvert dans deux sessions indépendantes. Nora possède une fiche illustrée et apparaît dans une scène sur le quai. Dans la session témoin, la demande d’illustration contient « Nora » et **un portrait**. Dans l’autre, la fiche est renommée « Mina », son nouveau nom est confirmé dans le Casting, puis la même scène est lancée. Sur ordinateur et mobile, la demande contient toujours « Nora » et **aucun portrait**.

La fiche a un identifiant conservé lors de la modification. Les scènes stockent cependant les personnages présents par nom. Le renommage met à jour la fiche et peut marquer une ancienne planche à revoir, tandis que le nom de présence reste « Nora ». Le sélecteur d’images ne retrouve plus la fiche de Mina. Le dessin final dépend alors d’une demande privée de la référence qui assurait la continuité du personnage. [Modification du personnage](../App.tsx#L1106) · [Rapprochement des noms](../netlify/shared/analyse.ts#L200) · [Préparation des références](../services/geminiService.ts#L664)

**Critère de correction.** Renommer la fiche conserve l’identité et le portrait de référence dans toutes les scènes liées. Le texte original du manuscrit reste fidèle à son auteur.

## 4. Injection d’une interruption après la livraison d’une scène

Le moteur local, avec un fournisseur simulé, découpe un récit en deux scènes. Ses deux livraisons intermédiaires contiennent les titres et les repères visuels. Le champ `originalTextExcerpt` est vide pour chaque fiche intermédiaire. Les deux extraits sont présents à la livraison finale lorsque le traitement va au bout.

Dans le navigateur, une erreur est injectée après réception de la première fiche, dont le titre est corrigé en « La lanterne du quai ». Sur ordinateur et mobile, le titre corrigé reste disponible, le Script indique que le découpage est incomplet, et l’extrait de cette scène reste vide. La scène peut être illustrée. La demande perd aussi le repère visuel, faute d’extrait permettant de le valider. Après les deux confirmations prévues, le Web télécharge `Manuscrit_audit_Web_partiel_travail.zip`. Le livre affiche « Extrait du manuscrit manquant » à la place du premier passage, dont la fiche avait pourtant été livrée. [Contrat de livraison intermédiaire](../netlify/shared/analyse.ts#L2003) · [Récupération des scènes provisoires](../App.tsx#L481) · [Validation du moment avant génération](../services/geminiService.ts#L644) · [Préparation du livre](../components/BookViewer.tsx#L33)

**Critère de correction.** Après interruption, les scènes livrées conservent leurs extraits exacts, leurs repères et les corrections déjà saisies. Une reprise complète les scènes manquantes. Le Script permet de récupérer l’extrait d’une scène avant de lancer sa planche.

## 5. Comparaison des trois fichiers issus d’un même récit multilingue

Une scène validée contient du français, la phrase japonaise « 夜が明けた。舟が戻る。 » et la phrase arabe « ثم عاد القارب إلى الميناء. ». Les trois formats se téléchargent sous leur nom habituel, sans confirmation particulière, sur ordinateur et mobile.

Le chapitre EPUB et le HTML du ZIP contiennent le passage original à l’identique. Le texte extrait de la page PDF donne « Le mot témoin ouvre la lecture. . Fin du passage. » pour ce passage. Le contrôle de la table Unicode de la police embarquée trouve **0 lettre sur 9** pour le japonais et **0 sur 21** pour l’arabe du test. Le contrôle du périmètre se fait avant l’export, sur les extraits du projet. Il ne couvre donc pas la capacité du PDF à représenter les caractères qu’il reçoit. [Police PDF](../services/exports.ts#L91) · [Périmètre de la police](../scripts/preparer-police-pdf.py#L13) · [Conditions d’export](../components/BookViewer.tsx#L87)

**Critère de correction.** Un PDF annoncé comme complet préserve les caractères et donne un ordre lisible pour les écritures prises en charge. L’application signale les écritures que le moteur PDF ne peut pas produire avant le téléchargement.

## Priorités et vérifications

- **Intégrité du manuscrit.** L’ordre de lecture des PDF importés et les caractères absents des PDF exportés passent en premier. Ces deux cas peuvent altérer le récit lors d’un parcours qui paraît réussi.
- **Identité et continuité pendant la révision.** Le tri, le renommage et la livraison intermédiaire doivent conserver des liens stables vers le texte et les personnages. Les corrections de titre ou de fiche restent récupérables pendant ces opérations.

Le build Vite de la copie locale aboutit et la suite de **182 tests Node** passe. Les cinq essais ciblés et le témoin du renommage ont été exécutés dans des contextes Chromium isolés, en profils ordinateur et mobile. Les traitements IA et comptes nécessaires ont été simulés avec des données synthétiques. Les comparaisons PDF, EPUB et Web portent sur les vrais fichiers téléchargés. La fidélité des images de Gemini ou OpenAI en conditions réelles et la version publique restent à vérifier.

## Corrections appliquées

- **Import PDF.** Les positions du texte permettent de rétablir l’ordre des colonnes quand une séparation régulière les identifie. Les pages au résultat incertain sont signalées dès l’aperçu.
- **Ordre du Script.** Le tri utilise les bornes enregistrées lorsqu’elles correspondent encore à l’extrait. Il recherche sinon l’extrait entier. Les occurrences indiscernables gardent leur place et déclenchent un avertissement.
- **Raccord avec le Casting.** Le nouveau nom suit les scènes liées à la fiche. Les anciennes appellations servent à reconnaître le personnage dans le manuscrit, les descriptions et les nouveaux découpages. Le test vérifie la présence du portrait dans la demande d’image et le texte du manuscrit à l’identique.
- **Reprise.** Les livraisons partielles conservent les bornes nécessaires à la restitution exacte des passages. Après interruption, « Reprendre le découpage à la suite » traite le texte restant avec le contexte du passage précédent et conserve les corrections déjà saisies.
- **Export PDF.** Le Livre vérifie les caractères de la sélection dans la police utilisée. Il désactive le PDF lorsqu’un caractère serait perdu. Les essais téléchargent le même texte japonais et arabe sans perte en EPUB et en Web.

La vérification de prépublication `npm run verify:publication` a réussi hors ligne sur la copie corrigée. Elle a contrôlé TypeScript, Deno, **184 tests Node**, **68 scénarios navigateur** sur ordinateur et mobile simulé, les **huit archives Netlify** et le bundle de la fonction Edge. Les demandes d’analyse et d’illustration sont simulées dans les scénarios navigateur.
