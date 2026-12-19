// 첫 세션 안내: 순서대로 하나씩 보여 주는 "다음 목표" (DOM 없음). 2026-12-08 자율 개선 라운드 3
// 목표를 달성하면 상단 목표 줄을 탭해 보상을 받는다. 목록이 끝나면 다음 위험도 제압을 계속 목표로 보여 준다 (보상 없음).
var G = globalThis.G = globalThis.G || {};

G.Quest = {
  // tab = 목표 줄을 탭했을 때 열 탭. 보상은 경제(SPEC 3.8) 기준 소액 — 다음 구매를 앞당기는 정도
  list: [
    { id: 'hold1',   text: '화물칸 확장 1단계',   tab: 'ship',   reward: { gold: 150, supplies: 2 }, done: s => s.ship.hold >= 1 },
    { id: 'fighter', text: '주점에서 선원 1명 고용',    tab: 'crew',   reward: { gold: 200, supplies: 2 }, done: s => (s.roster || []).length + Object.values(s.officers || {}).filter(Boolean).length >= 1 }, // 2026-12-09 옛 동료 폐지
    { id: 'cannon1', text: '대포 증설 1단계',                    tab: 'ship',   reward: { gold: 200, supplies: 3 }, done: s => s.ship.cannon >= 1 },
    { id: 'tryexp',  text: '해적 해역 원정 도전 (결과 무관)',  tab: 'voyage', reward: { gold: 150, supplies: 3 }, done: s => s.stats.expeditions >= 1 },
    { id: 'clear1',  text: '위험도 1에서 해적 기함 격침',        tab: 'voyage', reward: { gold: 500, supplies: 5 }, done: s => ((s.zoneLv || {}).pirate_sea || 0) >= 1 },
    { id: 'route',   text: '항로 편집: 예상 수익을 비교해 새 항로 저장', tab: 'voyage', reward: { gold: 300, supplies: 5 }, done: s => (s.stats.routeEdits || 0) >= 1 },
    { id: 'promote', text: '선원 3명을 직책에 앉히기',            tab: 'crew',   reward: { gold: 800, supplies: 5 }, done: s => Object.values(s.officers || {}).filter(Boolean).length >= 3 },
    // 2026-12-09: 새 요소 알려 주기 (목록 끝에 붙여 기존 저장의 진행 번호가 밀리지 않게)
    { id: 'flot',    text: '지도에 떠다니는 화물 상자를 탭해서 줍기', tab: null, reward: { gold: 300, supplies: 3 }, done: s => (s.stats.flotsam || 0) >= 1 || !!(s.settings && s.settings.quiet) },
  ],

  // 지금 보여 줄 목표: { i, n, text, tab, reward|null, ready }
  current(s) {
    const i = s.quest || 0, n = this.list.length;
    if (i < n) {
      const q = this.list[i];
      if (q.id === 'route' && s.settings?.manual) {
        return { i, n, text: '지도에서 목적지를 골라 출항하고 입항하기', tab: 'map', reward: q.reward, ready: s.docks > 0 || q.done(s) };
      }
      return { i, n, text: q.text, tab: q.tab, reward: q.reward, ready: q.done(s) };
    }
    const lv = G.Exp.maxLv(s, 'pirate_sea'), cleared = (s.zoneLv || {}).pirate_sea || 0;
    if (cleared >= G.BAL.exp.threat.max) return null; // 전부 제압
    return { i, n, text: `위험도 ${lv} 제압 (근해 항로 안전도 +${Math.round(G.State.safetyGain(lv) * 100)}%)`, tab: 'voyage', reward: null, ready: false };
  },

  // 보상 받기: 달성한 목록 목표만
  claim(s) {
    const c = this.current(s);
    if (!c || !c.reward || !c.ready) return { ok: false, reason: '아직 달성하지 않은 목표' };
    s.gold += c.reward.gold; s.supplies += c.reward.supplies; s.quest = c.i + 1;
    return { ok: true, reward: c.reward };
  },

  // 명성 칭호가 올랐는지 (G.DATA.titles). 처음 보는 저장은 지금 칭호를 본 것으로 (보상 없음)
  // 오르면 보상: 근해 수익 2분치 금화 + 물자 (칭호 단계 × 3)
  titleCheck(s) {
    const ti = G.DATA.title(s);
    if (s.titleSeen == null) { s.titleSeen = ti; return null; }
    if (ti <= s.titleSeen) return null;
    s.titleSeen = ti;
    const reward = { gold: Math.round(G.Trade.estimate(s).goldPerSec * 120), supplies: ti * 3 };
    s.gold += reward.gold; s.supplies += reward.supplies;
    return { ti, name: G.DATA.titles[ti].name, reward };
  },
};
