"""Slice the two flat pilot sheets only. Requires Pillow and numpy."""
from pathlib import Path
import sys, json, hashlib
sys.path.insert(0, str(Path(__file__).parent / '.flat_python'))
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
SHEETS = ROOT / 'assets/_sheets'
UNITS = ROOT / 'assets/units'
BACKUP = UNITS / '_detailed_backup'
IDS = 'knight shield spear rogue archer mage nun dragoon giant xbow druid berserker paladin poisoner frost executioner'.split()
POSES = ['front_idle','back_idle','side_idle','front_attack','back_attack','side_attack']
# Reuse the existing slicer's connected-component implementation without its batch side effects.
namespace = {}
exec((SHEETS / 'slice_sprites.py').read_text(encoding='utf-8').split('ROOT =')[0], namespace)
ndimage = namespace['ndimage']
BASE = ['2f5bea','e0413b','f5b324','1fa463','fff3dc','1b2340','ffd9b8','8a5a3b','8e44d6']
SHADOW = ['2345b2','aa312d','ba881b','177d4b','c2b9a7','1b2340','c2a58c','69442d','6c34a3']
REPORT = {'portraits': {}, 'sprites': {}, 'palette_base': BASE, 'palette_shadow': SHADOW}

def clean(cell, unit, sprite=False):
    a = np.array(cell.convert('RGBA'))
    alpha = np.array(Image.fromarray(a[:,:,3]).filter(ImageFilter.MedianFilter(3))) >= 160
    magenta = (a[:,:,0] > 220) & (a[:,:,1] < 65) & (a[:,:,2] > 220)
    alpha &= ~magenta
    labels, _ = ndimage.label(alpha)
    sizes = np.bincount(labels.ravel()); sizes[0] = 0
    keep = sizes >= 100
    if sprite:
        keep[:] = False; keep[sizes.argmax()] = True
    alpha &= keep[labels]
    allowed = list(range(9)) if unit in ['rogue','mage','poisoner'] else list(range(8))
    palette = np.array([tuple(bytes.fromhex(colors[i])) for colors in [BASE,SHADOW] for i in allowed], dtype=np.int32)
    smooth = Image.fromarray(a[:,:,:3]).filter(ImageFilter.MedianFilter(5)).filter(ImageFilter.GaussianBlur(0.8))
    rgb = np.array(smooth).astype(np.int32)
    distance = ((rgb[:,:,None,:] - palette[None,None,:,:])**2).sum(3)
    hsv = np.array(smooth.convert('HSV'))
    green = (hsv[:,:,0] >= 48) & (hsv[:,:,0] <= 117) & (hsv[:,:,1] > 85)
    for k,p in enumerate(palette):
        if tuple(p) not in [tuple(bytes.fromhex(BASE[3])),tuple(bytes.fromhex(SHADOW[3])),tuple(bytes.fromhex(BASE[5]))]:
            distance[:,:,k][green] += 35000
    indices = Image.fromarray(distance.argmin(2).astype('uint8')).filter(ImageFilter.ModeFilter(5))
    a[:,:,:3] = palette[np.array(indices)]
    a[:,:,3] = alpha.astype('uint8')*255
    a[~alpha,:3] = 0
    result = Image.fromarray(a)
    if not result.getbbox(): raise ValueError('Empty cell')
    return result

def cell(sheet,col,row,cols,rows):
    return sheet.crop((round(col*sheet.width/cols),round(row*sheet.height/rows),round((col+1)*sheet.width/cols),round((row+1)*sheet.height/rows)))

