"""캐릭터 초상화와 6포즈 스프라이트를 픽셀 셰이더로 굽는다.

  python tools/bake_units.py [id ...]

원본은 모두 256x256 캔버스이고 포즈 사이 배율과 발 기준선이 같다.
캔버스 전체를 같은 배율로 40x40 도트로 줄이므로 캐릭터 키는 약 32도트가 되고, 포즈를 바꿔도 크기와 발 위치가 흔들리지 않는다.
"""
import json
import sys
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from pixel_shader import shade  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "assets" / "units"
OUT = ROOT / "assets" / "px" / "units"
SIZE = 40


def main(ids):
    man = json.loads((SRC / "sprites_manifest.json").read_text(encoding="utf-8"))
    ids = ids or sorted(set(man["units"]) | {p.stem for p in SRC.glob("*.png")})
    for uid in ids:
        portrait = SRC / f"{uid}.png"
        if portrait.exists():
            OUT.mkdir(parents=True, exist_ok=True)
            shade(Image.open(portrait), (SIZE, SIZE), outline=True).save(OUT / f"{uid}.png")
        for pose, rel in man["units"].get(uid, {}).items():
            src = ROOT / rel
            if not src.exists():
                continue
            (OUT / uid).mkdir(parents=True, exist_ok=True)
            shade(Image.open(src), (SIZE, SIZE), outline=True).save(OUT / uid / f"{pose}.png")
        print("baked", uid, flush=True)


if __name__ == "__main__":
    main(sys.argv[1:])
