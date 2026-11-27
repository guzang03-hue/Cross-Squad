"""Recolor existing UI assets from an immutable backup; no resizing or alpha edits."""
from pathlib import Path
from functools import lru_cache
from collections import Counter
import colorsys
import shutil
import json
import sys
sys.path.append(str(Path(__file__).parent / 'deps'))
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
UI = ROOT / 'assets/ui2'
BACKUP = UI / '_pastel_backup'
PALETTE = {
    'blue': ('1d3aa8', '2f5bea', 'dbe5ff'),
    'red': ('a8261f', 'e0413b', 'ffe0dc'),
    'gold': ('c9810b', 'f5b324', 'fff1c9'),
    'green': ('127a47', '1fa463', 'd5f5e3'),
    'sky': ('259caf', '50bfd5', 'bfe3ff'),
    'brick': ('995039', 'd87852', 'f7d4ad'),
}

def rgb(hex_value):
    return tuple(bytes.fromhex(hex_value))

def backup():
    if BACKUP.exists():
        return
    BACKUP.mkdir()
    for p in UI.iterdir():
        if p == BACKUP:
            continue
        if p.is_dir():
            shutil.copytree(p, BACKUP / p.name)
        else:
            shutil.copy2(p, BACKUP / p.name)

@lru_cache(maxsize=None)
def recolor(pixel, name):
    r, g, b, a = pixel
    if not a:
        return pixel
    h, s, v = colorsys.rgb_to_hsv(r/255, g/255, b/255)
    h *= 360
    # Keep dark strokes dark, including antialiased edge shades.
    if v < .34:
        ratio = v / (72/255)
        return (*tuple(min(255, round(c*ratio)) for c in (27,35,64)), a)
    bg = name.startswith('bg_')
    if bg and 210 <= h < 250 and s > .55 and v < .9:
        return (27,35,64,a)
    if s < .075:
        target = 'fff1d6' if name == 'panel_sky.png' else 'fffaf0'
        return (*tuple(round(c*v) for c in rgb(target)), a)
    if name in ('panel_white.png', 'panel_sky.png', 'frame_slot.png') and v > .7 and s < .42:
        return (*rgb('fffaf0' if name == 'panel_white.png' else 'fff1d6'), a)
    family = None
    if 245 <= h <= 325:
        family = 'brick' if bg else 'red'
    elif 75 <= h < 185:
        family = 'green'
        if name in ('btn_mint.png', 'frame_card_mint.png', 'ic_star.png', 'ic_timer.png', 'banner_win.png'):
            family = 'gold'
    elif 185 <= h < 245:
        family = 'sky' if bg and s < .6 else 'blue'
        if bg and s >= .6:
            family = 'blue' if v < .7 else 'gold'
    elif 20 <= h < 75:
        family = 'gold'
    if name in ('ic_trophy.png', 'banner_win.png') and family:
        family = 'gold'
    if name == 'board_arena.png':
        family = 'red' if h >= 245 else 'blue'
    if family:
        dark, base, light = map(rgb, PALETTE[family])
        # Flat tone bands retain source shadows and highlights without new gradients.
        if name in ('btn_mint.png', 'frame_card_mint.png') and 75 <= h < 185:
            color = base if v > .7 else dark
        elif bg and family == 'sky' and h > 210:
            color = light
        elif s < (.50 if bg and family == 'green' else .38) and v > .78:
            color = light
        elif v < .58:
            color = dark
        else:
            color = base
        return (*color, a)
    return pixel

NAVY = (27, 35, 64)
SOURCE_NAVY = (30, 33, 72)


def protected(c):
    # Low luminance and near-navy mixtures must never enter warm hue mapping.
    return max(c) < 115 or sum((c[k]-SOURCE_NAVY[k])**2 for k in range(3)) < 105**2


