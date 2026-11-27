"""동그란 프로필 초상화를 픽셀 셰이더로 굽는다.

  python tools/bake_avatars.py            24명 전부
  python tools/bake_avatars.py knight     지정한 영웅만

원본: tools/incoming/regen/avatars_16.png (4x4), avatars_8.png (4x2). 칸마다 연한 파랑 원 안에 영웅 흉상.
출력: assets/px/avatars/<id>.png 32x32 도트 (화면 3배 = 96x96).
가운데 지름 26도트 원에 그림을 넣고, 바깥으로 남색 1도트, 금색 띠 1도트, 남색 1도트 테두리를 코드로 찍는다.
테두리를 생성 이미지에 맡기지 않아야 원이 도트 단위로 고르게 나온다.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from pixel_shader import OUTLINE, PALETTE, _mode_downscale, _remove_background, unify_colors  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
INC = ROOT / "tools" / "incoming" / "regen"
OUT = ROOT / "assets" / "px" / "avatars"
SHEETS = [
    ("avatars_16.png", 4, 4, ["knight", "shield", "spear", "rogue", "archer", "mage", "nun", "dragoon",
                              "giant", "xbow", "druid", "berserker", "paladin", "poisoner", "frost", "executioner"]),
    ("avatars_8.png", 4, 2, ["slinger", "monk", "bard", "assassin", "alchemist", "golem", "valkyrie", "archmage"]),
]
SIZE = 32
INNER = 26  # 그림이 들어가는 원 지름
# 얼굴이 작아서 기본값(0.30)이면 굵은 외곽선이 눈코입을 덮는다. 외곽선이 칸의 절반 이상일 때만 선으로 찍는다
LINE_BIAS = 0.5
GOLD = (245, 179, 36)


def ring_masks():
    """도트 중심과 원 중심의 거리로 그림, 안쪽 남색, 금색 띠, 바깥 남색 영역을 나눈다."""
    c = SIZE / 2
    yy, xx = np.mgrid[0:SIZE, 0:SIZE]
    r = np.hypot(xx + 0.5 - c, yy + 0.5 - c)
    pic = r <= INNER / 2
    in_line = (r > INNER / 2) & (r <= INNER / 2 + 1)
    band = (r > INNER / 2 + 1) & (r <= INNER / 2 + 2)
    out_line = (r > INNER / 2 + 2) & (r <= SIZE / 2)
    return pic, in_line, band, out_line


def bake_cell(cell: np.ndarray) -> Image.Image:
    keyed = _remove_background(cell)
    ys, xs = np.nonzero(keyed[:, :, 3] > 0)
    crop = Image.fromarray(keyed[ys.min():ys.max() + 1, xs.min():xs.max() + 1], "RGBA")
    # 원 bbox 를 정사각으로 맞춘 뒤 원 안쪽만 쓰도록 살짝 안쪽을 잘라 생성 이미지의 원 가장자리 선을 버린다
    side = max(crop.width, crop.height)
    sq = Image.new("RGBA", (side, side))
    sq.paste(crop, ((side - crop.width) // 2, (side - crop.height) // 2))
    m = round(side * 0.02)
    sq = sq.crop((m, m, side - m, side - m))
    idx, op = _mode_downscale(np.asarray(unify_colors([sq])[0]), (INNER, INNER), line_bias=LINE_BIAS)
    px = np.zeros((INNER, INNER, 4), np.uint8)
    px[op, :3] = PALETTE[idx][op].astype(np.uint8)
    px[op, 3] = 255
    pic, in_line, band, out_line = ring_masks()
    out = np.zeros((SIZE, SIZE, 4), np.uint8)
    o = (SIZE - INNER) // 2
    out[o:o + INNER, o:o + INNER] = px
    bg = np.array([109, 142, 245, 255], np.uint8)  # 원 안 빈 곳은 연한 파랑으로 채운다
    hole = pic & (out[:, :, 3] == 0)
    out[hole] = bg
    out[~pic] = 0
    out[in_line] = (*OUTLINE, 255)
    out[band] = (*GOLD, 255)
    out[out_line] = (*OUTLINE, 255)
    return Image.fromarray(out, "RGBA")


def main(only=None):
    OUT.mkdir(parents=True, exist_ok=True)
    for fname, cols, rows, ids in SHEETS:
        path = INC / fname
        if not path.exists():
            print("없음", fname)
            continue
        src = np.asarray(Image.open(path).convert("RGBA"))
        H, W = src.shape[:2]
        for k, cid in enumerate(ids):
            if only and cid not in only:
                continue
            r, c = divmod(k, cols)
            cell = src[round(r * H / rows):round((r + 1) * H / rows), round(c * W / cols):round((c + 1) * W / cols)]
            bake_cell(cell).save(OUT / f"{cid}.png")
            print(cid)


if __name__ == "__main__":
    main(set(sys.argv[1:]) or None)
