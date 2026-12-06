// core 로직 헤드리스 테스트 (DOM 없이 Node로 실행): node tests/core.test.js
// 2026-12-06 대항해시대 전환: 전략 게임 테스트는 docs/archive/core.test.rts-legacy.js 로 이동(실행 안 됨).
// 지금은 재활용 대상 모듈(config·util·world·scenario·geo)만 검사한다.
const path = require('path');
for (const f of ['core/config', 'core/util', 'data/world', 'data/scenario', 'core/geo']) {
  require(path.join(__dirname, '..', 'src', f + '.js'));
}
const G = globalThis.G;
const U = G.Util;

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('  ok  ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + e.message); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }

console.log('core tests');

test('결정적 난수: 같은 시드 → 같은 수열, 0~1 범위', () => {
  const a = { seed: 42 }, b = { seed: 42 };
  for (let i = 0; i < 100; i++) {
    const x = U.rand(a), y = U.rand(b);
    assert(x === y && x >= 0 && x < 1);
  }
});

test('투영: 경위도 ↔ 월드 좌표 왕복', () => {
  const p = G.Geo.project(126.98, 37.57);
  const q = G.Geo.unproject(p.x, p.y);
  assert(Math.abs(q.lon - 126.98) < 1e-6 && Math.abs(q.lat - 37.57) < 1e-6, JSON.stringify(q));
});

test('세계지도 격자: 바다/육지 판정 (이베리아 육지, 대서양·지중해 바다)', () => {
  const map = G.Geo.buildMap(G.WORLD, G.SCENARIO);
  const at = (lon, lat) => { const p = G.Geo.project(lon, lat); return U.tileAt(map, p.x, p.y); };
  assert(at(-40, 30) === 'ocean', '대서양');
  assert(at(18, 35) === 'ocean', '지중해');
  assert(at(-150, 0) === 'ocean', '태평양');
  assert(at(-4, 40) !== 'ocean', '이베리아 내륙');
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
