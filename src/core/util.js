var G = globalThis.G = globalThis.G || {};

G.Util = {
  dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); },
  clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; },
  other(owner) { return owner === 'player' ? 'enemy' : 'player'; },

  // 상태에 저장되는 결정적 난수 (재현 가능한 테스트용)
  rand(state) {
    const s = (Math.imul(state.seed >>> 0, 1664525) + 1013904223) >>> 0;
    state.seed = s;
    return s / 4294967296;
  },

  tileAt(map, x, y) {
    const c = Math.floor(x / map.tile), r = Math.floor(y / map.tile);
    if (c < 0 || r < 0 || c >= map.cols || r >= map.rows) return 'ocean';
    return map.tiles[r * map.cols + c];
  },
  terrainAt(map, x, y) { return G.CONFIG.terrain[G.Util.tileAt(map, x, y)]; },

  nearestTile(map, x, y, type) {
    let best = null, bd = Infinity;
    for (let r = 0; r < map.rows; r++) {
      for (let c = 0; c < map.cols; c++) {
        if (map.tiles[r * map.cols + c] !== type) continue;
        const px = c * map.tile + map.tile / 2, py = r * map.tile + map.tile / 2;
        const d = Math.hypot(px - x, py - y);
        if (d < bd) { bd = d; best = { x: px, y: py }; }
      }
    }
    return best;
  },

  // 해당 지점이 바다면 가장 가까운 육지 칸 중심으로 옮긴다
  nearestLand(map, x, y) {
    if (G.Util.tileAt(map, x, y) !== 'ocean') return { x, y };
    const c0 = Math.floor(x / map.tile), r0 = Math.floor(y / map.tile);
    for (let R = 1; R < 30; R++) {
      let best = null, bd = Infinity;
      for (let r = r0 - R; r <= r0 + R; r++) for (let c = c0 - R; c <= c0 + R; c++) {
        if (c < 0 || r < 0 || c >= map.cols || r >= map.rows) continue;
        if (map.tiles[r * map.cols + c] === 'ocean') continue;
        const px = c * map.tile + map.tile / 2, py = r * map.tile + map.tile / 2;
        const d = Math.hypot(px - x, py - y);
        if (d < bd) { bd = d; best = { x: px, y: py }; }
      }
      if (best) return best;
    }
    return { x, y };
  },

  findSquad(state, id) {
    if (id == null) return null;
    for (const s of state.squads) if (s.id === id) return s;
    return null;
  },
  findBase(state, id) { return state.bases.find(b => b.id === id) || null; },
};
