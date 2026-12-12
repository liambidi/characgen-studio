import assert from "node:assert/strict";
import { test } from "node:test";
import { genererTexteOpenAI, genererImageOpenAI, tailleImageOpenAI } from "../netlify/shared/openai.ts";

const cle = "sk-cle-de-test-characgen-uniquement";
const compte = "11111111-1111-4111-8111-111111111111";

test("les fiches OpenAI restent structurées et les conversations ne sont pas stockées par Responses", async (t) => {
  const appels = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url, "https://api.openai.com/v1/responses");
    assert.equal(init.headers.Authorization, `Bearer ${cle}`);
    const corps = JSON.parse(init.body);
    appels.push(corps);
    return Response.json({
      status: "completed",
      output: [{ type: "message", content: [{ type: "output_text", text: corps.text ? '{"name":"Lise","role":null}' : "Bonjour." }] }],
    });
  });
  const fiche = await genererTexteOpenAI(cle, { contents: "Extrais le personnage.", config: {
    maxOutputTokens: 4096,
    responseSchema: { type: "OBJECT", required: ["name"], properties: {
      name: { type: "STRING" }, role: { type: "STRING" },
    } },
  } }, compte);
  assert.deepEqual(JSON.parse(fiche.text), { name: "Lise" });
  assert.deepEqual(appels[0].text.format.schema.required, ["name", "role"]);
  assert.equal(appels[0].text.format.schema.additionalProperties, false);
  assert.equal(appels[0].store, false);
  assert.equal(appels[0].safety_identifier, compte);
  assert.ok(!JSON.stringify(appels[0]).includes(cle));
  const chat = await genererTexteOpenAI(cle, { contents: { parts: [
    { text: "Décris l’image." }, { inlineData: { data: "YXNk", mimeType: "image/png" } },
  ] } }, compte, {
    historique: [{ role: "model", parts: [{ text: "Mon message précédent" }] }],
    instructions: "Tu réponds en français.",
  });
  assert.equal(chat.text, "Bonjour.");
  assert.equal(appels[1].input[0].role, "assistant");
  assert.equal(appels[1].input[1].content[1].image_url, "data:image/png;base64,YXNk");
});

test("la génération et la retouche OpenAI conservent le cadrage et les références", async (t) => {
  assert.equal(tailleImageOpenAI({ imageSize: "1K", aspectRatio: "2:3" }), "1024x1536");
  assert.equal(tailleImageOpenAI({ imageSize: "2K", aspectRatio: "3:2" }), "2016x1344");
  const [largeur, hauteur] = tailleImageOpenAI({ imageSize: "4K", aspectRatio: "2:3" }).split("x").map(Number);
  assert.equal(largeur * 3, hauteur * 2);
  assert.ok(largeur * hauteur <= 8_294_400);

  const chemins = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const chemin = new URL(url).pathname;
    chemins.push(chemin);
    if (chemin.endsWith("/edits")) {
      assert.equal(init.body.getAll("image[]").length, 2);
      assert.equal(init.body.get("prompt"), "Planche du personnage");
      assert.equal(init.body.get("size"), "1536x1024");
    } else {
      assert.equal(JSON.parse(init.body).output_format, "jpeg");
    }
    return Response.json({ data: [{ b64_json: "YWJj" }] });
  });
  const demande = { contents: { parts: [{ text: "Planche du personnage" }] },
    config: { imageConfig: { imageSize: "1K", aspectRatio: "3:2" } } };
  assert.equal(await genererImageOpenAI(cle, demande, compte), "data:image/jpeg;base64,YWJj");
  const reference = { inlineData: { data: "YWJj", mimeType: "image/jpeg" } };
  demande.contents.parts.push(reference, reference);
  await genererImageOpenAI(cle, demande, compte);
  assert.deepEqual(chemins, ["/v1/images/generations", "/v1/images/edits"]);
});

test("les erreurs OpenAI n’exposent pas la clé", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ error: { code: "invalid_api_key", message: cle } }, { status: 401 }));
  await assert.rejects(genererTexteOpenAI(cle, { contents: "Test" }, compte), (e) => {
    assert.equal(e.code, "openai_cle");
    assert.ok(!e.message.includes(cle));
    return true;
  });
});
