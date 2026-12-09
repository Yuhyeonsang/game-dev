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
