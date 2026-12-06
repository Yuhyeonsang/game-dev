// 시뮬레이션 루프: 경제 → 이동(루트) → 잠복 → 시야 → 전투 → 점령 → 보급 → 충원/장군 → AI → 승패 판정
var G = globalThis.G = globalThis.G || {};

(function () {
  const C = G.CONFIG;
  const U = G.Util;
  const STEP = 0.05;
  const OWNERS = ['player', 'enemy'];

  function rangeOf(state, s) {
    const t = U.terrainAt(state.map, s.x, s.y);
    return C.unitTypes[s.type].range + (s.type === 'archer' ? (t.rangeBonus || 0) : 0);
  }
  function visionOf(state, s) {
    return C.unitTypes[s.type].vision + (U.terrainAt(state.map, s.x, s.y).visionBonus || 0);
  }
  function acquireRange(state, s) {
    if (s.hidden) return s.type === 'archer' ? rangeOf(state, s) : C.ambush.triggerRange;
    return Math.max(rangeOf(state, s), C.combat.acquireRange);
  }

  function baseIncome(b) {
    const out = { food: b.yields.food, gold: b.yields.gold };
    if (b.focus === 'food' || b.focus === 'gold') {
      const f = b.focus, o = f === 'food' ? 'gold' : 'food';
      out[f] *= 1 + (f === b.specialty ? C.base.optimizeBonus : C.base.offFocusBonus);
      out[o] *= C.base.otherPenalty;
    }
    out.tax = out.gold;                                            // 시장 보너스 전 금 수입 = 세금
    out.gold *= 1 + (b.market || 0) * C.trade.marketBonusPer;      // 배 무역으로 성장한 시장 보너스
    out.market = out.gold - out.tax;
    return out;
  }

  function incomeOf(state, owner) {
    const total = { food: 0, gold: 0 };
    for (const b of state.bases) if (b.owner === owner) { const i = baseIncome(b); total.food += i.food; total.gold += i.gold; }
    return total;
  }

  function economy(state, dt) {
    for (const owner of OWNERS) {
      const inc = incomeOf(state, owner), f = state.factions[owner];
      f.food += inc.food * dt;
      f.gold += inc.gold * dt;
    }
  }

  // 경로(루트 경유점)를 따라 이동. 구간 종류(육로/해로/도보)와 지형에 따라 속도가 달라진다.
  function movement(state, dt) {
    const W = G.Geo.width(), H = G.Geo.height();
    for (const s of state.squads) {
      s.moving = false;
      s.seg = null;
      const base = C.unitTypes[s.type].speed;
      if (s.order && s.order.kind === 'move') {
        let budget = dt;
        while (budget > 1e-6 && s.order && s.order.path.length) {
          const wp = s.order.path[0];
          const sp = base * G.Routes.segmentSpeed(state, wp.k, s.x, s.y);
          const d = U.dist(s, wp);
          s.seg = wp.k;
          if (sp * budget >= d) {
            s.x = wp.x; s.y = wp.y; budget -= d / sp;
            s.order.path.shift();
          } else {
            s.x += (wp.x - s.x) / d * sp * budget; s.y += (wp.y - s.y) / d * sp * budget; budget = 0;
          }
          s.moving = true;
        }
        if (s.order && !s.order.path.length) {
          const aid = s.order.attackId;
          s.order = null;
          if (aid != null && U.findSquad(state, aid)) s.chaseId = aid; // 접근 완료 → 교전
        }
      } else {
        const tid = s.order && s.order.kind === 'attack' ? s.order.id : s.chaseId;
        const t = U.findSquad(state, tid);
        if (t && U.dist(s, t) > rangeOf(state, s)) {
          const d = U.dist(s, t);
          const sp = base * U.terrainAt(state.map, s.x, s.y).speed * C.route.landUnitMult * dt;
          if (sp >= d) { s.x = t.x; s.y = t.y; } else { s.x += (t.x - s.x) / d * sp; s.y += (t.y - s.y) / d * sp; }
          s.seg = 'walk';
          s.moving = true;
        }
      }
      s.x = U.clamp(s.x, 1, W - 1); s.y = U.clamp(s.y, 1, H - 1);
    }
  }

  function ambushUpdate(state, dt) {
    for (const s of state.squads) {
      if (s.surprise > 0) s.surprise = Math.max(0, s.surprise - dt);
      if (s.launchTimer > 0) s.launchTimer = Math.max(0, s.launchTimer - dt);
      const concealed = !!U.terrainAt(state.map, s.x, s.y).conceal; // 숲·산악
      if (!s.ambush || !concealed || s.moving) {
        s.stillTime = 0;
        s.hidden = false;
      } else {
        s.stillTime += dt;
        if (s.stillTime >= C.ambush.setupTime) s.hidden = true;
      }
    }
  }

  function refreshVisibility(state) {
    for (const viewer of OWNERS) {
      const set = new Set();
      const detect = G.Intel.detectRange(state, viewer);
      const sources = [];
      for (const s of state.squads) if (s.owner === viewer) sources.push({ x: s.x, y: s.y, r: visionOf(state, s) });
      for (const b of state.bases) if (b.owner === viewer) sources.push({ x: b.x, y: b.y, r: C.base.vision });
      for (const t of state.squads) {
        if (t.owner === viewer) continue;
        for (const src of sources) {
          const d = U.dist(src, t);
          if (d <= src.r && (!t.hidden || d <= detect)) { set.add(t.id); break; }
        }
      }
      state.visible[viewer] = set;
    }
  }

  function visionSources(state, viewer) {
    const out = [];
    for (const s of state.squads) if (s.owner === viewer) out.push({ x: s.x, y: s.y, r: visionOf(state, s) });
    for (const b of state.bases) if (b.owner === viewer) out.push({ x: b.x, y: b.y, r: C.base.vision });
    return out;
  }

  function combat(state, dt) {
    const hits = [];
    for (const s of state.squads) {
      s.firing = false;
      const vis = state.visible[s.owner];
      const R = rangeOf(state, s);
      const moveOrder = s.order && s.order.kind === 'move';
      let tgt = null;

      if (s.order && s.order.kind === 'attack') {
        const t = U.findSquad(state, s.order.id);
        if (t && vis.has(t.id)) tgt = t; else s.order = null;
      }
      // 루트로 접근 중인 공격 대상이 인식 거리 안에 들어오면 바로 교전
      if (!tgt && moveOrder && s.order.attackId != null) {
        const t = U.findSquad(state, s.order.attackId);
        if (t && vis.has(t.id) && U.dist(s, t) <= C.combat.acquireRange) { s.order = null; s.chaseId = t.id; tgt = t; }
      }
      if (!tgt && s.chaseId != null) {
        const t = U.findSquad(state, s.chaseId);
        if (t && vis.has(t.id) && U.dist(s, t) <= acquireRange(state, s) * 1.5) tgt = t; else s.chaseId = null;
      }
      if (!tgt) {
        const acq = moveOrder ? R : acquireRange(state, s);
        let bd = Infinity;
        for (const t of state.squads) {
          if (t.owner === s.owner || !vis.has(t.id)) continue;
          const d = U.dist(s, t);
          if (d <= acq && d < bd) { bd = d; tgt = t; }
        }
        if (tgt && !moveOrder) {
          s.chaseId = tgt.id;
          if (s.hidden) {
            // 은신 상태에서 적을 발견 → 기습 개시
            s.hidden = false; s.stillTime = 0; s.launchTimer = C.ambush.launchWindow;
          }
        }
      }

      s.targetId = tgt ? tgt.id : null;
      if (!tgt) continue;
      const d = U.dist(s, tgt);
      if (d > R + 1.5) continue;

      // 사격/교전
      if (s.hidden) { s.hidden = false; s.launchTimer = C.ambush.launchWindow; }
      if (s.launchTimer > 0) {
        s.launchTimer = 0;
        s.surprise = C.ambush.surpriseDuration;
        const name = C.unitTypes[s.type].name;
        G.log(state, s.owner === 'player' ? `아군 ${name} 부대의 기습 성공!` : `적 ${name} 부대의 기습을 받았습니다!`);
        state.events.push({ type: 'ambush', owner: s.owner, x: s.x, y: s.y });
      }
      s.stillTime = 0;
      if (tgt.hidden) { tgt.hidden = false; tgt.stillTime = 0; }

      let mult = (C.counters[s.type] && C.counters[s.type][tgt.type]) || 1;
      if (s.type === 'archer' && d < C.combat.archerMeleeDist) mult *= C.combat.archerMeleePenalty;
      if (s.surprise > 0) mult *= C.ambush.surpriseMult;
      if (s.general) mult *= 1 + (s.general.level - 1) * C.general.dmgPerLevel;
      if (!s.supplied) mult *= C.supply.unsuppliedDmg;
      const dmg = s.count * C.unitTypes[s.type].dmgPer * mult * dt;
      if (s.general) s.general.exp += dmg * C.general.expPerDamage;
      hits.push([tgt, dmg]);
      s.firing = true;
    }

    for (const [t, dmg] of hits) t.hp -= dmg;
    const alive = [];
    for (const s of state.squads) {
      if (s.hp <= 0) {
        const who = s.general ? `장군 ${s.general.name}의 ${C.unitTypes[s.type].name} 부대` : `${C.unitTypes[s.type].name} 부대`;
        if (s.owner === 'player') G.log(state, `아군 ${who} 전멸`);
        else if (state.visible.player.has(s.id)) G.log(state, `적 ${who} 격파`);
        state.events.push({ type: 'destroyed', owner: s.owner, x: s.x, y: s.y });
        continue;
      }
      s.count = Math.ceil(s.hp / C.unitTypes[s.type].hpPer);
      alive.push(s);
    }
    state.squads = alive;
  }

  function capture(state, dt) {
    for (const b of state.bases) {
      const present = { player: 0, enemy: 0 };
      for (const s of state.squads) if (U.dist(s, b) <= C.base.captureRadius) present[s.owner] += s.count;
      const owners = OWNERS.filter(o => present[o] > 0);
      if (owners.length === 1 && owners[0] !== b.owner) {
        const o = owners[0];
        if (b.capture.by !== o) { b.capture.by = o; b.capture.progress = 0; }
        b.capture.progress += dt;
        if (b.capture.progress >= C.base.captureTime) {
          const prev = b.owner;
          b.owner = o; b.focus = 'balanced';
          b.reserve = { sword: 0, archer: 0 }; // 예비 병력은 흩어지고, 건물은 점령자가 차지
          for (const bd of b.buildings) bd.progress = 0;
          b.capture = { by: null, progress: 0 };
          if (o === 'player') G.log(state, `${b.name} 점령!`);
          else if (prev === 'player') G.log(state, `${b.name}을(를) 적에게 빼앗겼습니다.`);
          else G.log(state, `적이 ${b.name}을(를) 점령했습니다.`);
          state.events.push({ type: 'capture', owner: o, x: b.x, y: b.y });
        }
      } else if (owners.length !== 1 || owners[0] === b.owner) {
        b.capture.progress = Math.max(0, b.capture.progress - dt * (owners.length === 2 ? 0 : 1));
        if (b.capture.progress === 0) b.capture.by = null;
      }
    }
  }

  function separation(state) {
    const sq = state.squads;
    for (let i = 0; i < sq.length; i++) {
      for (let j = i + 1; j < sq.length; j++) {
        const a = sq[i], b = sq[j];
        const minD = a.owner === b.owner ? 6 : 4;
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
        if (d >= minD) continue;
        const nx = d > 0.01 ? dx / d : 1, ny = d > 0.01 ? dy / d : 0;
        const push = (minD - d) / 2;
        a.x -= nx * push; a.y -= ny * push;
        b.x += nx * push; b.y += ny * push;
      }
    }
  }

  // 보급선 판정 + 보급이 끊긴 부대의 병력 이탈
  function supply(state, dt) {
    G.Routes.updateSupply(state);
    const keep = [];
    for (const s of state.squads) {
      if (!s.supplied) {
        s.attrition += dt;
        if (s.attrition >= C.supply.attritionSec) {
          s.attrition = 0;
          s.hp -= C.unitTypes[s.type].hpPer;
          s.count = Math.ceil(s.hp / C.unitTypes[s.type].hpPer);
          if (s.owner === 'player' && !s.warnedSupply) { G.log(state, `보급이 끊긴 ${C.unitTypes[s.type].name} 부대에서 병력이 이탈합니다.`); s.warnedSupply = true; }
        }
      } else { s.attrition = 0; s.warnedSupply = false; }
      if (s.hp > 0) keep.push(s);
    }
    state.squads = keep;
  }

  function checkResult(state) {
    const pc = U.findBase(state, state.factions.player.capitalId);
    const ec = U.findBase(state, state.factions.enemy.capitalId);
    if (pc.owner !== 'player') { state.result = 'defeat'; G.log(state, '패배: 아군 수도가 함락되었습니다.'); }
    else if (ec.owner !== 'enemy') { state.result = 'victory'; G.log(state, '승리: 적 수도를 함락했습니다!'); }
  }

  function step(state, dt) {
    state.time += dt;
    economy(state, dt);
    movement(state, dt);
    separation(state);
    ambushUpdate(state, dt);
    refreshVisibility(state);
    combat(state, dt);
    capture(state, dt);
    supply(state, dt);
    G.Army.update(state, dt); // 건물 충원 → 장군 승격 → 대기 집결 → 장군 성장
    if (G.Cities) G.Cities.update(state, dt); // 도시 누적 재정·친밀도
    if (G.Trade) G.Trade.update(state, dt);   // 항구 상선 무역
    G.AI.update(state, dt);
    checkResult(state);
  }

  G.Sim = {
    STEP,
    // realDt: 실제 경과 시간(초). 일시정지·배속을 반영해 고정 스텝으로 진행한다.
    update(state, realDt) {
      if (state.paused || state.result) return;
      let t = realDt * state.speed;
      while (t > 1e-6 && !state.result) {
        const dt = Math.min(STEP, t);
        step(state, dt);
        t -= dt;
      }
    },
    step,
    refreshVisibility,
    visionSources,
    baseIncome,
    incomeOf,
    rangeOf,
  };
})();
