"""얇은 테두리 UI 키트를 픽셀 셰이더로 굽는다.

  python tools/bake_thin.py

Codex 로 뽑은 플랫 시트(thin_kit_a.png, thin_kit_b.png)는 캔버스 폭의 1/64 를 한 단위로 그렸다.
외곽선과 색 띠가 각각 한 단위이므로 한 단위를 도트 하나로 축소하면 외곽선 1도트, 색 띠 1도트가 된다.
실제 단위 폭은 각 요소 왼쪽 가운데 줄의 남색 외곽선 두께를 재서 시트마다 중앙값으로 정한다.
기존 굵은 리소스는 assets/px/ui/_thick 에 옮겨 둔다.
"""
import json
import shutil
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from pixel_shader import _remove_background, shade  # noqa: E402
from bake_ui import components  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
INC = ROOT / "tools" / "incoming"
OUT = ROOT / "assets" / "px" / "ui"

SHEETS = {
    "thin_kit_a.png": [
        ["panel_parchment", "panel_stone", "panel_wood", "panel_cloth"],
        ["btn_blue", "btn_red", "btn_gold", "btn_wood"],
        ["card_blue", "card_red", "card_green", "card_stone"],
        ["slot_frame", "slot_locked", "bar_frame", "ribbon"],
    ],
    "thin_kit_c.png": [
        ["card_violet", "card_gold", "card_sky", None],
        [None, None, None, None], [None, None, None, None], [None, None, None, None],
    ],
    "thin_kit_d.png": [
        ["slot_c_locked", "slot_c_unlock", "slot_c_ready", "slot_c_empty"],
        ["btn_plus", "cur_bar", "ic_up", "lv_strip"],
        [None, None, None, None], [None, None, None, None],
    ],
    "thin_kit_b.png": [
        ["lay_header", "lay_tray", "lay_scoreboard", "scroll_track"],
        ["lay_scroll", "scroll_thumb", "tag_navy", None],
        [None, None, None, None],
        [None, None, None, None],
    ],
}
NAVY = np.array([27, 35, 64])
# 아이콘은 9-slice 가 아니므로 줄 단위 잡티 정리를 하지 않는다
NO_CLEAN = {"btn_plus", "ic_up", "tag_navy"}
# 작게 구우면 모양이 뭉개지는 아이콘은 긴 변 도트 수를 따로 정한다 (화면 표시는 2배)
FIT = {"ic_up": 20}


def outline_px(crop: np.ndarray) -> int:
    """왼쪽 가운데 줄에서 처음 만나는 남색 구간 길이."""
    row = crop[crop.shape[0] // 2]
    run, started = 0, False
    for px in row:
        if px[3] == 0:
            if started:
                break
            continue
        if np.abs(px[:3].astype(int) - NAVY).sum() < 90:
            run += 1
            started = True
        elif started:
            break
    return run


def _mode(px: np.ndarray):
    keys = [tuple(v) for v in px.reshape(-1, 4)]
    return max(set(keys), key=keys.count)


def clean(img: Image.Image, edge: int = 4) -> Image.Image:
    """잡티 정리: 모서리 장식(edge 도트)을 뺀 가운데 구간은 줄마다 가장 많은 색 하나로 통일한다.
    9-slice 로 늘어나는 부분이라 한 줄에 색이 하나여야 깔끔하게 늘어난다."""
    a = np.asarray(img).copy()
    h, w = a.shape[:2]
    if w > 2 * edge:
        for y in range(h):
            a[y, edge:w - edge] = _mode(a[y, edge:w - edge])
    if h > 2 * edge:
        for x in range(w):
            a[edge:h - edge, x] = _mode(a[edge:h - edge, x])
    return Image.fromarray(a, "RGBA")


def bake(fname: str, names, meta: dict):
    src = Image.open(INC / fname).convert("RGBA")
    keyed = _remove_background(np.asarray(src))
    cw, ch = src.width / 4, src.height / 4
    cells = {}
    for b in components(keyed[:, :, 3] > 0, step=2):
        if (b[2] - b[0]) * (b[3] - b[1]) < 1500:
            continue
        key = (int(((b[1] + b[3]) / 2) // ch), int(((b[0] + b[2]) / 2) // cw))
        o = cells.get(key)
        cells[key] = b if not o else (min(o[0], b[0]), min(o[1], b[1]), max(o[2], b[2]), max(o[3], b[3]))
    crops = {}
    for (r, c), b in cells.items():
        name = names[r][c] if r < len(names) else None
        if not name:
            continue
        # 정확한 알파 bbox 로 다시 맞춘다 (도트 격자가 외곽선 모서리에서 시작하도록)
        sub = keyed[b[1]:b[3], b[0]:b[2]]
        ys, xs = np.nonzero(sub[:, :, 3] > 0)
        crops[name] = sub[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    runs = [outline_px(a) for a in crops.values()]
    runs = [x for x in runs if x > 2]
    unit = float(np.median(runs)) if runs else src.width / 64
    print(fname, "단위", unit, "측정값", sorted(runs))
    for name, a in crops.items():
        w, h = max(3, round(a.shape[1] / unit)), max(3, round(a.shape[0] / unit))
        if name in FIT:
            k = FIT[name] / max(a.shape[:2])
            w, h = round(a.shape[1] * k), round(a.shape[0] * k)
        px = shade(Image.fromarray(a, "RGBA"), (w, h), outline=False, keep_bg=True)
        (px if name in NO_CLEAN else clean(px)).save(OUT / f"{name}.png")
        meta[name] = [w, h]
        print(" ", name, w, h)


def main():
    thick = OUT / "_thick"
    if not thick.exists():
        thick.mkdir()
        for row in sum(SHEETS.values(), []):
            for n in row:
                if n and (OUT / f"{n}.png").exists():
                    shutil.copy2(OUT / f"{n}.png", thick / f"{n}.png")
    meta_path = OUT / "sizes.json"
    meta = json.loads(meta_path.read_text(encoding="utf-8")) if meta_path.exists() else {}
    for fname, names in SHEETS.items():
        if (INC / fname).exists():
            bake(fname, names, meta)
    meta_path.write_text(json.dumps(meta, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
