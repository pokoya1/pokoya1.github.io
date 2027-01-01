"use strict";
// A tiny integer-pixel landscape renderer. Every shape snaps to the same grid.
function landscape(canvas,kind,level=0){
  const port=kind==="port", box=canvas.getBoundingClientRect();
  const H=canvas.height=port?100:55, W=canvas.width=Math.max(60,Math.round(H*box.width/box.height));
  const ctx=canvas.getContext("2d");
  const {round:r,sin,cos,abs}=Math;
  const rng=mulberry32(9801);
  function rect(x,y,w,h,c){ctx.fillStyle=c;ctx.fillRect(r(x),r(y),r(w),r(h))}
  function dot(x,y,c){rect(x,y,1,1,c)}
  function disk(x,y,d,c,ratio=1){
    for(let i=-d;i<=d;i++){
      const dx=r(Math.sqrt(d*d-i*i)*ratio);
      rect(x-dx,y+i,2*dx+1,1,c);
    }
  }
  function line(x,y,a,b,c,k=1){
    const n=Math.max(1,abs(a-x),abs(b-y));
    for(let i=0;i<=n;i++)rect(x+(a-x)*i/n,y+(b-y)*i/n,k,k,c)
  }
  const ink="#234065",foam="#fffcec",gold="#ffbf39",red="#e9503a",dark="#a43c39",
    leaf="#168365",lime="#91d442",pine="#126062",green="#40b85c",brown="#975337",wood="#e89850",
    blue="#2773a5",white="#ffffff",teal="#0b9397";
  function cloud(x,y,d){
    for(const [a,b,c] of [[-1,0,.5],[0,-.18,1],[.9,.1,.6],[1.45,.25,.32]]){
      disk(x+a*d,y+b*d,r(c*d),white,1.18);
    }
    rect(x-2*d,y,d*4,3,"#d4faff");rect(x-2*d-3,y+2,d,1,white)
  }
  function bush(x,y,d){
    disk(x,y,d,pine);disk(x-1,y-1,d-1,leaf);disk(x-1,y-d/2,r(d*.6),green);
    rect(x-d*.55,y-d,d*.65,2,lime);dot(x+1,y-d+2,lime)
  }
  function palm(x,y,n){
    for(let i=0;i<n;i++){
      const dx=r(i*i/n*.24);
      rect(x+dx-1,y-i,3,1,brown);dot(x+dx-1,y-i,i%4?wood:gold);
    }
    x+=r(n*.24);y-=n;
    for(const [dx,dy] of [[-10,4],[11,4],[-8,-4],[7,-5],[2,-7],[-5,7],[5,7]]){
      for(let i=0;i<9;i++){
        const xx=x+dx*i/8, yy=y+dy*i/8-4*sin(i*.4);
        rect(xx,yy,2,i===8?2:4,pine);rect(xx,yy-1,2,2,leaf);if(i<7)dot(xx,yy-1,lime)
      }
    }
    rect(x-1,y+1,2,2,gold)
  }
  function house(x,y,w,h,roof=red,wall="#ffedb0"){
    const left=x-Math.floor(w/2),shade=roof===red?dark:ink;
    rect(left-1,y-h-1,w+2,h+2,ink);rect(left,y-h,w,h,wall);
    rect(left+w-4,y-h,4,h,"#e49b62");rect(left,y-h,w,2,"#e09866");
    rect(x-2,y-5,4,5,brown);rect(x-1,y-4,2,4,ink);
    for(let i=left+1;i<left+w-2;i+=5){
      for(let j=y-h+3;j<=y-4;j+=6)if(abs(i-x)>3||j<y-6){
        rect(i,j,3,3,ink);rect(i,j,2,2,"#52c3db");rect(i-1,j+3,4,1,brown)
      }
    }
    for(let i=0;i<=h*.48;i++){
      const u=Math.floor(i*.84);
      rect(left-2+u,y-h-i-1,w+4-2*u,2,shade);
      if(i)rect(left-1+u,y-h-i-1,w+1-2*u,1,i%3?roof:roof===red?"#ff8643":"#359dae");
    }
    rect(left+2,y-h-r(h*.48)-2,w-5,1,shade);
    rect(left+2,y-h-r(h*.48)-1,w-6,1,roof===red?"#ffae56":"#5bced7");
  }
  function shop(x,y){
    house(x,y,26,16);
    for(let i=0;i<10;i++){
      rect(x-15+i*3,y-10,3,5,i%2?dark:brown);
      rect(x-15+i*3,y-10,3,4,i%2?red:foam);
      rect(x-15+i*3,y-10,3,1,i%2?"#ff9965":white);
    }
    rect(x-6,y-19,12,6,brown);rect(x-5,y-18,10,4,foam);
    rect(x-3,y-17,6,2,red);
    for(let i of [-11,6]){rect(x+i,y-3,6,3,brown);rect(x+i,y-4,6,2,lime);dot(x+i+2,y-4,red)}
  }
  function mill(x,y){
    rect(x-4,y-15,9,16,brown);rect(x-3,y-14,7,14,foam);
    rect(x-1,y-4,3,4,brown);
    for(let i=0;i<7;i++)rect(x-6+i,y-15-i,13-i*2,1,i<2?dark:red);
    for(let a=0;a<4;a++){
      const t=a*Math.PI/2+.6;
      line(x,y-15,x+cos(t)*12,y-15+sin(t)*12,brown,2);
      line(x+cos(t)*4,y-15+sin(t)*4,x+cos(t)*11,y-15+sin(t)*11,foam,2);
    }
    rect(x,y-15,2,2,brown)
  }
  function lighthouse(x,y){
    for(let i=0;i<30;i++){
      const w=6-Math.floor(i/11), stripe=i%13>6;
      rect(x-w-1,y-i,w*2+3,1,ink);rect(x-w,y-i,w*2+1,1,stripe?dark:"#98c9d6");
      rect(x-w,y-i,w+2,1,stripe?red:foam)
    }
    rect(x-2,y-6,4,7,ink);rect(x-1,y-5,2,6,brown);
    for(let i of [16,27])rect(x-1,y-i,2,3,ink);
    rect(x-8,y-31,17,3,ink);rect(x-5,y-39,11,9,ink);rect(x-3,y-38,7,6,gold);
    rect(x-2,y-38,3,4,foam);rect(x,y-46,1,7,ink);
    for(let i=0;i<=5;i++)rect(x-6+i,y-39-i,13-i*2,1,i===0?dark:red);
    rect(x+1,y-46,5,2,red);rect(x+3,y-45,4,2,red);
    for(let i=-8;i<=8;i+=4)rect(x+i,y-33,1,3,ink);rect(x-8,y-34,17,1,ink)
  }
  function ship(x,y,steam=false){
    if(steam){
      rect(x-10,y-10,5,7,ink);rect(x-9,y-9,3,5,red);
      rect(x-11,y-6,21,6,ink);rect(x-11,y-6,19,5,foam);rect(x-4,y-10,10,6,foam);
      rect(x-5,y-11,12,1,ink);rect(x-1,y-15,1,4,ink);
      for(let i=-9;i<9;i+=4)rect(x+i,y-5,2,2,blue);
      rect(x-2,y-9,6,2,blue);rect(x-13,y-13,4,2,white);rect(x-16,y-15,3,2,white)
    }else{
      rect(x,y-21,1,22,ink);
      for(let i=0;i<17;i++){
        const w=1+Math.floor(i*.63);
        rect(x-w-1,y-19+i,w,1,i>14?"#cef3fc":white);
        if(i>2)rect(x+2,y-19+i,r(w*.65),1,i%7<3?gold:foam)
      }
      rect(x+1,y-21,5,2,red)
    }
    for(let i=0;i<5;i++){
      const w=(steam?15:11)-i;
      rect(x-w,y-1+i,w*2+1,1,i===0||i===4?ink:red)
    }
    rect(x-12,y+4,23,1,foam);rect(x-7,y+6,12,1,"#76edeb")
  }
  const sea=port?66:36;
  for(let i=0;i<sea;i++)rect(0,i,W,1,["#4abeee","#63d1f6","#85e0fa","#a1eafd","#c5f6ff"][Math.floor(i/sea*5)]);
  for(let x=0;x<W+30;x+=port?87:56)cloud(x+10+rng()*30,10+rng()*(port?24:7),port?6+r(rng()*7):4);
  if(port){
    const x=W*.49;
    disk(x,17,13,"#fff2a7");disk(x,17,11,"#ffdf62");rect(x+5,22,20,2,white);
    for(let i=0;i<3;i++){
      const a=x+27+i*11,b=10+i%2*6;
      line(a-3,b,a,b+2,ink);line(a,b+2,a+3,b-1,ink)
    }
  }
  for(let x=0;x<W;x++){
    let h=r((4+sin(x*.07)+2*sin(x*.135)+sin(x*.025))*(port?2.2:1.1));
    rect(x,sea-h,1,h,"#66bed7");
    h=r((3+cos(x*.15)+sin(x*.05))*(port?1.7:1));
    rect(x,sea-h,1,h,"#43abbd")
  }
  for(let i=sea;i<H;i++)rect(0,i,W,1,["#259ed3","#14bada","#18c9d8","#28dbd5","#62e8da"][Math.floor((i-sea)/(H-sea)*5)]);
  for(let i=0;i<W*.95;i++)rect(rng()*W,sea+rng()*(H-sea),1+rng()*7,1,["#98f6ec","#5de6ea","#e3ffff","#1ab5d3"][i%4]);
  function island(x,y,w,h){
    for(let i=-w;i<=w;i++){
      const a=r(h*Math.sqrt(1-(i/w)**2)*(1+.1*cos(i*.15)))+r(rng()*2);
      rect(x+i,y-a,1,a+1,i%7<3?brown:"#c07042");
      rect(x+i,y-a,1,a*.55+1,leaf);
      rect(x+i,y-a,1,a*.35+1,green);
      rect(x+i,y-a,1,2,lime)
    }
    rect(x-w-3,y,w*2+6,2,"#ffde8e");rect(x-w-5,y+2,w*2+10,1,foam)
  }
  if(port){
    const x=r(W*.73),y=74;
    for(let i=-75;i<64;i++){
      const h=r((cos(i*.042)+1)*(17+3*sin(i*.22)+sin(i*.65)));
      rect(x+i,y-h,1,h,"#1ba393");rect(x+i,y-h,1,h*.37,"#50c779");
      if(i%4===0)rect(x+i,y-h,4,2,"#88d464")
    }
    island(x,y,76,14);
    for(let i=-62;i<67;i+=5)bush(x+i,y-8-rng()*8,4+r(rng()*4));
    for(let i=-36;i<=28;i+=13)house(x+i,y-10+rng()*3,11,10+rng()*4,i%2?blue:red);
    house(x-12,y-14,18,16);rect(x-13,y-44,1,8,ink);rect(x-12,y-44,7,4,red);
    for(let i=-56;i<=46;i+=17)house(x+i,y-4,15,9,i%2?red:blue);
    for(let i=0;i<8;i++)bush(x-62+rng()*118,y-4,3);
    if(level>=1)shop(x+8,y-3);
    if(level>=2)mill(x-34,y-17);
    if(level>=3)ship(x-43,88,true);
    if(level>=4)for(let i=0;i<18;i++)rect(x-46+i*5,24+sin(i*.4)*4,4,4,[gold,red,foam][i%3]);
    rect(x-46,y,102,3,brown);rect(x-46,y,102,1,wood);
    for(let i=-46;i<56;i+=7)rect(x+i,y-1,2,6,brown);
    const z=W-28;
    island(z,85,43,22);bush(z-16,73,8);bush(z+10,64,8);lighthouse(z,65);
    for(let i=-12;i<24;i+=5)bush(z+i,69+rng()*7,5);
    palm(W-16,76,25);
    if(W>350)ship(r(W*.4),82,true);
    ship(r(W*.53),79);
    for(let i=0;i<24;i++)bush(W-58+rng()*70,98+rng()*6,5+r(rng()*6));
    for(let i=0;i<32;i++)bush(rng()*W*.37,98+rng()*6,4+r(rng()*7));
    palm(11,97,38);palm(W*.31,102,26);
  }else{
    const x=r(W*.5), y=43;
    if(kind!=="transport"){
      island(x,y+3,r(W*.5)-5,13);
      for(let i=-34;i<=34;i+=7)bush(x+i,38,5+r(rng()*4));
    }
    if(kind==="industry"){
      for(let a of [-9,1]){
        rect(x+a,9,6,23,ink);rect(x+a+1,10,4,21,red);rect(x+a+1,14,4,4,foam);
        rect(x+a+3,5,5,3,white);rect(x+a+6,3,6,3,white)
      }
      house(x,y,34,13,blue,"#d7e8e1");house(x+13,y,13,10);
    }else if(kind==="agriculture"){
      mill(x+10,39);house(x-7,y,20,12,red);
      for(let i=-27;i<28;i+=4){rect(x+i,41,1,5,brown);rect(x+i,41,1,4,foam);rect(x+i,43,4,1,foam)}
    }else if(kind==="transport"){
      island(x+26,37,21,7);house(x+22,34,11,8);
      ship(x-5,42,true);
      line(x-24,41,x-24,13,ink,2);line(x-24,14,x-8,23,wood,2);line(x-23,17,x-10,23,brown);
      rect(x-9,24,1,5,ink);rect(x-11,28,5,4,red);rect(x-46,40,27,3,brown)
    }else if(kind==="fish"){
      palm(x+19,39,17);ship(x-6,y);
    }else if(kind==="tourism"){
      house(x,y,28,21,red,foam);palm(x-19,y,18);palm(x+17,y,22)
    }else{
      shop(x,y);bush(x+16,y-2,4);bush(x-17,y-2,4)
    }
  }
}
function paint(){
  document.querySelectorAll("canvas[data-scene]").forEach(c=>{
    if(c.clientWidth)landscape(c,c.dataset.scene,Number(c.dataset.level||0))
  })
}
window.addEventListener("resize",paint);
