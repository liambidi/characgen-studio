/**
 * Tests des prompts envoyes a l'IA.
 *
 * Le premier test de ce fichier est celui qui aurait detecte immediatement le
 * bug le plus couteux du projet : les trois fonctions "Scanner" recevaient bien
 * le texte du recit mais oubliaient de le transmettre au modele, qui repondait
 * donc a partir de rien, en inventant des personnages.
 *
 * Lancement : npm test
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

// Node 24 sait lire un module TypeScript directement : le fichier partage est
// donc teste sur son comportement reel, pas seulement sur ce que son texte
// contient. Une lecture de chaine ne voit pas un decoupage qui perd la moitie
// d'un roman, une assertion sur la sortie, si.
import {
  couperParagrapheLong,
  decouperEnParagraphes,
  lireJson,
  imageValide,
  memePersonnage,
  memeLieu,
  creerLocalisateur,
  construireSegmentsDepuisCarte,
  completerDescriptionScene,
  indicesDescriptionsIdentiques,
  decouperEnScenes,
  relireDescriptionScene,
  trouverPersonnagesManquants,
  trouverDecorsManquants,
  trouverScenesManquantes,
  analyserRecit,
  ErreurDeSaisie,
} from "../netlify/shared/analyse.ts";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");

/** L'Edge Function : generation d'images et taches courtes. */
const SOURCE = lire("../netlify/edge-functions/gemini.ts");
/** La logique d'analyse d'un recit, partagee par les deux serveurs. */
const PARTAGE = lire("../netlify/shared/analyse.ts");
/** La fonction d'arriere-plan, qui dispose de 15 minutes au lieu de 35 secondes. */
const FOND = lire("../netlify/functions/analyse-background.mts");
/** Le service appele par le navigateur. */
const CLIENT = lire("../services/geminiService.ts");

/** Taille de morceau utilisee par les tests de decoupage. */
const TAILLE_MORCEAU = 12_000;

/** Extrait le corps d'une fonction du fichier indique, pour l'inspecter. */
const corpsDeLaFonction = (nom, source = SOURCE) => {
  const debut = source.indexOf(`const ${nom} = async`);
  assert.notEqual(debut, -1, `La fonction ${nom} est introuvable`);

  // On s'arrete a la declaration suivante de meme niveau.
  const suite = source.slice(debut + 10);
  const fin = suite.search(/\n(?:const|export const|export default|\/\/ ---)/);
  return suite.slice(0, fin === -1 ? undefined : fin);
};

/** Outils factices : capture ce qui part vers le modele et rejoue des reponses. */
const outilsFactices = (repondre, verifier = (dossiers) => ({
  verdicts: dossiers.map(({ numero }) => ({ numero, fidele: true })),
})) => {
  const requetes = [];
  let demandesRedaction = 0;
  return {
    requetes,
    outils: {
      Type: { OBJECT: "OBJECT", ARRAY: "ARRAY", STRING: "STRING", INTEGER: "INTEGER", BOOLEAN: "BOOLEAN" },
      generer: async (role, requete) => {
        const contents = String(requete.contents);
        requetes.push({ role, contents });
        if (contents.startsWith("Contrôle de fidélité visuelle indépendant.")) {
          assert.equal(role, "texteRapide");
          return { text: JSON.stringify(verifier(JSON.parse(contents.split("DOSSIERS À CONTRÔLER :\n")[1]))) };
        }
        return { text: repondre(++demandesRedaction, contents) };
      },
    },
  };
};

// ---------------------------------------------------------------------------
// Le recit part entier chez le modele : plus aucune condensation
//
// Decision du 25 aout 2026 : plus aucun resume intermediaire. L'ancien code
// condensait chaque morceau puis jetait le texte d'origine, et le detail
// disparaissait avec lui.
//
// Precision du 26 aout 2026 : le recit est de nouveau parcouru par tranches,
// mais ce n'est PAS un retour en arriere. Ce qui a ete supprime, c'est le
// resume ; ce qui existe maintenant, c'est l'envoi du texte BRUT de chaque
// tranche. Le modele lit donc toujours l'integralite du recit, simplement en
// plusieurs fois, parce qu'un inventaire demande sur 300 000 caracteres d'un
// coup revient a une synthese. Les tests ci-dessous gardent les deux exigences :
// aucune condensation, et une couverture complete.
// ---------------------------------------------------------------------------

test("la condensation a disparu de tout le code serveur", () => {
  for (const [nom, source] of [["le fichier partage", PARTAGE], ["l'Edge Function", SOURCE], ["la fonction d'arriere-plan", FOND]]) {
    assert.ok(
      !source.includes("condenserSegment"),
      `${nom} ne doit plus condenser le recit : il part entier chez le modele`
    );
    assert.ok(
      !source.includes("preparerTexte"),
      `${nom} ne doit plus preparer/resumer le texte avant l'analyse`
    );
  }
});

test("l'analyse du recit transmet le texte integral au modele", async () => {
  // CE QUE CE TEST GARDE
  //
  // Le bug le plus couteux du projet : le recit etait ramene a 12 000
  // caracteres par un `slice` silencieux, et 97 % d'un roman n'etaient jamais
  // lus. Rien ne l'indiquait, la bible graphique paraissait juste pauvre.
  //
  // CE QUI A CHANGE LE 2026-08-26
  //
  // L'analyse ne tient plus en un seul appel : le recit est inventorie par
  // tranches, parce qu'un modele a qui on donne un roman entier d'un coup rend
  // une synthese et non un inventaire. L'exigence, elle, ne bouge pas : la
  // reunion des prompts doit couvrir le recit en entier. C'est donc la
  // couverture qui est verifiee, et non plus le nombre d'appels.
  const roman = "Un evenement se produisit dans la maison basse. ".repeat(1_000); // ~47 000 caracteres
  const { requetes, outils } = outilsFactices(() =>
    JSON.stringify({ characters: [], environments: [], suggestedStyle: "test" })
  );

  await analyserRecit(outils, roman);

  // Les memes tranches que celles fabriquees par l'analyse, a la meme taille.
  const tranches = decouperEnParagraphes(roman, 40_000);
  const prompts = requetes.map((r) => String(r.contents));

  assert.ok(tranches.length > 1, "Un roman de 47 000 caracteres doit produire plusieurs tranches");

  for (const [i, tranche] of tranches.entries()) {
    assert.ok(
      prompts.some((p) => p.includes(tranche)),
      `La tranche ${i + 1} sur ${tranches.length} n'est transmise a aucun appel : une partie du recit n'est pas lue`
    );
  }

  // Et rien n'a ete resume avant d'etre envoye : la somme des tranches
  // transmises fait bien la longueur du roman.
  const totalTransmis = tranches.reduce((somme, t) => somme + t.length, 0);
  assert.ok(
    totalTransmis >= roman.trim().length,
    `Seulement ${totalTransmis} caracteres transmis pour un recit de ${roman.length}`
  );
});

