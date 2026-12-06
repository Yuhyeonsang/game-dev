// 노드 맵 항로 그래프: 항구 사이 최단 항로 (DOM 없음)
var G = globalThis.G = globalThis.G || {};

G.Routes = {
  laneDays(a, b) {
    for (const l of G.DATA.lanes) if ((l.a === a && l.b === b) || (l.a === b && l.b === a)) return l.days;
    return null;
  },

  neighbors(id) {
    const out = [];
    for (const l of G.DATA.lanes) {
      if (l.a === id) out.push({ id: l.b, days: l.days });
      else if (l.b === id) out.push({ id: l.a, days: l.days });
    }
    return out;
  },

  // 최단 항로 (다익스트라, 노드 수가 적어 단순 구현)
  // → { nodes: [from, ..., to], segs: [구간별 항해일], days: 총 항해일 } 또는 null
  path(from, to) {
    if (from === to || !G.DATA.portById[from] || !G.DATA.portById[to]) return null;
    const dist = { [from]: 0 }, prev = {}, done = {};
    for (;;) {
      let cur = null;
      for (const k in dist) if (!done[k] && (cur === null || dist[k] < dist[cur])) cur = k;
      if (cur === null) return null;
      if (cur === to) break;
      done[cur] = true;
      for (const n of this.neighbors(cur)) {
        const d = dist[cur] + n.days;
        if (dist[n.id] === undefined || d < dist[n.id]) { dist[n.id] = d; prev[n.id] = cur; }
      }
    }
    const nodes = [to];
    while (nodes[0] !== from) nodes.unshift(prev[nodes[0]]);
    const segs = [];
    for (let i = 1; i < nodes.length; i++) segs.push(this.laneDays(nodes[i - 1], nodes[i]));
    return { nodes, segs, days: dist[to] };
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
