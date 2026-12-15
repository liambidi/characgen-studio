/**
 * Tests de l'exhaustivite de l'analyse.
 *
 * CE QU'ILS GARDENT
 *
 * Le recit partait entier, en un seul appel, pour l'inventaire comme pour le
 * reperage des scenes. Un modele a qui on donne 300 000 caracteres d'un coup
 * rend une synthese et non un inventaire : il ecarte, et ne dit pas ce qu'il
 * ecarte. Pire pour les scenes, une scene sautee etait absorbee par la
 * precedente, sans trace nulle part.
 *
 * Ces tests font tourner le vrai code contre un modele factice, et verifient le
 * comportement plutot que le texte des prompts.
 *
 * Lancement : npm test
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { analyserRecit, decouperEnScenes } from "../netlify/shared/analyse.ts";

test("conserve l’erreur fournisseur quand aucune tranche du découpage ne répond", async () => {
  const erreur = Object.assign(new Error("Quota du fournisseur atteint"), { status: 429 });
  const outils = { Type: {}, generer: async () => { throw erreur; } };
  await assert.rejects(decouperEnScenes(outils, "Nora ouvre la fenêtre de son atelier.", []),
    e => e === erreur);
});

const PARTAGE = readFileSync(new URL("../netlify/shared/analyse.ts", import.meta.url), "utf8");

/** Outils factices : capture ce qui part vers le modele et rejoue des reponses. */
const outilsFactices = (repondre) => {
  const requetes = [];
  return {
    requetes,
    outils: {
      Type: { OBJECT: "OBJECT", ARRAY: "ARRAY", STRING: "STRING", INTEGER: "INTEGER" },
      generer: async (role, requete) => {
        const contents = String(requete.contents);
        requetes.push({ role, contents });
        return { text: repondre(requetes.length, contents) };
      },
    },
  };
};

const estConsolidation = (contents) => contents.includes("Ne regroupe que si tu es sur");
const estReperage = (contents) => contents.includes("Tu es scenariste");
const estFiche = (contents) => contents.includes("PASSAGE ORIGINAL DE LA SCENE :");

/** Un recit assez long pour depasser une tranche d'inventaire. */
const romanLong = "Il se passa quelque chose de notable dans la maison basse. ".repeat(1_200);

const personnage = (nom, description, importance) => ({
  name: nom,
  role: "Role",
  importance,
  shortDescription: "Une ligne",
  personality: "Discret",
  physicalDescription: description,
});

// ---------------------------------------------------------------------------
// L'inventaire par tranches
// ---------------------------------------------------------------------------

test("un recit long est inventorie en plusieurs passes, pas en une seule", async () => {
  const { requetes, outils } = outilsFactices(() =>
    JSON.stringify({ characters: [], environments: [], suggestedStyle: "test" })
  );

  await analyserRecit(outils, romanLong);

  const inventaires = requetes.filter((r) => !estConsolidation(r.contents));
  assert.ok(
    inventaires.length > 1,
    "un roman doit etre depouille par tranches, sinon le modele en ecarte sans le dire"
  );
});

test("une tranche en panne n'emporte pas tout l'inventaire", async () => {
  // C'est la difference entre perdre un vingtieme du recit et le perdre en
  // entier. La tranche perdue est journalisee, les autres arrivent quand meme.
  const { outils } = outilsFactices((n, contents) => {
    if (estConsolidation(contents)) return JSON.stringify({ personnages: [], decors: [] });
    if (n === 2) throw new Error("503 Service Unavailable");
    return JSON.stringify({
      characters: [personnage(`Temoin ${n}`, "Grand, manteau sombre", "secondaire")],
      environments: [],
      suggestedStyle: "gouache; trait souple; ocres; lumiere rasante; detail moyen",
    });
  });

  const resultat = await analyserRecit(outils, romanLong);

  assert.ok(resultat.characters.length > 0, "les tranches valides doivent survivre a une tranche en panne");
  assert.equal(resultat.suiviInventaire.tranches.filter(tranche => tranche === null).length, 1);
  const reprise = outilsFactices((_n, contents) => {
    if (estConsolidation(contents)) return JSON.stringify({ personnages: [], decors: [] });
    return JSON.stringify({ characters: [], environments: [], suggestedStyle: "reprise" });
  });
  const complet = await analyserRecit(reprise.outils, romanLong, undefined, resultat.suiviInventaire);
  assert.equal(reprise.requetes.filter(r => !estConsolidation(r.contents)).length, 1);
  assert.equal(complet.suiviInventaire, undefined);
});