test("un recit court tient toujours en un seul appel, sans passe de rapprochement inutile", () => {
  // Le decoupage ne doit pas couter un appel de plus sur un texte qui n'en a
  // pas besoin : la consolidation ne se declenche qu'a partir de deux tranches.
  assert.match(PARTAGE, /if \(faites > 1\) \{/);
});

test("aucun prompt ne tronque brutalement le texte du recit", () => {
  const mauvaisesTroncatures = (SOURCE + PARTAGE + FOND).match(/text\.slice\(0,\s*\d{4,}\)/g) || [];
  assert.equal(
    mauvaisesTroncatures.length,
    0,
    `Le texte du recit ne doit pas etre tronque a longueur fixe. Trouve : ${mauvaisesTroncatures.join(", ")}`
  );
});

// ---------------------------------------------------------------------------
// Les fonctions de recherche, desormais sur le rail d'arriere-plan
// ---------------------------------------------------------------------------

test("les recherches d'elements manquants transmettent le texte entier, la quantite et les elements connus", async () => {
  const roman = "Le chevalier traversa la lande grise vers le donjon. ".repeat(400); // ~21 000 caracteres

  const cas = [
    {
      nom: "trouverPersonnagesManquants",
      lancer: (outils) => trouverPersonnagesManquants(outils, roman, ["Aldric", "Maeve"], 3, "cherche le forgeron"),
      reponse: JSON.stringify({ characters: [] }),
    },
    {
      nom: "trouverDecorsManquants",
      lancer: (outils) => trouverDecorsManquants(outils, roman, ["Aldric", "Maeve"], 3, "cherche le forgeron"),
      reponse: JSON.stringify({ environments: [] }),
    },
    {
      nom: "trouverScenesManquantes",
      lancer: (outils) => trouverScenesManquantes(outils, roman, ["Aldric", "Maeve"], ["Paul"], [], 3, "cherche le forgeron"),
      reponse: JSON.stringify({ scenes: [] }),
    },
  ];

  for (const { nom, lancer, reponse } of cas) {
    const { requetes, outils } = outilsFactices(() => reponse);
    await lancer(outils);

    assert.equal(requetes.length, 1, `${nom} doit lire le recit en un seul appel`);
    assert.ok(requetes[0].contents.includes(roman), `${nom} doit envoyer le recit ENTIER au modele`);
    assert.ok(/exactement 3/.test(requetes[0].contents), `${nom} doit transmettre la quantite demandee`);
    assert.ok(requetes[0].contents.includes("Aldric"), `${nom} doit lister les elements deja trouves`);
    assert.ok(requetes[0].contents.includes("forgeron"), `${nom} doit transmettre les indices de l'utilisateur`);
  }
});

// ---------------------------------------------------------------------------
// La carte des scenes : localisation des citations dans le recit
//
// La passe 1 renvoie, pour chaque scene, une citation exacte de ses premiers
// mots. Ces fonctions retrouvent la position de la citation dans le texte
// original. Elles sont pures : testables sans cle API.
// ---------------------------------------------------------------------------

test("une citation exacte est retrouvee a sa position", () => {
  const recit = "Il marcha vers l'Épée du Roi. Puis il dormit longtemps.";
  const localiser = creerLocalisateur(recit);
  assert.equal(localiser("Puis il dormit"), recit.indexOf("Puis il dormit"));
});

test("une citation aux accents ou a la casse pres est quand meme retrouvee", () => {
  const recit = "Il marcha vers l'Épée du Roi. Puis il dormit longtemps.";
  const localiser = creerLocalisateur(recit);
  assert.equal(localiser("l'epee du roi"), recit.indexOf("l'Épée"));
  assert.equal(localiser("PUIS IL DORMIT"), recit.indexOf("Puis il dormit"));
});

test("une apostrophe typographique ne fait pas rater la citation", () => {
  const recit = "Il marcha vers l'Épée du Roi. Puis il dormit longtemps.";
  const localiser = creerLocalisateur(recit);
  assert.equal(localiser("l’epee du roi"), recit.indexOf("l'Épée"));
});

test("les retours a la ligne du recit ne font pas rater la citation", () => {
  const recit = "Le vent tomba.\n  La mer se calma d'un coup.";
  const localiser = creerLocalisateur(recit);
  const position = localiser("La mer se calma");
  assert.equal(position, recit.indexOf("La mer"));
});

test("une citation absente du recit renvoie -1", () => {
  const localiser = creerLocalisateur("Il ne se passa rien ce jour-la.");
  assert.equal(localiser("le dragon invisible"), -1);
});

test("une action très brève peut ouvrir une scène sur une citation exacte", () => {
  const extraits = ["Nora bloque le frein. ", "Il cède. ", "La barre vibre. ", "Du gel."];
  const texte = extraits.join("");
  const segments = construireSegmentsDepuisCarte(texte, ["Nora bloque le frein", "Il cède.", "La barre vibre.", "Du gel."]);
  assert.deepEqual(segments.map(({ debut, fin }) => texte.slice(debut, fin)), extraits);
  assert.ok(segments.every(({ approche }) => !approche));
});

test("la carte des scenes couvre toujours le recit en entier, sans perte", () => {
  const recit = "AAA premiere scene. BBB deuxieme scene. CCC troisieme scene. DDD quatrieme scene.";
  const segments = construireSegmentsDepuisCarte(recit, ["AAA premiere", "BBB deuxieme", "CCC troisieme", "DDD quatrieme"]);

  assert.equal(segments.length, 4);
  assert.equal(segments[0].debut, 0, "La premiere scene commence toujours au debut du recit");
  const recolle = segments.map((s) => recit.slice(s.debut, s.fin)).join("");
  assert.equal(recolle, recit, "Les segments doivent recouvrir exactement le recit");
  assert.ok(segments.every((s) => !s.approche), "Toutes les citations etaient exactes : aucune borne approchee");
});

test("une citation introuvable donne une borne approchee, jamais un trou", () => {
  const phrase = "Le vieux marin regarda la mer grise et compta les vagues du soir. ";
  const recit = phrase.repeat(60); // assez long pour que l'interpolation ait la place de couper
  const citations = ["Le vieux marin", "CETTE PHRASE N'EXISTE PAS DU TOUT", phrase.repeat(40).slice(0, 40)];
  const segments = construireSegmentsDepuisCarte(recit, citations);

  assert.equal(segments.length, 3);
  const recolle = segments.map((s) => recit.slice(s.debut, s.fin)).join("");
  assert.equal(recolle, recit, "Meme avec une citation fausse, rien ne doit disparaitre");
  assert.ok(segments[1].approche, "La borne de la citation introuvable doit etre marquee approchee");
  assert.ok(segments[1].debut > 0 && segments[1].debut < recit.length, "La borne approchee doit tomber dans le recit");
});

test("une citation dans le desordre est traitee comme introuvable", () => {
  const recit = "Premiere partie du texte. Deuxieme partie du texte. Troisieme partie du texte.";
  // La troisieme citation pointe AVANT la deuxieme : elle doit etre ignoree et approchee.
  const segments = construireSegmentsDepuisCarte(recit, ["Premiere", "Troisieme partie", "Deuxieme partie"]);

  const recolle = segments.map((s) => recit.slice(s.debut, s.fin)).join("");
  assert.equal(recolle, recit);
  assert.ok(segments[2].approche, "Une borne qui reculerait doit etre recalculee, pas acceptee");
  for (let i = 1; i < segments.length; i++) {
    assert.ok(segments[i].debut >= segments[i - 1].debut, "Les bornes doivent rester dans l'ordre du texte");
  }
});

// ---------------------------------------------------------------------------
// Le decoupage en scenes, en deux passes, teste de bout en bout
// ---------------------------------------------------------------------------

const RECIT_QUATRE_SCENES = [
  "Marie ouvrit la porte de la cuisine et posa son panier sur la grande table de bois.",
  "Plus tard, dans la foret sombre, Paul cherchait un abri pour passer la nuit qui venait.",
  "Au matin, Marie et Paul se retrouverent sur la place du village, devant la fontaine.",
  "Le soir venu, tous deux regagnerent la cuisine ou les attendait un repas fumant.",
].join("\n");

const CARTE_QUATRE_SCENES = {
  scenes: [
    { title: "Le panier", location: "Cuisine", charactersPresent: ["Marie"], debutCitation: "Marie ouvrit la porte de la cuisine" },
    { title: "La nuit", location: "Foret sombre", charactersPresent: ["Paul"], debutCitation: "Plus tard, dans la foret sombre" },
    { title: "La fontaine", location: "Place du village", charactersPresent: ["Marie", "Paul"], debutCitation: "Au matin, Marie et Paul" },
    { title: "Le repas", location: "Cuisine", charactersPresent: ["Marie", "Paul"], debutCitation: "Le soir venu, tous deux" },
  ],
};

const passageDeLaFiche = (contents) => contents.split("PASSAGE ORIGINAL DE LA SCENE :\n")[1]?.trim();
const citationsDeLaFiche = (contents) => JSON.parse(contents.split("CITATIONS VÉRIFIÉES :\n")[1] || "[]");

/** Rejoue une carte, puis la sélection et la reformulation de chaque fiche. */
const repondeurDeuxPasses = (appel, contents) => {
  if (appel === 1) return JSON.stringify(CARTE_QUATRE_SCENES);
  const passage = passageDeLaFiche(contents);
  if (passage) return JSON.stringify({ extrait: [passage], contexte: [] });
  const [citation] = citationsDeLaFiche(contents);
  return JSON.stringify({
    action: citation ? [{ texte: citation.texte, citations: [1] }] : [],
    decor: [],
  });
};

test("les fiches de scenes recoivent chacune leur passage original entier", async () => {
  const { requetes, outils } = outilsFactices(repondeurDeuxPasses);
  const resultat = await decouperEnScenes(outils, RECIT_QUATRE_SCENES, ["Marie", "Paul"], []);

  assert.equal(resultat.scenes.length, 4);
  assert.equal(requetes.length, 10, "Une carte, deux appels par scène et un contrôle de fidélité groupé");

  // Chaque extrait est le passage original, et leur assemblage rend le recit entier.
  const recolle = resultat.scenes.map((s) => s.originalTextExcerpt).join("");
  assert.equal(recolle, RECIT_QUATRE_SCENES, "Les extraits doivent recouvrir exactement le recit");

  // Les fiches ont bien recu le passage brut, pas un resume.
  for (const scene of resultat.scenes) {
    const fiche = requetes.find(({ contents }) => passageDeLaFiche(contents) === scene.originalTextExcerpt.trim());
    assert.ok(fiche, "Le passage original de chaque scene doit figurer dans un prompt de fiche");
  }
});

test("une scene est reliee toute seule au decor deja genere qui correspond", async () => {
  const { outils } = outilsFactices(repondeurDeuxPasses);
  const decors = [{ id: "env-foret", name: "La Foret Sombre" }];
  const resultat = await decouperEnScenes(outils, RECIT_QUATRE_SCENES, ["Marie", "Paul"], decors);

  const sceneForet = resultat.scenes.find((s) => /foret/i.test(s.location));
  assert.ok(sceneForet, "La scene de la foret doit exister");
  assert.equal(sceneForet.environmentId, "env-foret", "Le decor correspondant doit etre relie automatiquement");

  const sceneCuisine = resultat.scenes.find((s) => /cuisine/i.test(s.location));
  assert.equal(sceneCuisine.environmentId, undefined, "Sans decor correspondant, pas de liaison inventee");
});

test("le casting implicite et le lieu lus dans le récit restent ceux du plan", async () => {
  const decors = [
    { id: "cuisine-chateau", name: "Cuisine du château" },
    { id: "cuisine-auberge", name: "Cuisine de l’auberge" },
  ];
  const { outils, requetes } = outilsFactices((appel, contents) => {
    if (appel === 1) {
      const scenes = CARTE_QUATRE_SCENES.scenes.map(s => ({ ...s }));
      Object.assign(scenes[3], { environmentId: "cuisine-auberge", charactersPresent: ["marie", "Paul", "Paul", "Alice"] });
      return JSON.stringify({ scenes });
    }
    if (passageDeLaFiche(contents)?.startsWith("Le soir venu")) {
      return JSON.stringify({
        extrait: ["tous deux regagnerent la cuisine", "un repas fumant.", "Une jeune femme blonde entre."],
        contexte: ["Marie et Paul se retrouverent sur la place du village"],
      });
    }
    if (citationsDeLaFiche(contents)[0]?.texte === "tous deux regagnerent la cuisine") {
      assert.doesNotMatch(contents, /blonde/);
      return JSON.stringify({
        charactersPresent: [],
        location: "Cuisine du château",
        environmentId: "cuisine-chateau",
        action: [{ texte: "Marie et Paul regagnent la cuisine.", citations: [1, 3] }],
        decor: [{ texte: "Un repas fumant les attend.", citations: [2] }],
      });
    }
    return repondeurDeuxPasses(appel, contents);
  });

  const { scenes } = await decouperEnScenes(outils, RECIT_QUATRE_SCENES, [
    { name: "Marie", role: "Aubergiste", shortDescription: "La sœur de Paul" }, "Paul",
  ], decors);
  const repas = scenes[3];
  assert.match(requetes[0].contents, /Résous les pronoms/);
  assert.match(requetes[0].contents, /La sœur de Paul/);
  assert.doesNotMatch(repas.originalTextExcerpt, /Marie|Paul/);
  assert.deepEqual(repas.charactersPresent, ["Marie", "Paul"]);
  assert.equal(repas.environmentId, "cuisine-auberge");
  assert.equal(repas.location, "Cuisine de l’auberge");
  assert.equal(repas.description, "Marie et Paul regagnent la cuisine.");
  assert.equal(repas.environmentDetail, "Un repas fumant les attend.");
  assert.equal(repas.sourcesVisuelles[2].origine, "recit");
  assert.equal(scenes[0].environmentId, undefined, "Un mot commun ne suffit pas à choisir un décor verrouillé");
});

test("le scanner garde seulement les scènes et détails visuels présents dans le récit", async () => {
  const extrait = RECIT_QUATRE_SCENES.split("\n").at(-1);
  const { outils } = outilsFactices((appel) => JSON.stringify(appel === 2 ? {
    extrait: ["tous deux regagnerent la cuisine", "un repas fumant.", "elle était blonde", "Marie ouvrit la porte de la cuisine"],
    contexte: [],
  } : appel === 3 ? {
    action: [{ texte: "Marie et Paul regagnent la cuisine.", citations: [1] }],
    decor: [{ texte: "Un repas fumant.", citations: [2] }, { texte: "Elle porte une robe rouge.", citations: [3] }],
  } : {
    scenes: [
      {
        title: "Le retour",
        originalTextExcerpt: extrait,
        momentCitation: "tous deux regagnerent la cuisine",
        environmentId: "env",
        charactersPresent: ["Marie", "Paul"],
      },
      { title: "Une autre version", originalTextExcerpt: "Un chef les attendait." },
    ],
  }));
  const scenes = await trouverScenesManquantes(outils, RECIT_QUATRE_SCENES, [], ["Marie", "Paul"], [
    { id: "env", name: "Cuisine" },
  ]);
  assert.deepEqual(scenes, [{
    title: "Le retour",
    originalTextExcerpt: extrait,
    plageRecit: [RECIT_QUATRE_SCENES.indexOf(extrait), RECIT_QUATRE_SCENES.indexOf(extrait) + extrait.length],
    momentIllustration: "tous deux regagnerent la cuisine",
    descriptionDuMoment: { repere: "tous deux regagnerent la cuisine", description: "tous deux regagnerent la cuisine", decor: "" },
    environmentId: "env",
    location: "Cuisine",
    charactersPresent: ["Marie", "Paul"],
    description: "Marie et Paul regagnent la cuisine.",
    environmentDetail: "Un repas fumant.",
    sourcesVisuelles: [
      { texte: "tous deux regagnerent la cuisine", origine: "extrait" },
      { texte: "un repas fumant.", origine: "extrait" },
    ],
  }]);
});

test("le Scanner rattache une phrase répétée à son contexte exact et unique", async () => {
  const phrase = "Nora pose la lanterne près de la porte.";
  const premier = `Au moulin.\n${phrase}`;
  const dernier = `Au port.\n${phrase}`;
  const recit = `${premier}\n\n${dernier}`;
  const momentCitation = "pose la lanterne";
  const candidate = { originalTextExcerpt: phrase, momentCitation, charactersPresent: [] };
  const { outils } = outilsFactices(appel => JSON.stringify(appel === 1 ? { scenes: [
    { ...candidate, title: "Le moulin déjà couvert", citationContexte: premier },
    { ...candidate, title: "Les deux occurrences", citationContexte: recit },
    { ...candidate, title: "Le contexte inventé", citationContexte: `Dans le train.\n${phrase}` },
    { ...candidate, title: "Le port", citationContexte: dernier },
  ] } : appel === 2 ? { extrait: [phrase], contexte: [] }
    : { action: [{ texte: phrase, citations: [1] }], decor: [] }));
  const scenes = await trouverScenesManquantes(outils, recit, ["Le moulin"], [], [], 4, undefined, [
    { titre: "Le moulin", plageRecit: [recit.indexOf(phrase), premier.length], momentIllustration: momentCitation },
  ]);
  assert.deepEqual(scenes.map(scene => [scene.title, scene.plageRecit, scene.originalTextExcerpt]), [
    ["Le port", [recit.lastIndexOf(phrase), recit.length], phrase],
  ]);
});

test("la relecture utilise la bonne occurrence et refuse les sources introuvables ou ambiguës", async () => {
  const phrase = "Nora pose la lanterne et ouvre lentement la porte.";
  const indice = "Au port, Nora vient d’enfiler un manteau bleu.";
  const recit = ["Au moulin, Nora porte encore son manteau rouge.", phrase, indice, phrase].join("\n\n");
  const debut = recit.lastIndexOf(phrase);
  const moment = "ouvre lentement la porte";
  const { outils, requetes } = outilsFactices((appel) => JSON.stringify(appel === 1
    ? { extrait: [phrase], contexte: [] }
    : { action: [{ texte: phrase, citations: [1] }], decor: [] }));
  await relireDescriptionScene(outils, recit, { originalTextExcerpt: phrase, plageRecit: [debut, recit.length], momentIllustration: moment });
  assert.ok(requetes[0].contents.includes("[Avant l’extrait]") && requetes[0].contents.includes(indice));
  assert.ok(!requetes[0].contents.includes("[Après l’extrait]"));
  assert.ok(requetes[0].contents.includes(moment));
  const appelsAvantErreur = requetes.length;
  await assert.rejects(relireDescriptionScene(outils, recit, { originalTextExcerpt: phrase }), /figure plusieurs fois/u);
  await assert.rejects(relireDescriptionScene(outils, recit, { originalTextExcerpt: "Une boussole en nacre." }), /introuvable/u);
  assert.equal(requetes.length, appelsAvantErreur, "Les extraits suspects doivent être refusés avant tout appel");
});

test("une relecture s'appuie sur les mots originaux, même dans un passage éloigné", async () => {
  const indiceCasting = "Lina, la sœur de Noé, portait une cicatrice au sourcil.";
  const extrait = "« Le coffre est à moi ! » cria Noé.\n— Rends-le-moi, je te dis.\nSa sœur lui\ntendit le coffre noir.";
  const suite = "Le lendemain, le manteau de Lina était déchiré.";
  const recit = indiceCasting + "\n" + "Le vent froisse les feuilles du jardin. ".repeat(1200) + "\n" + extrait + "\n" + suite;
  const { outils, requetes } = outilsFactices((appel, contents) => {
    if (appel === 1) return JSON.stringify({
      extrait: ["Sa sœur lui tendit le coffre noir."],
      contexte: [indiceCasting, suite, "Lina portait une cicatrice au menton."],
    });
    assert.deepEqual(citationsDeLaFiche(contents).map(({ texte }) => texte), [
      "Sa sœur lui\ntendit le coffre noir.", indiceCasting, suite,
    ]);
    assert.deepEqual(citationsDeLaFiche(contents).map(({ moment }) => moment), [
      "Dans l’extrait", "Avant l’extrait", "Après l’extrait",
    ]);
    return JSON.stringify({
      action: [
        { texte: "Lina, reconnaissable à sa cicatrice au sourcil, tend le coffre noir à Noé.", citations: [1, 2] },
        { texte: "Lina dépose le coffre dans un chariot.", citations: [2] },
      ],
      decor: [{ texte: "Un chariot rouge.", citations: [999] }],
    });
  });
  const visuel = await relireDescriptionScene(outils, recit, { originalTextExcerpt: extrait, charactersPresent: ["Lina", "Noé"] });
  assert.ok(requetes[0].contents.includes(indiceCasting));
  assert.ok(requetes[0].contents.length < 20_000, "Le récit long n'est pas recopié dans chaque requête");
  assert.equal(visuel.description, "Lina, reconnaissable à sa cicatrice au sourcil, tend le coffre noir à Noé.");
  assert.equal(visuel.environmentDetail, "");
  assert.deepEqual(visuel.sourcesVisuelles, [
    { texte: "Sa sœur lui\ntendit le coffre noir.", origine: "extrait" },
    { texte: indiceCasting, origine: "recit" },
  ]);
});

test("le script découpe les actions et la description à l’intérieur d’une même réplique", async () => {
  const extraits = [
    "Lina raconta la veille : « Noé a soulevé le coffre carré, ",
    "puis il l’a posé à droite du banc. ",
    "Le coffre était noir, cerclé de cuivre et muni de deux poignées. »",
  ];
  const cites = [
    "Noé a soulevé le coffre carré",
    "puis il l’a posé à droite du banc.",
    "Le coffre était noir, cerclé de cuivre et muni de deux poignées.",
  ];
  const reformulees = [
    "Dans le récit de Lina, Noé soulève un coffre carré.",
    "Dans le récit de Lina, Noé pose le coffre à droite du banc.",
    "Lina décrit un coffre noir, cerclé de cuivre, doté de deux poignées.",
  ];
  const recit = extraits.join("");
  const { outils, requetes } = outilsFactices((appel, contents) => {
    if (appel === 1) return JSON.stringify({
      scenes: extraits.map((extrait, i) => ({
        title: `Scène ${i + 1}`,
        debutCitation: extrait.trim(),
        momentCitation: cites[i],
        charactersPresent: i < 2 ? ["Noé"] : [],
      })),
    });
    const passage = passageDeLaFiche(contents);
    if (passage) {
      const i = extraits.findIndex(extrait => extrait.trim() === passage);
      return JSON.stringify({ extrait: [cites[i]], contexte: [] });
    }
    const [citation] = citationsDeLaFiche(contents);
    assert.equal(citation.dansDialogue, true, "Le statut de la réplique survit à la coupure du récit");
    const i = cites.indexOf(citation.texte);
    return JSON.stringify({
      action: [
        { texte: `Lina dit « ${citation.texte} »`, citations: [1] },
        { texte: reformulees[i], citations: [1] },
      ],
      decor: [],
    });
  });
  const { scenes } = await decouperEnScenes(outils, recit, ["Lina", "Noé"]);
  assert.match(requetes[0].contents, /à l'intérieur d'une phrase/);
  assert.deepEqual(scenes.map(scene => scene.originalTextExcerpt), extraits);
  assert.deepEqual(scenes.map(scene => scene.description), reformulees);
  assert.deepEqual(scenes[1].charactersPresent, ["Noé"]);
  assert.deepEqual(scenes[2].sourcesVisuelles, [{ texte: cites[2], origine: "extrait" }]);
});

test("la relecture demande les détails oubliés et signale une description qui reste incomplète", async () => {
  const action = "Noé pose le coffre.";
  const details = "Le coffre a trois clous dorés.";
  const extrait = action + " " + details;
  for (const correctionReussie of [true, false]) {
    const { outils, requetes } = outilsFactices((appel, contents) => {
      if (appel === 1) return JSON.stringify({ extrait: [action, details], contexte: [] });
      if (appel === 3) assert.match(contents, /oubliées à la première rédaction : 2/);
      return JSON.stringify({
        action: [
          { texte: "Noé dépose le coffre.", citations: [1] },
          ...(appel === 3 && correctionReussie ? [{ texte: "Trois clous dorés ornent le coffre.", citations: [2] }] : []),
        ],
        decor: [],
      });
    });
    const resultat = relireDescriptionScene(outils, extrait, { originalTextExcerpt: extrait });
    if (correctionReussie) {
      assert.equal((await resultat).description, "Noé dépose le coffre.\nTrois clous dorés ornent le coffre.");
    } else {
      await assert.rejects(resultat, /reformulation reste incomplète/);
    }
    assert.equal(requetes.length, correctionReussie ? 4 : 3);
  }
});

test("les scenes sont livrees au fil de l'eau, dans l'ordre du recit", async () => {
  const { outils } = outilsFactices(repondeurDeuxPasses);
  const livraisons = [];
  outils.partiel = (donnees) => { livraisons.push(donnees.scenes.length); };

  const resultat = await decouperEnScenes(outils, RECIT_QUATRE_SCENES, ["Marie", "Paul"], []);

  assert.ok(livraisons.length >= 2, "Les scenes doivent etre deposees en plusieurs fois, pas d'un bloc final");
  for (let i = 1; i < livraisons.length; i++) {
    assert.ok(livraisons[i] > livraisons[i - 1], "Chaque livraison doit contenir plus de scenes que la precedente");
  }
  assert.equal(livraisons[livraisons.length - 1], 4, "La derniere livraison doit contenir toutes les scenes");
  assert.equal(resultat.scenes[0].originalTextExcerpt.slice(0, 5), "Marie", "L'ordre du recit doit etre conserve");
});

test("des descriptions identiques déclenchent un nouveau découpage avec des moments vérifiés", async () => {
  const debut = "Noé déplace le coffre noir vers le banc. ";
  const fin = "Lina accroche la lanterne rouge à la porte du quai.";
  const ancienDebut = "à la porte du quai.";
  const recit = debut + fin;
  for (const reparable of [true, false]) {
    let rereperages = 0;
    const livraisons = [];
    const { outils } = outilsFactices((appel, contents) => {
      if (appel === 1) return JSON.stringify({ scenes: [
        { title: "Le quai", debutCitation: debut },
        { title: "La porte", debutCitation: ancienDebut },
      ] });
      if (contents.includes("Débuts de l’ancien découpage")) {
        rereperages += 1;
        assert.ok(contents.includes(recit));
        return JSON.stringify({ scenes: [
          { title: "Le coffre", debutCitation: debut, momentCitation: debut.trim() },
          { title: "La lanterne", debutCitation: fin, momentCitation: reparable ? fin : "Citation inventée." },
        ] });
      }
      const passage = passageDeLaFiche(contents);
      if (passage) return JSON.stringify({ extrait: [passage], contexte: [] });
      const [citation] = citationsDeLaFiche(contents);
      const texte = citation.texte === debut.trim() ? "Noé transporte le coffre noir vers le banc."
        : citation.texte === fin ? "Lina suspend la lanterne rouge à la porte du quai."
        : citation.texte === ancienDebut ? " Un quai. " : "UN QUAI !";
      return JSON.stringify({ action: [{ texte, citations: [1] }], decor: [] });
    });
    outils.partiel = ({ scenes }) => livraisons.push(scenes);
    const { scenes } = await decouperEnScenes(outils, recit, ["Lina", "Noé"]);
    assert.equal(rereperages, 1);
    assert.ok(livraisons.length > 0);
    assert.ok(livraisons.every(livraison => indicesDescriptionsIdentiques(livraison).size === 0));
    assert.equal(scenes.map(({ originalTextExcerpt }) => originalTextExcerpt).join(""), recit);
    if (reparable) {
      assert.deepEqual(scenes.map(({ originalTextExcerpt }) => originalTextExcerpt), [debut, fin]);
      assert.equal(indicesDescriptionsIdentiques(scenes).size, 0);
    } else {
      assert.equal(scenes[1].originalTextExcerpt, ancienDebut);
      assert.equal(indicesDescriptionsIdentiques(scenes).size, 2);
    }
  }
});

test("une fiche en retard ne décale ni le rang affiché ni le texte de la scène", async () => {
  const { outils } = outilsFactices(repondeurDeuxPasses);
  const generer = outils.generer;
  const livraisons = [];
  outils.generer = async (role, requete) => {
    const reponse = await generer(role, requete);
    if (requete.contents.includes("Scène 1 sur 4")) await new Promise(resolve => setTimeout(resolve, 10));
    return reponse;
  };
  outils.partiel = ({ scenes }) => livraisons.push(scenes.map(({ title }) => title));
  const { scenes } = await decouperEnScenes(outils, RECIT_QUATRE_SCENES, ["Marie", "Paul"], []);
  const titresFinaux = scenes.map(({ title }) => title);
  assert.ok(livraisons.length > 0);
  for (const titres of livraisons) assert.deepEqual(titres, titresFinaux.slice(0, titres.length));
});

test("les livraisons intermediaires ne transportent pas le recit entier", async () => {
  // Le navigateur relit ce tiroir toutes les deux secondes. Y laisser le passage
  // de chaque scene lui ferait retelecharger le roman complet a chaque sondage.
  const { outils, requetes } = outilsFactices(repondeurDeuxPasses);
  const livraisons = [];
  outils.partiel = (donnees) => { livraisons.push(donnees.scenes); };

  const contexteReprise = "Maria a longuement attendu derrière la porte bleue.\n\n";
  const resultat = await decouperEnScenes(outils, RECIT_QUATRE_SCENES, ["Marie", "Paul"], [], undefined, contexteReprise);
  assert.ok(requetes[0].contents.includes(contexteReprise.trim()));
  assert.ok(livraisons.length > 0);

  for (const livraison of livraisons) {
    for (const [index, scene] of livraison.entries()) {
      assert.equal(scene.originalTextExcerpt, "", "Une livraison intermediaire ne porte aucun passage du recit");
      assert.ok(scene.title, "Elle porte en revanche de quoi afficher la carte");
      assert.equal(RECIT_QUATRE_SCENES.slice(...scene.plageRecit), resultat.scenes[index].originalTextExcerpt);
    }
  }

  // Le resultat final, lui, porte bien le recit entier.
  assert.equal(
    resultat.scenes.map((s) => s.originalTextExcerpt).join(""),
    RECIT_QUATRE_SCENES,
    "Le resultat final doit rendre exactement le recit de depart"
  );
});

test("une fiche qui échoue arrive dans le Script avec un brouillon tiré de son extrait", async () => {
  const { outils } = outilsFactices((appel, contents) => {
    if (appel === 1) return JSON.stringify(CARTE_QUATRE_SCENES);
    if (/foret sombre, Paul/.test(passageDeLaFiche(contents) || "")) throw new Error("503 Service Unavailable");
    return repondeurDeuxPasses(appel, contents);
  });
  const livraisons = [];
  outils.partiel = ({ scenes }) => livraisons.push(scenes);

  const resultat = await decouperEnScenes(outils, RECIT_QUATRE_SCENES, ["Marie", "Paul"], []);

  assert.equal(resultat.scenes.length, 4, "Un echec de fiche ne doit pas faire disparaitre la scene");
  const enPanne = resultat.scenes[1];
  assert.equal(enPanne.descriptionProvisoire, true);
  assert.ok(enPanne.originalTextExcerpt.includes("foret sombre"));
  assert.equal(enPanne.description, enPanne.originalTextExcerpt.trim());
  assert.ok(livraisons.length);
  assert.ok(livraisons.flat().every(({ description }) => description.trim()));
});

test("le Script affiche le décor seul ou conserve les détails que la reformulation a oubliés", async () => {
  const premier = "Le mur est en pierre grise.";
  const second = "Trois lanternes éclairent la porte.";
  const recit = premier + " " + second;
  for (const complete of [true, false]) {
    const { outils } = outilsFactices((_appel, contents) => {
      if (contents.includes("Tu es scenariste")) return JSON.stringify({ scenes: [{ title: "L’entrée", debutCitation: premier }] });
      if (passageDeLaFiche(contents)) return JSON.stringify({ extrait: [premier, second], contexte: [] });
      return JSON.stringify({
        action: [],
        decor: [
          { texte: "Un mur de pierre grise.", citations: [1] },
          ...(complete ? [{ texte: "La porte est éclairée par trois lanternes.", citations: [2] }] : []),
        ],
      });
    });
    const { scenes: [scene] } = await decouperEnScenes(outils, recit, []);
    assert.equal(scene.originalTextExcerpt, recit);
    if (complete) {
      assert.equal(scene.description, "Un mur de pierre grise.\nLa porte est éclairée par trois lanternes.");
      assert.equal(scene.descriptionProvisoire, undefined);
    } else {
      assert.equal(scene.description, second);
      assert.equal(scene.environmentDetail, "Un mur de pierre grise.");
      assert.equal(scene.descriptionProvisoire, true);
    }
  }
});

test("une citation exacte ne suffit pas à valider un contresens dans un dialogue", async () => {
  const extrait = "« Hier, au port, Nadir portait des gants rouges », dit Lise.";
  const moment = "Nadir portait des gants rouges";
  const contresens = "Lise enfile des gants bleus au moulin.";
  for (const verdicts of [[{ numero: 1, fidele: false }], [], null]) {
    let controles = 0;
    const { outils } = outilsFactices((_appel, contents) => {
      if (contents.includes("Tu es scenariste")) return JSON.stringify({ scenes: [{
        title: "Les gants de Nadir", debutCitation: extrait, momentCitation: moment,
      }] });
      if (passageDeLaFiche(contents)) return JSON.stringify({ extrait: [moment], contexte: [] });
      return JSON.stringify({ action: [{ texte: contresens, citations: [1] }], decor: [] });
    }, ([{ dossier }]) => {
      controles++;
      assert.equal(dossier.description, contresens);
      assert.equal(dossier.extrait, extrait);
      assert.ok(dossier.citations[0].dansDialogue);
      if (verdicts === null) throw new Error("Contrôle indisponible");
      return { verdicts };
    });
    const { scenes: [scene] } = await decouperEnScenes(outils, extrait, []);
    assert.equal(controles, 1);
    assert.equal(scene.momentIllustration, moment);
    assert.equal(scene.description, extrait);
    assert.equal(scene.descriptionProvisoire, true);
    assert.deepEqual(scene.sourcesVisuelles, [{ texte: moment, origine: "extrait" }]);
  }
});

test("les verdicts des reformulations sont groupés et seules les fiches qualifiées sont livrées", async () => {
  const extraits = Array.from({ length: 12 }, (_, i) =>
    `Au repère ${i + 1}, Nora ferme la fenêtre de la petite cabine.`);
  const tailles = [];
  const livraisons = [];
  const { outils } = outilsFactices((_appel, contents) => {
    if (contents.includes("Tu es scenariste")) return JSON.stringify({ scenes: extraits.map((extrait, i) => ({
      title: `Repère ${i + 1}`, debutCitation: extrait, momentCitation: extrait,
    })) });
    const passage = passageDeLaFiche(contents);
    if (passage) return JSON.stringify({ extrait: [passage], contexte: [] });
    const [citation] = citationsDeLaFiche(contents);
    const nombre = citation.texte.match(/\d+/u)[0];
    const geste = nombre === "1" || nombre === "12" ? "ouvre" : "ferme";
    return JSON.stringify({ action: [{
      texte: `Nora ${geste} la fenêtre de la petite cabine au repère ${nombre}.`, citations: [1],
    }], decor: [] });
  }, (lot) => {
    tailles.push(lot.length);
    return { verdicts: lot.flatMap(({ numero, dossier }) => {
      if (dossier.description.endsWith(" 1.")) return [{ numero, fidele: false }];
      if (dossier.description.endsWith(" 12.")) return [{ numero, fidele: true }, { numero, fidele: true }];
      return [{ numero, fidele: true }];
    }) };
  });
  outils.partiel = ({ scenes }) => livraisons.push(scenes.map(({ description }) => description));
  const { scenes } = await decouperEnScenes(outils, extraits.join("\n"), ["Nora"], [], extraits.length);
  assert.deepEqual(tailles, [4, 8]);
  assert.equal(scenes[0].description, extraits[0]);
  assert.equal(scenes[0].descriptionProvisoire, true);
  assert.equal(scenes[11].description, extraits[11]);
  assert.equal(scenes[11].descriptionProvisoire, true);
  assert.ok(livraisons.length > 0);
  assert.ok(livraisons.every(livraison => !livraison.some(description => description.startsWith("Nora ouvre"))));
});

test("soixante descriptions verbatim sont contrôlées dans huit lots", async () => {
  const extraits = Array.from({ length: 60 }, (_, i) =>
    `Au repère ${i + 1}, la gardienne déplace une lanterne sur une table de bois.`);
  const { requetes, outils } = outilsFactices((_appel, contents) => {
    if (contents.includes("Tu es scenariste")) return JSON.stringify({ scenes: extraits.map((extrait, i) => ({
      title: `Repère ${i + 1}`, debutCitation: extrait, momentCitation: extrait,
    })) });
    const passage = passageDeLaFiche(contents);
    if (passage) return JSON.stringify({ extrait: [passage], contexte: [] });
    const [citation] = citationsDeLaFiche(contents);
    return JSON.stringify({ action: [{ texte: citation.texte, citations: [1] }], decor: [] });
  });
  const { scenes } = await decouperEnScenes(outils, extraits.join("\n\n"), [], [], 60);
  assert.equal(scenes.length, 60);
  assert.ok(scenes.every(({ descriptionProvisoire }) => !descriptionProvisoire));
  assert.equal(requetes.filter(requete => requete.role === "texteRapide").length, 8);
  assert.equal(requetes.length, 129);
});

test("une ancienne scène récupère son texte sans remplacer une description déjà écrite", () => {
  const scene = { title: "Le quai", description: "  ", originalTextExcerpt: "Noé marche le long du quai." };
  assert.deepEqual(completerDescriptionScene(scene), {
    ...scene,
    description: scene.originalTextExcerpt,
    descriptionProvisoire: true,
  });
  const avecDescription = { ...scene, description: "Noé longe le quai." };
  assert.equal(completerDescriptionScene(avecDescription), avecDescription);
  assert.equal(completerDescriptionScene({ ...scene, environmentDetail: "Le quai est brumeux." }).description, "Le quai est brumeux.");
});

// ---------------------------------------------------------------------------
// Le rapprochement des lieux, pour relier une scene a un decor genere
// ---------------------------------------------------------------------------

test("un lieu se reconnait dans un nom de decor qui partage un mot significatif", () => {
  assert.equal(memeLieu("Cuisine du chateau", "Chateau de Salazar"), true);
  assert.equal(memeLieu("La Foret Sombre", "foret sombre"), true);
  assert.equal(memeLieu("dans la cave", "La Cave aux vins"), true);
});

test("deux lieux sans mot commun ne sont pas rapproches", () => {
  assert.equal(memeLieu("Cuisine", "Foret"), false);
  assert.equal(memeLieu("dans la maison", "vers le rivage"), false);
});

// ---------------------------------------------------------------------------
// Les modeles et le systeme de repli
// ---------------------------------------------------------------------------

test("chaque appel au modele passe par le systeme de repli", () => {
  // Un nom de modele ecrit en dur reproduit la panne du 24 aout, quand Google a
  // retire gemini-3-pro-preview : tout le site est tombe d'un coup.
  for (const [nom, source] of [["l'Edge Function", SOURCE], ["la fonction d'arriere-plan", FOND]]) {
    const appelsDirects = source.match(/\.models\.generateContent\(/g) || [];
    assert.equal(
      appelsDirects.length,
      1,
      `Dans ${nom}, seul genererAvecRepli doit appeler generateContent directement`
    );
  }
});

test("la liste des modeles ne contient aucun modele retire par Google", () => {
  const retires = ["gemini-3-pro-preview", "gemini-2.5-flash-lite-latest", "gemini-1.5-pro", "gemini-pro"];
  const debutListe = PARTAGE.indexOf("const MODELES");
  assert.notEqual(debutListe, -1, "La liste des modeles doit vivre dans netlify/shared/analyse.ts");
  const finListe = PARTAGE.indexOf("} as const;", debutListe);
  const liste = PARTAGE.slice(debutListe, finListe);

  for (const modele of retires) {
    assert.ok(
      !liste.includes(`"${modele}"`),
      `Le modele ${modele} a ete retire par Google, il ne doit plus figurer dans la liste`
    );
  }
});

test("les entrees venant du navigateur sont validees avant d'atteindre Google", () => {
  assert.match(
    corpsDeLaFonction("analyserRecit", PARTAGE),
    /texteValide/,
    "analyserRecit doit valider ses entrees : le point d'appel est public et devinable"
  );
  assert.match(
    corpsDeLaFonction("decouperEnScenes", PARTAGE),
    /texteValide/,
    "decouperEnScenes doit valider ses entrees : le point d'appel est public et devinable"
  );

  for (const nom of ["createSceneFromPrompt", "createCharacterFromPrompt", "editGeneratedImage"]) {
    const corps = corpsDeLaFonction(nom);
    assert.match(
      corps,
      /texteValide|imageValide/,
      `${nom} doit valider ses entrees : le point d'appel est public et devinable`
    );
  }
});

test("le type reel des images est conserve, jamais force a PNG", () => {
  // Google renvoie souvent du JPEG. Annoncer "image/png" produisait des fichiers
  // dont l'extension mentait sur le contenu, et faisait echouer l'insertion PDF.
  const forcages = (SOURCE + PARTAGE).match(/data:image\/png;base64,\$\{/g) || [];
  assert.equal(forcages.length, 0, "Le type d'image ne doit pas etre force a PNG dans la reponse");

  const enDur = (SOURCE + PARTAGE).match(/mimeType:\s*"image\/png"/g) || [];
  assert.ok(
    enDur.length <= 1,
    `Les images renvoyees au modele doivent porter leur vrai type. Trouve ${enDur.length} occurrences forcees`
  );
  assert.match(PARTAGE, /export const decouperImage/, "decouperImage doit extraire le type reel des images");

  // Le navigateur aussi : l'assistant de discussion annoncait toute piece jointe
  // en image/png, y compris une photo JPEG, dans l'historique envoye au modele.
  const CHAT = lire("../components/ChatAssistant.tsx");
  assert.ok(
    !/mimeType:\s*'image\/png'/.test(CHAT),
    "L'historique de discussion doit porter le vrai type de l'image jointe"
  );
});

test("une reponse illisible leve une erreur au lieu de renvoyer du vide", () => {
  // L'ancienne version renvoyait une liste vide en silence : l'utilisateur
  // voyait "0 personnage" sans savoir que l'analyse avait echoue.
  assert.ok(!SOURCE.includes("safeJsonParse"), "safeJsonParse renvoyait un repli vide en silence");
  assert.match(PARTAGE, /export const lireJson/, "lireJson doit remplacer safeJsonParse");

  assert.throws(() => lireJson("", "Analyse"), /aucune donnee/, "Une reponse vide doit lever une erreur");
  assert.throws(
    () => lireJson(`{"characters":[${'{"name":"x"},'.repeat(30)}`, "Analyse"),
    /coupee avant la fin/,
    "Une reponse tronquee doit etre signalee clairement, pas rendue en liste vide"
  );
  assert.deepEqual(
    lireJson("```json\n{\"a\":1}\n```", "Analyse"),
    { a: 1 },
    "Les balises de code du modele doivent etre retirees avant lecture"
  );
});

test("le traitement des images reste une Edge Function", () => {
  // Les fonctions Netlify classiques sont coupees au bout de dix secondes.
  // Une generation d'image en demande couramment vingt : toute la chaine
  // echouait en production avant cette migration.
  assert.ok(
    SOURCE.includes("@netlify/edge-functions"),
    "Le fichier doit importer les types Edge Functions, pas ceux des fonctions classiques"
  );
  assert.ok(SOURCE.includes('path: "/api/gemini"'), "La fonction doit etre exposee sur /api/gemini");
});

// ---------------------------------------------------------------------------
// Le budget de 35 secondes
//
// L'Edge Function est coupee par Netlify au bout d'environ 35 secondes, sans
// pouvoir repondre. Tout ce qui lit un recit entier doit donc vivre dans la
// fonction d'arriere-plan, qui dispose de 15 minutes. L'analyse a l'import y
// est passee le 25 aout au matin ; le decoupage en scenes, les recherches
// d'elements manquants et la relecture d'un personnage le 25 aout au soir.
// ---------------------------------------------------------------------------

test("plus aucune lecture de recit entier ne tourne dans l'Edge Function", () => {
  for (const nom of ["analyzeStory", "analyzeScenes", "findMissingScenes", "findMissingCharacters", "findMissingEnvironments", "regenerateCharacterDescription", "segmentTextForScenes"]) {
    assert.ok(
      !SOURCE.includes(`const ${nom}`),
      `${nom} ne doit plus etre definie dans l'Edge Function : son budget est d'environ 35 secondes`
    );
  }
});

test("les taches longues tournent dans la fonction d'arriere-plan et deposent leur resultat", () => {
  // Le suffixe "-background" du nom de fichier est ce qui donne 15 minutes au
  // lieu de 35 secondes. Le renommer casserait la correction en silence.
  assert.ok(
    existsSync(new URL("../netlify/functions/analyse-background.mts", import.meta.url)),
    "Le fichier doit garder le suffixe -background, c'est lui qui declenche les 15 minutes"
  );
  for (const nom of ["analyserRecit", "decouperEnScenes", "trouverScenesManquantes", "trouverPersonnagesManquants", "trouverDecorsManquants", "relirePersonnage"]) {
    assert.match(FOND, new RegExp(nom), `La fonction d'arriere-plan doit savoir lancer ${nom}`);
  }
  assert.match(
    FOND,
    /etat: "termine", resultat/,
    "Elle ne peut rien renvoyer a l'appelant : elle doit deposer son resultat dans le magasin"
  );
  assert.match(
    FOND,
    /etat: "erreur"/,
    "Une panne doit aussi etre deposee, sinon le navigateur attend indefiniment"
  );
  assert.match(
    FOND,
    /partiel/,
    "Les scenes doivent etre deposees au fil de l'eau, pas seulement en bloc final"
  );
});

test("le navigateur suit l'avancement au lieu d'attendre une reponse directe", () => {
  const preparation = corpsDeLaFonction("preparerAnalyse", CLIENT);
  const attente = corpsDeLaFonction("suivreAnalyse", CLIENT);
  assert.match(preparation, /URL_LANCEMENT/, "Le navigateur doit lancer la fonction d'arriere-plan");
  assert.match(attente, /lireEtatAnalyse\(travail\.jobId/, "Le navigateur consulte l’état du travail suivi");
  assert.match(attente, /onProgress\?\.\(etape\)/, "L’avancement est transmis à l’interface");
  assert.match(attente, /onPartial\?\.\(partiel\)/, "Les scènes prêtes remontent avant la fin");

  const scenes = corpsDeLaFonction("analyzeScenes", CLIENT);
  assert.match(scenes, /tache: "scenes"/, "Le decoupage en scenes doit passer par le rail d'arriere-plan");
});

// ---------------------------------------------------------------------------
// La troncature silencieuse
//
// Le decoupage ne se faisait que sur les retours a la ligne : un fichier texte
// colle d'un seul bloc donnait UN morceau contenant tout le roman. Ces tests
// portent sur le comportement reel des fonctions, pas sur le texte du fichier.
// Le decoupage sert desormais de filet : bornes approchees de la carte des
// scenes quand une citation est introuvable.
// ---------------------------------------------------------------------------

test("un texte sans le moindre retour a la ligne est decoupe, jamais tronque", () => {
  const roman = "Il etait une fois. ".repeat(20_000); // 380 000 caracteres, zero saut de ligne
  const morceaux = decouperEnParagraphes(roman, TAILLE_MORCEAU);

  assert.ok(morceaux.length > 1, "Un texte de 380 000 caracteres doit produire plusieurs morceaux");
  assert.equal(morceaux.join(""), roman, "Le recoupage doit rendre exactement le texte de depart, sans perte");

  const plusGrand = Math.max(...morceaux.map((m) => m.length));
  assert.ok(
    plusGrand <= TAILLE_MORCEAU,
    `Aucun morceau ne doit depasser ${TAILLE_MORCEAU} caracteres. Trouve : ${plusGrand}`
  );
});

test("un paragraphe trop long est coupe a la fin d'une phrase", () => {
  const phrase = "Le vieux marin regarda la mer grise. ";
  const morceaux = couperParagrapheLong(phrase.repeat(200), 1_000);

  assert.ok(morceaux.length > 1, "Le paragraphe doit etre coupe");
  assert.equal(morceaux.join(""), phrase.repeat(200), "Rien ne doit disparaitre a la coupure");

  // Chaque morceau sauf le dernier doit se terminer sur une fin de phrase.
  for (const m of morceaux.slice(0, -1)) {
    assert.match(m, /[.!?…]["»')\]]?\s*$/, `Coupure au milieu d'une phrase : "...${m.slice(-40)}"`);
  }
});

test("un texte normalement paragraphe garde ses paragraphes entiers", () => {
  const texte = ["Premier paragraphe.", "Deuxieme paragraphe.", "Troisieme paragraphe."].join("\n");
  assert.deepEqual(
    decouperEnParagraphes(texte, TAILLE_MORCEAU),
    [texte],
    "Un texte court doit rester en un seul morceau"
  );
});

// ---------------------------------------------------------------------------
// Une seule definition, pour que les deux serveurs ne divergent plus
// ---------------------------------------------------------------------------

test("le fichier partage ne fait aucun import", () => {
  // L'Edge Function tourne sous Deno et charge le SDK depuis esm.sh, la fonction
  // d'arriere-plan tourne sous Node et le charge depuis node_modules. Un seul
  // import ici casserait l'un des deux, et seulement au deploiement.
  const imports = PARTAGE.match(/^\s*import\s/gm) || [];
  assert.equal(imports.length, 0, "netlify/shared/analyse.ts doit rester sans aucun import");
});

test("le decoupage et la validation n'existent qu'a un seul endroit", () => {
  // Les deux serveurs en gardaient chacun une copie, et elles avaient deja
  // diverge : le decoupage en paragraphes n'etait pas le meme des deux cotes.
  const apresImports = SOURCE.split('from "../shared/analyse.ts";')[1] || "";
  for (const nom of ["decouperEnParagraphes", "texteValide", "lireJson", "decouperImage", "LIMITES"]) {
    assert.ok(
      !new RegExp(`const ${nom}\\s*=`).test(apresImports),
      `${nom} ne doit plus etre redefini dans l'Edge Function : il vient du fichier partage`
    );
  }
  assert.match(SOURCE, /from "\.\.\/shared\/analyse\.ts"/, "L'Edge Function doit importer le fichier partage");
});

// ---------------------------------------------------------------------------
// Les entrees venant de l'utilisateur
// ---------------------------------------------------------------------------

test("une image d'un format non prevu est refusee avant d'atteindre Google", () => {
  assert.throws(
    () => imageValide("data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=", "L'image"),
    ErreurDeSaisie,
    "Un SVG est un document executable : il n'a rien a faire dans une requete de generation"
  );
  assert.throws(() => imageValide("pas une image du tout", "L'image"), ErreurDeSaisie);

  const jpeg = "data:image/jpeg;base64,/9j/4AAQ";
  assert.equal(imageValide(jpeg, "L'image"), jpeg, "Une photo JPEG doit passer");
  assert.equal(imageValide(undefined, "L'image", false), "", "Une image facultative absente ne doit pas lever");
});

// ---------------------------------------------------------------------------
// Le navigateur
// ---------------------------------------------------------------------------

test("aucun composant ne touche localStorage sans protection", () => {
  // En navigation privee ou avec les cookies bloques, un simple getItem LEVE.
  // Appele depuis un effet React sans protection, il faisait tomber toute
  // l'application sur une page blanche, pour un compteur de tutoriel.
  const composants = ["OnboardingTour", "ChatAssistant", "BookViewer", "Gallery", "SceneGallery"];
  for (const nom of composants) {
    const source = lire(`../components/${nom}.tsx`);
    assert.ok(
      !/localStorage\./.test(source),
      `${nom} doit passer par lirePreference / ecrirePreference, qui ne peuvent pas echouer`
    );
  }
});

test("une erreur de rendu affiche un message, pas une page blanche", () => {
  const RACINE = lire("../index.tsx");
  assert.match(RACINE, /FrontiereErreur/, "L'application doit etre entouree d'une frontiere d'erreur");

  const FRONTIERE = lire("../components/FrontiereErreur.tsx");
  assert.match(FRONTIERE, /getDerivedStateFromError/, "La frontiere doit attraper l'erreur de rendu");
  assert.match(FRONTIERE, /componentDidCatch/, "Et la consigner, pour pouvoir corriger la cause");
});

test("le lecteur de PDF est dans une version corrigee de CVE-2024-4367", () => {
  // La version 3 de pdf.js est concernee par CVE-2024-4367 : un PDF fabrique
  // expres peut faire executer du JavaScript dans la page. Or l'application
  // consiste a ouvrir un PDF fourni par l'utilisateur.
  const paquet = JSON.parse(lire("../package.json"));
  const demandee = paquet.dependencies["pdfjs-dist"] || "";
  const majeure = Number((demandee.match(/(\d+)/) || [])[1]);

  assert.ok(
    Number.isFinite(majeure) && majeure >= 4,
    `pdfjs-dist doit rester en version 4 ou plus (demandee : ${demandee || "aucune"})`
  );
});

test("les fichiers importes sont verifies avant d'etre lus", () => {
  // L'attribut `accept` d'un champ ne s'applique pas au glisser-deposer : un
  // .docx lache sur la zone etait lu comme du texte et envoye chez Google.
  const UPLOAD = lire("../components/FileUpload.tsx");
  assert.match(UPLOAD, /verifierFichierRecit/, "Le depot de fichier doit passer par la verification commune");

  const FICHIERS = lire("../services/fichiers.ts");
  assert.match(FICHIERS, /TAILLE_MAX_RECIT/, "Un plafond de poids doit exister pour les recits");
  assert.match(FICHIERS, /TAILLE_MAX_IMAGE/, "Un plafond de poids doit exister pour les images");
});

// ---------------------------------------------------------------------------
// Le rapprochement des noms de personnages
//
// La comparaison etait `a.includes(b) || b.includes(a)` sur les noms en
// minuscules. Consequence visible dans les images produites : un personnage
// nomme "Al" etait reconnu dans "Salazar" comme dans "journal", et sa fiche
// partait en image de reference pour des scenes ou il n'apparait pas. Le
// storyboard montrait alors le mauvais visage, sans que rien ne l'explique.
// ---------------------------------------------------------------------------

test("un nom court ne se reconnait pas dans un mot qui le contient", () => {
  assert.equal(memePersonnage("Salazar", "Al"), false, '"Al" ne doit pas etre reconnu dans "Salazar"');
  assert.equal(memePersonnage("Alice", "Al"), false, '"Al" ne doit pas etre reconnu dans "Alice"');
  assert.equal(memePersonnage("le journal", "Al"), false, '"Al" ne doit pas etre reconnu dans "journal"');
});

test("un prenom se reconnait dans un nom complet", () => {
  assert.equal(memePersonnage("Marie Dupont", "Marie"), true);
  assert.equal(memePersonnage("Marie", "Marie Dupont"), true);
  assert.equal(memePersonnage("le capitaine Nemo", "Nemo"), true);
});

test("un nom ne se reconnait pas au milieu d'un autre mot", () => {
  assert.equal(memePersonnage("marierait", "Marie"), false, "La coupure doit tomber sur une frontiere de mot");
});

test("les accents et la casse ne changent rien", () => {
  assert.equal(memePersonnage("HÉLÈNE", "Helene"), true);
  assert.equal(memePersonnage("hélène de troie", "Hélène"), true);
});

test("un nom vide ne se reconnait nulle part", () => {
  assert.equal(memePersonnage("", "Marie"), false);
  assert.equal(memePersonnage("Marie", "   "), false);
});

test("l'Edge Function passe le controle de types de Deno", () => {
  // Le tsconfig du projet exclut netlify/edge-functions : ce fichier, le seul a
  // manipuler la cle API, n'etait verifie par rien avant d'etre deploye. La
  // configuration ci-dessous rend `npm run check:edge` possible.
  assert.ok(
    existsSync(new URL("../netlify/edge-functions/deno.check.json", import.meta.url)),
    "La configuration de verification Deno doit exister, sinon npm run check:edge ne peut plus tourner"
  );

  const PKG = JSON.parse(lire("../package.json"));
  assert.ok(PKG.scripts["check:edge"], "Le script check:edge doit rester declare");
  assert.match(PKG.scripts.verify, /check:edge/, "La verification complete doit inclure l'Edge Function");
});

// ---------------------------------------------------------------------------
// Variante B des fiches (2026-12-10)
// ---------------------------------------------------------------------------

test("les fiches suivent la variante B : texte exhaustif plus resume court", () => {
  for (const nom of ["CONSIGNES_FICHES", "CONSIGNE_PERSONNAGE", "CONSIGNE_DECOR", "CONSIGNE_SCENE"]) {
    assert.match(PARTAGE, new RegExp(`export const ${nom} =`), `${nom} a disparu`);
  }
  assert.match(PARTAGE, /sans limite de longueur/);
  assert.match(PARTAGE, /promptImage : /);
  // Les trois schemas portent le resume court.
  assert.ok((PARTAGE.match(/promptImage: \{ type: (outils\.)?Type\.STRING \}/g) || []).length >= 4);
});

test("les fiches de référence signalent les traits manquants et les scènes les omettent", () => {
  // Une invention de fiche finit dessinee : le phare raye de la demonstration.
  assert.match(PARTAGE, /ecris « non précisé »/);
  assert.match(PARTAGE, /Omet toute\s+mention d'information manquante/);
  for (const nom of ["decouperEnScenes", "trouverScenesManquantes"]) {
    assert.doesNotMatch(corpsDeLaFonction(nom, PARTAGE), /\$\{CONSIGNES_FICHES\}/);
  }
});

test("aucun exemple concret de traduction ne traine dans les consignes", () => {
  // Pendant l'essai, cet exemple a ete recopie tel quel dans une fiche.
  assert.ok(!/aureoles/i.test(PARTAGE), "l'exemple du sel en aureoles est revenu");
});
