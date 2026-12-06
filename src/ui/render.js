// Canvas 렌더러 (세계지도 + 카메라 확대/축소·이동). 상태를 읽기만 하고 절대 수정하지 않는다.
var G = globalThis.G = globalThis.G || {};

(function () {
  const C = G.CONFIG;
  const TERRAIN_RGB = { plain: [143, 174, 107], coast: [196, 190, 140], forest: [61, 107, 58], mountain: [150, 128, 96] };
  const OWNER_COLOR = { player: '#3b82f6', enemy: '#ef4444', null: '#9ca3af' };
  const OCEAN = '#1d3a57';
  const FOG_SCALE = 0.25; // 안개는 저해상도로 그려 부드럽게 늘린다
  const MAX_ZOOM_MULT = 16;

  // ---------- 표시용 헬퍼 (UI 전용, 상태를 바꾸지 않음) ----------
  // 이동 중이 아니고 도시 점령 반경 안에 있는 부대는 "도시에 주둔"으로 보고 지도에 따로 그리지 않는다.
  // 주둔 부대는 도시 배지(숫자)와 도시 정보창 목록으로만 보여준다.
  function squadCity(state, s) {
    if (s.moving || (s.order && s.order.kind === 'move')) return null;
    let best = null, bd = C.base.captureRadius;
    for (const b of state.bases) {
      const d = G.Util.dist(s, b);
      if (d <= bd) { bd = d; best = b; }
    }
    return best;
  }
  function squadsAt(state, base, owner) {
    return state.squads.filter(s => s.owner === owner && squadCity(state, s) === base
      && (owner === 'player' || state.visible.player.has(s.id)));
  }
  G.UIView = { squadCity, squadsAt };

  function Renderer(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.fog = document.createElement('canvas');
    this.mapKey = null;
    this.w = 1; this.h = 1; this.dpr = 1;
    this.cam = null; // {x, y, zoom}
    this.fitZoom = 1;
  }

  // ---------- 카메라 ----------
  Renderer.prototype.resize = function () {
    const dpr = window.devicePixelRatio || 1;
    this.w = Math.max(1, this.canvas.clientWidth); this.h = Math.max(1, this.canvas.clientHeight);
    this.canvas.width = Math.round(this.w * dpr); this.canvas.height = Math.round(this.h * dpr);
    this.dpr = dpr;
    this.fitZoom = Math.min(this.w / G.Geo.width(), this.h / G.Geo.height());
    if (this.cam) this.setCamera(this.cam.x, this.cam.y, this.cam.zoom);
  };

  Renderer.prototype.setCamera = function (x, y, zoom) {
    const W = G.Geo.width(), H = G.Geo.height();
    zoom = G.Util.clamp(zoom, this.fitZoom, this.fitZoom * MAX_ZOOM_MULT);
    const hw = this.w / 2 / zoom, hh = this.h / 2 / zoom;
    x = hw * 2 >= W ? W / 2 : G.Util.clamp(x, hw, W - hw);
    y = hh * 2 >= H ? H / 2 : G.Util.clamp(y, hh, H - hh);
    this.cam = { x, y, zoom };
  };
  Renderer.prototype.focus = function (x, y, zoomMult) {
    this.setCamera(x, y, zoomMult ? this.fitZoom * zoomMult : this.cam.zoom);
  };
  Renderer.prototype.fit = function () { this.setCamera(G.Geo.width() / 2, G.Geo.height() / 2, this.fitZoom); };
  Renderer.prototype.zoomAt = function (px, py, factor) {
    const before = this.screenToWorld(px, py);
    this.setCamera(this.cam.x, this.cam.y, this.cam.zoom * factor);
    const after = this.screenToWorld(px, py);
    this.setCamera(this.cam.x + before.x - after.x, this.cam.y + before.y - after.y, this.cam.zoom);
  };
  Renderer.prototype.pan = function (dxPx, dyPx) {
    this.setCamera(this.cam.x - dxPx / this.cam.zoom, this.cam.y - dyPx / this.cam.zoom, this.cam.zoom);
  };
  Renderer.prototype.screenToWorld = function (px, py) {
    const c = this.cam;
    return { x: (px - this.w / 2) / c.zoom + c.x, y: (py - this.h / 2) / c.zoom + c.y };
  };
  Renderer.prototype.worldToScreen = function (x, y) {
    const c = this.cam;
    return { x: (x - c.x) * c.zoom + this.w / 2, y: (y - c.y) * c.zoom + this.h / 2 };
  };
  // 확대 정도에 따른 마커 크기 배율 (지도를 멀리서 볼 땐 작게)
  Renderer.prototype.markerScale = function () {
    return G.Util.clamp(Math.sqrt(this.cam.zoom / (this.fitZoom * 4)), 0.55, 1.4);
  };
  Renderer.prototype.squadRadius = function (s) {
    return 9 * this.markerScale() * (s.general ? G.Army.generalScale(s.general) : 1);
  };

  // ---------- 정적 레이어 ----------
  Renderer.prototype.buildLayers = function (map) {
    // 국가 윤곽 Path2D (월드 좌표)
    // 국가 윤곽 Path2D (월드 좌표). 날짜변경선 보정된 폴리곤 사용 (지도 밖으로 넘친 부분은 잘려 보임)
    const land = new Path2D();
    for (const poly of G.Geo.polygons()) for (const r of poly) {
      for (let i = 0; i < r.length; i += 2) {
        const p = G.Geo.project(r[i], r[i + 1]);
        if (i === 0) land.moveTo(p.x, p.y); else land.lineTo(p.x, p.y);
      }
      land.closePath();
    }
    this.landPath = land;

    // 지형 격자 이미지 (1칸 = 1px, 바다는 투명)
    const tc = document.createElement('canvas');
    tc.width = map.cols; tc.height = map.rows;
    const g = tc.getContext('2d');
    const img = g.createImageData(map.cols, map.rows);
    for (let i = 0; i < map.tiles.length; i++) {
      const rgb = TERRAIN_RGB[map.tiles[i]];
      if (!rgb) continue;
      img.data[i * 4] = rgb[0]; img.data[i * 4 + 1] = rgb[1]; img.data[i * 4 + 2] = rgb[2]; img.data[i * 4 + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    this.terrainImg = tc;

    this.fog.width = Math.ceil(G.Geo.width() * FOG_SCALE);
    this.fog.height = Math.ceil(G.Geo.height() * FOG_SCALE);
    this.mapKey = map;
  };

  // ---------- 그리기 ----------
  Renderer.prototype.draw = function (state, ui) {
    const ctx = this.ctx, map = state.map;
    if (this.mapKey !== map) this.buildLayers(map);
    if (!this.cam) this.fit();
    const W = G.Geo.width(), H = G.Geo.height();
    const z = this.cam.zoom, dpr = this.dpr;
    const toWorld = () => ctx.setTransform(dpr * z, 0, 0, dpr * z, dpr * (this.w / 2 - this.cam.x * z), dpr * (this.h / 2 - this.cam.y * z));
    const toScreen = () => ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    toScreen();
    ctx.fillStyle = '#0b1622';
    ctx.fillRect(0, 0, this.w, this.h);

    // 바다 + 지형(국가 윤곽으로 잘라냄) + 국경
    toWorld();
    ctx.fillStyle = OCEAN;
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.clip(this.landPath);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.terrainImg, 0, 0, W, H);
    ctx.restore();
    ctx.strokeStyle = 'rgba(30,30,30,.55)'; ctx.lineWidth = 0.7 / z;
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip();
    ctx.stroke(this.landPath);
    ctx.restore();

    // 루트: 육로 실선, 해로 점선 (아군 보급망은 밝게)
    const net = state.supplyNet.player;
    for (const r of state.routes) {
      const supplied = net.has(r.a) && net.has(r.b);
      ctx.beginPath();
      r.pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      if (r.kind === 'sea') {
        ctx.setLineDash([5 / z, 4 / z]);
        ctx.strokeStyle = supplied ? 'rgba(165,215,255,.9)' : 'rgba(165,215,255,.35)';
      } else {
        ctx.setLineDash([]);
        ctx.strokeStyle = supplied ? 'rgba(250,220,150,.95)' : 'rgba(120,90,50,.6)';
      }
      ctx.lineWidth = (supplied ? 2 : 1.4) / z;
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // 점령 반경 (확대했을 때만)
    if (C.base.captureRadius * z > 10) {
      for (const b of state.bases) {
        ctx.strokeStyle = OWNER_COLOR[b.owner]; ctx.globalAlpha = 0.45; ctx.lineWidth = 1.2 / z;
        ctx.setLineDash([4 / z, 4 / z]);
        ctx.beginPath(); ctx.arc(b.x, b.y, C.base.captureRadius, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]); ctx.globalAlpha = 1;
      }
    }

    // 선택 부대: 이동 경로·사거리
    for (const s of state.squads) {
      if (s.owner !== 'player' || !(ui.selected.has(s.id) || ui.inspectId === s.id)) continue; // 조종 중이거나 능력치 창에 띄운 부대
      if (s.order && s.order.kind === 'move' && s.order.path.length) {
        ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.setLineDash([3 / z, 3 / z]); ctx.lineWidth = 1.2 / z;
        ctx.beginPath(); ctx.moveTo(s.x, s.y);
        for (const p of s.order.path) ctx.lineTo(p.x, p.y);
        ctx.stroke(); ctx.setLineDash([]);
      }
      ctx.strokeStyle = 'rgba(255,255,255,.3)'; ctx.lineWidth = 1 / z;
      ctx.beginPath(); ctx.arc(s.x, s.y, G.Sim.rangeOf(state, s), 0, Math.PI * 2); ctx.stroke();
    }

    // 안개 (플레이어 시야 밖)
    const fg = this.fog.getContext('2d');
    fg.setTransform(1, 0, 0, 1, 0, 0);
    fg.globalCompositeOperation = 'source-over';
    fg.clearRect(0, 0, this.fog.width, this.fog.height);
    fg.fillStyle = 'rgba(5,10,20,0.5)';
    fg.fillRect(0, 0, this.fog.width, this.fog.height);
    fg.globalCompositeOperation = 'destination-out';
    fg.setTransform(FOG_SCALE, 0, 0, FOG_SCALE, 0, 0);
    for (const src of G.Sim.visionSources(state, 'player')) {
      fg.beginPath(); fg.arc(src.x, src.y, src.r, 0, Math.PI * 2); fg.fill();
    }
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.fog, 0, 0, W, H);

    // ---- 이하 화면 좌표 마커 ----
    toScreen();
    const ms = this.markerScale();
    const showLabels = z >= this.fitZoom * 2;
    const onScreen = (p, m) => p.x > -m && p.y > -m && p.x < this.w + m && p.y < this.h + m;

    // 도시별 주둔 부대 집계 (한 번만 계산)
    const garrison = new Map();
    for (const s of state.squads) {
      if (s.owner === 'enemy' && !state.visible.player.has(s.id)) continue;
      const b = squadCity(state, s);
      if (!b) continue;
      if (!garrison.has(b)) garrison.set(b, { player: 0, enemy: 0, gen: 0, selected: false });
      const g = garrison.get(b);
      g[s.owner]++;
      if (s.owner === 'player' && s.general) g.gen++;
      if (ui.selected.has(s.id)) g.selected = true;
    }

    for (const b of state.bases) {
      const p = this.worldToScreen(b.x, b.y);
      if (onScreen(p, 60)) drawBase(ctx, state, b, p, ms, showLabels || b.capital || b.owner === 'player', ui.selectedCityId === b.id, garrison.get(b));
    }

    for (const r of state.reinforcements) {
      if (r.owner !== 'player') continue;
      const p = this.worldToScreen(r.x, r.y);
      if (!onScreen(p, 10)) continue;
      ctx.fillStyle = '#93c5fd'; ctx.strokeStyle = '#111'; ctx.lineWidth = 1;
      for (let i = 0; i < Math.min(r.count, 6); i++) {
        ctx.beginPath(); ctx.arc(p.x + (i % 3) * 4 - 4, p.y + Math.floor(i / 3) * 4 - 2, 2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
    }

    // 상선: 아군은 항상, 적은 시야 안일 때만
    const vis = G.Sim.visionSources(state, 'player');
    for (const sh of state.ships || []) {
      if (sh.owner !== 'player' && !vis.some(v => G.Util.dist(v, sh) <= v.r)) continue;
      const p = this.worldToScreen(sh.x, sh.y);
      if (!onScreen(p, 20)) continue;
      ctx.font = `${Math.round(14 * ms)}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = OWNER_COLOR[sh.owner]; ctx.beginPath(); ctx.arc(p.x, p.y, 8 * ms, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.fillText('⛵', p.x, p.y + 1);
      ctx.textBaseline = 'alphabetic';
    }

    const order = state.squads.slice().sort((a, b) => (a.general ? 1 : 0) - (b.general ? 1 : 0));
    for (const s of order) {
      if (s.owner === 'enemy' && !state.visible.player.has(s.id)) continue;
      if (squadCity(state, s)) continue; // 도시 주둔 부대는 도시 배지로만 표시
      const p = this.worldToScreen(s.x, s.y);
      if (!onScreen(p, 40)) continue;
      drawSquad(ctx, state, s, p, this, ui.selected.has(s.id), ui.selected.has(s.id));
    }

    // 이펙트
    for (const fx of ui.fx) {
      const a = Math.max(0, fx.life / fx.max);
      const p = fx.screen ? fx : this.worldToScreen(fx.x, fx.y);
      ctx.globalAlpha = a;
      ctx.fillStyle = fx.color;
      ctx.font = 'bold 16px sans-serif';
      ctx.textAlign = 'center';
      ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.lineWidth = 3;
      ctx.strokeText(fx.text, p.x, p.y - 14 - (1 - a) * 24);
      ctx.fillText(fx.text, p.x, p.y - 14 - (1 - a) * 24);
      ctx.globalAlpha = 1;
    }

    if (ui.dragBox) {
      const a = this.worldToScreen(ui.dragBox.x0, ui.dragBox.y0), b = this.worldToScreen(ui.dragBox.x1, ui.dragBox.y1);
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.fillStyle = 'rgba(255,255,255,.1)';
      ctx.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
      ctx.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    }
  };

  function label(ctx, text, x, y, color, size) {
    ctx.font = `bold ${size || 11}px sans-serif`; ctx.textAlign = 'center';
    ctx.strokeStyle = 'rgba(0,0,0,.8)'; ctx.lineWidth = 3; ctx.fillStyle = color;
    ctx.strokeText(text, x, y); ctx.fillText(text, x, y);
  }

  function pill(ctx, text, x, y, bg, fg) {
    ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    const w = ctx.measureText(text).width + 8, h = 15;
    ctx.fillStyle = bg; ctx.strokeStyle = '#111'; ctx.lineWidth = 1.5;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y - h / 2, w, h, 7); else ctx.rect(x, y - h / 2, w, h);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = fg; ctx.fillText(text, x + 4, y + 0.5);
    ctx.textBaseline = 'alphabetic';
    return w;
  }

  function drawBase(ctx, state, b, p, ms, showName, selected, gar) {
    const r = (b.capital ? 10 : 7) * ms;
    if (gar && gar.selected) { // 선택한 부대가 주둔 중인 도시
      ctx.strokeStyle = '#facc15'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(p.x, p.y, r + 7, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.fillStyle = OWNER_COLOR[b.owner]; ctx.strokeStyle = selected ? '#facc15' : '#111'; ctx.lineWidth = selected ? 3 : 2;
    ctx.beginPath();
    if (b.capital) ctx.rect(p.x - r, p.y - r, r * 2, r * 2); else ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
    if (b.capital) label(ctx, '♛', p.x, p.y + 4 * ms, '#fff', Math.round(12 * ms));

    if (b.capture.by && b.capture.progress > 0) {
      ctx.strokeStyle = OWNER_COLOR[b.capture.by]; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(p.x, p.y, r + 5, -Math.PI / 2, -Math.PI / 2 + b.capture.progress / C.base.captureTime * Math.PI * 2); ctx.stroke();
    }
    if (showName) {
      label(ctx, b.name, p.x, p.y - r - 5, b.owner === 'player' ? '#dbeafe' : b.owner === 'enemy' ? '#fee2e2' : '#e5e7eb', 12);
      if (b.owner === 'player') {
        const icons = b.buildings.map(bd => (bd.buildLeft > 0 ? '🚧' : bd.type === 'barracks' ? '⚔️' : '🏹')).join('');
        const rs = b.reserve.sword + b.reserve.archer;
        const line = [icons, rs ? `예비 ${rs}` : ''].filter(Boolean).join(' ');
        if (line) label(ctx, line, p.x, p.y + r + 13, '#dbeafe', 10);
      }
    }
    // 주둔 부대 배지: 아군 ★장군 수(+일반 부대 수) / 적 부대 수
    if (gar) {
      let x = p.x + r + 3;
      if (gar.player) x += pill(ctx, gar.gen ? `★${gar.gen}${gar.player > gar.gen ? '+' + (gar.player - gar.gen) : ''}` : `${gar.player}부대`, x, p.y, '#1e3a8a', '#fde047') + 2;
      if (gar.enemy) pill(ctx, `적 ${gar.enemy}`, x, p.y, '#7f1d1d', '#fee2e2');
    }
  }

  function drawSquad(ctx, state, s, p, R, selected, showLabel) {
    const col = OWNER_COLOR[s.owner];
    const rad = R.squadRadius(s);
    const k = rad / 10;
    ctx.globalAlpha = s.hidden ? 0.5 : 1;

    if (s.surprise > 0) {
      ctx.fillStyle = 'rgba(245,158,11,.4)';
      ctx.beginPath(); ctx.arc(p.x, p.y, rad * 1.8, 0, Math.PI * 2); ctx.fill();
    }
    if (s.general && s.rallying && s.owner === 'player') {
      ctx.strokeStyle = 'rgba(147,197,253,.7)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(p.x, p.y, rad * (1.5 + (state.time * 1.5 % 1) * 0.6), 0, Math.PI * 2); ctx.stroke();
    }
    if (selected) {
      ctx.strokeStyle = '#facc15'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(p.x, p.y, rad * 1.5, 0, Math.PI * 2); ctx.stroke();
    }
    if (s.owner === 'player' && !s.supplied) {
      ctx.strokeStyle = '#f97316'; ctx.lineWidth = 2; ctx.setLineDash([2, 2]);
      ctx.beginPath(); ctx.arc(p.x, p.y, rad * 1.3, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    }

    ctx.fillStyle = col; ctx.strokeStyle = s.general ? '#fde047' : '#111'; ctx.lineWidth = s.general ? 2.5 : 1.5;
    ctx.beginPath();
    if (s.seg === 'sea') { // 해로 이동 중엔 배 모양
      ctx.moveTo(p.x - rad, p.y - rad * 0.2); ctx.lineTo(p.x + rad, p.y - rad * 0.2); ctx.lineTo(p.x + rad * 0.6, p.y + rad * 0.7); ctx.lineTo(p.x - rad * 0.6, p.y + rad * 0.7); ctx.closePath();
    } else if (s.type === 'sword') ctx.rect(p.x - rad, p.y - rad, rad * 2, rad * 2);
    else { ctx.moveTo(p.x, p.y - rad * 1.2); ctx.lineTo(p.x + rad * 1.1, p.y + rad * 0.9); ctx.lineTo(p.x - rad * 1.1, p.y + rad * 0.9); ctx.closePath(); }
    ctx.fill(); ctx.stroke();

    ctx.fillStyle = '#fff'; ctx.font = `bold ${Math.max(8, Math.round(11 * k))}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(s.type === 'sword' ? '칼' : '활', p.x, p.y + (s.type === 'sword' || s.seg === 'sea' ? 1 : 3 * k));
    ctx.textBaseline = 'alphabetic';
    if (s.general) label(ctx, '★', p.x, p.y - rad - 2, '#fde047', Math.round(12 * k));

    if (s.owner === 'player' && s.ambush) {
      ctx.strokeStyle = '#a3e635'; ctx.lineWidth = 1.5; ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.arc(p.x, p.y, rad * 1.9, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    }

    if (s.firing) {
      const t = G.Util.findSquad(state, s.targetId);
      if (t) {
        const q = R.worldToScreen(t.x, t.y);
        ctx.strokeStyle = s.owner === 'player' ? 'rgba(147,197,253,.85)' : 'rgba(252,165,165,.85)';
        ctx.lineWidth = s.type === 'archer' ? 1 : 2;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
      }
    }

    if (showLabel) {
      // 아군은 실제 인원, 적은 책사 정보로 축소/알 수 없음 표시
      const pr = G.Intel.perceiveSquad(state, 'player', s);
      let text = s.owner === 'player' ? `${pr.typeName} ${pr.count}${s.general ? '/' + s.cap : ''}` : `${pr.typeName} ${pr.count == null ? '?' : '~' + pr.count}`;
      if (s.general) text = `${s.general.name} Lv${s.general.level} · ` + text;
      if (s.owner === 'player' && s.hidden) text += ' (잠복)';
      label(ctx, text, p.x, p.y + rad + 12, s.owner === 'player' ? '#dbeafe' : '#fee2e2', 11);
    }

    if (s.owner === 'player') {
      const r = s.hp / s.maxHp, w = Math.max(16, rad * 2.4), y = p.y - rad - (s.general ? 16 : 6);
      ctx.fillStyle = '#111'; ctx.fillRect(p.x - w / 2, y, w, 3);
      ctx.fillStyle = r > 0.5 ? '#22c55e' : r > 0.25 ? '#eab308' : '#ef4444';
      ctx.fillRect(p.x - w / 2, y, w * r, 3);
    }
    ctx.globalAlpha = 1;
  }

  G.Renderer = Renderer;
})();
