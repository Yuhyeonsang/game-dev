// 입력: Pointer Events(터치·마우스 공통) + 키보드(PC 검증용)
// 근해 지도: 탭 → 노드 선택 / 원정: 캔버스 아무 곳이나 드래그 = 가상 스틱 조타
var G = globalThis.G = globalThis.G || {};

G.Input = {
  keys: {},
  joy: null,        // { id, ox, oy, dx, dy } (dx,dy: -1~1)
  once: { dash: false, volley: false },

  init(canvas, app) {
    this.app = app;
    const pos = e => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    let down = null;

    canvas.addEventListener('pointerdown', e => {
      e.preventDefault();
      const p = pos(e);
      if (app.s.exp) {
        if (this.joy) return; // 첫 손가락만 조타
        this.joy = { id: e.pointerId, ox: p.x, oy: p.y, dx: 0, dy: 0 };
        canvas.setPointerCapture(e.pointerId);
      } else {
        down = { id: e.pointerId, x: p.x, y: p.y };
      }
    });
    canvas.addEventListener('pointermove', e => {
      if (this.joy && e.pointerId === this.joy.id) {
        const p = pos(e), R = 44;
        let dx = (p.x - this.joy.ox) / R, dy = (p.y - this.joy.oy) / R;
        const m = Math.hypot(dx, dy);
        if (m > 1) { dx /= m; dy /= m; }
        this.joy.dx = dx; this.joy.dy = dy;
      }
    });
    const up = e => {
      if (this.joy && e.pointerId === this.joy.id) this.joy = null;
      if (down && e.pointerId === down.id) {
        const p = pos(e);
        if (e.type === 'pointerup' && Math.hypot(p.x - down.x, p.y - down.y) < 12) app.onMapTap(p.x, p.y);
        down = null;
      }
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('contextmenu', e => e.preventDefault());

    window.addEventListener('keydown', e => {
      this.keys[e.code] = true;
      if (!app.s.exp) return;
      if (e.code === 'Space') { this.once.dash = true; e.preventDefault(); }
      if (e.code === 'Digit1' || e.code === 'KeyJ') this.once.volley = true;
    });
    window.addEventListener('keyup', e => { this.keys[e.code] = false; });
    window.addEventListener('blur', () => { this.keys = {}; this.joy = null; });
  },

  // 원정 한 스텝 입력 (누름 입력은 한 번만 소비)
  read() {
    const k = this.keys;
    let mx = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0);
    let my = (k.KeyS || k.ArrowDown ? 1 : 0) - (k.KeyW || k.ArrowUp ? 1 : 0);
    if (this.joy && Math.hypot(this.joy.dx, this.joy.dy) > 0.15) { mx = this.joy.dx; my = this.joy.dy; }
    const out = { mx, my, dash: this.once.dash, volley: this.once.volley };
    this.once.dash = this.once.volley = false;
    return out;
  },
};
