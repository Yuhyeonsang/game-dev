// 수동 교역, 관측 장부와 흥정 (DOM 없음). 시장 시각은 저장 시각과 같은 밀리초 단위다.
var G = globalThis.G = globalThis.G || {};

G.Market = (() => {
  const SLOT = 1800e3, DAY = 24 * 3600e3, OFFER = 30e3;
  const STOCK = 40, DEMAND = 40, INSPECTION = 0.20;
  const outcomes = [
    { label: '하락', mul: 0.65, probability: 0.30 },
    { label: '보통', mul: 1.15, probability: 0.45 },
    { label: '상승', mul: 1.75, probability: 0.25 },
  ];
  const own = (obj, key) => obj != null && Object.prototype.hasOwnProperty.call(obj, key);
  const valid = (port, good) => own(G.DATA.portById, port) && own(G.DATA.goodById, good);
  const slotOf = now => Math.floor(now / SLOT);
  const weight = good => G.DATA.goodById[good].w || 1;
  const quantity = n => Number.isSafeInteger(n) && n > 0;
  const nonnegative = (n, fallback = 0) => Number.isFinite(n) && n >= 0 ? n : fallback;
  const demandSize = (port, good) => api.isRare(port, good) ? Math.max(1, Math.floor(DEMAND * 0.30)) : DEMAND;
  const canStock = (port, good) => !api.isRare(port, good)
    && (!G.DATA.goodById[good].expansion || !!api.supply(port, good));

  function draw(seed, key) {
    let hash = 2166136261 ^ seed;
    for (const c of key) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619);
    hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
    return ((hash ^ (hash >>> 13)) >>> 0) / 4294967296;
  }
  const failure = (reason, extra) => ({ ok: false, reason, total: 0, profit: 0, ...extra });
  const adjusted = (total, side, pct) => Math.floor(total * (100 + (side === 'sell' ? pct : -pct)) / 100);

  function withArea(s, fn) {
    const previous = G.Routes.maxArea;
    G.Routes.sync(s);
    try { return fn(); } finally { G.Routes.maxArea = previous; }
  }

  function atMarket(s, port) {
    const V = s.voyage;
    return s.settings?.manual === true && V?.docked === true && !V.sailing && G.Sim.dockPort(s) === port;
  }

  function merchant(s, port, shop) {
    const p = own(G.DATA.portById, port) && G.DATA.portById[port];
    const type = p && p.shops.find(x => x.id === shop);
    if (!type) return null;
    const i = G.DATA.shops.indexOf(type);
    const names = G.DATA.nationById[p.nation].names;
    const visits = s.shopTrust[port + '.' + shop]?.visits || 0;
    return { ...type, person: names[(G.DATA.ports.indexOf(p) + i) % names.length], visits,
      discount: visits >= 4 ? 7 : visits >= 2 ? 5 : 3 };
  }

  function haggleTerms(s, port, shop) {
    const style = merchant(s, port, shop)?.style;
    const rep = s.rep[port], cap = rep < 30 ? 2 : rep < 70 ? 4 : 6;
    if (style === '꼼꼼형') return { min: 3, total: 60, cap: Math.max(2, cap - 2) };
    if (style === '수량 중시형') return { min: 5, total: 60, cap: cap + 2 };
    if (style === '과감형') return { min: 4, total: 60, cap: cap + 2, noCounter: true };
    return { min: 10, total: 150, cap };
  }

  function rareMul(s, key, slot) {
    const saved = s.rare[key];
    if (saved && saved.slot === slot) return saved.mul;
    const roll = draw(s.marketSeed, key + ':' + slot);
    const mul = outcomes[roll < 0.30 ? 0 : roll < 0.75 ? 1 : 2].mul;
    s.rare[key] = { slot, mul };
    return mul;
  }

  function market(s, port, good, now) {
    const key = port + '.' + good, slot = slotOf(now), row = s.market[key];
    const size = demandSize(port, good);
    const recovery = row ? Math.pow(0.75, Math.max(0, slot - row.slot)) : 1;
    const legacy = Math.max(0, Math.min(1, (1 - G.Trade.demand(s, port, good)) / 0.20));
    const favored = G.Trade.newsQty(s, port, good, Number.MAX_SAFE_INTEGER);
    return {
      key, slot, size, rev: row?.rev || 0,
      stockUsed: (row?.stockUsed || 0) * recovery,
      sold: (row ? row.sold : size * legacy) * recovery,
      base: G.Trade.price(port, good, now),
      mul: api.isRestricted(port, good) ? 1.8 : api.isRare(port, good) ? rareMul(s, key, slot) : 1,
      friend: nonnegative(s.friend?.[port]), fixed: !!s.friendFixed,
      favored, newsMul: favored ? s.news.mul : 1,
      newsUntil: favored ? now + s.news.left * 1000 : 0,
    };
  }

  // 한 단위씩 변하는 호가의 누적합. 반올림한 누적합의 차를 쓰므로 같은 조건에서 분할 합계가 보존된다.
  function curve(base, offset, size, qty, direction) {
    const start = Math.floor(offset), phase = offset - start;
    const prefix = n => {
      const ramp = Math.min(n, Math.ceil(size - phase));
      const movement = (ramp * (phase + (ramp - 1) / 2)) / size + n - ramp;
      return Math.round(base * (n + direction * 0.20 * movement));
    };
    return prefix(start + qty) - prefix(start);
  }

  function saleTotal(m, qty, mul = m.mul, favored = m.favored) {
    let total = 0;
    for (let i = 0; i < qty; i++) {
      const friend = m.friend + (m.fixed ? 0 : i);
      const level = G.BAL.friend.at.filter(at => friend >= at).length;
      const base = m.base * mul * (1 + level * G.BAL.friend.per) * (i < favored ? m.newsMul : 1);
      total += curve(base, Math.min(m.size, m.sold + i), m.size, 1, -1);
    }
    return total;
  }

  function sellUnit(s, port, good, m) {
    return G.Trade.sellPrice(s, port, good, 1, {
      base: m.base * m.mul,
      demand: 1 - 0.20 * m.sold / m.size,
    });
  }

  function pricing(s, port, good, side, qty, now, shop = null) {
    const seller = shop === null ? null : merchant(s, port, shop);
    if (!valid(port, good) || (side !== 'buy' && side !== 'sell') ||
      (shop !== null && (!seller || G.DATA.goodById[good].shop !== shop))) {
      return { quote: { unit: null, total: null, maxQty: 0 } };
    }
    const m = market(s, port, good, now);
    const buy = side === 'buy';
    const stock = canStock(port, good) && (!seller || (api.supply(port, good) && !api.isRestricted(port, good))) ? Math.max(0, Math.floor(STOCK - m.stockUsed + 1e-9)) : 0;
    const limit = buy ? Math.min(stock, Math.floor(api.holdFree(s) / weight(good))) : (s.hold?.[good]?.qty || 0);
    const discount = buy ? seller?.discount || 0 : 0;
    const totalAt = buy ? n => {
      const total = curve(m.base, m.stockUsed, STOCK, n, 1);
      return total - Math.floor(total * discount / 100);
    } : n => saleTotal(m, n);
    let maxQty = limit;
    if (buy) {
      let low = 0;
      while (low < maxQty) {
        const mid = Math.ceil((low + maxQty) / 2);
        if (totalAt(mid) <= s.gold) low = mid;
        else maxQty = mid - 1;
      }
    }
    const unit = buy ? m.base * (1 + 0.20 * m.stockUsed / STOCK) * (1 - discount / 100) : sellUnit(s, port, good, m);
    const version = [m.slot, m.rev, m.stockUsed, m.sold, m.base, m.mul, m.friend, m.fixed, m.favored, m.newsMul,
      ...(shop ? [shop, discount] : [])].join('|');
    const total = quantity(qty) && qty <= limit ? totalAt(qty) : null;
    return { m, quote: { port, good, side, qty, unit, total, maxQty, stock, version, rareMul: m.mul, shop } };
  }

  function offerQuote(q, pct, expiresAt) {
    return { ...q, baseTotal: q.total, total: adjusted(q.total, q.side, pct), pct, expiresAt };
  }

  function offerGain(s, port, now) {
    const h = s.haggles[port];
    h.gains = h.gains.filter(x => x.t > now - DAY);
    const used = h.gains.reduce((sum, x) => sum + x.gain, 0);
    const gain = Math.min(2, 6 - used, 100 - s.rep[port]);
    if (gain > 0) {
      s.rep[port] += gain;
      h.gains.push({ t: now, gain });
    }
    delete h.pending;
  }

  function trade(s, port, good, side, qty, adj, now = api.now(), delegated = false, shop = null) {
    if (delegated && api.isRestricted(port, good)) return failure('restricted');
    if (!delegated && !atMarket(s, port)) return failure('not-docked');
    if (!quantity(qty)) return failure('invalid-qty');
    const { m, quote: q } = pricing(s, port, good, side, qty, now, shop);
    if (!m) return failure('invalid-market');
    let total = q.total;
    const useOffer = adj !== 0;
    if (useOffer) {
      const pct = typeof adj === 'object' && adj !== null ? adj.pct : adj;
      const h = s.haggles[port], p = h?.pending;
      if (p && (p.shop ?? null) !== shop) return failure('invalid-offer', { quote: q });
      if (!p || now >= p.expiresAt || p.good !== good || p.side !== side || p.qty !== qty || p.pct !== pct) {
        if (h) delete h.pending;
        return failure('invalid-offer', { quote: q });
      }
      if (p.version !== q.version || p.maxQty !== q.maxQty || p.baseTotal !== q.total) {
        if (p.refreshed || qty > q.maxQty || q.total === null) {
          delete h.pending;
          return failure('offer-ended', { quote: q });
        }
        Object.assign(p, { version: q.version, maxQty: q.maxQty, baseTotal: q.total, refreshed: true });
        return failure('requote', { quote: offerQuote(q, pct, p.expiresAt) });
      }
      total = adjusted(q.total, side, pct);
    }
    if (qty > q.maxQty || total === null) return failure('insufficient-quantity', { quote: q });

    const entry = { port, sold: null, bought: null, supplies: 0, gain: 0 };
    const row = { slot: m.slot, stockUsed: m.stockUsed, sold: m.sold, rev: m.rev + 1 };
    let profit = 0;
    if (side === 'buy') {
      const cargo = s.hold[good] || { qty: 0, cost: 0 };
      s.gold -= total;
      s.hold[good] = { qty: cargo.qty + qty, cost: cargo.cost + total };
      row.stockUsed = Math.min(STOCK, row.stockUsed + qty);
      entry.bought = { good, qty, price: total / qty, total };
      if (!delegated) {
        const sources = s.cargoSources;
        sources[good] = !cargo.qty || sources[good] === port ? port : null;
        const carried = s.voyage.lastTrip?.carried;
        if (carried) delete carried[good];
        s.tutorial.step = Math.max(s.tutorial.step, 1);
      }
    } else {
      const cargo = s.hold[good], cost = qty === cargo.qty ? cargo.cost : cargo.cost * qty / cargo.qty;
      profit = G.Trade.netProfit(s, total, cost, entry);
      const revenue = Math.round(cost + profit);
      s.gold += revenue;
      s.stats.tradeProfit += profit;
      if (qty === cargo.qty) delete s.hold[good];
      else s.hold[good] = { qty: cargo.qty - qty, cost: cargo.cost - cost };
      if (m.favored) s.news.cap -= Math.min(m.favored, qty);
      if (!s.friendFixed) s.friend[port] = m.friend + qty;
      const friendBefore = G.BAL.friend.at.filter(at => m.friend >= at).length;
      const friendAfter = G.Trade.friendLv(s, port);
      if (friendAfter > friendBefore) entry.friendUp = friendAfter;
      row.sold = Math.min(m.size, row.sold + qty);
      s.demand[m.key] = 1 - 0.20 * row.sold / m.size;
      entry.sold = { good, qty, revenue, profit, cost, total };
      entry.gain = profit;
      if (!delegated) {
        const source = s.cargoSources[good], key = port + '.' + shop;
        const trust = s.shopTrust[key];
        if (shop && qty >= 5 && source && source !== port && !api.isRestricted(port, good)
          && (trust?.slot ?? -1) < m.slot && (trust?.visits || 0) < 4) {
          s.shopTrust[key] = { visits: (trust?.visits || 0) + 1, slot: m.slot };
          entry.shopTrust = s.shopTrust[key].visits;
        }
        const delivered = G.Trade.contractDeliver(s, port, good, qty);
        if (delivered) entry.contract = delivered;
        const last = s.voyage.lastTrip;
        if (last?.port === port) {
          last.profit += profit;
          if (last.carried?.[good] && last.from && !api.isRestricted(port, good)) {
            last.carried[good].profit += total - cost;
            if (last.carried[good].profit > last.cost) G.Fleet.record(s, last.from, port, good);
          }
        }
        if (!s.hold[good]) delete s.cargoSources[good];
        s.tutorial.step = Math.max(s.tutorial.step, 3);
      }
    }
    s.market[m.key] = row;
    if (useOffer) offerGain(s, port, now);
    if (!delegated) {
      s.log.unshift(entry);
      if (s.log.length > 12) s.log.length = 12;
    }
    api.observe(s, port, now);
    return { ok: true, reason: null, total, profit, entry };
  }

  function trip(s, dest, now) {
    const from = G.Sim.dockPort(s), via = s.voyage.manualVia;
    const direct = G.Routes.path(from, dest, now);
    if (!direct || !via || via === dest) return direct;
    const out = G.Routes.path(from, via, now), onward = G.Routes.path(via, dest, now);
    if (!out || !onward) return null;
    return { nodes: out.nodes.concat(onward.nodes.slice(1)), segs: out.segs.concat(onward.segs), days: out.days + onward.days };
  }

  const api = {
    now() { return Date.now(); },

    init(s) {
      s.hold = {}; s.ledger = {}; s.market = {}; s.rare = {}; s.haggles = {};
      s.rep = Object.fromEntries(G.DATA.ports.map(p => [p.id, 50]));
      s.tutorial = { step: 0, skip: false };
      s.marketSeed = s.seed >>> 0;
      s.cargoSources = {};
      s.shopTrust = {};
      G.Fleet.init(s);
    },

    holdUsed(s) {
      return G.DATA.goods.reduce((used, g) => used + (s.hold?.[g.id]?.qty || 0) * weight(g.id), 0);
    },
    holdFree(s) { return Math.max(0, G.State.derived(s).capacity - this.holdUsed(s)); },
    supply(port, good) {
      return valid(port, good) ? G.DATA.portById[port].supply[good] || null : null;
    },
    isRestricted(port, good) { return valid(port, good) && G.DATA.portById[port].restricted.includes(good); },
    isRare(port, good) {
      return valid(port, good) && G.DATA.goodById[good].grade === 'rare' && !this.supply(port, good)
        && !this.isRestricted(port, good) && own(G.DATA.portById[port].rareBuyers, good);
    },
    fleetQuote(s, port, good, side, qty, now) { return pricing(s, port, good, side, qty, now).quote; },
    fleetTrade(s, port, good, side, qty, now) { return trade(s, port, good, side, qty, 0, now, true); },

    inspectionRisk(s, port) {
      const goods = Object.keys(s.hold).filter(good => this.isRestricted(port, good));
      return goods.length ? { goods, cost: goods.reduce((cost, good) => cost + s.hold[good].cost, 0), probability: INSPECTION } : null;
    },
    inspect(s, port) {
      const V = s.voyage, risk = this.inspectionRisk(s, port);
      if (!risk || (V.inspection && V.inspection.id === V.tripId)) return null;
      V.tripId ||= 1;
      const caught = draw(s.marketSeed, 'inspection:' + V.tripId + ':' + port) < INSPECTION;
      V.inspection = { id: V.tripId, port, caught, cost: caught ? risk.cost : 0 };
      if (caught) {
        for (const good of risk.goods) {
          delete s.hold[good];
          delete s.cargoSources[good];
        }
      }
      return V.inspection;
    },
    merchant,
    haggleTerms,
    canHaggle(s, q) {
      if (!q || !atMarket(s, q.port)) return false;
      const terms = haggleTerms(s, q.port, q.shop);
      return q.qty >= terms.min && q.qty <= q.maxQty && q.total >= terms.total
        && (s.haggles[q.port]?.slot ?? -1) < slotOf(this.now());
    },
    quote(s, port, good, side, qty, shop = null) { return pricing(s, port, good, side, qty, this.now(), shop).quote; },
    buy(s, port, good, qty, adj = 0, shop = null) { return trade(s, port, good, 'buy', qty, adj, this.now(), false, shop); },
    sell(s, port, good, qty, adj = 0, shop = null) { return trade(s, port, good, 'sell', qty, adj, this.now(), false, shop); },

    observe(s, port, now = this.now()) {
      if (!own(G.DATA.portById, port)) return;
      const prices = {};
      for (const g of G.DATA.goods) {
        const m = market(s, port, g.id, now);
        prices[g.id] = {
          buy: m.base * (1 + 0.20 * m.stockUsed / STOCK),
          sell: sellUnit(s, port, g.id, m),
          base: m.base, mul: m.mul, sold: m.sold, size: m.size,
          friend: m.friend, fixed: m.fixed, favored: m.favored, newsMul: m.newsMul, newsUntil: m.newsUntil,
        };
      }
      s.ledger[port] = { t: now, prices };
    },

    observeStart(s, now = this.now()) {
      withArea(s, () => {
        const from = G.Sim.dockPort(s);
        const nearby = G.Routes.openPorts().map(p => {
          const path = G.Routes.path(from, p.id, now);
          return path && { id: p.id, days: path.days / G.Trade.windMul(from, p.id, now) };
        }).filter(Boolean).sort((a, b) => a.days - b.days).slice(0, 2);
        for (const port of [from, ...nearby.map(p => p.id)]) this.observe(s, port, now);
      });
    },

    seenInfo(s, port) {
      const seen = own(s.ledger, port) ? s.ledger[port] : null;
      if (!seen) return { prices: null, ageSec: null, stale: false, unknown: true };
      const ageSec = Math.max(0, (this.now() - seen.t) / 1000);
      return { prices: seen.prices, observedAt: seen.t, ageSec, stale: ageSec >= 1800, unknown: false };
    },

    sail(s, dest) {
      if (!s.voyage || !atMarket(s, G.Sim.dockPort(s))) return failure('not-docked');
      return withArea(s, () => {
        const now = this.now(), path = trip(s, dest, now);
        if (!path) return failure('unreachable');
        const V = s.voyage;
        V.docked = false;
        V.manualVia = null;
        V.tripCost = 0;
        V.lastTrip = null;
        V.tripId = (V.tripId || 0) + 1;
        V.inspection = null;
        s.tutorial.step = Math.max(s.tutorial.step, 2);
        const encounter = G.Sim.depart(s, 'live', path, now);
        return { ok: true, path, encounter };
      });
    },

    estimateTrip(s, dest) {
      const invalid = { days: null, sec: null, profit: null, scenarios: [] };
      if (!s.voyage || s.voyage.sailing) return invalid;
      return withArea(s, () => {
        const now = this.now(), path = trip(s, dest, now);
        if (!path) return invalid;
        const sec = path.days / (G.State.derived(s).daysPerSec * G.Trade.windMul(path.nodes[0], dest, now));
        const threat = Math.max(0, ...G.Routes.pathLanes(path).map(l => G.Routes.threat(l, s)));
        const risk = G.BAL.pirate.chance[threat] || 0;
        const fees = risk ? risk * Math.min(s.gold, G.Trade.estimate(s, null, now).goldPerSec * G.BAL.pirate.feeSec) : 0;
        const result = { days: path.days, sec, supplies: 0, risk, fees, profit: null, scenarios: [] };
        const seen = this.seenInfo(s, dest);
        const cargo = Object.entries(s.hold || {});
        const arrival = now + sec * 1000;
        result.inspection = this.inspectionRisk(s, dest);
        const rareGoods = cargo.filter(([good]) => this.isRare(dest, good));
        const news = s.news;
        const revealedGood = news?.port === dest && news.left > 0 && rareGoods.some(([good]) => good === news.good)
          ? news.good : null;
        const revealed = revealedGood ? market(s, dest, revealedGood, now) : null;
        const fixedGood = revealed && arrival < revealed.newsUntil ? revealedGood : null;
        if (revealed) {
          result.rareNews = {
            good: revealedGood, unit: sellUnit(s, dest, revealedGood, revealed), expiresAt: revealed.newsUntil,
          };
        }
        const reference = good => (good === revealedGood ? revealed : seen.prices?.[good]) || {
          base: G.Trade.price(dest, good, now), size: demandSize(dest, good), sold: 0,
          friend: 0, fixed: false, favored: 0, newsMul: 1, newsUntil: 0,
        };
        const observed = cargo.every(([good]) => good === revealedGood || seen.prices?.[good]);
        const projected = rare => cargo.reduce((profit, [good, c]) => {
          const m = reference(good);
          const mul = this.isRestricted(dest, good) ? 1.8
            : this.isRare(dest, good) ? (good === fixedGood ? m.mul : rare ?? m.mul) : 1;
          const revenue = saleTotal(m, c.qty, mul, arrival < m.newsUntil ? m.favored : 0);
          return profit + G.Trade.netProfit(s, revenue, c.cost);
        }, -fees);
        if (observed) result.profit = projected();
        if (rareGoods.some(([good]) => good !== fixedGood)) {
          result.scenarioBasis = observed ? 'cargo-observed'
            : cargo.length === 1 && cargo[0][0] === 'silver' ? 'silver-base' : 'cargo-base';
          result.scenarios = outcomes.map(o => ({ ...o, profit: projected(o.mul) }));
        }
        return result;
      });
    },

    haggle(s, port, good, side, qty, pct, shop = null) {
      const now = this.now();
      const q = pricing(s, port, good, side, qty, now, shop).quote;
      const reject = reason => ({ result: 'reject', pct: 0, quote: q, reason });
      const { min, total, cap: limit, noCounter } = haggleTerms(s, port, shop);
      if (!atMarket(s, port) || ![2, 4, 6, 8].includes(pct) || qty < min || qty > q.maxQty || !(q.total >= total)) return reject('ineligible');
      const slot = slotOf(now), h = s.haggles[port] || { slot: -1, gains: [] };
      if (h.slot >= slot) return reject('cooldown');
      h.slot = slot;
      delete h.pending;
      s.haggles[port] = h;
      const rep = s.rep[port];
      if (pct >= limit + 4 || (noCounter && pct > limit)) {
        s.rep[port] = Math.max(0, rep - 5);
        return reject('over-limit');
      }
      const counter = pct > limit;
      const agreed = counter ? limit - 2 : pct;
      const expiresAt = now + OFFER;
      h.pending = { good, side, qty, shop, pct: agreed, version: q.version, maxQty: q.maxQty, baseTotal: q.total, expiresAt, refreshed: false };
      // 0% 역제안은 숫자 0(즉시 거래) 대신 반환된 quote를 adj로 전달해 체결한다.
      return { result: counter ? 'counter' : 'accept', pct: agreed, quote: offerQuote(q, agreed, expiresAt) };
    },

    clean(s) {
      const rawFleet = G.Fleet.snapshot(s);
      const rawTrust = s.shopTrust;
      const raw = { sources: s.cargoSources, hold: s.hold, ledger: s.ledger, rep: s.rep, market: s.market, rare: s.rare, haggles: s.haggles, tutorial: s.tutorial, seed: s.marketSeed };
      const V = s.voyage, manual = s.settings.manual;
      this.init(s);
      G.Fleet.clean(s, rawFleet);
      s.marketSeed = Number.isInteger(raw.seed) && raw.seed >= 0 && raw.seed <= 0xffffffff ? raw.seed : G.BAL.start.seed >>> 0;
      s.tutorial = { step: Math.min(3, Math.floor(nonnegative(raw.tutorial?.step))), skip: raw.tutorial?.skip === true };
      const legacy = manual ? V.cargo : null;
      let free = G.State.derived(s).capacity;
      for (const { id } of G.DATA.goods) {
        for (const c of [legacy?.good === id ? legacy : null, raw.hold?.[id]]) {
          if (!c || !quantity(c.qty) || nonnegative(c.cost, -1) < 0) continue;
          const qty = Math.min(c.qty, Math.floor(free / weight(id)));
          if (qty <= 0) continue;
          const prev = s.hold[id] || { qty: 0, cost: 0 };
          const cost = prev.cost + c.cost * (qty / c.qty);
          if (!Number.isFinite(cost)) continue;
          s.hold[id] = { qty: prev.qty + qty, cost };
          free -= qty * weight(id);
        }
      }
      for (const good of Object.keys(s.hold)) {
        if (!legacy || legacy.good !== good) {
          const source = raw.sources?.[good];
          if (valid(source, good)) s.cargoSources[good] = source;
        }
      }
      const now = this.now(), slot = slotOf(now);
      for (const { id: port } of G.DATA.ports) {
        for (const { id } of G.DATA.portById[port].shops) {
          const key = port + '.' + id, trust = rawTrust?.[key];
          if (trust && Number.isSafeInteger(trust.slot) && trust.slot >= 0 && trust.slot <= slot
            && Number.isInteger(trust.visits) && trust.visits >= 1 && trust.visits <= 4) {
            s.shopTrust[key] = { visits: trust.visits, slot: trust.slot };
          }
        }
        s.rep[port] = Math.min(100, Math.floor(nonnegative(raw.rep?.[port], 50)));
        const seen = raw.ledger?.[port], prices = {};
        for (const { id: good } of G.DATA.goods) {
          const key = port + '.' + good, size = demandSize(port, good), row = raw.market?.[key];
          if (row && Number.isSafeInteger(row.slot) && row.slot >= 0 && row.slot <= slot) {
            s.market[key] = { slot: row.slot, stockUsed: Math.min(STOCK, nonnegative(row.stockUsed)), sold: Math.min(size, nonnegative(row.sold)), rev: Math.floor(nonnegative(row.rev)) };
          }
          const rare = raw.rare?.[key];
          if (this.isRare(port, good) && rare && Number.isSafeInteger(rare.slot) && rare.slot >= 0
            && rare.slot <= slot && outcomes.some(o => o.mul === rare.mul)) s.rare[key] = { slot: rare.slot, mul: rare.mul };
          const p = seen?.prices?.[good];
          if (!p || nonnegative(p.buy, -1) < 0 || nonnegative(p.sell, -1) < 0) continue;
          prices[good] = {
            buy: p.buy, sell: p.sell, base: nonnegative(p.base, p.sell),
            mul: this.isRestricted(port, good) ? 1.8 : this.isRare(port, good) && outcomes.some(o => o.mul === p.mul) ? p.mul : 1,
            sold: Math.min(size, nonnegative(p.sold)), size, friend: nonnegative(p.friend), fixed: p.fixed === true,
            favored: Math.floor(nonnegative(p.favored)), newsMul: nonnegative(p.newsMul, 1), newsUntil: nonnegative(p.newsUntil),
          };
        }
        if (Object.keys(prices).length && nonnegative(seen.t, -1) >= 0) s.ledger[port] = { t: Math.min(now, seen.t), prices };
        const h = raw.haggles?.[port];
        if (!h || !Number.isSafeInteger(h.slot) || h.slot < 0 || h.slot > slot) continue;
        const gains = Array.isArray(h.gains) ? h.gains.filter(x => x && Number.isFinite(x.t) && x.t > now - DAY && x.t <= now && [1, 2].includes(x.gain)).slice(-6) : [];
        const p = h.pending;
        s.haggles[port] = { slot: h.slot, gains };
        const shop = p?.shop ?? null;
        const terms = haggleTerms(s, port, shop);
        if (p && valid(port, p.good) && ['buy', 'sell'].includes(p.side) && quantity(p.qty)
          && (shop === null || (merchant(s, port, shop) && G.DATA.goodById[p.good].shop === shop))
          && p.qty >= terms.min
          && (shop === null ? [0, 2, 4, 6] : [0, 2, 4, 6, 8]).includes(p.pct)
          && typeof p.version === 'string' && p.version.length <= 512
          && quantity(p.maxQty) && p.qty <= p.maxQty && nonnegative(p.baseTotal) >= terms.total
          && p.expiresAt > now && p.expiresAt <= now + OFFER) {
          const { good, side, qty, pct, version, maxQty, baseTotal, expiresAt } = p;
          s.haggles[port].pending = { good, side, qty, shop, pct, version, maxQty, baseTotal, expiresAt, refreshed: p.refreshed === true };
        }
      }
      if (!manual) return;
      V.cargo = null;
      const area = G.Routes.areaOf(s);
      const open = id => own(G.DATA.portById, id) && (G.DATA.portById[id].area || 1) <= area;
      V.leg = Number.isInteger(V.leg) && V.leg >= 0 && V.leg < V.route.length ? V.leg : 0;
      const path = V.path;
      const underway = V.sailing === true && path && Array.isArray(path.nodes) && path.nodes.length >= 2 && path.nodes.every(open)
        && Array.isArray(path.segs) && path.segs.length === path.nodes.length - 1 && path.segs.every(n => Number.isFinite(n) && n > 0)
        && path.nodes.slice(1).every((id, i) => G.Routes.lane(path.nodes[i], id))
        && Number.isFinite(path.days) && Math.abs(path.segs.reduce((a, b) => a + b, 0) - path.days) < 1e-6;
      const from = open(V.port) ? V.port : G.Sim.dockPort(s);
      V.port = underway ? path.nodes[0] : from;
      V.sailing = !!underway; V.docked = !underway;
      V.prog = underway ? Math.min(path.days, nonnegative(V.prog)) : 0;
      V.wind = Number.isFinite(V.wind) && V.wind > 0 ? V.wind : 1;
      V.enc = underway && Number.isFinite(V.enc) && V.enc >= 0 && V.enc <= 1 ? V.enc : null;
      V.tripCost = underway ? nonnegative(V.tripCost) : 0;
      V.manualVia = !underway && open(V.manualVia) && V.manualVia !== from ? V.manualVia : null;
      if (!underway) { V.path = null; V.pirate = null; V.pirateDelay = 0; V.dock = 0; }
      V.tripId = Number.isSafeInteger(V.tripId) && V.tripId >= 0 ? V.tripId : 0;
      const inspection = V.inspection;
      V.inspection = inspection?.id === V.tripId && open(inspection.port)
        ? { id: V.tripId, port: inspection.port, caught: inspection.caught === true, cost: nonnegative(inspection.cost) } : null;
      const last = V.lastTrip;
      V.lastTrip = null;
      if (!underway && last?.port === V.port && Number.isFinite(last.profit)) {
        const from = open(last.from) && last.from !== V.port ? last.from : null;
        const carried = {};
        for (const good of Object.keys(s.hold)) {
          if (from && s.cargoSources[good] === from && Number.isFinite(last.carried?.[good]?.profit)) {
            carried[good] = { profit: last.carried[good].profit };
          }
        }
        V.lastTrip = { port: last.port, from, cost: nonnegative(last.cost), profit: last.profit, carried };
      }
      if (V.docked && !s.ledger[V.port]) this.observe(s, V.port);
    },
  };
  return api;
})();
