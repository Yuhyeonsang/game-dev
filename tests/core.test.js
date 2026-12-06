// core 로직 헤드리스 테스트 (DOM 없이 Node로 실행): node tests/core.test.js
// 2026-12-06 노드 맵 MVP: 항로·교역 정산·방치/오프라인·강화·동료·원정·일제 포격·저장 검사
const path = require('path');
for (const f of ['data/sea', 'core/routes', 'core/trade', 'core/state', 'core/sim', 'core/expedition']) {
  require(path.join(__dirname, '..', 'src', f + '.js'));
}
const G = globalThis.G;

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('  ok  ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + e.message); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }

console.log('core tests');

test('데이터: 항구 4곳, 특산품 3종, 위험 해역 1곳, 항구마다 3종 시세', () => {
  assert(G.DATA.ports.length === 4 && G.DATA.goods.length === 3 && G.DATA.zones.length === 1);
  for (const p of G.DATA.ports) for (const g of G.DATA.goods) assert(p.price[g.id] > 0, p.id + g.id);
});

test('항로: 직접 연결 / 경유 최단 경로', () => {
  const a = G.Routes.path('ningbo', 'nagasaki');
  assert(a.days === 4 && a.nodes.length === 2);
  const b = G.Routes.path('malacca', 'nagasaki'); // 말라카 → 취안저우 → 나가사키(5) = 13
  assert(b.days === 13 && b.nodes.join() === 'malacca,quanzhou,nagasaki', JSON.stringify(b));
  assert(!G.Routes.validRoute(['ningbo']) && !G.Routes.validRoute(['ningbo', 'ningbo']));
  assert(G.Routes.validRoute(['malacca', 'nagasaki', 'ningbo']));
});

test('시세 표시: 닝보 비단 = 싼 곳, 나가사키 비단 = 비싼 곳', () => {
  assert(G.Trade.tag('ningbo', 'silk') === 'cheap' && G.Trade.tag('nagasaki', 'silk') === 'dear');
  assert(G.Trade.bestGood('ningbo', 'nagasaki').good === 'silk');
});

test('자동 항해: 닝보 ⇄ 나가사키를 돌며 차익으로 금화가 쌓임', () => {
  const s = G.State.create(0);
  assert(s.voyage.cargo && s.voyage.cargo.good === 'silk', '출발 항구에서 비단 매입');
  const g0 = s.gold + s.voyage.cargo.cost;
  let trades = 0;
  for (let i = 0; i < 600; i++) for (const e of G.Sim.tick(s, 0.1)) if (e.type === 'trade') trades++;
  assert(trades >= 4, 'trades=' + trades);
  assert(s.gold > g0, `gold ${s.gold} > ${g0}`);
  assert(s.supplies > 0 && s.log.length > 0);
});

test('큰 dt 한 번 = 작은 dt 여러 번 (결정적)', () => {
  const a = G.State.create(0), b = G.State.create(0);
  G.Sim.tick(a, 120);
  for (let i = 0; i < 1200; i++) G.Sim.tick(b, 0.1);
  assert(a.gold === b.gold && a.supplies === b.supplies, `${a.gold} vs ${b.gold}`);
});

test('상인 동료 편성 → 정산 차익 증가', () => {
  const a = G.State.create(0), b = G.State.create(0);
  b.gold += 120; assert(G.State.recruit(b, 'jinseo').ok); b.gold = a.gold;
  assert(b.party.includes('jinseo'));
  assert(G.Trade.estimate(b).goldPerSec > G.Trade.estimate(a).goldPerSec);
});

test('오프라인 보상: 경과 시간만큼 지급, 최대 8시간', () => {
  const s = G.State.create(0);
  const r1 = G.Sim.applyOffline(s, 3600);
  assert(r1.gold > 0 && !r1.capped);
  const s2 = G.State.create(0);
  const r2 = G.Sim.applyOffline(s2, 100 * 3600);
  assert(r2.capped && Math.abs(r2.gold - r1.gold * 8) <= 8, `${r2.gold} vs ${r1.gold * 8}`);
  assert(G.Sim.applyOffline(G.State.create(0), 10) === null, '1분 미만은 없음');
});

test('함선 강화: 비용 지불, 적재량 증가, 부족하면 실패', () => {
  const s = G.State.create(0);
  s.gold = 1000; s.supplies = 10;
  const cap0 = G.State.derived(s).capacity;
  assert(G.State.upgradeShip(s, 'hold').ok);
  assert(G.State.derived(s).capacity === cap0 + 2 && s.gold === 920 && s.supplies === 8);
  s.gold = 0;
  assert(!G.State.upgradeShip(s, 'hull').ok);
});

test('동료: 영입 → 편성 해제/재편성 → 승급, 특수 동료는 영입 불가', () => {
  const s = G.State.create(0);
  s.gold = 5000; s.supplies = 100;
  assert(G.State.recruit(s, 'bau').ok && s.party.includes('bau'));
  const f1 = G.State.derived(s).fire;
  assert(G.State.toggleParty(s, 'bau').ok && !s.party.includes('bau'));
  assert(G.State.derived(s).fire === f1 - 3);
  G.State.toggleParty(s, 'bau');
  assert(G.State.promote(s, 'bau').ok && s.crew.bau.lv === 2);
  assert(!G.State.recruit(s, 'heuksu').ok);
  G.State.recruit(s, 'jinseo'); G.State.recruit(s, 'aya'); G.State.recruit(s, 'luis');
  assert(s.party.length === 3 && Object.keys(s.crew).length === 4, '편성 3자리 제한, 소장은 유지');
});

function expState() {
  const s = G.State.create(0);
  G.Exp.start(s, 'pirate_sea');
  s.exp.nextWave = 1e9; s.exp.flagSpawned = true; // 자동 등장 끔
  return s;
}

test('일제 포격: 전방 부채꼴 안의 적만 맞고, 쿨타임 동안 재사용 불가', () => {
  const s = expState(), X = s.exp, P = X.p;
  P.volleyCd = 0;
  const front = G.Exp.spawn(s, 'sloop', P.x, P.y - 150);   // 정면(위)
  const back = G.Exp.spawn(s, 'sloop', P.x, P.y + 40);     // 뒤
  const side = G.Exp.spawn(s, 'sloop', P.x + 150, P.y);    // 옆 90°
  assert(G.Exp.volley(s) === 1);
  assert(front.hp <= 0 && back.hp === 30 && side.hp === 30);
  assert(G.Exp.volley(s) === 0 && P.volleyCd >= 10 && P.volleyCd <= 15, '쿨타임 10~15초');
});

test('암초가 위험 예고선을 막음 (엄폐)', () => {
  const reefs = [{ x: 100, y: 100, r: 20 }];
  const len = G.Exp.rayLen(100, 0, Math.PI / 2, 500, reefs);
  assert(Math.abs(len - 80) < 1e-6, 'len=' + len);
  assert(G.Exp.rayLen(0, 0, 0, 500, reefs) === 500);
});

test('예고선: 피하지 않으면 피해, 회피(전속 기동) 중이면 무피해', () => {
  const s = expState(), X = s.exp, P = X.p;
  X.warns.push({ x: P.x, y: P.y - 200, ang: Math.PI / 2, len: 400, w: 16, t: 0.05, warn: 1, dmg: 12 });
  G.Exp.step(s, 0.1, {});
  assert(P.hp === P.maxHp - 12, 'hp=' + P.hp);
  X.warns.push({ x: P.x, y: P.y - 200, ang: Math.PI / 2, len: 400, w: 16, t: 0.05, warn: 1, dmg: 12 });
  G.Exp.step(s, 0.1, { dash: true });
  assert(P.hp === P.maxHp - 12, '회피 중 무피해 hp=' + P.hp);
});

test('원정 1회: 시간 경과로 완료 → 보상 + 첫 클리어 특수 동료 영입·편성', () => {
  const s = G.State.create(0);
  G.Exp.start(s, 'pirate_sea');
  s.exp.p.hp = s.exp.p.maxHp = 1e6; // 생존 보장 (시간·보상 흐름만 검사)
  const g0 = s.gold;
  let t = 0;
  while (!s.exp.done && t < 200) { G.Exp.step(s, 1 / 30, { volley: true }); t += 1 / 30; }
  assert(s.exp.done === 'clear', 'done=' + s.exp.done + ' t=' + t.toFixed(1));
  assert(t >= 55 && t <= 101, '1~2분 분량 t=' + t.toFixed(1));
  const r = G.Exp.finish(s);
  assert(r.result === 'clear' && r.newCrew === 'heuksu' && s.crew.heuksu && s.party.includes('heuksu'));
  assert(s.gold >= g0 + G.BAL.exp.clear.gold && s.exp === null);
  s.exp = null; G.Exp.start(s, 'pirate_sea'); s.exp.done = 'clear';
  assert(G.Exp.finish(s).newCrew === null, '두 번째 클리어엔 동료 없음');
});

test('원정 실패: 노획물 30%만 귀환, 근해 진행은 유지', () => {
  const s = expState();
  s.exp.loot.gold = 100; s.exp.p.hp = 0.5;
  s.exp.warns.push({ x: s.exp.p.x, y: 0, ang: Math.PI / 2, len: 600, w: 16, t: 0.01, warn: 1, dmg: 12 });
  G.Exp.step(s, 0.05, {});
  assert(s.exp.done === 'fail');
  const g0 = s.gold, route = s.voyage.route.join();
  const r = G.Exp.finish(s);
  assert(r.gold === 30 && s.gold === g0 + 30 && s.voyage.route.join() === route);
});

test('저장/불러오기 왕복 (원정 상태는 저장 안 함)', () => {
  const s = G.State.create(1234);
  s.gold = 777; s.ship.cannon = 2; s.crew.bau = { lv: 2 }; s.party = ['bau'];
  G.Exp.start(s, 'pirate_sea');
  const t = G.State.deserialize(G.State.serialize(s));
  assert(t.gold === 777 && t.ship.cannon === 2 && t.crew.bau.lv === 2 && t.party[0] === 'bau' && t.exp === null);
  assert(G.State.deserialize('{bad') === null && G.State.deserialize('{"v":99}') === null);
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
