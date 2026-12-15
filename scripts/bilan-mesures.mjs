import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";

const source = process.argv[2] ? createReadStream(process.argv[2], "utf8") : process.stdin;
const groupes = new Map();
for await (const ligne of createInterface({ input: source })) {
  const debut = ligne.indexOf('{"evenement":"characgen.travail"');
  if (debut < 0) continue;
  const { operation, fournisseur, modele, resolution, etat, dureeMs, appels, usage } = JSON.parse(ligne.slice(debut));
  if (etat === "debut") continue;
  const cle = [operation, fournisseur, modele, resolution].filter(Boolean).join(" / ");
  const groupe = groupes.get(cle) ?? { cle, succes: 0, erreurs: 0, arretes: 0, appels: 0, travauxAvecUsage: 0, durees: [], entrees: [], sorties: [] };
  if (etat === "termine") groupe.succes++;
  if (etat === "erreur") groupe.erreurs++;
  if (etat === "arrete") groupe.arretes++;
  if (Number.isFinite(dureeMs)) groupe.durees.push(dureeMs);
  if (Number.isFinite(appels)) groupe.appels += appels;
  if (Number.isFinite(usage?.entree)) groupe.entrees.push(usage.entree);
  if (Number.isFinite(usage?.sortie)) groupe.sorties.push(usage.sortie);
  if (Number.isFinite(usage?.entree) || Number.isFinite(usage?.sortie)) groupe.travauxAvecUsage++;
  groupes.set(cle, groupe);
}
const total = mesures => mesures.length ? mesures.reduce((a, b) => a + b, 0) : null;
const percentile = (triees, fraction) => triees[Math.ceil(triees.length * fraction) - 1] ?? null;
const mediane = triees => triees.length
  ? (triees[Math.floor((triees.length - 1) / 2)] + triees[Math.floor(triees.length / 2)]) / 2 : null;
console.table([...groupes.values()].map(({ durees, entrees, sorties, ...groupe }) => {
  const triees = durees.sort((a, b) => a - b);
  return {
    ...groupe, medianeMs: mediane(triees), p95Ms: percentile(triees, 0.95),
    unitesEntree: total(entrees), unitesSortie: total(sorties),
  };
}));
