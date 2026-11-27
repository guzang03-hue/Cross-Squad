"""정렬 검사: 화면마다 그림이 칸 가운데에 있는지, 칸 밖으로 나가는지, 같은 줄 패널의 좌우 끝이 맞는지 잰다.

  (Blender 파이썬) .ui-qa/align.py [가로,세로]

어긋남이 1.5px 를 넘는 것만 출력한다. 서버는 tools/serve.py 로 8768 포트에 띄운다.
"""
import subprocess
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent / 'deps'))
from playwright.sync_api import sync_playwright  # noqa: E402

VW, VH = [int(v) for v in (sys.argv[1] if len(sys.argv) > 1 else '480,1120').split(',')]

JS = r'''() => {
  const s = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--s')) || 1;
  const out = [];
  const R = (e) => { const r = e.getBoundingClientRect(); return { l: r.left / s, r: r.right / s, t: r.top / s, b: r.bottom / s, w: r.width / s, h: r.height / s }; };
  const name = (e) => (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : e.tagName);
  // 1) 그림이 담긴 칸의 가로 가운데에 있는지, 칸 밖으로 나가는지
  for (const box of document.querySelectorAll('.t-art, .dp-c, .ds, .mm-face, .pc-art, .card .art, .cs-img, .top2 .av, .sc-art, .cc-art, .cd-art, .as-img, .mm-arena')) {
    const img = box.querySelector('img');
    if (!img || !img.offsetParent) continue;
    const a = R(box), b = R(img);
    const dx = (b.l + b.r) / 2 - (a.l + a.r) / 2;
    if (Math.abs(dx) > 1.5) out.push(`가운데 어긋남 ${name(box)} dx=${dx.toFixed(1)}`);
    if (b.l < a.l - 1 || b.r > a.r + 1 || b.t < a.t - 1 || b.b > a.b + 1) out.push(`칸 밖으로 나감 ${name(box)} 칸 ${a.w.toFixed(0)}x${a.h.toFixed(0)} 그림 ${b.w.toFixed(0)}x${b.h.toFixed(0)} (${(b.l - a.l).toFixed(0)},${(b.t - a.t).toFixed(0)})`);
  }
  // 2) 화면 좌우 여백: 큰 패널들의 왼쪽, 오른쪽 끝
  const edges = {};
  for (const p of document.querySelectorAll('.top2 .cur-row, .top2 .prof-row, .deck-preview, .sortie, .shelf, .barracks > *, .contract, .dlists > *, .hud, .guide, .lists, .bench, .actions')) {
    if (!p.offsetParent) continue;
    const a = R(p);
    edges[name(p)] = `${a.l.toFixed(0)}..${a.r.toFixed(0)}`;
  }
  // 3) 같은 줄 요소 높이와 세로 가운데
  for (const row of document.querySelectorAll('.top2 .cur-row, .top2 .prof-row, .hud, .actions.tools, .drow, .pair, .dp-row, .shelf, .tabbar')) {
    if (!row.offsetParent) continue;
    const kids = [...row.children].filter((k) => k.offsetParent);
    const cs = kids.map((k) => { const r = R(k); return (r.t + r.b) / 2; });
    if (cs.length > 1 && Math.max(...cs) - Math.min(...cs) > 1.5) out.push(`세로 가운데 어긋남 ${name(row)}: ${cs.map((c) => c.toFixed(0)).join(',')}`);
  }
  return { out, edges };
}'''

srv = subprocess.Popen([sys.executable, 'tools/serve.py', '8768'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1)
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path='C:/Program Files/Google/Chrome/Application/chrome.exe', headless=True)
        pg = b.new_page(viewport={'width': VW, 'height': VH})
        pg.goto('http://127.0.0.1:8768')
        pg.wait_for_selector('#battleBtn')

        def check(label):
            pg.wait_for_timeout(900)
            r = pg.evaluate(JS)
            print(f'== {label}')
            for line in r['out']:
                print('  ', line)
            print('   여백:', ' | '.join(f'{k} {v}' for k, v in r['edges'].items()))

        check('로비')
        pg.locator('[data-tab="cards"]').click()
        check('병영')
        pg.locator('[data-tab="battle"]').click()
        pg.locator('#battleBtn').click()
        pg.wait_for_timeout(300)
        check('매칭')
        pg.wait_for_selector('.pair .card', timeout=20000)
        check('분배 1턴')
        for _ in range(2):
            pg.locator('.pair .card').first.click()
            pg.wait_for_timeout(1800)
        check('분배 3턴')
        for _ in range(2):
            pg.locator('.pair .card').first.click()
            pg.wait_for_timeout(1800)
        pg.wait_for_selector('#auto', timeout=60000)
        check('배치 (대기석)')
finally:
    srv.terminate()
