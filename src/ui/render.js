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
  },

  // ── 노드 맵 좌표 변환 ──
  mapXY(n) {
    const px = 44, pt = 34, pb = 46;
    return { x: px + n.x * (this.w - 2 * px), y: pt + n.y * (this.h - pt - pb) };
  },
  hitNode(x, y) {
    let best = null, bd = 32;
    const check = (n, kind) => { const p = this.mapXY(n), d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = { kind, id: n.id }; } };
    for (const p of G.DATA.ports) check(p, 'port');
    for (const z of G.DATA.zones) check(z, 'zone');
    return best;
  },

  // ── 원정 아레나 좌표 변환 ──
  arenaFit(X) {
    const sc = Math.min(this.w / X.W, this.h / X.H);
    return { sc, ox: (this.w - X.W * sc) / 2, oy: (this.h - X.H * sc) / 2 };
  },

  draw(s, view, time) {
    const c = this.ctx;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.pruneTrails(time);
    if (s.exp) this.drawExp(c, s, view, time); else this.drawMap(c, s, view, time);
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

  // 배 한 척: 항적 → 그림자 → 선체(롤 음영) → 돛대/돛(롤만큼 기울어짐) → 뱃머리 물보라
  // key: 항적 구분용, spd: 0~1 속력(없으면 실제 이동 속도 / ref)
  ship(c, key, x, y, ang, size, hull, sail, time, o) {
    o = o || {};
    const t = this.track(key, x, y, ang, time);
    const spd = Math.max(0, Math.min(1, o.spd != null ? o.spd : t.v / (o.ref || 100)));
    if (o.noWake) t.pts.length = 0; else this.wake(c, t, size, time);
    let ph = 0; for (let i = 0; i < key.length; i++) ph += key.charCodeAt(i) * 1.7;
    // 롤(좌우 기울기): 파도에 둥실 + 선회 시 바깥으로 기울어짐. 피치: 앞뒤 끄덕임
    const roll = Math.sin(time * 1.9 + ph) * 0.35 + Math.sin(time * 3.1 + ph * 0.5) * 0.12
      + Math.max(-0.6, Math.min(0.6, -t.turn * 0.18));
    const pitch = Math.sin(time * 2.4 + ph * 1.3) * (0.04 + spd * 0.03);
    const s = size, lean = roll * s * 0.28;                      // 돛대 꼭대기가 옆으로 밀리는 양
    c.save(); c.translate(x, y); c.rotate(ang + Math.PI / 2);   // 뱃머리가 -y
    // 그림자 (빛은 화면 좌상단 → 그림자는 우하단). 회전 좌표계에서 화면 오프셋을 역회전
    const ra = -(ang + Math.PI / 2), shx = s * 0.22, shy = s * 0.3;
    const sx = shx * Math.cos(ra) - shy * Math.sin(ra), sy = shx * Math.sin(ra) + shy * Math.cos(ra);
    c.fillStyle = 'rgba(0,10,20,.32)';
    this.hullPath(c, s, sx, sy, 1); c.fill();
    c.beginPath(); c.ellipse(sx * 2.2 + lean, sy * 2.2 - s * 0.1, s * 0.5, s * 0.16, 0, 0, Math.PI * 2); c.fill(); // 돛 그림자
    // 선체: 롤만큼 폭이 살짝 줄고 옆으로 밀림 + 끄덕임
    c.save(); c.translate(roll * s * 0.06, 0); c.scale(1 - Math.abs(roll) * 0.08, 1 + pitch);
    c.fillStyle = hull; this.hullPath(c, s, 0, 0, 1); c.fill();
    // 측면 음영: 기울어진 쪽이 어둡고 반대쪽이 밝음
    const gx = c.createLinearGradient(-s * 0.7, 0, s * 0.7, 0);
    const dark = 'rgba(0,0,0,.42)', lite = 'rgba(255,240,210,.22)', mid = 'rgba(0,0,0,0)';
    gx.addColorStop(0, roll > 0 ? lite : dark); gx.addColorStop(0.5, mid); gx.addColorStop(1, roll > 0 ? dark : lite);
    c.fillStyle = gx; c.fill();
    c.lineWidth = Math.max(1.1, s * 0.1); c.strokeStyle = 'rgba(255,255,255,.7)'; c.stroke();
    // 갑판(안쪽 밝은 판)
    c.fillStyle = 'rgba(255,225,170,.22)'; this.hullPath(c, s, roll * s * 0.05, s * 0.05, 0.68); c.fill();
    c.restore();
    // 돛대 + 돛: 위로 솟은 물체라 롤만큼 옆으로, 피치만큼 앞뒤로 더 크게 밀림
    const my = -s * 0.15 - pitch * s * 2.2;
    c.strokeStyle = 'rgba(40,25,10,.9)'; c.lineWidth = Math.max(1, s * 0.1);
    c.beginPath(); c.moveTo(0, -s * 0.1); c.lineTo(lean, my); c.stroke();
    const sw = s * (0.56 - Math.abs(roll) * 0.06), bulge = s * (0.1 + spd * 0.12);
    c.fillStyle = sail;
    c.beginPath(); c.moveTo(lean - sw, my + s * 0.06); c.quadraticCurveTo(lean, my - bulge * 2, lean + sw, my + s * 0.06);
    c.lineTo(lean + sw * 0.85, my + s * 0.28); c.quadraticCurveTo(lean, my + s * 0.22 - bulge * 2, lean - sw * 0.85, my + s * 0.28); c.closePath(); c.fill();
    c.strokeStyle = 'rgba(0,0,0,.35)'; c.lineWidth = 1; c.stroke();
    // 뱃머리 물보라: 속력에 비례해 양옆으로 튀는 흰 물살 + 물방울
    if (spd > 0.08) {
      const L = s * (0.2 + spd * 0.4), fl = 0.85 + Math.sin(time * 17 + ph) * 0.15;
      c.strokeStyle = `rgba(255,255,255,${0.3 + spd * 0.45})`; c.lineWidth = Math.max(1, s * 0.09);
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(0, -s * 1.02); c.quadraticCurveTo(s * 0.32, -s * 0.82, s * 0.48 + L * 0.35 * fl, -s * 0.4 + L * 0.3);
      c.moveTo(0, -s * 1.02); c.quadraticCurveTo(-s * 0.32, -s * 0.82, -s * 0.48 - L * 0.35 * (1.7 - fl), -s * 0.4 + L * 0.3);
      c.stroke(); c.lineCap = 'butt';
      c.fillStyle = `rgba(255,255,255,${0.5 * spd + 0.2})`;
      const ga = c.globalAlpha; // 부모 투명도(깜빡임) 유지
      for (let i = 0; i < 4; i++) {
        const k = ((time * 2.5 + i * 0.25 + ph) % 1), side = i % 2 ? 1 : -1;
        c.globalAlpha = ga * (1 - k);
        c.beginPath(); c.arc(side * (s * 0.35 + k * L * 0.8), -s * 0.8 + k * s * 0.45, Math.max(0.8, s * 0.06), 0, Math.PI * 2); c.fill();
      }
      c.globalAlpha = ga;
    }
    c.restore();
  },
  hullPath(c, s, ox, oy, k) {
    const z = s * k;
    c.beginPath(); c.moveTo(ox, oy - z); c.quadraticCurveTo(ox + z * 0.7, oy - z * 0.2, ox + z * 0.45, oy + z * 0.8);
    c.lineTo(ox - z * 0.45, oy + z * 0.8); c.quadraticCurveTo(ox - z * 0.7, oy - z * 0.2, ox, oy - z);
  },

  // ───────────────────────── 근해 노드 맵 ─────────────────────────
  drawMap(c, s, view, time) {
    const W = this.w, H = this.h, D = G.DATA;
    const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#12476b'); g.addColorStop(1, '#0a2b47');
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    // 잔물결 장식
    c.strokeStyle = 'rgba(255,255,255,.06)'; c.lineWidth = 1.5;
    for (let y = 20; y < H; y += 34) for (let x = ((y / 34) % 2) * 30 + ((time * 6) % 60) - 60; x < W; x += 60) {
      c.beginPath(); c.arc(x, y, 7, Math.PI * 1.15, Math.PI * 1.85); c.stroke();
    }
    // 섬(항구 주변 육지 장식)
    for (const p of D.ports) {
      const q = this.mapXY(p);
      c.fillStyle = '#5f7f4a'; c.beginPath(); c.ellipse(q.x - 10, q.y + 4, 26, 16, -0.4, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#c9b682'; c.beginPath(); c.ellipse(q.x - 10, q.y + 4, 26, 16, -0.4, 0, Math.PI * 2); c.globalAlpha = .25; c.fill(); c.globalAlpha = 1;
    }

    const route = view.edit || s.voyage.route;
    const onRoute = {};
    for (let i = 0; i < route.length && route.length >= 2; i++) {
      if (view.edit && i === route.length - 1) break; // 편집 중엔 닫는 구간은 점선 미리보기만
      const p = G.Routes.path(route[i], route[(i + 1) % route.length]);
      if (p) for (let j = 1; j < p.nodes.length; j++) onRoute[[p.nodes[j - 1], p.nodes[j]].sort().join('|')] = true;
    }
    // 항로 선
    for (const l of D.lanes) {
      const a = this.mapXY(D.portById[l.a]), b = this.mapXY(D.portById[l.b]);
      const on = onRoute[[l.a, l.b].sort().join('|')];
      c.setLineDash(on ? [10, 7] : [4, 7]); c.lineDashOffset = on ? -time * 18 : 0;
      c.strokeStyle = on ? '#ffd27a' : 'rgba(255,255,255,.35)'; c.lineWidth = on ? 3 : 2;
      c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke();
      if (!on) { const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; this.text(c, l.days + '일', m.x, m.y, 'rgba(255,255,255,.6)', 10); }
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

    // 항구 노드
    for (const p of D.ports) {
      const q = this.mapXY(p);
      c.fillStyle = '#f2e6c4'; c.beginPath(); c.arc(q.x, q.y, 10, 0, Math.PI * 2); c.fill();
      c.lineWidth = 3; c.strokeStyle = view.selected === p.id ? '#ffd27a' : '#6b4f2a'; c.stroke();
      const cheap = D.goods.filter(g => G.Trade.tag(p.id, g.id) === 'cheap').map(g => g.icon).join('');
      this.text(c, p.name + (cheap ? ' ' + cheap : ''), q.x, q.y - 21, '#fff', 13, 'center', true);
      if (view.edit) {
        const idx = []; view.edit.forEach((id, i) => { if (id === p.id) idx.push(i + 1); });
        if (idx.length) { c.fillStyle = '#ffd27a'; c.beginPath(); c.arc(q.x + 14, q.y + 12, 9, 0, Math.PI * 2); c.fill(); this.text(c, idx.join(','), q.x + 14, q.y + 12, '#000', 10, 'center', true); }
      }
    }

    // 배
    if (!view.edit) {
      const sp = G.Sim.shipPos(s), q = this.mapXY(sp);
      const bob = Math.sin(time * 2.2) * (sp.docked ? 1.5 : 0.8);
      // 0~1 좌표의 진행 방향을 화면 비율에 맞춰 변환
      const ang = sp.docked ? -Math.PI / 2 : Math.atan2(Math.sin(sp.ang) * (this.h - 80), Math.cos(sp.ang) * (this.w - 88));
      // 정박 위치(+20,+8)로 순간이동하면 항적이 자동으로 끊김. 정박 중엔 속력 0, 항해 중엔 일정 속력
      this.ship(c, 'map', q.x + (sp.docked ? 20 : 0), q.y + bob + (sp.docked ? 8 : 0), ang, 13, '#7a4b22', '#f5f0e0', time,
        { spd: sp.docked ? 0 : 0.75, noWake: sp.docked });
      if (s.voyage.cargo && !sp.docked) this.text(c, G.DATA.goodById[s.voyage.cargo.good].icon, q.x + 14, q.y - 14, '#fff', 12);
    }

    // 떠오르는 글자 (정산·현상금)
    for (const f of view.fx) {
      const q = this.mapXY(f), k = f.t / f.life;
      c.globalAlpha = 1 - k * k;
      this.text(c, f.text, q.x, q.y - 30 - k * 26, f.color, 13, 'center', true);
      c.globalAlpha = 1;
    }

    // 선택 정보 / 편집 안내
    if (view.edit) {
      this.banner(c, '항로 편집: 기항할 항구를 순서대로 탭', '#ffd27a');
    } else if (view.selected && D.portById[view.selected]) {
      const p = D.portById[view.selected];
      const list = t => D.goods.filter(g => G.Trade.tag(p.id, g.id) === t).map(g => `${g.icon}${g.name} ${G.Trade.price(p.id, g.id)}`).join(' · ') || '없음';
      this.banner(c, `${p.name}  싼 곳: ${list('cheap')}  /  비쌈: ${list('dear')}`, '#fff');
    }
  },

  banner(c, str, color) {
    c.font = '600 12px system-ui, sans-serif';
    const tw = Math.min(this.w - 16, c.measureText(str).width + 20);
    c.fillStyle = 'rgba(0,0,0,.6)'; c.fillRect((this.w - tw) / 2, this.h - 30, tw, 24);
    this.text(c, str, this.w / 2, this.h - 18, color, 12, 'center', true);
  },

  // ───────────────────────── 원정 화면 ─────────────────────────
  drawExp(c, s, view, time) {
    const X = s.exp, P = X.p, E = G.BAL.exp, f = this.arenaFit(X);
    c.fillStyle = '#05101a'; c.fillRect(0, 0, this.w, this.h);
    c.save(); c.translate(f.ox, f.oy); c.scale(f.sc, f.sc);
    c.beginPath(); c.rect(0, 0, X.W, X.H); c.clip();
    const g = c.createLinearGradient(0, 0, 0, X.H); g.addColorStop(0, '#0c2f47'); g.addColorStop(1, '#134a66');
    c.fillStyle = g; c.fillRect(0, 0, X.W, X.H);
    // 물결 (위에서 아래로 흐름 = 전진하는 느낌)
    c.strokeStyle = 'rgba(255,255,255,.07)'; c.lineWidth = 1.5;
    for (let y = ((time * 40) % 40) - 40; y < X.H; y += 40) for (let x = (y / 40 % 2) * 25; x < X.W; x += 50) { c.beginPath(); c.arc(x, y, 6, Math.PI * 1.15, Math.PI * 1.85); c.stroke(); }

    // 해류
    for (const cu of X.currents) {
      c.fillStyle = 'rgba(120,220,255,.10)'; c.fillRect(cu.x, cu.y, cu.w, cu.h);
      c.strokeStyle = 'rgba(160,235,255,.45)'; c.lineWidth = 2;
      const dir = Math.sign(cu.vx) || 1, off = (time * cu.vx) % 40;
      for (let x = cu.x - 40 + off; x < cu.x + cu.w; x += 40) {
        const y = cu.y + cu.h / 2;
        c.beginPath(); c.moveTo(x, y); c.lineTo(x + 12 * dir, y); c.lineTo(x + 7 * dir, y - 4); c.moveTo(x + 12 * dir, y); c.lineTo(x + 7 * dir, y + 4); c.stroke();
      }
    }
    // 암초
    for (const r of X.reefs) {
      c.fillStyle = 'rgba(255,255,255,.18)'; c.beginPath(); c.arc(r.x, r.y, r.r + 4 + Math.sin(time * 2 + r.x) * 1.5, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#5b5348'; c.beginPath(); c.arc(r.x, r.y, r.r, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#7a7062'; c.beginPath(); c.arc(r.x - r.r * 0.3, r.y - r.r * 0.3, r.r * 0.45, 0, Math.PI * 2); c.fill();
    }
    // 위험 예고선
    for (const w of X.warns) {
      const k = 1 - w.t / w.warn;
      c.save(); c.translate(w.x, w.y); c.rotate(w.ang);
      c.fillStyle = `rgba(255,60,40,${0.12 + 0.25 * k})`; c.fillRect(0, -w.w / 2, w.len, w.w);
      c.fillStyle = `rgba(255,80,60,${0.5 + 0.4 * k})`; c.fillRect(0, -w.w / 2, w.len * k, 2); c.fillRect(0, w.w / 2 - 2, w.len * k, 2);
      c.restore();
    }
    // 일제 포격 부채꼴 미리보기 (쿨타임이 끝났을 때)
    if (P.volleyCd <= 0) {
      const V = E.volley, half = V.halfAngleDeg * Math.PI / 180;
      c.fillStyle = 'rgba(255,210,122,.07)'; c.strokeStyle = 'rgba(255,210,122,.35)'; c.lineWidth = 1;
      c.beginPath(); c.moveTo(P.x, P.y); c.arc(P.x, P.y, V.range, P.ang - half, P.ang + half); c.closePath(); c.fill(); c.stroke();
    }
    // 적선
    for (const e of X.enemies) {
      const big = e.kind === 'flagship';
      this.ship(c, 'e' + e.id, e.x, e.y, e.ang, e.r, e.flash > 0 ? '#fff' : (big ? '#3a1414' : '#5a3a26'), big ? '#d33' : '#1a1a1a', time, { ref: 60 });
      c.fillStyle = 'rgba(0,0,0,.6)'; c.fillRect(e.x - e.r, e.y - e.r - 9, e.r * 2, 4);
      c.fillStyle = '#ff6b5a'; c.fillRect(e.x - e.r, e.y - e.r - 9, e.r * 2 * Math.max(0, e.hp / e.maxHp), 4);
    }
    // 내 배
    const blink = P.dashT > 0 || (P.hitCd > 0 && Math.floor(time * 20) % 2 === 0);
    c.globalAlpha = blink ? 0.55 : 1;
    this.ship(c, 'me', P.x, P.y, P.ang, 13, '#8a5a2b', '#f5f0e0', time, { ref: P.speed });
    c.globalAlpha = 1;

    // 효과
    for (const fx of X.fx) {
      const k = fx.t / fx.life;
      if (fx.type === 'shot') { c.strokeStyle = `rgba(255,240,180,${1 - k})`; c.lineWidth = 2; c.beginPath(); c.moveTo(fx.x, fx.y); c.lineTo(fx.x2, fx.y2); c.stroke(); }
      else if (fx.type === 'blast') { c.strokeStyle = `rgba(255,180,120,${1 - k})`; c.lineWidth = fx.w * (1 - k); c.beginPath(); c.moveTo(fx.x, fx.y); c.lineTo(fx.x2, fx.y2); c.stroke(); }
      else if (fx.type === 'volley') {
        c.fillStyle = `rgba(255,170,60,${0.5 * (1 - k)})`;
        c.beginPath(); c.moveTo(fx.x, fx.y); c.arc(fx.x, fx.y, fx.range * (0.4 + 0.6 * k), fx.ang - fx.half, fx.ang + fx.half); c.closePath(); c.fill();
      }
      else if (fx.type === 'sink') {
        c.fillStyle = `rgba(255,150,60,${1 - k})`; c.beginPath(); c.arc(fx.x, fx.y, (fx.big ? 30 : 16) * (0.5 + k), 0, Math.PI * 2); c.fill();
        this.text(c, '+' + fx.gold, fx.x, fx.y - 18 - k * 20, '#ffd27a', 12, 'center', true);
      }
      else if (fx.type === 'hit' || fx.type === 'bump') { c.strokeStyle = `rgba(255,80,60,${1 - k})`; c.lineWidth = 3; c.beginPath(); c.arc(fx.x, fx.y, 14 + k * 16, 0, Math.PI * 2); c.stroke(); }
      else if (fx.type === 'dash') { c.strokeStyle = `rgba(160,235,255,${1 - k})`; c.lineWidth = 2; c.beginPath(); c.arc(fx.x, fx.y, 10 + k * 24, 0, Math.PI * 2); c.stroke(); }
    }
    c.restore();

    // HUD (화면 좌표)
    const remain = Math.max(0, E.duration - X.t);
    c.fillStyle = 'rgba(0,0,0,.45)'; c.fillRect(8, 8, this.w - 16, 30);
    c.fillStyle = '#331414'; c.fillRect(14, 14, 120, 10);
    c.fillStyle = P.hp / P.maxHp > 0.3 ? '#5ad17a' : '#ff6b5a'; c.fillRect(14, 14, 120 * P.hp / P.maxHp, 10);
    this.text(c, `내구도 ${Math.ceil(P.hp)}/${P.maxHp}`, 14, 31, '#fff', 10, 'left');
    this.text(c, `⏱ ${Math.ceil(remain)}초`, this.w / 2 + 10, 23, '#fff', 13, 'center', true);
    this.text(c, `💰 +${X.loot.gold}  ☠ ${X.kills}`, this.w - 14, 23, '#ffd27a', 12, 'right', true);
    const ban = X.fx.find(fx => fx.type === 'banner');
    if (ban) this.text(c, ban.text, this.w / 2, 70, '#ff7a66', 20, 'center', true);
    if (X.t < 3) this.text(c, '드래그로 조타 · 붉은 예고선을 피하세요 · 암초 뒤에 숨기', this.w / 2, this.h - 24, '#fff', 12, 'center', true);

    // 가상 스틱 (드래그 시작점)
    if (view.joy) {
      const j = view.joy;
      c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = 2; c.beginPath(); c.arc(j.ox, j.oy, 44, 0, Math.PI * 2); c.stroke();
      c.fillStyle = 'rgba(255,255,255,.35)'; c.beginPath(); c.arc(j.ox + j.dx * 44, j.oy + j.dy * 44, 18, 0, Math.PI * 2); c.fill();
    }
  },
};
