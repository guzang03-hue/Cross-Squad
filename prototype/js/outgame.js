// 아웃게임 서버 로직 (프로토타입: 간이 설계) — 상자 지급·잠금 해제·열기·카드 레벨업
// 보상·확률·검증은 전부 여기서만 결정한다 (클라는 요청만). 실시간 확장 시 Cloud Functions + Firestore 로 이동.
(function (root) {
  const CS = (root.CS = root.CS || {});

  // ── 카드 등급 (드롭 확률에 영향) ──
  CS.RARITY = {
    knight: 'common', shield: 'common', spear: 'common', archer: 'common', xbow: 'common', berserker: 'common',
    rogue: 'rare', mage: 'rare', nun: 'rare', paladin: 'rare', poisoner: 'rare',
    dragoon: 'epic', giant: 'epic', druid: 'epic', frost: 'epic',
    executioner: 'legend',
    slinger: 'common', monk: 'common', bard: 'rare', assassin: 'rare', alchemist: 'rare',
    golem: 'epic', valkyrie: 'epic', archmage: 'legend',
  };
  CS.RARITY_NAME = { common: '일반', rare: '희귀', epic: '영웅', legend: '전설' };

  // ── 레벨업 비용: 현재 레벨 L → L+1 (인덱스 = L) ──
  CS.LEVEL_MAX = 10;
  CS.LEVEL_COPIES = [0, 2, 4, 10, 20, 50, 100, 200, 400, 800];
  CS.LEVEL_GOLD = [0, 5, 20, 50, 150, 400, 1000, 2000, 4000, 8000];

  // ── 상자: 클래시로얄식 4슬롯·순차 해제, 시간은 대폭 단축 ──
  CS.CHESTS = {
    common: { name: '일반 상자', sec: 3 * 60,   gold: [30, 50],   cards: 8,   stacks: 3, weights: { common: 80, rare: 18, epic: 2, legend: 0 } },
    rare:   { name: '희귀 상자', sec: 15 * 60,  gold: [80, 120],  cards: 24,  stacks: 4, weights: { common: 70, rare: 25, epic: 5, legend: 0 }, guarantee: 'rare' },
    epic:   { name: '영웅 상자', sec: 60 * 60,  gold: [250, 350], cards: 60,  stacks: 5, weights: { common: 60, rare: 28, epic: 12, legend: 0 }, guarantee: 'epic' },
    legend: { name: '전설 상자', sec: 3 * 3600, gold: [600, 800], cards: 120, stacks: 6, weights: { common: 55, rare: 30, epic: 15, legend: 0 }, guarantee: 'legend' },
  };
  CS.CHEST_ORDER = ['common', 'rare', 'epic', 'legend'];
  // 승리 시 이 순서대로 지급 (고정 사이클, 24판 주기)
  CS.CHEST_CYCLE = [
    'common', 'common', 'rare', 'common', 'common', 'rare', 'common', 'epic',
    'common', 'rare', 'common', 'common', 'rare', 'common', 'common', 'epic',
    'common', 'rare', 'common', 'common', 'rare', 'common', 'epic', 'legend',
  ];
  CS.CHEST_SLOTS = 4;

  // ── 아레나와 티어 (기획서 3-1): 같은 단위, 300 트로피마다 1단계 ──
  // 티어 = min(floor(트로피 / 300), 10) + 1. 티어 1~10 + 티어 11(3,000+ 통합). 바닥 아래로 하락 없음.
  // 단계 1~5 는 하위 구간(부대 1개 단판), 단계 6(1,500 트로피) 이상은 상위 구간(부대 3개 3판 2선승).
  CS.ARENAS = [];
  for (let i = 0; i <= 10; i++) {
    CS.ARENAS.push({ min: i * 300, tier: i + 1, name: `${i + 1}단계` });
  }
  CS.arenaOf = function (trophies) {
    return CS.ARENAS[Math.min(Math.floor(Math.max(0, trophies) / 300), 10)];
  };
  CS.UPPER_TIER = 6;
  CS.tierOf = function (trophies) { return CS.arenaOf(trophies).tier; };
  CS.modeOf = function (trophies) { return CS.tierOf(trophies) >= CS.UPPER_TIER ? 'bo3' : 'single'; };
  // 트로피 변동량 (기획서 3-1): D = 패자 트로피 - 승자 트로피, clamp(30 + D/20, 15, 45) 반올림
  CS.trophyDelta = function (winnerT, loserT) {
    return Math.max(15, Math.min(45, Math.round(30 + (loserT - winnerT) / 20)));
  };

  // 즉시 열기 젬 비용: 남은 10분당 1젬 (최소 1)
  CS.gemCost = function (remainSec) {
    return Math.max(1, Math.ceil(remainSec / 600));
  };

  CS.newProfile = function () {
    const base = CS.DEFAULT_PROFILE;
    const copies = {};
    for (const id of Object.keys(CS.CARDS)) copies[id] = 0;
    return {
      version: 2,
      uid: base.uid,
      name: base.name,
      avatar: 'knight', // 프로필 초상화 영웅
      trophies: 0,
      gold: 300,
      gems: 120,
      levels: Object.assign({}, base.levels),
      copies,
      decks: base.decks.map((d) => d.slice()),
      chests: [{ type: 'common', state: 'locked' }, null, null, null], // 시작 선물
      cycle: 0,
      rngSeed: (Math.random() * 0xffffffff) >>> 0,
    };
  };

  function fail(error) { return { ok: false, error }; }

  // 매치 결과 반영 (서버: 방 종료 시 호출)
  CS.Outgame = {
    // 프로필 초상화: 보유한 영웅 중 하나를 고른다
    setAvatar(p, cardId) {
      if (!CS.CARDS[cardId]) return fail('없는 영웅');
      if (!p.levels[cardId]) return fail('아직 없는 영웅이에요');
      p.avatar = cardId;
      return { ok: true, avatar: cardId };
    },
    applyMatchResult(p, outcome, oppTrophies) {
      const before = p.trophies;
      const floor = CS.arenaOf(before).min;
      const opp = typeof oppTrophies === 'number' ? oppTrophies : before;
      // 무승부는 트로피 변화 없음 (무승부 악용 방지). 봇전도 사람과 같은 변동량
      const nominal =
        outcome === 'win' ? CS.trophyDelta(before, opp) : outcome === 'lose' ? -CS.trophyDelta(opp, before) : 0;
      p.trophies = Math.max(floor, before + nominal);
      const reward = { trophiesBefore: before, trophies: p.trophies, delta: p.trophies - before, chest: null, slot: -1, slotsFull: false };
      const arenaUp = CS.arenaOf(p.trophies).min > CS.arenaOf(before).min;
      if (arenaUp) reward.newArena = CS.arenaOf(p.trophies).name;
      const roster = CS.grantUpperRoster(p);
      if (roster.length) reward.rosterGranted = roster;
      if (outcome === 'win') {
        const slot = p.chests.findIndex((c) => !c);
        if (slot < 0) reward.slotsFull = true; // 슬롯이 가득 차면 상자 없음
        else {
          const type = CS.CHEST_CYCLE[p.cycle % CS.CHEST_CYCLE.length];
          p.cycle++;
          p.chests[slot] = { type, state: 'locked' };
          reward.chest = type;
          reward.slot = slot;
        }
      }
      return reward;
    },

    // 잠금 해제 시작: 한 번에 하나만
    startUnlock(p, slot, now, timeScale) {
      const c = p.chests[slot];
      if (!c) return fail('빈 슬롯');
      if (c.state !== 'locked') return fail('이미 해제 중이거나 열 수 있음');
      if (p.chests.some((x) => x && x.state === 'unlocking' && x.endAt > now)) return fail('다른 상자를 해제하는 중입니다');
      c.state = 'unlocking';
      c.endAt = now + Math.ceil((CS.CHESTS[c.type].sec * 1000) / (timeScale || 1));
      return { ok: true };
    },

    // 열기: 해제 완료 or 젬으로 즉시
    openChest(p, slot, now, useGems) {
      const c = p.chests[slot];
      if (!c) return fail('빈 슬롯');
      const ready = c.state === 'unlocking' && now >= c.endAt;
      if (!ready) {
        if (!useGems) return fail('아직 열 수 없습니다');
        const remain = c.state === 'unlocking' ? (c.endAt - now) / 1000 : CS.CHESTS[c.type].sec;
        const cost = CS.gemCost(remain);
        if (p.gems < cost) return fail('젬이 부족합니다');
        p.gems -= cost;
      }
      const rng = CS.createRng(p.rngSeed);
      p.rngSeed = rng.next(); // 다음 상자용 시드 (서버 보관)
      const rewards = rollChest(c.type, rng, p);
      p.chests[slot] = null;
      // 지급
      grant(p, rewards);
      return { ok: true, type: c.type, rewards };
    },

    // 부대 편성 (서버 검증): 부대마다 병사 8명, 부대 안과 부대 사이 모두 중복 불가.
    // 출전하는 부대(하위 구간 1차, 상위 구간 1~3차)는 보유하고 해금된 병사만 넣을 수 있다. 부대 순서 = 라운드 순서
    setDecks(p, decks) {
      if (!Array.isArray(decks) || decks.length !== p.decks.length) return fail('부대 개수가 맞지 않습니다');
      const all = [];
      for (const d of decks) {
        if (!Array.isArray(d) || d.length !== 8) return fail('부대는 8명이어야 합니다');
        if (d.some((id) => !CS.CARDS[id])) return fail('없는 병사입니다');
        all.push(...d);
      }
      if (new Set(all).size !== all.length) return fail('같은 병사를 두 번 넣을 수 없습니다');
      const active = CS.modeOf(p.trophies) === 'bo3' ? decks : decks.slice(0, 1);
      for (const d of active) {
        if (d.some((id) => !p.levels[id])) return fail('보유하지 않은 병사가 있습니다');
        if (d.some((id) => CS.cardTier(id) > CS.arenaOf(p.trophies).tier)) return fail('아직 해금되지 않은 병사가 있습니다');
      }
      p.decks = decks.map((d) => d.slice());
      return { ok: true };
    },

    upgradeCard(p, cardId) {
      const lv = p.levels[cardId];
      if (!lv) return fail('보유하지 않은 병사');
      if (lv >= CS.LEVEL_MAX) return fail('최대 레벨');
      const need = CS.LEVEL_COPIES[lv], gold = CS.LEVEL_GOLD[lv];
      if (p.copies[cardId] < need) return fail('병사 카드가 부족합니다');
      if (p.gold < gold) return fail('골드가 부족합니다');
      p.copies[cardId] -= need;
      p.gold -= gold;
      p.levels[cardId] = lv + 1;
      return { ok: true, level: lv + 1 };
    },
  };

  // 상위 구간 진입 지급: 6단계(부대 3개 3판 2선승)에 도달하면 아직 없는 병사를 모두 Lv1 로 준다.
  // 부대 간 중복 불가라 세 부대를 채우려면 24명 전원이 필요하기 때문. 받은 병사 id 목록을 돌려준다
  CS.grantUpperRoster = function (p) {
    if (CS.arenaOf(p.trophies).tier < CS.UPPER_TIER) return [];
    const got = [];
    for (const id of Object.keys(CS.CARDS)) {
      if (!p.levels[id] && CS.cardTier(id) <= CS.arenaOf(p.trophies).tier) { p.levels[id] = 1; got.push(id); }
    }
    return got;
  };

  // 보상 지급: 처음 얻은 병사는 Lv1 로 해금, 나머지는 사본
  function grant(p, rewards) {
    p.gold += rewards.gold || 0;
    for (const s of rewards.cards) {
      if (!p.levels[s.cardId]) { p.levels[s.cardId] = 1; s.isNew = true; p.copies[s.cardId] += s.count - 1; }
      else p.copies[s.cardId] += s.count;
      s.level = p.levels[s.cardId];
      s.copies = p.copies[s.cardId];
      s.need = CS.LEVEL_COPIES[s.level] || 0;
      s.rarity = s.rarity || CS.RARITY[s.cardId];
    }
  }

  // ───────── 상점 (프로토타입 간이 설계, 가격은 [가정]) ─────────
  // 오늘의 특가 6칸: 날짜와 프로필 시드로 서버가 정한다. 첫 칸은 무료 선물. 칸마다 하루 한 번 구매
  CS.SHOP_DEAL = { // 등급별 묶음 장수와 골드 가격
    common: { count: 10, price: 100 },
    rare: { count: 4, price: 200 },
    epic: { count: 1, price: 500 },
    legend: { count: 1, price: 2000 },
  };
  CS.SHOP_CHESTS = { rare: 20, epic: 60, legend: 150 }; // 젬으로 사서 바로 여는 상자
  CS.SHOP_GOLD = [{ gold: 500, gems: 20 }, { gold: 3000, gems: 100 }]; // 젬으로 골드 교환
  CS.SHOP_GEMS = [{ gems: 80, price: '1,200원' }, { gems: 500, price: '6,500원' }]; // 결제 연동 전이라 표시만
  CS.dayKey = function (ms) { const d = new Date(ms); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); };
  CS.shopDeals = function (p, now) {
    const key = CS.dayKey(now);
    let h = (p.shopSeed || 1) >>> 0;
    for (const ch of key) h = (Math.imul(h ^ ch.charCodeAt(0), 2654435761) >>> 0);
    const rng = CS.createRng(h);
    const ids = CS.unlockedIds(CS.arenaOf(p.trophies).tier);
    const byR = (r) => ids.filter((id) => CS.RARITY[id] === r);
    const plan = ['common', 'common', 'rare', 'rare', 'epic', rng.int(4) === 0 ? 'legend' : 'epic'];
    const chosen = new Set();
    return plan.map((r, i) => {
      let pool = byR(r).filter((id) => !chosen.has(id));
      if (!pool.length) pool = ids.filter((id) => !chosen.has(id));
      const id = pool[rng.int(pool.length)];
      chosen.add(id);
      const def = CS.SHOP_DEAL[CS.RARITY[id]];
      return { cardId: id, rarity: CS.RARITY[id], count: i === 0 ? Math.ceil(def.count / 2) : def.count, price: i === 0 ? 0 : def.price };
    });
  };
  function shopState(p, now) {
    const key = CS.dayKey(now);
    if (!p.shop || p.shop.day !== key) p.shop = { day: key, bought: [] };
    if (!p.shopSeed) p.shopSeed = ((p.rngSeed ^ 0x5bd1e995) >>> 0) || 7;
    return p.shop;
  }
  Object.assign(CS.Outgame, {
    buyDeal(p, i, now) {
      const st = shopState(p, now);
      const deal = CS.shopDeals(p, now)[i];
      if (!deal) return fail('없는 상품입니다');
      if (st.bought.includes(i)) return fail('오늘은 이미 샀어요');
      if (p.gold < deal.price) return fail('골드가 부족합니다');
      p.gold -= deal.price;
      st.bought.push(i);
      const rewards = { gold: 0, cards: [{ cardId: deal.cardId, rarity: deal.rarity, count: deal.count }] };
      grant(p, rewards);
      return { ok: true, rewards };
    },
    buyChest(p, type) {
      const cost = CS.SHOP_CHESTS[type];
      if (!cost) return fail('없는 상품입니다');
      if (p.gems < cost) return fail('젬이 부족합니다');
      p.gems -= cost;
      const rng = CS.createRng(p.rngSeed);
      p.rngSeed = rng.next();
      const rewards = rollChest(type, rng, p);
      grant(p, rewards);
      return { ok: true, type, rewards };
    },
    buyGold(p, i) {
      const g = CS.SHOP_GOLD[i];
      if (!g) return fail('없는 상품입니다');
      if (p.gems < g.gems) return fail('젬이 부족합니다');
      p.gems -= g.gems;
      p.gold += g.gold;
      return { ok: true, gold: g.gold };
    },
    shopView(p, now) {
      const st = shopState(p, now);
      return { ok: true, deals: CS.shopDeals(p, now), bought: st.bought.slice() };
    },
  });

  // 상자 내용물 결정 (서버 RNG)
  function rollChest(type, rng, p) {
    const def = CS.CHESTS[type];
    const gold = def.gold[0] + rng.int(def.gold[1] - def.gold[0] + 1);
    const byRarity = {};
    // 내 아레나 단계까지 해금된 영웅만 나온다
    for (const id of CS.unlockedIds(CS.arenaOf(p.trophies).tier)) (byRarity[CS.RARITY[id]] = byRarity[CS.RARITY[id]] || []).push(id);
    const pickRarity = () => {
      const w = def.weights;
      const total = w.common + w.rare + w.epic + w.legend;
      let x = rng.int(total);
      for (const r of ['common', 'rare', 'epic', 'legend']) { if (x < w[r]) return r; x -= w[r]; }
      return 'common';
    };
    const rarities = [];
    if (def.guarantee) rarities.push(def.guarantee);
    while (rarities.length < def.stacks) rarities.push(pickRarity());
    // 등급이 높을수록 적게: 비중 common 1, rare 0.35, epic 0.1, legend 고정 1장
    const share = { common: 100, rare: 35, epic: 10 };
    const chosen = new Set();
    const stacks = [];
    for (const r of rarities) {
      const pool = byRarity[r].filter((id) => !chosen.has(id));
      if (!pool.length) continue;
      const id = pool[rng.int(pool.length)];
      chosen.add(id);
      stacks.push({ cardId: id, rarity: r });
    }
    const sum = stacks.reduce((s, x) => s + (x.rarity === 'legend' ? 0 : share[x.rarity]), 0) || 1;
    for (const s of stacks) {
      s.count = s.rarity === 'legend' ? 1 : Math.max(1, Math.round((def.cards * share[s.rarity]) / sum));
    }
    // 연출 순서: 낮은 등급 → 높은 등급 (마지막이 하이라이트)
    const order = { common: 0, rare: 1, epic: 2, legend: 3 };
    stacks.sort((a, b) => order[a.rarity] - order[b.rarity]);
    return { gold, cards: stacks };
  }

  if (typeof module !== 'undefined') module.exports = CS;
})(typeof window !== 'undefined' ? window : globalThis);
