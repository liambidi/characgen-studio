import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setEnvironmentContext } from "@netlify/blobs";
import { BlobsServer } from "@netlify/blobs/server";
import imageBackground from "../netlify/functions/openai-image-background.mts";
import statut from "../netlify/functions/analyse-statut.mts";
import menage from "../netlify/functions/menage-transferts-analyse.mts";
import { ouvrirTravauxAnalyse } from "../netlify/shared/analyse-travail.ts";
import { ouvrirTransfertsAnalyse } from "../netlify/shared/analyse-transfert.ts";
import { empreinteImageGemini } from "../netlify/shared/image-gemini.ts";

test("les images Gemini lentes utilisent le suivi commun, une exécution par identifiant", async (t) => {
  const dossier = await mkdtemp(join(tmpdir(), "characgen-test-"));
  const blobs = new BlobsServer({ directory: dossier, logger() {} });
  t.after(async () => { await blobs.stop(); await rm(dossier, { recursive: true, force: true }); });
  const { port } = await blobs.start();
  const origineBlobs = `http://localhost:${port}`;
  setEnvironmentContext({ siteID: "tests", token: "factice", edgeURL: origineBlobs, uncachedEdgeURL: origineBlobs });
  const cle = "gemini-factice-images-123456";
  const travaux = ouvrirTravauxAnalyse();
  const origine = "https://characgen.invalid";
  const fetchReel = globalThis.fetch;
  const tailles = [];
  let repondre;
  let appel;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const cible = new URL(url);
    if (cible.origin === origineBlobs) return fetchReel(url, options);
    assert.equal(cible.hostname, "generativelanguage.googleapis.com");
    const corps = JSON.parse(options.body);
    tailles.push(corps.generationConfig.imageConfig.imageSize);
    const attente = new Promise((resolve) => { repondre = resolve; });
    appel();
    return attente;
  });
  const lire = (id) => statut(new Request(`${origine}/statut?id=${id}`)).then((r) => r.json());
  for (const taille of ["1K", "2K", "4K"]) {
    const id = crypto.randomUUID();
    await travaux.setJSON(id, {
      etat: "image-en-attente", maj: Date.now(), fournisseur: "gemini",
      empreinte: await empreinteImageGemini(id, cle),
      demande: { role: "image", contents: { parts: [{ text: "Une colline." }] }, config: { imageConfig: { imageSize: taille } } },
    });
    const requete = () => new Request(`${origine}/image`, {
      method: "POST", headers: { Origin: origine, Authorization: `Gemini ${cle}`, "X-CharacGen-Paid": "1" },
      body: JSON.stringify({ jobId: id }),
    });
    const fournisseurJoint = new Promise((resolve) => { appel = resolve; });
    const execution = imageBackground(requete());
    await Promise.race([execution, fournisseurJoint]);
    assert.equal((await lire(id)).etat, "encours");
    const debut = Date.now();
    t.mock.timers.enable({ apis: ["Date"], now: debut });
    t.mock.timers.tick(45_000);
    try {
      assert.equal((await lire(id)).etat, "encours");
      await imageBackground(requete());
      repondre(Response.json({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/webp", data: "YWJj" } }] } }] }));
      await execution;
    } finally {
      t.mock.timers.reset();
    }
    assert.equal((await lire(id)).resultat, "data:image/webp;base64,YWJj");
  }
  assert.deepEqual(tailles, ["1K", "2K", "4K"]);

  const abandonne = crypto.randomUUID();
  const ancienTransfert = `${Date.now() - 3_600_001}-${crypto.randomUUID()}`;
  await travaux.setJSON(abandonne, { etat: "encours", maj: Date.now() - 3_600_001 });
  await ouvrirTransfertsAnalyse().setJSON(ancienTransfert, { demande: "factice" });
  assert.equal((await menage()).status, 204);
  assert.equal(await travaux.get(abandonne), null);
  assert.equal(await ouvrirTransfertsAnalyse().get(ancienTransfert), null);
});
