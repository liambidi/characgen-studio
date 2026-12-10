# Format unique et exports multiples

Date : 2026-12-10. Demande de Liam : « forcer le format généré à être adapté à celui du livre à la fin (on ne choisit plus le format), par contre cet output peut être généré en plusieurs formats différents ».

## Décisions arbitrées par Liam

| Question | Réponse |
|---|---|
| Format du livre | Moyen 16 x 24 cm, illustrations en 2:3. Le choix du cadrage disparaît. |
| Résolution | Le choix 1K, 2K, 4K reste. |
| Sorties | PDF, Web (HTML en ZIP), EPUB. Pas d'export PNG. |
| EPUB | Recomposable, le texte s'adapte à la liseuse. |
| Bouton Imprimer | Retiré. |
| Anciens projets | Aucune compatibilité à garder. |

## Conception

1. **Le format devient une constante.** `services/formats.ts` ne garde que `FORMAT_LIVRE` (160 x 240 mm), `RATIO_ILLUSTRATION` (`2:3`), `RATIO_DOUBLE_PAGE`, `libelleFormat` et `LIBELLE_RESOLUTION`. Disparaissent : le catalogue des dix formats, `ratioPourCadrage`, `ecartDeCadrage`, `remplissageDuLiseur`, `formatParId`, `LIBELLE_CADRAGE`, le type `Cadrage` et le type `BookFormat` côté catalogue.
2. **Génération.** Décors et scènes sont demandés en 2:3. La planche à trois vues garde son 3:2 (décision du 26/08).
3. **Données.** `formatId` et `cadrage` sortent de l'état d'`App.tsx` et du projet sauvegardé. Un fichier qui les contient encore s'ouvre, ces champs sont ignorés.
4. **Écran.** `ChoixFormat` devient un encart « Finesse des images » : 1K, 2K, 4K et une ligne qui annonce le format imposé. L'avertissement de format de l'étape Livre disparaît.
5. **Exports.** Les fonctions d'export quittent `BookViewer.tsx` pour `services/exports.ts`, une par sortie :
   - `exporterPdf` : la mise en page actuelle, inchangée, en 16 x 24 cm ;
   - `exporterWeb` : l'archive ZIP actuelle, inchangée ;
   - `exporterEpub` : nouveau, EPUB 3 recomposable construit avec JSZip, sans dépendance ajoutée. Couverture si la première planche a une image, une section XHTML par planche (illustration, lieu, titre, texte), une table des matières `nav.xhtml`.
   La partie pure de l'EPUB (`construireEpub`, qui rend la liste des fichiers) vit dans `services/epub.ts`, sans import de valeur, pour être testée par Node.
6. **Imprimer** est retiré de `BookViewer`.

## Hors périmètre

Le liseur, la mise en page du PDF, la planche à trois vues, le déploiement.

## Vérification

- `tests/formats.test.mjs` réécrit pour le format unique.
- `tests/epub.test.mjs` : `mimetype` en premier, contenu exact `application/epub+zip`, `container.xml` pointe vers `content.opf`, manifeste et spine cohérents, une section par planche, texte échappé.
- `npm run verify` : types, edge function, tests, build.
- Un EPUB produit à partir d'un jeu de planches de démonstration, contrôlé par un validateur s'il est disponible.
