import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { getStore, setEnvironmentContext } from "@netlify/blobs";
import { BlobsServer } from "@netlify/blobs/server";
import analyseBackground from "../netlify/functions/analyse-background.mts";
import analyseStatut from "../netlify/functions/analyse-statut.mts";
import analyseTransfert from "../netlify/functions/analyse-transfert.mts";
import menage from "../netlify/functions/menage-transferts-analyse.mts";
import { creerSession, ouvrirDonneesCompte } from "../netlify/shared/compte.ts";
import { LIMITES } from "../netlify/shared/analyse.ts";
import { creerReferenceAnalyse, ouvrirTransfertsAnalyse } from "../netlify/shared/analyse-transfert.ts";
import { setCompteGemini, validerAccesGemini } from "../services/accesGemini.ts";
import { analyzeStory } from "../services/geminiService.ts";
import { OCTETS_TRANSFERT_ANALYSE_MAX, TAILLE_TEXTE_MAX } from "../services/limitesAnalyse.ts";

test("l’analyse transfère le JSON volumineux avant de lancer le worker avec son identifiant", async (t) => {
  const rep = await mkdtemp(join(tmpdir(), "characgen-transfert-test-"));
  const serveur = new BlobsServer({ directory: rep, logger() {} });
  t.after(async () => { await serveur.stop(); await rm(rep, { recursive: true, force: true }); });
  const { port } = await serveur.start();
  const urlBlobs = `http://localhost:${port}`;
  setEnvironmentContext({ siteID: "test-transfert", token: "factice", edgeURL: urlBlobs, uncachedEdgeURL: urlBlobs });
  const origine = "https://characgen.invalid";
  const contexte = { ip: "192.0.2.1" };
  const cle = "sk-cle-de-test-characgen-transfert";
  const autreCle = "sk-autre-cle-de-test-characgen";
  const utilisateur = { id: crypto.randomUUID(), email: "alice@example.test" };
  process.env.CHARACGEN_ACCOUNT_SECRET = randomBytes(32).toString("hex");
  process.env.CHARACGEN_OPENAI_ACCOUNT_EMAIL = utilisateur.email;
  process.env.OPENAI_API_KEY = cle;
  globalThis.isSecureContext = true;
  t.after(() => { delete globalThis.isSecureContext; });

  const comptes = ouvrirDonneesCompte(getStore, process.env.CHARACGEN_ACCOUNT_SECRET);
  const cookie = (await creerSession(new Request(origine), comptes, utilisateur)).split(";")[0];
  const accesVisiteur = { Authorization: `OpenAI ${cle}` };
  const requete = (chemin, corps, headers = accesVisiteur) => new Request(new URL(chemin, origine), {
    method: corps === undefined ? "GET" : "POST",
    headers: { Origin: origine, ...headers },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });
  const transferts = ouvrirTransfertsAnalyse();
  const petitsTextes = "La lune monte derrière le mur.";
  const debut = "DEBUT-DU-MANUSCRIT \"\n";
  const fin = "\nFIN-DU-MANUSCRIT";
  const texteBrut = `${debut}${"a".repeat(301_000 - debut.length - fin.length)}${fin}`;
  const enveloppe = (text) => ({ tache: "recit", text, jobId: "0".repeat(36) });
  const supplement = 335_474 - Buffer.byteLength(JSON.stringify(enveloppe(texteBrut)));
  const manuscrit = `${debut}${"é".repeat(supplement)}${texteBrut.slice(debut.length + supplement)}`;

  const lancements = [];
  const depots = [];
  const requetesModele = [];
  const appelsRangement = [];
  let depotIndisponible = false;
  const http = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const cible = new URL(url, origine);
    if (cible.origin === urlBlobs) return http(url, options);
    if (cible.origin === "https://api.openai.com") {
      assert.equal(options.headers.Authorization, `Bearer ${cle}`);
      const { input, safety_identifier } = JSON.parse(options.body);
      requetesModele.push({ texte: input[0].content[0].text, compte: safety_identifier });
      return Response.json({
        status: "completed",
        output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({
          characters: [], environments: [], suggestedStyle: "Aquarelle",
        }) }] }],
      });
    }

    const headers = new Headers(options.headers);
    headers.set("Origin", origine);
    if (headers.has("X-CharacGen-Compte")) headers.set("Cookie", cookie);
    const demande = new Request(cible, { ...options, headers });
    switch (cible.pathname.split("/").at(-1)) {
      case "gemini":
        return Response.json({ result: true });
      case "analyse-transfert": {
        const reponse = depotIndisponible
          ? Response.json({ error: "Le dépôt est indisponible." }, { status: 503, headers: { "Cache-Control": "no-store" } })
          : await analyseTransfert(demande, contexte);
        assert.match(reponse.headers.get("Cache-Control"), /no-store/);
        depots.push({ octets: Buffer.byteLength(options.body), ...(await reponse.clone().json()) });
        return reponse;
      }
      case "analyse-background": {
        const corps = JSON.parse(options.body);
        const octets = Buffer.byteLength(options.body);
        lancements.push({ corps, octets });
        if (octets > 256_000) return new Response(null, { status: 413 });
        if (Object.keys(corps).length === 1) {
          const cleDepot = headers.has("X-CharacGen-Compte") ? `${utilisateur.id}/${corps.jobId}` : corps.jobId;
          const depot = await transferts.get(cleDepot, { type: "json" });
          assert.equal(depot.demande.text, manuscrit);
          assert.ok(!JSON.stringify(depot).includes(cle));
          const avant = await analyseStatut(requete(`/statut?id=${corps.jobId}`, undefined, Object.fromEntries(headers)));
          assert.deepEqual(await avant.json(), { etat: "attente" });
          // Une autre clé ne peut pas consommer le dépôt visiteur.
          if (!headers.has("X-CharacGen-Compte")) {
            await analyseBackground(requete(cible.pathname, corps, { Authorization: `OpenAI ${autreCle}` }), contexte);
            assert.deepEqual(await transferts.get(cleDepot, { type: "json" }), depot);
          }
          // Deux livraisons du même lancement ne doivent traiter le texte qu’une fois.
          await Promise.all([analyseBackground(demande.clone(), contexte), analyseBackground(demande, contexte)]);
          assert.deepEqual(await transferts.get(cleDepot, { type: "json" }), {});
          return new Response(null, { status: 202 });
        }
        await analyseBackground(demande, contexte);
        return new Response(null, { status: 202 });
      }
      case "analyse-statut": {
        const reponse = analyseStatut(demande);
        if (cible.searchParams.has("fin")) appelsRangement.push(reponse);
        return reponse;
      }
      default:
        assert.fail(`Route inattendue ${cible.pathname}`);
    }
  });

  await validerAccesGemini({ type: "openai-personnel", secret: cle, images: true }, new AbortController().signal);
  assert.equal((await analyzeStory(petitsTextes)).suggestedStyle, "Aquarelle");
  assert.equal(depots.length, 0);
  assert.equal(lancements[0].corps.text, petitsTextes);
  assert.equal(manuscrit.length, 301_000);

  for (const compte of [undefined, utilisateur.id]) {
    if (compte) setCompteGemini(compte, false, false, true);
    const avant = requetesModele.length;
    assert.equal((await analyzeStory(manuscrit)).suggestedStyle, "Aquarelle");
    const depot = depots.at(-1);
    assert.equal(depot.octets, 335_474);
    assert.deepEqual(lancements.at(-1).corps, { jobId: depot.jobId });
    assert.equal(lancements.at(-1).octets, 62);
    const nouvelles = requetesModele.slice(avant);
    assert.equal(nouvelles.filter(({ texte }) => texte.includes("DEBUT-DU-MANUSCRIT")).length, 1);
    assert.equal(nouvelles.filter(({ texte }) => texte.includes("FIN-DU-MANUSCRIT")).length, 1);
    assert.ok(nouvelles.every((appel) => appel.compte === compte));
  }
  await Promise.all(appelsRangement);

  // 100 000 idéogrammes suffisent à dépasser le plafond en UTF-8.
  // Un transfert refusé doit remonter son erreur sans appeler le worker.
  depotIndisponible = true;
  const avantRefus = lancements.length;
  await assert.rejects(analyzeStory("界".repeat(100_000)), /Le dépôt est indisponible/);
  assert.ok(depots.at(-1).octets > 300_000);
  assert.equal(lancements.length, avantRefus);

  const depotDirect = (corps, headers) => analyseTransfert(requete("/analyse-transfert", corps, headers), contexte);
  assert.equal((await depotDirect(enveloppe(manuscrit), {})).status, 401);
  assert.equal((await depotDirect(enveloppe(manuscrit), { ...accesVisiteur, Origin: "https://ailleurs.invalid" })).status, 403);
  assert.equal(TAILLE_TEXTE_MAX, LIMITES.texte);
  assert.equal((await depotDirect(enveloppe("a".repeat(TAILLE_TEXTE_MAX + 1)))).status, 413);
  assert.equal((await depotDirect({ ...enveloppe(petitsTextes), hints: "é".repeat(OCTETS_TRANSFERT_ANALYSE_MAX / 2) })).status, 413);

  const reponse = await depotDirect(enveloppe(manuscrit));
  assert.equal(reponse.status, 201);
  const frais = (await reponse.json()).jobId;
  const ancien = `${Date.now() - 16 * 60_000}-${crypto.randomUUID()}`;
  const dejaPris = creerReferenceAnalyse();
  await transferts.setJSON(`${utilisateur.id}/${ancien}`, { demande: enveloppe(manuscrit) });
  await transferts.setJSON(dejaPris, {});
  assert.equal((await menage()).status, 204);
  assert.equal(await transferts.get(`${utilisateur.id}/${ancien}`), null);
  assert.ok(await transferts.get(frais));
  assert.ok(await transferts.get(dejaPris));
});
