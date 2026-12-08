// 교역: 시세, 싼 곳/비싼 곳 표시, 입항 자동 정산, 방치 수익 추정 (DOM 없음)
var G = globalThis.G = globalThis.G || {};

G.Trade = {
  price(portId, goodId) {
    return Math.round(G.DATA.goodById[goodId].base * G.DATA.portById[portId].price[goodId]);
  },

  // 'cheap'(싼 곳·산지) | 'dear'(비싼 곳) | 'normal'
  tag(portId, goodId) {
    const m = G.DATA.portById[portId].price[goodId];
    return m <= 0.7 ? 'cheap' : m >= 1.4 ? 'dear' : 'normal';
  },

  // from에서 사서 to에서 팔 때 단위당 차익이 가장 큰 품목 (차익 > 0 일 때만)
  bestGood(from, to) {
    let best = null;
    for (const g of G.DATA.goods) {
      const margin = this.price(to, g.id) - this.price(from, g.id);
      if (margin > 0 && (!best || margin > best.margin)) best = { good: g.id, margin };
    }
    return best;
  },

  // 입항 자동 정산: 실은 화물을 모두 팔고 → 다음 기항지에서 가장 남는 품목을 적재량만큼 산다
  settle(s, portId, nextId) {
    const d = G.State.derived(s);
    const V = s.voyage;
    const entry = { port: portId, sold: null, bought: null, supplies: 0, gain: 0 };

    if (V.cargo) {
      const c = V.cargo;
      const revenue = c.qty * this.price(portId, c.good);
      let profit = revenue - c.cost;
      if (profit > 0) profit = Math.round(profit * (1 + d.tradeBonus)); // 상인 동료 보너스
      const got = c.cost + profit;
      s.gold += got;
      s.stats.tradeProfit += profit;
      entry.sold = { good: c.good, qty: c.qty, revenue: got, profit };
      entry.gain = profit;
      V.cargo = null;
    }

    s.docks = (s.docks || 0) + 1;
    const sup = s.docks % G.BAL.voyage.suppliesEvery === 0 ? 1 : 0; // 입항 N번마다 물자 +1
    s.supplies += sup; entry.supplies = sup;

    const best = nextId ? this.bestGood(portId, nextId) : null;
    if (best) {
      const p = this.price(portId, best.good);
      const qty = Math.min(d.capacity, Math.floor(s.gold / p));
      if (qty > 0) {
        s.gold -= qty * p;
        V.cargo = { good: best.good, qty, cost: qty * p };
        entry.bought = { good: best.good, qty, price: p };
      }
    }

    s.log.unshift(entry);
    if (s.log.length > 12) s.log.length = 12;
    return entry;
  },

  // 현재 항로를 한 바퀴 돌 때의 평균 수익(초당) — 오프라인 보상·화면 표시용 (금화 부족은 무시)
  estimate(s) {
    const d = G.State.derived(s), V = G.BAL.voyage, route = s.voyage.route;
    let gold = 0, sec = 0;
    for (let i = 0; i < route.length; i++) {
      const a = route[i], b = route[(i + 1) % route.length];
      const best = this.bestGood(a, b);
      if (best) gold += best.margin * d.capacity * (1 + d.tradeBonus);
      gold += V.encounterChance * (V.bountyBase + V.bountyPerFire * d.fire);
      sec += G.Routes.path(a, b).days / d.daysPerSec + V.dockSec;
    }
    return { goldPerSec: gold / sec, suppliesPerSec: route.length / V.suppliesEvery / sec, loopSec: sec };
  },
};