def background_color(c, name, zone):
    if name == 'bg_result.png':
        if c in ((165,232,218), (120,216,200)):
            return rgb('ffd66b')
        if c in ((205,237,229), (214,240,252)):
            return rgb('ffe9a8') if zone != 'paving' else rgb('e9dcc4')
        if zone == 'paving' and min(c) > 175:
            return rgb('e9dcc4')
    # Pale stone and its white stipple are one fill, not separate highlights.
    if name in ('bg_match.png', 'bg_result.png') and min(c) > 200:
        return rgb('fff3dc')
    palette = {
        (145,184,242): '9fd3ff' if zone in ('sky','castle','flag') else '4fb3f0',
        (182,223,253): '9fd3ff', (214,240,252): 'ffffff',
        (239,248,255): 'ffffff', (255,255,255): 'ffffff',
        (220,228,252): 'fff3dc', (231,221,250): 'fff3dc',
        (165,232,218): '5cc96b', (120,216,200): '5cc96b',
        (34,168,154): '2f9e55', (11,122,107): '247e44',
        (205,237,229): '7cdb88',
        (200,166,237): 'f2b872', (167,122,227): 'd98b4a',
        (115,57,204): 'e0413b', (82,41,141): 'a8261f',
        (36,59,158): '1b2340', (52,81,209): '1b2340',
        (88,122,241): '1b2340',
    }
    if name == 'bg_ingame.png':
        return rgb('9fd3ff' if c == (214,240,252) else 'ffffff')
    if name == 'bg_result.png' and c in ((200,166,237),(167,122,227),(115,57,204)):
        return rgb('2f5bea')
    if zone == 'flag' and c in ((200,166,237),(167,122,227),(115,57,204),(52,81,209)):
        return rgb('2f5bea')
    if zone == 'paving' and c in ((115,57,204),(82,41,141)):
        return NAVY
    if zone == 'paving' and c in ((220,228,252),(231,221,250),(145,184,242),(182,223,253),(214,240,252),(200,166,237),(167,122,227)):
        return rgb('c8b48f' if c in ((145,184,242),(200,166,237),(167,122,227)) else 'e9dcc4')
    if zone == 'castle' and c in ((200,166,237),(167,122,227),(115,57,204)):
        return rgb('e0413b')
    if zone == 'roof' and c in ((52,81,209),(88,122,241)):
        return rgb('e0413b')
    return rgb(palette.get(c, 'fff3dc'))


