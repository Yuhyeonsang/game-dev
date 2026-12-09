// 주점 전체 화면: 손님(고용 후보)들이 문으로 들어와 바 앞에 서는 연출 + 후보 카드 + 다시 둘러보기(유료 뽑기)
// 얼굴·머리·몸은 o.look 번호로 그림 (G.Officer.make), 나이가 들면 머리가 세고 주름이 생김. 2026-12-09
var G = globalThis.G = globalThis.G || {};

G.Tavern = {
  on: false,
  SKIN: ['#f3d2b0', '#e0b48a', '#c18b5e', '#8a5a3a'],
  HAIRC: ['#1b1510', '#3b2414', '#6b3e1e', '#a8642a', '#c9a050', '#5a1e14'],
  CLOTH: ['#7a2a2a', '#2a4a7a', '#3a6a3a', '#6a4a8a', '#8a6a2a', '#3a3a3a'],

  open(app) {
    this.app = app;
    let el = document.getElementById('tavern');
    if (!el) {
      el = document.createElement('div'); el.id = 'tavern';
      el.innerHTML = '<canvas id="tavern-cv"></canvas><div id="tavern-cards"></div><div class="btns" id="tavern-bar"></div>';
      document.getElementById('app').appendChild(el);
    }
    el.classList.add('on'); this.on = true; this.el = el; this.cv = el.querySelector('#tavern-cv');
    this.enter(); this.cards();
    const loop = t => { if (!this.on) return; this.draw(t / 1000); requestAnimationFrame(loop); };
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
    this.el.querySelector('#tavern-cards').innerHTML = `<div class="muted" style="text-align:center">내 선원 ${(s.roster || []).length}/${O.rosterMax} · 고용한 선원은 [함대] 탭에서 원하는 직책에 배치해요</div>` + h;
    const left = Math.max(0, Math.ceil(s.tavernIn || 0));
    this.el.querySelector('#tavern-bar').innerHTML = `<button class="btn gold" data-act="reroll" ${s.gold < cost ? 'disabled' : ''}>🎲 다시 둘러보기 ${H.num(cost)}💰</button><button class="btn gray" data-act="tavern-close">나가기</button>
      <div class="muted" style="width:100%;text-align:center">${H.fmtTime(left)} 뒤 새 손님 (무료) · 명인 ★★★ 4% · 숙련 ★★ 24%</div>`;
  },

  // 주점 배경 + 손님들
  draw(t) {
    const cv = this.cv, W = cv.clientWidth, Hh = cv.clientHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
    if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(Hh * dpr); }
    const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0);
    // 벽(나무 판자)·바닥
    c.fillStyle = '#4a2e1a'; c.fillRect(0, 0, W, Hh);
    c.strokeStyle = 'rgba(0,0,0,.25)'; c.lineWidth = 1;
    for (let x = 0; x < W; x += 26) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, Hh * 0.72); c.stroke(); }
    c.fillStyle = '#2e1c10'; c.fillRect(0, Hh * 0.72, W, Hh * 0.28);
    // 문 (왼쪽, 손님이 들어옴) + 창밖 바다
    c.fillStyle = '#20140a'; c.fillRect(8, Hh * 0.22, 46, Hh * 0.5);
    c.fillStyle = '#3d7fa6'; c.fillRect(W - 92, Hh * 0.12, 70, 46);
    c.fillStyle = '#e9f4ff'; c.fillRect(W - 92 + ((t * 8) % 70), Hh * 0.12 + 30, 12, 3);
    c.strokeStyle = '#2a1a0c'; c.lineWidth = 4; c.strokeRect(W - 92, Hh * 0.12, 70, 46);
    // 선반·술병·통
    c.fillStyle = '#5e3b20'; c.fillRect(70, Hh * 0.18, W - 180, 6);
    for (let i = 0; i < 9; i++) { c.fillStyle = ['#2f6b3a', '#7a2a2a', '#b88a2a'][i % 3]; c.fillRect(80 + i * ((W - 200) / 9), Hh * 0.18 - 18, 8, 18); }
    for (const bx of [W - 60, W - 34]) { c.fillStyle = '#7a4a22'; c.beginPath(); c.ellipse(bx, Hh * 0.66, 14, 18, 0, 0, Math.PI * 2); c.fill(); c.strokeStyle = '#3a2410'; c.lineWidth = 2; c.stroke(); }
    // 등불 (깜빡임)
    for (const lx of [W * 0.3, W * 0.7]) {
      const f = 0.8 + 0.2 * Math.sin(t * 7 + lx);
      const g = c.createRadialGradient(lx, 30, 0, lx, 30, 120 * f); g.addColorStop(0, 'rgba(255,200,110,.45)'); g.addColorStop(1, 'rgba(255,200,110,0)');
      c.fillStyle = g; c.fillRect(lx - 130, 0, 260, 160);
      c.fillStyle = '#ffd27a'; c.beginPath(); c.arc(lx, 30, 6, 0, Math.PI * 2); c.fill();
    }
    // 손님: 문에서 걸어 들어와 각자 자리에 섬
    const T = (this.app.s.tavern || []), n = T.length, el = t - this.t0;
    T.forEach((o, i) => {
      const tx = W * (i + 1) / (n + 1), k = Math.max(0, Math.min(1, (el - i * 0.35) / 0.9)), e = 1 - Math.pow(1 - k, 3);
      const x = 30 + (tx - 30) * e, walk = k < 1 ? Math.abs(Math.sin(el * 12)) * 4 : 0;
      const g = (o.grade || 0);
      if (g > 0 && k >= 1) { // 숙련·명인은 빛남
        const gl = c.createRadialGradient(x, Hh * 0.5, 0, x, Hh * 0.5, 60); gl.addColorStop(0, g === 2 ? 'rgba(255,215,90,.5)' : 'rgba(150,200,255,.35)'); gl.addColorStop(1, 'rgba(0,0,0,0)');
        c.fillStyle = gl; c.fillRect(x - 60, Hh * 0.5 - 60, 120, 120);
      }
      this.portrait(c, o, x, Hh * 0.72 - walk, Hh * 0.5, t + i * 1.3);
      if (k >= 1) G.Render.text(c, '★'.repeat(G.BAL.officer.grades[g].stars), x, Hh * 0.72 + 16, g === 2 ? '#ffd24a' : g === 1 ? '#9cc8ff' : '#cfc3b0', 13, 'center', true);
    });
    // 바 테이블 (손님 앞)
    c.fillStyle = '#6b4424'; c.fillRect(0, Hh * 0.8, W, 10); c.fillStyle = '#4a2e18'; c.fillRect(0, Hh * 0.8 + 10, W, Hh * 0.2);
  },

  // 사람 그리기: (x, 발 y), 키 h. look 번호 + 나이 (40세부터 흰머리, 50세부터 주름, 60세부터 백발)
  portrait(c, o, x, y, h, t) {
    const L = o.look || {}, age = o.age || 25, u = h / 10;
    const skin = this.SKIN[L.skin || 0], cloth = this.CLOTH[L.body || 0], wide = [0.9, 1, 1.18][L.build || 0];
    let hair = this.HAIRC[L.hc || 0];
    const gray = Math.max(0, Math.min(1, (age - 38) / 24)); // 나이 들수록 머리가 셈
    if (gray > 0) hair = this.mix(hair, '#d8d8d8', gray);
    const br = Math.sin(t * 2) * u * 0.08; // 숨쉬기
    // 다리·몸·팔
    c.fillStyle = '#2a2018'; c.fillRect(x - u * 0.9 * wide, y - u * 3, u * 0.75, u * 3); c.fillRect(x + u * 0.15 * wide, y - u * 3, u * 0.75, u * 3);
    c.fillStyle = cloth; c.beginPath();
    c.moveTo(x - u * 1.5 * wide, y - u * 6.2 + br); c.lineTo(x + u * 1.5 * wide, y - u * 6.2 + br); c.lineTo(x + u * 1.2 * wide, y - u * 2.8); c.lineTo(x - u * 1.2 * wide, y - u * 2.8); c.closePath(); c.fill();
    c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(x - u * 1.2 * wide, y - u * 3.4, u * 2.4 * wide, u * 0.35); // 허리띠
    const sw = Math.sin(t * 1.5) * u * 0.25;
    c.strokeStyle = cloth; c.lineWidth = u * 0.6; c.lineCap = 'round';
    c.beginPath(); c.moveTo(x - u * 1.4 * wide, y - u * 5.8); c.lineTo(x - u * 1.7 * wide + sw, y - u * 3.6); c.moveTo(x + u * 1.4 * wide, y - u * 5.8); c.lineTo(x + u * 1.7 * wide - sw, y - u * 3.6); c.stroke();
    c.fillStyle = skin; for (const sd of [-1, 1]) { c.beginPath(); c.arc(x + sd * (u * 1.7 * wide - sd * sw), y - u * 3.5, u * 0.35, 0, Math.PI * 2); c.fill(); }
    // 머리
    const hx = x, hy = y - u * 7.3 + br, hr = u * 1.15;
    if (L.hair === 3) { c.fillStyle = hair; c.beginPath(); c.ellipse(hx, hy + hr * 0.6, hr * 1.15, hr * 1.4, 0, 0, Math.PI * 2); c.fill(); } // 긴 머리 (뒤)
    c.fillStyle = skin; c.beginPath(); c.arc(hx, hy, hr, 0, Math.PI * 2); c.fill();
    // 눈 (가끔 깜빡임)
    const blink = (t % 4) < 0.12;
    c.fillStyle = '#1a1410';
    for (const sd of [-1, 1]) {
      if (blink) c.fillRect(hx + sd * hr * 0.38 - hr * 0.14, hy - hr * 0.05, hr * 0.28, hr * 0.06);
      else if (L.eyes === 1) c.fillRect(hx + sd * hr * 0.38 - hr * 0.16, hy - hr * 0.08, hr * 0.32, hr * 0.1); // 가는 눈
      else { c.beginPath(); c.arc(hx + sd * hr * 0.38, hy - hr * 0.05, hr * (L.eyes === 2 ? 0.15 : 0.11), 0, Math.PI * 2); c.fill(); }
    }
    if (L.eyes === 2 && L.beard === 3) { c.fillStyle = '#111'; c.fillRect(hx + hr * 0.15, hy - hr * 0.22, hr * 0.48, hr * 0.3); } // 안대
    // 주름 (50세부터)
    if (age >= 50) {
      c.strokeStyle = 'rgba(80,50,30,.55)'; c.lineWidth = Math.max(0.8, u * 0.07);
      c.beginPath(); c.moveTo(hx - hr * 0.4, hy - hr * 0.45); c.lineTo(hx + hr * 0.4, hy - hr * 0.45);
      if (age >= 58) { c.moveTo(hx - hr * 0.35, hy - hr * 0.58); c.lineTo(hx + hr * 0.35, hy - hr * 0.58); }
      for (const sd of [-1, 1]) { c.moveTo(hx + sd * hr * 0.62, hy - hr * 0.1); c.lineTo(hx + sd * hr * 0.74, hy + hr * 0.04); }
      c.stroke();
    }
    // 입 (웃음)
    c.strokeStyle = '#6a2a1a'; c.lineWidth = Math.max(1, u * 0.09);
    c.beginPath(); c.arc(hx, hy + hr * 0.28, hr * 0.25, 0.15 * Math.PI, 0.85 * Math.PI); c.stroke();
    // 수염
    c.fillStyle = hair;
    if (L.beard === 1) { c.fillRect(hx - hr * 0.35, hy + hr * 0.18, hr * 0.7, hr * 0.12); } // 콧수염
    else if (L.beard >= 2) { c.beginPath(); c.moveTo(hx - hr * 0.8, hy + hr * 0.1); c.quadraticCurveTo(hx, hy + hr * (L.beard === 3 ? 1.9 : 1.4), hx + hr * 0.8, hy + hr * 0.1); c.quadraticCurveTo(hx, hy + hr * 0.6, hx - hr * 0.8, hy + hr * 0.1); c.fill(); }
    // 머리카락 / 모자
    const hs = L.hair || 0;
    if (L.hat === 0 || L.hat === 4) {
      c.fillStyle = hair;
      if (hs === 1) { c.beginPath(); c.arc(hx, hy - hr * 0.15, hr * 1.02, Math.PI, 0); c.fill(); } // 짧은 머리
      else if (hs === 2) { c.beginPath(); c.arc(hx, hy - hr * 0.2, hr * 1.02, Math.PI * 1.05, -0.05); c.fill(); c.beginPath(); c.arc(hx, hy - hr * 1.25, hr * 0.32, 0, Math.PI * 2); c.fill(); } // 상투
      else if (hs === 3) { c.beginPath(); c.arc(hx, hy - hr * 0.1, hr * 1.05, Math.PI, 0); c.fill(); }
      else if (hs === 4) { c.beginPath(); c.moveTo(hx - hr, hy - hr * 0.2); for (let i = 0; i <= 6; i++) c.lineTo(hx - hr + i * hr / 3, hy - hr * (i % 2 ? 1.45 : 0.95)); c.lineTo(hx + hr, hy - hr * 0.2); c.fill(); } // 삐죽 머리
      else if (hs === 5 && age < 55) { c.beginPath(); c.arc(hx, hy - hr * 0.3, hr * 0.9, Math.PI * 1.15, -0.15); c.fill(); } // 이마가 넓은
      // hs 0 = 민머리 (나이 든 손님은 정수리만 남음)
      if (L.hat === 4) { c.fillStyle = this.CLOTH[(L.body + 2) % 6]; c.fillRect(hx - hr * 1.02, hy - hr * 0.75, hr * 2.04, hr * 0.32); } // 두건 띠
    } else if (L.hat === 1) { // 삼각 모자
      c.fillStyle = '#1e1a16'; c.beginPath(); c.moveTo(hx - hr * 1.6, hy - hr * 0.55); c.quadraticCurveTo(hx, hy - hr * 2.3, hx + hr * 1.6, hy - hr * 0.55); c.quadraticCurveTo(hx, hy - hr * 0.95, hx - hr * 1.6, hy - hr * 0.55); c.fill();
      c.fillStyle = '#c9a050'; c.fillRect(hx - hr * 1.1, hy - hr * 0.82, hr * 2.2, hr * 0.08);
    } else if (L.hat === 2) { // 밀짚 삿갓
      c.fillStyle = '#d6b46a'; c.beginPath(); c.moveTo(hx - hr * 1.9, hy - hr * 0.45); c.lineTo(hx, hy - hr * 1.7); c.lineTo(hx + hr * 1.9, hy - hr * 0.45); c.closePath(); c.fill();
      c.strokeStyle = '#a8864a'; c.lineWidth = 1; c.stroke();
    } else if (L.hat === 3) { // 터번
      c.fillStyle = this.CLOTH[(L.body + 3) % 6]; c.beginPath(); c.ellipse(hx, hy - hr * 0.7, hr * 1.15, hr * 0.7, 0, Math.PI, 0); c.fill();
      c.beginPath(); c.arc(hx, hy - hr * 0.95, hr * 0.28, 0, Math.PI * 2); c.fillStyle = '#c9a050'; c.fill();
    }
  },

  // 카드 안의 작은 초상화: <canvas class="pt" data-pt="p:직책 | r:내 선원 번호">
  paint(root) {
    const s = (this.app || G.App || {}).s; if (!s) return;
    root.querySelectorAll('canvas.pt').forEach(cv => {
      const [k, v] = cv.dataset.pt.split(':'), o = k === 'p' ? s.officers[v] : (s.roster || [])[+v];
      if (!o) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1); cv.width = 44 * dpr; cv.height = 52 * dpr;
      const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.fillStyle = '#3a2414'; c.fillRect(0, 0, 44, 52);
      this.portrait(c, o, 22, 92, 100, 1);
    });
  },

  mix(a, b, k) {
    const p = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), A = p(a), B = p(b);
    return 'rgb(' + A.map((v, i) => Math.round(v + (B[i] - v) * k)).join(',') + ')';
  },
};
