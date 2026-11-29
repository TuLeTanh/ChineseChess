"""Build labelled contact sheets (JPEG q80, max 1800px wide) from preview/layout/ screenshots."""
from __future__ import annotations

import math
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont


def make_contact_sheet(
    image_paths: list[tuple[str, Path]],
    out_path: Path,
    cols: int = 3,
    max_width: int = 1800,
    thumb_h: int = 360,
    quality: int = 80,
) -> Path:
    if not image_paths:
        raise ValueError("No images provided")
    pad = 14
    label_h = 26
    cols = max(1, min(cols, len(image_paths)))
    rows = math.ceil(len(image_paths) / cols)
    cell_w = min(580, (max_width - pad * (cols + 1)) // cols)
    cell_h = thumb_h + label_h

    sheet_w = cols * cell_w + pad * (cols + 1)
    sheet_h = rows * cell_h + pad * (rows + 1)
    canvas = Image.new("RGB", (sheet_w, sheet_h), (20, 16, 13))
    draw = ImageDraw.Draw(canvas)
    try:
        font = ImageFont.truetype("arial.ttf", 14)
    except Exception:
        font = ImageFont.load_default()

    for idx, (label, p) in enumerate(image_paths):
        r = idx // cols
        c = idx % cols
        x0 = pad + c * (cell_w + pad)
        y0 = pad + r * (cell_h + pad)
        draw.rectangle([x0, y0, x0 + cell_w, y0 + cell_h], fill=(35, 28, 23), outline=(90, 72, 54))
        draw.text((x0 + 8, y0 + 5), label[:48], fill=(234, 219, 196), font=font)
        if p.exists():
            im = Image.open(p).convert("RGB")
            im.thumbnail((cell_w - 8, thumb_h - 8), Image.Resampling.LANCZOS)
            ix = x0 + (cell_w - im.width) // 2
            iy = y0 + label_h + (thumb_h - im.height) // 2
            canvas.paste(im, (ix, iy))

    out_path.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(out_path, format="JPEG", quality=quality, optimize=True)
    return out_path


if __name__ == "__main__":
    # CLI: python tools/make_contact_sheet.py <out.jpg> <dir> <glob>
    if len(sys.argv) >= 4:
        out = Path(sys.argv[1])
        src_dir = Path(sys.argv[2])
        pattern = sys.argv[3]
        imgs = [(p.stem, p) for p in sorted(src_dir.glob(pattern))]
        if imgs:
            make_contact_sheet(imgs, out)
            print(f"Saved {out} ({out.stat().st_size} bytes, {len(imgs)} tiles)")
