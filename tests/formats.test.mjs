/**
 * Tests du format unique du livre.
 *
 * Depuis le 2026-12-10, le livre fait toujours 16 x 24 cm et ses illustrations
 * sont toujours en 2:3. Ces tests gardent les deux promesses qui en decoulent :
 * l'illustration tombe exactement sur la page, donc rien n'est rogne ; et plus
 * aucun ecran ne propose de choisir un format ou un cadrage.
 *
 * Lancement : npm test
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  FORMAT_LIVRE,
  RATIO_ILLUSTRATION,
  RATIO_DOUBLE_PAGE,
  valeurDuRatio,
  ratioDeLaPage,
  libelleFormat,
} from "../services/formats.ts";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");

test("le livre fait 16 x 24 cm", () => {
  assert.equal(FORMAT_LIVRE.largeurMm, 160);
  assert.equal(FORMAT_LIVRE.hauteurMm, 240);
  assert.equal(libelleFormat(), "Moyen (16 x 24 cm)");
});

test("l'illustration a exactement la proportion de la page, rien n'est rogne", () => {
  assert.equal(RATIO_ILLUSTRATION, "2:3");
  assert.ok(
    Math.abs(valeurDuRatio(RATIO_ILLUSTRATION) - ratioDeLaPage(FORMAT_LIVRE)) < 1e-9,
    "si la page ou le ratio change, l'un sans l'autre, le PDF et le liseur laisseront des marges"
  );
});

test("la double page du liseur fait 4:3, lisible a l'ecran", () => {
  assert.ok(Math.abs(RATIO_DOUBLE_PAGE - 4 / 3) < 1e-9);
});

test("un ratio se convertit en nombre dans le bon sens", () => {
  assert.equal(valeurDuRatio("2:3"), 2 / 3);
  assert.equal(valeurDuRatio("3:2"), 1.5);
});

test("les decors et les scenes sont demandes au ratio du livre", () => {
  const app = lire("../App.tsx");
  assert.ok(
    /aspectRatio:\s*RATIO_ILLUSTRATION/.test(app),
    "la configuration envoyee a Gemini doit prendre le ratio du livre"
  );
});

test("la planche a trois vues garde son 3:2, decision du 2026-08-26", () => {
  const app = lire("../App.tsx");
  assert.ok(/const RATIO_PLANCHE: GenConfig\['aspectRatio'\] = '3:2';/.test(app));
});

test("plus aucun choix de format ni de cadrage dans l'application", () => {
  const sources = [
    "../App.tsx",
    "../components/ChoixFormat.tsx",
    "../components/BookViewer.tsx",
    "../services/dataService.ts",
    "../types.ts",
  ].map(lire).join("\n");
  for (const disparu of ["BOOK_FORMATS", "ratioPourCadrage", "setCadrage", "onCadrageChange", "onFormatChange", "type Cadrage"]) {
    assert.ok(!sources.includes(disparu), `« ${disparu} » devait disparaitre avec le choix du format`);
  }
});

test("l'etape Livre propose PDF, Web et EPUB, et plus Imprimer", () => {
  const livre = lire("../components/BookViewer.tsx");
  for (const sortie of ["exporterPdf", "exporterWeb", "exporterEpub"]) {
    assert.ok(livre.includes(sortie), `la sortie ${sortie} doit etre proposee`);
  }
  assert.ok(!livre.includes("window.print"), "le bouton Imprimer a ete retire le 2026-12-10");
});
