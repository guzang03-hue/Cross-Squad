// 카드 데이터, 임시 아웃게임 프로필, 서버·클라 공용 헬퍼
(function (root) {
  const CS = (root.CS = root.CS || {});

  // 역할군 4종 (부록 A): 자동 배치 행 우선순위와 봇 부대 구성에 쓴다. 역할군마다 6명이라 세 부대를 2명씩 채운다
  CS.ROLES = { tank: '탱커', warrior: '전사', caster: '마법사', archer: '궁수' };

  // as = 공격 간격(틱), ms = 1칸 이동 간격(틱), mana = 스킬 발동 마나, value = 임시 AI 평가값
  CS.CARDS = {
    knight:      { name: '기사',     short: '기', role: 'tank', hp: 1100, atk: 60, def: 40, as: 12, range: 1, ms: 8,  mana: 80,  skill: 'taunt',      value: 6, desc: '도발: 주변 2칸 적이 3초간 자신만 공격' },
    shield:      { name: '방패병',   short: '방', role: 'tank', hp: 1000, atk: 55, def: 60, as: 12, range: 1, ms: 8,  mana: 60,  skill: 'shieldSelf', value: 6, desc: '방패 올리기: 2초간 받는 피해 50% 감소' },
    spear:       { name: '창병',     short: '창', role: 'warrior', hp: 750,  atk: 85, def: 20, as: 11, range: 2, ms: 8,  mana: 60,  skill: 'pierce',     value: 6, desc: '관통: 직선 2칸 적에게 150% 피해' },
    rogue:       { name: '도적',     short: '도', role: 'warrior', hp: 650,  atk: 95, def: 15, as: 9,  range: 1, ms: 6,  mana: 60,  skill: 'blink',      value: 7, desc: '기습: 가장 먼 적 옆으로 순간이동 후 200% 피해' },
    archer:      { name: '궁수',     short: '궁', role: 'archer', hp: 550,  atk: 80, def: 10, as: 12, range: 4, ms: 9,  mana: 70,  skill: 'snipe',      value: 7, desc: '저격: 가장 먼 적에게 250% 피해' },
    mage:        { name: '마법사',   short: '마', role: 'caster', hp: 520,  atk: 90, def: 10, as: 14, range: 3, ms: 9,  mana: 80,  skill: 'crossBlast', value: 7, desc: '십자 폭발: 대상과 상하좌우 적에게 150% 피해' },
    nun:         { name: '수녀',     short: '수', role: 'caster', hp: 600,  atk: 50, def: 15, as: 13, range: 3, ms: 9,  mana: 60,  skill: 'healLowest', value: 6, desc: '치유: HP 비율이 가장 낮은 아군 회복 (공격력 300%)' },
    dragoon:     { name: '용기사',   short: '용', role: 'tank', hp: 1300, atk: 70, def: 35, as: 14, range: 1, ms: 9,  mana: 100, skill: 'knockback',  value: 7, desc: '날개치기: 인접한 적에게 100% 피해 + 1칸 밀쳐냄' },
    giant:       { name: '거인',     short: '거', role: 'tank', hp: 1600, atk: 75, def: 30, as: 16, range: 1, ms: 11, mana: 100, skill: 'quake',      value: 7, desc: '지진: 주변 1칸 적에게 120% 피해' },
    xbow:        { name: '석궁병',   short: '석', role: 'archer', hp: 560,  atk: 70, def: 10, as: 10, range: 4, ms: 9,  mana: 70,  skill: 'volley',     value: 6, desc: '연사: 무작위 적 3명에게 100% 피해' },
    druid:       { name: '드루이드', short: '드', role: 'caster', hp: 650,  atk: 45, def: 20, as: 14, range: 3, ms: 9,  mana: 90,  skill: 'healAll',    value: 6, desc: '자연의 축복: 아군 전체 회복 (공격력 120%)' },
    berserker:   { name: '광전사',   short: '광', role: 'warrior', hp: 850,  atk: 85, def: 20, as: 10, range: 1, ms: 7,  mana: 70,  skill: 'rage',       value: 6, desc: '광폭화: 4초간 공격 속도 2배' },
    paladin:     { name: '성기사',   short: '성', role: 'tank', hp: 1200, atk: 60, def: 45, as: 13, range: 1, ms: 8,  mana: 90,  skill: 'guardAura',  value: 6, desc: '수호: 주변 1칸 아군 3초간 받는 피해 30% 감소' },
    poisoner:    { name: '독술사',   short: '독', role: 'archer', hp: 560,  atk: 70, def: 10, as: 13, range: 3, ms: 9,  mana: 60,  skill: 'poison',     value: 6, desc: '맹독: 5초간 1초마다 공격력 40% 고정 피해' },
    frost:       { name: '빙결사',   short: '빙', role: 'caster', hp: 580,  atk: 60, def: 15, as: 14, range: 3, ms: 9,  mana: 80,  skill: 'freeze',     value: 7, desc: '빙결: 대상과 주변 1칸 적 2초 기절' },
    // 아레나 단계가 오를 때마다 2명씩 해금 (2단계 18명, 3단계 20명, 4단계 22명, 5단계 24명)
    slinger:     { name: '투석병',   short: '투', role: 'archer', hp: 560,  atk: 72, def: 10, as: 11, range: 3, ms: 9,  mana: 70,  skill: 'stunShot',     value: 6, tier: 2, desc: '기절탄: 대상에게 120% 피해 + 1.5초 기절' },
    monk:        { name: '수도승',   short: '승', role: 'warrior', hp: 1050, atk: 58, def: 35, as: 11, range: 1, ms: 8,  mana: 80,  skill: 'meditate',     value: 6, tier: 2, desc: '명상: 3초간 받는 피해 30% 감소 + 최대 HP 15% 회복' },
    bard:        { name: '음유시인', short: '음', role: 'caster', hp: 600,  atk: 48, def: 15, as: 13, range: 3, ms: 9,  mana: 80,  skill: 'haste',        value: 7, tier: 3, desc: '전진의 노래: 아군 전체 3초간 공격 속도 1.5배' },
    assassin:    { name: '암살자',   short: '암', role: 'warrior', hp: 620,  atk: 100, def: 12, as: 9, range: 1, ms: 6,  mana: 70,  skill: 'shadowStrike', value: 7, tier: 3, desc: '그림자 일격: HP가 가장 낮은 적 옆으로 이동해 250% 피해' },
    alchemist:   { name: '연금술사', short: '연', role: 'archer', hp: 560,  atk: 75, def: 10, as: 13, range: 3, ms: 9,  mana: 70,  skill: 'firebomb',     value: 7, tier: 4, desc: '화염병: 대상과 주변 1칸 적에게 100% 피해 + 3초 화상' },
    golem:       { name: '골렘',     short: '골', role: 'tank', hp: 1700, atk: 65, def: 50, as: 16, range: 1, ms: 11, mana: 100, skill: 'stoneSkin',    value: 7, tier: 4, desc: '돌 피부: 4초간 받는 피해 50% 감소 + 주변 1칸 적 도발' },
    valkyrie:    { name: '발키리',   short: '발', role: 'archer', hp: 900,  atk: 88, def: 25, as: 11, range: 3, ms: 7,  mana: 80,  skill: 'spearThrow',   value: 8, tier: 5, desc: '창 투척: 대상 방향 직선 3칸 적 모두에게 180% 피해' },
    archmage:    { name: '대마법사', short: '대', role: 'caster', hp: 600,  atk: 95, def: 12, as: 15, range: 3, ms: 9,  mana: 100, skill: 'meteor',       value: 8, tier: 5, desc: '운석: 적이 가장 많이 모인 3x3 지역에 200% 피해' },
    executioner: { name: '처형자',   short: '처', role: 'warrior', hp: 800,  atk: 90, def: 20, as: 13, range: 1, ms: 8,  mana: 70,  skill: 'execute',    value: 6, desc: '처형: HP 30% 이하 적에게 400% 피해 (아니면 150%)' },
  };

  // 영웅 해금 단계 (없으면 1단계부터)
  CS.cardTier = function (cardId) { return CS.CARDS[cardId].tier || 1; };
  // 아레나 단계까지 해금된 영웅 목록
  CS.unlockedIds = function (tier) { return Object.keys(CS.CARDS).filter((id) => CS.cardTier(id) <= tier); };

  CS.skillName = function (cardId) {
    return CS.CARDS[cardId].desc.split(':')[0];
  };

  // 레벨당 +5% (Lv1 = 100%)
  CS.levelMul = function (level) {
    return 100 + 5 * (level - 1);
  };

  CS.unitStats = function (cardId, level) {
    const c = CS.CARDS[cardId];
    const m = CS.levelMul(level);
    return { hp: Math.floor((c.hp * m) / 100), atk: Math.floor((c.atk * m) / 100), def: c.def };
  };

  // ── 임시 아웃게임 프로필 (프로토타입: 간이 설계) ──
  // 레벨 0 = 미보유 → 받으면 Lv1
  CS.DEFAULT_PROFILE = {
    uid: 'me',
    name: '김규장',
    trophies: 0,
    levels: {
      knight: 5, shield: 4, spear: 5, rogue: 3, archer: 6, mage: 4, nun: 5, dragoon: 3,
      giant: 4, xbow: 3, druid: 2, berserker: 4, paladin: 3, frost: 2, poisoner: 0, executioner: 0,
      slinger: 0, monk: 0, bard: 0, assassin: 0, alchemist: 0, golem: 0, valkyrie: 0, archmage: 0,
    },
    // 부대 간 중복 불가 (확정). 병사 24명이 세 부대에 한 번씩 들어간다 (부대마다 역할군 2명씩). 2, 3차 부대는 6단계부터 출전
    decks: [
      ['knight', 'shield', 'spear', 'rogue', 'mage', 'nun', 'archer', 'xbow'],
      ['giant', 'dragoon', 'berserker', 'executioner', 'druid', 'frost', 'slinger', 'poisoner'],
      ['paladin', 'golem', 'monk', 'assassin', 'bard', 'archmage', 'alchemist', 'valkyrie'],
    ],
  };

  // 봇 기준 레벨 [가정]: 단계별 값을 봇의 모든 병사에 같게 적용 (부록 A-2)
  CS.botBaseLevel = function (tier) { return Math.min(10, 3 + Math.floor((tier - 1) / 2)); };

  // 봇 부대 구성 (부록 A-2): 매칭된 플레이어의 단계, 단계별 기준 레벨, 역할군별 2명씩 무작위.
  // 세 부대 사이에도 중복 없이 뽑는다 (6단계 이상에서 24명 전원). 해금 전 단계에서 역할군이 모자라면 남은 병사에서 무작위로 채운다.
  CS.makeBotProfile = function (me, mode, rand) {
    rand = rand || Math.random;
    const tier = CS.arenaOf ? CS.arenaOf(me.trophies).tier : 1;
    const base = CS.botBaseLevel(tier);
    const ids = Object.keys(CS.CARDS);
    const levels = {};
    for (const id of ids) levels[id] = CS.cardTier(id) <= tier ? base : 0;
    const pool = ids.filter((id) => levels[id] > 0);
    const shuffle = (arr) => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
    const used = new Set();
    const decks = [];
    const deckCount = mode === 'bo3' ? 3 : 1;
    for (let i = 0; i < deckCount; i++) {
      const deck = [];
      for (const role of Object.keys(CS.ROLES)) {
        shuffle(pool.filter((id) => !used.has(id) && CS.CARDS[id].role === role)).slice(0, 2).forEach((id) => { deck.push(id); used.add(id); });
      }
      shuffle(pool.filter((id) => !used.has(id))).slice(0, 8 - deck.length).forEach((id) => { deck.push(id); used.add(id); });
      decks.push(deck);
    }
    return {
      uid: 'bot',
      name: '임시AI',
      trophies: Math.max(0, me.trophies + Math.floor(rand() * 161) - 80),
      levels,
      decks,
    };
  };

  // 역할군별 행 우선순위 (부록 A-1). 0 = 1행(최전방), 3 = 4행(최후방)
  CS.ROW_PRIORITY = { tank: [0, 1, 2, 3], warrior: [1, 0, 2, 3], caster: [2, 3, 1, 0], archer: [3, 2, 1, 0] };

  // 미배치 병사 자동 배치 (부록 A-1). 배치 시작, 배치 시간 종료, 자동 배치 버튼, 봇 배치에 같은 규칙.
  // ① 먼저 받은 병사부터 한 명씩 ② 역할군 행 우선순위에서 빈칸이 남은 첫 행 ③ 그 행 안에서 왼쪽 열부터.
  // 이미 놓인 병사(partial)는 그대로 둔다. 좌표: 내 진영 로컬 기준 r=0 이 전선, c=0 이 왼쪽
  CS.autoPlace = function (hand, partial) {
    const board = {};
    const used = new Set();
    for (const u of hand) {
      const p = partial && partial[u.id];
      if (p && !used.has(p[0] + ',' + p[1])) {
        board[u.id] = [p[0], p[1]];
        used.add(p[0] + ',' + p[1]);
      }
    }
    for (const u of hand) { // hand 는 받은 순서 (턴 순, 고른 병사 다음 받은 병사)
      if (board[u.id]) continue;
      outer: for (const r of CS.ROW_PRIORITY[CS.CARDS[u.cardId].role]) {
        for (let c = 0; c < 4; c++) {
          const k = r + ',' + c;
          if (!used.has(k)) {
            board[u.id] = [r, c];
            used.add(k);
            break outer;
          }
        }
      }
    }
    return board;
  };

  // 배치 검증 (서버). full=true 면 8기 전부 배치 필수
  CS.validateBoard = function (hand, board, full) {
    if (!board || typeof board !== 'object') return '배치 데이터 없음';
    const ids = new Set(hand.map((u) => u.id));
    const used = new Set();
    for (const key of Object.keys(board)) {
      if (!ids.has(key)) return '받지 않은 병사';
      const p = board[key];
      if (!Array.isArray(p) || p.length !== 2) return '좌표 형식 오류';
      const [r, c] = p;
      if (!Number.isInteger(r) || !Number.isInteger(c) || r < 0 || r > 3 || c < 0 || c > 3) return '칸 범위 밖';
      const k = r + ',' + c;
      if (used.has(k)) return '같은 칸 중복';
      used.add(k);
    }
    if (full && Object.keys(board).length !== hand.length) return '8기 모두 배치해야 함';
    return null;
  };

  // 리소스 경로 규약. assets/px 는 tools/pixel_shader.py 로 구운 픽셀 이미지(도트 해상도 그대로, 화면에서 3배 표시)
  CS.ASSETS = {
    unit: (cardId) => 'assets/px/units/' + cardId + '.png',
    card: (cardId) => 'assets/px/cards/' + cardId + '.png', // 카드 일러스트 40x54 (분배, 상세)
    cardS: (cardId) => 'assets/px/cards_s/' + cardId + '.png', // 카드 일러스트 26x35 (병영 타일)
    arena: (tier) => 'assets/px/arenas/arena_' + tier + '.png', // 단계별 콜로세움 72x54 (화면 216x162)
    cardXS: (cardId) => 'assets/px/cards_xs/' + cardId + '.png', // 카드 일러스트 18x24 (로비 덱 미리보기)
    sprite: (cardId, view, pose) => 'assets/px/units/' + cardId + '/' + view + '_' + pose + '.png', // view: front|back|side(오른쪽)
    skill: (skill) => 'assets/px/skills/' + skill + '.png',
    avatar: (cardId) => 'assets/px/avatars/' + cardId + '.png', // 동그란 프로필 초상화 32x32 (화면 96x96)
    fx: (name) => 'assets/fx/' + name + '.png',
    board: 'assets/px/board.png',
    boardOld: 'assets/board/arena.png',
  };
  CS.SPRITE_VIEWS = ['front', 'back', 'side'];
  CS.SPRITE_POSES = ['idle', 'attack'];

  // 원거리 평타 투사체 (없으면 근접)
  CS.PROJECTILE = {
    archer: 'proj_arrow', xbow: 'proj_bolt', mage: 'proj_orb', nun: 'proj_holy',
    druid: 'proj_leaf', frost: 'proj_ice', poisoner: 'proj_poison',
    slinger: 'proj_bolt', bard: 'proj_holy', alchemist: 'proj_poison', archmage: 'proj_orb', valkyrie: 'proj_snipe',
  };
  CS.FX_NAMES = [
    'proj_arrow', 'proj_bolt', 'proj_orb', 'proj_holy', 'proj_leaf', 'proj_ice', 'proj_poison', 'proj_snipe',
    'hit_spark', 'crit_burst', 'smoke_puff', 'death_soul', 'spawn_ring',
    'taunt_ring', 'shield_bubble', 'pierce_streak', 'cross_blast', 'heal_burst', 'gust', 'quake_ring',
    'rage_aura', 'guard_dome', 'poison_cloud', 'ice_block', 'slash_red', 'nature_ring',
  ];

  // 이펙트 프레임 스트립 정보 (tools/bake_fx.py 가 생성한 assets/fx/frames.json 과 같은 내용)
  CS.FX_FRAMES = {"hit_spark":[6,0],"crit_burst":[8,0],"slash_red":[7,0],"pierce_streak":[7,0],"spawn_ring":[8,0],"taunt_ring":[8,0],"quake_ring":[9,0],"nature_ring":[9,0],"heal_burst":[9,0],"smoke_puff":[7,0],"poison_cloud":[8,0],"gust":[8,0],"cross_blast":[9,0],"death_soul":[9,0],"guard_dome":[8,1],"shield_bubble":[8,1],"rage_aura":[8,1],"ice_block":[6,0],"proj_arrow":[4,1],"proj_bolt":[4,1],"proj_ice":[4,1],"proj_snipe":[4,1],"proj_orb":[4,1],"proj_holy":[4,1],"proj_leaf":[4,1],"proj_poison":[4,1]};

  if (typeof module !== 'undefined') module.exports = CS;
})(typeof window !== 'undefined' ? window : globalThis);
