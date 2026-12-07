// 전투 시뮬레이션 (서버 전용, 결정론)
// 입력: 양측 유닛 + 시드 → 출력: 이벤트 로그 + 승자. 클라는 로그를 재생만 한다.
// 좌표: 전체 4열 × 8행. A 진영 = 4~7행(전선 4행), B 진영 = 0~3행(전선 3행)
(function (root) {
  const CS = (root.CS = root.CS || {});
  const ROWS = 8;
  const COLS = 4;
  // 기획서 2.4: 전멸로만 승패, 제한 시간은 실제 시간 60초 [가정], 그 안에 전멸이 없으면 무승부
  // 배속은 실제 시간 기준: 0~20초 1배, 20~40초 2배, 40~60초 4배
  // 1틱 = 게임 시간 0.1초라서 게임 시간으로는 20 + 40 + 80 = 140초 = 1,400틱
  const MAX_T = 1400;
  CS.BATTLE_MAX_TICKS = MAX_T;
  CS.BATTLE_REAL_SEC = 60;
  // t번째 틱의 배속 (게임 시간 20초 = 200틱, 60초 = 600틱에서 바뀜)
  CS.battleSpeedAt = function (t) { return t >= 600 ? 4 : t >= 200 ? 2 : 1; };
  // 1~ticks번째 틱을 재생하는 데 걸리는 실제 시간 (ms)
  CS.battleRealMs = function (ticks) {
    const a = Math.min(ticks, 199);
    const b = Math.min(Math.max(ticks - 199, 0), 400);
    const c = Math.max(ticks - 599, 0);
    return a * 100 + b * 50 + c * 25;
  };
  // A 진영(아래) 기준: 앞(위) → 뒤 → 왼 → 오 → 대각선. B 진영은 180° 회전한 순서를 쓴다.
  const DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [-1, 1], [1, -1], [1, 1]];
  const DIRS_B = DIRS.map(([dr, dc]) => [-dr, -dc]);

  function dist(a, b) {
    return Math.max(Math.abs(a.r - b.r), Math.abs(a.c - b.c));
  }
  function less(a, b) {
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i];
    return false;
  }

  CS.simulateBattle = function (input, seed) {
    const rng = CS.createRng(seed);
    const sideCount = { A: 0, B: 0 };

    const units = input.units.map((u) => {
      const card = CS.CARDS[u.cardId];
      const st = CS.unitStats(u.cardId, u.level);
      const idx = sideCount[u.side]++;
      return {
        id: u.id, side: u.side, cardId: u.cardId, level: u.level, r: u.r, c: u.c,
        ord: idx * 2 + (u.side === 'A' ? 0 : 1), // A0,B0,A1,B1… 순으로 행동 (선공 편향 방지)
        maxHp: st.hp, hp: st.hp, atk: st.atk, def: st.def,
        as: card.as, range: card.range, ms: card.ms, manaMax: card.mana, mana: 0, skill: card.skill,
        atkCd: Math.floor(card.as / 2), moveCd: 0, target: null, alive: true,
        tauntBy: null, tauntT: 0, shieldT: 0, guardT: 0, rageT: 0, stunT: 0, poisonT: 0, poisonDmg: 0,
      };
    });
    units.sort((a, b) => a.ord - b.ord);
    // 선공 편향 방지: 틱마다 시드 RNG로 A 먼저(A0,B0,A1…) / B 먼저(B0,A0,B1…)를 정함
    // (공격 간격이 짝수라 단순 교대는 한쪽으로 쏠림 → 결정론 유지하면서 기대값 50:50)
    const orderB = units.slice().sort((a, b) => (a.ord ^ 1) - (b.ord ^ 1));
    // 좌우 판단은 각 진영 시점 기준 (B 진영은 180° 회전해서 보므로 화면 좌우가 반대)
    const lc = (u, e) => (u.side === 'A' ? e.c : COLS - 1 - e.c);
    const dirsOf = (u) => (u.side === 'A' ? DIRS : DIRS_B);

    const log = [];
    let t = 0;
    const E = (o) => {
      o.t = t;
      log.push(o);
    };
    const enemiesOf = (u) => units.filter((x) => x.alive && x.side !== u.side);
    const alliesOf = (u) => units.filter((x) => x.alive && x.side === u.side);
    const aliveOf = (side) => units.filter((x) => x.alive && x.side === side);
    const at = (r, c) => units.find((x) => x.alive && x.r === r && x.c === c);
    const inB = (r, c) => r >= 0 && r < ROWS && c >= 0 && c < COLS;

    // 타겟팅: 가장 가까운 적 → 같은 거리면 행 차이가 작은 쪽(앞쪽) → 왼쪽 열 → 순번
    function nearest(u, list) {
      let best = null, bk = null;
      for (const e of list) {
        const k = [dist(u, e), Math.abs(u.r - e.r), lc(u, e), e.ord];
        if (!best || less(k, bk)) { best = e; bk = k; }
      }
      return best;
    }
    function farthest(u, list) {
      let best = null, bk = null;
      for (const e of list) {
        const k = [-dist(u, e), lc(u, e), e.ord];
        if (!best || less(k, bk)) { best = e; bk = k; }
      }
      return best;
    }

    function kill(tgt) {
      tgt.alive = false;
      E({ k: 'die', id: tgt.id });
    }
    function damage(src, tgt, pct, canCrit) {
      if (!tgt.alive) return;
      let raw = Math.floor((src.atk * pct) / 100);
      let crit = false;
      if (canCrit && rng.int(100) < 10) {
        raw = Math.floor((raw * 3) / 2);
        crit = true;
      }
      let dmg = Math.floor((raw * 100) / (100 + tgt.def));
      let dr = 0;
      if (tgt.shieldT > 0) dr += 50;
      if (tgt.guardT > 0) dr += 30;
      if (dr > 70) dr = 70;
      dmg = Math.max(1, Math.floor((dmg * (100 - dr)) / 100));
      tgt.hp = Math.max(0, tgt.hp - dmg);
      if (tgt.hp > 0) tgt.mana = Math.min(tgt.manaMax, tgt.mana + 5);
      E({ k: 'dmg', id: tgt.id, v: dmg, hp: tgt.hp, crit: crit ? 1 : 0, mp: tgt.mana });
      if (tgt.hp <= 0) kill(tgt);
    }
    function trueDamage(tgt, v) {
      if (!tgt.alive) return;
      tgt.hp = Math.max(0, tgt.hp - v);
      E({ k: 'dmg', id: tgt.id, v, hp: tgt.hp, crit: 0, dot: 1 });
      if (tgt.hp <= 0) kill(tgt);
    }
    function heal(src, tgt, pct) {
      const v = Math.floor((src.atk * pct) / 100);
      const before = tgt.hp;
      tgt.hp = Math.min(tgt.maxHp, tgt.hp + v);
      E({ k: 'heal', id: tgt.id, v: tgt.hp - before, hp: tgt.hp });
    }
    function moveTo(u, r, c, how) {
      u.r = r;
      u.c = c;
      E({ k: 'mv', id: u.id, r, c, how: how || 'walk' });
    }
    function step(u, target) {
      const cur = dist(u, target);
      let best = null, bd = cur;
      for (const [dr, dc] of dirsOf(u)) {
        const r = u.r + dr, c = u.c + dc;
        if (!inB(r, c) || at(r, c)) continue;
        const d = Math.max(Math.abs(r - target.r), Math.abs(c - target.c));
        if (d < bd) { bd = d; best = [r, c]; }
      }
      if (best) moveTo(u, best[0], best[1]);
    }

    const SKILLS = {
      taunt(u) {
        for (const e of enemiesOf(u)) if (dist(u, e) <= 2) { e.tauntBy = u; e.tauntT = 30; }
      },
      shieldSelf(u) { u.shieldT = 20; },
      pierce(u, tg) {
        const dr = Math.sign(tg.r - u.r), dc = Math.sign(tg.c - u.c);
        const hit = [tg];
        for (let i = 1; i <= 2; i++) {
          const e = at(u.r + dr * i, u.c + dc * i);
          if (e && e.side !== u.side && hit.indexOf(e) < 0) hit.push(e);
        }
        hit.forEach((e) => damage(u, e, 150));
      },
      blink(u) {
        const f = farthest(u, enemiesOf(u));
        if (!f) return;
        for (const [dr, dc] of dirsOf(u)) {
          const r = f.r + dr, c = f.c + dc;
          if (inB(r, c) && !at(r, c)) { moveTo(u, r, c, 'tp'); break; }
        }
        u.target = f;
        damage(u, f, 200);
      },
      snipe(u) {
        const f = farthest(u, enemiesOf(u));
        if (f) damage(u, f, 250);
      },
      crossBlast(u, tg) {
        enemiesOf(u)
          .filter((e) => Math.abs(e.r - tg.r) + Math.abs(e.c - tg.c) <= 1)
          .forEach((e) => damage(u, e, 150));
      },
      healLowest(u) {
        const a = alliesOf(u).sort((x, y) => (x.hp * 1000) / x.maxHp - (y.hp * 1000) / y.maxHp || x.ord - y.ord);
        if (a.length) heal(u, a[0], 300);
      },
      knockback(u) {
        for (const e of enemiesOf(u)) {
          if (dist(u, e) !== 1) continue;
          damage(u, e, 100);
          if (!e.alive) continue;
          const r = e.r + Math.sign(e.r - u.r), c = e.c + Math.sign(e.c - u.c);
          if (inB(r, c) && !at(r, c)) moveTo(e, r, c, 'push');
        }
      },
      quake(u) {
        enemiesOf(u).filter((e) => dist(u, e) <= 1).forEach((e) => damage(u, e, 120));
      },
      volley(u) {
        for (let i = 0; i < 3; i++) {
          const es = enemiesOf(u);
          if (!es.length) break;
          damage(u, es[rng.int(es.length)], 100);
        }
      },
      healAll(u) { alliesOf(u).forEach((a) => heal(u, a, 120)); },
      rage(u) { u.rageT = 40; },
      guardAura(u) { alliesOf(u).filter((a) => dist(u, a) <= 1).forEach((a) => { a.guardT = 30; }); },
      poison(u, tg) {
        tg.poisonT = 50;
        tg.poisonDmg = Math.max(1, Math.floor((u.atk * 40) / 100));
      },
      freeze(u, tg) {
        enemiesOf(u).filter((e) => dist(e, tg) <= 1).forEach((e) => {
          e.stunT = 20;
          E({ k: 'fx', id: e.id, fx: 'stun' });
        });
      },
      execute(u, tg) { damage(u, tg, tg.hp * 100 <= tg.maxHp * 30 ? 400 : 150); },
      // ── 신규 영웅 스킬 ──
      stunShot(u, tg) {
        damage(u, tg, 120);
        if (tg.alive) { tg.stunT = 15; E({ k: 'fx', id: tg.id, fx: 'stun' }); }
      },
      meditate(u) {
        u.guardT = 30;
        const v = Math.floor((u.maxHp * 15) / 100);
        const before = u.hp;
        u.hp = Math.min(u.maxHp, u.hp + v);
        E({ k: 'heal', id: u.id, v: u.hp - before, hp: u.hp });
      },
      haste(u) { alliesOf(u).forEach((a) => { a.hasteT = 30; }); },
      shadowStrike(u) {
        const es = enemiesOf(u).sort((x, y) => (x.hp * 1000) / x.maxHp - (y.hp * 1000) / y.maxHp || x.ord - y.ord);
        const f = es[0];
        if (!f) return;
        for (const [dr, dc] of dirsOf(u)) {
          const r = f.r + dr, c = f.c + dc;
          if (inB(r, c) && !at(r, c)) { moveTo(u, r, c, 'tp'); break; }
        }
        u.target = f;
        damage(u, f, 250);
      },
      firebomb(u, tg) {
        const burn = Math.max(1, Math.floor((u.atk * 30) / 100));
        enemiesOf(u).filter((e) => dist(e, tg) <= 1).forEach((e) => {
          damage(u, e, 100);
          if (e.alive) { e.poisonT = Math.max(e.poisonT || 0, 30); e.poisonDmg = Math.max(e.poisonDmg || 0, burn); }
        });
      },
      stoneSkin(u) {
        u.shieldT = 40;
        for (const e of enemiesOf(u)) if (dist(u, e) <= 1) { e.tauntBy = u; e.tauntT = 30; }
      },
      spearThrow(u, tg) {
        const dr = Math.sign(tg.r - u.r), dc = Math.sign(tg.c - u.c);
        const hit = [tg];
        for (let i = 1; i <= 3; i++) {
          const e = at(u.r + dr * i, u.c + dc * i);
          if (e && e.side !== u.side && hit.indexOf(e) < 0) hit.push(e);
        }
        hit.forEach((e) => damage(u, e, 180));
      },
      meteor(u, tg) {
        // 적이 가장 많이 모인 칸(주변 1칸 포함)을 고른다. 같으면 대상 쪽
        let best = tg, bn = -1;
        const es = enemiesOf(u);
        for (const c of es) {
          const n = es.filter((e) => dist(e, c) <= 1).length;
          if (n > bn) { bn = n; best = c; }
        }
        u.meteorAt = { r: best.r, c: best.c };
        E({ k: 'fx', id: best.id, fx: 'meteor' });
        es.filter((e) => dist(e, best) <= 1).forEach((e) => damage(u, e, 200));
      },
    };

    function castSkill(u, tg) {
      if (!tg || !tg.alive) tg = nearest(u, enemiesOf(u));
      if (!tg) return;
      E({ k: 'sk', id: u.id, skill: u.skill, tg: tg.id });
      SKILLS[u.skill](u, tg);
    }

    for (t = 1; t <= MAX_T; t++) {
      const order = rng.int(2) === 0 ? units : orderB;
      for (const u of order) {
        if (!u.alive) continue;
        if (u.shieldT > 0) u.shieldT--;
        if (u.guardT > 0) u.guardT--;
        if (u.rageT > 0) u.rageT--;
        if (u.hasteT > 0) u.hasteT--;
        if (u.tauntT > 0) u.tauntT--;
        if (u.poisonT > 0) {
          u.poisonT--;
          if (u.poisonT % 10 === 0) trueDamage(u, u.poisonDmg);
          if (!u.alive) continue;
        }
        if (u.stunT > 0) { u.stunT--; continue; }

        const enemies = enemiesOf(u);
        if (!enemies.length) break;
        let tg;
        if (u.tauntT > 0 && u.tauntBy && u.tauntBy.alive) tg = u.tauntBy;
        else if (u.target && u.target.alive && dist(u, u.target) <= u.range) tg = u.target;
        else tg = nearest(u, enemies);
        u.target = tg;

        if (u.atkCd > 0) u.atkCd--;
        if (u.moveCd > 0) u.moveCd--;

        if (dist(u, tg) <= u.range) {
          if (u.atkCd <= 0) {
            const atkEv = { k: 'atk', id: u.id, tg: tg.id, ranged: u.range > 1 ? 1 : 0 };
            E(atkEv);
            damage(u, tg, 100, true);
            u.atkCd = u.rageT > 0 ? Math.max(1, Math.floor(u.as / 2)) : u.hasteT > 0 ? Math.max(1, Math.floor((u.as * 2) / 3)) : u.as;
            u.mana += 10;
            atkEv.mp = Math.min(u.mana, u.manaMax); // 클라 마나 바 표시용
            if (u.mana >= u.manaMax) {
              u.mana = 0;
              castSkill(u, tg);
            }
          }
        } else if (u.moveCd <= 0) {
          step(u, tg);
          u.moveCd = u.ms;
        }
      }
      if (!aliveOf('A').length || !aliveOf('B').length) break;
    }
    const ticks = Math.min(t, MAX_T);

    function summary(side) {
      const al = aliveOf(side);
      return { alive: al.length, hpRatio: al.reduce((s, x) => s + Math.floor((x.hp * 1000) / x.maxHp), 0) };
    }
    const sA = summary('A'), sB = summary('B');
    // 전멸로만 승패 결정. 시간이 끝날 때까지 양쪽 모두 남아 있으면 무승부.
    let winner = 'draw';
    if (sA.alive && !sB.alive) winner = 'A';
    else if (sB.alive && !sA.alive) winner = 'B';

    return { log, ticks, winner, summary: { A: sA, B: sB } };
  };

  if (typeof module !== 'undefined') module.exports = CS;
})(typeof window !== 'undefined' ? window : globalThis);
