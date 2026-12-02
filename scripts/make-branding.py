"""Génère toutes les images de marque de Sol à partir du dessin du logo.

Usage : python3 scripts/make-branding.py
Écrit dans branding/sol/ (même arborescence que browser/branding/unofficial),
que prepare.sh copie par-dessus browser/branding/sol. Les fichiers générés sont
versionnés : la compilation n'a pas besoin de Pillow.
"""
import math
import os
import sys

from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "branding", "sol")

BLACK = (11, 9, 8)
GOLD = "#f6c453"
FIRE = "#e5502a"


def hexc(h):
    return tuple(int(h[i : i + 2], 16) for i in (1, 3, 5))


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def ramp(stops, t):
    for (t0, c0), (t1, c1) in zip(stops, stops[1:]):
        if t <= t1:
            return lerp(hexc(c0), hexc(c1), (t - t0) / (t1 - t0) if t1 > t0 else 0)
    return hexc(stops[-1][1])


def logo(size, simple=False, private=False):
    """Soleil éclipsé. `simple` : moins de rayons, plus épais, pour 16-32 px."""
    S = 1024 if size > 64 else 512
    c, k = S / 2, S / 512
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))

    mask = Image.new("L", (S, S), 0)
    d = ImageDraw.Draw(mask)
    n = 8 if simple else 12
    for i in range(n):
        a = 2 * math.pi * i / n - math.pi / 2
        long_ = i % 2 == 0
        if simple:
            r0, r1, w = 150 * k, (250 if long_ else 225) * k, 0.24
        else:
            r0, r1 = 150 * k, (238 if long_ else 205) * k
            w = 0.13 if long_ else 0.10
        d.polygon(
            [
                (c + r0 * math.cos(a - w), c + r0 * math.sin(a - w)),
                (c + r1 * math.cos(a), c + r1 * math.sin(a)),
                (c + r0 * math.cos(a + w), c + r0 * math.sin(a + w)),
            ],
            fill=255,
        )
    ray_stops = [(0, "#b9a6ff"), (1, "#6b3fd6")] if private else [(0, GOLD), (1, FIRE)]
    grad = Image.new("RGB", (1, S))
    for y in range(S):
        grad.putpixel((0, y), ramp(ray_stops, y / S))
    img.paste(grad.resize((S, S)), (0, 0), mask)

    d = ImageDraw.Draw(img)
    r = (156 if simple else 148) * k
    d.ellipse((c - r, c - r, c + r, c + r), fill=BLACK + (255,))

    r = (132 if simple else 126) * k
    cx, cy, R = c, c - 0.025 * S, r * 1.1
    if private:
        stops = [(0, "#efe9ff"), (0.4, "#b9a6ff"), (0.8, "#7a4fe0"), (1, "#4a2a9e")]
    else:
        stops = [(0, "#fff1c4"), (0.35, "#f2c04e"), (0.75, "#e8762b"), (1, "#c2301c")]
    core = Image.new("RGB", (S, S))
    px = core.load()
    for y in range(int(c - r) - 2, int(c + r) + 2):
        for x in range(int(c - r) - 2, int(c + r) + 2):
            px[x, y] = ramp(stops, min(1, math.hypot(x - cx, y - cy) / R))
    m = Image.new("L", (S, S), 0)
    ImageDraw.Draw(m).ellipse((c - r, c - r, c + r, c + r), fill=255)
    img.paste(core, (0, 0), m)

    ex, ey, er = c + 34 * k, c - 30 * k, (78 if simple else 84) * k
    d.ellipse((ex - er, ey - er, ex + er, ey + er), fill=BLACK + (255,))
    return img.resize((size, size), Image.LANCZOS)


_cache = {}


def icon(size, private=False):
    key = (size, private)
    if key not in _cache:
        _cache[key] = logo(size, simple=size <= 32, private=private)
    return _cache[key]


def save(rel, im, **kw):
    path = os.path.join(OUT, rel)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    im.save(path, **kw)


def ico(rel, sizes, private=False):
    big = max(sizes)
    imgs = [icon(s, private) for s in sizes]
    save(rel, icon(big, private), format="ICO", sizes=[(s, s) for s in sizes],
         append_images=[i for i in imgs if i.size[0] != big])


def plate(w, h, logo_size, pos, bg=BLACK, fire=False):
    """Fond noir (dégradé feu en bas si `fire`) avec le logo."""
    im = Image.new("RGB", (w, h), bg)
    if fire:
        px = im.load()
        for y in range(h):
            t = max(0.0, (y / h - 0.55) / 0.45)
            col = lerp(BLACK, hexc("#7a2410"), t ** 1.6)
            for x in range(w):
                px[x, y] = col
    lg = icon(logo_size)
    im.paste(lg, pos, lg)
    return im


def font(size):
    for f in ("DejaVuSans-Bold.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"):
        try:
            return ImageFont.truetype(f, size)
        except OSError:
            pass
    return ImageFont.load_default()


