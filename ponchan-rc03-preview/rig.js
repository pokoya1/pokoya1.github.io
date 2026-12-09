/* World-space geometry. Head, neck and body are connected by explicit anchors. */
(function(root){
  'use strict';
  const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
  const transform=(m,x,y)=>[m[0]*x+m[2]*y+m[4],m[1]*x+m[3]*y+m[5]];
  const around=(a,b,c,d,px,py,x=px,y=py)=>[a,b,c,d,x-a*px-c*py,y-b*px-d*py];
  function pose(s,rig){
    const {body,neck,head}=rig, [ax,ay]=body.anchor,[tx,ty]=neck.top,[bx,by]=neck.base;
    const br=clamp(s.breath,0,1),sx=1+body.scaleX*br,sy=1+body.scaleY*br;
    const a=clamp(s.shoulder||0,-1,1)*body.leanMax*Math.PI/180;
    const ca=Math.cos(a),sa=Math.sin(a);
    const bm=around(ca*sx,sa*sx,-sa*sy,ca*sy,ax,ay);
    const base=transform(bm,bx,by),restTop=transform(bm,tx,ty);
    const roll=clamp(s.roll,-head.maxRoll,head.maxRoll)*Math.PI/180;
    const angle=roll*head.neckShare,cs=Math.cos(angle),sn=Math.sin(angle);
    const vx=restTop[0]-base[0],vy=restTop[1]-base[1];
    const nod=clamp(s.nod,0,1);
    const top=[base[0]+cs*vx-sn*vy,base[1]+sn*vx+cs*vy+head.nodDy*nod];
    const hc=Math.cos(roll+a),hs=Math.sin(roll+a);
    const hy=1+(head.nodScaleY-1)*nod;
    const hm=around(hc,hs,-hs*hy,hc*hy,tx,ty,...top);
    return {body:bm,head:hm,base,top,neckAngle:angle*180/Math.PI,roll:roll*180/Math.PI};
  }
  function neckRow(y,p,rig){
    // Upper center follows head, lower center follows body; smooth blend.
    const [tx,ty]=rig.neck.top,[,by]=rig.neck.base;
    const u=clamp((y-ty)/(by-ty),0,1),w=u*u*(3-2*u);
    const h=transform(p.head,tx,y),b=transform(p.body,tx,y);
    return [h[0]*(1-w)+b[0]*w,h[1]*(1-w)+b[1]*w];
  }
  const api={pose,neckRow,transform};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.PawnRig=api;
})(typeof window!=='undefined'?window:globalThis);
