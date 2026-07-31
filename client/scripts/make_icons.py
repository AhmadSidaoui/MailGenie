"""Generates the PWA/home-screen icon set from the app's existing brand
colors (see client/src/index.css and EmailGraph.jsx's CATEGORY_COLOR) —
a small node cluster on the same dark background as the graph itself, so
the home-screen icon reads as "this app" rather than a generic placeholder.
Run once with: python client/scripts/make_icons.py
"""
import math
from PIL import Image, ImageDraw, ImageFilter

BG = (8, 8, 12, 255)  # matches --bg / .graph-container background
ACCENT = (134, 59, 255)  # matches favicon.svg's #863bff
NODES = [
    ((0.0, -0.55), (34, 197, 94)),   # INTERVIEW green
    ((0.5, -0.05), (234, 179, 8)),   # RECEIVED yellow
    ((0.32, 0.5), (239, 68, 68)),    # REJECTION red
    ((-0.35, 0.42), (100, 116, 139)),  # NOT_JOB_RELATED gray
    ((-0.5, -0.15), (192, 132, 252)),  # accent lavender
]


def render(size):
    img = Image.new("RGBA", (size, size), BG)
    draw = ImageDraw.Draw(img)
    cx, cy = size / 2, size / 2
    r = size * 0.40

    glow = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    gdraw = ImageDraw.Draw(glow)

    pts = [(cx + x * r, cy + y * r) for (x, y), _ in NODES]

    # faint connecting web between nearest pairs, echoing the graph's shimmer
    for i, (x1, y1) in enumerate(pts):
        for j, (x2, y2) in enumerate(pts):
            if j <= i:
                continue
            gdraw.line([(x1, y1), (x2, y2)], fill=(255, 255, 255, 26), width=max(1, size // 220))

    for (x, y), color in zip(pts, [c for _, c in NODES]):
        node_r = size * 0.052
        gdraw.ellipse(
            [x - node_r * 3, y - node_r * 3, x + node_r * 3, y + node_r * 3],
            fill=(*color, 70),
        )

    glow = glow.filter(ImageFilter.GaussianBlur(size * 0.02))
    img = Image.alpha_composite(img, glow)
    draw = ImageDraw.Draw(img)

    for (x, y), color in zip(pts, [c for _, c in NODES]):
        node_r = size * 0.052
        draw.ellipse([x - node_r, y - node_r, x + node_r, y + node_r], fill=(*color, 255))

    # small solid center node ties the cluster together, like a selected node
    center_r = size * 0.06
    draw.ellipse(
        [cx - center_r, cy - center_r, cx + center_r, cy + center_r],
        fill=(*ACCENT, 255),
    )

    return img


for size, name in [(512, "icon-512.png"), (192, "icon-192.png"), (180, "apple-touch-icon.png")]:
    render(size).save(f"public/{name}")
    print(f"wrote public/{name}")
