// addons/arms/model.js - PAWN_MODEL, PawnMotion, PawnRig, PawnRenderer.
// Face02 RC02 version (2026-12-12): yaw/pitch/roll face deformation,
// neck connection, hair delay. Replaces RC05 model.js in preview tree;
// formal/test keep RC05 until approved.
window.PAWN_MODEL = {
  "face01":{"skin": {"x": 339, "y": 109, "src": "assets/face01-skin.png"}, "nose": {"x": 509, "y": 416, "src": "assets/face01-nose.png"}, "earR": {"x": 327, "y": 361, "src": "assets/face01-earR.png"}, "earL": {"x": 635, "y": 360, "src": "assets/face01-earL.png"}},
  "top": {
    "x": 286,
    "y": 36,
    "src": "assets/top_image.png"
  },
  "mouth": {
    "rest": {
      "x": 472,
      "y": 454,
      "src": "assets/mouth_rest_image.png"
    },
    "small": {
      "x": 478,
      "y": 481,
      "src": "assets/mouth_small_image.png"
    },
    "wide": {
      "x": 470,
      "y": 475,
      "src": "assets/mouth_wide_image.png"
    }
  },
  "rects": [
    [
      345,
      300
    ],
    [
      545,
      292
    ]
  ],
  "frames": {
    "center": [
      [
        "assets/frames_center_0_0.png",
        "assets/frames_center_0_1.png"
      ],
      [
        "assets/frames_center_1_0.png",
        "assets/frames_center_1_1.png"
      ],
      [
        "assets/frames_center_2_0.png",
        "assets/frames_center_2_1.png"
      ],
      [
        "assets/frames_center_3_0.png",
        "assets/frames_center_3_1.png"
      ],
      [
        "assets/frames_center_4_0.png",
        "assets/frames_center_4_1.png"
      ],
      [
        "assets/frames_center_5_0.png",
        "assets/frames_center_5_1.png"
      ],
      [
        "assets/frames_center_6_0.png",
        "assets/frames_center_6_1.png"
      ],
      [
        "assets/frames_center_7_0.png",
        "assets/frames_center_7_1.png"
      ],
      [
        "assets/frames_center_8_0.png",
        "assets/frames_center_8_1.png"
      ],
      [
        "assets/frames_center_9_0.png",
        "assets/frames_center_9_1.png"
      ],
      [
        "assets/frames_center_10_0.png",
        "assets/frames_center_10_1.png"
      ],
      [
        "assets/frames_center_11_0.png",
        "assets/frames_center_11_1.png"
      ],
      [
        "assets/frames_center_12_0.png",
        "assets/frames_center_12_1.png"
      ]
    ],
    "left": [
      [
        "assets/frames_left_0_0.png",
        "assets/frames_left_0_1.png"
      ],
      [
        "assets/frames_left_1_0.png",
        "assets/frames_left_1_1.png"
      ],
      [
        "assets/frames_left_2_0.png",
        "assets/frames_left_2_1.png"
      ],
      [
        "assets/frames_left_3_0.png",
        "assets/frames_left_3_1.png"
      ],
      [
        "assets/frames_left_4_0.png",
        "assets/frames_left_4_1.png"
      ],
      [
        "assets/frames_left_5_0.png",
        "assets/frames_left_5_1.png"
      ],
      [
        "assets/frames_left_6_0.png",
        "assets/frames_left_6_1.png"
      ],
      [
        "assets/frames_left_7_0.png",
        "assets/frames_left_7_1.png"
      ],
      [
        "assets/frames_left_8_0.png",
        "assets/frames_left_8_1.png"
      ],
      [
        "assets/frames_left_9_0.png",
        "assets/frames_left_9_1.png"
      ],
      [
        "assets/frames_left_10_0.png",
        "assets/frames_left_10_1.png"
      ],
      [
        "assets/frames_left_11_0.png",
        "assets/frames_left_11_1.png"
      ],
      [
        "assets/frames_center_12_0.png",
        "assets/frames_center_12_1.png"
      ]
    ],
    "right": [
      [
        "assets/frames_right_0_0.png",
        "assets/frames_right_0_1.png"
      ],
      [
        "assets/frames_right_1_0.png",
        "assets/frames_right_1_1.png"
      ],
      [
        "assets/frames_right_2_0.png",
        "assets/frames_right_2_1.png"
      ],
      [
        "assets/frames_right_3_0.png",
        "assets/frames_right_3_1.png"
      ],
      [
        "assets/frames_right_4_0.png",
        "assets/frames_right_4_1.png"
      ],
      [
        "assets/frames_right_5_0.png",
        "assets/frames_right_5_1.png"
      ],
      [
        "assets/frames_right_6_0.png",
        "assets/frames_right_6_1.png"
      ],
      [
        "assets/frames_right_7_0.png",
        "assets/frames_right_7_1.png"
      ],
      [
        "assets/frames_right_8_0.png",
        "assets/frames_right_8_1.png"
      ],
      [
        "assets/frames_right_9_0.png",
        "assets/frames_right_9_1.png"
      ],
      [
        "assets/frames_right_10_0.png",
        "assets/frames_right_10_1.png"
      ],
      [
        "assets/frames_right_11_0.png",
        "assets/frames_right_11_1.png"
      ],
      [
        "assets/frames_center_12_0.png",
        "assets/frames_center_12_1.png"
      ]
    ],
    "up": [
      [
        "assets/frames_up_0_0.png",
        "assets/frames_up_0_1.png"
      ],
      [
        "assets/frames_up_1_0.png",
        "assets/frames_up_1_1.png"
      ],
      [
        "assets/frames_up_2_0.png",
        "assets/frames_up_2_1.png"
      ],
      [
        "assets/frames_up_3_0.png",
        "assets/frames_up_3_1.png"
      ],
      [
        "assets/frames_up_4_0.png",
        "assets/frames_up_4_1.png"
      ],
      [
        "assets/frames_up_5_0.png",
        "assets/frames_up_5_1.png"
      ],
      [
        "assets/frames_up_6_0.png",
        "assets/frames_up_6_1.png"
      ],
      [
        "assets/frames_up_7_0.png",
        "assets/frames_up_7_1.png"
      ],
      [
        "assets/frames_up_8_0.png",
        "assets/frames_up_8_1.png"
      ],
      [
        "assets/frames_up_9_0.png",
        "assets/frames_up_9_1.png"
      ],
      [
        "assets/frames_up_10_0.png",
        "assets/frames_up_10_1.png"
      ],
      [
        "assets/frames_up_11_0.png",
        "assets/frames_up_11_1.png"
      ],
      [
        "assets/frames_center_12_0.png",
        "assets/frames_center_12_1.png"
      ]
    ],
    "down": [
      [
        "assets/frames_down_0_0.png",
        "assets/frames_down_0_1.png"
      ],
      [
        "assets/frames_down_1_0.png",
        "assets/frames_down_1_1.png"
      ],
      [
        "assets/frames_down_2_0.png",
        "assets/frames_down_2_1.png"
      ],
      [
        "assets/frames_down_3_0.png",
        "assets/frames_down_3_1.png"
      ],
      [
        "assets/frames_down_4_0.png",
        "assets/frames_down_4_1.png"
      ],
      [
        "assets/frames_down_5_0.png",
        "assets/frames_down_5_1.png"
      ],
      [
        "assets/frames_down_6_0.png",
        "assets/frames_down_6_1.png"
      ],
      [
        "assets/frames_down_7_0.png",
        "assets/frames_down_7_1.png"
      ],
      [
        "assets/frames_down_8_0.png",
        "assets/frames_down_8_1.png"
      ],
      [
        "assets/frames_down_9_0.png",
        "assets/frames_down_9_1.png"
      ],
      [
        "assets/frames_down_10_0.png",
        "assets/frames_down_10_1.png"
      ],
      [
        "assets/frames_down_11_0.png",
        "assets/frames_down_11_1.png"
      ],
      [
        "assets/frames_center_12_0.png",
        "assets/frames_center_12_1.png"
      ]
    ]
  },
  "smile": [
    "assets/smile_0.png",
    "assets/smile_1.png"
  ],
  "neutralTop": {
    "x": 286,
    "y": 36,
    "src": "assets/neutralTop_image.png"
  },
  "brows": [
    {
      "x": 366,
      "y": 276,
      "src": "assets/brows_0_image.png"
    },
    {
      "x": 566,
      "y": 272,
      "src": "assets/brows_1_image.png"
    }
  ],
  "browPresets": {
    "neutral": [
      [
        0,
        0
      ],
      [
        0,
        0
      ]
    ],
    "raised": [
      [
        -9,
        0
      ],
      [
        -9,
        0
      ]
    ],
    "concern": [
      [
        -3,
        -8
      ],
      [
        -3,
        8
      ]
    ],
    "focus": [
      [
        5,
        8
      ],
      [
        5,
        -8
      ]
    ],
    "asym": [
      [
        -8,
        -2
      ],
      [
        2,
        3
      ]
    ]
  },
  "motion": {
    "back": {
      "x": 174,
      "y": 15,
      "src": "assets/motion_back_image.png"
    },
    "face": {
      "x": 327,
      "y": 109,
      "src": "assets/motion_face_image.png"
    }
  },
  "motionSpec": {
    "pivot": [
      518,
      548
    ],
    "neckTop": [
      518,
      500
    ],
    "neckAnchorY": 608.7629310344828,
    "rollMaxDeg": 4,
    "nodMaxDy": 10,
    "nodScaleY": 0.985,
    "nodDurationMs": 1050,
    "rollDurationMs": 480
  },
  "hairSpec": {
    "front": {
      "startY": 320,
      "endY": 668,
      "omega": 14,
      "zeta": 0.78,
      "gainX": 2.0,
      "gainY": 3.0,
      "maxX": 6,
      "maxY": 3
    },
    "back": {
      "startY": 200,
      "endY": 650,
      "omega": 10,
      "zeta": 0.72,
      "gainX": 3.0,
      "gainY": 5.0,
      "maxX": 10,
      "maxY": 5
    },
    "stepPx": 24,
    "snapAngle": 0.002,
    "snapVelocity": 0.01
  },
  "breathSpec": {
    "periodMs": 4400,
    "bodyScaleY": 0.012,
    "bodyScaleX": 0.006,
    "bodyAnchor": [
      521.1034482758621,
      1240.3261494252877
    ],
    "headLiftPx": 7.0,
    "idleRollDeg": 0.65,
    "idleRollPeriodMs": 7600,
    "maxFPS": 30
  },
  "upper": {
    "handwear-l": {
      "x": 583,
      "y": 359,
      "src": "assets/upper_handwear-l_image.png"
    },
    "handwear-r": {
      "x": 148,
      "y": 360,
      "src": "assets/upper_handwear-r_image.png"
    },
    "bottomwear": {
      "x": 349,
      "y": 638,
      "src": "assets/upper_bottomwear_image.png"
    },
    "legwear": {
      "x": 347,
      "y": 637,
      "src": "assets/upper_legwear_image.png"
    },
    "neck": {
      "x": 475,
      "y": 237,
      "src": "assets/upper_neck_image.png"
    },
    "topwear": {
      "x": 334,
      "y": 306,
      "src": "assets/upper_topwear_image.png"
    }
  },
  "alignment": {
    "scale": 0.525679758308157,
    "tx": 238.06646525679758,
    "ty": 0.9856495468278013
  },
  "rig": {
    "neck": {
      "top": [
        510.3685800604229,
        289.0581570996979
      ],
      "base": [
        510.3685800604229,
        321.0
      ],
      "stripPx": 4
    },
    "body": {
      "anchor": [
        512.0,
        653.0
      ],
      "scaleX": 0.004,
      "scaleY": 0.01,
      "leanMax": 0.5
    },
    "head": {
      "neckShare": 0.65,
      "maxRoll": 4,
      "nodDy": 4,
      "nodScaleY": 0.989
    },
    "camera": {
      "x": 252,
      "y": -20,
      "width": 520,
      "height": 590
    },
    "hair": {
      "front": {
        "startY": 320,
        "endY": 668,
        "delay": 0.15,
        "gainX": 4.5,
        "gainY": 4.0,
        "maxX": 6,
        "maxY": 3
      },
      "back": {
        "startY": 200,
        "endY": 650,
        "delay": 0.24,
        "gainX": 7.5,
        "gainY": 5.0,
        "maxX": 10,
        "maxY": 5
      },
      "stripPx": 16
    }
  }
};

