const assert = require('node:assert/strict');
const test = require('node:test');

for (const file of ['data/sea', 'core/routes', 'core/trade', 'core/market', 'core/craft', 'core/fleet',
  'core/state', 'core/officer', 'core/rank', 'core/sim', 'core/expedition', 'core/quest']) {
  require('../src/' + file + '.js');
}
const { State, Market, RiskFish: F, Sim, Exp } = globalThis.G;
Market.now = () => 1765500000000;
G.Trade._noSeason = true;

function dockedStarter() {
  const s = State.create(Market.now(), { manual: true });
  assert.ok(Market.sail(s, F.near).ok);
  Sim.tick(s, 60);
  assert.equal(Sim.dockPort(s), F.near);
  return s;
}

function outerCatch(s) {
  assert.ok(F.start(s).ok);
  assert.equal(F.action(s, 'catch').ok, false);
  Sim.tick(s, 3.2);
  assert.equal(s.voyage.riskFish.phase, 'outer');
  assert.ok(F.action(s, 'catch').ok);
  assert.equal(F.action(s, 'catch').ok, false);
}

const reload = s => State.deserialize(State.serialize(s));

test('traded cargo and catch share capacity, with a viable retreat using the final slot', () => {
  const s = dockedStarter();
  assert.ok(Market.buy(s, F.near, 'fish', 5).ok);
  assert.equal(Market.holdFree(s), 0);
  assert.equal(F.start(s).ok, false);
  assert.ok(Market.sell(s, F.near, 'fish', 1).ok);
  const gold = s.gold;
  outerCatch(s);
  assert.equal(Market.holdUsed(s), 5);
  assert.equal(F.action(s, 'deeper').ok, false);
  assert.equal(s.gold, gold);
  assert.equal(Exp.startPractice(s), null);
  assert.equal(Exp.start(s, 'pirate_sea', 1), null);
  assert.equal(Market.sail(s, F.mainland).ok, false);
  assert.ok(F.action(s, 'near').ok);
  Sim.tick(s, 3.1);
  assert.equal(s.voyage.docked, false);
  assert.equal(s.gold, gold);
  const [arrival] = Sim.tick(s, 0.2);
  assert.equal(arrival.gold, 12);
  assert.equal(s.exp, null);
  assert.equal(s.gold, gold + 12);
  assert.equal(s.hold.fish.qty, 4);
});

test('inner grade and mainland pay more, with longer travel and patrol damage', () => {
  const near = dockedStarter();
  outerCatch(near);
  assert.ok(F.action(near, 'deeper').ok);
  Sim.tick(near, 4.8);
  assert.equal(near.voyage.riskFish.phase, 'inner');
  assert.ok(F.action(near, 'catch').ok);
  assert.equal(F.action(near, 'catch').ok, false);
  assert.equal(Market.holdUsed(near), 2);
  const far = reload(near), gold = far.gold;
  assert.ok(F.action(near, 'near').ok);
  assert.ok(F.action(far, 'mainland').ok);
  assert.equal(Sim.tick(near, 8.1)[0].gold, 42);
  Sim.tick(far, 8.1);
  assert.equal(far.voyage.docked, false);
  assert.equal(far.gold, gold);
  assert.ok(far.voyage.riskFish.hp < State.derived(far).maxHp);
  assert.equal(Sim.tick(far, 11)[0].gold, 67);
  assert.equal(Sim.dockPort(far), F.mainland);
  assert.equal(far.gold, gold + 67);
});

test('reload freezes the pilot offline and preserves transit, pressure, cargo, and exact-once credit', () => {
  const s = dockedStarter();
  assert.ok(F.start(s).ok);
  Sim.tick(s, 1);
  let loaded = reload(s);
  assert.deepEqual(Sim.shipPos(loaded), Sim.shipPos(s));
  Sim.applyOffline(loaded, 300);
  assert.deepEqual(Sim.shipPos(loaded), Sim.shipPos(s));
  Sim.tick(loaded, 6);
  assert.ok(F.action(loaded, 'catch').ok);
  assert.ok(F.action(loaded, 'mainland').ok);
  Sim.tick(loaded, 6);
  const mid = reload(loaded), gold = mid.gold, seed = mid.seed;
  assert.deepEqual(mid.voyage.riskFish, loaded.voyage.riskFish);
  assert.ok(mid.voyage.riskFish.hp < State.derived(mid).maxHp);
  assert.deepEqual(Sim.shipPos(mid), Sim.shipPos(loaded));
  assert.equal(F.action(mid, 'catch').ok, false);
  assert.equal(Sim.tick(mid, 60)[0].gold, 20);
  const after = reload(mid);
  assert.equal(after.seed, seed);
  assert.equal(after.gold, gold + 20);
  assert.equal(after.voyage.fishReport.gold, 20);
  assert.deepEqual(Sim.tick(after, 60), []);
  assert.equal(after.gold, gold + 20);
});

