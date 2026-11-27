import sys, json, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent/'deps'))
from playwright.sync_api import sync_playwright
import os
VW,VH=[int(v) for v in os.environ.get('QA_VP','480,1120').split(',')]
out=Path('.ui-qa/screenshots'+('' if (VW,VH)==(480,1120) else f'_{VW}x{VH}'));out.mkdir(exist_ok=True)
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='C:/Program Files/Google/Chrome/Application/chrome.exe',headless=True)
 page=browser.new_page(viewport={'width':VW,'height':VH},device_scale_factor=1)
 page.on('pageerror',lambda e: print('PAGEERROR',e))
 old=[]
 page.on('request',lambda r: old.append(r.url) if '/assets/ui2/' in r.url else None)
 page.goto('http://127.0.0.1:8765');page.wait_for_selector('#battleBtn');page.screenshot(path=str(out/'home.png'))
 page.locator('[data-tab="cards"]').click();page.screenshot(path=str(out/'cards.png'))
 page.locator('.roster [data-card]').first.click();page.wait_for_timeout(400);page.screenshot(path=str(out/'card-modal.png'))
 page.locator('.sheet-close').click();page.locator('[data-tab="battle"]').click()
 page.locator('#battleBtn').click();page.screenshot(path=str(out/'matching.png'))
 page.wait_for_selector('.pair .card',timeout=15000);page.wait_for_timeout(500);page.screenshot(path=str(out/'draft.png'))
 for i in range(4):
  page.locator('.pair .card').first.click();page.wait_for_timeout(1800)
 page.wait_for_selector('#auto',timeout=60000);page.screenshot(path=str(out/'placement.png'))
 page.locator('#auto').click();page.locator('#ready').click();page.wait_for_selector('.screen.battle',timeout=60000);page.wait_for_timeout(500);page.screenshot(path=str(out/'battle.png'))
 page.wait_for_selector('#again',timeout=150000);page.wait_for_timeout(700);page.screenshot(path=str(out/'result.png'))
 # 결과 화면 승패 모습 (화면 표시만 바꾸는 시각 확인용. 게임 상태와 보상은 건드리지 않음)
 for outcome, label in [('win', '성채 함락'), ('lose', '성채 상실'), ('draw', '무승부')]:
  page.evaluate('''([outcome, label]) => {
   const r = document.querySelector('.result');
   r.className = 'screen result ' + outcome;
   r.querySelectorAll('.tflag').forEach((f) => { f.style.display = outcome === 'draw' ? 'none' : ''; f.src = 'assets/px/ui/' + (outcome === 'win' ? 'flag_blue_l' : 'flag_red_l') + '.png'; });
   r.querySelector('.result-big').textContent = label;
  }''', [outcome, label])
  page.wait_for_timeout(400)
  page.screenshot(path=str(out/('result-'+outcome+'-preview.png')))
 # 픽셀 규칙 검사: 보이는 이미지는 모두 assets/px 또는 assets/fx 이고 image-rendering 이 pixelated
 bad = page.evaluate(r'''() => [...document.querySelectorAll('img')].filter((i) => i.offsetParent && !/assets\/(px|fx)\//.test(i.src) || (i.offsetParent && getComputedStyle(i).imageRendering !== 'pixelated')).map((i) => i.src)''')
 assert not bad, ('pixel rule', bad)
 page.locator('#again').click();page.wait_for_selector('#battleBtn')
 slots=page.locator('[data-slot]')
 if slots.count():
  slots.first.click();page.wait_for_timeout(400);page.screenshot(path=str(out/'chest-modal.png'))
  page.locator('#mGem').click();page.wait_for_selector('.chest-open');page.screenshot(path=str(out/'chest-open.png'))
  page.locator('.co-stage').click();page.wait_for_timeout(1100);page.screenshot(path=str(out/'chest-gold.png'))
  page.locator('#coSkip').click();page.wait_for_timeout(500);page.screenshot(path=str(out/'chest-summary.png'))
 assert not old, ('ui2 requested', old[:5])
 print('PASS: pixel assets only, no ui2 requests')
 print('Screenshots:',[x.name for x in out.glob('*.png')])
 browser.close()
