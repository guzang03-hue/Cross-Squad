"""영웅 카드 일러스트(세로 3:4)를 픽셀 셰이더로 굽는다.

  python tools/bake_cards.py

Codex 로 뽑은 플랫 시트 tools/incoming/hero_cards.png (4x4, 영웅 순서는 IDS) 에서 칸마다 캐릭터를 잘라
세 크기로 굽는다. 큰 그림은 전신(바닥 기준 가운데 정렬), 작은 두 크기는 상반신만 잘라 굽는다.
  assets/px/cards/<id>.png    40x54 도트, 분배 카드와 카드 상세 (화면 3배 = 120x162)
  assets/px/cards_s/<id>.png  26x35 도트, 병영 타일 (화면 3배 = 78x105)
  assets/px/cards_xs/<id>.png 18x24 도트, 로비 덱 미리보기 (화면 3배 = 54x72)
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from pixel_shader import _remove_background, shade, unify_colors  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "tools" / "incoming" / "hero_cards.png"
IDS = ["knight", "shield", "spear", "rogue", "archer", "mage", "nun", "dragoon",
       "giant", "xbow", "druid", "berserker", "paladin", "poisoner", "frost", "executioner"]
# 신규 영웅 8명 시트 (4열 2행)
SRC2 = ROOT / "tools" / "incoming" / "hero_cards2.png"
IDS2 = ["slinger", "monk", "bard", "assassin", "alchemist", "golem", "valkyrie", "archmage"]
SIZES = {"cards": (40, 54), "cards_s": (26, 35), "cards_xs": (18, 24)}
# 작은 칸은 전신을 줄이면 얼굴이 몇 도트만 남아 뭉개진다. 원본에서 상반신만 잘라 구워 얼굴에 도트를 더 쓴다.
# 값: 원본 캐릭터 높이 대비 자를 높이 비율
BUST = {"cards_s": 0.72, "cards_xs": 0.62}
# 팔레트 두 색 사이 색(회색 돌, 주황 옷)이 얼룩지거나 엉뚱한 색으로 가는 영웅은 색을 묶어서 굽는다
UNIFY = {"golem", "monk", "berserker", "druid", "frost", "paladin"}
# 다시 그린 영웅 4명 시트 (2열 2행). 있으면 위 두 시트의 같은 영웅을 덮어쓴다
SRC3 = ROOT / "tools" / "incoming" / "regen" / "cards_4.png"
IDS3 = ["berserker", "druid", "frost", "paladin"]


def bust_crop(crop: Image.Image, W: int, H: int, ratio: float) -> Image.Image:
    a = np.asarray(crop)
    ch = round(crop.height * ratio)
    cw = round(ch * W / H)
    top = a[: max(1, round(crop.height * 0.35)), :, 3] > 0
    xs = np.nonzero(top.any(axis=0))[0]
    cx = int(xs.mean()) if len(xs) else crop.width // 2
    x0 = cx - cw // 2
    out = Image.new("RGBA", (cw, ch))
    out.paste(crop.crop((max(0, x0), 0, min(crop.width, x0 + cw), ch)), (max(0, -x0), 0))
    return out


def main(only=None):
    redrawn = set(IDS3) if SRC3.exists() else set()
    bake_sheet(SRC, IDS, 4, 4, only, skip=redrawn)
    if SRC2.exists():
        bake_sheet(SRC2, IDS2, 4, 2, only)
    if SRC3.exists():
        bake_sheet(SRC3, IDS3, 2, 2, only)


def bake_sheet(path, ids, cols, rows, only=None, skip=()):
    src = Image.open(path).convert("RGBA")
    keyed = _remove_background(np.asarray(src))
    cw, ch = src.width / cols, src.height / rows
    for k, cid in enumerate(ids):
        if (only and cid not in only) or cid in skip:
            continue
        r, c = divmod(k, cols)
        cell = keyed[round(r * ch):round((r + 1) * ch), round(c * cw):round((c + 1) * cw)]
        ys, xs = np.nonzero(cell[:, :, 3] > 0)
        crop = Image.fromarray(cell[ys.min():ys.max() + 1, xs.min():xs.max() + 1], "RGBA")
        if cid in UNIFY:
            crop = unify_colors([crop])[0]
        for folder, (W, H) in SIZES.items():
            if folder in BUST:
                b = bust_crop(crop, W, H, BUST[folder])
                px = shade(b, (W, H), outline=False, keep_bg=True)
                (ROOT / "assets" / "px" / folder).mkdir(parents=True, exist_ok=True)
                px.save(ROOT / "assets" / "px" / folder / f"{cid}.png")
                continue
            s = min(W / crop.width, H / crop.height)
            w, h = max(1, round(crop.width * s)), max(1, round(crop.height * s))
            px = shade(crop, (w, h), outline=False, keep_bg=True)
            out = Image.new("RGBA", (W, H))
            out.paste(px, ((W - w) // 2, H - h), px)
            (ROOT / "assets" / "px" / folder).mkdir(parents=True, exist_ok=True)
            out.save(ROOT / "assets" / "px" / folder / f"{cid}.png")
        print(cid, crop.size)


if __name__ == "__main__":
    main(set(sys.argv[1:]) or None)
