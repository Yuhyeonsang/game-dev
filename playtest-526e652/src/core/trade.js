// 교역: 시세, 싼 곳/비싼 곳 표시, 입항 자동 정산, 방치 수익 추정 (DOM 없음)
var G = globalThis.G = globalThis.G || {};

G.Fame = (() => {
  const tiers = [
    { min: 0, title: '행상', discount: 0, slots: 1 },
    { min: 5, title: '교역상', discount: 1, slots: 1 },
    { min: 12, title: '항로 상인', discount: 2, slots: 2 },
    { min: 25, title: '교역소장', discount: 3, slots: 2 },
    { min: 45, title: '함대 상단주', discount: 4, slots: 3 },
    { min: 70, title: '대양 무역장', discount: 5, slots: 4 },
  ];
  const events = new WeakMap();
  const tier = fame => tiers.findLast(t => fame >= t.min) || tiers[0];
  const clean = fame => Number.isFinite(fame) ? Math.min(1000000, Math.max(0, Math.floor(fame))) : 0;
  return {
    tiers, tier, clean,
    change(s, amount, why) {
      const before = clean(s.fame);
      s.fame = clean(before + amount);
      const delta = s.fame - before;
      if (delta) {
        const next = tier(s.fame);
        const list = events.get(s) || [];
        list.push({ delta, why, promoted: next.min > tier(before).min ? next : null });
        events.set(s, list.slice(-12));
      }
      return delta;
    },
    drain(s) {
      const list = events.get(s) || [];
      events.delete(s);
      return list;
    },
  };
})();