/* Pure motion tracks, seconds. No timers, renderer, image references, or DOM. */
(function (root) {
  'use strict';
  const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
  const mix=(a,b,w)=>a+(b-a)*w;
  const ease=u=>{u=clamp(u,0,1);return u*u*(3-2*u)};
  const curve=(keys,t)=>{
    if(t<=keys[0][0])return keys[0][1];
    for(let i=1;i<keys.length;i++){
      if(t<=keys[i][0]){
        const [a,x]=keys[i-1],[b,y]=keys[i];
        return mix(x,y,ease((t-a)/(b-a)));
      }
    }
    return keys[keys.length-1][1];
  };
  const pulse=(t,start,duration)=>t<start||t>start+duration?0:Math.sin(Math.PI*(t-start)/duration)**2;
  const neutral=()=>({roll:0,nod:0,breath:0,shoulder:0,eye:0,gaze:'center',brow:'neutral',browTarget:'neutral',browMix:0,mouth:0,smile:false,frontX:0,frontY:0,backX:0,backY:0});
  const rollKeys=[[0,0],[2,0],[4,-2.4],[6,-2.4],[8,0.3],[11,0],[13,2.1],[15,2.1],[17,-1.2],[19,-1.2],[22,2.7],[24,2.7],[27,-.8],[29,0],[30,0]];
  const eyeKeys=[[0,0],[9.5,0],[11,2.5],[16,2.5],[18,0],[23,0],[25.5,1.1],[28,0],[30,0]];
  const browKeys=[[0,'neutral'],[3.2,'raised'],[7.2,'neutral'],[10.4,'focus'],[15.8,'concern'],[18.5,'neutral'],[21,'raised'],[26.4,'neutral']];
  const blinks=[1.9,5.8,9.65,13.8,17.6,21.1,25.5,28.5];
  const nods=[[6.6,.78,.65],[12.2,.95,1],[19.5,.88,.68],[26.6,.9,.8]];
  const phrases=[[2.65,8.45],[10.45,16.85],[19.2,25.75],[26.35,27.85]];
  // Deterministic speech syllables: variable durations, openings, and short rests.
  const syllables=[];
  let seed=92113;
  const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  for(const [begin,end] of phrases){
    let t=begin;
    while(t<end-.10){
      const dur=Math.min(.13+rand()*.17,end-t);
      syllables.push([t,dur,.38+rand()*.62]);
      t+=dur+(rand()<.22?.10+rand()*.13:.012+rand()*.04);
    }
  }
  function bodyAt(t){
    t=clamp(t,0,30);
    const fade=ease(t/.65)*ease((30-t)/.65);
    const breath=(1-Math.cos(t*2*Math.PI/4.5))*.5*fade;
    return {roll:curve(rollKeys,t),
      nod:Math.min(1,nods.reduce((v,[start,dur,amp])=>v+amp*pulse(t,start,dur),0)),
      breath,shoulder:Math.sin(t*2*Math.PI/7.3)*.23*breath};
  }
  function blinkAmount(t,times=blinks){
    for(const start of times){
      const u=t-start;
      if(u>=0&&u<.265){
        if(u<.085)return ease(u/.085);
        if(u<.13)return 1;
        return 1-ease((u-.13)/.135);
      }
    }
    return 0;
  }
  function speechAt(t){
    for(const [start,dur,amp] of syllables){
      if(t>=start&&t<=start+dur){
        const u=(t-start)/dur;
        return amp*Math.min(ease(u/.25),ease((1-u)/.25));
      }
    }
    return 0;
  }
  function browAt(t){
    let i=0;
    while(i+1<browKeys.length&&t>=browKeys[i+1][0])i++;
    return {brow:i?browKeys[i-1][1]:browKeys[0][1],browTarget:browKeys[i][1],browMix:ease((t-browKeys[i][0])/.45)};
  }
  function hair(out,previous,rig){
    const h=rig.hair;
    const values={};
    for(const key of ['front','back']){
      const p=h[key],old=previous(p.delay);
      values[key+'X']=clamp((old.roll-out.roll)*p.gainX,-p.maxX,p.maxX);
      values[key+'Y']=clamp(((old.nod-out.nod)*1.15+(out.breath-old.breath)*.5)*p.gainY,-p.maxY,p.maxY);
    }
    return values;
  }
  function scene(t,rig){
    t=clamp(t,0,30);
    if(t===30)return neutral();
    const b=bodyAt(t),blink=blinkAmount(t),eye=curve(eyeKeys,t);
    const lag=hair(b,delay=>bodyAt(t-delay),rig);
    const fade=ease((30-t)/.45);
    for(const key of Object.keys(lag))lag[key]*=fade;
    return {...neutral(),...b,...browAt(t),eye:mix(eye,12,blink),mouth:speechAt(t),
      gaze:t>=9.78&&t<13.93?'right':t>=17.73&&t<21.23?'left':'center',
      ...lag};
  }
  function isolated(t,kind,rig){
    t=Math.max(0,t);
    const movement=time=>{
      const n=neutral();time=Math.max(0,time);
      if(kind==='neck'||kind==='hair')n.roll=curve([[0,0],[.7,-4],[1.4,-4],[2.4,4],[3.1,4],[4,0],[4.6,0]],time%5);
      if(kind==='nod')n.nod=pulse(time%2.4,.45,1.1);
      if(kind==='breath'){n.breath=(1-Math.cos(time*2*Math.PI/4.5))/2;n.shoulder=.22*n.breath;}
      return n;
    };
    const n=movement(t);
    if(kind==='eyes')n.eye=12*blinkAmount(t%2.6,[.5,1.7]);
    if(kind==='mouth')n.mouth=speechAt(2.65+t%5.8);
    return {...n,...(kind==='hair'?hair(n,d=>movement(t-d),rig):{})};
  }
  const api={clamp,mix,ease,curve,pulse,neutral,scene,isolated,hair,speechAt};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.PawnMotion=api;
})(typeof window!=='undefined'?window:globalThis);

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
    const angle=(roll-a)*head.neckShare+(s.neckOff?0:(s.yaw||0)*.08*Math.PI/180),cs=Math.cos(angle),sn=Math.sin(angle);
    const vx=restTop[0]-base[0],vy=restTop[1]-base[1];
    const nod=clamp(s.nod,0,1);
    const top=[base[0]+cs*vx-sn*vy,base[1]+sn*vx+cs*vy+head.nodDy*nod];
    const hc=Math.cos(roll),hs=Math.sin(roll);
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

