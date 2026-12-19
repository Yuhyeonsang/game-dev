// 근해 방치 자동 항해: 항로 순환, 입항 정산, 근해 해적 자동 격퇴, 오프라인 보상 (DOM 없음)
var G = globalThis.G = globalThis.G || {};

G.RiskFish = {
  near: 'nagasaki',
  mainland: 'ningbo',
  name: '붉은돛참돔',
  spots: { outward: 0.12, deeper: 0.30 },
  edge: 0.56,
  strait: 0.055,
  patrolCycle: 10,
  prices: { nagasaki: [12, 30], ningbo: [20, 47] },

  canStart(s) {
    return s.settings.manual && !s.exp && s.voyage.docked && !s.voyage.sailing
      && G.Sim.dockPort(s) === this.near;
  },

  start(s) {
    if (!this.canStart(s)) return { ok: false, reason: '나가사키 선착장에서 출항할 수 있어요.' };
    if (G.Market.holdFree(s) < 1) return { ok: false, reason: '어획을 실을 화물칸 한 칸이 필요해요.' };
    const V = s.voyage, days = G.Routes.lane(this.near, this.mainland).days;
    Object.assign(V, {
      path: { nodes: [this.near, this.mainland], segs: [days], days },
      sailing: true, docked: false, prog: 0, wind: 1, enc: null, lastTrip: null,
      pirate: null, pirateDelay: 0, tripCost: 0, inspection: null, manualVia: null,
      riskFish: { phase: 'outward', exposure: 0, hp: G.State.derived(s).maxHp, outer: false, inner: false, patrol: 0 },
      fishReport: null,
    });
    delete V.fished;
    delete V.fishingLeft;
    return { ok: true };
  },

  count(r) { return Number(r?.outer === true) + Number(r?.inner === true); },

  action(s, action) {
    const r = s.voyage.riskFish;
    if (!r || s.exp) return { ok: false, reason: '위험 낚시 항차에서 할 수 있어요.' };
    if (action === 'catch' && (r.phase === 'outer' || r.phase === 'inner') && !r[r.phase]) {
      if (G.Market.holdFree(s) < 1) return { ok: false, reason: '화물칸이 가득 찼어요. 지금 귀항할 수 있어요.' };
      r[r.phase] = true;
    } else if (action === 'deeper' && r.phase === 'outer' && r.outer && G.Market.holdFree(s) >= 1) {
      r.phase = 'deeper';
    } else if (['near', 'detour'].includes(action) && ['outward', 'outer', 'deeper', 'inner'].includes(r.phase)) {
      if (action === 'detour' && !r.outer) return { ok: false, reason: '바깥 어획을 실은 뒤 선택할 수 있어요.' };
      if (r.outer) {
        const plan = this.returnPlan(s, action);
        r.returnRoute = action === 'detour' ? 'detour' : plan.spotted ? 'spotted' : 'strait';
      }
      r.phase = 'near';
    } else if (action === 'mainland' && this.count(r) && ['outer', 'inner'].includes(r.phase)) {
      r.phase = 'mainland';
    } else return { ok: false, reason: '지금은 그 행동을 할 수 없어요.' };
    return { ok: true };
  },

  damage(exposure) {
    return Math.max(0, exposure - 8) * 8 + Math.max(0, exposure - 14) * 12;
  },

  target(s) {
    const { phase } = s.voyage.riskFish;
    return s.voyage.path.days * ({ outer: this.spots.outward, inner: this.spots.deeper, near: 0, mainland: 1 }[phase] ?? this.spots[phase]);
  },

  seconds(s, target) {
    const V = s.voyage;
    if (target === 0 && V.riskFish.returnRoute) return this.returnTime(s, V.riskFish.returnRoute);
    return Math.abs(target - s.voyage.prog) / G.State.derived(s).daysPerSec;
  },

  patrolAt(time) {
    const phase = time % this.patrolCycle;
    return { offset: phase < 5 ? phase / 2.5 - 1 : 3 - phase / 2.5, heading: phase < 5 ? '북상' : '남하' };
  },

  returnTime(s, route) {
    const V = s.voyage, crossing = V.path.days * this.strait;
    const extra = route === 'detour' ? Math.min(V.prog, V.path.days * this.spots.outward) * 0.65
      : route === 'spotted' ? Math.min(V.prog, crossing) * 2 : 0;
    return (V.prog + extra) / G.State.derived(s).daysPerSec;
  },

  returnPlan(s, route) {
    const V = s.voyage, r = V.riskFish;
    const speed = G.State.derived(s).daysPerSec, strait = V.path.days * this.strait;
    const crossing = (Math.max(0, V.prog - strait) + (route === 'detour'
      ? 0.65 * Math.max(0, Math.min(V.prog, V.path.days * this.spots.outward) - strait) : 0)) / speed;
    const projected = this.patrolAt(r.patrol + crossing);
    const spotted = route !== 'detour' && Math.abs(projected.offset) < 0.36;
    return { crossing, projected, spotted,
      eta: this.returnTime(s, spotted ? 'spotted' : route) };
  },

  tickReturn(s, dt, now) {
    const V = s.voyage, r = V.riskFish, rate = G.State.derived(s).daysPerSec;
    const eta = this.returnTime(s, r.returnRoute);
    const use = Math.min(dt, eta);
    r.patrol = (r.patrol + use) % this.patrolCycle;
    const turn = V.path.days * (r.returnRoute === 'detour' ? this.spots.outward : this.strait);
    const direct = r.returnRoute === 'strait' ? 0 : Math.max(0, V.prog - turn) / rate;
    if (r.returnRoute === 'spotted' && direct > 0 && use >= direct) {
      r.hp -= Math.min(6, Math.max(0, r.hp - 1));
    }
    const factor = r.returnRoute === 'detour' ? 1.65 : r.returnRoute === 'spotted' ? 3 : 1;
    const start = direct > 0 && use >= direct ? turn : V.prog - rate * Math.min(use, direct);
    V.prog = Math.max(0, start - rate * Math.max(0, use - direct) / factor);
    if (dt >= eta) return this.finish(s, this.near, now - (dt - use) * 1000, false);
    return null;
  },

  tick(s, dt, now) {
    const V = s.voyage, r = V.riskFish, days = V.path.days, target = this.target(s);
    if (r.returnRoute) return this.tickReturn(s, dt, now);
    const waiting = r.phase === 'outer' || r.phase === 'inner';
    const use = waiting ? dt : Math.min(dt, this.seconds(s, target));
    r.patrol = (r.patrol + use) % this.patrolCycle;
    const speed = G.State.derived(s).daysPerSec;
    const next = V.prog + Math.sign(target - V.prog) * use * speed;
    const low = days * this.spots.outward, high = days * this.edge;
    const exposed = waiting ? use : Math.max(0, Math.min(high, Math.max(V.prog, next))
      - Math.max(low, Math.min(V.prog, next))) / speed;
    const pressure = r.exposure + exposed;
    r.hp = Math.max(0, r.hp - (this.damage(pressure) - this.damage(r.exposure)));
    r.exposure = pressure;
    if (!r.hp) return this.finish(s, this.near, now, true);
    if (waiting) return null;
    V.prog = next;
    if (Math.abs(V.prog - target) > 1e-9) return null;
    V.prog = target;
    if (r.phase === 'near' || r.phase === 'mainland') {
      return this.finish(s, r.phase === 'near' ? this.near : this.mainland, now - (dt - use) * 1000, false);
    }
    r.phase = r.phase === 'outward' ? 'outer' : 'inner';
    return this.tick(s, dt - use, now);
  },

  payout(r, port) {
    const [outer, inner] = this.prices[port];
    return Number(r.outer) * outer + Number(r.inner) * inner;
  },

  finish(s, port, now, sunk) {
    const V = s.voyage, r = V.riskFish;
    if (!r || !V.sailing || V.docked || (!sunk && !['near', 'mainland'].includes(r.phase))) return null;
    const catchCount = this.count(r);
    const gold = sunk ? 0 : this.payout(r, port);
    const report = { type: 'risk-fish', port, sunk, gold, count: catchCount };
    if (sunk) {
      s.hold = {};
      s.cargoSources = {};
    } else {
      s.gold += gold;
      if (r.outer && r.inner && s.gear.shards < 20) {
        s.gear.shards++;
        report.shard = true;
      }
      if (catchCount && ++s.docks % G.BAL.voyage.suppliesEvery === 0) s.supplies++;
    }
    Object.assign(V, { port, leg: Math.max(0, V.route.indexOf(port)), sailing: false, docked: true,
      path: null, prog: 0, dock: 0, riskFish: null, fishReport: report });
    G.Market.observe(s, port, now);
    return report;
  },

  clean(s) {
    const V = s.voyage, r = V.riskFish, report = V.fishReport;
    const phases = ['outward', 'outer', 'deeper', 'inner', 'near', 'mainland'];
    V.riskFish = s.settings.manual && V.sailing && V.path?.nodes.length === 2
      && V.path.nodes[0] === this.near && V.path.nodes[1] === this.mainland
      && phases.includes(r?.phase) && typeof r.outer === 'boolean' && typeof r.inner === 'boolean'
      && Number.isFinite(r.exposure) && r.exposure >= 0 && Number.isFinite(r.hp) && r.hp > 0
      ? { phase: r.phase, outer: r.outer, inner: r.inner, exposure: r.exposure, hp: r.hp,
        patrol: Number.isFinite(r.patrol) && r.patrol >= 0 ? r.patrol % this.patrolCycle : r.exposure % this.patrolCycle } : null;
    if (V.riskFish?.phase === 'near' && V.riskFish.outer && ['strait', 'detour', 'spotted'].includes(r.returnRoute)) {
      V.riskFish.returnRoute = r.returnRoute;
    }
    V.fishReport = report?.type === 'risk-fish' && Object.hasOwn(this.prices, report.port)
      && typeof report.sunk === 'boolean' && Number.isInteger(report.count) && report.count >= 0 && report.count <= 2
      && Number.isInteger(report.gold) && report.gold >= 0 && report.gold <= 67
      ? { type: 'risk-fish', port: report.port, sunk: report.sunk, count: report.count, gold: report.gold } : null;
  },
};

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
    if (V.riskFish?.phase === 'near') return G.RiskFish.near;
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
    nowMs ??= G.Market.now();
    V.departedAt = nowMs;
    V.path = manualPath || G.Routes.path(from, to, nowMs);
    V.prog = 0; V.sailing = true; V.wind = G.Trade.windMul(from, to, nowMs); // 계절풍
    delete V.fished;
    delete V.fishingLeft;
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

  canFish(s) {
    const V = s.voyage;
    return V.sailing && !V.docked && !s.exp && !V.riskFish && !V.pirate && !(V.pirateDelay > 0) && V.path &&
      G.Routes.pathLanes(V.path).every(lane => !G.BAL.pirate.chance[G.Routes.threat(lane, s)]);
  },

  fish(s) {
    const V = s.voyage;
    if (!this.canFish(s)) {
      return { ok: false, reason: '안전하게 항해 중일 때 낚시할 수 있어요.' };
    }
    if (V.fished === true) return { ok: false, reason: '이번 항차에서는 이미 낚시했어요.' };
    V.fished = true;
    V.fishingLeft = 2;
    return { ok: true };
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
    if (s.settings?.manual && dt > 0) G.Fleet.advance(s, dt);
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
    let now = startMs ?? G.Market.now() - dt * 1000;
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
    if (V.riskFish) {
      const report = mode === 'live' ? G.RiskFish.tick(s, dt, now + dt * 1000) : null;
      advance(dt);
      if (report) ev.push(report);
      return ev;
    }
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
          const encounter = this.depart(s, mode, null, now);
          if (encounter) ev.push(encounter);
        }
        continue;
      }
      const dps = G.State.derived(s).daysPerSec * (V.wind || 1);
      const travel = Math.max(0, (V.path.days - V.prog) / dps);
      if (!Number.isFinite(travel) || !(dps > 0)) break;
      const p = V.pirate;
      if (manual && p && !p.fighting) {
        advance(dt);
        break;
      }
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
      const arrived = !V.pirate && V.prog >= V.path.days - 1e-9;
      if (V.fished === true && Number.isFinite(V.fishingLeft) && V.fishingLeft > 0 && !p) {
        V.fishingLeft -= use;
        if (V.fishingLeft <= 1e-9 || arrived) {
          delete V.fishingLeft;
          ev.push({ type: 'fish' });
        }
      }
      if (arrived) {
        const port = this.nextStop(s);
        if (manual) {
          const from = V.path.nodes[0];
          V.port = port; V.leg = Math.max(0, V.route.indexOf(port));
          V.sailing = false; V.docked = true; V.dock = 0; V.path = null; V.prog = 0;
          V.detour = null; V.detourAt = false;
          const cost = V.tripCost || 0;
          const inspection = G.Market.inspect(s, port);
          const loss = inspection?.cost || 0;
          V.lastTrip = { port, from, cost, profit: -(cost + loss), realized: -(cost + loss),
            fameSettled: false, ...G.Market.arrivalCargo(s, from) };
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
        const e = G.Trade.settle(s, port, this.nextStop(s), now);
        ev.push({ type: 'trade', port, entry: e });
      }
    }
    return ev;
  },

  // 배 위치 (노드 맵 0~1 좌표) + 진행 방향
  shipPos(s, progress) {
    const V = s.voyage, P = G.DATA.portById;
    if (progress === undefined && ['detour', 'spotted'].includes(V.riskFish?.returnRoute)) {
      const pos = this.shipPos(s, V.prog), fraction = V.prog / V.path.days;
      const { strait, spots } = G.RiskFish;
      const offset = V.riskFish.returnRoute === 'detour'
        ? 0.024 * Math.min(1, fraction / strait, Math.max(0, spots.outward - fraction) / (spots.outward - strait))
        : 0.032 * Math.sin(Math.PI * Math.min(1, fraction / strait));
      return { ...pos, x: pos.x + Math.sin(pos.ang) * offset, y: pos.y - Math.cos(pos.ang) * offset };
    }
    progress ??= V.prog;
    if (!V.sailing) { const p = P[this.dockPort(s)]; return { x: p.x, y: p.y, ang: 0, docked: true }; }
    let left = progress;
    for (let i = 0; i < V.path.segs.length; i++) {
      const a = P[V.path.nodes[i]], b = P[V.path.nodes[i + 1]], seg = V.path.segs[i];
      if (left <= seg || i === V.path.segs.length - 1) {
        const t = Math.min(1, left / seg), pts = G.Routes.lanePts(a.id, b.id); // 경유점 꺾은선 위에서 길이 비율로
        let L = 0; const len = []; for (let k = 1; k < pts.length; k++) { const d = Math.hypot(pts[k].x - pts[k - 1].x, pts[k].y - pts[k - 1].y); len.push(d); L += d; }
        let u = t * L;
        for (let k = 0; k < len.length; k++) {
          const A = pts[k], B = pts[k + 1];
          if (u <= len[k] || k === len.length - 1) { const v = len[k] ? Math.min(1, u / len[k]) : 1; return { x: A.x + (B.x - A.x) * v, y: A.y + (B.y - A.y) * v, ang: Math.atan2(B.y - A.y, B.x - A.x) + (V.riskFish?.phase === 'near' ? Math.PI : 0), docked: false }; }
          u -= len[k];
        }
      }
      left -= seg;
    }
  },

  // 마지막 저장 이후 흐른 시간(초). 기기 시계를 뒤로 돌리면 그만큼 '시간 빚'으로 남겨 다음 경과에서 깎음
  // → 시계를 앞으로 돌려 보상 받고 되돌리는 반복이 이득이 없음 (서버 없는 MVP용 가벼운 대응)
  elapsed(s, nowMs) {
    if (s.settings?.manual && s.offlineThrough != null) {
      return Math.max(0, (nowMs - Math.max(s.savedAt, s.offlineThrough)) / 1000);
    }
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
      if (withNews && skipped) G.Trade.newsTick(s, skipped / 1000);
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
        loops: 0, route: s.voyage.route.slice(), fleet, fished: events.some(e => e.type === 'fish'),
        inspection: events.find(e => e.type === 'inspection') };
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
