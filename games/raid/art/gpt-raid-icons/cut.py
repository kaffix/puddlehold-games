#!/usr/bin/env python3
"""Cuts the ChatGPT icon and upgrade-effect sheets (raw/) into game files.

    python3 art/gpt-raid-icons/cut.py

Icons: one item per cell of a 3x3 grid, trimmed, centred on a square and scaled down
(Lanczos, never up) to 128 px -> src/assets/icons/<item id>.webp, full size in hd/.
Effects: 5x5 grid, one row per effect, 5 frames -> src/assets/combat/fx_up_<name>.png
(one strip of 5 frames, 96x64 each). The faint alpha haze ChatGPT leaves is cleared.
"""
from pathlib import Path
from PIL import Image
import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
ICONS = ROOT / "src/assets/icons"
COMBAT = ROOT / "src/assets/combat"

SHEETS = {
    "icons_a.png": ["weapon.sword.short", "weapon.axe.hand", "weapon.hammer.war", "weapon.dagger.twin", "weapon.spear.long",
                    "weapon.scythe.field", "weapon.sword.vogt", "weapon.hammer.millstone", "weapon.sword.scimitar"],
    "icons_b.png": ["weapon.dagger.jambiya", "weapon.sword.corsair", "weapon.dagger.lamp", "weapon.sword.katana", "weapon.spear.naginata",
                    "weapon.hammer.kanabo", "weapon.spear.benkei", "weapon.sword.moon", "ranged.bow.hunting"],
    "icons_c.png": ["ranged.bow.short", "ranged.crossbow.heavy", "ranged.bow.puddle", "ranged.bow.composite", "ranged.bow.lamp",
                    "ranged.bow.yumi", "armor.leather", "armor.chain", "armor.plate"],
    "icons_d.png": ["armor.robe", "armor.cloak", "armor.usurper", "armor.turban", "armor.croc", "armor.vizier",
                    "armor.samurai", "armor.kitsune", "armor.shogun"],
}
FX_ROWS = ["spark", "glint", "fire", "ice", "bolt"]


def clean(im: Image.Image) -> Image.Image:
    a = np.array(im.convert("RGBA"))
    a[a[..., 3] <= 8] = 0
    return Image.fromarray(a)


def trim(im: Image.Image) -> Image.Image:
    a = np.array(im)[..., 3]
    ys, xs = np.nonzero(a > 40)
    return im.crop((xs.min(), ys.min(), xs.max() + 1, ys.max() + 1))


def icons():
    ICONS.mkdir(parents=True, exist_ok=True)
    for sheet, ids in SHEETS.items():
        im = clean(Image.open(HERE / "raw" / sheet))
        cw, ch = im.width / 3, im.height / 3
        for i, item in enumerate(ids):
            x, y = i % 3, i // 3
            cell = trim(im.crop((round(x * cw), round(y * ch), round((x + 1) * cw), round((y + 1) * ch))))
            side = int(max(cell.size) * 1.08)
            sq = Image.new("RGBA", (side, side))
            sq.paste(cell, ((side - cell.width) // 2, (side - cell.height) // 2))
            sq.save(HERE / "hd" / f"{item}.png")
            sq.resize((128, 128), Image.LANCZOS).save(ICONS / f"{item}.webp", quality=90, method=6)


def effects():
    im = clean(Image.open(HERE / "raw" / "fx_upgrade.png"))
    cw, ch = im.width / 5, im.height / 5
    for r, name in enumerate(FX_ROWS):
        strip = Image.new("RGBA", (96 * 5, 64))
        for f in range(5):
            cell = im.crop((round(f * cw), round(r * ch), round((f + 1) * cw), round((r + 1) * ch)))
            strip.paste(cell.resize((96, 64), Image.LANCZOS), (f * 96, 0))
        strip.save(COMBAT / f"fx_up_{name}.png", optimize=True)


if __name__ == "__main__":
    icons()
    effects()
