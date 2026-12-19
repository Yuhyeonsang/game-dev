// 주간 랭킹 점수 (DOM 없음): 무역 = 이번 주 완료한 계약 보상 금화 합, 전투 = 이번 주 최고 제압 위험도×1000 + 그 주 제압 횟수
// 주는 한국 시간 월요일 0시에 바뀜. 서버 올리기는 G.Cloud.postRank
var G = globalThis.G = globalThis.G || {};

G.Rank = {
  weekKey(now) { return Math.floor((now + 9 * 3600e3 - 4 * 86400e3) / (7 * 86400e3)); }, // 1970-01-05(월)부터 센 주 번호
  weekEnds(k) { return (k + 1) * 7 * 86400e3 + 4 * 86400e3 - 9 * 3600e3; },
  roll(s, now) {
    const k = this.weekKey(now);
    if (!s.week || s.week.k !== k) s.week = { k, trade: 0, best: 0, clears: 0 };
    return s.week;
  },
  addTrade(s, gold, now) { const W = this.roll(s, now || Date.now()); W.trade += Math.max(0, Math.floor(gold)); },
  addClear(s, lv, now) { const W = this.roll(s, now || Date.now()); W.best = Math.max(W.best, lv); W.clears++; },
  scores(s, now) { const W = this.roll(s, now || Date.now()); return { k: W.k, trade: W.trade, battle: W.best * 1000 + Math.min(999, W.clears) }; },
  battleText(v) { return v ? `위험도 ${Math.floor(v / 1000)} · ${v % 1000}회` : '-'; },
};
