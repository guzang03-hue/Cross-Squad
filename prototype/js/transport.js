// 통신 계층 — 지금은 같은 브라우저 안의 가짜 서버(LocalTransport).
// 실시간 멀티플레이 확장 시 같은 인터페이스(createRoom/subscribe/send/close)로
// FirebaseTransport 를 만들어 교체한다:
//   subscribe → RTDB rooms/{id}/public + private/{uid} 구독
//   send      → rooms/{id}/commits/{uid}/{단계} 쓰기 (또는 Callable Function)
//   tick      → Cloud Tasks 마감 작업 / advancePhase 호출 + 서버 시각 검증
(function (root) {
  const CS = (root.CS = root.CS || {});

  class LocalTransport {
    constructor(opts) {
      this.latency = (opts && opts.latency) || 60; // 네트워크 지연 흉내 (ms)
      this.room = null;
      this.subs = {};
      this.timer = null;
      this.closed = false;
    }

    // 매칭 성사 후 서버가 방을 만드는 부분 (프로토타입: 로컬 생성)
    createRoom(opts) {
      const seed = (Math.random() * 0xffffffff) >>> 0; // 매치 시드는 서버에서 생성
      this.room = new CS.Room({
        id: 'room_' + seed.toString(36),
        mode: opts.mode,
        seed,
        players: opts.players,
        timing: opts.timing,
        onFinish: opts.onFinish, // 서버 측 아웃게임 반영 (트로피·상자)
      });
      this.room.onChange(() => this.broadcast());
      this.timer = setInterval(() => this.room.tick(Date.now()), 100);
      this.room.start(Date.now());
      return this.room.id;
    }

    subscribe(uid, fn) {
      this.subs[uid] = fn;
      this.deliver(uid);
    }

    unsubscribe(uid) {
      delete this.subs[uid];
    }

    broadcast() {
      for (const uid of Object.keys(this.subs)) this.deliver(uid);
    }

    deliver(uid) {
      if (this.closed || !this.room) return;
      const payload = JSON.stringify(this.room.getView(uid, Date.now())); // 직렬화 = 네트워크 경계
      setTimeout(() => {
        const fn = this.subs[uid];
        if (fn && !this.closed) fn(JSON.parse(payload));
      }, this.latency);
    }

    send(uid, msg) {
      return new Promise((resolve) => {
        const body = JSON.stringify(msg);
        setTimeout(() => {
          if (this.closed) return resolve({ ok: false, error: '연결 종료' });
          const res = this.room.submit(uid, JSON.parse(body), Date.now());
          setTimeout(() => resolve(res), this.latency);
        }, this.latency);
      });
    }

    close() {
      this.closed = true;
      clearInterval(this.timer);
      this.subs = {};
    }
  }

  CS.LocalTransport = LocalTransport;
})(typeof window !== 'undefined' ? window : globalThis);
