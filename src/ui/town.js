var G = globalThis.G = globalThis.G || {};

G.Town = {
  navigator: G.Deck.navigator,
  start: [142, 112],
  bounds: [10, 278, 57, 160],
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
  stations: [
    { x: 37, y: 56, height: 45, label: '📦 교역소', action: 'market-open' },
    { x: 108, y: 56, height: 45, label: '🍺 주점', action: 'town-tavern' },
    { x: 180, y: 56, height: 45, label: '⚒ 조선소', action: 'panel', arg: 'ship' },
    { x: 250, y: 56, height: 45, label: '📜 계약소', action: 'panel', arg: 'contracts' },
    { x: 234, y: 105, height: 20, label: '📋 광장 게시판', action: 'panel', arg: 'bulletin' },
    { x: 142, y: 154, height: 16, label: '⛵ 선착장', action: 'scene', arg: 'sail' },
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
  },

  step: G.Deck.step,
  near: G.Deck.near,
  tap: G.Deck.tap,
  open: G.Deck.open,
  character: G.Deck.character,
  drawInteraction: G.Deck.drawInteraction,

  draw(c, s, w, h, t) {
    if (w <= 0 || h <= 0) return;
    const port = G.DATA.portById[this.port];
    const [roof, flag, eave, rise, depth] = this.palettes[port.nation] || this.palettes.malay;
    const scale = Math.min(w / 350, Math.max(1, h - 118) / 200);
    const ox = (w - 337 * scale) / 2, oy = (h - 142 * scale) / 2;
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
    polygon('#544b48', [[0, 120], [288, 120], [288, 120, -8], [0, 120, -8]]);
    ground('#ad9479', 0, 16, 288, 120);
    for (let y = 56; y < 120; y += 8) {
      for (let x = 0; x < 288; x += 16) {
        ground((x / 16 + y / 8) % 3 === 0 ? '#bfa88b' : '#b49b81', x, y, x + 16, y + 8, '#9f8871');
      }
    }
    for (let y = 120; y < 164; y += 6) ground('#ae7950', 2, y, 285, y + 6, '#77543e');

    for (const station of this.stations.slice(0, 4)) {
      const { x, y } = station, a = x - 24, b = x + 24, back = y - depth, wall = 25;
      const ridge = (back + y) / 2;
      polygon('#a88a69', [[b, back], [b, y], [b, y, wall], [b, back, wall]], '#6e503c');
      polygon('#e1c5a0', [[a, y], [b, y], [b, y, wall], [a, y, wall]], '#6e503c');
      polygon('#684836', [[x - 6, y], [x + 6, y], [x + 6, y, 15], [x - 6, y, 15]]);
      polygon(roof, [[a, back, wall], [b, back, wall], [b + eave / 2, ridge, wall + rise], [a - eave / 2, ridge, wall + rise]], '#48352f');
      polygon(roof, [[a - eave, y + 2, wall], [b + eave, y + 2, wall], [b + eave / 2, ridge, wall + rise], [a - eave / 2, ridge, wall + rise]], '#48352f');
      sign(station.label.slice(station.label.indexOf(' ') + 1), x, y, wall - 1);
    }
    polygon('#614334', [[11, 55], [13, 55], [13, 55, 61], [11, 55, 61]]);
    polygon(flag, [[13, 55, 61], [34, 55, 60 + Math.sin(t * 2)], [30, 55, 51], [13, 55, 50]]);
    sign(port.name, 145, 15, 28);

    // 계류선의 선체, 갑판, 돛과 부두로 이어지는 발판
    const hull = [[85, 177], [96, 166], [182, 166], [202, 177], [188, 188], [95, 188]];
    polygon('#503328', hull.map(([x, y]) => [x, y + 5]), '#3a2925');
    polygon('#c28b52', hull, '#55392b');
    ground('#d4a26b', 130, 158, 153, 175, '#734e37');
    polygon('#704c33', [[162, 182], [164, 182], [164, 182, 43], [162, 182, 43]]);
    polygon('#efe0b7', [[164, 182, 42], [185, 182, 14], [164, 182, 14]], '#9e835d');

    const board = this.stations[4];
    const items = [{ y: board.y, paint: () => {
      for (const x of [board.x - 16, board.x + 14]) {
        polygon('#674837', [[x, board.y], [x + 2, board.y], [x + 2, board.y, 23], [x, board.y, 23]]);
      }
      sign('게시판', board.x, board.y, 16);
    } }];
    this.residents.forEach((resident, i) => {
      const phase = t * .42 + i * 2;
      const x = 56 + i * 75 + Math.sin(phase) * 22, y = 84 + Math.cos(phase) * 9;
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
