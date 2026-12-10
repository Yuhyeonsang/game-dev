// Canvas 렌더링: 근해 노드 맵 / 위험 해역 원정 화면. 상태는 읽기만 한다.
var G = globalThis.G = globalThis.G || {};

G.Render = {
  setup(canvas) {
    this.cv = canvas; this.ctx = canvas.getContext('2d');
    this.resize();
  },
  resize() {
    const r = this.cv.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.w = r.width; this.h = r.height;
    this.cv.width = Math.max(1, Math.round(r.width * this.dpr));
    this.cv.height = Math.max(1, Math.round(r.height * this.dpr));
    if (this.cam) this.clampCam();
  },

  // ── 노드 맵 좌표 변환 ──
  // 넓은 지도(2026-12-10): 0~1 좌표 → 세계(px, 1도 = PXD) → 카메라(cam.x, cam.y = 화면 가운데의 세계 위치, z = 확대)
  PXD: 26,
  world() { const g = G.DATA.geo; return { W: (g.lon1 - g.lon0) * this.PXD, H: (g.lat0 - g.lat1) * this.PXD }; },
  camera() {
    if (this.cam) return this.cam;
    const Wd = this.world(), P = G.DATA.ports.filter(p => G.Routes.isOpen(p.id)); // 열린 항구가 다 보이게
    const x0 = Math.min(...P.map(p => p.x)) * Wd.W, x1 = Math.max(...P.map(p => p.x)) * Wd.W, y0 = Math.min(...P.map(p => p.y)) * Wd.H, y1 = Math.max(...P.map(p => p.y)) * Wd.H;
    const z = Math.min((this.w - 90) / Math.max(1, x1 - x0), (this.h - 120) / Math.max(1, y1 - y0));
    this.cam = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: Math.max(this.ZMIN, Math.min(this.ZMAX, z)) };
    return this.clampCam();
  },
  ZMIN: 0.22, ZMAX: 1.6,
  clampCam() {
    const c = this.cam, Wd = this.world();
    c.z = Math.max(this.ZMIN, Math.min(this.ZMAX, c.z));
    const hw = this.w / 2 / c.z, hh = this.h / 2 / c.z;
    c.x = hw * 2 >= Wd.W ? Wd.W / 2 : Math.max(hw, Math.min(Wd.W - hw, c.x));
    c.y = hh * 2 >= Wd.H ? Wd.H / 2 : Math.max(hh, Math.min(Wd.H - hh, c.y));
    return c;
  },
  // 끌기(화면 px만큼 이동)·확대(화면 점 (sx, sy)를 중심으로 k배)
  pan(dx, dy) { const c = this.camera(); c.x -= dx / c.z; c.y -= dy / c.z; this.clampCam(); },
  zoomAt(sx, sy, k) {
    const c = this.camera(), wx = (sx - this.w / 2) / c.z + c.x, wy = (sy - this.h / 2) / c.z + c.y;
    c.z = Math.max(this.ZMIN, Math.min(this.ZMAX, c.z * k));
    c.x = wx - (sx - this.w / 2) / c.z; c.y = wy - (sy - this.h / 2) / c.z; this.clampCam();
  },
  mapXY(n) {
    const c = this.camera(), Wd = this.world();
    return { x: (n.x * Wd.W - c.x) * c.z + this.w / 2, y: (n.y * Wd.H - c.y) * c.z + this.h / 2 };
  },
  hitNode(x, y) {
    let best = null, bd = 32;
    const check = (n, kind) => { const p = this.mapXY(n), d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = { kind, id: n.id }; } };
    for (const p of G.DATA.ports) check(p, 'port');
    for (const z of G.DATA.zones) check(z, 'zone');
    return best;
  },

  // ── 원정 아레나 좌표 변환 ──
  // 넓은 전장(2026-12-10): 화면은 viewW×viewH만 보여 주고, 카메라 X.cam이 내 배를 느슨하게 따라감
  arenaFit(X) {
    const E = G.BAL.exp, vw = Math.min(X.W, E.viewW || X.W), vh = Math.min(X.H, E.viewH || X.H);
    const sc = Math.min(this.w / vw, this.h / vh), sw = this.w / sc, sh = this.h / sc; // sw·sh = 화면에 실제로 보이는 전장 크기
    const C = X.cam || { x: X.p.x, y: X.p.y };
    const cx = sw >= X.W ? X.W / 2 : Math.max(sw / 2, Math.min(X.W - sw / 2, C.x)), cy = sh >= X.H ? X.H / 2 : Math.max(sh / 2, Math.min(X.H - sh / 2, C.y));
    return { sc, ox: this.w / 2 - cx * sc, oy: this.h / 2 - cy * sc, sw, sh, cx, cy };
  },
  followCam(X, dt) {
    const K = G.BAL.exp.cam, P = X.p;
    if (!X.cam) X.cam = { x: P.x, y: P.y, tx: P.x, ty: P.y };
    const lx = P.x + (P.vx || 0) * K.lead, ly = P.y + (P.vy || 0) * K.lead; // 진행 방향 앞쪽을 조금 더 보여 줌
    const C = X.cam;
    if (lx > C.tx + K.deadX) C.tx = lx - K.deadX; else if (lx < C.tx - K.deadX) C.tx = lx + K.deadX;
    if (ly > C.ty + K.deadY) C.ty = ly - K.deadY; else if (ly < C.ty - K.deadY) C.ty = ly + K.deadY;
    const a = 1 - Math.exp(-K.ease * dt); C.x += (C.tx - C.x) * a; C.y += (C.ty - C.y) * a;
  },

  draw(s, view, time) {
    const c = this.ctx;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.pruneTrails(time);
    if (s.exp) this.drawExp(c, s, view, time);
    else if (view.scene === 'map') this.drawMap(c, s, view, time);
    else if (view.scene === 'deck') {
      G.Deck.draw(c, s, this.w, this.h, time);
      this.drawStick(c, G.Input && G.Input.deckJoy);
    }
    else this.drawSail(c, s, view, time);
  },

  text(c, str, x, y, color, size, align, bold) {
    c.font = `${bold ? '700 ' : ''}${size || 12}px system-ui, 'Malgun Gothic', sans-serif`;
    c.textAlign = align || 'center'; c.textBaseline = 'middle';
    c.lineWidth = 3; c.strokeStyle = 'rgba(0,0,0,.65)'; c.strokeText(str, x, y);
    c.fillStyle = color || '#fff'; c.fillText(str, x, y);
  },

  // ── 배 연출 (가벼운 입체감) ──
  // 항적 기록: 배마다 최근 위치 몇 개만 보관. 배 하나당 점 최대 18개라 폰에서도 부담 없음.
  trails: {},
  WAKE_LIFE: 1.1,
  track(key, x, y, ang, time) {
    let t = this.trails[key];
    const last = t && t.pts[t.pts.length - 1];
    if (!t || (last && Math.hypot(x - last.x, y - last.y) > 80)) { // 처음 보거나 순간이동하면 초기화
      t = this.trails[key] = { pts: [], v: 0, turn: 0, ang, x, y, time };
    }
    const dt = time - t.time;
    if (dt > 0 && dt < 0.5) {
      const k = Math.min(1, dt * 6);
      t.v += (Math.hypot(x - t.x, y - t.y) / dt - t.v) * k;            // 실제 이동 속도(부드럽게)
      t.turn += (this.angDelta(ang, t.ang) / dt - t.turn) * k;           // 선회 각속도 → 기울기
    }
    t.x = x; t.y = y; t.ang = ang; t.time = time; t.seen = time;
    const lp = t.pts[t.pts.length - 1];
    if (!lp || Math.hypot(x - lp.x, y - lp.y) > 3) t.pts.push({ x, y, ang, t: time });
    while (t.pts.length && (time - t.pts[0].t > this.WAKE_LIFE || t.pts.length > 18)) t.pts.shift();
    return t;
  },
  angDelta(a, b) { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; },
  pruneTrails(time) { for (const k in this.trails) if (!(time - this.trails[k].seen < 1.5)) delete this.trails[k]; },

  // 항적: 배 뒤로 퍼지며 사라지는 V자 물결 + 가운데 거품
  wake(c, t, size, time) {
    const pts = t.pts; if (pts.length < 2) return;
    c.lineCap = 'round';
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], age = (time - b.t) / this.WAKE_LIFE;
      if (age >= 1) continue;
      const nx = -Math.sin(b.ang), ny = Math.cos(b.ang);      // 진행 방향에 수직
      const sa = size * (0.35 + age * 1.1), sb = size * (0.35 + Math.min(1, (time - a.t) / this.WAKE_LIFE) * 1.1);
      c.strokeStyle = `rgba(230,245,255,${0.45 * (1 - age)})`; c.lineWidth = Math.max(1, size * 0.14 * (1 - age * 0.5));
      c.beginPath();
      c.moveTo(a.x + nx * sb, a.y + ny * sb); c.lineTo(b.x + nx * sa, b.y + ny * sa);
      c.moveTo(a.x - nx * sb, a.y - ny * sb); c.lineTo(b.x - nx * sa, b.y - ny * sa);
      c.stroke();
      c.strokeStyle = `rgba(255,255,255,${0.22 * (1 - age)})`; c.lineWidth = size * 0.5 * (1 - age);
      c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke();
    }
    c.lineCap = 'butt';
  },

  // ── 쿼터뷰(2.5D) 범선 ──
  // 배 로컬 좌표 (u: 뱃머리 쪽, v: 우현 쪽, z: 위, 단위 = size) → 롤·피치 회전 → 방향 회전
  // → 화면 (x + wx, y + wy·QK − z·QZ). 위치(지면)는 그대로 두고 배 모양만 비스듬히 보이게 해서
  // 충돌·조작 좌표와 어긋나지 않는다. 배 1척 = 다각형 20여 개라 폰에서도 가볍다.
  QK: 0.62, QZ: 0.95,
  HULL: (() => { // 갑판 윤곽 반쪽(우현, 뱃머리 → 고물) + 좌현 대칭. 반시계 방향
    const half = [[1.05, 0], [0.8, 0.2], [0.42, 0.34], [-0.2, 0.36], [-0.62, 0.32], [-0.82, 0.22], [-0.84, 0]];
    const out = half.slice();
    for (let i = half.length - 2; i >= 1; i--) out.push([half[i][0], -half[i][1]]);
    return out;
  })(),
  CABIN: [[-0.42, 0.3], [-0.42, -0.3], [-0.8, -0.21], [-0.8, 0.21]],
  _rgb: {},
  shade(hex, lum) { // '#rrggbb' × 밝기 → 'rgb()' (캐시)
    const key = hex + (Math.round(lum * 20) / 20);
    let v = this._rgb[key];
    if (v) return v;
    let h = hex.replace('#', ''); if (h.length === 3) h = h.split('').map(ch => ch + ch).join('');
    const n = parseInt(h, 16), f = Math.round(lum * 20) / 20;
    const ch = sh => Math.max(0, Math.min(255, Math.round(((n >> sh) & 255) * f)));
    return (this._rgb[key] = `rgb(${ch(16)},${ch(8)},${ch(0)})`);
  },

  // 각기둥(선체·선실): 아래 z0 ~ 위 z1. 카메라 쪽(화면 아래쪽)을 보는 옆면만 그리고 윗면을 덮는다
  prism(c, pr, ca, sa, poly, z0, z1, kb, hex, topHex, band) {
    const n = poly.length;
    for (let i = 0; i < n; i++) {
      const a = poly[i], b = poly[(i + 1) % n];
      const nu = b[1] - a[1], nv = -(b[0] - a[0]), nl = Math.hypot(nu, nv) || 1;   // 바깥 법선(로컬)
      const nx = (ca * nu - sa * nv) / nl, ny = (sa * nu + ca * nv) / nl;           // 바깥 법선(지면)
      if (ny < 0.02) continue;                                                       // 뒤쪽 면 생략
      const p1 = pr(a[0] * kb, a[1] * kb, z0), p2 = pr(b[0] * kb, b[1] * kb, z0), p3 = pr(b[0], b[1], z1), p4 = pr(a[0], a[1], z1);
      c.fillStyle = this.shade(hex, Math.max(0.35, Math.min(1.05, 0.55 - nx * 0.3 + ny * 0.2)));
      c.beginPath(); c.moveTo(p1[0], p1[1]); c.lineTo(p2[0], p2[1]); c.lineTo(p3[0], p3[1]); c.lineTo(p4[0], p4[1]); c.closePath(); c.fill();
      if (band) { // 선체 띠(도장선)
        const q1 = pr(a[0], a[1], band), q2 = pr(b[0], b[1], band);
        c.strokeStyle = 'rgba(20,10,4,.55)'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(q1[0], q1[1]); c.lineTo(q2[0], q2[1]); c.stroke();
      }
    }
    c.fillStyle = topHex;
    c.beginPath();
    for (let i = 0; i < n; i++) { const p = pr(poly[i][0], poly[i][1], z1); i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]); }
    c.closePath(); c.fill();
  },

  // 배 한 척: 항적 → 그림자 → 노(먼 쪽) → 선체(옆면·포문·갑판·선실) → 돛대·돛(바람 쪽으로 돌아감)·깃발 → 뱃머리 물보라
  // key: 항적 구분용. o: { spd 0~1 | ref, noWake, sails 0~1(펼친 정도), oars 0~1, wind(바람 방향), guns(현당 포문),
  //                       masts 1~3, swell 0~1(롤 증폭), flag(깃발 색) }
  // 내 배 외형: 강화 합(선체+대포+돛+화물칸, 0~40)으로 4단계 — 쌍돛 범선 → 브리그 → 갤리언 → 대형 기함
  // 단계마다 선체가 길어지고, 도장 띠·윗돛·높은 고물 성채·장식기·문장·고물 등불·노 수가 늘어남 (충돌 크기는 그대로)
  myLook(s) {
    const L = s.ship, tier = G.DATA.shipTier(s);
    return {
      tier, name: G.DATA.shipTiers[tier].name,
      hull: ['#8a5a2b', '#93602f', '#7a4424', '#6a3520'][tier],
      sail: ['#f5f0e0', '#f7f2e4', '#fbf6ea', '#fffaf0'][tier],
      trim: [null, '#2f8f9f', '#b8322d', '#e0b030'][tier],
      masts: tier >= 2 ? 3 : 2, top: tier >= 1, castle: tier >= 2, pennant: tier >= 2, emblem: tier >= 3, lamp: tier >= 3,
      len: 1 + tier * 0.13, oarN: 4 + tier,
      grow: tier * 1.6 + Math.min(10, L.hold) * 0.12,
      flag: tier >= 3 ? '#e0b030' : '#2b6cd6',
    };
  },

  ship(c, key, x, y, ang, size, hull, sail, time, o) {
    o = o || {};
    const t = this.track(key, x, y, ang, time);
    const spd = Math.max(0, Math.min(1, o.spd != null ? o.spd : t.v / (o.ref || 100)));
    if (o.noWake) t.pts.length = 0; else this.wake(c, t, size, time);
    let ph = 0; for (let i = 0; i < key.length; i++) ph += key.charCodeAt(i) * 1.7;
    const sw = o.swell || 0;
    // 롤: 파도에 좌우로 기울고(너울 안이면 크게), 선회하면 바깥으로 기울어짐. 피치: 앞뒤 끄덕임. 둥실: 위아래
    const roll = (Math.sin(time * 1.9 + ph) * 0.1 + Math.sin(time * 3.1 + ph * 0.5) * 0.04) * (1 + sw * 2.2)
      + Math.max(-0.25, Math.min(0.25, t.turn * 0.14));
    const pitch = Math.sin(time * 2.4 + ph * 1.3) * (0.035 + spd * 0.02) * (1 + sw * 1.5);
    const s = size, K = this.QK, ZK = this.QZ, by = y - Math.sin(time * 2.2 + ph) * 0.05 * s;
    const ca = Math.cos(ang), sa = Math.sin(ang), cr = Math.cos(roll), sr = Math.sin(roll), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const pr = (u, v, z) => {
      const v2 = v * cr - z * sr, z1 = v * sr + z * cr, u2 = u * cp - z1 * sp, z2 = u * sp + z1 * cp;
      return [x + (ca * u2 - sa * v2) * s, by + (sa * u2 + ca * v2) * s * K - z2 * s * ZK];
    };
    const flat = (u, v, ox, oy) => [x + (ca * u - sa * v) * s + ox, y + (sa * u + ca * v) * s * K + oy];
    const len = o.len || 1, sails = o.sails != null ? o.sails : 1, oars = o.oars || 0;
    const H = len === 1 ? this.HULL : this.HULL.map(p => [p[0] * len, p[1]]);

    // 그림자 (빛은 좌상단) + 흘수선 거품
    c.fillStyle = 'rgba(0,10,20,.3)';
    c.beginPath(); H.forEach((p, i) => { const q = flat(p[0], p[1], s * 0.3, s * 0.32); i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]); }); c.closePath(); c.fill();
    if (sails > 0.15) { c.globalAlpha *= 0.7; c.beginPath(); c.ellipse(x + s * 0.7, y + s * 0.5, s * 0.45, s * 0.16, 0, 0, Math.PI * 2); c.fill(); c.globalAlpha /= 0.7; }
    c.strokeStyle = 'rgba(235,250,255,.35)'; c.lineWidth = Math.max(1, s * 0.12);
    c.beginPath(); H.forEach((p, i) => { const q = flat(p[0] * 0.97, p[1] * 0.9, 0, 0); i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]); }); c.closePath(); c.stroke();

    // 노 (돛을 접으면 나옴): 양현에서 물을 젓는 짧은 막대
    if (oars > 0.05) {
      c.strokeStyle = `rgba(90,60,30,${oars})`; c.lineWidth = Math.max(1, s * 0.07); c.lineCap = 'round';
      c.beginPath();
      const on = o.oarN || 4;
      for (const sd of [-1, 1]) for (let i = 0; i < on; i++) {
        const u = (0.5 - i * (1.2 / (on - 1))) * len, sweep = Math.sin(time * 4.5 + i * 0.5) * 0.2 * oars;
        const a = pr(u, sd * 0.32, 0.2), b = pr(u - 0.05 + sweep, sd * (0.34 + 0.45 * oars), 0.02);
        c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]);
      }
      c.stroke(); c.lineCap = 'butt';
    }

    const spray = () => { // 뱃머리 물보라: 속력에 비례해 양옆으로 퍼지는 물살 + 물방울
      if (spd <= 0.08) return;
      const L = 0.25 + spd * 0.45, fl = 0.85 + Math.sin(time * 17 + ph) * 0.15;
      c.strokeStyle = `rgba(255,255,255,${0.3 + spd * 0.45})`; c.lineWidth = Math.max(1, s * 0.09); c.lineCap = 'round';
      c.beginPath();
      for (const sd of [-1, 1]) {
        const a = pr(1.06 * len, 0, 0), m = pr(0.85 * len, sd * 0.3, 0), b = pr(0.55 * len - L * 0.4, sd * (0.42 + L * 0.5 * (sd > 0 ? fl : 1.7 - fl)), 0);
        c.moveTo(a[0], a[1]); c.quadraticCurveTo(m[0], m[1], b[0], b[1]);
      }
      c.stroke(); c.lineCap = 'butt';
      const ga = c.globalAlpha;
      c.fillStyle = '#fff';
      for (let i = 0; i < 4; i++) {
        const k = ((time * 2.5 + i * 0.25 + ph) % 1), sd = i % 2 ? 1 : -1, p = pr(0.85 * len - k * 0.5, sd * (0.32 + k * L), k * (1 - k) * 0.6);
        c.globalAlpha = ga * (1 - k) * (0.4 + 0.5 * spd);
        c.beginPath(); c.arc(p[0], p[1], Math.max(0.8, s * 0.06), 0, Math.PI * 2); c.fill();
      }
      c.globalAlpha = ga;
    };
    const bowNear = sa > 0.2; // 뱃머리가 카메라 쪽이면 물보라를 선체 앞에 그림
    if (!bowNear) spray();

    // 선체: 옆면(흘수선 아래로 살짝 좁아짐) + 띠 + 갑판, 고물 선실
    this.prism(c, pr, ca, sa, H, -0.06, 0.34, 0.88, hull, this.shade(hull, 1.35), 0.24);
    // 포문: 보이는 쪽 현에만 (현당 포 수 = guns)
    const guns = Math.max(1, Math.min(7, o.guns || 2)), gs = Math.max(1.4, s * 0.1);
    c.fillStyle = '#140c06';
    for (const sd of [-1, 1]) {
      if (ca * sd < 0.08) continue; // 그 현의 바깥쪽 법선(지면 y)이 카메라를 향할 때만
      for (let i = 0; i < guns; i++) {
        const u = (guns === 1 ? 0.05 : 0.5 - i * (1.0 / (guns - 1))) * len, p = pr(u, sd * 0.36, 0.17);
        c.fillRect(p[0] - gs / 2, p[1] - gs / 2, gs, gs);
      }
    }
    // 파손 자국: 맞은 자리의 갑판 구멍(부서진 판자) + 보이는 현의 뚫린 구멍. 체력이 낮을수록 연기·불
    const scars = o.scars || [], hk = o.hpK == null ? 1 : o.hpK;
    for (const m of scars) {
      const hs = s * 0.11 * m.k, q = pr(m.u * len, m.v, 0.34);
      c.fillStyle = 'rgba(25,14,6,.92)'; c.beginPath();
      for (let i = 0; i < 6; i++) { const a2 = i / 6 * Math.PI * 2 + m.k * 3, rr = hs * (i % 2 ? 0.55 : 1); c.lineTo(q[0] + Math.cos(a2) * rr, q[1] + Math.sin(a2) * rr * 0.7); }
      c.closePath(); c.fill();
      c.strokeStyle = 'rgba(230,190,130,.85)'; c.lineWidth = Math.max(0.8, s * 0.03); c.beginPath(); // 튀어나온 판자 조각
      for (let i = 0; i < 3; i++) { const a2 = m.k * 5 + i * 2.1; c.moveTo(q[0] + Math.cos(a2) * hs * 0.6, q[1] + Math.sin(a2) * hs * 0.4); c.lineTo(q[0] + Math.cos(a2) * hs * 1.4, q[1] + Math.sin(a2) * hs * 0.9); }
      c.stroke();
      if (ca * m.sd >= 0.08) { const w2 = pr(m.u * len, m.sd * 0.35, 0.12); c.fillStyle = 'rgba(10,6,3,.9)'; c.beginPath(); c.ellipse(w2[0], w2[1], hs * 0.8, hs * 0.5, 0, 0, Math.PI * 2); c.fill(); }
    }
    // 도장 띠 (2단계 이상): 보이는 현에 색 띠
    if (o.trim) {
      c.strokeStyle = o.trim; c.lineWidth = Math.max(1.5, s * 0.07);
      for (let i = 0; i < H.length; i++) {
        const p0 = H[i], p1 = H[(i + 1) % H.length], nu = p1[1] - p0[1], nv = -(p1[0] - p0[0]);
        if ((sa * nu + ca * nv) / (Math.hypot(nu, nv) || 1) < 0.02) continue;
        const q1 = pr(p0[0], p0[1], 0.27), q2 = pr(p1[0], p1[1], 0.27);
        c.beginPath(); c.moveTo(q1[0], q1[1]); c.lineTo(q2[0], q2[1]); c.stroke();
      }
    }
    // 갑판 테두리(뱃전)
    c.strokeStyle = 'rgba(255,235,200,.55)'; c.lineWidth = Math.max(1, s * 0.06);
    c.beginPath(); H.forEach((p, i) => { const q = pr(p[0], p[1], 0.34); i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]); }); c.closePath(); c.stroke();
    const CAB = len === 1 ? this.CABIN : this.CABIN.map(p => [p[0] * len, p[1]]), cz = o.castle ? 0.78 : 0.56;
    this.prism(c, pr, ca, sa, CAB, 0.34, cz, 1, hull, this.shade(hull, 1.15), o.castle ? 0.56 : 0);
    if (o.castle) { // 고물 성채: 난간(장식 색)과 창문
      c.strokeStyle = o.trim || 'rgba(255,235,200,.6)'; c.lineWidth = Math.max(1, s * 0.05);
      c.beginPath(); CAB.forEach((p, i) => { const q = pr(p[0], p[1], cz + 0.05); i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]); }); c.closePath(); c.stroke();
      c.fillStyle = o.lamp ? '#ffd98a' : 'rgba(30,20,10,.8)';
      const ws = Math.max(1.2, s * 0.07);
      for (const sd of [-1, 1]) {
        if (ca * sd < 0.08) continue;
        for (const u of [-0.5, -0.65]) { const q = pr(u * len, sd * 0.29, 0.66); c.fillRect(q[0] - ws / 2, q[1] - ws / 2, ws, ws); }
      }
    }
    if (o.lamp) { // 고물 등불
      const q = pr(-0.84 * len, 0, cz + 0.25), gl = 0.75 + 0.25 * Math.sin(time * 5 + ph);
      const lg = c.createRadialGradient(q[0], q[1], 0, q[0], q[1], s * 0.5);
      lg.addColorStop(0, `rgba(255,220,130,${0.8 * gl})`); lg.addColorStop(1, 'rgba(255,220,130,0)');
      c.fillStyle = lg; c.fillRect(q[0] - s * 0.5, q[1] - s * 0.5, s, s);
    }
    // 연기·불: 체력 60% 아래면 자국에서 연기, 30% 아래면 불꽃
    if (scars.length && hk < 0.6) {
      const ga = c.globalAlpha;
      scars.forEach((m, j) => {
        if (j % 2 && hk > 0.35) return;
        const q = pr(m.u * len, m.v, 0.34);
        for (let i = 0; i < 3; i++) {
          const k = ((time * 0.7 + i / 3 + m.k) % 1), rr = s * (0.12 + k * 0.35);
          c.globalAlpha = ga * (1 - k) * (0.8 - hk * 0.6);
          c.fillStyle = hk < 0.3 ? '#55504c' : '#9a958f';
          c.beginPath(); c.arc(q[0] + k * s * 0.4 + Math.sin(time * 2 + i) * s * 0.05, q[1] - k * s * 1.3, rr, 0, Math.PI * 2); c.fill();
        }
        if (hk < 0.3) {
          const fl = 0.7 + 0.3 * Math.sin(time * 18 + m.k * 9);
          c.globalAlpha = ga * 0.9; c.fillStyle = '#ff8a1e';
          c.beginPath(); c.ellipse(q[0], q[1] - s * 0.1 * fl, s * 0.07 * fl, s * 0.14 * fl, 0, 0, Math.PI * 2); c.fill();
          c.fillStyle = '#ffe07a'; c.beginPath(); c.ellipse(q[0], q[1] - s * 0.06, s * 0.035, s * 0.07 * fl, 0, 0, Math.PI * 2); c.fill();
        }
      });
      c.globalAlpha = ga;
    }
    if (o.fixing && Math.floor(time * 3) % 2 === 0) this.text(c, '🔨', x + s * 0.6, y - s * 1.6, '#fff', Math.max(10, s * 0.6), 'center', false);
    // 뱃머리 기움 돛대
    c.strokeStyle = 'rgba(45,28,12,.95)'; c.lineWidth = Math.max(1, s * 0.07);
    let a = pr(0.9 * len, 0, 0.36), b = pr(1.45 * len, 0, 0.62);
    c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke();

    // 돛대 + 돛: 뒤쪽(화면 위쪽) 돛대부터
    const nm = o.masts || 1, mu = (nm === 1 ? [0.05] : nm === 2 ? [0.38, -0.22] : [0.52, 0.05, -0.4]).map(u => u * len);
    const order = mu.map((u, i) => ({ u, i, d: sa * u })).sort((p, q) => p.d - q.d);
    const rel = o.wind != null ? this.angDelta(o.wind, ang) : 0;
    const brace = Math.max(-0.7, Math.min(0.7, rel * 0.45));        // 활대를 바람 쪽으로 돌림
    const yu = -Math.sin(brace), yv = Math.cos(brace), fu = Math.cos(brace), fv = Math.sin(brace);
    const seeFront = sa * fu + ca * fv > 0;                         // 돛 앞(부푼 쪽)이 카메라를 향하나
    const bulge = (0.06 + 0.2 * spd) * sails;
    for (const m of order) {
      const top = (nm === 3 && m.i === 1 ? 1.85 : 1.6) + (o.top ? 0.45 : 0), w = (m.i === 1 && nm === 3 ? 0.56 : 0.5) * (o.top ? 1.08 : 1);
      // 부러진 돛대: 체력 30% 아래면 맨 뒤 돛대(돛대가 하나면 15% 아래)가 꺾여 돛이 늘어짐 → 수리하면 다시 섬
      if (scars.length >= 4 && hk < (nm > 1 ? 0.3 : 0.15) && m.i === nm - 1) {
        const sb = pr(m.u, 0, 0.34), st2 = pr(m.u, 0, 0.95), sdv = m.i % 2 ? 1 : -1, tip = pr(m.u - 0.35, sdv * 0.55, 0.45), hang = pr(m.u - 0.1, sdv * 0.45, 0.38);
        c.strokeStyle = 'rgba(45,28,12,.95)'; c.lineWidth = Math.max(1, s * 0.08);
        c.beginPath(); c.moveTo(sb[0], sb[1]); c.lineTo(st2[0], st2[1]); c.lineTo(tip[0], tip[1]); c.stroke();
        c.fillStyle = this.shade(sail, 0.5); // 찢겨 늘어진 돛
        c.beginPath(); c.moveTo(st2[0], st2[1]); c.lineTo(tip[0], tip[1]);
        c.quadraticCurveTo(hang[0] + Math.sin(time * 4 + ph) * s * 0.05, hang[1] + s * 0.2, (st2[0] + sb[0]) / 2, (st2[1] + sb[1]) / 2); c.closePath(); c.fill();
        c.strokeStyle = 'rgba(0,0,0,.35)'; c.lineWidth = 1; c.stroke();
        continue;
      }
      a = pr(m.u, 0, 0.34); b = pr(m.u, 0, top + 0.12);
      c.strokeStyle = 'rgba(45,28,12,.95)'; c.lineWidth = Math.max(1, s * 0.08);
      c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke();
      const zt = (o.top ? top - 0.55 : top - 0.12), zb = zt - (zt - 0.66) * sails;
      const TL = pr(m.u - yu * w, -yv * w, zt), TR = pr(m.u + yu * w, yv * w, zt);
      if (sails < 0.15) { // 접은 돛: 활대에 말린 묶음
        c.strokeStyle = sail; c.lineWidth = Math.max(1.5, s * 0.13); c.lineCap = 'round';
        c.beginPath(); c.moveTo(TL[0], TL[1]); c.lineTo(TR[0], TR[1]); c.stroke(); c.lineCap = 'butt';
      } else {
        const BL = pr(m.u - yu * w * 0.88, -yv * w * 0.88, zb), BR = pr(m.u + yu * w * 0.88, yv * w * 0.88, zb);
        const CT = pr(m.u + fu * bulge * 0.8, fv * bulge * 0.8, zt + 0.04), CB = pr(m.u + fu * bulge * 2.2, fv * bulge * 2.2, zb - 0.04);
        c.fillStyle = this.shade(sail, (seeFront ? 1 : 0.8) * (0.55 + 0.45 * Math.round(hk * 5) / 5)); // 많이 맞으면 돛이 그을림
        c.beginPath(); c.moveTo(TL[0], TL[1]); c.quadraticCurveTo(CT[0], CT[1], TR[0], TR[1]);
        c.lineTo(BR[0], BR[1]); c.quadraticCurveTo(CB[0], CB[1], BL[0], BL[1]); c.closePath(); c.fill();
        c.strokeStyle = 'rgba(0,0,0,.28)'; c.lineWidth = 1; c.stroke();
        // 돛 구멍·찢김: 이 돛대에 해당하는 파손 자국마다 돛에 뚫린 구멍, 체력 50% 아래면 아래 가장자리가 찢겨 너덜너덜
        if (scars.length) {
          const at = (p, q) => { const t1 = [TL[0] + (TR[0] - TL[0]) * p, TL[1] + (TR[1] - TL[1]) * p], t2 = [BL[0] + (BR[0] - BL[0]) * p, BL[1] + (BR[1] - BL[1]) * p]; return [t1[0] + (t2[0] - t1[0]) * q, t1[1] + (t2[1] - t1[1]) * q]; };
          scars.forEach((sc, j) => {
            if (j % nm !== m.i) return;
            const hp2 = at(0.2 + ((sc.k * 7.3) % 0.6), 0.25 + ((sc.k * 3.1 + j * 0.37) % 0.55)), hr = s * 0.07 * sc.k;
            c.fillStyle = 'rgba(20,30,40,.8)'; c.beginPath();
            for (let i = 0; i < 7; i++) { const a2 = i / 7 * Math.PI * 2 + j, rr = hr * (i % 2 ? 0.5 : 1); c.lineTo(hp2[0] + Math.cos(a2) * rr, hp2[1] + Math.sin(a2) * rr); }
            c.closePath(); c.fill();
            c.strokeStyle = 'rgba(60,40,20,.6)'; c.lineWidth = 0.8; c.stroke();
          });
          if (hk < 0.5) { // 찢어진 천 조각이 바람에 펄럭
            c.strokeStyle = this.shade(sail, 0.75); c.lineWidth = Math.max(1.2, s * 0.06); c.lineCap = 'round';
            for (let i = 0; i < (hk < 0.3 ? 3 : 2); i++) {
              const p0 = at(0.2 + i * 0.3, 1), fl = Math.sin(time * 9 + i * 2 + ph) * s * 0.12;
              c.beginPath(); c.moveTo(p0[0], p0[1]); c.quadraticCurveTo(p0[0] + fl, p0[1] + s * 0.15, p0[0] + fl * 1.6, p0[1] + s * 0.3); c.stroke();
            }
            c.lineCap = 'butt';
          }
        }
        if (o.emblem && m.i === (nm === 3 ? 1 : 0) && seeFront && sails > 0.6) { // 큰 돛 문장
          const ce = pr(m.u + fu * bulge * 1.4, fv * bulge * 1.4, (zt + zb) / 2);
          c.fillStyle = o.trim; c.beginPath(); c.arc(ce[0], ce[1], s * 0.16, 0, Math.PI * 2); c.fill();
          c.strokeStyle = '#7a1f1a'; c.lineWidth = Math.max(1, s * 0.05); c.beginPath();
          c.moveTo(ce[0], ce[1] - s * 0.1); c.lineTo(ce[0], ce[1] + s * 0.1); c.moveTo(ce[0] - s * 0.1, ce[1]); c.lineTo(ce[0] + s * 0.1, ce[1]); c.stroke();
        }
      }
      if (o.top) { // 윗돛: 큰 돛 위에 작은 돛 하나 더 (돛을 접으면 같이 접힘)
        const tw = w * 0.72, t2 = top - 0.04, b2 = zt + 0.06, z2 = t2 - (t2 - b2) * sails;
        const UL = pr(m.u - yu * tw, -yv * tw, t2), UR = pr(m.u + yu * tw, yv * tw, t2);
        if (sails < 0.15) { c.strokeStyle = sail; c.lineWidth = Math.max(1.2, s * 0.1); c.lineCap = 'round'; c.beginPath(); c.moveTo(UL[0], UL[1]); c.lineTo(UR[0], UR[1]); c.stroke(); c.lineCap = 'butt'; }
        else {
          const LL = pr(m.u - yu * tw * 0.9, -yv * tw * 0.9, z2), LR = pr(m.u + yu * tw * 0.9, yv * tw * 0.9, z2), CU = pr(m.u + fu * bulge * 1.6, fv * bulge * 1.6, z2 - 0.03);
          c.fillStyle = this.shade(sail, (seeFront ? 1 : 0.8) * (0.55 + 0.45 * Math.round(hk * 5) / 5)); // 많이 맞으면 돛이 그을림
          c.beginPath(); c.moveTo(UL[0], UL[1]); c.lineTo(UR[0], UR[1]); c.lineTo(LR[0], LR[1]); c.quadraticCurveTo(CU[0], CU[1], LL[0], LL[1]); c.closePath(); c.fill();
          c.strokeStyle = 'rgba(0,0,0,.28)'; c.lineWidth = 1; c.stroke();
        }
        c.strokeStyle = 'rgba(45,28,12,.9)'; c.lineWidth = Math.max(1, s * 0.04);
        c.beginPath(); c.moveTo(UL[0], UL[1]); c.lineTo(UR[0], UR[1]); c.stroke();
      }
      if (o.pennant && m.i !== (nm === 3 ? 1 : 0)) { // 장식기: 길고 가는 삼각기
        const fa = o.wind != null ? o.wind : ang + Math.PI, fl = Math.sin(time * 11 + ph + m.i) * 0.3, L2 = s * 0.6;
        const fx = Math.cos(fa), fy = Math.sin(fa) * K;
        c.fillStyle = o.trim || '#c33';
        c.beginPath(); c.moveTo(b[0], b[1]); c.lineTo(b[0] + fx * L2 - fy * L2 * fl, b[1] + fy * L2 + fx * L2 * fl + s * 0.03); c.lineTo(b[0], b[1] + s * 0.08); c.closePath(); c.fill();
      }
      c.strokeStyle = 'rgba(45,28,12,.9)'; c.lineWidth = Math.max(1, s * 0.05); // 활대
      c.beginPath(); c.moveTo(TL[0], TL[1]); c.lineTo(TR[0], TR[1]); c.stroke();
      if (m.i === (nm === 3 ? 1 : 0)) { // 깃발: 바람이 불어 가는 쪽으로 펄럭임
        const fa = o.wind != null ? o.wind : ang + Math.PI, fl = Math.sin(time * 9 + ph) * 0.25;
        const fx = Math.cos(fa), fy = Math.sin(fa) * K, L = s * 0.45;
        c.fillStyle = o.flag || '#c33';
        c.beginPath(); c.moveTo(b[0], b[1]); c.lineTo(b[0] + fx * L - fy * L * fl, b[1] + fy * L + fx * L * fl + s * 0.06); c.lineTo(b[0], b[1] + s * 0.2); c.closePath(); c.fill();
      }
    }
    if (bowNear) spray();
  },

  // ───────────────────────── 근해 노드 맵 ─────────────────────────
  // ── 근해 바다 ── 대륙(중국 해안)·규슈·말레이 반도·수마트라·타이완 해안선 + 얕은 물빛 + 파도 거품 + 물결·반짝임 + 구름 그림자 + 갈매기
  // 땅 모양은 0~1 좌표(항구와 같은 좌표계), 화면 밖까지 이어짐. 해안선은 잘게 나눠 흔들어서 자연스럽게, 정적 부분은 캐시
  // 땅 모양: [경도, 위도] (실제 지도를 성기게 따라 그림). 아시아 대륙(인도~한반도), 일본, 타이완, 하이난, 필리핀, 보르네오, 술라웨시, 할마헤라, 수마트라, 자바, 실론, 오키나와
  LANDS: [
    [[60, 48], [135, 48], [135, 44], [132, 43], [130.4, 42.5], [129.6, 41], [128.5, 40], [128.4, 38.5], [129.4, 36.5], [129.4, 35.5], [129.0, 35.1], [127.5, 34.7], [126.5, 34.4], [126.3, 35.5], [126.6, 36.8], [126.4, 37.6], [125.2, 38], [124.7, 39.6], [122.2, 39.3], [121.2, 38.8], [121.8, 40], [120, 40.2], [118, 39], [117.7, 38.5], [118.9, 37.4], [120.5, 37.7], [122.5, 37.4], [121, 36.5], [119.5, 35.5], [120.3, 34.3], [120.8, 32.6], [121.8, 31.6], [121.9, 30.9], [121.5, 30.0], [121.9, 29.2], [121.4, 28.3], [120.7, 27.5], [119.9, 26.6], [119.6, 25.7], [118.7, 24.9], [117.5, 23.9], [116.5, 23.2], [115.5, 22.7], [114.2, 22.3], [113.6, 22.4], [113.2, 22.1], [112.5, 21.8], [111, 21.4], [110.4, 20.8], [110.2, 20.3], [109.7, 21.4], [108.5, 21.6], [107, 21], [106.5, 20.3], [105.9, 19.2], [105.6, 18.2], [106.5, 17.3], [107.2, 16.5], [108.2, 16.1], [108.8, 15.2], [109.2, 13.8], [109.4, 12.4], [109.1, 11.5], [108, 10.8], [106.8, 10.4], [106.3, 9.6], [105.3, 8.7], [104.8, 8.6], [105, 9.6], [104.4, 10.4], [103.5, 10.6], [102.9, 11.7], [102.3, 12.2], [101, 12.6], [100.9, 13.3], [100, 13.4], [99.9, 12.6], [99.5, 11], [99.2, 10], [99.9, 9], [100.4, 7.7], [101.3, 6.9], [102.2, 6.2], [103.1, 5.2], [103.4, 3.9], [103.5, 2.7], [104.2, 1.5], [103.5, 1.3], [102.3, 2.1], [101.3, 2.9], [100.6, 4.1], [100.3, 5.4], [100.4, 6.4], [99.7, 6.9], [98.3, 8.1], [98.6, 9.8], [98.6, 11.5], [98.5, 13.5], [97.6, 16.5], [96.5, 16.8], [95.3, 15.8], [94.3, 16], [94.6, 17.6], [94.1, 19.4], [92.9, 20.8], [92.3, 21.5], [91.8, 22.4], [90.6, 22.2], [89.2, 21.6], [87, 21.5], [86.8, 20.6], [85.5, 19.7], [84.2, 18.4], [82.3, 16.6], [81, 15.5], [80.1, 13.4], [80.2, 11.3], [79.8, 10.3], [78.9, 9.3], [78.1, 8.4], [77.5, 8.1], [76.6, 8.9], [76.2, 10], [75.8, 11.2], [74.8, 12.9], [74.1, 14.8], [73.8, 15.4], [73.4, 16.8], [72.8, 19], [72.8, 20.4], [72.6, 21.4], [72.1, 21.2], [70.7, 20.7], [69, 22.3], [70.4, 22.9], [68.5, 23.5], [60, 24]],
    [[130.4, 33.8], [131.9, 33.3], [131.5, 32], [131.1, 31.2], [130.6, 31], [130.2, 31.4], [130.2, 32], [129.8, 32.6], [129.7, 33.1], [129.9, 33.5]],
    [[131, 34.1], [131.8, 34.6], [132.5, 35.4], [133.5, 35.6], [135.2, 35.7], [136, 35.9], [136.8, 37.2], [137.3, 36.8], [138.5, 37.4], [139.6, 38.6], [140, 40], [140, 41.4], [141.4, 41.3], [141.5, 40.3], [142, 39.3], [141, 38.2], [141, 37], [140.7, 36], [140, 35], [139.2, 35.2], [138.7, 34.7], [137.2, 34.6], [136.8, 34.3], [136, 33.5], [135.2, 33.8], [135.4, 34.45], [134, 34.65], [132.5, 34.25]],
    [[132.4, 33.9], [133.5, 34.3], [134.6, 34.1], [134.5, 33.5], [133.3, 33.3], [132.6, 32.8], [132, 33]],
    [[140, 41.6], [141, 41.8], [141.7, 42.6], [143.3, 42], [145.5, 43.3], [144.5, 44], [142, 45.5], [141.5, 43.4], [140.4, 43.2], [139.9, 42.5]],
    [[121, 25.1], [121.9, 25], [121.6, 23.7], [120.9, 22], [120.3, 22.6], [120.1, 23.6], [120.7, 24.6]],
    [[110.2, 20.1], [111, 19.6], [110.4, 18.4], [109.5, 18.2], [108.7, 18.6], [108.7, 19.4], [109.6, 20]],
    [[120.6, 18.5], [122.2, 18.5], [122, 16.5], [121.6, 15], [122, 14], [124, 13], [124.1, 12.5], [123, 13], [121.7, 13.9], [121.0, 14.3], [120.6, 14.3], [120, 14.9], [119.8, 16.3], [120.3, 16.6], [120.4, 17.6]],
    [[122, 11.8], [124, 12.5], [125.6, 11], [125, 10], [123.2, 9.2], [122, 10.5]],
    [[122, 7], [123.5, 8.4], [125, 9.6], [126.5, 8.3], [126.2, 6.3], [125.5, 5.6], [124, 6.4], [123, 7.5]],
    [[117.2, 8.3], [119.6, 10.9], [119.9, 10.6], [117.6, 8.1]],
    [[109.6, 2], [111, 1.6], [113, 3.2], [114.5, 4.6], [115.1, 4.95], [116, 6], [117.2, 7], [117.7, 6], [119.3, 5.2], [118, 4.4], [117.7, 3], [118, 1], [117.5, 0], [116.8, -1.2], [116.4, -3.3], [115, -4], [114, -3.4], [112, -3.4], [110.2, -2.9], [110, -1.3], [109, 0]],
    [[119.5, -5.5], [120.4, -5.6], [120.4, -2.8], [121, -2.6], [121.6, -4.6], [123, -4], [121.4, -1.3], [123.3, -0.9], [122, 0.5], [124.8, 1.4], [124.4, 0.4], [120.6, 0.5], [120, -0.7], [119.4, -3]],
    [[127.5, 1.9], [128.4, 1.4], [128, 0.4], [128.8, -0.8], [127.7, -0.5], [127.5, 0.6]],
    [[95.2, 5.6], [97.5, 5.2], [98.7, 3.8], [100.4, 2.2], [101.6, 1.7], [103.8, 0.3], [104.5, -1], [105.9, -3], [105.9, -5.8], [104.6, -5.9], [102.3, -4], [101, -2.6], [100.3, -1], [99, 1.5], [97.6, 2.8], [96, 4.5]],
    [[105.3, -6.7], [105.9, -6.1], [106.9, -6.0], [108.3, -6.3], [110.4, -6.9], [111.5, -6.6], [112.7, -7], [114.4, -7.7], [114.5, -8.7], [112, -8.3], [110, -8.1], [108, -7.8], [106.4, -7.4]],
    [[80.2, 9.8], [81.2, 8.6], [81.9, 7.3], [81.6, 6.4], [80.6, 5.9], [80, 6.3], [79.9, 7.0], [79.8, 8.2]],
    [[127.65, 26.08], [127.95, 26.35], [128.32, 26.85], [128.1, 26.9], [127.72, 26.45]],
  ],
  coast() {
    if (this._coast) return this._coast;
    const Wd = this.world(), W = Wd.W, H = Wd.H;
    const M = n => { const q = G.DATA.proj(n[0], n[1]); return { x: q.x * W, y: q.y * H }; };
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const paths = this.LANDS.map(pts => {
      const P = pts.map(M), out = [];
      for (let i = 0; i < P.length; i++) { // 변을 잘게 나누고 바깥쪽으로 흔듦 → 들쭉날쭉한 해안
        const A = P[i], B = P[(i + 1) % P.length], L = Math.hypot(B.x - A.x, B.y - A.y), n = Math.max(1, Math.round(L / 9)), nx = -(B.y - A.y) / (L || 1), ny = (B.x - A.x) / (L || 1);
        for (let k = 0; k < n; k++) { const u = k / n, w = (k === 0 ? 0 : (Math.sin(u * 9 + i) * 0.5 + (rnd() - 0.5)) * Math.min(7, L * 0.06)); out.push({ x: A.x + (B.x - A.x) * u + nx * w, y: A.y + (B.y - A.y) * u + ny * w }); }
      }
      const p = new Path2D(); // 꼭짓점 사이를 곡선으로
      for (let i = 0; i <= out.length; i++) { const A = out[i % out.length], B = out[(i + 1) % out.length], mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2; if (i === 0) p.moveTo(mx, my); else p.quadraticCurveTo(A.x, A.y, mx, my); }
      p.closePath(); return { p, out };
    });
    // 정적 층: 깊은 바다 → 얕은 물빛 → 모래 → 풀밭 → 언덕·나무
    const cv = document.createElement('canvas'), dpr = 1; cv.width = W; cv.height = H; // 세계 크기 한 장 (확대해서 그림)
    const c = cv.getContext('2d'); c.scale(dpr, dpr);
    const g = c.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#1b5f8c'); g.addColorStop(0.55, '#14507c'); g.addColorStop(1, '#0d3a63'); c.fillStyle = g; c.fillRect(0, 0, W, H);
    const deep = c.createRadialGradient(W * 0.65, H * 0.6, 0, W * 0.65, H * 0.6, Math.max(W, H) * 0.6); deep.addColorStop(0, 'rgba(6,30,70,.45)'); deep.addColorStop(1, 'rgba(6,30,70,0)'); c.fillStyle = deep; c.fillRect(0, 0, W, H);
    c.lineJoin = 'round';
    for (const [w, col] of [[46, 'rgba(70,170,190,.16)'], [28, 'rgba(90,200,205,.22)'], [14, 'rgba(130,220,215,.35)']]) { c.strokeStyle = col; c.lineWidth = w; paths.forEach(q => c.stroke(q.p)); } // 얕은 물
    c.fillStyle = '#e3cf96'; paths.forEach(q => c.fill(q.p)); c.strokeStyle = '#e8d6a0'; c.lineWidth = 5; paths.forEach(q => c.stroke(q.p)); // 모래사장
    c.save(); paths.forEach(q => { c.save(); c.clip(q.p);
      c.strokeStyle = '#7ea85a'; c.lineWidth = 0; // 풀밭: 모래 안쪽으로 한 겹 줄여 칠함
      c.fillStyle = '#6f9c52'; c.translate(0, 0); c.lineWidth = 9; c.strokeStyle = '#e3cf96'; c.fill(q.p); c.stroke(q.p);
      for (let i = 0; i < 26; i++) { const k = q.out[Math.floor(rnd() * q.out.length)], x = k.x + (rnd() - 0.5) * 120, y = k.y + (rnd() - 0.5) * 120; c.fillStyle = rnd() < 0.5 ? 'rgba(60,110,50,.35)' : 'rgba(140,170,90,.3)'; c.beginPath(); c.ellipse(x, y, 14 + rnd() * 26, 9 + rnd() * 14, rnd() * 3, 0, Math.PI * 2); c.fill(); }
      c.restore(); }); c.restore();
    // 나무·바위 (그림 에셋) — 해안 안쪽에 흩뿌림
    const trees = [];
    if (G.Art && G.Art.ready) paths.forEach(q => { for (let i = 0; i < q.out.length; i += 5) { const k = q.out[i], j = q.out[(i + 2) % q.out.length], d = 1.4 + rnd() * 2.5, jx = (rnd() - 0.5) * 24, jy = (rnd() - 0.5) * 24, r = rnd();
        for (const sg of [1, -1]) { const ix = k.x + sg * (j.y - k.y) * d + jx, iy = k.y - sg * (j.x - k.x) * d + jy; if (ix > -20 && ix < W + 20 && iy > -20 && iy < H + 30 && c.isPointInPath(q.p, ix * dpr, iy * dpr)) { trees.push([ix, iy, r]); break; } } } });
    trees.sort((p, q) => p[1] - q[1]).forEach(([x, y, r]) => G.Art.spr(c, r < 0.55 ? 'nat169' : r < 0.8 ? 'nat167' : r < 0.9 ? 'nat065' : 'nat154', x, y, 0.2 + r * 0.08));
    this._coast = { w: W, h: H, cv, ctx: c, paths, art: !!(G.Art && G.Art.ready) };
    return this._coast;
  },
  sea(c, W, H, time) {
    let K = this.coast(); if (!K.art && G.Art && G.Art.ready) { this._coast = null; K = this.coast(); } // 그림이 늦게 불러지면 나무를 다시 심음
    const cam = this.camera(), ox = W / 2 - cam.x * cam.z, oy = H / 2 - cam.y * cam.z;
    c.fillStyle = '#0d3a63'; c.fillRect(0, 0, W, H);
    c.drawImage(K.cv, ox, oy, K.w * cam.z, K.h * cam.z);
    const onLand = (x, y) => { const wx = (x - ox) / cam.z, wy = (y - oy) / cam.z; return K.paths.some(q => K.ctx.isPointInPath(q.p, wx, wy)); };
    // 물결: 흩어진 작은 물마루가 천천히 흐르고 깜빡임
    let seed = 3; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    c.lineCap = 'round';
    for (let i = 0; i < 70; i++) {
      const x0 = rnd() * W, y0 = rnd() * H, ph = rnd() * 6, sp = 4 + rnd() * 5, a = (Math.sin(time * 0.9 + ph) + 1) / 2;
      const x = (x0 + time * sp) % (W + 40) - 20, y = y0 + Math.sin(time * 0.6 + ph) * 3;
      if (onLand(x, y)) continue;
      c.strokeStyle = `rgba(220,240,255,${0.08 + a * 0.22})`; c.lineWidth = 1.6;
      c.beginPath(); c.moveTo(x - 7, y); c.quadraticCurveTo(x - 2, y - 3, x + 3, y); c.quadraticCurveTo(x + 6, y + 2, x + 9, y - 1); c.stroke();
    }
    // 해안 거품: 점선이 해안을 따라 밀려왔다 빠짐
    const fo = (Math.sin(time * 1.3) + 1) / 2;
    c.save(); c.translate(ox, oy); c.scale(cam.z, cam.z); c.setLineDash([6 / cam.z, 9 / cam.z]); c.lineDashOffset = -time * 8 / cam.z; c.strokeStyle = `rgba(255,255,255,${0.35 + fo * 0.3})`; c.lineWidth = (2 + fo * 1.5) / cam.z;
    K.paths.forEach(q => c.stroke(q.p)); c.restore();
    // 구름 그림자와 구름
    for (let i = 0; i < 3; i++) {
      const x = ((i * 0.37 + time * 0.006) % 1.3 - 0.15) * W, y = H * (0.18 + i * 0.28);
      c.fillStyle = 'rgba(8,30,60,.12)'; for (let k = 0; k < 4; k++) { c.beginPath(); c.ellipse(x + k * 16 + 10, y + 26 + (k % 2) * 4, 22, 12, 0, 0, Math.PI * 2); c.fill(); }
      c.fillStyle = 'rgba(255,255,255,.22)'; for (let k = 0; k < 4; k++) { c.beginPath(); c.ellipse(x + k * 16, y + (k % 2) * 4, 22, 12, 0, 0, Math.PI * 2); c.fill(); }
    }
    // 갈매기
    c.strokeStyle = 'rgba(255,255,255,.8)'; c.lineWidth = 1.4;
    for (let i = 0; i < 3; i++) {
      const x = ((time * (0.02 + i * 0.006) + i * 0.33) % 1.2 - 0.1) * W, y = H * (0.3 + 0.2 * Math.sin(time * 0.1 + i * 2)), f = Math.sin(time * 6 + i) * 2.5;
      c.beginPath(); c.moveTo(x - 6, y - f); c.quadraticCurveTo(x - 3, y - 3, x, y); c.quadraticCurveTo(x + 3, y - 3, x + 6, y - f); c.stroke();
    }
  },

  // 3D 모델 배 (G.Ship3D): 그림이 아직 없으면 false → 예전 코드 그림. who = 배 객체(파손 단계가 오르면 파편이 날아가는 연출용)
  ship3d(c, model, who, x, y, ang, len, time, sail, oars, hk, scars, flash, X) {
    const S = G.Ship3D; if (!S || !S.ready) return false;
    const stage = hk < 0.3 ? 2 : hk < 0.6 ? 1 : 0;
    const cv = S.sprite(model, ang, sail, oars > 0.3 ? Math.floor(time * 6) % 4 : -1, stage); if (!cv) return false;
    if (who && X) { // 파손 단계가 오를 때: 돛 조각·판자·돛대가 날아감
      if (who._st == null) who._st = stage;
      if (stage > who._st) X.fx.push({ type: 'debris', x, y, t: 0, life: 1.6, big: stage === 2, sz: len, seed: Math.random() * 99 });
      who._st = stage;
    }
    // 물살: 움직일 때 뒤로 V자 거품
    const ca = Math.cos(ang), sa = Math.sin(ang);
    c.strokeStyle = 'rgba(235,248,255,.35)'; c.lineWidth = 1.5;
    for (let i = 1; i <= 3; i++) { const d = len * (0.35 + i * 0.18), sp = len * 0.08 * i, bx = x - ca * d, by = y - sa * d * 0.5; c.beginPath(); c.moveTo(bx - sa * sp, by + ca * sp * 0.5); c.lineTo(bx + sa * sp, by - ca * sp * 0.5); c.stroke(); }
    G.Art.ship(c, model, x, y, ang, len, time, { cv, scars, hpK: hk, flash });
    return true;
  },

  legTime(seconds) {
    const sec = Math.max(0, Math.ceil(seconds));
    return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  },

  voyageLeg(s) {
    const V = s.voyage;
    if (!V.sailing) return { from: G.Sim.dockPort(s), to: null, progress: 0, seconds: 0 };
    if (s.settings.manual) {
      const seconds = (V.path.days - V.prog) / (G.State.derived(s).daysPerSec * (V.wind || 1)) + (V.pirateDelay || 0);
      return { from: V.path.nodes[0], to: G.Sim.nextStop(s), progress: V.prog / V.path.days, seconds: Math.max(0, seconds) };
    }
    const pos = G.Sim.shipPos(s), nodes = V.path.nodes;
    const world = this.world();
    let days = 0, elapsed = 0, nearest = Infinity;
    for (let i = 1; i < nodes.length; i++) {
      const from = nodes[i - 1], to = nodes[i], lane = G.Routes.lane(from, to);
      if (!lane) continue;
      const fx = G.Routes.seasonFx(lane, from, to);
      const legDays = lane.days / (fx ? fx.mul : 1);
      const pts = lane.pts, forward = lane.a === from;
      let length = 0, nearestAlong = 0, laneDistance = Infinity;
      for (let j = 1; j < pts.length; j++) {
        const a = pts[forward ? j - 1 : pts.length - j], b = pts[forward ? j : pts.length - 1 - j];
        const dx = (b.x - a.x) * world.W, dy = (b.y - a.y) * world.H, segment = Math.hypot(dx, dy);
        if (!segment) continue;
        const px = (pos.x - a.x) * world.W, py = (pos.y - a.y) * world.H;
        const k = Math.max(0, Math.min(1, (px * dx + py * dy) / (segment * segment)));
        const distance = Math.hypot(px - dx * k, py - dy * k);
        if (distance < laneDistance) { laneDistance = distance; nearestAlong = length + k * segment; }
        length += segment;
      }
      if (laneDistance < nearest) { nearest = laneDistance; elapsed = days + legDays * nearestAlong / length; }
      days += legDays;
    }
    const seconds = (days - elapsed) / G.State.derived(s).daysPerSec + (V.pirateDelay || 0);
    return { from: nodes[0], to: G.Sim.nextStop(s), progress: days ? elapsed / days : 0, seconds: Math.max(0, seconds) };
  },

  drawSail(c, s, view, time) {
    const W = this.w, H = this.h, horizon = H / 3;
    const V = s.voyage, sailing = V.sailing, moving = sailing && !V.pirate && !(V.pirateDelay > 0);
    const leg = view.leg || this.voyageLeg(s);
    const D = G.DATA.portById, season = G.Trade.season();
    const skyColors = ['#72b5d8', '#509fcf', '#7da9ca', '#829bb8'];
    const sky = c.createLinearGradient(0, 0, 0, horizon);
    sky.addColorStop(0, skyColors[G.BAL.season.list.indexOf(season)] || skyColors[G.Trade.seasonIdx() % skyColors.length]);
    sky.addColorStop(1, '#e6edf0');
    c.fillStyle = sky; c.fillRect(0, 0, W, horizon);
    const sea = c.createLinearGradient(0, horizon, 0, H);
    sea.addColorStop(0, '#438fac'); sea.addColorStop(1, '#155478');
    c.fillStyle = sea; c.fillRect(0, horizon, W, H - horizon);
    c.fillStyle = '#b4dce5'; c.fillRect(0, horizon, W, 1);

    const width = W + 80;
    const ang = -Math.PI / 8;
    const flow = (leg.seconds * 28) % width;
    c.strokeStyle = 'rgba(220,248,255,.23)'; c.lineWidth = 1;
    c.beginPath();
    for (let i = 0; i < 28; i++) {
      const depth = (i % 7 + 1) / 8;
      const x = (i * 83 + flow * depth) % width - 40, y = horizon + (H - horizon) * depth;
      c.moveTo(x, y); c.quadraticCurveTo(x + 11, y - 3 * depth, x + 13 + depth * 29, y);
    }
    c.stroke();

    const arrival = Math.max(0, Math.min(1, (leg.progress - 0.8) / 0.2));
    const port = D[sailing ? leg.to : leg.from];
    if (port && (!sailing || arrival > 0)) {
      const unit = Math.min(W * 0.024, H * 0.034) * (sailing ? 0.3 + 0.7 * arrival : 1);
      const x = W * 0.76;
      c.fillStyle = '#425e6a';
      c.fillRect(x - unit * 5, horizon, unit * 10, unit * 0.55);
      c.fillRect(x + unit * 2.5, horizon, unit * 0.5, unit * 1.2);
      for (let i = 0; i < 5; i++) {
        const height = unit * (1 + (i * 2 % 3) * 0.5);
        c.fillRect(x + (i * 1.65 - 3.8) * unit, horizon - height, unit * 1.3, height);
      }
      this.text(c, port.name, x, horizon - unit * 2 - 9, '#fff', 13, 'center', true);
    }

    const x = W / 2, y = H * 0.65, size = Math.min(W * 0.33, H * 0.43, 155);
    const bob = Math.sin(time * 2.2) * 2;
    if (moving) {
      c.strokeStyle = 'rgba(245,252,255,.7)'; c.lineWidth = 2;
      c.beginPath();
      c.moveTo(x - size * 0.28, y + 4);
      c.quadraticCurveTo(x - size * 0.68, y + 7, x - size * 0.95, y + size * 0.32);
      c.moveTo(x - size * 0.28, y + 4);
      c.quadraticCurveTo(x - size * 0.66, y + 18, x - size, y + size * 0.12);
      c.stroke();
    }
    const art = G.Art, sprites = G.Ship3D;
    const model = 'ship-medium', sprite = sprites && sprites.ready && sprites.sprite(model, ang, sailing ? 1 : 0, -1, 0);
    if (sprite) art.ship(c, model, x, y + bob, ang, size, time, { cv: sprite });
    else if (art && art.spriteShips) art.ship(c, 'gal007', x, y + bob, ang, size, time, {});
    else {
      const look = this.myLook(s);
      this.ship(c, 'sail', x, y, ang, size * 0.32, look.hull, look.sail, time, { ...look, noWake: true, spd: 0, sails: sailing ? 1 : 0 });
    }

    if (!s.settings.manual && sailing && D[leg.from] && D[leg.to]) {
      const left = W * 0.17, right = W * 0.83, barY = H - 25;
      c.fillStyle = 'rgba(7,30,47,.75)'; c.fillRect(left, barY - 1, right - left, 3);
      c.fillStyle = '#ffd27a'; c.fillRect(left, barY - 1, (right - left) * leg.progress, 3);
      this.text(c, D[leg.from].name, left, barY - 14, '#fff', 11);
      this.text(c, D[leg.to].name, right, barY - 14, '#fff', 11);
      this.text(c, '⛵', left + (right - left) * leg.progress, barY, '#fff', 14);
      this.text(c, `남은 시간 ${this.legTime(leg.seconds)}`, W / 2, H - 8, '#fff', 11);
    }
    this.bubble(c, view.say, 3.2, true);
  },

  drawMap(c, s, view, time) {
    const W = this.w, H = this.h, D = G.DATA;
    this.sea(c, W, H, time); // 바다·해안·섬·구름·갈매기 (2026-12-09 사용자: 네모 타일 말고 진짜 바다처럼)
    // 낮과 밤: 기기 시계 기준 (해 질 녘 주황빛 → 밤엔 푸르게 어둡고 항구에 불빛)
    const hr = new Date().getHours() + new Date().getMinutes() / 60;
    const night = hr < 5 || hr >= 20 ? 1 : hr < 7 ? (7 - hr) / 2 : hr >= 18 ? (hr - 18) / 2 : 0;
    const dusk = hr >= 16.5 && hr < 19.5 ? 1 - Math.abs(hr - 18) / 1.5 : hr >= 5 && hr < 7 ? 0.5 - Math.abs(hr - 6) / 2 : 0;
    if (dusk > 0) { c.fillStyle = `rgba(255,140,60,${0.14 * dusk})`; c.fillRect(0, 0, W, H); }
    if (night > 0) {
      c.fillStyle = `rgba(6,10,40,${0.38 * night})`; c.fillRect(0, 0, W, H);
      for (const p of D.ports) {
        const q = this.mapXY(p), fl = 0.85 + 0.15 * Math.sin(time * 3 + p.x);
        const lg = c.createRadialGradient(q.x, q.y, 0, q.x, q.y, 26);
        lg.addColorStop(0, `rgba(255,210,120,${0.5 * night * fl})`); lg.addColorStop(1, 'rgba(255,210,120,0)');
        c.fillStyle = lg; c.fillRect(q.x - 26, q.y - 26, 52, 52);
      }
    }

    const route = view.edit || s.voyage.route;
    const onRoute = {};
    if (s.settings.manual) {
      const V = s.voyage, from = G.Sim.dockPort(s), to = view.selected;
      const paths = V.sailing ? [V.path] : G.DATA.portById[to]
        ? (V.manualVia && to !== V.manualVia ? [G.Routes.path(from, V.manualVia), G.Routes.path(V.manualVia, to)] : [G.Routes.path(from, to)])
        : [];
      if (paths.every(Boolean)) for (const path of paths) {
        for (const lane of G.Routes.pathLanes(path)) onRoute[G.Routes.laneKey(lane)] = true;
      }
    } else for (let i = 0; i < route.length && route.length >= 2; i++) {
      if (view.edit && i === route.length - 1) break; // 편집 중엔 닫는 구간은 점선 미리보기만
      const p = G.Routes.path(route[i], route[(i + 1) % route.length]);
      if (p) for (let j = 1; j < p.nodes.length; j++) onRoute[[p.nodes[j - 1], p.nodes[j]].sort().join('|')] = true;
    }
    // 항로 선
    const threatColors = [null, '#ffe878', '#ff9a4d', '#ff625d'];
    for (const l of D.lanes) {
      const open = G.Routes.isOpen(l.a) && G.Routes.isOpen(l.b), P = l.pts.map(n => this.mapXY(n));
      const key = G.Routes.laneKey(l), on = onRoute[key], t = G.Routes.threat(l, s);
      const cleared = s.clear && s.clear[key] > 0;
      c.setLineDash(on ? [10, 7] : [4, 7]); c.lineDashOffset = on ? -time * 18 : 0;
      c.strokeStyle = threatColors[t] || (on ? '#ffd27a' : open ? 'rgba(255,255,255,.35)' : 'rgba(255,255,255,.12)');
      c.lineWidth = on ? 3 : 2;
      c.save();
      if (!open && t) c.globalAlpha *= 0.35;
      c.beginPath(); P.forEach((q, i) => i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y)); c.stroke();
      c.restore();
      const k = Math.floor((P.length - 1) / 2);
      const m = P.length % 2 ? P[k] : { x: (P[k].x + P[k + 1].x) / 2, y: (P[k].y + P[k + 1].y) / 2 };
      if (cleared) {
        c.fillStyle = '#76e79c'; c.beginPath(); c.arc(m.x, m.y, 3.5, 0, Math.PI * 2); c.fill();
      }
      if (open && this.cam.z > 0.4) {
        const fa = G.Routes.seasonFx(l, l.a, l.b), fb = G.Routes.seasonFx(l, l.b, l.a);
        const pct = fa ? (fa.mul > 1 ? '+' : '') + Math.round((fa.mul - 1) * 100) + '%' : '';
        const dir = fa && fb && fb.mul !== fa.mul ? (D.portById[l.a].lon > D.portById[l.b].lon ? '←' : '→') : '';
        const label = l.days + '일' + (t ? ' ' + '☠'.repeat(t) : '') + (fa ? ' ' + fa.icon + dir + pct : '');
        this.text(c, label, m.x, m.y - 9, threatColors[t] || (fa ? '#bfe3ff' : 'rgba(255,255,255,.6)'), 10);
      }
    }
    // 위험 해역 연결(빨간 점선)
    for (const z of D.zones) {
      const q = this.mapXY(z);
      c.setLineDash([3, 6]); c.lineDashOffset = 0; c.strokeStyle = 'rgba(255,90,70,.55)'; c.lineWidth = 2;
      for (const pid of z.links) { const a = this.mapXY(D.portById[pid]); c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(q.x, q.y); c.stroke(); }
    }
    c.setLineDash([]);

    // 위험 해역 노드
    for (const z of D.zones) {
      const q = this.mapXY(z), pulse = (time % 1.6) / 1.6;
      c.fillStyle = 'rgba(120,20,30,.35)'; c.beginPath(); c.arc(q.x, q.y, 34, 0, Math.PI * 2); c.fill();
      c.strokeStyle = `rgba(255,90,70,${1 - pulse})`; c.lineWidth = 2; c.beginPath(); c.arc(q.x, q.y, 16 + pulse * 22, 0, Math.PI * 2); c.stroke();
      c.fillStyle = '#7a1d24'; c.beginPath(); c.arc(q.x, q.y, 15, 0, Math.PI * 2); c.fill();
      c.strokeStyle = view.selected === z.id ? '#ffd27a' : '#ff7a66'; c.lineWidth = 2; c.stroke();
      this.text(c, '☠', q.x, q.y + 1, '#fff', 15);
      this.text(c, z.name, q.x, q.y + 28, '#ffb3a6', 12, 'center', true);
      this.text(c, s.firstClear[z.id] ? '돌파 완료 · 탭해서 원정' : '탭해서 원정', q.x, q.y + 43, 'rgba(255,200,190,.8)', 10);
    }

    const ART = G.Art && G.Art.ready;
    // 항구 노드
    for (const p of D.ports) {
      const q = this.mapXY(p);
      if (q.x < -60 || q.x > W + 60 || q.y < -60 || q.y > H + 60) continue; // 화면 밖
      if (!G.Routes.isOpen(p.id)) { // 잠긴 항구: 흐리게 + 열리는 조건
        c.globalAlpha = 0.45; if (ART) G.Art.spr(c, 'gal001_5', q.x, q.y + 12, 0.3); c.globalAlpha = 1;
        this.text(c, '🔒 ' + p.name, q.x, q.y - 19, 'rgba(255,255,255,.75)', 12, 'center', true);
        continue;
      }
      if (ART) { // 항구 = 포대 달린 항구 건물
        if (view.selected === p.id) { c.strokeStyle = '#ffd27a'; c.lineWidth = 3; c.beginPath(); c.ellipse(q.x, q.y + 6, 20, 10, 0, 0, Math.PI * 2); c.stroke(); }
        G.Art.spr(c, 'gal001_5', q.x, q.y + 12, 0.36);
      } else {
      c.fillStyle = '#f2e6c4'; c.beginPath(); c.arc(q.x, q.y, 10, 0, Math.PI * 2); c.fill();
      c.lineWidth = 3; c.strokeStyle = view.selected === p.id ? '#ffd27a' : '#6b4f2a'; c.stroke();
      }
      const cheap = D.goods.filter(g => G.Trade.tag(p.id, g.id) === 'cheap').map(g => g.icon).join('');
      this.text(c, p.name + (s.contract?.port === p.id ? ' 📦' : '') + (cheap ? ' ' + cheap : ''), q.x, q.y - 21, '#fff', 13, 'center', true);
      const fl = G.Trade.friendLv(s, p.id);
      if (fl) this.text(c, '★'.repeat(fl), q.x, q.y - 34, '#9fe8c0', 9, 'center', true);
      // 수요 포화: 이 항구에서 값이 많이 떨어진 품목은 이름 아래 작게 (예: 🧵↓62%) → 항로를 바꿀 때라는 신호
      const sat = D.goods.filter(g => G.Trade.demand(s, p.id, g.id) < 0.8).map(g => `${g.icon}↓${Math.round(G.Trade.demand(s, p.id, g.id) * 100)}%`).join(' ');
      if (sat) this.text(c, sat, q.x, q.y + 19, '#ff9a8a', 10, 'center', true);
      const nw = s.news && s.news.port === p.id ? s.news : null; // 소문: 금빛 고리 + 품목↑
      if (nw) {
        const pu = (time % 1.2) / 1.2;
        c.strokeStyle = `rgba(255,210,122,${1 - pu})`; c.lineWidth = 2; c.beginPath(); c.arc(q.x, q.y, 12 + pu * 14, 0, Math.PI * 2); c.stroke();
        this.text(c, `📜${D.goodById[nw.good].icon}×${nw.mul}`, q.x, q.y + (sat ? 32 : 19), '#ffd27a', 11, 'center', true); // 이름 아래 (왼쪽 끝 항구에서 잘리지 않게)
      }
      const ct = s.contract && s.contract.port === p.id ? s.contract : null; // 받은 계약의 배달 항구: 오른쪽 위에 📜 남은 수량
      if (ct) this.text(c, `📜${D.goodById[ct.good].icon}${ct.need - ct.got}`, q.x + 22, q.y - 8, '#ffe08a', 10, 'left', true);
      if (view.edit) {
        const idx = []; view.edit.forEach((id, i) => { if (id === p.id) idx.push(i + 1); });
        if (idx.length) { c.fillStyle = '#ffd27a'; c.beginPath(); c.arc(q.x + 14, q.y + 12, 9, 0, Math.PI * 2); c.fill(); this.text(c, idx.join(','), q.x + 14, q.y + 12, '#000', 10, 'center', true); }
      }
    }

    { const se = G.Trade.season(), w = se.wind ? (se.wind < 0 ? ' ↑남풍' : ' ↓북풍') : ''; this.text(c, `${se.icon} ${se.name}${w}`, W - 10, 23, '#cfe6ff', 11, 'right', true); } // 계절
    // 배
    if (!view.edit) {
      const sp = G.Sim.shipPos(s), q = this.mapXY(sp);
      const bob = Math.sin(time * 2.2) * (sp.docked ? 1.5 : 0.8);
      // 0~1 좌표의 진행 방향을 화면 비율에 맞춰 변환
      const Wd = this.world(), ang = sp.docked ? -Math.PI / 2 : Math.atan2(Math.sin(sp.ang) * Wd.H, Math.cos(sp.ang) * Wd.W);
      // 정박 위치(+20,+8)로 순간이동하면 항적이 자동으로 끊김. 정박 중엔 속력 0, 항해 중엔 일정 속력
      const lk = this.myLook(s);
      if (this.ship3d(c, 'ship-medium', null, q.x + (sp.docked ? 22 : 0), q.y + (sp.docked ? 10 : 0), sp.docked ? Math.PI * 0.75 : ang, (13 + lk.grow * 0.7) * 2.2, time, sp.docked ? 0 : 1, 0, 1, null, false, null)) { /* 3D 배 */ } else
      if (ART && G.Art.spriteShips) G.Art.ship(c, 'gal007', q.x + (sp.docked ? 24 : 0), q.y + (sp.docked ? 14 : 0), sp.docked ? Math.PI : ang, (13 + lk.grow * 0.7) * 2.3, time, {}); else
      this.ship(c, 'map', q.x + (sp.docked ? 20 : 0), q.y + bob + (sp.docked ? 8 : 0), ang, 13 + lk.grow * 0.7, lk.hull, lk.sail, time,
        Object.assign({}, lk, { spd: sp.docked ? 0 : 0.75, noWake: sp.docked, sails: sp.docked ? 0 : 1, oars: 0 }));
      if (s.voyage.cargo && !sp.docked) this.text(c, G.DATA.goodById[s.voyage.cargo.good].icon, q.x + 14, q.y - 14, '#fff', 12);
    }

    // 떠다니는 화물 (탭하면 줍기)
    if (view.flot && !view.edit) {
      const f = view.flot, q = this.mapXY(f), a = Math.min(1, f.t / 0.6, (f.life - f.t) / 2);
      const bob = Math.sin(time * 2.4) * 2.5, rk = Math.sin(time * 1.7) * 0.18;
      c.globalAlpha = Math.max(0, a);
      c.strokeStyle = `rgba(255,255,255,${0.35 + 0.25 * Math.sin(time * 4)})`; c.lineWidth = 1.5;
      c.beginPath(); c.ellipse(q.x, q.y + 7 + bob * 0.3, 15 + Math.sin(time * 2) * 2, 5, 0, 0, Math.PI * 2); c.stroke();
      c.save(); c.translate(q.x, q.y + bob); c.rotate(rk);
      c.fillStyle = "#8a5a2b"; c.fillRect(-9, -8, 18, 14);
      c.strokeStyle = "#5a3818"; c.lineWidth = 2; c.strokeRect(-9, -8, 18, 14);
      c.beginPath(); c.moveTo(-9, -1); c.lineTo(9, -1); c.stroke();
      c.fillStyle = "#e0b030"; c.fillRect(-2, -3, 4, 4);
      c.restore();
      const sp = (time * 1.3) % 1; // 반짝임
      c.fillStyle = `rgba(255,240,180,${1 - sp})`; this.text(c, "✦", q.x + 11, q.y - 12 - sp * 6, `rgba(255,240,180,${1 - sp})`, 11);
      c.globalAlpha = 1;
    }

    this.bubble(c, view.say, 3.2, true);

    // 떠오르는 글자 (정산·현상금)
    for (const f of view.fx) {
      if (f.t < 0) continue; // 지연 시작
      const q = this.mapXY(f), k = f.t / f.life;
      c.globalAlpha = 1 - k * k;
      this.text(c, f.text, q.x, q.y - 30 + (f.dy || 0) - k * 26, f.color, 13, 'center', true);
      c.globalAlpha = 1;
    }

  },

  // ───────────────────────── 원정 화면 ─────────────────────────
  drawExp(c, s, view, time) {
    const X0 = s.exp; if (X0) { const dt = Math.min(0.1, Math.max(0, time - (X0._camT == null ? time : X0._camT))); X0._camT = time; if (!view.paused) this.followCam(X0, dt); }
    const X = s.exp, P = X.p, E = G.BAL.exp, f = this.arenaFit(X), Wd = X.wind;
    c.fillStyle = '#05101a'; c.fillRect(0, 0, this.w, this.h);
    c.save();
    if (X.shake > 0) { const a = X.shake * 14; c.translate(Math.sin(time * 97) * a, Math.cos(time * 83) * a * 0.7); } // 피격 화면 흔들림
    for (const m of X.fx) if (m.type === 'muzzle' && !m.enemy && m.t < 0.12) { const a = (1 - m.t / 0.12) * 2.5; c.translate(-Math.cos(m.ang) * a, -Math.sin(m.ang) * a); break; } // 포격 반동
    c.translate(f.ox, f.oy); c.scale(f.sc, f.sc);
    c.beginPath(); c.rect(0, 0, X.W, X.H); c.clip();
    // 위험도가 높을수록 바다가 어둡고 잿빛으로 (위험도 7+는 비)
    const dk = Math.max(0, Math.min(1, ((X.lv || 1) - 1) / 9));
    const lerp = (a, b) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * dk)).join(',')})`;
    const g = c.createLinearGradient(0, 0, 0, X.H); g.addColorStop(0, lerp([11, 44, 68], [20, 24, 34])); g.addColorStop(1, lerp([22, 80, 109], [42, 52, 66]));
    c.fillStyle = g; c.fillRect(0, 0, X.W, X.H);
    // 잔물결: 바람 방향으로 흘러감
    const wx = Math.cos(Wd.ang), wy = Math.sin(Wd.ang);
    c.strokeStyle = 'rgba(255,255,255,.07)'; c.lineWidth = 1.5;
    c.beginPath();
    for (let y = 0; y < X.H + 40; y += 34) for (let x = (y / 34 % 2) * 25; x < X.W + 50; x += 50) {
      const ox = ((x + wx * time * 14) % (X.W + 50) + X.W + 50) % (X.W + 50) - 25, oy = ((y + wy * time * 14) % (X.H + 40) + X.H + 40) % (X.H + 40) - 20;
      c.moveTo(ox - 6, oy); c.quadraticCurveTo(ox, oy - 4, ox + 6, oy);
    }
    c.stroke();
    if ((X.lv || 1) >= 7) { // 빗줄기: 바람 쪽으로 기울어 떨어짐
      c.strokeStyle = `rgba(200,215,235,${0.08 + 0.04 * (X.lv - 7)})`; c.lineWidth = 1;
      c.beginPath();
      for (let i = 0; i < 70; i++) {
        const mw = X.W + 40, rx = (((i * 97.3 + time * wx * 140) % mw) + mw) % mw - 20, ry = ((i * 53.7 + time * 520) % (X.H + 40)) - 20;
        c.moveTo(rx, ry); c.lineTo(rx + wx * 6, ry + 12);
      }
      c.stroke();
    }
    // 바람 줄기: 바람 방향으로 빠르게 지나가는 흰 선
    c.strokeStyle = 'rgba(220,240,255,.16)'; c.lineWidth = 1.2;
    c.beginPath();
    for (let i = 0; i < 14; i++) {
      const sx = (i * 97.3) % X.W, sy = (i * 151.7) % X.H, k = (time * 0.35 + i * 0.137) % 1, L = 260;
      const px = ((sx + wx * k * L) % X.W + X.W) % X.W, py = ((sy + wy * k * L) % X.H + X.H) % X.H;
      c.moveTo(px, py); c.lineTo(px - wx * 18, py - wy * 18);
    }
    c.stroke();

    // 해류
    for (const cu of X.currents) {
      c.fillStyle = 'rgba(120,220,255,.10)'; c.fillRect(cu.x, cu.y, cu.w, cu.h);
      c.strokeStyle = 'rgba(160,235,255,.45)'; c.lineWidth = 2;
      const dir = Math.sign(cu.vx) || 1, off = (time * cu.vx) % 40;
      c.beginPath();
      for (let x = cu.x - 40 + off; x < cu.x + cu.w; x += 40) {
        const y = cu.y + cu.h / 2;
        c.moveTo(x, y); c.lineTo(x + 12 * dir, y); c.lineTo(x + 7 * dir, y - 4); c.moveTo(x + 12 * dir, y); c.lineTo(x + 7 * dir, y + 4);
      }
      c.stroke();
    }
    // 너울(파도) 구역: 바람 방향으로 밀려가는 큰 물마루
    for (const sw of X.swells) {
      c.fillStyle = 'rgba(200,235,255,.06)'; c.beginPath(); c.arc(sw.x, sw.y, sw.r, 0, Math.PI * 2); c.fill();
      c.save(); c.beginPath(); c.arc(sw.x, sw.y, sw.r, 0, Math.PI * 2); c.clip();
      c.strokeStyle = 'rgba(230,248,255,.32)'; c.lineWidth = 2.2;
      const px = -wy, py = wx;
      c.beginPath();
      for (let j = -3; j <= 3; j++) {
        const d = ((j * 18 + time * 22) % 126 + 126) % 126 - 63, cx = sw.x + wx * d, cy = sw.y + wy * d;
        c.moveTo(cx - px * sw.r, cy - py * sw.r);
        c.quadraticCurveTo(cx + wx * 8, cy + wy * 8, cx + px * sw.r, cy + py * sw.r);
      }
      c.stroke(); c.restore();
    }
    // 연안(섬)·암초: 바닥 + 솟은 윗면(쿼터뷰)
    for (const r of X.reefs) {
      const foam = 4 + Math.sin(time * 2 + r.x) * 1.5;
      c.fillStyle = 'rgba(255,255,255,.18)'; c.beginPath(); c.ellipse(r.x, r.y, r.r + foam, (r.r + foam) * 0.92, 0, 0, Math.PI * 2); c.fill();
      if (r.land) {
        c.fillStyle = '#c8b27a'; c.beginPath(); c.ellipse(r.x, r.y, r.r, r.r * 0.92, 0, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#6d8a4a'; c.beginPath(); c.ellipse(r.x, r.y - r.r * 0.12, r.r * 0.82, r.r * 0.72, 0, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#86a55a'; c.beginPath(); c.ellipse(r.x - r.r * 0.12, r.y - r.r * 0.24, r.r * 0.5, r.r * 0.42, 0, 0, Math.PI * 2); c.fill();
      } else {
        c.fillStyle = '#3f3a33'; c.beginPath(); c.ellipse(r.x, r.y, r.r, r.r * 0.9, 0, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#6b6255'; c.beginPath(); c.ellipse(r.x - r.r * 0.1, r.y - r.r * 0.28, r.r * 0.78, r.r * 0.6, 0, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#8a8071'; c.beginPath(); c.ellipse(r.x - r.r * 0.3, r.y - r.r * 0.42, r.r * 0.32, r.r * 0.22, 0, 0, Math.PI * 2); c.fill();
      }
    }

    // 내 배 현측 조준각 (좌·우). 장전 완료 = 금색 테두리, 장전 중 = 진행만큼 호
    const C = E.cannon, half = C.halfArcDeg * Math.PI / 180;
    for (const sd of [-1, 1]) {
      const sa = P.ang + sd * Math.PI / 2, cd = sd < 0 ? P.cdL : P.cdR, ready = cd <= 0, prog = 1 - cd / P.reload;
      c.fillStyle = ready ? 'rgba(255,210,122,.07)' : 'rgba(255,255,255,.03)';
      c.beginPath(); c.moveTo(P.x, P.y); c.arc(P.x, P.y, C.range, sa - half, sa + half); c.closePath(); c.fill();
      c.strokeStyle = ready ? 'rgba(255,210,122,.45)' : 'rgba(255,255,255,.25)'; c.lineWidth = 1.5;
      c.beginPath(); c.arc(P.x, P.y, C.range, sa - half, sa - half + 2 * half * (ready ? 1 : prog)); c.stroke();
    }

    // 적 포탄 낙하 예고: 궤적 점선 + 낙하 원(차오를수록 곧 떨어짐)
    for (const b of X.balls) {
      if (b.own !== 'e') continue;
      const k = b.t / b.T;
      c.setLineDash([4, 6]); c.strokeStyle = 'rgba(255,120,90,.25)'; c.lineWidth = 1;
      c.beginPath(); c.moveTo(b.x0, b.y0); c.lineTo(b.tx, b.ty); c.stroke(); c.setLineDash([]);
      c.fillStyle = `rgba(255,60,40,${0.1 + 0.2 * k})`; c.beginPath(); c.arc(b.tx, b.ty, b.r, 0, Math.PI * 2); c.fill();
      c.fillStyle = `rgba(255,70,50,${0.25 + 0.35 * k})`; c.beginPath(); c.arc(b.tx, b.ty, b.r * k, 0, Math.PI * 2); c.fill();
      c.strokeStyle = `rgba(255,90,60,${0.6 + 0.4 * k})`; c.lineWidth = 2; c.beginPath(); c.arc(b.tx, b.ty, b.r, 0, Math.PI * 2); c.stroke();
    }

    // 배들: 화면 위쪽(먼 쪽)부터 그려 겹침 순서를 맞춤
    // 떠다니는 보급 통 (배로 지나가면 줍기)
    for (const b of X.barrels || []) {
      const life = G.BAL.exp.barrel.life, a = Math.min(1, b.t / 0.5, (life - b.t) / 1.5), bob = Math.sin(time * 2.6 + b.x) * 1.5;
      c.globalAlpha = Math.max(0, a);
      c.strokeStyle = `rgba(255,255,255,${0.3 + 0.2 * Math.sin(time * 4 + b.y)})`; c.lineWidth = 1.2;
      c.beginPath(); c.ellipse(b.x, b.y + 4, 11, 4, 0, 0, Math.PI * 2); c.stroke();
      c.fillStyle = '#9a6630'; c.beginPath(); c.ellipse(b.x, b.y + bob, 6, 7.5, 0, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#4a2e12'; c.lineWidth = 1.5;
      c.beginPath(); c.moveTo(b.x - 6, b.y + bob - 3); c.lineTo(b.x + 6, b.y + bob - 3); c.moveTo(b.x - 6, b.y + bob + 3); c.lineTo(b.x + 6, b.y + bob + 3); c.stroke();
      const sp = (time * 1.2 + b.x * 0.01) % 1;
      this.text(c, '✦', b.x + 8, b.y + bob - 9 - sp * 5, `rgba(255,240,180,${1 - sp})`, 9);
      c.globalAlpha = 1;
    }
    const ships = X.enemies.map(e => ({ y: e.y, e })); ships.push({ y: P.y, me: true }); ships.sort((a, b) => a.y - b.y);
    for (const it of ships) {
      if (it.me) {
        if (P.sailK > 0.9 && P.eff >= 1.2) { // 순풍 가속: 배 주위로 바람 줄기가 앞질러 감
          const wx = Math.cos(P.ang), wy = Math.sin(P.ang), k = Math.min(1, (P.eff - 1.2) / 0.2 + 0.4);
          c.strokeStyle = `rgba(220,245,255,${0.45 * k})`; c.lineWidth = 1.6; c.lineCap = 'round';
          c.beginPath();
          for (let i = 0; i < 5; i++) {
            const ph2 = (time * 1.8 + i * 0.37) % 1, side = (i - 2) * 9, d = -30 + ph2 * 70;
            const px = P.x + wx * d - wy * side, py = P.y + wy * d + wx * side;
            c.moveTo(px, py); c.lineTo(px - wx * 14, py - wy * 14);
          }
          c.stroke(); c.lineCap = 'butt';
        }
        const blink = P.dashT > 0 || (P.hitCd > 0 && Math.floor(time * 20) % 2 === 0);
        c.globalAlpha = blink ? 0.55 : 1;
        const lk = this.myLook(s);
        const rl = P.roll || 0, hx = Math.sin(P.ang) * rl * 2.4, hy = -Math.cos(P.ang) * rl * 2.4; // 포 반동: 쏜 반대쪽으로 살짝 밀렸다 돌아옴
        if (G.Art && G.Art.spriteShips) { // 그림 에셋 범선 (흰 돛)
          G.Art.ship(c, 'gal007', P.x + hx, P.y + hy, P.ang, (17 + lk.grow) * 3.8, time, { scars: P.scars, hpK: P.hp / P.maxHp });
          if (P.fixing && Math.floor(time * 3) % 2 === 0) this.text(c, '🔨', P.x + 18, P.y - 46, '#fff', 13, 'center', false);
        } else if (this.ship3d(c, 'ship-large', P, P.x + hx, P.y + hy, P.ang, (17 + lk.grow) * 2.6, time, P.sailK, 1 - P.sailK, P.hp / P.maxHp, P.scars, false, X)) {
          if (P.fixing && Math.floor(time * 3) % 2 === 0) this.text(c, '🔨', P.x + 18, P.y - 46, '#fff', 13, 'center', false);
        } else this.ship(c, 'me', P.x + hx, P.y + hy, P.ang + rl * 0.05, 17 + lk.grow, lk.hull, lk.sail, time,
          Object.assign({}, lk, { ref: P.speed, sails: P.sailK, oars: 1 - P.sailK, wind: Wd.ang, guns: P.guns, swell: P.swell, scars: P.scars, hpK: P.hp / P.maxHp, fixing: P.fixing }));
        // 현측 재장전 게이지: 배 양옆 짧은 막대 (가득 차면 금색 = 그 현이 쏠 준비됨)
        const fx2 = Math.cos(P.ang), fy2 = Math.sin(P.ang);
        for (const sd of [-1, 1]) {
          const k = 1 - Math.min(1, (sd < 0 ? P.cdL : P.cdR) / P.reload), ox = -fy2 * sd * 30, oy = fx2 * sd * 30;
          const x0 = P.x + ox - fx2 * 11, y0 = P.y + oy - fy2 * 11;
          c.lineCap = 'round'; c.lineWidth = 4;
          c.strokeStyle = 'rgba(0,0,0,.45)'; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x0 + fx2 * 22, y0 + fy2 * 22); c.stroke();
          c.strokeStyle = k >= 1 ? '#ffd27a' : 'rgba(255,255,255,.7)'; c.lineWidth = 2.6;
          c.beginPath(); c.moveTo(x0, y0); c.lineTo(x0 + fx2 * 22 * k, y0 + fy2 * 22 * k); c.stroke();
          c.lineCap = 'butt';
        }
        c.globalAlpha = 1;
      } else {
        const e = it.e, big = e.kind === 'flagship';
        if (e.kind === 'raider') { // 돌격선: 돛 없이 노 젓는 낮은 갤리 + 돌진 예고
          if (e.st === 'windup' || e.st === 'charge') {
            const L = e.st === 'windup' ? 150 : 60, k = e.st === 'windup' ? Math.min(1, e.stT / 0.9) : 1;
            c.strokeStyle = `rgba(255,70,50,${0.35 + 0.45 * k})`; c.lineWidth = 3; c.setLineDash([8, 6]);
            c.beginPath(); c.moveTo(e.x, e.y); c.lineTo(e.x + Math.cos(e.ang) * L, e.y + Math.sin(e.ang) * L); c.stroke(); c.setLineDash([]);
            if (e.st === 'windup') this.text(c, '!', e.x, e.y - 26, '#ff5a3c', 20, 'center', true);
          }
          if (G.Art && G.Art.spriteShips) G.Art.ship(c, 'gal028', e.x, e.y, e.ang, 13 * 3.0, time, { scars: e.scars, hpK: e.hp / e.maxHp, flash: e.flash > 0 }); else
          if (!this.ship3d(c, 'boat-row-small', e, e.x, e.y, e.ang, 13 * 2.4, time, 0, 1, e.hp / e.maxHp, e.scars, e.flash > 0, X))
          this.ship(c, 'e' + e.id, e.x, e.y, e.ang, 13, e.flash > 0 ? '#ffffff' : '#3a2418', '#2a2724', time,
            { ref: 60, wind: Wd.ang, guns: 1, masts: 1, sails: 0, oars: 1, oarN: 5, len: 1.15, flag: '#c22', trim: '#c22', scars: e.scars, hpK: e.hp / e.maxHp });
          const bw = e.r * 2, top = e.y - e.r * 2.1;
          c.fillStyle = 'rgba(0,0,0,.6)'; c.fillRect(e.x - bw / 2, top, bw, 4);
          c.fillStyle = '#ff6b5a'; c.fillRect(e.x - bw / 2, top, bw * Math.max(0, e.hp / e.maxHp), 4);
          continue;
        }
        if (G.Art && G.Art.spriteShips) G.Art.ship(c, 'gal003', e.x, e.y, e.ang, (big ? 23 * 3.8 : 14 * 3.4), time, { scars: e.scars, hpK: e.hp / e.maxHp, flash: e.flash > 0 }); else
        if (!this.ship3d(c, big ? 'ship-pirate-large' : 'ship-pirate-small', e, e.x, e.y, e.ang, big ? 23 * 2.9 : 14 * 2.6, time, 1, 0, e.hp / e.maxHp, e.scars, e.flash > 0, X))
        this.ship(c, 'e' + e.id, e.x, e.y, e.ang, big ? 23 : 14, e.flash > 0 ? '#ffffff' : (big ? '#4a1c1c' : '#5a3a26'), big ? '#b52a2a' : '#2a2724', time,
          Object.assign({ ref: 40, wind: Wd.ang, guns: big ? 4 : 2, masts: big ? 3 : 1, flag: '#111', scars: e.scars, hpK: e.hp / e.maxHp },
            big ? { len: 1.2, castle: true, top: true, trim: '#b8902a', pennant: true, lamp: (X.lv || 1) >= 5 } : {})); // 기함: 높은 고물 성채·윗돛·금빛 띠 (위험도 5+ 등불)
        const bw = e.r * 2, top = e.y - e.r * 2.3;
        c.fillStyle = 'rgba(0,0,0,.6)'; c.fillRect(e.x - bw / 2, top, bw, 4);
        c.fillStyle = '#ff6b5a'; c.fillRect(e.x - bw / 2, top, bw * Math.max(0, e.hp / e.maxHp), 4);
      }
    }

    // 돌격선이 현재 뱃머리 방향으로 돌진할 경로를 강조.
    c.save();
    c.setLineDash([8, 5]);
    c.lineWidth = 3;
    for (const e of X.enemies) {
      if (e.kind !== 'raider' || e.st !== 'windup') continue;
      const length = E.raider.ramSpeed * E.raider.ramTime;
      c.strokeStyle = `rgba(255,58,48,${0.8 + 0.2 * Math.cos(e.stT * 20)})`;
      c.beginPath(); c.moveTo(e.x, e.y);
      c.lineTo(e.x + Math.cos(e.ang) * length, e.y + Math.sin(e.ang) * length); c.stroke();
    }
    c.restore();

    // 날아가는 포탄: 지면 그림자 + 포물선 높이
    for (const b of X.balls) {
      const k = Math.min(1, b.t / b.T), gx = b.x0 + (b.tx - b.x0) * k, gy = b.y0 + (b.ty - b.y0) * k;
      const hgt = Math.min(60, Math.hypot(b.tx - b.x0, b.ty - b.y0) * 0.22) * 4 * k * (1 - k);
      c.fillStyle = 'rgba(0,0,0,.3)'; c.beginPath(); c.ellipse(gx, gy, 2.5, 1.6, 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = b.own === 'e' ? '#2a1a14' : '#1d1d1d'; c.beginPath(); c.arc(gx, gy - hgt, 2.6, 0, Math.PI * 2); c.fill();
      c.strokeStyle = b.own === 'e' ? 'rgba(255,120,90,.8)' : 'rgba(255,230,160,.8)'; c.lineWidth = 1; c.stroke();
    }

    // 효과
    for (const fx of X.fx) {
      const k = fx.t / fx.life;
      if (fx.type === 'focus') {
        c.strokeStyle = `rgba(255,210,90,${1 - k})`; c.lineWidth = 3;
        c.beginPath(); c.arc(fx.x, fx.y, 14 + k * 28, 0, Math.PI * 2); c.stroke();
      } else if (fx.type === 'splash') {
        if (fx.hit && G.Art && G.Art.ready) G.Art.boom(c, 'sexp', fx.x, fx.y - 6, 38, k);
        if (fx.hit) { // 폭발 위로 나무 파편·돛 천이 튐
          c.fillStyle = `rgba(255,150,60,${1 - k})`; c.beginPath(); c.arc(fx.x, fx.y, 6 + k * 12, 0, Math.PI * 2); c.fill();
          c.fillStyle = `rgba(120,78,40,${1 - k})`; // 나무 파편
          for (let i = 0; i < 5; i++) {
            const a = i * 1.257 + fx.x * 0.1, d = 4 + k * (14 + i * 3);
            c.save(); c.translate(fx.x + Math.cos(a) * d, fx.y + Math.sin(a) * d - 10 * Math.sin(k * Math.PI)); c.rotate(a + k * 6); if (i === 4) { c.fillStyle = `rgba(239,230,207,${1 - k})`; c.fillRect(-4, -3, 7, 5); } else c.fillRect(-2.5, -1, 5, 2); c.restore(); // 마지막 하나는 찢긴 돛 천
          }
        }
        c.strokeStyle = fx.rock ? `rgba(200,190,170,${1 - k})` : `rgba(235,250,255,${1 - k})`; c.lineWidth = 2;
        c.beginPath(); c.ellipse(fx.x, fx.y, 4 + k * 12, (4 + k * 12) * 0.6, 0, 0, Math.PI * 2); c.stroke();
        if (!fx.hit && !fx.rock) { c.fillStyle = `rgba(235,250,255,${0.8 * (1 - k)})`; c.fillRect(fx.x - 1.5, fx.y - 14 * Math.sin(k * Math.PI), 3, 14 * Math.sin(k * Math.PI)); }
      } else if (fx.type === 'muzzle' && fx.one) { // 한 문씩: 불꽃 + 바깥으로 퍼지며 떠오르는 포연
        const ca = Math.cos(fx.ang), sa = Math.sin(fx.ang);
        if (G.Art && G.Art.ready) { if (fx.t < 0.08) G.Art.boom(c, 'pexp', fx.x + ca * 5, fx.y + sa * 5, 14, fx.t / 0.3); G.Art.puff(c, fx.x + ca * (4 + k * 14), fx.y + sa * (4 + k * 14) - k * 10, 10 + k * 16, k, 0.75 * (1 - k)); continue; }
        if (fx.t < 0.07) { c.fillStyle = `rgba(255,214,120,${1 - fx.t / 0.07})`; c.beginPath(); c.arc(fx.x + ca * 4, fx.y + sa * 4, 4.5, 0, Math.PI * 2); c.fill(); }
        for (let i = 0; i < 3; i++) {
          const d = 3 + k * (10 + i * 6), r = 2.5 + k * (6 + i * 2);
          c.fillStyle = `rgba(225,225,215,${0.6 * (1 - k) * (1 - i * 0.2)})`;
          c.beginPath(); c.arc(fx.x + ca * d, fx.y + sa * d - k * (4 + i * 3), r, 0, Math.PI * 2); c.fill();
        }
      } else if (fx.type === 'muzzle') { // 포연
        c.fillStyle = `rgba(220,220,210,${0.55 * (1 - k)})`;
        const nx = -Math.sin(fx.ang), ny = Math.cos(fx.ang), n = Math.min(fx.n, 5);
        for (let i = 0; i < n; i++) {
          const o = (i - (n - 1) / 2) * 6, d = 4 + k * 10;
          c.beginPath(); c.arc(fx.x + nx * o + Math.cos(fx.ang) * d, fx.y + ny * o + Math.sin(fx.ang) * d - k * 6, 3 + k * 5, 0, Math.PI * 2); c.fill();
        }
      } else if (fx.type === 'debris') { // 돛 조각·판자·돛대가 튀어 올랐다 떨어져 물보라
        let sd = fx.seed; const rnd = () => (sd = (sd * 9301 + 49297) % 233280) / 233280, n = fx.big ? 14 : 8, S = fx.sz / 40;
        for (let i = 0; i < n; i++) {
          const vx = (rnd() - 0.5) * 120 * S, vy = -(60 + rnd() * 90) * S, kind = i === 0 && fx.big ? 2 : rnd() < 0.5 ? 1 : 0, t = fx.t;
          const px = fx.x + vx * t, py = fx.y - 20 * S + vy * t + 160 * S * t * t;
          if (py > fx.y + 6 * S) { if (py < fx.y + 30 * S) { c.strokeStyle = `rgba(235,250,255,${1 - k})`; c.lineWidth = 1.5; c.beginPath(); c.ellipse(px, fx.y + 6 * S, 4 + k * 8, 2 + k * 3, 0, 0, Math.PI * 2); c.stroke(); } continue; }
          c.save(); c.translate(px, py); c.rotate(t * (4 + rnd() * 6) * (rnd() < 0.5 ? -1 : 1)); c.globalAlpha = Math.min(1, 2 - k * 2);
          if (kind === 2) { c.fillStyle = '#6b4424'; c.fillRect(-2 * S, -16 * S, 4 * S, 32 * S); c.fillStyle = '#efe6cf'; c.fillRect(-10 * S, -14 * S, 10 * S, 14 * S); } // 돛대 + 돛
          else if (kind === 1) { c.fillStyle = rnd() < 0.5 ? '#efe6cf' : '#2f2a26'; c.beginPath(); c.moveTo(-5 * S, -4 * S); c.lineTo(6 * S, -2 * S + Math.sin(t * 20) * 2 * S); c.lineTo(3 * S, 5 * S); c.lineTo(-4 * S, 3 * S); c.closePath(); c.fill(); } // 펄럭이는 돛 천
          else { c.fillStyle = '#7a5030'; c.fillRect(-6 * S, -1.5 * S, 12 * S, 3 * S); } // 판자
          c.restore();
        }
        c.globalAlpha = 1;
      } else if (fx.type === 'pickup') {
        this.text(c, fx.text, fx.x, fx.y - 10 - k * 22, `rgba(255,233,168,${1 - k * k})`, 12, 'center', true);
        c.strokeStyle = `rgba(255,233,168,${1 - k})`; c.lineWidth = 2; c.beginPath(); c.arc(fx.x, fx.y, 8 + k * 14, 0, Math.PI * 2); c.stroke();
      } else if (fx.type === 'sink') {
        if (G.Art && G.Art.ready) G.Art.boom(c, 'sexp', fx.x, fx.y - 10, fx.big ? 90 : 55, Math.min(1, k * 1.6));
        c.fillStyle = `rgba(255,150,60,${1 - k})`; c.beginPath(); c.arc(fx.x, fx.y, (fx.big ? 30 : 16) * (0.5 + k), 0, Math.PI * 2); c.fill();
        if (fx.gold > 0) {
          this.text(c, '+' + fx.gold, fx.x, fx.y - 18 - k * 20, '#ffd27a', 12, 'center', true);
          // 노획 금화가 내 배로 빨려 들어옴
          const n = fx.big ? 9 : 5;
          for (let i = 0; i < n; i++) {
            const kk = Math.max(0, Math.min(1, (k - 0.12 - i * 0.03) / 0.7)); if (kk <= 0 || kk >= 1) continue;
            const e = kk * kk * (3 - 2 * kk), a = i * 2.4 + fx.x, sp = (fx.big ? 34 : 22) * Math.sin(kk * Math.PI);
            const cx = fx.x + (P.x - fx.x) * e + Math.cos(a) * sp, cy = fx.y + (P.y - fx.y) * e + Math.sin(a) * sp;
            c.fillStyle = '#ffd24a'; c.beginPath(); c.arc(cx, cy, 3, 0, Math.PI * 2); c.fill();
            c.strokeStyle = '#a8761a'; c.lineWidth = 1; c.stroke();
          }
        }
      }
      else if (fx.type === 'hit' || fx.type === 'bump') { c.strokeStyle = `rgba(255,80,60,${1 - k})`; c.lineWidth = 3; c.beginPath(); c.arc(fx.x, fx.y, 14 + k * 16, 0, Math.PI * 2); c.stroke(); }
      else if (fx.type === 'dmg') { // 피해 숫자 (내 배가 맞으면 빨강)
        const sz = fx.mine ? 13 : Math.min(18, 10 + fx.n / 25);
        this.text(c, (fx.mine ? '−' : '') + fx.n, fx.x, fx.y - k * 18, fx.mine ? `rgba(255,110,90,${1 - k * 0.6})` : `rgba(255,240,200,${1 - k * 0.6})`, sz, 'center', true);
      }
      else if (fx.type === 'heal') this.text(c, '🔨+' + fx.n, fx.x, fx.y - k * 18, `rgba(130,255,150,${1 - k * 0.6})`, 12, 'center', true);
      else if (fx.type === 'dash') { c.strokeStyle = `rgba(160,235,255,${1 - k})`; c.lineWidth = 2; c.beginPath(); c.arc(fx.x, fx.y, 10 + k * 24, 0, Math.PI * 2); c.stroke(); }
    }
    if (X.fog) { // 안개: 내 배 주변만 맑음 (붉은 낙하 원은 흐리게라도 보이게 0.55까지만)
      const cl = E.fog.clear, fg = c.createRadialGradient(P.x, P.y, cl * 0.55, P.x, P.y, cl * 1.6);
      const wob = 0.04 * Math.sin(time * 0.7);
      fg.addColorStop(0, 'rgba(190,205,215,0)'); fg.addColorStop(1, `rgba(190,205,215,${0.55 + wob})`);
      c.fillStyle = fg; c.fillRect(0, 0, X.W, X.H);
    }
    c.restore();

    // 화면 밖 적: 가장자리에 방향 화살표 (기함은 크게·빨갛게)
    for (const e of X.enemies) {
      const sx = f.ox + e.x * f.sc, sy = f.oy + e.y * f.sc, m = 18;
      if (sx > -4 && sx < this.w + 4 && sy > 40 && sy < this.h + 4) continue;
      const ax = Math.max(m, Math.min(this.w - m, sx)), ay = Math.max(m + 44, Math.min(this.h - m - 70, sy)), ang = Math.atan2(sy - ay, sx - ax), big = e.kind === 'flagship';
      c.save(); c.translate(ax, ay); c.rotate(ang); c.globalAlpha = 0.85;
      c.fillStyle = big ? '#ff6b5a' : '#ffd27a'; const r = big ? 11 : 7;
      c.beginPath(); c.moveTo(r, 0); c.lineTo(-r * 0.7, -r * 0.75); c.lineTo(-r * 0.7, r * 0.75); c.closePath(); c.fill(); c.restore();
    }

    // 위기 표시: 내구도 30% 이하면 화면 가장자리가 붉게 맥박, 맞은 직후엔 잠깐 번쩍
    const low = P.hp / P.maxHp, hitK = Math.max(0, X.shake || 0) / 0.35;
    const va = (low < 0.3 ? 0.25 + 0.2 * Math.sin(X.t * 6) : 0) + hitK * 0.35;
    if (va > 0.01) {
      const g = c.createRadialGradient(this.w / 2, this.h / 2, Math.min(this.w, this.h) * 0.35, this.w / 2, this.h / 2, Math.max(this.w, this.h) * 0.75);
      g.addColorStop(0, 'rgba(200,20,20,0)'); g.addColorStop(1, `rgba(200,20,20,${Math.min(0.6, va)})`);
      c.fillStyle = g; c.fillRect(0, 0, this.w, this.h);
    }

    // 현측 장전 게이지와 집중 포격 탭 안내 (화면 좌표)
    const shipX = f.ox + P.x * f.sc, shipY = f.oy + P.y * f.sc;
    const leftSide = G.Exp.leftScreenSide(P.ang);
    c.save();
    c.lineWidth = 3;
    for (const side of [-1, 1]) {
      const port = side < 0, cd = port ? P.cdL : P.cdR, aim = port ? P.aimL : P.aimR;
      const reload = (port ? P.reloadL : P.reloadR) || P.reload;
      const loaded = cd <= 0 ? 1 : Math.max(0, 1 - cd / reload);
      const angle = P.ang + side * Math.PI / 2, start = angle - 0.38, radius = Math.max(16, 19 * f.sc);
      c.strokeStyle = 'rgba(0,0,0,.65)';
      c.beginPath(); c.arc(shipX, shipY, radius, start, start + 0.76); c.stroke();
      if (loaded > 0) {
        c.strokeStyle = cd <= 0 ? '#ffe391' : '#c5aa69';
        c.beginPath(); c.arc(shipX, shipY, radius, start, start + 0.76 * loaded); c.stroke();
      }
      if (X.done || aim == null || !G.Exp.sideTarget(X, side)) continue;
      const left = side === leftSide, edge = left ? 0 : this.w, dir = left ? 1 : -1;
      const y = this.h / 2, guide = c.createLinearGradient(edge, y, edge + dir * 88, y);
      guide.addColorStop(0, 'rgba(255,201,70,.48)'); guide.addColorStop(1, 'rgba(255,201,70,0)');
      c.fillStyle = guide; c.fillRect(left ? 0 : this.w - 88, y - 23, 88, 48);
      this.text(c, '탭! 집중 포격', edge + dir * 8, y - 4, '#ffe391', 11, left ? 'left' : 'right', true);
      const wait = Math.max(0, Math.min(1, (aim - X.t) / E.focus.window));
      const barW = 72 * wait;
      c.fillStyle = '#ffd36b'; c.fillRect(left ? 8 : this.w - 8 - barW, y + 7, barW, 3);
    }
    c.restore();

    // HUD (화면 좌표)
    const remain = Math.max(0, E.duration - X.t);
    c.fillStyle = 'rgba(0,0,0,.45)'; c.fillRect(8, 8, this.w - 16, 30);
    c.fillStyle = '#331414'; c.fillRect(14, 14, 120, 10);
    c.fillStyle = P.hp / P.maxHp > 0.3 ? '#5ad17a' : '#ff6b5a'; c.fillRect(14, 14, 120 * P.hp / P.maxHp, 10);
    this.text(c, `내구도 ${Math.ceil(P.hp)}/${P.maxHp}`, 14, 31, '#fff', 10, 'left');
    this.text(c, `⏱ ${Math.ceil(remain)}초 · 위험도 ${X.lv || 1}`, this.w / 2 + 10, 23, '#fff', 13, 'center', true);
    // 기함 등장 전: 남은 조건(시간 또는 격침 수) / 등장 후: 기함 내구도 막대
    const flag = X.enemies.find(e => e.kind === 'flagship');
    if (!X.flagSpawned) this.text(c, `기함 출현까지 ${Math.ceil(Math.max(0, E.flagshipAt - X.t))}초 또는 격침 ${Math.max(0, E.flagshipKills - X.kills)}척`, this.w / 2, 50, 'rgba(255,220,180,.85)', 11, 'center', true);
    else if (flag) {
      c.fillStyle = 'rgba(0,0,0,.45)'; c.fillRect(this.w / 2 - 80, 44, 160, 12);
      c.fillStyle = '#d24a3a'; c.fillRect(this.w / 2 - 78, 46, 156 * flag.hp / flag.maxHp, 8);
      this.text(c, '☠ 해적 기함', this.w / 2, 68, '#ffb3a6', 11, 'center', true);
    }
    this.text(c, `💰 +${X.loot.gold}  ☠ ${X.kills}`, this.w - 14, 23, '#ffd27a', 12, 'right', true);
    // 풍향계: 화살표 = 바람이 불어 가는 방향, 아래 = 지금 속도 배율
    const cx = this.w - 32, cy = 68;
    c.fillStyle = 'rgba(0,0,0,.45)'; c.beginPath(); c.arc(cx, cy, 20, 0, Math.PI * 2); c.fill();
    c.strokeStyle = 'rgba(255,255,255,.3)'; c.lineWidth = 1; c.stroke();
    this.text(c, '북', cx, cy - 26, 'rgba(255,255,255,.55)', 9);
    c.save(); c.translate(cx, cy); c.rotate(Wd.ang);
    c.fillStyle = '#bfe6ff'; c.beginPath(); c.moveTo(14, 0); c.lineTo(-6, -7); c.lineTo(-2, 0); c.lineTo(-6, 7); c.closePath(); c.fill();
    c.restore();
    this.text(c, this.windLabel(X), cx, cy + 30, '#bfe6ff', 10, 'center', true);
    const best = G.Exp.bestMode(X), mode = P.sails ? 'sail' : 'oar';
    this.text(c, `${P.sails ? '⛵ 돛' : '🚣 노'} ×${P.eff.toFixed(2)}`, cx, cy + 44, mode === best ? '#fff' : '#ffb36b', 11, 'center', true);
    const se = G.Exp.sailEff(G.Exp.angDiff(P.ang, Wd.ang));
    if (mode !== best && X.t > 1) this.text(c, P.sails ? '맞바람! 돛을 접고 노로 (노는 선회도 빨라요)' : `바람을 받을 수 있어요: 돛을 펴면 ×${se.toFixed(1)}`, this.w / 2, this.h - 46, '#ffb36b', 12, 'center', true);
    const ban = X.fx.find(fx => fx.type === 'banner');
    if (ban) { // 긴 안내는 화면 폭에 맞춰 글자를 줄임
      c.font = "700 18px system-ui, 'Malgun Gothic', sans-serif"; const bw = c.measureText(ban.text).width;
      this.text(c, ban.text, this.w / 2, 70, ban.color || '#ff7a66', Math.max(11, Math.min(18, 18 * (this.w - 80) / bw)), 'center', true);
    }
    if (X.t < 4) this.text(c, '드래그로 조타 · 적을 옆구리(현측)에 두면 포격 · 붉은 낙하 원을 피하기', this.w / 2, this.h - 24, '#fff', 11, 'center', true);

    this.bubble(c, view.say, 2.6); // 동료 한마디 (main.crewTalk)

    this.drawStick(c, view.joy);
  },
  // 가상 스틱 (드래그 시작점)
  drawStick(c, j) {
    if (!j) return;
    c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = 2; c.beginPath(); c.arc(j.ox, j.oy, 44, 0, Math.PI * 2); c.stroke();
    c.fillStyle = 'rgba(255,255,255,.35)'; c.beginPath(); c.arc(j.ox + j.dx * 44, j.oy + j.dy * 44, 18, 0, Math.PI * 2); c.fill();
  },
  // 동료 말풍선 (원정·근해 공용): 화면 왼쪽 아래
  bubble(c, sy, life, top) { // top: 화면 위쪽에 (근해 지도는 아래쪽에 말라카가 있어서)
    if (!sy) return;
    const a = Math.min(1, sy.t * 6, (life - sy.t) * 3);
    if (a <= 0) return;
    c.globalAlpha = a;
    c.font = `600 12px system-ui, 'Malgun Gothic', sans-serif`;
    // 폭이 넘치면 가운데 가까운 띄어쓰기에서 두 줄로
    const msg = `${sy.name}: “${sy.text}”`, maxW = this.w - 44;
    let lines = [msg];
    if (c.measureText(msg).width > maxW) {
      let cut = -1; for (let i = 0; i < msg.length; i++) if (msg[i] === ' ' && (cut < 0 || Math.abs(i - msg.length / 2) < Math.abs(cut - msg.length / 2))) cut = i;
      if (cut > 0) lines = [msg.slice(0, cut), msg.slice(cut + 1)];
    }
    const bw = Math.min(this.w - 24, Math.max(...lines.map(l => c.measureText(l).width)) + 20), bh = 12 + lines.length * 16, by = top ? 44 : this.h - 70 - bh;
    c.fillStyle = 'rgba(12,24,36,.82)'; c.strokeStyle = 'rgba(255,210,122,.7)'; c.lineWidth = 1.5;
    c.beginPath(); c.roundRect ? c.roundRect(12, by, bw, bh, 9) : c.rect(12, by, bw, bh); c.fill(); c.stroke();
    lines.forEach((l, i) => this.text(c, l, 22, by + 14 + i * 16, '#ffe9b8', 12, 'left'));
    c.globalAlpha = 1;
  },

  windLabel(X) {
    const rel = Math.abs(G.Exp.angDiff(X.p.ang, X.wind.ang)) * 180 / Math.PI;
    return `${G.Exp.windName(X.wind.ang)} · ${rel < 45 ? '순풍' : rel < 110 ? '옆바람' : '맞바람'}`;
  },
};
