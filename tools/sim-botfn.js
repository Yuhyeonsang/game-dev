// sim-journey.js가 읽어 쓰는 원정 봇 입력 함수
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
