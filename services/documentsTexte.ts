import JSZip from 'jszip';
import { t } from './langue.ts';

type FormatDocument = 'docx' | 'odt';

const WORD = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const WORD_STRICT = 'http://purl.oclc.org/ooxml/wordprocessingml/main';
const OFFICE_ODT = 'urn:oasis:names:tc:opendocument:xmlns:office:1.0';
const TEXTE_ODT = 'urn:oasis:names:tc:opendocument:xmlns:text:1.0';
const PLAFOND_XML = 16 * 1024 * 1024;

class DocumentTropGrand extends Error {
  constructor() {
    super(t("Le contenu de ce document est trop volumineux. Découpez le récit en plusieurs fichiers."));
  }
}

// JSZip expose la lecture par morceaux dans le navigateur, mais ses types
// ne déclarent que la variante nodeStream du côté Node.js.
type EntreeZip = JSZip.JSZipObject & {
  internalStream(type: 'uint8array'): JSZip.JSZipStreamHelper<Uint8Array>;
};

/** Le plafond du fichier importé s'applique à l'archive, pas au XML décompressé. */
const lireXml = (entree: EntreeZip): Promise<string> => new Promise((resolve, reject) => {
  const flux = entree.internalStream('uint8array');
  const morceaux: string[] = [];
  let decodeur: TextDecoder | undefined;
  let taille = 0;

  flux.on('data', (octets) => {
    taille += octets.byteLength;
    if (taille > PLAFOND_XML) {
      flux.pause();
      reject(new DocumentTropGrand());
      return;
    }
    if (!decodeur) {
      const [premier, second] = octets;
      const encodage = premier === 0xff && second === 0xfe ? 'utf-16le'
        : premier === 0xfe && second === 0xff ? 'utf-16be' : 'utf-8';
      decodeur = new TextDecoder(encodage);
    }
    morceaux.push(decodeur.decode(octets, { stream: true }));
  }).on('error', reject).on('end', () => {
    morceaux.push(decodeur?.decode() ?? '');
    resolve(morceaux.join(''));
  }).resume();
});

const enfant = (element: Element, espace: string, nom: string): Element | undefined =>
  Array.from(element.children).find((nœud) => nœud.namespaceURI === espace && nœud.localName === nom);

export const extraireDepuisDocument = async (format: FormatDocument, octets: Uint8Array): Promise<string> => {
  const estWord = format === 'docx';
  const nom = estWord ? 'Word (.docx)' : 'OpenDocument (.odt)';
  const illisible = () => new Error(t("Impossible de lire ce document {0}. Vérifiez qu’il s’ouvre et enregistrez une copie sans mot de passe.", nom));
  let archive: JSZip;
  try {
    archive = await JSZip.loadAsync(octets);
  } catch {
    throw illisible();
  }
  const entree = archive.file(estWord ? 'word/document.xml' : 'content.xml') as EntreeZip | null;
  if (!entree) throw illisible();

  const xml = await lireXml(entree).catch((erreur: unknown) => {
    if (erreur instanceof DocumentTropGrand) throw erreur;
    throw illisible();
  });
  if (/<!DOCTYPE\s/.test(xml)) throw illisible();
  const document = new DOMParser().parseFromString(xml, 'application/xml');
  if (document.getElementsByTagNameNS('http://www.mozilla.org/newlayout/xml/parsererror.xml', 'parsererror').length) {
    throw illisible();
  }

  const racine = document.documentElement;
  const espace = estWord ? racine.namespaceURI : TEXTE_ODT;
  const corpsOdt = racine.localName === 'document-content' && racine.namespaceURI === OFFICE_ODT
    ? enfant(racine, OFFICE_ODT, 'body') : undefined;
  const corps = estWord
    ? racine.localName === 'document' && (espace === WORD || espace === WORD_STRICT) && enfant(racine, espace, 'body')
    : corpsOdt && enfant(corpsOdt, OFFICE_ODT, 'text');
  if (!corps) throw illisible();

  const estParagraphe = (element: Element) =>
    element.namespaceURI === espace && (element.localName === 'p' || (!estWord && element.localName === 'h'));
  const ignorer = (element: Element) => {
    if (estWord) {
      return element.namespaceURI === espace && ['del', 'moveFrom'].includes(element.localName)
        || element.namespaceURI === 'http://schemas.openxmlformats.org/markup-compatibility/2006' && element.localName === 'Fallback';
    }
    return element.namespaceURI === OFFICE_ODT && element.localName === 'annotation'
      || element.namespaceURI === espace && ['tracked-changes', 'note'].includes(element.localName);
  };

  const paragraphes = document.createTreeWalker(corps, NodeFilter.SHOW_ELEMENT, {
    acceptNode(nœud) {
      const element = nœud as Element;
      if (ignorer(element)) return NodeFilter.FILTER_REJECT;
      return estParagraphe(element) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
    },
  });
  let longueur = 0;
  const morceaux: string[] = [];
  for (let paragraphe = paragraphes.nextNode(); paragraphe; paragraphe = paragraphes.nextNode()) {
    const contenu = document.createTreeWalker(paragraphe, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(nœud) {
        if (nœud.nodeType === Node.TEXT_NODE) return estWord ? NodeFilter.FILTER_SKIP : NodeFilter.FILTER_ACCEPT;
        const element = nœud as Element;
        if (ignorer(element) || estParagraphe(element)) return NodeFilter.FILTER_REJECT;
        return element.namespaceURI === espace ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      },
    });
    const fragments: string[] = [];
    for (let nœud = contenu.nextNode(); nœud; nœud = contenu.nextNode()) {
      const element = nœud as Element;
      let fragment = '';
      if (nœud.nodeType === Node.TEXT_NODE) fragment = (nœud.nodeValue ?? '').replace(/[ \t\r\n]+/g, ' ');
      else if (estWord && element.localName === 't') fragment = element.textContent ?? '';
      else if (['tab', 'ptab'].includes(element.localName)) fragment = '\t';
      else if (['br', 'cr', 'line-break'].includes(element.localName)) fragment = '\n';
      else if (!estWord && element.localName === 's') {
        const nombre = Number(element.getAttributeNS(TEXTE_ODT, 'c') ?? 1);
        if (nombre > PLAFOND_XML - longueur) throw new DocumentTropGrand();
        if (Number.isInteger(nombre) && nombre > 0) fragment = ' '.repeat(nombre);
      }
      longueur += fragment.length;
      if (longueur > PLAFOND_XML) throw new DocumentTropGrand();
      if (fragment) fragments.push(fragment);
    }
    const texte = fragments.join('').trim();
    if (texte) morceaux.push(texte);
  }

  if (!morceaux.length) throw new Error(t("Ce document {0} ne contient pas de texte lisible.", nom));
  return morceaux.join('\n\n');
};
