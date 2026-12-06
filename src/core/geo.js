// 세계지도: 투영, 국가 윤곽 → 지형 격자 래스터화, 도시 주변 지형 → 자원 수급량
var G = globalThis.G = globalThis.G || {};

(function () {
  const C = G.CONFIG;
  let cache = null;
  let polyCache = null;

  // 날짜변경선을 넘는 링(피지·러시아 동단)은 경도가 ±360 튄다 → 연속이 되도록 펴고,
  // 지도 범위(-180~180) 밖으로 넘친 폴리곤은 반대편으로 옮긴 복제본을 추가한다.
  function unwrappedPolygons(world) {
    if (polyCache && polyCache.world === world) return polyCache.polys;
    const polys = [];
    for (const country of world.countries) {
      for (const poly of country.p) {
        let minLon = Infinity, maxLon = -Infinity;
        const rings = poly.map(r => {
          const out = r.slice();
          let shift = 0;
          for (let i = 2; i < out.length; i += 2) {
            const d = r[i] - r[i - 2];
            if (d > 180) shift -= 360; else if (d < -180) shift += 360;
            out[i] = r[i] + shift;
          }
          for (let i = 0; i < out.length; i += 2) { minLon = Math.min(minLon, out[i]); maxLon = Math.max(maxLon, out[i]); }
          return out;
        });
        polys.push(rings);
        const shiftBy = maxLon > 180 ? -360 : minLon < -180 ? 360 : 0;
        if (shiftBy) polys.push(rings.map(r => r.map((v, i) => (i % 2 === 0 ? v + shiftBy : v))));
      }
    }
    polyCache = { world, polys };
    return polys;
  }

  const Geo = {
    polygons(world) { return unwrappedPolygons(world || G.WORLD); },

    width() { return (C.map.lonMax - C.map.lonMin) * C.map.unitsPerDeg; },
    height() { return (C.map.latMax - C.map.latMin) * C.map.unitsPerDeg; },

    project(lon, lat) {
      return { x: (lon - C.map.lonMin) * C.map.unitsPerDeg, y: (C.map.latMax - lat) * C.map.unitsPerDeg };
    },
    unproject(x, y) {
      return { lon: x / C.map.unitsPerDeg + C.map.lonMin, lat: C.map.latMax - y / C.map.unitsPerDeg };
    },

    // 1칸 = 1° 격자. 칸 중심이 국가 폴리곤 안이면 육지.
    buildMap(world, scenario) {
      if (cache && cache.world === world && cache.scenario === scenario) return cache.map;
      const m = C.map;
      const cols = m.lonMax - m.lonMin, rows = m.latMax - m.latMin;
      const land = new Uint8Array(cols * rows);

      for (const poly of unwrappedPolygons(world)) {
        {
          let minLon = 999, maxLon = -999, minLat = 999, maxLat = -999;
          for (const r of poly) for (let i = 0; i < r.length; i += 2) {
            minLon = Math.min(minLon, r[i]); maxLon = Math.max(maxLon, r[i]);
            minLat = Math.min(minLat, r[i + 1]); maxLat = Math.max(maxLat, r[i + 1]);
          }
          const c0 = Math.max(0, Math.floor(minLon - m.lonMin)), c1 = Math.min(cols - 1, Math.floor(maxLon - m.lonMin));
          const r0 = Math.max(0, Math.floor(m.latMax - maxLat)), r1 = Math.min(rows - 1, Math.floor(m.latMax - minLat));
          for (let r = r0; r <= r1; r++) {
            const lat = m.latMax - r - 0.5;
            for (let c = c0; c <= c1; c++) {
              if (land[r * cols + c]) continue;
              if (pointInPoly(m.lonMin + c + 0.5, lat, poly)) land[r * cols + c] = 1;
            }
          }
        }
      }

      const tiles = new Array(cols * rows);
      for (let i = 0; i < tiles.length; i++) tiles[i] = land[i] ? 'plain' : 'ocean';
      const cellOf = (lon, lat) => ({ c: Math.floor(lon - m.lonMin), r: Math.floor(m.latMax - lat) });

      // 도시 칸은 반드시 육지 (1° 격자로는 잡히지 않는 작은 섬·곶 보정)
      for (const [, , lat, lon] of scenario.cities) {
        const { c, r } = cellOf(lon, lat);
        if (tiles[r * cols + c] === 'ocean') tiles[r * cols + c] = 'plain';
      }

      // 지역 지형 지정 (육지만)
      for (const [t, [lo0, lo1], [la0, la1]] of scenario.terrainRegions) {
        for (let r = 0; r < rows; r++) {
          const lat = m.latMax - r - 0.5;
          if (lat < la0 || lat > la1) continue;
          for (let c = 0; c < cols; c++) {
            const lon = m.lonMin + c + 0.5;
            if (lon < lo0 || lon > lo1) continue;
            if (tiles[r * cols + c] !== 'ocean') tiles[r * cols + c] = t;
          }
        }
      }

      // 바다와 맞닿은 평원 → 해안
      const isOcean = (c, r) => c >= 0 && r >= 0 && c < cols && r < rows && tiles[r * cols + c] === 'ocean';
      const coast = [];
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        if (tiles[r * cols + c] !== 'plain') continue;
        if (isOcean(c - 1, r) || isOcean(c + 1, r) || isOcean(c, r - 1) || isOcean(c, r + 1)) coast.push(r * cols + c);
      }
      for (const i of coast) tiles[i] = 'coast';

      const map = { cols, rows, tile: m.unitsPerDeg, tiles };
      cache = { world, scenario, map };
      return map;
    },

    // 도시 주변 지형 → 기본 수급량과 특산 자원
    cityYields(map, x, y, capital) {
      const R = C.base.yieldRadius;
      const c0 = Math.floor(x / map.tile), r0 = Math.floor(y / map.tile);
      const out = { food: C.base.baseYield.food, gold: C.base.baseYield.gold };
      const mix = {};
      for (let r = r0 - R; r <= r0 + R; r++) for (let c = c0 - R; c <= c0 + R; c++) {
        if (c < 0 || r < 0 || c >= map.cols || r >= map.rows) continue;
        const t = map.tiles[r * map.cols + c];
        const tc = C.terrain[t];
        out.food += tc.food || 0;
        out.gold += tc.gold || 0;
        mix[t] = (mix[t] || 0) + 1;
      }
      const k = capital ? C.base.capitalMult : 1;
      out.food = Math.round(out.food * k * 10) / 10;
      out.gold = Math.round(out.gold * k * 10) / 10;
      return { yields: out, specialty: out.food >= out.gold ? 'food' : 'gold', mix };
    },
  };

  // 짝수-홀수 규칙: 외곽 링과 구멍 링을 함께 판정
  function pointInPoly(x, y, poly) {
    let inside = false;
    for (const r of poly) {
      for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
        const xi = r[i], yi = r[i + 1], xj = r[j], yj = r[j + 1];
        if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
      }
    }
    return inside;
  }

  G.Geo = Geo;
})();