def process():
    portrait = Image.open(SHEETS/'flat_portraits.png').convert('RGBA')
    for i,u in enumerate(IDS):
        tile = clean(cell(portrait,i%4,i//4,4,4),u)
        portrait.paste(tile,(round((i%4)*portrait.width/4),round((i//4)*portrait.height/4)))
        old = Image.open(BACKUP/(u+'.png')).convert('RGBA'); box = old.getbbox()
        im = tile.crop(tile.getbbox()).resize((box[2]-box[0],box[3]-box[1]),Image.Resampling.LANCZOS)
        canvas = Image.new('RGBA',old.size); canvas.alpha_composite(im,box[:2]); canvas.save(UNITS/(u+'.png'))
        assert canvas.size == old.size and canvas.getbbox() == box
        REPORT['portraits'][u] = {'canvas':list(canvas.size),'bbox':list(box)}
    portrait.save(SHEETS/'flat_portraits.png')
    sheet = Image.open(SHEETS/'flat_sprites_knight_shield.png').convert('RGBA')
    for index,u in enumerate(IDS[:2]):
        crops = {}
        for row,action in enumerate(['idle','attack']):
            for col,facing in enumerate(['front','back','side']):
                tile = clean(cell(sheet,index*3+col,row,6,2),u,True)
                sheet.paste(tile,(round((index*3+col)*sheet.width/6),round(row*sheet.height/2)))
                crops[facing+'_'+action] = tile.crop(tile.getbbox())
        old_boxes = [Image.open(BACKUP/u/(p+'.png')).getbbox() for p in POSES]
        baseline = max(b[3] for b in old_boxes)
        target = max(b[3]-b[1] for b in old_boxes)
        scale = min(target/max(im.height for im in crops.values()),248/max(im.width for im in crops.values()))
        REPORT['sprites'][u] = {}
        for pose,im in crops.items():
            im = im.resize((round(im.width*scale),round(im.height*scale)),Image.Resampling.LANCZOS)
            im = im.crop(im.getbbox())
            canvas = Image.new('RGBA',(256,256)); canvas.alpha_composite(im,(128-im.width//2,baseline-im.height))
            canvas.save(UNITS/u/(pose+'.png'))
            box = canvas.getbbox()
            assert box[3] == baseline and abs((box[0]+box[2])/2-128) <= .5
            REPORT['sprites'][u][pose] = list(box)
    sheet.save(SHEETS/'flat_sprites_knight_shield.png')
    for u in IDS[2:]:
        for pose in POSES:
            assert (UNITS/u/(pose+'.png')).read_bytes() == (BACKUP/u/(pose+'.png')).read_bytes(), u
    assert (UNITS/'sprites_manifest.json').read_bytes() == (BACKUP/'sprites_manifest.json').read_bytes()
    (SHEETS/'flat_slicing_report.json').write_text(json.dumps(REPORT,indent=2)+'\n')

def panel(root):
    canvas = Image.new('RGB',(1536,1680),'#70747c'); draw = ImageDraw.Draw(canvas)
    for i,u in enumerate(IDS):
        x=(i%4)*384; y=(i//4)*280
        draw.text((x+8,y+6),u,fill='white')
        im=Image.open(root/(u+'.png')).convert('RGBA'); canvas.paste(im,(x+64,y+24),im)
    for row,u in enumerate(IDS[:2]):
        for col,pose in enumerate(POSES):
            x=col*256; y=1120+row*280
            draw.text((x+8,y+6),u+' / '+pose,fill='white')
            im=Image.open(root/u/(pose+'.png')).convert('RGBA'); canvas.paste(im,(x,y+24),im)
    return canvas

if __name__ == '__main__':
    process()
    flat=panel(UNITS); flat.save(SHEETS/'flat_pilot_preview.png')
    comparison=Image.new('RGB',(3072,1720),'#50545c')
    d=ImageDraw.Draw(comparison); d.text((16,12),'DETAILED / ORIGINAL',fill='white'); d.text((1552,12),'FLAT / PILOT',fill='white')
    comparison.paste(panel(BACKUP),(0,40)); comparison.paste(flat,(1536,40)); comparison.save(SHEETS/'flat_pilot_compare.png')
    print('Verified: 16 portrait sizes/bounds; 12 sprite sizes/baselines; other 84 sprites and manifest unchanged.')
