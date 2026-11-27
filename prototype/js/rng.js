// 시드 기반 RNG (서버 전용 판정에 사용 — 같은 시드면 항상 같은 결과)
(function (root) {
  const CS = (root.CS = root.CS || {});

  CS.createRng = function (seed) {
    let s = seed >>> 0;
    function next() {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return (t ^ (t >>> 14)) >>> 0;
    }
    return {
      next,
      int(n) {
        return next() % n;
      },
      shuffle(arr) {
        const a = arr.slice();
        for (let i = a.length - 1; i > 0; i--) {
          const j = next() % (i + 1);
          const tmp = a[i];
          a[i] = a[j];
          a[j] = tmp;
        }
        return a;
      },
    };
  };

  if (typeof module !== 'undefined') module.exports = CS;
})(typeof window !== 'undefined' ? window : globalThis);
