import sys,json
from pathlib import Path
sys.path.insert(0,str(Path(__file__).parent/'deps'))
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='C:/Program Files/Google/Chrome/Application/chrome.exe',headless=True)
 page=b.new_page(viewport={'width':360,'height':780})
 page.on('pageerror',lambda e: print('PAGEERROR',e))
 page.goto('http://127.0.0.1:8765');page.wait_for_selector('#battleBtn')
 page.locator('[data-tab="cards"]').click();page.locator('[data-card]').first.click();page.wait_for_timeout(400)
 data=page.locator('.sheet, .deck-panel, .roster-wrap, .tile').evaluate_all('els=>els.map(e=>({selector:e.className,source:getComputedStyle(e).borderImageSource,slice:getComputedStyle(e).borderImageSlice,width:getComputedStyle(e).borderImageWidth,rect:e.getBoundingClientRect().toJSON()}))')
 for e in data:
  assert 'assets/px/ui/' in e['source'],e
  assert 'fill' in e['slice'],e
  assert e['rect']['x']>=-0.5 and e['rect']['right']<=360.5,e
 page.screenshot(path='.ui-qa/screenshots/mobile-modal.png')
 Path('.ui-qa/computed-styles.json').write_text(json.dumps(data,indent=2))
 print('PASS: 360x780 pixel 9-slice sources, fill, horizontal bounds')
 b.close()
