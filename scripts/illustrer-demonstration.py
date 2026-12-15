"""
Illustre le projet de demonstration.

POURQUOI CE SCRIPT EXISTE
-------------------------
`public/demonstration.json` vient d'un projet d'atelier dont les images etaient
des gabarits de mise en page : des silhouettes grises portant la mention FACE.
La demonstration montrait donc a chaque visiteur que CharacGen fabrique des
bonshommes gris, c'est a dire l'inverse de ce qu'elle cherche a prouver.

Ce script demande les vraies illustrations, une fois, et les ecrit dans le
fichier. La demonstration elle-meme ne genere jamais rien, elle rejoue ce
fichier : c'est la difference entre une depense unique et une depense a chaque
visiteur.

CE QU'IL COUTE
--------------
Dix-huit images au debit du quota Gemini du site, qui est commun a tout le
reste. Il ne se relance donc pas par curiosite. Le cache existe exactement pour
cela : une image deja obtenue n'est jamais redemandee.

COMMENT IL PARLE A GEMINI
-------------------------
Par l'Edge Function `/api/gemini` du site en ligne, la meme que l'application,
avec les memes arguments et donc les memes prompts. La cle API n'est nulle part
sur cette machine, et les images sortent du vrai chemin de fabrication. Une
image obtenue autrement mentirait sur ce que l'outil produit.

USAGE
-----
    python scripts/illustrer-demonstration.py            # genere ce qui manque
    python scripts/illustrer-demonstration.py --compacter-seulement
    python scripts/illustrer-demonstration.py --site https://autre.netlify.app

Prerequis : Python 3 et Pillow (`pip install Pillow`). Ce script n'est jamais
appele par la construction du site, c'est un outil d'entretien.
"""

import argparse
import base64
import hashlib
import io
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

try:
    from PIL import Image
except ImportError:
    sys.exit("Pillow est requis : pip install Pillow")

RACINE = Path(__file__).resolve().parent.parent
FICHIER = RACINE / "public" / "demonstration.json"
CACHE = Path(__file__).resolve().parent / ".images-demonstration"
DOSSIER_IMAGES = FICHIER.parent / "images-demonstration"

SITE_PAR_DEFAUT = "https://characgen-ai-deploy.netlify.app"

FAMILLES = ("characters", "environments", "scenes")

# 1K et non 2K, qui est la resolution enregistree dans le projet. Le fichier est
# telecharge en entier avant que la demonstration demarre : chaque octet est une
# seconde d'ecran d'attente pour quelqu'un qui ne sait pas encore ce qu'il
# attend. Ces planches sont vues en vignette et en pleine page, jamais imprimees.
RESOLUTION = "1K"

# Les memes proportions que l'application depuis le format unique 16 x 24 :
# decors et scenes en 2:3, vertical comme la page du livre (RATIO_ILLUSTRATION
# dans services/formats.ts), et planches de personnage en 3:2, parce que les
# trois vues cote a cote ont besoin de largeur (RATIO_PLANCHE dans App.tsx).
# Une image dans une autre proportion deborde de son cadre : c'est ce qui
# cassait la couverture et le storyboard de la demonstration.
RATIO_PLANCHE = "3:2"
RATIO_ILLUSTRATION = "2:3"

# Recompression. Ce que Google renvoie est deja du JPEG, mais genereusement
# encode : le reencoder a cette largeur divise le poids par plusieurs fois sans
# difference visible a la taille ou ces images sont regardees.
LARGEUR_MAX = 1024
QUALITE = 74

DELAI_ENTRE_APPELS = 1.5  # le frein anti-abus du site est a 30 requetes par minute
ESSAIS = 3


