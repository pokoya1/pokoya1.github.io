// addons/arms/ik.js - Math3D / IK / Arm / Sleeve factories (Vector Avatar derived, MIT notice in standalone build).
/* Vector Avatar 4a077830ec5a8d637fe7ee2ee90fbf24eb581180
MIT License

Copyright (c) 2026 gear_machine

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

---

This license applies to the source code and documentation. The sample character
"Kariusagi" (仮うさぎ) and its pictures and parts are covered by ASSETS_LICENSE.md.
*/
const Math3D=(() => {

// Minimal quaternion / vector math so that src/core stays renderer-independent.
                                     
                                              // x, y, z, w

const IDENTITY       = [0, 0, 0, 1];
const DEG = Math.PI / 180;

function quatFromEulerDeg(x        , y        , z        )       {
  // Intrinsic XYZ order (same as three.js Euler default "XYZ").
  const c1 = Math.cos((x * DEG) / 2), s1 = Math.sin((x * DEG) / 2);
  const c2 = Math.cos((y * DEG) / 2), s2 = Math.sin((y * DEG) / 2);
  const c3 = Math.cos((z * DEG) / 2), s3 = Math.sin((z * DEG) / 2);
  return [
    s1 * c2 * c3 + c1 * s2 * s3,
    c1 * s2 * c3 - s1 * c2 * s3,
    c1 * c2 * s3 + s1 * s2 * c3,
    c1 * c2 * c3 - s1 * s2 * s3,
  ];
}

function quatMul(a      , b      )       {
  const [ax, ay, az, aw] = a, [bx, by, bz, bw] = b;
  return [
    ax * bw + aw * bx + ay * bz - az * by,
    ay * bw + aw * by + az * bx - ax * bz,
    az * bw + aw * bz + ax * by - ay * bx,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

function quatNormalize(q      )       {
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}

function quatSlerp(a      , b      , t        )       {
  let [bx, by, bz, bw] = b;
  let cos = a[0] * bx + a[1] * by + a[2] * bz + a[3] * bw;
  if (cos < 0) { cos = -cos; bx = -bx; by = -by; bz = -bz; bw = -bw; }
  if (cos > 0.9995) {
    return quatNormalize([a[0] + (bx - a[0]) * t, a[1] + (by - a[1]) * t, a[2] + (bz - a[2]) * t, a[3] + (bw - a[3]) * t]);
  }
  const th = Math.acos(cos), s = Math.sin(th);
  const wa = Math.sin((1 - t) * th) / s, wb = Math.sin(t * th) / s;
  return [a[0] * wa + bx * wb, a[1] * wa + by * wb, a[2] * wa + bz * wb, a[3] * wa + bw * wb];
}

function quatAngleDeg(a      , b      )         {
  const d = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]);
  return (2 * Math.acos(Math.min(1, d))) / DEG;
}

function vecLerp(a      , b      , t        )       {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function lerp(a        , b        , t        )         {
  return a + (b - a) * t;
}

/** Ease used for "smooth" keys (cubic in-out). */
function smoothstep(t        )         {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function quatConj(q      )       {
  return [-q[0], -q[1], -q[2], q[3]];
}

/** Rotate a vector by a unit quaternion. */
function quatRotate(q      , v      )       {
  const [x, y, z, w] = q;
  const ix = w * v[0] + y * v[2] - z * v[1];
  const iy = w * v[1] + z * v[0] - x * v[2];
  const iz = w * v[2] + x * v[1] - y * v[0];
  const iw = -x * v[0] - y * v[1] - z * v[2];
  return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
}

/** Unit quaternion of the rotation whose matrix has the given (orthonormal) columns,
 *  i.e. it maps +X to ex, +Y to ey and +Z to ez. */
function quatFromBasis(ex      , ey      , ez      )       {
  const m00 = ex[0], m10 = ex[1], m20 = ex[2];
  const m01 = ey[0], m11 = ey[1], m21 = ey[2];
  const m02 = ez[0], m12 = ez[1], m22 = ez[2];
  const tr = m00 + m11 + m22;
  let q      ;
  if (tr > 0) {
    const s = 0.5 / Math.sqrt(tr + 1);
    q = [(m21 - m12) * s, (m02 - m20) * s, (m10 - m01) * s, 0.25 / s];
  } else if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
    q = [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
  } else if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
    q = [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s];
  } else {
    const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
    q = [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s];
  }
  return quatNormalize(q);
}

return {IDENTITY,quatConj,quatFromBasis,quatFromEulerDeg,quatMul,quatRotate};
})();
const IK=(() => {
const {IDENTITY,quatConj,quatFromBasis,quatFromEulerDeg,quatMul,quatRotate}=Math3D;
// Two-bone arm IK: solve the upper/lower arm rotations that put the wrist on a target.
// Works in the normalized humanoid space (docs/data-format.md §1): +Y up, the character faces
// +Z, its left is +X; at rest (T-pose) the left arm points along +X and the right arm along -X.
// The elbow bends about the upper arm's local Z axis (like the hand-keyed motions: a left
// forearm flexes with +Z, a right forearm with -Z), so the forearm folds toward the upper
// arm's local +Y. Renderer-independent: callers give world positions in any consistent unit.


                      

                     
                                     
                  
                                                                          
                
                                                                  
                  
                                                                   
                   
 

const DEFAULT_ARM_LIMITS            = { maxBend: 140, maxUp: 40, maxBack: 15, maxCross: 25 };

                      
             
                                                              
                 
                                                                           
                  
                   
                  
                                   
               
                                                                                     
              
                              
 

                       
                                            
              
              
                                              
              
                             
               
                                                        
                   
 

const dot = (a      , b      ) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a      , b      )       => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a      , b      )       => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a      , k        )       => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a      , b      )       => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a      ) => Math.hypot(a[0], a[1], a[2]);
const unit = (a      )       => { const l = norm(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const DEG = Math.PI / 180;

/** Keep a unit direction inside the arm's range of motion (see ArmLimits). */
function limitDirection(side      , d      , lim            = DEFAULT_ARM_LIMITS)       {
  const s = side === "L" ? 1 : -1;
  let v       = unit(d);
  // set one component, rescale the other two so the vector stays unit length
  const pin = (v      , i        , val        )       => {
    const o = [0, 1, 2].filter((k) => k !== i);
    const rest = Math.hypot(v[o[0]], v[o[1]]);
    const want = Math.sqrt(Math.max(0, 1 - val * val));
    const out       = [...v]        ;
    out[i] = val;
    if (rest > 1e-9) { out[o[0]] = (v[o[0]] / rest) * want; out[o[1]] = (v[o[1]] / rest) * want; }
    else { out[o[0]] = want; out[o[1]] = 0; }
    return out;
  };
  for (let it = 0; it < 3; it++) {
    if (v[1] > Math.sin(lim.maxUp * DEG)) v = pin(v, 1, Math.sin(lim.maxUp * DEG));
    if (v[2] < -Math.sin(lim.maxBack * DEG)) v = pin(v, 2, -Math.sin(lim.maxBack * DEG));
    if (s * v[0] < -Math.sin(lim.maxCross * DEG)) v = pin(v, 0, -s * Math.sin(lim.maxCross * DEG));
  }
  return unit(v);
}

/** A target for pointing at something on the screen plane: the arm also leans `forwardDeg`
 *  toward the viewer (+Z), so it does not lie flat in the body plane (motion-rules M5: keep it
 *  small, about 10 deg, so a sideways arm is still drawn behind the shoulder). */
function screenTarget(shoulder      , x        , y        , forwardDeg = 8)       {
  const dx = x - shoulder[0], dy = y - shoulder[1];
  return [x, y, shoulder[2] + Math.tan(forwardDeg * DEG) * Math.hypot(dx, dy)];
}

function solveArm(inp            )              {
  const lim            = { ...DEFAULT_ARM_LIMITS, ...(inp.limits ?? {}) };
  const s = inp.side === "L" ? 1 : -1;
  const a = inp.upperLen, b = inp.foreLen;
  const raw = sub(inp.target, inp.shoulder);
  const dist = norm(raw);
  const t = limitDirection(inp.side, dist > 1e-9 ? raw : [s, 0, 0], lim);
  // reachable distances: fully stretched .. folded to maxBend
  const dMax = a + b;
  const dMin = Math.sqrt(Math.max(0, a * a + b * b + 2 * a * b * Math.cos(lim.maxBend * DEG)));
  const d = Math.min(dMax * 0.99999, Math.max(dMin, dist));
  const reached = dist <= dMax + 1e-6 && dist >= dMin - 1e-6;
  // pole: the part of the requested elbow direction that is perpendicular to the target line
  let pole       = inp.pole ? unit(inp.pole) : unit([0, -1, -0.35]);
  let pp = sub(pole, mul(t, dot(pole, t)));
  if (norm(pp) < 1e-4) { pole = [0, 0, -1]; pp = sub(pole, mul(t, dot(pole, t))); }
  if (norm(pp) < 1e-4) { pole = [0, -1, 0]; pp = sub(pole, mul(t, dot(pole, t))); }
  pp = unit(pp);
  // law of cosines: angle between the upper arm and the target line, and the elbow flexion
  const cosA = Math.max(-1, Math.min(1, (a * a + d * d - b * b) / (2 * a * d)));
  const alpha = Math.acos(cosA);
  const cosE = Math.max(-1, Math.min(1, (a * a + b * b - d * d) / (2 * a * b)));
  const bend = Math.PI - Math.acos(cosE);
  // upper arm direction (elbow pushed toward the pole) and its flexion side (local +Y)
  const u = add(mul(t, Math.cos(alpha)), mul(pp, Math.sin(alpha)));
  const y = unit(sub(mul(t, Math.sin(alpha)), mul(pp, Math.cos(alpha))));
  const ex = mul(u, s); // the bone runs along local +X (left) or -X (right)
  const ez = cross(ex, y);
  const world = quatFromBasis(ex, y, ez);
  const upper = quatMul(quatConj(inp.parentRot), world);
  const lower = quatFromEulerDeg(0, 0, s * bend / DEG);
  const elbow = add(inp.shoulder, mul(u, a));
  const fore = quatRotate(quatMul(world, lower), [s, 0, 0]);
  const wrist = add(elbow, mul(fore, b));
  return { upper, lower, wrist, bend: bend / DEG, reached };
}

return {solveArm};
})();
// Model coordinates use RC04's 1024-square artboard, +Y down. In the IK solver +Y is up.
function createArm(shoulder,restElbow,neutral) {
  const poses = { neutral, chest:[512,450], high:[175,135], side:[65,470] };
  const distance = (p,q) => Math.hypot(p[0]-q[0],p[1]-q[1]);
  const upper = distance(shoulder,restElbow), fore = distance(restElbow,neutral);
  const limits = {maxBend:150, maxUp:90, maxBack:90, maxCross:90};
  const min = Math.sqrt(upper*upper + fore*fore + 2*upper*fore*Math.cos(limits.maxBend*Math.PI/180));
  const max = distance(shoulder,neutral);
  const heading = ([x,y]) => Math.atan2(y-shoulder[1],x-shoulder[0]);
  function solve(target, lastAngle, dt) {
    const radius = distance(target,shoulder);
    // Keep the previous direction in a small disk. On exit, turn continuously
    // even when the pointer has crossed the center to the opposite side.
    const desired = radius < min * 0.4 ? lastAngle : heading(target);
    const difference = Math.atan2(Math.sin(desired-lastAngle),Math.cos(desired-lastAngle));
    const step = dt === Infinity ? Infinity : Math.min(dt,1/30) * 7;
    const angle = lastAngle + Math.max(-step,Math.min(step,difference));
    const r = Math.max(min,Math.min(max,radius)), x=Math.cos(angle), y=Math.sin(angle);
    const result = IK.solveArm({side:'R', shoulder:[0,0,0], parentRot:Math3D.IDENTITY,
      upperLen:upper,foreLen:fore,target:[x*r,-y*r,0],pole:[-y,-x,0],limits});
    const bone = Math3D.quatRotate(result.upper,[-upper,0,0]);
    const toArt = v => [shoulder[0]+v[0],shoulder[1]-v[1]];
    return {angle, elbow:toArt(bone), wrist:toArt(result.wrist), bend:result.bend,
      target:[...target], radial:radius < min-0.01 ? '内側の限界' : radius > max+0.01 ? '外側の限界' : '',
      turning:Math.abs(difference)>step+1e-9};
  }
  const home = () => solve(neutral,heading(neutral),Infinity);
  return {shoulder,restElbow,neutral,poses,upper,fore,min,max,distance,solve,home};
}
const Arm=createArm([389.5,400],[305,610],[229,806]);


