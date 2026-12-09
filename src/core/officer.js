// 간부(고용 선원) 시스템: 배의 간부 자리, 주점 고용 후보, 능력치·국적·나이, 급여 (DOM 없음)
// 2026-12-09 (SPEC 2.5, 토론 문서 3차). 이름 있는 이야기 동료(상관·승선)는 그대로 두고, 그 위에 '고용 간부' 층을 더함.
// - 효과 = 자리 능력치/100 × 최대치 (BAL.officer.posts)
// - 급여 = 입항 정산 때 교역 차익의 일정 비율을 뗌 → 수입이 커져도 계속 의미 있는 소모처, 금화가 마이너스로 가지 않음
// - 고용비 = 지금 수입 몇 분치 (한 번에 크게 나가는 소모처)
// - 국적: 교역한(우호도가 생긴) 항구의 나라 사람만 주점에 옴 → 항로를 넓힐 이유
var G = globalThis.G = globalThis.G || {};

G.Officer = {
  posts() { return G.BAL.officer.posts; },
  post(id) { return G.BAL.officer.posts.find(p => p.id === id); },

  // 효과 배율들 (State.derived가 사용)
  bonus(s) {
    const out = { nav: 0, trade: 0, gun: 0, fix: 0, wage: 0 };
    const O = s.officers || {};
    for (const p of G.BAL.officer.posts) {
      const o = O[p.id]; if (!o) continue;
      const v = Math.min(100, o.st[p.stat]) / 100;
      out[p.stat] += v * p.max;
      out.wage += v * G.BAL.officer.wageRate;
    }
    return out;
  },

  // 주점에 올 수 있는 나라: 교역한 항구(우호도 누적 > 0)의 나라 + 지금 항로 첫 항구의 나라
  nations(s) {
    const set = new Set();
    for (const p of G.DATA.ports) if ((s.friend && s.friend[p.id]) > 0) set.add(p.nation);
    if (s.voyage) set.add(G.DATA.portById[s.voyage.route[0]].nation);
    return [...set];
  },

  make(s) {
    const O = G.BAL.officer, r = () => G.State.rand(s);
    const ns = this.nations(s), nid = ns[Math.floor(r() * ns.length)], n = G.DATA.nationById[nid];
    const st = {};
    for (const k of ['nav', 'trade', 'gun', 'fix']) st[k] = Math.round(O.stat[0] + r() * (O.stat[1] - O.stat[0]));
    st[n.strong] = Math.min(100, st[n.strong] + O.natBonus);
    return { name: n.names[Math.floor(r() * n.names.length)], nation: nid, age: Math.round(O.age[0] + r() * (O.age[1] - O.age[0])), st };
  },

  // 이 후보가 가장 잘하는 자리
  bestPost(o) { let b = null; for (const p of G.BAL.officer.posts) if (!b || o.st[p.stat] > o.st[b.stat]) b = p; return b; },

  // 고용비: 지금 근해 수입 feeMin분치 × 능력치/100 (최소 minFee)
  fee(s, o, postId) {
    const O = G.BAL.officer, p = this.post(postId);
    return Math.max(O.minFee, Math.round(G.Trade.estimate(s).goldPerSec * 60 * O.feeMin * o.st[p.stat] / 100 / 10) * 10);
  },

  // dt초: 주점 후보 갱신, 일하는 간부 능력치 성장
  tick(s, dt) {
    const O = G.BAL.officer;
    if (!s.officers) s.officers = {};
    if ((s.quest || 0) < O.afterQuest) return;
    if (s.tavernIn == null) s.tavernIn = O.first;
    if ((s.tavernIn -= dt) <= 0) {
      s.tavernIn = O.refresh; s.tavern = [];
      for (let i = 0; i < O.candidates; i++) s.tavern.push(this.make(s));
    }
    for (const p of O.posts) {
      const o = s.officers[p.id]; if (!o) continue;
      o.st[p.stat] = Math.min(100, o.st[p.stat] + dt / 3600 * O.growPerHour);
    }
  },

  hire(s, i, postId) {
    const o = s.tavern && s.tavern[i], p = this.post(postId);
    if (!o || !p) return { ok: false, reason: '없는 후보' };
    const fee = this.fee(s, o, postId);
    if (s.gold < fee) return { ok: false, reason: '금화 부족' };
    s.gold -= fee; s.stats.officerFees = (s.stats.officerFees || 0) + fee;
    s.tavern.splice(i, 1);
    const old = s.officers[postId];
    s.officers[postId] = o;
    return { ok: true, fee, replaced: old || null };
  },
  fire(s, postId) { if (s.officers) s.officers[postId] = null; },

  // 정산 때 뗄 급여 (차익 > 0일 때만)
  wage(s, profit) { return profit > 0 ? Math.round(profit * this.bonus(s).wage) : 0; },

  // 저장 정리
  clean(o) {
    const num = (v, lo, hi, d) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);
    if (!o || typeof o !== 'object' || !G.DATA.nationById[o.nation] || !o.st) return null;
    return { name: String(o.name || '선원').slice(0, 12), nation: o.nation, age: num(o.age, 14, 90, 25),
      st: { nav: num(o.st.nav, 1, 100, 30), trade: num(o.st.trade, 1, 100, 30), gun: num(o.st.gun, 1, 100, 30), fix: num(o.st.fix, 1, 100, 30) } };
  },
};
