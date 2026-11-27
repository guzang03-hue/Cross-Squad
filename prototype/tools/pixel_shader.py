"""플랫 픽셀 셰이더 (이미지에 굽는 방식)

모든 게임 이미지를 같은 규칙으로 저해상도 픽셀 아트로 변환한다.
화면에서는 CSS image-rendering: pixelated 로 약 3배 확대해 표시하므로
결과 PNG 한 픽셀이 화면의 도트 하나가 된다.

처리 순서
1. 배경 제거: 가장자리와 이어진 마젠타 또는 흰 배경을 투명으로 바꾼다.
2. 축소: 지정한 격자 크기로 박스 평균 축소한다.
3. 알파 이진화: 반투명을 없앤다.
4. 팔레트 양자화: 고정 팔레트에서 가장 가까운 색으로 바꾼다.
5. 외곽선: 투명 픽셀 중 불투명 픽셀과 맞닿은 칸을 남색으로 칠한다(옵션).

사용 예
  python tools/pixel_shader.py sprite in.png out.png            캐릭터 40x40 캔버스
  python tools/pixel_shader.py fit in.png out.png 160 373       지정 크기로 맞춤
  python tools/pixel_shader.py scale in.png out.png 0.25        비율 축소
"""
from __future__ import annotations

import sys
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image

OUTLINE = (27, 35, 64)

PALETTE_HEX = [
    # 외곽선과 어두운 톤
    "1b2340", "2c3566", "4a5276",
    # 나: 로열 블루
    "1d3aa8", "2f5bea", "6d8ef5", "b9cbff",
    # 상대: 크림슨
    "a8261f", "e0413b", "f07a6e", "ffc2b8",
    # 금색
    "c9810b", "f5b324", "ffe08a",
    # 에메랄드와 초록, 올리브(상대 진영 풀밭)
    "127a47", "1fa463", "7fd88a", "c9f2c4", "7aa83e", "9cc95a",
    # 양피지와 크림
    "fff3dc", "e9cfa0", "c9a66b",
    # 돌
    "5d6488", "8a93b5", "c3c9df",
    # 나무와 갈색
    "5a3a2a", "8a5a3b", "c08552",
    # 피부
    "ffd9b8", "e8a982",
    # 보라
    "5b2a8e", "8e44d6", "b77ee8",
    # 하늘과 물
    "3f8fd8", "9fd3ff", "d9f0ff",
    # 흰색
    "ffffff",
]
PALETTE = np.array([[int(h[i:i + 2], 16) for i in (0, 2, 4)] for h in PALETTE_HEX], dtype=np.float32)


def _remove_background(a: np.ndarray) -> np.ndarray:
    """가장자리에서 이어진 마젠타, 흰색, 투명 영역만 지운다. 안쪽 흰 옷과 하이라이트는 보존."""
    rgb = a[:, :, :3].astype(np.int16)
    r, g, b = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
    magenta = (r > 200) & (g < 90) & (b > 200)
    white = (rgb.min(2) > 235) & ((rgb.max(2) - rgb.min(2)) < 20)
    cand = magenta | white | (a[:, :, 3] < 64)
    h, w = cand.shape
    seen = np.zeros_like(cand)
    q = deque()
    for x in range(w):
        for y in (0, h - 1):
            if cand[y, x] and not seen[y, x]:
                seen[y, x] = True
                q.append((y, x))
    for y in range(h):
        for x in (0, w - 1):
            if cand[y, x] and not seen[y, x]:
                seen[y, x] = True
                q.append((y, x))
    while q:
        y, x = q.popleft()
        for yy, xx in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1)):
            if 0 <= yy < h and 0 <= xx < w and cand[yy, xx] and not seen[yy, xx]:
                seen[yy, xx] = True
                q.append((yy, xx))
    out = a.copy()
    out[seen, 3] = 0
    # 마젠타 번짐 제거: 남은 픽셀 중 마젠타 기운이 강한 것도 투명 처리
    fringe = (r > 170) & (g < 110) & (b > 170)
    out[fringe, 3] = 0
    return out


