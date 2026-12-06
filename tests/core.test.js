// core 로직 헤드리스 테스트 (DOM 없이 Node로 실행): node tests/core.test.js
const path = require('path');
for (const f of ['core/config', 'core/util', 'data/world', 'data/scenario', 'core/geo', 'core/state', 'core/intel',
  'core/commands', 'core/routes', 'core/army', 'core/ai', 'core/sim', 'core/cities', 'core/trade']) {
  require(path.join(__dirname, '..', 'src', f + '.js'));
}
const G = globalThis.G;
const C = G.CONFIG;
const U = G.Util;

let pass = 0, fail = 0;
function test(name, fn) {
  const saved = JSON.stringify(C.general);
  try { fn(); pass++; console.log('  ok  ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + e.message); }
  finally { Object.assign(C.general, JSON.parse(saved)); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
function run(state, sec) { G.Sim.update(state, sec); }
function fresh() {
  const s = G.createGame({ seed: 12345 });
  s.ai.timer = 1e9; // AI 비활성 (개별 테스트용)
  for (const b of s.bases) b.buildings = []; // 자동 충원 비활성 (개별 테스트용)
  return s;
}
const city = (s, id) => U.findBase(s, id);
const P = (lon, lat) => G.Geo.project(lon, lat);
const tileLL = (s, lon, lat) => { const p = P(lon, lat); return U.tileAt(s.map, p.x, p.y); };
const landLL = (s, lon, lat) => { const p = P(lon, lat); return U.nearestLand(s.map, p.x, p.y); };
const plain = s => s.squads.find(x => x.owner === 'player' && !x.general && x.type === 'sword');
const enemyOf = (s, type) => s.squads.find(x => x.owner === 'enemy' && !x.general && x.type === type);
const general = s => G.Army.generalsOf(s, 'player')[0];
// 베를린 근처 숲 칸 (잠복 테스트용)
function concealSpot(s) {
  const b = city(s, 'berlin');
  return U.nearestTile(s.map, b.x + 20, b.y - 20, 'forest');
}

console.log('core tests');

// ---------- 세계지도 ----------
test('세계지도: 국가 윤곽 → 육지/바다, 지형 5종, 도시 28곳 실제 좌표', () => {
  const s = fresh();
  assert(s.bases.length === 28);
  assert(tileLL(s, 127, 37.5) !== 'ocean', '서울은 육지');
  assert(tileLL(s, -150, 0) === 'ocean', '태평양은 바다');
  assert(tileLL(s, -40, 30) === 'ocean', '대서양은 바다');
  assert(tileLL(s, 20, 0) === 'forest', '콩고는 숲');
  assert(tileLL(s, 88, 32) === 'mountain', '티베트는 산악');
  const kinds = new Set(s.map.tiles);
  for (const k of ['ocean', 'plain', 'coast', 'forest', 'mountain']) assert(kinds.has(k), k);
  const seoul = city(s, 'seoul');
  assert(Math.abs(seoul.x - (126.98 + 180) * 10) < 1e-6 && Math.abs(seoul.y - (84 - 37.57) * 10) < 1e-6, '등장방형 투영');
  assert(seoul.owner === 'player' && city(s, 'istanbul').owner === 'enemy');
});

test('지형 → 도시 자원 수급: 산악 도시는 금, 평원 도시는 식량 특산', () => {
  const s = fresh();
  assert(city(s, 'tehran').terrain === 'mountain' && city(s, 'tehran').specialty === 'gold');
  assert(city(s, 'ulaanbaatar').specialty === 'food');
});

// ---------- 루트 ----------
test('루트 경로: 서울→도쿄는 해로, 서울→베이징은 육로, 바다 한가운데는 불가', () => {
  const s = fresh();
  const g = general(s);
  const tk = G.Routes.findPath(s, g, city(s, 'tokyo'));
  assert(tk && tk.pts.some(p => p.k === 'sea'), '해로');
  const bj = G.Routes.findPath(s, g, city(s, 'beijing'));
  assert(bj && bj.pts.some(p => p.k === 'land') && !bj.pts.some(p => p.k === 'sea'), '육로');
  assert(G.Routes.findPath(s, g, P(-150, 0)) === null, '태평양 불가');
  assert(G.Routes.findPath(s, g, city(s, 'paris')), '서울→파리 경로 존재');
});

test('루트 이동: 서울에서 베이징까지 경유점을 따라 도착', () => {
  const s = fresh();
  const q = plain(s);
  s.squads = [q];
  assert(G.Commands.move(s, 'player', [q.id], city(s, 'beijing').x, city(s, 'beijing').y) === 1);
  const n0 = q.order.path.length;
  assert(n0 >= 4, '경유점 ' + n0);
  run(s, 3);
  assert(q.seg === 'land' || q.seg === 'walk');
  run(s, 60);
  assert(U.dist(q, city(s, 'beijing')) < 1 && q.order === null, 'dist ' + U.dist(q, city(s, 'beijing')).toFixed(1));
});

test('해로·육로는 루트 밖 도보보다 빠름 (구간 속도 배율)', () => {
  const s = fresh();
  const seoul = city(s, 'seoul');
  const walk = G.Routes.segmentSpeed(s, 'walk', seoul.x, seoul.y);
  assert(G.Routes.segmentSpeed(s, 'sea', 0, 0) > walk && G.Routes.segmentSpeed(s, 'land', seoul.x, seoul.y) > walk);
});

test('이동 불가 지점은 명령 실패 (부대 상태 유지)', () => {
  const s = fresh();
  const q = plain(s);
  const p = P(-150, 0);
  assert(G.Commands.move(s, 'player', [q.id], p.x, p.y) === 0 && q.order === null);
});

// ---------- 보급 ----------
test('보급: 아군 도시 근처는 보급, 루트에서 먼 내륙은 보급 끊김 → 병력 이탈', () => {
  const s = fresh();
  const q = plain(s);
  s.squads = [q];
  run(s, 0.1);
  assert(q.supplied, '수도 근처 보급');
  const far = landLL(s, 135, -25); // 호주 내륙
  q.x = far.x; q.y = far.y;
  run(s, 0.1);
  assert(!q.supplied, '호주 내륙 보급 끊김');
  const c0 = q.count;
  run(s, C.supply.attritionSec * 2 + 0.5);
  assert(q.count === c0 - 2, `이탈 ${c0} → ${q.count}`);
});

test('보급망: 적 도시를 지나서는 보급이 이어지지 않음', () => {
  const s = fresh();
  assert(G.Routes.suppliedCities(s, 'player').has('ulaanbaatar'));
  city(s, 'beijing').owner = 'enemy';
  city(s, 'moscow').owner = 'enemy';
  assert(!G.Routes.suppliedCities(s, 'player').has('ulaanbaatar'), '베이징·모스크바가 적이면 울란바토르 단절');
});

// ---------- 기본 시스템 ----------
test('자원 자동 수급 + 특산 집중 최적화 보너스', () => {
  const s = fresh();
  const b = city(s, 'seoul');
  const base = G.Sim.baseIncome(b);
  G.Commands.setFocus(s, 'player', b.id, b.specialty);
  const opt = G.Sim.baseIncome(b);
  const k = b.specialty;
  assert(Math.abs(opt[k] - base[k] * 1.5) < 1e-9, '+50%');
  s.squads = [];
  const v0 = s.factions.player[k];
  run(s, 10);
  assert(Math.abs(s.factions.player[k] - (v0 + opt[k] * 10)) < 0.01, 'after 10s');
});

test('일시정지 중에는 시간이 흐르지 않음, 배속 반영', () => {
  const s = fresh();
  G.Commands.setSpeed(s, 0); run(s, 1); assert(s.time === 0);
  G.Commands.setSpeed(s, 4); run(s, 1); assert(Math.abs(s.time - 4) < 1e-6);
});

test('정보 일치율: 임계치 이하 → 알 수 없음, 초과 → 축소 표시', () => {
  const s = fresh();
  const e = enemyOf(s, 'sword');
  s.factions.player.knowledge = 30; s.settings.intelThreshold = 30;
  assert(G.Intel.perceiveSquad(s, 'player', e).count === null);
  s.factions.player.knowledge = 40;
  const c = G.Intel.perceiveSquad(s, 'player', e).count;
  assert(c === Math.floor(20 * (0.4 + 0.6 * 0.4)) && c < e.count);
  s.factions.player.knowledge = 100;
  assert(G.Intel.perceiveSquad(s, 'player', e).count === e.count);
  G.Commands.setIntelThreshold(s, 100);
  assert(G.Intel.perceiveSquad(s, 'player', e).count === null);
});

test('교육 투자로 지식 +10, 금 차감', () => {
  const s = fresh();
  const cost = G.Commands.educationCost(s.factions.player.knowledge).gold;
  const g0 = s.factions.player.gold;
  assert(G.Commands.educate(s, 'player').ok);
  assert(s.factions.player.knowledge === C.start.knowledge + 10 && s.factions.player.gold === g0 - cost);
});

// ---------- 잠복·전투 ----------
test('잠복: 숲·산악에서 정지 2초 후 은신, 적 시야에서 사라짐', () => {
  const s = fresh();
  const p = plain(s), e = enemyOf(s, 'sword');
  s.squads = [p, e];
  const spot = concealSpot(s);
  p.x = spot.x; p.y = spot.y;
  e.x = spot.x + 55; e.y = spot.y; // 적 시야(60) 안, 자동 교전(45)·탐지(27)·기습 개시(35) 밖
  G.Commands.setAmbush(s, 'player', [p.id], true);
  run(s, 1);
  assert(!p.hidden && s.visible.enemy.has(p.id));
  run(s, 1.5);
  assert(p.hidden, '은신');
  assert(!s.visible.enemy.has(p.id), '적에게 보이지 않음');
});

test('기습: 은신 부대가 접근한 적을 치면 피해 ×1.8 보너스', () => {
  function duel(ambush) {
    const s = fresh();
    const p = plain(s), e = enemyOf(s, 'sword');
    s.squads = [p, e];
    const spot = concealSpot(s);
    p.x = spot.x; p.y = spot.y;
    e.x = spot.x + 70; e.y = spot.y;
    G.Commands.setAmbush(s, 'player', [p.id], ambush);
    run(s, 3);
    assert(G.Commands.move(s, 'enemy', [e.id], spot.x - 60, spot.y) === 1, '적 이동 경로');
    let surprised = false;
    for (let i = 0; i < 300; i++) { run(s, 0.05); if (p.surprise > 0) surprised = true; }
    return { surprised, enemyHp: e.hp };
  }
  const a = duel(true), b = duel(false);
  assert(a.surprised && !b.surprised, '기습 발생 여부');
  assert(a.enemyHp < b.enemyHp, `${a.enemyHp.toFixed(1)} vs ${b.enemyHp.toFixed(1)}`);
});

test('병과 상성: 칼병이 근접한 활병에게 더 큰 피해', () => {
  const s = fresh();
  const p = plain(s), e = enemyOf(s, 'archer');
  s.squads = [p, e];
  const b = city(s, 'paris');
  p.x = b.x; p.y = b.y; e.x = b.x + 5; e.y = b.y;
  const ehp = e.hp, php = p.hp;
  run(s, 2);
  assert((ehp - e.hp) > (php - p.hp) * 2);
});

test('거점 점령 8초, 적 수도 점령 → 승리', () => {
  const s = fresh();
  const p = plain(s);
  s.squads = [p];
  const bj = city(s, 'beijing');
  p.x = bj.x; p.y = bj.y;
  run(s, 7.5); assert(bj.owner === null);
  run(s, 1); assert(bj.owner === 'player');
  const ec = city(s, 'istanbul');
  p.x = ec.x; p.y = ec.y;
  run(s, 9);
  assert(s.result === 'victory');
});

// ---------- 건물·장군 ----------
test('수동 생산 제거: train 명령 없음', () => { assert(G.Commands.train === undefined); });

test('건설: 비용 차감, 건설 시간 후 병력 자동 충원(식량 소모)', () => {
  const s = fresh();
  const b = city(s, 'seoul'), bt = C.buildings.barracks, f = s.factions.player;
  s.squads = s.squads.filter(q => !q.general);
  b.yields = { food: 0, gold: 0 };
  f.food = 1000; f.gold = 1000;
  assert(G.Commands.build(s, 'player', b.id, 'barracks').ok);
  assert(f.food === 1000 - bt.cost.food && f.gold === 1000 - bt.cost.gold);
  assert(!G.Commands.build(s, 'player', 'istanbul', 'barracks').ok, '적 도시엔 건설 불가');
  C.general.randomChance = 0; C.general.promoteGrowth = 999;
  run(s, bt.buildTime - 0.5);
  assert(b.reserve.sword === 0);
  const food0 = f.food;
  run(s, 0.5 + bt.interval * 3 + 0.5);
  assert(b.reserve.sword === bt.batch * 3, 'reserve ' + b.reserve.sword);
  assert(food0 - f.food > bt.batch * 3 * bt.foodPerSoldier - 1);
  run(s, 200);
  assert(b.reserve.sword === bt.reserveCap);
});

test('건설 칸 제한', () => {
  const s = fresh();
  s.factions.player.food = s.factions.player.gold = 9999;
  for (let i = 0; i < city(s, 'seoul').slots; i++) assert(G.Commands.build(s, 'player', 'seoul', 'range').ok);
  assert(!G.Commands.build(s, 'player', 'seoul', 'range').ok);
});

test('장군 승격: 높은 성장력 인재 → 장군, 랜덤 승격 + 최대 인원 제한', () => {
  let s = fresh();
  city(s, 'seoul').buildings.push({ type: 'barracks', buildLeft: 0, progress: 0 });
  s.squads = s.squads.filter(q => !q.general);
  C.general.promoteGrowth = 0;
  run(s, C.buildings.barracks.interval + 0.1);
  assert(G.Army.generalsOf(s, 'player').length === 1);
  s = fresh();
  city(s, 'seoul').buildings.push({ type: 'barracks', buildLeft: 0, progress: 0 });
  C.general.randomChance = 1; C.general.promoteGrowth = 999;
  s.factions.player.food = 99999;
  run(s, 200);
  assert(G.Army.generalsOf(s, 'player').length === C.general.maxPerFaction);
});

test('장군 몸집: 성장력·레벨이 높을수록 커짐, 시간 성장', () => {
  assert(G.Army.generalScale({ growth: 10, level: 1 }) < G.Army.generalScale({ growth: 95, level: 1 }));
  assert(G.Army.generalScale({ growth: 95, level: 1 }) < G.Army.generalScale({ growth: 95, level: 5 }));
  const s = fresh();
  const g = general(s), cap0 = g.cap;
  run(s, 120);
  assert(g.general.level > 1 && g.cap > cap0);
});

test('장군 대기 집결: 예비 병력이 루트를 따라 이동해 부대가 차오름', () => {
  const s = fresh();
  const g = general(s);
  s.squads = [g];
  const bj = city(s, 'beijing');
  g.x = bj.x; g.y = bj.y; // 서울에서 육로로 연결된 베이징에서 대기
  city(s, 'seoul').reserve.sword = 30;
  const c0 = g.count;
  run(s, 0.2);
  assert(s.reinforcements.length > 0 && g.count === c0, '출발');
  assert(s.reinforcements[0].path.some(p => p.k === 'land'), '육로 경유');
  run(s, 60);
  assert(g.count === Math.min(g.cap, c0 + 30), 'count ' + g.count + ' cap ' + g.cap);
});

test('장군 이동 중 / 보급 끊김 상태에서는 집결 없음', () => {
  const s = fresh();
  const g = general(s);
  s.squads = [g];
  city(s, 'seoul').reserve.sword = 30;
  G.Commands.move(s, 'player', [g.id], city(s, 'beijing').x, city(s, 'beijing').y);
  run(s, 3);
  assert(s.reinforcements.length === 0, '이동 중');
  g.order = null;
  const far = landLL(s, 135, -25);
  g.x = far.x; g.y = far.y;
  run(s, 3);
  assert(s.reinforcements.length === 0 && !g.supplied, '보급 끊김');
});

test('장군 전사 시 이동 중 병력은 거점으로 복귀', () => {
  const s = fresh();
  const g = general(s);
  s.squads = [g];
  g.x = city(s, 'beijing').x; g.y = city(s, 'beijing').y;
  city(s, 'seoul').reserve.sword = 9;
  run(s, 1);
  assert(s.reinforcements.length > 0);
  s.squads = [];
  run(s, 60);
  assert(s.reinforcements.length === 0 && city(s, 'seoul').reserve.sword === 9);
});

test('거점 함락 시 예비 병력 소멸, 건물은 점령자 소유', () => {
  const s = fresh();
  const ec = city(s, 'istanbul');
  ec.buildings.push({ type: 'barracks', buildLeft: 0, progress: 0 });
  ec.reserve.sword = 20;
  const p = plain(s);
  s.squads = [p];
  p.x = ec.x; p.y = ec.y;
  run(s, 8.1);
  assert(ec.owner === 'player' && ec.reserve.sword <= C.buildings.barracks.batch && ec.buildings.length === 1);
});

test('AI 포함 5분 시뮬레이션: 예외 없이 진행, AI가 루트로 확장', () => {
  const s = G.createGame({ seed: 777 });
  const t0 = Date.now();
  for (let i = 0; i < 300 * 20 && !s.result; i++) G.Sim.update(s, 0.05);
  for (const q of s.squads) assert(Number.isFinite(q.x) && Number.isFinite(q.y) && q.hp > 0, 'bad squad');
  const ec = s.bases.filter(b => b.owner === 'enemy');
  assert(ec.length > 1, 'AI 확장');
  console.log(`       (${Date.now() - t0}ms, 결과=${s.result}, 적 도시 ${ec.length}: ${ec.map(b => b.name).join(',')}, 적 장군 ${G.Army.generalsOf(s, 'enemy').length})`);
});

test('도시 현황: 세금+무역=금 수입, 누적 재정 증가, 점령 시 친밀도 초기화', () => {
  const s = fresh();
  const cap = city(s, s.factions.player.capitalId);
  run(s, 5);
  const r = G.Cities.report(s, cap);
  assert(Math.abs(r.tax + r.market + r.trade - r.gold) < 1e-9, 'tax+market+trade != gold');
  assert(r.treasury > 0, 'treasury not growing');
  assert(r.intimacy >= C.city.intimacy.capital, 'capital intimacy should rise while supplied');
  cap.owner = 'enemy'; run(s, 0.05);
  assert(cap.intimacy <= C.city.intimacy.captured + 1, 'intimacy not reset on capture');
});

test('장군 세부 능력치: 힘·체력·지능·통치 1~99, 나이 16세 이상', () => {
  const s = fresh();
  for (const g of G.Army.generalsOf(s, 'player').concat(G.Army.generalsOf(s, 'enemy'))) {
    for (const k of ['str', 'vit', 'int', 'gov']) assert(g.general[k] >= 1 && g.general[k] <= 99, k);
    assert(g.general.age >= 16, 'age');
  }
});

test('이동 속도: 해로가 육로·도보보다 빠르고, 육상은 landUnitMult만큼 감속', () => {
  const s = fresh();
  const seoul = city(s, 'seoul');
  const land = G.Routes.segmentSpeed(s, 'land', seoul.x, seoul.y), walk = G.Routes.segmentSpeed(s, 'walk', seoul.x, seoul.y);
  const sea = G.Routes.segmentSpeed(s, 'sea', 0, 0);
  assert(sea >= land * 2.5 && land > walk, `sea ${sea} land ${land} walk ${walk}`);
  assert(land <= C.route.landSpeed * C.route.landUnitMult + 1e-9, 'land not slowed');
});

test('배 무역: 항구가 상선을 보내 도착하면 금·누적 재정·시장 레벨 증가, 시장이 금 수입을 올림', () => {
  const s = fresh();
  s.squads = []; // 약탈 방지
  const seoul = city(s, 'seoul'), sh = city(s, 'shanghai');
  sh.owner = 'player'; G.Routes.updateSupply(s);
  const gold0 = s.factions.player.gold, inc0 = G.Sim.baseIncome(seoul).gold;
  let delivered = 0;
  for (let i = 0; i < 1200 && !delivered; i++) { run(s, 0.1); delivered = seoul.market; }
  assert(seoul.market >= 1, 'market ' + seoul.market);
  assert(s.factions.player.gold > gold0, 'gold');
  assert(seoul.tradeRate > 0 && seoul.treasury > 0, 'trade rate/treasury');
  assert(G.Sim.baseIncome(seoul).gold > inc0, 'market bonus');
  const r = G.Cities.report(s, seoul);
  assert(r.port >= 1 && Math.abs(r.tax + r.market + r.trade - r.gold) < 1e-9, 'report');
});

test('배 무역: 적 도시로는 출항하지 않고, 항해 중 적 부대가 다가오면 약탈', () => {
  const s = fresh();
  s.squads = [];
  const seoul = city(s, 'seoul');
  for (const p of G.Trade.partners(s, seoul)) assert(p.other.owner !== 'enemy', 'enemy partner');
  city(s, 'shanghai').owner = 'player'; G.Routes.updateSupply(s);
  const ship = G.Trade.launch(s, seoul);
  assert(ship, 'launch');
  const e = G.createSquad(s, 'enemy', 'sword', ship.x, ship.y, 10);
  run(s, 0.1);
  assert(!s.ships.includes(ship), 'ship not raided');
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