/* Canvas renderer: no motion timing, no image selection for neck/body. */
(function(root){
  'use strict';
  const {pose,neckRow}=root.PawnRig;
  const {clamp,mix,ease}=root.PawnMotion;
  const loadImage=async path=>{
    const i=new Image();
    // load event fallback is used where decode() is not implemented.
    await new Promise((resolve,reject)=>{
      i.onload=resolve;
      i.onerror=()=>reject(new Error('画像を読み込めません: '+path));
      i.src=Sources[path];
    });
    return i;
  };
  const faceRows = [null,null,[496,537],[482,550],[475,557],[469,562],[465,567],[462,571],[458,575],[454,579],[451,583],[448,586],[445,588],[442,591],[439,593],[437,596],[434,598],[432,601],[430,602],[428,605],[426,607],[424,608],[422,610],[420,612],[418,614],[417,615],[415,617],[413,619],[412,620],[410,622],[409,623],[407,625],[406,626],[405,627],[403,629],[402,630],[401,631],[400,632],[398,634],[397,635],[396,636],[395,637],[394,638],[393,639],[392,641],[391,642],[390,643],[389,644],[388,645],[387,646],[386,647],[385,648],[384,649],[383,650],[382,651],[381,651],[380,652],[380,653],[379,654],[378,655],[377,656],[376,656],[376,657],[375,658],[374,659],[373,659],[373,660],[372,661],[371,662],[370,663],[370,663],[369,664],[368,665],[368,665],[367,666],[366,667],[366,667],[365,668],[365,668],[364,669],[364,669],[363,670],[363,670],[362,671],[362,672],[361,672],[361,673],[360,673],[360,674],[359,674],[359,675],[358,675],[358,676],[357,676],[357,677],[356,677],[356,677],[356,678],[355,678],[355,679],[354,679],[354,680],[354,680],[353,680],[353,681],[353,681],[352,681],[352,682],[352,682],[351,682],[351,683],[351,683],[350,683],[350,684],[350,684],[349,684],[349,685],[349,685],[349,685],[348,685],[348,686],[348,686],[347,686],[347,686],[347,687],[347,687],[346,687],[346,687],[346,688],[346,688],[346,688],[345,688],[345,688],[345,689],[345,689],[345,689],[344,689],[344,690],[344,690],[344,690],[344,690],[343,690],[343,690],[343,690],[343,691],[343,691],[342,691],[342,691],[342,691],[342,691],[342,691],[342,692],[342,692],[342,692],[342,692],[342,692],[342,692],[342,692],[341,692],[341,692],[341,693],[341,693],[341,693],[341,693],[341,693],[341,693],[341,693],[341,693],[341,693],[341,693],[341,693],[341,693],[341,693],[341,693],[341,693],[341,693],[341,693],[341,693],[341,693],[341,693],[341,693],[341,693],[341,693],[341,693],[341,693],[341,693],[341,693],[341,693],[341,693],[341,693],[342,693],[342,692],[342,692],[342,692],[342,692],[342,692],[342,692],[342,692],[342,692],[342,692],[342,692],[342,692],[343,691],[343,691],[343,691],[343,691],[343,691],[343,691],[344,691],[344,690],[344,690],[344,690],[344,690],[344,690],[344,690],[345,690],[345,690],[345,689],[345,689],[346,689],[346,689],[346,689],[346,688],[346,688],[346,688],[347,688],[347,688],[347,688],[347,687],[347,687],[348,687],[348,687],[348,687],[348,686],[349,686],[349,686],[349,685],[349,685],[349,685],[350,684],[350,684],[350,684],[350,684],[351,683],[351,683],[351,683],[352,683],[352,682],[352,682],[353,682],[353,682],[353,681],[354,681],[354,681],[354,680],[354,680],[355,680],[355,680],[355,679],[356,679],[356,679],[356,678],[357,678],[357,678],[357,677],[358,677],[358,677],[358,676],[359,676],[359,676],[359,675],[359,675],[360,675],[360,675],[360,674],[361,674],[361,674],[361,673],[362,673],[362,673],[362,672],[363,672],[363,672],[364,671],[364,671],[364,671],[365,670],[365,670],[365,670],[366,669],[366,669],[366,668],[367,668],[367,668],[368,667],[368,667],[368,667],[369,666],[369,666],[369,666],[370,665],[370,665],[370,664],[371,664],[371,664],[371,663],[372,663],[372,663],[373,663],[373,662],[373,662],[374,662],[374,661],[374,661],[375,661],[375,660],[375,660],[376,660],[376,659],[376,659],[377,659],[377,658],[377,658],[378,658],[378,658],[378,657],[379,657],[379,657],[380,656],[380,656],[380,656],[381,655],[381,655],[381,655],[382,654],[382,654],[382,654],[383,653],[383,653],[383,653],[384,652],[384,652],[385,652],[385,651],[385,651],[386,651],[386,650],[386,650],[387,650],[387,649],[388,649],[388,648],[388,648],[389,648],[389,647],[389,647],[390,647],[390,646],[390,646],[391,645],[391,645],[392,645],[392,644],[393,644],[393,643],[393,643],[394,643],[394,642],[395,642],[395,641],[396,641],[396,640],[397,640],[397,639],[398,639],[398,638],[399,638],[399,637],[400,637],[400,636],[401,636],[401,635],[402,634],[403,634],[403,633],[404,632],[405,632],[405,631],[406,630],[407,629],[408,629],[409,628],[409,627],[410,626],[411,625],[412,624],[413,623],[414,622],[415,621],[416,620],[417,619],[419,618],[420,617],[421,616],[422,615],[423,613],[424,612],[426,611],[427,609],[429,608],[430,607],[432,605],[433,604],[435,602],[436,601],[438,599],[439,598],[441,596],[442,595],[444,593],[446,591],[447,590],[449,588],[451,587],[452,585],[454,583],[456,582],[458,580],[459,578],[461,576],[463,574],[465,573],[467,571],[468,569],[470,567],[472,565],[474,563],[476,561],[478,560],[480,558],[482,556],[484,554],[486,552],[488,550],[490,548],[492,546],[494,544],[496,541],[498,539],[501,537],[503,535],[505,532],[508,529],[511,526],[515,522],null];
  const faceYaw = (x,y,turn) => {
    const span=faceRows[Math.round(y)-109];
    if(!span)return x;
    const [left,right]=span;
    const mid=(left+right)/2;
    const radius=Math.max(1,(right-left)/2);
    const localX=clamp(x-mid,-radius,radius);
    const u=localX/radius;
    const jawWeight=ease(clamp((y-502)/56,0,1));
    const crownWeight=ease(clamp((y-156)/112,0,1));
    const depth=mix(radius*(0.31+0.32*(1-u*u)),35,jawWeight);
    const projection=Math.sqrt(1-turn*turn);
    // Narrow the outline slightly and move the chin with the turn above the neck.
    return x+crownWeight*(turn*depth+localX*(projection-1)*0.65*(1-jawWeight));
  };
  class Renderer {
    constructor(canvas,d){
      this.canvas=canvas;this.ctx=canvas.getContext('2d',{alpha:true});this.d=d;this.images=new Map();
      this.rig=d.rig;this.full=false;this.diagnostics=false;this.hairBuffers={};this.skinBuffer=null;this.skinTurn=null;
    }
    async load(){
      const paths=new Set();
      function visit(v){
        if(typeof v==='string'&&v.endsWith('.png'))paths.add(v);
        else if(v&&typeof v==='object')Object.values(v).forEach(visit);
      }
      visit(this.d);
      await Promise.all([...paths].map(async p=>this.images.set(p,await loadImage(p))));
      return paths.size;
    }
    sprite(s){this.ctx.drawImage(this.images.get(s.src),s.x,s.y);}
    withMatrix(m,draw){const c=this.ctx;c.save();c.transform(...m);draw();c.restore();}
    headSpace(p,draw){
      const a=this.d.alignment;
      this.withMatrix(p.head,()=>{const c=this.ctx;c.translate(a.tx,a.ty);c.scale(a.scale,a.scale);draw();});
    }
    // Draw contiguous cropped strips; all adjacent strips share the same
    // rounded destination y, preventing geometric gaps between strips.
    strips(sprite,step,row,centerX,sx=1,c=this.ctx){
      const im=this.images.get(sprite.src);
      const x=sprite.x,y=sprite.y,ww=im.width;let sy=0;
      while(sy<im.height){
        const sy2=Math.min(im.height,sy+step),a=row(y+sy),b=row(y+sy2);
        const y0=Math.round(a[1]),y1=Math.round(b[1]);
        if(y1>y0){
          const dy=y1-y0,sh=sy2-sy;
          const left0=a[0]+(x-centerX)*sx,left1=b[0]+(x-centerX)*sx;
          c.save();c.transform(sx,0,(left1-left0)/dy,1,left0,y0);
          c.drawImage(im,0,sy,ww,sh,0,0,ww,dy);c.restore();
        }
        sy=sy2;
      }
    }
    drawNeck(s,p){
      const neck=this.d.upper.neck,rig=this.rig;
      // One exact texture throughout; at rest no resampling is necessary.
      if(Math.abs(s.roll)+s.nod+s.breath+Math.abs(s.shoulder||0)<1e-8){this.sprite(neck);return;}
      const centerX=rig.neck.top[0],sx=Math.hypot(p.body[0],p.body[1]);
      this.strips(neck,rig.neck.stripPx,y=>neckRow(y,p,rig),centerX,sx);
    }
    drawHair(s,key,dx,dy,source=null){
      if(Math.abs(dx)+Math.abs(dy)<1e-6){if(source)this.ctx.drawImage(source,s.x,s.y);else this.sprite(s);return;}
      const h=this.rig.hair[key],w=y=>ease((y-h.startY)/(h.endY-h.startY));
      // Warp in the unrotated local image, then draw it as one layer.
      // This avoids seams where rotated strip boundaries meet on the stage.
      const im=source||this.images.get(s.src),pad=16;
      let buf=this.hairBuffers[key];
      if(!buf||buf.width!==im.width+pad*2||buf.height!==im.height+pad*2){
        buf=document.createElement('canvas');buf.width=im.width+2*pad;buf.height=im.height+2*pad;this.hairBuffers[key]=buf;
      }
      const bc=buf.getContext('2d');bc.setTransform(1,0,0,1,0,0);bc.clearRect(0,0,buf.width,buf.height);
      const weight=y=>w(s.y+y-pad);
      let start=0;
      while(start<im.height){
        const end=Math.min(start+this.rig.hair.stripPx,im.height);
        const v0=start+pad,v1=end+pad,u=weight(v0),v=weight(v1);
        const y0=Math.round(v0+dy*u),y1=Math.round(v1+dy*v);
        bc.setTransform(1,0,dx*(v-u)/(y1-y0),1,pad+dx*u,y0);
        bc.drawImage(im,0,start,im.width,end-start,0,0,im.width,y1-y0);start=end;
      }
      this.ctx.drawImage(buf,s.x-pad,s.y-pad);
    }
    featureAt(x,y,scale,draw){
      const c=this.ctx;
      c.save();
      c.translate(x,y);
      c.scale(scale,1);
      c.translate(-x,-y);
      draw();
      c.restore();
    }
    faceFeature(x,y,scale,draw,offset){
      const c=this.ctx;
      c.save();
      c.translate(offset,0);
      this.featureAt(x,y,scale,this.ps?()=>this.featurePitch(x,y,draw):draw);
      c.restore();
    }
    // Local surface depth in source pixels. The neck pivot lies behind the jaw surface.
    depth(x,y){
      const u=(x-518)/186, v=(y-375)/220;
      const dome=clamp(1-.86*u*u-.82*v*v,0,1);
      // Broad cheek planes, recessed eyes, raised nose and gently receding jaw.
      const bump=(cx,cy,rx,ry)=>Math.exp(-(((x-cx)/rx)**2+((y-cy)/ry)**2));
      const socket=bump(426,360,62,75)+bump(608,360,62,75);
      return 22+136*dome-11*socket+33*bump(514,426,40,36)
        -7*bump(518,490,86,38)+8*bump(518,554,95,54);
    }
    projectY(x,y){return 548+(y-548)*this.pc+this.ps*this.depth(x,y);}
    featurePitch(x,y,paint){
      const c=this.ctx,dy=this.projectY(x,y),sy=(this.projectY(x,y+16)-this.projectY(x,y-16))/32;
      c.save();c.translate(x,dy);c.scale(1,sy);c.translate(-x,-y);paint();c.restore();
    }
    pitchBack(paint){
      const c=this.ctx,k=-.12;
      c.save();c.translate(0,548+(40-548)*this.pc+38*this.ps);
      c.scale(1,this.pc+k*this.ps);c.translate(0,-40);paint();c.restore();
    }
    pitchFace(front=false,turned=false){
      const skin=this.d.face01.skin;
      const key=turned?'mixedMap':front?'fringeMap':'skinMap';
      const sp=turned?{x:skin.x-64,y:skin.y}:front?this.d.top:this.d.motion.face,im=turned?this.skinBuffer:this.images.get(sp.src),w=im.width,h=im.height;
      if(!this[key]){
        const buf=document.createElement('canvas');buf.width=w;buf.height=h+48;
        const ctx=buf.getContext('2d');ctx.drawImage(im,0,0);
        const src=ctx.getImageData(0,0,w,h).data,out=ctx.createImageData(w,h+48);
        const z=new Float32Array(w*(h+1)),adjust=new Float32Array(z.length);
        for(let y=0;y<=h;y++)for(let x=0;x<w;x++){
          const X=x+sp.x+.5,Y=y+sp.y;
          const fringe=Math.exp(-(((X-555)/153)**2+((Y-310)/134)**2));
          const jaw=ease(clamp((Y-485)/78,0,1))*Math.exp(-(((X-518)/108)**2));
          z[y*w+x]=front?38+.115*(Y-40):this.depth(X,Y);
          adjust[y*w+x]=front?fringe:jaw;
        }
        this[key]={buf,ctx,src,out,z,adjust};
      }
      const map=this[key];
      if(turned && map.turn!==this.faceTurn){
        map.src=im.getContext('2d').getImageData(0,0,w,h).data;
        if(!map.baseZ){map.baseZ=map.z.slice();map.baseJaw=map.adjust.slice();}
        // Invert Yaw piecewise on each original scanline. Keep depth attached to the skin.
        for(let row=0;row<=h;row++){
          const y=sp.y+Math.min(h-1,row),off=row*w;
          let x0=0,l=faceYaw(sp.x,y,this.faceTurn)-sp.x,col=0;
          while(x0<w){
            const x1=Math.min(w,x0+16),r=faceYaw(sp.x+x1,y,this.faceTurn)-sp.x;
            for(;col<w&&(col+.5<r||x1===w);col++){
              const u=clamp(x0+(col+.5-l)*(x1-x0)/Math.max(.1,r-l)-.5,0,w-1.001);
              const j=Math.floor(u),k=off+j,f=u-j;
              map.z[off+col]=mix(map.baseZ[k],map.baseZ[k+1],f);
              map.adjust[off+col]=mix(map.baseJaw[k],map.baseJaw[k+1],f);
            }
            x0=x1;l=r;
          }
        }
        map.turn=this.faceTurn;map.last=null;
      }
      const {buf,ctx,src,out,z,adjust}=map;
      if(this[key].last!==this.ps){
        const dst=out.data;dst.fill(0);
        // Continuous easing across neutral. Root and pin stay on the same hair surface.
        const weight=ease(clamp((this.ps+.045)/.09,0,1));
        const gain=front?76-57*weight:-37*weight;
        for(let x=0;x<w;x++){
          let a=24+(548-sp.y)*(1-this.pc)+(z[x]+gain*adjust[x])*this.ps;
          for(let y=0;y<h;y++){
            const b=24+y+1+(548-sp.y-y-1)*(1-this.pc)+(z[(y+1)*w+x]+gain*adjust[(y+1)*w+x])*this.ps;
            for(let row=Math.ceil(a-.5);row<b-.5;row++){
              const u=y+(row+.5-a)/(b-a)-.5,lo=Math.floor(u),f=u-lo;
              const i=(Math.max(0,lo)*w+x)*4,j=(Math.min(h-1,lo+1)*w+x)*4,r=(row*w+x)*4;
              const l=(1-f)*src[i+3],m=f*src[j+3],alpha=l+m;
              if(alpha>0){for(let k=0;k<3;k++)dst[r+k]=(l*src[i+k]+m*src[j+k])/alpha;dst[r+3]=alpha;}
            }
            a=b;
          }
        }
        ctx.putImageData(out,0,0);this[key].last=this.ps;
      }
      if(front)this.drawHair({x:sp.x,y:sp.y-24},'front',this.lagX,this.lagY,buf);
      else this.ctx.drawImage(buf,sp.x,sp.y-24);
    }
    drawYawSkin(sp,turn){
      const im=this.images.get(sp.src);
      const pad=64;
      if(!this.skinBuffer){
        this.skinBuffer=document.createElement('canvas');
        this.skinBuffer.width=im.width+pad*2;
        this.skinBuffer.height=im.height;
      }
      if(this.skinTurn!==turn){
        const c=this.skinBuffer.getContext('2d');
        c.clearRect(0,0,this.skinBuffer.width,im.height);
        const edge=(x,y)=>Math.round(faceYaw(x,y,turn)-sp.x+pad);
        for(let row=0;row<im.height;row+=3){
          const height=Math.min(3,im.height-row);
          const y=sp.y+row+Math.floor(height/2);
          for(let col=0;col<im.width;col+=32){
            const width=Math.min(32,im.width-col);
            const left=edge(sp.x+col,y);
            const right=edge(sp.x+col+width,y);
            c.drawImage(im,col,row,width,height,left,row,right-left,height);
          }
        }
        this.skinTurn=turn;
      }
      if(this.ps)this.pitchFace(false,true);
      else this.ctx.drawImage(this.skinBuffer,sp.x-pad,sp.y);
    }
    drawYawBase(turn){
      const p=this.d.face01;
      this.faceFeature(363,414,1,()=>this.sprite(p.earR),-turn*12);
      this.faceFeature(670.5,413,1,()=>this.sprite(p.earL),-turn*12);
      this.drawYawSkin(p.skin,turn);
      this.faceFeature(514.5,427,1,()=>this.sprite(p.nose),faceYaw(514.5,427,turn)-514.5+turn*8);
    }
    drawBrows(s){
      const d=this.d,c=this.ctx;
      d.brows.forEach((sp,i)=>{
        const a=d.browPresets[s.brow][i],b=d.browPresets[s.browTarget][i],im=this.images.get(sp.src);
        const dy=mix(a[0],b[0],s.browMix),deg=mix(a[1],b[1],s.browMix);
        const x=sp.x+im.width/2,y=sp.y+im.height/2+dy;
        const turn=this.faceTurn||0;
        const far=turn*(i===0?-1:1);
        const width=Math.sqrt(1-turn*turn)*mix(1,0.75,clamp(far,0,1));
        if(this.ps&&!turn){this.featurePitch(x,y,()=>{
          c.save();c.translate(x,y);c.rotate(deg*Math.PI/180);
          c.drawImage(im,-im.width/2,-im.height/2);c.restore();
        });return;}
        this.faceFeature(x,y,width,()=>{
          c.save();c.translate(x,y);c.rotate(deg*Math.PI/180);
          c.drawImage(im,-im.width/2,-im.height/2);c.restore();
        },faceYaw(x,y,turn)-x);
      });
    }
    modelPose(s){return pose(s,this.rig);}
    drawRear(s,p){
      this.headSpace(p,()=>{
        if(this.ps){
          this.ctx.save();this.ctx.translate(-this.faceTurn*7,0);
          this.pitchBack(()=>this.drawHair(this.d.motion.back,'back',s.backX,s.backY));this.ctx.restore();
        }
        else if(this.faceTurn){
          this.faceFeature(518,286,1,()=>this.drawHair(this.d.motion.back,'back',s.backX,s.backY),-this.faceTurn*7);
        }else{
          this.drawHair(this.d.motion.back,'back',s.backX,s.backY);
        }
      });
    }
    drawArms(s,p){
      this.withMatrix(p.body,()=>{this.sprite(this.d.upper['handwear-l']);this.sprite(this.d.upper['handwear-r']);});
    }
    drawClothing(s,p){this.withMatrix(p.body,()=>this.sprite(this.d.upper.topwear));}
    drawFront(s,p){
      const d=this.d;
      const neutralBrow=(s.brow==='neutral'&&s.browTarget==='neutral')||(s.browTarget==='neutral'&&s.browMix===1);
      if(this.ps){
        this.drawBrows(s);this.lagX=s.frontX;this.lagY=s.frontY;
        const t=this.faceTurn;
        if(t){
          this.ctx.save();this.ctx.translate(t*35,0);
          this.featureAt(518,286,Math.sqrt(1-t*t*.5),()=>this.pitchFace(true));this.ctx.restore();
        }else this.pitchFace(true);
        return;
      }
      if(!this.faceTurn&&neutralBrow&&Math.abs(s.frontX)+Math.abs(s.frontY)<1e-6)this.sprite(d.neutralTop);
      else{
        this.drawBrows(s);
        const turn=this.faceTurn||0;
        this.faceFeature(518,286,Math.sqrt(1-turn*turn*0.5),()=>this.drawHair(d.top,'front',s.frontX,s.frontY),turn*35);
      }
    }
    drawEyes(eyes){
      const turn=this.faceTurn||0;
      eyes.forEach((path,i)=>{
        const [x,y]=this.d.rects[i];
        const paint=()=>this.ctx.drawImage(this.images.get(path),x,y);
        if(this.ps&&!turn){this.featurePitch(i===0?425.5:607.5,i===0?370:368,paint);return;}
        if(!turn){paint();return;}
        const [cx,cy]=i===0?[425.5,370]:[607.5,368];
        const far=turn*(i===0?-1:1);
        const width=Math.sqrt(1-turn*turn)*mix(1,0.75,clamp(far,0,1));
        const inward=clamp(far,0,1)*(i===0?6:-6);
        this.faceFeature(cx,cy,width,paint,faceYaw(cx,cy,turn)-cx+inward);
      });
    }
    drawFrontModel(s,p){}
    // Extracted for RC06 bilateral sleeve matte (same drawing as render).
    drawHeadLayers(s,p,mouth,frame){
      const d=this.d;
      this.headSpace(p,()=>{
        if(this.ps&&!this.faceTurn){
          this.pitchFace();this.featurePitch(517.5,488,()=>this.sprite(d.mouth[mouth]));
        }else if(this.faceTurn){
          this.drawYawBase(this.faceTurn);
          this.faceFeature(517.5,488,Math.sqrt(1-this.faceTurn**2),()=>this.sprite(d.mouth[mouth]),faceYaw(517.5,488,this.faceTurn)-517.5);
        }else{
          this.sprite(d.motion.face);
          this.sprite(d.mouth[mouth]);
        }
        const eyes=s.smile?d.smile:d.frames[s.gaze][frame];
        this.drawEyes(eyes,s,frame);
        this.drawFront(s,p);
      });
    }
    render(s){
      const c=this.ctx,d=this.d,p=this.modelPose(s);
      const pitch=clamp(s.pitch||0,-6,6)*Math.PI/180;
      this.ps=Math.sin(pitch);this.pc=Math.cos(pitch);
      this.faceTurn=Math.sin(clamp(s.yaw||0,-20,20)*Math.PI/180);
      const camera=this.full?{x:0,y:0,width:1024,height:1024}:this.rig.camera;
      const scale=Math.min(this.canvas.width/camera.width,this.canvas.height/camera.height);
      c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,this.canvas.width,this.canvas.height);
      c.save();c.translate((this.canvas.width-camera.width*scale)/2,(this.canvas.height-camera.height*scale)/2);
      c.scale(scale,scale);c.translate(-camera.x,-camera.y);
      this.drawRear(s,p);
      this.drawArms(s,p);
      this.sprite(d.upper.bottomwear);this.sprite(d.upper.legwear);
      this.drawNeck(s,p);
      this.drawClothing(s,p);
      const mouth=s.mouth<.22?'rest':s.mouth<.64?'small':'wide';
      const frame=Math.round(clamp(s.eye,0,12));
      this.drawHeadLayers(s,p,mouth,frame);
      this.drawFrontModel(s,p,mouth,frame); // RC06: pass mouth/frame for bilateral matte
      if(this.diagnostics){
        c.save();c.lineWidth=1.5;c.strokeStyle='#0a825a';c.beginPath();c.moveTo(...p.base);c.lineTo(...p.top);c.stroke();
        for(const [pt,color] of [[p.base,'#08a36d'],[p.top,'#ee7046']]){
          c.fillStyle=color;c.beginPath();c.arc(...pt,3.3,0,Math.PI*2);c.fill();
        }c.restore();
      }
      c.restore();
      return {mouth,frame,neckAngle:p.neckAngle,headAngle:p.roll,top:p.top,base:p.base};
    }
  }
  root.PawnRenderer=Renderer;
})(typeof window!=='undefined'?window:globalThis);
