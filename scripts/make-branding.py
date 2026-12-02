"""Génère toutes les images de marque de Sol à partir du logo flamme (branding/art/logo-flamme-source.png, fond vert détouré).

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


SOURCE = os.path.join(ROOT, "branding", "art", "logo-flamme-source.png")
KEYED = os.path.join(ROOT, "branding", "art", "sol-logo.png")
GREEN = (2.0, 249.0, 2.0)
_master = {}


def keyed_master():
    """Flamme détourée : le fond vert (chroma key) devient transparent, bords sans halo vert."""
    if "img" in _master:
        return _master["img"]
    import numpy as np

    rgb = np.asarray(Image.open(SOURCE).convert("RGB")).astype(float)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    excess = g - np.maximum(r, b)
    alpha = 1.0 - np.clip((excess - 30.0) / 190.0, 0.0, 1.0)
    # Démélange : retire la part de vert dans les pixels de bord.
    a = np.maximum(alpha, 1e-3)[..., None]
    fg = (rgb - (1.0 - alpha)[..., None] * np.array(GREEN)) / a
    fg = np.clip(fg, 0, 255)
    fg[..., 1] = np.minimum(fg[..., 1], np.maximum(fg[..., 0], fg[..., 2]))
    out = np.dstack([fg, alpha[..., None] * 255.0]).astype(np.uint8)
    img = Image.fromarray(out, "RGBA")
    img = img.crop(img.getchannel("A").point(lambda v: 255 if v > 8 else 0).getbbox())
    # Carré, flamme centrée avec une petite marge.
    side = int(max(img.size) * 1.04)
    sq = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    sq.paste(img, ((side - img.width) // 2, (side - img.height) // 2), img)
    sq.save(KEYED)
    _master["img"] = sq
    return sq


def to_violet(img):
    """Variante navigation privée : l'or devient violet, le noir reste noir."""
    import numpy as np

    arr = np.asarray(img).astype(float)
    lum = arr[..., :3].mean(axis=2, keepdims=True) / 255.0
    violet = np.array([155.0, 119.0, 255.0])
    deep = np.array([74.0, 42.0, 158.0])
    rgb = deep + (violet - deep) * np.clip(lum * 1.4, 0, 1)
    rgb = rgb * np.clip(lum * 2.2, 0, 1)
    return Image.fromarray(np.dstack([rgb, arr[..., 3:]]).astype(np.uint8), "RGBA")


def logo(size, simple=False, private=False):
    img = keyed_master()
    if private:
        img = to_violet(img)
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
    ico("document_pdf.ico", [16, 32, 48, 256])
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

    import base64
    import io

    buf = io.BytesIO()
    icon(512).save(buf, format="PNG")
    with open(os.path.join(OUT, "content", "about-logo.svg"), "w", encoding="utf-8") as fh:
        fh.write(
            '<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">'
            f'<image width="512" height="512" href="data:image/png;base64,{base64.b64encode(buf.getvalue()).decode()}"/>'
            "</svg>\n"
        )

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
