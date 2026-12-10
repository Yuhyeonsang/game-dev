// 원정 봇 승률 표. 사용: node tools/sim-bot.js [판 수] [숙련도 0~1] [위험도]
// 원정 봇: 가까운 적을 옆구리에 두도록 조타, 낙하 원 회피, 돛/노 자동 선택
const path=require('path');const root=require('path').join(__dirname,'..');
for (const f of ['data/sea','core/routes','core/trade','core/market','core/craft','core/fleet','core/state','core/officer','core/sim','core/expedition']) require(path.join(root,'src',f+'.js'));
const G=globalThis.G;
function botInput(X,skill){
  const P=X.p;let mx=0,my=0,dash=false;
  // threat: enemy balls landing near me
  let tx=0,ty=0,threat=false;
  for(const b of X.balls){if(b.own!=='e'||b.blocked)continue;const d=Math.hypot(P.x-b.tx,P.y-b.ty);const left=b.T-b.t;
    if(d<b.r+G.BAL.exp.shipR+8){threat=true;tx+= (P.x-b.tx)/(d||1);ty+=(P.y-b.ty)/(d||1);if(left<0.25&&Math.random()<skill)dash=true;}}
  if(threat&&Math.random()<skill){const a=Math.atan2(ty,tx);// prefer turning sideways from current heading
    const h=P.ang, s1=h+Math.PI/2, s2=h-Math.PI/2; const c=Math.cos(s1-a)>Math.cos(s2-a)?s1:s2; const a2=Math.cos(h-a)>0.3?h:c; mx=Math.cos(a2);my=Math.sin(a2);}
  else{ // put nearest enemy on beam
    let e=null,bd=1e9;for(const q of X.enemies){const d=Math.hypot(q.x-P.x,q.y-P.y);if(d<bd){bd=d;e=q;}}
    if(e){const bear=Math.atan2(e.y-P.y,e.x-P.x);const want=bd>170?bear:(bd<90?bear+Math.PI:null);
      let h; if(want!=null)h=want; else{const a1=bear+Math.PI/2,a2=bear-Math.PI/2;h=Math.cos(a1-P.ang)>Math.cos(a2-P.ang)?a1:a2;}
      // avoid walls: steer to center when near edge
      const cxp=X.W/2-P.x,cyp=X.H/2-P.y; if(P.x<40||P.x>X.W-40||P.y<50||P.y>X.H-40)h=Math.atan2(cyp,cxp);
      mx=Math.cos(h);my=Math.sin(h);} else {mx=Math.cos(P.ang)*0.5;my=Math.sin(P.ang)*0.5;}
  }
  // reef avoid: if reef ahead within 40, turn
  for(const r of X.reefs){const ax=P.x+Math.cos(P.ang)*35,ay=P.y+Math.sin(P.ang)*35;if(Math.hypot(ax-r.x,ay-r.y)<r.r+14){const a=Math.atan2(P.y-r.y,P.x-r.x);mx=Math.cos(a);my=Math.sin(a);}}
  const sail=(G.Exp.bestMode(X)==='sail')!==P.sails && P.sailK%1===0;
  return {mx,my,dash,sail};
}
function run(setup,skill,seed){const s=G.State.create(0, { manual: false });s.seed=seed;setup(s);s.zoneLv={pirate_sea:9};G.Exp.start(s,'pirate_sea',LV);
  while(!s.exp.done){G.Exp.step(s,1/30,botInput(s.exp,skill));}
  const X=s.exp;return {res:X.done,t:X.t,hp:X.p.hp/X.p.maxHp,kills:X.kills,flag:X.flagDown};}
const setups={
 'lv0':s=>{},
 'early(hull1 cannon1 +2 sailors)':s=>{s.ship.hull=1;s.ship.cannon=1;s.roster=Array.from({length:2},(_,i)=>G.Officer.clean({name:'s'+i,nation:'ming',age:25,grade:0,st:{nav:40,trade:40,gun:40,fix:40}}));},
 'mid(h3 c3 s2 +6 sailors)':s=>{Object.assign(s.ship,{hull:3,cannon:3,sail:2});s.roster=Array.from({length:5},(_,i)=>G.Officer.clean({name:'s'+i,nation:'ming',age:25,grade:0,st:{nav:40,trade:40,gun:50,fix:40}}));s.officers.gunner=Array.from({length:1},(_,i)=>G.Officer.clean({name:'s'+i,nation:'ming',age:25,grade:0,st:{nav:40,trade:40,gun:55,fix:40}}))[0];},
 'late(h6 c6 s5 10 sailors)':s=>{Object.assign(s.ship,{hull:6,cannon:6,sail:5});s.roster=Array.from({length:8},(_,i)=>G.Officer.clean({name:'s'+i,nation:'ming',age:25,grade:0,st:{nav:40,trade:40,gun:55,fix:40}}));s.officers.gunner=Array.from({length:1},(_,i)=>G.Officer.clean({name:'s'+i,nation:'ming',age:25,grade:0,st:{nav:40,trade:40,gun:80,fix:40}}))[0];s.officers.carpenter=Array.from({length:1},(_,i)=>G.Officer.clean({name:'s'+i,nation:'ming',age:25,grade:0,st:{nav:40,trade:40,gun:50,fix:40}}))[0];},
};
const N=+process.argv[2]||30,skill=+process.argv[3]||0.8,LV=+process.argv[4]||1;
for(const k in setups){let fails=0,w=0,flag=0,t=0,hp=0,kills=0;for(let i=0;i<N;i++){Math.random=(()=>{let x=i*9301+49297;return()=>((x=(x*9301+49297)%233280)/233280);})();const r=run(setups[k],skill,1000+i*77);if(r.res==='clear')w++;if(r.res==='fail')fails++;if(r.flag)flag++;t+=r.t;hp+=r.res==='clear'?r.hp:0;kills+=r.kills;}
 console.log(k.padEnd(36),'win',(w/N*100).toFixed(0)+'%','flagKill',(flag/N*100).toFixed(0)+'%','avgT',(t/N).toFixed(0),'hpLeft(w)',w?(hp/w*100).toFixed(0)+'%':'-','kills',(kills/N).toFixed(1),'sunk',(fails/N*100).toFixed(0)+'%');}
