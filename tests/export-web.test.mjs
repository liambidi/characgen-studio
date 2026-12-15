import assert from "node:assert/strict";
import { test } from "node:test";
import JSZip from "jszip";
import { construireArchiveWeb } from "../services/exports.ts";

const IMAGE = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const SCENES = Array.from({ length: 8 }, (_, index) => ({
  title: "Scène " + (index + 1),
  originalTextExcerpt: "Passage " + (index + 1) + " & fin.",
  status: index === 7 ? "pending" : "completed",
  imageUrl: index === 7 ? undefined : IMAGE,
}));

const ouvrir = async (scenes, partiel) => {
  const { contenu, nom } = await construireArchiveWeb(scenes, "Mon récit", partiel);
  const archive = await JSZip.loadAsync(await contenu.arrayBuffer());
  const html = await archive.file("livre.html").async("string");
  return { nom, archive, html };
};

test("l’archive intégrale conserve le texte de la huitième scène sans planche", async () => {
  const { nom, archive, html } = await ouvrir(SCENES);
  assert.doesNotMatch(nom, /partiel/);
  assert.match(nom, /_travail\.zip$/);
  assert.match(html, /Version de travail · illustrations manquantes/);
  assert.deepEqual([...html.matchAll(/<h2[^>]* aria-label="([^"]*)"/g)].map((match) => match[1]), SCENES.map((scene) => scene.title));
  assert.match(html, /Illustration manquante<\/figure>[\s\S]*?<h2[^>]*><span>Scène 8<\/span><\/h2>\s*<p class="recit"[^>]*><span>Passage 8 &amp; fin\.<\/span><\/p>/);
  const sources = [...html.matchAll(/<img src="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(sources.length, 7);
  for (const source of sources) assert.ok(archive.file(source), "image embarquée : " + source);
  assert.equal(archive.file("images/planche_08.png"), null);
});

test("l’archive partielle indique le périmètre dans le nom et sur la couverture", async () => {
  const { nom, html } = await ouvrir(SCENES, true);
  assert.match(nom, /_Web_partiel\.zip$/);
  assert.match(html, /Export partiel · 7 scènes illustrées sur 8/);
  assert.equal([...html.matchAll(/<h2 /g)].length, 7);
  assert.doesNotMatch(html, /Passage 8|Illustration manquante/);
});

test("l’archive intégrale reste lisible quand toutes les illustrations manquent", async () => {
  const { archive, html } = await ouvrir(SCENES.map((scene) => ({ ...scene, status: "error", imageUrl: undefined })));
  assert.equal([...html.matchAll(/Illustration manquante<\/figure>/g)].length, 8);
  assert.equal([...html.matchAll(/<p class="recit" /g)].length, 8);
  assert.equal(archive.file(/^images\//).length, 0);
});

test("l’HTML compose un extrait dense sur une seule page sans retirer de mots", async () => {
  const originalTextExcerpt = 'Elle observe les traces des oiseaux en suivant le bord de la rivière. '.repeat(11).trim();
  const { html } = await ouvrir([{ ...SCENES[0], originalTextExcerpt }]);
  assert.equal((html.match(/class="page page-lecture"/g) || []).length, 1);
  const recit = html.match(/<p class="recit"[^>]*>(.*?)<\/p>/s)?.[1].replace(/<\/?span>/g, '');
  assert.equal(recit, originalTextExcerpt);
});

test("un extrait trop long est signalé avant de fabriquer un export numérique", async () => {
  await assert.rejects(ouvrir([{ ...SCENES[0], originalTextExcerpt: 'Elle longe la rivière. '.repeat(200) }]),
    /scène 1.*dépasse une page/);
});
