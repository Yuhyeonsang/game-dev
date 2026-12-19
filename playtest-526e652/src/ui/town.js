var G = globalThis.G = globalThis.G || {};

G.Town = {
  navigator: G.Deck.navigator,
  start: [420, 665],
  bounds: [34, 806, 75, 708],
  walkSpeed: 152,
  palettes: {
    // 지붕 색, 깃발 색, 처마 돌출, 지붕 높이, 건물 깊이
    ming: ['#a94136', '#f0bc52', 8, 16, 24],
    japan: ['#354e65', '#e97265', 9, 12, 23],
    malay: ['#95603e', '#f5cf80', 5, 25, 18],
    joseon: ['#3f5a58', '#e9dfb1', 10, 10, 22],
    ryukyu: ['#bb624a', '#80d1c6', 6, 9, 26],
    portugal: ['#cb7544', '#69a884', 2, 17, 25],
    spain: ['#a65a43', '#f0a444', 1, 22, 26],
    daiviet: ['#8c513c', '#ee8e53', 8, 16, 20],
    siam: ['#aa6b35', '#edbe68', 5, 31, 17],
    brunei: ['#447e66', '#e7c45f', 4, 24, 19],
    banten: ['#714a3f', '#a9bd82', 7, 23, 18],
    ternate: ['#583e52', '#dab5e3', 7, 20, 21],
    aceh: ['#357372', '#b8e1ae', 6, 29, 16],
    kotte: ['#935533', '#eda279', 10, 14, 24],
    calicut: ['#744336', '#91bfd6', 11, 22, 22],
  },
  services: [
    { x: 350, y: 555, height: 56, building: true, label: '📦 교역소 중계상', action: 'market-open' },
    { x: 555, y: 437, height: 56, building: true, label: '🍺 주점', action: 'town-tavern' },
    { x: 508, y: 607, height: 56, building: true, label: '⚒ 조선소', action: 'panel', arg: 'ship' },
    { x: 275, y: 437, height: 56, building: true, label: '📜 계약소', action: 'panel', arg: 'contracts' },
    { x: 481, y: 489, height: 20, label: '📋 광장 게시판', action: 'panel', arg: 'bulletin' },
    { x: 420, y: 703, height: 16, label: '⛵ 선착장', action: 'scene', arg: 'sail' },
  ],
  residents: [
    { name: '상인', age: 32, look: { hair: 1, body: 3, hat: 0 } },
    { name: '어부', age: 47, look: { hair: 4, body: 2, hat: 1 } },
    { name: '주민', age: 22, look: { hair: 3, body: 1, hat: 0 } },
  ],

  canEnter(s) {
    return !s.exp && !s.voyage.sailing && (!s.settings.manual || s.voyage.docked);
  },

  enter(port) {
    this.port = port;
    G.Deck.enter.call(this);
    const columns = [340, 500, 180, 660, 90];
    const shops = G.DATA.portById[port].shops.map((shop, i) => ({
      x: columns[i % columns.length], y: i < columns.length ? 305 : 167,
      height: 56, building: true, label: shop.icon + ' ' + shop.name,
      action: 'market-shop', arg: shop.id,
    }));
    const workshops = G.App.s.settings.manual ? G.Craft.stations(port).map(([type, info], i) => ({
      x: i ? 650 : 193, y: 563, height: 56, building: true,
      label: info.icon + ' ' + info.name, action: 'craft-open', arg: type,
    })) : [];
    this.stations = this.services.concat(shops, workshops);
    this.camera = { p: this.cameraPoint(), cam: null };
    this.dockAmbient = { time: 0, last: null };
    this.calmDock ||= globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  },

  cameraPoint() {
    const { x, y } = this.player;
    return { x: x + y * .28, y: y * .8 };
  },

  step(dt) {
    G.Deck.step.call(this, dt);
    this.camera.p = this.cameraPoint();
    G.Render.followCam(this.camera, dt, { lead: 0, deadX: 17, deadY: 12, ease: 7 });
  },

  blocks(x, y) {
    return (y > 646 && Math.abs(x - 420) > 31) || this.stations.some(station =>
      station.building && Math.abs(x - station.x) < 35 && y < station.y && y > station.y - 29);
  },

  near(station) {
    if (!station || !this.layout) return false;
    const dx = this.player.x - station.x, dy = this.player.y - station.y;
    return Math.hypot(dx + dy * .28, dy * .8) <= 29 && (!station.building || dy >= -4);
  },
  tap: G.Deck.tap,
  routeTo: G.Deck.routeTo,
  cancelWalk: G.Deck.cancelWalk,
  closest: G.Deck.closest,
  drawFootprints: G.Deck.drawFootprints,
  open: G.Deck.open,
  character: G.Deck.character,
  drawInteraction: G.Deck.drawInteraction,

  draw(c, s, w, h, t) {
    if (w <= 0 || h <= 0) return;
    const port = G.DATA.portById[this.port];
    const [roof, flag, eave, rise, depth] = this.palettes[port.nation] || this.palettes.malay;
    const scale = Math.min(1.7, Math.max(w / 510, h / 540, .8));
    const visible = G.App.view.market && G.MarketUI.tradeBounds;
    const beside = visible && visible.left > w / 2;
    const sw = (beside ? visible.left : w) / scale;
    const sh = (visible && !beside ? visible.top : h) / scale;
    const cam = this.camera.cam || this.camera.p;
    const fit = (position, span, min, max) => span >= max - min ? (min + max) / 2
      : Math.max(min + span / 2, Math.min(max - span / 2, position));
    const ox = (sw / 2 - fit(cam.x, sw, 20, 1030)) * scale;
    const oy = (sh / 2 - fit(cam.y, sh, 0, 640)) * scale;
    const project = (x, y, z = 0) => [ox + (x + y * .28) * scale, oy + (y * .8 - z) * scale];
    const unproject = (x, y) => {
      const v = (y - oy) / (.8 * scale);
      return [(x - ox) / scale - v * .28, v];
    };
    this.layout = { project, unproject, scale };
    const polygon = (fill, points, stroke) => {
      c.beginPath(); c.moveTo(...project(...points[0]));
      for (const point of points.slice(1)) c.lineTo(...project(...point));
      c.closePath(); c.fillStyle = fill; c.fill();
      if (stroke) { c.strokeStyle = stroke; c.lineWidth = 1; c.stroke(); }
    };
    const ground = (fill, x, y, right, bottom, stroke) =>
      polygon(fill, [[x, y], [right, y], [right, bottom], [x, bottom]], stroke);
    const sign = (label, x, y, z) => {
      const [sx, sy] = project(x, y, z);
      if (sy < -10 || sy > h + 10 || sx < -120 || sx > w + 120) return;
      c.font = '700 13px system-ui';
      const width = c.measureText(label).width + 10;
      c.fillStyle = '#342a23'; c.fillRect(sx - width / 2, sy - 9, width, 18);
      G.Render.text(c, label, sx, sy, '#fff1cf', 13, 'center', true);
    };

    c.save();
    const sea = c.createLinearGradient(0, 0, 0, h);
    sea.addColorStop(0, '#255d65'); sea.addColorStop(1, '#10354f');
    c.fillStyle = sea; c.fillRect(0, 0, w, h);
    c.beginPath(); c.strokeStyle = 'rgba(181,238,241,.28)';
    for (let i = 0; i < 40; i++) {
      const x = (i * 73 + t * 13) % (w + 40) - 25, y = (i * 37 % 127) / 127 * h;
      c.moveTo(x, y); c.quadraticCurveTo(x + 8, y - 3, x + 19, y);
    }
    c.stroke();
    polygon('#544b48', [[15, 646], [825, 646], [825, 646, -9], [15, 646, -9]]);
    ground('#748367', 15, 54, 825, 646, '#4c5c48');
    // Distinct paving separates the shopping row, civic plaza, and waterfront.
    ground('#928474', 49, 111, 790, 327, '#6b6156');
    ground('#8b9975', 39, 340, 801, 517, '#67775d');
    ground('#c1a487', 50, 523, 792, 645, '#877361');
    ground('#bda485', 370, 93, 470, 646);
    ground('#a9947e', 237, 408, 605, 516, '#776858');
    for (const y of [130, 237, 268, 380]) ground('#bda485', 48, y, 785, y + 48);
    if (!this.plazaTiles) {
      this.plazaTiles = [new Path2D(), new Path2D()];
      for (let y = 412; y < 516; y += 12) {
        for (let x = 239; x < 599; x += 20) this.plazaTiles[Number((x + y) % 3 === 0)].rect(x, y, 20, 12);
      }
    }
    c.save();
    c.transform(scale, 0, .28 * scale, .8 * scale, ox, oy);
    c.strokeStyle = '#9f8871';
    c.lineWidth = 1 / scale;
    this.plazaTiles.forEach((tiles, index) => {
      c.fillStyle = index ? '#b49b81' : '#bfa88b';
      c.fill(tiles);
      c.stroke(tiles);
    });
    c.restore();
    for (let y = 646; y < 714; y += 7) ground('#ae7950', 384, y, 456, y + 7, '#77543e');
    for (const [x, y, label] of [[420, 365, '상점 거리 ↑'], [420, 528, '광장 ↑'], [420, 641, port.name + ' 부두']]) {
      sign(label, x, y, 0);
    }
    for (let y = 90; y <= 620; y += 42) {
      for (const x of [42, 797]) {
        const [sx, sy] = project(x, y);
        c.fillStyle = '#566f50'; c.beginPath();
        c.ellipse(sx, sy - 8 * scale, 12 * scale, 9 * scale, 0, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#8a9b6c'; c.beginPath();
        c.ellipse(sx - 3 * scale, sy - 12 * scale, 8 * scale, 5 * scale, 0, 0, Math.PI * 2); c.fill();
      }
    }

    for (const station of this.stations) {
      if (!station.building) continue;
      const [x, y] = project(station.x, station.y + 9);
      c.fillStyle = 'rgba(60,48,36,.35)'; c.beginPath();
      c.ellipse(x, y, 13 * scale, 5 * scale, 0, 0, Math.PI * 2); c.fill();
      c.strokeStyle = this.near(station) ? '#fff0b7' : '#dac5a1';
      c.lineWidth = this.near(station) ? 2 : 1; c.stroke();
    }
    this.drawFootprints(c);
    const items = this.stations.filter(station => station.building).map(station => ({ y: station.y, paint: () => {
      const { x, y } = station, a = x - 32, b = x + 32, back = y - depth, wall = 30;
      const ridge = (back + y) / 2;
      polygon('#a88a69', [[b, back], [b, y], [b, y, wall], [b, back, wall]], '#6e503c');
      polygon('#e1c5a0', [[a, y], [b, y], [b, y, wall], [a, y, wall]], '#6e503c');
      polygon('#684836', [[x - 6, y], [x + 6, y], [x + 6, y, 15], [x - 6, y, 15]]);
      polygon(roof, [[a, back, wall], [b, back, wall], [b + eave / 2, ridge, wall + rise], [a - eave / 2, ridge, wall + rise]], '#48352f');
      polygon(roof, [[a - eave, y + 2, wall], [b + eave, y + 2, wall], [b + eave / 2, ridge, wall + rise], [a - eave / 2, ridge, wall + rise]], '#48352f');
      sign(station.label, x, y, wall - 1);
    } }));
    for (const x of [360, 480]) {
      polygon('#614334', [[x, 627], [x + 2, 627], [x + 2, 627, 54], [x, 627, 54]]);
      polygon(flag, [[x + 2, 627, 54], [x + 25, 627, 53 + Math.sin(t * 2)], [x + 20, 627, 44], [x + 2, 627, 43]]);
    }

    // 계류선의 선체, 갑판, 돛과 부두로 이어지는 발판
    const hull = [[363, 734], [374, 720], [460, 720], [480, 734], [466, 749], [373, 749]];
    polygon('#503328', hull.map(([x, y]) => [x, y + 5]), '#3a2925');
    polygon('#c28b52', hull, '#55392b');
    ground('#d4a26b', 406, 711, 432, 729, '#734e37');
    polygon('#704c33', [[438, 736], [440, 736], [440, 736, 43], [438, 736, 43]]);
    polygon('#efe0b7', [[440, 736, 42], [461, 736, 14], [440, 736, 14]], '#9e835d');

    // One small working dock scene; decorative only and outside the main gangway.
    const ambient = this.dockAmbient;
    const movingDock = !this.calmDock?.matches && !G.App.inputBlocked?.() && !globalThis.document?.hidden;
    if (movingDock && ambient.last != null) ambient.time += Math.max(0, Math.min(.05, t - ambient.last));
    ambient.last = t;
    const [dockX, dockY] = project(346, 618);
    if (dockX > -105 && dockX < w + 105 && dockY > -55 && dockY < h + 55) {
      const bale = (x, y, z = 0, wide = 13) => {
        const a = x - wide / 2, b = x + wide / 2;
        polygon('#a67949', [[a,y,z],[b,y,z],[b,y,z + 8],[a,y,z + 8]], '#634b3a');
        polygon('#d0a967', [[a,y,z + 8],[b,y,z + 8],[b,y - 6,z + 8],[a,y - 6,z + 8]], '#634b3a');
        polygon('#735644', [[x - 1,y,z],[x + 1,y,z],[x + 1,y,z + 8],[x - 1,y,z + 8]]);
      };
      items.push({ y: 625, paint: () => {
        ground('#6f5844', 319, 614, 346, 625);
        bale(327, 623, 2); bale(340, 623, 2); bale(333, 622, 10, 11);
      } });
      const phase = ambient.time * .7;
      const direction = Math.cos(phase) >= 0 ? 1 : -1;
      const x = 355 + 16 * Math.sin(phase), y = 618;
      const walking = movingDock && Math.abs(Math.cos(phase)) > .22;
      items.push({ y, paint: () => {
        this.character(c, this.residents[1], x, y, direction > 0 ? Math.PI * .75 : -Math.PI * .25,
          walking, Math.floor(ambient.time * 6), '#e1bd83');
        if (direction < 0 || !movingDock) bale(x - 6, y + 1, 12, 9);
      } });
    }

    const board = this.services[4];
    items.push({ y: board.y, paint: () => {
      for (const x of [board.x - 16, board.x + 14]) {
        polygon('#674837', [[x, board.y], [x + 2, board.y], [x + 2, board.y, 23], [x, board.y, 23]]);
      }
      sign('게시판', board.x, board.y, 16);
    } });
    this.residents.forEach((resident, i) => {
      const phase = t * .42 + i * 2;
      const x = 315 + i * 112 + Math.sin(phase) * 22, y = 469 + Math.cos(phase) * 9;
      const dx = Math.cos(phase) * 22 - Math.sin(phase) * 9 * .28, dy = -Math.sin(phase) * 9 * .8;
      const yaw = Math.atan2(dx + dy, dy - dx);
      items.push({ y, paint: () => this.character(c, resident, x, y, yaw, true, Math.floor(t * 4), '#b2d0c1') });
    });
    const p = this.player;
    items.push({ y: p.y, paint: () => this.character(c, this.navigator, p.x, p.y, p.yaw,
      p.walking, Math.floor(p.walking ? p.walkTime * 8 : t * 1.5), '#f4cb76') });
    items.sort((a, b) => a.y - b.y).forEach(item => item.paint());
    this.drawInteraction(c, s, w);
    c.restore();
  },
};
