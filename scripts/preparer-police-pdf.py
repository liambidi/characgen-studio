"""Reconstruit la police PDF à partir du paquet Literata installé avec npm ci."""
from pathlib import Path
from tempfile import TemporaryDirectory
from shutil import copyfile

from fontTools.merge import Merger
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parents[1]
PACKAGE = ROOT / "node_modules" / "@fontsource-variable" / "literata"
DESTINATION = ROOT / "public" / "polices"
COUVERTURE = ("latin", "latin-ext", "greek", "greek-ext", "cyrillic", "cyrillic-ext", "vietnamese")


def ajouter_fleche_droite(police):
    code = 0x2192
    if code in police.getBestCmap():
        return

    # Literata ne contient pas cette flèche. Le contour reprend les 1 000 unités
    # de la police, avec le trait centré à mi-hauteur des minuscules.
    nom = "uni2192"
    plume = TTGlyphPen(None)
    plume.moveTo((77, 273))
    for point in ((560, 273), (421, 412), (460, 451), (663, 250), (460, 49), (421, 88), (560, 227), (77, 227)):
        plume.lineTo(point)
    plume.closePath()
    police.setGlyphOrder([*police.getGlyphOrder(), nom])
    police["glyf"][nom] = plume.glyph()
    police["hmtx"][nom] = (740, 77)
    if "vmtx" in police:
        avance, marge = police["vmtx"]["equal"]
        police["vmtx"][nom] = (avance, marge + police["glyf"]["equal"].yMax - 451)
    for table in police["cmap"].tables:
        if table.isUnicode():
            table.cmap[code] = nom


with TemporaryDirectory() as temporaire:
    entrees = []
    for zone in COUVERTURE:
        police = TTFont(PACKAGE / "files" / f"literata-{zone}-wght-normal.woff2")
        statique = instantiateVariableFont(police, {"wght": 400}, inplace=True)
        statique.flavor = None
        # jsPDF utilise les contours, les métriques et la table Unicode.
        for table in ("GSUB", "GPOS", "GDEF", "STAT", "DSIG", "MATH"):
            if table in statique:
                del statique[table]
        chemin = Path(temporaire) / f"{zone}.ttf"
        statique.save(chemin)
        entrees.append(chemin)

    police = Merger().merge(entrees)
    police.recalcTimestamp = False
    ajouter_fleche_droite(police)
    for entree in police["name"].names:
        renommages = {1: "CharacGen Lecture", 4: "CharacGen Lecture Regular", 6: "CharacGenLecture-Regular",
                     16: "CharacGen Lecture"}
        if entree.nameID in renommages:
            entree.string = renommages[entree.nameID]
    DESTINATION.mkdir(parents=True, exist_ok=True)
    police.save(DESTINATION / "characgen-lecture.ttf")
    copyfile(PACKAGE / "LICENSE", DESTINATION / "literata-OFL.txt")
