// Relative-position string instrument. Coordinates are virtual hand-space units:
// x is outward from the left rail; y is along the left controller (up is positive).
import {clamp} from './engine.js';
const stringsFor=mode=>mode==='violin'?[55,62,69,76]:[60,62,64,65,67,69,71];
export function stringLayout(mode,spacing=0.30) {
  const pitches=stringsFor(mode);
  return pitches.map((midi,i)=>({midi,y:(i-(pitches.length-1)/2)*spacing}));
}
export class StringInstrument {
  constructor(){this.reset();}
  reset(){this.last=null;this.lastHit=new Map();this.selected=null;}
  step({t,x,y,mode='harp',spacing=.30,mute=false,bowSpeed=null}) {
    const strings=stringLayout(mode,spacing),previous=this.last;
    const valid=Number.isFinite(t)&&Number.isFinite(x)&&Number.isFinite(y);
    const inside=valid&&x>=.17&&x<=5.8;
    const result={strings,notes:[],bow:null,selected:null,x,y,inside};
    if(!valid||mute){this.reset();return result;}
    this.last={t,x,y,mode,spacing};
    if(!previous||previous.mode!==mode||previous.spacing!==spacing||t<=previous.t||t-previous.t>.25)return result;
    const dt=t-previous.t,dx=x-previous.x,dy=y-previous.y;
    const speed=Math.hypot(dx,dy)/dt;
    if(mode==='harp'){
      // Segment intersection: even a quick stroke crossing multiple strings plucks each once.
      if(Math.abs(dy)/dt<.30)return result;
      for(const string of strings){
        const fraction=(string.y-previous.y)/dy;
        if(fraction<=0||fraction>1)continue;
        const hitX=previous.x+fraction*dx;
        if(hitX<.17||hitX>5.8)continue;
        const at=previous.t+fraction*dt;
        if(at-(this.lastHit.get(string.midi)??-Infinity)<.12)continue;
        this.lastHit.set(string.midi,at);
        result.notes.push({t:at,midi:string.midi,velocity:clamp(.24+speed*.09,.24,.95),duration:0.95,
          energy:clamp(.85-hitX*.10,0.15,.9),x:hitX});
      }
      result.notes.sort((a,b)=>a.t-b.t);
      result.selected=result.notes.at(-1)?.midi??null;
    }else if(inside){
      const nearest=strings.reduce((a,b)=>Math.abs(y-a.y)<Math.abs(y-b.y)?a:b);
      if(Math.abs(y-nearest.y)>spacing*.48){this.selected=null;return result;}
      this.selected=nearest.midi;result.selected=nearest.midi;
      // Distance controls virtual string length; lateral bowing supplies sound.
      const length=clamp(x,.36,3.6);
      const midi=clamp(nearest.midi+12*Math.log2(3.6/length),48,96);
      const motion=bowSpeed===null?Math.abs(dx)/dt:bowSpeed;
      if(motion>.15)result.bow={midi,velocity:clamp((motion-.15)*.13,.03,.8),brightness:clamp(motion*.18,.15,1)};
    }
    return result;
  }
}
const norm=v=>Math.hypot(...v);
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const sub=(a,b)=>a.map((x,i)=>x-b[i]);
const scale=(a,k)=>a.map(x=>x*k);
const unit=a=>scale(a,1/Math.max(norm(a),1e-9));
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
// Rodrigues rotation. Basis vectors live in the initial hand frame.
function rotate(v,omega,dt){
  const r=norm(omega)*dt;if(r<1e-9)return v;
  const a=unit(omega),c=Math.cos(r),s=Math.sin(r),b=cross(a,v),d=dot(a,v);
  return v.map((x,i)=>c*x+s*b[i]+(1-c)*d*a[i]);
}
export class RelativeIMU {
  constructor(){this.clear();}
  clear(){this.hands=null;this.x=2;this.y=0;this.t=null;}
  calibrate(hands){
    if(!hands.L||!hands.R)return false;
    this.clear();
    this.hands=Object.fromEntries(['L','R'].map(side=>{
      const h=hands[side],up=unit(h.accel);
      const transverse=Math.abs(up[0])<.85?[1,0,0]:[0,0,1];
      const right=unit(sub(transverse,scale(up,dot(up,transverse))));
      return [side,{up,right,gravity:norm(h.accel),bias:[...h.gyro],velocity:[0,0]}];
    }));
    return true;
  }
  step(t,hands,flipX=false,flipY=false){
    if(!this.hands||!hands.L||!hands.R){this.t=null;return null;}
    const dt=this.t===null?0:t-this.t;this.t=t;
    if(dt<=0||dt>.12)return {x:this.x,y:this.y};
    const delta={};
    for(const side of ['L','R']){
      const s=this.hands[side],h=hands[side],omega=sub(h.gyro,s.bias);
      // In a rotating local frame, the world reference axes rotate with -omega.
      s.up=unit(rotate(s.up,omega,-dt));s.right=unit(rotate(s.right,omega,-dt));
      s.right=unit(sub(s.right,scale(s.up,dot(s.right,s.up))));
      const a=[dot(h.accel,s.right),dot(h.accel,s.up)-s.gravity];
      const quiet=norm(omega)<.12&&Math.abs(norm(h.accel)-s.gravity)<.04&&norm(a)<.055;
      if(quiet){
        s.velocity=[0,0];
        // Slow gravity correction only while stationary; avoids treating active acceleration as tilt.
        s.up=unit(s.up.map((x,i)=>x*.97+unit(h.accel)[i]*.03));
      }else{
        s.velocity=s.velocity.map((v,i)=>clamp(v*Math.exp(-dt*2.8)+(Math.abs(a[i])>.055?a[i]:0)*9.81*dt,-1.2,1.2));
      }
      delta[side]=scale(s.velocity,dt*2/.116);
    }
    this.x=clamp(this.x+(flipX?-1:1)*(delta.R[0]-delta.L[0]),-.7,6.8);
    this.y=clamp(this.y+(flipY?-1:1)*(delta.R[1]-delta.L[1]),-2.0,2.0);
    return {x:this.x,y:this.y};
  }
}
