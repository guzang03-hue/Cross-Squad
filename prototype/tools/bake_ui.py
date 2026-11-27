"""GPT 로 뽑은 플랫 시트를 잘라 픽셀 셰이더로 굽는다.

  python tools/bake_ui.py

시트마다 격자(열, 행)와 칸별 이름을 정의한다. 각 칸에서 마젠타가 아닌 영역의 bbox 를 잘라내고,
모든 요소를 같은 배율(원본 SRC_PER_DOT 픽셀당 도트 1개)로 축소한다.
그래서 버튼, 패널, 슬롯의 외곽선 두께와 도트 크기가 서로 같다.
생성 이미지에 이미 남색 외곽선이 있으므로 셰이더 외곽선은 덧붙이지 않는다.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from pixel_shader import _remove_background, shade  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
INCOMING = ROOT / "tools" / "incoming"
OUT = ROOT / "assets" / "px"

SHEETS = {
    "flat_ui_kit.png": {
        "grid": (4, 4),
        "dot": 8.5,
        "names": [
            ["panel_parchment", "panel_stone", "panel_wood", "panel_cloth"],
            ["btn_blue", "btn_red", "btn_gold", "btn_wood"],
            ["slot_frame", "slot_locked", "scroll_track", "scroll_thumb"],
            ["bar_frame", "ribbon", "ring_avatar", "tab_wood"],
        ],
    },
    "flat_icons.png": {
        "grid": (5, 5),
        # 아이콘은 배율 대신 긴 변 도트 수를 정한다 (UI 아이콘 16, 상자 32, 카드 뒷면 32)
        "fit": {"default": 16, "chest_common": 32, "chest_rare": 32, "chest_epic": 32, "chest_legend": 32,
                "chest_common_open": 32, "chest_rare_open": 32, "chest_epic_open": 32, "chest_legend_open": 32,
                "card_back": 32, "castle": 24},
        "names": [
            ["ic_gold", "ic_gem", "ic_trophy", "ic_sword", "ic_heart"],
            ["ic_shield", "ic_timer", "ic_lock", "ic_star", "ic_vs"],
            ["ic_tab_map", "ic_tab_barracks", "ic_tab_shop", "flag_blue", "flag_red"],
            ["chest_common", "chest_rare", "chest_epic", "chest_legend", "card_back"],
            ["chest_common_open", "chest_rare_open", "chest_epic_open", "chest_legend_open", "castle"],
        ],
        # 크게 보여 줄 때 쓰는 버전: 도트 수를 늘려 화면 3px 도트 밀도를 유지한다
        "big": {
            (2, 3): ("flag_blue_l", 32), (2, 4): ("flag_red_l", 32), (1, 4): ("ic_vs_l", 32),
            (3, 0): ("chest_common_l", 64), (3, 1): ("chest_rare_l", 64), (3, 2): ("chest_epic_l", 64), (3, 3): ("chest_legend_l", 64),
            (4, 0): ("chest_common_open_l", 64), (4, 1): ("chest_rare_open_l", 64), (4, 2): ("chest_epic_open_l", 64), (4, 3): ("chest_legend_open_l", 64),
        },
    },
    # 다시 그린 상자 8종 (얼룩 없는 판). flat_icons.png 의 상자를 덮어쓴다
    "regen/chests.png": {
        "grid": (4, 2),
        "fit": {"default": 32},
        "names": [
            ["chest_common", "chest_rare", "chest_epic", "chest_legend"],
            ["chest_common_open", "chest_rare_open", "chest_epic_open", "chest_legend_open"],
        ],
        "big": {(r, c): (n + "_l", 64) for r, row in enumerate([
            ["chest_common", "chest_rare", "chest_epic", "chest_legend"],
            ["chest_common_open", "chest_rare_open", "chest_epic_open", "chest_legend_open"],
        ]) for c, n in enumerate(row)},
    },
    "flat_layout_b.png": {
        "grid": (4, 4),
        "fit": {"default": 16, "card_blue": 32, "card_red": 32, "card_green": 32, "card_stone": 32, "map_pad": 16, "hp_frame": 24},
        "names": [
            ["card_blue", "card_red", "card_green", "card_stone"],
            ["map_pad", "sel_ring", "timer_badge", "hp_frame"],
            ["ic_undo", "ic_broom", "ic_wand", "ic_check"],
            ["ic_fast", "ic_flag_white", "ic_close", "ic_gear"],
        ],
    },
    # 스킬 아이콘: 배지째로 16도트, assets/px/skills 에 저장
    "flat_skills.png": {
        "grid": (4, 4),
        "fit": {"default": 20},
        "outdir": "skills",
        "names": [
            ["taunt", "shieldSelf", "pierce", "blink"],
            ["snipe", "crossBlast", "healLowest", "knockback"],
            ["quake", "volley", "healAll", "rage"],
            ["guardAura", "poison", "freeze", "execute"],
        ],
    },
    # 신규 영웅 스킬 아이콘 8개
    "flat_skills2.png": {
        "grid": (4, 2),
        "fit": {"default": 20},
        "outdir": "skills",
        "names": [
            ["stunShot", "meditate", "haste", "shadowStrike"],
            ["firebomb", "stoneSkin", "spearThrow", "meteor"],
        ],
    },
    # 하단 탭 로비 아이콘 (Codex 단일 아이콘)
    "flat_icon_lobby.png": {
        "grid": (1, 1),
        "fit": {"default": 14},  # 다른 탭 아이콘과 같은 16도트 높이: 그림 14도트 + 셰이더 외곽선 위아래 1도트
        "outline": True,
        "names": [["ic_tab_lobby"]],
    },
    # 레이아웃 구조물: 격자가 아니라 덩어리를 읽는 순서(위에서 아래, 왼쪽에서 오른쪽)대로 이름을 붙인다
    "flat_layout_a.png": {
        "auto": ["lay_header", "lay_shelf", "lay_bottombar", "lay_scroll", "lay_scoreboard", "lay_tray"],
        "dot": 6.4,
    },
}


def item_bbox(cell: Image.Image):
    a = _remove_background(np.asarray(cell.convert("RGBA")))
    m = a[:, :, 3] > 0
    ys, xs = np.nonzero(m)
    if len(xs) == 0:
        return None, None
    return (xs.min(), ys.min(), xs.max() + 1, ys.max() + 1), Image.fromarray(a, "RGBA")


def components(mask: np.ndarray, step: int = 4):
    """마스크의 연결 덩어리 bbox 목록 (속도를 위해 step 배 축소한 격자에서 찾는다)."""
    from collections import deque
    small = mask[::step, ::step]
    h, w = small.shape
    seen = np.zeros_like(small, bool)
    boxes = []
    for y0, x0 in zip(*np.nonzero(small)):
        if seen[y0, x0]:
            continue
        q = deque([(y0, x0)])
        seen[y0, x0] = True
        x1 = x2 = x0
        y1 = y2 = y0
        cnt = 0
        while q:
            y, x = q.popleft()
            cnt += 1
            x1, x2, y1, y2 = min(x1, x), max(x2, x), min(y1, y), max(y2, y)
            for yy in (y - 1, y, y + 1):
                for xx in (x - 1, x, x + 1):
                    if 0 <= yy < h and 0 <= xx < w and small[yy, xx] and not seen[yy, xx]:
                        seen[yy, xx] = True
                        q.append((yy, xx))
        if cnt >= 6:
            boxes.append((x1 * step, y1 * step, (x2 + 1) * step, (y2 + 1) * step))
    return boxes


def bake_auto(fname: str, spec: dict, meta: dict):
    src = Image.open(INCOMING / fname).convert("RGBA")
    keyed = Image.fromarray(_remove_background(np.asarray(src)), "RGBA")
    boxes = [b for b in components(np.asarray(keyed)[:, :, 3] > 0) if (b[2] - b[0]) * (b[3] - b[1]) > 4000]
    # 같은 줄 판정: 세로 중심 차이가 작으면 같은 줄
    boxes.sort(key=lambda b: (b[1] + b[3]) / 2)
    rows, cur = [], []
    for b in boxes:
        if cur and (b[1] + b[3]) / 2 - (cur[-1][1] + cur[-1][3]) / 2 > 60 and b[1] > max(c[3] for c in cur) - 20:
            rows.append(cur)
            cur = []
        cur.append(b)
    if cur:
        rows.append(cur)
    ordered = [b for r in rows for b in sorted(r, key=lambda b: b[0])]
    for name, box in zip(spec["auto"], ordered):
        crop = keyed.crop((max(0, box[0] - 2), max(0, box[1] - 2), box[2] + 2, box[3] + 2))
        w, h = max(4, round(crop.width / spec["dot"])), max(4, round(crop.height / spec["dot"]))
        shade(crop, (w, h), outline=False, keep_bg=True).save(OUT / "ui" / f"{name}.png")
        meta[name] = [w, h]
        print(name, w, h)


def bake_sheet(fname: str, spec: dict, meta: dict):
    if "auto" in spec:
        return bake_auto(fname, spec, meta)
    src = Image.open(INCOMING / fname).convert("RGBA")
    keyed = Image.fromarray(_remove_background(np.asarray(src)), "RGBA")
    cols, rows = spec["grid"]
    cw, ch = src.width / cols, src.height / rows
    cells: dict = {}
    for b in components(np.asarray(keyed)[:, :, 3] > 0):
        cx, cy = (b[0] + b[2]) / 2, (b[1] + b[3]) / 2
        key = (min(rows - 1, int(cy // ch)), min(cols - 1, int(cx // cw)))
        o = cells.get(key)
        cells[key] = b if not o else (min(o[0], b[0]), min(o[1], b[1]), max(o[2], b[2]), max(o[3], b[3]))
    for r, row in enumerate(spec["names"]):
        for c, name in enumerate(row):
            if not name:
                continue
            box = cells.get((r, c))
            if not box:
                print("빈 칸", name)
                continue
            box = (max(0, box[0] - 2), max(0, box[1] - 2), min(src.width, box[2] + 2), min(src.height, box[3] + 2))
            crop = keyed.crop(box)
            # 덩어리 bbox 안쪽에 남은 다른 요소 조각 제거: 이 칸 중심과 이어진 영역만 남기기는 생략하고 bbox 그대로 사용
            if "fit" in spec:
                n = spec["fit"].get(name, spec["fit"]["default"])
                k = n / max(crop.width, crop.height)
            else:
                k = 1 / spec["dot"]
            w = max(4, round(crop.width * k))
            h = max(4, round(crop.height * k))
            if spec.get("outline"):
                # 셰이더 외곽선(1도트)이 들어갈 자리: 사방에 1도트만큼 투명 여백을 두고 2도트 큰 캔버스로 굽는다
                pad = round(1 / k)
                padded = Image.new("RGBA", (crop.width + pad * 2, crop.height + pad * 2))
                padded.paste(crop, (pad, pad))
                crop, w, h = padded, w + 2, h + 2
            px = shade(crop, (w, h), outline=spec.get("outline", False), keep_bg=True)
            (OUT / spec.get("outdir", "ui")).mkdir(parents=True, exist_ok=True)
            px.save(OUT / spec.get("outdir", "ui") / f"{name}.png")
            meta[name] = [w, h]
            print(name, w, h)
    for (r, c), (name, n) in spec.get("big", {}).items():
        box = cells[(r, c)]
        crop = keyed.crop((max(0, box[0] - 2), max(0, box[1] - 2), box[2] + 2, box[3] + 2))
        k = n / max(crop.width, crop.height)
        shade(crop, (round(crop.width * k), round(crop.height * k)), outline=False, keep_bg=True).save(OUT / "ui" / f"{name}.png")
        print(name, round(crop.width * k), round(crop.height * k))


def main():
    (OUT / "ui").mkdir(parents=True, exist_ok=True)
    meta = {}
    for fname, spec in SHEETS.items():
        if (INCOMING / fname).exists():
            bake_sheet(fname, spec, meta)
    (OUT / "ui" / "sizes.json").write_text(json.dumps(meta, indent=1), encoding="utf-8")
    # 패널, 버튼, 카드 프레임 등은 얇은 테두리 키트로 덮어쓴다
    import bake_thin
    bake_thin.main()


if __name__ == "__main__":
    main()
