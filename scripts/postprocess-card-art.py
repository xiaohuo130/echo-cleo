#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
P2 卡面后处理：把 AI 生图（seedream 返回 JPEG）转成项目要的 768x1120 PNG-24。

用法：
  python scripts/postprocess-card-art.py <输入图片> <输出png>
  python scripts/postprocess-card-art.py --batch <目录>     # 目录下 n/r/sr/ssr.jpg|png -> public/cards/pixel/
  python scripts/postprocess-card-art.py --batch <目录> --stage   # stage-seed/sprout/bud/bloom -> public/pixel/plants/

规矩（来自 docs/设计/像素美术规范.md）：
  - 卡面 768x1120（59:86），PNG，<=300KB，<=24 色；
  - 缩放只能用 NEAREST（bicubic/lanczos 会糊掉像素边）；
  - 卡面不透明；形态小图是 96x96 透明。
"""
from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
CARD_OUT = ROOT / "public" / "cards" / "pixel"
STAGE_OUT = ROOT / "public" / "pixel" / "plants"

CARD_W, CARD_H = 768, 1120
CARD_RATIO = CARD_W / CARD_H  # 59/86
CARD_MAX_BYTES = 300 * 1024
STAGE_SIZE = 96
STAGE_MAX_BYTES = 20 * 1024


def center_crop_to_ratio(img: Image.Image, ratio: float) -> Image.Image:
    w, h = img.size
    cur = w / h
    if cur > ratio:  # 太宽，裁两边
        new_w = round(h * ratio)
        x0 = (w - new_w) // 2
        return img.crop((x0, 0, x0 + new_w, h))
    if cur < ratio:  # 太高，裁上下
        new_h = round(w / ratio)
        y0 = (h - new_h) // 2
        return img.crop((0, y0, w, y0 + new_h))
    return img


def save_card(img: Image.Image, out: Path) -> None:
    img = center_crop_to_ratio(img.convert("RGB"), CARD_RATIO)
    img = img.resize((CARD_W, CARD_H), Image.Resampling.NEAREST)

    # 先按 24 色量化；体积超限就继续减色，直到 <=300KB。
    out.parent.mkdir(parents=True, exist_ok=True)
    for colors in (24, 20, 16, 12, 8):
        q = img.quantize(colors=colors, method=Image.Quantize.MEDIANCUT).convert("P")
        q.save(out, format="PNG", optimize=True)
        size = out.stat().st_size
        if size <= CARD_MAX_BYTES:
            print(f"OK  {out}  {CARD_W}x{CARD_H}  colors={colors}  {size/1024:.0f}KB")
            return
    raise SystemExit(f"体积压不下来：{out} 仍 > {CARD_MAX_BYTES//1024}KB")


def save_stage(img: Image.Image, out: Path) -> None:
    img = img.convert("RGBA")
    # 加 alpha 后居中放进 96x96 透明画布（不拉伸）
    img.thumbnail((STAGE_SIZE, STAGE_SIZE), Image.Resampling.NEAREST)
    canvas = Image.new("RGBA", (STAGE_SIZE, STAGE_SIZE), (0, 0, 0, 0))
    canvas.paste(img, ((STAGE_SIZE - img.width) // 2, (STAGE_SIZE - img.height) // 2), img)
    out.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(out, format="PNG", optimize=True)
    print(f"OK  {out}  {STAGE_SIZE}x{STAGE_SIZE}(透明)  {out.stat().st_size/1024:.0f}KB")


def find_one(batch: Path, stem: str) -> Path | None:
    for ext in (".png", ".jpg", ".jpeg", ".webp"):
        p = batch / f"{stem}{ext}"
        if p.exists():
            return p
    return None


def main() -> None:
    args = sys.argv[1:]
    if not args:
        raise SystemExit(__doc__)

    if args[0] == "--batch":
        batch = Path(args[1])
        stage_mode = "--stage" in args
        names = ["stage-seed", "stage-sprout", "stage-bud", "stage-bloom"] if stage_mode else ["n", "r", "sr", "ssr"]
        out_dir = STAGE_OUT if stage_mode else CARD_OUT
        done = 0
        for name in names:
            src = find_one(batch, name)
            if not src:
                print(f"MISS {name}  (在 {batch} 下没找到)")
                continue
            out = out_dir / f"{name}.png"
            img = Image.open(src)
            if stage_mode:
                save_stage(img, out)
            else:
                save_card(img, out)
            done += 1
        print(f"完成 {done}/{len(names)}")
        return

    if len(args) < 2:
        raise SystemExit("用法：python scripts/postprocess-card-art.py <input> <output.png>")
    src, dst = Path(args[0]), Path(args[1])
    img = Image.open(src)
    if "stage" in dst.name:
        save_stage(img, dst)
    else:
        save_card(img, dst)


if __name__ == "__main__":
    main()
