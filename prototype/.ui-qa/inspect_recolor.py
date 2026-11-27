"""Create nearest-neighbor 2x crops for texture QA, including every chest/frame."""
from pathlib import Path
from PIL import Image, ImageDraw

root = Path(__file__).resolve().parents[1]
ui = root / 'assets/ui2'
names = ['bg_result.png', 'bg_match.png', 'crest_arena.png']
names += [p.name for p in sorted(ui.glob('chest_*.png'))]
names += [p.name for p in sorted(ui.glob('frame_*.png'))]
canvas = Image.new('RGB', (960, ((len(names)+2)//3)*350), '#eee5d5')
draw = ImageDraw.Draw(canvas)
for i, name in enumerate(names):
    im = Image.open(ui / name).convert('RGBA')
    original = Image.open(ui / '_pastel_backup' / name).convert('RGBA')
    assert im.size == original.size
    assert im.getchannel('A').tobytes() == original.getchannel('A').tobytes()
    x, y = (i%3)*320, (i//3)*350
    if name == 'bg_result.png':
        left, top = 260, 800
    elif name == 'bg_match.png':
        left, top = 30, 720
    elif name.startswith('frame_'):
        left, top = 0, 0
    else:
        left, top = max(0, im.width//2-75), max(0, im.height//2-75)
    crop = im.crop((left,top,left+150,top+150)).resize((300,300),Image.Resampling.NEAREST)
    canvas.paste(crop,(x+10,y+30),crop)
    draw.text((x+10,y+8),name+' 2x',fill='#1b2340')
canvas.save(root / '.ui-qa/screenshots/texture-2x.png')
print('PASS: enlarged texture contact sheet; chest/frame sizes and alpha unchanged')
