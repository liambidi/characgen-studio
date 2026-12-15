import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setEnvironmentContext } from "@netlify/blobs";
import { BlobsServer } from "@netlify/blobs/server";
import worker from "../netlify/functions/analyse-background.mts";
import statut from "../netlify/functions/analyse-statut.mts";
import { suivreAnalyse } from "../services/geminiService.ts";
import { completerDecoupageAnalyse } from "../services/decoupageAnalyse.ts";

test("livraisons répétées, arrêt demandé pendant l’appel et arrêt avant démarrage", { timeout: 10_000 }, async (t) => {
  const dossier = await mkdtemp(join(tmpdir(), "characgen-analyse-reprise-"));
  const blobs = new BlobsServer({ directory: dossier, logger() {} });
  const { port } = await blobs.start();
  t.after(async () => { await blobs.stop(); await rm(dossier, { recursive: true, force: true }); });
  const adresse = `http://localhost:${port}`;
  setEnvironmentContext({ siteID: "test-reprise", token: "factice", edgeURL: adresse, uncachedEdgeURL: adresse });

  const origine = "https://characgen.invalid";
  const contexte = { ip: "192.0.2.1" };
  const texte = "Lise passa devant la maison bleue et aperçut son frère à la fenêtre au premier étage.";
  const lancer = (jobId) => worker(new Request(`${origine}/analyse`, {
    method: "POST",
    headers: { Authorization: "OpenAI sk-factice-reprise-characgen-tests", Origin: origine },
    body: JSON.stringify({ jobId, tache: "relecturePersonnage", characterName: "Lise", text: texte }),
  }), contexte);
  const lire = async (id, action = "") => {
    const reponse = await statut(new Request(`${origine}/statut?id=${id}${action}`, {
      method: action ? "POST" : "GET",
      headers: { Origin: origine },
    }));
    assert.equal(reponse.status, 200);
    return reponse.json();
  };
  const premierAppel = Promise.withResolvers();
  const fournisseur = Promise.withResolvers();
  let appels = 0;
  const http = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (new URL(url).origin === adresse) return http(url, options);
    assert.equal(new URL(url).origin, "https://api.openai.com");
    appels++;
    premierAppel.resolve();
    await fournisseur.promise;
    return Response.json({
      status: "completed",
      output: [{ type: "message", content: [{ type: "output_text", text: '{"role":"Gardienne"}' }] }],
    });
  });

  const id = crypto.randomUUID();
  const premier = lancer(id);
  const second = lancer(id);
  try {
    await Promise.race([premierAppel.promise, Promise.all([premier, second]).then(() => assert.fail("Le fournisseur n’a pas été appelé."))]);
    assert.equal((await lire(id)).etat, "encours");
    assert.equal((await lire(id, "&arret=1")).etat, "arret-demande");
    assert.equal((await lire(id)).etat, "arret-demande");
  } finally {
    fournisseur.resolve();
    await Promise.all([premier, second]);
  }
  assert.deepEqual(await lire(id), { etat: "arrete", interruption: "en-cours" });
  await lire(id, "&fin=1");
  await lancer(id);
  assert.equal(appels, 1);

  const avant = crypto.randomUUID();
  assert.deepEqual(await lire(avant, "&arret=1"), { etat: "arrete", interruption: "avant-demarrage" });
  await lancer(avant);
  assert.equal(appels, 1);

  const termine = crypto.randomUUID();
  await lancer(termine);
  assert.equal((await lire(termine, "&arret=1")).etat, "termine");
  assert.deepEqual((await lire(termine)).resultat, { role: "Gardienne" });
  assert.equal(appels, 2);
});

test("reprendre le suivi ne lance pas un worker et signale immédiatement une session expirée", async (t) => {
  const jobId = crypto.randomUUID();
  let code = 401;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, `/.netlify/functions/analyse-statut?id=${jobId}`);
    assert.equal(options.method, "GET");
    assert.equal(options.headers["X-CharacGen-Compte"], "compte-test");
    return Response.json({ etat: "termine", resultat: { characters: [] } }, { status: code });
  });
  const travail = { jobId, tache: "recit", lanceLe: Date.now() };
  const headers = { "X-CharacGen-Compte": "compte-test" };
  await assert.rejects(suivreAnalyse(travail, headers, {}), { status: 401 });
  code = 200;
  assert.deepEqual(await suivreAnalyse(travail, headers, {}), { etat: "termine", resultat: { characters: [] } });
});

test("la reprise retrouve la scène par son identifiant et conserve ses corrections", () => {
  const base = { title: "L’arrivée", description: "Le moulin", charactersPresent: [], originalTextExcerpt: "" };
  const modifiee = { ...base, title: "Au moulin", id: "analyse-0", status: "pending" };
  const completes = [{ ...base, description: "Vue du pont", originalTextExcerpt: "Un pont." },
    { ...base, title: "La suite", originalTextExcerpt: "La gardienne arrive." }];
  const [premiere, deuxieme] = completerDecoupageAnalyse("analyse", [modifiee], 1, completes, [base]);
  assert.equal(premiere.title, "Au moulin");
  assert.equal(premiere.description, "Vue du pont");
  assert.equal(premiere.originalTextExcerpt, "Un pont.");
  assert.equal(deuxieme.id, "analyse-1");
});

test("une borne finale déplacée garde l’édition de l’auteur et exige sa relecture", () => {
  const coffre = "Noé pousse le coffre noir vers le banc. ";
  const lanterne = "Lina accroche la lanterne rouge.";
  const base = { title: "Le quai", description: "Un quai.", originalTextExcerpt: coffre + lanterne,
    plageRecit: [0, coffre.length + lanterne.length], momentIllustration: "pousse le coffre noir" };
  const modifiee = { ...base, description: lanterne, id: "analyse-0", status: "pending" };
  const finale = { ...base, description: coffre.trim(), originalTextExcerpt: coffre, plageRecit: [0, coffre.length] };
  const [premiere] = completerDecoupageAnalyse("analyse", [modifiee], 1, [finale], [base]);
  assert.equal(premiere.originalTextExcerpt, coffre);
  assert.equal(premiere.description, lanterne);
  assert.equal(premiere.descriptionProvisoire, true);
});
