// 위험 해역 원정 (1~1.5분): 범선 해전 규칙 (SPEC.md 3.4). DOM 없음.
// - 조타: 스틱 방향으로 느리게 선회, 뱃머리 방향으로만 전진 (묵직한 가속·감속)
// - 바람: 주기적으로 풍향이 바뀜. 돛을 펴면 바람 각도에 따라 속도가 달라지고, 역풍엔 돛을 접고 노를 저음
// - 현측 포격: 좌·우 현의 측면 조준각 안에 적이 있을 때만 그 현의 포가 발사 (양현 동시 가능, 각자 재장전)
// - 비유도 포탄: 쏘는 순간의 목표 위치로 날아가 떨어짐. 적 포탄은 낙하 원으로 예고 → 무빙으로 회피
// - 지형: 암초·연안(충돌 피해·튕김·감속, 포탄 엄폐), 해류, 너울(밀림·조준 흔들림)
// 좌표는 아레나 논리 좌표 (BAL.exp.arenaW × arenaH). 각도 0 = 오른쪽, -π/2 = 위쪽.
var G = globalThis.G = globalThis.G || {};

G.Exp = {
  duration(lv) { return G.BAL.exp.duration + (lv >= 4 && lv <= 7 ? 25 : 0); },

  recPower(lv) {
    const T = G.BAL.exp.threat, R = T.recPower, k = (lv || 1) - 1;
    if (k < R.length) return R[Math.max(0, k)];
    return Math.round(R[R.length - 1] * Math.pow(T.grow.rec, k - R.length + 1) / 50) * 50; // 표 다음은 단계마다 ×1.05
  },

  // 고를 수 있는 위험도: 1 ~ (제압한 최고 + 1), 최대 threat.max
  maxLv(s, zoneId) { return Math.min(G.BAL.exp.threat.max, ((s.zoneLv || {})[zoneId] || 0) + 1); },
  // 위험도 배율: 적 내구도, 적 피해, 보상
  lvMul(lv) {
    const T = G.BAL.exp.threat, k = (lv || 1) - 1;
    const i = Math.max(0, Math.min(T.hp.length - 1, k)), over = Math.max(0, k - (T.hp.length - 1)); // 표를 넘은 단계 수
    return { hp: T.hp[i] * Math.pow(T.grow.hp, over), dmg: T.dmg[i] * Math.pow(T.grow.dmg, over), reward: 1 + T.rewardPerLv * k };
  },

  startPractice(s) {
    if (!s.voyage.docked || s.voyage.sailing || s.voyage.pirate) return null;
    return this.start(s, 'pirate_sea', 1, true);
  },

  isFirstEncounter(s, zoneId, lv) {
    const V = s.voyage;
    return zoneId === 'pirate_sea' && Number(lv) === 1 && !!V?.docked &&
      !V.sailing && !V.pirate && !V.riskFish &&
      !(s.zoneLv || {})[zoneId] && !(s.firstClear || {})[zoneId];
  },

  start(s, zoneId, lv, practice = false, options = {}) {
    const Z = G.DATA.zoneById[zoneId], E = G.BAL.exp, d = G.State.derived(s);
    if (!Z || s.exp || s.voyage.riskFish) return null;
    lv = Math.max(1, Math.min(this.maxLv(s, zoneId), Math.floor(lv) || this.maxLv(s, zoneId)));
    const A = Z.arena, w0 = A.wind ? A.wind.ang : -Math.PI / 2;
    // 넓은 전장: 360×520 기준 지형을 칸마다 이어 깔기 (홀수 칸은 좌우 반전, 아래 칸은 위아래 반전)
    const vw = E.viewW || E.arenaW, vh = E.viewH || E.arenaH, nx = Math.ceil(E.arenaW / vw), ny = Math.ceil(E.arenaH / vh);
    const tile = list => { const out = []; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) for (const o of list || []) {
      const fx = i % 2 === 1, fy = (j + ny) % 2 === 0 && ny > 1, w = o.w || 0, h = o.h || 0;
      const x = i * vw + (fx ? vw - o.x - w : o.x), y = j * vh + (fy ? vh - o.y - h : o.y);
      out.push(Object.assign({}, o, { x, y })); // 해류 방향은 그대로 (뒤집으면 가운데서 맞부딪혀 어색함)
    } return out; };
    s.exp = {
      zone: zoneId, lv, mul: this.lvMul(lv), autoSail: !!(s.settings && s.settings.autoSail), t: 0, W: E.arenaW, H: E.arenaH,
      p: {
        x: E.arenaW / 2, y: E.arenaH - 50, vx: 0, vy: 0, ang: -Math.PI / 2,
        hp: d.maxHp, maxHp: d.maxHp, fire: d.fire, speed: d.speed * (E.playerSpeedMul || 1), guns: d.guns, reload: d.reload,
        cdL: 1, cdR: 1,                 // 좌현·우현 재장전 남은 시간
        aimL: null, aimR: null,         // 좌현·우현 자동 발사 시각 (원정 시간 기준)
        sails: true, sailK: 1,          // 돛 펴기(목표) / 실제 펼친 정도 0~1 (전환에 furlTime초)
        eff: 1, swell: 0,               // 현재 속도 배율(돛/노·바람), 너울 안 정도 0~1 (렌더·조준용)
        dashT: 0, dashAng: 0, dashCd: 0, hitCd: 0,
        fix: d.repair || 0, fixWait: 0, fixed: 0, scars: [], // 수리공 회복률·대기, 수리한 양, 파손 자국
      },
      wind: { ang: w0, from: w0, to: w0, bt: E.wind.blend, next: E.wind.every[0] },
      enemies: [], balls: [], fx: [],
      reefs: tile(A.reefs).concat(tile(A.lands).map(r => Object.assign({ land: true }, r))),
      currents: tile(A.currents),
      swells: tile(A.swells),
      nextWave: 2, flagSpawned: false, flagDown: false, nextId: 1,
      loot: { gold: 0, supplies: 0 }, kills: 0, done: null, hurt: 0, shake: 0,
      barrels: [], nextBarrel: E.barrel.every[0],
    };
    if (!practice && options.firstEncounter && this.isFirstEncounter(s, zoneId, lv)) {
      s.exp.firstEncounter = { avoided: false, countered: false, openingResult: null };
    }
    if (practice) {
      const X = s.exp, P = X.p;
      X.practice = { seed: 9, phase: 'ready', nextShot: 2, duration: 40 };
      X.reefs = []; X.currents = []; X.swells = [];
      X.wind.next = Infinity;
      P.x = X.W / 2; P.y = X.H / 2;
      this.spawn(s, 'sloop', P.x + 110, P.y - 45);
      return X;
    }
    // 안개 (위험도 fog.minLv+, 확률): 시야만 좁아짐 (화면 연출). 결정적 난수
    const FG = E.fog;
    if (lv >= FG.minLv && G.State.rand(s) < FG.chance) { s.exp.fog = true; s.exp.fx.push({ type: 'banner', text: '짙은 안개 — 가까운 적만 보여요', color: '#cfe0ee', t: 0, life: 2.4 }); }
    s.stats.expeditions++;
    return s.exp;
  },

  angDiff(a, b) { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; },
  turnTo(a, want, max) { const d = this.angDiff(want, a); return a + (Math.abs(d) <= max ? d : Math.sign(d) * max); },

  // 반직선이 암초·연안에 처음 막히는 거리 (없으면 maxLen) — 포탄 엄폐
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

  // 겹친 암초 밖으로 밀어냄. 부딪힌 면의 법선(마지막 것)을 돌려줌
  pushOutOfReefs(o, rad, reefs) {
    let n = null;
    for (const r of reefs) {
      const dx = o.x - r.x, dy = o.y - r.y, d = Math.hypot(dx, dy) || 0.001, min = r.r + rad;
      if (d < min) { o.x = r.x + dx / d * min; o.y = r.y + dy / d * min; n = { x: dx / d, y: dy / d }; }
    }
    return n;
  },

  // 돛 속도 배율: rel = 진행 방향과 '바람이 불어 가는 방향' 사이 각도(라디안, 0 = 바람을 등짐)
  sailEff(rel) {
    const C = G.BAL.exp.sail.curve, deg = Math.abs(rel) * 180 / Math.PI;
    for (let i = 1; i < C.length; i++) {
      if (deg <= C[i][0]) { const a = C[i - 1], b = C[i], k = (deg - a[0]) / (b[0] - a[0]); return a[1] + (b[1] - a[1]) * k; }
    }
    return C[C.length - 1][1];
  },
  // 지금 방향에서 돛/노 중 무엇이 빠른지 (UI 추천 표시용)
  bestMode(X) {
    return this.sailEff(this.angDiff(X.p.ang, X.wind.ang)) >= G.BAL.exp.sail.oar ? 'sail' : 'oar';
  },

  // 풍향 이름 (바람이 불어오는 쪽 기준, 화면 위 = 북)
  windName(ang) {
    const names = ['동', '남동', '남', '남서', '서', '북서', '북', '북동'];
    const from = ang + Math.PI; // 불어오는 방향
    const i = ((Math.round(from / (Math.PI / 4)) % 8) + 8) % 8;
    return names[i] + '풍';
  },

  // 넓은 전장: 내 배가 보는 화면 바로 바깥(위쪽, 위가 막혔으면 아래쪽)에서 등장. u = 0~1 가로 위치
  edgeSpawn(X, u, out) {
    const E = G.BAL.exp, vw = E.viewW || X.W, vh = E.viewH || X.H, P = X.p;
    const x = Math.max(40, Math.min(X.W - 40, P.x - vw / 2 + 40 + u * (vw - 80)));
    const cy = Math.max(vh / 2, Math.min(X.H - vh / 2, X.cam ? X.cam.y : P.y)), top = cy - vh / 2, bottom = cy + vh / 2; // 카메라가 전장 끝에 붙어 있어도 실제 화면 밖
    return [x, top > 0 || bottom >= X.H ? top - out : bottom + out];
  },

  spawn(s, kind, x, y) {
    const X = s.exp, T = G.BAL.exp[kind], R = () => G.State.rand(X.practice || s);
    const e = {
      id: X.nextId++, kind, x, y, hp: T.hp * X.mul.hp, maxHp: T.hp * X.mul.hp, r: T.r, ang: Math.PI / 2, spd: 0,
      side: R() < 0.5 ? -1 : 1, keepX: T.keepX * (0.7 + 0.6 * R()), keepY: T.keepY * (0.3 + 0.9 * R()),
      cd: T.shotEvery * (0.6 + 0.5 * R()),
    };
    X.enemies.push(e);
    if (X.practice) { e.ang = -Math.PI / 2; return e; }
    // 처음 보는 적: 한 번만 짧은 안내 (G.DATA.foes)
    s.seen = s.seen || {};
    if (!s.seen[kind]) { s.seen[kind] = true; const F = G.DATA.foes[kind]; if (F && F.tip) X.fx.push({ type: 'banner', text: `새 적: ${F.name} — ${F.tip}`, color: '#ffb3a6', t: 0, life: 3.2 }); }
    return e;
  },

  // 돌격선: approach(다가감) → windup(멈칫, 예고선) → charge(일직선 돌진, 선회 없음) → rest(쉼) 반복
  raider(s, e, T, dt) {
    const X = s.exp, P = X.p, E = G.BAL.exp;
    e.st = e.st || 'approach'; e.stT = (e.stT || 0) + dt;
    e.flash = Math.max(0, (e.flash || 0) - dt);
    const dx = P.x - e.x, dy = P.y - e.y, d = Math.hypot(dx, dy), bear = Math.atan2(dy, dx);
    if (e.st === 'approach') {
      e.ang = this.turnTo(e.ang, bear, T.turn * dt); e.spd = T.speed;
      if (d < T.chargeDist && Math.abs(this.angDiff(bear, e.ang)) < 0.35 && e.y > 10) { e.st = 'windup'; e.stT = 0; }
    } else if (e.st === 'windup') {
      e.ang = this.turnTo(e.ang, bear, T.turn * 0.6 * dt); e.spd = T.speed * 0.15;
      if (e.stT >= T.windup) { e.st = 'charge'; e.stT = 0; }
    } else if (e.st === 'charge') {
      e.spd = T.ramSpeed;
      if (e.stT >= T.ramTime) { e.st = 'rest'; e.stT = 0; }
    } else { e.spd = T.speed * 0.3; if (e.stT >= T.rest) { e.st = 'approach'; e.stT = 0; } }
    e.x += Math.cos(e.ang) * e.spd * dt; e.y += Math.sin(e.ang) * e.spd * dt;
    if (this.pushOutOfReefs(e, e.r, X.reefs) && e.st === 'charge') { e.st = 'rest'; e.stT = 0; } // 암초에 막히면 돌진 끝
    e.x = Math.max(-30, Math.min(X.W + 30, e.x)); e.y = Math.max(-40, Math.min(X.H + 30, e.y));
    if (e.st === 'charge' && d < e.r + E.shipR + 2) {
      if (P.dashT <= 0) {
        const dmg = T.dmg * X.mul.dmg;
        P.hp -= dmg; X.shake = 0.45; X.hurt = (X.hurt || 0) + 1; this.scar(s, P, E.shipR, e.x, e.y); P.fixWait = E.repairDelay;
        P.vx += Math.cos(e.ang) * 60; P.vy += Math.sin(e.ang) * 60;
        X.fx.push({ type: 'hit', x: P.x, y: P.y, t: 0, life: 0.5 });
        X.fx.push({ type: 'dmg', id: 'p', x: P.x, y: P.y - 14, n: Math.round(dmg), mine: true, t: 0, life: 0.9 });
        e.hp = 0; e.rammed = true;
      } else { e.st = 'rest'; e.stT = 0; } // 회피(무적) 중이면 스쳐 지나감
    }
  },

  damage(s, e, dmg, bx, by) { e.hp -= dmg; e.flash = 0.12; if (bx != null) this.scar(s, e, e.r, bx, by); },

  // 파손 자국: 맞은 지점을 배 기준 좌표(u 앞뒤 −0.9~0.9, v 좌우 −0.34~0.34)로 기억 → 렌더가 그 자리에 구멍·연기
  // 남는 개수 = 잃은 체력 비율 × scars (수리하면 오래된 것부터 사라짐)
  scar(s, sh, R, bx, by) {
    const r = () => G.State.rand(s.exp.practice || s), dx = bx - sh.x, dy = by - sh.y, ca = Math.cos(sh.ang), sa = Math.sin(sh.ang);
    const u = (dx * ca + dy * sa) / (R || 12) + (r() - 0.5) * 0.5, v = (-dx * sa + dy * ca) / (R || 12) + (r() - 0.5) * 0.3;
    sh.scars = sh.scars || [];
    sh.scars.push({ u: Math.max(-0.85, Math.min(0.85, u)), v: Math.max(-0.32, Math.min(0.32, v)), k: 0.7 + r() * 0.6, sd: r() < 0.5 ? -1 : 1 });
    this.trimScars(sh);
  },
  trimScars(sh) {
    const n = Math.ceil(Math.max(0, 1 - sh.hp / sh.maxHp) * G.BAL.exp.scars);
    while (sh.scars && sh.scars.length > n) sh.scars.shift();
  },

  // 포탄 발사 (비유도): (x0,y0) → 목표 지점. 중간에 암초·연안이 있으면 거기 떨어짐
  shoot(X, own, x0, y0, tx, ty, flight, dmg, r) {
    const dx = tx - x0, dy = ty - y0, dist = Math.hypot(dx, dy) || 1, ang = Math.atan2(dy, dx);
    const L = this.rayLen(x0, y0, ang, dist, X.reefs);
    if (L < dist) { tx = x0 + Math.cos(ang) * L; ty = y0 + Math.sin(ang) * L; }
    const b = { own, x0, y0, tx, ty, t: 0, T: flight * Math.min(1, L / dist + 0.15), dmg, r, blocked: L < dist };
    X.balls.push(b);
    return b;
  },

  // 내 현측 포: side -1 = 좌현, +1 = 우현. 조준각 안의 가장 가까운 적(엄폐 안 된)을 고름. 기함은 조준각 안에 있으면 우선
  sideTarget(X, side) {
    const P = X.p, C = G.BAL.exp.cannon, half = C.halfArcDeg * Math.PI / 180, sa = P.ang + side * Math.PI / 2;
    let best = null, bd = Infinity;
    for (const e of X.enemies) {
      if (e.hp <= 0) continue;
      const dx = e.x - P.x, dy = e.y - P.y, d = Math.hypot(dx, dy), b = Math.atan2(dy, dx);
      const score = d - (e.kind === 'flagship' ? C.flagPriority : 0);
      if (d - e.r > C.range || score >= bd) continue;
      if (Math.abs(this.angDiff(b, sa)) > half) continue;
      if (this.rayLen(P.x, P.y, b, d, X.reefs) < d - e.r) continue; // 암초 뒤 적은 조준 안 함
      best = e; bd = score;
    }
    return best;
  },

  // 화면 왼쪽에 해당하는 현측. 뱃머리가 수평이면 좌현을 왼쪽으로 매핑.
  leftScreenSide(ang) { return Math.sin(ang) > 1e-9 ? 1 : -1; },

  aimBroadside(s, side, tap) {
    const X = s.exp, P = X.p;
    const cd = side < 0 ? 'cdL' : 'cdR', aim = side < 0 ? 'aimL' : 'aimR';
    const e = P[cd] <= 0 ? this.sideTarget(X, side) : null;
    if (!e) { P[aim] = null; return; }
    if (P[aim] == null) P[aim] = X.t + G.BAL.exp.focus.window;
    if (tap || X.t >= P[aim]) this.broadside(s, side, tap, e);
  },

  broadside(s, side, focused = false, e = null) {
    const X = s.exp, P = X.p, { cannon: C, focus: F } = G.BAL.exp, R = () => G.State.rand(X.practice || s);
    const key = side < 0 ? 'cdL' : 'cdR';
    if (P[key] > 0) return 0;
    e = e || this.sideTarget(X, side);
    if (!e) return 0;
    const reload = P.reload * (focused ? F.reloadMul : 1);
    P[key] = reload;
    P[side < 0 ? 'reloadL' : 'reloadR'] = reload;
    P[side < 0 ? 'aimL' : 'aimR'] = null;
    if (focused) X.fx.push({ type: 'focus', x: P.x, y: P.y, t: 0, life: 0.45 });
    // 2026-12-09 사용자 요청: 한 번에 다 나가지 않고 포문마다 무작위 순서로 한 문씩 연달아 (C.seqGap초 간격)
    const order = []; for (let i = 0; i < P.guns; i++) order.splice(Math.floor(R() * (order.length + 1)), 0, i);
    P.salvo = P.salvo || [];
    const dmgMul = focused ? F.dmgMul : 1;
    order.forEach((i, k) => P.salvo.push({ side, i, n: P.guns, at: k * C.seqGap * (0.8 + 0.4 * R()), e, dmgMul }));
    this.salvoTick(s, 0);
    return P.guns;
  },

  // 대기 중인 포를 차례로 쏨. 목표가 이미 가라앉았으면 그 현의 다른 목표, 없으면 그 포는 쉼
  salvoTick(s, dt) {
    const X = s.exp, P = X.p, C = G.BAL.exp.cannon, R = () => G.State.rand(X.practice || s);
    if (!P.salvo || !P.salvo.length) return;
    for (const q of P.salvo) q.at -= dt;
    const due = P.salvo.filter(q => q.at <= 1e-9); P.salvo = P.salvo.filter(q => q.at > 1e-9);
    for (const q of due) {
      let e = q.e;
      if (!X.enemies.includes(e) || e.hp <= 0) { e = this.sideTarget(X, q.side); if (!e) continue; }
      const side = q.side, fx = Math.cos(P.ang), fy = Math.sin(P.ang), sx = -fy * side, sy = fx * side; // 앞쪽, 현 바깥쪽
      const spread = C.spread * (1 + P.swell * G.BAL.exp.swell.aimSpread);
      const u = (q.i - (q.n - 1) / 2) * 6;               // 포문 위치 → 탄착도 한 줄로 퍼짐
      const mx = P.x + fx * u + sx * 8, my = P.y + fy * u + sy * 8;
      const tx = e.x + fx * u * 0.8 + (R() * 2 - 1) * spread, ty = e.y + fy * u * 0.8 + (R() * 2 - 1) * spread;
      const ball = this.shoot(X, 'p', mx, my, tx, ty, Math.hypot(tx - mx, ty - my) / C.ballSpeed, P.fire * (q.dmgMul || 1), C.splash);
      if (X.firstEncounter?.avoided) ball.releasedAfterDodge = true;
      X.fx.push({ type: 'muzzle', x: mx + sx * 3, y: my + sy * 3, ang: Math.atan2(sy, sx), n: 1, t: 0, life: 0.9, one: true });
      P.roll = side * Math.min(1, Math.abs(P.roll || 0) + 0.35); // 배가 쏜 반대쪽으로 살짝 기울었다 돌아옴 (화면)
    }
  },

  // inp: { mx, my (조타 방향 -1~1), dash, sail, focusL, focusR (화면 왼쪽/오른쪽 탭) }
  step(s, dt, inp) {
    const X = s.exp;
    if (!X || X.done) return;
    inp = inp || {};
    const E = G.BAL.exp, P = X.p, Wd = X.wind, drill = X.practice, R = () => G.State.rand(drill || s);
    X.t += dt;
    X.shake = Math.max(0, (X.shake || 0) - dt);
    P.dashCd = Math.max(0, P.dashCd - dt); P.hitCd = Math.max(0, P.hitCd - dt); P.dashT = Math.max(0, P.dashT - dt);

    // ── 바람: 주기적으로 풍향 변화 (blend초 동안 부드럽게 회전) ──
    if (X.t >= Wd.next) {
      const W = E.wind, turn = (W.turnDeg[0] + R() * (W.turnDeg[1] - W.turnDeg[0])) * Math.PI / 180;
      Wd.from = Wd.ang; Wd.to = Wd.ang + (R() < 0.5 ? -1 : 1) * turn; Wd.bt = 0;
      Wd.next = X.t + W.every[0] + R() * (W.every[1] - W.every[0]);
      X.fx.push({ type: 'banner', text: `풍향 변화 → ${this.windName(Wd.to)}`, color: '#bfe6ff', t: 0, life: 2 });
    }
    if (Wd.bt < E.wind.blend) {
      Wd.bt = Math.min(E.wind.blend, Wd.bt + dt);
      const k = Wd.bt / E.wind.blend, sm = k * k * (3 - 2 * k);
      Wd.ang = Wd.from + this.angDiff(Wd.to, Wd.from) * sm;
    }

    // ── 조타: 스틱 방향으로 선회, 뱃머리 방향으로만 전진 ──
    let mx = inp.mx || 0, my = inp.my || 0;
    const m = Math.min(1, Math.hypot(mx, my));
    if (m > 0.2) P.ang = this.turnTo(P.ang, Math.atan2(my, mx), E.turnRate * (1 + ((E.sail.oarTurn || 1) - 1) * (1 - P.sailK)) * dt); // 노를 저으면 더 빨리 돎
    if (inp.sail) { P.sails = !P.sails; P.autoHold = 3; } // 수동으로 바꾸면 자동 전환은 3초 쉼
    // 돛 자동 전환(설정, 비교용 — SPEC 10장 미결): 반대 모드가 10% 넘게 빠른 상태가 0.6초 이어지면 전환
    P.autoHold = Math.max(0, (P.autoHold || 0) - dt);
    if (X.autoSail && P.autoHold <= 0 && (P.sailK === 0 || P.sailK === 1)) {
      const se = this.sailEff(this.angDiff(P.ang, Wd.ang)), oar = E.sail.oar;
      const better = P.sails ? oar > se * 1.1 : se > oar * 1.1;
      P.autoT = better ? (P.autoT || 0) + dt : 0;
      if (P.autoT >= 0.6) { P.sails = !P.sails; P.autoT = 0; }
    }
    P.sailK = Math.max(0, Math.min(1, P.sailK + (P.sails ? 1 : -1) * dt / E.sail.furlTime));
    P.eff = P.sailK * this.sailEff(this.angDiff(P.ang, Wd.ang)) + (1 - P.sailK) * E.sail.oar;
    if (inp.dash && P.dashCd <= 0) { // 회피(전속 기동): 짧은 무적 + 가속
      P.dashT = E.dash.time; P.dashCd = E.dash.cd;
      P.dashAng = m > 0.2 ? Math.atan2(my, mx) : P.ang;
      X.fx.push({ type: 'dash', x: P.x, y: P.y, t: 0, life: 0.4 });
    }
    let tvx, tvy, k;
    if (P.dashT > 0) {
      tvx = Math.cos(P.dashAng) * P.speed * E.dash.speedMult; tvy = Math.sin(P.dashAng) * P.speed * E.dash.speedMult; k = dt * 10;
    } else {
      const thr = m > 0.2 ? m : 0, sp = P.speed * P.eff * thr;
      tvx = Math.cos(P.ang) * sp; tvy = Math.sin(P.ang) * sp; k = dt * (thr > 0 ? E.accel : E.decel);
    }
    k = Math.min(1, k);
    P.vx += (tvx - P.vx) * k; P.vy += (tvy - P.vy) * k;

    // 외부 힘: 돛에 받는 바람, 해류, 너울
    let cx = Math.cos(Wd.ang) * E.wind.drift * P.sailK, cy = Math.sin(Wd.ang) * E.wind.drift * P.sailK;
    for (const c of X.currents) if (P.x >= c.x && P.x <= c.x + c.w && P.y >= c.y && P.y <= c.y + c.h) { cx += c.vx; cy += c.vy; }
    P.swell = 0;
    for (const sw of X.swells) {
      const d = Math.hypot(P.x - sw.x, P.y - sw.y);
      if (d >= sw.r) continue;
      const q = 1 - d / sw.r, osc = Math.sin(X.t * 1.7 + sw.x * 0.05);
      P.swell = Math.max(P.swell, q);
      // 바람 방향으로 출렁이며 밀고, 옆으로도 흔듦
      cx += (Math.cos(Wd.ang) * (0.5 + osc) - Math.sin(Wd.ang) * osc * 0.6) * E.swell.push * q;
      cy += (Math.sin(Wd.ang) * (0.5 + osc) + Math.cos(Wd.ang) * osc * 0.6) * E.swell.push * q;
    }
    P.x = Math.max(E.shipR, Math.min(X.W - E.shipR, P.x + (P.vx + cx) * dt));
    P.y = Math.max(E.shipR + 22, Math.min(X.H - E.shipR, P.y + (P.vy + cy) * dt)); // 위쪽은 돛대 높이만큼 여유

    // 암초·연안 충돌: 튕겨 나며 감속 + 내구도 피해
    const n = this.pushOutOfReefs(P, E.shipR, X.reefs);
    if (n) {
      const vn = P.vx * n.x + P.vy * n.y;
      if (vn < 0) { P.vx -= 1.6 * vn * n.x; P.vy -= 1.6 * vn * n.y; }
      P.vx *= E.bounce; P.vy *= E.bounce;
      if (P.hitCd <= 0) {
        P.hp -= E.reefDmg; P.hitCd = 0.8; P.fixWait = E.repairDelay;
        X.fx.push({ type: 'bump', x: P.x, y: P.y, t: 0, life: 0.5 });
      }
    }

    // ── 현측 포격: 좌·우 각각 재장전, 조준각 안에 적이 있으면 각자 발사 ──
    P.cdL = Math.max(0, P.cdL - dt); P.cdR = Math.max(0, P.cdR - dt);
    this.salvoTick(s, dt);
    if (P.roll) P.roll = Math.abs(P.roll) < 0.01 ? 0 : P.roll * Math.exp(-5 * dt);
    // ── 수리공: 맞은 뒤 잠깐 쉬었다가 선체를 고침 (능력치만큼 빠르게). 고친 만큼 파손 자국이 사라짐 ──
    P.fixWait = Math.max(0, (P.fixWait || 0) - dt);
    P.fixing = false;
    if (P.fix > 0 && P.fixWait <= 0 && P.hp > 0 && P.hp < P.maxHp) {
      const add = Math.min(P.maxHp - P.hp, P.maxHp * P.fix * dt);
      P.hp += add; P.fixed = (P.fixed || 0) + add; P.fixing = true; P.fixAcc = (P.fixAcc || 0) + add;
      if (P.fixAcc >= 5) { X.fx.push({ type: 'heal', x: P.x, y: P.y - 18, n: Math.round(P.fixAcc), t: 0, life: 0.9 }); P.fixAcc = 0; }
      this.trimScars(P);
    }
    const leftSide = this.leftScreenSide(P.ang);
    if (!drill || drill.phase === 'counter') {
      this.aimBroadside(s, -1, leftSide === -1 ? inp.focusL : inp.focusR);
      this.aimBroadside(s, 1, leftSide === 1 ? inp.focusL : inp.focusR);
    }

    if (drill && X.t >= drill.nextShot) {
      const e = X.enemies[0], T = E.sloop;
      const ball = this.shoot(X, 'e', e.x, e.y, P.x, P.y, 2.2, T.dmg, T.blast);
      ball.opening = true;
      X.openingShot = e.id;
      drill.phase = 'dodge';
      drill.nextShot = Infinity;
    }

    // ── 적선: 측면을 내 쪽으로 돌려 현측 포격 ──
    for (const e of drill ? [] : X.enemies) {
      const T = E[e.kind];
      if (T.ram) { this.raider(s, e, T, dt); continue; }
      const tx = Math.max(30, Math.min(X.W - 30, P.x + e.side * e.keepX));
      const ty = Math.max(30, Math.min(X.H - 30, P.y - e.keepY));
      const dx = tx - e.x, dy = ty - e.y, d = Math.hypot(dx, dy);
      const bear = Math.atan2(P.y - e.y, P.x - e.x);
      let want, sp;
      if (d > 26) { want = Math.atan2(dy, dx); sp = T.speed * Math.max(0.25, Math.cos(this.angDiff(want, e.ang))); }
      else { // 자리 잡으면 옆구리를 나에게 (두 방향 중 가까운 쪽)
        const a1 = bear + Math.PI / 2, a2 = bear - Math.PI / 2;
        want = Math.abs(this.angDiff(a1, e.ang)) < Math.abs(this.angDiff(a2, e.ang)) ? a1 : a2;
        sp = T.speed * 0.2;
        e.x += dx * 0.8 * dt; e.y += dy * 0.8 * dt;
      }
      e.ang = this.turnTo(e.ang, want, T.turn * dt);
      e.spd = sp;
      e.x += Math.cos(e.ang) * sp * dt; e.y += Math.sin(e.ang) * sp * dt;
      this.pushOutOfReefs(e, e.r, X.reefs);
      e.flash = Math.max(0, (e.flash || 0) - dt);
      e.cd -= dt;
      const pd = Math.hypot(P.x - e.x, P.y - e.y);
      const arc = Math.min(Math.abs(this.angDiff(bear, e.ang + Math.PI / 2)), Math.abs(this.angDiff(bear, e.ang - Math.PI / 2)));
      if (e.cd <= 0 && e.y > 0 && pd <= T.range && arc <= T.halfArcDeg * Math.PI / 180) {
        e.cd = T.shotEvery;
        const n2 = T.balls || 1, px = -Math.sin(bear), py = Math.cos(bear);
        // 리드 조준: 내 배가 지금 속도로 flight초 뒤 있을 곳을 lead 비율만큼 내다보고 그 '지점'에 쏨 (발사 후엔 비유도 그대로)
        // → 곧게만 달리면 맞고, 방향·속도를 바꾸면 피함 (2026-12-08: 계속 움직이기만 하면 전부 빗나가던 문제)
        const ax = P.x + P.vx * T.flight * (T.lead || 0), ay = P.y + P.vy * T.flight * (T.lead || 0);
        for (let i = 0; i < n2; i++) {
          const off = (i - (n2 - 1) / 2) * (T.spreadPx || 0);
          const ball = this.shoot(X, 'e', e.x, e.y, ax + px * off, ay + py * off, T.flight, T.dmg * X.mul.dmg, T.blast);
          if (e.kind === 'sloop' && !X.openingShot && !ball.blocked) {
            X.openingShot = e.id;
            ball.opening = true;
            if (X.firstEncounter) { ball.launchX = P.x; ball.launchY = P.y; }
          }
        }
        X.fx.push({ type: 'muzzle', enemy: true, x: e.x, y: e.y, ang: bear, n: n2, t: 0, life: 0.3 });
      }
    }

    // ── 포탄 낙하 판정 ──
    for (const b of X.balls) {
      b.t += dt;
      if (b.t < b.T) continue;
      let hit = false;
      if (b.blocked) { /* 암초·연안에 막힘 */ }
      else if (b.own === 'e') {
        if (P.dashT <= 0 && Math.hypot(P.x - b.tx, P.y - b.ty) < b.r + E.shipR) {
          P.hp -= b.dmg; hit = true; this.scar(s, P, E.shipR, b.tx, b.ty); P.fixWait = E.repairDelay;
          X.shake = 0.35; X.hurt = (X.hurt || 0) + 1; // 화면 흔들림·진동 (UI)
          X.fx.push({ type: 'hit', x: P.x, y: P.y, t: 0, life: 0.5 });
          X.fx.push({ type: 'dmg', id: 'p', x: P.x, y: P.y - 14, n: Math.round(b.dmg), mine: true, t: 0, life: 0.9 });
        }
      } else {
        for (const e of X.enemies) if (e.hp > 0 && Math.hypot(e.x - b.tx, e.y - b.ty) < b.r + e.r * 0.6) {
          this.damage(s, e, b.dmg, b.tx, b.ty); hit = true;
          const first = X.firstEncounter;
          if (first?.avoided && !first.countered && b.releasedAfterDodge) {
            first.countered = true;
            X.fx = X.fx.filter(f => f.type !== 'first-counter');
            X.fx.push({ type: 'first-counter', t: 0, life: 2 });
          }
          // 피해 숫자: 같은 적에게 한 번의 일제사로 들어간 피해는 하나로 합쳐 표시
          const f = X.fx.find(q => q.type === 'dmg' && q.id === e.id && q.t < 0.25);
          if (f) { f.n += Math.round(b.dmg); f.x = e.x; f.y = e.y - e.r; } else X.fx.push({ type: 'dmg', id: e.id, x: e.x, y: e.y - e.r, n: Math.round(b.dmg), t: 0, life: 0.8 });
        }
      }
      X.fx.push({ type: 'splash', x: b.tx, y: b.ty, hit, rock: b.blocked, t: 0, life: 0.5 });
      if (b.opening) {
        const first = X.firstEncounter;
        if (first && !b.blocked) {
          const movedFromAim = Math.hypot(P.x - b.launchX, P.y - b.launchY) >= 8;
          first.avoided = !hit && (P.dashT > 0 || movedFromAim);
          first.openingResult = hit ? 'hit' : first.avoided ? 'evaded' : 'missed';
        }
        X.fx.push({ type: 'opening-result', hit, firstOutcome: first?.openingResult, t: 0, life: 2 });
        if (drill) {
          drill.phase = hit ? 'retry' : 'counter';
          if (hit) drill.nextShot = X.t + 2.5;
        }
      }
    }
    X.balls = X.balls.filter(b => b.t < b.T);

    if (drill) {
      for (const f of X.fx) f.t += dt;
      X.fx = X.fx.filter(f => f.t < f.life);
      if (X.enemies.some(e => e.hp < e.maxHp)) X.done = 'counter';
      else if (X.t >= drill.duration || P.hp <= 0) X.done = 'retreat';
      return;
    }

    // ── 격침 처리 ──
    for (const e of X.enemies) {
      if (e.hp > 0) continue;
      const T = E[e.kind];
      if (e.rammed) { X.fx.push({ type: 'sink', x: e.x, y: e.y, gold: 0, t: 0, life: 0.9 }); continue; } // 들이받고 부서짐: 노획 없음
      const g = Math.round(T.gold * X.mul.reward);
      X.loot.gold += g; X.loot.supplies += Math.round(T.supplies * X.mul.reward); X.kills++;
      if (e.kind === 'flagship') { X.flagDown = true; X.slowmo = 0.6; } // 기함 격침: 잠깐 느리게 (화면 연출, 실제 시간 기준)
      X.fx.push({ type: 'sink', x: e.x, y: e.y, big: e.kind === 'flagship', gold: g, t: 0, life: 0.9 });
    }
    X.enemies = X.enemies.filter(e => e.hp > 0);

    // ── 떠다니는 보급 통 (2026-12-09 라운드 48): 가끔 바다에 떠오르고, 배로 지나가면 줍기 ──
    const BR = E.barrel;
    if (!X.barrels) X.barrels = [];
    if (X.t >= (X.nextBarrel || 0) && X.barrels.length < BR.max && !X.flagDown) {
      X.nextBarrel = X.t + BR.every[0] + R() * (BR.every[1] - BR.every[0]);
      for (let k = 0; k < 8; k++) { // 암초·연안 위는 피함
        const bx = 50 + R() * (X.W - 100), by = 80 + R() * (X.H - 200);
        if (!X.reefs.some(r => Math.hypot(r.x - bx, r.y - by) < r.r + 20)) { X.barrels.push({ x: bx, y: by, t: 0 }); break; }
      }
    }
    for (const b of X.barrels) {
      b.t += dt;
      if (Math.hypot(b.x - P.x, b.y - P.y) < BR.r + 12) {
        b.got = true;
        const g = Math.round(BR.gold * X.mul.reward), sp = BR.supplies;
        X.loot.gold += g; X.loot.supplies += sp; X.barrelsGot = (X.barrelsGot || 0) + 1;
        X.fx.push({ type: 'pickup', x: b.x, y: b.y, text: `+${g}💰 +${sp}📦`, t: 0, life: 1.2 });
      }
    }
    X.barrels = X.barrels.filter(b => !b.got && b.t < BR.life);

    // ── 적 등장 ──
    if (X.t >= X.nextWave && X.t < E.duration - 10 && !(X.flagSpawned && E.noWavesWithFlag)) { // 기함이 나오면 증원 중단 (보스전 집중)
      const want = Math.min(E.maxAlive - X.enemies.length, 1 + Math.floor(X.t / E.waveGrowSec));
      const RD = E.raider;
      for (let i = 0; i < want; i++) this.spawn(s, X.lv >= RD.minLv && R() < RD.chance ? 'raider' : 'sloop', ...this.edgeSpawn(X, R(), 20));
      X.nextWave = X.firstEncounter ? Infinity : X.t + E.waveEvery;
    }
    if (!X.flagSpawned && (X.t >= (X.firstEncounter ? 35 : E.flagshipAt) || X.kills >= E.flagshipKills)) {
      X.flagSpawned = true;
      this.spawn(s, 'flagship', ...this.edgeSpawn(X, 0.5, 40));
      X.fx.push({ type: 'banner', horn: true, text: '해적 기함 출현!', t: 0, life: 2 });
    }

    for (const f of X.fx) f.t += dt;
    X.fx = X.fx.filter(f => f.t < f.life);

    // ── 종료 ──
    if (X.flagDown) { // 기함 격침: 침몰·금화 연출을 잠깐 보여 준 뒤 끝 (그동안은 침몰하지 않음)
      P.hp = Math.max(1, P.hp);
      if ((X.endT = (X.endT || 0) + dt) >= E.clearDelay) X.done = 'clear';
    }
    else if (P.hp <= 0) { P.hp = 0; X.done = 'fail'; }
    else if (X.t >= this.duration(X.lv)) X.done = 'escape'; // 기함을 못 잡고 시간만 버팀: 노획물만
  },

  // 완료 보너스 금화: 기본 + 근해 분당 수익 × perIdleMin (방치 수익이 커져도 원정이 늘 의미 있게)
  // first = 그 위험도를 처음 제압하는 경우 (보너스 ×firstMul). 반복 완료는 기본 보너스만 (파밍 억제, 2026-12-08 여정 시뮬)
  clearGold(s, lv, first) {
    const C = G.BAL.exp.clear;
    return Math.round((C.gold + C.perIdleMin * G.Trade.estimate(s).goldPerSec * 60) * this.lvMul(lv).reward * (first ? C.firstMul : 1));
  },
  clearSupplies(lv, first) { const C = G.BAL.exp.clear; return Math.round(C.supplies * this.lvMul(lv).reward * (first ? C.firstMul : 1)); },
  isFirst(s, zoneId, lv) { return lv > ((s.zoneLv || {})[zoneId] || 0); },

  // 원정 종료 정산: 'clear' | 'fail' | 'retreat'. 보상을 상태에 반영하고 요약을 돌려준다.
  // dayKey: 기기 날짜 (예 "2026-12-09"). 그날 첫 기함 격침이면 일일 보너스
  finish(s, how, dayKey) {
    const X = s.exp, E = G.BAL.exp;
    if (!X) return null;
    if (X.practice) {
      s.exp = null;
      return { practice: true, avoided: X.practice.phase === 'counter', result: X.done === 'counter' ? 'counter' : 'retreat', gold: 0, supplies: 0 };
    }
    // The introductory reward is earned by a real flagship clear, never by leaving
    // early with the first escort's provisional loot.
    how = X.firstEncounter
      ? (X.done === 'clear' && X.flagDown ? 'clear' : X.done === 'fail' || X.done === 'escape' ? X.done : 'retreat')
      : (how || X.done || 'retreat');
    const r = { result: how, zone: X.zone, lv: X.lv, gold: 0, supplies: 0, kills: X.kills, barrels: X.barrelsGot || 0, time: X.t, newCrew: null, flagDown: X.flagDown, unlocked: 0, fixed: Math.round(X.p.fixed || 0) };
    s.stats.sunk = (s.stats.sunk || 0) + X.kills; // 항해 일지: 원정에서 격침한 배 누적
    if (X.firstEncounter) r.firstEncounter = { ...X.firstEncounter, flagshipReached: X.flagSpawned };
    if (how === 'clear') {
      const first = this.isFirst(s, X.zone, X.lv);
      r.gold = X.loot.gold + this.clearGold(s, X.lv, first); r.supplies = X.loot.supplies + this.clearSupplies(X.lv, first); r.first = first;
      s.stats.clears++;
      if (G.Rank) G.Rank.addClear(s, X.lv);
      s.zoneLv = s.zoneLv || {};
      if (X.lv > (s.zoneLv[X.zone] || 0)) { // 새 위험도 제압 → 다음 단계 개방 + 항로 안전도
        s.zoneLv[X.zone] = X.lv;
        r.unlocked = X.lv < E.threat.max ? X.lv + 1 : 0; r.newSafety = true;
      }
      if (!s.firstClear[X.zone]) {
        s.firstClear[X.zone] = true;
        const cid = G.DATA.zoneById[X.zone].firstClearCrew;
        if (cid && G.State.special(s, cid)) r.newCrew = cid; // 특수 선원 (명인)
      }
    } else if (X.firstEncounter) {
      // No repeatable reward for aborting or losing the easier opening.
      r.gold = 0; r.supplies = 0;
    } else if (how === 'retreat' || how === 'escape') {
      r.gold = X.loot.gold; r.supplies = X.loot.supplies;
    } else {
      r.gold = Math.floor(X.loot.gold * E.failKeep); r.supplies = Math.floor(X.loot.supplies * E.failKeep);
    }
    if (how === "clear" && dayKey && s.daily !== dayKey) {
      s.daily = dayKey;
      r.daily = { gold: Math.round(r.gold * E.daily.goldMul), supplies: E.daily.supplies };
      r.gold += r.daily.gold; r.supplies += r.daily.supplies;
    }
    s.gold += r.gold; s.supplies += r.supplies;
    s.exp = null;
    return r;
  },
};
