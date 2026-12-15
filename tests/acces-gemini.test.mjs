import assert from "node:assert/strict";
import { test } from "node:test";
import { lireAccesGemini } from "../netlify/shared/acces-gemini.ts";
import { messageLisible, modelesGemini } from "../netlify/shared/analyse.ts";

const cleProprietaire = "cle-factice-du-proprietaire-12345";
const cleVisiteur = "cle-factice-du-visiteur-123456";
const codeProprietaire = "a".repeat(64);
const environnement = {
  GEMINI_API_KEY: cleProprietaire,
  CHARACGEN_OWNER_TOKEN: codeProprietaire,
};

const lireAcces = (headers = {}, variables = environnement) =>
  lireAccesGemini(new Request("https://characgen.invalid/api/gemini", { headers }), (nom) => variables[nom]);

test("le serveur ne fournit sa clé qu'avec le code propriétaire exact et configuré", () => {
  assert.throws(() => lireAcces(), { code: "acces_requis" });
  assert.throws(() => lireAcces({ Authorization: `Bearer ${"b".repeat(64)}` }), { code: "acces_refuse" });
  assert.throws(() => lireAcces({ Authorization: `Bearer ${codeProprietaire}` }, { GEMINI_API_KEY: cleProprietaire }), {
    code: "acces_refuse",
  });
  assert.deepEqual(lireAcces({ Authorization: `Bearer ${codeProprietaire}`, "X-CharacGen-Paid": "1" }), {
    apiKey: cleProprietaire,
    modeGratuit: true,
  });
});

test("la clé personnelle est indépendante de la configuration propriétaire", () => {
  assert.throws(() => lireAcces({ Authorization: "Gemini invalide" }), { code: "acces_refuse" });
  assert.throws(() => lireAcces({ Authorization: "Gemini sk-cle-factice-du-compte-openai" }), { code: "acces_refuse" });
  const headers = { Authorization: `Gemini ${cleVisiteur}` };
  assert.deepEqual(lireAcces(headers, {}), { apiKey: cleVisiteur, modeGratuit: true });
  assert.deepEqual(lireAcces({ ...headers, "X-CharacGen-Paid": "1" }), { apiKey: cleVisiteur, modeGratuit: false });
});

test("le quota gratuit utilise les modèles texte compatibles", () => {
  assert.deepEqual(modelesGemini("texteExpert", true), ["gemini-3.1-flash-lite"]);
  assert.deepEqual(modelesGemini("texteRapide", true), ["gemini-3.1-flash-lite"]);
  assert.notDeepEqual(modelesGemini("texteExpert", false), modelesGemini("texteExpert", true));
});

test("les crédits prépayés épuisés restent une erreur de facturation", () => {
  const erreur = messageLisible({ status: 402, message: "RESOURCE_EXHAUSTED: Your prepayment credits are depleted." });
  assert.equal(erreur.status, 402);
  assert.match(erreur.message, /crédits prépayés du projet Gemini sont épuisés/);
});

test("les erreurs Google masquent la clé et permettent de signaler un accès refusé", () => {
  const erreur = messageLisible(new Error(`Détail inattendu avec ${cleVisiteur}`), cleVisiteur);
  assert.ok(!erreur.message.includes(cleVisiteur));
  assert.equal(messageLisible(new Error("API_KEY_INVALID"), cleVisiteur).code, "cle_refusee");
});
