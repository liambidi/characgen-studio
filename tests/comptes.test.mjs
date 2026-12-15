import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { getStore, setEnvironmentContext } from "@netlify/blobs";
import { BlobsServer } from "@netlify/blobs/server";
import compte from "../netlify/functions/compte.mts";
import projets from "../netlify/functions/projets-compte.mts";
import seeds from "../netlify/functions/seeds-compte.mts";
import analyseStatut from "../netlify/functions/analyse-statut.mts";
import analyseBackground from "../netlify/functions/analyse-background.mts";
import openaiImage from "../netlify/functions/openai-image-background.mts";
import { ouvrirDonneesCompte } from "../netlify/shared/compte.ts";
import { empreinteAccesOpenAI, exigerAccesOpenAI } from "../netlify/shared/acces-openai.ts";
import { lireAccesGeminiAvecCompte } from "../netlify/shared/gemini-compte.ts";
import { MAGASIN_ANALYSES } from "../netlify/shared/analyse.ts";

test("les sessions, le coffre et les récits sont privés et survivent à une nouvelle connexion", async (t) => {
  const rep = await mkdtemp(join(tmpdir(), "characgen-comptes-test-"));
  const blobs = new BlobsServer({ directory: rep, logger() {} });
  t.after(async () => { await blobs.stop(); await rm(rep, { recursive: true, force: true }); });
  const { port } = await blobs.start();
  const urlBlobs = `http://localhost:${port}`;
  setEnvironmentContext({ siteID: "characgen-tests", token: "factice", edgeURL: urlBlobs, uncachedEdgeURL: urlBlobs });
  process.env.CHARACGEN_ACCOUNT_SECRET = randomBytes(32).toString("hex");
  process.env.CHARACGEN_IDENTITY_URL = "https://identite.invalid/.netlify/identity";
  const origine = "https://characgen.invalid";
  const alice = { id: "11111111-1111-4111-8111-111111111111", email: "alice@example.test" };
  const bob = { id: "22222222-2222-4222-8222-222222222222", email: "bob@example.test" };
  const cleOpenAI = "sk-cle-openai-factice-pour-alice";
  const clePersonnelleOpenAI = "sk-proj-cle-factice-characgen";
  const cleOpenAIRevoquee = "sk-proj-cle-revoquee-characgen";
  process.env.OPENAI_API_KEY = cleOpenAI;
  process.env.CHARACGEN_OPENAI_ACCOUNT_EMAIL = alice.email;
  let imagesOpenAI = 0;
  const appelsOpenAI = [];
  const utilisateurs = new Map([[alice.email, alice], [bob.email, bob]]);
  const motsDePasse = new Map([...utilisateurs.keys()].map((email) => [email, "mot-de-passe-de-test"]));
  const nouveauSecret = "nouveau-mot-de-passe-test";
  let lienConsomme = false;
  const messages = [];
  const fetchLocal = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const cible = new URL(url);
    if (cible.hostname === "localhost" && cible.port === String(port)) return fetchLocal(url, options);
    if (cible.origin === "https://api.openai.com") {
      const cle = options.headers.Authorization.slice("Bearer ".length);
      appelsOpenAI.push({ cle, chemin: cible.pathname });
      if (cle === cleOpenAIRevoquee) return Response.json({ error: { code: "invalid_api_key" } }, { status: 401 });
      assert.ok([cleOpenAI, clePersonnelleOpenAI].includes(cle));
      if (cible.pathname.startsWith("/v1/models/")) return Response.json({ id: cible.pathname.split("/").at(-1) });
      if (cible.pathname === "/v1/responses") {
        assert.equal(cle, clePersonnelleOpenAI);
        assert.equal(JSON.parse(options.body).text.format.type, "json_schema");
        return Response.json({
          status: "completed",
          output: [{ type: "message", content: [{
            type: "output_text",
            text: JSON.stringify({ characters: [{ name: "Lise" }], environments: [], suggestedStyle: "Aquarelle" }),
          }] }],
        });
      }
      assert.equal(cible.pathname, "/v1/images/generations");
      imagesOpenAI++;
      return Response.json({ data: [{ b64_json: "YWJj" }] });
    }
    assert.equal(cible.origin, "https://identite.invalid");
    const operation = cible.pathname.split("/").at(-1);
    if (operation === "signup") {
      const { email } = JSON.parse(options.body);
      if (email === "ferme@example.test") return Response.json({ code: "signup_disabled" }, { status: 403 });
      if (email === "deja@example.test") return Response.json({ msg: "A user with this email already exists" }, { status: 422 });
      if (email === "site-statique@example.test") return new Response("<!doctype html>", { headers: { "Content-Type": "text/html" } });
      if (email === "refuse@example.test") return Response.json({ msg: "Erreur interne de test" }, { status: 422 });
    }
    if (operation === "recover" && JSON.parse(options.body).email === "limite@example.test") {
      return Response.json({ msg: "Rate limit exceeded" }, { status: 429 });
    }
    if (operation === "signup" || operation === "recover") {
      messages.push(operation);
      return Response.json({});
    }
    if (operation === "verify") {
      const { token, type } = JSON.parse(options.body);
      if (token === "test-token-confirmation" && type === "signup") return Response.json({ access_token: alice.email });
      if (token !== "test-token-recuperation" || type !== "recovery" || lienConsomme) {
        return Response.json({ msg: "Token not found" }, { status: 404 });
      }
      lienConsomme = true;
      return Response.json({ access_token: alice.email });
    }
    if (operation === "token") {
      const champs = new URLSearchParams(options.body);
      const email = champs.get("username");
      return motsDePasse.get(email) === champs.get("password")
        ? Response.json({ access_token: email }) : Response.json({}, { status: 400 });
    }
    if (operation === "user") {
      const personne = utilisateurs.get(options.headers.Authorization.slice(7));
      if (options.method === "PUT") {
        assert.equal(personne.email, alice.email);
        assert.equal(JSON.parse(options.body).password, nouveauSecret);
        motsDePasse.set(personne.email, nouveauSecret);
      }
      return Response.json({ ...personne, confirmed_at: "2026-01-01" });
    }
    assert.fail("Appel inattendu");
  });

  const travaux = [];
  const context = { site: { url: origine }, waitUntil: (promesse) => travaux.push(promesse) };
  const requete = (url, method = "GET", headers = {}, body) =>
    new Request(`${origine}${url}`, { method, headers: { Origin: origine, ...headers }, body });
  const appelerCompte = (action, champs = {}, headers = {}) =>
    compte(requete("/api/compte", "POST", headers, JSON.stringify({ action, ...champs })), context);
  const connexion = async (personne, motDePasse = "mot-de-passe-de-test") => {
    const reponse = await appelerCompte("connexion", { email: personne.email, motDePasse });
    assert.equal(reponse.status, 200);
    const donnees = await reponse.json();
    assert.equal(donnees.compte.id, personne.id);
    assert.equal(donnees.openai, personne.id === alice.id);
    assert.ok(!JSON.stringify(donnees).includes(cleOpenAI));
    const cookie = reponse.headers.get("set-cookie");
    assert.match(cookie, /^__Host-characgen=/);
    assert.match(cookie, /Secure; HttpOnly; SameSite=Lax/);
    return { Cookie: cookie.split(";")[0], "X-CharacGen-Compte": personne.id };
  };
  assert.equal((await appelerCompte("inscription", { email: alice.email, motDePasse: "mot-de-passe-de-test" })).status, 200);
  assert.equal((await appelerCompte("recuperation", { email: alice.email })).status, 200);
  assert.equal((await appelerCompte("recuperation", { email: "limite@example.test" })).status, 200);
  assert.deepEqual(messages, ["signup", "recover"]);
  const inscription = (email) => appelerCompte("inscription", { email, motDePasse: "mot-de-passe-de-test" });
  assert.equal((await inscription("ferme@example.test")).status, 403);
  assert.equal((await inscription("deja@example.test")).status, 200);
  const statique = await inscription("site-statique@example.test");
  assert.equal(statique.status, 503);
  assert.match((await statique.json()).error, /activation de Netlify Identity/);
  const refuse = await inscription("refuse@example.test");
  assert.equal(refuse.status, 400);
  assert.match((await refuse.json()).error, /L’inscription a été refusée/);
  const urlIdentite = process.env.CHARACGEN_IDENTITY_URL;
  delete process.env.CHARACGEN_IDENTITY_URL;
  try {
    const parDefaut = await compte(requete("/api/compte", "POST", {}, JSON.stringify({
      action: "inscription", email: alice.email, motDePasse: "mot-de-passe-de-test",
    })), { ...context, site: { url: "http://identite.invalid" } });
    assert.equal(parDefaut.status, 200);
  } finally {
    process.env.CHARACGEN_IDENTITY_URL = urlIdentite;
  }
  const confirmation = await appelerCompte("confirmation", { token: "test-token-confirmation" });
  assert.equal(confirmation.status, 200);
  assert.equal(confirmation.headers.get("set-cookie"), null);
  const a = await connexion(alice);
  const b = await connexion(bob);

  const appelerSeeds = (method, headers, id = '', seed) => seeds(requete(
    `/api/seeds-compte${id ? `?id=${id}` : ''}`, method, headers, seed && JSON.stringify(seed),
  ));
  const portrait = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const reference = { type: 'personnage', fiche: { name: 'Lise', physicalDescription: 'Un manteau bleu.', imageUrl: portrait } };
  const sauvegarde = await appelerSeeds('POST', a, '', reference);
  assert.equal(sauvegarde.status, 201);
  const ficheSeed = await sauvegarde.json();
  assert.equal((await appelerSeeds('POST', a, '', reference)).status, 200);
  assert.equal((await appelerSeeds('GET', {})).status, 401);
  assert.equal((await appelerSeeds('GET', b, ficheSeed.id)).status, 404);
  assert.deepEqual(await (await appelerSeeds('GET', b)).json(), []);
  assert.equal((await appelerSeeds('POST', { ...a, Origin: 'https://ailleurs.invalid' }, '', reference)).status, 403);
  assert.equal((await appelerSeeds('POST', a, '', { ...reference, fiche: { ...reference.fiche, imageUrl: 'https://ailleurs.invalid/image.png' } })).status, 400);
  const style = await appelerSeeds('POST', a, '', { type: 'style', nom: 'Aquarelle', prompt: 'Aquarelle sur papier', imageUrl: portrait });
  assert.equal(style.status, 201);
  const decor = await appelerSeeds('POST', a, '', { type: 'decor', fiche: { name: 'Le port', type: 'outdoor', imageUrl: portrait } });
  assert.equal(decor.status, 201);
  const autreSession = await connexion(alice);
  const listeSeeds = await (await appelerSeeds('GET', autreSession)).json();
  assert.deepEqual(listeSeeds.map(({ type }) => type).sort(), ['decor', 'personnage', 'style']);
  assert.ok(listeSeeds.every(fiche => !('imageUrl' in fiche)));
  const relue = await (await appelerSeeds('GET', autreSession, ficheSeed.id)).json();
  assert.equal(relue.fiche.imageUrl, portrait);
  assert.equal(relue.fiche.physicalDescription, 'Un manteau bleu.');
  assert.equal((await appelerSeeds('DELETE', b, ficheSeed.id)).status, 200);
  assert.equal((await appelerSeeds('GET', a, ficheSeed.id)).status, 200);
  assert.equal((await appelerSeeds('DELETE', autreSession, ficheSeed.id)).status, 200);
  assert.equal((await appelerSeeds('GET', a, ficheSeed.id)).status, 404);

  const cle = "gemini-factice-compte-alice-123";
  assert.equal((await appelerCompte("enregistrer-cle", { cle }, { ...a, Origin: "https://ailleurs.invalid" })).status, 403);
  const sauvee = await appelerCompte("enregistrer-cle", { cle, images: true }, a);
  assert.equal(sauvee.status, 200);
  assert.equal((await sauvee.json()).gemini, true);
  const magasin = ouvrirDonneesCompte(getStore, process.env.CHARACGEN_ACCOUNT_SECRET);
  const coffre = await magasin.get(`${alice.id}/gemini`, { type: "json" });
  assert.ok(coffre.chiffre && coffre.iv);
  assert.ok(!JSON.stringify(coffre).includes(cle));
  const secretSession = a.Cookie.split(".").at(-1);
  const { blobs: sessions } = await magasin.list({ prefix: `${alice.id}/sessions/` });
  assert.ok(sessions.length && sessions.every(({ key }) => !key.includes(secretSession)));
  const etat = await compte(requete("/api/compte", "GET", a), context);
  assert.match(etat.headers.get("cache-control"), /no-store/);
  assert.ok(!(await etat.text()).includes(cle));
  const lireCle = (headers) => lireAccesGeminiAvecCompte(
    requete("/api/gemini", "POST", { ...headers, Authorization: "Compte" }),
    (nom) => process.env[nom], getStore,
  );
  assert.deepEqual(await lireCle(a), { apiKey: cle, modeGratuit: false, compteId: alice.id });
  await assert.rejects(lireCle(b), { code: "acces_requis" });
  await assert.rejects(lireCle({ ...b, "X-CharacGen-Compte": alice.id }), { code: "compte_indisponible" });
  const analyse = "12345678-0000-4000-8000-0123456789ab";
  await getStore(MAGASIN_ANALYSES).setJSON(`${alice.id}/${analyse}`, { etat: "termine", resultat: "privé", maj: Date.now() });
  const statut = (headers) => analyseStatut(requete(`/statut?id=${analyse}`, "GET", headers));
  assert.equal((await (await statut(a)).json()).resultat, "privé");
  assert.equal((await (await statut({})).json()).etat, "attente");
  assert.equal((await (await statut(b)).json()).etat, "attente");

  const jobImage = crypto.randomUUID();
  await getStore(MAGASIN_ANALYSES).setJSON(`${alice.id}/${jobImage}`, {
    etat: "image-en-attente", maj: Date.now(), demande: { contents: { parts: [{ text: "Illustration privée" }] } },
  });
  const statutImage = (headers) => analyseStatut(requete(`/statut?id=${jobImage}`, "GET", headers));
  assert.deepEqual(await (await statutImage(a)).json(), { etat: "attente" });
  const image = (headers) => openaiImage(requete("/image", "POST",
    { ...headers, Authorization: "OpenAI" }, JSON.stringify({ jobId: jobImage })));
  await image(b);
  await image({ ...b, "X-CharacGen-Compte": alice.id });
  await image({ "X-CharacGen-Compte": alice.id });
  assert.equal(imagesOpenAI, 0);
  await image(a);
  await image(a);
  assert.equal(imagesOpenAI, 1);
  assert.equal((await (await statutImage(a)).json()).resultat, "data:image/jpeg;base64,YWJj");
  assert.deepEqual(await (await statutImage(b)).json(), { etat: "attente" });

  const imageVisiteur = crypto.randomUUID();
  await getStore(MAGASIN_ANALYSES).setJSON(imageVisiteur, {
    etat: "image-en-attente", maj: Date.now(),
    demande: { contents: { parts: [{ text: "Illustration visiteur" }] } },
    empreinte: await empreinteAccesOpenAI(imageVisiteur, clePersonnelleOpenAI),
  });
  const lancerImageVisiteur = (cle) => openaiImage(requete("/image", "POST",
    { Authorization: `OpenAI ${cle}` }, JSON.stringify({ jobId: imageVisiteur })));
  const statutImageVisiteur = () => analyseStatut(requete(`/statut?id=${imageVisiteur}`)).then((r) => r.json());
  assert.deepEqual(await statutImageVisiteur(), { etat: "attente" });
  await lancerImageVisiteur(cleOpenAIRevoquee);
  assert.equal(imagesOpenAI, 1);
  await Promise.all([lancerImageVisiteur(clePersonnelleOpenAI), lancerImageVisiteur(clePersonnelleOpenAI)]);
  assert.equal(imagesOpenAI, 2);
  assert.equal((await statutImageVisiteur()).resultat, "data:image/jpeg;base64,YWJj");
  assert.deepEqual(appelsOpenAI.at(-1), { cle: clePersonnelleOpenAI, chemin: "/v1/images/generations" });

  const analyserOpenAI = async (cle) => {
    const jobId = crypto.randomUUID();
    const text = "Lise traversa le village avant midi. Elle s’arrêta à la fontaine puis rentra chez elle.";
    await analyseBackground(requete("/analyse", "POST", { Authorization: `OpenAI ${cle}` }, JSON.stringify({ jobId, text })), context);
    return analyseStatut(requete(`/statut?id=${jobId}`)).then((r) => r.json());
  };
  assert.equal((await analyserOpenAI(clePersonnelleOpenAI)).resultat.characters[0].name, "Lise");
  assert.equal((await analyserOpenAI(cleOpenAIRevoquee)).code, "openai_cle");

  const projet = "/api/projets-compte?id=recit-prive";
  const rev = () => `${Date.now()}-${crypto.randomUUID()}`;
  const premiere = rev();
  const endpoint = (id, partie) => `${projet}&revision=${id}${partie === undefined ? "" : `&partie=${partie}`}`;
  const appelProjet = (url, method, headers, body) => projets(requete(url, method, headers, body), context);
  const fiche = { titre: "Récit d’Alice", etape: 7, nbPersonnages: 2, nbDecors: 1, nbScenes: 4, nbPlanches: 1 };
  const engagement = (id, base = "nouveau") => appelProjet(endpoint(id), "PUT", { ...a, "X-CharacGen-Version": base }, JSON.stringify({ parties: 2, fiche }));
  const octets = randomBytes(3 * 1024 * 1024);
  assert.equal((await appelProjet(endpoint(premiere, 0), "PUT", a, octets)).status, 200);
  assert.equal((await engagement(premiere)).status, 409);
  assert.equal(await (await appelProjet(projet, "GET", a)).json(), null);
  assert.equal((await appelProjet(endpoint(premiere, 1), "PUT", a, "fin")).status, 200);
  assert.equal((await engagement(premiere)).status, 200);
  assert.equal((await engagement(premiere)).status, 200);
  assert.deepEqual(Buffer.from(await (await appelProjet(endpoint(premiere, 0), "GET", a)).arrayBuffer()), octets);
  assert.equal((await appelProjet(endpoint(premiere, 0), "GET", b)).status, 404);
  assert.equal((await appelProjet(projet, "GET", { ...b, "X-CharacGen-Compte": alice.id })).status, 401);
  const suivante = rev();
  assert.equal((await engagement(suivante)).status, 409);
  assert.equal((await appelProjet(endpoint(suivante, 0), "PUT", a, "suite")).status, 200);
  assert.equal((await appelProjet(endpoint(suivante, 1), "PUT", a, "fin")).status, 200);
  assert.equal((await engagement(suivante, premiere)).status, 200);
  assert.equal((await engagement(premiere, premiere)).status, 409);

  const premiereAvecImages = rev();
  const empreinte = "a".repeat(64);
  const imagePrivee = (version) => endpoint(version, 0) + "&image=" + empreinte;
  const enregistrerAvecImages = (version, base, images) => appelProjet(endpoint(version) + "&format=2",
    "PUT", { ...a, "X-CharacGen-Version": base }, JSON.stringify({ parties: 1, fiche, images }));
  const references = { [empreinte]: { revision: premiereAvecImages, parties: 1, octets: 5 } };
  await appelProjet(endpoint(premiereAvecImages, 0), "PUT", a, "texte");
  assert.equal((await enregistrerAvecImages(premiereAvecImages, suivante, references)).status, 409);
  await appelProjet(imagePrivee(premiereAvecImages), "PUT", a, "image");
  assert.equal((await enregistrerAvecImages(premiereAvecImages, suivante, references)).status, 200);
  const editionTexte = rev();
  await appelProjet(endpoint(editionTexte, 0), "PUT", a, "texte corrigé");
  assert.equal((await enregistrerAvecImages(editionTexte, premiereAvecImages, references)).status, 200);
  const enregistre = await (await appelProjet(projet + "&format=2", "GET", a)).json();
  assert.deepEqual(enregistre.images, references);
  assert.equal((await appelProjet(projet, "GET", a)).status, 409);
  assert.equal(await (await appelProjet(imagePrivee(premiereAvecImages), "GET", a)).text(), "image");
  assert.equal((await appelProjet(imagePrivee(premiereAvecImages), "GET", b)).status, 404);

  assert.equal((await appelerCompte("deconnexion", {}, a)).status, 200);
  assert.equal((await appelProjet(projet, "GET", a)).status, 401);
  const retour = await connexion(alice);
  assert.deepEqual(await lireCle(retour), { apiKey: cle, modeGratuit: false, compteId: alice.id });
  const liste = await (await appelProjet("/api/projets-compte", "GET", retour)).json();
  assert.equal(liste[0].titre, fiche.titre);
  const enregistrerOpenAI = (cle, images = true) => appelerCompte("enregistrer-cle", { fournisseur: "openai", cle, images }, retour);
  assert.equal((await enregistrerOpenAI(clePersonnelleOpenAI, false)).status, 400);
  assert.equal((await enregistrerOpenAI(cleOpenAIRevoquee)).status, 401);
  assert.deepEqual(await lireCle(retour), { apiKey: cle, modeGratuit: false, compteId: alice.id });
  const openaiSauvee = await enregistrerOpenAI(clePersonnelleOpenAI);
  assert.equal(openaiSauvee.status, 200);
  const donneesCoffre = await openaiSauvee.json();
  assert.equal(donneesCoffre.fournisseurCle, "openai");
  assert.equal(donneesCoffre.images, true);
  assert.ok(!JSON.stringify(donneesCoffre).includes(clePersonnelleOpenAI));
  assert.ok(!JSON.stringify(await magasin.get(`${alice.id}/gemini`, { type: "json" })).includes(clePersonnelleOpenAI));
  const lireCleOpenAI = (headers) => exigerAccesOpenAI(requete("/api/gemini", "POST", { ...headers, Authorization: "OpenAI-Compte" }),
    (nom) => process.env[nom], getStore);
  assert.deepEqual(await lireCleOpenAI(await connexion(alice)), { apiKey: clePersonnelleOpenAI, compteId: alice.id });
  await assert.rejects(lireCleOpenAI(b), { code: "openai_cle" });
  await assert.rejects(lireCle(retour), { code: "acces_requis" });
  assert.equal((await appelerCompte("supprimer-cle", {}, retour)).status, 200);
  await assert.rejects(lireCleOpenAI(retour), { code: "openai_cle" });
  await assert.rejects(lireCle(retour), { code: "acces_requis" });
  assert.equal((await appelProjet(projet, "DELETE", { ...retour, "X-CharacGen-Version": editionTexte })).status, 200);
  await Promise.all(travaux);
  assert.equal((await appelProjet(projet, "GET", retour)).status, 404);
  const reinitialiser = (token) => appelerCompte("nouveau-mot-de-passe", { token, motDePasse: nouveauSecret });
  const nouveauMotDePasse = await reinitialiser("test-token-recuperation");
  assert.equal(nouveauMotDePasse.status, 200);
  assert.match(nouveauMotDePasse.headers.get("set-cookie"), /Max-Age=0/);
  assert.equal((await appelProjet("/api/projets-compte", "GET", retour)).status, 401);
  assert.equal((await appelProjet("/api/projets-compte", "GET", b)).status, 200);
  const lienUtilise = await reinitialiser("test-token-recuperation");
  assert.equal(lienUtilise.status, 400);
  assert.match((await lienUtilise.json()).error, /invalide ou a expiré/);
  assert.equal((await appelerCompte("connexion", { email: alice.email, motDePasse: "mot-de-passe-de-test" })).status, 401);
  await connexion(alice, nouveauSecret);
});
