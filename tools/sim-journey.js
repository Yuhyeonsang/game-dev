// 플레이어 여정: 목표 순서 + 탐욕 구매 + N분마다 원정 봇. 사용: node tools/sim-journey.js [시간(분)] [원정 간격(분)]
// 플레이어 여정: 퀘스트 순서대로 구매 우선 + 탐욕 구매, 3분마다 원정(봇), 5분마다 최적 항로
const path=require('path');const root=require('path').join(__dirname,'..');const mins=+process.argv[2]||60;const expEvery=+process.argv[3]||3;
for (const f of ['data/sea','core/routes','core/trade','core/market','core/craft','core/fleet','core/state','core/officer','core/sim','core/expedition','core/quest']) require(path.join(root,'src',f+'.js'));
const G=globalThis.G;eval(require('fs').readFileSync(__dirname+'/sim-botfn.js','utf8'));
const s=G.State.create(0, { manual: false });let t=0;const log=[];const say=m=>log.push(`${(t/60).toFixed(1)}m ${m}`);
const RT=[['ningbo','nagasaki'],['nagasaki','quanzhou','ningbo'],['nagasaki','quanzhou','malacca','ningbo']];
function buy(){const q=G.Quest.current(s);if(q&&q.ready&&q.reward){G.Quest.claim(s);say('QUEST done: '+q.text);return true;}
 // quest-directed
 if(q){if(q.text.includes('화물칸')&&G.State.upgradeShip(s,'hold').ok)return true;if(q.text.includes('고용')&&hire())return true;if(q.text.includes('대포')&&G.State.upgradeShip(s,'cannon').ok)return true;}
 const opts=[];for(const k of ['hold','cannon','hull','sail'])if(s.ship[k]<G.BAL.upgrade.maxLv)opts.push(['up',k,G.State.upgradeCost(s.ship[k]).gold]);
 place();
 if((s.quest||0)>=G.BAL.officer.afterQuest&&(s.roster||[]).length<G.BAL.officer.rosterMax)for(const o of s.tavern||[])opts.push(['hire',o,G.Officer.hireCost(s,o)]);
 opts.sort((a,b)=>a[2]-b[2]);const o=opts[0];if(!o)return false;
 if(o[0]==='hire'){const r=G.Officer.hire(s,s.tavern.indexOf(o[1]));place();return r.ok;}
 const r=G.State.upgradeShip(s,o[1]);return r.ok;}
// 선원: 주점 손님 중 가장 싼 사람 고용, 빈 직책엔 선원실에서 그 능력치가 가장 높은 사람
function hire(){if((s.quest||0)<G.BAL.officer.afterQuest||!(s.tavern||[]).length)return false;const o=s.tavern.slice().sort((a,b)=>G.Officer.hireCost(s,a)-G.Officer.hireCost(s,b))[0];const r=G.Officer.hire(s,s.tavern.indexOf(o));place();return r.ok;}
function place(){for(const p of G.BAL.officer.posts){if(s.officers[p.id]||!(s.roster||[]).length)continue;let bi=0;s.roster.forEach((o,i)=>{if(o.st[p.stat]>s.roster[bi].st[p.stat])bi=i;});G.Officer.assign(s,bi,p.id);}}
let nextExp=expEvery*60;
for(;t<mins*60;){G.Sim.tick(s,1);G.Officer.tick(s,1);t++;
 if(t%300===0){let b=null,bg=-1;for(const r of RT){const g=G.Trade.estimate(s,r).goldPerSec;if(g>bg){bg=g;b=r;}}if(b.join()!==s.voyage.route.join()){G.Sim.setRoute(s,b);say('ROUTE '+b.join('>'));}}
 if(t>=nextExp&&(s.quest||0)>=2){nextExp=t+expEvery*60;const lv=G.Exp.maxLv(s,'pirate_sea');G.Exp.start(s,'pirate_sea',lv);let et=0;while(!s.exp.done){G.Exp.step(s,1/30,botInput(s.exp,0.8));et+=1/30;}
  const r=G.Exp.finish(s);t+=Math.round(et);G.Sim.tick(s,et);{const d=G.State.derived(s);say(`EXP lv${lv} ${r.result} +${r.gold}g +${r.supplies}s dps=${(d.fire*d.guns/d.reload).toFixed(0)} hp=${d.maxHp} ship=${Object.values(s.ship).join("")} gold=${Math.round(s.gold)}`);}}
 while(buy());}
console.log(log.join('\n'));console.log('ship',JSON.stringify(s.ship),'crew',(s.roster||[]).length+'+'+Object.values(s.officers).filter(Boolean).map(o=>o.name+Math.round(o.st[G.BAL.officer.posts.find(p=>s.officers[p.id]===o).stat])).join(','),'zoneLv',JSON.stringify(s.zoneLv),'g/min',(G.Trade.estimate(s).goldPerSec*60).toFixed(0));
