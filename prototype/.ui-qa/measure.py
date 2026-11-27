import sys, json
from pathlib import Path
sys.path.insert(0,str(Path(__file__).parent/'deps'))
from PIL import Image
names=['panel_white','panel_sky','frame_slot','frame_card_blue','frame_card_violet','frame_card_mint','bar_header','ribbon_banner','btn_blue','btn_violet','btn_mint','btn_white']
result={}
for name in names:
 im=Image.open('assets/ui2/'+name+'.png').convert('RGBA');w,h=im.size
 def runs(pixels):
  out=[];prev=None
  for i,(r,g,b,a) in enumerate(pixels):
   k='transparent' if a<128 else ('outline' if max(r,g,b)<150 else 'fill')
   if k!=prev: out.append([i,k]);prev=k
  return out
 result[name]={'size':[w,h],'opaque_bbox':im.getchannel('A').point(lambda a:255 if a>=128 else 0).getbbox(),'center_rgba':im.getpixel((w//2,h//2)),'horizontal_runs':runs([im.getpixel((x,h//2)) for x in range(w)]),'vertical_runs':runs([im.getpixel((w//2,y)) for y in range(h)])}
Path('.ui-qa/measurements.json').write_text(json.dumps(result,indent=2))
print('Measured',len(result),'existing PNGs')