test("l’inventaire échoue si toutes les tranches sont indisponibles", async () => {
  const { outils } = outilsFactices(() => { throw new Error("fournisseur indisponible"); });
  await assert.rejects(analyserRecit(outils, romanLong), /Aucune partie du récit/);
});

test("une seule scène demandée reste une seule scène après un repérage en deux tranches", async () => {
  const debut = "Alpha ouvre calmement la fenêtre puis rejoint le couloir principal. ";
  const suite = "Bravo observe attentivement le ciel puis rejoint le jardin extérieur. ";
  const recit = debut.repeat(800) + "\n\n" + suite.repeat(800);
  const { outils } = outilsFactices((_n, prompt) => {
    if (!estReperage(prompt)) return JSON.stringify({ description: "Une personne observe la lumière." });
    const passage = prompt.split("TEXTE :").at(-1).trim().replace(/^"|"$/gu, "");
    const debutCitation = passage.split(/\s+/u).slice(0, 10).join(" ");
    return JSON.stringify({ scenes: [{ title: "L’observation", debutCitation, momentCitation: debutCitation }] });
  });
  const resultat = await decouperEnScenes(outils, recit, [], [], 1);
  assert.equal(resultat.nombreDemande, 1);
  assert.equal(resultat.scenes.length, 1);
  assert.match(resultat.scenes[0].originalTextExcerpt, /Alpha.+Bravo/su);
});

test("un doublon deguise est fusionne, et la fusion ne raccourcit rien", async () => {
  const courte = "Un vieil homme.";
  const longue = "Un vieil homme d'environ soixante-dix ans, chauve, barbe blanche taillee court, robe de bure grise usee aux coudes, baton de frene noueux.";

  const { outils } = outilsFactices((n, contents) => {
    if (estConsolidation(contents)) {
      return JSON.stringify({
        personnages: [{ nomRetenu: "Maitre Aldric", indices: [0, 1], importance: "principal" }],
        decors: [],
        style: "gouache; trait souple; ocres; lumiere rasante; detail moyen",
      });
    }
    return JSON.stringify({
      characters: [
        n === 1
          ? personnage("Le vieil homme", courte, "secondaire")
          : personnage("Maitre Aldric", longue, "principal"),
      ],
      environments: [],
      suggestedStyle: "gouache",
    });
  });

  const resultat = await analyserRecit(outils, romanLong);
  const aldric = resultat.characters.filter((c) => c.name === "Maitre Aldric");

  assert.equal(aldric.length, 1, "les deux appellations doivent donner une seule fiche");
  assert.equal(
    aldric[0].physicalDescription,
    longue,
    "la fusion garde le texte le plus complet, elle ne peut pas faire retrecir une description"
  );
  assert.equal(aldric[0].importance, "principal");
});

test("une fiche que le rapprochement oublie de citer est conservee quand meme", async () => {
  // Cette etape ne peut que fusionner. Si le modele oublie une entree, elle doit
  // rester dans la bible : on ne remplace pas un tri invisible par un autre.
  const { outils } = outilsFactices((n, contents) => {
    if (estConsolidation(contents)) {
      return JSON.stringify({
        personnages: [{ nomRetenu: "Premier", indices: [0] }],
        decors: [],
        style: "gouache",
      });
    }
    return JSON.stringify({
      characters: [personnage(n === 1 ? "Premier" : "Oublie", "Description", "secondaire")],
      environments: [],
      suggestedStyle: "gouache",
    });
  });

  const resultat = await analyserRecit(outils, romanLong);
  const noms = resultat.characters.map((c) => c.name);

  assert.ok(noms.includes("Premier"));
  assert.ok(noms.includes("Oublie"), "une fiche non citee par le plan de fusion ne doit pas disparaitre");
});

test("un rapprochement en panne rend les fiches telles quelles, sans perdre l'analyse", async () => {
  const { outils } = outilsFactices((n, contents) => {
    if (estConsolidation(contents)) throw new Error("503 Service Unavailable");
    return JSON.stringify({
      characters: [personnage(`Temoin ${n}`, "Description", "secondaire")],
      environments: [],
      suggestedStyle: "gouache",
    });
  });

  const resultat = await analyserRecit(outils, romanLong);
  assert.ok(resultat.characters.length > 0, "quelques doublons valent mieux qu'une analyse perdue");
});

