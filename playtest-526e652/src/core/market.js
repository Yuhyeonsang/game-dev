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
  const bulkGoods = new Set(['silk', 'tea', 'cotton', 'lacquer', 'rhubarb_root', 'licorice']);
  const lotScale = (s, good) => s.bulkTrade === 1 && bulkGoods.has(good) ? 5 : 1;
  const weight = (s, good) => (G.DATA.goodById[good].w || 1) / lotScale(s, good);
  const stockSize = (s, good) => STOCK * lotScale(s, good);
  const fit = (s, good, free) => Math.floor(free / weight(s, good) + 1e-8);
  const quantity = n => Number.isSafeInteger(n) && n > 0;
  const nonnegative = (n, fallback = 0) => Number.isFinite(n) && n >= 0 ? n : fallback;
  const demandSize = (s, port, good) => (api.isRare(port, good) ? Math.max(1, Math.floor(DEMAND * 0.30)) : DEMAND) * lotScale(s, good);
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
    const scale = lotScale(s, good);
    const key = port + '.' + good + (scale > 1 ? '.bulk' : ''), slot = slotOf(now), row = s.market[key];
    const size = demandSize(s, port, good);
    const recovery = row ? Math.pow(0.75, Math.max(0, slot - row.slot)) : 1;
    const legacy = Math.max(0, Math.min(1, (1 - G.Trade.demand(s, port, good)) / 0.20));
    const favored = G.Trade.newsQty(s, port, good, Number.MAX_SAFE_INTEGER);
    return {
      bulk: s.settings.manual && !api.isRare(port, good) && !api.isRestricted(port, good),
      porcelain: port === 'ningbo' && good === 'porcelain' && !!porcelainUntil(now),
      key, slot, size, scale, stock: stockSize(s, good), rev: row?.rev || 0,
      stockUsed: (row?.stockUsed || 0) * recovery,
      sold: (row ? row.sold : size * legacy) * recovery,
      base: G.Trade.price(port, good, now) / scale,
      mul: api.isRestricted(port, good) ? 1.8 : api.isRare(port, good) ? rareMul(s, key, slot) : 1,
      friend: nonnegative(s.friend?.[port]), fixed: !!s.friendFixed,
      favored, newsMul: favored ? s.news.mul : 1,
      newsUntil: favored ? now + s.news.left * 1000 : 0,
    };
  }

  function buyTotal(m, qty, discount, supply, favored) {
    const normal = curve(m.base, m.stockUsed, m.stock, qty, 1);
    const cut = curve(m.base, m.stockUsed, m.stock, Math.min(qty, favored), 1);
    const total = normal - cut + curve(m.base * (supply?.mul ?? 1), m.stockUsed, m.stock, Math.min(qty, favored), 1);
    return total - Math.floor(total * discount / 100);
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

  // Public hourly demand adds to the raw bid before negotiation and saleMath.
  // Ledger prices stay neutral. Only the currently announced window is forecast.
  function porcelainUntil(now) {
    const hour = Math.floor(now / 3600000);
    return hour % 2 === 0 ? (hour + 1) * 3600000 : 0;
  }

  const PORCELAIN_PREMIUM = 15, PORCELAIN_CAP = 3;
  function porcelainWindow(s, now) {
    const until = porcelainUntil(now);
    const paid = s.porcelainPaid;
    return { until, unit: PORCELAIN_PREMIUM, cap: PORCELAIN_CAP,
      left: until ? PORCELAIN_CAP - (paid?.until === until ? paid.count : 0) : 0 };
  }

  function porcelainGold(s, from, port, good, now, eta, lots, qty) {
    if (from !== 'quanzhou' || port !== 'ningbo' || good !== 'porcelain' || !quantity(qty)) return 0;
    const { until, left } = porcelainWindow(s, now);
    if (left <= 0 || now + eta * 1000 >= until) return 0;
    let eligible = 0;
    for (const lot of lots) {
      if (lot.port === 'quanzhou') eligible += Math.min(qty, lot.qty);
      qty -= lot.qty;
      if (qty <= 0) break;
    }
    return Math.min(left, eligible) * PORCELAIN_PREMIUM;
  }

  function kilnWindow(s, now) {
    const until = porcelainUntil(now);
    const paid = s.kilnPaid;
    return { until, left: !until ? 0 : paid?.until === until ? 2 - paid.count : 2 };
  }

  function kilnGold(s, port, good, now, eta, lots, qty) {
    if (port !== 'ningbo' || good !== 'blue_white') return 0;
    const { until, left } = kilnWindow(s, now);
    if (!left || now + eta * 1000 >= until) return 0;
    let crafted = 0;
    for (const lot of lots) {
      if (lot.crafted) crafted += Math.min(qty, lot.qty);
      qty -= lot.qty;
      if (qty <= 0) break;
    }
    return Math.min(left, crafted) * 30;
  }

  // Fixed payment after ordinary negotiation, profit modifiers and wages.
  function settlement(s, total, cost, extra, porcelain = 0) {
    const sale = G.Trade.saleMath(s, total - extra, cost);
    if (!extra && !porcelain) return sale;
    const fixed = extra + porcelain;
    return { ...sale, total, kilnGold: extra, porcelainGold: porcelain, revenue: sale.revenue + fixed,
      net: sale.net + fixed, profit: sale.profit + fixed };
  }

  // Bulk discounts deepen after four units of the same item in the same port.
  // Apply by cumulative quantity so splitting a sale does not avoid the discount.
  const bulkFactor = (sold, bulk, scale = 1) => bulk ? 1 - Math.min(0.38, Math.max(0, sold / scale - 4) * 0.034) : 1;
  const bidDemand = (sold, size, bulk, scale = 1) => (1 - 0.20 * Math.min(size, sold) / size) * bulkFactor(sold, bulk, scale);

  function saleTotal(m, qty, mul = m.mul, favored = m.favored, lots = [], bonus = 0) {
    let total = 0;
    let lot = 0, end = lots[0]?.qty || 0;
    for (let i = 0; i < qty; i++) {
      if (i === end && lots[lot + 1]) end += lots[++lot].qty;
      const friend = m.friend + (m.fixed ? 0 : i / (m.scale || 1));
      const level = G.BAL.friend.at.filter(at => friend >= at).length;
      const piece = i < end ? lots[lot] : null;
      const base = (m.base + (piece?.crafted ? bonus : 0)) * mul * (1 + level * G.BAL.friend.per)
        * (i < favored ? m.newsMul : 1) * (piece?.quality ? 1.10 : 1);
      if (m.porcelain && piece?.port === 'quanzhou') total++;
      total += curve(base * bulkFactor(m.sold + i, m.bulk, m.scale), Math.min(m.size, m.sold + i), m.size, 1, -1);
    }
    return total;
  }

  function projectedSale(s, port, good, m, qty, now, eta, mul, lots) {
    const n = s.news;
    const favored = eta < (n?.left ?? 0) ? G.Trade.newsQty(s, port, good, qty) : 0;
    const porcelain = port === 'ningbo' && good === 'porcelain' && now + eta * 1000 < porcelainUntil(now);
    return saleTotal({ ...m, porcelain, newsMul: favored ? n.mul : 1 }, qty, mul, favored, lots, G.Craft.saleBonus(good));
  }

  function sellUnit(s, port, good, m) {
    return G.Trade.sellPrice(s, port, good, 1, {
      base: m.base * m.mul,
      demand: bidDemand(m.sold, m.size, m.bulk, m.scale),
    });
  }

  function pricing(s, port, good, side, qty, now, shop = null, delegated = false) {
    const seller = shop === null ? null : merchant(s, port, shop);
    if (!valid(port, good) || (side !== 'buy' && side !== 'sell') ||
      (shop !== null && (!seller || G.DATA.goodById[good].shop !== shop))) {
      return { quote: { unit: null, total: null, maxQty: 0 } };
    }
    const m = market(s, port, good, now);
    const buy = side === 'buy';
    const stock = canStock(port, good) && (!seller || (api.supply(port, good) && !api.isRestricted(port, good))) ? Math.max(0, Math.floor(m.stock - m.stockUsed + 1e-9)) : 0;
    const limit = buy ? Math.min(stock, fit(s, good, api.holdFree(s))) : (s.hold?.[good]?.qty || 0);
    const discount = buy ? (seller?.discount || 0) + G.Fame.tier(s.fame).discount : 0;
    const lots = buy || delegated ? [] : cargoLots(s, good, limit);
    const supply = s.supplyNews, favoredBuy = G.Trade.newsQty(s, port, good, Infinity, 'buy');
    const extra = n => kilnGold(s, port, good, now, 0, lots, n);
    const last = s.voyage?.lastTrip;
    const porcelain = !buy && !delegated && last?.port === port && atMarket(s, port)
      ? porcelainGold(s, last.from, port, good, now, 0, lots, Math.min(qty, last.remaining?.[good] || 0)) : 0;
    const totalAt = buy ? n => buyTotal(m, n, discount, supply, favoredBuy) : n => saleTotal(m, n, m.mul, m.favored, lots, G.Craft.saleBonus(good)) + extra(n);
    let maxQty = limit;
    if (buy) {
      let low = 0;
      while (low < maxQty) {
        const mid = Math.ceil((low + maxQty) / 2);
        if (totalAt(mid) <= s.gold) low = mid;
        else maxQty = mid - 1;
      }
    }
    const unit = buy ? m.base * (1 + 0.20 * m.stockUsed / m.stock) * (1 - discount / 100) * (favoredBuy ? supply.mul : 1)
      : lots[0]?.crafted ? totalAt(1) : sellUnit(s, port, good, m);
    const version = [m.slot, m.rev, m.stockUsed, m.sold, m.base, m.mul, m.friend, m.fixed, m.favored, m.newsMul, m.bulk,
      ...(buy && favoredBuy ? [favoredBuy, supply.mul] : []), ...(shop ? [shop] : []), ...(discount ? [discount] : []),
      ...(extra(qty) ? [porcelainUntil(now), extra(qty)] : []),
      ...(porcelain ? [porcelainUntil(now), porcelain] : []),
      ...(lots.some(lot => lot.crafted) ? [totalAt(Math.min(qty, limit))] : [])].join('|');
    const total = quantity(qty) && qty <= limit ? totalAt(qty) : null;
    const first = total != null ? totalAt(1) : null;
    const next = total != null && qty < maxQty ? totalAt(qty + 1) - total : null;
    return { m, favoredBuy, quote: { kilnGold: total == null ? 0 : extra(qty), porcelainGold: total == null ? 0 : porcelain, port, good, side, qty, unit, total, first, next, maxQty, stock, version, rareMul: m.mul, demandPct: Math.round(bidDemand(m.sold, m.size, m.bulk, m.scale) * 100), shop } };
  }

  function saleDetails(s, port, good, qty, total, extra = 0, porcelain = 0) {
    const cargo = s.hold[good];
    if (total == null || !cargo || !quantity(qty) || qty > cargo.qty) return null;
    const cost = qty === cargo.qty ? cargo.cost : cargo.cost * qty / cargo.qty;
    const contract = s.contract;
    const delivered = G.Trade.contractQuantity(s, port, good, qty, contract?.trial ? cargoLots(s, good, qty) : []);
    const contractGold = delivered && contract.got + delivered >= contract.need
      ? contract.gold : 0;
    return { ...settlement(s, total, cost, extra, porcelain), contractGold };
  }

  function offerQuote(q, pct, expiresAt) {
    return { ...q, baseTotal: q.total, total: adjusted(q.total - q.kilnGold, q.side, pct) + q.kilnGold, pct, expiresAt };
  }

  function reviewOffer(s, q, pct, now) {
    const { port, shop, good, side, qty } = q;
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
    return { ok: true, quote: offerQuote(q, pct, p.expiresAt) };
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

  function trade(s, port, good, side, qty, adj, now = api.now(), delegated = false, shop = null, expected = null) {
    if (delegated && api.isRestricted(port, good)) return failure('restricted');
    if (!delegated && !atMarket(s, port)) return failure('not-docked');
    if (!quantity(qty)) return failure('invalid-qty');
    const { m, favoredBuy, quote: q } = pricing(s, port, good, side, qty, now, shop, delegated);
    if (!m) return failure('invalid-market');
    let total = q.total;
    const useOffer = adj !== 0;
    if (useOffer) {
      const pct = typeof adj === 'object' && adj !== null ? adj.pct : adj;
      const offer = reviewOffer(s, q, pct, now);
      if (!offer.ok) return offer;
      total = offer.quote.total;
    }
    if (qty > q.maxQty || total === null) return failure('insufficient-quantity', { quote: q });

    const sale = side === 'sell' ? saleDetails(s, port, good, qty, total, q.kilnGold, q.porcelainGold) : null;
    if (expected && (!api.sameQuote(expected.quote, q) ||
        !api.sameSale(expected.sale, sale))) return failure('quote-changed', { quote: q });

    const entry = { port, sold: null, bought: null, supplies: 0, gain: 0 };
    const row = { slot: m.slot, stockUsed: m.stockUsed, sold: m.sold, rev: m.rev + 1 };
    let profit = 0;
    if (side === 'buy') {
      const cargo = s.hold[good] || { qty: 0, cost: 0 };
      if (favoredBuy) s.supplyNews.cap -= Math.min(qty, favoredBuy);
      s.gold -= total;
      s.hold[good] = { qty: cargo.qty + qty, cost: cargo.cost + total };
      row.stockUsed = Math.min(m.stock, row.stockUsed + qty);
      entry.bought = { good, qty, price: total / qty, total };
      if (!delegated) {
        const lots = cargoLots(s, good, cargo.qty);
        const tail = lots[lots.length - 1];
        if (tail?.port === port && !tail.quality) tail.qty += qty;
        else lots.push({ port, qty });
        s.cargoSources[good] = lots;
        s.tutorial.step = Math.max(s.tutorial.step, 1);
      }
    } else {
      const { cost, revenue, wage } = sale;
      profit = sale.profit;
      if (wage) {
        s.stats.wages = (s.stats.wages || 0) + wage;
        entry.wage = wage;
      }
      if (q.kilnGold) {
        const { until, left } = kilnWindow(s, now);
        s.kilnPaid = { until, count: 2 - left + q.kilnGold / 30 };
      }
      if (q.porcelainGold) {
        const { until, left } = porcelainWindow(s, now);
        s.porcelainPaid = { until, count: PORCELAIN_CAP - left + q.porcelainGold / PORCELAIN_PREMIUM };
      }
      s.gold += revenue;
      s.stats.tradeProfit += profit;
      const soldLots = removeCargo(s, good, qty, delegated);
      if (m.favored) s.news.cap -= Math.min(m.favored, qty);
      if (!s.friendFixed) s.friend[port] = m.friend + qty / m.scale;
      const friendBefore = G.BAL.friend.at.filter(at => m.friend >= at).length;
      const friendAfter = G.Trade.friendLv(s, port);
      if (friendAfter > friendBefore) entry.friendUp = friendAfter;
      row.sold = Math.min(m.size, row.sold + qty);
      s.demand[m.key] = bidDemand(row.sold, m.size, m.bulk, m.scale);
      entry.sold = { good, qty, revenue, profit, cost, total };
      entry.gain = profit;
      if (!delegated) {
        let imported = 0, importedRevenue = 0;
        for (const lot of soldLots) {
          if (lot.port && lot.port !== port) {
            imported += lot.qty;
            importedRevenue += lot.qty * m.base;
          }
        }
        if (total <= cost * .9 && cost > 0) G.Fame.change(s, -1, '원가보다 10% 이상 손해');
        if (qty >= 5 * m.scale && total - cost >= 50) G.Fame.change(s, 1, '큰 차익 거래');
        if (soldLots.some(lot => lot.quality) && revenue > cost && !api.isRestricted(port, good)) G.Fame.change(s, 1, '고급 제조품 판매');
        if (m.sold < m.size * .75 && row.sold >= m.size * .75) G.Fame.change(s, -2, '대량 덤핑으로 시세 하락');
        const key = port + '.' + shop, trust = s.shopTrust[key];
        const supply = api.supply(port, good);
        if (shop && imported >= 5 && importedRevenue >= 30 && supply !== 'origin' && supply !== 'relay'
          && !api.isRestricted(port, good) && (trust?.slot ?? -1) < m.slot && (trust?.visits || 0) < 4) {
          s.shopTrust[key] = { visits: (trust?.visits || 0) + 1, slot: m.slot };
          entry.shopTrust = s.shopTrust[key].visits;
          G.Fame.change(s, 1, '단골 납품 실적');
        }
        const delivered = G.Trade.contractDeliver(s, port, good, qty, soldLots);
        if (delivered) entry.contract = delivered;
        const last = s.voyage.lastTrip;
        let transported = 0;
        if (last?.port === port) {
          last.profit += profit;
          transported = Math.min(qty, last.remaining?.[good] || 0);
          if (transported) {
            last.remaining[good] -= transported;
            last.realized += (revenue - cost) * transported / qty;
            const fame = awardVoyageFame(s, last, now);
            if (fame) entry.voyageFame = fame;
          }
          if (last.carried?.[good] && last.from && !api.isRestricted(port, good)) {
            last.carried[good].profit += (total - cost) * transported / qty;
            if (last.carried[good].profit > last.cost) G.Fleet.record(s, last.from, port, good);
          }
        }
        try {
          const race = G.Regatta?.onSale?.(s, { port, good, soldLots, profit, now, transported });
          if (race?.finished) G.Hud?.toast?.(race.beat ? '상인 기록전 · NPC 기준 돌파!' : '상인 기록전 완주 · ' + race.elapsed + '초');
        } catch { /* The optional local challenge never prevents settlement. */ }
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
    return { ok: true, reason: null, total, profit, entry, sale, marketTotal: q.total };
  }

  function cargoLots(s, good, qty) {
    const raw = s.cargoSources?.[good];
    const lots = typeof raw === 'string' ? [{ port: raw, qty }] : Array.isArray(raw) ? raw : [];
    const clean = [];
    let left = qty;
    for (const lot of lots) {
      if (!left) break;
      if (!quantity(lot?.qty)) continue;
      const count = Math.min(left, lot.qty);
      const port = valid(lot.port, good) ? lot.port : null;
      const crafted = !port && lot.crafted === true && G.Craft.isProduct(good);
      clean.push({ port, qty: count, ...(crafted ? { crafted: true, ...(lot.quality === true ? { quality: true } : {}) } : {}) });
      left -= count;
    }
    if (left) clean.push({ port: null, qty: left });
    return clean;
  }

  function removeCargo(s, good, qty, delegated = false) {
    const cargo = s.hold[good];
    const removed = [];
    if (!delegated) {
      const lots = cargoLots(s, good, cargo.qty);
      let left = qty;
      // FIFO provenance, weighted-average cost.
      for (const lot of lots) {
        const count = Math.min(lot.qty, left);
        removed.push({ ...lot, qty: count });
        lot.qty -= count;
        left -= count;
        if (!left) break;
      }
      if (qty === cargo.qty) delete s.cargoSources[good];
      else s.cargoSources[good] = lots.filter(lot => lot.qty > 0);
    }
    if (qty === cargo.qty) delete s.hold[good];
    else s.hold[good] = { qty: cargo.qty - qty, cost: cargo.cost - cargo.cost * qty / cargo.qty };
    return removed;
  }

  function awardVoyageFame(s, last, now) {
    if (last.fameSettled || !last.from || last.from === last.port || last.realized < 10) return 0;
    last.fameSettled = true;
    const key = last.from + '>' + last.port;
    const record = s.voyageFame;
    let gain = 2;
    if (record.routes[key]) {
      record.repeats = record.repeats.filter(t => t > now - DAY);
      gain = Number(record.repeats.length < 3);
      if (gain) record.repeats.push(now);
    } else {
      record.routes[key] = true;
    }
    return G.Fame.change(s, gain, '흑자 항차');
  }

  function travelEstimate(s, dest, now) {
    const path = trip(s, dest, now);
    if (!path) return null;
    const { sec } = G.Routes.timing(s, path, now);
    const threat = Math.max(0, ...G.Routes.pathLanes(path).map(l => G.Routes.threat(l, s)));
    const risk = G.BAL.pirate.chance[threat] || 0;
    const passFee = risk ? Math.min(s.gold, G.Trade.estimate(s, null, now).goldPerSec * G.BAL.pirate.feeSec) : 0;
    return { days: path.days, sec, supplies: 0, risk, fees: risk * passFee, passFee, profit: null, scenarios: [] };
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
      s.voyageFame = { routes: {}, repeats: [] };
      G.Fleet.init(s);
    },

    lotScale,
    migrateBulk(s) {
      s.bulkTrade = 1;
      for (const id of bulkGoods) {
        if (quantity(s.hold?.[id]?.qty)) s.hold[id].qty *= 5;
        if (s.voyage?.cargo?.good === id && quantity(s.voyage.cargo.qty)) s.voyage.cargo.qty *= 5;
        if (Array.isArray(s.cargoSources?.[id])) for (const row of s.cargoSources[id]) if (quantity(row?.qty)) row.qty *= 5;
        if (quantity(s.voyage?.lastTrip?.remaining?.[id])) s.voyage.lastTrip.remaining[id] *= 5;
        const lastCargo = s.voyage?.lastTrip?.cargo;
        if (quantity(lastCargo?.[id])) lastCargo[id] *= 5;
      }
      for (const c of [s.contract, ...(Array.isArray(s.contracts) ? s.contracts : [])]) if (bulkGoods.has(c?.good) && quantity(c.need)) {
        c.need *= 5; if (quantity(c.got)) c.got *= 5;
      }
      for (const n of [s.news, s.supplyNews]) if (bulkGoods.has(n?.good) && quantity(n.cap)) n.cap *= 5;
      for (const [port, seen] of Object.entries(s.ledger ?? {})) for (const id of bulkGoods) {
        const p = seen?.prices?.[id];
        if (p) for (const k of ["buy", "sell", "base", "sold", "favored"]) if (Number.isFinite(p[k])) p[k] *= ["buy", "sell", "base"].includes(k) ? 0.2 : 5;
        const key = port + "." + id, row = s.market?.[key];
        if (row) s.market[key + ".bulk"] = { ...row, stockUsed: row.stockUsed * 5, sold: row.sold * 5 };
      }
      s.haggles = {};
    },
    weight,
    cargoMass(s, n) { return s.bulkTrade === 1 ? Math.round(n * 5) : n; },
    holdUsed(s) {
      return Math.round(5 * G.DATA.goods.reduce((used, g) => used + (s.hold?.[g.id]?.qty || 0) * weight(s, g.id),
        G.RiskFish.count(s.voyage?.riskFish))) / 5;
    },
    holdFree(s) { return Math.max(0, G.State.derived(s).capacity - this.holdUsed(s)); },
    cargoLots,
    removeCargo,
    craftSale(s, port, good, qty, lots, now) {
      const m = market(s, port, good, now);
      return saleTotal(m, qty, m.mul, m.favored, lots, G.Craft.saleBonus(good));
    },
    supply(port, good) {
      return valid(port, good) ? G.DATA.portById[port].supply[good] || null : null;
    },
    isRestricted(port, good) { return valid(port, good) && G.DATA.portById[port].restricted.includes(good); },
    isRare(port, good) {
      return valid(port, good) && G.DATA.goodById[good].grade === 'rare' && !this.supply(port, good)
        && !this.isRestricted(port, good) && own(G.DATA.portById[port].rareBuyers, good);
    },
    fleetQuote(s, port, good, side, qty, now) { return pricing(s, port, good, side, qty, now, null, true).quote; },
    fleetTrade(s, port, good, side, qty, now) { return trade(s, port, good, side, qty, 0, now, true); },

    arrivalCargo(s, from) {
      const remaining = {}, carried = {};
      for (const [good, { qty }] of Object.entries(s.hold)) {
        remaining[good] = qty;
        if (cargoLots(s, good, qty).every(lot => lot.port === from)) carried[good] = { profit: 0 };
      }
      return { remaining, carried };
    },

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
        G.Fame.change(s, -5, '밀수 적발');
        for (const good of risk.goods) {
          delete s.hold[good];
          delete s.cargoSources[good];
        }
      }
      return V.inspection;
    },
    porcelainUntil, porcelainWindow, kilnWindow,
    merchant,
    haggleTerms,
    canHaggle(s, q) {
      if (!q || !atMarket(s, q.port)) return false;
      const terms = haggleTerms(s, q.port, q.shop);
      return q.qty >= terms.min && q.qty <= q.maxQty && q.total >= terms.total
        && (s.haggles[q.port]?.slot ?? -1) < slotOf(this.now());
    },
    quote(s, port, good, side, qty, shop = null) { return pricing(s, port, good, side, qty, this.now(), shop).quote; },
    saleDetails(s, q) { return saleDetails(s, q.port, q.good, q.qty, q.total, q.kilnGold, q.porcelainGold); },
    reviewOffer(s, q, offer) { return reviewOffer(s, q, offer.pct, this.now()); },
    sameQuote(before, after) {
      return !!before && ['port', 'good', 'side', 'shop', 'version', 'total', 'unit', 'maxQty', 'qty']
        .every(key => before[key] === after[key]);
    },
    sameSale(before, after) {
      return before === after || (!!before && !!after && Object.keys(before).every(key => before[key] === after[key]));
    },
    buy(s, port, good, qty, adj = 0, shop = null, expected = null) {
      return trade(s, port, good, 'buy', qty, adj, this.now(), false, shop, expected);
    },
    sell(s, port, good, qty, adj = 0, shop = null, expected = null) {
      return trade(s, port, good, 'sell', qty, adj, this.now(), false, shop, expected);
    },

    observe(s, port, now = this.now()) {
      if (!own(G.DATA.portById, port)) return;
      const prices = {};
      for (const g of G.DATA.goods) {
        const m = market(s, port, g.id, now);
        prices[g.id] = {
          buy: m.base * (1 + 0.20 * m.stockUsed / m.stock),
          sell: sellUnit(s, port, g.id, m),
          base: m.base, mul: m.mul, sold: m.sold, size: m.size, scale: m.scale, bulk: m.bulk,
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

    seenInfo(s, port, now = this.now()) {
      const seen = own(s.ledger, port) ? s.ledger[port] : null;
      if (!seen) return { prices: null, ageSec: null, stale: false, unknown: true };
      const ageSec = Math.max(0, (now - seen.t) / 1000);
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
        V.fishReport = null;
        V.tripId = (V.tripId || 0) + 1;
        V.inspection = null;
        s.tutorial.step = Math.max(s.tutorial.step, 2);
        const encounter = G.Sim.depart(s, 'live', path, now);
        return { ok: true, path, encounter };
      });
    },

    cargoPreview(s, from, to, { qty, good, free = this.holdFree(s), budget = s.gold, delay = 0 } = {}) {
      return withArea(s, () => {
        const now = this.now(), depart = now + delay * 1000;
        const path = G.Routes.path(from, to, depart);
        const destination = this.seenInfo(s, to, now);
        if (!path || destination.unknown || destination.stale) return null;
        const sec = path.days / (G.State.derived(s).daysPerSec * G.Trade.windMul(from, to, depart));
        const risk = Math.max(0, ...G.Routes.pathLanes(path).map(l => G.BAL.pirate.chance[G.Routes.threat(l, s)] || 0));
        if (risk) return null;
        const local = !delay && atMarket(s, from);
        const source = this.seenInfo(s, from, now), discount = G.Fame.tier(s.fame).discount;
        if (!local && (source.unknown || source.stale)) return null;
        let best = null;
        for (const g of G.DATA.goods) {
          if ((good ? g.id !== good : g.expansion) || !['origin', 'relay'].includes(this.supply(from, g.id))
            || !canStock(from, g.id) || this.isRestricted(from, g.id) || this.isRestricted(to, g.id)) continue;
          const sold = destination.prices[g.id], bought = source.prices?.[g.id];
          if (!sold?.base || (!local && !bought?.base)) continue;
          const m = local ? market(s, from, g.id, now) : bought;
          const stock = stockSize(s, g.id);
          const used = local ? m.stockUsed : Math.max(0, (m.buy / m.base - 1) * stock / 0.20);
          const limit = Math.min(Math.floor(stock - used + 1e-9), fit(s, g.id, free));
          const until = from === 'quanzhou' && to === 'ningbo' && g.id === 'porcelain' ? porcelainUntil(now) : 0;
          for (let n = qty || limit; n > 0 && n <= limit; n--) {
            const supply = s.supplyNews;
            const favored = delay < (supply?.left ?? 0) ? G.Trade.newsQty(s, from, g.id, n, 'buy') : 0;
            const cost = buyTotal({ base: m.base, stockUsed: used, stock }, n, discount, supply, favored);
            if (!qty && cost > budget) continue;
            const total = projectedSale(s, to, g.id, sold, n, now, delay + sec, sold.mul, [{ port: from, qty: n }]);
            const demandBonus = porcelainGold(s, from, to, g.id, now, delay + sec, [{ port: from, qty: n }], n);
            const profit = G.Trade.saleMath(s, total, cost).net + demandBonus;
            if ((!best || profit > best.profit) && (qty || profit > 0)) best = { good: g.id, qty: n, cost, profit, sec,
              demandUntil: until, demandBonus, demandIncluded: now + (delay + sec) * 1000 < until };
            if (qty) break;
          }
        }
        return best;
      });
    },

    saleDestinations(s, good, qty, shop = null, purchaseTotal, held = false) {
      const from = G.Sim.dockPort(s);
      const supply = this.supply(from, good);
      if (!atMarket(s, from) || !quantity(qty) || !['origin', 'relay'].includes(supply)) return [];
      return withArea(s, () => {
        const now = this.now();
        let cost = purchaseTotal;
        if (cost == null) {
          const q = pricing(s, from, good, 'buy', qty, now, shop).quote;
          if (q.total == null || q.maxQty < qty) return [];
          cost = q.total;
        }
        const nearby = G.Routes.neighbors(from, now).map(({ id }) => ({
          port: id, info: this.seenInfo(s, id, now), trip: travelEstimate(s, id, now),
        })).filter(row => row.trip);
        return nearby.sort((a, b) =>
          Number(a.info.stale || !a.info.prices?.[good]) - Number(b.info.stale || !b.info.prices?.[good]) || a.trip.sec - b.trip.sec
        ).slice(0, 2).map(({ port, info, trip }) => {
          const m = !info.stale && info.prices?.[good];
          const lots = held ? cargoLots(s, good, qty) : [{ port: from, qty }];
          const total = m?.base ? projectedSale(s, port, good, m, qty, now, trip.sec, m.mul, lots) : null;
          const returnAt = now + trip.sec * 1000;
          const back = G.Routes.path(port, from, returnAt);
          const returnSec = back ? back.days / (G.State.derived(s).daysPerSec * G.Trade.windMul(port, from, returnAt)) : null;
          const backThreat = back && Math.max(0, ...G.Routes.pathLanes(back).map(l => G.Routes.threat(l, s)));
          const returnRisk = back ? G.BAL.pirate.chance[backThreat] || 0 : null;
          const extra = kilnGold(s, port, good, now, trip.sec, lots, qty);
          const demandBonus = porcelainGold(s, from, port, good, now, trip.sec, lots, qty);
          const profit = total === null ? null : G.Trade.saleMath(s, total, cost).net + extra + demandBonus - trip.fees;
          const returnFee = returnRisk ? returnRisk * Math.min(s.gold, G.Trade.estimate(s, null, now).goldPerSec * G.BAL.pirate.feeSec) : 0;
          const contract = s.contract;
          const delivery = !contract?.trial && contract?.port === port && contract.good === good && contract.left > trip.sec &&
            trip.risk === 0 && !this.inspectionRisk(s, port) && qty + contract.got >= contract.need;
          const returned = total !== null && back && !trip.risk && !returnRisk ? this.cargoPreview(s, port, from, {
            delay: trip.sec, free: this.holdFree(s) + (held ? qty * weight(s, good) : 0),
            budget: s.gold - (held ? 0 : cost) + G.Trade.saleMath(s, total, cost).revenue + extra + demandBonus,
          }) : null;
          return { port, qty, sec: trip.sec, returnSec, risk: trip.risk, returnRisk, profit, delivery, returned,
            porcelainSource: from === 'quanzhou' && lots.some(lot => lot.port === 'quanzhou'), demandBonus,
            fees: trip.fees + returnFee,
            loadedProfit: returned ? profit + returned.profit - returnFee : null,
            perMinute: profit === null ? null : profit * 60 / trip.sec,
            roundPerMinute: profit === null || !back ? null : (profit - returnFee) * 60 / (trip.sec + returnSec), info };
        });
      });
    },

    passage(s, dest, now = this.now()) {
      return withArea(s, () => {
        const V = s.voyage;
        if (V.riskFish) return null;
        const underway = V.sailing && (!dest || dest === V.path?.nodes.at(-1));
        if (V.sailing && !underway) return null;
        const from = underway ? V.path.nodes[0] : G.Sim.dockPort(s);
        const to = underway ? V.path.nodes.at(-1) : dest || G.Sim.nextStop(s);
        const path = underway ? V.path : trip(s, to, now);
        if (!path) return null;
        const departure = underway ? V.departedAt : now;
        const timing = G.Routes.timing(s, path, departure ?? now, underway ? V.wind || 1 : undefined);
        const sec = underway ? (path.days - V.prog) / (G.State.derived(s).daysPerSec * timing.wind)
          + (V.pirateDelay || 0) : timing.sec;
        const until = now + G.Trade.seasonLeft(now) * 1000;
        const forecast = !underway && trip(s, to, until);
        return { ...timing, from, to, sec: Math.max(0, sec), until,
          departure, underway, effects: departure == null ? [] : timing.effects,
          forecastSec: forecast ? G.Routes.timing(s, forecast, until).sec : null };
      });
    },

    estimateTrip(s, dest) {
      const invalid = { days: null, sec: null, profit: null, scenarios: [] };
      if (!s.voyage || s.voyage.sailing) return invalid;
      return withArea(s, () => {
        const now = this.now(), result = travelEstimate(s, dest, now);
        if (!result) return invalid;
        const { sec, fees } = result;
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
        const reference = good => (good === revealedGood ? revealed : !seen.stale && seen.prices?.[good]) || {
          base: G.Trade.price(dest, good, now) / lotScale(s, good), size: demandSize(s, dest, good), scale: lotScale(s, good), sold: 0,
          bulk: s.settings.manual && !this.isRare(dest, good) && !this.isRestricted(dest, good),
          friend: 0, fixed: false, favored: 0, newsMul: 1, newsUntil: 0,
        };
        const observed = cargo.every(([good]) => good === revealedGood || (!seen.stale && seen.prices?.[good]));
        const projected = rare => cargo.reduce((profit, [good, c]) => {
          const m = reference(good);
          const mul = this.isRestricted(dest, good) ? 1.8
            : this.isRare(dest, good) ? (good === fixedGood ? m.mul : rare ?? m.mul) : 1;
          const lots = cargoLots(s, good, c.qty);
          const revenue = projectedSale(s, dest, good, m, c.qty, now, sec, mul, lots);
          return profit + G.Trade.saleMath(s, revenue, c.cost).net + kilnGold(s, dest, good, now, sec, lots, c.qty)
            + porcelainGold(s, G.Sim.dockPort(s), dest, good, now, sec, lots, c.qty);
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
        G.Fame.change(s, -1, '과도한 흥정으로 거절');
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
      const promo = s.porcelainPaid;
      if (promo && promo.until === porcelainUntil(this.now()) && promo.until) {
        s.porcelainPaid = { until: promo.until,
          count: Number.isSafeInteger(promo.count) && promo.count > 0 && promo.count <= PORCELAIN_CAP ? promo.count : PORCELAIN_CAP };
      } else delete s.porcelainPaid;
      const paid = s.kilnPaid;
      if (paid && paid.until === porcelainUntil(this.now()) && paid.until) {
        s.kilnPaid = { until: paid.until, count: paid.count === 1 ? 1 : 2 };
      } else delete s.kilnPaid;
      const rawFleet = G.Fleet.snapshot(s);
      const rawTrust = s.shopTrust, rawFame = s.voyageFame;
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
          const qty = Math.min(c.qty, fit(s, id, free));
          if (qty <= 0) continue;
          const prev = s.hold[id] || { qty: 0, cost: 0 };
          const cost = prev.cost + c.cost * (qty / c.qty);
          if (!Number.isFinite(cost)) continue;
          s.hold[id] = { qty: prev.qty + qty, cost };
          free -= qty * weight(s, id);
        }
      }
      for (const [good, { qty }] of Object.entries(s.hold)) {
        const older = legacy?.good === good && quantity(legacy.qty) && nonnegative(legacy.cost, -1) >= 0
          ? Math.min(qty, legacy.qty) : 0;
        const lots = cargoLots({ cargoSources: raw.sources }, good, qty - older);
        if (older) lots.unshift({ port: null, qty: older });
        s.cargoSources[good] = lots;
      }
      const now = this.now(), slot = slotOf(now);
      for (const from of G.DATA.ports) for (const to of G.DATA.ports) {
        const key = from.id + '>' + to.id;
        if (from !== to && rawFame?.routes?.[key] === true) s.voyageFame.routes[key] = true;
      }
      if (Array.isArray(rawFame?.repeats)) {
        s.voyageFame.repeats = rawFame.repeats.filter(t => Number.isFinite(t) && t >= 0 && t > now - DAY && t <= now)
          .sort((a, b) => a - b).slice(-3);
      }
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
          const scale = lotScale(s, good), size = demandSize(s, port, good), key = port + '.' + good;
          const bulkKey = key + '.bulk', row = raw.market?.[scale > 1 ? bulkKey : key];
          if (scale > 1 && raw.market?.[key]) {
            const legacy = raw.market[key];
            if (Number.isSafeInteger(legacy.slot) && legacy.slot >= 0 && legacy.slot <= slot) s.market[key] = { slot: legacy.slot, stockUsed: Math.min(STOCK, nonnegative(legacy.stockUsed)), sold: Math.min(DEMAND, nonnegative(legacy.sold)), rev: Math.floor(nonnegative(legacy.rev)) };
          }
          if (row && Number.isSafeInteger(row.slot) && row.slot >= 0 && row.slot <= slot) {
            s.market[scale > 1 ? bulkKey : key] = { slot: row.slot, stockUsed: Math.min(stockSize(s, good), nonnegative(row.stockUsed)), sold: Math.min(size, nonnegative(row.sold)), rev: Math.floor(nonnegative(row.rev)) };
          }
          const rare = raw.rare?.[key];
          if (this.isRare(port, good) && rare && Number.isSafeInteger(rare.slot) && rare.slot >= 0
            && rare.slot <= slot && outcomes.some(o => o.mul === rare.mul)) s.rare[key] = { slot: rare.slot, mul: rare.mul };
          const p = seen?.prices?.[good];
          if (!p || nonnegative(p.buy, -1) < 0 || nonnegative(p.sell, -1) < 0) continue;
          prices[good] = {
            buy: p.buy, sell: p.sell, base: nonnegative(p.base, p.sell),
            mul: this.isRestricted(port, good) ? 1.8 : this.isRare(port, good) && outcomes.some(o => o.mul === p.mul) ? p.mul : 1,
            sold: Math.min(size, nonnegative(p.sold)), size, scale,
            bulk: s.settings.manual && !this.isRare(port, good) && !this.isRestricted(port, good), friend: nonnegative(p.friend), fixed: p.fixed === true,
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
        const carried = {}, remaining = {};
        for (const [good, { qty }] of Object.entries(s.hold)) {
          if (from && Number.isFinite(last.carried?.[good]?.profit)) {
            carried[good] = { profit: last.carried[good].profit };
          }
          const n = last.remaining?.[good];
          if (quantity(n)) remaining[good] = Math.min(qty, n);
          else if (!last.remaining && carried[good]) remaining[good] = qty;
        }
        const cost = nonnegative(last.cost);
        V.lastTrip = { port: last.port, from, cost, profit: last.profit, carried, remaining,
          realized: Number.isFinite(last.realized) ? last.realized : -cost - (V.inspection?.cost || 0),
          fameSettled: last.fameSettled === true };
      }
      if (V.docked && !s.ledger[V.port]) this.observe(s, V.port);
    },
  };
  return api;
})();
