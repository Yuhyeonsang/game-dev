var G = globalThis.G = globalThis.G || {};

G.Deck = {
  navigator: { name: '항해사', age: 28, look: { hair: 2, body: 5, hat: 1 } },
  stations: [
    { x: 45, y: 62, height: 24, label: '🧭 항로 편집', action: 'route-edit' },
    { x: 104, y: 31, height: 23, label: '🚪 함대/동료', action: 'deck-tab', arg: 'crew' },
    { x: 241, y: 89, height: 12, label: '📦 함선/교역', action: 'deck-tab', arg: 'ship' },
  ],

  enter() {
    this.player = { x: 148, y: 84, yaw: Math.PI / 4, walkTime: 0 };
    this.target = null;
    this.selected = null;
    this.layout = null;
  },

  step(dt) {
    if (!this.target || !this.layout) return;
    const p = this.player;
    const dx = this.target.x - p.x, dy = this.target.y - p.y;
    const distance = Math.hypot(dx + dy * 0.36, dy * 0.68);
    const advance = 95 * dt / this.layout.scale;
    if (distance <= advance) {
      p.x = this.target.x;
      p.y = this.target.y;
      this.target = null;
      return;
    }
    p.yaw = Math.atan2(dx + dy * 1.04, dy * 0.32 - dx);
    p.x += dx * advance / distance;
    p.y += dy * advance / distance;
    p.walkTime += dt;
  },

  near(station) {
    if (!station || this.target) return false;
    const [x, y] = this.layout.project(this.player.x, this.player.y);
    const [sx, sy] = this.layout.project(station.x, station.y);
    return Math.hypot(x - sx, y - sy) <= 28;
  },

  tap(x, y) {
    if (!this.layout) return;
    const { project, unproject, scale } = this.layout;
    const bubble = this.bubble;
    let station = null, best = 22;
    for (const point of this.stations) {
      const [sx, sy] = project(point.x, point.y);
      const distance = Math.hypot(x - sx, y - Math.max(sy - point.height * scale, Math.min(sy, y)));
      if (distance < best) { best = distance; station = point; }
    }
    if (this.near(this.selected) && bubble && x >= bubble.x && x <= bubble.x + bubble.w && y >= bubble.y && y <= bubble.y + 24) station = this.selected;
    if (station && station === this.selected && this.near(station)) {
      G.Sfx.play('tap');
      G.App.act(station.action, station.arg);
      return;
    }
    const [u, v] = unproject(x, y);
    if (!station && (u < 0 || u > 288 || v < 0 || v > 116)) return;
    this.selected = station;
    this.player.walkTime = 0;
    this.target = station || { x: Math.max(8, Math.min(280, u)), y: Math.max(8, Math.min(108, v)) };
  },

  draw(c, s, w, h, t) {
    if (w <= 0 || h <= 0) return;
    if (!this.player) this.enter();
    const scale = Math.min(w / 364, Math.max(1, h - 50) / 148);
    const ox = (w - 330 * scale) / 2, oy = 44 + (Math.max(1, h - 44) - 76 * scale) / 2;
    const project = (x, y, z = 0) => [ox + (x + y * 0.36) * scale, oy + (y * 0.68 - z) * scale];
    const unproject = (x, y) => {
      const v = (y - oy) / (0.68 * scale);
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
    const [wheel, cabin, cargo] = this.stations;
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

    const character = (o, x, y, yaw, walking, frame, color) => {
      const [sx, sy] = project(x, y), height = 45 * scale;
      const im = G.Crew3D && G.Crew3D.sprite(o, walking ? 'walk' : 'idle', yaw, frame);
      if (im) {
        const width = height * im.width / im.height;
        c.drawImage(im, sx - width / 2, sy - height * im.foot, width, height);
      } else {
        const hop = walking ? Math.abs(Math.sin(frame * Math.PI / 4)) * 3 * scale : 0;
        circle(sx, sy - 8 * scale - hop, 8 * scale, color);
      }
    };
    const crew = Object.values(s.officers || {}).filter(Boolean).concat(s.roster || []).slice(0, 3);
    const spots = [[70, 92], [160, 35], [265, 54]];
    crew.forEach((o, i) => {
      const [x, y] = spots[i];
      add(y, () => character(o, x, y, Math.PI / 4 + (i - 1) * 0.5, false, Math.floor((t + i * 0.7) * 1.5), '#a9c8aa'));
    });
    const p = this.player, walking = !!this.target;
    add(p.y, () => character(this.navigator, p.x, p.y, p.yaw, walking, Math.floor(walking ? p.walkTime * 8 : t * 1.5), '#f4cb76'));
    items.sort((a, b) => a.y - b.y).forEach(it => it.paint());
    rail([288, 0], [288, 116]);
    rail([0, 116], [288, 116]);

    const [px, py] = project(p.x, p.y);
    if (!this.target && !this.near(this.selected)) {
      this.selected = this.stations.find(station => this.near(station)) || null;
    }
    if (this.near(this.selected)) {
      const label = this.selected.label;
      c.font = '700 12px system-ui, sans-serif';
      const width = c.measureText(label).width + 16;
      const x = Math.max(2, Math.min(w - width - 2, px - width / 2)), y = Math.max(43, py - 51 * scale - 24);
      this.bubble = { x, y, w: width };
      const tail = Math.max(x + 7, Math.min(x + width - 7, px));
      polygon([[tail - 5, y + 23], [tail + 5, y + 23], [tail, y + 29]], '#112b3d');
      c.fillStyle = '#112b3d'; c.fillRect(x, y, width, 24);
      G.Render.text(c, label, x + width / 2, y + 12, '#fff1cf', 12, 'center', true);
    }
    c.restore();
  },
};
