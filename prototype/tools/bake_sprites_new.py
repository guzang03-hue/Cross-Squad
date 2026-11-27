"""신규 영웅 전투 스프라이트를 픽셀 셰이더로 굽는다.

  python tools/bake_sprites_new.py

Codex 로 뽑은 플랫 시트 tools/incoming/flat_sprites_<A>_<B>.png (6열 2행, 마젠타 배경)를 자른다.
열 1~3 = A 의 정면, 뒷면, 측면, 열 4~6 = B. 1행 대기, 2행 공격.
기존 스프라이트와 같게 40x40 캔버스, 키 약 32도트, 발 기준선 y=37 에 가운데 정렬한다.
영웅마다 6포즈를 같은 배율로 줄여 포즈를 바꿔도 크기가 흔들리지 않는다.
초상화 assets/px/units/<id>.png 는 정면 대기 포즈로 만든다.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from pixel_shader import _remove_background, shade  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
INC = ROOT / "tools" / "incoming"
OUT = ROOT / "assets" / "px" / "units"
PAIRS = [("slinger", "monk"), ("bard", "assassin"), ("alchemist", "golem"), ("valkyrie", "archmage")]
SIZE, HEIGHT, BASE = 40, 32, 37


def main():
    for a, b in PAIRS:
        path = INC / f"flat_sprites_{a}_{b}.png"
        if not path.exists():
            print("없음", path.name)
            continue
        src = Image.open(path).convert("RGBA")
        keyed = _remove_background(np.asarray(src))
        cw, ch = src.width / 6, src.height / 2
        for hi, uid in enumerate((a, b)):
            crops = {}
            for row, action in enumerate(["idle", "attack"]):
                for col, facing in enumerate(["front", "back", "side"]):
                    x0, y0 = round((hi * 3 + col) * cw), round(row * ch)
                    cell = keyed[y0:round(y0 + ch), x0:round(x0 + cw)]
                    ys, xs = np.nonzero(cell[:, :, 3] > 0)
                    crops[f"{facing}_{action}"] = Image.fromarray(cell[ys.min():ys.max() + 1, xs.min():xs.max() + 1], "RGBA")
            # 영웅 안에서 같은 배율: 대기 포즈 중 가장 큰 키를 HEIGHT 도트로, 가장 넓은 포즈가 캔버스를 넘지 않게
            k = min(HEIGHT / max(crops[f"{f}_idle"].height for f in ("front", "back", "side")),
                    (SIZE - 2) / max(c.width for c in crops.values()))
            # 플랫 원본도 기존 영웅처럼 assets/units/<id>/<포즈>.png 에 남겨 둔다 (bake_sprites54.py 가 이걸로 굽는다)
            (ROOT / "assets" / "units" / uid).mkdir(parents=True, exist_ok=True)
            for pose, im in crops.items():
                im.save(ROOT / "assets" / "units" / uid / f"{pose}.png")
            (OUT / uid).mkdir(parents=True, exist_ok=True)
            for pose, im in crops.items():
                w, h = max(1, round(im.width * k)), max(1, round(im.height * k))
                px = shade(im, (w, h), outline=False, keep_bg=True)
                canvas = Image.new("RGBA", (SIZE, SIZE))
                canvas.paste(px, ((SIZE - w) // 2, BASE + 1 - h), px)
                canvas.save(OUT / uid / f"{pose}.png")
                if pose == "front_idle":
                    canvas.save(OUT / f"{uid}.png")
            print(uid, round(k, 3))


if __name__ == "__main__":
    main()