test("un nombre precis de personnages coupe par importance, pas au hasard", async () => {
  const { outils } = outilsFactices((n, contents) => {
    if (estConsolidation(contents)) {
      return JSON.stringify({
        personnages: [
          { nomRetenu: "Figurant", indices: [0], importance: "figurant" },
          { nomRetenu: "Heroine", indices: [1], importance: "principal" },
        ],
        decors: [],
        style: "gouache",
      });
    }
    return JSON.stringify({
      characters: [
        n === 1
          ? personnage("Figurant", "Silhouette", "figurant")
          : personnage("Heroine", "Jeune femme rousse", "principal"),
      ],
      environments: [],
      suggestedStyle: "gouache",
    });
  });

  const resultat = await analyserRecit(outils, romanLong, 1);

  assert.equal(resultat.characters.length, 1);
  assert.equal(
    resultat.characters[0].name,
    "Heroine",
    "quand il faut choisir, on garde le principal et pas le premier venu"
  );
});

// ---------------------------------------------------------------------------
// Les consignes qui triaient a notre place
// ---------------------------------------------------------------------------

test("aucune consigne ne demande plus au modele d'ecarter lui-meme", () => {
  // Les commentaires sont retires avant l'examen : ils citent volontairement
  // les anciennes formulations pour expliquer ce qui a change, et un test qui
  // les compterait interdirait d'expliquer le correctif.
  const sansCommentaires = PARTAGE.split("\n")
    .filter((ligne) => !/^\s*(\/\/|\*|\/\*)/.test(ligne))
    .join("\n");

  assert.ok(
    !/personnages importants/i.test(sansCommentaires),
    "« les personnages importants » laissait le modele decider qui compte"
  );
  assert.ok(
    !/decors recurrents/i.test(sansCommentaires),
    "« les decors recurrents » ecartait tout lieu traverse une seule fois"
  );
  assert.match(PARTAGE, /Recense TOUS les personnages/);
  assert.match(PARTAGE, /importance "principal"/);
});

// ---------------------------------------------------------------------------
// Le reperage des scenes et le controle de couverture
// ---------------------------------------------------------------------------

/** Un bloc de recit reconnaissable, dont on maitrise la longueur. */
const bloc = (nom, repetitions) =>
  `${nom} commence ici, et le recit se poursuit sans interruption. ` +
  `${nom.toLowerCase()}ien `.repeat(repetitions);

const citationDe = (nom) => `${nom} commence ici, et le recit se poursuit`;

const ficheFactice = JSON.stringify({
  extrait: [],
  contexte: [],
});

test("un passage anormalement long est relu, et les scenes oubliees sont retrouvees", async () => {
  // Alpha, Beta et Charlie sont courts, Delta est tres long. La premiere carte
  // ne repere que les trois premiers : le passage Delta est donc avale par la
  // scene Charlie, qui devient dix fois trop longue. C'est exactement l'oubli
  // invisible que le controle de couverture doit rattraper.
  const recit = bloc("Alpha", 20) + bloc("Beta", 20) + bloc("Charlie", 20) + bloc("Delta", 500);

  let relectures = 0;
  const { outils } = outilsFactices((n, contents) => {
    if (estFiche(contents)) return ficheFactice;
    if (estReperage(contents)) {
      const passage = contents.split('TEXTE :').at(-1);
      const cible = passage.includes("Delta commence ici");
      // Le reperage cible ne recoit QUE le passage suspect.
      if (cible && !passage.includes(citationDe("Alpha"))) {
        relectures += 1;
        return JSON.stringify({
          scenes: [
            { title: "Charlie", debutCitation: citationDe("Charlie") },
            { title: "Delta", debutCitation: citationDe("Delta") },
          ],
        });
      }
      return JSON.stringify({
        scenes: [
          { title: "Alpha", debutCitation: citationDe("Alpha") },
          { title: "Beta", debutCitation: citationDe("Beta") },
          { title: "Charlie", debutCitation: citationDe("Charlie") },
        ],
      });
    }
    return "{}";
  });

  const resultat = await decouperEnScenes(outils, recit, []);

  assert.equal(relectures, 1, "le passage trop long doit declencher exactement une relecture");
  assert.equal(
    resultat.scenes.length,
    4,
    `la scene Delta doit reapparaitre, ${resultat.scenes.length} scenes trouvees au lieu de 4`
  );
});

