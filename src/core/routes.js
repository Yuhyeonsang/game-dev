// 노드 맵 항로 그래프: 항구 사이 최단 항로 (DOM 없음)
var G = globalThis.G = globalThis.G || {};

G.Routes = {
  // 열린 구역 (구역이 열리지 않은 항구는 항로 그래프에서 빠짐). 화면·시뮬이 sync(s)로 맞춤. 기본 1 = 처음 구역만
  maxArea: 1,
  areaOf(s) { const cl = ((s && s.zoneLv) || {}).pirate_sea || 0; let a = 1; for (const r of G.BAL.areas) if (cl >= r.need) a = Math.max(a, r.id); return a; },
  sync(s) { this.maxArea = this.areaOf(s); },
  isOpen(id) { const p = G.DATA.portById[id]; return !!p && (p.area || 1) <= this.maxArea; },
  openPorts() { return G.DATA.ports.filter(p => (p.area || 1) <= this.maxArea); },
  laneKey(laneOrA, b) {
    return (typeof laneOrA === 'string' ? [laneOrA, b] : [laneOrA.a, laneOrA.b]).sort().join('|');
  },
  lane(a, b) {
    return G.DATA.lanes.find(l => (l.a === a && l.b === b) || (l.a === b && l.b === a));
  },
  threat(laneOrA, b, s) {
    const paired = typeof laneOrA === 'string';
    const lane = paired ? this.lane(laneOrA, b) : laneOrA;
    const state = paired ? s : b;
    if (!lane) return 0;
    const ports = G.DATA.portById, zone = G.DATA.zones[0];
    const base = Math.max(ports[lane.a].area || 1, ports[lane.b].area || 1) - 1;
    const near = lane.pts.slice(1).some((end, i) => {
      const start = lane.pts[i], dx = end.x - start.x, dy = end.y - start.y;
      const x = zone.x - start.x, y = zone.y - start.y;
      const span = dx * dx + dy * dy;
      const u = span ? Math.max(0, Math.min(1, (x * dx + y * dy) / span)) : 0;
      return Math.hypot(x - u * dx, y - u * dy) <= G.BAL.pirate.zoneRadius;
    });
    const cleared = state && state.clear && state.clear[this.laneKey(lane)] > 0;
    return Math.max(0, Math.min(3, base + Number(near)) - Number(!!cleared));
  },
  pathLanes(path) {
    return path.nodes.slice(1).map((b, i) => this.lane(path.nodes[i], b));
  },
  // 두 항구 사이 꺾은선 (a → b 방향, 0~1 좌표)
  lanePts(a, b) {
    for (const l of G.DATA.lanes) { if (l.a === a && l.b === b) return l.pts; if (l.a === b && l.b === a) return l.pts.slice().reverse(); }
    return [G.DATA.portById[a], G.DATA.portById[b]];
  },
  // 계절 배율: 이 항로를 from → to로 갈 때 (계절풍·태풍철). 효과 없으면 null
  seasonFx(l, from, to, nowMs) {
    const T = G.Trade; if (!T || T._noSeason || !G.BAL.monsoon) return null;
    const id = T.season(nowMs).id, M = G.BAL.monsoon;
    if (l.typhoon && id === 'summer') return { mul: M.typhoon, icon: '🌀', cause: '태풍철' };
    if (!l.monsoon) return null;
    const west = G.DATA.portById[to].lon < G.DATA.portById[from].lon, fastWest = id === 'summer' || id === 'autumn';
    return west === fastWest ? { mul: M.fast, icon: '🌬️', cause: '계절풍 순풍' } : { mul: M.slow, icon: '🌬️', cause: '계절풍 역풍' };
  },
  sdays(l, from, to, nowMs) { const f = this.seasonFx(l, from, to, nowMs); return f ? l.days * f.mul : l.days; },
  timing(s, path, now, wind = G.Trade.windMul(path.nodes[0], path.nodes.at(-1), now)) {
    const lanes = this.pathLanes(path);
    const speed = G.State.derived(s).daysPerSec;
    return {
      sec: path.days / (speed * wind),
      calmSec: lanes.reduce((total, lane) => total + lane.days, 0) / speed,
      wind,
      effects: lanes.flatMap((lane, i) => {
        const from = path.nodes[i], to = path.nodes[i + 1];
        const fx = this.seasonFx(lane, from, to, now);
        return fx ? [{ ...fx, from, to, days: lane.days, adjusted: path.segs[i] }] : [];
      }),
    };
  },
  laneDays(a, b, nowMs) {
    for (const l of G.DATA.lanes) if ((l.a === a && l.b === b) || (l.a === b && l.b === a)) return this.sdays(l, a, b, nowMs);
    return null;
  },

  neighbors(id, nowMs) {
    const out = [];
    for (const l of G.DATA.lanes) {
      if (!this.isOpen(l.a) || !this.isOpen(l.b)) continue;
      if (l.a === id) out.push({ id: l.b, days: this.sdays(l, l.a, l.b, nowMs) });
      else if (l.b === id) out.push({ id: l.a, days: this.sdays(l, l.b, l.a, nowMs) });
    }
    return out;
  },

  // 최단 항로 (다익스트라, 노드 수가 적어 단순 구현)
  // → { nodes: [from, ..., to], segs: [구간별 항해일], days: 총 항해일 } 또는 null
  path(from, to, nowMs) {
    if (from === to || !this.isOpen(from) || !this.isOpen(to)) return null;
    const dist = { [from]: 0 }, prev = {}, done = {};
    for (;;) {
      let cur = null;
      for (const k in dist) if (!done[k] && (cur === null || dist[k] < dist[cur])) cur = k;
      if (cur === null) return null;
      if (cur === to) break;
      done[cur] = true;
      for (const n of this.neighbors(cur, nowMs)) {
        const d = dist[cur] + n.days;
        if (dist[n.id] === undefined || d < dist[n.id]) { dist[n.id] = d; prev[n.id] = cur; }
      }
    }
    const nodes = [to];
    while (nodes[0] !== from) nodes.unshift(prev[nodes[0]]);
    const segs = [];
    for (let i = 1; i < nodes.length; i++) segs.push(this.laneDays(nodes[i - 1], nodes[i], nowMs));
    return { nodes, segs, days: dist[to] };
  },

  // 항로 R에 항구 순서 seq를 연달아 끼워 넣은 안 중 항해일 합이 가장 짧은 것 (이미 연달아 있으면 R 그대로). 없으면 null
  insertBest(R, seq) {
    const cyc = R.concat(R);
    for (let i = 0; i < R.length; i++) if (seq.every((id, j) => cyc[i + j] === id)) return R.slice();
    let best = null, bd = 1e9;
    for (let i = 0; i <= R.length; i++) {
      const r = R.slice(0, i).concat(seq, R.slice(i)).filter((id, k, a) => id !== a[(k + 1) % a.length] || a.length < 2);
      if (!this.validRoute(r)) continue;
      let d = 0; for (let j = 0; j < r.length; j++) d += this.path(r[j], r[(j + 1) % r.length]).days;
      if (d < bd) { bd = d; best = r; }
    }
    return best;
  },

  // 항로(기항 순서)가 유효한지: 2곳 이상, 모두 항구, 연속 중복 없음, 모든 구간 연결
  validRoute(route) {
    if (!Array.isArray(route) || route.length < 2) return false;
    for (let i = 0; i < route.length; i++) {
      const a = route[i], b = route[(i + 1) % route.length];
      if (!G.DATA.portById[a] || a === b || !this.path(a, b)) return false;
    }
    return true;
  },
};
