import { getStore } from '@netlify/blobs';
import type { FicheSeed, SeedVisuelle } from '../../services/seeds.ts';
import { ErreurCompte, exigerSession, jsonPrive, ouvrirDonneesCompte, verifierOrigine } from '../shared/compte.ts';

const MAX_OCTETS = 1_800_000;
const identifiantValide = /^[a-f0-9]{64}$/;
const DECORS = new Set(['indoor', 'outdoor', 'space', 'abstract']);
const IMPORTANCES = new Set(['principal', 'secondaire', 'figurant']);

const invalide = () => new ErreurCompte(400, 'La référence visuelle est invalide.');
const texte = (valeur: unknown, max = 24_000) => {
  if (typeof valeur !== 'string' || valeur.length > max) throw invalide();
  return valeur.trim();
};
const image = (valeur: unknown) => {
  if (valeur === undefined || valeur === '') return undefined;
  const url = texte(valeur, 1_500_000);
  const format = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(url);
  if (!format || format[2].length % 4 !== 0) throw invalide();
  const entete = atob(format[2].slice(0, 16));
  const signature = format[1] === 'png' ? entete.startsWith('\x89PNG\r\n\x1a\n')
    : format[1] === 'jpeg' ? entete.startsWith('\xff\xd8\xff')
    : entete.startsWith('RIFF') && entete.slice(8) === 'WEBP';
  if (!signature) throw invalide();
  return url;
};

function lireSeed(brut: unknown): SeedVisuelle {
  if (!brut || typeof brut !== 'object') throw invalide();
  const entree = brut as Record<string, unknown>;
  if (entree.type === 'style') {
    const nom = texte(entree.nom, 240);
    const prompt = texte(entree.prompt, 4000);
    const imageUrl = image(entree.imageUrl);
    if (!nom || (!prompt && !imageUrl)) throw invalide();
    return { type: 'style', nom, prompt, imageUrl };
  }
  if (!entree.fiche || typeof entree.fiche !== 'object') throw invalide();
  const fiche = entree.fiche as Record<string, unknown>;
  const name = texte(fiche.name, 240);
  const imageUrl = image(fiche.imageUrl);
  if (!name || !imageUrl) throw invalide();
  const commun = { name, imageUrl,
    importance: IMPORTANCES.has(String(fiche.importance)) ? fiche.importance as 'principal' | 'secondaire' | 'figurant' : undefined,
    promptImage: texte(fiche.promptImage ?? '', 4000) || undefined,
    customVisualPrompt: texte(fiche.customVisualPrompt ?? '', 4000) || undefined,
  };
  if (entree.type === 'personnage') {
    const anciensNoms = Array.isArray(fiche.anciensNoms) ? fiche.anciensNoms.slice(0, 12).map(nom => texte(nom, 240)).filter(Boolean) : undefined;
    return { type: 'personnage', fiche: { ...commun, anciensNoms, role: texte(fiche.role ?? ''),
      shortDescription: texte(fiche.shortDescription ?? ''), personality: texte(fiche.personality ?? ''),
      physicalDescription: texte(fiche.physicalDescription ?? '') } };
  }
  if (entree.type === 'decor' && DECORS.has(String(fiche.type))) {
    return { type: 'decor', fiche: { ...commun, type: fiche.type as 'indoor' | 'outdoor' | 'space' | 'abstract',
      description: texte(fiche.description ?? ''), mood: texte(fiche.mood ?? '') } };
  }
  throw invalide();
}

export default async (req: Request) => {
  try {
    if (!['GET', 'POST', 'DELETE'].includes(req.method)) return jsonPrive({ error: 'Méthode non autorisée.' }, 405);
    if (req.method !== 'GET') verifierOrigine(req);
    const magasin = ouvrirDonneesCompte(getStore, process.env.CHARACGEN_ACCOUNT_SECRET);
    const compte = await exigerSession(req, magasin);
    const prefix = `${compte.id}/seeds/`;
    const id = new URL(req.url).searchParams.get('id');
    if (id !== null && !identifiantValide.test(id)) throw invalide();

    if (req.method === 'GET' && id === null) {
      const fiches: FicheSeed[] = [];
      for await (const { blobs } of magasin.list({ prefix, paginate: true })) {
        for (let debut = 0; debut < blobs.length; debut += 12) {
          const groupe = await Promise.all(blobs.slice(debut, debut + 12).map(({ key }) => magasin.getMetadata(key)));
          for (const entree of groupe) if (entree?.metadata) fiches.push(entree.metadata as FicheSeed);
        }
      }
      return jsonPrive(fiches.sort((a, b) => b.creeLe - a.creeLe));
    }
    if (req.method === 'GET' && id !== null) {
      const seed = await magasin.get(prefix + id, { type: 'json' });
      return seed ? jsonPrive(seed) : jsonPrive({ error: 'Cette seed visuelle est introuvable.' }, 404);
    }
    if (req.method === 'DELETE' && id !== null) {
      await magasin.delete(prefix + id);
      return jsonPrive({ ok: true });
    }
    if (req.method !== 'POST' || id !== null) throw invalide();
    if (Number(req.headers.get('Content-Length')) > MAX_OCTETS) throw new ErreurCompte(413, 'Cette image est trop volumineuse pour la bibliothèque.');
    const brut = await req.arrayBuffer();
    if (brut.byteLength > MAX_OCTETS) throw new ErreurCompte(413, 'Cette image est trop volumineuse pour la bibliothèque.');
    const seed = lireSeed(JSON.parse(new TextDecoder().decode(brut)));
    const empreinte = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(seed)));
    const identifiant = Array.from(new Uint8Array(empreinte), octet => octet.toString(16).padStart(2, '0')).join('');
    const metadata: FicheSeed = { id: identifiant, type: seed.type,
      nom: seed.type === 'style' ? seed.nom : seed.fiche.name, creeLe: Date.now() };
    const { modified } = await magasin.setJSON(prefix + identifiant, seed, { metadata, onlyIfNew: true });
    const existante = modified ? null : await magasin.getMetadata(prefix + identifiant);
    if (!modified && !existante) throw new ErreurCompte(409, 'La bibliothèque a changé. Réessayez.');
    return jsonPrive(existante?.metadata ?? metadata, modified ? 201 : 200);
  } catch (erreur) {
    if (erreur instanceof ErreurCompte) return jsonPrive({ error: erreur.message }, erreur.status);
    if (erreur instanceof SyntaxError) return jsonPrive({ error: 'La référence visuelle est invalide.' }, 400);
    return jsonPrive({ error: 'La bibliothèque de seeds est momentanément indisponible.' }, 503);
  }
};

export const config = {
  path: '/api/seeds-compte',
  rateLimit: { action: 'rate_limit', aggregateBy: ['ip', 'domain'], windowSize: 60, windowLimit: 120 },
};
