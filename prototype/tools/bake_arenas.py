"""단계별 콜로세움 아레나 11종을 픽셀 셰이더로 굽는다.

  python tools/bake_arenas.py

Codex 로 뽑은 플랫 시트 tools/incoming/flat_arenas.png (4열 3행, 읽는 순서대로 1~11단계, 12번째 칸은 비움)
에서 칸마다 아레나를 잘라 72x54 도트로 굽는다 (화면 3배 = 216x162). 바닥 기준 가운데 정렬.
  assets/px/arenas/arena_<단계>.png
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from pixel_shader import _remove_background, shade  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "tools" / "incoming" / "flat_arenas.png"
OUT = ROOT / "assets" / "px" / "arenas"
W, H = 72, 54


def main():
    src = Image.open(SRC).convert("RGBA")
    keyed = _remove_background(np.asarray(src))
    cw, ch = src.width / 4, src.height / 3
    OUT.mkdir(parents=True, exist_ok=True)
    for k in range(11):
        r, c = divmod(k, 4)
        cell = keyed[round(r * ch):round((r + 1) * ch), round(c * cw):round((c + 1) * cw)]
        ys, xs = np.nonzero(cell[:, :, 3] > 0)
        crop = Image.fromarray(cell[ys.min():ys.max() + 1, xs.min():xs.max() + 1], "RGBA")
        s = min(W / crop.width, H / crop.height)
        w, h = max(1, round(crop.width * s)), max(1, round(crop.height * s))
        px = shade(crop, (w, h), outline=False, keep_bg=True)
        out = Image.new("RGBA", (W, H))
        out.paste(px, ((W - w) // 2, H - h), px)
        out.save(OUT / f"arena_{k + 1}.png")
        print(k + 1, crop.size, (w, h))


if __name__ == "__main__":
    main()
