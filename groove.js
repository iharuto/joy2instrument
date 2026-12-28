// An original gesture-controlled motif instrument. No prerecorded phrases or external audio.
import {clamp,degreeToMidi} from './engine.js';
export const MOTIFS=['rise','fall','bounce'];
export const LABELS={rise:'上昇',fall:'下降',bounce:'バウンス'};
const MINOR_PENT=[0,3,5,7,10];
// All motifs use the same key and fit within two beats. The accents and rests
// are fixed, while the performed gesture controls strength and direction.
export const patterns={
  R:{
    rise:  [[0,0,.28,1],[.50,1,.18,.72],[.75,3,.32,.92],[1.50,4,.30,.80]],
    fall:  [[0,4,.22,1],[.25,3,.30,.73],[1.00,1,.18,.95],[1.50,0,.34,.80]],
    bounce:[[0,2,.22,.96],[.75,2,.18,.72],[1.00,4,.30,1],[1.75,1,.20,.82]],
  },
  L:{
    rise:  [[0,0,.38,1],[.75,3,.20,.78],[1.25,5,.32,.93]],
    fall:  [[0,5,.30,.95],[.50,3,.20,.72],[1.50,0,.36,1]],
    bounce:[[0,0,.24,1],[.50,0,.18,.75],[1.25,3,.20,.94],[1.75,0,.18,.82]],
  }
};
export const beatSeconds=bpm=>60/clamp(Number(bpm)||120,65,180);
export const nearestStart=(t,origin,bpm,snap)=>{
  if(!snap||!Number.isFinite(origin))return t;
  const grid=beatSeconds(bpm)/4;
  return origin+Math.ceil((t-origin-1e-7)/grid)*grid;
};
export function makeMotif({side='R',kind='bounce',strength=.6,root=57,bpm=120,octave=0,t=0}={}){
  side=side==='L'?'L':'R';kind=MOTIFS.includes(kind)?kind:'bounce';
  const beat=beatSeconds(bpm),power=clamp(strength,0,1),base=root+(side==='L'?-24:0)+octave*12;
  const notes=patterns[side][kind].map(([offset,degree,duration,accent])=>({
    t:t+offset*beat,midi:clamp(degreeToMidi(degree,base,MINOR_PENT),24,96),
    duration:duration*beat,velocity:clamp((.43+.52*power)*accent,.12,.95),energy:power,
    timbre:side==='L'?'grooveBass':'grooveLead',type:'note',side
  }));
  // Each one-shot includes a little rhythmic punctuation rather than a constant loop.
  const drums=side==='L'?[
    {offset:0,drum:'kick',level:.72},{offset:.75,drum:'hat',level:.42},
    {offset:1.5,drum:kind==='bounce'?'snare':'kick',level:.55}
  ]:[{offset:0,drum:'hat',level:.27},{offset:1,drum:'hat',level:.18}];
  return [...notes,...drums.map(d=>({type:'drum',side,drum:d.drum,t:t+d.offset*beat,velocity:d.level*(.55+.45*power)}))].sort((a,b)=>a.t-b.t);
}
const norm=v=>Math.hypot(...v),dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
const blend=(a,b,k)=>a.map((v,i)=>v+(b[i]-v)*k);
const axisVec={mixed:[.82,.48,.31],x:[1,0,0],y:[0,1,0],z:[0,0,1]};
// One detector per hand: measure a short stroke, classify signed drive, and
// rearm on quiet or a clear reversal. Steady movement cannot fire a clock.
export class StrokeDetector {
  constructor(){this.reset();}
  reset(calibration=null){
    this.calibration=calibration;this.g=null;this.gravity=null;this.last=null;
    this.power=0;this.drive=0;this.pending=null;this.armed=true;this.quiet=0;
    this.lastStroke=-Infinity;this.lastSign=0;
  }
  step(sample,{sensitivity=1,axis='mixed'}={}){
    if(!sample||!Number.isFinite(sample.t)||sample.gyro?.length!==3||sample.accel?.length!==3||
      ![...sample.gyro,...sample.accel].every(Number.isFinite))return null;
    const t=sample.t,elapsed=this.last===null?.02:t-this.last;
    if(elapsed<0)return null;
    if(elapsed>.25)this.reset(this.calibration);
    this.last=t;
    const dt=clamp(elapsed,0,.05),bias=this.calibration?.gyro??[0,0,0];
    this.g=blend(this.g??[0,0,0],sample.gyro.map((v,i)=>v-bias[i]),1-Math.exp(-dt/.035));
    this.gravity=blend(this.gravity??this.calibration?.accel??sample.accel,sample.accel,1-Math.exp(-dt/.42));
    const linear=sample.accel.map((v,i)=>v-this.gravity[i]),a=axisVec[axis]??axisVec.mixed;
    const p=clamp((.24*norm(this.g)+.60*norm(linear))*sensitivity-.045,0,1);
    const d=Math.tanh(sensitivity*(.52*dot(this.g,a)+.48*dot(linear,a)));
    this.power+=(p-this.power)*(1-Math.exp(-dt/.045));
    this.drive+=(d-this.drive)*(1-Math.exp(-dt/.045));
    const sign=this.drive>.25?1:this.drive<-.25?-1:0;
    this.quiet=this.power<.11?this.quiet+dt:0;
    if(this.quiet>=.075){this.armed=true;this.lastSign=0;}
    const reversal=sign!==0&&this.lastSign!==0&&sign!==this.lastSign&&Math.abs(this.drive)>.33;
    if(!this.pending&&(this.armed||reversal)&&this.power>.20&&t-this.lastStroke>=.23){
      this.pending={start:t,peak:this.power,drive:0,weight:0};this.armed=false;
    }
    if(!this.pending)return null;
    const q=this.pending;
    q.peak=Math.max(q.peak,this.power);
    q.drive+=this.drive*Math.max(.01,this.power)*dt;
    q.weight+=Math.max(.01,this.power)*dt;
    if(t-q.start<.065)return null;
    const direction=q.drive/Math.max(q.weight,1e-8);
    const kind=direction>.24?'rise':direction<-.24?'fall':'bounce';
    this.pending=null;this.armed=false;this.lastStroke=t;
    this.lastSign=direction>.24?1:direction<-.24?-1:0;
    return {t,kind,strength:clamp(q.peak,0,1),drive:direction};
  }
}
