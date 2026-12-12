type LireVariable = (nom: string) => string | undefined;

export class ErreurAccesGemini extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

const FORMAT_CLE = /^[A-Za-z0-9._~+\/=-]{20,512}$/;
const FORMAT_JETON = /^[a-f0-9]{64}$/;
export const formatCleGeminiValide = (cle: unknown): cle is string =>
  typeof cle === "string" && !cle.startsWith("sk-") && FORMAT_CLE.test(cle);

const jetonsIdentiques = (a: string, b: string): boolean => {
  let difference = 0;
  for (let i = 0; i < 64; i++) difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return difference === 0;
};

/** Une requête visiteur ne peut jamais se rabattre sur la clé serveur. */
export const lireAccesGemini = (req: Request, lireVariable: LireVariable) => {
  const entete = req.headers.get("Authorization");
  if (!entete) {
    throw new ErreurAccesGemini("acces_requis", "Configurez votre accès Gemini pour continuer.", 401);
  }

  if (entete.startsWith("Bearer ")) {
    const jeton = entete.slice("Bearer ".length);
    const attendu = lireVariable("CHARACGEN_OWNER_TOKEN")?.trim() || "";
    if (!FORMAT_JETON.test(jeton) || !FORMAT_JETON.test(attendu) || !jetonsIdentiques(jeton, attendu)) {
      throw new ErreurAccesGemini("acces_refuse", "Accès propriétaire indisponible ou code incorrect.", 401);
    }

    const apiKey = lireVariable("GEMINI_API_KEY")?.trim() || "";
    if (!formatCleGeminiValide(apiKey)) {
      throw new ErreurAccesGemini("acces_refuse", "La clé Gemini du propriétaire reste à configurer.", 403);
    }
    return { apiKey, modeGratuit: true };
  }

  const apiKey = entete.startsWith("Gemini ") ? entete.slice("Gemini ".length) : "";
  if (!formatCleGeminiValide(apiKey)) {
    throw new ErreurAccesGemini("acces_refuse", "Vérifiez la clé copiée depuis Google AI Studio.", 401);
  }
  return { apiKey, modeGratuit: req.headers.get("X-CharacGen-Paid") !== "1" };
};
