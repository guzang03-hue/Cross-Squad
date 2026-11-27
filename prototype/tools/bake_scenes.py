"""배경과 보드를 픽셀 셰이더로 굽는다.

  python tools/bake_scenes.py

화면은 480x1120 고정 프레임이고 도트 하나는 3화면px 이다. 그래서 전체 화면 배경은 160x373 도트로 굽는다.
보드는 4x8 칸, 칸당 32도트라서 128x256 도트다. 칸 경계 표시는 생성 이미지가 아니라 여기서 코드로 찍는다.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from pixel_shader import shade  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
INC = ROOT / "tools" / "incoming"
OUT = ROOT / "assets" / "px"
SCREEN = (160, 373)


def stretch_rows(im: Image.Image, bands, target_h: int) -> Image.Image:
    """bands: [(y0, y1, 늘림 여부)]. 늘리는 구간만 균등하게 키워 전체 높이를 target_h 로 맞춘다."""
    fixed = sum(y1 - y0 for y0, y1, s in bands if not s)
    stretch = sum(y1 - y0 for y0, y1, s in bands if s)
    k = (target_h - fixed) / stretch
    parts = []
    for y0, y1, s in bands:
        p = im.crop((0, y0, im.width, y1))
        if s:
            p = p.resize((im.width, round((y1 - y0) * k)), Image.LANCZOS)
        parts.append(p)
    out = Image.new(im.mode, (im.width, sum(p.height for p in parts)))
    y = 0
    for p in parts:
        out.paste(p, (0, y))
        y += p.height
    return out.resize((im.width, target_h), Image.LANCZOS)


def bake_board():
    src = Image.open(INC / "flat_board.png").convert("RGBA")
    tall = stretch_rows(src, [(0, 110, False), (110, 640, True), (640, 900, False), (900, 1425, True), (1425, 1536, False)], 2048)
    px = shade(tall, (128, 256), outline=False, keep_bg=True)
    a = np.asarray(px).copy()
    # 칸 꼭짓점마다 작은 십자 표시. 진한 초록 한 단계로만 찍어 플랫하게 유지
    mark = np.array([18, 122, 71, 255], np.uint8)
    for r in range(1, 8):
        for c in range(1, 4):
            y, x = r * 32, c * 32
            if r == 4:
                continue  # 강 위에는 표시하지 않음
            for dy, dx in ((0, 0), (-1, 0), (0, -1), (-1, -1), (0, 1), (-1, 1), (0, -2), (-1, -2), (1, 0), (1, -1), (-2, 0), (-2, -1)):
                a[y + dy, x + dx] = mark
    Image.fromarray(a, "RGBA").save(OUT / "board.png")
    print("board", px.size)


def bake_board_colosseum():
    """콜로세움 모래 보드 (Codex 생성). 원본 비율이 1:2 가 아니고 위아래 칸 높이가 달라서,
    가로 이음선 위치를 찾아 줄마다 같은 높이로 펴서 4x8 칸이 32도트 격자에 정확히 맞게 한다."""
    src = Image.open(INC / "flat_board_colosseum.png").convert("RGB")
    a = np.asarray(src).astype(int)
    # 왼쪽 첫 칸 안쪽 세로 띠의 밝기 평균: 이음선과 가운데 구분선은 어둡다
    band = a[:, int(src.width * 0.05):int(src.width * 0.2)].mean(axis=(1, 2))
    dark = band < (np.median(band) - 18)
    runs, y = [], 0
    while y < len(dark):
        if dark[y]:
            y0 = y
            while y < len(dark) and dark[y]:
                y += 1
            runs.append((y0, y))
        y += 1
    mids = [(y0 + y1) / 2 for y0, y1 in runs if y1 - y0 >= 2]
    # 그림 맨 위아래 가장자리는 빼고, 가운데 구분선처럼 두 줄로 잡힌 선(40px 이내)은 하나로 합친다
    mids = [m for m in mids if 10 < m < src.height - 10]
    merged = []
    for m in mids:
        if merged and m - merged[-1][-1] < 40:
            merged[-1].append(m)
        else:
            merged.append([m])
    mids = [sum(g) / len(g) for g in merged]
    if len(mids) != 7:
        raise SystemExit(f"보드 이음선을 7개 찾지 못함: {[round(m) for m in mids]}")
    edges = [0] + mids + [src.height]
    rows = [src.crop((0, round(edges[i]), src.width, round(edges[i + 1]))).resize((1024, 256), Image.LANCZOS) for i in range(8)]
    tall = Image.new("RGB", (1024, 2048))
    for i, r in enumerate(rows):
        tall.paste(r, (0, i * 256))
    px = np.asarray(shade(tall.convert("RGBA"), (128, 256), outline=False, keep_bg=True)).copy()
    # 깔끔한 도트로 다시 찍기: 낡은 자국, 자갈, 풀, 얼룩은 모두 빼고 Codex 그림에서 쓰인 색만 가져온다.
    #   칸 = 두 바탕색 체크, 칸 경계 = 이음선 색 1도트, 가운데(126~129줄) = 남색 테두리 구분선
    flat = [tuple(v) for v in px.reshape(-1, 4)]
    light, dark = sorted(sorted(set(flat), key=flat.count)[-2:], key=lambda c: -sum(c[:3]))
    col = [tuple(v) for v in px[:, 31]] + [tuple(v) for v in px[:, 32]]
    seam = max((c for c in set(col) if c not in (light, dark) and c[3] == 255), key=col.count)  # 칸 경계 세로줄에서 가장 많은 색
    navy = (27, 35, 64, 255)
    out = np.zeros_like(px)
    for y in range(256):
        for x in range(128):
            out[y, x] = light if (x // 32 + y // 32) % 2 == 0 else dark
            if (x % 32 == 0 and x) or (y % 32 == 0 and y):
                out[y, x] = seam
    out[126, :] = navy
    out[127:129, :] = seam
    out[129, :] = navy
    # 가운데: 두 진영 보드를 4칸 모두 다리로 잇는다 (Codex 플랫 다리 띠를 12도트 높이로 구워 122~133줄에)
    if (INC / "flat_bridge_strip.png").exists():
        strip = Image.open(INC / "flat_bridge_strip.png").convert("RGBA")
        b = np.asarray(shade(strip, (128, 12), outline=False, keep_bg=True))
        solid = b[:, :, 3] > 0
        out[122:134][solid] = b[solid]
    px = out
    Image.fromarray(px, "RGBA").save(OUT / "board.png")
    print("board colosseum", [round(e) for e in edges])


def _seams(profile, length, n_inner, margin, merge):
    """밝기 프로필에서 어두운 이음선 위치를 찾아 안쪽 경계 n_inner 개를 돌려준다.
    테두리 벽 선(margin 안쪽)은 빼고, 해자처럼 merge 픽셀 안에 붙은 두 선은 가운데 하나로 합친다."""
    dark = profile < (np.median(profile) - 25)
    runs, y = [], 0
    while y < length:
        if dark[y]:
            y0 = y
            while y < length and dark[y]:
                y += 1
            runs.append((y0 + y) / 2)
        y += 1
    runs = [r for r in runs if margin < r < length - margin]
    merged = []
    for r in runs:
        if merged and r - merged[-1][-1] < merge:
            merged[-1].append(r)
        else:
            merged.append([r])
    mids = [(g[0] + g[-1]) / 2 for g in merged]
    if len(mids) != n_inner:
        raise SystemExit(f"이음선 {n_inner}개를 찾지 못함: {[round(m) for m in mids]}")
    return mids


def bake_board_v2(name: str):
    """콜로세움 보드 v2 (Codex 생성): 테두리 벽 때문에 칸 크기가 조금씩 다르므로
    가로 이음선 7개, 세로 이음선 3개를 찾아 4x8 칸을 정확히 32도트 격자로 편 뒤 굽는다.
    해자 위아래 두 선은 하나로 합쳐 해자 가운데가 진영 경계가 되게 한다."""
    src = Image.open(INC / name).convert("RGBA")
    a = np.asarray(src.convert("RGB")).astype(int)
    h, w = a.shape[:2]
    # 가로 이음선: 두 번째 열 안쪽 세로 띠의 밝기, 세로 이음선: 두 번째 줄 안쪽 가로 띠의 밝기
    rows = _seams(a[:, int(w * 0.3):int(w * 0.45)].mean(axis=(1, 2)), h, 7, h * 0.05, h * 0.06)
    cols = _seams(a[int(h * 0.15):int(h * 0.22)].mean(axis=(0, 2)), w, 3, w * 0.08, w * 0.04)
    ye = [0] + rows + [h]
    xe = [0] + cols + [w]
    T = 256
    big = Image.new("RGBA", (4 * T, 8 * T))
    for r in range(8):
        for c in range(4):
            tile = src.crop((round(xe[c]), round(ye[r]), round(xe[c + 1]), round(ye[r + 1]))).resize((T, T), Image.LANCZOS)
            big.paste(tile, (c * T, r * T))
    px = np.asarray(shade(big, (128, 256), outline=False, keep_bg=True)).copy()
    # 잡티 정리: 칸 안쪽에서 바닥색과 비슷한 색(거리 60 이내)은 그 칸 바닥색 하나로. 깃발, 횃불, 다리, 벽은 그대로
    for ty in range(8):
        for tx in range(4):
            t = px[ty * 32 + 2:ty * 32 + 30, tx * 32 + 2:tx * 32 + 30]
            keys = [tuple(v) for v in t.reshape(-1, 4)]
            base = np.array(max(set(keys), key=keys.count), int)
            d = np.abs(t.astype(int) - base).sum(axis=2)
            t[(d > 0) & (d < 60)] = base.astype(np.uint8)
    # 칸 경계: 셰이더 팔레트에서 체크 무늬 두 색이 하나로 합쳐지므로, 바닥색보다 15% 어두운 1도트 이음선을 다시 찍는다.
    # 테두리 벽(바깥 3도트)과 해자(124~131줄)는 건드리지 않는다. 바닥색 위에만 찍어 깃발, 횃불은 가리지 않는다
    for ty in range(8):
        for tx in range(4):
            t = px[ty * 32:(ty + 1) * 32, tx * 32:(tx + 1) * 32]
            inner = t[4:28, 4:28]
            keys = [tuple(v) for v in inner.reshape(-1, 4)]
            base = max(set(keys), key=keys.count)
            line = np.array([int(base[0] * 0.85), int(base[1] * 0.85), int(base[2] * 0.85), 255], np.uint8)
            is_base = (t == np.array(base, np.uint8)).all(axis=2)
            ys = [0] if ty else []
            xs = [0] if tx else []
            for y in ys:
                for x in range(3, 29) if tx in (0, 3) else range(32):
                    if 3 <= tx * 32 + x < 125 and not (120 <= ty * 32 + y <= 135) and is_base[y, x]:
                        t[y, x] = line
            for x in xs:
                for y in range(32):
                    if 3 <= ty * 32 + y < 253 and not (120 <= ty * 32 + y <= 135) and is_base[y, x]:
                        t[y, x] = line
    Image.fromarray(px, "RGBA").save(OUT / "board.png")
    print("board v2", name, [round(v) for v in rows], [round(v) for v in cols])


def bake_bg(name: str, out_name: str):
    src = Image.open(INC / name).convert("RGBA")
    # 화면 비율(160:373)로 가운데를 잘라 맞춘다 (cover)
    tw, th = SCREEN
    s = max(tw / src.width, th / src.height)
    cw, ch = round(tw / s), round(th / s)
    x0 = (src.width - cw) // 2
    y0 = (src.height - ch) // 2
    crop = src.crop((x0, y0, x0 + cw, y0 + ch))
    shade(crop, SCREEN, outline=False, keep_bg=True).save(OUT / out_name)
    print(out_name, (x0, y0, cw, ch))


def bake_bg_stretch(name: str, out_name: str, bands):
    """가로 전체를 살리고 bands 중 늘림 구간(모래 바닥)만 세로로 늘려 화면 비율(160:373)에 맞춘다.
    cover 로 자르면 양옆 벽과 횃불이 잘려 나가는 배경에 쓴다."""
    src = Image.open(INC / name).convert("RGBA")
    tw, th = SCREEN
    tall = stretch_rows(src, bands, round(src.width * th / tw))
    shade(tall, SCREEN, outline=False, keep_bg=True).save(OUT / out_name)
    print(out_name, tall.size)


def bake_result():
    """결과 배경은 양쪽 탑의 깃대가 보여야 하므로 가로 전체를 살리고, 아래쪽 모자란 높이는 돌바닥 줄을 반복해 채운다.
    깃대 꼭대기 위치(도트): 왼쪽 (24, 45), 오른쪽 (136, 45)."""
    src = Image.open(INC / "flat_bg_result.png").convert("RGBA")
    tw, th = SCREEN
    h = round(src.height * tw / src.width)
    top = shade(src, (tw, h), outline=False, keep_bg=True)
    out = Image.new("RGBA", SCREEN)
    cut = 205  # 이 줄 아래에 덤불이 있다
    out.paste(top.crop((0, 0, tw, cut)), (0, 0))
    band = top.crop((0, 165, tw, cut))
    tail = top.crop((0, cut, tw, h))
    y = cut
    while y < th - tail.height:
        out.paste(band, (0, y))
        y += band.height
    out.paste(tail, (0, th - tail.height))
    out.save(OUT / "bg_result.png")
    print("bg_result.png", h)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    if (INC / "flat_board_v2c.png").exists():  # v2b 에서 다리만 1.7배 넓힌 판
        bake_board_v2("flat_board_v2c.png")
    elif (INC / "flat_board_v2b.png").exists():
        bake_board_v2("flat_board_v2b.png")
    elif (INC / "flat_board_colosseum.png").exists():
        bake_board_colosseum()
    elif (INC / "flat_board.png").exists():
        bake_board()
    if (INC / "flat_map_lobby.png").exists():
        bake_bg("flat_map_lobby.png", "bg_map.png")
    if (INC / "flat_bg_result.png").exists():
        bake_result()
    # 다시 그린 배경(regen)이 있으면 그것을 쓴다. 가로를 다 살리고 모래 구간만 늘린다
    if (INC / "regen" / "bg_lobby.png").exists():
        bake_bg_stretch("regen/bg_lobby.png", "bg_lobby.png", [(0, 580, False), (580, 1500, True), (1500, 1596, False)])
    elif (INC / "flat_bg_lobby.png").exists():
        bake_bg("flat_bg_lobby.png", "bg_lobby.png")
    # 전투 배경: 콜로세움 경기장 (없으면 결과 배경 아래쪽 돌바닥 마당)
    if (INC / "regen" / "bg_battle.png").exists() or (INC / "flat_bg_battle.png").exists():
        if (INC / "regen" / "bg_battle.png").exists():
            bake_bg_stretch("regen/bg_battle.png", "bg_battle.png", [(0, 160, False), (160, 1420, True), (1420, 1596, False)])
        else:
            bake_bg("flat_bg_battle.png", "bg_battle.png")
        # 위쪽 점수판(화면 0~96px = 32도트)이 관중석을 가리므로, 그 자리는 가운데 모래색으로 채우고
        # 상대 관중석과 빨간 깃발(0~28도트)을 20~48도트로 내려 점수판 바로 아래에서 보이게 한다
        bg = Image.open(OUT / "bg_battle.png").convert("RGBA")
        sand = bg.getpixel((80, 180))
        out = Image.new("RGBA", bg.size, sand)
        out.paste(bg.crop((0, 0, bg.width, 28)), (0, 20))
        out.paste(bg.crop((0, 28, bg.width, bg.height - 20)), (0, 48))
        out.save(OUT / "bg_battle.png")
    elif (INC / "flat_bg_result.png").exists():
        src = Image.open(INC / "flat_bg_result.png").convert("RGBA")
        yard = src.crop((0, 880, src.width, src.height))
        cw = round(yard.height * SCREEN[0] / SCREEN[1])
        x0 = (yard.width - cw) // 2
        shade(yard.crop((x0, 0, x0 + cw, yard.height)), SCREEN, outline=False, keep_bg=True).save(OUT / "bg_battle.png")
        print("bg_battle.png")


if __name__ == "__main__":
    main()
