// 홈(아웃게임) 화면: 로비 탭(전장, 출전, 상자 칸), 병영 탭(부대 편성, 병사 명부, 레벨업), 상점 탭, 상자 열기 연출.
// 모든 변경은 api(아웃게임 서버)에 요청하고, 돌아온 프로필 사본으로 다시 그린다.
(function () {
  const CS = window.CS;
  const $app = () => document.getElementById('app');
  let api = null;
  let deps = null;
  let profile = null;
  let serverOffset = 0; // 서버 시각 - 내 시각
  let tab = 'battle';
  let highlightSlot = -1;
  let ticker = 0;
  let modeOverride = false; // 테스트용 수동 판 구조 전환 여부
  let busy = false;

  const U = () => CS.ui;
  const now = () => Date.now() + serverOffset;

  function applyResp(r) {
    profile = r.profile;
    serverOffset = r.serverNow - Date.now();
    return r.res;
  }
  function fmtTime(sec) {
    sec = Math.max(0, Math.ceil(sec));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    if (h) return `${h}시간 ${m}분`;
    if (m) return `${m}분 ${String(s).padStart(2, '0')}초`;
    return `${s}초`;
  }
  // 상자 칸 아래 타이머는 칸 폭이 좁아서 3:00 처럼 짧게 쓴다
  function fmtClock(sec) {
    sec = Math.max(0, Math.ceil(sec));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    const ss = String(s).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
  }
  function chestState(c) {
    if (!c) return 'empty';
    if (c.state === 'unlocking') return now() >= c.endAt ? 'ready' : 'unlocking';
    return 'locked';
  }
  function canUpgrade(id) {
    const lv = profile.levels[id];
    return lv > 0 && lv < CS.LEVEL_MAX && profile.copies[id] >= CS.LEVEL_COPIES[lv];
  }

  CS.Home = {
    init(_api, _deps) { api = _api; deps = _deps; },
    profile() { return profile; },
    async show(opts) {
      highlightSlot = opts && opts.newChestSlot >= 0 ? opts.newChestSlot : -1;
      if (opts && opts.newChestSlot >= 0) tab = 'battle';
      applyResp(await api.getProfile());
      render();
    },
  };

  // ───────── 골격: 상단 현판 / 탭 내용(지도 또는 병영) / 하단 탭 바 ─────────
  // 엘다리온 다섯 지역. 화면 좌표(px)는 bg_map(160x373 도트)을 3배로 깐 위치 기준
  const REGIONS = [
    { name: '초원 변경', x: 140, y: 810 },
    { name: '안개 숲', x: 246, y: 729 },
    { name: '붉은 협곡', x: 210, y: 525 },
    { name: '서리 고원', x: 246, y: 378 },
    { name: '왕도 성채', x: 348, y: 219 },
  ];
  // 아레나 11단계를 지역 5곳에 배정 (지역마다 2단계, 왕도는 3단계)
  function regionOfTier(tier) { return Math.min(4, Math.floor((tier - 1) / 2)); }
  function stageName(arena) {
    const r = regionOfTier(arena.tier);
    const first = CS.ARENAS.findIndex((a) => regionOfTier(a.tier) === r);
    return `${REGIONS[r].name} ${CS.ARENAS.indexOf(arena) - first + 1}단계`;
  }
  CS.stageName = stageName;

  function render() {
    const upgradable = Object.keys(CS.CARDS).filter(canUpgrade).length;
    $app().innerHTML = `
      <div class="home">
        <div class="tab-body" id="tabBody"></div>
        <div class="top2">
          <div class="cur-row">
            <div class="cbar" id="curGold">${U().uiImg('gold', 'ci')}<b>${profile.gold}</b><span class="plus">${U().uiImg('btn_plus')}</span></div>
            <div class="cbar" id="curGem">${U().uiImg('gem', 'ci')}<b>${profile.gems}</b><span class="plus">${U().uiImg('btn_plus')}</span></div>
            <button class="gear" id="gearBtn">${U().uiImg('ic_gear')}</button>
          </div>
          <div class="prof-row">
            <button class="av" id="avBtn" aria-label="초상화 바꾸기">${U().avatarHtml(profile.avatar || 'knight')}</button>
            <div class="who px-parch"><b>${U().esc(profile.name)}</b></div>
            <div class="tbar">${U().uiImg('trophy', 'ci')}<b>${profile.trophies}</b></div>
          </div>
        </div>
        <nav class="tabbar">
          <button data-tab="cards" data-label="병영" class="${tab === 'cards' ? 'on' : ''}"><span class="ti">${U().uiImg('ic_tab_barracks')}</span>병영${upgradable ? `<i class="badge">${upgradable}</i>` : ''}</button>
          <button data-tab="battle" data-label="로비" class="${tab === 'battle' ? 'on' : ''}"><span class="ti">${U().uiImg('ic_tab_lobby')}</span>로비</button>
          <button data-tab="shop" data-label="상점" class="${tab === 'shop' ? 'on' : ''}"><span class="ti">${U().uiImg('ic_tab_shop')}</span>상점</button>
        </nav>
      </div>`;
    $app().querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { tab = b.dataset.tab; render(); }));
    document.getElementById('gearBtn').addEventListener('click', openSettings);
    document.getElementById('avBtn').addEventListener('click', openAvatarPicker);
    if (tab === 'battle') renderBattleTab(); else if (tab === 'shop') renderShopTab(); else renderCardsTab();
    clearInterval(ticker);
    ticker = setInterval(tickChests, 1000);
  }
  function refreshTopbar() {
    const g = document.querySelector('#curGold b'), m = document.querySelector('#curGem b');
    if (g) g.textContent = profile.gold;
    if (m) m.textContent = profile.gems;
  }

  // ───────── 전투 탭 ─────────
  let lobbyDeck = 0;
  function renderBattleTab() {
    const arena = CS.arenaOf(profile.trophies);
    const idx = CS.ARENAS.indexOf(arena);
    const next = CS.ARENAS[idx + 1];
    const pct = next ? ((profile.trophies - arena.min) * 100) / (next.min - arena.min) : 100;
    // 판 구조는 티어로 자동 결정 (티어 5 이상 3판 2선승). 버튼은 테스트용 수동 전환.
    if (!modeOverride) deps.setMode(CS.modeOf(profile.trophies));
    const mode = deps.getMode();
    // 클래시형 로비: 가운데 현재 아레나(트로피로 정해지는 최고 단계에 고정), 아래 덱 프리셋, 전투 버튼, 상자 4칸
    if (deckLocked(lobbyDeck)) lobbyDeck = 0;
    const deck = profile.decks[lobbyDeck];
    document.getElementById('tabBody').innerHTML = `
      <div class="arena-show">
        <div class="as-img">${U().arenaImg(arena.tier)}</div>
        <div class="as-bar"><div class="px-bar"><i style="width:${pct}%"></i></div><span>${U().uiImg('trophy')}${next ? `${profile.trophies}/${next.min}` : '최고'}</span></div>
      </div>
      <div class="deck-preview px-stone">
        <div class="dp-top">
          <span class="dp-pick">${[0, 1, 2].map((i) => `<button data-ldeck="${i}" class="${i === lobbyDeck ? 'on' : ''} ${deckLocked(i) ? 'locked' : ''}">${i + 1}차</button>`).join('')}</span>
          <button class="dp-edit" id="deckEdit">편성</button>
        </div>
        <div class="dp-note">${lobbyDeck === 0 ? (mode === 'bo3' ? '1라운드 부대' : '단판 부대') : `${lobbyDeck + 1}라운드 부대 (3판 2선승)`}</div>
        <div class="dp-row">${deck.map((id) => `<span class="dp-c r-${CS.RARITY[id]}">${U().portraitHtml(id, 'cardXS')}</span>`).join('')}</div>
      </div>
      <button class="px-btn gold sortie" id="battleBtn">전투</button>
      <div class="shelf" id="slots"></div>`;
    document.getElementById('battleBtn').addEventListener('click', () => {
      const err = decksError();
      if (err) { U().toast(err); tab = 'cards'; render(); return; }
      clearInterval(ticker); deps.startMatching();
    });
    document.querySelectorAll('[data-ldeck]').forEach((b) => b.addEventListener('click', () => {
      if (deckLocked(+b.dataset.ldeck)) { U().toast(`${CS.UPPER_TIER}단계에 도달하면 열려요`); return; } // 해금 전: 연하게 표시, 누르면 안내
      lobbyDeck = +b.dataset.ldeck;
      renderBattleTab();
    }));
    document.getElementById('deckEdit').addEventListener('click', () => { tab = 'cards'; deckEdit.view = lobbyDeck; render(); });
    drawSlots();
  }

  // 초상화 고르기: 보유한 영웅의 동그란 초상화 중 하나. 없는 영웅은 잠금으로 보여 준다
  function openAvatarPicker() {
    const cur = profile.avatar || 'knight';
    const ids = Object.keys(CS.CARDS);
    const owned = ids.filter((id) => profile.levels[id] > 0);
    const locked = ids.filter((id) => !(profile.levels[id] > 0));
    const cell = (id, on) => `<button class="av-pick ${id === cur ? 'cur' : ''} ${on ? '' : 'locked'}" data-av="${id}" ${on ? '' : 'disabled'}>
        ${U().avatarHtml(id)}${id === cur ? `<i class="av-cur">${U().uiImg('ic_check')}</i>` : ''}${on ? '' : `<i class="av-lock">${U().uiImg('ic_lock')}</i>`}<span>${CS.CARDS[id].name}</span></button>`;
    modal(`
      <div class="avatar-picker">
        <h3>초상화 바꾸기</h3>
        <div class="av-grid">${owned.map((id) => cell(id, true)).join('')}${locked.map((id) => cell(id, false)).join('')}</div>
      </div>`);
    document.querySelectorAll('.av-pick:not(.locked)').forEach((b) => b.addEventListener('click', async () => {
      if (busy || b.dataset.av === cur) { closeModal(); return; }
      busy = true;
      const res = applyResp(await api.setAvatar(b.dataset.av));
      busy = false;
      if (!res.ok) { U().toast(res.error); return; }
      closeModal();
      render();
    }));
  }

  // 설정 창: 테스트용 판 구조 전환, 상자 시간 가속, 프로필 초기화
  function openSettings() {
    const mode = deps.getMode();
    modal(`
      <div class="settings">
        <h3>설정</h3>
        <div class="set-row"><span>판 구조 (테스트)</span>
          <button class="px-btn ${mode === 'single' ? 'gold' : 'wood'}" data-mode="single">단판</button>
          <button class="px-btn ${mode === 'bo3' ? 'gold' : 'wood'}" data-mode="bo3">3판 2선승</button></div>
        <div class="set-row"><span>상자 시간</span><button class="px-btn wood" id="tscale">${api.timeScale > 1 ? 'x' + api.timeScale : 'x1'}</button></div>
        <div class="set-row"><span>프로필</span><button class="px-btn red" id="reset">초기화</button></div>
      </div>`);
    document.querySelectorAll('.settings [data-mode]').forEach((b) => b.addEventListener('click', () => { modeOverride = true; deps.setMode(b.dataset.mode); closeModal(); render(); }));
    document.getElementById('tscale').addEventListener('click', () => { api.setTimeScale(api.timeScale > 1 ? 1 : 60); closeModal(); render(); });
    document.getElementById('reset').addEventListener('click', async () => {
      if (!confirm('프로필(병사 레벨, 골드, 상자, 트로피)을 처음 상태로 되돌릴까요?')) return;
      applyResp(await api.resetProfile());
      closeModal();
      render();
    });
  }

  function drawSlots() {
    const el = document.getElementById('slots');
    if (!el) return;
    el.innerHTML = profile.chests.map((c, i) => {
      const st = chestState(c);
      if (st === 'empty') return `<div class="cslot empty"><div class="cs-head">빈 칸</div></div>`;
      const def = CS.CHESTS[c.type];
      let head = '', foot = (def.name || '').replace(' 상자', '');
      if (st === 'locked') head = `<b>${fmtClock(def.sec / api.timeScale)}</b>`; // 잠김은 파란 칸 색으로 표시
      if (st === 'unlocking') { head = `<b class="timer" data-end="${c.endAt}">${fmtClock((c.endAt - now()) / 1000)}</b>`; foot = `${U().uiImg('gem', 'ci')}${CS.gemCost((c.endAt - now()) / 1000)}`; }
      if (st === 'ready') head = '<b>열기!</b>';
      return `
        <div class="cslot ${st} t-${c.type} ${i === highlightSlot ? 'new' : ''}" data-slot="${i}">
          <div class="cs-head">${head}</div>
          <div class="cs-img">${U().uiImg('chest_' + c.type)}</div>
          <div class="cs-foot">${foot}</div>
        </div>`;
    }).join('');
    el.querySelectorAll('[data-slot]').forEach((s) => s.addEventListener('click', () => clickSlot(parseInt(s.dataset.slot, 10))));
    highlightSlot = -1;
  }
  function tickChests() {
    if (tab !== 'battle' || !profile) return;
    // 해제 완료 상태가 바뀌면 다시 그림, 아니면 남은 시간만 갱신
    let changed = false;
    document.querySelectorAll('.slot.unlocking').forEach((s) => {
      const c = profile.chests[+s.dataset.slot];
      if (chestState(c) !== 'unlocking') changed = true;
    });
    if (changed) return drawSlots();
    document.querySelectorAll('.cslot .timer').forEach((f) => {
      const remain = (+f.dataset.end - now()) / 1000;
      f.textContent = fmtClock(remain);
      const g = f.closest('.cslot').querySelector('.cs-foot');
      if (g) g.innerHTML = `${U().uiImg('gem', 'ci')}${CS.gemCost(remain)}`;
    });
  }

  function clickSlot(i) {
    const c = profile.chests[i];
    const st = chestState(c);
    if (st === 'ready') return openChest(i, false);
    const def = CS.CHESTS[c.type];
    const remain = st === 'unlocking' ? (c.endAt - now()) / 1000 : def.sec;
    const cost = CS.gemCost(remain);
    const otherUnlocking = profile.chests.some((x, j) => j !== i && chestState(x) === 'unlocking');
    const guaranteed = def.guarantee ? `<li>${CS.RARITY_NAME[def.guarantee]} 이상 ${def.guarantee === 'legend' ? '1장' : '1종'} 보장</li>` : '';
    modal(`
      <div class="chest-info t-${c.type}">
        <div class="ci-img">${U().uiImg('chest_' + c.type)}</div>
        <h3>${def.name}</h3>
        <ul>
          <li>${U().uiImg('gold', 'ico')} 골드 ${def.gold[0]}~${def.gold[1]}</li>
          <li>${U().uiImg('ic_tab_cards', 'ico')} 병사 카드 약 ${def.cards}장 (${def.stacks}종)</li>
          ${guaranteed}
        </ul>
        ${st === 'locked'
          ? `<button class="primary" id="mUnlock" ${otherUnlocking ? 'disabled' : ''}>${otherUnlocking ? '다른 상자 해제 중' : `잠금 해제 시작, ${fmtTime(def.sec / api.timeScale)}`}</button>`
          : `<div class="ci-remain">남은 시간 ${fmtTime(remain)}</div>`}
        <button class="gem-btn" id="mGem">${U().uiImg('gem', 'ico')} ${cost} 지금 열기</button>
      </div>`);
    const un = document.getElementById('mUnlock');
    if (un) un.addEventListener('click', async () => {
      const res = applyResp(await api.startUnlock(i));
      closeModal();
      if (!res.ok) U().toast(res.error);
      render();
    });
    document.getElementById('mGem').addEventListener('click', () => { closeModal(); openChest(i, true); });
  }

  // ───────── 상자 열기 연출 (클래시로얄식 흐름, 더 짧게) ─────────
  async function openChest(slot, useGems) {
    if (busy) return;
    busy = true;
    const type = profile.chests[slot].type;
    const r = await api.openChest(slot, useGems);
    busy = false;
    const res = applyResp(r);
    if (!res.ok) { U().toast(res.error); return render(); }
    playChestOpen(type, res.rewards);
  }

  function playChestOpen(type, rewards) {
    const items = [{ kind: 'gold', amount: rewards.gold }].concat(rewards.cards.map((c) => Object.assign({ kind: 'card' }, c)));
    let idx = -1;
    const ov = document.createElement('div');
    ov.className = 'chest-open';
    ov.innerHTML = `
      <div class="co-stage">
        <div class="co-burst"></div>
        <div class="co-chest drop" id="coChest">${U().uiImg('chest_' + type + '_l')}</div>
        <div class="co-left" id="coLeft"></div>
        <div class="co-item" id="coItem"></div>
      </div>
      <div class="co-hint" id="coHint">탭하여 열기</div>
      <button class="co-skip" id="coSkip">모두 보기</button>`;
    document.body.appendChild(ov);
    const chest = ov.querySelector('#coChest');
    let opened = false;

    function showItem(it) {
      const box = ov.querySelector('#coItem');
      ov.querySelector('#coLeft').textContent = items.length - idx - 1 > 0 ? items.length - idx - 1 : '';
      if (it.kind === 'gold') {
        box.innerHTML = `<div class="co-gold pop">${U().uiImg('gold', 'big')}<div class="co-amt">+<span id="coAmt">0</span></div><div class="co-name">골드</div></div>`;
        countUp(ov.querySelector('#coAmt'), it.amount, 500);
        return;
      }
      const c = CS.CARDS[it.cardId];
      const need = it.need || 0;
      const pct = need ? Math.min(100, (it.copies * 100) / need) : 100;
      const prevPct = need ? Math.min(100, (Math.max(0, it.copies - (it.isNew ? it.count - 1 : it.count)) * 100) / need) : 100;
      box.innerHTML = `
        <div class="co-card r-${it.rarity} ${it.rarity === 'epic' || it.rarity === 'legend' ? 'shine' : ''}">
          <div class="cc-flip">
            <div class="cc-back">${U().uiImg('card_back')}</div>
            <div class="cc-front">
              <div class="cc-art">${U().portraitHtml(it.cardId, 'card')}</div>
              ${it.isNew ? '<div class="cc-new">NEW!</div>' : ''}
              <div class="cc-lv">Lv${it.level}</div>
            </div>
          </div>
          <div class="cc-name">${c.name} <small>${CS.RARITY_NAME[it.rarity]}</small></div>
          <div class="cc-count">x<span id="coAmt">0</span></div>
          <div class="cc-prog ${it.copies >= need && need ? 'full' : ''}"><i style="width:${prevPct}%"></i><span>${it.copies}/${need || 'MAX'}</span></div>
          ${need && it.copies >= need ? '<div class="cc-up">레벨업 가능!</div>' : ''}
        </div>`;
      countUp(ov.querySelector('#coAmt'), it.count, 400);
      requestAnimationFrame(() => setTimeout(() => {
        const bar = ov.querySelector('.cc-prog i');
        if (bar) bar.style.width = pct + '%';
      }, 350));
    }
    function next() {
      if (!opened) {
        opened = true;
        chest.classList.remove('drop');
        chest.classList.add('shake');
        ov.querySelector('#coHint').textContent = '';
        setTimeout(() => {
          chest.innerHTML = U().uiImg('chest_' + type + '_open_l');
          chest.classList.remove('shake');
          chest.classList.add('opened');
          ov.classList.add('flash');
          next2();
        }, 420);
        return;
      }
      next2();
    }
    function next2() {
      idx++;
      if (idx >= items.length) return summary();
      showItem(items[idx]);
      ov.querySelector('#coHint').textContent = '탭하여 계속';
    }
    function summary() {
      ov.querySelector('.co-stage').innerHTML = `
        <div class="co-summary">
          <h3>${CS.CHESTS[type].name} 보상</h3>
          <div class="sum-gold">${U().uiImg('gold', 'ico')} +${rewards.gold}</div>
          <div class="sum-grid">
            ${rewards.cards.map((it) => `
              <div class="sum-card r-${it.rarity}">
                <div class="sc-art">${U().portraitHtml(it.cardId, 'cardS')}</div>
                <div class="sc-n">x${it.count}</div>
                ${it.isNew ? '<div class="sc-new">NEW</div>' : ''}
                ${it.need && it.copies >= it.need ? '<div class="sc-up">↑</div>' : ''}
              </div>`).join('')}
          </div>
        </div>`;
      ov.querySelector('#coHint').textContent = '';
      ov.querySelector('#coSkip').textContent = '확인';
      ov.querySelector('#coSkip').onclick = (e) => { e.stopPropagation(); ov.remove(); render(); };
      ov.onclick = null;
    }
    ov.onclick = next;
    ov.querySelector('#coSkip').onclick = (e) => { e.stopPropagation(); summary(); };
  }

  function countUp(el, to, ms) {
    if (!el) return;
    const t0 = performance.now();
    (function step(t) {
      const k = Math.min(1, (t - t0) / ms);
      el.textContent = Math.round(to * k);
      if (k < 1) requestAnimationFrame(step);
    })(t0);
  }

  function myTier() { return CS.arenaOf(profile.trophies).tier; }
  // 대전 시작 전 검사: 출전 부대에 보유하지 않았거나 해금 전인 병사가 있으면 안내 (서버도 큐 등록 때 같은 검사)
  function decksError() {
    const n = deps.getMode() === 'bo3' ? 3 : 1;
    for (let i = 0; i < n; i++) {
      if (profile.decks[i].some((id) => !profile.levels[id] || CS.cardTier(id) > myTier())) return `${i + 1}차 부대에 아직 없는 병사가 있어요. 병영에서 바꿔 주세요`;
    }
    return '';
  }
  // 2차, 3차 부대는 상위 구간(6단계, 3판 2선승)부터 쓸 수 있다
  function deckLocked(i) { return i > 0 && myTier() < CS.UPPER_TIER; }

  // ───────── 병영 탭 (부대 편성 + 병사 명부 + 레벨업) ─────────
  function cardTile(id, small) {
    const lv = profile.levels[id];
    const r = CS.RARITY[id];
    if (CS.cardTier(id) > myTier()) {
      return `<div class="tile r-${r} unowned locked-hero" data-card="${id}"><div class="t-art">${U().portraitHtml(id)}</div><div class="t-lock">${U().uiImg('ic_lock')}</div><div class="t-lv">${CS.cardTier(id)}단계</div></div>`;
    }
    if (!lv) {
      return `<div class="tile r-${r} unowned" data-card="${id}"><div class="t-art">${U().portraitHtml(id, 'cardS')}</div><div class="t-lv">미획득</div></div>`;
    }
    const need = CS.LEVEL_COPIES[lv];
    const max = lv >= CS.LEVEL_MAX;
    const pct = max ? 100 : Math.min(100, (profile.copies[id] * 100) / need);
    const up = canUpgrade(id);
    return `
      <div class="tile r-${r} ${up ? 'can-up' : ''}" data-card="${id}">${deckMark(id)}
        <div class="t-art">${U().portraitHtml(id, 'cardS')}</div>
        <div class="t-lv">Lv${lv}</div>
        ${small ? '' : `<div class="t-prog ${up ? 'full' : ''}"><i style="width:${pct}%"></i><span class="t-cnt">${max ? 'MAX' : `${profile.copies[id]}/${need}`}</span></div>`}
      </div>`;
  }


  // 명부 타일 왼쪽 위: 이 병사가 들어 있는 부대 번호 (1~3)
  function deckMark(id) {
    const i = profile.decks.findIndex((d) => d.includes(id));
    return i >= 0 ? `<span class="t-deck">${i + 1}</span>` : '';
  }

  // 부대 편성 상태: 보고 있는 부대, 교체하려고 고른 칸
  const deckEdit = { view: 0, slot: -1 };

  function renderCardsTab() {
    const mode = deps.getMode();
    // 부대 3개는 판 구조와 상관없이 항상 탭으로 편성한다 (단판은 1차 부대만 출전)
    const deckCount = 3;
    if (deckEdit.view >= deckCount || deckLocked(deckEdit.view)) deckEdit.view = 0;
    const di = deckEdit.view;
    const deck = profile.decks[di];
    const ids = Object.keys(CS.CARDS);
    const order = { legend: 0, epic: 1, rare: 2, common: 3 };
    const owned = ids.filter((id) => profile.levels[id]).sort((a, b) => order[CS.RARITY[a]] - order[CS.RARITY[b]] || profile.levels[b] - profile.levels[a]);
    const unowned = ids.filter((id) => !profile.levels[id]).sort((a, b) => CS.cardTier(a) - CS.cardTier(b));
    const avg = (deck.reduce((s, id) => s + (profile.levels[id] || 1), 0) / deck.length).toFixed(1);
    // 3판 2선승: 부대 탭(탭 순서 = 라운드 순서)과 순서 바꾸기 버튼
    const tabs = deckCount > 1 ? `
      <div class="deck-tabs">
        ${[0, 1, 2].map((i) => `<button class="dtab ${i === di ? 'on' : ''} ${deckLocked(i) ? 'locked' : ''}" data-dtab="${i}">${i + 1}차</button>`).join('')}
      </div>` : '';
    const editing = deckEdit.slot >= 0;
    document.getElementById('tabBody').innerHTML = `
      <div class="barracks ${editing ? 'editing' : ''}">
        ${tabs}
        <div class="deck-panel px-stone">
          <div class="sec-title">${di + 1}차 부대<small>평균 Lv${avg}</small></div>
          <div class="deck-grid">${deck.map((id, i) => `<div class="dslot ${deckEdit.slot === i ? 'sel' : ''}" data-dslot="${i}">${cardTile(id, true)}</div>`).join('')}</div>
        </div>
        <div class="roster-wrap px-parch">
          <div class="sec-title dark">${editing ? '넣을 병사를 고르세요' : '병사 명부'}<small>${editing ? '취소' : `${owned.length}/${ids.length}`}</small></div>
          <div class="roster"><div class="card-grid">${owned.map((id) => cardTile(id).replace('class="tile', `class="tile ${deck.includes(id) ? 'in-deck' : ''}`)).join('')}${unowned.map((id) => cardTile(id)).join('')}</div></div>
        </div>
      </div>`;
    const root = document.getElementById('tabBody');
    root.querySelectorAll('[data-dtab]').forEach((b) => b.addEventListener('click', () => {
      if (deckLocked(+b.dataset.dtab)) { U().toast(`${CS.UPPER_TIER}단계에 도달하면 열려요`); return; }
      deckEdit.view = +b.dataset.dtab; deckEdit.slot = -1; renderCardsTab();
    }));
    root.querySelectorAll('[data-dslot]').forEach((el) => el.addEventListener('click', (e) => {
      e.stopPropagation();
      const i = +el.dataset.dslot;
      deckEdit.slot = deckEdit.slot === i ? -1 : i;
      renderCardsTab();
    }));
    root.querySelector('.roster-wrap .sec-title small').addEventListener('click', () => { if (editing) { deckEdit.slot = -1; renderCardsTab(); } });
    root.querySelectorAll('.roster [data-card]').forEach((t) => t.addEventListener('click', () => {
      const id = t.dataset.card;
      if (editing && profile.levels[id] && CS.cardTier(id) <= myTier()) putInDeck(di, deckEdit.slot, id);
      else cardDetail(id);
    }));
  }

  // 고른 칸에 병사 넣기. 이미 어느 부대(이 부대 포함)에 있는 병사면 두 칸의 자리를 바꾼다 (부대 간 중복 불가)
  async function putInDeck(di, slot, id) {
    const decks = profile.decks.map((d) => d.slice());
    const d = decks[di];
    const oi = decks.findIndex((x) => x.includes(id));
    if (oi >= 0) { const at = decks[oi].indexOf(id); decks[oi][at] = d[slot]; d[slot] = id; }
    else d[slot] = id;
    deckEdit.slot = -1;
    const res = applyResp(await api.setDecks(decks));
    if (res.ok === false) U().toast(res.error);
    renderCardsTab();
  }


  function statRows(id, lv, next) {
    const a = CS.unitStats(id, lv), b = next ? CS.unitStats(id, lv + 1) : null;
    const c = CS.CARDS[id];
    // 다음 레벨 값이 있을 때만 증가량 표시
    const row = (label, v, nv) => `<tr><td>${label}</td><td>${v}${typeof nv === 'number' && nv !== v ? ` <em>+${nv - v}</em>` : ''}</td></tr>`;
    return `<table class="stats">
      ${row('체력', a.hp, b && b.hp)}
      ${row('공격력', a.atk, b && b.atk)}
      ${row('방어력', a.def)}
      ${row('사거리', c.range)}
      ${row('공격 속도', (c.as / 10).toFixed(1) + '초')}
      ${row('마나', c.mana)}
    </table>`;
  }

  function cardDetail(id) {
    const lv = profile.levels[id];
    const c = CS.CARDS[id];
    const r = CS.RARITY[id];
    const max = lv >= CS.LEVEL_MAX;
    const need = lv ? CS.LEVEL_COPIES[lv] : 0;
    const cost = lv ? CS.LEVEL_GOLD[lv] : 0;
    const up = canUpgrade(id);
    let btn = '';
    if (CS.cardTier(id) > myTier()) btn = `<button class="ghost" disabled>${CS.cardTier(id)}단계에서 해금</button>`;
    else if (!lv) btn = '<button class="ghost" disabled>상자에서 획득하세요</button>';
    else if (max) btn = '<button class="ghost" disabled>최대 레벨</button>';
    else if (profile.copies[id] < need) btn = `<button class="ghost" disabled>병사 카드 ${profile.copies[id]}/${need}</button>`;
    else btn = `<button class="up-btn ${profile.gold < cost ? 'poor' : ''}" id="mUp">레벨업 ${U().uiImg('gold', 'ico')}${cost}</button>`;
    modal(`
      <div class="card-detail r-${r}">
        <div class="cd-head">
          <div class="cd-art" id="cdArt">${U().portraitHtml(id, 'card')}<div class="cd-burst">${U().uiImg('burst')}</div></div>
          <div class="cd-meta">
            <div class="cd-rar">${CS.RARITY_NAME[r]}, ${CS.ROLES[c.role]}</div>
            <h3>${c.name}</h3>
            <div class="cd-lv" id="cdLv">${lv ? 'Lv' + lv : '미획득'}</div>
            ${lv && !max ? `<div class="t-prog ${up ? 'full' : ''}"><i style="width:${Math.min(100, (profile.copies[id] * 100) / need)}%"></i><span>${profile.copies[id]}/${need}</span></div>` : ''}
          </div>
        </div>
        <div id="cdStats">${statRows(id, lv || 1, up)}</div>
        <div class="cd-skill">${U().skillIcon(id)}<div><b>${CS.skillName(id)}</b><br>${U().esc(c.desc.split(':').slice(1).join(':').trim())}</div></div>
        ${btn}
      </div>`);
    const b = document.getElementById('mUp');
    if (b) b.addEventListener('click', async () => {
      if (busy) return;
      busy = true;
      const res = applyResp(await api.upgradeCard(id));
      busy = false;
      if (!res.ok) { U().toast(res.error); return; }
      // 레벨업 연출 → 상세 다시 표시
      const art = document.getElementById('cdArt');
      if (art) art.classList.add('leveled');
      const lvEl = document.getElementById('cdLv');
      if (lvEl) { lvEl.textContent = 'Lv' + res.level; lvEl.classList.add('pop'); }
      document.getElementById('cdStats').innerHTML = statRows(id, res.level, false);
      b.disabled = true;
      b.textContent = '레벨 업!';
      refreshTopbar();
      setTimeout(() => { closeModal(); render(); cardDetail(id); }, 1100);
    });
  }

  // ───────── 상점 탭 ─────────
  // 오늘의 특가 6칸 (첫 칸 무료), 젬으로 사서 바로 여는 상자, 젬으로 골드 교환, 젬 상품(결제 연동 전, 표시만)
  async function renderShopTab() {
    const body = document.getElementById('tabBody');
    const v = applyResp(await api.shopView());
    if (tab !== 'shop') return;
    refreshTopbar();
    const left = () => { const t = new Date(now()); const m = new Date(t); m.setHours(24, 0, 0, 0); return fmtClock((m - t) / 1000); };
    const deal = (d, i) => {
      const sold = v.bought.includes(i);
      const c = CS.CARDS[d.cardId];
      const price = sold ? '구매 완료' : d.price ? `${U().uiImg('gold', 'ci')}${d.price}` : '무료';
      return `
        <div class="deal r-${d.rarity} ${sold ? 'sold' : ''} ${!sold && d.price > profile.gold ? 'poor' : ''}" data-deal="${i}">
          <div class="d-art">${U().portraitHtml(d.cardId, 'card')}</div>
          <div class="d-name">${c.name}</div>
          <div class="d-count">x${d.count}</div>
          <button class="d-price px-btn ${sold ? 'wood' : d.price ? 'gold' : 'blue'}" ${sold ? 'disabled' : ''}>${price}</button>
        </div>`;
    };
    body.innerHTML = `
      <div class="shop">
        <div class="shop-sec deals px-stone">
          <div class="sec-title">오늘의 특가<small id="shopLeft">갱신 ${left()}</small></div>
          <div class="deal-grid">${v.deals.map(deal).join('')}</div>
        </div>
        <div class="shop-sec px-parch">
          <div class="sec-title dark">상자<small>사면 바로 열려요</small></div>
          <div class="buy-row">${Object.keys(CS.SHOP_CHESTS).map((t) => `
            <div class="buy chest t-${t}" data-chest="${t}">
              <div class="b-img">${U().uiImg('chest_' + t)}</div>
              <div class="b-name">${CS.CHESTS[t].name}</div>
              <button class="b-price px-btn gold">${U().uiImg('gem', 'ci')}${CS.SHOP_CHESTS[t]}</button>
            </div>`).join('')}</div>
        </div>
        <div class="shop-sec px-parch">
          <div class="sec-title dark">골드</div>
          <div class="buy-row">${CS.SHOP_GOLD.map((g, i) => `
            <div class="buy gold" data-gold="${i}">
              <div class="b-img">${U().uiImg('gold')}</div>
              <div class="b-name">${g.gold.toLocaleString()}</div>
              <button class="b-price px-btn gold">${U().uiImg('gem', 'ci')}${g.gems}</button>
            </div>`).join('')}</div>
        </div>
        <div class="shop-sec px-parch">
          <div class="sec-title dark">젬<small>결제 연동 전</small></div>
          <div class="buy-row">${CS.SHOP_GEMS.map((g) => `
            <div class="buy gem locked">
              <div class="b-img">${U().uiImg('gem')}</div>
              <div class="b-name">${g.gems}</div>
              <button class="b-price px-btn wood" disabled>${g.price}</button>
            </div>`).join('')}</div>
        </div>
      </div>`;
    body.querySelectorAll('[data-deal]').forEach((el) => el.addEventListener('click', (e) => {
      const i = +el.dataset.deal;
      if (e.target.closest('.d-price')) buyDeal(i, v.deals[i]); else cardDetail(v.deals[i].cardId);
    }));
    body.querySelectorAll('[data-chest]').forEach((el) => el.addEventListener('click', () => confirmBuy(
      `${CS.CHESTS[el.dataset.chest].name}`, `${U().uiImg('gem', 'ico')} ${CS.SHOP_CHESTS[el.dataset.chest]}`, U().uiImg('chest_' + el.dataset.chest), () => buyChest(el.dataset.chest))));
    body.querySelectorAll('[data-gold]').forEach((el) => el.addEventListener('click', () => {
      const g = CS.SHOP_GOLD[+el.dataset.gold];
      confirmBuy(`골드 ${g.gold.toLocaleString()}`, `${U().uiImg('gem', 'ico')} ${g.gems}`, U().uiImg('gold'), () => buyGold(+el.dataset.gold));
    }));
    clearInterval(ticker);
    ticker = setInterval(() => { const el = document.getElementById('shopLeft'); if (el) el.textContent = `갱신 ${left()}`; }, 1000);
  }
  function confirmBuy(name, priceHtml, imgHtml, go) {
    modal(`
      <div class="buy-confirm">
        <div class="bc-img">${imgHtml}</div>
        <h3>${name}</h3>
        <button class="primary" id="mBuy">${priceHtml} 구매</button>
      </div>`);
    document.getElementById('mBuy').addEventListener('click', () => { closeModal(); go(); });
  }
  async function buyDeal(i, d) {
    if (busy) return;
    busy = true;
    const res = applyResp(await api.buyDeal(i));
    busy = false;
    if (!res.ok) { U().toast(res.error); return; }
    const it = res.rewards.cards[0];
    const c = CS.CARDS[it.cardId];
    modal(`
      <div class="buy-done r-${it.rarity}">
        <div class="bd-art">${U().portraitHtml(it.cardId, 'card')}${it.isNew ? '<div class="cc-new">NEW!</div>' : ''}</div>
        <h3>${c.name} x${it.count}</h3>
        <div class="t-prog ${it.need && it.copies >= it.need ? 'full' : ''}"><i style="width:${it.need ? Math.min(100, (it.copies * 100) / it.need) : 100}%"></i><span>${it.need ? `${it.copies}/${it.need}` : 'MAX'}</span></div>
        ${it.need && it.copies >= it.need ? '<div class="cc-up">레벨업 가능!</div>' : ''}
      </div>`);
    render();
  }
  async function buyChest(type) {
    if (busy) return;
    busy = true;
    const res = applyResp(await api.buyChest(type));
    busy = false;
    if (!res.ok) { U().toast(res.error); return; }
    playChestOpen(type, res.rewards);
  }
  async function buyGold(i) {
    if (busy) return;
    busy = true;
    const res = applyResp(await api.buyGold(i));
    busy = false;
    if (!res.ok) { U().toast(res.error); return; }
    U().toast(`골드 ${res.gold.toLocaleString()} 획득`);
    render();
  }

  // ───────── 모달 (하단 시트) ─────────
  function modal(html) {
    closeModal();
    const m = document.createElement('div');
    m.className = 'modal';
    m.id = 'modal';
    m.innerHTML = `<div class="sheet">${html}<button class="sheet-close" id="mClose">닫기</button></div>`;
    document.body.appendChild(m);
    m.addEventListener('click', (e) => { if (e.target === m) closeModal(); });
    document.getElementById('mClose').addEventListener('click', closeModal);
  }
  function closeModal() {
    const m = document.getElementById('modal');
    if (m) m.remove();
  }
})();
