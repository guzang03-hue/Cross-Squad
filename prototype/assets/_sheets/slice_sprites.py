from pathlib import Path
import json
import numpy as np
from PIL import Image, ImageDraw
from collections import deque

class ndimage:
    @staticmethod
    def binary_propagation(seed, mask):
        result = seed.copy()
        queue = deque(zip(*np.nonzero(seed)))
        h,w = mask.shape
        while queue:
            y,x = queue.popleft()
            for yy,xx in ((y-1,x),(y+1,x),(y,x-1),(y,x+1)):
                if 0 <= yy < h and 0 <= xx < w and mask[yy,xx] and not result[yy,xx]:
                    result[yy,xx] = True
                    queue.append((yy,xx))
        return result

    @staticmethod
    def label(mask):
        labels = np.zeros(mask.shape, np.int32)
        h,w = mask.shape
        count = 0
        for y,x in zip(*np.nonzero(mask)):
            if labels[y,x]:
                continue
            count += 1
            labels[y,x] = count
            queue = deque([(y,x)])
            while queue:
                yy,xx = queue.popleft()
                for ny,nx in ((yy-1,xx),(yy+1,xx),(yy,xx-1),(yy,xx+1)):
                    if 0 <= ny < h and 0 <= nx < w and mask[ny,nx] and not labels[ny,nx]:
                        labels[ny,nx] = count
                        queue.append((ny,nx))
        return labels,count

ROOT = Path(__file__).resolve().parents[2]
PAIRS = [('spear','rogue'),('archer','mage'),('nun','dragoon'),('giant','xbow'),('druid','berserker'),('paladin','poisoner'),('frost','executioner')]
POSES = ['front_idle','front_attack','back_idle','back_attack','side_idle','side_attack']
report = {}

def clean(cell):
    a = np.array(cell.convert('RGBA'))
    rgb = a[:,:,:3].astype(float)
    # Remove only near-white background connected to the cell perimeter,
    # preserving enclosed white clothing, hair and metal highlights.
    white = (rgb.min(2) > 205) & ((rgb.max(2)-rgb.min(2)) < 34)
    magenta = (rgb[:,:,0] > 220) & (rgb[:,:,1] < 65) & (rgb[:,:,2] > 220)
    candidate = white | magenta | (a[:,:,3] < 100)
    seed = np.zeros(candidate.shape, bool)
    seed[0,:] = seed[-1,:] = True
    seed[:,0] = seed[:,-1] = True
    bg = ndimage.binary_propagation(seed & candidate, mask=candidate)
    a[bg,3] = 0
    a[a[:,:,3] < 100,3] = 0
    labels, count = ndimage.label(a[:,:,3] > 0)
    sizes = np.bincount(labels.ravel())
    keep = sizes >= 35
    keep[0] = False
    a[~keep[labels],3] = 0
    result = Image.fromarray(a)
    bbox = result.getbbox()
    if not bbox:
        raise ValueError('Empty sprite cell')
    return result.crop(bbox)

for pair in PAIRS:
    sheet = Image.open(ROOT / 'assets/_sheets' / ('sprites_'+'_'.join(pair)+'.png'))
    for unit_index, unit in enumerate(pair):
        crops = {}
        for facing_index, facing in enumerate(['front','back','side']):
            col = unit_index*3+facing_index
            for row, action in enumerate(['idle','attack']):
                box = (round(col*sheet.width/6), round(row*sheet.height/2), round((col+1)*sheet.width/6), round((row+1)*sheet.height/2))
                crops[f'{facing}_{action}'] = clean(sheet.crop(box))
        target = 205 if unit == 'giant' else 190
        scale = target/max(im.height for im in crops.values())
        directory = ROOT/'assets/units'/unit
        directory.mkdir(exist_ok=True)
        report[unit] = {'scale':scale, 'sprites':{}}
        for pose, im in crops.items():
            im = im.resize((round(im.width*scale),round(im.height*scale)),Image.Resampling.LANCZOS)
            im = im.crop(im.getbbox())
            if im.width > 256:
                raise ValueError(f'{unit}/{pose} exceeds canvas width')
            canvas = Image.new('RGBA',(256,256))
            canvas.alpha_composite(im,(128-im.width//2,232-im.height))
            canvas.save(directory/(pose+'.png'))
            bbox = canvas.getbbox()
            assert bbox[3] == 232 and abs((bbox[0]+bbox[2])/2-128) <= 0.5
            report[unit]['sprites'][pose] = list(bbox)
        assert max(b[3]-b[1] for b in report[unit]['sprites'].values()) == target

units = {}
for unit in ['knight','shield']+[u for p in PAIRS for u in p]:
    units[unit] = {pose:f'assets/units/{unit}/{pose}.png' for pose in POSES if (ROOT/f'assets/units/{unit}/{pose}.png').is_file()}
manifest = {'version':1,'canvas':[256,256],'units':units,'files':[p for poses in units.values() for p in poses.values()]}
(ROOT/'assets/units/sprites_manifest.json').write_text(json.dumps(manifest,indent=2)+'\n',encoding='utf-8')
(ROOT/'assets/_sheets/slicing_report.json').write_text(json.dumps(report,indent=2)+'\n',encoding='utf-8')
preview = Image.new('RGB',(6*256,14*280),(55,65,75))
draw = ImageDraw.Draw(preview)
for row,unit in enumerate(report):
    draw.text((8,row*280+4),unit,fill='white')
    for col,pose in enumerate(POSES):
        sprite = Image.open(ROOT/units[unit][pose])
        preview.paste(sprite,(col*256,row*280+24),sprite)
preview.save(ROOT/'assets/_sheets/sprites_preview.jpg')
print(f'Created {len(report)*6} sprites; manifest lists {len(manifest["files"])} files.')