test("un récit court est relu pour le dialogue rapporté et le saut temporel", async () => {
  const extraits = [
    "Au moulin, Lise pose une lanterne jaune sur la table. ",
    "« Hier, au port, Nadir portait des gants rouges », dit-elle en fermant la fenêtre. ",
    "Deux jours plus tard, près du phare, Nadir récupère une corde.",
  ];
  const carte = extraits.map((passage, i) => ({
    title: ["Le moulin", "Le souvenir du port", "Le phare"][i],
    debutCitation: passage.trim(),
    momentCitation: passage.trim(),
  }));
  const recit = extraits.join("");
  assert.ok(recit.length < 500);
  for (const relecture of ["complete", "sans-coupure", "panne"]) {
    let relus = 0;
    const { outils } = outilsFactices((_n, contents) => {
      if (estFiche(contents)) return ficheFactice;
      if (contents.includes("Relis cet extrait en détail")) {
        relus++;
        if (relecture === "panne") throw new Error("Fournisseur indisponible");
        return JSON.stringify({ scenes: relecture === "complete" ? carte : [carte[0]] });
      }
      return JSON.stringify({ scenes: [carte[0]] });
    });
    const { scenes } = await decouperEnScenes(outils, recit, []);
    assert.equal(relus, 1);
    if (relecture === "complete") {
      assert.deepEqual(scenes.map(({ originalTextExcerpt }) => originalTextExcerpt), extraits);
      assert.deepEqual(scenes.map(({ momentIllustration }) => momentIllustration), carte.map(s => s.momentCitation));
      assert.ok(scenes.every(({ reperageIncertain }) => !reperageIncertain));
    } else {
      assert.equal(scenes[0].originalTextExcerpt, recit);
      assert.equal(scenes[0].reperageIncertain, true);
    }
  }
});

test("une citation de moment absente de l’extrait demande une relecture du repérage", async () => {
  const debut = "Lina pose le coffre noir près de la fenêtre. ";
  const fin = "Noé allume une lanterne à côté de l’escalier.";
  const { outils } = outilsFactices((_n, contents) => {
    if (estFiche(contents)) return ficheFactice;
    return JSON.stringify({ scenes: [
      { title: "Le coffre", debutCitation: debut.trim(), momentCitation: fin },
      { title: "La lanterne", debutCitation: fin, momentCitation: fin },
    ] });
  });
  const { scenes } = await decouperEnScenes(outils, debut + fin, [], [], 2);
  assert.equal(scenes[0].reperageIncertain, true);
  assert.equal(scenes[0].momentIllustration, undefined);
  assert.equal(scenes[1].momentIllustration, fin);
});

test("des extraits aussi longs les uns que les autres sont affinés aux changements d'action", async () => {
  const actions = [
    "Dans la cabine, Nora dégagea la trappe bloquée",
    "Le levier libéré, elle enclencha le frein",
    "En voyant la fumée, Nora bascula le coupe-circuit",
    "Le moteur arrêté, elle ouvrit le tableau",
    "Elle reconnut aussitôt la pièce qui avait cédé",
    "Nora décida de monter la pièce de rechange",
  ];
  const extraits = actions.map((action) => `${action}. ${"Dans la cabine, le rail vibrait. ".repeat(45)}\r\n\r\n`);
  const carte = actions.map((debutCitation, i) => ({ title: `Action ${i + 1}`, debutCitation, momentCitation: debutCitation }));
  const { outils, requetes } = outilsFactices((_n, contents) => {
    if (estFiche(contents)) return ficheFactice;
    if (!contents.includes("Relis cet extrait en détail")) {
      return JSON.stringify({ scenes: [carte[0], carte[3]] });
    }

    const passage = contents.split("TEXTE :").at(-1);
    if (passage.includes(actions[0])) {
      return JSON.stringify({ scenes: [...carte.slice(0, 3), carte[3]] });
    }
    return JSON.stringify({ scenes: [
      carte[3],
      { title: "Transition inventée", debutCitation: "Une phrase sans correspondance dans le récit" },
      ...carte.slice(4),
    ] });
  });

  const { scenes } = await decouperEnScenes(outils, extraits.join(""), []);
  const reperages = requetes.filter(({ contents }) => estReperage(contents));
  assert.equal(reperages.length, 3, "Les deux extraits longs doivent être relus");
  assert.match(reperages[0].contents, /chaque action ou description distincte, même au même endroit/);
  assert.match(reperages[0].contents, /La longueur des extraits est libre/);
  assert.deepEqual(scenes.map(({ originalTextExcerpt }) => originalTextExcerpt), extraits);
  assert.ok(scenes.every(({ reperageIncertain }) => !reperageIncertain));
});

