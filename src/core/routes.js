// 도시 간 루트(육로/해로) 그래프, 경로 탐색, 보급선 판정
var G = globalThis.G = globalThis.G || {};

(function () {
  const C = G.CONFIG;
  const U = G.Util;
  const RC = C.route;

  // 경로 탐색 비용용 속도 배율 (실제 이동은 segmentSpeed). 육상은 landUnitMult만큼 느림
  function speedMult(kind) { return kind === 'land' ? RC.landSpeed * RC.landUnitMult : kind === 'sea' ? RC.seaSpeed : RC.walkCost * RC.landUnitMult; }

  function polyLen(pts) {
    let n = 0;
    for (let i = 1; i < pts.length; i++) n += U.dist(pts[i - 1], pts[i]);
    return n;
  }

  function distToSeg(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy;
    const t = L ? U.clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / L, 0, 1) : 0;
    return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
  }

  const Routes = {
    // state.routes = [{a, b, kind, pts:[{x,y}], len}], state.adj[cityId] = [route index]
    build(state, scenario) {
      state.routes = [];
      state.adj = {};
      for (const b of state.bases) state.adj[b.id] = [];
      for (const [a, b, kind, via] of scenario.routes) {
        const A = U.findBase(state, a), B = U.findBase(state, b);
        if (!A || !B) throw new Error(`unknown route city ${a}-${b}`);
        const pts = [{ x: A.x, y: A.y }, ...via.map(([lon, lat]) => G.Geo.project(lon, lat)), { x: B.x, y: B.y }];
        const idx = state.routes.length;
        state.routes.push({ a, b, kind, pts, len: polyLen(pts) });
        state.adj[a].push(idx); state.adj[b].push(idx);
      }
    },

    isOcean(map, x, y) { return U.tileAt(map, x, y) === 'ocean'; },

    // 두 점 사이 직선이 모두 육지인지 (루트 밖 도보 가능 여부)
    landLine(map, a, b) {
      const d = U.dist(a, b), n = Math.max(1, Math.ceil(d / 4));
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        if (Routes.isOcean(map, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)) return false;
      }
      return true;
    },

    // from → to 최단(시간 기준) 경로. 반환: { pts: [{x, y, k}], cost } 또는 null
    // k = 그 지점까지 가는 구간 종류 ('walk' | 'land' | 'sea')
    findPath(state, from, to) {
      const map = state.map;
      const fromSea = Routes.isOcean(map, from.x, from.y); // 해로 위에서 다시 명령을 받은 경우
      const nodes = state.bases;
      const dist = new Map(), prev = new Map(), done = new Set();
      const link = (fromPt, toPt, allowSea) => {
        const d = U.dist(fromPt, toPt);
        if (d <= RC.snap) return { cost: 0, k: 'walk' };
        if (allowSea && d <= RC.offRouteMax * 3) return { cost: d / RC.seaSpeed, k: 'sea' };
        if (d <= RC.offRouteMax && Routes.landLine(map, fromPt, toPt)) return { cost: d / speedMult('walk'), k: 'walk' };
        return null;
      };

      dist.set('S', 0);
      // 직행
      const direct = link(from, to, false);
      if (direct) { dist.set('T', direct.cost); prev.set('T', { from: 'S', pts: [{ x: to.x, y: to.y, k: direct.k }] }); }
      for (const b of nodes) {
        const l = link(from, b, fromSea);
        if (l) { dist.set(b.id, l.cost); prev.set(b.id, { from: 'S', pts: [{ x: b.x, y: b.y, k: l.k }] }); }
      }

      const toLinks = new Map();
      for (const b of nodes) { const l = link(b, to, false); if (l) toLinks.set(b.id, l); }

      for (;;) {
        let u = null, best = Infinity;
        for (const [id, d] of dist) if (!done.has(id) && d < best) { best = d; u = id; }
        if (u === null || u === 'T') break;
        done.add(u);
        if (u === 'S') continue;
        const relax = (v, cost, pts) => {
          if (cost < (dist.has(v) ? dist.get(v) : Infinity)) { dist.set(v, cost); prev.set(v, { from: u, pts }); }
        };
        for (const ri of state.adj[u]) {
          const r = state.routes[ri];
          const fwd = r.a === u;
          const v = fwd ? r.b : r.a;
          const line = fwd ? r.pts : r.pts.slice().reverse();
          relax(v, best + r.len / speedMult(r.kind), line.slice(1).map(p => ({ x: p.x, y: p.y, k: r.kind })));
        }
        const tl = toLinks.get(u);
        if (tl) relax('T', best + tl.cost, tl.cost === 0 ? [] : [{ x: to.x, y: to.y, k: tl.k }]);
      }

      if (!dist.has('T')) return null;
      const out = [];
      for (let v = 'T'; v !== 'S'; v = prev.get(v).from) out.unshift(...prev.get(v).pts);
      if (!out.length || U.dist(out[out.length - 1], to) > 0.5) out.push({ x: to.x, y: to.y, k: 'walk' });
      return { pts: out, cost: dist.get('T') };
    },

    // 경로 구간의 실제 이동 속도 배율
    segmentSpeed(state, kind, x, y) {
      const t = U.terrainAt(state.map, x, y).speed;
      if (kind === 'sea') return RC.seaSpeed;
      if (kind === 'land') return RC.landSpeed * Math.max(t, RC.roadMinTerrain) * RC.landUnitMult;
      return t * RC.landUnitMult;
    },

    // 보급망: 아군 도시에서 출발해 적 도시를 지나지 않고 닿는 도시 집합
    suppliedCities(state, owner) {
      const set = new Set();
      const queue = state.bases.filter(b => b.owner === owner).map(b => b.id);
      queue.forEach(id => set.add(id));
      while (queue.length) {
        const u = queue.shift();
        for (const ri of state.adj[u]) {
          const r = state.routes[ri];
          const v = r.a === u ? r.b : r.a;
          if (set.has(v)) continue;
          const vb = U.findBase(state, v);
          if (vb.owner && vb.owner !== owner) continue; // 적 도시에서 보급선이 끊김
          set.add(v); queue.push(v);
        }
      }
      return set;
    },

    updateSupply(state) {
      for (const owner of ['player', 'enemy']) {
        const cities = Routes.suppliedCities(state, owner);
        state.supplyNet[owner] = cities;
        for (const s of state.squads) {
          if (s.owner !== owner) continue;
          s.supplied = Routes.isSupplied(state, cities, s);
        }
      }
    },

    isSupplied(state, cities, p) {
      for (const id of cities) {
        const b = U.findBase(state, id);
        if (U.dist(b, p) <= C.supply.cityRange) return true;
      }
      for (const r of state.routes) {
        if (!cities.has(r.a) || !cities.has(r.b)) continue;
        for (let i = 1; i < r.pts.length; i++) if (distToSeg(p, r.pts[i - 1], r.pts[i]) <= C.supply.routeRange) return true;
      }
      return false;
    },
  };

  G.Routes = Routes;
})();
