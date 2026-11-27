"""다시 그린 플랫 스프라이트 시트(6열 2행)를 두 영웅의 6자세 원본으로 자른다.

  python tools/slice_regen.py <시트.png> <A> <B>

칸 순서: A 앞, A 뒤, A 옆(오른쪽) / B 앞, B 뒤, B 옆. 1행 대기, 2행 공격.
마젠타 배경을 지우고 칸마다 작은 부스러기만 버린 뒤, 내용 bbox 로 잘라 assets/units/<id>/<자세>.png 로 저장한다.
크기와 발 기준선은 bake_sprites54.py 가 6자세를 함께 보고 맞추므로 여기서는 맞추지 않는다.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

sys.path.insert(0, str(Path(__file__).resolve().parent))
from pixel_shader import _remove_background  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
UNITS = ROOT / "assets" / "units"
MIN_PART = 200  # 이보다 작은 조각은 옆 칸에서 넘어온 부스러기로 본다. 후광 같은 떨어진 장식은 이보다 크다


def main(sheet_path: str, a: str, b: str):
    sheet = Image.open(sheet_path).convert("RGBA")
    keyed = _remove_background(np.asarray(sheet))
    H, W = keyed.shape[:2]
    for index, uid in enumerate((a, b)):
        (UNITS / uid).mkdir(parents=True, exist_ok=True)
        for row, action in enumerate(["idle", "attack"]):
            for col, facing in enumerate(["front", "back", "side"]):
                c = index * 3 + col
                cell = keyed[round(row * H / 2):round((row + 1) * H / 2), round(c * W / 6):round((c + 1) * W / 6)].copy()
                mask = cell[:, :, 3] >= 128
                lab, n = ndimage.label(mask, structure=np.ones((3, 3)))
                sizes = np.bincount(lab.ravel())
                sizes[0] = 0
                keep = sizes >= MIN_PART
                cell[~keep[lab]] = 0
                im = Image.fromarray(cell, "RGBA")
                im = im.crop(im.getbbox())
                im.save(UNITS / uid / f"{facing}_{action}.png")
        print("sliced", uid, flush=True)


if __name__ == "__main__":
    main(*sys.argv[1:4])