test('lingering sinks embarked goods and catch, preserves ship and money and allows restarting', () => {
  const s = dockedStarter();
  assert.ok(Market.buy(s, F.near, 'fish', 2).ok);
  s.ship.hull = 1;
  const ship = { ...s.ship }, gold = s.gold;
  outerCatch(s);
  Sim.tick(s, 9);
  assert.ok(s.voyage.riskFish.hp < State.derived(s).maxHp);
  const loaded = reload(s);
  const [report] = Sim.tick(loaded, 60);
  assert.equal(report.sunk, true);
  assert.equal(report.count, 1);
  assert.deepEqual(loaded.hold, {});
  assert.deepEqual(loaded.cargoSources, {});
  assert.deepEqual(loaded.ship, ship);
  assert.equal(loaded.gold, gold);
  assert.equal(Sim.dockPort(loaded), F.near);
  const recovered = reload(loaded);
  assert.equal(recovered.voyage.fishReport.sunk, true);
  assert.ok(F.start(recovered).ok);
  assert.equal(recovered.voyage.riskFish.hp, State.derived(recovered).maxHp);
});

test('older save, ordinary trade and deck fishing, and dock training remain available', () => {
  const s = State.create(Market.now(), { manual: true });
  assert.ok(Market.buy(s, F.mainland, 'silk', 1).ok);
  const loaded = reload(s);
  assert.equal(loaded.voyage.riskFish, null);
  assert.ok(Market.sail(loaded, F.near).ok);
  assert.ok(Sim.fish(loaded).ok);
  assert.ok(Sim.tick(loaded, 60).some(event => event.type === 'fish'));
  assert.ok(Market.sell(loaded, F.near, 'silk', 1).ok);
  assert.ok(Exp.startPractice(loaded).practice);
});

test('patrol timing reverses the preferred route and a sighting forces a bounded detour', () => {
  const clear = dockedStarter();
  outerCatch(clear);
  const fast = F.returnPlan(clear, 'near');
  assert.equal(fast.spotted, false);
  assert.ok(fast.eta < F.returnPlan(clear, 'detour').eta);
  const busy = reload(clear);
  Sim.tick(busy, 2.5);
  const short = F.returnPlan(busy, 'near'), long = F.returnPlan(busy, 'detour');
  assert.equal(short.spotted, true);
  assert.ok(long.eta < short.eta);
  assert.deepEqual(F.returnPlan(reload(busy), 'near'), short);
  const bypass = reload(busy), base = busy.voyage.riskFish.hp, gold = busy.gold;
  assert.ok(F.action(busy, 'near').ok && F.action(bypass, 'detour').ok);
  Sim.tick(busy, short.crossing - 0.01);
  assert.equal(busy.voyage.riskFish.hp, base);
  const mid = reload(busy);
  Sim.tick(mid, 0.02);
  Sim.tick(bypass, short.crossing + 0.01);
  assert.equal(mid.voyage.riskFish.hp, base - 6);
  assert.equal(bypass.voyage.riskFish.hp, base);
  assert.notDeepEqual(Sim.shipPos(mid), Sim.shipPos(bypass));
  const resumed = reload(mid);
  Sim.tick(resumed, 0.03);
  assert.equal(resumed.voyage.riskFish.hp, base - 6);
  assert.equal(resumed.exp, null);
  assert.equal(resumed.gold, gold);
  assert.equal(Sim.tick(resumed, 60)[0].gold, 12);
  assert.equal(Sim.dockPort(resumed), F.near);
  const arrived = reload(resumed);
  assert.deepEqual(Sim.tick(arrived, 60), []);
  assert.equal(arrived.gold, gold + 12);
});

test('pilot saves without a patrol clock or a selected route still dock and settle once', () => {
  const s = dockedStarter();
  outerCatch(s);
  assert.ok(F.action(s, 'near').ok);
  delete s.voyage.riskFish.patrol;
  delete s.voyage.riskFish.returnRoute;
  const older = reload(s);
  assert.equal(older.voyage.riskFish.phase, 'near');
  assert.equal(Sim.tick(older, 60)[0].gold, 12);
  assert.deepEqual(Sim.tick(reload(older), 60), []);
});
