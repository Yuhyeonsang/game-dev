// 코어 무작위 조작 검사: 강화·영입·편성·승급·항로 변경·원정·저장 왕복을 섞어 돌리며 불변식 확인. 사용: node tools/fuzz-core.js [회차]
const path = require('path');
for (const f of ['data/sea', 'core/routes', 'core/trade', 'core/market', 'core/craft', 'core/fleet', 'core/state', 'core/officer', 'core/rank', 'core/sim', 'core/expedition', 'core/quest']) require(path.join(__dirname, '..', 'src', f + '.js'));
const G = globalThis.G;
let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const pick = a => a[Math.floor(rnd() * a.length)];
const ports = G.DATA.ports.map(p => p.id), crew = G.DATA.crew.map(c => c.id);
const N = +process.argv[2] || 3000;
let s = G.State.create(0, { manual: false }), bad = 0;
const check = (where) => {
  const errs = [];
  if (!Number.isFinite(s.gold) || s.gold < 0) errs.push('gold ' + s.gold);
  if (!Number.isInteger(s.supplies) || s.supplies < 0) errs.push('supplies ' + s.supplies);
  if (s.party.some(id => s.office.includes(id))) errs.push('party∩office');
  if ((s.roster || []).length > G.BAL.officer.rosterMax) errs.push('roster');
  for (const k in s.demand) if (!(s.demand[k] >= G.BAL.market.floor - 1e-9 && s.demand[k] <= 1)) errs.push('demand ' + k + s.demand[k]);
  const e = G.Trade.estimate(s); if (!Number.isFinite(e.goldPerSec) || e.goldPerSec < 0) errs.push('estimate');
  if (errs.length) { bad++; if (bad < 10) console.log(where, errs.join(', ')); }
};
for (let i = 0; i < N; i++) {
  const a = Math.floor(rnd() * 9);
  if (a === 0) G.State.upgradeShip(s, pick(Object.keys(s.ship)));
  else if (a === 1) { s.gold += 2000; s.supplies += 10; s.quest = Math.max(s.quest || 0, G.BAL.officer.afterQuest); G.Officer.tick(s, 30); if ((s.tavern || []).length) G.Officer.hire(s, Math.floor(rnd() * s.tavern.length)); }
  else if (a === 2) { if ((s.roster || []).length) G.Officer.assign(s, Math.floor(rnd() * s.roster.length), pick(G.BAL.officer.posts).id); }
  else if (a === 3) { if (rnd() < 0.5) G.Officer.unassign(s, pick(G.BAL.officer.posts).id); else if ((s.roster || []).length) G.Officer.dismiss(s, Math.floor(rnd() * s.roster.length)); }
  else if (a === 4) { const r = [pick(ports), pick(ports), pick(ports)].slice(0, 2 + Math.floor(rnd() * 2)); G.Sim.setRoute(s, r); }
  else if (a === 5) G.Sim.tick(s, rnd() * 120);
  else if (a === 6) {
    G.Exp.start(s, 'pirate_sea', 1 + Math.floor(rnd() * 10));
    for (let k = 0; k < 600 && s.exp && !s.exp.done; k++) G.Exp.step(s, 1 / 20, { mx: rnd() * 2 - 1, my: rnd() * 2 - 1, dash: rnd() < 0.05, sail: rnd() < 0.02 });
    if (s.exp) { const X = s.exp; if (!Number.isFinite(X.p.x) || !Number.isFinite(X.p.hp)) { bad++; console.log('exp NaN'); } G.Exp.finish(s, rnd() < 0.3 ? 'retreat' : undefined); }
  }
  else if (a === 7) { const t = G.State.deserialize(G.State.serialize(s)); if (!t) { bad++; console.log('save failed'); } else s = t; }
  else if (a === 8) { G.Quest.claim(s); G.Sim.applyOffline(s, rnd() * 40000); }
  check('step ' + i + ' a' + a);
}
console.log(bad ? `FAIL ${bad}` : `ok ${N} steps`, 'gold', Math.round(s.gold), 'zoneLv', JSON.stringify(s.zoneLv));
process.exit(bad ? 1 : 0);
