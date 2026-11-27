"""전투 스프라이트 24명 x 6포즈를 40x54 도트로 굽는다 (카드 일러스트와 같은 기준).

  python tools/bake_sprites54.py            24명 전부
  python tools/bake_sprites54.py golem      지정한 영웅만

원본: assets/units/<id>/<포즈>.png (Codex 로 뽑은 플랫 그림. 기존 16명은 256 캔버스, 신규 8명은 잘라 둔 그림)
출력: assets/px/units/<id>/<포즈>.png 54x54 캔버스, 발 기준선 y=52, 가운데 정렬.
영웅마다 6포즈를 같은 배율로 줄인다: 몸체(대기 포즈)가 카드 일러스트와 같은 40x54 상자에 들어가도록(키 50, 폭 38),
공격 자세에서 옆으로 뻗는 무기는 잘리지 않게 캔버스 폭을 54로 둔다.
"""
import sys
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from pixel_shader import shade, unify_colors  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "assets" / "units"
OUT = ROOT / "assets" / "px" / "units"
W, H, HEIGHT, BASE = 54, 54, 50, 52
BODY_W = 38
POSES = ["front_idle", "back_idle", "side_idle", "front_attack", "back_attack", "side_attack"]
IDS = ["knight", "shield", "spear", "rogue", "archer", "mage", "nun", "dragoon",
       "giant", "xbow", "druid", "berserker", "paladin", "poisoner", "frost", "executioner",
       "slinger", "monk", "bard", "assassin", "alchemist", "golem", "valkyrie", "archmage"]
# 팔레트 두 색 사이에 걸린 색(회색 돌, 크림 털)이 얼룩지는 영웅은 6자세 색을 한꺼번에 묶어 굽는다
UNIFY = {"golem", "berserker", "druid", "frost", "paladin"}


def main(only=None):
    for uid in (only or IDS):
        crops = {}
        for pose in POSES:
            im = Image.open(SRC / uid / f"{pose}.png").convert("RGBA")
            crops[pose] = im.crop(im.getbbox())
        idle = [crops[p] for p in POSES if p.endswith("idle")]
        k = min(HEIGHT / max(c.height for c in idle), BODY_W / max(c.width for c in idle),
                (W - 2) / max(c.width for c in crops.values()))
        srcs = dict(zip(crops, unify_colors(list(crops.values())))) if uid in UNIFY else crops
        (OUT / uid).mkdir(parents=True, exist_ok=True)
        for pose, im in crops.items():
            w, h = max(1, round(im.width * k)), max(1, round(im.height * k))
            px = shade(srcs[pose], (w, h), outline=False, keep_bg=True)
            canvas = Image.new("RGBA", (W, H))
            canvas.paste(px, ((W - w) // 2, BASE + 1 - h), px)
            canvas.save(OUT / uid / f"{pose}.png")
        print(uid, round(k, 3), max(round(c.height * k) for c in crops.values()))


if __name__ == "__main__":
    main(sys.argv[1:] or None)
