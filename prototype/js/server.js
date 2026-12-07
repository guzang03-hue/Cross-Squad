// 방(Room) — 서버 권한 로직. DOM 의존 없음.
// 지금은 브라우저 안에서 LocalTransport 가 돌리지만, 그대로 Cloud Functions(Node)로 옮길 수 있게 작성.
// 클라는 getView(uid) 로 "자기에게 허용된 정보"만 받고, submit() 으로 commit 만 보낸다.
(function (root) {
  const CS = (root.CS = root.CS || {});

  const DEFAULT_TIMING = {
    draftTurn: 10000, // 교차 분배 1턴
    place: 30000,     // 배치
    battleBuffer: 2500,
    roundEnd: 4000,
  };
  const TROPHY_WIN = 30;
  const TROPHY_LOSE = -30;
  const ARENA_FLOOR = 0; // 프로토타입: 아레나 바닥 0

  class Room {
    constructor(opts) {
      this.id = opts.id;
      this.mode = opts.mode; // 'single' | 'bo3'
      this.seed = opts.seed >>> 0;
      this.rng = CS.createRng(this.seed);
      this.timing = Object.assign({}, DEFAULT_TIMING, opts.timing || {});
      this.order = [];
      this.p = {};
      opts.players.forEach((pl, i) => {
        // 매치 시작 시 덱·레벨 스냅샷 (이후 아웃게임 변경 무시)
        this.order.push(pl.uid);
        this.p[pl.uid] = {
          uid: pl.uid,
          name: pl.name,
          trophies: pl.trophies,
          side: i === 0 ? 'A' : 'B',
          levels: Object.assign({}, pl.levels),
          decks: pl.decks.map((d) => d.slice()),
        };
      });
      this.phase = 'init';
      this.round = 0;
      this.turn = 0;
      this.deadline = 0;
      this.score = { A: 0, B: 0 };
      this.rounds = [];
      this.battle = null;
      this.result = null;
      this.unitSeq = 0;
      this.listeners = [];
      // 매치 종료 시 서버가 아웃게임(트로피·상자) 반영: (uid, 'win'|'lose'|'draw') → 보상 정보
      this.onFinish = opts.onFinish || null;
    }

    onChange(fn) { this.listeners.push(fn); }
    emit() { this.listeners.forEach((f) => f()); }
    opp(uid) { return this.order[0] === uid ? this.order[1] : this.order[0]; }
    bySide(side) { return this.order.map((u) => this.p[u]).find((P) => P.side === side); }

    start(now) { this.startRound(now); }

    setPhase(phase, deadline) {
      this.phase = phase;
      this.deadline = deadline;
      this.emit();
    }

    startRound(now) {
      this.round++;
      this.turn = 0;
      this.battle = null;
      const deckIdx = this.mode === 'bo3' ? this.round - 1 : 0;
      for (const uid of this.order) {
        const P = this.p[uid];
        const sh = this.rng.shuffle(P.decks[deckIdx]);
        P.pairs = [[sh[0], sh[1]], [sh[2], sh[3]], [sh[4], sh[5]], [sh[6], sh[7]]];
        P.picks = [];
        P.given = [];
        P.received = []; // { unit, turn } — 해당 턴이 끝나야 공개
        P.hand = [];
        P.picked = false;
        P.pickIndex = -1;
        P.boardDraft = {};
        P.board = null;
        P.ready = false;
        P.battleDone = false;
      }
      this.setPhase('draft', now + this.timing.draftTurn);
    }

    makeUnit(cardId, holderUid) {
      const P = this.p[holderUid];
      // 레벨 = 받은 사람의 보유 레벨, 미보유는 Lv1
      return { id: P.side + this.unitSeq++, cardId, level: P.levels[cardId] || 1 };
    }

    // ── 클라 → 서버 commit ──
    submit(uid, msg, now) {
      const P = this.p[uid];
      const fail = (error) => ({ ok: false, error });
      if (!P) return fail('알 수 없는 플레이어');
      if (msg.round !== this.round) return fail('지난 라운드 요청');
      if (this.phase !== 'battle' && now > this.deadline) return fail('마감 시간이 지났습니다');

      if (msg.type === 'pick') {
        if (this.phase !== 'draft' || msg.turn !== this.turn) return fail('분배 단계가 아닙니다');
        if (P.picked) return fail('이미 선택했습니다'); // 턴당 1회 커밋
        if (msg.index !== 0 && msg.index !== 1) return fail('잘못된 선택');
        P.picked = true;
        P.pickIndex = msg.index;
        this.emit();
        if (this.order.every((u) => this.p[u].picked)) this.resolveTurn(now);
        return { ok: true };
      }

      if (msg.type === 'board') {
        if (this.phase !== 'place') return fail('배치 단계가 아닙니다');
        if (P.ready) return fail('이미 준비 완료');
        const err = CS.validateBoard(P.hand, msg.board, !!msg.final);
        if (err) return fail(err);
        P.boardDraft = JSON.parse(JSON.stringify(msg.board)); // 중간 저장 (시간 초과 시 유지)
        if (msg.final) {
          P.board = P.boardDraft;
          P.ready = true;
          this.emit();
          if (this.order.every((u) => this.p[u].ready)) this.resolvePlacement(now);
        }
        return { ok: true };
      }

      if (msg.type === 'battleDone') {
        if (this.phase !== 'battle') return fail('전투 단계가 아닙니다');
        P.battleDone = true;
        if (this.order.every((u) => this.p[u].battleDone)) this.endBattle(now);
        return { ok: true };
      }
      return fail('알 수 없는 요청');
    }

    // 서버 시계 기준 마감 처리 (정식: Cloud Tasks / 프로토타입: 주기 호출)
    tick(now) {
      if (this.phase === 'init' || this.phase === 'matchEnd') return;
      if (now < this.deadline) return;
      if (this.phase === 'draft') this.resolveTurn(now);
      else if (this.phase === 'place') this.resolvePlacement(now);
      else if (this.phase === 'battle') this.endBattle(now);
      else if (this.phase === 'roundEnd') this.nextOrFinish(now);
    }

    resolveTurn(now) {
      if (this.phase !== 'draft') return;
      const t = this.turn;
      const gifts = [];
      for (const uid of this.order) {
        const P = this.p[uid];
        const O = this.p[this.opp(uid)];
        const idx = P.picked ? P.pickIndex : this.rng.int(2); // 시간 초과 → 시드 RNG 자동 선택
        const pair = P.pairs[t];
        const mine = this.makeUnit(pair[idx], uid);
        P.hand.push(mine);
        P.picks.push({ cardId: mine.cardId, level: mine.level, auto: !P.picked });
        P.given.push(pair[1 - idx]);
        gifts.push([O, this.makeUnit(pair[1 - idx], O.uid)]);
      }
      // 양측 모두 같은 순서: 고른 병사 다음에 상대가 준 병사 (자동 배치 처리 순서, 부록 A-1)
      for (const [O, gift] of gifts) {
        O.hand.push(gift);
        O.received.push({ unit: gift, turn: t });
      }
      for (const uid of this.order) {
        this.p[uid].picked = false;
        this.p[uid].pickIndex = -1;
      }
      if (t < 3) {
        this.turn++;
        this.setPhase('draft', now + this.timing.draftTurn);
      } else {
        this.setPhase('place', now + this.timing.place);
      }
    }

    resolvePlacement(now) {
      if (this.phase !== 'place') return;
      const units = [];
      for (const uid of this.order) {
        const P = this.p[uid];
        if (!P.board) P.board = CS.autoPlace(P.hand, P.boardDraft); // 이미 놓은 유닛 유지 + 나머지 자동
        for (const u of P.hand) {
          const [r, c] = P.board[u.id];
          // 로컬(r=0 전선) → 전체 좌표. A는 아래(4~7행), B는 위(0~3행, 180° 회전)
          const g = P.side === 'A' ? { r: 4 + r, c } : { r: 3 - r, c: 3 - c };
          units.push({ id: u.id, side: P.side, cardId: u.cardId, level: u.level, r: g.r, c: g.c });
        }
      }
      const res = CS.simulateBattle({ units }, (this.seed + this.round * 7919) >>> 0);
      this.battle = { round: this.round, units, log: res.log, ticks: res.ticks, winner: res.winner, summary: res.summary };
      // 배속(20초 2배, 40초 4배)을 반영한 실제 재생 시간으로 마감
      this.setPhase('battle', now + CS.battleRealMs(res.ticks) + this.timing.battleBuffer);
    }

    endBattle(now) {
      if (this.phase !== 'battle') return;
      const b = this.battle;
      if (b.winner !== 'draw') this.score[b.winner]++;
      this.rounds.push({ round: this.round, winner: b.winner });
      this.setPhase('roundEnd', now + this.timing.roundEnd);
    }

    nextOrFinish(now) {
      const decided =
        this.mode === 'single' || this.score.A >= 2 || this.score.B >= 2 || this.round >= 3;
      if (!decided) return this.startRound(now);

      let winner = 'draw';
      if (this.mode === 'single') winner = this.rounds[0].winner;
      // 3판 2선승: 2승이 없으면 승점이 많은 쪽, 같으면 무승부 (무승부는 트로피 변화 없음)
      else if (this.score.A !== this.score.B) winner = this.score.A > this.score.B ? 'A' : 'B';

      const delta = {}, trophies = {};
      for (const uid of this.order) {
        const P = this.p[uid];
        const d = winner === 'draw' ? 0 : winner === P.side ? TROPHY_WIN : TROPHY_LOSE;
        trophies[uid] = Math.max(ARENA_FLOOR, P.trophies + d);
        delta[uid] = trophies[uid] - P.trophies;
      }
      this.result = { winner, delta, trophies, rewards: {} };
      if (this.onFinish) {
        for (const uid of this.order) {
          const side = this.p[uid].side;
          const outcome = winner === 'draw' ? 'draw' : winner === side ? 'win' : 'lose';
          const rw = this.onFinish(uid, outcome, this.p[this.opp(uid)].trophies);
          if (rw) {
            this.result.rewards[uid] = rw;
            this.result.trophies[uid] = rw.trophies; // 아레나 바닥 등은 아웃게임 서버 기준
            this.result.delta[uid] = rw.delta;
          }
        }
      }
      this.setPhase('matchEnd', 0);
    }

    // ── 서버 → 클라: 이 uid 에게 허용된 정보만 ──
    getView(uid, now) {
      const P = this.p[uid];
      if (!P) return null; // 방에 없는 uid 에게는 아무 정보도 주지 않음
      const O = this.p[this.opp(uid)];
      const ph = this.phase;
      const showBattle = ph === 'battle' || ph === 'roundEnd' || ph === 'matchEnd';
      const pub = {
        roomId: this.id,
        mode: this.mode,
        phase: ph,
        round: this.round,
        turn: this.turn,
        deadline: this.deadline,
        serverNow: now,
        score: Object.assign({}, this.score),
        rounds: this.rounds.slice(),
        me: { uid: P.uid, name: P.name, trophies: P.trophies, side: P.side },
        opp: {
          name: O.name,
          trophies: O.trophies,
          side: O.side,
          picked: ph === 'draft' && O.picked, // 선택 "여부"만 공개, 내용은 비공개
          ready: ph === 'place' && O.ready,
        },
        battle: showBattle ? this.battle : null, // 상대 유닛·레벨은 전투 시점에 처음 공개
        result: ph === 'matchEnd'
          ? { winner: this.result.winner, delta: this.result.delta, trophies: this.result.trophies, reward: this.result.rewards[uid] || null } // 내 보상만
          : null,
      };
      const priv = {
        pair: ph === 'draft' ? P.pairs[this.turn].map((id) => ({ cardId: id, level: P.levels[id] || 1 })) : null,
        picked: ph === 'draft' && P.picked,
        pickIndex: ph === 'draft' ? P.pickIndex : -1,
        picks: P.picks || [],
        given: P.given || [], // 상대 레벨은 비공개라 카드만
        received: (P.received || []).map((x) => ({ cardId: x.unit.cardId, level: x.unit.level, turn: x.turn })),
        hand: ph === 'draft' ? null : P.hand || [],
        boardDraft: P.boardDraft || {},
        ready: ph === 'place' && P.ready,
      };
      return JSON.parse(JSON.stringify({ pub, priv })); // 네트워크 경계: 직렬화된 사본만 전달
    }
  }

  CS.Room = Room;
  if (typeof module !== 'undefined') module.exports = CS;
})(typeof window !== 'undefined' ? window : globalThis);
