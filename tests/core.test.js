// core 로직 헤드리스 테스트 (DOM 없이 Node로 실행): node tests/core.test.js
// 2026-12-06 노드 맵 MVP: 항로·교역 정산·방치/오프라인·강화·동료·원정·현측 포격·비유도 포탄·바람/돛/노·저장 검사
const path = require('path');
for (const f of ['data/sea', 'core/routes', 'core/trade', 'core/market', 'core/craft', 'core/fleet', 'core/state', 'core/officer', 'core/rank', 'core/sim', 'core/expedition', 'core/quest']) {
  require(path.join(__dirname, '..', 'src', f + '.js'));
}
const G = globalThis.G;
G.State._defaultManual = false;

let pass = 0, fail = 0;
let expeditionFixture;
function test(name, fn) {
  try { fn(); pass++; console.log('  ok  ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + e.message); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }

console.log('core tests');

test('첫 적 포격: 같은 시드에서 조타하면 예고된 탄착 범위를 벗어난다', () => {
  function trial(respond) {
    const s = G.State.create(0);
    s.seed = 9;
    const X = G.Exp.start(s, 'pirate_sea', 1);
    let warning;
    for (let i = 0; i < 1800; i++) {
      const ball = X.balls.find(b => b.opening);
      if (ball && !warning) warning = { time: X.t, wind: X.wind.ang, hp: X.p.hp, flight: ball.T };
      G.Exp.step(s, 1 / 60, respond && ball ? { mx: X.p.x > ball.tx ? 1 : -1, my: -0.25 } : {});
      const result = X.fx.find(f => f.type === 'opening-result');
      if (result) return { warning, hit: result.hit, hp: X.p.hp, time: X.t };
    }
    throw new Error('포격 결과 없음');
  }
  const still = trial(false), steered = trial(true);
  assert(JSON.stringify(still.warning) === JSON.stringify(steered.warning));
  assert(still.time - still.warning.time > 1 && still.hit && still.hp === 108);
  assert(!steered.hit && steered.hp === steered.warning.hp && steered.hp === 120);
});

G.Trade._noSeason = true; // 계절(실제 시각)에 따라 결과가 바뀌지 않게. 계절 테스트에서만 켬

test('데이터: 처음 구역 항구 4곳, 기존 품목 14종, 위험 해역 1곳, 항구별 시세·나라·항로', () => {
  assert(G.DATA.ports.filter(p => p.area === 1).length === 4 && G.DATA.goods.filter(g => !g.expansion).length === 14 && G.DATA.zones.length === 1);
  for (const p of G.DATA.ports) {
    for (const g of G.DATA.goods) assert(p.price[g.id] > 0, p.id + g.id);
    assert(G.DATA.nationById[p.nation], p.id + ' 나라');
    assert(p.x > 0 && p.x < 1 && p.y > 0 && p.y < 1, p.id + ' 지도 안');
    assert(G.DATA.lanes.some(l => l.a === p.id || l.b === p.id), p.id + ' 항로');
  }
});

test('품목 무게: 무게 2 품목은 적재량의 절반만 실리고, 비교는 칸당 차익', () => {
  const s = G.State.create(0); G.Routes.sync(s); s.gold = 1e9; G.Trade._noSeason = true;
  const d = G.State.derived(s); s.voyage.route = ['quanzhou', 'malacca']; s.voyage.leg = 0;
  const orig = G.Trade.bestGood; G.Trade.bestGood = () => ({ good: 'cotton', margin: 1, per: 0.5 });
  G.Trade.settle(s, 'quanzhou', 'malacca'); G.Trade.bestGood = orig; G.Trade._noSeason = false;
  assert(G.DATA.goodById.cotton.w === 2 && s.voyage.cargo && s.voyage.cargo.qty === Math.floor(d.capacity / 2), JSON.stringify(s.voyage.cargo));
});

test('계절 항로: 인도양 계절풍은 방향·계절 따라 ±20%, 여름 태풍 구간은 지연', () => {
  const T = G.Trade, s = G.State.create(0); s.zoneLv = { pirate_sea: 7 }; G.Routes.sync(s);
  T._season = 1; // 여름
  const w = G.Routes.laneDays('calicut', 'goa'), e = G.Routes.laneDays('goa', 'calicut'), ty = G.Routes.laneDays('ningbo', 'nagasaki');
  assert(Math.abs(w - 2 * 1.2) < 1e-9 || Math.abs(w - 2 * 0.8) < 1e-9, 'w ' + w); assert(Math.abs(w * e - 2 * 2 * 0.96) < 1e-9, 'e ' + e);
  assert(Math.abs(ty - 5) < 1e-9, 'ty ' + ty);
  T._season = 3; const w2 = G.Routes.laneDays('calicut', 'goa'); assert(Math.abs(w2 - e) < 1e-9, '반대 계절'); assert(G.Routes.laneDays('ningbo', 'nagasaki') === 4);
  T._season = null; G.Routes.maxArea = 1;
});

test('넓은 지도: 구역은 해적 해역 제압으로 열리고, 잠긴 항구는 항로에서 빠짐', () => {
  const s = G.State.create(0);
  G.Routes.sync(s); assert(G.Routes.maxArea === 1 && !G.Routes.isOpen('manila') && !G.Routes.path('quanzhou', 'manila'));
  s.zoneLv = { pirate_sea: 3 }; G.Routes.sync(s); assert(G.Routes.maxArea === 2 && G.Routes.path('quanzhou', 'manila'));
  s.zoneLv = { pirate_sea: 7 }; G.Routes.sync(s); const p = G.Routes.path('nagasaki', 'goa');
  assert(G.Routes.maxArea === 4 && p && p.nodes[p.nodes.length - 1] === 'goa');
  const r = G.Trade.bestRoute(s); assert(r && G.Routes.validRoute(r));
  const pos = G.Routes.lanePts('goa', 'calicut'); assert(pos[0] === G.DATA.portById.goa || Math.abs(pos[0].x - G.DATA.portById.goa.x) < 1e-9);
  G.Routes.maxArea = 1;
});

test('항로: 직접 연결 / 경유 최단 경로', () => {
  G.Trade._noSeason = true; // 계절(태풍철)은 실제 시각 따라 바뀌므로 끔
  const a = G.Routes.path('ningbo', 'nagasaki');
  assert(a.days === 4 && a.nodes.length === 2);
  const b = G.Routes.path('malacca', 'nagasaki'); // 말라카 → 취안저우 → 나가사키(5) = 13
  assert(b.days === 13 && b.nodes.join() === 'malacca,quanzhou,nagasaki', JSON.stringify(b));
  assert(!G.Routes.validRoute(['ningbo']) && !G.Routes.validRoute(['ningbo', 'ningbo']));
  assert(G.Routes.validRoute(['malacca', 'nagasaki', 'ningbo'])); G.Trade._noSeason = false;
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
  for (let i = 0; i < 1600; i++) for (const e of G.Sim.tick(s, 0.1)) if (e.type === 'trade') trades++;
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

const mkSailor = (st, name) => G.Officer.clean({ name: name || '선원', nation: 'ming', age: 25, grade: 0, st: Object.assign({ nav: 30, trade: 30, gun: 30, fix: 30 }, st) });
test('선원실 선원의 교역 능력치 → 정산 차익 증가', () => {
  const a = G.State.create(0), b = G.State.create(0);
  b.roster = [mkSailor({ trade: 80 })];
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
  assert(G.State.derived(s).capacity === cap0 + 2 && s.gold === 700 && s.supplies === 8);
  s.gold = 0;
  assert(!G.State.upgradeShip(s, 'hull').ok);
});

test('옛 동료 → 같은 이름 선원 (승급 단계만큼 능력치), 상인은 회계사·전투원은 포술장 먼저', () => {
  const s = G.State.create(0), o = JSON.parse(G.State.serialize(s));
  o.crew = { jinseo: { lv: 5 }, bau: { lv: 1 }, luis: { lv: 3 } }; o.party = ['bau', 'luis']; o.office = ['jinseo'];
  const m = G.State.deserialize(JSON.stringify(o));
  assert(m.officers.purser.name === '진서' && m.officers.purser.st.trade >= 90 && m.officers.purser.grade === 2, 'purser');
  assert(m.officers.gunner.name === '루이스' && m.officers.gunner.st.gun === 77, 'gunner = 높은 단계 전투원');
  assert(m.roster.length === 1 && m.roster[0].name === '바우' && Object.keys(m.crew).length === 0 && m.legacyNote.length === 3);
  const again = G.State.deserialize(G.State.serialize(m));
  assert(again.roster.length === 1 && again.legacyNote.length === 0, '한 번만 바뀜');
});

test('밸런스(2026-12-08): 물자는 입항 4번마다 확정 +1, 오프라인 물자는 30%', () => {
  const s = G.State.create(0), sup0 = s.supplies, d0 = s.docks;
  let n = 0; while (s.docks - d0 < 8 && n++ < 10000) G.Sim.tick(s, 0.5);
  assert(s.supplies - sup0 === Math.floor(s.docks / G.BAL.voyage.suppliesEvery) - Math.floor(d0 / G.BAL.voyage.suppliesEvery), `sup ${s.supplies - sup0}, docks ${s.docks}`);
  const r = G.Sim.applyOffline(G.State.create(0), 3600), est = G.Trade.estimate(G.State.create(0));
  assert(r.supplies === Math.floor(est.suppliesPerSec * 3600 * G.BAL.offline.suppliesEff), 'offline supplies');
  assert(r.gold === Math.floor(est.goldPerSec * 3600 * G.BAL.offline.efficiency), 'offline gold');
});

test('원정 완료 보너스는 근해 수익에 비례 (항상 방치 N분치 이상)', () => {
  const a = G.State.create(0), b = G.State.create(0);
  b.ship.hold = 5;
  const ga = G.Exp.clearGold(a), gb = G.Exp.clearGold(b);
  assert(gb > ga, `${gb} > ${ga}`);
  assert(ga >= G.BAL.exp.clear.perIdleMin * G.Trade.estimate(a).goldPerSec * 60, '방치 N분치 이상');
});

test('다음 목표: 순서대로 달성 → 보상 받기, 미달성은 보상 없음, 목록 끝나면 위험도 목표', () => {
  const s = G.State.create(0);
  let c = G.Quest.current(s);
  assert(c.i === 0 && !c.ready && !G.Quest.claim(s).ok);
  s.ship.hold = 1;
  const g0 = s.gold;
  assert(G.Quest.current(s).ready && G.Quest.claim(s).ok && s.quest === 1 && s.gold === g0 + G.Quest.list[0].reward.gold);
  s.quest = G.Quest.list.length;
  c = G.Quest.current(s);
  assert(c && c.reward === null && /위험도 1/.test(c.text) && !G.Quest.claim(s).ok);
  s.zoneLv = { pirate_sea: G.BAL.exp.threat.max };
  assert(G.Quest.current(s) === null, '전부 제압하면 목표 없음');
});

test('수요 포화: 판 만큼 판매가가 떨어지고 시간이 지나면 회복, 적재량이 크면 4항구 항로가 2항구보다 유리', () => {
  const s = G.State.create(0);
  let n = 0; while (!s.log.some(e => e.sold) && n++ < 1000) G.Sim.tick(s, 0.5);
  const sold = s.log.find(e => e.sold);
  const dm = G.Trade.demand(s, sold.port, sold.sold.good);
  assert(dm < 1 && dm >= G.BAL.market.floor, 'demand ' + dm);
  G.Trade.recover(s, 600);
  assert(G.Trade.demand(s, sold.port, sold.sold.good) === 1, '회복');
  const big = G.State.create(0); big.ship.hold = 10;
  // Compare both routes in the same fixed market/season scenario, independent of test runner time.
  const comparisonAt = Date.UTC(2026, 11, 11, 9);
  const two = G.Trade.estimate(big, ['nagasaki', 'ningbo'], comparisonAt).goldPerSec, four = G.Trade.estimate(big, ['nagasaki', 'quanzhou', 'malacca', 'ningbo'], comparisonAt).goldPerSec;
  assert(four > two * 1.1, `four ${four} two ${two}`); // 2026-12-10 품목 14종(건어물 돌아오는 짐)으로 2항구도 조금 벌어 1.15 → 1.1
  const small = G.State.create(0);
  assert(G.Trade.estimate(small, ['nagasaki', 'ningbo'], comparisonAt).goldPerSec > G.Trade.estimate(small, ['nagasaki', 'quanzhou', 'malacca', 'ningbo'], comparisonAt).goldPerSec, '초반엔 2항구가 유리');
});

test('추천 항로: 초반엔 2항구, 적재량이 크면 4항구', () => {
  const a = G.State.create(0);
  assert(G.Trade.bestRoute(a).length === 2, G.Trade.bestRoute(a).join());
  a.ship.hold = 10;
  assert(G.Trade.bestRoute(a).length === 4, G.Trade.bestRoute(a).join());
});

test('전투력: 강화·전투원으로 오르고, 권장치는 위험도마다 증가', () => {
  const s = G.State.create(0), p0 = G.State.power(s);
  s.ship.cannon = 2; s.officers.gunner = mkSailor({ gun: 50 }); s.roster = [mkSailor({})];
  assert(G.State.power(s) > p0 * 1.5, `${G.State.power(s)} vs ${p0}`);
  for (let lv = 2; lv <= 10; lv++) assert(G.Exp.recPower(lv) > G.Exp.recPower(lv - 1));
});

test('새 화면 HTML: 원정·함대·강화와 지도 항로 편집', () => {
  require(path.join(__dirname, '..', 'src', 'ui', 'hud.js'));
  require(path.join(__dirname, '..', 'src', 'ui', 'market.js'));
  const s = G.State.create(0), v = { expLv: {}, edit: null };
  s.zoneLv = { pirate_sea: 3 }; s.roster = [mkSailor({})];
  const h = G.Hud.expedition(s, v) + G.Hud.crew(s) + G.Hud.ship(s);
  assert(/위험도 4/.test(h) && /권장/.test(h) && /선단 전투력/.test(h) && !/undefined|NaN/.test(h), 'management screens');

  s.settings.manual = false;
  v.edit = ['ningbo', 'nagasaki', 'quanzhou'];
  const written = {};
  const write = G.MarketUI.write;
  G.MarketUI.write = (id, html) => { written[id] = html; };
  try { G.MarketUI.map(s, v); } finally { G.MarketUI.write = write; }
  assert(/예상 근해 수익/.test(written['trade-map-detail']));
  assert(/data-act="route-save"/.test(written['trade-map-actions']));
});

test('돛 자동 전환(설정): 역풍으로 돌면 노로, 수동 기본은 그대로', () => {
  for (const auto of [false, true]) {
    const s = G.State.create(0); s.settings.autoSail = auto;
    G.Exp.start(s, 'pirate_sea'); const X = s.exp; X.nextWave = 1e9; X.flagSpawned = true; X.p.hp = 1e6;
    X.wind = { ang: Math.PI / 2, from: Math.PI / 2, to: Math.PI / 2, bt: 99, next: 1e9 };
    X.p.ang = -Math.PI / 2; // 바람을 정면으로 받음
    for (let i = 0; i < 60; i++) G.Exp.step(s, 1 / 30, {});
    assert(X.p.sails === !auto, `auto=${auto} sails=${X.p.sails}`);
  }
});

function expState() {
  const s = G.State.create(0);
  G.Exp.start(s, 'pirate_sea');
  s.exp.nextWave = 1e9; s.exp.flagSpawned = true; // 자동 등장 끔
  return s;
}

test('현측 포격: 측면 조준각 안의 적에게만 발사, 양현 동시 발사', () => {
  const s = expState(), X = s.exp, P = X.p;           // 뱃머리 위쪽(-π/2) → 좌현 = 왼쪽, 우현 = 오른쪽
  P.cdL = P.cdR = 0;
  const front = G.Exp.spawn(s, 'sloop', P.x, P.y - 120); // 정면: 조준각 밖
  assert(G.Exp.broadside(s, -1) === 0 && G.Exp.broadside(s, 1) === 0 && X.balls.length === 0, '정면 적에겐 발사 안 함');
  const left = G.Exp.spawn(s, 'sloop', P.x - 120, P.y - 20);
  const right = G.Exp.spawn(s, 'sloop', P.x + 120, P.y + 10);
  const n = G.Exp.broadside(s, -1) + G.Exp.broadside(s, 1);
  assert(n === P.guns * 2 && P.cdL > 0 && P.cdR > 0, '양현 각각 발사 n=' + n);
  assert(G.Exp.broadside(s, -1) === 0, '재장전 중엔 발사 안 함');
  // 포탄이 떨어지면 양쪽 적 모두 피해, 정면 적은 무사
  for (let i = 0; i < 60; i++) G.Exp.step(s, 1 / 60, {});
  assert(left.hp < 30 && right.hp < 30 && front.hp === 30, `L${left.hp} R${right.hp} F${front.hp}`);
});

test('비유도 포탄: 쏜 뒤 목표가 움직이면 빗나감', () => {
  const s = expState(), X = s.exp, P = X.p;
  P.cdL = P.cdR = 0;
  const e = G.Exp.spawn(s, 'sloop', P.x + 150, P.y);
  G.Exp.broadside(s, 1);
  e.x -= 400; // 발사 직후 멀리 이동 (텔레포트로 단순화)
  for (const b of X.balls) b.t = b.T;
  X.enemies = []; G.Exp.step(s, 0.001, {}); X.enemies = [e];
  assert(e.hp === 30, '피해 없음 hp=' + e.hp);
});

test('선원 수·포술장 → 현당 포탄 수 증가, 재장전 단축, 내구도 증가', () => {
  const s = G.State.create(0), d0 = G.State.derived(s), A = G.BAL.aboard;
  s.roster = [mkSailor({}), mkSailor({})];
  const d1 = G.State.derived(s);
  s.officers.gunner = mkSailor({ gun: 80 });
  const d2 = G.State.derived(s);
  assert(d1.guns === d0.guns + 1 && d2.guns === d1.guns + 1 + 2, `${d0.guns} ${d1.guns} ${d2.guns}`);
  assert(d2.reload < d1.reload && d1.reload === d0.reload, `${d0.reload} ${d1.reload} ${d2.reload}`);
  assert(d1.maxHp === d0.maxHp + A.hp * 2 && d2.fire > d1.fire && d1.fire > d0.fire);
});

test('적 포탄: 낙하 지점을 미리 정하고, 피하면 무피해 / 맞으면 피해 / 회피 중 무피해', () => {
  const s = expState(), X = s.exp, P = X.p, hp = P.hp;
  G.Exp.shoot(X, 'e', P.x, P.y - 60, P.x, P.y, 1, 12, 18);
  P.x += 60; // 낙하 원 밖으로 이동
  for (let i = 0; i < 70; i++) G.Exp.step(s, 1 / 60, {});
  assert(P.hp === hp && X.balls.length === 0, '피했으면 무피해 hp=' + P.hp);
  G.Exp.shoot(X, 'e', P.x, P.y - 60, P.x, P.y, 0.05, 12, 18);
  G.Exp.step(s, 0.1, {});
  assert(P.hp === hp - 12, '맞으면 피해 hp=' + P.hp);
  G.Exp.shoot(X, 'e', P.x, P.y - 60, P.x, P.y, 0.05, 12, 18);
  G.Exp.step(s, 0.1, { dash: true });
  assert(P.hp === hp - 12, '회피 중 무피해 hp=' + P.hp);
});

test('바람·돛/노: 순풍엔 돛이 빠르고, 역풍엔 노가 빠름. 풍향은 시간이 지나면 바뀜', () => {
  const E = G.BAL.exp;
  assert(G.Exp.sailEff(Math.PI / 2) > E.sail.oar && G.Exp.sailEff(0) > E.sail.oar, '순풍·옆바람 돛 > 노');
  assert(G.Exp.sailEff(Math.PI) < E.sail.oar, '역풍 돛 < 노');
  const s = expState(), X = s.exp, P = X.p;
  X.wind.ang = X.wind.to = Math.PI / 2; X.wind.next = 1e9;     // 바람이 아래로 붊 → 위로 가면 역풍
  for (let i = 0; i < 60; i++) G.Exp.step(s, 1 / 30, { mx: 0, my: -1 });
  const sailV = Math.hypot(P.vx, P.vy);
  assert(G.Exp.bestMode(X) === 'oar');
  G.Exp.step(s, 1 / 30, { mx: 0, my: -1, sail: true });       // 돛 접고 노
  for (let i = 0; i < 90; i++) G.Exp.step(s, 1 / 30, { mx: 0, my: -1 });
  assert(!P.sails && P.sailK === 0 && Math.hypot(P.vx, P.vy) > sailV * 2, `노 ${Math.hypot(P.vx, P.vy).toFixed(1)} vs 돛 ${sailV.toFixed(1)}`);
  assert(Math.hypot(P.vx, P.vy) <= P.speed + 1, '기본 속도 이하');
  const s2 = expState(), w0 = s2.exp.wind.ang;
  for (let i = 0; i < 30 * 30; i++) G.Exp.step(s2, 1 / 30, {});
  assert(Math.abs(G.Exp.angDiff(s2.exp.wind.ang, w0)) > 0.3, '30초 안에 풍향 변화');
});

test('암초 충돌: 튕겨 나며 감속 + 내구도 감소', () => {
  const s = expState(), X = s.exp, P = X.p, r = X.reefs[0];
  P.x = r.x; P.y = r.y + r.r + 10; P.vx = 0; P.vy = -60; P.ang = -Math.PI / 2;
  const hp = P.hp;
  G.Exp.step(s, 0.1, {});
  assert(P.hp === hp - G.BAL.exp.reefDmg && P.vy > -10, `hp ${P.hp} vy ${P.vy}`);
});

test('암초가 포탄 궤적을 막음 (엄폐)', () => {
  const reefs = [{ x: 100, y: 100, r: 20 }];
  const len = G.Exp.rayLen(100, 0, Math.PI / 2, 500, reefs);
  assert(Math.abs(len - 80) < 1e-6, 'len=' + len);
  assert(G.Exp.rayLen(0, 0, 0, 500, reefs) === 500);
});

test('원정: 기함 없이 시간만 버티면 탈출(노획물만, 보너스·동료·단계 개방 없음)', () => {
  const s = G.State.create(0);
  G.Exp.start(s, 'pirate_sea');
  s.exp.p.hp = s.exp.p.maxHp = 1e6; s.exp.p.fire = 0; s.exp.nextBarrel = 1e9; // 생존 보장, 격침·보급 통 없음
  let t = 0;
  while (!s.exp.done && t < 200) { G.Exp.step(s, 1 / 30, {}); t += 1 / 30; }
  assert(s.exp.done === 'escape' && t >= 99 && t <= 101, 'done=' + s.exp.done + ' t=' + t.toFixed(1));
  const r = G.Exp.finish(s);
  assert(r.gold === 0 && r.newCrew === null && !s.zoneLv.pirate_sea && !s.crew.heuksu);
});

test('원정: 기함 격침 = 완료 → 보너스 + 첫 돌파 특수 동료 + 위험도 2 개방 + 항로 안전도', () => {
  const s = G.State.create(0);
  const tb0 = G.State.derived(s).tradeBonus;
  assert(G.Exp.maxLv(s, 'pirate_sea') === 1);
  G.Exp.start(s, 'pirate_sea', 5); // 개방 안 된 단계는 최고 개방 단계로 제한
  assert(s.exp.lv === 1);
  s.exp.p.hp = s.exp.p.maxHp = 1e6;
  for (let i = 0; i < 8; i++) s.exp.enemies.push({ hp: 0, kind: 'sloop', x: 0, y: 0, r: 10 }); // 8척 격침 → 기함 조기 등장
  G.Exp.step(s, 1 / 30, {});
  assert(s.exp.kills === 8 && s.exp.flagSpawned && s.exp.t < 1, '격침 수로 기함 조기 등장');
  const g0 = s.gold;
  s.exp.enemies.find(e => e.kind === 'flagship').hp = 0;
  G.Exp.step(s, 1 / 30, {});
  assert(s.exp.flagDown && !s.exp.done, '격침 연출 동안은 아직 안 끝남');
  for (let i = 0; i < 40 && !s.exp.done; i++) G.Exp.step(s, 1 / 30, {});
  assert(s.exp.done === 'clear');
  const r = G.Exp.finish(s);
  assert(r.newCrew === 'heuksu' && s.roster.length === 1 && s.roster[0].name === '흑수' && s.roster[0].grade === 2, '첫 돌파 명인 선원');
  const rt = G.BAL.aboard.trade * s.roster[0].st.trade;
  assert(r.unlocked === 2 && s.zoneLv.pirate_sea === 1 && G.Exp.maxLv(s, 'pirate_sea') === 2);
  assert(s.gold >= g0 + G.BAL.exp.clear.gold && r.supplies >= G.BAL.exp.clear.supplies && s.exp === null);
  assert(Math.abs(G.State.derived(s).tradeBonus - tb0 - rt - G.BAL.exp.threat.safetyPerLv) < 1e-9, '항로 안전도 +5%');
  G.Exp.start(s, 'pirate_sea', 1); s.exp.done = 'clear';
  const r2 = G.Exp.finish(s);
  assert(r2.newCrew === null && r2.unlocked === 0 && s.zoneLv.pirate_sea === 1, '낮은 단계 재완료는 개방·동료 없음');
});

test('보스전: 기함이 나오면 소형선 증원이 멈추고, 조준각 안이면 기함을 우선 조준', () => {
  const s = G.State.create(0);
  G.Exp.start(s, 'pirate_sea');
  const X = s.exp; X.p.hp = X.p.maxHp = 1e6;
  X.flagSpawned = true; X.nextWave = 0;
  G.Exp.step(s, 1 / 30, {});
  assert(X.enemies.length === 0, '증원 없음');
  X.p.ang = -Math.PI / 2; // 위쪽을 봄 → 우현 = 오른쪽
  const near = G.Exp.spawn(s, 'sloop', X.p.x + 80, X.p.y), flag = G.Exp.spawn(s, 'flagship', X.p.x + 150, X.p.y);
  assert(G.Exp.sideTarget(X, 1) === flag, '기함 우선');
  flag.x = X.p.x + 200; flag.y = X.p.y - 250; // 조준각 밖
  assert(G.Exp.sideTarget(X, 1) === near);
});

test('위험도: 단계가 오르면 적 내구도·피해와 보상이 함께 커짐', () => {
  const s = G.State.create(0); s.zoneLv = { pirate_sea: 4 };
  G.Exp.start(s, 'pirate_sea', 5);
  const e5 = G.Exp.spawn(s, 'sloop', 100, 100), X5 = s.exp; s.exp = null;
  G.Exp.start(s, 'pirate_sea', 1);
  const e1 = G.Exp.spawn(s, 'sloop', 100, 100);
  assert(X5.lv === 5 && e5.maxHp > e1.maxHp * 2, `${e5.maxHp} vs ${e1.maxHp}`);
  assert(G.Exp.clearSupplies(5) > G.Exp.clearSupplies(1) && G.Exp.clearGold(s, 5) > G.Exp.clearGold(s, 1));
  assert(G.Exp.clearGold(s, 3, true) === G.Exp.clearGold(s, 3) * G.BAL.exp.clear.firstMul || Math.abs(G.Exp.clearGold(s, 3, true) - G.Exp.clearGold(s, 3) * G.BAL.exp.clear.firstMul) <= 2, '첫 제압 배율');
});

test('원정 실패: 노획물 30%만 귀환, 근해 진행은 유지', () => {
  const s = expState();
  s.exp.loot.gold = 100; s.exp.p.hp = 0.5;
  G.Exp.shoot(s.exp, 'e', s.exp.p.x, s.exp.p.y - 100, s.exp.p.x, s.exp.p.y, 0.01, 12, 18);
  G.Exp.step(s, 0.05, {});
  assert(s.exp.done === 'fail');
  const g0 = s.gold, route = s.voyage.route.join();
  const r = G.Exp.finish(s);
  assert(r.gold === 30 && s.gold === g0 + 30 && s.voyage.route.join() === route);
});

test('저장/불러오기 왕복 (원정 상태는 저장 안 함)', () => {
  const s = G.State.create(1234);
  s.gold = 777; s.ship.cannon = 2; s.roster = [mkSailor({ gun: 70 }, '바우')];
  G.Exp.start(s, 'pirate_sea');
  const t = G.State.deserialize(G.State.serialize(s));
  assert(t.gold === 777 && t.ship.cannon === 2 && t.roster[0].name === '바우' && t.roster[0].st.gun === 70 && t.exp === null);
  assert(G.State.deserialize('{bad') === null && G.State.deserialize('{"v":99}') === null);
});

test('깨진 숫자 저장은 기본값으로 복구', () => {
  const s = G.State.create(1000);
  const o = JSON.parse(G.State.serialize(s));
  o.gold = null; o.supplies = 'x'; o.ship.cannon = -3; o.savedAt = 'nope';
  const t = G.State.deserialize(JSON.stringify(o));
  assert(t && Number.isFinite(t.gold) && t.gold === G.State.create(0).gold && t.supplies === G.State.create(0).supplies);
  assert(t.ship.cannon === 0 && t.savedAt === 0);
});

test('시계 되돌리기: 앞당겨 받은 시간만큼 다음 경과에서 깎임', () => {
  const s = G.State.create(0);
  s.savedAt = 10 * 3600e3;                                   // 시계를 앞으로 돌려 저장된 상태
  assert(G.Sim.elapsed(s, 2 * 3600e3) === 0 && s.clockDebt === 8 * 3600); // 되돌림 → 빚 8시간
  s.savedAt = 2 * 3600e3;
  assert(G.Sim.elapsed(s, 7 * 3600e3) === 0 && s.clockDebt === 3 * 3600); // 5시간 지나도 0
  s.savedAt = 7 * 3600e3;
  assert(G.Sim.elapsed(s, 11 * 3600e3) === 3600 && s.clockDebt === 0);   // 남은 빚 3시간 뒤 1시간만
});

test('배 급수: 강화 합 0/8/18/30에서 개장, 함선 탭에 다음 개장 표시', () => {
  const s = G.State.create(0);
  const set = n => { s.ship = { hull: n, cannon: 0, sail: 0, hold: 0 }; return G.DATA.shipTier(s); };
  assert(set(0) === 0 && set(7) === 0 && set(8) === 1 && set(17) === 1 && set(18) === 2);
  s.ship = { hull: 10, cannon: 10, sail: 10, hold: 0 }; assert(G.DATA.shipTier(s) === 3);
  s.ship = { hull: 3, cannon: 3, sail: 3, hold: 3 };
  const h = G.Hud.ship(s, {}); assert(h.includes('브리그 강화') && h.includes('갤리언') && h.includes('12/18'), 'tier ui');
});

test('돌격선: 예고 후 일직선 돌진, 들이받으면 피해 주고 부서짐(노획 없음)·회피 중이면 스침', () => {
  for (const dodge of [false, true]) {
    const s = G.State.create(0); s.zoneLv = { pirate_sea: 4 };
    G.Exp.start(s, 'pirate_sea', 5); const X = s.exp; X.nextWave = 1e9; X.flagSpawned = true;
    X.reefs = []; X.currents = []; X.swells = [];
    const P = X.p; P.x = 300; P.y = 400; P.vx = P.vy = 0;
    const e = G.Exp.spawn(s, 'raider', 300, 250); e.ang = Math.PI / 2;
    const hp0 = P.hp, loot0 = X.loot.gold; let sawWindup = false;
    for (let i = 0; i < 120 && e.hp > 0 && !(dodge && e.st === 'rest'); i++) {
      if (dodge && e.st === 'charge') P.dashT = 1;
      G.Exp.step(s, 1 / 30, {}); P.x = 300; P.y = 400; P.vx = P.vy = 0;
      if (e.st === 'windup') sawWindup = true;
    }
    assert(sawWindup, 'windup');
    if (!dodge) assert(P.hp < hp0 && e.rammed && !X.enemies.includes(e) && X.loot.gold === loot0, 'rammed');
    else assert(P.hp === hp0 && !e.rammed, 'dodged');
  }
});

test('끝없는 위험도: 10 다음도 계속 강해지고 열림, 안전도는 11부터 +2%', () => {
  const m10 = G.Exp.lvMul(10), m11 = G.Exp.lvMul(11), m15 = G.Exp.lvMul(15);
  assert(m11.hp > m10.hp && m15.hp > m11.hp && m11.dmg > m10.dmg && m15.reward > m11.reward);
  assert(G.Exp.recPower(11) > G.Exp.recPower(10) && G.Exp.recPower(20) > G.Exp.recPower(11));
  const s = G.State.create(0); s.zoneLv = { pirate_sea: 10 };
  assert(G.Exp.maxLv(s, 'pirate_sea') === 11);
  const a = G.State.safety(s); s.zoneLv.pirate_sea = 12;
  assert(Math.abs(G.State.safety(s) - a - 2 * G.BAL.exp.threat.safetyPerLvAfter) < 1e-9);
});

test("떠다니는 화물: 최소 금화 보장, 수익이 클수록 커짐, 확률로 물자", () => {
  const s = G.State.create(0), F = G.BAL.flotsam;
  const a = G.Trade.flotsam(s, 0), b = G.Trade.flotsam(s, 0.99);
  assert(a.gold >= F.minGold && a.supplies === 1 && b.supplies === 0);
  assert(G.State.safetyGain(3) === G.BAL.exp.threat.safetyPerLv && G.State.safetyGain(11) === G.BAL.exp.threat.safetyPerLvAfter);
  s.ship.hold = 5; s.ship.speed = 5;
  assert(G.Trade.flotsam(s, 0.5).gold >= a.gold);
});

test("항구 소문: 첫 소문 → 그 항구·품목만 판매가 ×mul, 시간이 지나면 사라지고 저장도 됨", () => {
  const s = G.State.create(0), N = G.BAL.news; G.Routes.sync(s); // 앞 테스트가 연 구역이 남지 않게
  assert(G.Trade.newsTick(s, N.first - 1) === null && !s.news);
  const n = G.Trade.newsTick(s, 2);
  assert(n && s.news === n && G.Trade.tag(n.port, n.good) !== "cheap" && n.mul >= N.mul[0] && n.mul <= N.mul[1]);
  const base = G.Trade.price(n.port, n.good);
  assert(Math.abs(G.Trade.sellPrice(s, n.port, n.good) - base * n.mul) < 1e-9);
  const other = G.DATA.ports.find(p => p.id !== n.port).id;
  assert(G.Trade.newsMul(s, other, n.good) === 1);
  const s2 = G.State.deserialize(G.State.serialize(s));
  assert(s2.news && s2.news.port === n.port && s2.news.mul === n.mul);
  assert(G.Trade.newsTick(s, N.dur + 1) === null && !s.news);
  s.news = { port: "nope", good: "silk", mul: 2, left: 10 };
  assert(G.State.deserialize(G.State.serialize(s)).news === null);
});

test("명성 칭호: 기록에 따라 오르고, 저장/불러오기에도 문제없음", () => {
  const s = G.State.create(0);
  assert(G.DATA.title(s) === 0);
  s.stats.tradeProfit = 6000; assert(G.DATA.titles[G.DATA.title(s)].name === "근해 상인");
  s.zoneLv = { pirate_sea: 10 }; assert(G.DATA.titles[G.DATA.title(s)].name === "대제독");
  s.titleSeen = 3; assert(G.State.deserialize(G.State.serialize(s)).titleSeen === 3);
});

test("일일 보너스: 그날 첫 기함 격침만 금화 2배·물자 +5, 다음 날 다시", () => {
  const s = G.State.create(0), D = G.BAL.exp.daily;
  const run = day => { s.exp = null; G.Exp.start(s, "pirate_sea"); s.exp.loot = { gold: 100, supplies: 2 }; s.exp.done = "clear"; return G.Exp.finish(s, undefined, day); };
  const a = run("2026-12-9"), b = run("2026-12-9"), c = run("2026-12-10");
  assert(a.daily && a.daily.supplies === D.supplies && a.daily.gold > 0 && a.gold === Math.round(a.daily.gold / D.goldMul) + a.daily.gold);
  assert(!b.daily && c.daily);
  assert(G.State.deserialize(G.State.serialize(s)).daily === "2026-12-10");
  assert(/^[0-9]{4}-[0-9]{1,2}-[0-9]{1,2}$/.test(G.State.dayKey(0)));
});

test("항구 우호도: 판 수량이 쌓이면 그 항구 판매가가 오르고, 추정 수익에도 반영", () => {
  const s = G.State.create(0), F = G.BAL.friend;
  const base = G.Trade.sellPrice(s, "nagasaki", "silk"), e0 = G.Trade.estimate(s).goldPerSec;
  s.friend = { nagasaki: F.at[1] };
  assert(G.Trade.friendLv(s, "nagasaki") === 2 && G.Trade.friendLv(s, "ningbo") === 0);
  assert(Math.abs(G.Trade.sellPrice(s, "nagasaki", "silk") - base * (1 + 2 * F.per)) < 1e-9);
  assert(G.Trade.estimate(s).goldPerSec > e0);
  let n = 0, up = null; s.friend = { nagasaki: F.at[2] - 1 };
  while (!up && n++ < 2000) { for (const e of G.Sim.tick(s, 0.5)) if (e.type === "trade" && e.entry.friendUp) up = e.entry; }
  assert(up && up.friendUp === 3 && G.State.deserialize(G.State.serialize(s)).friend.nagasaki >= F.at[2]);
});

test("원정 보급 통: 시간이 지나면 떠오르고, 배로 지나가면 노획물에 더해짐", () => {
  const s = G.State.create(0); s.exp = null; G.Exp.start(s, "pirate_sea");
  const X = s.exp, B = G.BAL.exp.barrel; X.p.hp = X.p.maxHp = 1e6;
  for (let i = 0; i < 30 * (B.every[0] + 0.5) && !X.barrels.length; i++) G.Exp.step(s, 1 / 30, {});
  assert(X.barrels.length >= 1, "spawn");
  const b = X.barrels[0], g0 = X.loot.gold, s0 = X.loot.supplies;
  X.p.x = b.x; X.p.y = b.y; X.p.vx = X.p.vy = 0;
  G.Exp.step(s, 1 / 30, {});
  assert(!X.barrels.includes(b) && X.loot.gold > g0 && X.loot.supplies === s0 + B.supplies && X.fx.some(f => f.type === "pickup"));
});

test("해적 도감: 돌격선을 처음 만나면 안내 한 번, 다음엔 없음", () => {
  const s = G.State.create(0); s.exp = null; G.Exp.start(s, "pirate_sea");
  G.Exp.spawn(s, "raider", 100, 100);
  assert(s.seen.raider && s.exp.fx.filter(f => f.type === "banner" && f.text.includes("돌격선")).length === 1);
  G.Exp.spawn(s, "raider", 200, 100);
  assert(s.exp.fx.filter(f => f.type === "banner" && f.text.includes("돌격선")).length === 1);
  assert(G.State.deserialize(G.State.serialize(s)).seen.raider === true);
});

test("칭호 보상: 처음 확인은 보상 없음, 오르면 한 번만 금화·물자", () => {
  const s = G.State.create(0);
  assert(G.Quest.titleCheck(s) === null && s.titleSeen === 0);
  s.stats.tradeProfit = 6000; const g0 = s.gold, s0 = s.supplies;
  const r = G.Quest.titleCheck(s);
  assert(r && r.ti === 1 && s.gold === g0 + r.reward.gold && s.supplies === s0 + 3 && r.reward.gold > 0);
  assert(G.Quest.titleCheck(s) === null);
});

test("계약 게시판: 의뢰가 붙고, 받으면 산지→계약 항구 항로로 배달해 보상", () => {
  const s = G.State.create(0); s.quest = 99;
  G.Trade.contractTick(s, G.BAL.contract.first + 1);
  assert(s.contracts.length === G.BAL.contract.offers, "offers");
  for (const c of s.contracts) assert(G.Trade.tag(c.from, c.good) === "cheap" && G.Trade.tag(c.port, c.good) !== "cheap" && c.gold > 0 && c.need > 0);
  assert(G.Trade.contractTake(s, 0).ok && s.contract && s.contracts.length === G.BAL.contract.offers - 1);
  assert(!G.Trade.contractTake(s, 0).ok, "하나만");
  const K = s.contract, R = G.Trade.contractRoute(s);
  assert(R && G.Routes.validRoute(R) && R.some((id, i) => id === K.from && R[(i + 1) % R.length] === K.port), "route");
  s.gold = 1e6; G.Sim.setRoute(s, R);
  const f0 = s.fame; let done = null;
  for (let i = 0; i < 4000 && !done; i++) for (const e of G.Sim.tick(s, 0.5)) if (e.type === "trade" && e.entry.contract) done = e.entry.contract;
  assert(done && !s.contract && s.fame === f0 + K.fame && s.stats.contracts === 1, "done");
  const s2 = G.State.deserialize(G.State.serialize(s)); assert(s2.fame === s.fame && s2.contracts.length === s.contracts.length);
});

test("계약 기한이 지나면 사라지고 벌금 없음, 위험 항로 계약은 위험도 제압 뒤에만", () => {
  const s = G.State.create(0); s.quest = 99;
  G.Trade.contractTick(s, G.BAL.contract.first + 1);
  assert(!s.contracts.some(c => c.risky));
  G.Trade.contractTake(s, 0); const g0 = s.gold;
  const ev = G.Trade.contractTick(s, s.contract.left + 1);
  assert(ev && ev.failed && !s.contract && s.gold === g0);
  s.zoneLv = { pirate_sea: G.BAL.contract.risky.minLv };
  G.Trade.contractTick(s, G.BAL.contract.refresh + 1);
  const r = s.contracts.find(c => c.risky); assert(r && r.fame === Math.min(3, r.k * 2));
});

test("계절: 여름엔 북쪽 구간이 빠르고 겨울엔 남쪽, 수확철 산지 값이 쌈", () => {
  G.Trade._noSeason = false;
  try {
    G.Trade._season = 1; // 여름
    assert(G.Trade.windMul("malacca", "nagasaki") === G.BAL.season.with && G.Trade.windMul("nagasaki", "malacca") === G.BAL.season.against);
    G.Trade._season = 3; // 겨울
    assert(G.Trade.windMul("nagasaki", "malacca") === G.BAL.season.with);
    const win = G.Trade.price("quanzhou", "porcelain");
    G.Trade._season = 1; const sum = G.Trade.price("quanzhou", "porcelain");
    G.Trade._season = 0; assert(G.Trade.windMul("malacca", "nagasaki") === 1 && G.Trade.price("nagasaki", "silk") === Math.round(20 * 1.6));
    assert(win < sum, win + " " + sum);
    const s = G.State.create(0); G.Trade._season = 1; const e1 = G.Trade.estimate(s); G.Trade._season = 2; const e3 = G.Trade.estimate(s);
    assert(e1.loopSec !== e3.loopSec || e1.goldPerSec !== e3.goldPerSec, "estimate depends on season");
  } finally { G.Trade._season = null; G.Trade._noSeason = true; }
});

test("간부: 주점 후보는 교역한 나라에서, 고용하면 효과·급여, 저장 유지", () => {
  const s = G.State.create(0); s.quest = 99;
  G.Officer.tick(s, G.BAL.officer.first + 1);
  assert(s.tavern.length === G.BAL.officer.candidates);
  const ns = G.Officer.nations(s);
  assert(!ns.includes("malay") && s.tavern.every(o => ns.includes(o.nation)), "nations " + ns);
  s.friend.malacca = 5; assert(G.Officer.nations(s).includes("malay"));
  const d0 = G.State.derived(s), e0 = G.Trade.estimate(s).goldPerSec;
  s.gold = 1e7;
  const o = { name: "테스트", nation: "ming", age: 20, st: { nav: 50, trade: 100, gun: 50 } }; s.tavern[0] = o;
  const r = G.Officer.hire(s, 0, "purser"); assert(r.ok && s.officers.purser === o && r.fee >= G.BAL.officer.minFee);
  const d1 = G.State.derived(s);
  assert(Math.abs(d1.tradeBonus - d0.tradeBonus - 0.5) < 1e-9, "bonus");
  assert(G.Officer.wage(s, 1000) === 80 && G.Officer.wage(s, -5) === 0);
  assert(G.Trade.estimate(s).goldPerSec > e0, "net gain");
  s.tavern[0] = { name: "나", nation: "malay", age: 30, st: { nav: 60, trade: 10, gun: 10 } }; G.Officer.hire(s, 0, "nav");
  assert(G.State.derived(s).daysPerSec > d1.daysPerSec * 1.1);
  G.Officer.tick(s, 3600); assert(s.officers.nav.st.nav > 60.9);
  const s2 = G.State.deserialize(G.State.serialize(s));
  assert(s2.officers.purser.name === "테스트" && s2.officers.nav && s2.officers.gunner === null);
  G.Officer.fire(s, "purser"); assert(!s.officers.purser);
});

test('주간 랭킹 점수: 계약·제압이 쌓이고 월요일(한국 시간)에 초기화', () => {
  const s = G.State.create(0);
  const mon = Date.UTC(2026, 11, 6, 15, 0, 0); // 2026-12-07(월) 0시 KST
  assert(G.Rank.weekKey(mon) === G.Rank.weekKey(mon - 1) + 1, '월요일 0시에 주가 바뀜');
  G.Rank.addTrade(s, 1234.7, mon + 1000); G.Rank.addClear(s, 7, mon + 2000); G.Rank.addClear(s, 5, mon + 3000);
  let r = G.Rank.scores(s, mon + 4000);
  assert(r.trade === 1234 && r.battle === 7002, JSON.stringify(r));
  const t = G.State.deserialize(G.State.serialize(s)); assert(t.week && t.week.trade === 1234, '저장·불러오기');
  r = G.Rank.scores(s, mon + 7 * 86400e3);
  assert(r.trade === 0 && r.battle === 0, '다음 주 초기화');
});

test('수리공: 맞으면 파손 자국, 잠시 뒤 능력치만큼 수리하고 자국이 줄어듦', () => {
  const s = G.State.create(0); s.ship.hull = 5;
  s.officers = { carpenter: { name: '목수', nation: 'ming', age: 30, st: { nav: 30, trade: 30, gun: 30, fix: 100 } } };
  assert(Math.abs(G.State.derived(s).repair - 0.012) < 1e-9, 'repair');
  G.Exp.start(s, G.DATA.zones[0].id, 1); const P = s.exp.p; s.exp.nextWave = 999;
  for (let i = 0; i < 6; i++) { P.hp -= P.maxHp * 0.08; G.Exp.scar(s, P, G.BAL.exp.shipR, P.x + 5, P.y); }
  P.fixWait = G.BAL.exp.repairDelay;
  const hp0 = P.hp, n0 = P.scars.length; assert(n0 > 0 && n0 <= G.BAL.exp.scars, 'scars ' + n0);
  G.Exp.step(s, 1); assert(P.hp <= hp0 + 1e-6, '대기 중엔 수리 안 함');
  for (let i = 0; i < 40; i++) G.Exp.step(s, 0.1);
  assert(P.hp > hp0 + P.maxHp * 0.02 && P.fixed > 0, 'repaired ' + (P.hp - hp0));
  assert(P.scars.length <= n0, 'scars shrink');
  const o = G.Officer.clean({ name: 'x', nation: 'ming', age: 20, st: { nav: 10, trade: 10, gun: 10 } }); assert(o.st.fix === 30, '옛 저장 간부는 수리 30');
});

test('선원: 주점에서 고용 → 내 선원 → 직책 배치·교체·내리기, 유료 다시 둘러보기, 나이·은퇴', () => {
  const s = G.State.create(0); s.quest = 9; s.gold = 1e7;
  G.Officer.tick(s, G.BAL.officer.first + 1);
  const o = s.tavern[0]; assert(o.look && o.grade >= 0, 'look·grade');
  let r = G.Officer.hire(s, 0); assert(r.ok && s.roster[0] === o, 'hire → roster');
  r = G.Officer.assign(s, 0, 'carpenter'); assert(r.ok && s.officers.carpenter === o && s.roster.length === 0, 'assign');
  G.Officer.hire(s, 0); G.Officer.assign(s, 0, 'carpenter'); assert(s.roster[0] === o, '교체되면 내 선원으로');
  const c0 = G.Officer.rollCost(s), g0 = s.gold; r = G.Officer.reroll(s);
  assert(r.ok && s.gold === g0 - c0 && G.Officer.rollCost(s) > c0 && s.tavern.length === G.BAL.officer.candidates, 'reroll');
  expeditionFixture = G.State.serialize(s);
  const t = G.State.deserialize(expeditionFixture); assert(t.roster.length === 1 && t.officers.carpenter && t.officers.carpenter.look, '저장');
  const O = G.BAL.officer; s.officers.carpenter.age = O.retire - 1; s.roster[0].age = 30;
  const out = G.Officer.tick(s, O.hoursPerYear * 3600 + 1);
  assert(out.length === 1 && !s.officers.carpenter && s.roster[0].age === 31, '은퇴·나이');
});

test('집중 포격: 화면 왼쪽 탭으로 장전된 좌현을 즉시 발사하고 재장전 시간이 1.5배가 된다', () => {
  const s = G.State.deserialize(expeditionFixture);
  s.exp = null;
  const X = G.Exp.start(s, G.DATA.zones[0].id, 1), P = X.p;
  X.reefs = []; X.currents = []; X.swells = [];
  P.ang = -Math.PI / 2;
  P.cdL = P.cdR = 0;
  G.Exp.spawn(s, 'sloop', P.x - G.BAL.exp.cannon.range / 2, P.y);
  G.Exp.step(s, 1 / 60, { focusL: true });
  assert(Math.abs(P.cdL - P.reload * 1.5) < 1e-6, '좌현 재장전 1.5배');
  assert(P.cdR === 0, '우현은 장전 완료 상태 유지');
});

test('소문 판매: 남은 우대 수량까지만 배율 적용', () => {
  const s = G.State.create(0), port = s.voyage.route[1], good = G.DATA.goods[0].id;
  const normal = G.Trade.sellPrice(s, port, good);
  const expected = Math.round(3 * normal * 1.5 + 5 * normal);
  s.news = { port, good, mul: 1.5, left: 60, dur: 60, cap: 3 };
  s.voyage.cargo = { good, qty: 8, cost: expected };
  const entry = G.Trade.settle(s, port, null);
  assert(entry.sold.revenue === expected, '우대 3개와 일반가 5개로 정산');
  assert(s.news.cap === 0 && G.Trade.newsMul(s, port, good) === 1, '우대 수량 소진');
});

test('소문 우회: 항해 중 예약해 한 번 들른 뒤 원래 항로로 복귀', () => {
  const s = G.State.create(0);
  G.Routes.sync(s);
  const ports = G.Routes.openPorts().map(p => p.id);
  const route = ports.slice(0, 3), rumor = ports[3];
  assert(G.Sim.setRoute(s, route));
  const B = G.BAL.voyage;
  G.Sim.tick(s, B.dockSec + 0.01);
  assert(s.voyage.sailing && G.Sim.nextStop(s) === route[1]);
  assert(G.Sim.setDetour(s, rumor));
  assert(G.Sim.nextStop(s) === route[1], '이미 출항한 구간은 마저 항해');
  const days = G.Routes.path(route[1], rumor).days + G.Routes.path(rumor, route[2]).days;
  const dps = G.State.derived(s).daysPerSec;
  const duration = (s.voyage.path.days - s.voyage.prog) / (dps * s.voyage.wind)
    + days / dps + 2 * B.dockSec + 0.001;
  const stops = G.Sim.tick(s, duration).filter(e => e.type === 'trade').map(e => e.port);
  assert(stops.join() === [route[1], rumor, route[2]].join(), '현재 구간 완료 → 소문 항구 정산 → 원래 다음 항구');
  assert(s.voyage.route.join() === route.join() && s.voyage.leg === 2);
  assert(s.voyage.detour === null && G.Sim.nextStop(s) === route[0]);
});

test('항로 위협도는 항구 구역과 해적 해역을 반영하고 소탕 중에는 1 감소한다', () => {
  const R = G.Routes, z = G.DATA.zones[0];
  const lane = G.DATA.lanes.find(l => Math.max(G.DATA.portById[l.a].area || 1, G.DATA.portById[l.b].area || 1) > 1);
  const area = Math.max(G.DATA.portById[lane.a].area || 1, G.DATA.portById[lane.b].area || 1);
  const far = { ...lane, pts: [{ x: z.x + 0.5, y: z.y }, { x: z.x + 0.6, y: z.y }] };
  const near = { ...lane, pts: [{ x: z.x - 0.3, y: z.y }, { x: z.x + 0.3, y: z.y }] };
  const s = { clear: { [R.laneKey(lane)]: 3 } };
  assert(R.threat(far) === area - 1);
  assert(R.threat(near) === Math.min(3, area));
  assert(R.threat(near, s) === R.threat(near) - 1);
  assert(R.threat(lane.a, lane.b, s) === R.threat(lane, s) && R.threat(lane, s) === R.threat(lane) - 1);
});

test('자동 통과는 호위비를 내고 잠깐 지연되며 화물을 보존한다', () => {
  const P = G.BAL.pirate, chance = P.chance, oldArea = G.Routes.maxArea;
  try {
    G.Routes.maxArea = 1;
    const s = G.State.create(0), V = s.voyage;
    s.settings.pirateMode = 'auto';
    s.gold = 100000;
    const cargo = V.cargo, gold = s.gold;
    const fee = Math.max(0, G.Trade.estimate(s).goldPerSec * P.feeSec);
    P.chance = [1, 1, 1, 1];
    const events = G.Sim.tick(s, V.dock);
    assert(fee > 0 && Math.abs(s.gold - (gold - fee)) < 1e-8);
    assert(events.filter(e => e.type === 'pirate' && e.port === V.route[0] && e.fee === fee).length === 1);
    assert(V.pirate === null && V.pirateDelay === P.delaySec && V.cargo === cargo);
    G.Sim.tick(s, P.delaySec - 1);
    assert(V.prog === 0 && V.pirateDelay === 1 && V.cargo === cargo);
  } finally { P.chance = chance; G.Routes.maxArea = oldArea; }
});

test('오프라인 일괄 진행은 알림 설정에서도 같은 비용과 지연을 적용한다', () => {
  const P = G.BAL.pirate, chance = P.chance, oldArea = G.Routes.maxArea;
  try {
    G.Routes.maxArea = 1;
    const s = G.State.create(0), V = s.voyage;
    const sec = G.BAL.offline.minSec;
    V.dock = sec;
    s.gold = 100000;
    const gold = s.gold, cargo = V.cargo;
    const fee = Math.max(0, G.Trade.estimate(s).goldPerSec * P.feeSec);
    P.chance = [1, 1, 1, 1];
    const result = G.Sim.applyOffline(s, sec);
    assert(s.settings.pirateMode === 'alert' && result && fee > 0);
    assert(Math.abs(result.gold + fee) < 1e-8);
    assert(V.sailing && V.pirate === null && V.pirateDelay === P.delaySec && V.cargo === cargo);
    assert(s.log[0].type === 'pirate' && s.log[0].fee === fee);
  } finally { P.chance = chance; G.Routes.maxArea = oldArea; }
});

test('settings.scene 저장과 이전 저장 호환', () => {
  const s = G.State.create(0);
  assert(s.settings.scene === 'sail');
  for (const scene of ['map', 'sail', 'invalid', null, 1, undefined]) {
    const expected = scene === 'map' ? 'map' : 'sail';
    s.settings.scene = scene;
    const saved = G.State.serialize(s);
    assert(JSON.parse(saved).settings.scene === expected);
    assert(G.State.deserialize(saved).settings.scene === expected);
    assert(G.State.deserialize(JSON.stringify(s)).settings.scene === expected);
  }
});

test('정보 창 설정은 불리언만 유지하고 기본값은 true', () => {
  const s = G.State.create(Date.now());
  assert(s.settings.sheetOpen === true);
  for (const [value, expected] of [[false, false], [true, true], ['false', true], [0, true], [null, true], [undefined, true], [{}, true]]) {
    s.settings.sheetOpen = value;
    const saved = G.State.serialize(s);
    assert(JSON.parse(saved).settings.sheetOpen === expected);
    assert(G.State.deserialize(saved).settings.sheetOpen === expected);
    assert(G.State.deserialize(JSON.stringify(s)).settings.sheetOpen === expected);
  }
});

function marketTest(name, fn) {
  test(name, () => {
    const M = G.Market, T = G.Trade, V = G.BAL.voyage;
    const oldNow = M.now, oldSeason = T._noSeason, oldChance = V.encounterChance;
    const area = G.Routes.maxArea;
    let now = 1800e3 * 100;
    M.now = () => now;
    T._noSeason = true;
    V.encounterChance = 0;
    const create = () => G.State.create(now, { manual: true });
    try { fn({ M, create, advance: sec => { now += sec * 1000; } }); }
    finally { M.now = oldNow; T._noSeason = oldSeason; V.encounterChance = oldChance; G.Routes.maxArea = area; }
  });
}

marketTest('수동 해적 조우: 저장과 시간 경과 뒤에도 선택까지 대기하고 통행료는 한 번만 낸다', ({ M, create }) => {
  let s = create();
  s.voyage.port = 'quanzhou';
  s.seed = 8;
  assert(M.buy(s, 'quanzhou', 'porcelain', 1).ok);
  assert(M.estimateTrip(s, 'malacca').risk > 0 && M.sail(s, 'malacca').ok);
  const fee = s.voyage.pirate?.fee, gold = s.gold;
  assert(fee > 0);
  s = G.State.deserialize(G.State.serialize(s));
  G.Sim.tick(s, 120);
  assert(s.voyage.pirate && s.voyage.prog === 0 && s.gold === gold);
  const paid = G.Sim.passPirate(s);
  assert(paid.fee === fee && s.voyage.tripCost === fee && s.gold === gold - fee);
  assert(G.Sim.passPirate(s) === null);
  G.Sim.tick(s, 120);
  assert(s.voyage.docked && s.voyage.lastTrip.cost === fee && s.hold.porcelain.qty === 1);
});

marketTest('수동 교역: 가중평균 원가와 부분 매도 손익', ({ M, create }) => {
  const s = create();
  const a = M.buy(s, 'ningbo', 'silk', 3), b = M.buy(s, 'ningbo', 'silk', 2);
  assert(a.ok && b.ok && M.holdUsed(s) === 5 && M.holdFree(s) === 0);
  const cost = (a.total + b.total) * 2 / 5;
  assert(M.sail(s, 'nagasaki').ok);
  G.Sim.tick(s, 100);
  const before = s.gold, sold = M.sell(s, 'nagasaki', 'silk', 2);
  assert(sold.ok && sold.profit === G.Trade.netProfit(s, sold.total, cost));
  assert(s.gold === Math.round(before + Math.round(cost + sold.profit)));
  assert(s.hold.silk.qty === 3 && Math.abs(s.hold.silk.cost - (a.total + b.total - cost)) < 1e-9);
  assert(s.stats.tradeProfit === sold.profit && s.tutorial.step === 3);
});

marketTest('수동 교역: 동일 시각 분할 매입과 매도 합계', ({ M, create, advance }) => {
  const bulk = create(), split = create();
  for (const s of [bulk, split]) { s.ship.hold = 20; s.gold = 2000; }
  const whole = M.buy(bulk, 'ningbo', 'silk', 24);
  const first = M.buy(split, 'ningbo', 'silk', 9);
  const last = M.buy(split, 'ningbo', 'silk', 15);
  assert(whole.ok && first.ok && last.ok && whole.total === first.total + last.total);
  const peak = M.quote(bulk, 'ningbo', 'silk', 'buy', 1);
  advance(1800);
  const recovered = M.quote(bulk, 'ningbo', 'silk', 'buy', 1);
  assert(recovered.stock === 22 && Math.abs((recovered.unit - 12) / (peak.unit - 12) - 0.75) < 1e-9);
  for (const s of [bulk, split]) {
    assert(M.sail(s, 'nagasaki').ok);
    G.Sim.tick(s, 100);
    s.friend.nagasaki = 145;
    s.news = { port: 'nagasaki', good: 'silk', cap: 7, mul: 1.5, left: 180 };
  }
  const sale = M.sell(bulk, 'nagasaki', 'silk', 24);
  const saleA = M.sell(split, 'nagasaki', 'silk', 9), saleB = M.sell(split, 'nagasaki', 'silk', 15);
  assert(sale.ok && saleA.ok && saleB.ok && sale.total === saleA.total + saleB.total);
});

marketTest('관측 장부: 시작 항구와 가까운 두 항구, 1800초 경계', ({ M, create, advance }) => {
  const s = create();
  assert(Object.keys(s.ledger).length === 3 && M.seenInfo(s, 'malacca').unknown);
  const legacy = JSON.parse(G.State.serialize(s));
  legacy.seen = { ...legacy.ledger, raider: true };
  delete legacy.ledger;
  const migrated = G.State.deserialize(JSON.stringify(legacy));
  assert(migrated.seen.raider && !migrated.seen.ningbo && Object.keys(migrated.ledger).length === 3);
  assert(M.buy(s, 'ningbo', 'silk', 5).ok);
  const near = M.estimateTrip(s, 'quanzhou'), far = M.estimateTrip(s, 'nagasaki');
  assert(near.sec < far.sec && near.profit > 0 && far.profit > near.profit);
  advance(1799);
  assert(M.seenInfo(s, 'ningbo').ageSec === 1799 && !M.seenInfo(s, 'ningbo').stale);
  advance(1);
  assert(M.seenInfo(s, 'ningbo').stale);
  assert(M.buy(s, 'ningbo', 'silk', 1).reason === 'insufficient-quantity');
  assert(M.seenInfo(s, 'nagasaki').stale);
});

marketTest('흥정: 수락·체결·역제안·거절·항구별 구간 제한', ({ M, create, advance }) => {
  const s = create();
  s.ship.hold = 20;
  s.gold = 10000;
  const ask = pct => M.haggle(s, 'ningbo', 'silver', 'buy', 10, pct);
  const accepted = ask(4);
  assert(accepted.result === 'accept' && accepted.quote.total === Math.floor(accepted.quote.baseTotal * 0.96));
  assert(ask(2).reason === 'cooldown');
  assert(M.buy(s, 'ningbo', 'silver', 10, accepted.pct).ok && s.rep.ningbo === 52);
  advance(1800);
  const counter = ask(6);
  assert(counter.result === 'counter' && counter.pct === 2);
  assert(M.buy(s, 'ningbo', 'silver', 10, counter.pct).ok && s.rep.ningbo === 54);
  advance(1800);
  assert(ask(8).reason === 'over-limit' && s.rep.ningbo === 49);
  assert(ask(4).reason === 'cooldown' && M.buy(s, 'ningbo', 'silver', 1).ok);
  advance(1800);
  s.rep.ningbo = 29;
  const zero = ask(4);
  assert(zero.result === 'counter' && zero.pct === 0);
  assert(M.buy(s, 'ningbo', 'silver', 10, zero.quote).ok && s.rep.ningbo === 31);
  advance(1800);
  assert(ask(2).result === 'accept' && M.buy(s, 'ningbo', 'silver', 10, 2).ok && s.rep.ningbo === 31);
});

marketTest('흥정: 가격 변경 때 재확정, 30초 만료', ({ M, create, advance }) => {
  const s = create();
  s.ship.hold = 20;
  s.gold = 10000;
  const ask = () => M.haggle(s, 'ningbo', 'silver', 'buy', 10, 4);
  assert(ask().result === 'accept');
  assert(M.buy(s, 'ningbo', 'silver', 1).ok);
  const unchanged = s.gold;
  const next = M.buy(s, 'ningbo', 'silver', 10, 4);
  assert(next.reason === 'requote' && next.quote.pct === 4 && s.gold === unchanged);
  assert(M.buy(s, 'ningbo', 'silver', 10, next.quote).ok);
  advance(1800);
  assert(ask().result === 'accept');
  advance(30);
  assert(M.buy(s, 'ningbo', 'silver', 10, 4).reason === 'invalid-offer');
});

marketTest('희귀 시장: 저장·로드와 시드로 같은 구간 배율 재현', ({ M, create, advance }) => {
  const s = create(), same = create();
  s.zoneLv.pirate_sea = 3;
  assert(M.buy(s, 'ningbo', 'silver', 1).ok);
  const preview = M.estimateTrip(s, 'guangzhou');
  assert(preview.profit === null && preview.scenarioBasis === 'silver-base');
  assert(preview.scenarios.map(x => x.probability).join() === '0.3,0.45,0.25');
  assert(preview.scenarios.every((x, i, list) => !i || x.profit > list[i - 1].profit));
  assert(!s.rare['guangzhou.silver'] && M.seenInfo(s, 'guangzhou').unknown);
  s.news = { port: 'guangzhou', good: 'silver', cap: 1, mul: 1.5, left: preview.sec + 10 };
  const revealed = M.estimateTrip(s, 'guangzhou');
  assert(revealed.rareNews.good === 'silver' && revealed.profit > 0 && !revealed.scenarios.length);
  s.news.left = 1;
  assert(M.estimateTrip(s, 'guangzhou').scenarios.length === 3);
  s.news = null;
  const mul = state => M.quote(state, 'guangzhou', 'silver', 'sell', 1).rareMul;
  const first = mul(s);
  assert([0.65, 1.15, 1.75].includes(first) && mul(same) === first);
  const loaded = G.State.deserialize(G.State.serialize(s));
  assert(loaded && mul(loaded) === first && loaded.rare['guangzhou.silver'].slot === 100);
  advance(1800);
  assert(mul(s) === mul(loaded) && s.rare['guangzhou.silver'].slot === 101);
});

marketTest('저장 마이그레이션: 자동 화물 이동과 시장 데이터 검증', ({ M }) => {
  const legacy = G.State.create(0, { manual: false });
  delete legacy.settings.manual;
  delete legacy.hold;
  legacy.voyage.cargo = { good: 'cotton', qty: 2, cost: 14 };
  legacy.rep = { ningbo: 400, nagasaki: '20' };
  legacy.tutorial = { step: -8, skip: 'yes' };
  const s = G.State.deserialize(JSON.stringify(legacy));
  assert(s && s.settings.manual && s.voyage.docked && s.voyage.cargo === null);
  assert(s.hold.cotton.qty === 2 && s.hold.cotton.cost === 14 && M.holdUsed(s) === 4);
  assert(s.rep.ningbo === 100 && s.rep.nagasaki === 50 && s.tutorial.step === 0 && !s.tutorial.skip);
  const again = G.State.deserialize(G.State.serialize(s));
  assert(again && again.hold.cotton.qty === 2 && again.voyage.docked && !M.seenInfo(again, 'ningbo').unknown);
  const automatic = G.State.deserialize(G.State.serialize(G.State.create(0, { manual: false })));
  assert(automatic && automatic.settings.manual === false && automatic.voyage.cargo);
});

marketTest('수동 항해: 정박 대기, 명시 출항과 오프라인 입항', ({ M, create, advance }) => {
  const s = create();
  assert(s.voyage.docked && M.buy(s, 'ningbo', 'silk', 2).ok);
  const gold = s.gold;
  G.Sim.tick(s, 500);
  assert(s.voyage.docked && !s.voyage.sailing && s.gold === gold);
  assert(M.sail(s, 'nagasaki').ok && s.voyage.sailing && !s.voyage.docked && s.tutorial.step === 2);
  assert(!M.sail(s, 'quanzhou').ok && !M.sell(s, 'ningbo', 'silk', 1).ok);
  advance(100);
  const report = G.Sim.applyOffline(s, 100);
  assert(report.loops === 0 && report.gold === 0 && s.gold === gold && s.hold.silk.qty === 2);
  assert(s.voyage.docked && !s.voyage.sailing && G.Sim.dockPort(s) === 'nagasaki');
  assert(!M.seenInfo(s, 'nagasaki').unknown && M.sail(s, 'quanzhou').ok);
});

marketTest('갑판 낚시: 짧은 항차의 입항 경계, 저장 복구, 재시도와 위험 항로', ({ M, create, advance }) => {
  const s = create();
  const V = s.voyage;
  assert(!G.Sim.fish(s).ok);
  assert(M.sail(s, 'nagasaki').ok);
  V.pirate = { fighting: false };
  assert(!G.Sim.fish(s).ok);
  V.pirate = null;
  V.pirateDelay = 1;
  assert(!G.Sim.fish(s).ok);
  G.Sim.tick(s, 1);
  const dps = G.State.derived(s).daysPerSec * V.wind;
  G.Sim.tick(s, (V.path.days - V.prog) / dps - 0.5);
  const before = JSON.stringify([s.gold, s.supplies, s.hold, s.seed, V.prog]);
  assert(G.Sim.fish(s).ok);
  assert(JSON.stringify([s.gold, s.supplies, s.hold, s.seed, V.prog]) === before);
  assert(!G.Sim.fish(s).ok);
  const loaded = G.State.deserialize(G.State.serialize(s));
  assert(!G.Sim.fish(loaded).ok);
  const offline = G.State.deserialize(G.State.serialize(s));
  advance(1);
  assert(G.Sim.applyOffline(offline, 1).fished && offline.voyage.docked);
  for (const state of [s, loaded]) {
    assert(!G.Sim.tick(state, 0.25).some(e => e.type === 'fish'));
    const events = G.Sim.tick(state, 0.5);
    assert(events.filter(e => e.type === 'fish').length === 1 && events.some(e => e.type === 'trade'));
    assert(state.voyage.docked && !G.Sim.fish(state).ok);
    assert(!G.Sim.tick(state, 10).some(e => e.type === 'fish'));
  }
  assert(M.sail(s, 'ningbo').ok && G.Sim.fish(s).ok);
  assert(G.Sim.tick(s, 2.1).filter(e => e.type === 'fish').length === 1 && V.sailing);
  assert(!G.Sim.fish(s).ok);
  const risky = create();
  risky.voyage.port = 'quanzhou';
  assert(M.estimateTrip(risky, 'malacca').risk > 0);
  assert(M.sail(risky, 'malacca').ok);
  risky.voyage.pirate = null;
  assert(!G.Sim.fish(risky).ok);
});

const fleetKey = 'ningbo.nagasaki.silk';
const fleetOrder = { key: fleetKey, qty: 2, maxBuy: 20, minSell: 20 };

function fleetFixture(s) {
  s.gold = 2000;
  s.fame = 12;
  assert(G.Fleet.purchase(s) && G.Fleet.purchase(s));
  G.Fleet.record(s, 'ningbo', 'nagasaki', 'silk');
  return s.fleet[0];
}

marketTest('상인 신문: 매입·매도 수량 한도, 체결가, 만료 및 다음 호 저장', ({ M, create }) => {
  let s = create();
  s.gold = 5000;
  s.ship.hold = 12;
  s.newsNext = { port: 'nagasaki', good: 'silk' };
  const T = G.Trade, N = G.BAL.news;
  G.Routes.sync(s);
  G.Sim.tick(s, N.first, true);
  const { port, good } = s.supplyNews;
  assert(port !== s.news.port && good !== s.news.good);
  s.voyage.port = port;
  const plain = G.State.deserialize(G.State.serialize(s));
  plain.supplyNews = null;
  const quote = M.quote(s, port, good, 'buy', 3);
  assert(quote.total < M.quote(plain, port, good, 'buy', 3).total);
  assert(M.buy(s, port, good, 3).total === quote.total);
  s = G.State.deserialize(G.State.serialize(s));
  assert(s.supplyNews.cap === N.units - 3 && s.supplyNews.left === N.dur && s.news.cap === N.units);
  const remainder = s.supplyNews.cap;
  const expired = G.State.deserialize(G.State.serialize(s));
  T.newsTick(expired, N.dur);
  assert(M.quote(expired, port, good, 'buy', 3).total > M.quote(s, port, good, 'buy', 3).total);
  const mixed = M.quote(s, port, good, 'buy', remainder + 1);
  assert(M.buy(s, port, good, remainder + 1).total === mixed.total && s.supplyNews.cap === 0);

  s.voyage.port = 'nagasaki';
  s.hold.silk = { qty: 10, cost: 120 };
  const sale = M.quote(s, 'nagasaki', 'silk', 'sell', 3);
  const sold = M.sell(s, 'nagasaki', 'silk', 3);
  assert(sold.ok && sold.total === sale.total && s.news.cap === N.units - 3);
  s = G.State.deserialize(G.State.serialize(s));
  assert(s.news.cap === N.units - 3 && s.supplyNews.cap === 0);
  assert(T.newsQty(s, port, good, 1) === 0 && T.newsQty(s, 'nagasaki', 'silk', 1, 'buy') === 0);
  const next = { ...s.newsNext }, untilNext = s.newsIn;
  G.Sim.tick(s, N.dur, true);
  assert(!s.news && !s.supplyNews);
  const after = M.quote(s, 'nagasaki', 'silk', 'sell', 3);
  assert(after.total < sale.total && M.sell(s, 'nagasaki', 'silk', 3).total === after.total);
  s = G.State.deserialize(G.State.serialize(s));
  assert(JSON.stringify(s.newsNext) === JSON.stringify(next) && Math.abs(s.newsIn - (untilNext - N.dur)) < 1e-7);
  T.newsTick(s, s.newsIn);
  assert(s.news.port === next.port && s.news.good === next.good && s.supplyNews.cap === N.units);
});

marketTest('상인 신문: 오프라인 시간 상한 너머까지 다음 호와 가격 일치', ({ create, advance }) => {
  const offline = create(), live = create(), sec = 12 * 3600;
  const snap = s => [s.news, s.supplyNews, s.newsNext, s.newsIn];
  advance(sec);
  assert(G.Sim.applyOffline(offline, sec, true).capped);
  G.Sim.tick(live, sec, true);
  const [demand, supply, next, countdown] = snap(live);
  assert(Math.abs(offline.newsIn - countdown) < 1e-7);
  for (const [a, b] of [[offline.news, demand], [offline.supplyNews, supply], [offline.newsNext, next]]) {
    assert(!!a === !!b);
    if (a) assert(a.port === b.port && a.good === b.good && a.mul === b.mul && a.cap === b.cap
      && Math.abs((a.left ?? 0) - (b.left ?? 0)) < 1e-7);
  }
});

marketTest('계절 항해: 태풍 출항 시간 고정, 다음 계절 예보 및 도착 만료 경계', ({ M, create, advance }) => {
  const T = G.Trade, seasonMs = G.BAL.season.hours * 3600e3;
  T._noSeason = false;
  const autumn = (Math.floor(M.now() / (seasonMs * 4)) * 4 + 6) * seasonMs;
  advance((autumn - M.now()) / 1000 - 2);
  const s = create();
  assert(M.buy(s, 'ningbo', 'silk', 2).ok);
  const p = M.passage(s, 'nagasaki');
  assert(p.effects.some(fx => fx.cause === '태풍철') && p.sec > p.forecastSec);
  assert(M.estimateTrip(s, 'nagasaki').sec === p.sec);
  s.news = { port: 'nagasaki', good: 'silk', cap: 8, mul: 1.15, left: p.sec };
  const after = M.estimateTrip(s, 'nagasaki').profit;
  s.news.left += 1;
  assert(M.estimateTrip(s, 'nagasaki').profit > after);
  assert(M.sail(s, 'nagasaki').ok && M.passage(s, 'nagasaki').sec === p.sec);
  const loaded = G.State.deserialize(G.State.serialize(s));
  advance(p.sec - 0.25);
  G.Sim.tick(loaded, p.sec - 0.25, true);
  assert(loaded.voyage.sailing && M.passage(loaded).effects.some(fx => fx.cause === '태풍철'));
  advance(0.25);
  G.Sim.tick(loaded, 0.25, true);
  assert(loaded.voyage.docked && loaded.voyage.port === 'nagasaki' && loaded.news.left > 0);
  const sale = M.quote(loaded, 'nagasaki', 'silk', 'sell', 2);
  assert(M.sell(loaded, 'nagasaki', 'silk', 2).total === sale.total && loaded.news.cap === 6);
});

marketTest('위임 주문: 수량·운용금·안전 항로 및 매입/매도 제한', ({ M, create, advance }) => {
  let s = create();
  let ship = fleetFixture(s);
  const F = G.Fleet, at = M.now(), initial = s.gold;
  assert(!F.register(s, 2, { ...fleetOrder, qty: 3 }, null, 60));
  assert(!F.register(s, 2, fleetOrder, null, 61));
  s.zoneLv.pirate_sea = 3;
  assert(!F.eligible(s, { from: 'quanzhou', to: 'malacca', good: 'porcelain' }));
  assert(s.gold === initial && F.register(s, 2, { ...fleetOrder, maxBuy: 1, minSell: 999 }, null, 60));
  assert(!F.register(s, 3, fleetOrder, null, 60) && !F.fund(s, 2, 1));
  G.Sim.tick(s, 0, false, 'live', at);
  assert(ship.phase === 'buy' && ship.reason === 'buy-price' && ship.next === at + F.retryMs);
  assert(F.update(s, 2, { ...fleetOrder, minSell: 999 }, null));
  advance(599);
  G.Sim.tick(s, 599);
  assert(!ship.hold.silk);
  advance(1);
  G.Sim.tick(s, 1);
  assert(ship.hold.silk.qty === 2);
  const arrival = ship.next;
  advance(100);
  G.Sim.tick(s, 100);
  assert(ship.phase === 'sell' && ship.reason === 'sell-price' && ship.next === arrival + F.retryMs && ship.count === 0);
  assert(F.requestStop(s, 2));
  s = G.State.deserialize(G.State.serialize(s));
  ship = s.fleet[0];
  assert(ship.hold.silk.qty === 2 && ship.stop && ship.orders && s.fleet.length === 2);
  assert(F.update(s, 2, fleetOrder, null));
  advance(600);
  G.Sim.tick(s, 600);
  assert(!ship.orders && !ship.hold.silk && ship.count === 1 && s.gold > initial);
  assert(!F.register(s, 3, fleetOrder, null, 60), 'changing ships cannot reset the cooldown');
});

marketTest('위임 오프라인: 8시간 대 수동 왕복, 단일 정산 및 저장 후 중복 방지', ({ M, create, advance }) => {
  const s = create(), manual = create();
  const ship = fleetFixture(s);
  fleetFixture(manual);
  assert(G.Fleet.register(s, 2, fleetOrder, null, 60));
  assert(M.buy(manual, 'ningbo', 'silk', 5).ok && M.sail(manual, 'nagasaki').ok);
  G.Sim.tick(manual, 100);
  const sale = M.sell(manual, 'nagasaki', 'silk', 5);
  assert(sale.ok && M.sail(manual, 'ningbo').ok);
  G.Sim.tick(manual, 100);
  assert(manual.voyage.port === 'ningbo');
  advance(8 * 3600);
  const eight = G.Sim.applyOffline(s, 8 * 3600, true);
  assert(eight.sec === 8 * 3600 && eight.fleet.count === 1 && !ship.orders && s.fleetCooldown === 0);
  const { net, fee, bought, sold, cost } = ship.last;
  assert(net > 0 && net < sale.profit * 0.5 && fee === 0.20 * (sold - bought - cost));
  assert(Math.abs(eight.gold - (60 + net)) < 1e-9);
  const saved = G.State.deserialize(G.State.serialize(s));
  assert(saved.fleet[0].last.good === 'silk' && saved.fleet[0].last.net === net);
  assert(G.Sim.applyOffline(saved, 8 * 3600, true) === null && saved.gold === s.gold);
  const forward = M.now();
  const rollback = forward - 3600e3;
  assert(G.Sim.elapsed(saved, rollback) === 0);
  saved.savedAt = rollback; // a new local save while the device clock is behind
  const reloaded = G.State.deserialize(G.State.serialize(saved));
  assert(G.Sim.elapsed(reloaded, forward) === 0 && G.Sim.elapsed(reloaded, forward + 1000) === 1);
  assert(G.Sim.applyOffline(reloaded, 8 * 3600, true) === null);
  console.log(`       sample: 8h fleet ${net}G; manual round trip ${sale.profit}G`);
});

marketTest('위임 이전 저장: 운용금·선박·운송 중 화물을 보존해 현재 왕복 정산', ({ create, advance }) => {
  const s = create();
  const ship = fleetFixture(s);
  assert(G.Fleet.register(s, 2, fleetOrder, null, 60));
  G.Sim.tick(s, 0);
  const old = JSON.parse(G.State.serialize(s));
  delete old.fleetCooldown;
  delete old.fleet[0].limited;
  old.fleet[0].orders[0].qty = 5;
  const loaded = G.State.deserialize(JSON.stringify(old)), migrated = loaded.fleet[0];
  assert(loaded.fleet.length === 2 && migrated.hold.silk.qty === 2 && migrated.gold === ship.gold);
  advance(120);
  G.Sim.tick(loaded, 120);
  assert(migrated.count === 1 && !migrated.orders && loaded.gold > s.gold);
});

marketTest('품목 확대: 신규 기준가·무게, 공급 유형, 희귀 지정 구매처 데이터', ({ M, create }) => {
  const s = create();
  const goods = G.DATA.goods.filter(g => g.expansion);
  assert(G.DATA.goods.length >= 120 && G.DATA.goods.length <= 150);
  assert(new Set(G.DATA.goods.map(g => g.id)).size === G.DATA.goods.length);
  const prices = { tea: 10, silk_robe: 30, lacquer: 26, kosode: 30, katana: 35, ramie: 12,
    ginseng: 42, sulfur: 10, ryukyu_lacquer: 28, sappanwood: 12, embroidered_cover: 29, beeswax: 10,
    deerskin: 18, camphor: 36, painted_cotton: 20, nutmeg: 38, benzoin: 22, sapphire: 68 };
  for (const [id, price] of Object.entries(prices)) {
    const g = G.DATA.goodById[id];
    assert(g.expansion && g.base === price && g.w === (['sappanwood', 'deerskin'].includes(id) ? 2 : 1));
  }
  for (const g of goods) {
    assert(g.name && !g.name.includes('?') && G.DATA.ports.some(p => M.supply(p.id, g.id)));
  }
  for (const p of G.DATA.ports) {
    for (const [good, type] of Object.entries(p.supply)) {
      assert(p.shops.some(shop => shop.id === G.DATA.goodById[good].shop) && ['origin', 'relay', 'import'].includes(type));
    }
    for (const good of Object.keys(p.rareBuyers)) {
      assert(G.DATA.goodById[good].grade === 'rare' && !M.supply(p.id, good) && M.isRare(p.id, good));
      assert(M.quote(s, p.id, good, 'buy', 1).stock === 0);
    }
  }
  assert(M.supply('malacca', 'pepper') === 'relay' && M.supply('manila', 'silver') === 'relay');
  assert(M.isRare('macau', 'ginseng') && !M.isRare('busan', 'ginseng') && !M.isRare('nagasaki', 'ginseng'));
  assert(G.DATA.goodById.dye.base === 14 && G.DATA.goodById.silver.base === 50);
});

marketTest('전문점: 취급 품목, 가격 우대와 중계상 공유 재고', ({ M, create }) => {
  const s = create(), port = 'ningbo';
  s.ship.hold = 3;
  assert(!M.merchant(s, port, 'metal') && M.merchant(s, port, 'cloth').person);
  assert(!M.buy(s, port, 'silk', 1, 0, 'metal').ok);
  assert(!M.buy(s, port, 'silk', 1, 0, 'craft').ok);
  assert(!M.buy(s, 'quanzhou', 'silk', 1, 0, 'cloth').ok);
  const regular = M.quote(s, port, 'silk', 'buy', 10);
  const special = M.quote(s, port, 'silk', 'buy', 10, 'cloth');
  assert(special.total === regular.total - Math.floor(regular.total * .03));
  assert(M.buy(s, port, 'silk', 10, 0, 'cloth').total === special.total);
  assert(M.quote(s, port, 'silk', 'buy', 1).stock === regular.stock - 10);
});

marketTest('전문점 흥정: 성격별 조건, 결정적 제안, 저장 및 상점 일치', ({ M, create }) => {
  const s = create(), port = 'ningbo';
  s.ship.hold = 5;
  s.gold = 5000;
  s.hold.brocade = { qty: 4, cost: 100 };
  const bulk = M.quote(s, port, 'brocade', 'sell', 4, 'cloth');
  assert(bulk.total >= 60 && bulk.maxQty >= 4 && !M.canHaggle(s, bulk));
  assert(M.haggle(s, port, 'brocade', 'sell', 4, 4, 'cloth').reason === 'ineligible');
  delete s.hold.brocade;
  const replay = G.State.deserialize(G.State.serialize(s));
  const ask = state => M.haggle(state, port, 'silk_robe', 'buy', 10, 4, 'clothes');
  const result = ask(s);
  assert(result.result === 'counter' && result.pct === 0);
  assert(JSON.stringify(result) === JSON.stringify(ask(replay)));
  const loaded = G.State.deserialize(G.State.serialize(s));
  assert(!M.buy(s, port, 'silk_robe', 10, result.quote, 'cloth').ok);
  assert(!M.buy(s, port, 'silk_robe', 10, result.quote).ok);
  assert(M.buy(s, port, 'silk_robe', 10, result.quote, 'clothes').ok);
  assert(M.buy(loaded, port, 'silk_robe', 10, result.quote, 'clothes').ok);
  assert(!M.buy(loaded, port, 'silk_robe', 10, result.quote, 'clothes').ok);
  const spice = create();
  spice.voyage.port = 'malacca';
  spice.hold.clove = { qty: 4, cost: 80 };
  const refused = M.haggle(spice, 'malacca', 'clove', 'sell', 4, 8, 'spice');
  assert(refused.reason === 'over-limit' && spice.rep.malacca === 45);
});

marketTest('전문점 단골: 혼합 화물, 구간 제한, 할인과 저장', ({ M, create, advance }) => {
  let s = create();
  const port = 'colombo', shop = 'cloth';
  s.zoneLv.pirate_sea = G.BAL.areas.find(a => a.id === 4).need;
  s.ship.hold = 15;
  s.voyage.port = 'calicut';
  assert(M.buy(s, 'calicut', 'cotton', 9).ok);
  assert(M.sail(s, port).ok);
  G.Sim.tick(s, 200);
  assert(M.buy(s, port, 'cotton', 6, 0, shop).ok);
  s = G.State.deserialize(G.State.serialize(s));
  const sell = qty => M.sell(s, port, 'cotton', qty, 0, shop);
  assert(!sell(4).entry.shopTrust);
  assert(sell(6).entry.shopTrust === 1);
  assert(!sell(5).entry.shopTrust);
  for (let i = 2; i <= 4; i++) {
    s.hold.cotton = { qty: 10, cost: 40 };
    s.cargoSources.cotton = 'calicut';
    advance(1800);
    s = G.State.deserialize(G.State.serialize(s));
    assert(s.cargoSources.cotton[0].qty === 10);
    assert(sell(5).entry.shopTrust === i);
    assert(!sell(5).entry.shopTrust);
    assert(M.merchant(s, port, shop).discount === [3, 5, 5, 7][i - 1]);
  }
  const raw = JSON.parse(G.State.serialize(s));
  raw.shopTrust['colombo.cloth'].visits = 90;
  raw.shopTrust['colombo.spice'] = { slot: 10000, visits: 2 };
  assert(Object.keys(G.State.deserialize(JSON.stringify(raw)).shopTrust).length === 0);
  delete raw.shopTrust;
  assert(M.merchant(G.State.deserialize(JSON.stringify(raw)), port, shop).discount === 3);

  s.voyage.port = 'ningbo';
  s.hold.silk = { qty: 5, cost: 50 };
  s.cargoSources.silk = 'quanzhou';
  assert(!M.sell(s, 'ningbo', 'silk', 5, 0, shop).entry.shopTrust, 'local origin');
  s.voyage.port = 'malacca';
  s.hold.cotton = { qty: 5, cost: 20 };
  s.cargoSources.cotton = 'calicut';
  assert(!M.sell(s, 'malacca', 'cotton', 5, 0, shop).entry.shopTrust, 'local relay');
  s.voyage.port = 'nagasaki';
  s.hold.rice = { qty: 5, cost: 20 };
  s.cargoSources.rice = 'ningbo';
  assert(G.Trade.price('nagasaki', 'rice', M.now()) * 5 < 30);
  assert(!M.sell(s, 'nagasaki', 'rice', 5, 0, 'food').entry.shopTrust, 'base sale below 30G');
});

marketTest('판매처 비교: 관측 수량별 매도액과 오래된 시세, 미관측 항구', ({ M, create, advance }) => {
  const s = create();
  s.contract = { port: 'nagasaki', good: 'silk', need: 5, got: 0, left: 200 };
  const rows = M.saleDestinations(s, 'silk', 5);
  assert(rows.find(r => r.port === 'nagasaki').delivery && !rows.find(r => r.port === 'quanzhou').delivery);
  s.contract.left = 1;
  assert(M.saleDestinations(s, 'silk', 5).every(r => !r.delivery));
  s.contract = null;
  assert(rows.length === 2 && rows.every(r => G.Routes.lane('ningbo', r.port)));
  assert(rows[0].sec < rows[1].sec && rows[0].profit < rows[1].profit);
  const dest = rows[1].port;
  const trip = M.estimateTrip(s, dest);
  const buy = M.buy(s, 'ningbo', 'silk', 5);
  assert(buy.ok && M.sail(s, dest).ok);
  G.Sim.tick(s, 200);
  assert(rows[1].profit === M.sell(s, dest, 'silk', 5).entry.sold.revenue - buy.total - trip.fees);
  assert(rows[1].perMinute === rows[1].profit * 60 / rows[1].sec);
  const loaded = create();
  const full = M.buy(loaded, 'ningbo', 'silk', 5);
  assert(full.ok && M.holdFree(loaded) === 0);
  assert(M.saleDestinations(loaded, 'silk', 5, null, full.total).length === 2);
  assert(rows.every(r => r.returnSec > 0 && r.risk === 0 && r.returnRisk === 0 &&
    r.roundPerMinute === r.profit * 60 / (r.sec + r.returnSec)));
  const fresh = create();
  delete fresh.ledger.nagasaki;
  advance(1800);
  const [seen, unknown] = M.saleDestinations(fresh, 'silk', 5);
  assert(seen.info.stale && seen.info.ageSec === 1800);
  assert(unknown.port === 'nagasaki' && unknown.sec > 0 && unknown.profit === null && unknown.perMinute === null);
});

marketTest('매도 정산: 기본 32G, 보너스 40G, 금화 72G, 순익 60G', ({ M, create }) => {
  const s = create();
  assert(M.buy(s, 'ningbo', 'silk', 1).total === 12);
  assert(M.sail(s, 'nagasaki').ok);
  G.Sim.tick(s, 100);
  const quote = M.quote(s, 'nagasaki', 'silk', 'sell', 1);
  const sale = M.saleDetails(s, quote);
  assert(sale.total === 32 && sale.cost === 12 && sale.bonus === 40 && sale.revenue === 72 && sale.net === 60);
  const before = s.gold;
  const result = M.sell(s, 'nagasaki', 'silk', 1, 0, null, { quote, sale });
  assert(result.ok && s.gold - before === sale.revenue && M.sameSale(sale, result.sale));
});

marketTest('매도 확인: 부분 매도, 손실, 급료, 원가 및 시세 변경 재확인', ({ M, create, advance }) => {
  const s = create();
  s.hold.silk = { qty: 3, cost: 100 };
  const snapshot = () => {
    const quote = M.quote(s, 'ningbo', 'silk', 'sell', 2);
    return { quote, sale: M.saleDetails(s, quote) };
  };
  const sell = expected => M.sell(s, 'ningbo', 'silk', 2, 0, null, expected);
  const first = snapshot();
  assert(first.sale.cost === 100 * 2 / 3 && first.sale.bonus === 0 && first.sale.net < 0);
  s.hold.silk.cost = 15;
  assert(sell(first).reason === 'quote-changed');
  const stale = snapshot();
  advance(3600);
  assert(sell(stale).reason === 'quote-changed' && s.hold.silk.qty === 3);
  const wage = G.Officer.wage;
  G.Officer.wage = (s, profit) => profit > 0 ? 3 : 0;
  try {
    const fresh = snapshot(), gold = s.gold;
    const result = sell(fresh);
    assert(fresh.sale.wage === 3 && fresh.sale.bonus > 0 && result.ok &&
      s.gold - gold === fresh.sale.revenue && s.stats.wages === 3 && s.hold.silk.cost === 5);
  } finally { G.Officer.wage = wage; }
});

marketTest('흥정 매도: 가격 재확인과 별도 계약 보상', ({ M, create }) => {
  const s = create();
  s.hold.silver = { qty: 16, cost: 80 };
  s.contract = { port: 'ningbo', good: 'silver', got: 0, need: 10, gold: 90, supplies: 2, fame: 1 };
  const quote = () => M.quote(s, 'ningbo', 'silver', 'sell', 10);
  const original = M.haggle(s, 'ningbo', 'silver', 'sell', 10, 4);
  assert(original.result === 'accept');
  assert(M.sell(s, 'ningbo', 'silver', 1).ok);
  const reviewed = M.reviewOffer(s, quote(), original.quote);
  assert(reviewed.reason === 'requote' && reviewed.quote.total > reviewed.quote.baseTotal);
  const fresh = M.reviewOffer(s, quote(), reviewed.quote);
  assert(fresh.ok);
  const sale = M.saleDetails(s, fresh.quote), gold = s.gold;
  const result = M.sell(s, 'ningbo', 'silver', 10, fresh.quote, null, { quote: quote(), sale });
  assert(result.ok && sale.contractGold === 90 && s.gold - gold === sale.revenue + sale.contractGold &&
    result.marketTotal === fresh.quote.baseTotal && result.entry.contract.gold === sale.contractGold);
});

test('선택 훈련: 단일 포격 예고, 피격 재시도, 조타 후 실제 반격, 저장 상태 보존', () => {
  const s = G.State.create(0, { manual: true });
  const before = JSON.stringify(s);
  const X = G.Exp.startPractice(s);
  assert(X && X.enemies.length === 1 && X.enemies[0].kind === 'sloop');
  const until = (predicate, inp = {}) => {
    for (let i = 0; i < 800 && !predicate(); i++) G.Exp.step(s, .02, inp);
    assert(predicate(), X.practice.phase + ' at ' + X.t);
  };
  until(() => X.balls.some(b => b.opening));
  assert(X.t >= 2 && X.balls[0].T === 2.2);
  until(() => X.practice.phase === 'retry');
  assert(X.fx.some(f => f.type === 'opening-result' && f.hit));
  until(() => X.practice.phase === 'dodge');
  until(() => X.practice.phase === 'counter', { mx: 0, my: -1 });
  assert(X.fx.some(f => f.type === 'opening-result' && !f.hit));
  const aligned = () => {
    const e = X.enemies[0], p = X.p;
    return Math.abs(G.Exp.angDiff(Math.atan2(e.y - p.y, e.x - p.x), p.ang + Math.PI / 2)) < 0.2;
  };
  until(aligned, { mx: 1, my: 0 });
  until(() => X.done === 'counter');
  assert(X.loot.gold === 0 && X.loot.supplies === 0 && !X.flagSpawned);
  assert(G.Exp.finish(s, 'clear').result === 'counter' && JSON.stringify(s) === before);
  assert(G.Exp.startPractice(s) && G.Exp.finish(s, 'clear').result === 'retreat' && JSON.stringify(s) === before);
  const normal = G.Exp.start(s, 'pirate_sea', 1);
  assert(!normal.practice && normal.lv === 1 && normal.nextWave === 2 && normal.enemies.length === 0);
  assert(s.stats.expeditions === 1 && G.Exp.recPower(1) === 500);
  G.Exp.step(s, 2.01, {});
  assert(normal.enemies.length === 1 && normal.enemies[0].maxHp === G.BAL.exp.sloop.hp * G.Exp.lvMul(1).hp);
});

marketTest('항차 명성: 저장 후 중복 방지, 첫 보상과 24시간 반복 상한', ({ M, create, advance }) => {
  let s = create();
  s.ship.hold = 5;
  const run = (dest = 'nagasaki') => {
    s.voyage.port = 'ningbo';
    s.gold += 500;
    assert(M.buy(s, 'ningbo', 'silk', 5).ok && M.sail(s, dest).ok);
    G.Sim.tick(s, 200);
    s = G.State.deserialize(G.State.serialize(s));
    const first = M.sell(s, dest, 'silk', 2);
    s = G.State.deserialize(G.State.serialize(s));
    const second = M.sell(s, dest, 'silk', 3);
    assert(first.ok && second.ok && !(first.entry.voyageFame && second.entry.voyageFame));
    return first.entry.voyageFame || second.entry.voyageFame || 0;
  };
  assert(run() === 2);
  for (let i = 0; i < 3; i++) { advance(1800); assert(run() === 1); }
  advance(1800);
  assert(run() === 0 && run('quanzhou') === 2 && s.fame === 7);
  assert(M.buy(s, 'quanzhou', 'porcelain', 3).ok);
  assert(!M.sell(s, 'quanzhou', 'porcelain', 3).entry.voyageFame);
  advance(86400);
  assert(run() === 1 && s.fame === 8);
  const raw = JSON.parse(G.State.serialize(s));
  raw.voyageFame.routes['ningbo>invalid'] = true;
  raw.voyageFame.repeats.push(M.now() + 1, -1);
  const loaded = G.State.deserialize(JSON.stringify(raw));
  assert(!loaded.voyageFame.routes['ningbo>invalid'] && loaded.voyageFame.repeats.length === 1);
});

marketTest('단계 납품: 명성, 적재량, 보상 및 기존 계약과 저장', ({ M, create }) => {
  const s = create();
  const regularOffers = () => s.contracts.filter(c => !c.trial);
  G.Trade.contractTick(s, 0);
  assert(!regularOffers().length);
  s.fame = 5;
  G.Trade.contractTick(s, 0);
  assert(regularOffers().length === 1 && regularOffers()[0].need === 5);
  s.fame = 12;
  G.Trade.contractTick(s, 0);
  assert(regularOffers().length === 1, 'cannot load ten yet');
  s.ship.hold = 4;
  s.quest = G.BAL.contract.afterQuest;
  G.Trade.contractTick(s, G.BAL.contract.first);
  assert(regularOffers().length === G.BAL.contract.offers + 2);
  const loaded = G.State.deserialize(G.State.serialize(s));
  assert(loaded.contracts.length === s.contracts.length);
  for (const { fame, need, rate } of G.Trade.deliveryTiers.filter(t => t.fame <= loaded.fame)) {
    const c = loaded.contracts.find(c => c.tier === fame);
    assert(c.need === need && c.gold === Math.ceil(G.Trade.price(c.port, c.good, M.now()) * need * rate - 1e-9));
  }
  const index = loaded.contracts.findIndex(c => c.tier === 12);
  assert(G.Trade.contractTake(loaded, index).ok);
  assert(G.Trade.contractDeliver(loaded, loaded.contract.port, loaded.contract.good, 10));
});

marketTest('첫 일괄 납품: 적재 강화, 실제 견적, 저장, 일회 보상과 만료', ({ M, create }) => {
  const s = create();
  G.Trade.contractTick(s, 0);
  const i = s.contracts.findIndex(c => c.trial), c = s.contracts[i];
  assert(c.need === 6 && !G.Trade.contractTake(s, i).ok);
  const cost = G.State.upgradeCost(0);
  s.gold += cost.gold;
  s.supplies = cost.supplies;
  assert(G.State.upgradeShip(s, 'hold').ok && G.State.derived(s).capacity === 7);
  const plan = M.cargoPreview(s, c.from, c.port, { good: c.good, qty: c.need });
  const buy = M.quote(s, c.from, c.good, 'buy', c.need);
  assert(plan?.cost === buy.total && plan.profit > 0 && plan.sec > 0);
  assert(G.Trade.contractTake(s, i).ok);
  assert(M.buy(s, c.from, c.good, c.need, 0, null, { quote: buy, sale: null }).ok);
  assert(M.sail(s, c.port).ok);
  G.Sim.tick(s, 60);
  const active = G.State.deserialize(G.State.serialize(s));
  const expired = G.State.deserialize(G.State.serialize(active));
  const fame = expired.fame;
  assert(G.Trade.contractTick(expired, c.left + 1).failed.trial && expired.fame === fame);
  const ordinary = M.sell(expired, c.port, c.good, c.need);
  const quote = M.quote(active, c.port, c.good, 'sell', c.need);
  assert(M.saleDetails(active, quote).contractGold === c.gold);
  const delivered = M.sell(active, c.port, c.good, c.need, 0, null, { quote, sale: M.saleDetails(active, quote) });
  assert(delivered.ok && ordinary.ok && delivered.total === ordinary.total);
  assert(delivered.entry.contract.gold === c.gold && active.gold - expired.gold === c.gold);
  const returned = M.cargoPreview(active, c.port, c.from);
  assert(returned && returned.profit > 0 && returned.sec > 0);
  assert(M.quote(active, c.port, returned.good, 'buy', returned.qty).total === returned.cost);
  delete active.ledger[c.from];
  assert(M.cargoPreview(active, c.port, c.from) === null);
  for (const done of [active, expired]) {
    const loaded = G.State.deserialize(G.State.serialize(done));
    G.Trade.contractTick(loaded, 300);
    assert(!loaded.contract && !loaded.contracts.some(row => row.trial));
  }
});

marketTest('금제: 1.8배 견적, 입항 단속 재현·금제 화물만 몰수, 위임 제외', ({ M, create, advance }) => {
  const s = create();
  s.zoneLv.pirate_sea = 3;
  assert(M.sail(s, 'sakai').ok);
  G.Sim.tick(s, 200);
  assert(M.buy(s, 'sakai', 'katana', 2).ok && M.buy(s, 'sakai', 'metal', 1).ok);
  const preview = M.estimateTrip(s, 'busan');
  assert(preview.inspection.probability === 0.20 && preview.inspection.cost === s.hold.katana.cost);
  assert(M.quote(s, 'busan', 'katana', 'sell', 1).unit === G.Trade.price('busan', 'katana', M.now()) * 1.8);
  G.Fleet.record(s, 'sakai', 'busan', 'katana');
  assert(!Object.keys(s.routeCandidates).length);
  assert(M.sail(s, 'busan').ok);
  const initial = G.State.serialize(s);
  let caught;
  for (let seed = 0; seed < 100 && !caught; seed++) {
    const trial = G.State.deserialize(initial);
    trial.marketSeed = seed;
    G.Sim.tick(trial, 200);
    if (trial.voyage.inspection?.caught) caught = trial;
  }
  assert(caught && !caught.hold.katana && caught.hold.metal.qty === 1);
  const replay = G.State.deserialize(initial);
  replay.marketSeed = caught.marketSeed;
  advance(200);
  const report = G.Sim.applyOffline(replay, 200);
  const loaded = G.State.deserialize(G.State.serialize(replay));
  assert(report.inspection.caught && JSON.stringify(loaded.voyage.inspection) === JSON.stringify(caught.voyage.inspection));
  assert(replay.voyage.lastTrip.profit <= -preview.inspection.cost && !loaded.hold.katana && loaded.hold.metal.qty === 1);
  assert(G.Market.inspect(loaded, 'busan') === null);
});

marketTest('첫 항차: 닝보 비단 5개로 모든 계절에 두 후보 모두 실제 흑자', ({ M, create }) => {
  G.Trade._noSeason = false;
  const season = G.Trade._season;
  try {
    for (let i = 0; i < G.BAL.season.list.length; i++) {
      G.Trade._season = i;
      const trips = ['quanzhou', 'nagasaki'].map(dest => {
        const s = create();
        const buy = M.buy(s, 'ningbo', 'silk', 5);
        const trip = M.estimateTrip(s, dest);
        assert(buy.ok && M.sail(s, dest).ok);
        G.Sim.tick(s, 200);
        const sale = M.sell(s, dest, 'silk', 5);
        assert(sale.ok && sale.total > buy.total + s.voyage.lastTrip.cost);
        return { sec: trip.sec, profit: s.voyage.lastTrip.profit };
      });
      assert(trips[0].sec < trips[1].sec && trips[0].profit < trips[1].profit);
    }
  } finally { G.Trade._season = season; }
});

marketTest('제조 대기열: 실재고 소비, 순차 제작, 항해·저장 후 완료품 수령', ({ M, create, advance }) => {
  const s = create(), C = G.Craft, port = 'ningbo', type = 'textile', good = 'silk_robe';
  assert(C.recipes.length === 24 && new Set(C.recipes.map(r => r.good)).size === 24);
  assert(G.DATA.ports.every(p => C.stations(p.id).length > 0));
  for (const r of C.recipes) {
    assert(G.DATA.goodById[r.good] && r.inputs.every(g => G.DATA.goodById[g]));
    assert(G.DATA.ports.some(p => {
      if (!C.stations(p.id).some(([id]) => id === r.type)) return false;
      const { uplift } = C.preview(s, p.id, r, M.now());
      return uplift >= .15 && uplift <= .35;
    }), r.good + '의 기준 마진 범위');
  }
  assert(M.buy(s, port, 'silk', 2).ok && M.buy(s, port, 'paper', 2).ok);
  assert(!C.start(s, 'nagasaki', type, good, M.now()).ok);
  assert(!C.start(s, port, type, 'chintz_shawl', M.now()).ok);
  const { uplift, margin } = C.preview(s, port, C.recipes.find(r => r.good === good), M.now());
  assert(uplift >= .15 && uplift <= .35 && margin > 0);
  const { job: first } = C.start(s, port, type, good, M.now());
  const { job: second } = C.start(s, port, type, good, M.now());
  assert(first.finish === M.now() + 25000 && second.start === first.finish);
  assert(!s.hold.silk && !s.hold.paper && s.supplies === G.BAL.start.supplies - 2);
  assert(!C.start(s, port, type, good, M.now()).ok && !C.collect(s, port, type, first.finish, M.now()).ok);
  assert(M.sail(s, 'nagasaki').ok);
  const saved = G.State.deserialize(G.State.serialize(s));
  assert(saved && saved.craft.jobs.length === 2);
  advance(120);
  G.Sim.applyOffline(saved, 120);
  assert(!C.collect(saved, port, type, first.finish, M.now()).ok && !saved.hold[good]);
  assert(M.sail(saved, port).ok);
  G.Sim.tick(saved, 200);
  assert(C.collect(saved, port, type, first.finish, M.now()).ok && saved.hold[good].qty === 1);
  assert(!C.collect(saved, port, type, first.finish, M.now()).ok && saved.craft.jobs.length === 1);
  assert(C.workshop(saved, port, type).xp === 1 && saved.hold[good].cost === first.cost);
});

marketTest('제조 저장 검증과 숙련도: 오래된 저장, 손상 작업, 수령 실패, 산지와 고급품 매도', ({ M, create, advance }) => {
  let s = create();
  const C = G.Craft, port = 'nagasaki', type = 'forge', good = 'bronze_mirror';
  const legacy = JSON.parse(G.State.serialize(s)); delete legacy.craft;
  assert(G.State.deserialize(JSON.stringify(legacy)).craft.jobs.length === 0);
  s.voyage.port = 'malacca';
  assert(M.buy(s, 'malacca', 'tin', 1).ok);
  s.voyage.port = port;
  assert(M.buy(s, port, 'copper', 1).ok);
  s.craft.skill[port + '.' + type] = 2;
  const { job } = C.start(s, port, type, good, M.now());
  assert(job.quality);
  const raw = JSON.parse(G.State.serialize(s));
  raw.craft.jobs.push(job, { ...job, finish: job.finish + 12345 }, { ...job, port: 'sakai' }, { ...job, cost: -2 });
  raw.craft.skill.invalid = 99;
  s = G.State.deserialize(JSON.stringify(raw));
  assert(s.craft.jobs.length === 1 && s.craft.skill.invalid === undefined);
  advance(40);
  assert(M.buy(s, port, 'paper', 2).ok);
  assert(!C.collect(s, port, type, job.finish, M.now()).ok && s.craft.jobs.length === 1);
  assert(M.sell(s, port, 'paper', 2).ok);
  assert(C.collect(s, port, type, job.finish, M.now()).ok && C.workshop(s, port, type).grade === 2);
  s.savedAt = M.now();
  s = G.State.deserialize(G.State.serialize(s));
  const recorded = M.cargoLots(s, good, 2);
  assert(recorded[0].crafted && recorded[0].quality);
  const normal = M.craftSale(s, port, good, 2, [{ qty: 2, crafted: true }], M.now());
  const quote = M.quote(s, port, good, 'sell', 2);
  assert(quote.total > normal && M.sell(s, port, good, 2).total === quote.total && s.fame === 1);
  assert(G.Fame.drain(s)[0].why === '고급 제조품 판매');
});

marketTest('명성 등락: 할인·승급·위임선·손절·흥정 거절·덤핑·계약·밀수 단속', ({ M, create }) => {
  const s = create(), port = 'ningbo';
  s.gold = 5000;
  s.ship.hold = 20;
  s.fame = 4;
  const base = M.quote(s, port, 'silver', 'buy', 10).total;
  s.hold.silk = { qty: 5, cost: 0 };
  assert(M.sell(s, port, 'silk', 5).ok && s.fame === 5);
  assert(G.Fame.drain(s)[0].promoted.min === 5 && M.quote(s, port, 'silver', 'buy', 10).total < base);
  assert(G.Fleet.purchase(s) && !G.Fleet.purchase(s));
  s.fame = 12;
  assert(G.Fleet.purchase(s));
  s.hold.silk = { qty: 1, cost: 30 };
  assert(M.sell(s, port, 'silk', 1).ok && s.fame === 11);
  assert(!G.Fleet.purchase(s) && s.fleet.length === 2);
  assert(M.haggle(s, port, 'silver', 'buy', 10, 8).reason === 'over-limit' && s.fame === 10);
  assert(M.haggle(s, port, 'silver', 'buy', 10, 8).reason === 'cooldown' && s.fame === 10);
  s.market[port + '.silk'].sold = 26;
  s.hold.silk = { qty: 7, cost: 63 };
  assert(M.sell(s, port, 'silk', 4).ok && s.fame === 8);
  assert(M.sell(s, port, 'silk', 3).ok && s.fame === 8);
  s.contract = { left: 1 };
  assert(G.Trade.contractTick(s, 2).failed && s.fame === 6);
  s.contract = { left: 5 };
  G.Trade.contractDrop(s); G.Trade.contractDrop(s);
  assert(s.fame === 5);
  // Inspection is deterministic for a voyage ID. Find an ID that triggers it.
  s.hold.katana = { qty: 1, cost: 40 };
  for (let i = 1; i <= 100 && s.hold.katana; i++) {
    s.voyage.tripId = i;
    M.inspect(s, 'busan');
  }
  assert(!s.hold.katana && s.fame === 0);
  assert(G.Fame.change(s, -5, '하한') === 0 && G.Fame.drain(s).some(e => e.delta === -5));
  assert(G.Fame.tier(70).slots === 4 && G.Fame.tier(70).discount === 5);
  s.fame = 70;
  G.Trade.contractTick(s, 0);
  assert(s.contracts.some(c => c.tier === 70));
});

async function checkFameCloud() {
  require('../src/net/cloud');
  const cloud = G.Cloud;
  const writes = [], rows = Array.from({ length: 50 }, (_, i) => ({
    id: 'p' + i, data: () => ({ name: '선장', fame: 100 - i, tier: 70 }),
  }));
  const store = {
    doc: uid => {
      assert(uid === 'captain');
      return { get: async () => ({ data: () => writes.at(-1) }), set: async row => { writes.push(row); } };
    },
    orderBy: (field, order) => {
      assert(field === 'fame' && order === 'desc');
      return { limit: n => { assert(n === 50); return { get: async () => ({ docs: rows }) }; } };
    },
  };
  cloud.db = { collection: id => { assert(id === 'rankings'); return store; } };
  cloud.user = { uid: 'captain', isAnonymous: true, getIdToken: async () => 'mock-token' };
  globalThis.firebase = { firestore: { FieldValue: { serverTimestamp: () => 'mock-timestamp' } } };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, request) => {
    assert(url.includes('game1-f1a85') && request.headers.Authorization === 'Bearer mock-token');
    const query = JSON.parse(request.body).structuredAggregationQuery;
    assert(query.structuredQuery.where.fieldFilter.value.integerValue === '5');
    assert(query.aggregations[0].alias === 'ahead');
    return { ok: true, json: async () => [{ result: { aggregateFields: { ahead: { integerValue: '72' } } } }] };
  };
  try {
    const s = { fame: 12, nick: '선장' };
    assert(!await cloud.postFame(s, 0) && await cloud.fameBoard() === null);
    cloud.user.isAnonymous = false;
    assert(await cloud.postFame(s, 0) && writes[0].tier === 12);
    s.fame = 5;
    assert(!await cloud.postFame(s, 59999) && writes.length === 1);
    assert(await cloud.postFame(s, 60000) && writes.length === 2);
    assert(!await cloud.postFame(s, 120000) && writes[1].updatedAt === 'mock-timestamp');
    const board = await cloud.fameBoard();
    assert(board.rows.length === 50 && board.mine === 73);
  } finally {
    globalThis.fetch = realFetch;
    delete globalThis.firebase;
  }
}

checkFameCloud().then(() => {
  pass++;
  console.log('  ok  명성 랭킹: 로그인·쓰기 간격·상위 50명·50위 밖 내 순위 (모의 Firebase)');
}).catch(e => {
  fail++;
  console.log('  FAIL 명성 랭킹\n       ' + e.stack);
}).finally(() => {
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exitCode = Number(fail > 0);
});
