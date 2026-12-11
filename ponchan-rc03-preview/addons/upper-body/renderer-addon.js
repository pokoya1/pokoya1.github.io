(function(root){
  'use strict';
  const {clamp,ease,curve}=root.PawnMotion;
  const {pose,transform}=root.PawnRig;
  const D=root.PAWN_INTEGRATION;
  const sides=['L','R'];
  const ui=id=>document.getElementById(id);
  const neutral=()=>({armR:0,elbowR:0,liftR:0,armL:0,elbowL:0,liftL:0,stringLeft:0,stringRight:0});
  function channels(t,kind){
    const out=neutral();
    if(kind==='arms'){
      t%=8;
      out.armR=curve([[0,0],[1,8],[2.3,8],[3.9,0]],t);
      out.elbowR=curve([[0,0],[1.4,0],[2.3,10],[3.9,0]],t);
      out.liftR=curve([[0,0],[.8,3],[2,3],[3.9,0]],t);
      out.armL=curve([[3.9,0],[5,8],[6.3,8],[7.9,0]],t);
      out.elbowL=curve([[4,0],[5.4,0],[6.3,10],[7.9,0]],t);
      out.liftL=curve([[4,0],[4.8,3],[6,3],[7.9,0]],t);
    }
    if(kind==='scene'){
      const sequence=channels(t,'arms');
      for(const key of Object.keys(sequence))out[key]=sequence[key]*.66*ease(t/.65)*ease((30-t)/.8);
    }
    if(kind==='scene'||kind==='strings'){
      const fade=ease(t/.4)*(kind==='scene'?ease((30-t)/.8):1);
      const phase=t*2*Math.PI/4.5;
      out.stringLeft=3.25*fade*Math.sin(phase-.32);
      out.stringRight=2.75*fade*Math.sin(phase-.52);
    }
    return out;
  }
  function breathPoint(x,y,depth){
    const d=clamp(depth,0,1)*ease((y-306)/112)*(1-ease((y-435)/215));
    return [512+(x-512)*(1+.019*d),y-4*d];
  }
  function shoulderMatrix(side,s){
    const [x,y]=D.arms[side].shoulder;
    const angle=clamp(s['arm'+side],0,8)*Math.PI/180*(side==='R'?1:-1);
    const c=Math.cos(angle),v=Math.sin(angle);
    return [c,v,-v,c,x-c*x+v*y,y-clamp(s['lift'+side],-3,3)-v*x-c*y];
  }
  const blank=(width,height)=>{
    const canvas=document.createElement('canvas');
    canvas.width=width;canvas.height=height;
    return canvas.getContext('2d',{alpha:true});
  };
  const loadImage=src=>new Promise((resolve,reject)=>{
    const i=new Image();
    i.onload=()=>resolve(i);
    i.onerror=()=>reject(new Error('読み込めませんでした'));
    i.src=src;
  });
  class IntegratedRenderer extends root.PawnRenderer{
    async load(){
      const n=await super.load();
      this.extra=new Map();
      this.blendBuffers=new Map();
      this.local=blank(1024,1024);
      this.mode='rc03';
      this.split=false;
      const sets=Object.entries(D.arms).map(([side,arm])=>['腕 '+side,arm.frames]);
      sets.push(...Object.entries(D.strings).map(([side,patch])=>['紐 '+side,patch.frames]));
      const results=await Promise.allSettled(sets.map(async ([name,sources])=>{
        try{await this.loadFrames(sources);}catch(error){throw new Error(name+'：'+error.message);}
      }));
      const missing=results.filter(r=>r.status==='rejected').map(r=>r.reason.message);
      this.available=missing.length===0;
      if(this.available)this.mode='integrated';
      ui('integrationInfo').textContent=missing.join('、');
      this.syncOptions();
      return n+this.extra.size;
    }
    async loadFrames(sources){
      await Promise.all(sources.map(async src=>this.extra.set(src,await loadImage(src))));
    }
    requestHair(){
      if(!this.available)return;
      if(this.hairLoaded){this.split=!this.split;this.syncOptions();return Promise.resolve();}
      if(this.hairLoading)return this.hairLoading;
      ui('integrationInfo').textContent='7分割の髪を読み込み中…';
      this.hairLoading=this.loadFrames([...D.hair.front,...D.hair.back]).then(()=>{
        this.hairLoaded=true;
        this.split=this.wantHair&&this.mode==='integrated';
        ui('integrationInfo').textContent='';
      }).catch(()=>{
        this.split=false;
        ui('integrationInfo').textContent='7分割の髪を読み込めませんでした。RC03の髪で表示します。';
      }).finally(()=>{this.hairLoading=null;this.syncOptions();});
      this.wantHair=true;
      this.syncOptions();
      return this.hairLoading;
    }
    syncOptions(){
      const enabled=this.available&&this.mode==='integrated';
      ui('modeToggle').disabled=!this.available;
      ui('modeToggle').setAttribute('aria-pressed',String(enabled));
      ui('modeToggle').textContent=enabled?'表示：統合':'表示：RC03';
      ui('splitHair').disabled=!enabled||Boolean(this.hairLoading);
      ui('splitHair').setAttribute('aria-pressed',String(enabled&&this.split));
      ui('splitHair').textContent=enabled&&this.split?'髪：7分割':'髪：RC03';
      for(const id of Object.keys(neutral()).filter(k=>!k.startsWith('string')))ui(id).disabled=!enabled;
      for(const button of document.querySelectorAll('[data-test]')){
        if(['arms','strings'].includes(button.dataset.test))button.disabled=!enabled;
      }
    }
    texture(frames,index,key){
      const at=clamp(index,0,frames.length-1), first=Math.floor(at), mix=at-first;
      const a=this.extra.get(frames[first]);
      if(mix<.001)return a;
      const b=this.extra.get(frames[first+1]);
      let c=this.blendBuffers.get(key);
      if(!c){c=blank(a.width,a.height);this.blendBuffers.set(key,c);}
      c.clearRect(0,0,a.width,a.height);
      c.save();
      c.globalAlpha=1-mix;
      c.drawImage(a,0,0);
      c.globalCompositeOperation='lighter';
      c.globalAlpha=mix;
      c.drawImage(b,0,0);
      c.restore();
      return c.canvas;
    }
    modelPose(s){
      if(this.mode!=='integrated')return super.modelPose(s);
      const split=this.split;
      const newBody=Boolean(s.breath||Object.keys(neutral()).some(k=>s[k]));
      if(!newBody&&!split)return super.modelPose(s);
      const p=pose({...s,breath:0},this.rig);
      const bent=(x,y)=>transform(p.body,...breathPoint(x,y,s.breath));
      return {...p,newBody,split,bent,base:bent(...this.rig.neck.base)};
    }
    drawRear(s,p){
      if(!p.split)return super.drawRear(s,p);
      this.withMatrix(p.head,()=>this.splitHair('back',s.backX));
    }
    splitHair(key,offset){
      const h=D.hair,frames=h[key];
      const phase=clamp(offset/this.rig.hair[key].maxX,-1,1);
      this.ctx.drawImage(this.texture(frames,(phase+1)*(frames.length-1)/2,'hair-'+key),h.x,h.y);
    }
    drawFront(s,p){
      if(p.split)this.drawBrows(s);
      else super.drawFront(s,p);
    }
    drawFrontModel(s,p){
      if(p.split)this.withMatrix(p.head,()=>this.splitHair('front',s.frontX));
    }
    drawArms(s,p){
      if(!p.newBody)return super.drawArms(s,p);
      const c=this.local;
      c.clearRect(0,0,1024,1024);
      for(const side of sides){
        const a=D.arms[side];
        c.save();
        c.transform(...shoulderMatrix(side,s));
        if(s['elbow'+side])c.drawImage(this.texture(a.frames,s['elbow'+side],'arm-'+side),...a.origin);
        else{
          const image=this.d.upper['handwear-'+side.toLowerCase()];
          c.drawImage(this.images.get(image.src),image.x,image.y);
        }
        c.restore();
      }
      this.drawBreathed(s.breath,p.body);
    }
    drawClothing(s,p){
      if(!p.newBody)return super.drawClothing(s,p);
      const c=this.local, garment=this.d.upper.topwear;
      c.clearRect(0,0,1024,1024);
      c.drawImage(this.images.get(garment.src),garment.x,garment.y);
      for(const [side,patch] of Object.entries(D.strings)){
        const offset=s[side==='left'?'stringLeft':'stringRight'];
        if(Math.abs(offset)<.001)continue;
        const tile=this.texture(patch.frames,(offset+4)*2,'string-'+side);
        const top=430-patch.y, height=patch.h-top;
        c.clearRect(patch.x,430,patch.w,height);
        c.drawImage(tile,0,top,patch.w,height,patch.x,430,patch.w,height);
      }
      this.drawBreathed(s.breath,p.body);
    }
    drawBreathed(depth,body){
      const c=this.ctx,im=this.local.canvas;
      this.withMatrix(body,()=>{
        if(!depth){c.drawImage(im,0,0);return;}
        c.drawImage(im,0,0,1024,306,0,0,1024,306);
        let y0=306;
        for(let y=306;y<650;y+=4){
          const end=Math.min(y+4,650);
          const y1=Math.round(breathPoint(512,end,depth)[1]);
          const [left]=breathPoint(0,(y+end)/2,depth);
          if(y1>y0)c.drawImage(im,0,y,1024,end-y,left,y0,1024-2*left,y1-y0);
          y0=y1;
        }
        c.drawImage(im,0,650,1024,374,0,650,1024,374);
      });
    }
    drawNeck(s,p){
      if(!p.newBody||!s.breath)return super.drawNeck(s,p);
      const neck=this.d.upper.neck, rig=this.rig;
      const [x,top]=rig.neck.top, base=rig.neck.base[1];
      this.strips(neck,rig.neck.stripPx,y=>{
        const w=ease((y-top)/(base-top));
        const a=transform(p.head,x,y), b=p.bent(x,y);
        return [a[0]*(1-w)+b[0]*w,a[1]*(1-w)+b[1]*w];
      },x);
    }
  }
  root.PawnIntegration={neutral,channels,breathPoint,shoulderMatrix};
  root.PawnRenderer=IntegratedRenderer;
})(window);