// Cross-sections of the RC04 right-arm texture in its own bone frame.
function createSleeve(Arm,origin,project) {
  const S=Arm.shoulder, E=Arm.restElbow, W=Arm.neutral;
  const axis=[(E[0]-S[0])/Arm.upper,(E[1]-S[1])/Arm.upper];
  const normal=[-axis[1],axis[0]];
  const upperAxis=Math.atan2(axis[1],axis[0]);
  const foreAxis=Math.atan2(W[1]-E[1],W[0]-E[0]);
  const smooth=x=>{x=Math.max(0,Math.min(1,x));return x*x*(3-2*x);};
  const rows=[-52,-35,-16,0,20,45,70,100,135,155,172,190,205,216,Arm.upper,238,250,266,284,300,324,345,375,400,436,465,495,530,560,600];
  const across=[-66,-45,-22,0,22,45,66];
  const vertices=rows.flatMap(s=>across.map(n=>{
    const x=S[0]+s*axis[0]+n*normal[0],y=S[1]+s*axis[1]+n*normal[1];
    return {x,y,u:x-origin[0],v:y-origin[1],s,n,weight:smooth((s-Arm.upper+72)/144)};
  }));
  const triangles=[];
  for(let row=0;row<rows.length-1;row++)for(let col=0;col<across.length-1;col++){
    const i=row*across.length+col,j=i+across.length;
    triangles.push([i,j,j+1],[i,j+1,i+1]);
  }
  function angles(p){
    const upper=Math.atan2(p.elbow[1]-S[1],p.elbow[0]-S[0])-upperAxis;
    const fore=Math.atan2(p.wrist[1]-p.elbow[1],p.wrist[0]-p.elbow[0])-foreAxis;
    const relative=Math.atan2(Math.sin(fore-upper),Math.cos(fore-upper));
    return {upper,relative};
  }
  function corrections(p){
    const deep=smooth((p.bend-90)/54);
    const lifted=smooth((S[1]-p.elbow[1]+30)/150);
    return {deep,lifted};
  }
  function deform(p,corrected=true){
    const reach=p.axis,scale=p.scale??1;
    if(reach)p={...p,elbow:p.fullElbow,wrist:p.fullWrist};
    const shoulderUp=smooth((S[1]-p.elbow[1]-90)/118);
    const {deep,lifted}=corrected?corrections(p):{deep:0,lifted:0};
    const {upper,relative}=angles(p);
    return vertices.map(v=>{
      const r=upper+relative*v.weight, co=Math.cos(r),si=Math.sin(r);
      const fold=smooth(1-Math.abs(v.s-Arm.upper)/82);
      const shoulderWidth=smooth((v.s+25)/55)*smooth((111-v.s)/65);
      const outer=smooth(v.n/50);
      const rootTaper=smooth((v.s+45)/51)*smooth((118-v.s)/78);
      const shape=v.n*(shoulderWidth*lifted*.23 - shoulderUp*rootTaper*(.22+.18*outer) - fold*deep*(.10+.28*outer));
      const x=v.x-E[0]+normal[0]*shape,y=v.y-E[1]+normal[1]*shape;
      const boneX=p.elbow[0]+co*x-si*y,boneY=p.elbow[1]+si*x+co*y;
      // Keep the proximal cap under the hood while the upper arm lifts.
      const free=smooth((v.s+14+9*lifted)/65);
      let destX=v.x+free*(boneX-v.x), destY=v.y+free*(boneY-v.y);
      if(p.wristBend){
        const along=(v.x-W[0])*Math.cos(foreAxis)+(v.y-W[1])*Math.sin(foreAxis);
        const handAngle=p.wristBend*Math.PI/180*smooth((along+41)/83);
        const x=destX-p.wrist[0],y=destY-p.wrist[1];
        destX=p.wrist[0]+Math.cos(handAngle)*x-Math.sin(handAngle)*y;
        destY=p.wrist[1]+Math.sin(handAngle)*x+Math.cos(handAngle)*y;
      }
      if(reach)[destX,destY]=project(destX,destY,reach,scale);
      return {...v,x:destX,y:destY};
    });
  }
  function readImage(image,newCanvas){
    const cv=newCanvas(image.width,image.height),c=cv.getContext('2d',{willReadFrequently:true});
    c.drawImage(image,0,0);return c.getImageData(0,0,cv.width,cv.height).data;
  }
  function prepare(images,newCanvas,{liveHead=false}={}){
    const texture=readImage(images.arm,newCanvas),mask=readImage(images.mask,newCanvas);
    const tile=newCanvas(1,1),ctx=tile.getContext('2d');
    const headMask=liveHead?null:readImage(images.head,newCanvas);
    return {...images,texture,mask,headMask,tile,ctx,geometry:null};
  }
  function bounds(points){
    let x=Infinity,y=Infinity,r=-Infinity,b=-Infinity;
    for(const v of points){x=Math.min(x,v.x);r=Math.max(r,v.x);y=Math.min(y,v.y);b=Math.max(b,v.y);}
    x=Math.floor(x)-1;y=Math.floor(y)-1;
    return {x,y,w:Math.ceil(r)-x+1,h:Math.ceil(b)-y+1};
  }
  // Fill at destination pixel centers with shared half-open scanline edges.
  // Blending source texels in premultiplied alpha preserves the outline of the fingers.
  function raster(art,p,corrected=true){
    if(art.geometry?.pose===p&&art.geometry.corrected===corrected&&art.geometry.part===art.part)return art.geometry;
    const {deep,lifted}=corrected?corrections(p):{deep:0,lifted:0};
    const pts=deform(p,corrected), box=bounds(pts), {x:ox,y:oy,w,h}=box;
    // Reuse buffers during dragging; the local tile may extend outside the RC04 artboard.
    const pad=32,tw=Math.ceil(w/pad)*pad,th=Math.ceil(h/pad)*pad;
    if(art.tile.width!==tw||art.tile.height!==th){
      art.tile.width=tw;art.tile.height=th;art.buffer=art.ctx.createImageData(tw,th);
    }
    const dest=art.buffer.data;dest.fill(0);
    let partPixels=null;
    if(art.part){
      if(art.partTile.width!==tw||art.partTile.height!==th||!art.partBuffer){
        art.partTile.width=tw;art.partTile.height=th;
        art.partBuffer=art.partCtx.createImageData(tw,th);
      }
      partPixels=art.partBuffer.data;partPixels.fill(0);
    }
    const tex=art.texture, mw=art.base.width, matte=art.mask;
    const iw=art.arm.width,ih=art.arm.height;
    for(const indices of triangles){
      const [a,b,c]=indices.map(i=>pts[i]);
      const bx=b.x-a.x,by=b.y-a.y,cx=c.x-a.x,cy=c.y-a.y,det=bx*cy-cx*by;
      if(Math.abs(det)<1e-7)continue;
      const gradient=key=>[( (b[key]-a[key])*cy-(c[key]-a[key])*by)/det,
                             (bx*(c[key]-a[key])-cx*(b[key]-a[key]))/det];
      const [ux,uy]=gradient('u'),[vx,vy]=gradient('v'),[sx,sy]=gradient('s'),[nx,ny]=gradient('n');
      // Keep the underfold behind the front of the sleeve when a cell reverses.
      if(corrected&&det<0&&a.s>160&&a.s<295)continue;
      const edges=[[a,b],[b,c],[c,a]].filter(([a,b])=>Math.abs(a.y-b.y)>1e-8)
        .map(([a,b])=>({ymin:Math.min(a.y,b.y),ymax:Math.max(a.y,b.y),x:a.x,y:a.y,dx:(b.x-a.x)/(b.y-a.y)}));
      const top=Math.ceil(Math.min(a.y,b.y,c.y)-.5),bottom=Math.ceil(Math.max(a.y,b.y,c.y)-.5);
      for(let row=top;row<bottom;row++){
        const scan=row+.5;let lo=Infinity,hi=-Infinity;
        for(const e of edges)if(scan>=e.ymin&&scan<e.ymax){
          const hit=e.x+(scan-e.y)*e.dx;lo=Math.min(lo,hit);hi=Math.max(hi,hit);
        }
        const left=Math.ceil(lo-.5),right=Math.ceil(hi-.5);
        if(left>=right)continue;
        const dx=left+.5-a.x,dy=scan-a.y;
        let u=a.u+ux*dx+uy*dy-.5,v=a.v+vx*dx+vy*dy-.5,s=a.s+sx*dx+sy*dy,norm=a.n+nx*dx+ny*dy;
        for(let x=left;x<right;x++,u+=ux,v+=vx,s+=sx,norm+=nx){
          if(u<-.99||v<-.99||u>=iw||v>=ih)continue;
          const fx=Math.max(0,Math.min(iw-1,u)),fy=Math.max(0,Math.min(ih-1,v));
          const ix=Math.floor(fx),iy=Math.floor(fy),du=fx-ix,dv=fy-iy;
          const k=4*(iy*iw+ix), l=k+(ix+1<iw?4:0), m=k+(iy+1<ih?iw*4:0), n=m+l-k;
          const wa=tex[k+3]*(1-du)*(1-dv), wb=tex[l+3]*du*(1-dv),
                wc=tex[m+3]*(1-du)*dv, wd=tex[n+3]*du*dv,alpha=wa+wb+wc+wd;
          if(alpha<.5)continue;
          const inside=x>=0&&x<mw&&row>=0&&row<1024;
          const maskIndex=(row*mw+x)*4+3;
          const occ=inside?matte[maskIndex]/255:0;
          const head=corrected&&inside&&art.headMask?art.headMask[maskIndex]/255:0;
          // The sleeve opens out in front of the jacket; the hood and face retain
          // their foreground contour while the arm passes around them.
          const visible=1-Math.max(head,occ*(1-smooth((s-139+44*lifted)/10)));
          const opacity=alpha*visible;if(opacity<.5)continue;
          const out=4*((row-oy)*tw+x-ox),old=dest[out+3]*(1-opacity/255),total=opacity+old;
          // Two soft folds inside the bend, applied in original sleeve coordinates.
          let shade=1;
          if(deep>.001&&s>182&&s<264&&norm<6){
            const inner=smooth((6-norm)/24)*smooth((norm+54)/13);
            const a=(s-209+.33*norm)/4.2,b=(s-235-.24*norm)/5.4;
            shade-=deep*inner*(.22*Math.max(0,1-a*a)+.13*Math.max(0,1-b*b));
          }
          for(let ch=0;ch<3;ch++){
            const rgb=(tex[k+ch]*wa+tex[l+ch]*wb+tex[m+ch]*wc+tex[n+ch]*wd)/alpha;
            dest[out+ch]=(rgb*shade*opacity+dest[out+ch]*old)/total;
          }
          dest[out+3]=total;
          if(partPixels){
            const weight=art.part==='upper'?smooth((Arm.upper-8-s)/32):smooth((s-Arm.upper-Arm.fore+3)/22);
            partPixels[out+3]=opacity*weight+partPixels[out+3]*(1-opacity/255);
          }
        }
      }
    }
    art.ctx.putImageData(art.buffer,0,0);
    if(partPixels)art.partCtx.putImageData(art.partBuffer,0,0);
    return art.geometry={pose:p,corrected,part:art.part,points:pts,...box};
  }
  function draw(c,art,p,wire,corrected=true){
    const rest=Arm.distance(p.wrist,W)<1e-6&&Arm.distance(p.elbow,E)<1e-6;
    c.drawImage(rest?art.neutral:art.base,0,0);
    let pts;
    if(!rest){const tile=raster(art,p,corrected);c.drawImage(art.tile,tile.x,tile.y);pts=tile.points;}
    if(!wire)return;
    pts=pts||deform(p,corrected);c.beginPath();
    for(const [i,j,k] of triangles){c.moveTo(pts[i].x,pts[i].y);c.lineTo(pts[j].x,pts[j].y);c.lineTo(pts[k].x,pts[k].y);c.closePath();}
    c.strokeStyle='rgba(3,91,78,.35)';c.lineWidth=1;c.stroke();
  }
  return {draw,deform,prepare,raster,vertices,triangles};
}
const Sleeve=createSleeve(Arm,[148,360],(...args)=>Raise.project(...args));

