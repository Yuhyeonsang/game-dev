// 그림 에셋(Kenney CC0 아틀라스) 그리기 도우미. 아틀라스가 아직 안 불러졌으면 ready=false → 렌더는 예전 코드 그림을 씀
// 2026-12-09 사용자 요청: 해전·주점·항구를 로우폴리 쿼터뷰 화풍으로 통일
var G = globalThis.G = globalThis.G || {};

G.Art = {
  ready: false,
  spriteShips: false, // 2026-12-09 사용자: 8방향 그림 배는 뚝뚝 끊기고 노·돛 접기가 없어 부자연스러움 → 배는 코드로 그린 쿼터뷰 배(부드러운 회전·노·돛)로 되돌림. 폭발·연기·바다·섬 그림은 유지
  load(src) {
    const img = new Image();
    img.onload = () => { this.img = img; this.ready = true; };
    img.src = src || 'assets/kenney/atlas.png';
  },
  // 화면 각도(0 = 오른쪽, y 아래) → 범선 그림 번호 0~7 (3 = 오른쪽, 5 = 아래, 7 = 왼쪽, 1 = 위)
  dirOf(ang) { return ((Math.round(ang / (Math.PI / 4)) % 8) + 8 + 3) % 8; },
  // 그림 n을 (cx, 바닥 by)에 크기 s로. 반환: 그린 영역
  spr(c, n, cx, by, s, alpha) {
    const r = G.ATLAS[n]; if (!r || !this.ready) return null;
    const w = r[2] * s, h = r[3] * s, x = cx - w / 2, y = by - h;
    if (alpha != null && alpha < 1) { const ga = c.globalAlpha; c.globalAlpha = ga * alpha; c.drawImage(this.img, r[0], r[1], r[2], r[3], x, y, w, h); c.globalAlpha = ga; }
    else c.drawImage(this.img, r[0], r[1], r[2], r[3], x, y, w, h);
    return { x, y, w, h };
  },

  // 범선: kind(그림 묶음 gal003 등), (x, y) = 선체 중심, len = 화면에서의 선체 길이(px)
  // 파손: hk(체력 비율)이 낮을수록 그을림, scars마다 돛에 구멍(뚫려 바다가 보임), 30% 아래면 돛대 꼭대기가 부러져 없어짐
  _buf: null,
  ship(c, kind, x, y, ang, len, time, o) {
    o = o || {};
    // 그림 출처: o.cv(3D로 찍은 그림, G.Ship3D) 또는 아틀라스 8방향 그림
    let src, sx, sy, sw, sh, w, h, left, top, wl; // wl = 물 높이(선체 중심)의 화면 y
    const bob = Math.sin(time * 1.6 + x * 0.05) * len * 0.02;
    if (o.cv) {
      const cv = o.cv, s = len / cv.unit; src = cv; sx = sy = 0; sw = cv.width; sh = cv.height; w = sw * s; h = sh * s;
      left = x - cv.cx * w; top = y + bob - cv.cy * h; wl = y + bob;
    } else {
      const n = kind + '_' + this.dirOf(ang), r = G.ATLAS[n]; if (!r) return;
      const s = len / 150 * (kind === 'gal001' || kind === 'gal028' ? 150 / 70 : 1); // gal028 = 노 젓는 작은 배, gal001 = 해안 포대(건물): 그림이 작아서 키움
      src = this.img; [sx, sy, sw, sh] = r; w = sw * s; h = sh * s; left = x - w / 2; top = y + w * 0.3 + bob - h; wl = top + h * 0.8; // 그림 바닥 = 선체 중심 + 폭의 30%
    }
    const hk = o.hpK == null ? 1 : Math.max(0, o.hpK), scars = o.scars || [];
    // 그림자·물살
    c.fillStyle = 'rgba(6,30,70,.35)'; c.beginPath(); c.ellipse(x, y + len * 0.08, len * 0.55, len * 0.2, 0, 0, Math.PI * 2); c.fill();
    const ga0 = c.globalAlpha;
    if (hk >= 0.98 && !scars.length && !o.flash) { if (o.alpha != null) c.globalAlpha = ga0 * o.alpha; c.drawImage(src, sx, sy, sw, sh, left, top, w, h); c.globalAlpha = ga0; return; }
    // 파손이 있으면 작은 버퍼에 그려서 구멍을 뚫고 그을림을 입힘
    const B = this._buf || (this._buf = document.createElement('canvas')), bw = Math.ceil(w) + 4, bh = Math.ceil(h) + 4;
    if (B.width < bw || B.height < bh) { B.width = Math.max(B.width, bw); B.height = Math.max(B.height, bh); }
    const b = B.getContext('2d'); b.clearRect(0, 0, bw, bh); b.globalCompositeOperation = 'source-over';
    b.drawImage(src, sx, sy, sw, sh, 2, 2, w, h);
    const sailTop = o.cv ? (wl - top) * 0.1 : h * 0.12, sailSpan = o.cv ? (wl - top) * 0.55 : h * 0.4, sailW = o.cv ? 0.3 : 0.5; // 돛이 있는 높이 범위
    b.globalCompositeOperation = 'destination-out';
    scars.forEach((m, j) => { // 돛 구멍: 그림 윗부분(돛)에 들쭉날쭉한 구멍
      const px = 2 + w * ((1 - sailW) / 2 + ((m.k * 7.3 + j * 0.37) % sailW)), py = 2 + sailTop + sailSpan * ((m.k * 3.1 + j * 0.29) % 1), hr = len * 0.045 * m.k;
      b.beginPath(); for (let i = 0; i < 7; i++) { const a2 = i / 7 * Math.PI * 2 + j, rr = hr * (i % 2 ? 0.45 : 1); b.lineTo(px + Math.cos(a2) * rr, py + Math.sin(a2) * rr); } b.closePath(); b.fill();
    });
    if (!o.cv && hk < 0.3 && scars.length >= 4) { // 돛대 꼭대기가 부러져 날아감 (3D 그림은 돛대를 모델에서 뺌)
      b.beginPath(); b.moveTo(0, 0); b.lineTo(bw, 0); b.lineTo(bw, h * 0.2);
      for (let i = 8; i >= 0; i--) b.lineTo(bw * i / 8, h * (0.16 + (i % 2) * 0.08));
      b.closePath(); b.fill();
    }
    b.globalCompositeOperation = 'source-atop';
    if (o.flash) { b.fillStyle = 'rgba(255,255,255,.75)'; b.fillRect(0, 0, bw, bh); }
    else if (hk < 0.98) { b.fillStyle = `rgba(30,18,10,${(1 - hk) * 0.45})`; b.fillRect(0, 0, bw, bh); } // 그을림
    b.globalCompositeOperation = 'source-over';
    const ga = c.globalAlpha; if (o.alpha != null) c.globalAlpha = ga * o.alpha;
    c.drawImage(B, 0, 0, bw, bh, left - 2, top - 2, bw, bh);
    c.globalAlpha = ga;
    // 연기·불: 체력 60% 아래면 파손 자리에서 연기, 30% 아래면 불
    if (scars.length && hk < 0.6) {
      const ca = Math.cos(ang), sa = Math.sin(ang);
      scars.forEach((m, j) => {
        if (j % 2 && hk > 0.35) return;
        const px = x + (ca * m.u - sa * m.v) * len * 0.5, py = y + (sa * m.u + ca * m.v) * len * 0.25 - len * 0.05;
        const k = (time * 0.6 + m.k + j * 0.3) % 1, ps = len / 260 * (0.6 + k);
        this.spr(c, 'puff' + (3 * (Math.floor(k * 8) % 9)), px + k * len * 0.15, py - k * len * 0.5, ps, (1 - k) * (0.85 - hk));
        if (hk < 0.3) this.spr(c, (Math.floor(time * 10 + j) % 2) ? 'fire1' : 'fire2', px, py + 2, len / 120);
      });
    }
  },

  // 폭발 프레임: kind 'sexp'(불꽃 연기) | 'pexp'(도트 폭발), k = 0~1 진행
  boom(c, kind, x, y, size, k) {
    const f = Math.min(8, Math.floor(k * 9)), r = G.ATLAS[kind + f]; if (!r) return;
    const s = size / r[2]; this.spr(c, kind + f, x, y + r[3] * s / 2, s, 1 - Math.max(0, k - 0.7) / 0.3);
  },
  puff(c, x, y, size, k, alpha) { const f = 3 * Math.min(8, Math.floor(k * 9)); this.spr(c, 'puff' + f, x, y + size / 2, size / 60, alpha == null ? 1 - k : alpha); },
};
