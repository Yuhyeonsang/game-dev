// 항로별 정상 상태 수익(추정 vs 실제 항해). 사용: node tools/sim-routes.js
const path=require('path');const root=require('path').join(__dirname,'..');
for (const f of ['data/sea','core/routes','core/trade','core/market','core/craft','core/fleet','core/state','core/sim','core/expedition']) require(path.join(root,'src',f+'.js'));
const G=globalThis.G;const ids=G.DATA.ports.map(p=>p.id);const res=[];
const perm=(arr,k,pre=[])=>{if(pre.length===k){res.push(pre.slice());return;}for(const a of arr)if(!pre.includes(a))perm(arr,k,[...pre,a]);};
perm(ids,2);perm(ids,3);perm(ids,4);
// canonical dedupe by rotation
const seen=new Set();const routes=res.filter(r=>{if(!G.Routes.validRoute(r))return false;const k=[...Array(r.length).keys()].map(i=>r.slice(i).concat(r.slice(0,i)).join('>')).sort()[0];if(seen.has(k))return false;seen.add(k);return true;});
for(const hold of [0,3,6,10]){const s=G.State.create(0, { manual: false });s.ship.hold=hold;s.gold=1e9;
 const out=routes.map(r=>{const e=G.Trade.estimate(s,r);// also real sim
  s.voyage=null;s.demand={};G.Sim.setRoute(s,r);const g0=s.gold+(s.voyage.cargo?s.voyage.cargo.cost:0);G.Sim.tick(s,600);G.Sim.tick(s,600);const g1=s.gold;G.Sim.tick(s,600);const real=(s.gold-g1)/10;
  return [r.join('>'),(e.goldPerSec*60).toFixed(0),real.toFixed(0)]});
 out.sort((a,b)=>b[2]-a[2]);console.log('hold',hold,'cap',G.State.derived(s).capacity);console.log(out.slice(0,5).map(x=>'  '+x.join('  ')).join('\n'));}
