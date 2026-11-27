"""Blender 이펙트 렌더러 (Blender 5.x, 백그라운드 실행)

  blender -b -P tools/blender_fx.py -- <출력폴더> [이펙트이름 ...]

각 이펙트를 진행도 t(0~1)의 함수로 정의하고, 프레임마다 장면을 새로 만들어 렌더한다.
파티클은 초기 속도, 중력, 공기 저항을 적분해 위치를 구하므로 튀고 떨어지는 움직임이 물리적으로 맞다.
렌더는 Workbench 플랫 조명 + 오브젝트 색이라 결과가 단색 면으로 나오고, 이후 pixel_shader 로 굽는다.
좌표계: 화면 가로 x, 세로 z (위가 +), 범위 [-1, 1]. y 는 앞뒤 순서(작을수록 앞).
"""
import math
import random
import sys
from pathlib import Path

import bmesh
import bpy

RES = 160
FRAMES = 8

C = {
    "navy": "1b2340", "white": "ffffff",
    "blue": "2f5bea", "blue_l": "6d8ef5", "blue_ll": "b9cbff",
    "red": "e0413b", "red_d": "a8261f", "red_l": "f07a6e",
    "gold": "f5b324", "gold_d": "c9810b", "gold_l": "ffe08a",
    "green": "1fa463", "green_d": "127a47", "green_l": "7fd88a", "green_ll": "c9f2c4",
    "purple": "8e44d6", "purple_d": "5b2a8e", "purple_l": "b77ee8",
    "sky": "9fd3ff", "sky_l": "d9f0ff", "water": "3f8fd8",
    "stone": "8a93b5", "stone_l": "c3c9df", "stone_d": "5d6488",
    "wood": "8a5a3b", "wood_l": "c08552", "cream": "fff3dc",
}


def rgb(name):
    h = C[name]
    # Workbench 는 선형 색공간으로 받으므로 sRGB 를 선형으로 바꿔 넣는다
    def lin(v):
        v /= 255.0
        return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
    return (lin(int(h[0:2], 16)), lin(int(h[2:4], 16)), lin(int(h[4:6], 16)), 1.0)


