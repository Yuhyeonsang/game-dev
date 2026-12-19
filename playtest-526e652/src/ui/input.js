// 입력: Pointer Events(터치·마우스 공통) + 키보드(PC 검증용)
// 근해 지도: 탭 → 노드 선택 / 원정: 캔버스 아무 곳이나 드래그 = 가상 스틱 조타
var G = globalThis.G = globalThis.G || {};

G.Input = {
  keys: {},
  joy: null,        // { id, ox, oy, dx, dy } (dx,dy: -1~1)
  deckJoy: null,
  once: { dash: false, sail: false, focusL: false, focusR: false },

  init(canvas, app) {
    this.app = app;
    const pos = e => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const stick = document.getElementById('move-stick');
    const stickOrigin = (e, p) => {
      const r = stick.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const fixed = r.width > 0 && Math.hypot(e.clientX - cx, e.clientY - cy) <= r.width / 2;
      return { ox: fixed ? p.x + cx - e.clientX : p.x, oy: fixed ? p.y + cy - e.clientY : p.y, fixed };
    };
    let down = null; const pts = new Map(); let pinch = 0; // 지도: 손가락들 (끌기·두 손가락 확대)
    const mapActive = () => !app.inputBlocked() && !app.s.exp && app.view.scene === 'map';
    const deckActive = () => !app.inputBlocked() && !!app.walkScene();
    const capture = id => {
      try { canvas.setPointerCapture(id); }
      catch (error) { if (error.name !== 'NotFoundError') throw error; }
    };
    this.deckJoy = null;
    this.clearPointers = () => {
      down = null;
      pts.clear();
      pinch = 0;
    };

    canvas.addEventListener('pointerdown', e => {
      if (app.inputBlocked()) return;
      e.preventDefault();
      const p = pos(e);
      if (app.s.exp) {
        if (this.joy) return; // 첫 손가락만 조타
        this.joy = { id: e.pointerId, ...stickOrigin(e, p), dx: 0, dy: 0, started: e.timeStamp, moved: 0, exp: app.s.exp };
        capture(e.pointerId);
      } else if (deckActive()) {
        if (e.button !== 0 || !e.isPrimary || this.deckJoy) return;
        this.deckJoy = { id: e.pointerId, ...stickOrigin(e, p), dx: 0, dy: 0, started: e.timeStamp, moved: 0 };
        capture(e.pointerId);
      } else if (mapActive()) {
        pts.set(e.pointerId, p);
        capture(e.pointerId);
        if (pts.size === 1) down = { id: e.pointerId, x: p.x, y: p.y, moved: 0 };
        else { down = null; const [A, B] = [...pts.values()]; pinch = Math.hypot(A.x - B.x, A.y - B.y); }
      }
    });
    canvas.addEventListener('wheel', e => { if (!mapActive()) return; e.preventDefault(); const p = pos(e); G.Render.zoomAt(p.x, p.y, e.deltaY < 0 ? 1.15 : 1 / 1.15); }, { passive: false });
    canvas.addEventListener('pointermove', e => {
      if (app.inputBlocked()) { this.reset(); return; }
      if (this.joy && e.pointerId === this.joy.id) {
        const p = pos(e), R = 44;
        this.joy.moved = Math.max(this.joy.moved, Math.hypot(p.x - this.joy.ox, p.y - this.joy.oy));
        let dx = (p.x - this.joy.ox) / R, dy = (p.y - this.joy.oy) / R;
        const m = Math.hypot(dx, dy);
        if (m > 1) { dx /= m; dy /= m; }
        this.joy.dx = dx; this.joy.dy = dy;
        return;
      }
      const deckStick = this.deckJoy;
      if (deckStick && e.pointerId === deckStick.id) {
        if (!deckActive()) { this.deckJoy = null; return; }
        const p = pos(e);
        const x = p.x - deckStick.ox, y = p.y - deckStick.oy;
        const distance = Math.hypot(x, y);
        deckStick.moved = Math.max(deckStick.moved, distance);
        const radius = Math.max(44, distance);
        deckStick.dx = x / radius;
        deckStick.dy = y / radius;
        return;
      }
      if (!mapActive() || !pts.has(e.pointerId)) return;
      const p = pos(e), o = pts.get(e.pointerId); pts.set(e.pointerId, p);
      if (pts.size >= 2) { // 두 손가락: 가운데 기준 확대·이동 (먼저 댄 두 손가락만)
        const ids = [...pts.keys()].slice(0, 2); if (!ids.includes(e.pointerId)) return;
        const A = pts.get(ids[0]), B = pts.get(ids[1]), d = Math.hypot(A.x - B.x, A.y - B.y);
        if (pinch > 0) G.Render.zoomAt((A.x + B.x) / 2, (A.y + B.y) / 2, d / pinch);
        G.Render.pan((p.x - o.x) / 2, (p.y - o.y) / 2); pinch = d;
      } else if (down) { // 한 손가락: 8px 넘게 움직여야 끌기 (탭할 때 떨림으로 지도가 밀리지 않게)
        down.moved += Math.hypot(p.x - o.x, p.y - o.y);
        if (down.moved >= 8) G.Render.pan(p.x - o.x, p.y - o.y);
      }
    });
    const up = e => {
      const deckStick = this.deckJoy;
      if (deckStick && e.pointerId === deckStick.id) {
        this.deckJoy = null;
        if (!deckStick.fixed && deckActive() && e.type === 'pointerup' && e.timeStamp - deckStick.started <= 250 && deckStick.moved <= 12) {
          const p = pos(e);
          if (Math.hypot(p.x - deckStick.ox, p.y - deckStick.oy) <= 12) app.walkScene().tap(p.x, p.y);
        }
        return;
      }
      if (this.joy && e.pointerId === this.joy.id) {
        const j = this.joy;
        this.joy = null;
        if (!j.fixed && !app.inputBlocked() && e.type === 'pointerup' && app.s.exp === j.exp && e.timeStamp - j.started <= 250 && j.moved <= 12) {
          const p = pos(e), { width, height } = canvas.getBoundingClientRect();
          const buttonTop = height;
          if (p.x >= 0 && p.x < width && p.y >= 0 && p.y < buttonTop && j.oy < buttonTop && Math.hypot(p.x - j.ox, p.y - j.oy) <= 12) {
            this.once[p.x < width / 2 ? 'focusL' : 'focusR'] = true;
          }
        }
      }
      pts.delete(e.pointerId);
      if (pts.size >= 2) { const v = [...pts.values()]; pinch = Math.hypot(v[0].x - v[1].x, v[0].y - v[1].y); } else pinch = 0; // 손가락 쌍이 바뀌면 거리 다시 잼
      if (down && e.pointerId === down.id) {
        const p = pos(e);
        if (mapActive() && e.type === 'pointerup' && down.moved < 12 && Math.hypot(p.x - down.x, p.y - down.y) < 12) app.onMapTap(p.x, p.y);
        down = null;
      }
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('lostpointercapture', e => {
      if (this.deckJoy && e.pointerId === this.deckJoy.id) this.deckJoy = null;
      if (this.joy && e.pointerId === this.joy.id) this.joy = null;
    });
    canvas.addEventListener('contextmenu', e => e.preventDefault());

    window.addEventListener('keydown', e => {
      if (app.inputBlocked() || e.target.closest?.('button, input, select, textarea, summary')) return;
      this.keys[e.code] = true;
      if (deckActive() && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
      if (deckActive() && e.code === 'KeyE' && !e.repeat) app.walkScene().open();
      if (!app.s.exp) return;
      if (e.code === 'Space') { this.once.dash = true; e.preventDefault(); }
      if (e.code === 'KeyE' || e.code === 'KeyQ') this.once.sail = true; // 돛/노 전환
    });
    window.addEventListener('keyup', e => { this.keys[e.code] = false; });
    window.addEventListener('blur', () => this.reset());
  },

  reset() {
    this.keys = {};
    this.app?.walkScene()?.cancelWalk();
    this.joy = this.deckJoy = null;
    for (const key of Object.keys(this.once)) this.once[key] = false;
    this.clearPointers?.();
  },

  readDeck() {
    const app = this.app;
    if (!app || app.inputBlocked() || !app.walkScene()) return [0, 0];
    const j = this.deckJoy;
    if (j && j.moved > 12) {
      const strength = Math.hypot(j.dx, j.dy);
      if (strength > .19) {
        const gain = (.27 + .73 * Math.min(1, (strength - .19) / .81)) / strength;
        return [j.dx * gain, j.dy * gain];
      }
    }
    const k = this.keys;
    const x = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0);
    const y = (k.KeyS || k.ArrowDown ? 1 : 0) - (k.KeyW || k.ArrowUp ? 1 : 0);
    const magnitude = Math.max(1, Math.hypot(x, y));
    return [x / magnitude, y / magnitude];
  },

  // 원정 한 스텝 입력 (누름 입력은 한 번만 소비)
  read() {
    const k = this.keys;
    let mx = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0);
    let my = (k.KeyS || k.ArrowDown ? 1 : 0) - (k.KeyW || k.ArrowUp ? 1 : 0);
    if (this.joy && Math.hypot(this.joy.dx, this.joy.dy) > 0.15) { mx = this.joy.dx; my = this.joy.dy; }
    const out = { mx, my, dash: this.once.dash, sail: this.once.sail, focusL: this.once.focusL, focusR: this.once.focusR };
    this.once.dash = this.once.sail = this.once.focusL = this.once.focusR = false;
    return out;
  },
};
