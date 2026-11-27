"""Blender 렌더 프레임을 픽셀 셰이더로 구워 가로 스트립 PNG 로 만든다.

  python tools/bake_fx.py <blender 출력 폴더>

표시 크기(타일 수)에 맞춰 저해상도 크기를 정하므로 화면에서 도트 밀도가 캐릭터, UI 와 같다.
타일 한 칸은 화면에서 약 105px, 도트 하나는 약 3.3px 이므로 타일당 32도트다.
"""
import json
import sys
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from pixel_shader import shade  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "assets" / "fx"
DOTS_PER_TILE = 32

# 이름: (표시 크기 타일, 가로세로 비율 h/w, 반복 여부)
SPEC = {
    "hit_spark": (0.75, 1, False), "crit_burst": (1.1, 1, False), "slash_red": (1.6, 1, False),
    "pierce_streak": (2.6, 0.3, False), "spawn_ring": (1.3, 1, False), "taunt_ring": (2.6, 1, False),
    "quake_ring": (3.2, 1, False), "nature_ring": (4.2, 1, False), "heal_burst": (1.3, 1, False),
    "smoke_puff": (1.3, 1, False), "poison_cloud": (1.4, 1, False), "gust": (2.8, 1, False),
    "cross_blast": (3.1, 1, False), "death_soul": (1.1, 1, False), "guard_dome": (3.2, 1, True),
    "shield_bubble": (1.25, 1, True), "rage_aura": (0.95, 1, True), "ice_block": (1.15, 1, False),
    "proj_arrow": (0.9, 0.25, True), "proj_bolt": (0.9, 0.25, True), "proj_ice": (0.9, 0.25, True),
    "proj_snipe": (0.9, 0.25, True), "proj_orb": (0.45, 1, True), "proj_holy": (0.45, 1, True),
    "proj_leaf": (0.45, 1, True), "proj_poison": (0.45, 1, True),
}


def main(raw: Path):
    # 일부 이펙트만 다시 구워도 나머지 항목이 지워지지 않게 기존 목록에 덮어쓴다
    mf = OUT / "frames.json"
    manifest = json.loads(mf.read_text(encoding="utf-8")) if mf.exists() else {}
    for name, (tiles, aspect, loop) in SPEC.items():
        d = raw / name
        frames = sorted(d.glob("*.png"))
        if not frames:
            continue
        w = max(8, round(tiles * DOTS_PER_TILE))
        h = max(4, round(w * aspect))
        strip = Image.new("RGBA", (w * len(frames), h))
        for i, f in enumerate(frames):
            im = Image.open(f).convert("RGBA")
            if aspect < 1:
                ch = round(im.height * aspect)
                top = (im.height - ch) // 2
                im = im.crop((0, top, im.width, top + ch))
            px = shade(im, (w, h), outline=True, keep_bg=True)
            strip.alpha_composite(px, (i * w, 0))
        strip.save(OUT / f"{name}.png")
        manifest[name] = {"frames": len(frames), "w": w, "h": h, "loop": loop}
        print(name, len(frames), w, h)
    (OUT / "frames.json").write_text(json.dumps(manifest, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
