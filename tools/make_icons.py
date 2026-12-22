#!/usr/bin/env python3
"""Draw the Baton app icons (a baton passing to a runner: ink tile, paper baton, orange dot).

  python3 tools/make_icons.py

Writes icons/icon.svg and the PNG sizes the manifest and iOS ask for.
Only Pillow is needed; the app itself needs nothing.
"""
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
ICONS = ROOT / "icons"
INK = (26, 34, 48, 255)
PAPER = (244, 239, 228, 255)
ORANGE = (226, 98, 42, 255)

SVG = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
  <rect width="24" height="24" rx="6.4" fill="#1a2230"/>
  <path d="M6.4 17.6L15.2 8.8" stroke="#f4efe4" stroke-width="2.9" stroke-linecap="round"/>
  <circle cx="17.5" cy="6.5" r="2.25" fill="#e2622a"/>
</svg>
"""


def render(size: int, maskable: bool = False) -> Image.Image:
    s = 4
    w = size * s
    img = Image.new("RGBA", (w, w), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    if maskable:
        d.rectangle([0, 0, w, w], fill=INK)
        pad = 0.27
    else:
        d.rounded_rectangle([0, 0, w - 1, w - 1], radius=int(w * 0.215), fill=INK)
        pad = 0.16

    def p(x: float, y: float) -> tuple[int, int]:
        return (int(w * pad + (w - 2 * w * pad) * x), int(w * pad + (w - 2 * w * pad) * y))

    # Baton from lower-left to upper-right, round caps.
    a = p(0.10, 0.90)
    b = p(0.66, 0.34)
    width = int(w * (0.175 if maskable else 0.16))
    d.line([a, b], fill=PAPER, width=width)
    for pt in (a, b):
        r = width // 2
        d.ellipse([pt[0] - r, pt[1] - r, pt[0] + r, pt[1] + r], fill=PAPER)

    # The orange end of the baton, handed to the next shift.
    c = p(0.90, 0.10)
    r = int(w * (0.095 if maskable else 0.085))
    d.ellipse([c[0] - r, c[1] - r, c[0] + r, c[1] + r], fill=ORANGE)

    return img.resize((size, size), Image.LANCZOS)


def main() -> None:
    ICONS.mkdir(parents=True, exist_ok=True)
    (ICONS / "icon.svg").write_text(SVG, encoding="utf-8")
    for size in (180, 192, 512):
        render(size).save(ICONS / f"icon-{size}.png")
    render(512, maskable=True).save(ICONS / "icon-maskable-512.png")
    print("icons written:", sorted(p.name for p in ICONS.iterdir()))


if __name__ == "__main__":
    main()
