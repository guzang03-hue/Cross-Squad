// 클라이언트 — 서버가 준 view 만 그리고, 사용자의 선택을 commit 으로 보낸다.
// 판정(분배 결과, 배치 검증, 전투)은 하지 않는다. 전투는 서버 이벤트 로그를 "재생"만 한다.
(function () {
  const CS = window.CS;
  const $app = document.getElementById('app');
  const MY_UID = 'me';
  const BOT_UID = 'bot';

  const api = new CS.LocalOutgameApi(); // 아웃게임 "서버" (지금은 로컬 저장)
  let mode = 'single';
  let transport = null;
  let bot = null;
  let view = null;
  let screenKey = '';
  let clockOffset = 0; // 서버 시각 - 내 시각
  let pendingPick = -1;
  let place = null; // { board, selected, sent }
  let replay = null;
  let draftSaveTimer = null;
  const asset = {}; // 경로 → 실제 사용할 URL (없으면 null)

  // ───────── 리소스 (Codex 생성 이미지, 없으면 대체 표시) ─────────
  function probe(url) {
    return new Promise((res) => {
      const img = new Image();
      const timer = setTimeout(() => res(false), 4000);
      img.onload = () => { clearTimeout(timer); res(true); };
      img.onerror = () => { clearTimeout(timer); res(false); };
      img.src = url;
    });
  }
  async function resolveAsset(path) {
    asset[path] = (await probe(path)) ? path : null;
  }
  function preloadAssets() {
    const paths = [CS.ASSETS.board]; // 픽셀 셰이더를 거친 assets/px 만 불러온다
    for (const id of Object.keys(CS.CARDS)) {
      paths.push(CS.ASSETS.unit(id), CS.ASSETS.card(id), CS.ASSETS.skill(CS.CARDS[id].skill), CS.ASSETS.avatar(id));
      for (const v of CS.SPRITE_VIEWS) for (const p of CS.SPRITE_POSES) paths.push(CS.ASSETS.sprite(id, v, p));
    }
    for (const n of CS.FX_NAMES) paths.push(CS.ASSETS.fx(n));
    for (let t = 1; t <= 11; t++) paths.push(CS.ASSETS.arena(t));
    for (const n of UI_NAMES) paths.push(uiPath(n));
    return Promise.all(paths.map(resolveAsset));
  }
  const UI_NAMES = ['gold', 'gem', 'trophy', 'burst', 'card_back',
    'ic_tab_cards', 'ic_tab_battle', 'ic_tab_shop', 'ic_lock', 'ic_timer', 'ic_vs', 'ic_star',
    'ic_sword', 'ic_heart', 'ic_shield', 'crest_arena', 'banner_win', 'banner_lose', 'banner_draw',
    'frame_avatar_blue', 'frame_avatar_violet',
    'ic_tab_map', 'ic_tab_barracks', 'flag_blue', 'flag_red', 'castle', 'ring_avatar', 'ic_gold', 'ic_gem', 'ic_trophy', 'sel_ring', 'map_pad', 'timer_badge',
    'ic_undo', 'ic_broom', 'ic_wand', 'ic_check', 'ic_fast', 'ic_flag_white', 'ic_close', 'ic_gear', 'flag_blue_l', 'flag_red_l', 'ic_vs_l', 'ic_up', 'btn_plus', 'castle', 'ic_tab_lobby'];
  // 크게 보여 줄 때 쓰는 64도트 상자 (같은 3px 도트 밀도 유지)
  for (const t of ['common', 'rare', 'epic', 'legend']) UI_NAMES.push('chest_' + t + '_l', 'chest_' + t + '_open_l');
  for (const t of ['common', 'rare', 'epic', 'legend']) UI_NAMES.push('chest_' + t, 'chest_' + t + '_open');
  // 픽셀 UI 리소스 (assets/px/ui, 도트 해상도). 예전 이름은 새 리소스 이름으로 연결한다
  const PX_ALIAS = {
    gold: 'ic_gold', gem: 'ic_gem', trophy: 'ic_trophy', burst: 'ic_star', crest_arena: 'castle',
    ic_tab_cards: 'ic_tab_barracks', ic_tab_battle: 'ic_tab_map',
    frame_avatar_blue: 'ring_avatar', frame_avatar_violet: 'ring_avatar',
    banner_win: 'ribbon', banner_lose: 'ribbon', banner_draw: 'ribbon',
  };
  function uiPath(n) { return 'assets/px/ui/' + (PX_ALIAS[n] || n) + '.png'; }
  function uiPathOld(n) { return 'assets/ui/' + n + '.png'; }
  // UI 아이콘 (없으면 빈 자리)
  const UI_FALLBACK = { gold: '', gem: '', trophy: '', burst: '', card_back: '' };
  function uiImg(n, cls) {
    const url = asset[uiPath(n)] || asset[uiPathOld(n)];
    if (url) return `<img class="${cls || ''}" src="${url}" alt="">`;
    if (n.startsWith('chest_')) {
      const t = n.replace('chest_', '').replace('_open', '');
      return `<div class="chest-fb ${t} ${n.endsWith('_open') ? 'open' : ''} ${cls || ''}"></div>`;
    }
    return `<span class="ico-fb ${cls || ''}">${UI_FALLBACK[n] || ''}</span>`;
  }
  // 영웅 그림은 가장 품질 좋은 40x54 카드 일러스트 한 종류만 쓴다 (작은 칸은 배율만 줄인다)
  function portraitHtml(cardId) {
    const url = asset[CS.ASSETS.card(cardId)] || asset[CS.ASSETS.unit(cardId)];
    const c = CS.CARDS[cardId];
    return url ? `<img src="${url}" alt="">` : `<div class="fallback role-${c.role}">${c.short}</div>`;
  }
  // 프로필 초상화: 동그란 전용 그림. 없으면 카드 그림으로 대체
  function avatarHtml(cardId) {
    const url = asset[CS.ASSETS.avatar(cardId)];
    return url ? `<img class="avatar-img" src="${url}" alt="">` : portraitHtml(cardId);
  }
  // 방향 스프라이트 → 같은 방향 대기 → 초상화 순으로 대체
  function spriteUrl(cardId, viewName, pose) {
    return (
      asset[CS.ASSETS.sprite(cardId, viewName, pose)] ||
      asset[CS.ASSETS.sprite(cardId, viewName, 'idle')] ||
      asset[CS.ASSETS.unit(cardId)] ||
      null
    );
  }
  function skillIcon(cardId) {
    const url = asset[CS.ASSETS.skill(CS.CARDS[cardId].skill)];
    return url ? `<img src="${url}" alt="">` : '';
  }

  // ───────── 공용 ─────────
  function esc(s) {
    return String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  }
  function chip(cardId, level, extra) {
    const c = CS.CARDS[cardId];
    return `<span class="chip role-${c.role} ${extra || ''}">${c.name}${level ? ` <b>Lv${level}</b>` : ''}</span>`;
  }
  // 초상화 카드: 캐릭터 그림, 레벨 배지, 이름. tone = mine(블루) | given(바이올렛) | recv(민트)
  function pcard(cardId, level, tone, attrs) {
    const c = CS.CARDS[cardId];
    return `<span class="pcard ${tone} role-${c.role}" ${attrs || ''}><span class="pc-art">${portraitHtml(cardId)}</span>${level ? `<b class="pc-lv">Lv${level}</b>` : ''}<span class="pc-name">${c.name}</span></span>`;
  }
  function pcardHidden() {
    return `<span class="pcard hidden"><span class="pc-art">${uiImg('card_back')}</span><b class="pc-q">?</b></span>`;
  }
  let toastTimer = null;
  function toast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
  }
  function send(msg) {
    return transport.send(MY_UID, msg).then((r) => {
      if (!r.ok) toast(r.error);
      return r;
    });
  }

  // ───────── 홈 (아웃게임: 전투 탭·카드 탭 — js/home.js) ─────────
  // 단계별 콜로세움 (없으면 성 아이콘)
  function arenaImg(tier) {
    const url = asset[CS.ASSETS.arena(tier)];
    return url ? `<img class="arena-img" src="${url}" alt="">` : uiImg('castle');
  }
  CS.ui = { asset, portraitHtml, avatarHtml, skillIcon, esc, toast, uiImg, chip, arenaImg };

  // 픽셀 이미지 배율 고정: 도트 하나가 "실제 화면 픽셀"의 정수배가 되도록 크기를 맞춘다.
  // CSS 에 적은 크기에 가장 가까운 정수배를 고르므로, 창 크기가 달라도 도트가 뭉개지거나 깨지지 않는다.
  function snapImg(img) {
    if (img.dataset.snapped || !/assets\/px\//.test(img.getAttribute('src') || '')) return;
    const go = () => {
      const nw = img.naturalWidth, nh = img.naturalHeight;
      let w = parseFloat(getComputedStyle(img).width);
      if (!nw || !w) return; // 숨겨진 이미지는 건너뜀
      if (Math.abs(w - nw) < 0.5) w = nw * 3; // CSS 에 크기가 없으면 기본 3배 (도트 하나 = 프레임 3px)
      const k = window.__pxk || 1;
      const m = Math.max(1, Math.round((w * k) / nw)); // 도트 하나 = 실제 화면 m 픽셀
      img.style.setProperty('width', (nw * m) / k + 'px', 'important');
      img.style.setProperty('height', (nh * m) / k + 'px', 'important');
      img.style.setProperty('object-fit', 'fill', 'important');
      img.dataset.snapped = '1';
    };
    if (img.complete) go(); else img.addEventListener('load', go, { once: true });
  }
  new MutationObserver((ms) => {
    for (const m of ms) for (const n of m.addedNodes) {
      if (n.nodeType !== 1) continue;
      if (n.tagName === 'IMG') snapImg(n); else n.querySelectorAll('img').forEach(snapImg);
    }
  }).observe(document.body, { childList: true, subtree: true });
  CS.Home.init(api, {
    startMatching,
    getMode: () => mode,
    setMode: (m) => { mode = m; },
  });
  function renderLobby(opts) {
    screenKey = 'home';
    CS.Home.show(opts || {});
  }

  // ───────── 매칭 (프로토타입: 트로피 범위 탐색 연출 후 임시 AI) ─────────
  function startMatching() {
    screenKey = 'matching';
    let cancelled = false;
    // 로비와 같은 콜로세움 배경, 가운데 내 단계 아레나, 아래에 나와 상대 카드
    const p = CS.Home.profile();
    const tier = CS.arenaOf(p.trophies).tier;
    $app.innerHTML = `
      <div class="screen matching">
        <div class="mm-arena">${arenaImg(tier)}<div class="mm-plate px-parch"><b>${tier}단계</b> 전장</div></div>
        <div class="mm-vs">
          <div class="mm-p me px-parch"><div class="mm-face">${portraitHtml(p.avatar || 'knight')}</div><b>${esc(p.name)}</b><span>${uiImg('trophy')}${p.trophies}</span></div>
          <div class="mm-vsic">${uiImg('ic_vs_l')}</div>
          <div class="mm-p opp px-parch" id="mmOpp"><div class="mm-face q"><b>?</b></div><b class="mm-name">찾는 중</b><span>${uiImg('trophy')}±100</span></div>
        </div>
        <div id="mm" class="mm-text px-parch">상대 영주를 찾는 중</div>
        <button class="px-btn wood" id="cancel">취소</button>
      </div>`;
    document.getElementById('cancel').addEventListener('click', () => { cancelled = true; renderLobby(); });
    setTimeout(() => {
      if (cancelled) return;
      document.getElementById('mm').textContent = '상대 발견! 전장으로 이동';
      const o = document.getElementById('mmOpp');
      if (o) { o.classList.add('found'); o.querySelector('.mm-name').textContent = '임시AI'; }
      document.getElementById('cancel').remove();
      setTimeout(() => { if (!cancelled) startGame(); }, 600);
    }, 1200);
  }

  function startGame() {
    const p = CS.Home.profile(); // 매치 시작 시점의 덱·레벨 스냅샷
    const me = { uid: MY_UID, name: p.name, trophies: p.trophies, levels: p.levels, decks: p.decks };
    const botProfile = CS.makeBotProfile(me, mode);
    transport = new CS.LocalTransport({ latency: 60 });
    transport.createRoom({
      mode,
      players: [me, botProfile],
      // 매치 종료 시 서버가 트로피·상자를 반영 (임시 AI 는 저장할 프로필이 없음)
      // 프로토타입 상대는 항상 AI 더미 봇 (기획: 30초 안에 상대가 없을 때). 트로피 변동은 사람과 같음
      onFinish: (uid, outcome, oppTrophies) => (uid === MY_UID ? api.applyMatchResultServerSide(outcome, oppTrophies) : null),
    });
    bot = new CS.BotClient(transport, BOT_UID);
    screenKey = '';
    transport.subscribe(MY_UID, onView);
  }

  function leaveGame(opts) {
    stopReplay();
    if (bot) bot.stop();
    if (transport) transport.close();
    bot = transport = view = null;
    renderLobby(opts);
  }

  // ───────── 서버 view 수신 ─────────
  function onView(v) {
    if (!v) return;
    view = v;
    clockOffset = v.pub.serverNow - Date.now();
    const { pub } = v;
    let key;
    if (pub.phase === 'draft') key = `draft:${pub.round}:${pub.turn}`;
    else if (pub.phase === 'place') key = `place:${pub.round}`;
    else if (pub.phase === 'battle' || pub.phase === 'roundEnd') key = `battle:${pub.round}`;
    else key = pub.phase;

    if (key !== screenKey) {
      screenKey = key;
      if (pub.phase === 'draft') renderDraft();
      else if (pub.phase === 'place') renderPlace();
      else if (pub.phase === 'battle' || pub.phase === 'roundEnd') renderBattle();
      else if (pub.phase === 'matchEnd') renderMatchEnd();
    }
    update();
  }

  function remainingSec() {
    if (!view || !view.pub.deadline) return null;
    return Math.max(0, Math.ceil((view.pub.deadline - (Date.now() + clockOffset)) / 1000));
  }
  setInterval(() => {
    const el = document.getElementById('timer');
    if (!el || !view) return;
    const ph = view.pub.phase;
    if (ph === 'draft' || ph === 'place') {
      const s = remainingSec();
      el.textContent = s;
      el.classList.toggle('low', s <= 5);
    }
  }, 200);

  function hudHtml(midLabel) {
    const { pub } = view;
    const bo3 = pub.mode === 'bo3';
    // 양쪽: 닉네임과 트로피, 3판 2선승이면 이긴 라운드 별 2개
    const wins = (n) => (bo3 ? `<span class="wins">${[0, 1].map((i) => `<i class="${i < n ? 'on' : ''}">${uiImg('ic_star', 'ico')}</i>`).join('')}</span>` : '');
    const side = (p, cls, n) => `
      <div class="hs ${cls}">
        <div class="who"><b>${esc(p.name)}</b><span class="tr">${uiImg('trophy', 'ico')}${p.trophies}</span></div>
        ${wins(n)}
      </div>`;
    // 가운데: 모드 아이콘과 이름, 3판 2선승이면 라운드 칸 3개 (지금 라운드 금색)
    const rounds = bo3 ? `<span class="rpips">${[1, 2, 3].map((r) => `<i class="${r < pub.round ? 'done' : r === pub.round ? 'now' : ''}"></i>`).join('')}</span>` : '';
    return `
      <div class="hud ${bo3 ? 'bo3' : 'single'}">
        ${side(pub.me, 'me', pub.score[pub.me.side])}
        <div class="hud-mid"><span class="mode-badge">${uiImg(bo3 ? 'ic_star' : 'ic_sword', 'ico')}${bo3 ? '3판 2선승' : '단판'}</span>${rounds}<div class="timer" id="timer"></div></div>
        ${side(pub.opp, 'opp', pub.score[pub.opp.side])}
      </div>`;
  }

  // 안내 말풍선: 기사 초상화와 상황별 안내문 (기사의 여행 인게임 화면 참고)
  const GUIDE = {
    draft: '내 부대에 넣을 병사 1명을 고르세요',
    draftWait: '상대가 고르는 중이에요',
    place: '8명이 자동으로 놓였어요. 끌어서 자리를 바꾸고 준비를 누르세요.',
    placeReady: '준비 완료! 상대가 준비하면 바로 전투가 시작돼요.',
    battle: '한쪽이 전멸하면 승부가 나요. 20초부터 2배속, 40초부터 4배속이에요.',
  };
  function guideHtml(text) {
    return `<div class="guide"><div class="guide-bubble" id="guideText">${text}</div></div>`;
  }
  function setGuide(html) {
    const el = document.getElementById('guideText');
    if (el && el.innerHTML !== html) el.innerHTML = html;
  }
  function roundLabel() {
    return view.pub.mode === 'bo3' ? `${view.pub.round}라운드` : '단판';
  }

  // ───────── 교차 분배 ─────────
  function renderDraft() {
    const { pub, priv } = view;
    pendingPick = -1;
    // 모바일 분배 화면은 고르는 데 꼭 필요한 정보만: 초상화, 이름, 내 레벨, 역할 색, 스킬 아이콘.
    // 능력치와 스킬 설명은 카드를 길게 누르면 뜨는 작은 창에서 본다.
    const cards = priv.pair.map((c, i) => {
      const d = CS.CARDS[c.cardId];
      return `
        <div class="card role-${d.role} r-${CS.RARITY[c.cardId]}" data-i="${i}">
          <div class="chead"><span class="role-chip">${CS.ROLES[d.role]}</span><span class="sk">${skillIcon(c.cardId)}</span></div>
          <div class="art">${portraitHtml(c.cardId, 'card')}</div>
          <div class="name">${d.name}<b>Lv${c.level}</b></div>
        </div>`;
    }).join('');
    $app.innerHTML = `
      <div class="screen game">
        ${hudHtml(roundLabel())}
        ${guideHtml(GUIDE.draft)}
        <div class="contract">
          <div class="phase-title"><span class="pips">${[0, 1, 2, 3].map((i) => `<i class="${i < pub.turn ? 'done' : i === pub.turn ? 'now' : ''}"></i>`).join('')}</span><b class="turn-badge">${pub.turn + 1}/4</b></div>
          <div class="pair" id="pair">${cards}</div>
        </div>
        <div class="status" id="status"></div>
        <div class="dlists" id="dlists">${draftListsHtml()}</div>
      </div>`;
    $app.querySelectorAll('.card').forEach((el) => {
      const i = parseInt(el.dataset.i, 10);
      holdToPeek(el, () => peekCard(priv.pair[i]));
      el.addEventListener('click', () => { if (!el._peeked) pick(i); el._peeked = false; });
    });
  }

  // 길게 누르기(0.4초): 카드 상세 작은 창. 손을 떼면 닫힌다 (화면이 다시 그려져도 닫히도록 문서 전체에서도 받는다)
  ['pointerup', 'pointercancel'].forEach((ev) => document.addEventListener(ev, () => { const p = document.getElementById('peek'); if (p) p.remove(); }));
  function holdToPeek(el, show) {
    let t = 0;
    const end = () => { clearTimeout(t); const p = document.getElementById('peek'); if (p) p.remove(); };
    el.addEventListener('pointerdown', () => { el._peeked = false; t = setTimeout(() => { el._peeked = true; show(); }, 400); });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => el.addEventListener(ev, end));
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  function peekCard(c) {
    const d = CS.CARDS[c.cardId];
    const st = CS.unitStats(c.cardId, c.level);
    const box = document.createElement('div');
    box.id = 'peek';
    box.className = 'peek px-parch';
    box.innerHTML = `
      <div class="pk-head">${skillIcon(c.cardId)}<b>${esc(CS.skillName(c.cardId))}</b></div>
      <p>${esc(d.desc.replace(/^[^:]+:\s*/, ''))}</p>
      <div class="pk-stats"><span>${uiImg('ic_heart', 'ico')}${st.hp}</span><span>${uiImg('ic_sword', 'ico')}${st.atk}</span><span>사거리 ${d.range}</span></div>`;
    $app.appendChild(box);
  }

  // 분배 아래쪽: 내 덱과 상대 덱 두 패널. 글자 없이 카드 아이콘만.
  // 내 덱  윗줄 = 내가 고른 카드, 아랫줄 = 상대가 보낸 카드 (한 턴 늦게 공개, 이번 턴 것은 ?)
  // 상대 덱 윗줄 = 내가 보낸 카드, 아랫줄 = 상대가 고른 카드 (전투 전까지 비공개, 고를 때마다 ? 하나씩)
  function draftListsHtml() {
    const { pub, priv } = view;
    const slot = (inner, cls) => `<span class="ds ${cls}">${inner}</span>`;
    const art = (id) => slot(portraitHtml(id, 'cardXS'), '');
    const q = (cls) => slot('<b>?</b>', 'q ' + cls);
    const row = (fn) => `<div class="drow">${[0, 1, 2, 3].map(fn).join('')}</div>`;
    const oppPicks = pub.turn + (pub.opp.picked ? 1 : 0);
    const mine = row((i) => (priv.picks[i] ? art(priv.picks[i].cardId).replace('ds ', 'ds mine ') : slot('', 'empty')));
    const recv = row((i) => {
      const r = priv.received[i];
      if (r) return art(r.cardId).replace('ds ', 'ds recv ');
      return i <= pub.turn && i < oppPicks ? q('recv') : slot('', 'empty');
    });
    const given = row((i) => (priv.given[i] ? art(priv.given[i]).replace('ds ', 'ds given ') : slot('', 'empty')));
    const oppRow = row((i) => (i < oppPicks ? q('opp') : slot('', 'empty')));
    return `
      <div class="dpanel me px-parch"><div class="dp-head"><span class="dp-tag">내 부대</span></div>${mine}${recv}</div>
      <div class="dpanel opp px-parch"><div class="dp-head"><span class="dp-tag">상대 부대</span></div>${given}${oppRow}</div>`;
  }

  function pick(i) {
    const { pub, priv } = view;
    if (pendingPick >= 0 || priv.picked) return;
    pendingPick = i;
    update();
    send({ type: 'pick', round: pub.round, turn: pub.turn, index: i }).then((r) => {
      if (!r.ok) { pendingPick = -1; update(); }
    });
  }

  function updateDraft() {
    const { pub, priv } = view;
    const chosen = priv.picked ? priv.pickIndex : pendingPick;
    $app.querySelectorAll('.card').forEach((el) => {
      const i = parseInt(el.dataset.i, 10);
      el.classList.toggle('chosen', chosen === i);
      el.classList.toggle('gone', chosen >= 0 && chosen !== i);
      el.classList.toggle('locked', chosen >= 0);
    });
    const dl = document.getElementById('dlists');
    if (dl) { const h = draftListsHtml(); if (dl._h !== h) { dl.innerHTML = h; dl._h = h; } }
    const st = document.getElementById('status');
    if (st) {
      const mine = chosen >= 0 ? '<span class="ok">선택 완료</span>' : '병사를 고르세요';
      const opp = pub.opp.picked ? '<span class="ok">상대 선택 완료</span>' : '상대 선택 중…';
      st.innerHTML = `${mine}, ${opp}`;
    }
    setGuide(chosen >= 0 ? GUIDE.draftWait : GUIDE.draft);
  }

  // ───────── 전장 (배치·전투 공용) ─────────
  // 화면 기준: 위 0~3행 = 상대 진영, 아래 4~7행 = 내 진영, 가운데 선
  function arenaHtml(inner) {
    const bg = asset[CS.ASSETS.board] || asset[CS.ASSETS.boardOld];
    let cells = '';
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 4; c++) {
        cells += `<div class="cell ${r >= 4 ? 'mine' : ''}" data-r="${r}" data-c="${c}" style="left:${c * 25}%;top:${r * 12.5}%"></div>`;
      }
    }
    return `
      <div class="arena-wrap">
        <div class="arena ${bg ? 'has-bg' : ''}" id="arena" ${bg ? `style="background-image:url('${bg}')"` : ''}>
          ${cells}
          <div class="midline"></div>
          ${inner || ''}
        </div>
      </div>`;
  }

  // 유닛 DOM: 그림자 + 스프라이트(방향·자세) + 레벨 + HP/마나 바
  function makeUnitEl(u, side) {
    const el = document.createElement('div');
    el.className = `unit ${side}`;
    el.dataset.id = u.id;
    el.innerHTML = `
      <div class="shadow"></div>
      <div class="body"><div class="spr-wrap"></div><div class="attach"></div></div>
      <div class="bars"><span class="lv">${u.level}</span><div class="hp"><i></i></div><div class="mp"><i></i></div></div>`;
    return el;
  }
  function renderSprite(st) {
    const url = spriteUrl(st.cardId, st.view, st.pose);
    const wrap = st.el.querySelector('.spr-wrap');
    const flip = st.flip ? ' flip' : '';
    if (url) {
      let img = wrap.querySelector('img');
      if (!img) { img = document.createElement('img'); img.className = 'spr'; img.alt = ''; wrap.appendChild(img); }
      if (img.getAttribute('src') !== url) img.setAttribute('src', url);
      img.className = 'spr' + flip;
    } else if (!wrap.firstChild) {
      const c = CS.CARDS[st.cardId];
      wrap.innerHTML = `<div class="fallback role-${c.role}">${c.short}</div>`;
    }
  }
  function setPos(el, r, c) {
    el.style.left = c * 25 + '%';
    el.style.top = r * 12.5 + '%';
    el.style.zIndex = 10 + r; // 아래 행일수록 앞에 그림
  }

  // ───────── 배치 ─────────
  // 기본 배치: 내 진영 맨 위(전선 쪽) 줄부터 채움
  function defaultTopBoard(hand) {
    const board = {};
    hand.forEach((u, i) => { board[u.id] = [Math.floor(i / 4), i % 4]; });
    return board;
  }

  function renderPlace() {
    const { priv, pub } = view;
    const hasDraft = priv.boardDraft && Object.keys(priv.boardDraft).length;
    place = {
      // 대기석이 없으므로 처음부터 8명 모두 보드에 (탱커 앞열, 원거리 뒷열). 이후 보드 안에서 끌어 자리만 바꾼다
      board: hasDraft && Object.keys(priv.boardDraft).length === priv.hand.length ? JSON.parse(JSON.stringify(priv.boardDraft)) : CS.autoPlace(priv.hand, {}),
      selected: null,
      sent: priv.ready,
      history: [], // 되돌리기용 이전 배치
    };
    place.lastSnap = JSON.stringify(place.board);
    $app.innerHTML = `
      <div class="screen game place">
        ${hudHtml(roundLabel())}
        ${guideHtml(GUIDE.place)}
        ${arenaHtml('<div class="veil" id="veil"><span class="veil-badge">상대 진영, 전투 시작 시 공개</span></div>')}
        <div class="actions tools two">
          <button class="tool" id="auto" title="자동 배치">${uiImg('ic_wand')}<span>자동 배치</span></button>
          <button class="primary ready-btn" id="ready">준비</button>
        </div>
      </div>`;
    document.getElementById('auto').addEventListener('click', () => {
      if (place.sent) return;
      place.board = CS.autoPlace(view.priv.hand, {});
      place.selected = null;
      saveDraft();
      drawPlace();
    });
    document.getElementById('ready').addEventListener('click', () => {
      if (place.sent) return;
      place.sent = true;
      place.selected = null;
      drawPlace();
      send({ type: 'board', round: pub.round, final: true, board: place.board }).then((r) => {
        if (!r.ok) { place.sent = false; drawPlace(); }
      });
    });
    bindPlaceDrag();
    if (!hasDraft || Object.keys(priv.boardDraft).length !== priv.hand.length) saveDraft(); // 기본 배치를 서버에 중간 저장
    drawPlace();
  }

  function unitAt(r, c) {
    return Object.keys(place.board).find((id) => place.board[id][0] === r && place.board[id][1] === c);
  }
  function dropAt(id, r, c) {
    const occ = unitAt(r, c);
    const prev = place.board[id];
    if (occ && occ !== id) { if (prev) place.board[occ] = prev; else delete place.board[occ]; }
    place.board[id] = [r, c];
    saveDraft();
  }
  function clickCell(r, c) {
    if (place.sent) return;
    const occ = unitAt(r, c);
    const sel = place.selected;
    if (sel) {
      if (occ !== sel) dropAt(sel, r, c);
      place.selected = null;
    } else if (occ) place.selected = occ;
    drawPlace();
  }

  // 터치 드래그 배치 (탭 → 선택, 끌기 → 이동/교체, 대기석에 놓기 → 회수)
  function bindPlaceDrag() {
    const arena = document.getElementById('arena');
    let drag = null;
    const cellFromPoint = (x, y) => {
      const rect = arena.getBoundingClientRect();
      if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) return null;
      const r = Math.floor(((y - rect.top) / rect.height) * 8);
      const c = Math.floor(((x - rect.left) / rect.width) * 4);
      return r >= 4 ? [r - 4, c] : null;
    };
    function onDown(e) {
      if (place.sent) return;
      // 스프라이트가 칸 위로 솟아 겹치므로, 그림이 아니라 "누른 칸" 기준으로 유닛을 고름
      const cell = cellFromPoint(e.clientX, e.clientY);
      const boardId = cell ? unitAt(cell[0], cell[1]) : null;
      const chipEl = e.target.closest('[data-uid]');
      const id = boardId || (chipEl ? chipEl.dataset.uid : null);
      if (!id) {
        // 빈 칸 탭: 선택된 유닛을 그 칸으로
        if (cell) {
          drag = { tapCell: cell, x: e.clientX, y: e.clientY, moving: false };
          window.addEventListener('pointerup', onUp, { once: true });
        }
        return;
      }
      e.preventDefault();
      drag = { id, x: e.clientX, y: e.clientY, moving: false, ghost: null, fromBoard: !!boardId };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp, { once: true });
    }
    function onMove(e) {
      if (!drag || drag.tapCell) return;
      if (!drag.moving && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 8) {
        drag.moving = true;
        const u = view.priv.hand.find((h) => h.id === drag.id);
        const size = arena.getBoundingClientRect().width / 4;
        const g = document.createElement('div');
        g.className = 'drag-ghost';
        g.style.width = size * 1.2 + 'px';
        g.style.height = size * 1.4 + 'px';
        const url = spriteUrl(u.cardId, 'back', 'idle');
        g.innerHTML = url ? `<img src="${url}" alt="">` : portraitHtml(u.cardId);
        document.body.appendChild(g);
        drag.ghost = g;
        place.selected = null;
        drawPlace();
        const src = arena.querySelector(`.unit[data-id="${drag.id}"]`);
        if (src) src.classList.add('dragging');
      }
      if (drag.moving) {
        drag.ghost.style.left = e.clientX + 'px';
        drag.ghost.style.top = e.clientY + 'px';
        const cell = cellFromPoint(e.clientX, e.clientY);
        arena.querySelectorAll('.cell.mine').forEach((el) =>
          el.classList.toggle('hover', !!cell && +el.dataset.r - 4 === cell[0] && +el.dataset.c === cell[1]));
      }
    }
    function onUp(e) {
      window.removeEventListener('pointermove', onMove);
      if (!drag) return;
      const d = drag;
      drag = null;
      if (d.tapCell) { clickCell(d.tapCell[0], d.tapCell[1]); return; }
      if (d.ghost) d.ghost.remove();
      arena.querySelectorAll('.cell.hover').forEach((el) => el.classList.remove('hover'));
      if (!d.moving) {
        if (d.fromBoard) { const p = place.board[d.id]; clickCell(p[0], p[1]); }
        else { place.selected = place.selected === d.id ? null : d.id; drawPlace(); }
        return;
      }
      const cell = cellFromPoint(e.clientX, e.clientY);
        if (cell) dropAt(d.id, cell[0], cell[1]);
      drawPlace();
    }
    arena.addEventListener('pointerdown', onDown);
  }

  // 중간 저장: 시간 초과 시 "이미 놓은 유닛은 유지"되도록 서버에 보냄
  function saveDraft(fromUndo) {
    // 배치가 바뀔 때마다 이전 상태를 쌓아 되돌리기 지원 (최대 20단계)
    const snap = JSON.stringify(place.board);
    if (!fromUndo && snap !== place.lastSnap) {
      place.history.push(place.lastSnap);
      if (place.history.length > 20) place.history.shift();
      place.lastSnap = snap;
    }
    clearTimeout(draftSaveTimer);
    draftSaveTimer = setTimeout(() => {
      if (!view || view.pub.phase !== 'place' || place.sent) return;
      transport.send(MY_UID, { type: 'board', round: view.pub.round, final: false, board: place.board });
    }, 300);
  }

  function drawPlace() {
    const { priv } = view;
    const arena = document.getElementById('arena');
    if (!arena) return;
    arena.querySelectorAll('.unit').forEach((el) => el.remove());
    for (const u of priv.hand) {
      const p = place.board[u.id];
      if (!p) continue;
      const el = makeUnitEl(u, 'me');
      el.classList.add('placing');
      if (place.selected === u.id) el.classList.add('selected');
      setPos(el, 4 + p[0], p[1]);
      el.style.setProperty('--place-z', el.style.zIndex);
      arena.appendChild(el);
      renderSprite({ el, cardId: u.cardId, view: 'back', pose: 'idle', flip: false }); // 적 진영(위)을 바라봄
    }
    arena.querySelectorAll('.cell.mine').forEach((cell) => cell.classList.toggle('target', !!place.selected && !place.sent));
    const sel = priv.hand.find((u) => u.id === place.selected);
    const placed = Object.keys(place.board).length;
    if (sel) {
      const c = CS.CARDS[sel.cardId];
      setGuide(`<b>${c.name} Lv${sel.level}</b>, ${CS.ROLES[c.role]}, 사거리 ${c.range}<br>${skillIcon(sel.cardId)}${esc(c.desc)}`);
    } else if (place.sent) setGuide(GUIDE.placeReady);
    else if (placed < priv.hand.length) setGuide(`${GUIDE.place} <b>(${placed} / ${priv.hand.length})</b>`);
    else setGuide('모두 배치했어요. 준비를 누르면 상대를 기다려요.');
    const ready = document.getElementById('ready');
    ready.disabled = place.sent || placed !== priv.hand.length;
    ready.textContent = place.sent ? '준비 완료' : `준비 ${placed}/${priv.hand.length}`;
    document.getElementById('auto').disabled = place.sent;
  }

  function updatePlace() {
    const veil = document.getElementById('veil');
    if (veil) veil.innerHTML = `<span class="veil-badge">상대 진영, 전투 시작 시 공개</span>${view.pub.opp.ready ? '<span class="opp-ready">상대 준비 완료</span>' : ''}`;
  }

  // ───────── 전투 재생 + 연출 ─────────
  function renderBattle() {
    $app.innerHTML = `
      <div class="screen game battle">
        ${hudHtml(roundLabel())}
        ${guideHtml(GUIDE.battle)}
        ${arenaHtml('<div class="overlay" id="overlay"></div>')}
      </div>`;
    startReplay();
  }

  function stopReplay() {
    if (!replay) return;
    cancelAnimationFrame(replay.raf);
    replay.pending.forEach((p) => clearTimeout(p.id));
    replay = null;
  }

  function startReplay() {
    stopReplay();
    const b = view.pub.battle;
    const mySide = view.pub.me.side;
    const flip = mySide === 'B'; // B 는 화면을 180° 돌려서 봄 → 내 진영이 항상 아래
    const disp = (r, c) => (flip ? [7 - r, 3 - c] : [r, c]);
    const arena = document.getElementById('arena');
    const units = {};
    let enemyIdx = 0;
    for (const u of b.units) {
      const side = u.side === mySide ? 'me' : 'enemy';
      const el = makeUnitEl(u, side);
      const [r, c] = disp(u.r, u.c);
      setPos(el, r, c);
      arena.appendChild(el);
      const st = {
        id: u.id, el, cardId: u.cardId, side, r, c,
        maxHp: CS.unitStats(u.cardId, u.level).hp, maxMp: CS.CARDS[u.cardId].mana,
        view: side === 'me' ? 'back' : 'front', flip: false, pose: 'idle', poseTimer: 0, dead: false,
      };
      renderSprite(st);
      setMana(st, 0);
      units[u.id] = st;
      if (side === 'enemy') {
        // 상대 유닛은 전투 시작과 함께 배치된 자리에 소환
        const delay = 120 + enemyIdx++ * 70;
        el.classList.add('spawn');
        el.style.animationDelay = delay + 'ms';
        setTimeout(() => {
          if (!replay) return;
          const p = tilePx(r, c);
          fx('spawn_ring', p.x, p.y + tileW() * 0.25, 1.3, 700, { anim: 'ring', hMul: 0.55 });
        }, delay);
        // 등장 연출이 끝나면 클래스 제거 (안 그러면 다른 애니메이션이 끝날 때마다 등장이 재생됨)
        setTimeout(() => el.classList.remove('spawn'), delay + 600);
      }
    }
    const byT = new Map();
    for (const e of b.log) {
      if (!byT.has(e.t)) byT.set(e.t, []);
      byT.get(e.t).push(e);
    }
    replay = {
      t: 0, speed: 1, mult: 1, done: false, units, byT, ticks: b.ticks, acc: -900, last: performance.now(),
      disp, round: view.pub.round, raf: 0, quiet: false, pending: [],
    };
    replay.raf = requestAnimationFrame(frame);
  }

  // ── 연출 유틸 ──
  // 연출 시간 배율 = 수동 빨리 보기 × 자동 배속 (20초 2배, 40초 4배)
  const curSpeed = () => (replay ? replay.speed * CS.battleSpeedAt(Math.max(1, replay.t)) : 1);
  const D = (ms) => ms / curSpeed();
  function later(fn, ms) {
    if (!replay || replay.quiet || ms <= 0) return fn();
    const item = { fn, id: 0 };
    item.id = setTimeout(() => {
      if (!replay) return;
      replay.pending.splice(replay.pending.indexOf(item), 1);
      fn();
    }, D(ms));
    replay.pending.push(item);
  }
  function arenaEl() { return document.getElementById('arena'); }
  function tileW() { const a = arenaEl(); return a ? a.clientWidth / 4 : 60; }
  function tilePx(r, c) {
    const a = arenaEl();
    return { x: ((c + 0.5) * a.clientWidth) / 4, y: ((r + 0.5) * a.clientHeight) / 8 };
  }
  // 프레임 스트립 재생: 가로로 이어 붙인 프레임을 steps() 로 한 칸씩 넘긴다 (페이드, 확대 없음)
  // cycle: 한 바퀴 시간(ms), total: 전체 시간(ms). 반복 이펙트는 total 동안 cycle 을 되풀이한다.
  function playFrames(el, name, cycle, total) {
    const info = CS.FX_FRAMES && CS.FX_FRAMES[name];
    const n = info ? info[0] : 1;
    el.style.backgroundSize = `${n * 100}% 100%`;
    el.style.backgroundPosition = '0 0';
    if (n < 2) return;
    // background-position 백분율에서 k 번째 프레임은 k/(n-1)*100% 이다. jump-none 으로 처음과 끝 프레임을 모두 같은 시간 보여준다
    el.animate([{ backgroundPosition: '0% 0' }, { backgroundPosition: '100% 0' }], {
      duration: cycle, easing: `steps(${n}, jump-none)`, iterations: Math.max(1, Math.round(total / cycle)), fill: 'forwards',
    });
  }
  function fxLoops(name) { const i = CS.FX_FRAMES && CS.FX_FRAMES[name]; return !!(i && i[1]); }
  // 이펙트 재생 (이미지 없으면 색 도형 대체)
  function fx(name, x, y, sizeTiles, dur, opts) {
    if (!replay || replay.quiet) return;
    opts = opts || {};
    const a = arenaEl();
    if (!a) return;
    const w = sizeTiles * tileW() * (opts.wMul || 1);
    // 링 계열은 Blender 렌더에 원근 납작함이 이미 들어 있으므로 세로 비율은 스트립 비율만 따른다
    const h = name === 'pierce_streak' ? w * 0.3 : w;
    const el = document.createElement('div');
    el.className = 'fx';
    el.style.cssText = `left:${x - w / 2}px;top:${y - h / 2}px;width:${w}px;height:${h}px;transform:rotate(${opts.rot || 0}rad);z-index:${opts.z || 40}`;
    const url = asset[CS.ASSETS.fx(name)];
    if (url) {
      el.style.backgroundImage = `url('${url}')`;
      playFrames(el, name, fxLoops(name) ? 640 : D(dur), D(dur));
    } else el.classList.add('fb', 'fb-' + name, 'anim-' + (opts.anim || 'pop'));
    a.appendChild(el);
    setTimeout(() => el.remove(), D(dur));
  }
  // 유닛에 붙어 따라다니는 이펙트 (보호막, 오라, 빙결 등)
  function attachFx(st, name, dur, scale) {
    if (!replay || replay.quiet || st.dead) return;
    const el = document.createElement('div');
    el.className = 'afx';
    el.style.setProperty('--s', scale || 1);
    el.style.setProperty('--dur', D(dur) + 'ms');
    const url = asset[CS.ASSETS.fx(name)];
    if (url) {
      el.style.backgroundImage = `url('${url}')`;
      // 반복형은 계속 돌리고, 일회형은 한 번 재생 후 마지막 프레임 유지 (얼음은 굳은 채로 남음)
      // 지속 시간이 긴 일회형(독구름)은 구름이 계속 피어오르도록 반복한다
      const loop = fxLoops(name) || (dur > 1500 && name !== 'ice_block');
      const cycle = loop ? (fxLoops(name) ? 640 : 900) : Math.min(D(dur), 700);
      playFrames(el, name, cycle, loop ? D(dur) : cycle);
    } else el.classList.add('fb', 'fb-' + name);
    st.el.querySelector('.attach').appendChild(el);
    setTimeout(() => el.remove(), D(dur));
  }
  // 투사체: from → to 직선 비행. 반환값 = 비행 시간(ms, 1배속 기준)
  function projectile(from, to, name, speedTilesPerSec, sizeTiles) {
    const dist = Math.hypot(to.r - from.r, to.c - from.c);
    const dur = Math.max(120, Math.min(420, (dist / speedTilesPerSec) * 1000));
    if (!replay || replay.quiet) return dur;
    const a = arenaEl();
    const p0 = tilePx(from.r, from.c), p1 = tilePx(to.r, to.c);
    p0.y -= tileW() * 0.3; p1.y -= tileW() * 0.3; // 몸통 높이에서 발사
    const ang = Math.atan2(p1.y - p0.y, p1.x - p0.x);
    const isLong = name === 'proj_arrow' || name === 'proj_bolt' || name === 'proj_ice' || name === 'proj_snipe';
    const w = tileW() * (sizeTiles || (isLong ? 0.9 : 0.45));
    const h = isLong ? w / 4 : w;
    const el = document.createElement('div');
    el.className = 'proj';
    el.style.cssText = `width:${w}px;height:${h}px;margin:${-h / 2}px 0 0 ${-w / 2}px`;
    const url = asset[CS.ASSETS.fx(name)];
    if (url) {
      el.style.backgroundImage = `url('${url}')`;
      playFrames(el, name, 240, D(dur));
    } else el.classList.add('fb', 'fb-' + name);
    a.appendChild(el);
    let frames;
    if (name === 'proj_poison') {
      // 던지는 플라스크: 포물선 궤적 (x 는 등속, y 는 2차식), 회전하며 날아간다
      const lift = tileW() * (0.6 + Math.hypot(p1.x - p0.x, p1.y - p0.y) / tileW() * 0.15);
      frames = [];
      for (let i = 0; i <= 8; i++) {
        const k = i / 8;
        const x = p0.x + (p1.x - p0.x) * k;
        const y = p0.y + (p1.y - p0.y) * k - 4 * lift * k * (1 - k);
        frames.push({ transform: `translate(${x}px,${y}px) rotate(${k * 540}deg)` });
      }
    } else {
      frames = [
        { transform: `translate(${p0.x}px,${p0.y}px) rotate(${ang}rad)` },
        { transform: `translate(${p1.x}px,${p1.y}px) rotate(${ang}rad)` },
      ];
    }
    el.animate(frames, { duration: D(dur), easing: 'linear' }).onfinish = () => el.remove();
    return dur;
  }
  function shake(strong) {
    const a = arenaEl();
    if (!a || !replay || replay.quiet) return;
    a.classList.remove('shake', 'shake-big');
    void a.offsetWidth;
    a.classList.add(strong ? 'shake-big' : 'shake');
  }
  function floatAt(st, html, cls) {
    if (!replay || replay.quiet || st.dead) return;
    const a = arenaEl();
    if (!a) return;
    const f = document.createElement('div');
    f.className = 'float ' + cls;
    f.innerHTML = html;
    const p = tilePx(st.r, st.c);
    f.style.left = p.x + (Math.random() - 0.5) * tileW() * 0.4 + 'px';
    f.style.top = p.y - tileW() * 0.7 + 'px';
    a.appendChild(f);
    setTimeout(() => f.remove(), 900);
  }
  function pulse(el, cls, ms) {
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
    setTimeout(() => el.classList.remove(cls), ms);
  }
  function setMana(st, v) {
    if (v === undefined) return;
    st.el.querySelector('.mp i').style.width = Math.min(100, (v * 100) / st.maxMp) + '%';
  }
  function setHp(st, hp) {
    st.el.querySelector('.hp i').style.width = Math.max(0, Math.min(100, (hp * 100) / st.maxHp)) + '%';
  }

  // 바라보는 방향: 대상 쪽으로 몸을 돌림 (위=뒷모습, 아래=앞모습, 좌우=옆모습·반전)
  function face(st, dr, dc) {
    if (!dr && !dc) return;
    if (Math.abs(dr) >= Math.abs(dc)) { st.view = dr < 0 ? 'back' : 'front'; st.flip = false; }
    else { st.view = 'side'; st.flip = dc < 0; }
    renderSprite(st);
  }
  function faceUnit(st, tg) {
    if (tg) face(st, tg.r - st.r, tg.c - st.c);
  }
  function lunge(st, tg, dist) {
    if (!replay || replay.quiet) return;
    const dr = tg ? Math.sign(tg.r - st.r) : 0, dc = tg ? Math.sign(tg.c - st.c) : 0;
    st.el.style.setProperty('--lx', dc * (dist || 18) + '%');
    st.el.style.setProperty('--ly', dr * (dist || 18) + '%');
    pulse(st.el, 'attack', D(260));
  }
  function attackPose(st, ms) {
    st.pose = 'attack';
    renderSprite(st);
    clearTimeout(st.poseTimer);
    st.poseTimer = setTimeout(() => { st.pose = 'idle'; if (!st.dead) renderSprite(st); }, replay && replay.quiet ? 0 : D(ms || 260));
  }

  function killUnit(st) {
    if (st.dead) return;
    st.dead = true;
    if (!replay || replay.quiet) { st.el.remove(); return; }
    const p = tilePx(st.r, st.c);
    fx('death_soul', p.x, p.y - tileW() * 0.3, 1.1, 900, { anim: 'rise' });
    st.el.classList.add('dying');
    setTimeout(() => st.el.remove(), D(550)); // 사망 연출 후 보드에서 제거
  }

  function applyDamage(st, e, srcSt, kind) {
    setHp(st, e.hp);
    setMana(st, e.mp);
    if (!replay.quiet && !st.dead) {
      pulse(st.el, 'hit', 200);
      const p = tilePx(st.r, st.c);
      if (e.crit) { fx('crit_burst', p.x, p.y - tileW() * 0.25, 1.1, 380, { anim: 'pop' }); shake(false); }
      else if (!e.dot && kind !== 'skill-big') fx('hit_spark', p.x, p.y - tileW() * 0.25, 0.75, 260, { anim: 'pop' });
    }
    floatAt(st, e.v, e.dot ? 'dot' : e.crit ? 'crit' : kind === 'skill' || kind === 'skill-big' ? 'skilldmg' : 'dmg');
  }

  // 스킬별 연출. 반환값 = 이 스킬에 딸린 피해 이벤트를 어떻게 보여줄지 (투사체 지연 등)
  function skillFx(st, tg, skill) {
    const p = tilePx(st.r, st.c);
    const tp = tg ? tilePx(tg.r, tg.c) : p;
    const T = tileW();
    floatAt(st, `${skillIcon(st.cardId)}${CS.skillName(st.cardId)}`, 'skill');
    if (!replay.quiet) pulse(st.el, 'cast', D(500));
    switch (skill) {
      case 'taunt':
        fx('taunt_ring', p.x, p.y - T * 0.2, 2.6, 650, { anim: 'ring' });
        return { kind: 'skill' };
      case 'shieldSelf':
        attachFx(st, 'shield_bubble', 2000, 1.25);
        return { kind: 'skill' };
      case 'pierce': {
        const ang = Math.atan2(tp.y - p.y, tp.x - p.x);
        const len = T * 2.6;
        fx('pierce_streak', p.x + Math.cos(ang) * len * 0.45, p.y - T * 0.2 + Math.sin(ang) * len * 0.45, 2.6, 380, { anim: 'streak', hMul: 0.3, rot: ang });
        return { kind: 'skill', delay: 90 };
      }
      case 'blink':
        fx('smoke_puff', p.x, p.y - T * 0.2, 1.3, 500, { anim: 'pop' });
        return { kind: 'skill-big', slash: true };
      case 'snipe':
        return { kind: 'skill-big', proj: 'proj_snipe', projSpeed: 14, projSize: 1.4, impact: 'crit_burst' };
      case 'crossBlast':
        // 마법구 1발이 대상에 닿으면 십자 폭발 → 범위 피해 동시 표시
        return { kind: 'skill-big', after: () => { if (!tg) return; const q = tilePx(tg.r, tg.c); fx('cross_blast', q.x, q.y, 3.1, 600, { anim: 'pop' }); shake(false); }, once: true, proj: 'proj_orb', projSpeed: 9, projSize: 0.7 };
      case 'healLowest':
        return { kind: 'skill' };
      case 'knockback':
        fx('gust', p.x, p.y - T * 0.2, 2.8, 550, { anim: 'ring' });
        return { kind: 'skill' };
      case 'quake':
        fx('quake_ring', p.x, p.y + T * 0.15, 3.2, 650, { anim: 'ring', hMul: 0.6 });
        shake(true);
        return { kind: 'skill-big' };
      case 'volley':
        return { kind: 'skill', proj: 'proj_bolt', projSpeed: 10 };
      case 'healAll':
        fx('nature_ring', p.x, p.y, 4.2, 800, { anim: 'ring' });
        return { kind: 'skill' };
      case 'rage':
        attachFx(st, 'rage_aura', 4000, 0.95);
        return { kind: 'skill' };
      case 'guardAura':
        fx('guard_dome', p.x, p.y - T * 0.2, 3.2, 3000, { anim: 'linger', z: 8 });
        return { kind: 'skill' };
      case 'poison':
        if (tg) {
          const dur = projectile(st, tg, 'proj_poison', 7, 0.5);
          later(() => {
            const q = tilePx(tg.r, tg.c);
            fx('poison_cloud', q.x, q.y - T * 0.2, 1.4, 500, { anim: 'pop' });
            attachFx(tg, 'poison_cloud', 4500, 1.3);
          }, dur);
        }
        return { kind: 'skill' };
      case 'freeze':
        return { kind: 'skill' };
      case 'execute':
        return { kind: 'skill-big', slash: true };
      case 'stunShot':
        return { kind: 'skill', proj: 'proj_bolt', projSpeed: 12, projSize: 1.2, impact: 'crit_burst' };
      case 'meditate':
        attachFx(st, 'shield_bubble', 1500, 1.1);
        fx('heal_burst', p.x, p.y - T * 0.2, 1.6, 600, { anim: 'pop' });
        return { kind: 'skill' };
      case 'haste':
        fx('nature_ring', p.x, p.y, 4.2, 800, { anim: 'ring' });
        return { kind: 'skill' };
      case 'shadowStrike':
        fx('smoke_puff', p.x, p.y - T * 0.2, 1.3, 500, { anim: 'pop' });
        return { kind: 'skill-big', slash: true };
      case 'firebomb':
        return { kind: 'skill-big', after: () => { if (!tg) return; const q = tilePx(tg.r, tg.c); fx('cross_blast', q.x, q.y, 3.1, 600, { anim: 'pop' }); fx('poison_cloud', q.x, q.y - T * 0.2, 2.2, 700, { anim: 'pop' }); }, once: true, proj: 'proj_poison', projSpeed: 8, projSize: 0.8 };
      case 'stoneSkin':
        attachFx(st, 'shield_bubble', 4000, 1.3);
        fx('taunt_ring', p.x, p.y - T * 0.2, 2.6, 650, { anim: 'ring' });
        return { kind: 'skill' };
      case 'spearThrow': {
        const ang = Math.atan2(tp.y - p.y, tp.x - p.x);
        const len = T * 3.4;
        fx('pierce_streak', p.x + Math.cos(ang) * len * 0.45, p.y - T * 0.2 + Math.sin(ang) * len * 0.45, 3.4, 420, { anim: 'streak', hMul: 0.3, rot: ang });
        return { kind: 'skill-big', delay: 90 };
      }
      case 'meteor':
        return { kind: 'skill-big', after: () => { if (!tg) return; const q = tilePx(tg.r, tg.c); fx('quake_ring', q.x, q.y + T * 0.15, 3.4, 650, { anim: 'ring', hMul: 0.6 }); fx('crit_burst', q.x, q.y - T * 0.2, 2.6, 500, { anim: 'pop' }); shake(true); }, once: true, proj: 'proj_orb', projSpeed: 8, projSize: 1.2 };
    }
    return { kind: 'skill' };
  }

  function applyTick(evts) {
    let ctx = null; // 현재 이벤트 묶음의 원인 (평타 / 스킬)
    const delayOf = {}; // 투사체로 늦게 맞는 대상 id → 지연(ms)
    for (const e of evts) {
      const st = replay.units[e.id];
      if (!st) continue;
      switch (e.k) {
        case 'mv': {
          const [r, c] = replay.disp(e.r, e.c);
          const dr = r - st.r, dc = c - st.c;
          if (e.how === 'tp') {
            const p0 = tilePx(st.r, st.c);
            fx('smoke_puff', p0.x, p0.y - tileW() * 0.2, 1.2, 450, { anim: 'pop' });
            st.el.classList.add('no-move');
            st.r = r; st.c = c;
            setPos(st.el, r, c);
            void st.el.offsetWidth;
            st.el.classList.remove('no-move');
            const p1 = tilePx(r, c);
            fx('smoke_puff', p1.x, p1.y - tileW() * 0.2, 1.2, 450, { anim: 'pop' });
          } else {
            if (e.how === 'walk') { face(st, dr, dc); ctx = null; }
            st.r = r; st.c = c;
            setPos(st.el, r, c);
            if (!replay.quiet) pulse(st.el, e.how === 'push' ? 'pushed' : 'walk', D(e.how === 'push' ? 250 : 420));
          }
          break;
        }
        case 'atk': {
          const tg = replay.units[e.tg];
          faceUnit(st, tg);
          attackPose(st, 260);
          setMana(st, e.mp);
          const proj = CS.PROJECTILE[st.cardId];
          if (tg && e.ranged && proj) {
            lunge(st, tg, 6);
            const dur = projectile(st, tg, proj, 9);
            ctx = { src: st, delay: dur, kind: 'atk' };
          } else {
            lunge(st, tg, st.cardId === 'spear' ? 24 : 18);
            ctx = { src: st, delay: 90, kind: 'atk' }; // 근접: 휘두르는 타이밍에 맞춤
          }
          break;
        }
        case 'sk': {
          const tg = replay.units[e.tg];
          faceUnit(st, tg);
          attackPose(st, 420);
          setMana(st, 0);
          ctx = Object.assign({ src: st, tg, delay: 0, skill: e.skill, hits: 0 }, skillFx(st, tg, e.skill));
          break;
        }
        case 'dmg': {
          if (e.dot) { applyDamage(st, e, null, 'dot'); break; }
          let delay = ctx ? ctx.delay || 0 : 0;
          const c2 = ctx;
          if (c2 && c2.proj && !(c2.once && c2.hits > 0)) {
            delay = projectile(c2.src, c2.once && c2.tg ? c2.tg : st, c2.proj, c2.projSpeed || 9, c2.projSize);
            c2.projDelay = delay;
          } else if (c2 && c2.once && c2.projDelay) delay = c2.projDelay;
          if (c2) c2.hits = (c2.hits || 0) + 1;
          delayOf[e.id] = delay;
          later(() => {
            if (c2 && c2.after && c2.hits && !c2.afterDone) { c2.afterDone = true; c2.after(st); }
            if (c2 && c2.impact) { const q = tilePx(st.r, st.c); fx(c2.impact, q.x, q.y - tileW() * 0.25, 1.3, 400); shake(false); }
            if (c2 && c2.slash) { const q = tilePx(st.r, st.c); fx('slash_red', q.x, q.y - tileW() * 0.25, 1.6, 380, { anim: 'slash' }); shake(false); }
            applyDamage(st, e, c2 && c2.src, c2 ? c2.kind : 'dmg');
          }, delay);
          break;
        }
        case 'heal':
          setHp(st, e.hp);
          floatAt(st, '+' + e.v, 'heal');
          attachFx(st, 'heal_burst', 650, 1.3);
          break;
        case 'fx':
          if (e.fx === 'stun') {
            floatAt(st, '빙결', 'fx');
            attachFx(st, 'ice_block', 2000, 1.15);
            st.el.classList.add('stunned');
            setTimeout(() => st.el.classList.remove('stunned'), replay.quiet ? 0 : D(2000));
          }
          break;
        case 'die':
          later(() => killUnit(st), (delayOf[e.id] || 0) + 40);
          break;
      }
    }
  }

  function frame(now) {
    if (!replay || replay.done) return;
    replay.acc += now - replay.last;
    replay.last = now;
    while (!replay.done) {
      const tickMs = 100 / (replay.speed * CS.battleSpeedAt(replay.t + 1));
      if (replay.acc < tickMs) break;
      replay.acc -= tickMs;
      replay.t++;
      const mult = CS.battleSpeedAt(replay.t);
      if (mult !== replay.mult) { replay.mult = mult; if (mult > 1) speedBanner(mult); }
      applyTick(replay.byT.get(replay.t) || []);
      if (replay.t >= replay.ticks) finishReplay(false);
    }
    const tm = document.getElementById('timer');
    // 남은 시간은 실제 시간 기준 (배속이 붙어도 1초에 1씩 줄어듦)
    if (tm && replay) tm.textContent = Math.max(0, CS.BATTLE_REAL_SEC - Math.floor(CS.battleRealMs(replay.t) / 1000));
    if (replay && !replay.done) replay.raf = requestAnimationFrame(frame);
  }

  // 자동 배속 알림 (20초 2배속, 40초 4배속)
  function speedBanner(mult) {
    const ov = document.getElementById('overlay');
    if (!ov || replay.quiet) return;
    ov.innerHTML = `<div class="banner small speed"><b>${mult}배속</b>${mult === 2 ? '20초 경과' : '40초 경과'}</div>`;
    setGuide(mult === 2 ? '20초가 지나 2배속으로 빨라졌어요.' : '40초가 지나 4배속! 60초 안에 전멸이 없으면 무승부예요.');
    setTimeout(() => { if (ov.querySelector('.speed')) ov.innerHTML = ''; }, 1100);
  }

  function finishReplay(skip) {
    if (!replay || replay.done) return;
    if (skip) {
      replay.quiet = true;
      // 비행 중인 투사체 피해 등 대기 중인 연출을 즉시 확정
      replay.pending.splice(0).forEach((p) => { clearTimeout(p.id); p.fn(); });
      for (let t = replay.t + 1; t <= replay.ticks; t++) applyTick(replay.byT.get(t) || []);
      replay.t = replay.ticks;
      arenaEl() && arenaEl().querySelectorAll('.fx,.proj,.float').forEach((el) => el.remove());
      Object.values(replay.units).forEach((st) => { st.pose = 'idle'; if (!st.dead) renderSprite(st); });
    }
    replay.done = true;
    cancelAnimationFrame(replay.raf);
    const skipBtn = document.getElementById('skip');
    if (skipBtn) skipBtn.disabled = true;
    const round = replay.round;
    // 마지막 투사체가 닿을 시간만큼 기다린 뒤 완료 통보
    setTimeout(() => {
      if (view && view.pub.phase === 'battle' && transport) transport.send(MY_UID, { type: 'battleDone', round });
      update();
    }, skip ? 0 : 450);
  }

  function updateBattle() {
    const { pub } = view;
    const ov = document.getElementById('overlay');
    if (!ov) return;
    if (pub.phase === 'roundEnd') {
      for (const side of ['me', 'opp']) {
        document.querySelectorAll(`.hud .hs.${side} .wins > i`).forEach((star, i) => {
          star.classList.toggle('on', i < pub.score[pub[side].side]);
        });
      }
      if (replay && !replay.done) finishReplay(true);
      const w = pub.battle.winner;
      const cls = w === 'draw' ? 'draw' : w === pub.me.side ? 'win' : 'lose';
      const label = { win: '라운드 승리!', lose: '라운드 패배', draw: '무승부' }[cls];
      const next = pub.mode === 'bo3' && pub.score.A < 2 && pub.score.B < 2 && pub.round < 3 ? '다음 라운드 준비 중…' : '결과 집계 중…';
      ov.innerHTML = `<div class="banner ${cls}"><b>${label}</b>${pub.mode === 'bo3' ? `스코어 ${pub.score[pub.me.side]} : ${pub.score[pub.opp.side]}<br>` : ''}${next}</div>`;
    } else if (replay && replay.done) {
      ov.innerHTML = '<div class="banner small">결과 확인 중…</div>';
    }
  }

  // ───────── 매치 결과 ─────────
  function renderMatchEnd() {
    const { pub } = view;
    stopReplay();
    const r = pub.result;
    const rw = r.reward || { trophies: r.trophies[MY_UID], delta: r.delta[MY_UID], trophiesBefore: r.trophies[MY_UID] - r.delta[MY_UID] };
    const cls = r.winner === 'draw' ? 'draw' : r.winner === pub.me.side ? 'win' : 'lose';
    const delta = rw.delta;
    let chestHtml = '';
    if (rw.chest) {
      chestHtml = `
        <div class="reward-chest">
          <div class="reward-label">상자 획득!</div>
          <div class="reward-chest-img">${uiImg('chest_' + rw.chest)}</div>
          <div class="reward-chest-name">${CS.CHESTS[rw.chest].name}</div>
        </div>`;
    } else if (rw.slotsFull) {
      chestHtml = '<div class="reward-full">상자 슬롯이 가득 차서 상자를 받지 못했습니다</div>';
    }
    $app.innerHTML = `
      <div class="screen result ${cls}">
        ${cls === 'draw' ? '' : `${uiImg(cls === 'win' ? 'flag_blue_l' : 'flag_red_l', 'tflag l')}${uiImg(cls === 'win' ? 'flag_blue_l' : 'flag_red_l', 'tflag r')}`}
        <div class="result-head ${cls}"><div class="result-big ${cls}">${{ win: '성채 함락', lose: '성채 상실', draw: '무승부' }[cls]}</div></div>
        ${pub.mode === 'bo3' ? `<div class="result-score">스코어 ${pub.score[pub.me.side]} : ${pub.score[pub.opp.side]}</div>` : ''}
        <div class="trophy-line">${uiImg('trophy', 'ico')} <span id="tcount">${rw.trophiesBefore}</span>
          <span class="tdelta ${delta >= 0 ? 'up' : 'down'}">${delta >= 0 ? '+' : ''}${delta}</span></div>
        ${rw.newArena ? `<div class="new-arena">새 단계 도달: <b>${esc(rw.newArena)}</b></div>` : ''}
        ${rw.rosterGranted ? `<div class="new-arena">3판 2선승 시작! 병사 ${rw.rosterGranted.length}명 지급</div>` : ''}
        ${chestHtml}
        <button class="px-btn blue" id="again">확인</button>
      </div>`;
    // 트로피 숫자 올라가는 연출
    const el = document.getElementById('tcount');
    const from = rw.trophiesBefore, to = rw.trophies, t0 = performance.now();
    (function step(now) {
      const k = Math.min(1, (now - t0) / 700);
      if (el) el.textContent = Math.round(from + (to - from) * k);
      if (k < 1) requestAnimationFrame(step);
    })(t0);
    document.getElementById('again').addEventListener('click', () => leaveGame({ newChestSlot: rw.chest ? rw.slot : -1 }));
  }

  function update() {
    if (!view) return;
    const ph = view.pub.phase;
    if (ph === 'draft') updateDraft();
    else if (ph === 'place') updatePlace();
    else if (ph === 'battle' || ph === 'roundEnd') updateBattle();
  }

  // 시작
  $app.innerHTML = '<div class="screen center"><div class="spinner"></div><div class="hint">리소스 확인 중…</div></div>';
  preloadAssets().then(() => renderLobby());
})();
