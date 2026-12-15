import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

const lire = async chemin => JSON.parse(await readFile(chemin, "utf8"));
const netlify = await lire(process.argv[2]);
const preuve = await lire(".netlify/verification-characgen.json");
const identifiant = netlify.deploy_id;
assert.match(identifiant, /^[a-f0-9]{24}$/iu);
assert.equal(preuve.revision, process.env.GITHUB_SHA);
const origine = new URL(netlify.deploy_url);
assert.equal(origine.protocol, "https:");
assert.ok(origine.hostname.endsWith(".netlify.app"));

const reponse = await fetch(`https://api.netlify.com/api/v1/deploys/${identifiant}`, {
  headers: { Authorization: `Bearer ${process.env.NETLIFY_AUTH_TOKEN}` },
  redirect: "error", signal: AbortSignal.timeout(15_000),
});
assert.ok(reponse.ok, `Métadonnées du déploiement · HTTP ${reponse.status}`);
const deploy = await reponse.json();
assert.equal(deploy.id, identifiant);
assert.equal(deploy.state, "ready");
assert.equal(deploy.site_id, process.env.NETLIFY_SITE_ID);
assert.deepEqual(deploy.available_functions.map(fonction => fonction.n).sort(),
  Object.keys(preuve.empreintesFonctions).sort(), "Inventaire des fonctions publiées");
assert.ok(deploy.available_functions.every(fonction => fonction.r === "nodejs24.x"), "Runtime Node 24 attendu");
assert.ok(deploy.edge_functions_present, "Bundle Edge publié");

const verifier = async (chemin, options) => {
  const resultat = await fetch(new URL(chemin, origine), { redirect: "error", signal: AbortSignal.timeout(15_000), ...options });
  return resultat;
};
const page = await verifier("/");
assert.ok(page.ok, `Page publiée · HTTP ${page.status}`);
const html = await page.text();
const assets = [...html.matchAll(/(?:src|href)="(?:\.\/|\/)?(assets\/[^"]+\.(?:js|css))"/gu)].map(match => match[1]);
assert.ok(assets.some(chemin => chemin.endsWith(".js")), "Module d’entrée publié");
for (const chemin of [...new Set([...assets, "demonstration.json"])]) {
  const resultat = await verifier(`/${chemin}`);
  assert.ok(resultat.ok, `${chemin} · HTTP ${resultat.status}`);
  assert.equal(createHash("sha256").update(Buffer.from(await resultat.arrayBuffer())).digest("hex"),
    preuve.empreintesFichiers[chemin], `Empreinte publiée de ${chemin}`);
}
const edge = await verifier("/api/gemini");
assert.equal(edge.status, 405, "Contrôle de la route Edge sans appel IA");
const statut = await verifier("/.netlify/functions/analyse-statut");
assert.equal(statut.status, 400, "Contrôle de la route de statut sans travail");

const resume = `Révision ${preuve.revision} · déploiement ${identifiant} · empreinte statique ${preuve.empreinteStatique}`;
console.log(resume);
if (process.env.GITHUB_STEP_SUMMARY) await writeFile(process.env.GITHUB_STEP_SUMMARY, `${resume}\n`, { flag: "a" });
