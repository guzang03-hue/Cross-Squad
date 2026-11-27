// 임시 AI — "사람 클라이언트"와 똑같이 transport 로 view 를 받고 commit 만 보낸다.
// 서버 내부 상태는 보지 않는다 (상대 레벨·상대 선택 모름). 실시간 대전으로 바꾸면 이 자리에 사람이 들어온다.
(function (root) {
  const CS = (root.CS = root.CS || {});

  class BotClient {
    constructor(transport, uid) {
      this.t = transport;
      this.uid = uid;
      this.acted = '';
      this.timers = [];
      transport.subscribe(uid, (v) => this.onView(v));
    }

    later(fn, ms) {
      this.timers.push(setTimeout(fn, ms));
    }

    onView(v) {
      const { pub, priv } = v;
      const key = pub.phase + ':' + pub.round + ':' + pub.turn;
      if (this.acted === key) return;

      if (pub.phase === 'draft' && priv.pair && !priv.picked) {
        this.acted = key;
        // 부록 A-3: ① 등급이 높은 병사 ② 봇이 가진 병사 중 수가 적은 역할군 ③ 모두 같으면 무작위
        const RANK = { common: 0, rare: 1, epic: 2, legend: 3 };
        const held = (priv.picks || []).concat(priv.received || []).map((c) => CS.CARDS[c.cardId].role);
        const roleCount = (c) => held.filter((r) => r === CS.CARDS[c.cardId].role).length;
        const [a, b] = priv.pair;
        let idx;
        if (RANK[CS.RARITY[a.cardId]] !== RANK[CS.RARITY[b.cardId]]) idx = RANK[CS.RARITY[a.cardId]] > RANK[CS.RARITY[b.cardId]] ? 0 : 1;
        else if (roleCount(a) !== roleCount(b)) idx = roleCount(a) < roleCount(b) ? 0 : 1;
        else idx = Math.random() < 0.5 ? 0 : 1;
        this.later(() => this.t.send(this.uid, { type: 'pick', round: pub.round, turn: pub.turn, index: idx }), 800 + Math.random() * 3500);
      } else if (pub.phase === 'place' && priv.hand && !priv.ready) {
        this.acted = key;
        const board = CS.autoPlace(priv.hand, {}); // 플레이어와 같은 자동 배치 규칙 (부록 A-1)
        this.later(() => this.t.send(this.uid, { type: 'board', round: pub.round, final: true, board }), 2500 + Math.random() * 6000);
      } else if (pub.phase === 'battle') {
        this.acted = key;
        this.t.send(this.uid, { type: 'battleDone', round: pub.round }); // AI 는 재생을 기다리지 않음
      }
    }

    stop() {
      this.timers.forEach(clearTimeout);
      this.t.unsubscribe(this.uid);
    }
  }

  CS.BotClient = BotClient;
})(typeof window !== 'undefined' ? window : globalThis);
