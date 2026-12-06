// 배 무역: 해로가 연결된 항구 도시가 주기적으로 상선을 보내고, 도착하면 금 + 시장 성장
//  - 상대 항구는 적 도시가 아니고 보내는 쪽 보급망 안에 있어야 함 (보급 루트와 연동)
//  - 수익 = (기본 + 항로 길이 비례) × 친밀도 배율. 국가 금고(faction.gold)에 들어가고, 양쪽 아군 도시의 누적 재정에 반씩 기록
//  - 무역 1회마다 양쪽 아군 항구의 시장 레벨 +1 → 그 도시 금 수입 +3%/레벨 (sim.baseIncome)
//  - 항해 중 적 부대가 가까이 오면 약탈(침몰)
var G = globalThis.G = globalThis.G || {};

(function () {
  const C = G.CONFIG;
  const TC = C.trade;
  const U = G.Util;

  function intimacyMult(b) { return 0.5 + (b.intimacy != null ? b.intimacy : 50) / 100; } // 0.5 ~ 1.5

  const Trade = {
    intimacyMult,

    cargoFor(route, from) {
      return (TC.baseCargo + route.len * TC.cargoPerDist) * intimacyMult(from);
    },

    // 이 항구가 지금 상선을 보낼 수 있는 상대 도시들
    partners(state, b) {
      const net = state.supplyNet[b.owner];
      return G.Cities.seaRoutes(state, b).map(ri => {
        const r = state.routes[ri];
        return { ri, r, other: U.findBase(state, r.a === b.id ? r.b : r.a) };
      }).filter(p => !(p.other.owner && p.other.owner !== b.owner) && net && net.has(p.other.id));
    },

    launch(state, b) {
      if (!state.ships) state.ships = [];
      const list = Trade.partners(state, b);
      if (!list.length) return null;
      b.tradeNext = ((b.tradeNext || 0) + 1) % list.length; // 상대 항구를 돌아가며
      const { ri, r, other } = list[b.tradeNext];
      const pts = (r.a === b.id ? r.pts : r.pts.slice().reverse()).map(p => ({ x: p.x, y: p.y }));
      const ship = { id: state.nextId++, owner: b.owner, from: b.id, to: other.id, ri, x: pts[0].x, y: pts[0].y, path: pts.slice(1), cargo: Trade.cargoFor(r, b) };
      state.ships.push(ship);
      return ship;
    },

    deliver(state, sh) {
      const from = U.findBase(state, sh.from), to = U.findBase(state, sh.to);
      const f = state.factions[sh.owner];
      f.gold += sh.cargo;
      const ports = [from, to].filter(b => b.owner === sh.owner);
      for (const b of ports) {
        G.Cities.ensure(b);
        const part = sh.cargo / ports.length;
        b.treasury += part;
        b.tradeRate += part / TC.rateWindow;
        b.market = Math.min(TC.marketMax, (b.market || 0) + 1);
      }
      if (sh.owner === 'player') G.log(state, `⛵ ${from.name} → ${to.name} 무역 완료 +💰${Math.round(sh.cargo)}`);
      state.events.push({ type: 'trade', owner: sh.owner, x: to.x, y: to.y, gold: sh.cargo });
    },

    update(state, dt) {
      if (!state.ships) state.ships = [];
      const decay = Math.exp(-dt / TC.rateWindow);
      for (const b of state.bases) {
        if (b.tradeRate) b.tradeRate *= decay;
        if (!b.owner || !G.Cities.seaRoutes(state, b).length) { b.tradeTimer = 0; continue; }
        if (state.ships.some(sh => sh.from === b.id)) continue; // 도시당 1척
        b.tradeTimer = (b.tradeTimer || 0) + dt;
        if (b.tradeTimer >= TC.interval) { b.tradeTimer = 0; Trade.launch(state, b); }
      }

      const keep = [];
      for (const sh of state.ships) {
        const from = U.findBase(state, sh.from);
        if (!from || from.owner !== sh.owner) continue; // 출발 항구를 잃으면 무역 취소
        const raider = state.squads.find(s => s.owner !== sh.owner && U.dist(s, sh) <= TC.raidRange);
        if (raider) {
          if (sh.owner === 'player') G.log(state, `⚠ ${from.name} 상선이 적에게 약탈당함 (-💰${Math.round(sh.cargo)})`);
          state.events.push({ type: 'raid', owner: sh.owner, x: sh.x, y: sh.y });
          continue;
        }
        let budget = dt * TC.shipSpeed * C.route.seaSpeed;
        while (budget > 1e-6 && sh.path.length) {
          const wp = sh.path[0], d = U.dist(sh, wp);
          if (budget >= d) { sh.x = wp.x; sh.y = wp.y; budget -= d; sh.path.shift(); }
          else { sh.x += (wp.x - sh.x) / d * budget; sh.y += (wp.y - sh.y) / d * budget; budget = 0; }
        }
        if (!sh.path.length) {
          const to = U.findBase(state, sh.to);
          if (to && !(to.owner && to.owner !== sh.owner)) Trade.deliver(state, sh); // 도착 전에 적에게 넘어갔으면 무효
          continue;
        }
        keep.push(sh);
      }
      state.ships = keep;
    },
  };

  G.Trade = Trade;
})();