G.Trade = {
  price(portId, goodId, nowMs) {
    return Math.round(G.DATA.goodById[goodId].base * G.DATA.portById[portId].price[goodId] * this.harvestMul(portId, goodId, nowMs));
  },

  // ── 계절 (2026-12-09) ── 실제 시간 기준이라 앱을 꺼도 흐름. _season을 넣으면 고정 (테스트용)
  seasonIdx(nowMs) { if (this._season != null) return this._season; const S = G.BAL.season; return Math.floor((nowMs == null ? Date.now() : nowMs) / (S.hours * 3600e3)) % S.list.length; },
  season(nowMs) { return G.BAL.season.list[this.seasonIdx(nowMs)]; },
  seasonLeft(nowMs) { const t = nowMs == null ? Date.now() : nowMs, L = G.BAL.season.hours * 3600e3; return (L - t % L) / 1000; },
  // 산지 사는 값: 수확철 싸고, 반대 철(두 계절 뒤) 조금 비쌈
  harvestMul(portId, goodId, nowMs) {
    if (this._noSeason) return 1; // 테스트: 계절 효과 끔
    const S = G.BAL.season, i = this.seasonIdx(nowMs);
    if (G.DATA.portById[portId].price[goodId] > 0.7) return 1;
    if (S.list[i].harvest === goodId) return S.harvestMul;
    if (S.list[(i + 2) % S.list.length].harvest === goodId) return S.offMul;
    return 1;
  },
  // 계절풍 속도 배율: from→to가 바람을 따라가면 with, 거스르면 against (wind -1 = 북쪽으로 부는 바람)
  windMul(from, to, nowMs) {
    if (this._noSeason) return 1;
    const w = this.season(nowMs).wind; if (!w) return 1;
    const dy = G.DATA.portById[to].y - G.DATA.portById[from].y; if (Math.abs(dy) < 0.05) return 1;
    return Math.sign(dy) === w ? G.BAL.season.with : G.BAL.season.against;
  },

  // 'cheap'(싼 곳·산지) | 'dear'(비싼 곳) | 'normal'
  tag(portId, goodId) {
    const m = G.DATA.portById[portId].price[goodId];
    return m <= 0.7 ? 'cheap' : m >= 1.4 ? 'dear' : 'normal';
  },

  // ── 수요 포화 (2026-12-08 라운드 4) ──
  // 한 항구에 같은 품목을 팔 때마다 그 항구의 수요(판매가 배율)가 떨어지고, 시간이 지나면 천천히 회복된다.
  // → 적재량이 커질수록 같은 두 항구만 오가는 항로는 손해, 여러 항구를 도는 항로가 유리 (항로 편집이 의미 있는 선택)
  demand(s, portId, goodId) {
    const d = s && s.demand && s.demand[portId + '.' + goodId];
    return d == null ? 1 : d;
  },
  // 판매 단가 (수요·우호도·우대 수량 반영)
  sellPrice(s, portId, goodId, qty = 1, market) {
    const normal = (market?.base ?? this.price(portId, goodId)) * (market?.demand ?? this.demand(s, portId, goodId)) * (1 + this.friendLv(s, portId) * G.BAL.friend.per);
    const favored = this.newsQty(s, portId, goodId, qty);
    return favored > 0 ? normal * (1 + (s.news.mul - 1) * favored / qty) : normal;
  },

  // 항구 우호도 단계 (0~4): 그 항구에 판 누적 수량 기준
  friendLv(s, portId) { const n = (s && s.friend && s.friend[portId]) || 0; let lv = 0; for (const a of G.BAL.friend.at) if (n >= a) lv++; return lv; },

  // 상인 신문: 각 포트와 품목에만 적용되는 유한한 매입·매도 물량.
  newsQty(s, portId, goodId, qty, side = 'sell') {
    const n = side === 'buy' ? s?.supplyNews : s?.news;
    return n && n.left > 0 && n.port === portId && n.good === goodId && Number.isFinite(n.cap)
      ? Math.min(qty, Math.max(0, Math.floor(n.cap))) : 0;
  },
  newsMul(s, portId, goodId) { return this.newsQty(s, portId, goodId, 1) ? s.news.mul : 1; },
  supplyPick(s, demand) {
    const options = [];
    for (const p of G.DATA.ports) for (const g of G.DATA.goods) {
      if ((p.area || 1) <= G.Routes.areaOf(s) && (!g.expansion || s.settings.manual)
          && this.tag(p.id, g.id) === 'cheap' && G.Market.supply(p.id, g.id) === 'origin'
          && !G.Market.isRestricted(p.id, g.id)
          && !G.Market.isRare(p.id, g.id) && g.id !== demand.good && p.id !== demand.port) {
        options.push({ port: p.id, good: g.id });
      }
    }
    const index = [...(demand.port + demand.good)].reduce((n, c) => n * 31 + c.charCodeAt(0) >>> 0, 0);
    const pick = options[index % options.length];
    return pick ? { ...pick, mul: G.BAL.news.supplyMul, left: demand.left, dur: demand.dur, cap: G.BAL.news.units * G.Market.lotScale(s, pick.good) } : null;
  },
  buyTotal(s, port, good, qty, base) {
    const favored = this.newsQty(s, port, good, qty, 'buy');
    return favored ? Math.round(base * s.supplyNews.mul) * favored + base * (qty - favored) : base * qty;
  },
  // These stories name an actual nearby source and favour only a small shipment.
  marketNews: [
    { source: 'ningbo', port: 'nagasaki', good: 'ming_shoes', mul: 1.85, units: 4 },
    { source: 'ningbo', port: 'quanzhou', good: 'rhubarb_root', mul: 1.85, units: 4 },
    { source: 'nagasaki', port: 'ningbo', good: 'lacquer', mul: 1.70, units: 4 },
  ],
  marketNewsFor(s, n) {
    return s.settings?.manual && n && this.marketNews.find(x => x.port === n.port && x.good === n.good);
  },
  newsPick(s, first = false) {
    if (s.settings.manual) {
      const local = G.Sim.dockPort(s);
      const shortlist = this.marketNews.filter(x => G.Routes.isOpen(x.port)
        && G.Routes.isOpen(x.source) && G.Market.supply(x.source, x.good) === 'origin');
      const here = shortlist.filter(x => x.source === local && (x.port !== s.news?.port || x.good !== s.news?.good));
      const pool = here.length ? here : shortlist;
      if (pool.length && (first || G.State.rand(s) < 0.75)) {
        const {port, good} = pool[Math.floor(G.State.rand(s) * pool.length)];
        return {port, good};
      }
    }
    const opts = [];
    for (const p of G.Routes.openPorts()) for (const g of G.DATA.goods) {
      if ((s.settings.manual || !g.expansion) && this.tag(p.id, g.id) !== 'cheap' && !G.Market.isRestricted(p.id, g.id)) opts.push({ port: p.id, good: g.id });
    }
    return opts.length ? opts[Math.floor(G.State.rand(s) * opts.length)] : null;
  },
  // dt초 진행. 새 소문이 나면 그 소문을 돌려준다 (화면 알림용)
  newsTick(s, dt) {
    const N = G.BAL.news;
    const first = s.newsIn == null;
    if (first) s.newsIn = s.settings?.manual ? 20 : N.first;
    if (!s.newsNext) s.newsNext = this.newsPick(s, first);
    if (!s.news) s.supplyNews = null;
    let fresh = null;
    do {
      const untilExpiry = Math.min(s.news?.left ?? Infinity, s.supplyNews?.left ?? Infinity);
      const untilNews = s.newsNext && !s.news ? s.newsIn : Infinity;
      const use = Math.min(dt, untilExpiry, untilNews);
      dt -= use;
      s.newsIn = Math.max(0, s.newsIn - use);
      if (s.supplyNews && (s.supplyNews.left -= use) <= 0) s.supplyNews = null;
      if (s.news && (s.news.left -= use) <= 0) s.news = null;
      if (!s.news && s.newsIn <= 0 && s.newsNext) {
        const mul = Math.round((N.mul[0] + G.State.rand(s) * (N.mul[1] - N.mul[0])) * 20) / 20;
        const feature = this.marketNewsFor(s, s.newsNext);
        fresh = s.news = { ...s.newsNext, mul: feature?.mul ?? mul, left: N.dur, dur: N.dur, cap: (feature?.units ?? N.units) * G.Market.lotScale(s, s.newsNext.good) };
        s.supplyNews = this.supplyPick(s, fresh);
        s.newsIn = N.every[0] + G.State.rand(s) * (N.every[1] - N.every[0]);
        s.newsNext = this.newsPick(s);
      }
    } while (dt > 0);
    return fresh && s.news === fresh ? fresh : null;
  },
  detourEstimate(s) {
    const n = s.news;
    if (!n || n.left <= 0) return null;
    const plan = G.Sim.detourPlan(s, n.port);
    if (!plan) return null;
    let cost = Infinity;
    for (const p of G.Routes.openPorts()) {
      if (this.tag(p.id, n.good) === 'cheap') cost = Math.min(cost, this.price(p.id, n.good));
    }
    const load = Math.floor(G.State.derived(s).capacity / (G.DATA.goodById[n.good].w || 1));
    const qty = this.newsQty(s, n.port, n.good, load);
    const gold = Math.round(qty * Math.max(0, this.sellPrice(s, n.port, n.good) - cost));
    return { gold, days: Math.max(0, plan.out.days + plan.back.days - plan.direct.days) };
  },
  // 수요 회복: 남은 부족분이 회복 속도로 지수적으로 줄어듦 (dt를 나눠 적용해도 결과가 같음)
  recover(s, dt) {
    if (!s.demand) return;
    const k = 1 - Math.exp(-G.BAL.market.recover * dt);
    for (const key in s.demand) {
      const d = s.demand[key] + (1 - s.demand[key]) * k;
      if (d > 0.995) delete s.demand[key]; else s.demand[key] = d;
    }
  },

  // from에서 사서 to에서 팔 때 단위당 차익이 가장 큰 품목 (차익 > 0 일 때만). s를 주면 to의 현재 수요 반영
  bestGood(from, to, s, nowMs) {
    let best = null;
    for (const g of G.DATA.goods) {
      if (g.expansion) continue; // 기존 자동 항로의 경제 기준
      const weight = g.w || 1;
      const buy = this.buyTotal(s, from, g.id, 1, this.price(from, g.id, nowMs));
      const qty = s && s.news && s.news.port === to && s.news.good === g.id
        ? Math.max(1, Math.min(Math.floor(G.State.derived(s).capacity / weight), Math.floor(s.gold / buy))) : 1;
      const margin = Math.round(this.sellPrice(s, to, g.id, qty, { base: this.price(to, g.id, nowMs) })) - buy, per = margin / weight;
      if (margin > 0 && (!best || per > best.per)) best = { good: g.id, margin, per };
    }
    return best;
  },

  saleMath(s, total, cost) {
    const margin = total - cost;
    let profit = margin;
    if (profit > 0) profit = Math.round(profit * (1 + G.State.derived(s).tradeBonus) * (G.BAL.voyage.profitMul || 1));
    const wage = G.Officer ? G.Officer.wage(s, profit) : 0;
    const bonus = profit - margin, revenue = Math.round(cost + (profit - wage));
    return { total, cost, bonus, wage, revenue, net: revenue - cost, profit: profit - wage };
  },

  netProfit(s, revenue, cost, entry) {
    const { profit, wage } = this.saleMath(s, revenue, cost);
    if (wage && entry) {
      s.stats.wages = (s.stats.wages || 0) + wage;
      entry.wage = wage;
    }
    return profit;
  },

  contractQuantity(s, port, good, qty, lots = []) {
    const K = s.contract;
    if (!K || K.left <= 0 || K.port !== port || K.good !== good) return 0;
    if (!K.trial) return qty;
    const shipped = lots.reduce((n, lot) => n + (lot.port === K.from ? lot.qty : 0), 0);
    return shipped >= K.need ? K.need : 0;
  },

  contractDeliver(s, port, good, qty, lots) {
    qty = this.contractQuantity(s, port, good, qty, lots);
    if (!qty) return null;
    const K = s.contract;
    K.got = Math.min(K.need, K.got + qty);
    return K.got >= K.need ? this.contractDone(s) : null;
  },

  // 입항 자동 정산: 실은 화물을 모두 팔고 → 다음 기항지에서 가장 남는 품목을 적재량만큼 산다
  settle(s, portId, nextId, nowMs) {
    const d = G.State.derived(s);
    const V = s.voyage;
    const entry = { port: portId, sold: null, bought: null, supplies: 0, gain: 0 };

    if (V.cargo) {
      const c = V.cargo;
      const M = G.BAL.market, key = portId + '.' + c.good;
      const favored = this.newsQty(s, portId, c.good, c.qty);
      const revenue = Math.round(c.qty * this.sellPrice(s, portId, c.good, c.qty, { base: this.price(portId, c.good, nowMs) }));
      if (favored > 0) s.news.cap -= favored;
      s.demand = s.demand || {};
      s.friend = s.friend || {}; const fl0 = this.friendLv(s, portId);
      if (!s.friendFixed) s.friend[portId] = (s.friend[portId] || 0) + c.qty; // 우호도: 판 수량 누적 (값은 판 뒤부터 반영)
      if (this.friendLv(s, portId) > fl0) entry.friendUp = this.friendLv(s, portId);
      s.demand[key] = Math.max(M.floor, this.demand(s, portId, c.good) - c.qty * M.drop); // 판 만큼 수요 감소
      const profit = this.netProfit(s, revenue, c.cost, entry);
      const got = c.cost + profit;
      s.gold += got;
      s.stats.tradeProfit += profit;
      entry.sold = { good: c.good, qty: c.qty, revenue: got, profit };
      const delivered = this.contractDeliver(s, portId, c.good, c.qty);
      if (delivered) entry.contract = delivered;
      entry.gain = profit;
      V.cargo = null;
    }

    s.docks = (s.docks || 0) + 1;
    const sup = s.docks % G.BAL.voyage.suppliesEvery === 0 ? 1 : 0; // 입항 N번마다 물자 +1
    s.supplies += sup; entry.supplies = sup;

    let best = nextId ? this.bestGood(portId, nextId, s, nowMs) : null;
    const K = s.contract; // 계약: 다음 기항지가 계약 항구이고 여기가 산지면 계약 품목을 우선 실음
    if (K && nextId === K.port && portId === K.from) best = { good: K.good };
    if (best) {
      const p = this.price(portId, best.good, nowMs);
      let qty = Math.min(Math.floor(d.capacity / (G.DATA.goodById[best.good].w || 1)), K && best.good === K.good && nextId === K.port ? Math.max(1, K.need - K.got) : Infinity);
      while (qty > 0 && this.buyTotal(s, portId, best.good, qty, p) > s.gold) qty--;
      if (qty > 0) {
        const cost = this.buyTotal(s, portId, best.good, qty, p);
        const favored = this.newsQty(s, portId, best.good, qty, 'buy');
        if (favored) s.supplyNews.cap -= favored;
        s.gold -= cost;
        V.cargo = { good: best.good, qty, cost };
        entry.bought = { good: best.good, qty, price: cost / qty };
      }
    }

    s.log.unshift(entry);
    if (s.log.length > 12) s.log.length = 12;
    return entry;
  },

  // 추천 항로: 항구 2~4곳 순서 조합(회전 중복 제거) 중 예상 수익이 가장 큰 것
  bestRoute(s) {
    const ids = G.Routes.openPorts().map(p => p.id), seen = {}, all = [], many = ids.length > 6;
    const linked = (a, b) => G.Routes.laneDays(a, b) != null;
    const rec = pre => {
      if (many && pre.length >= 2 && !linked(pre[pre.length - 2], pre[pre.length - 1])) return; // 항구가 많으면 바로 이어진 항구끼리만
      if (pre.length >= 2) {
        const key = pre.map((_, i) => pre.slice(i).concat(pre.slice(0, i)).join('>')).sort()[0];
        if (!seen[key] && G.Routes.validRoute(pre)) { seen[key] = 1; all.push(pre.slice()); }
      }
      if (pre.length < 4) for (const id of ids) if (!pre.includes(id)) rec(pre.concat(id));
    };
    rec([]);
    let best = null, bg = -1;
    for (const r of all) { const g = this.estimate(s, r).goldPerSec; if (g > bg + 1e-9) { bg = g; best = r; } }
    return best;
  },

  // 현재 항로(또는 route)를 계속 돌 때의 평균 수익(초당) — 오프라인 보상·화면 표시·항로 비교용
  // 수요 포화·품목 자동 선택까지 정확히 반영하려고 상태 사본으로 실제 항해를 돌려 본다 (금화 부족은 무시).
  // 빈 수요에서 warm바퀴 돈 뒤 meas바퀴의 교역 차익을 잰다. 해적 현상금·물자는 기대값으로 더함. 같은 조건이면 캐시
  estimate(s, route, nowMs = Date.now()) {
    const d = G.State.derived(s), V = G.BAL.voyage;
    route = route || s.voyage.route;
    let loop = 0;
    for (let i = 0; i < route.length; i++) loop += G.Routes.path(route[i], route[(i + 1) % route.length], nowMs).days / (d.daysPerSec * this.windMul(route[i], route[(i + 1) % route.length], nowMs)) + V.dockSec;
    const fr = G.DATA.ports.map(p => this.friendLv(s, p.id)).join('');
    const key = [route.join('>'), fr, d.capacity, d.tradeBonus.toFixed(4), d.daysPerSec.toFixed(4), d.fire, this.seasonIdx(nowMs), G.Officer ? G.Officer.bonus(s).wage.toFixed(4) : 0].join('|');
    if (!this._est || Object.keys(this._est).length > 300) this._est = {}; // 캐시 크기 제한
    let tradePerSec = this._est[key];
    if (tradePerSec == null) {
      const c = { ship: s.ship, crew: s.crew, party: s.party, office: s.office, officers: s.officers, roster: s.roster, zoneLv: s.zoneLv, gold: 1e12, supplies: 0, seed: 1, docks: 0, demand: {}, friend: null, friendFixed: true,
        log: [], stats: { tradeProfit: 0, bounty: 0 }, settings: { manual: false }, voyage: null };
      const saveChance = V.encounterChance; V.encounterChance = 0; // 사본 항해에선 해적 조우 끔 (기대값으로 따로 더함)
      try {
        c.friend = {}; for (const p of G.DATA.ports) { const lv = this.friendLv(s, p.id); c.friend[p.id] = lv ? G.BAL.friend.at[lv - 1] : 0; } // 지금 단계로 고정해서 잼 (friendFixed: 사본 안에서는 안 오름)
        G.Sim.setRoute(c, route, nowMs);
        G.Sim.tick(c, loop * 3, false, 'estimate', nowMs);
        const p0 = c.stats.tradeProfit;
        G.Sim.tick(c, loop * 4, false, 'estimate', nowMs);
        tradePerSec = (c.stats.tradeProfit - p0) / (loop * 4);
      } finally { V.encounterChance = saveChance; }
      this._est[key] = tradePerSec;
    }
    const bounty = V.encounterChance * (V.bountyBase + V.bountyPerFire * d.fire) * route.length / loop;
    return { goldPerSec: tradePerSec + bounty, suppliesPerSec: route.length / V.suppliesEvery / loop, loopSec: loop };
  },

  // ── 계약 게시판 (2026-12-09, SPEC 2.5) ──
  // 의뢰 하나 만들기. k = 크기(1~3, 적재량 k배). risky = 위험 항로 계약 (위험 해역 제압 단계만큼 보상↑)
  deliveryTiers: [
    { fame: 5, need: 5, rate: 1.15 }, { fame: 12, need: 10, rate: 1.25 },
    { fame: 25, need: 12, rate: 1.30 }, { fame: 45, need: 15, rate: 1.35 },
    { fame: 70, need: 18, rate: 1.40 },
  ],
  earlyOrder: { trial: true, from: 'ningbo', port: 'nagasaki', good: 'silk', need: 6,
    gold: 15, supplies: 0, fame: 0, left: 240 },

  addEarlyOrder(s) {
    if (s.settings.manual && !s.earlyOrderUsed && !s.contracts.some(c => c.trial)) {
      s.contracts.push({ ...this.earlyOrder, need: this.earlyOrder.need * G.Market.lotScale(s, this.earlyOrder.good) });
    }
  },

  contractOptions(s, need = 0) {
    const opts = [], capacity = need ? G.State.derived(s).capacity : 0;
    const ports = G.DATA.ports.filter(p => (p.area || 1) <= G.Routes.areaOf(s));
    for (const p of ports) for (const g of G.DATA.goods) {
      if (need * (g.w || 1) > capacity || (!s.settings.manual && g.expansion) || this.tag(p.id, g.id) === 'cheap') continue;
      const src = ports.find(q => q.id !== p.id && (s.settings.manual
        ? G.Market.supply(q.id, g.id) && !G.Market.isRestricted(q.id, g.id) && !G.Market.isRestricted(p.id, g.id)
        : this.tag(q.id, g.id) === 'cheap') && G.Routes.path(q.id, p.id));
      if (src) opts.push([p.id, g.id, src.id]);
    }
    return opts;
  },

  deliveryEligible(s, c) {
    if (c.trial) return s.settings.manual && G.State.derived(s).capacity + 1e-8 >= c.need * G.Market.weight(s, c.good);
    return !c.tier || (s.fame >= c.tier && G.State.derived(s).capacity >= c.need * G.Market.weight(s, c.good));
  },

  addDeliveryOffers(s) {
    if (s.fame < this.deliveryTiers[0].fame) return;
    const previous = G.Routes.maxArea;
    G.Routes.sync(s);
    try {
      for (const { fame, need, rate } of this.deliveryTiers) {
        if (s.fame < fame || s.contract?.tier === fame || s.contracts.some(c => c.tier === fame)
          || G.State.derived(s).capacity < need) continue;
        const opts = this.contractOptions(s, need).filter(([port, good]) =>
          !s.contracts.some(c => c.port === port && c.good === good)
          && !(s.contract?.port === port && s.contract?.good === good));
        if (!opts.length) continue;
        const [port, good, from] = opts[Math.floor(G.State.rand(s) * opts.length)];
        const C = G.BAL.contract, k = need / 5;
        s.contracts.push({ port, good, from, need: need * G.Market.lotScale(s, good), tier: fame, k, risky: false,
          gold: Math.ceil(Math.round(G.Trade.price(port, good, G.Market.now()) * need * rate * 100) / 100),
          supplies: Math.ceil(C.supplies * k), fame: Math.min(3, Math.ceil(k)), left: C.secPerLoad * k });
      }
    } finally { G.Routes.maxArea = previous; }
  },

  contractMake(s, k, risky) {
    const C = G.BAL.contract, rand = () => G.State.rand(s), d = G.State.derived(s);
    const opts = this.contractOptions(s);
    const taken = (s.contracts || []).map(c => c.port + c.good);
    const pool = opts.filter(o => !taken.includes(o[0] + o[1]));
    const o = (pool.length ? pool : opts)[Math.floor(rand() * (pool.length || opts.length))];
    const lv = G.DATA.bestLv(s), mul = k * (risky ? 1 + lv * C.risky.mulPerLv : 1);
    const gold = Math.max(C.minGold, Math.round(this.estimate(s).goldPerSec * C.goldSec * mul / 10) * 10);
    const requested = Math.max(1, Math.floor(d.capacity / (G.DATA.goodById[o[1]].w || 1)) * k);
    const need = (s.bulkTrade === 1 ? Math.min(40, requested) : requested) * G.Market.lotScale(s, o[1]);
    return { port: o[0], good: o[1], from: o[2], need, k, risky: !!risky, gold,
      supplies: C.supplies * k + (risky ? C.risky.supplies : 0), fame: Math.min(3, k * (risky ? 2 : 1)), left: C.secPerLoad * k * (risky ? 1.3 : 1) };
  },
  // dt초(켜 둔 시간) 진행: 게시판 채우기·새로 고침, 받은 계약 기한. 기한이 지나면 {failed} 돌려줌
  contractTick(s, dt) {
    const C = G.BAL.contract;
    if (!s.contracts) s.contracts = [];
    const boardOpen = (s.quest || 0) >= C.afterQuest; // 첫 안내 목표 몇 개를 마친 뒤부터 (처음엔 한 번에 너무 많지 않게)
    if (s.contractIn == null) s.contractIn = C.first;
    let ev = null;
    const K = s.contract;
    if (K && (K.left -= dt) <= 0) {
      s.contract = null;
      if (!K.trial) G.Fame.change(s, -2, '계약 기한 초과');
      ev = { failed: K };
    }
    if (boardOpen && (s.contractIn -= dt) <= 0) {
      s.contractIn = C.refresh; s.contracts = [];
      const risky = G.DATA.bestLv(s) >= C.risky.minLv;
      for (let i = 0; i < C.offers; i++) s.contracts.push(this.contractMake(s, risky && i === C.offers - 1 ? 2 : i + 1, risky && i === C.offers - 1));
      if (!ev) ev = { fresh: true };
    }
    for (let i = s.contracts.length - 1; i >= 0; i--) {
      if (!s.contracts[i].trial && !this.deliveryEligible(s, s.contracts[i])) s.contracts.splice(i, 1);
    }
    this.addDeliveryOffers(s);
    this.addEarlyOrder(s);
    return ev;
  },
  contractTake(s, i) {
    const c = s.contracts && s.contracts[i];
    if (!c) return { ok: false, reason: '없는 계약' };
    if (s.contract) return { ok: false, reason: '이미 받은 계약이 있어요' };
    if (!this.deliveryEligible(s, c)) return { ok: false, reason: '이 계약에 필요한 명성 또는 적재량이 부족해요' };
    if (c.trial) s.earlyOrderUsed = true;
    s.contracts.splice(i, 1); s.contract = Object.assign({ got: 0 }, c);
    return { ok: true };
  },
  contractDrop(s) {
    if (!s.contract) return;
    if (!s.contract.trial) G.Fame.change(s, -1, '계약 포기');
    s.contract = null;
  },
  contractDone(s) {
    const K = s.contract; s.contract = null;
    s.gold += K.gold; s.supplies += K.supplies;
    const fame = G.Fame.change(s, Math.min(3, Math.floor(K.fame)), '계약 완수');
    s.stats.contracts = (s.stats.contracts || 0) + 1;
    if (G.Rank) G.Rank.addTrade(s, K.gold);
    return { port: K.port, good: K.good, gold: K.gold, supplies: K.supplies, fame };
  },
  // 계약을 이루는 항로 안 (지금 항로에 산지 → 계약 항구를 연달아 끼움)
  contractRoute(s) { const K = s.contract; return K ? G.Routes.insertBest(s.voyage.route, [K.from, K.port]) : null; },

  // 떠다니는 화물 보상 (BAL.flotsam). rnd: 0~1 (테스트용으로 주입 가능)
  flotsam(s, rnd) {
    const F = G.BAL.flotsam, r = rnd == null ? Math.random() : rnd;
    const gold = Math.max(F.minGold, Math.round(this.estimate(s).goldPerSec * F.goldSec));
    return { gold, supplies: r < F.supChance ? 1 : 0 };
  },
};
