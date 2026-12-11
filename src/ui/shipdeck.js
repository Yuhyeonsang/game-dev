var G = globalThis.G = globalThis.G || {};

G.Deck = {
  navigator: { name: '항해사', age: 28, look: { hair: 2, body: 5, hat: 1 } },
  stations: [
    { x: 45, y: 62, height: 24, label: '⛵ 조타륜 · 배 밖', action: 'scene', arg: 'sail' },
    { x: 104, y: 31, height: 23, label: '🚪 함대/동료', action: 'deck-tab', arg: 'crew' },
    { x: 175, y: 62, height: 14, label: '📦 화물칸', action: 'deck-tab', arg: 'cargo' },
    { x: 241, y: 105, height: 12, label: '🎣 낚시', action: 'deck-fish' },
  ],

  start: [148, 84],
  bounds: [8, 280, 8, 108],

  enter() {
    this.player = { x: this.start[0], y: this.start[1], yaw: Math.PI / 4, walkTime: 0, walking: false };
    this.selected = null;
    this.layout = null;
    this.bubble = null;
    if (G.Input) G.Input.deckJoy = null;
  },

  step(dt) {
    if (!this.layout || !G.Input) return;
    const p = this.player;
    const [dx, dy] = G.Input.readDeck();
    const wasWalking = p.walking;
    p.walking = false;
    if (!dx && !dy) return;

    const { project, unproject } = this.layout;
    const [sx, sy] = project(p.x, p.y);
    const speed = this.walkSpeed ? this.walkSpeed * this.layout.scale : 95;
    const [x, y] = unproject(sx + dx * speed * dt, sy + dy * speed * dt);
    const [left, right, top, bottom] = this.bounds;
    const next = [Math.max(left, Math.min(right, x)), Math.max(top, Math.min(bottom, y))];
    if (!this.blocks?.(next[0], p.y)) p.x = next[0];
    if (!this.blocks?.(p.x, next[1])) p.y = next[1];
    const [nextX, nextY] = project(p.x, p.y);
    const moveX = nextX - sx, moveY = nextY - sy;
    p.walking = Math.hypot(moveX, moveY) > 1e-6;
    if (p.walking) {
      p.yaw = Math.atan2(moveX + moveY, moveY - moveX);
      p.walkTime = (wasWalking ? p.walkTime : 0) + dt;
    }
  },

  near(station) {
    if (!station || !this.layout) return false;
    const [x, y] = this.layout.project(this.player.x, this.player.y);
    const [sx, sy] = this.layout.project(station.x, station.y);
    return Math.hypot(x - sx, y - sy) <= 28;
  },

  tap(x, y) {
    if (!this.layout) return;
    const { project, scale } = this.layout;
    const hits = rect => rect && x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h;
    let station = null;
    if (this.near(this.selected) && hits(this.bubble)) {
      station = this.selected;
    } else {
      let best = 22;
      for (const point of this.stations) {
        if (!this.near(point)) continue;
        const [sx, sy] = project(point.x, point.y);
        const distance = Math.hypot(x - sx, y - Math.max(sy - point.height * scale, Math.min(sy, y)));
        if (distance < best) { best = distance; station = point; }
      }
    }
    if (!station) return;
    this.open(station);
  },

  open(station = this.selected) {
    if (!this.near(station) || G.App.inputBlocked()) return;
    G.Sfx.play('tap');
    if (!G.App.s.settings.manual && station.action === 'market-open') G.App.act('panel', 'trade');
    else G.App.act(station.action, station.arg);
  },

  character(c, o, x, y, yaw, walking, frame, color) {
    const { project, scale } = this.layout;
      const [sx, sy] = project(x, y), height = 45 * scale;
      const im = G.Crew3D && G.Crew3D.sprite(o, walking ? 'walk' : 'idle', yaw, frame);
      if (im) {
        const width = height * im.width / im.height;
        c.drawImage(im, sx - width / 2, sy - height * im.foot, width, height);
      } else {
        const hop = walking ? Math.abs(Math.sin(frame * Math.PI / 4)) * 3 * scale : 0;
        c.fillStyle = color;
        c.beginPath(); c.arc(sx, sy - 8 * scale - hop, 8 * scale, 0, 2 * Math.PI); c.fill();
      }
  },

  drawInteraction(c, s, w) {
    const { project, scale } = this.layout, p = this.player;
    this.bubble = null;
    const [px, py] = project(p.x, p.y);
    if (!this.near(this.selected)) {
      this.selected = this.stations.find(station => this.near(station)) || null;
    }
    if (this.near(this.selected)) {
      const label = !s.settings.manual && this.selected.action === 'market-open' ? '📦 함선/교역' : this.selected.label;
      c.font = '700 13px system-ui, sans-serif';
      const width = c.measureText(label).width + 16;
      const x = Math.max(2, Math.min(w - width - 2, px - width / 2)), y = Math.max(43, py - 51 * scale - 24);
      this.bubble = { x, y, w: width, h: 24 };
      const tail = Math.max(x + 7, Math.min(x + width - 7, px));
      c.fillStyle = '#112b3d';
      c.beginPath(); c.moveTo(tail - 5, y + 23); c.lineTo(tail + 5, y + 23);
      c.lineTo(tail, y + 29); c.fill();
      c.fillStyle = '#112b3d'; c.fillRect(x, y, width, 24);
      G.Render.text(c, label, x + width / 2, y + 12, '#fff1cf', 13, 'center', true);

    }
  },

  draw(c, s, w, h, t) {
    if (w <= 0 || h <= 0) return;
    if (!this.player) this.enter();
    const yScale = 0.9;
    const scale = Math.min(w / 364, Math.max(1, h - 110) / 148);
    const ox = (w - 330 * scale) / 2, oy = (h - 96 * scale) / 2;
    const project = (x, y, z = 0) => [ox + (x + y * 0.36) * scale, oy + (y * yScale - z) * scale];
    const unproject = (x, y) => {
      const v = (y - oy) / (yScale * scale);
      return [(x - ox) / scale - v * 0.36, v];
    };
    this.layout = { project, unproject, scale };
    this.bubble = null;

    const polygon = (points, fill, stroke) => {
      c.beginPath();
      c.moveTo(...points[0]);
      for (const p of points.slice(1)) c.lineTo(...p);
      c.closePath();
      c.fillStyle = fill;
      c.fill();
      if (stroke) { c.strokeStyle = stroke; c.lineWidth = 1; c.stroke(); }
    };
    const circle = (x, y, r, color) => {
      c.fillStyle = color;
      c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
    };
    const quad = (x0, y0, x1, y1, z = 0) => [project(x0, y0, z), project(x1, y0, z), project(x1, y1, z), project(x0, y1, z)];
    const box = (x, y, width, depth, height, top, front, side) => {
      const base = quad(x, y, x + width, y + depth), cap = quad(x, y, x + width, y + depth, height);
      polygon([base[1], base[2], cap[2], cap[1]], side, '#4b2e20');
      polygon([base[2], base[3], cap[3], cap[2]], front, '#4b2e20');
      polygon(cap, top, '#4b2e20');
    };
    const rail = (a, b) => {
      const points = [project(...a), project(...b), project(...b, 9), project(...a, 9)];
      polygon(points, '#743d26', '#44271e');
      c.strokeStyle = '#d79e5c'; c.lineWidth = 2;
      c.beginPath(); c.moveTo(...points[3]); c.lineTo(...points[2]); c.stroke();
    };

    c.save();
    const sea = c.createLinearGradient(0, 0, 0, h);
    sea.addColorStop(0, '#267287'); sea.addColorStop(1, '#113e5b');
    c.fillStyle = sea; c.fillRect(0, 0, w, h);
    c.strokeStyle = 'rgba(181,238,241,.28)'; c.lineWidth = 1;
    c.beginPath();
    for (let i = 0; i < 40; i++) {
      const x = (i * 73 + t * (18 + i % 5 * 3)) % (w + 64) - 42;
      const y = (i * 37 % 127) / 127 * h;
      c.moveTo(x, y); c.quadraticCurveTo(x + 10, y - 4, x + 20 + i % 18, y);
    }
    c.stroke();

    polygon([project(0, 0), project(288, 0), project(311, 54), project(288, 116, -15), project(0, 116, -15), project(-13, 60)], '#553529', '#32221c');
    for (let y = 0; y < 116; y += 8) {
      polygon(quad(0, y, 288, Math.min(y + 8, 116)), y % 16 ? '#ac784a' : '#bd8956', '#805536');
      for (let x = 34 + y % 24; x < 288; x += 75) {
        c.beginPath(); c.moveTo(...project(x, y)); c.lineTo(...project(x, Math.min(y + 8, 116))); c.stroke();
      }
    }
    rail([0, 0], [288, 0]);
    rail([0, 0], [0, 116]);

    const items = [];
    const add = (y, paint) => items.push({ y, paint });
    const [wheel, cabin, cargo, fishing] = this.stations;
    add(wheel.y, () => {
      const [x, y] = project(wheel.x, wheel.y, wheel.height), r = 12 * scale;
      c.fillStyle = '#714521'; c.fillRect(x - 3 * scale, y, 6 * scale, wheel.height * scale);
      c.strokeStyle = '#503022'; c.lineWidth = 3 * scale;
      c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2);
      for (let i = 0; i < 8; i++) {
        const angle = i * Math.PI / 4;
        c.moveTo(x, y); c.lineTo(x + Math.cos(angle) * r * 1.3, y + Math.sin(angle) * r * 1.3);
      }
      c.stroke();
      circle(x, y, 3 * scale, '#dfae61');
    });
    add(cabin.y, () => {
      box(81, 6, 46, 25, cabin.height, '#835539', '#63402a', '#523321');
      polygon([project(96, 31), project(112, 31), project(112, 31, 19), project(96, 31, 19)], '#39281d', '#b47c47');
      circle(...project(108, 31, 8), 1.5 * scale, '#e0ac55');
    });
    add(cargo.y, () => {
      box(226, 66, 29, 23, 18, '#d6a369', '#a77542', '#80552f');
      for (const x of [232, 249]) polygon([project(x, 89), project(x + 3, 89), project(x + 3, 89, 18), project(x, 89, 18)], '#704824');
    });
    for (const [x, y] of [[135, 55], [207, 40]]) add(y, () => {
      const [sx, sy] = project(x, y);
      circle(sx, sy, 10 * scale, '#69412b');
      circle(sx, sy, 6 * scale, '#d19b59');
    });
    for (const [x, y, direction] of [[174, 20, -1], [184, 104, 1]]) add(y, () => {
      const [sx, sy] = project(x, y, 8), [mx, my] = project(x, y + 17 * direction, 9);
      box(x - 8, y - 5, 16, 10, 6, '#9c5b32', '#754126', '#604025');
      c.lineCap = 'round'; c.lineWidth = 8 * scale; c.strokeStyle = '#303b43';
      c.beginPath(); c.moveTo(sx, sy); c.lineTo(mx, my); c.stroke();
      c.lineCap = 'butt';
      circle(mx, my, 4 * scale, '#55636b');
      circle(mx, my, 2.3 * scale, '#18232b');
    });

    const crew = Object.values(s.officers || {}).filter(Boolean).concat(s.roster || []).slice(0, 3);
    const spots = [[70, 92], [160, 35], [265, 54]];
    crew.forEach((o, i) => {
      const [x, y] = spots[i];
      add(y, () => this.character(c, o, x, y, Math.PI / 4 + (i - 1) * 0.5, false, Math.floor((t + i * 0.7) * 1.5), '#a9c8aa'));
    });
    const p = this.player, walking = p.walking;
    add(p.y, () => this.character(c, this.navigator, p.x, p.y, p.yaw, walking, Math.floor(walking ? p.walkTime * 8 : t * 1.5), '#f4cb76'));
    items.sort((a, b) => a.y - b.y).forEach(it => it.paint());
    rail([288, 0], [288, 116]);
    rail([0, 116], [288, 116]);
    G.Render.text(c, fishing.label, ...project(fishing.x, fishing.y, fishing.height), '#fff1cf', 13, 'center', true);

    this.drawInteraction(c, s, w);
    c.restore();
  },
};