# ── 장면 준비 ──────────────────────────────────────────────
def setup_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_WORKBENCH"
    sc.display.shading.light = "FLAT"
    sc.display.shading.color_type = "OBJECT"
    sc.display.shading.show_object_outline = False
    sc.display.shading.show_specular_highlight = False
    sc.render.film_transparent = True
    sc.render.resolution_x = RES
    sc.render.resolution_y = RES
    sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGBA"
    sc.render.filter_size = 0.0
    sc.display_settings.display_device = "sRGB"
    sc.view_settings.view_transform = "Standard"
    cam_data = bpy.data.cameras.new("cam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = 2.0
    cam = bpy.data.objects.new("cam", cam_data)
    sc.collection.objects.link(cam)
    cam.location = (0, -10, 0)
    cam.rotation_euler = (math.pi / 2, 0, 0)
    sc.camera = cam
    return sc


def clear_shapes():
    for ob in list(bpy.data.objects):
        if ob.type == "MESH":
            bpy.data.objects.remove(ob, do_unlink=True)
    for me in list(bpy.data.meshes):
        bpy.data.meshes.remove(me)


def _obj(bm, color, depth):
    me = bpy.data.meshes.new("s")
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new("s", me)
    ob.color = rgb(color)
    ob.location.y = depth
    bpy.context.scene.collection.objects.link(ob)
    return ob


def poly(pts, color, depth=0.0):
    if len(pts) < 3:
        return None
    bm = bmesh.new()
    vs = [bm.verts.new((x, 0, z)) for x, z in pts]
    try:
        bm.faces.new(vs)
    except ValueError:
        pass
    return _obj(bm, color, depth)


def disc(x, z, r, color, depth=0.0, n=20, sx=1.0, sz=1.0):
    if r <= 0.002:
        return None
    return poly([(x + math.cos(a) * r * sx, z + math.sin(a) * r * sz)
                 for a in [i * 2 * math.pi / n for i in range(n)]], color, depth)


def ring(x, z, r_out, r_in, color, depth=0.0, n=32, sz=1.0):
    if r_out <= 0.002 or r_out - r_in <= 0.002:
        return None
    bm = bmesh.new()
    outer = [bm.verts.new((x + math.cos(2 * math.pi * i / n) * r_out, 0, z + math.sin(2 * math.pi * i / n) * r_out * sz)) for i in range(n)]
    inner = [bm.verts.new((x + math.cos(2 * math.pi * i / n) * r_in, 0, z + math.sin(2 * math.pi * i / n) * r_in * sz)) for i in range(n)]
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((outer[i], outer[j], inner[j], inner[i]))
    return _obj(bm, color, depth)


def arc(x, z, r, width, a0, a1, color, depth=0.0, n=24, taper=True):
    """a0 에서 a1 까지의 초승달 모양 띠. taper 면 양 끝이 가늘어진다."""
    if abs(a1 - a0) < 0.01 or width <= 0.002:
        return None
    bm = bmesh.new()
    outer, inner = [], []
    for i in range(n + 1):
        k = i / n
        a = a0 + (a1 - a0) * k
        w = width * (math.sin(math.pi * k) if taper else 1.0)
        outer.append(bm.verts.new((x + math.cos(a) * (r + w / 2), 0, z + math.sin(a) * (r + w / 2))))
        inner.append(bm.verts.new((x + math.cos(a) * (r - w / 2), 0, z + math.sin(a) * (r - w / 2))))
    for i in range(n):
        try:
            bm.faces.new((outer[i], outer[i + 1], inner[i + 1], inner[i]))
        except ValueError:
            pass
    return _obj(bm, color, depth)


def spike(x, z, ang, r0, r1, width, color, depth=0.0):
    """중심에서 바깥으로 뻗는 마름모 광선."""
    if r1 - r0 <= 0.002:
        return None
    ca, sa = math.cos(ang), math.sin(ang)
    px, pz = -sa, ca
    mid = (r0 + r1) / 2
    return poly([
        (x + ca * r0, z + sa * r0),
        (x + ca * mid + px * width, z + sa * mid + pz * width),
        (x + ca * r1, z + sa * r1),
        (x + ca * mid - px * width, z + sa * mid - pz * width),
    ], color, depth)


def star(x, z, r, color, depth=0.0, points=4, inner=0.38, rot=0.0):
    pts = []
    for i in range(points * 2):
        a = rot + math.pi / 2 + i * math.pi / points
        rr = r if i % 2 == 0 else r * inner
        pts.append((x + math.cos(a) * rr, z + math.sin(a) * rr))
    return poly(pts, color, depth)


def rect(x, z, w, h, color, depth=0.0, rot=0.0):
    c, s = math.cos(rot), math.sin(rot)
    pts = []
    for dx, dz in ((-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)):
        pts.append((x + dx * c - dz * s, z + dx * s + dz * c))
    return poly(pts, color, depth)


# ── 물리 파티클 ─────────────────────────────────────────────
def particles(seed, n, speed=(1.2, 2.2), gravity=-3.0, drag=1.8, spread=(0, 2 * math.pi), origin=(0, 0)):
    """t 시점 위치를 돌려주는 함수 목록. 해석해: v(t)=v0 e^{-kt} + g/k (1-e^{-kt})"""
    rnd = random.Random(seed)
    out = []
    for _ in range(n):
        a = rnd.uniform(*spread)
        sp = rnd.uniform(*speed)
        vx, vz = math.cos(a) * sp, math.sin(a) * sp
        life = rnd.uniform(0.6, 1.0)
        size = rnd.uniform(0.6, 1.0)

        def pos(t, vx=vx, vz=vz):
            k = drag
            e = math.exp(-k * t)
            x = origin[0] + vx * (1 - e) / k
            z = origin[1] + vz * (1 - e) / k + gravity / k * (t - (1 - e) / k)
            return x, z
        out.append((pos, life, size, a))
    return out


def ease_out(t, p=2.5):
    t = max(0.0, min(1.0, t))
    return 1 - (1 - t) ** p


# ── 이펙트 정의: draw(t) 가 t 시점 장면을 만든다 ────────────
def fx_hit_spark(t):
    T = 0.45  # 실제 시간(초) 스케일
    for i in range(6):
        a = i * math.pi / 3 + 0.3
        r1 = 0.2 + 0.55 * ease_out(t)
        r0 = r1 * (0.25 + 0.6 * t)
        spike(0, 0, a, r0, r1, 0.09 * (1 - t) + 0.02, "gold_l" if i % 2 else "white", 0.1)
    if t < 0.4:
        star(0, 0, 0.35 * (1 - t / 0.4), "white", 0.0, rot=t)
    for pos, life, size, _ in particles(3, 7, speed=(2.0, 3.2), gravity=-4.0):
        if t > life:
            continue
        x, z = pos(t * T)
        disc(x, z, 0.06 * size * (1 - t / life), "gold", 0.05, n=8)


def fx_crit_burst(t):
    T = 0.55
    for i in range(10):
        a = i * math.pi / 5
        r1 = 0.25 + 0.7 * ease_out(t)
        r0 = r1 * (0.3 + 0.6 * t)
        spike(0, 0, a, r0, r1, 0.11 * (1 - t) + 0.02, "red" if i % 2 else "gold", 0.1)
    ring(0, 0, 0.25 + 0.65 * ease_out(t), 0.25 + 0.65 * ease_out(t) - 0.12 * (1 - t), "white", 0.2)
    if t < 0.5:
        star(0, 0, 0.45 * (1 - t / 0.5) + 0.05, "gold_l", 0.0, points=5, rot=t * 2)
    for pos, life, size, _ in particles(7, 10, speed=(2.4, 3.8), gravity=-5.0):
        if t > life:
            continue
        x, z = pos(t * T)
        star(x, z, 0.08 * size * (1 - t / life), "gold_l", 0.05, rot=t * 6)


def fx_slash_red(t):
    # 왼쪽 위에서 오른쪽 아래로 크게 베어 내리는 초승달. 앞머리가 먼저 나가고 꼬리가 따라온다
    head = 2.7 - 3.6 * ease_out(min(1, t * 1.7))
    tail = 2.7 - 3.4 * ease_out(max(0, t * 1.7 - 0.5))
    w = 0.42 * (1 - max(0, t - 0.5) / 0.5) + 0.02
    arc(0, 0, 0.72, w, head, tail, "red", 0.1)
    arc(0, 0, 0.74, w * 0.45, head, tail - 0.15, "white", 0.0)
    for pos, life, size, _ in particles(11, 5, speed=(1.4, 2.2), gravity=-4, spread=(0.4, 1.8), origin=(0.1, 0.4)):
        if t < 0.3 or t > life:
            continue
        x, z = pos((t - 0.3) * 0.5)
        disc(x, z, 0.05 * size, "red_l", 0.05, n=6)


def fx_pierce_streak(t):
    grow = ease_out(min(1, t * 2.2))
    thin = 1 - max(0, t - 0.4) / 0.6
    x0, x1 = -0.95, -0.95 + 1.9 * grow
    rect((x0 + x1) / 2, 0, x1 - x0, 0.3 * thin, "blue", 0.2)
    rect((x0 + x1) / 2, 0, x1 - x0, 0.14 * thin, "sky_l", 0.1)
    rect((x0 + x1) / 2, 0, x1 - x0, 0.05 * thin, "white", 0.0)
    spike(x1, 0, 0, -0.25, 0.08, 0.17 * thin, "white", 0.0)
    for i in range(5):
        xx = x0 + (x1 - x0) * (0.15 + i * 0.18) - t * 0.3
        rect(xx, 0.22 * (1 if i % 2 else -1) * thin, 0.22 * thin, 0.035, "sky", 0.15)


def _expanding_ring(t, colors, rmax=0.92, thick=0.18, sz=1.0):
    r = 0.12 + (rmax - 0.12) * ease_out(t)
    w = thick * (1 - t) + 0.025
    ring(0, 0, r, r - w, colors[0], 0.2, sz=sz)
    ring(0, 0, r - w * 0.15, r - w * 0.55, colors[1], 0.1, sz=sz)
    return r


def fx_spawn_ring(t):
    r = _expanding_ring(t, ("blue", "sky_l"), sz=0.55)
    for i in range(8):
        a = i * math.pi / 4 + t * 1.5
        h = 0.5 * math.sin(math.pi * t)
        x = math.cos(a) * r
        z = math.sin(a) * r * 0.55
        rect(x, z + h / 2, 0.05, h, "sky_l", 0.15 - 0.1 * math.sin(a))


def fx_taunt_ring(t):
    _expanding_ring(t, ("red", "gold_l"), thick=0.22)
    if t < 0.6:
        k = 1 - t / 0.6
        for i in range(3):
            a = i * 2 * math.pi / 3 + math.pi / 2
            spike(0, 0, a, 0.1, 0.1 + 0.35 * k, 0.07, "red", 0.05)


def fx_quake_ring(t):
    T = 0.7
    _expanding_ring(t, ("wood", "wood_l"), thick=0.22, sz=0.55)
    for i in range(9):
        a = i * 2 * math.pi / 9
        r = 0.2 + 0.7 * ease_out(min(1, t * 1.3))
        h = 0.28 * math.sin(math.pi * min(1, t * 1.6))
        x, z = math.cos(a) * r, math.sin(a) * r * 0.55
        if h > 0.01:
            poly([(x - 0.1, z), (x, z + h), (x + 0.1, z)], "stone", 0.1 - 0.1 * math.sin(a))
    for pos, life, size, _ in particles(21, 10, speed=(1.6, 2.6), gravity=-7.0, spread=(0.3, math.pi - 0.3)):
        if t > life:
            continue
        x, z = pos(t * T)
        rect(x, z, 0.09 * size, 0.07 * size, "stone_d", 0.0, rot=t * 8 * size)


def fx_nature_ring(t):
    _expanding_ring(t, ("green", "green_l"), thick=0.14, sz=0.6)
    for i in range(10):
        a = i * 2 * math.pi / 10 + t * 3.0
        r = 0.15 + 0.7 * ease_out(t)
        x, z = math.cos(a) * r, math.sin(a) * r * 0.6 + 0.6 * t * (0.5 + (i % 3) * 0.25)
        s = 0.09 * (1 - t * 0.6)
        poly([(x, z + s), (x + s * 0.6, z), (x, z - s), (x - s * 0.6, z)], "green_l" if i % 2 else "green", 0.1)


def fx_heal_burst(t):
    _expanding_ring(t, ("green", "green_ll"), rmax=0.7, thick=0.12, sz=0.6)
    rnd = random.Random(5)
    for i in range(7):
        x0 = rnd.uniform(-0.6, 0.6)
        delay = rnd.uniform(0, 0.35)
        k = max(0, (t - delay) / (1 - delay))
        if k <= 0 or k >= 1:
            continue
        z = -0.4 + 1.2 * ease_out(k, 1.6)
        s = 0.12 * math.sin(math.pi * k) + 0.03
        rect(x0, z, s * 2.4, s * 0.8, "green_l", 0.05)
        rect(x0, z, s * 0.8, s * 2.4, "green_l", 0.05)
        rect(x0, z, s * 1.6, s * 0.35, "white", 0.0)
        rect(x0, z, s * 0.35, s * 1.6, "white", 0.0)


def _puff(t, seed, colors, rise=0.5, count=7, spread=0.45):
    rnd = random.Random(seed)
    for i in range(count):
        a = rnd.uniform(0, 2 * math.pi)
        d = rnd.uniform(0.1, spread)
        r0 = rnd.uniform(0.18, 0.3)
        k = ease_out(t, 2)
        x = math.cos(a) * d * (0.4 + k)
        z = math.sin(a) * d * 0.7 * (0.4 + k) + rise * t
        r = r0 * (0.5 + 0.8 * k) * (1 - t ** 3)
        disc(x, z, r, colors[0], 0.2 + i * 0.01)
        disc(x - r * 0.15, z + r * 0.2, r * 0.6, colors[1], 0.1 + i * 0.01)


def fx_smoke_puff(t):
    _puff(t, 9, ("stone_l", "white"))


def fx_poison_cloud(t):
    _puff(t, 13, ("purple", "green_l"), rise=0.3, count=8)
    for pos, life, size, _ in particles(31, 6, speed=(0.6, 1.2), gravity=1.0, spread=(0.8, 2.3)):
        if t > life:
            continue
        x, z = pos(t * 0.8)
        ring(x, z, 0.07 * size, 0.04 * size, "green", 0.0, n=10)


def fx_gust(t):
    for i in range(3):
        k = max(0, min(1, t * 1.5 - i * 0.15))
        if k <= 0:
            continue
        r = 0.3 + i * 0.22
        a0 = -0.5 + k * 3.2
        arc(0, 0, r * (0.8 + 0.3 * k), 0.12 * (1 - t) + 0.03, a0 - 1.8, a0, "sky_l" if i % 2 else "white", 0.1 + i * 0.01)
    for pos, life, size, _ in particles(41, 6, speed=(1.5, 2.5), gravity=0.0):
        if t > life:
            continue
        x, z = pos(t * 0.6)
        rect(x, z, 0.14 * size, 0.03, "sky", 0.0, rot=math.atan2(z, x) + math.pi / 2)


def fx_cross_blast(t):
    grow = ease_out(min(1, t * 1.8))
    w = 0.32 * (1 - t) + 0.04
    for a in (math.pi / 4, 3 * math.pi / 4):
        c, s = math.cos(a), math.sin(a)
        L = 1.9 * grow
        rect(0, 0, L, w, "gold", 0.2, rot=a)
        rect(0, 0, L, w * 0.45, "white", 0.1, rot=a)
    if t < 0.6:
        star(0, 0, 0.45 * (1 - t / 0.6) + 0.1, "gold_l", 0.0, points=8, inner=0.5, rot=t)
    ring(0, 0, 0.3 + 0.6 * grow, 0.3 + 0.6 * grow - 0.08 * (1 - t), "red", 0.25)


def fx_death_soul(t):
    z = -0.4 + 1.1 * ease_out(t, 1.5)
    x = 0.12 * math.sin(t * 9)
    s = 0.3 * (1 - t * 0.7)
    disc(x, z, s, "sky_l", 0.1)
    poly([(x - s, z), (x - s * 0.6, z - s * 1.6 + 0.1 * math.sin(t * 12)), (x, z - s * 0.9),
          (x + s * 0.6, z - s * 1.7), (x + s, z)], "sky_l", 0.1)
    disc(x - s * 0.35, z + s * 0.1, s * 0.13, "navy", 0.0, n=8)
    disc(x + s * 0.35, z + s * 0.1, s * 0.13, "navy", 0.0, n=8)


def fx_guard_dome(t):
    # 반복용: 테두리가 숨쉬듯 두꺼워지고 반짝이가 돈다
    p = 0.5 + 0.5 * math.sin(t * 2 * math.pi)
    ring(0, -0.05, 0.85, 0.85 - (0.07 + 0.04 * p), "gold", 0.2, sz=0.95)
    ring(0, -0.05, 0.78 - 0.03 * p, 0.74 - 0.03 * p, "gold_l", 0.25, sz=0.95)
    for i in range(3):
        a = t * 2 * math.pi + i * 2 * math.pi / 3
        star(math.cos(a) * 0.8, -0.05 + math.sin(a) * 0.76, 0.1, "white", 0.1)


def fx_shield_bubble(t):
    p = 0.5 + 0.5 * math.sin(t * 2 * math.pi)
    ring(0, 0, 0.82, 0.82 - (0.08 + 0.04 * p), "blue_l", 0.2)
    arc(0, 0, 0.62, 0.08, 1.9 + t * 0.6, 2.7 + t * 0.6, "white", 0.1, taper=True)
    star(0.55 * math.cos(t * 6.283), 0.55 * math.sin(t * 6.283), 0.07, "white", 0.05)


def fx_rage_aura(t):
    # 발밑 타원 고리에서 굵은 불꽃 다섯 갈래가 번갈아 솟고, 불씨 두 개가 위로 떠오른다
    ring(0, -0.62, 0.78, 0.6, "red_d", 0.3, sz=0.32)
    for i in range(5):
        x = -0.56 + i * 0.28
        ph = (t + i * 0.4) % 1.0
        h = 0.55 + 0.4 * math.sin(math.pi * ph)
        sway = 0.08 * math.sin(2 * math.pi * (t + i * 0.25))
        base = -0.66 + 0.06 * abs(i - 2)
        w = 0.2
        poly([(x - w, base), (x - w * 0.6, base + h * 0.45), (x + sway, base + h), (x + w * 0.6, base + h * 0.45), (x + w, base)], "red", 0.2)
        poly([(x - w * 0.55, base), (x + sway * 0.6, base + h * 0.62), (x + w * 0.55, base)], "gold", 0.1)
        poly([(x - w * 0.22, base), (x + sway * 0.3, base + h * 0.3), (x + w * 0.22, base)], "gold_l", 0.05)
    for j in range(2):
        e = (t + j * 0.5) % 1.0
        disc(-0.3 + 0.6 * j + 0.06 * math.sin(e * 6.28), -0.1 + 0.9 * e, 0.07 * (1 - e) + 0.03, "gold_l", 0.0)


def fx_ice_block(t):
    # 0~0.5 사이에 결정이 자라고 이후 유지
    k = ease_out(min(1, t * 2))
    rnd = random.Random(17)
    for i in range(7):
        a = math.pi / 2 + rnd.uniform(-1.1, 1.1)
        L = rnd.uniform(0.5, 0.9) * k
        x0 = rnd.uniform(-0.35, 0.35)
        z0 = -0.7
        w = rnd.uniform(0.1, 0.16)
        tipx, tipz = x0 + math.cos(a) * L, z0 + math.sin(a) * L
        poly([(x0 - w, z0), (tipx - w * 0.5, tipz - 0.1), (tipx, tipz), (tipx + w * 0.5, tipz - 0.1), (x0 + w, z0)],
             "sky" if i % 2 else "sky_l", 0.2 - i * 0.01)
        poly([(x0 - w * 0.3, z0), (tipx - w * 0.15, tipz - 0.12), (tipx, tipz - 0.02)], "white", 0.1 - i * 0.01)


# 투사체: 4프레임 반복 (오른쪽을 향함)
def fx_proj_arrow(t):
    rect(-0.1, 0, 1.3, 0.06, "wood_l", 0.1)
    poly([(0.55, 0.12), (0.85, 0), (0.55, -0.12)], "stone_l", 0.0)
    poly([(-0.75, 0.13), (-0.55, 0.0), (-0.75, -0.13), (-0.6, 0)], "red", 0.0)
    for i in range(3):
        rect(-0.9 - i * 0.12 - t * 0.12, 0.0, 0.08, 0.025, "white", 0.2)


def fx_proj_bolt(t):
    rect(-0.05, 0, 1.2, 0.09, "stone_d", 0.1)
    poly([(0.55, 0.15), (0.9, 0), (0.55, -0.15)], "stone_l", 0.0)
    rect(-0.6, 0, 0.15, 0.22, "gold", 0.05)
    for i in range(3):
        rect(-0.85 - i * 0.12 - t * 0.12, 0.0, 0.08, 0.03, "white", 0.2)


def _orb(t, outer, inner, core="white"):
    for i in range(4):
        k = (t + i * 0.25) % 1.0
        disc(-0.25 - k * 0.6, 0.15 * math.sin((k + i) * 5), 0.18 * (1 - k), outer, 0.3)
    disc(0.1, 0, 0.42 + 0.04 * math.sin(t * 6.283), outer, 0.2)
    disc(0.1, 0, 0.28, inner, 0.1)
    disc(0.2, 0.1, 0.1, core, 0.0)


def fx_proj_orb(t):
    _orb(t, "blue", "blue_l")


def fx_proj_holy(t):
    _orb(t, "gold", "gold_l")
    star(0.1, 0, 0.55, "gold_l", 0.25, points=4, rot=t * 1.57)


def fx_proj_leaf(t):
    a = t * 2 * math.pi
    s = 0.45
    c, sn = math.cos(a), math.sin(a)
    pts = []
    for k in range(12):
        u = -1 + 2 * k / 11
        pts.append((u * s, 0.35 * s * math.sqrt(max(0, 1 - u * u))))
    for k in range(12):
        u = 1 - 2 * k / 11
        pts.append((u * s, -0.35 * s * math.sqrt(max(0, 1 - u * u))))
    poly([(x * c - z * sn, x * sn + z * c) for x, z in pts], "green", 0.1)
    rect(0, 0, s * 1.6, 0.03, "green_d", 0.0, rot=a)


def fx_proj_ice(t):
    poly([(-0.7, 0), (0.2, 0.16), (0.9, 0), (0.2, -0.16)], "sky", 0.1)
    poly([(-0.4, 0), (0.2, 0.07), (0.7, 0)], "white", 0.0)
    for i in range(3):
        star(-0.75 - i * 0.15, 0.12 * math.sin(t * 6.283 + i), 0.06, "sky_l", 0.2, rot=t * 3)


def fx_proj_poison(t):
    # 던진 독병이 흔들리며 날아가고, 병 위로 거품 방울이 솟는다
    a = t * 2 * math.pi
    rot = 0.45 * math.sin(a)
    cx, cz = 0.0, -0.08
    disc(cx, cz, 0.36, "purple", 0.1)
    disc(cx, cz, 0.27, "green_l", 0.05)
    disc(cx - 0.08, cz - 0.08, 0.1, "green", 0.04)
    nx, nz = cx + 0.42 * math.sin(rot), cz + 0.42 * math.cos(rot)
    rect(nx, nz, 0.18, 0.24, "stone_l", 0.1, rot=-rot)
    rect(cx + 0.56 * math.sin(rot), cz + 0.56 * math.cos(rot), 0.26, 0.08, "wood", 0.05, rot=-rot)
    disc(cx + 0.12, cz + 0.08, 0.06, "white", 0.0)
    for j in range(2):
        e = (t + j * 0.5) % 1.0
        disc(-0.2 + 0.4 * j, 0.1 + 0.75 * e, 0.11 * (1 - e) + 0.04, "green_l", 0.02)


def fx_proj_snipe(t):
    rect(-0.1, 0, 1.6, 0.05, "gold_l", 0.1)
    poly([(0.6, 0.09), (0.85, 0), (0.6, -0.09)], "gold", 0.0)
    rect(-0.4 - t * 0.2, 0, 0.5, 0.12, "white", 0.2)


EFFECTS = {
    # 이름: (함수, 프레임 수, 반복 여부)
    "hit_spark": (fx_hit_spark, 6, False),
    "crit_burst": (fx_crit_burst, 8, False),
    "slash_red": (fx_slash_red, 7, False),
    "pierce_streak": (fx_pierce_streak, 7, False),
    "spawn_ring": (fx_spawn_ring, 8, False),
    "taunt_ring": (fx_taunt_ring, 8, False),
    "quake_ring": (fx_quake_ring, 9, False),
    "nature_ring": (fx_nature_ring, 9, False),
    "heal_burst": (fx_heal_burst, 9, False),
    "smoke_puff": (fx_smoke_puff, 7, False),
    "poison_cloud": (fx_poison_cloud, 8, False),
    "gust": (fx_gust, 8, False),
    "cross_blast": (fx_cross_blast, 9, False),
    "death_soul": (fx_death_soul, 9, False),
    "guard_dome": (fx_guard_dome, 8, True),
    "shield_bubble": (fx_shield_bubble, 8, True),
    "rage_aura": (fx_rage_aura, 8, True),
    "ice_block": (fx_ice_block, 6, False),
    "proj_arrow": (fx_proj_arrow, 4, True),
    "proj_bolt": (fx_proj_bolt, 4, True),
    "proj_orb": (fx_proj_orb, 4, True),
    "proj_holy": (fx_proj_holy, 4, True),
    "proj_leaf": (fx_proj_leaf, 4, True),
    "proj_ice": (fx_proj_ice, 4, True),
    "proj_poison": (fx_proj_poison, 4, True),
    "proj_snipe": (fx_proj_snipe, 4, True),
}


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    out = Path(argv[0] if argv else "fx_raw")
    names = argv[1:] or list(EFFECTS)
    sc = setup_scene()
    for name in names:
        fn, frames, loop = EFFECTS[name]
        d = out / name
        d.mkdir(parents=True, exist_ok=True)
        for f in range(frames):
            # 반복 이펙트는 0~1 을 끝점 없이 나누고, 일회성은 0 과 1 을 모두 포함한다
            t = f / frames if loop else f / (frames - 1)
            t = min(t, 0.999) if not loop else t
            clear_shapes()
            fn(t)
            sc.render.filepath = str(d / f"{f:02d}.png")
            bpy.ops.render.render(write_still=True)
        print(f"FX {name} {frames}", flush=True)


main()