WORDMARK = """<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">
  <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#f6c453"/><stop offset="1" stop-color="#e5502a"/>
  </linearGradient></defs>
  <text x="0" y="{y}" fill="url(#g)" font-family="system-ui, 'Segoe UI', sans-serif"
        font-weight="700" font-size="{fs}" letter-spacing="1">Sol Browser</text>
</svg>
"""


def main():
    for s in (16, 22, 24, 32, 48, 64, 128, 256):
        save(f"default{s}.png", icon(s))
    ico("firefox.ico", [16, 32, 48, 256])
    ico("firefox64.ico", [16, 32, 48, 64])
    ico("document.ico", [16, 32, 48, 256])
    ico("newtab.ico", [16, 32])
    ico("newwindow.ico", [16, 32])
    ico("pbmode.ico", [16, 32, 48, 256], private=True)

    for name, s in (("70", 142), ("150", 300)):
        save(f"VisualElements_{name}.png", icon(s))
        save(f"PrivateBrowsing_{name}.png", icon(s, private=True))

    save("content/about-logo.png", icon(192))
    save("content/about-logo@2x.png", icon(384))
    save("content/about-logo-private.png", icon(192, private=True))
    save("content/about-logo-private@2x.png", icon(384, private=True))
    save("content/about.png", plate(300, 236, 180, (60, 28)))

    msix = {
        "Document44x44.png": (44, 44),
        "LargeTile.scale-200.png": (620, 620),
        "MedTile.scale-200.png": (300, 300),
        "SmallTile.scale-200.png": (142, 142),
        "Square150x150Logo.scale-200.png": (300, 300),
        "Square44x44Logo.altform-lightunplated_targetsize-256.png": (256, 256),
        "Square44x44Logo.altform-unplated_targetsize-256.png": (256, 256),
        "Square44x44Logo.scale-200.png": (88, 88),
        "Square44x44Logo.targetsize-256.png": (256, 256),
        "StoreLogo.scale-200.png": (100, 100),
    }
    for name, (w, h) in msix.items():
        save(f"msix/Assets/{name}", icon(w))
    wide = Image.new("RGBA", (620, 300), (0, 0, 0, 0))
    wide.paste(icon(260), (180, 20), icon(260))
    save("msix/Assets/Wide310x150Logo.scale-200.png", wide)

    # Installateur NSIS : en-tête 150x57 et bandeau 164x314, en BMP 24 bits.
    head = plate(150, 57, 49, (97, 4))
    save("wizHeader.bmp", head)
    save("wizHeaderRTL.bmp", head.transpose(Image.FLIP_LEFT_RIGHT))
    wm = plate(164, 314, 124, (20, 40), fire=True)
    d = ImageDraw.Draw(wm)
    f = font(20)
    tw = d.textlength("Sol Browser", font=f)
    d.text(((164 - tw) / 2, 190), "Sol Browser", font=f, fill=hexc(GOLD))
    save("wizWatermark.bmp", wm)

    for rel, (w, h, fs) in {
        "content/about-wordmark.svg": (300, 52, 44),
        "content/firefox-wordmark.svg": (300, 52, 44),
    }.items():
        path = os.path.join(OUT, rel)
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(WORDMARK.format(w=w, h=h, y=int(fs * 0.9), fs=fs))

    with open(os.path.join(ROOT, "branding", "art", "sol-logo.svg"), "rb") as src, \
         open(os.path.join(OUT, "content", "about-logo.svg"), "wb") as dst:
        dst.write(src.read())

    with open(os.path.join(OUT, "content", "aboutDialog.css"), "w", encoding="utf-8") as fh:
        fh.write("""/* Fenêtre « À propos » de Sol : noir, or et feu. */
#aboutDialogContainer {
  background-color: #0b0908;
  background-image: linear-gradient(to top, rgba(122, 36, 16, 0.55), transparent 60%);
  color: #f3e6cf;
  color-scheme: dark;
}

#bottomBox {
  background-color: rgba(11, 9, 8, 0.6);
  padding: 15px 10px;
}

#rightBox {
  background-size: auto 44px;
  margin-inline: 30px;
  padding-top: 64px;
}

#aboutDialogContainer a {
  color: #f6c453;
}
""")

    with open(os.path.join(OUT, "firefox.VisualElementsManifest.xml"), "w", encoding="utf-8") as fh:
        fh.write("""<Application xmlns:xsi='http://www.w3.org/2001/XMLSchema-instance'>
  <VisualElements
      ShowNameOnSquare150x150Logo='on'
      Square150x150Logo='browser\\VisualElements\\VisualElements_150.png'
      Square70x70Logo='browser\\VisualElements\\VisualElements_70.png'
      ForegroundText='light'
      BackgroundColor='#0b0908'/>
</Application>
""")
    print("Images écrites dans", OUT)


if __name__ == "__main__":
    sys.exit(main())
