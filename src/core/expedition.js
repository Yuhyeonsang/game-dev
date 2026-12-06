// 위험 해역 원정 (1~1.5분): 조타·회피, 위험 예고선, 암초 엄폐, 해류, 자동 포격 + 일제 포격 (DOM 없음)
// 좌표는 아레나 논리 좌표 (BAL.exp.arenaW × arenaH). 각도 0 = 오른쪽, -π/2 = 위쪽(전방).
var G = globalThis.G = globalThis.G || {};

G.Exp = {
  start(s, zoneId) {
    const Z = G.DATA.zoneById[zoneId], E = G.BAL.exp, d = G.State.derived(s);
    if (!Z || s.exp) return null;
    s.exp = {
      zone: zoneId, t: 0, W: E.arenaW, H: E.arenaH,
      p: {
        x: E.arenaW / 2, y: E.arenaH - 50, vx: 0, vy: 0, ang: -Math.PI / 2,
        hp: d.maxHp, maxHp: d.maxHp, fire: d.fire, speed: d.speed,
        dashT: 0, dashAng: 0, dashCd: 0, volleyCd: E.volley.startCd, autoCd: 0.6, hitCd: 0,
      },
      enemies: [], warns: [], fx: [],
      reefs: Z.arena.reefs.map(r => Object.assign({}, r)),
      currents: Z.arena.currents.map(c => Object.assign({}, c)),
      nextWave: 2, flagSpawned: false, flagDown: false, nextId: 1,
      loot: { gold: 0, supplies: 0 }, kills: 0, done: null,
    };
    s.stats.expeditions++;
    return s.exp;
  },

  angDiff(a, b) { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; },

  // 점과 선분 사이 거리
  segDist(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1, L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / L)) : 0;
    return Math.hypot(px - (x1 + dx * t), py - (y1 + dy * t));
  },

  // 반직선이 암초에 처음 막히는 거리 (없으면 maxLen) — 암초 = 엄폐물
  rayLen(x, y, ang, maxLen, reefs) {
    const dx = Math.cos(ang), dy = Math.sin(ang);
    let len = maxLen;
    for (const r of reefs) {
      const fx = x - r.x, fy = y - r.y;
      const b = fx * dx + fy * dy, c = fx * fx + fy * fy - r.r * r.r;
      const disc = b * b - c;
      if (disc < 0) continue;
      const t = -b - Math.sqrt(disc);
      if (t > 0 && t < len) len = t;
    }
    return len;
  },

  pushOutOfReefs(o, rad, reefs) {
    let hit = false;
    for (const r of reefs) {
      const dx = o.x - r.x, dy = o.y - r.y, d = Math.hypot(dx, dy) || 0.001, min = r.r + rad;
      if (d < min) { o.x = r.x + dx / d * min; o.y = r.y + dy / d * min; hit = true; }
    }
    return hit;
  },

  spawn(s, kind, x, y) {
    const X = s.exp, T = G.BAL.exp[kind], R = () => G.State.rand(s);
    const e = {
      id: X.nextId++, kind, x, y, hp: T.hp, maxHp: T.hp, r: T.r, ang: Math.PI / 2,
      side: R() < 0.5 ? -1 : 1, keepX: T.keepX * (0.6 + 0.8 * R()), keepY: T.keepY * (0.85 + 0.3 * R()),
      shotT: T.shotEvery * (0.7 + 0.5 * R()),
    };
    X.enemies.push(e);
    return e;
  },

  damage(s, e, dmg) { e.hp -= dmg; e.flash = 0.12; },

  // 액티브 스킬: 일제 포격 — 함선 전방 부채꼴 안의 모든 적에게 큰 피해
  volley(s) {
    const X = s.exp, P = X.p, V = G.BAL.exp.volley;
    if (P.volleyCd > 0) return 0;
    P.volleyCd = V.cd;
    const half = V.halfAngleDeg * Math.PI / 180;
    let hits = 0;
    for (const e of X.enemies) {
      const dx = e.x - P.x, dy = e.y - P.y;
      if (Math.hypot(dx, dy) > V.range + e.r) continue;
      if (Math.abs(this.angDiff(Math.atan2(dy, dx), P.ang)) > half) continue;
      this.damage(s, e, P.fire * V.dmgMult); hits++;
    }
    X.fx.push({ type: 'volley', x: P.x, y: P.y, ang: P.ang, range: V.range, half, t: 0, life: 0.45 });
    return hits;
  },

  // inp: { mx, my (조타 방향 -1~1), dash, volley (한 번 누름) }
  step(s, dt, inp) {
    const X = s.exp;
    if (!X || X.done) return;
    inp = inp || {};
    const E = G.BAL.exp, P = X.p, R = () => G.State.rand(s);
    X.t += dt;
    P.dashCd = Math.max(0, P.dashCd - dt); P.volleyCd = Math.max(0, P.volleyCd - dt);
    P.hitCd = Math.max(0, P.hitCd - dt); P.dashT = Math.max(0, P.dashT - dt);

    // ── 조타 ──
    let mx = inp.mx || 0, my = inp.my || 0;
    const m = Math.hypot(mx, my);
    if (m > 1) { mx /= m; my /= m; }
    if (m > 0.2) {
      const target = Math.atan2(my, mx), diff = this.angDiff(target, P.ang), turn = E.turnRate * dt;
      P.ang += Math.abs(diff) <= turn ? diff : Math.sign(diff) * turn;
    }
    if (inp.dash && P.dashCd <= 0) { // 회피(전속 기동): 짧은 무적 + 가속
      P.dashT = E.dash.time; P.dashCd = E.dash.cd;
      P.dashAng = m > 0.2 ? Math.atan2(my, mx) : P.ang;
      X.fx.push({ type: 'dash', x: P.x, y: P.y, t: 0, life: 0.4 });
    }
    if (inp.volley) this.volley(s);

    let tvx = mx * P.speed, tvy = my * P.speed;
    if (P.dashT > 0) { tvx = Math.cos(P.dashAng) * P.speed * E.dash.speedMult; tvy = Math.sin(P.dashAng) * P.speed * E.dash.speedMult; }
    const k = Math.min(1, dt * (P.dashT > 0 ? 20 : 6));
    P.vx += (tvx - P.vx) * k; P.vy += (tvy - P.vy) * k;
    let cx = 0, cy = 0;
    for (const c of X.currents) if (P.x >= c.x && P.x <= c.x + c.w && P.y >= c.y && P.y <= c.y + c.h) { cx += c.vx; cy += c.vy; }
    P.x = Math.max(E.shipR, Math.min(X.W - E.shipR, P.x + (P.vx + cx) * dt));
    P.y = Math.max(E.shipR, Math.min(X.H - E.shipR, P.y + (P.vy + cy) * dt));
    if (this.pushOutOfReefs(P, E.shipR, X.reefs) && P.hitCd <= 0) {
      P.hp -= E.reefDmg; P.hitCd = 0.6;
      X.fx.push({ type: 'bump', x: P.x, y: P.y, t: 0, life: 0.5 });
    }

    // ── 기본 자동 포격 (가장 가까운 적) ──
    P.autoCd -= dt;
    if (P.autoCd <= 0) {
      let tgt = null, bd = E.autoFire.range;
      for (const e of X.enemies) { const d = Math.hypot(e.x - P.x, e.y - P.y) - e.r; if (d < bd) { bd = d; tgt = e; } }
      if (tgt) {
        this.damage(s, tgt, P.fire); P.autoCd = E.autoFire.interval;
        X.fx.push({ type: 'shot', x: P.x, y: P.y, x2: tgt.x, y2: tgt.y, t: 0, life: 0.18 });
      } else P.autoCd = 0.1;
    }

    // ── 적선: 위치 잡기 + 위험 예고선 ──
    for (const e of X.enemies) {
      const T = E[e.kind];
      const tx = Math.max(30, Math.min(X.W - 30, P.x + e.side * e.keepX));
      const ty = Math.max(40, Math.min(X.H * 0.6, P.y - e.keepY));
      const dx = tx - e.x, dy = ty - e.y, d = Math.hypot(dx, dy);
      if (d > 2) { const sp = Math.min(T.speed * dt, d); e.x += dx / d * sp; e.y += dy / d * sp; }
      this.pushOutOfReefs(e, e.r, X.reefs);
      e.ang = Math.atan2(P.y - e.y, P.x - e.x);
      e.flash = Math.max(0, (e.flash || 0) - dt);
      e.shotT -= dt;
      if (e.shotT <= 0 && e.y > 0) {
        e.shotT = T.shotEvery;
        const angs = e.kind === 'flagship' ? [-1, 0, 1].map(i => e.ang + i * T.spreadDeg * Math.PI / 180) : [e.ang];
        for (const a of angs) {
          X.warns.push({ x: e.x, y: e.y, ang: a, len: this.rayLen(e.x, e.y, a, T.len, X.reefs), w: T.width, t: T.warn, warn: T.warn, dmg: T.dmg });
        }
      }
    }

    // ── 예고선 발사 판정 ──
    for (const w of X.warns) {
      w.t -= dt;
      if (w.t > 0) continue;
      const x2 = w.x + Math.cos(w.ang) * w.len, y2 = w.y + Math.sin(w.ang) * w.len;
      if (P.dashT <= 0 && this.segDist(P.x, P.y, w.x, w.y, x2, y2) < w.w / 2 + E.shipR) {
        P.hp -= w.dmg;
        X.fx.push({ type: 'hit', x: P.x, y: P.y, t: 0, life: 0.5 });
      }
      X.fx.push({ type: 'blast', x: w.x, y: w.y, x2, y2, w: w.w, t: 0, life: 0.25 });
    }
    X.warns = X.warns.filter(w => w.t > 0);

    // ── 격침 처리 ──
    for (const e of X.enemies) {
      if (e.hp > 0) continue;
      const T = E[e.kind];
      X.loot.gold += T.gold; X.loot.supplies += T.supplies; X.kills++;
      if (e.kind === 'flagship') X.flagDown = true;
      X.fx.push({ type: 'sink', x: e.x, y: e.y, big: e.kind === 'flagship', gold: T.gold, t: 0, life: 0.9 });
    }
    X.enemies = X.enemies.filter(e => e.hp > 0);

    // ── 적 등장 ──
    if (X.t >= X.nextWave && X.t < E.duration - 10) {
      const want = Math.min(E.maxAlive - X.enemies.length, 1 + Math.floor(X.t / E.waveGrowSec));
      for (let i = 0; i < want; i++) this.spawn(s, 'sloop', 40 + R() * (X.W - 80), -20);
      X.nextWave = X.t + E.waveEvery;
    }
    if (!X.flagSpawned && X.t >= E.flagshipAt) {
      X.flagSpawned = true;
      this.spawn(s, 'flagship', X.W / 2, -40);
      X.fx.push({ type: 'banner', text: '해적 기함 출현!', t: 0, life: 2 });
    }

    for (const f of X.fx) f.t += dt;
    X.fx = X.fx.filter(f => f.t < f.life);

    // ── 종료 ──
    if (P.hp <= 0) { P.hp = 0; X.done = 'fail'; }
    else if (X.flagDown || X.t >= E.duration) X.done = 'clear';
  },

  // 원정 종료 정산: 'clear' | 'fail' | 'retreat'. 보상을 상태에 반영하고 요약을 돌려준다.
  finish(s, how) {
    const X = s.exp, E = G.BAL.exp;
    if (!X) return null;
    how = how || X.done || 'retreat';
    const r = { result: how, gold: 0, supplies: 0, kills: X.kills, time: X.t, newCrew: null, flagDown: X.flagDown };
    if (how === 'clear') {
      r.gold = X.loot.gold + E.clear.gold; r.supplies = X.loot.supplies + E.clear.supplies;
      s.stats.clears++;
      if (!s.firstClear[X.zone]) {
        s.firstClear[X.zone] = true;
        const cid = G.DATA.zoneById[X.zone].firstClearCrew;
        if (cid && !s.crew[cid]) {
          s.crew[cid] = { lv: 1 }; r.newCrew = cid;
          if (s.party.length < G.BAL.crew.slots) s.party.push(cid);
        }
      }
    } else if (how === 'retreat') {
      r.gold = X.loot.gold; r.supplies = X.loot.supplies;
    } else {
      r.gold = Math.floor(X.loot.gold * E.failKeep); r.supplies = Math.floor(X.loot.supplies * E.failKeep);
    }
    s.gold += r.gold; s.supplies += r.supplies;
    s.exp = null;
    return r;
  },
};