def recolor_image(source, name):
    # Median only the fill samples; retain original alpha and dark ink pixels.
    # This removes source stippling before discrete palette classification.
    smooth = source.convert('RGB').filter(ImageFilter.MedianFilter(7))
    original_pixels = list(source.get_flattened_data())
    source = source.copy()
    source.putdata([px if protected(px[:3]) or protected(c) or not px[3] else (*c, px[3])
                    for px, c in zip(original_pixels, smooth.get_flattened_data())])
    counts = Counter(px[:3] for px in source.get_flattened_data() if px[3])
    # Ignore transparent RGB padding when selecting the source swatches.
    anchors = [c for c, count in counts.most_common(32) if count >= max(80, source.width*source.height*.005)]
    bg = name.startswith('bg_')
    @lru_cache(maxsize=None)
    def convert(px, zone):
        if px[3] == 0:
            return px
        c = px[:3]
        if protected(c):
            return (*NAVY, px[3])
        if name in ('banner_win.png', 'banner_lose.png', 'banner_draw.png'):
            fill = {'banner_win.png': '2f5bea', 'banner_lose.png': 'e0413b',
                    'banner_draw.png': '4a5276'}[name]
            return (*rgb(fill), px[3])
        mapped = [NAVY if protected(a) else background_color(a,name,zone) if bg else recolor((*a,255),name)[:3] for a in anchors]
        distances = [sum((c[k]-a[k])**2 for k in range(3)) for a in anchors]
        first = min(range(len(anchors)), key=distances.__getitem__)
        if distances[first] <= 225:
            return (*mapped[first],px[3])
        # Fit an edge against a source stroke and a source fill before using
        # nearest swatches. This preserves navy antialiasing without orange halos.
        best = None
        for i,a in enumerate(anchors):
            if mapped[i] != NAVY:
                continue
            for j,b in enumerate(anchors):
                if i == j:
                    continue
                delta = [b[k]-a[k] for k in range(3)]
                t = max(0,min(1,sum((c[k]-a[k])*delta[k] for k in range(3))/max(1,sum(d*d for d in delta))))
                error = sum((c[k]-a[k]-t*delta[k])**2 for k in range(3))
                if best is None or error < best[0]:
                    best = (error,i,j,t)
        if best and best[0] < 36:
            _,i,j,t = best
            return (*tuple(round(NAVY[k]*(1-t)+mapped[j][k]*t) for k in range(3)),px[3])
        return (*mapped[first],px[3])
    w,h = source.size
    result = source.copy()
    def zone_at(x,y):
        if name == 'bg_lobby.png':
            if y >= h*.82: return 'paving'
            if (w*.80 < x < w*.87 and h*.115 < y < h*.145) or (w*.89 < x < w*.95 and h*.19 < y < h*.215): return 'flag'
            if x >= w*.65 and h*.12 < y < h*.33: return 'castle'
            return 'sky' if y < h*.34 else 'land'
        if name == 'bg_match.png':
            if h*.39 < y < h*.58 and (x < w*.20 or x > w*.80): return 'flag'
            if y < h*.46: return 'roof'
        if name == 'bg_result.png':
            if y >= h*.49: return 'paving'
            if y < h*.09: return 'flag'
            if y < h*.32: return 'roof'
        return 'sky'
    result.putdata([convert(px,zone_at(i%w,i//w)) for i,px in enumerate(source.get_flattened_data())])
    return result


def compare_backgrounds():
    names = ('bg_lobby.png','bg_match.png','bg_result.png','bg_ingame.png')
    canvas = Image.new('RGB',(1024,4*800),'#fffaf0')
    draw = ImageDraw.Draw(canvas)
    for row,name in enumerate(names):
        for col,folder in enumerate((BACKUP,UI)):
            im = Image.open(folder/name).convert('RGB')
            im.thumbnail((512,768))
            canvas.paste(im,(col*512,row*800+32))
            draw.text((col*512+12,row*800+10),name+(' ORIGINAL' if col==0 else ' CORRECTED'),fill=NAVY)
    dest = ROOT/'.ui-qa/screenshots/compare_bg.png'
    dest.parent.mkdir(parents=True,exist_ok=True)
    canvas.save(dest)


def main():
    backup()
    report = []
    for source in sorted(BACKUP.glob('*.png')):
        if source.name.startswith('_'):
            continue
        original = Image.open(source)
        im = original.convert('RGBA')
        im = recolor_image(im, source.name)
        assert im.size == original.size
        assert im.getchannel('A').tobytes() == original.convert('RGBA').getchannel('A').tobytes()
        if original.mode == 'RGB':
            im = im.convert('RGB')
        im.save(UI / source.name)
        report.append({'file': source.name, 'size': list(im.size), 'alpha_preserved': True})
    files = [UI / row['file'] for row in report]
    preview = Image.new('RGB', (1350, ((len(files)+4)//5)*280), '#fffaf0')
    draw = ImageDraw.Draw(preview)
    for i, path in enumerate(files):
        x, y = (i % 5)*270, (i//5)*280
        im = Image.open(path).convert('RGBA')
        im.thumbnail((250,230))
        preview.paste(im, (x+(270-im.width)//2,y+5+(230-im.height)//2), im)
        draw.text((x+8,y+240), path.name, fill='#1b2340')
        draw.text((x+8,y+256), str(Image.open(path).size), fill='#4a5276')
    preview.save(UI / '_preview.png')
    (ROOT / '.ui-qa/recolor-report.json').write_text(json.dumps(report, indent=2))
    compare_backgrounds()
    print(f'Recolored {len(files)} PNGs; dimensions and alpha preserved.')

if __name__ == '__main__':
    main()
