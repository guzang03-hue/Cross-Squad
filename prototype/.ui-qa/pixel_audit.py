"""도트 셰이더 점검: 모든 화면을 돌며 (1) 불러온 이미지가 셰이더를 거친 폴더(assets/px, assets/fx)인지,
(2) 화면에 보이는 그림의 도트가 실제 화면 픽셀 정수배로 그려지는지, (3) 도트 느낌을 깨는 CSS(둥근 모서리, 흐린 그림자,
그라데이션, 흐림 필터, 보간 확대)가 있는지 모은다. 글꼴은 점검에서 뺀다.

  (Blender 파이썬) .ui-qa/pixel_audit.py [가로,세로]
"""
import json
import subprocess
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent / 'deps'))
from playwright.sync_api import sync_playwright  # noqa: E402

VW, VH = [int(v) for v in (sys.argv[1] if len(sys.argv) > 1 else '480,1120').split(',')]

JS = r'''() => {
  const k = window.__pxk || 1;
  const s = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--s')) || 1;
  const vis = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && parseFloat(cs.opacity) > 0.05; };
  const name = (e) => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : '');
  const urls = [], scale = [], css = [];
  for (const e of document.querySelectorAll('#app *, body > .modal *, body > .chest-open *, #app')) {
    if (!vis(e)) continue;
    const cs = getComputedStyle(e);
    // 그림 출처
    if (e.tagName === 'IMG' && e.currentSrc) urls.push(['img', e.currentSrc, name(e)]);
    for (const prop of ['backgroundImage', 'borderImageSource']) {
      const m = (cs[prop] || '').match(/url\("?([^")]+)"?\)/);
      if (m) urls.push([prop === 'backgroundImage' ? 'bg' : 'border', m[1], name(e)]);
      if (/gradient\(/.test(cs[prop] || '')) css.push(['그라데이션', name(e)]);
    }
    // img 도트 배율: 화면 너비 / 원본 너비 가 정수인지
    if (e.tagName === 'IMG' && e.naturalWidth) {
      const dev = (e.getBoundingClientRect().width / s) * k;
      const m = dev / e.naturalWidth;
      if (Math.abs(m - Math.round(m)) > 0.05 || m < 0.95) scale.push([name(e), e.naturalWidth, (e.getBoundingClientRect().width / s).toFixed(1), m.toFixed(2), (e.getAttribute('src') || '').split('/').slice(-2).join('/')]);
      if (cs.imageRendering !== 'pixelated') css.push(['보간 확대(pixelated 아님)', name(e)]);
    }
    if (parseFloat(cs.borderTopLeftRadius) > 0.5 || parseFloat(cs.borderBottomRightRadius) > 0.5) css.push(['둥근 모서리 ' + cs.borderTopLeftRadius, name(e)]);
    const bs = cs.boxShadow;
    if (bs && bs !== 'none') {
      // "색 x y 흐림 퍼짐" 에서 흐림이 0 이 아니면
      for (const part of bs.split(/,(?![^(]*\))/)) {
        const nums = part.replace(/rgba?\([^)]*\)/, '').trim().split(/\s+/).map(parseFloat);
        if (nums.length >= 3 && nums[2] > 0) { css.push(['흐린 그림자 ' + part.trim(), name(e)]); break; }
      }
    }
    // 흐림 필터, 흐림 값이 0 이 아닌 drop-shadow (0px 흐림의 단단한 그림자는 괜찮다)
    const f = cs.filter || '';
    if (/blur\(/.test(f) || /drop-shadow\([^)]*\)\s*[\d.]+px\s+[\d.]+px\s+[1-9]/.test(f.replace(/rgba?\([^)]*\)/g, ''))) css.push(['흐림 필터 ' + f, name(e)]);
    const ts = cs.textShadow;
    if (ts && ts !== 'none' && /\d+px \d+px [1-9]/.test(ts.replace(/rgba?\([^)]*\)/g, ''))) css.push(['흐린 글자 그림자', name(e)]);
  }
  return { urls, scale, css };
}'''

srv = subprocess.Popen([sys.executable, 'tools/serve.py', '8770'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1)
report = {'requests': set(), 'nonpx': {}, 'scale': {}, 'css': {}}
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path='C:/Program Files/Google/Chrome/Application/chrome.exe', headless=True)
        pg = b.new_page(viewport={'width': VW, 'height': VH})
        pg.on('response', lambda r: report['requests'].add(r.url.split('8770/')[-1]) if r.request.resource_type == 'image' and r.status == 200 else None)
        pg.goto('http://127.0.0.1:8770')
        pg.wait_for_selector('#battleBtn')

        def check(label):
            pg.wait_for_timeout(900)
            r = pg.evaluate(JS)
            for kind, url, who in r['urls']:
                path = url.split('8770/')[-1]
                if not (path.startswith('assets/px/') or path.startswith('assets/fx/')):
                    report['nonpx'].setdefault(path, set()).add(f'{label} {who}')
            for who, nw, w, m, src in r['scale']:
                report['scale'].setdefault(f'{src} (원본 {nw}도트, 표시 {w}px, 도트당 {m}화면px)', set()).add(f'{label} {who}')
            for what, who in r['css']:
                report['css'].setdefault(what, set()).add(f'{label} {who}')

        check('로비')
        pg.locator('[data-tab="cards"]').click(); check('병영')
        pg.locator('.roster [data-card]').first.click(); check('카드 상세')
        pg.locator('.sheet-close').click()
        pg.locator('[data-tab="battle"]').click()
        pg.locator('#battleBtn').click(); pg.wait_for_timeout(300); check('매칭')
        pg.wait_for_selector('.pair .card', timeout=20000); check('분배')
        for _ in range(4):
            pg.locator('.pair .card').first.click(); pg.wait_for_timeout(1800)
        pg.wait_for_selector('#auto', timeout=60000); pg.locator('#auto').click(); check('배치')
        pg.locator('#ready').click(); pg.wait_for_selector('.screen.battle', timeout=60000)
        for t in range(6):
            pg.wait_for_timeout(1500); check(f'전투{t}')
        pg.wait_for_selector('#again', timeout=150000); check('결과')
        pg.locator('#again').click(); pg.wait_for_selector('#battleBtn')
        slots = pg.locator('[data-slot]')
        if slots.count():
            slots.first.click(); check('상자 모달')
finally:
    srv.terminate()

print('== 불러온 이미지 중 셰이더 폴더(assets/px, assets/fx) 밖:')
for u in sorted(report['requests']):
    if not (u.startswith('assets/px/') or u.startswith('assets/fx/')):
        print('  ', u)
print('== 화면에 보이는 그림 중 셰이더 폴더 밖:')
for u, w in report['nonpx'].items():
    print('  ', u, '<-', sorted(w)[:3])
print('== 도트가 화면 픽셀 정수배가 아닌 그림:')
for u, w in report['scale'].items():
    print('  ', u, '<-', sorted(w)[:2])
print('== 도트 느낌을 깨는 CSS:')
for u, w in report['css'].items():
    print('  ', u, '<-', len(w), sorted(w)[:3])
