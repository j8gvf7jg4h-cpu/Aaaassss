#!/usr/bin/env python3
"""Compose the 1280x720 Devpost thumbnail from a real screenshot of the app.

  python3 tools/make_thumbnail.py

Left: the handover card as captured on a 375x812 phone by tools/verify_ui.py.
Right: the name, the one line, and three facts. Needs Pillow; find a sans font
from the usual places (or pass FONT_BOLD / FONT_REGULAR env vars).
"""
from __future__ import annotations

import os
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "deliverables" / "thumbnail_1280x720.png"
PHONE = ROOT / "deliverables" / "11_handover_card_new.png"
ICON = ROOT / "icons" / "icon-192.png"

BG = (22, 32, 43)
INK = (244, 239, 228)
MUTED = (169, 180, 184)
ORANGE = (255, 178, 122)
LINE = (52, 66, 80)

FONT_CANDIDATES_BOLD = [
    os.environ.get("FONT_BOLD", ""),
    "/workspace/.local/share/fonts/Roboto-Bold.ttf",
    "/usr/share/fonts/truetype/roboto/unhinted/RobotoTTF/Roboto-Bold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
    "C:/Windows/Fonts/arialbd.ttf",
]
FONT_CANDIDATES_REGULAR = [
    os.environ.get("FONT_REGULAR", ""),
    "/workspace/.local/share/fonts/Roboto-Regular.ttf",
    "/usr/share/fonts/truetype/roboto/unhinted/RobotoTTF/Roboto-Regular.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
    "/System/Library/Fonts/Supplemental/Arial.ttf",
    "C:/Windows/Fonts/arial.ttf",
]


def font(candidates: list[str], size: int) -> ImageFont.FreeTypeFont:
    for path in candidates:
        if path and Path(path).exists():
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def rounded_phone(path: Path, height: int, radius: int) -> Image.Image:
    img = Image.open(path).convert("RGB")
    width = round(img.width * height / img.height)
    img = img.resize((width, height), Image.LANCZOS)
    mask = Image.new("L", (width, height), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, width - 1, height - 1], radius=radius, fill=255)
    out = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    out.paste(img, (0, 0), mask)
    return out


def main() -> None:
    w, h = 1280, 720
    img = Image.new("RGB", (w, h), BG)
    d = ImageDraw.Draw(img)

    # soft vertical shade on the right for depth
    for y in range(h):
        t = y / h
        col = tuple(int(BG[i] + (10 - i * 1.5) * t) for i in range(3))
        d.line([(0, y), (w, y)], fill=col[:3])

    # phone on the left
    ph = rounded_phone(PHONE, 672, 40)
    px, py = 86, 24
    ring = Image.new("RGBA", (ph.width + 20, ph.height + 20), (0, 0, 0, 0))
    ImageDraw.Draw(ring).rounded_rectangle([0, 0, ring.width - 1, ring.height - 1], radius=50, fill=(12, 18, 25, 255))
    img.paste(ring, (px - 10, py - 10), ring)
    img.paste(ph, (px, py), ph)

    # brand row
    x = 500
    icon = Image.open(ICON).convert("RGBA").resize((64, 64), Image.LANCZOS)
    img.paste(icon, (x, 92), icon)
    d.text((x + 80, 104), "Baton", font=font(FONT_CANDIDATES_BOLD, 38), fill=INK)

    # headline
    f_head = font(FONT_CANDIDATES_BOLD, 62)
    d.text((x, 196), "The shift handover,", font=f_head, fill=INK)
    d.text((x, 268), "in twenty seconds.", font=f_head, fill=ORANGE)

    # one-liner
    f_lede = font(FONT_CANDIDATES_REGULAR, 25)
    lines = [
        "A mobile-first round log that turns a",
        "facility walk-around into one screen the",
        "next shift actually reads.",
    ]
    y = 372
    for ln in lines:
        d.text((x, y), ln, font=f_lede, fill=(214, 220, 216))
        y += 36

    # three facts
    f_fact = font(FONT_CANDIDATES_BOLD, 24)
    facts = ["Open items carry across shifts", "Share as text, or show it full screen", "Works offline · no account · WCAG AA"]
    y = 512
    d.line([(x, y - 22), (w - 74, y - 22)], fill=LINE, width=2)
    for fact in facts:
        d.ellipse([x, y + 9, x + 12, y + 21], fill=ORANGE)
        d.text((x + 26, y), fact, font=f_fact, fill=INK)
        y += 46

    OUT.parent.mkdir(exist_ok=True)
    img.save(OUT)
    print("wrote", OUT, OUT.stat().st_size, "bytes")


if __name__ == "__main__":
    main()