def appeler(site, fn, args, essais=ESSAIS):
    """Un appel a l'Edge Function, avec les memes arguments que l'application."""
    corps = json.dumps({"fn": fn, "args": args}).encode("utf-8")
    cle = os.environ.get("CHARACGEN_DEMO_GEMINI_KEY")
    if not cle:
        raise RuntimeError("Configurez CHARACGEN_DEMO_GEMINI_KEY pour générer les images.")
    entetes = {"Content-Type": "application/json", "Origin": site,
               "Authorization": "Gemini " + cle, "X-CharacGen-Paid": "1"}
    derniere = None
    for essai in range(1, essais + 1):
        requete = urllib.request.Request(
            site + "/api/gemini",
            data=corps,
            headers=entetes,
            method="POST",
        )
        try:
            with urllib.request.urlopen(requete, timeout=240) as reponse:
                charge = json.loads(reponse.read().decode("utf-8"))
            if "error" in charge:
                raise RuntimeError(charge["error"])
            resultat = charge["result"]
            if isinstance(resultat, str):
                return resultat
            # Après remise du travail, réutiliser son identifiant jusqu'à l'état final.
            return attendre_illustration(site, resultat["travailImage"], entetes)
        except urllib.error.HTTPError as e:
            try:
                detail = json.loads(e.read().decode("utf-8")).get("error", "")
            except Exception:  # noqa: BLE001
                detail = ""
            derniere = RuntimeError(detail or str(e))
            print("      essai " + str(essai) + " sur " + str(essais) + " : " + (detail or str(e)))
        except Exception as e:  # noqa: BLE001
            derniere = e
            print("      essai " + str(essai) + " sur " + str(essais) + " : " + str(e))
        if essai < essais:
            time.sleep(5 * essai)
    raise RuntimeError(fn + " : " + str(derniere))

def attendre_illustration(site, identifiant, entetes):
    requete = urllib.request.Request(
        site + "/.netlify/functions/openai-image-background", data=json.dumps({"jobId": identifiant}).encode(),
        headers=entetes, method="POST",
    )
    with urllib.request.urlopen(requete, timeout=30):
        pass
    fin = time.monotonic() + 16 * 60
    while time.monotonic() < fin:
        time.sleep(5)
        with urllib.request.urlopen(site + "/.netlify/functions/analyse-statut?id=" + identifiant, timeout=30) as reponse:
            etat = json.load(reponse)
        if etat["etat"] == "termine":
            return etat["resultat"]
        if etat["etat"] == "erreur":
            raise RuntimeError(etat["message"])
    raise RuntimeError("Le suivi de la génération a expiré.")

def publier_image(element, mime, octets):
    extension = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}[mime]
    nom = hashlib.sha256(octets).hexdigest()[:20] + "." + extension
    DOSSIER_IMAGES.mkdir(exist_ok=True)
    (DOSSIER_IMAGES / nom).write_bytes(octets)
    element.pop("imageUrl", None)
    element["fichierImage"] = nom


def decouper(data_url):
    """Separe le type MIME des octets d'une adresse `data:`."""
    trouve = re.match(r"^data:(image/[a-z+]+);base64,(.*)$", data_url or "", re.S)
    if not trouve:
        raise RuntimeError("Le serveur n'a pas renvoye d'image.")
    return trouve.group(1), base64.b64decode(trouve.group(2))


def compacter(octets):
    """Reduit une image a sa largeur d'affichage et la reencode en JPEG."""
    image = Image.open(io.BytesIO(octets))
    if image.mode != "RGB":
        image = image.convert("RGB")
    if image.width > LARGEUR_MAX:
        hauteur = round(image.height * LARGEUR_MAX / image.width)
        image = image.resize((LARGEUR_MAX, hauteur), Image.LANCZOS)
    tampon = io.BytesIO()
    image.save(tampon, format="JPEG", quality=QUALITE, optimize=True, progressive=True)
    return tampon.getvalue()


def en_data_url(octets):
    return "data:image/jpeg;base64," + base64.b64encode(octets).decode("ascii")


def chemin_cache(famille, element):
    return CACHE / (famille + "-" + element["id"] + ".bin")


def nom_de(element):
    return element.get("name") or element.get("title") or element["id"]


def obtenir(famille, element, fabriquer):
    """Rend les octets bruts de l'image, depuis le cache si elle existe deja.

    Le cache n'est pas une optimisation, c'est une protection : chaque fichier
    absent est une image a repayer. Une coupure de reseau au quinzieme appel ne
    doit pas redemander les quatorze premiers.
    """
    cible = chemin_cache(famille, element)
    if cible.exists():
        print("   deja la : " + nom_de(element))
        return cible.read_bytes()

    print("   generation : " + nom_de(element))
    debut = time.time()
    _, octets = decouper(fabriquer())
    CACHE.mkdir(exist_ok=True)
    cible.write_bytes(octets)
    print("      %.0f ko en %.0f s" % (len(octets) / 1024, time.time() - debut))
    time.sleep(DELAI_ENTRE_APPELS)
    return octets


