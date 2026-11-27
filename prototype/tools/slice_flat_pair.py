"""플랫 스프라이트 시트(6열 2행) 한 장을 두 캐릭터의 6포즈로 잘라 assets/units 에 저장한다.

  python tools/slice_flat_pair.py <시트.png> <A> <B>

자르기와 팔레트 정리는 시안 때 쓴 assets/_sheets/slice_flat_pilot.py 의 clean, cell 을 그대로 쓴다.
배율과 발 기준선은 원본(_detailed_backup)의 6포즈 bbox 에 맞춰 게임 안 크기와 위치가 바뀌지 않게 한다.
"""
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SHEETS = ROOT / "assets" / "_sheets"
UNITS = ROOT / "assets" / "units"
BACKUP = UNITS / "_detailed_backup"
POSES = ["front_idle", "back_idle", "side_idle", "front_attack", "back_attack", "side_attack"]

ns = {"__file__": str(SHEETS / "slice_flat_pilot.py")}
src = (SHEETS / "slice_flat_pilot.py").read_text(encoding="utf-8").split("def process():")[0]
exec(src, ns)
clean, cell = ns["clean"], ns["cell"]


def main(sheet_path: str, a: str, b: str):
    sheet = Image.open(sheet_path).convert("RGBA")
    sheet.save(SHEETS / f"flat_sprites_{a}_{b}.png")
    for index, u in enumerate((a, b)):
        crops = {}
        for row, action in enumerate(["idle", "attack"]):
            for col, facing in enumerate(["front", "back", "side"]):
                tile = clean(cell(sheet, index * 3 + col, row, 6, 2), u, True)
                crops[facing + "_" + action] = tile.crop(tile.getbbox())
        old_boxes = [Image.open(BACKUP / u / (p + ".png")).getbbox() for p in POSES]
        baseline = max(bx[3] for bx in old_boxes)
        target = max(bx[3] - bx[1] for bx in old_boxes)
        scale = min(target / max(im.height for im in crops.values()), 248 / max(im.width for im in crops.values()))
        for pose, im in crops.items():
            im = im.resize((round(im.width * scale), round(im.height * scale)), Image.Resampling.LANCZOS)
            im = im.crop(im.getbbox())
            canvas = Image.new("RGBA", (256, 256))
            canvas.alpha_composite(im, (128 - im.width // 2, baseline - im.height))
            canvas.save(UNITS / u / (pose + ".png"))
        print("sliced", u, flush=True)


if __name__ == "__main__":
    main(*sys.argv[1:4])
