// 밸런스 시뮬: 방치 경제 (가장 싼 항목 자동 구매, 5분마다 최적 항로). 사용: node tools/sim-econ.js [원정 간격(분), 0=없음] [시간(분)]
const path=require('path');const root=require('path').join(__dirname,'..');const expEvery=+process.argv[2]||0;const mins=+process.argv[3]||360;
for (const f of ['data/sea','core/routes','core/trade','core/state','core/officer','core/sim','core/expedition','core/quest']) require(path.join(root,'src',f+'.js'));
const G=globalThis.G;const s=G.State.create(0);let t=0;const log=[];const mark={};
function tryBuy(){const opts=[];for(const k of ['hold','sail','hull','cannon'])if(s.ship[k]<10)opts.push(['up',k,G.State.upgradeCost(s.ship[k]).gold]);
 for(const c of G.DATA.crew)if(!c.special&&!s.crew[c.id])opts.push(['rec',c.id,c.cost]);
 for(const id in s.crew)if(s.crew[id].lv<5)opts.push(['pro',id,G.State.promoteCost(s.crew[id].lv).gold]);
 opts.sort((a,b)=>a[2]-b[2]);
 for(const o of opts){const r=o[0]==='up'?G.State.upgradeShip(s,o[1]):o[0]==='rec'?G.State.recruit(s,o[1]):G.State.promote(s,o[1]);if(r.ok){log.push(`${(t/60).toFixed(1)}m ${o[0]} ${o[1]} -> g/min=${(G.Trade.estimate(s).goldPerSec*60).toFixed(0)}`);return true;}}return false;}
const RT=[['ningbo','nagasaki'],['nagasaki','quanzhou','ningbo'],['nagasaki','quanzhou','malacca','ningbo'],['nagasaki','ningbo','malacca','quanzhou']];
for(;t<mins*60;){G.Sim.tick(s,1);t++; if(t%300===0){let b=null,bg=-1;for(const r of RT){const g=G.Trade.estimate(s,r).goldPerSec;if(g>bg){bg=g;b=r;}} if(b.join()!==s.voyage.route.join()){G.Sim.setRoute(s,b);log.push((t/60).toFixed(1)+'m ROUTE '+b.join('>'));}}
 if(expEvery&&t%(expEvery*60)===0){G.Exp.start(s,'pirate_sea');s.exp.loot={gold:200,supplies:10};s.exp.done='clear';const r=G.Exp.finish(s);log.push(`${(t/60).toFixed(1)}m EXP +${r.gold}g +${r.supplies}s`);}
 while(tryBuy());}
const ups=Object.values(s.ship).reduce((a,b)=>a+b,0);
console.log(log.filter((l,i)=>i<25||l.includes('EXP')&&i<40).join('\n'));console.log('... actions',log.length,'ship',JSON.stringify(s.ship),'crew',JSON.stringify(s.crew),'sup',s.supplies,'gold',Math.round(s.gold),'g/min',(G.Trade.estimate(s).goldPerSec*60).toFixed(0));
const o=G.State.create(0);console.log('offline 8h from start:',JSON.stringify(G.Sim.applyOffline(o,8*3600)));
