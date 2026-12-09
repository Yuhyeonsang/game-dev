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
    let roll = r(), gi = 0; while (gi < O.grades.length - 1 && roll >= O.grades[gi].p) { roll -= O.grades[gi].p; gi++; }
    const g = O.grades[gi], st = {};
    for (const k of ['nav', 'trade', 'gun', 'fix']) st[k] = Math.round(g.stat[0] + r() * (g.stat[1] - g.stat[0]));
    st[n.strong] = Math.min(100, st[n.strong] + O.natBonus);
    return { name: n.names[Math.floor(r() * n.names.length)], nation: nid, age: Math.round(O.age[0] + r() * ((O.ageMax || O.age[1]) - O.age[0])), st, grade: gi, look: this.look(r) };
  },

  // 생김새: 렌더(G.Tavern.portrait)가 그리는 번호들 (피부·머리 모양·머리색·눈·수염·옷색·모자·체격)
  LOOK: { skin: 4, hair: 6, hc: 6, eyes: 3, beard: 4, body: 6, hat: 5, build: 3 },
  look(r) { const L = {}; for (const k in this.LOOK) L[k] = Math.floor(r() * this.LOOK[k]); return L; },

  // 다시 둘러보기 비용 / 돌리기
  rollCost(s) {
    const O = G.BAL.officer, base = Math.max(O.rollMin, G.Trade.estimate(s).goldPerSec * 60 * O.rollIncomeMin);
    return Math.round(base * Math.pow(O.rollGrowth, s.tavernRolls || 0) / 10) * 10;
  },
  reroll(s) {
    if ((s.quest || 0) < G.BAL.officer.afterQuest) return { ok: false, reason: '아직 주점이 열리지 않았어요' };
    const cost = this.rollCost(s);
    if (s.gold < cost) return { ok: false, reason: '금화 부족' };
    s.gold -= cost; s.stats.officerFees = (s.stats.officerFees || 0) + cost; s.tavernRolls = (s.tavernRolls || 0) + 1;
    s.tavern = []; for (let i = 0; i < G.BAL.officer.candidates; i++) s.tavern.push(this.make(s));
    return { ok: true, cost };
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
      s.tavernIn = O.refresh; s.tavern = []; s.tavernRolls = 0;
      for (let i = 0; i < O.candidates; i++) s.tavern.push(this.make(s));
    }
    const out = [];
    for (const p of O.posts) {
      const o = s.officers[p.id]; if (!o) continue;
      const g = o.age >= O.decline ? -O.declinePerHour : o.age >= O.peak ? 0 : O.growPerHour; // 젊으면 성장, 전성기 뒤 정체, 늙으면 쇠퇴
      o.st[p.stat] = Math.max(1, Math.min(100, o.st[p.stat] + dt / 3600 * g));
      o.ageT = (o.ageT || 0) + dt;
      while (o.ageT >= O.hoursPerYear * 3600) { o.ageT -= O.hoursPerYear * 3600; o.age++; }
      if (o.age >= O.retire) { s.officers[p.id] = null; out.push({ post: p.id, name: o.name, age: o.age }); }
    }
    s.roster = (s.roster || []).filter(o => { // 자리에 없는 선원도 나이는 먹음 (성장은 일할 때만)
      o.ageT = (o.ageT || 0) + dt;
      while (o.ageT >= O.hoursPerYear * 3600) { o.ageT -= O.hoursPerYear * 3600; o.age++; }
      if (o.age >= O.retire) { out.push({ post: null, name: o.name, age: o.age }); return false; }
      return true;
    });
    return out; // 은퇴한 선원들 (UI 알림)
  },

  // 2026-12-09 (사용자): 간부를 따로 뽑지 않고, 주점에서 '선원'을 고용해 내 선원(s.roster)에 두고 원하는 직책 자리에 배치
  // 고용비 = 가장 잘하는 직책 기준. postId를 주면 고용하면서 바로 그 자리에 배치
  hireCost(s, o) { return this.fee(s, o, this.bestPost(o).id); },
  hire(s, i, postId) {
    const o = s.tavern && s.tavern[i];
    if (!o) return { ok: false, reason: '없는 후보' };
    s.roster = s.roster || [];
    if (!postId && s.roster.length >= G.BAL.officer.rosterMax) return { ok: false, reason: `선원실이 꽉 찼어요 (최대 ${G.BAL.officer.rosterMax}명)` };
    const fee = this.hireCost(s, o);
    if (s.gold < fee) return { ok: false, reason: '금화 부족' };
    s.gold -= fee; s.stats.officerFees = (s.stats.officerFees || 0) + fee;
    s.tavern.splice(i, 1);
    s.roster.push(o);
    const r = postId ? this.assign(s, s.roster.length - 1, postId) : { ok: true };
    return { ok: true, fee, replaced: r.replaced || null };
  },
  // 내 선원 i번을 직책 자리에: 그 자리에 있던 사람은 내 선원으로 돌아옴
  assign(s, i, postId) {
    const o = s.roster && s.roster[i];
    if (!o || !this.post(postId)) return { ok: false, reason: '없는 선원' };
    s.roster.splice(i, 1);
    const old = s.officers[postId];
    s.officers[postId] = o;
    if (old) s.roster.push(old);
    return { ok: true, replaced: old || null };
  },
  // 자리에서 내림 → 내 선원으로 (선원실이 꽉 차면 못 내림)
  unassign(s, postId) {
    const o = s.officers && s.officers[postId];
    if (!o) return { ok: false, reason: '빈 자리' };
    s.roster = s.roster || [];
    if (s.roster.length >= G.BAL.officer.rosterMax) return { ok: false, reason: '선원실이 꽉 찼어요' };
    s.officers[postId] = null; s.roster.push(o);
    return { ok: true };
  },
  dismiss(s, i) { if (s.roster && s.roster[i]) s.roster.splice(i, 1); },
  fire(s, postId) { if (s.officers) s.officers[postId] = null; },

  // 정산 때 뗄 급여 (차익 > 0일 때만)
  wage(s, profit) { return profit > 0 ? Math.round(profit * this.bonus(s).wage) : 0; },

  seeded(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619); return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0) % 1e6) / 1e6; },

  // 저장 정리
  clean(o) {
    const num = (v, lo, hi, d) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);
    if (!o || typeof o !== 'object' || !G.DATA.nationById[o.nation] || !o.st) return null;
    const r = this.seeded(String(o.name || '') + o.nation), L = {}, lk = o.look || {};
    for (const k in this.LOOK) L[k] = Number.isInteger(lk[k]) && lk[k] >= 0 && lk[k] < this.LOOK[k] ? lk[k] : Math.floor(r() * this.LOOK[k]);
    return { name: String(o.name || '선원').slice(0, 12), nation: o.nation, age: num(o.age, 14, 90, 25), ageT: num(o.ageT, 0, 1e7, 0), grade: Math.floor(num(o.grade, 0, G.BAL.officer.grades.length - 1, 0)), look: L,
      st: { nav: num(o.st.nav, 1, 100, 30), trade: num(o.st.trade, 1, 100, 30), gun: num(o.st.gun, 1, 100, 30), fix: num(o.st.fix, 1, 100, 30) } };
  },
};
