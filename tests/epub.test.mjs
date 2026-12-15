/**
 * Tests de l'EPUB.
 *
 * Une liseuse refuse un EPUB entier pour une seule erreur de structure, et
 * sans dire laquelle. Ces tests verifient les regles qui font ce refus, sur une
 * vraie archive fabriquee par JSZip, octet par octet quand il le faut.
 *
 * Lancement : npm test
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import JSZip from "jszip";

import { construireEpub, remplirArchiveEpub, echapperXml } from "../services/epub.ts";

// Une image PNG de 1 pixel, pour ne pas dependre d'un fichier.
const PNG_1PX =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

const LIVRE = {
  titre: "Le chat & la souris",
  identifiant: "00000000-0000-4000-8000-000000000000",
  date: new Date("2026-12-10T08:30:15.123Z"),
  planches: [
    { titre: "Au grenier", lieu: "Grenier", texte: "Il entra. La poussière\n<dansait>.\n\nPuis le silence.", image: { donnees: PNG_1PX, type: "image/png", extension: "png" } },
    { titre: "La fuite", lieu: "", texte: "Elle courut \u0007vite.", image: { donnees: PNG_1PX, type: "image/png", extension: "png" } },
  ],
};

const fabriquer = async (livre = LIVRE) => {
  const zip = new JSZip();
  remplirArchiveEpub(zip, construireEpub(livre));
  const octets = await zip.generateAsync({ type: "nodebuffer", mimeType: "application/epub+zip" });
  return { octets, archive: await JSZip.loadAsync(octets) };
};

test("le premier fichier est mimetype, non compresse, sans champ en trop", async () => {
  const { octets } = await fabriquer();
  // En-tete local ZIP : signature, puis methode de compression a l'octet 8.
  assert.equal(octets.readUInt32LE(0), 0x04034b50, "l'archive doit commencer par un en-tete de fichier");
  assert.equal(octets.readUInt16LE(8), 0, "mimetype doit etre STORE, pas compresse");
  const longueurNom = octets.readUInt16LE(26);
  const longueurExtra = octets.readUInt16LE(28);
  assert.equal(octets.subarray(30, 30 + longueurNom).toString(), "mimetype");
  assert.equal(longueurExtra, 0, "un champ supplementaire decale la signature que lisent les liseuses");
  assert.equal(octets.subarray(38, 58).toString(), "application/epub+zip", "la signature doit tomber a l'octet 38");
});

test("container.xml pointe vers content.opf, qui existe", async () => {
  const { archive } = await fabriquer();
  const container = await archive.file("META-INF/container.xml").async("string");
  assert.match(container, /full-path="OEBPS\/content\.opf"/);
  assert.ok(archive.file("OEBPS/content.opf"));
});

test("chaque fichier du manifeste existe, et chaque planche est dans l'ordre de lecture", async () => {
  const { archive } = await fabriquer();
  const opf = await archive.file("OEBPS/content.opf").async("string");
  const hrefs = [...opf.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
  for (const href of hrefs) {
    assert.ok(archive.file(`OEBPS/${href}`), `${href} est annonce mais absent de l'archive`);
  }
  const spine = [...opf.matchAll(/itemref idref="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(spine, ["titre", "planche_01", "planche_02"]);
  assert.match(opf, /properties="nav"/, "la table des matieres EPUB 3 est obligatoire");
  assert.match(opf, /properties="cover-image"/, "la premiere image sert de vignette");
});

test("la date de modification n'a pas de millisecondes", async () => {
  const { archive } = await fabriquer();
  const opf = await archive.file("OEBPS/content.opf").async("string");
  assert.match(opf, /<meta property="dcterms:modified">2026-12-10T08:30:15Z<\/meta>/);
});

test("le texte du recit est echappe et debarrasse des caracteres interdits en XML", async () => {
  const { archive } = await fabriquer();
  const p1 = await archive.file("OEBPS/planche_01.xhtml").async("string");
  assert.match(
    p1,
    /<p>Il entra\. La poussière &lt;dansait&gt;\.<\/p>\s*<p>Puis le silence\.<\/p>/,
    "une ligne vide separe deux paragraphes, un retour simple redevient une espace"
  );
  const p2 = await archive.file("OEBPS/planche_02.xhtml").async("string");
  assert.ok(!p2.includes("\u0007"), "un caractere de controle fait refuser la page");
  const opf = await archive.file("OEBPS/content.opf").async("string");
  assert.match(opf, /<dc:title>Le chat &amp; la souris<\/dc:title>/);
});

test("une planche sans lieu n'affiche pas de lieu vide", async () => {
  const { archive } = await fabriquer();
  const p2 = await archive.file("OEBPS/planche_02.xhtml").async("string");
  assert.ok(!p2.includes('class="lieu"'));
});

test("une scène sans illustration garde son chapitre et la première illustration disponible sert de vignette", async () => {
  const { archive } = await fabriquer({
    ...LIVRE,
    planches: [{ titre: "Avant le grenier", texte: "Le passage est conservé." }, ...LIVRE.planches],
  });
  const premiere = await archive.file("OEBPS/planche_01.xhtml").async("string");
  assert.match(premiere, /Illustration manquante/);
  assert.match(premiere, /Le passage est conservé\./);
  assert.doesNotMatch(premiere, /<img /);
  const opf = await archive.file("OEBPS/content.opf").async("string");
  assert.match(opf, /id="img-planche_02"[^>]+properties="cover-image"/);
  assert.match(opf, /<itemref idref="planche_01"\/>\s*<itemref idref="planche_02"\/>/);
});

test("un titre vide devient « Sans titre »", async () => {
  const { archive } = await fabriquer({ ...LIVRE, titre: "   " });
  const opf = await archive.file("OEBPS/content.opf").async("string");
  assert.match(opf, /<dc:title>Sans titre<\/dc:title>/);
});

test("l'echappement couvre les cinq caracteres reserves", () => {
  assert.equal(echapperXml(`&<>"'`), "&amp;&lt;&gt;&quot;&apos;");
});