def unify_colors(images: list[Image.Image], n: int = 32) -> list[Image.Image]:
    """여러 장(한 영웅의 여러 자세 등)의 색을 한꺼번에 n개로 묶은 뒤, 묶음마다 팔레트 색 하나로 바꾼다.
    회색 돌이나 주황 옷처럼 팔레트 두 색 사이에 걸린 색이 픽셀마다 다르게 골라져 얼룩지는 것을 막는다.
    팔레트를 고를 때 채도 차이도 따져서, 회색이 황토색으로 가거나 주황이 분홍으로 가지 않게 한다.
    결과는 팔레트 색만 쓰는 이미지라서 shade() 에 그대로 넘기면 된다."""
    arrs = [np.asarray(im.convert("RGBA")) for im in images]
    pix = np.concatenate([a[a[:, :, 3] >= 128][:, :3] for a in arrs])
    q = Image.fromarray(pix[None].astype(np.uint8)).quantize(
        colors=n, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    centers = np.array(q.getpalette()[:n * 3], dtype=np.float32).reshape(-1, 3)
    wts = np.array([0.30, 0.59, 0.11], dtype=np.float32) * 3
    chroma = lambda c: c.max(-1) - c.min(-1)  # noqa: E731
    d = (((centers[:, None, :] - PALETTE[None]) ** 2) * wts).sum(2)
    d += 1.5 * (chroma(centers)[:, None] - chroma(PALETTE)[None]) ** 2
    mapped = PALETTE[d.argmin(1)].astype(np.uint8)
    outs = []
    for a in arrs:
        idx = np.asarray(Image.fromarray(a[:, :, :3]).quantize(palette=q, dither=Image.Dither.NONE))
        b = a.copy()
        b[:, :, :3] = mapped[np.minimum(idx, len(mapped) - 1)]
        outs.append(Image.fromarray(b, "RGBA"))
    return outs


def quantize(rgb: np.ndarray) -> np.ndarray:
    """가중 RGB 거리로 가장 가까운 팔레트 색을 고른다."""
    flat = rgb.reshape(-1, 3).astype(np.float32)
    wts = np.array([0.30, 0.59, 0.11], dtype=np.float32) * 3
    d = (((flat[:, None, :] - PALETTE[None, :, :]) ** 2) * wts).sum(2)
    idx = d.argmin(1)
    return PALETTE[idx].reshape(rgb.shape).astype(np.uint8)


def _downscale(img: Image.Image, size: tuple[int, int]) -> np.ndarray:
    """알파 가중 박스 축소. 투명 배경색이 가장자리 색에 섞이지 않게 한다."""
    a = np.asarray(img.convert("RGBA")).astype(np.float32)
    alpha = a[:, :, 3:4] / 255.0
    premul = np.concatenate([a[:, :, :3] * alpha, alpha * 255.0], axis=2)
    small = np.asarray(Image.fromarray(premul.clip(0, 255).astype(np.uint8), "RGBA").resize(size, Image.BOX)).astype(np.float32)
    al = small[:, :, 3:4] / 255.0
    rgb = np.where(al > 0, small[:, :, :3] / np.maximum(al, 1e-3), 0)
    return np.concatenate([rgb.clip(0, 255), small[:, :, 3:4]], axis=2).astype(np.uint8)


def _mode_downscale(a: np.ndarray, size: tuple[int, int], line_bias: float = 0.30) -> tuple[np.ndarray, np.ndarray]:
    """원본을 먼저 팔레트로 양자화한 뒤, 각 블록에서 가장 많이 나온 색을 고른다.
    평균을 내지 않으므로 면이 얼룩 없이 단색으로 남는다.
    외곽선 색은 블록 면적의 line_bias 이상이면 우선 선택해 얇은 선이 끊기지 않게 한다."""
    h, w = a.shape[:2]
    tw, th = size
    flat = a[:, :, :3].reshape(-1, 3).astype(np.float32)
    wts = np.array([0.30, 0.59, 0.11], dtype=np.float32) * 3
    # 메모리를 아끼려고 나눠서 양자화
    idx = np.empty(len(flat), np.int16)
    for s in range(0, len(flat), 200000):
        part = flat[s:s + 200000]
        idx[s:s + 200000] = (((part[:, None, :] - PALETTE[None]) ** 2) * wts).sum(2).argmin(1)
    idx = idx.reshape(h, w)
    opaque_src = a[:, :, 3] >= 128
    ys = np.linspace(0, h, th + 1).astype(int)
    xs = np.linspace(0, w, tw + 1).astype(int)
    out_idx = np.zeros((th, tw), np.int16)
    out_op = np.zeros((th, tw), bool)
    npal = len(PALETTE)
    for j in range(th):
        for i in range(tw):
            blk_op = opaque_src[ys[j]:ys[j + 1], xs[i]:xs[i + 1]]
            if blk_op.size == 0 or blk_op.mean() < 0.45:
                continue
            blk = idx[ys[j]:ys[j + 1], xs[i]:xs[i + 1]][blk_op]
            cnt = np.bincount(blk, minlength=npal)
            out_op[j, i] = True
            if cnt[0] >= line_bias * blk.size:
                out_idx[j, i] = 0
                continue
            # 색이 고른 블록은 평균색을 양자화한다. 팔레트 두 색 사이의 색이 블록마다 다르게 골라지는 얼룩을 막는다
            src_blk = a[ys[j]:ys[j + 1], xs[i]:xs[i + 1], :3][blk_op & (idx[ys[j]:ys[j + 1], xs[i]:xs[i + 1]] != 0)]
            if len(src_blk) and src_blk.std(0).max() < 22:
                m = src_blk.mean(0).astype(np.float32)
                out_idx[j, i] = (((PALETTE - m) ** 2) * wts).sum(1).argmin()
            else:
                out_idx[j, i] = cnt.argmax()
    return despeckle(out_idx, out_op), out_op


def despeckle(idx: np.ndarray, op: np.ndarray, iters: int = 2, need: int = 5) -> np.ndarray:
    """외곽선이 아닌 도트 중 주변 8칸의 다수(need 이상)가 다른 한 색이면 그 색으로 바꾼다. 고립된 얼룩 제거."""
    h, w = idx.shape
    for _ in range(iters):
        new = idx.copy()
        for y in range(h):
            for x in range(w):
                if not op[y, x] or idx[y, x] == 0:
                    continue
                vals = [idx[yy, xx] for yy in range(max(0, y - 1), min(h, y + 2))
                        for xx in range(max(0, x - 1), min(w, x + 2))
                        if (yy, xx) != (y, x) and op[yy, xx] and idx[yy, xx] != 0]
                if not vals:
                    continue
                v, c = np.unique(vals, return_counts=True)
                k = c.argmax()
                same = int((np.asarray(vals) == idx[y, x]).sum())
                # 같은 색 이웃이 1개 이하인 고립 도트만 바꾼다. 가는 선(이웃 2개 이상)은 보존된다
                if v[k] != idx[y, x] and c[k] >= need and same <= 1:
                    new[y, x] = v[k]
        idx = new
    return idx


def shade(img: Image.Image, size: tuple[int, int], outline: bool = True, keep_bg: bool = False,
          alpha_cut: int = 110) -> Image.Image:
    a = np.asarray(img.convert("RGBA"))
    if not keep_bg:
        a = _remove_background(a)
    pidx, opaque = _mode_downscale(a, size)
    rgb = PALETTE[pidx].astype(np.uint8)
    out = np.zeros((size[1], size[0], 4), np.uint8)
    out[opaque, :3] = rgb[opaque]
    out[opaque, 3] = 255
    if outline:
        m = opaque
        nb = np.zeros_like(m)
        nb[1:, :] |= m[:-1, :]
        nb[:-1, :] |= m[1:, :]
        nb[:, 1:] |= m[:, :-1]
        nb[:, :-1] |= m[:, 1:]
        edge = nb & ~m
        out[edge, :3] = OUTLINE
        out[edge, 3] = 255
    return Image.fromarray(out, "RGBA")


def shade_sprite(img: Image.Image, canvas: int = 40, fit: int = 34, baseline: int = 38) -> Image.Image:
    """캐릭터: 내용 bbox를 fit 픽셀 안에 맞추고 발을 baseline 줄에 둔 canvas x canvas 이미지."""
    a = _remove_background(np.asarray(img.convert("RGBA")))
    im = Image.fromarray(a, "RGBA")
    box = im.getchannel("A").point(lambda v: 255 if v >= 64 else 0).getbbox()
    if not box:
        return Image.new("RGBA", (canvas, canvas))
    crop = im.crop(box)
    s = fit / max(crop.width, crop.height)
    w, h = max(1, round(crop.width * s)), max(1, round(crop.height * s))
    small = shade(crop, (w, h), outline=False, keep_bg=True)
    out = Image.new("RGBA", (canvas, canvas))
    x = (canvas - w) // 2
    y = baseline - h
    out.alpha_composite(small, (x, max(0, y)))
    # 외곽선은 캔버스 위에서 다시 계산
    arr = np.asarray(out).copy()
    m = arr[:, :, 3] > 0
    nb = np.zeros_like(m)
    nb[1:, :] |= m[:-1, :]
    nb[:-1, :] |= m[1:, :]
    nb[:, 1:] |= m[:, :-1]
    nb[:, :-1] |= m[:, 1:]
    edge = nb & ~m
    arr[edge, :3] = OUTLINE
    arr[edge, 3] = 255
    return Image.fromarray(arr, "RGBA")


def preview(img: Image.Image, k: int = 3) -> Image.Image:
    return img.resize((img.width * k, img.height * k), Image.NEAREST)


def main(argv: list[str]) -> None:
    mode, src, dst = argv[1], Path(argv[2]), Path(argv[3])
    img = Image.open(src)
    if mode == "sprite":
        out = shade_sprite(img)
    elif mode == "fit":
        out = shade(img, (int(argv[4]), int(argv[5])), outline="--no-outline" not in argv, keep_bg="--keep-bg" in argv)
    elif mode == "scale":
        f = float(argv[4])
        out = shade(img, (max(1, round(img.width * f)), max(1, round(img.height * f))),
                    outline="--no-outline" not in argv, keep_bg="--keep-bg" in argv)
    else:
        raise SystemExit("mode: sprite | fit | scale")
    dst.parent.mkdir(parents=True, exist_ok=True)
    out.save(dst)


if __name__ == "__main__":
    main(sys.argv)
