"""UI 정렬 점검: 모든 화면에서
 (1) 요소가 자기를 담은 패널(테두리 안쪽) 밖으로 삐져나오는지
 (2) 같은 줄(그리드, 플렉스 줄)의 형제 요소끼리 폭, 높이, 세로 가운데가 맞는지
 (3) 화면 좌우 여백이 12px 기준에서 벗어나는지
를 잰다. 의도된 모서리 배지(자물쇠, 출전 깃발, 역할 칩 등)는 뺀다.

  (Blender 파이썬) .ui-qa/layout_audit.py [가로,세로]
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
  const app = document.getElementById('app').getBoundingClientRect();
  const R = (e) => { const r = e.getBoundingClientRect(); return { l: (r.left - app.left) / s, r: (r.right - app.left) / s, t: (r.top - app.top) / s, b: (r.bottom - app.top) / s, w: r.width / s, h: r.height / s }; };
  const vis = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 1 && r.height > 1 && cs.visibility !== 'hidden' && cs.display !== 'none' && parseFloat(cs.opacity) > 0.05; };
  const name = (e) => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : '');
  // 의도적으로 모서리 밖에 걸치는 배지, 떠다니는 연출, 유닛(보드 위 스프라이트는 칸보다 큼)
  const SKIP = '.t-lock, .t-up, .t-prog, .t-name, .role-chip, .sk, .badge, .plus, .ci, .lk, .unit, .unit *, .fx, .afx, .proj, .float, .ring, .tabbar .ti, .chest-fb, .cs-foot .ci, .mm-vsic, .arena-img, .as-img, .tile.in-deck, .dp-tag, .slot-lock, .co-card *, .cc-art, .hud .who .tr img, .mode-badge img, .drag-ghost, .peek, .ds.q b, .cslot.ready, .cslot.new';
  const out = [];
  const panels = document.querySelectorAll('.px-parch, .px-stone, .px-wood, .px-cloth, .contract, .dpanel, .hud, .cslot, .tile, .card, .deck-preview, .roster-wrap, .deck-panel, .top2 .cbar, .top2 .tbar, .top2 .who, .sheet, .lists, .actions, .arena, .px-btn, .tabbar button');
  for (const p of panels) {
    if (!vis(p)) continue;
    const pr = R(p);
    const cs = getComputedStyle(p);
    // 테두리 안쪽 기준 (border-image 그림은 테두리 폭까지 그려지므로 테두리 바깥선 기준으로 본다)
    for (const c of p.querySelectorAll(':scope > *, :scope > * > *')) {
      if (!vis(c) || c.closest(SKIP) || c.matches(SKIP)) continue;
      if (p.contains(c) && c.closest('.roster') && !p.matches('.roster-wrap, .tile')) continue;
      const cr = R(c);
      const over = Math.max(pr.l - cr.l, cr.r - pr.r, pr.t - cr.t, cr.b - pr.b);
      if (over > 1.5) out.push(`패널 밖으로 ${over.toFixed(0)}px: ${name(c)} in ${name(p)}`);
    }
  }
  // 같은 줄 형제: 그리드, 가로 플렉스
  for (const row of document.querySelectorAll('.top2 .cur-row, .top2 .prof-row, .deck-tabs, .dp-pick, .deck-grid, .card-grid, .dp-row, .drow, .pair, .shelf, .actions, .tabbar, .mm-vs, .lists .lrow')) {
    if (!vis(row)) continue;
    const kids = [...row.children].filter((k) => vis(k) && !k.matches('.mm-vsic'));
    if (kids.length < 2) continue;
    const rs = kids.map(R);
    // 같은 행끼리만 비교 (그리드 여러 줄)
    const lines = {};
    rs.forEach((r, i) => { const key = Math.round(r.t / 8); (lines[key] = lines[key] || []).push([r, kids[i]]); });
    for (const ln of Object.values(lines)) {
      if (ln.length < 2) continue;
      const cy = ln.map(([r]) => (r.t + r.b) / 2);
      if (Math.max(...cy) - Math.min(...cy) > 1.5) out.push(`세로 가운데 다름 ${name(row)}: ${cy.map((v) => v.toFixed(0)).join(',')}`);
      const same = row.matches('.deck-tabs, .dp-pick, .deck-grid, .card-grid, .dp-row, .drow, .pair, .shelf, .tabbar');
      if (same) {
        const ws = ln.map(([r]) => r.w), hs = ln.map(([r]) => r.h);
        if (Math.max(...ws) - Math.min(...ws) > 1.5) out.push(`폭 다름 ${name(row)}: ${ws.map((v) => v.toFixed(0)).join(',')}`);
        if (Math.max(...hs) - Math.min(...hs) > 1.5) out.push(`높이 다름 ${name(row)}: ${hs.map((v) => v.toFixed(0)).join(',')}`);
      }
      // 간격이 들쭉날쭉한지
      const sorted = ln.map(([r]) => r).sort((a, b) => a.l - b.l);
      const gaps = sorted.slice(1).map((r, i) => r.l - sorted[i].r);
      if (gaps.length > 1 && Math.max(...gaps) - Math.min(...gaps) > 1.5) out.push(`간격 다름 ${name(row)}: ${gaps.map((v) => v.toFixed(0)).join(',')}`);
    }
  }
  // 화면 좌우 여백
  for (const p of document.querySelectorAll('.top2, .deck-preview, .shelf, .barracks > *, .contract, .dpanel, .hud, .guide, .actions, .mm-vs')) {
    if (!vis(p)) continue;
    const r = R(p);
    if (Math.abs(r.l - 12) > 1.5 || Math.abs(480 - r.r - 12) > 1.5) out.push(`좌우 여백 ${r.l.toFixed(0)} / ${(480 - r.r).toFixed(0)}: ${name(p)}`);
  }
  return out;
}'''

srv = subprocess.Popen([sys.executable, 'tools/serve.py', '8773'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(2.5)
found = {}
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path='C:/Program Files/Google/Chrome/Application/chrome.exe', headless=True)
        pg = b.new_page(viewport={'width': VW, 'height': VH})
        pg.goto('http://127.0.0.1:8773')
        pg.wait_for_selector('#battleBtn')

        def check(label):
            pg.wait_for_timeout(900)
            for line in pg.evaluate(JS):
                found.setdefault(line, []).append(label)

        check('로비')
        pg.locator('[data-tab="cards"]').click(); check('병영')
        pg.locator('.roster [data-card]').first.click(); check('카드 상세')
        pg.locator('.sheet-close').click()
        pg.locator('[data-tab="battle"]').click()
        pg.locator('#gearBtn').click(); check('설정'); pg.locator('.sheet-close').click()
        pg.locator('#battleBtn').click(); pg.wait_for_timeout(300); check('매칭')
        pg.wait_for_selector('.pair .card', timeout=20000); check('분배 1턴')
        for _ in range(2):
            pg.locator('.pair .card').first.click(); pg.wait_for_timeout(1800)
        check('분배 3턴')
        for _ in range(2):
            pg.locator('.pair .card').first.click(); pg.wait_for_timeout(1800)
        pg.wait_for_selector('#auto', timeout=60000); check('배치')
        pg.locator('#ready').click(); pg.wait_for_selector('.screen.battle', timeout=60000); check('전투')
        pg.wait_for_selector('#again', timeout=150000); check('결과')
        pg.locator('#again').click(); pg.wait_for_selector('#battleBtn')
        slots = pg.locator('[data-slot]')
        if slots.count():
            slots.first.click(); check('상자 창')
finally:
    srv.terminate()
for line, where in found.items():
    print(f'{line}  <- {", ".join(sorted(set(where)))}')
print('총', len(found))
