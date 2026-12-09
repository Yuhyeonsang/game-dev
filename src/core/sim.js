// 근해 방치 자동 항해: 항로 순환, 입항 정산, 근해 해적 자동 격퇴, 오프라인 보상 (DOM 없음)
var G = globalThis.G = globalThis.G || {};

G.Sim = {
  // 항로 지정. 배는 첫 기항지에 정박한 상태로 시작하고 곧바로 정산(매입)한다.
  // (MVP 단순화: 항해 중에 항로를 바꾸면 첫 기항지로 바로 옮겨짐. 실은 화물은 유지)
  setRoute(s, route) {
    if (!G.Routes.validRoute(route)) return false;
    const cargo = s.voyage ? s.voyage.cargo : null;
    if (s.voyage && s.stats) s.stats.routeEdits = (s.stats.routeEdits || 0) + 1; // 처음 항로 지정(새 게임)은 세지 않음
    s.voyage = { route: route.slice(), leg: 0, sailing: false, path: null, prog: 0, dock: G.BAL.voyage.dockSec, cargo, enc: null };
    G.Trade.settle(s, route[0], route[1]);
    return true;
  },

  nextStop(s) { const V = s.voyage; return V.route[(V.leg + 1) % V.route.length]; },

  depart(s) {
    const V = s.voyage, B = G.BAL.voyage;
    V.path = G.Routes.path(V.route[V.leg], this.nextStop(s));
    V.prog = 0; V.sailing = true; V.wind = G.Trade.windMul(V.route[V.leg], this.nextStop(s)); // 계절풍
    V.enc = G.State.rand(s) < B.encounterChance ? 0.3 + 0.4 * G.State.rand(s) : null; // 조우 지점(항로 비율)
  },

  // dt초 진행. 화면 연출용 이벤트 목록을 돌려준다.
  tick(s, dt) {
    G.Routes.sync(s); // 열린 구역 맞춤 (해적 해역 제압 단계)
    const ev = [], V = s.voyage, B = G.BAL.voyage;
    let guard = 0;
    while (dt > 1e-9 && guard++ < 200) {
      if (!V.sailing) {
        const use = Math.min(dt, V.dock);
        V.dock -= use; dt -= use; G.Trade.recover(s, use);
        if (V.dock <= 1e-9) this.depart(s);
        continue;
      }
      const dps = G.State.derived(s).daysPerSec * (V.wind || 1);
      const use = Math.min(dt, (V.path.days - V.prog) / dps);
      V.prog += use * dps; dt -= use; G.Trade.recover(s, use);
      if (V.enc != null && V.prog >= V.enc * V.path.days) {
        const bounty = B.bountyBase + B.bountyPerFire * G.State.derived(s).fire;
        s.gold += bounty; s.stats.bounty += bounty;
        ev.push({ type: 'pirate', gold: bounty, pos: this.shipPos(s) });
        V.enc = null;
      }
      if (V.prog >= V.path.days - 1e-9) {
        V.leg = (V.leg + 1) % V.route.length;
        V.sailing = false; V.dock = B.dockSec; V.path = null; V.prog = 0;
        const port = V.route[V.leg];
        const e = G.Trade.settle(s, port, this.nextStop(s));
        ev.push({ type: 'trade', port, entry: e });
      }
    }
    return ev;
  },

  // 배 위치 (노드 맵 0~1 좌표) + 진행 방향
  shipPos(s) {
    const V = s.voyage, P = G.DATA.portById;
    if (!V.sailing) { const p = P[V.route[V.leg]]; return { x: p.x, y: p.y, ang: 0, docked: true }; }
    let left = V.prog;
    for (let i = 0; i < V.path.segs.length; i++) {
      const a = P[V.path.nodes[i]], b = P[V.path.nodes[i + 1]], seg = V.path.segs[i];
      if (left <= seg || i === V.path.segs.length - 1) {
        const t = Math.min(1, left / seg), pts = G.Routes.lanePts(a.id, b.id); // 경유점 꺾은선 위에서 길이 비율로
        let L = 0; const len = []; for (let k = 1; k < pts.length; k++) { const d = Math.hypot(pts[k].x - pts[k - 1].x, pts[k].y - pts[k - 1].y); len.push(d); L += d; }
        let u = t * L;
        for (let k = 0; k < len.length; k++) {
          const A = pts[k], B = pts[k + 1];
          if (u <= len[k] || k === len.length - 1) { const v = len[k] ? Math.min(1, u / len[k]) : 1; return { x: A.x + (B.x - A.x) * v, y: A.y + (B.y - A.y) * v, ang: Math.atan2(B.y - A.y, B.x - A.x), docked: false }; }
          u -= len[k];
        }
      }
      left -= seg;
    }
  },

  // 마지막 저장 이후 흐른 시간(초). 기기 시계를 뒤로 돌리면 그만큼 '시간 빚'으로 남겨 다음 경과에서 깎음
  // → 시계를 앞으로 돌려 보상 받고 되돌리는 반복이 이득이 없음 (서버 없는 MVP용 가벼운 대응)
  elapsed(s, nowMs) {
    if (!s.savedAt) return 0;
    let sec = (nowMs - s.savedAt) / 1000;
    if (sec < 0) { s.clockDebt = (s.clockDebt || 0) - sec; return 0; }
    const pay = Math.min(sec, s.clockDebt || 0);
    s.clockDebt = (s.clockDebt || 0) - pay;
    return sec - pay;
  },

  // 오프라인(앱을 끈 동안) 보상: 경과 시간 × 항로 평균 수익을 한 번에 지급 (최대 누적 시간 제한)
  applyOffline(s, sec) {
    const O = G.BAL.offline;
    if (!(sec >= O.minSec)) return null;
    const capped = Math.min(sec, O.maxHours * 3600);
    const r = G.Trade.estimate(s);
    const gold = Math.floor(r.goldPerSec * capped * O.efficiency);
    const supplies = Math.floor(r.suppliesPerSec * capped * O.suppliesEff);
    s.gold += gold; s.supplies += supplies;
    return { sec, capped: capped < sec, gold, supplies, loops: Math.floor(capped / r.loopSec), route: s.voyage.route.slice() };
  },
};