def main():
    analyseur = argparse.ArgumentParser(description="Illustre le projet de demonstration.")
    analyseur.add_argument("--site", default=SITE_PAR_DEFAUT)
    analyseur.add_argument("--separer-images", action="store_true", help="extrait les images sans les régénérer")
    analyseur.add_argument(
        "--compacter-seulement",
        action="store_true",
        help="reecrit le fichier depuis le cache, sans rien demander a Gemini",
    )
    options = analyseur.parse_args()

    donnees = json.loads(FICHIER.read_text(encoding="utf-8"))
    projet = donnees["project"]
    if options.separer_images:
        for famille in FAMILLES:
            for element in projet[famille]:
                if element.get("imageUrl"):
                    publier_image(element, *decouper(element["imageUrl"]))
        FICHIER.write_text(json.dumps(donnees, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        return
    style = projet["stylePrompt"]
    config_planche = {"resolution": RESOLUTION, "aspectRatio": RATIO_PLANCHE}
    config = {"resolution": RESOLUTION, "aspectRatio": RATIO_ILLUSTRATION}
    site = options.site.rstrip("/")

    if options.compacter_seulement:
        absents = [
            famille + "/" + nom_de(element)
            for famille in FAMILLES
            for element in projet[famille]
            if not chemin_cache(famille, element).exists()
        ]
        if absents:
            sys.exit("Le cache est incomplet : " + ", ".join(absents))

    def image_de(famille, element, fabriquer):
        if options.compacter_seulement:
            return chemin_cache(famille, element).read_bytes()
        return obtenir(famille, element, fabriquer)

    bruts = {}

    # --- Les personnages -----------------------------------------------------
    # Ils passent en premier parce que les scenes reprennent leurs planches en
    # reference : sans elles, le modele reinvente un visage a chaque plan.
    print("Personnages")
    for perso in projet["characters"]:
        bruts[("characters", perso["id"])] = image_de(
            "characters",
            perso,
            lambda p=perso: appeler(site, "generateCharacterImage", [p, style, config_planche]),
        )

    # Les references envoyees aux scenes sont les images telles que Google les a
    # rendues, pas les versions compactees : la ressemblance se joue sur des
    # details que la recompression efface.
    references_personnages = [
        dict(p, imageUrl=en_data_url(bruts[("characters", p["id"])]), status="completed")
        for p in projet["characters"]
    ]

    print("Decors")
    for decor in projet["environments"]:
        bruts[("environments", decor["id"])] = image_de(
            "environments",
            decor,
            lambda d=decor: appeler(site, "generateEnvironmentImage", [d, style, config]),
        )

    references_decors = [
        dict(d, imageUrl=en_data_url(bruts[("environments", d["id"])]), status="completed")
        for d in projet["environments"]
    ]

    print("Scenes")
    for scene in projet["scenes"]:
        bruts[("scenes", scene["id"])] = image_de(
            "scenes",
            scene,
            lambda s=scene: appeler(
                site,
                "generateSceneImage",
                [s, style, references_personnages, references_decors, config],
            ),
        )

    # --- Reecriture du fichier ----------------------------------------------
    print("")
    print("Compactage")
    total = 0
    for famille in FAMILLES:
        for element in projet[famille]:
            compacte = compacter(bruts[(famille, element["id"])])
            total += len(compacte)
            publier_image(element, "image/jpeg", compacte)
            element["status"] = "completed"
            print("   %-40s %6.0f ko" % (nom_de(element)[:40], len(compacte) / 1024))

    FICHIER.write_text(
        json.dumps(donnees, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    print("")
    print("Images : %.2f Mo" % (total / 1024 / 1024))
    print("public/demonstration.json : %.2f Mo" % (FICHIER.stat().st_size / 1024 / 1024))


if __name__ == "__main__":
    main()
