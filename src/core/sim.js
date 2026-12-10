// 근해 방치 자동 항해: 항로 순환, 입항 정산, 근해 해적 자동 격퇴, 오프라인 보상 (DOM 없음)
var G = globalThis.G = globalThis.G || {};

G.Sim = {
  // 항로 지정. 배는 첫 기항지에 정박한 상태로 시작하고 곧바로 정산(매입)한다.
  // (MVP 단순화: 항해 중에 항로를 바꾸면 첫 기항지로 바로 옮겨짐. 실은 화물은 유지)
  setRoute(s, route, nowMs) {
    if (!G.Routes.validRoute(route)) return false;
    if (s.settings?.manual === true && s.voyage) {
      const V = s.voyage;
      V.port = this.dockPort(s);
      V.route = route.slice();
      V.leg = Math.max(0, V.route.indexOf(V.port));
      if (s.stats) s.stats.routeEdits = (s.stats.routeEdits || 0) + 1;
      return true;
    }
    if (s.voyage && s.voyage.pirate) this.passPirate(s); // 해적 결정 대기 중에 항로를 바꾸면 자동 통과로 정산하고 진행 (항로 변경이 막히지 않게)
    const cargo = s.voyage ? s.voyage.cargo : null;
    if (s.voyage && s.stats) s.stats.routeEdits = (s.stats.routeEdits || 0) + 1; // 처음 항로 지정(새 게임)은 세지 않음
    s.voyage = { route: route.slice(), leg: 0, sailing: false, path: null, prog: 0, dock: G.BAL.voyage.dockSec, cargo, enc: null, detour: null, detourAt: false, pirate: null, pirateDelay: 0 };
    if (s.settings?.manual === true) {
      s.voyage.port = route[0];
      s.voyage.docked = true;
      s.voyage.dock = 0;
    } else G.Trade.settle(s, route[0], route[1], nowMs);
    return true;
  },

  routeNext(s) { const V = s.voyage; return V.route[(V.leg + 1) % V.route.length]; },
  dockPort(s) { const V = s.voyage; return (s.settings?.manual === true && V.port) || (V.detourAt && V.detour) || V.route[V.leg]; },
  nextStop(s) {
    const V = s.voyage;
    if (V.sailing) return V.path.nodes[V.path.nodes.length - 1];
    return (!V.detourAt && V.detour !== this.dockPort(s) && V.detour) || this.routeNext(s);
  },
  detourPlan(s, port) {
    const V = s.voyage;
    if (s.settings?.manual === true) {
      if (V.sailing || V.manualVia) return null;
      const from = this.dockPort(s), next = this.routeNext(s);
      const out = G.Routes.path(from, port), back = G.Routes.path(port, next), direct = G.Routes.path(from, next);
      return out && back && direct ? { out, back, direct } : null;
    }
    if (V.detour) return null;
    const leg = V.sailing ? (V.leg + 1) % V.route.length : V.leg;
    const from = V.route[leg], next = V.route[(leg + 1) % V.route.length];
    const out = G.Routes.path(from, port), back = G.Routes.path(port, next);
    const direct = G.Routes.path(from, next);
    return out && back && direct ? { out, back, direct } : null;
  },
  setDetour(s, port) {
    G.Routes.sync(s);
    if (s.settings?.manual === true) {
      if (!s.voyage.docked || !G.Routes.path(this.dockPort(s), port)) return false;
      s.voyage.manualVia = port;
      return true;
    }
    if (!this.detourPlan(s, port)) return false;
    s.voyage.detour = port;
    return true;
  },

  depart(s, mode = 'live', manualPath = null, nowMs) {
    const V = s.voyage, B = G.BAL.voyage, P = G.BAL.pirate;
    if (s.settings?.manual === true && !manualPath) return null;
    const from = this.dockPort(s), to = manualPath ? manualPath.nodes[manualPath.nodes.length - 1] : this.nextStop(s);
    V.path = manualPath || G.Routes.path(from, to, nowMs);
    V.prog = 0; V.sailing = true; V.wind = G.Trade.windMul(from, to, nowMs); // 계절풍
    V.enc = G.State.rand(s) < B.encounterChance ? 0.3 + 0.4 * G.State.rand(s) : null; // 조우 지점(항로 비율)
    if (mode === 'estimate') return null;
    let threat = 0, lane = null;
    const used = new Set();
    for (const l of G.Routes.pathLanes(V.path)) {
      const key = G.Routes.laneKey(l), t = G.Routes.threat(l, s);
      if (lane === null || t > threat) { threat = t; lane = key; }
      used.add(key);
    }
    for (const key of used) {
      if (s.clear && s.clear[key] > 0 && --s.clear[key] === 0) delete s.clear[key];
    }
    if (!P.chance[threat] || G.State.rand(s) >= P.chance[threat]) return null;
    const fee = Math.max(0, G.Trade.estimate(s, null, nowMs).goldPerSec * P.feeSec);
    V.pirate = { lane, fee, delay: P.delaySec, port: from, threat, left: P.alertSec, fighting: false };
    return mode === 'offline' || s.exp || (s.settings && s.settings.pirateMode === 'auto') ? this.passPirate(s) : null;
  },

  passPirate(s) {
    const V = s.voyage, p = V.pirate;
    if (!p) return null;
    const fee = Math.min(s.gold, p.fee);
    s.gold -= fee;
    if (s.settings?.manual === true) V.tripCost = (V.tripCost || 0) + fee;
    V.pirateDelay = (V.pirateDelay || 0) + p.delay;
    V.pirate = null;
    const event = { type: 'pirate', port: p.port, fee, delay: p.delay };
    s.log.unshift(event);
    if (s.log.length > 12) s.log.length = 12;
    return event;
  },

  // dt초 진행. 화면 연출용 이벤트 목록을 돌려준다.
  tick(s, dt, withNews = false, mode = 'live', startMs) {
    const fleet = s.settings?.manual && s.fleet?.some(ship => ship.orders);
    if (!fleet) return this.tickVoyage(s, dt, withNews, mode, startMs);
    const ev = [], end = (startMs ?? G.Market.now() - dt * 1000) + dt * 1000;
    let cursor = end - dt * 1000;
    let ship;
    while ((ship = G.Fleet.next(s, end))) {
      const time = Math.max(cursor, ship.next);
      ev.push(...this.tickVoyage(s, (time - cursor) / 1000, withNews, mode, cursor));
      G.Routes.sync(s);
      const round = G.Fleet.run(s, ship, time);
      if (round) ev.push({ type: 'fleet-round', id: ship.id, ...round });
      cursor = time;
    }
    ev.push(...this.tickVoyage(s, (end - cursor) / 1000, withNews, mode, cursor));
    return ev;
  },

  tickVoyage(s, dt, withNews, mode, startMs) {
    G.Routes.sync(s); // 열린 구역 맞춤 (해적 해역 제압 단계)
    const ev = [], V = s.voyage, B = G.BAL.voyage;
    const manual = s.settings?.manual === true;
    let now = manual ? (startMs ?? G.Market.now() - dt * 1000) : 0;
    const advanceNews = sec => {
      if (!withNews) return;
      const news = G.Trade.newsTick(s, sec);
      if (news) ev.push({ type: 'news', news });
    };
    const advance = sec => {
      dt -= sec;
      if (manual) now += sec * 1000;
      else G.Trade.recover(s, sec);
      advanceNews(sec);
    };
    if (!manual && mode === 'offline' && V.pirate) ev.push(this.passPirate(s));
    if (dt > 0) advanceNews(0);
    let guard = 0;
    while (dt > 1e-9 && (mode === 'offline' || guard++ < 200)) {
      if (manual && (!V.sailing || (mode === 'offline' && V.pirate))) {
        V.docked = !V.sailing;
        advance(dt);
        break;
      }
      if (V.pirateDelay > 0) {
        const use = Math.min(dt, V.pirateDelay);
        V.pirateDelay -= use; advance(use);
        if (V.pirateDelay > 0 || !V.sailing || V.prog < V.path.days - 1e-9) continue;
      }
      if (!V.sailing) {
        const use = Math.min(dt, V.dock);
        V.dock -= use; advance(use);
        if (V.dock <= 1e-9) {
          const encounter = this.depart(s, mode, null, startMs);
          if (encounter) ev.push(encounter);
        }
        continue;
      }
      const dps = G.State.derived(s).daysPerSec * (V.wind || 1);
      const travel = Math.max(0, (V.path.days - V.prog) / dps);
      if (!Number.isFinite(travel) || !(dps > 0)) break;
      const p = V.pirate;
      const decision = p && !p.fighting ? p.left : Infinity;
      const untilEnc = V.enc == null ? Infinity : Math.max(0, (V.enc * V.path.days - V.prog) / dps); // 해적 격퇴 지점에서 멈춰 처리 (한 번에 긴 시간을 넘겨도 순서 유지)
      const use = Math.min(dt, travel > 0 || !p ? travel : Infinity, decision, untilEnc);
      V.prog = Math.min(V.path.days, V.prog + use * dps);
      advance(use);
      if (p && !p.fighting) {
        p.left = Math.max(0, p.left - use);
        if (p.left <= 1e-9) { ev.push(this.passPirate(s)); continue; }
      }
      if (V.enc != null && V.prog >= V.enc * V.path.days) {
        const bounty = B.bountyBase + B.bountyPerFire * G.State.derived(s).fire;
        s.gold += bounty; s.stats.bounty += bounty;
        ev.push({ type: 'pirate', gold: bounty, pos: this.shipPos(s) });
        V.enc = null;
      }
      if (!V.pirate && V.prog >= V.path.days - 1e-9) {
        const port = this.nextStop(s);
        if (manual) {
          const from = V.path.nodes[0];
          V.port = port; V.leg = Math.max(0, V.route.indexOf(port));
          V.sailing = false; V.docked = true; V.dock = 0; V.path = null; V.prog = 0;
          V.detour = null; V.detourAt = false;
          const cost = V.tripCost || 0;
          const inspection = G.Market.inspect(s, port);
          const loss = inspection?.cost || 0;
          const carried = Object.fromEntries(Object.keys(s.hold)
            .filter(good => s.cargoSources[good] === from).map(good => [good, { profit: 0 }]));
          V.lastTrip = { port, from, cost, profit: -(cost + loss), carried };
          if (inspection?.caught) {
            s.stats.tradeProfit -= loss;
            ev.push({ type: 'inspection', ...inspection });
          }
          V.tripCost = 0;
          s.docks = (s.docks || 0) + 1;
          const supplies = s.docks % B.suppliesEvery === 0 ? 1 : 0;
          s.supplies += supplies;
          G.Market.observe(s, port, now);
          ev.push({ type: 'trade', port, entry: { port, sold: null, bought: null, supplies, gain: 0 } });
          continue;
        }
        if (port === this.routeNext(s)) {
          V.leg = (V.leg + 1) % V.route.length;
          if (V.detourAt || V.detour === port) V.detour = null;
          V.detourAt = false;
        } else {
          V.detour = port;
          V.detourAt = true;
        }
        V.sailing = false; V.dock = B.dockSec; V.path = null; V.prog = 0;
        const e = G.Trade.settle(s, port, this.nextStop(s), startMs);
        ev.push({ type: 'trade', port, entry: e });
      }
    }
    return ev;
  },

  // 배 위치 (노드 맵 0~1 좌표) + 진행 방향
  shipPos(s) {
    const V = s.voyage, P = G.DATA.portById;
    if (!V.sailing) { const p = P[this.dockPort(s)]; return { x: p.x, y: p.y, ang: 0, docked: true }; }
    let left = V.prog;
    for (let i = 0; i < V.path.segs.length; i++) {
      const a = P[V.path.nodes[i]], b = P[V.path.nodes[i + 1]], seg = V.path.segs[i];
      if (left <= seg || i === V.path.segs.length - 1) {
        const t = Math.min(1, left / seg), pts = G.Routes.lanePts(a.id, b.id); // 경유점 꺾은선 위에서 길이 비율로
        let L = 0; const len = []; for (let k = 1; k < pts.length; k++) { const d = Math.hypot(pts[k].x - pts[k - 1].x, pts[k].y - pts[k - 1].y); len.push(d); L += d; }
        let u = t * L;
        for (let k = 0; k < len.length; k++) {
          const A = pts[k], B = pts[k + 1];
          if (u <= len[k] || k === len.length - 1) { const v = len[k] ? Math.min(1, u / len[k]) : 1; return { x: A.x + (B.x - A.x) * v, y: A.y + (B.y - A.y) * v, ang: Math.atan2(B.y - A.y, B.x - A.x), docked: false }; }
          u -= len[k];
        }
      }
      left -= seg;
    }
  },

  // 마지막 저장 이후 흐른 시간(초). 기기 시계를 뒤로 돌리면 그만큼 '시간 빚'으로 남겨 다음 경과에서 깎음
  // → 시계를 앞으로 돌려 보상 받고 되돌리는 반복이 이득이 없음 (서버 없는 MVP용 가벼운 대응)
  elapsed(s, nowMs) {
    if (!s.savedAt) return 0;
    let sec = (nowMs - s.savedAt) / 1000;
    if (sec < 0) { s.clockDebt = (s.clockDebt || 0) - sec; return 0; }
    const pay = Math.min(sec, s.clockDebt || 0);
    s.clockDebt = (s.clockDebt || 0) - pay;
    return sec - pay;
  },

  applyOffline(s, sec, withNews = false) {
    const O = G.BAL.offline;
    if (s.settings?.manual === true) {
      if (!Number.isFinite(sec) || !(sec > 0)) return null;
      const now = G.Market.now();
      const start = Math.max(0, now - sec * 1000, s.offlineThrough ?? 0);
      if (start >= now) return null;
      const elapsed = (now - start) / 1000, capped = Math.min(elapsed, O.maxHours * 3600);
      const gold = s.gold, supplies = s.supplies;
      const totals = new Map(s.fleet.map(ship => [ship.id, { id: ship.id, count: 0, profit: 0, bought: 0, sold: 0, cost: 0, delay: 0, fee: 0 }]));
      const events = this.tick(s, capped, withNews, 'offline', start);
      const skipped = Math.max(0, now - (start + capped * 1000));
      for (const ship of s.fleet) {
        if (ship.next != null) ship.next += skipped;
      }
      s.offlineThrough = now;
      s.savedAt = now;
      for (const event of events) {
        if (event.type !== 'fleet-round') continue;
        const total = totals.get(event.id);
        total.count++;
        total.profit += event.net;
        for (const key of ['bought', 'sold', 'cost', 'delay', 'fee']) total[key] += event[key];
      }
      const ships = s.fleet.filter(ship => ship.orders || totals.get(ship.id).count).map(ship => {
        const { port, dest, gold, hold, stop, reason } = ship;
        const cargo = Object.fromEntries(Object.entries(hold).map(([good, c]) => [good, { ...c }]));
        return { ...totals.get(ship.id), port, dest, gold, hold: cargo, stop, reason };
      });
      const fleet = ships.length ? {
        ships, profit: ships.reduce((sum, ship) => sum + ship.profit, 0), count: ships.reduce((sum, ship) => sum + ship.count, 0),
      } : null;
      return { sec: capped, capped: capped < elapsed, gold: s.gold - gold, supplies: s.supplies - supplies,
        loops: 0, route: s.voyage.route.slice(), fleet, inspection: events.find(e => e.type === 'inspection') };
    }
    if (!(sec >= O.minSec)) return null;
    const capped = Math.min(sec, O.maxHours * 3600);
    const V = s.voyage, goldBefore = s.gold, suppliesBefore = s.supplies;
    G.Routes.sync(s);
    const r = G.Trade.estimate(s);
    const lanes = V.route.flatMap((a, i) => G.Routes.pathLanes(G.Routes.path(a, V.route[(i + 1) % V.route.length])));
    const pirate = V.pirate || V.pirateDelay > 0 || lanes.some(l =>
      G.BAL.pirate.chance[G.Routes.threat(l)] || (s.clear && s.clear[G.Routes.laneKey(l)] > 0));
    let remaining = capped, loops = 0;
    if (pirate) {
      const events = this.tick(s, capped, withNews, 'offline');
      let earnings = 0, docks = 0;
      for (const e of events) {
        if (e.type === 'trade') { earnings += e.entry.gain; docks++; }
        else if (e.type === 'pirate' && e.gold !== undefined) earnings += e.gold;
      }
      s.gold = Math.max(0, s.gold - Math.max(0, earnings) * (1 - O.efficiency));
      s.supplies = suppliesBefore + Math.floor((s.supplies - suppliesBefore) * O.suppliesEff);
      loops = Math.floor(docks / V.route.length);
      remaining = 0;
    } else {
      while ((V.detour || V.pirateDelay > 0) && remaining > 1e-9) {
        const untilStop = V.sailing
          ? (V.path.days - V.prog) / (G.State.derived(s).daysPerSec * (V.wind || 1))
          : V.dock;
        const use = Math.min(remaining, Math.max(1e-8, untilStop + (V.pirateDelay || 0)));
        this.tick(s, use, withNews, 'offline');
        remaining -= use;
      }
      const rate = G.Trade.estimate(s);
      s.gold += Math.floor(rate.goldPerSec * remaining * O.efficiency);
      s.supplies += Math.floor(rate.suppliesPerSec * remaining * O.suppliesEff);
      loops = Math.floor(remaining / rate.loopSec);
    }
    if (withNews) G.Trade.newsTick(s, remaining + sec - capped);
    return { sec, capped: capped < sec, gold: s.gold - goldBefore, supplies: s.supplies - suppliesBefore, loops, route: V.route.slice() };
  },
};
