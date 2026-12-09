// 플레이어 여정: 목표 순서 + 탐욕 구매 + N분마다 원정 봇. 사용: node tools/sim-journey.js [시간(분)] [원정 간격(분)]
// 플레이어 여정: 퀘스트 순서대로 구매 우선 + 탐욕 구매, 3분마다 원정(봇), 5분마다 최적 항로
const path=require('path');const root=require('path').join(__dirname,'..');const mins=+process.argv[2]||60;const expEvery=+process.argv[3]||3;
for (const f of ['data/sea','core/routes','core/trade','core/state','core/officer','core/sim','core/expedition','core/quest']) require(path.join(root,'src',f+'.js'));
const G=globalThis.G;eval(require('fs').readFileSync(__dirname+'/sim-botfn.js','utf8'));
const s=G.State.create(0);let t=0;const log=[];const say=m=>log.push(`${(t/60).toFixed(1)}m ${m}`);
const RT=[['ningbo','nagasaki'],['nagasaki','quanzhou','ningbo'],['nagasaki','quanzhou','malacca','ningbo']];
function buy(){const q=G.Quest.current(s);if(q&&q.ready&&q.reward){G.Quest.claim(s);say('QUEST done: '+q.text);return true;}
 // quest-directed
 if(q){if(q.text.includes('화물칸')&&G.State.upgradeShip(s,'hold').ok)return true;if(q.text.includes('전투원')&&G.State.recruit(s,'bau').ok)return true;if(q.text.includes('대포')&&G.State.upgradeShip(s,'cannon').ok)return true;}
 const opts=[];for(const k of ['hold','cannon','hull','sail'])if(s.ship[k]<G.BAL.upgrade.maxLv)opts.push(['up',k,G.State.upgradeCost(s.ship[k]).gold]);
 for(const c of G.DATA.crew)if(!c.special&&!s.crew[c.id])opts.push(['rec',c.id,c.cost]);
 for(const id in s.crew)if(s.crew[id].lv<5)opts.push(['pro',id,G.State.promoteCost(s.crew[id].lv).gold]);
 opts.sort((a,b)=>a[2]-b[2]);const o=opts[0];if(!o)return false;
 const r=o[0]==='up'?G.State.upgradeShip(s,o[1]):o[0]==='rec'?G.State.recruit(s,o[1]):G.State.promote(s,o[1]);return r.ok;}
let nextExp=expEvery*60;
for(;t<mins*60;){G.Sim.tick(s,1);t++;
 if(t%300===0){let b=null,bg=-1;for(const r of RT){const g=G.Trade.estimate(s,r).goldPerSec;if(g>bg){bg=g;b=r;}}if(b.join()!==s.voyage.route.join()){G.Sim.setRoute(s,b);say('ROUTE '+b.join('>'));}}
 if(t>=nextExp&&s.crew.bau){nextExp=t+expEvery*60;const lv=G.Exp.maxLv(s,'pirate_sea');G.Exp.start(s,'pirate_sea',lv);let et=0;while(!s.exp.done){G.Exp.step(s,1/30,botInput(s.exp,0.8));et+=1/30;}
  const r=G.Exp.finish(s);t+=Math.round(et);G.Sim.tick(s,et);{const d=G.State.derived(s);say(`EXP lv${lv} ${r.result} +${r.gold}g +${r.supplies}s dps=${(d.fire*d.guns/d.reload).toFixed(0)} hp=${d.maxHp} ship=${Object.values(s.ship).join("")} gold=${Math.round(s.gold)}`);}}
 while(buy());}
console.log(log.join('\n'));console.log('ship',JSON.stringify(s.ship),'crew',JSON.stringify(s.crew),'zoneLv',JSON.stringify(s.zoneLv),'g/min',(G.Trade.estimate(s).goldPerSec*60).toFixed(0));
