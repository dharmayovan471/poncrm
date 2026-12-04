"""Render the SkyThings raster logo assets from the same geometry as
apps/*/public/skythings-logo.svg (64x64 design grid).

Writes, for both apps:
  public/skythings-logo.png  512x512, for places that need a raster
  apps/shell/public/favicon.ico  16/32/48 px, legacy favicon fallback

Run from the repo root:  python3 deploy/brand/render-logo.py
Needs Pillow. Keep the numbers here in step with the SVG if the mark changes.
"""

from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
S = 16  # supersampling: draw on a 1024 canvas, downsample for clean edges
N = 64 * S

SKY_TOP = (0x38, 0xBD, 0xF8)
SKY_BOTTOM = (0x1D, 0x4E, 0xD8)
AMBER = (0xFB, 0xBF, 0x24, 255)
WHITE = (255, 255, 255, 255)


def s(v: float) -> float:
    return v * S


def orbit_layer(front_only: bool) -> Image.Image:
    """The orbit ellipse (cx 32, cy 40, rx 25, ry 9), rotated -16 degrees.
    front_only keeps just the lower half, which crosses over the cloud."""
    layer = Image.new("RGBA", (N, N), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    box = [s(32 - 25), s(40 - 9), s(32 + 25), s(40 + 9)]
    width = round(s(3))
    if front_only:
        d.arc(box, 0, 180, fill=AMBER, width=width)
    else:
        d.ellipse(box, outline=AMBER, width=width)
    # SVG rotate(-16) turns counter-clockwise on screen; PIL's positive angle
    # is also counter-clockwise.
    return layer.rotate(16, resample=Image.BICUBIC, center=(s(32), s(40)))


def render() -> Image.Image:
    # Rounded square with a vertical sky gradient.
    gradient = Image.new("RGBA", (N, N))
    gd = ImageDraw.Draw(gradient)
    for y in range(N):
        t = y / (N - 1)
        c = tuple(round(a + (b - a) * t) for a, b in zip(SKY_TOP, SKY_BOTTOM))
        gd.line([(0, y), (N, y)], fill=c + (255,))
    mask = Image.new("L", (N, N), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, N - 1, N - 1], radius=s(14), fill=255)
    img = Image.new("RGBA", (N, N), (0, 0, 0, 0))
    img.paste(gradient, (0, 0), mask)

    img.alpha_composite(orbit_layer(front_only=False))

    d = ImageDraw.Draw(img)
    for cx, cy, r in [(23, 38, 8), (33, 31, 11), (43, 37, 8.5)]:
        d.ellipse([s(cx - r), s(cy - r), s(cx + r), s(cy + r)], fill=WHITE)
    d.rectangle([s(23), s(37), s(43), s(46)], fill=WHITE)

    img.alpha_composite(orbit_layer(front_only=True))

    d = ImageDraw.Draw(img)
    cx, cy, r, stroke = 56, 33.1, 4, 1.6
    d.ellipse([s(cx - r - stroke / 2), s(cy - r - stroke / 2), s(cx + r + stroke / 2), s(cy + r + stroke / 2)], fill=WHITE)
    d.ellipse([s(cx - r + stroke / 2), s(cy - r + stroke / 2), s(cx + r - stroke / 2), s(cy + r - stroke / 2)], fill=AMBER)
    return img


def main() -> None:
    big = render()
    png = big.resize((512, 512), Image.LANCZOS)
    for app in ("shell", "web"):
        out = ROOT / "apps" / app / "public" / "skythings-logo.png"
        png.save(out, optimize=True)
        print("wrote", out.relative_to(ROOT))
    ico = ROOT / "apps" / "shell" / "public" / "favicon.ico"
    big.resize((256, 256), Image.LANCZOS).save(ico, sizes=[(16, 16), (32, 32), (48, 48)])
    print("wrote", ico.relative_to(ROOT))


if __name__ == "__main__":
    main()
