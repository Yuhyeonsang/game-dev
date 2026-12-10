// 주점 전체 화면: 손님(고용 후보)들이 문으로 들어와 바 앞에 서는 연출 + 후보 카드 + 다시 둘러보기(유료 뽑기)
// 얼굴·머리·몸은 o.look 번호로 그림 (G.Officer.make), 나이가 들면 머리가 세고 주름이 생김. 2026-12-09
var G = globalThis.G = globalThis.G || {};

G.Tavern = {
  on: false, PX: 1, // 1 = 매끈한 로우폴리 쿼터뷰 (2.5면 도트 느낌)
  SKIN: ['#f3d2b0', '#e0b48a', '#c18b5e', '#8a5a3a'],
  HAIRC: ['#1b1510', '#3b2414', '#6b3e1e', '#a8642a', '#c9a050', '#5a1e14'],
  CLOTH: ['#7a2a2a', '#2a4a7a', '#3a6a3a', '#6a4a8a', '#8a6a2a', '#3a3a3a'],

  open(app) {
    this.app = app;
    let el = document.getElementById('tavern');
    if (!el) {
      el = document.createElement('div'); el.id = 'tavern';
      el.innerHTML = '<header class="screen-header"><h2>주점</h2><button class="btn gray" data-act="tavern-close">뒤로</button></header><canvas id="tavern-cv"></canvas><div id="tavern-cards"></div><div class="btns" id="tavern-bar"></div>';
      document.getElementById('app').appendChild(el);
    }
    el.classList.add('on'); this.on = true; this.el = el; this.cv = el.querySelector('#tavern-cv');
    this.enter(); this.cards();
    el.querySelector('header button').focus({ preventScroll: true });
    const generation = this.generation = (this.generation || 0) + 1;
    const loop = t => { if (!this.on || this.generation !== generation) return; this.draw(t / 1000); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  },
  close() { this.on = false; if (this.el) this.el.classList.remove('on'); },
  enter() { this.t0 = performance.now() / 1000; }, // 손님 입장 연출 다시 시작

  cards() {
    const s = this.app.s, H = G.Hud, O = G.BAL.officer, nat = id => G.DATA.nationById[id];
    const T = s.tavern || [], cost = G.Officer.rollCost(s);
    const stat = (o, p) => `<span class="${p.stat === G.Officer.bestPost(o).stat ? 'gold' : ''}">${p.icon}${Math.floor(o.st[p.stat])}</span>`;
    let h = T.length ? '' : '<div class="card muted">아직 손님이 없어요. 잠시 뒤 찾아오거나, 다시 둘러보기로 불러 보세요</div>';
    T.forEach((o, i) => {
      const g = O.grades[o.grade || 0], bp = G.Officer.bestPost(o), fee = G.Officer.hireCost(s, o), cur = s.officers && s.officers[bp.id];
      h += `<div class="card tv-${g.id}"><div class="row"><div class="grow"><b>${nat(o.nation).icon} ${o.name}</b> <span class="muted">${o.age}세</span> <span class="tv-star">${'★'.repeat(g.stars)}</span> <span class="muted">${g.name}</span></div></div>
        <div class="muted">${O.posts.map(p => stat(o, p)).join(' ')} · <b>${bp.name}</b> 적임${cur ? ` (지금 ${cur.name} ${Math.floor(cur.st[bp.stat])})` : ''}</div>
        <div class="btns"><button class="btn gold" data-act="hire" data-arg="${i}" ${s.gold < fee || (s.roster || []).length >= O.rosterMax ? 'disabled' : ''}>고용 ${H.num(fee)}💰</button></div></div>`;
    });
    H.update('tavern-cards', `<div class="muted" style="text-align:center">내 선원 ${(s.roster || []).length}/${O.rosterMax} · 고용한 선원은 [함대] 탭에서 원하는 직책에 배치해요</div>` + h);
    const left = Math.max(0, Math.ceil(s.tavernIn || 0));
    H.update('tavern-bar', `<button class="btn gold" data-act="reroll" ${s.gold < cost ? 'disabled' : ''}>🎲 다시 둘러보기 ${H.num(cost)}💰</button>
      <div class="muted" style="width:100%;text-align:center">${H.fmtTime(left)} 뒤 새 손님 (무료) · 명인 ★★★ 4% · 숙련 ★★ 24%</div>`);
  },

  // 주점 배경 + 손님들: 쿼터뷰(아이소메트릭) 방. 바닥 타일 N×N, 뒤 두 벽, 바 카운터·술통·탁자, 손님은 왼쪽 문으로 들어와 바 앞에 섬
  draw(t) {
    const cv = this.cv, W = cv.clientWidth, Hh = cv.clientHeight, PX = this.PX === 1 ? 1 / Math.min(2, window.devicePixelRatio || 1) : this.PX; // 도트 느낌: PX분의 1 해상도로 그려 크게 늘림 (CSS pixelated)
    if (cv.width !== Math.round(W / PX) || cv.height !== Math.round(Hh / PX)) { cv.width = Math.round(W / PX); cv.height = Math.round(Hh / PX); }
    const c = cv.getContext('2d'); c.setTransform(1 / PX, 0, 0, 1 / PX, 0, 0); c.imageSmoothingEnabled = this.PX === 1;
    const N = 6, a = Math.min(W / (2 * N + 1), (Hh * 0.72) / (N + 2.4)), cx = W / 2, top = Hh - N * a - a * 0.4;
    const P = (i, j, z) => [cx + (i - j) * a, top + (i + j) * a / 2 - (z || 0) * a];
    const poly = (pts, fill, line) => { c.beginPath(); pts.forEach((p, k) => k ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])); c.closePath(); c.fillStyle = fill; c.fill(); if (line) { c.strokeStyle = line; c.lineWidth = 1; c.stroke(); } };
    const box = (i0, j0, i1, j1, z0, z1, top_, left, right) => { // 축 정렬 상자: 윗면·왼쪽 면(j1쪽)·오른쪽 면(i1쪽)
      poly([P(i0, j1, z0), P(i1, j1, z0), P(i1, j1, z1), P(i0, j1, z1)], left, 'rgba(0,0,0,.35)');
      poly([P(i1, j0, z0), P(i1, j1, z0), P(i1, j1, z1), P(i1, j0, z1)], right, 'rgba(0,0,0,.35)');
      poly([P(i0, j0, z1), P(i1, j0, z1), P(i1, j1, z1), P(i0, j1, z1)], top_, 'rgba(0,0,0,.3)');
    };
    c.fillStyle = '#140c06'; c.fillRect(0, 0, W, Hh);
    const WH = 2.6; // 벽 높이 (타일 단위)
    // 뒤 벽 두 개 (판자) + 걸레받이
    poly([P(0, 0, 0), P(N, 0, 0), P(N, 0, WH), P(0, 0, WH)], '#6a4326');
    poly([P(0, 0, 0), P(0, N, 0), P(0, N, WH), P(0, 0, WH)], '#56351d');
    c.strokeStyle = 'rgba(0,0,0,.22)'; c.lineWidth = 1;
    for (let k = 0.5; k < N; k += 0.5) { let p = P(k, 0, 0), q = P(k, 0, WH); c.beginPath(); c.moveTo(p[0], p[1]); c.lineTo(q[0], q[1]); c.stroke(); p = P(0, k, 0); q = P(0, k, WH); c.beginPath(); c.moveTo(p[0], p[1]); c.lineTo(q[0], q[1]); c.stroke(); }
    // 바닥 (체크 타일)
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) poly([P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1)], (i + j) % 2 ? '#7a5532' : '#6e4b2c', 'rgba(0,0,0,.15)');
    // 왼쪽 벽 문 (손님 입구) · 오른쪽 벽 창문(바다) · 선반
    poly([P(0, 3.6, 0), P(0, 4.8, 0), P(0, 4.8, 1.9), P(0, 3.6, 1.9)], '#1e1209', '#2a1a0c');
    const open = Math.min(1, Math.max(0, 1 - (t - this.t0 - 2.2) / 0.6)); // 손님이 들어오는 동안 문이 열려 있음
    if (open > 0) { c.globalAlpha = open; poly([P(0, 3.7, 0.05), P(0, 4.7, 0.05), P(0, 4.7, 1.8), P(0, 3.7, 1.8)], 'rgba(255,220,150,.35)'); c.globalAlpha = 1; }
    poly([P(3.4, 0, 1.2), P(5.0, 0, 1.2), P(5.0, 0, 2.1), P(3.4, 0, 2.1)], '#3d7fa6', '#2a1a0c');
    const wv = (t * 0.25) % 1, w1 = P(3.5 + wv * 1.4, 0, 1.45); c.fillStyle = '#e9f4ff'; c.fillRect(w1[0] - 4, w1[1], 8, 2);
    box(0.4, 0, 3.0, 0.25, 1.75, 1.85, '#5e3b20', '#4a2e18', '#3a2410'); // 선반
    ['#2f6b3a', '#7a2a2a', '#b88a2a', '#2f6b3a', '#7a2a2a'].forEach((col, k) => { const p = P(0.7 + k * 0.48, 0.12, 1.85); c.fillStyle = col; c.fillRect(p[0] - 3, p[1] - 12, 6, 12); c.fillStyle = 'rgba(255,255,255,.35)'; c.fillRect(p[0] - 2, p[1] - 10, 1.5, 6); });
    // 등불 빛
    for (const [li, lj] of [[2, 0], [0, 2]]) {
      const p = P(li, lj, 2.2), f = 0.85 + 0.15 * Math.sin(t * 7 + li);
      const g = c.createRadialGradient(p[0], p[1], 0, p[0], p[1], a * 3 * f); g.addColorStop(0, 'rgba(255,200,110,.45)'); g.addColorStop(1, 'rgba(255,200,110,0)');
      c.fillStyle = g; c.fillRect(p[0] - a * 3, p[1] - a * 3, a * 6, a * 6);
      c.fillStyle = '#ffd27a'; c.beginPath(); c.arc(p[0], p[1], 4, 0, Math.PI * 2); c.fill();
    }
    // 바 카운터 (오른쪽 벽 앞)
    box(0.6, 0.55, 5.4, 1.25, 0, 0.95, '#8a5a30', '#6b4424', '#5a381c');
    const mug = P(2.2, 0.9, 0.95); c.fillStyle = '#e8c060'; c.fillRect(mug[0] - 3, mug[1] - 7, 6, 7); c.fillStyle = '#fff'; c.fillRect(mug[0] - 3, mug[1] - 9, 6, 2);
    // 그려질 것들: 깊이(i+j) 순서로 손님·술통·탁자
    const items = [];
    const barrel = (i, j) => items.push({ d: i + j, f: () => {
      const p = P(i, j), r = a * 0.42, hgt = a * 0.95;
      c.fillStyle = '#7a4a22'; c.fillRect(p[0] - r, p[1] - hgt, r * 2, hgt);
      c.beginPath(); c.ellipse(p[0], p[1], r, r * 0.5, 0, 0, Math.PI); c.fill();
      c.fillStyle = '#8f5a2c'; c.beginPath(); c.ellipse(p[0], p[1] - hgt, r, r * 0.5, 0, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#3a2410'; c.lineWidth = 2; for (const z of [0.25, 0.7]) { c.beginPath(); c.ellipse(p[0], p[1] - hgt * z, r, r * 0.5, 0, 0, Math.PI); c.stroke(); }
    } });
    barrel(5.5, 3.7); barrel(5.5, 4.6); barrel(4.8, 4.15);
    items.push({ d: 7.5, f: () => { // 둥근 탁자 + 촛불
      const p = P(3.2, 4.3), r = a * 0.85;
      c.fillStyle = '#4a2e18'; c.fillRect(p[0] - 3, p[1] - a * 0.7, 6, a * 0.7);
      c.fillStyle = '#8a5a30'; c.beginPath(); c.ellipse(p[0], p[1] - a * 0.7, r, r * 0.5, 0, 0, Math.PI * 2); c.fill(); c.strokeStyle = '#4a2e18'; c.stroke();
      const fl = 0.8 + 0.2 * Math.sin(t * 9); c.fillStyle = '#f0e6d0'; c.fillRect(p[0] - 2, p[1] - a * 0.7 - 9, 4, 9);
      c.fillStyle = '#ffb040'; c.beginPath(); c.ellipse(p[0], p[1] - a * 0.7 - 12, 2.5 * fl, 4 * fl, 0, 0, Math.PI * 2); c.fill();
    } });
    // 손님: 문(0, 4.2)에서 걸어 나와 바 앞 자리로. 걷는 동안 진행 방향을 봄
    const T = (this.app.s.tavern || []), n = T.length, el = t - this.t0;
    const spots = [[1.6, 1.9], [3.0, 1.9], [4.4, 1.9]];
    T.forEach((o, i) => {
      const sp = spots[i] || spots[0], k = Math.max(0, Math.min(1, (el - i * 0.45) / 1.3)), e = k * k * (3 - 2 * k);
      const ii = 0.3 + (sp[0] - 0.3) * e, jj = 4.2 + (sp[1] - 4.2) * e, walking = k > 0 && k < 1;
      if (k <= 0) return;
      items.push({ d: ii + jj, f: () => {
        const p = P(ii, jj), g = o.grade || 0, hgt = a * 2.6, hop = walking ? Math.abs(Math.sin(el * 11)) * a * 0.12 : 0;
        if (g > 0 && !walking) { const gl = c.createRadialGradient(p[0], p[1] - hgt * 0.5, 0, p[0], p[1] - hgt * 0.5, a * 1.6); gl.addColorStop(0, g === 2 ? 'rgba(255,215,90,.55)' : 'rgba(150,200,255,.4)'); gl.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = gl; c.fillRect(p[0] - a * 1.6, p[1] - hgt - a, a * 3.2, hgt + a * 1.6); }
        const C3 = G.Crew3D, yaw = walking ? Math.atan2(sp[0] - 0.3, sp[1] - 4.2) : Math.PI / 4 + (i - 1) * 0.5;
        const im = C3 && C3.sprite(o, walking ? 'walk' : 'idle', yaw, walking ? Math.floor(el * 8) : Math.floor((t + i * 0.7) * 1.5));
        if (im) { const sh = hgt * 1.25, sw = sh * im.width / im.height; c.drawImage(im, p[0] - sw / 2, p[1] - sh * im.foot, sw, sh); } // 3D 캐릭터 그림
        else this.portrait(c, o, p[0], p[1] - hop, hgt, t + i * 1.3, walking ? 1 : (i === 0 ? 1 : i === 2 ? -1 : 1));
        if (!walking) G.Render.text(c, '★'.repeat(G.BAL.officer.grades[g].stars), p[0], p[1] - hgt - 4, g === 2 ? '#ffd24a' : g === 1 ? '#9cc8ff' : '#e8dcc8', 12, 'center', true);
      } });
    });
    items.sort((p, q) => p.d - q.d).forEach(it => it.f());
  },

  // 사람 그리기 (SD 2.5등신): (x, 발 y), 키 h. look 번호 + 나이 (38세부터 흰머리, 50세부터 눈가 주름, 60세부터 백발)
  portrait(c, o, x, y, h, t, f) { // f: 얼굴 방향 −1 왼쪽 · 0 정면 · 1 오른쪽 (쿼터뷰 3/4)
    f = f || 0;
    const L = o.look || {}, age = o.age || 25, u = h / 10, lw = Math.max(1, u * 0.14);
    const skin = this.SKIN[L.skin || 0], cloth = this.CLOTH[L.body || 0], wide = [0.92, 1, 1.12][L.build || 0];
    let hair = this.HAIRC[L.hc || 0];
    const gray = Math.max(0, Math.min(1, (age - 38) / 24));
    if (gray > 0) hair = this.mix(hair, '#e4e4e8', gray); // 나이 들수록 머리가 셈
    const ol = col => this.mix(col, '#1a0e06', 0.55); // 외곽선 = 바탕색을 어둡게
    const fillO = (col, path) => { c.fillStyle = col; c.beginPath(); path(); c.fill(); c.strokeStyle = ol(col); c.lineWidth = lw; c.stroke(); };
    const hairHex = hair;
    const bob = Math.abs(Math.sin(t * 2.2)) * u * 0.18; // 통통 튀는 숨쉬기
    // 그림자
    c.fillStyle = 'rgba(0,0,0,.25)'; c.beginPath(); c.ellipse(x, y, u * 1.6 * wide, u * 0.35, 0, 0, Math.PI * 2); c.fill();
    // 다리 (짧고 동글)
    for (const sd of [-1, 1]) fillO('#3a2a1e', () => c.ellipse(x + sd * u * 0.55 * wide, y - u * 0.8, u * 0.5, u * 0.9, 0, 0, Math.PI * 2));
    // 몸통 (둥근 사다리꼴)
    const by = y - u * 1.3 - bob * 0.5;
    fillO(cloth, () => { c.moveTo(x - u * 1.1 * wide, by - u * 2.6); c.quadraticCurveTo(x - u * 1.6 * wide, by, x - u * 1.2 * wide, by + u * 0.1); c.lineTo(x + u * 1.2 * wide, by + u * 0.1); c.quadraticCurveTo(x + u * 1.6 * wide, by, x + u * 1.1 * wide, by - u * 2.6); c.closePath(); });
    c.fillStyle = 'rgba(255,255,255,.18)'; c.fillRect(x - u * 0.15, by - u * 2.5, u * 0.3, u * 2.4); // 옷 앞섶
    c.fillStyle = '#5a3a1a'; c.fillRect(x - u * 1.25 * wide, by - u * 0.75, u * 2.5 * wide, u * 0.32); // 허리띠
    c.fillStyle = '#e8c060'; c.fillRect(x - u * 0.2, by - u * 0.78, u * 0.4, u * 0.38);
    // 팔 (동그란 손, 살랑)
    const sw = Math.sin(t * 1.6) * u * 0.2;
    for (const sd of [-1, 1]) {
      fillO(cloth, () => c.ellipse(x + sd * u * 1.35 * wide, by - u * 1.7 + sd * sw * 0.3, u * 0.42, u * 0.95, sd * 0.25, 0, Math.PI * 2));
      fillO(skin, () => c.arc(x + sd * u * 1.55 * wide, by - u * 0.75 + sd * sw, u * 0.38, 0, Math.PI * 2));
    }
    // 머리 (크게)
    const hx = x, hy = by - u * 4.6, R = u * 2.35, fx = hx + f * R * 0.28; // fx = 얼굴 이목구비 중심 (돌아본 쪽으로)
    if (L.hair === 3 || L.hair === 5) fillO(hairHex, () => c.ellipse(hx, hy + R * 0.35, R * 1.08, R * 1.15, 0, 0, Math.PI * 2)); // 긴 머리·묶음 (뒤)
    fillO(skin, () => c.ellipse(hx, hy, R, R * 0.95, 0, 0, Math.PI * 2));
    for (const sd of [-1, 1]) if (!f || sd === -f) fillO(skin, () => c.arc(hx + sd * R * (f ? 0.75 : 0.97), hy + R * 0.1, R * 0.17, 0, Math.PI * 2)); // 귀 (돌아보면 뒤쪽 귀만)
    // 눈 (크고 반짝, 가끔 깜빡)
    const blink = (t % 3.7) < 0.13, ey = hy + R * 0.18, ex = R * 0.4;
    for (const sd of [-1, 1]) {
      const cx = fx + sd * ex * (1 - Math.abs(f) * 0.2), far = f && sd === -f ? 0.8 : 1;
      if (blink || L.eyes === 1) { // 감은 눈 / 웃는 눈 ^^
        c.strokeStyle = '#2a1a10'; c.lineWidth = Math.max(1.2, u * 0.2); c.lineCap = 'round';
        c.beginPath(); c.arc(cx, ey + R * 0.06, R * 0.16, Math.PI * 1.15, Math.PI * 1.85); c.stroke(); c.lineCap = 'butt';
      } else {
        const er = R * (L.eyes === 2 ? 0.17 : 0.21) * far;
        c.fillStyle = '#2a1a10'; c.beginPath(); c.ellipse(cx, ey, er * 0.85, er * 1.15, 0, 0, Math.PI * 2); c.fill();
        c.fillStyle = this.HAIRC[(L.hc + 2) % 6] === '#1b1510' ? '#5a3a20' : '#3a5a8a'; c.beginPath(); c.ellipse(cx, ey + er * 0.25, er * 0.6, er * 0.7, 0, 0, Math.PI * 2); c.fill(); // 눈동자 색
        c.fillStyle = '#fff'; c.beginPath(); c.arc(cx - er * 0.3, ey - er * 0.45, er * 0.32, 0, Math.PI * 2); c.fill();
        c.beginPath(); c.arc(cx + er * 0.3, ey + er * 0.35, er * 0.14, 0, Math.PI * 2); c.fill();
        if (L.eyes === 2) { c.strokeStyle = this.mix(hairHex, '#000000', 0.3); c.lineWidth = Math.max(1.2, u * 0.18); c.beginPath(); c.moveTo(cx - sd * er * 1.1, ey - er * 1.6); c.lineTo(cx + sd * er * 1.1, ey - er * 1.25); c.stroke(); } // 진한 눈썹
      }
    }
    if (L.eyes === 2 && L.beard === 3) { c.fillStyle = '#1a1410'; c.beginPath(); c.ellipse(fx + ex, ey, R * 0.25, R * 0.22, 0, 0, Math.PI * 2); c.fill(); c.strokeStyle = '#1a1410'; c.lineWidth = lw; c.beginPath(); c.moveTo(hx - R * 0.9, hy - R * 0.4); c.lineTo(hx + R * 0.95, hy + R * 0.2); c.stroke(); } // 안대
    // 볼터치·주름
    c.fillStyle = 'rgba(255,110,110,.35)';
    for (const sd of [-1, 1]) { c.beginPath(); c.ellipse(fx + sd * R * 0.55, hy + R * 0.48, R * 0.17, R * 0.1, 0, 0, Math.PI * 2); c.fill(); }
    if (age >= 50) {
      c.strokeStyle = 'rgba(110,60,30,.55)'; c.lineWidth = Math.max(0.8, u * 0.08); c.beginPath();
      for (const sd of [-1, 1]) { c.moveTo(hx + sd * R * 0.68, ey - R * 0.06); c.lineTo(hx + sd * R * 0.8, ey - R * 0.12); c.moveTo(hx + sd * R * 0.68, ey + R * 0.06); c.lineTo(hx + sd * R * 0.8, ey + R * 0.12); }
      if (age >= 58) { c.moveTo(hx - R * 0.3, hy - R * 0.45); c.quadraticCurveTo(hx, hy - R * 0.52, hx + R * 0.3, hy - R * 0.45); }
      c.stroke();
    }
    // 입 (작게 웃음)
    c.strokeStyle = '#7a3020'; c.lineWidth = Math.max(1, u * 0.14); c.lineCap = 'round';
    c.beginPath(); c.arc(fx, hy + R * 0.5, R * 0.12, 0.15 * Math.PI, 0.85 * Math.PI); c.stroke(); c.lineCap = 'butt';
    if (f) { c.strokeStyle = this.mix(skin, '#000000', 0.25); c.lineWidth = Math.max(1, u * 0.1); c.beginPath(); c.arc(fx + f * R * 0.42, hy + R * 0.3, R * 0.08, f > 0 ? -0.5 * Math.PI : 0.5 * Math.PI, f > 0 ? 0.5 * Math.PI : 1.5 * Math.PI); c.stroke(); } // 코 (옆얼굴)
    // 수염
    if (L.beard === 1) { c.fillStyle = hairHex; for (const sd of [-1, 1]) { c.beginPath(); c.ellipse(fx + sd * R * 0.16, hy + R * 0.42, R * 0.17, R * 0.07, sd * 0.3, 0, Math.PI * 2); c.fill(); } }
    else if (L.beard >= 2) fillO(hairHex, () => { c.moveTo(fx - R * 0.7, hy + R * 0.35); c.quadraticCurveTo(fx, hy + R * (L.beard === 3 ? 1.55 : 1.2), fx + R * 0.7, hy + R * 0.35); c.quadraticCurveTo(fx, hy + R * 0.75, fx - R * 0.7, hy + R * 0.35); });
    // 앞머리 / 모자
    const hs = L.hair || 0, topHair = () => {
      if (hs === 0 && age >= 45) return; // 민머리 (나이 들면)
      fillO(hairHex, () => {
        c.moveTo(hx - R * 1.02, hy + R * 0.05);
        c.bezierCurveTo(hx - R * 1.15, hy - R * 1.3, hx + R * 1.15, hy - R * 1.3, hx + R * 1.02, hy + R * 0.05);
        const n = hs === 4 ? 5 : 4; // 앞머리 톱니 (삐죽 머리는 더 많이)
        for (let i = n; i >= 0; i--) { const px = hx - R * 0.95 + i * (R * 1.9 / n); c.lineTo(px, hy - R * (i % 2 ? 0.2 : (hs === 4 ? 0.55 : 0.38))); }
        c.closePath();
      });
      if (hs === 2) fillO(hairHex, () => c.arc(hx, hy - R * 1.05, R * 0.3, 0, Math.PI * 2)); // 상투
      if (hs === 5) fillO(hairHex, () => c.ellipse(hx + R * 1.05, hy + R * 0.6, R * 0.25, R * 0.45, -0.3, 0, Math.PI * 2)); // 옆 묶음
    };
    if (L.hat === 1) { // 삼각 해적 모자
      topHair();
      fillO('#2a2420', () => { c.moveTo(hx - R * 1.45, hy - R * 0.45); c.quadraticCurveTo(hx, hy - R * 1.95, hx + R * 1.45, hy - R * 0.45); c.quadraticCurveTo(hx, hy - R * 0.85, hx - R * 1.45, hy - R * 0.45); });
      c.fillStyle = '#e8c060'; c.beginPath(); c.arc(hx, hy - R * 0.95, R * 0.16, 0, Math.PI * 2); c.fill();
    } else if (L.hat === 2) { // 밀짚 삿갓
      topHair();
      fillO('#e2c070', () => { c.moveTo(hx - R * 1.6, hy - R * 0.4); c.lineTo(hx, hy - R * 1.55); c.lineTo(hx + R * 1.6, hy - R * 0.4); c.quadraticCurveTo(hx, hy - R * 0.62, hx - R * 1.6, hy - R * 0.4); });
    } else if (L.hat === 3) { // 터번
      fillO(this.CLOTH[(L.body + 3) % 6], () => c.ellipse(hx, hy - R * 0.55, R * 1.08, R * 0.7, 0, Math.PI * 1.02, -0.02));
      c.fillStyle = '#e8c060'; c.beginPath(); c.arc(hx, hy - R * 0.75, R * 0.17, 0, Math.PI * 2); c.fill();
    } else {
      topHair();
      if (L.hat === 4) { // 두건
        fillO(this.CLOTH[(L.body + 2) % 6], () => { c.moveTo(hx - R * 1.03, hy - R * 0.35); c.bezierCurveTo(hx - R * 1.0, hy - R * 1.3, hx + R * 1.0, hy - R * 1.3, hx + R * 1.03, hy - R * 0.35); c.quadraticCurveTo(hx, hy - R * 0.6, hx - R * 1.03, hy - R * 0.35); });
        fillO(this.CLOTH[(L.body + 2) % 6], () => c.ellipse(hx + R * 1.1, hy - R * 0.2, R * 0.3, R * 0.15, 0.6, 0, Math.PI * 2));
      }
    }
  },

  // 카드 안의 작은 초상화: <canvas class="pt" data-pt="p:직책 | r:내 선원 번호">
  paint(root) {
    const s = (this.app || G.App || {}).s; if (!s) return;
    root.querySelectorAll('canvas.pt').forEach(cv => {
      const [k, v] = cv.dataset.pt.split(':'), o = k === 'p' ? s.officers[v] : (s.roster || [])[+v];
      if (!o) return;
      cv.width = 88; cv.height = 104;
      const c = cv.getContext('2d'); c.setTransform(2, 0, 0, 2, 0, 0);
      c.fillStyle = '#3a2414'; c.fillRect(0, 0, 44, 52);
      const im = G.Crew3D && G.Crew3D.sprite(o, 'face', Math.PI / 4, 0);
      if (im) c.drawImage(im, 0, 0, 44, 52); else { this.portrait(c, o, 22, 74, 64, 1); if (G.Crew3D && !G.Crew3D.failed && !this._repaint) this._repaint = setTimeout(() => { this._repaint = 0; this.paint(root); }, 400); }
    });
  },

  mix(a, b, k) { // '#rrggbb' 두 색 섞기 → '#rrggbb'
    const p = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), A = p(a), B = p(b);
    return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * k).toString(16).padStart(2, '0')).join('');
  },
};