test("un raccord de lecture ne coupe pas une action continue", async () => {
  const debut = "Dans la cabine, Nora maintient le levier enfoncé. ";
  const actionContinue = "Elle garde exactement la même pression sur le levier. ".repeat(500);
  const fin = "Quand le moteur s'immobilise, Nora ouvre le tableau.";
  const recit = debut + actionContinue + fin;
  const { outils, requetes } = outilsFactices((_n, contents) => {
    if (estFiche(contents)) return ficheFactice;
    if (contents.includes("Relis cet extrait en détail")) {
      return JSON.stringify({ scenes: [{ title: "Le freinage", debutCitation: debut }] });
    }
    const passage = contents.split("TEXTE :").at(-1);
    const scenes = [];
    if (passage.includes(debut)) scenes.push({ title: "Le freinage", debutCitation: debut });
    if (passage.includes(fin)) scenes.push({ title: "Le tableau", debutCitation: fin });
    return JSON.stringify({ scenes });
  });

  const { scenes } = await decouperEnScenes(outils, recit, []);
  const reperages = requetes.filter(({ contents }) => estReperage(contents));
  assert.ok(reperages.length > 2, "Le récit doit franchir au moins une limite de lecture");
  assert.equal(reperages.filter(({ contents }) => contents.includes("Relis cet extrait en détail")).length, 1);
  assert.deepEqual(scenes.map(({ originalTextExcerpt }) => originalTextExcerpt), [debut + actionContinue, fin]);
});

test("le controle de couverture ne tourne pas quand un nombre exact de scenes est demande", async () => {
  // Ajouter des scenes reviendrait a ne pas tenir la promesse faite a
  // l'utilisateur, qui en a demande un nombre precis.
  const recit = bloc("Alpha", 20) + bloc("Beta", 20) + bloc("Charlie", 20) + bloc("Delta", 500);

  let reperages = 0;
  const { outils } = outilsFactices((n, contents) => {
    if (estFiche(contents)) return ficheFactice;
    if (estReperage(contents)) {
      reperages += 1;
      return JSON.stringify({
        scenes: [
          { title: "Alpha", debutCitation: citationDe("Alpha") },
          { title: "Beta", debutCitation: citationDe("Beta") },
          { title: "Charlie", debutCitation: citationDe("Charlie") },
        ],
      });
    }
    return "{}";
  });

  const resultat = await decouperEnScenes(outils, recit, [], [], 3);

  assert.equal(reperages, 1, "aucune relecture ne doit s'ajouter quand la quantite est imposee");
  assert.equal(resultat.scenes.length, 3, "le nombre demande doit etre tenu");
});

test("une borne estimee est signalee sur la scene, plus seulement dans les logs", async () => {
  const recit = bloc("Alpha", 20) + bloc("Beta", 20) + bloc("Charlie", 400);

  const { outils } = outilsFactices((n, contents) => {
    if (estFiche(contents)) return ficheFactice;
    if (estReperage(contents)) {
      return JSON.stringify({
        scenes: [
          { title: "Alpha", debutCitation: citationDe("Alpha") },
          // Cette citation ne figure nulle part dans le recit : sa borne sera
          // estimee, et la scene doit le dire.
          { title: "Fantome", debutCitation: "Une phrase qui n'existe pas dans ce recit du tout" },
        ],
      });
    }
    return "{}";
  });

  const resultat = await decouperEnScenes(outils, recit, [], [], 2);
  const incertaines = resultat.scenes.filter((s) => s.reperageIncertain);

  assert.ok(
    incertaines.length > 0,
    "une borne estimee doit remonter jusqu'a la scene, pour qu'on puisse la verifier"
  );
});

test("un recit long est repere par tranches, chacune recevant son passage", async () => {
  const romanTresLong = "Le vent tourna sur la lande, et personne ne bougea. ".repeat(2_000);

  const { requetes, outils } = outilsFactices((n, contents) => {
    if (estFiche(contents)) return ficheFactice;
    return JSON.stringify({ scenes: [{ title: `Scene ${n}`, debutCitation: "Le vent tourna sur la lande" }] });
  });

  await decouperEnScenes(outils, romanTresLong, [], [], 4);

  const reperages = requetes.filter((r) => estReperage(r.contents));
  assert.ok(
    reperages.length > 1,
    "un recit de 100 000 caracteres doit etre parcouru en plusieurs passes de reperage"
  );
});
