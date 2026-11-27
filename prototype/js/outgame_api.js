// 아웃게임 통신 계층 — 지금은 브라우저 localStorage 를 "서버 DB"처럼 쓰는 LocalOutgameApi.
// 실시간 확장 시 같은 메서드를 Firestore(users/{uid}) + Callable Functions 로 구현해 교체한다.
// 클라는 결과(사본)만 받고, 프로필을 직접 고치지 않는다.
(function (root) {
  const CS = (root.CS = root.CS || {});
  const KEY = 'cs_profile_v2';

  class LocalOutgameApi {
    constructor() {
      this.mem = null; // 저장소가 막힌 환경 대비 메모리 사본
      this.timeScale = 1; // 테스트용 시간 가속 (상자 타이머)
      try { this.timeScale = parseInt(localStorage.getItem('cs_timescale') || '1', 10) || 1; } catch (e) { /* 무시 */ }
    }
    load() {
      let p = null;
      try { p = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { p = null; }
      if (!p && this.mem) p = JSON.parse(JSON.stringify(this.mem));
      if (!p || p.version !== 2) {
        p = CS.newProfile();
        try { // 이전 버전 트로피 이어받기
          const old = localStorage.getItem('cs_trophies');
          if (old !== null) p.trophies = Math.max(0, parseInt(old, 10) || 0);
        } catch (e) { /* 무시 */ }
        this.save(p);
      }
      for (const id of Object.keys(CS.CARDS)) if (p.copies[id] === undefined) p.copies[id] = 0;
      if (CS.grantUpperRoster(p).length) this.save(p); // 6단계 이상인데 미보유 병사가 있는 예전 프로필
      const flat = [].concat(...p.decks);
      if (new Set(flat).size !== flat.length) { p.decks = CS.DEFAULT_PROFILE.decks.map((d) => d.slice()); this.save(p); } // 부대 간 중복 불가 이전 프로필
      if (!p.avatar || !CS.CARDS[p.avatar]) { p.avatar = 'knight'; this.save(p); } // 초상화 필드가 없던 예전 프로필
      if (p.name === '나') { p.name = CS.DEFAULT_PROFILE.name; this.save(p); } // 예전 기본 이름 교체
      return p;
    }
    save(p) {
      this.mem = JSON.parse(JSON.stringify(p));
      try { localStorage.setItem(KEY, JSON.stringify(p)); } catch (e) { /* 메모리만 유지 */ }
    }
    // 서버 함수 호출 흉내: 불러오기 → 서버 로직 → 저장 → 결과 사본 반환
    call(fn) {
      return new Promise((resolve) => {
        setTimeout(() => {
          const p = this.load();
          const res = fn(p, Date.now());
          if (res && res.ok !== false) this.save(p);
          resolve(JSON.parse(JSON.stringify({ res, profile: p, serverNow: Date.now() })));
        }, 80);
      });
    }
    getProfile() { return this.call(() => ({ ok: true })); }
    startUnlock(slot) { return this.call((p, now) => CS.Outgame.startUnlock(p, slot, now, this.timeScale)); }
    openChest(slot, useGems) { return this.call((p, now) => CS.Outgame.openChest(p, slot, now, useGems)); }
    upgradeCard(cardId) { return this.call((p) => CS.Outgame.upgradeCard(p, cardId)); }
    setDecks(decks) { return this.call((p) => CS.Outgame.setDecks(p, decks)); }
    shopView() { return this.call((p, now) => CS.Outgame.shopView(p, now)); }
    buyDeal(i) { return this.call((p, now) => CS.Outgame.buyDeal(p, i, now)); }
    buyChest(type) { return this.call((p) => CS.Outgame.buyChest(p, type)); }
    buyGold(i) { return this.call((p) => CS.Outgame.buyGold(p, i)); }
    setAvatar(cardId) { return this.call((p) => CS.Outgame.setAvatar(p, cardId)); }
    // 방 종료 시 "서버"가 호출 (클라가 직접 부르지 않음)
    applyMatchResultServerSide(outcome, oppTrophies) {
      const p = this.load();
      const reward = CS.Outgame.applyMatchResult(p, outcome, oppTrophies);
      this.save(p);
      return reward;
    }
    setTimeScale(s) {
      this.timeScale = s;
      try { localStorage.setItem('cs_timescale', String(s)); } catch (e) { /* 무시 */ }
    }
    resetProfile() {
      try { localStorage.removeItem(KEY); } catch (e) { /* 무시 */ }
      this.mem = null;
      return this.getProfile();
    }
  }

  CS.LocalOutgameApi = LocalOutgameApi;
})(typeof window !== 'undefined' ? window : globalThis);
