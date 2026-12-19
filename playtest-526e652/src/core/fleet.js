// 위임선은 각자 화물·운용금을 보유하고, Market을 통해 같은 장부에서 거래한다.
var G = globalThis.G = globalThis.G || {};

G.Fleet = (() => {
  const RETRY = 600e3;
  const SHIP = { hull: 0, cannon: 0, sail: 0, hold: 0 };
  const legKey = (from, to, good) => [from, to, good].join('.');
  const money = n => Number.isFinite(n) && n >= 0 ? n : 0;
  const positiveInt = n => Number.isSafeInteger(n) && n > 0;
  const open = (s, id) => Object.hasOwn(G.DATA.portById, id) && G.DATA.portById[id].area <= G.Routes.areaOf(s);
  const reasons = ['buy-price', 'sell-price', 'stock', 'funds', 'unsafe'];
  const COOLDOWN = 8 * 3600;
  const MAX_QTY = 2, MAX_CAPITAL = 60;

  function safePath(from, to, now) {
    const path = G.Routes.path(from, to, now);
    return path && G.Routes.pathLanes(path).every(lane => !G.BAL.pirate.chance[G.Routes.threat(lane)]) ? path : null;
  }

  function allowed(s, from, to, good) {
    return from !== to && open(s, from) && open(s, to) && Object.hasOwn(G.DATA.goodById, good)
      && !G.Market.isRestricted(from, good) && !G.Market.isRestricted(to, good);
  }

  function order(s, key, values) {
    const route = s.routeCandidates[key];
    if (!route || !values || !positiveInt(values.qty) || values.qty > G.BAL.ship.baseCapacity
      || !(money(values.maxBuy) > 0) || !(money(values.minSell) > 0)) return null;
    return { ...route, qty: values.qty, maxBuy: values.maxBuy, minSell: values.minSell };
  }

  function actor(s, ship) {
    return {
      ...s, fleet: [], clear: { ...s.clear }, ship: SHIP, officers: {}, roster: [], gold: ship.gold, hold: ship.hold,
      settings: { manual: true }, bulkTrade: 0, exp: null, log: [], stats: { tradeProfit: 0 },
      voyage: { route: ship.orders.map(o => o.from), leg: ship.leg, port: ship.port, tripCost: 0 },
    };
  }

  function tryOrder(a, o, side, now) {
    const M = G.Market, buy = side === 'buy', price = buy ? o.maxBuy : o.minSell;
    const q = M.fleetQuote(a, a.voyage.port, o.good, side, 1, now);
    let qty = buy ? Math.min(o.qty, q.maxQty) : q.maxQty;
    if (!qty) return { reason: q.stock ? 'funds' : 'stock' };
    let prior = 0;
    for (let n = 1; n <= qty; n++) {
      const { total } = M.fleetQuote(a, a.voyage.port, o.good, side, n, now);
      if (buy ? total - prior > price : total - prior < price) {
        if (!buy || n === 1) return { reason: buy ? 'buy-price' : 'sell-price' };
        qty = n - 1;
        break;
      }
      prior = total;
    }
    if (!buy && prior < a.hold[o.good].cost) return { reason: 'sell-price' };
    return M.fleetTrade(a, a.voyage.port, o.good, side, qty, now);
  }

  function wait(ship, now, reason) {
    ship.reason = reason;
    ship.next = now + RETRY;
  }

  function depart(s, ship, a, path, now, reposition = false) {
    const dest = path.nodes.at(-1);
    const { sec } = G.Routes.timing(a, path, now);
    const encounter = G.Sim.depart(a, 'offline', path, now);
    ship.dest = dest;
    ship.phase = reposition ? 'reposition' : 'sail';
    ship.next = now + (sec + (encounter?.delay || 0)) * 1000;
    ship.reason = null;
    ship.gold = a.gold;
    ship.voyageCost += encounter?.fee || 0;
    ship.delay += encounter?.delay || 0;
    s.seed = a.seed;
    if (!ship.limited) s.clear = a.clear;
  }

  function stop(s, ship) {
    s.gold += ship.gold;
    ship.gold = 0;
    ship.orders = null;
    ship.next = null;
    ship.phase = 'idle';
    ship.dest = null;
    ship.reason = null;
    ship.stop = false;
  }

  function finish(s, ship) {
    const gross = ship.gold - ship.opening;
    const fee = G.Fleet.operatingFee(gross);
    const net = gross - fee;
    if (net > 0) {
      s.gold += net;
      ship.gold = ship.opening;
    }
    s.stats.tradeProfit += net;
    ship.count++;
    ship.profit += net;
    ship.fee += fee;
    const { from, to, good } = ship.orders[0];
    const round = ship.last = { from, to, good, bought: ship.bought, sold: ship.sold, cost: ship.voyageCost, delay: ship.delay, fee, net };
    ship.opening = ship.gold;
    ship.bought = ship.sold = ship.voyageCost = ship.delay = 0;
    stop(s, ship);
    return round;
  }

  return {
    price: 300,
    retryMs: RETRY,
    maxQty: MAX_QTY, maxCapital: MAX_CAPITAL,
    eligible(s, o, now = G.Market.now()) {
      if (!o || !allowed(s, o.from, o.to, o.good) || G.DATA.goodById[o.good].grade === 'rare') return false;
      G.Routes.sync(s);
      return !!(safePath(o.from, o.to, now) && safePath(o.to, o.from, now));
    },
    advance(s, dt) { s.fleetCooldown = Math.max(0, s.fleetCooldown - dt); },
    slots(s) { return G.Fame.tier(s.fame).slots; },

    init(s) { s.fleet = []; s.routeCandidates = {}; s.offlineThrough = null; s.fleetCooldown = 0; },
    snapshot(s) {
      return { ships: s.fleet, candidates: s.routeCandidates, offlineThrough: s.offlineThrough, cooldown: s.fleetCooldown };
    },

    record(s, from, to, good) {
      if (allowed(s, from, to, good)) s.routeCandidates[legKey(from, to, good)] = { from, to, good };
    },

    purchase(s) {
      if (!s.settings.manual || !s.voyage.docked || s.exp || s.gold < this.price || s.fleet.length >= this.slots(s)) return false;
      s.gold -= this.price;
      s.fleet.push({
        id: s.fleet.length + 2, port: G.Sim.dockPort(s), phase: 'idle', next: null, orders: null,
        gold: 0, hold: {}, count: 0, profit: 0, fee: 0, voyageCost: 0, delay: 0,
        bought: 0, sold: 0, last: null, reason: null,
      });
      return true;
    },

    register(s, id, out, back, funds, now = G.Market.now()) {
      const ship = s.fleet.find(v => v.id === id);
      const first = order(s, out?.key, out);
      if (!s.settings.manual || !ship || s.fleet.some(v => v.orders) || s.fleetCooldown > 0 || back
        || Object.keys(ship.hold).length || !first || first.qty > MAX_QTY || !positiveInt(funds) || funds > Math.min(s.gold, MAX_CAPITAL)
        || !this.eligible(s, first, now) || (ship.port !== first.from && !safePath(ship.port, first.from, now))) return false;
      s.gold -= funds;
      s.fleetCooldown = COOLDOWN;
      Object.assign(ship, {
        orders: [first, { from: first.to, to: first.from }], limited: true, leg: 0, gold: funds, opening: funds,
        phase: 'buy', next: now, bought: 0, sold: 0, voyageCost: 0, delay: 0, reason: null, stop: false,
      });
      return true;
    },

    update(s, id, out, back) {
      const ship = s.fleet.find(v => v.id === id);
      if (!ship?.orders) return false;
      const values = [out, back];
      const orders = ship.orders.map((o, i) => o.good ? order(s, legKey(o.from, o.to, o.good), values[i]) : o);
      if (orders.some(o => !o) || (ship.limited && orders[0].qty > MAX_QTY)) return false;
      ship.orders = orders;
      return true;
    },

    fund(s, id, amount) {
      const ship = s.fleet.find(v => v.id === id);
      if (!ship?.orders || ship.limited || !positiveInt(amount) || amount > s.gold) return false;
      s.gold -= amount;
      ship.gold += amount;
      ship.opening += amount;
      return true;
    },

    requestStop(s, id) {
      const ship = s.fleet.find(v => v.id === id);
      if (!ship?.orders) return false;
      if (ship.phase === 'buy' && ship.leg === 0 && !ship.bought && !Object.keys(ship.hold).length) stop(s, ship);
      else ship.stop = true;
      return true;
    },

    next(s, until) {
      let first = null;
      for (const ship of s.fleet) {
        if (ship.next != null && ship.next <= until && (!first || ship.next < first.next
          || (ship.next === first.next && ship.id < first.id))) first = ship;
      }
      return first;
    },

    run(s, ship, now) {
      const a = actor(s, ship), o = ship.orders[ship.leg];
      if (ship.phase === 'sail' || ship.phase === 'reposition') {
        ship.port = ship.dest;
        a.voyage.port = ship.port;
        ship.phase = ship.phase === 'sail' ? 'sell' : 'buy';
        ship.dest = null;
        G.Market.observe(a, ship.port, now);
      }
      if (ship.phase === 'sell') {

        if (o.good && ship.hold[o.good]) {
          const result = tryOrder(a, o, 'sell', now);
          if (!result.ok) { wait(ship, now, result.reason); return; }
          ship.sold += result.entry.sold.revenue;
          ship.gold = a.gold;
        }
        ship.leg = 1 - ship.leg;
        if (ship.leg === 0) {
          return finish(s, ship);
        }
        ship.phase = 'buy';
        ship.reason = null;
        ship.next = now + G.BAL.voyage.dockSec * 1000;
        return;
      }

      if (ship.stop && ship.leg === 0 && !Object.keys(ship.hold).length) { stop(s, ship); return; }
      const reposition = ship.port !== o.from;
      const dest = reposition ? o.from : o.to;
      const path = safePath(ship.port, dest, now);
      if (!path) {
        if (!ship.limited && !Object.keys(ship.hold).length) {
          if (ship.bought || ship.sold) return finish(s, ship);
          stop(s, ship);
        } else wait(ship, now, 'unsafe');
        return;
      }
      if (reposition) { depart(s, ship, a, path, now, true); return; }
      if (o.good && G.DATA.goodById[o.good].grade !== 'rare' && !(ship.stop && ship.leg === 1)) {
        const result = tryOrder(a, o, 'buy', now);
        if (!result.ok) { wait(ship, now, result.reason); return; }
        ship.bought += result.total;
      }
      depart(s, ship, a, path, now);
    },

    operatingFee(profit) { return Math.max(0, profit) * 0.20; },

    clean(s, raw) {
      s.fleetCooldown = Math.min(COOLDOWN, money(raw.cooldown));
      for (const c of Object.values(raw.candidates || {})) {
        if (c) this.record(s, c.from, c.to, c.good);
      }
      s.offlineThrough = Number.isFinite(raw.offlineThrough) && raw.offlineThrough >= 0 ? raw.offlineThrough : null;
      if (!Array.isArray(raw.ships)) return;
      for (const v of raw.ships) {
        if (!v || !open(s, v.port)) continue;
        const ship = {
          id: s.fleet.length + 2, port: v.port, gold: money(v.gold), hold: {}, phase: 'idle', next: null, orders: null,
          count: Math.floor(money(v.count)), profit: Number.isFinite(v.profit) ? v.profit : 0, fee: money(v.fee),
          bought: money(v.bought), sold: money(v.sold), voyageCost: money(v.voyageCost), delay: money(v.delay),
          last: v.last && Object.fromEntries(['bought', 'sold', 'cost', 'delay', 'fee', 'net'].map(k =>
            [k, Number.isFinite(v.last[k]) ? v.last[k] : 0])),
          limited: v.limited === true,
          reason: reasons.includes(v.reason) ? v.reason : null,
        };
        if (v.last && allowed(s, v.last.from, v.last.to, v.last.good)) {
          Object.assign(ship.last, { from: v.last.from, to: v.last.to, good: v.last.good });
        }
        for (const [good, cargo] of Object.entries(v.hold || {})) {
          if (Object.hasOwn(G.DATA.goodById, good) && positiveInt(cargo?.qty)
              && cargo.qty * G.DATA.goodById[good].w <= G.BAL.ship.baseCapacity) {
            ship.hold[good] = { qty: cargo.qty, cost: money(cargo.cost) };
          }
        }
        s.fleet.push(ship);
        const pick = o => o && order(s, legKey(o.from, o.to, o.good), o);
        const first = pick(v.orders?.[0]), back = v.orders?.[1], second = pick(back);
        if (!first || !back || back.from !== first.to || back.to !== first.from || (back.good && !second)
          || !['buy', 'sail', 'sell', 'reposition'].includes(v.phase) || !Number.isFinite(v.next) || v.next < 0) {
          stop(s, ship);
          continue;
        }
        const leg = v.leg === 1 ? 1 : 0;
        const orders = [first, second || { from: first.to, to: first.from }];
        const o = orders[leg];
        if ((v.phase === 'sail' && (v.port !== o.from || v.dest !== o.to))
          || (v.phase === 'sell' && v.port !== o.to)
          || (v.phase === 'reposition' && (leg !== 0 || v.port === o.from || v.dest !== o.from))) {
          stop(s, ship);
          continue;
        }
        const dest = ['sail', 'reposition'].includes(v.phase) ? v.dest : null;
        Object.assign(ship, { orders, leg, phase: v.phase, next: v.next, dest, opening: money(v.opening), stop: v.stop === true });
      }
    },
  };
})();
