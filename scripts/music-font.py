"""Cut the Bravura music font down to the symbols in the unicode-range of music.css.

Run it from the repository root, after `bun install`:

    uv run --with fonttools --with brotli scripts/music-font.py

Bravura's licence reserves its name, so the smaller font is called Utantill Music.
"""

import re
from pathlib import Path

from fontTools import subset

SOURCE = Path("apps/web/node_modules/@fontsource/bravura/files/bravura-latin-400-normal.woff2")
FOLDER = Path("apps/web/src/shared/music")
TARGET = FOLDER / "music.woff2"

symbols = []
for first, last in re.findall(r"U\+(\w+)(?:-(\w+))?", (FOLDER / "music.css").read_text()):
    symbols += range(int(first, 16), int(last or first, 16) + 1)

# The names kept are the copyright, the font's own names and the licence.
options = subset.Options(flavor="woff2", layout_features=[], desubroutinize=True, name_IDs=[0, 1, 2, 3, 4, 5, 6, 13, 14])
font = subset.load_font(str(SOURCE), options)
subsetter = subset.Subsetter(options)
subsetter.populate(unicodes=symbols)
subsetter.subset(font)

missing = set(symbols) - set(font.getBestCmap())
if missing:
    raise SystemExit(f"Bravura lacks {[hex(symbol) for symbol in missing]}")

for name_id, name in {1: "Utantill Music", 3: "Utantill Music", 4: "Utantill Music", 6: "UtantillMusic"}.items():
    font["name"].setName(name, name_id, 3, 1, 0x409)
    font["name"].setName(name, name_id, 1, 0, 0)
cff = font["CFF "].cff
cff.fontNames = ["UtantillMusic"]
cff.topDictIndex[0].FamilyName = cff.topDictIndex[0].FullName = "Utantill Music"

subset.save_font(font, str(TARGET), options)
print(f"{TARGET}: {TARGET.stat().st_size} bytes")
