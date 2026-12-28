// An original gesture-controlled motif instrument. No prerecorded phrases or external audio.
import {clamp,degreeToMidi} from './engine.js';
export const MOTIFS=['circle','line','zigzag'];
export const LABELS={circle:'まる',line:'直線',zigzag:'ジグザグ'};
const MINOR_PENT=[0,3,5,7,10];
// All motifs use the same key and fit within two beats. The accents and rests
// are fixed, while the performed gesture controls strength and direction.
export const patterns={
  R:{
    circle:  [[0,0,.28,1],[.50,1,.18,.72],[.75,3,.32,.92],[1.50,4,.30,.80]],
    line:  [[0,4,.22,1],[.25,3,.30,.73],[1.00,1,.18,.95],[1.50,0,.34,.80]],
    zigzag:[[0,2,.22,.96],[.75,2,.18,.72],[1.00,4,.30,1],[1.75,1,.20,.82]],
  },
  L:{
    circle:  [[0,0,.38,1],[.75,3,.20,.78],[1.25,5,.32,.93]],
    line:  [[0,5,.30,.95],[.50,3,.20,.72],[1.50,0,.36,1]],
    zigzag:[[0,0,.24,1],[.50,0,.18,.75],[1.25,3,.20,.94],[1.75,0,.18,.82]],
  }
};
export const beatSeconds=bpm=>60/clamp(Number(bpm)||120,65,180);
export const nearestStart=(t,origin,bpm,snap)=>{
  if(!snap||!Number.isFinite(origin))return t;
  const grid=beatSeconds(bpm)/4;
  return origin+Math.ceil((t-origin-1e-7)/grid)*grid;
};
export function makeMotif({side='R',kind='zigzag',strength=.6,root=57,bpm=120,octave=0,t=0}={}){
  side=side==='L'?'L':'R';kind=MOTIFS.includes(kind)?kind:'zigzag';
  const beat=beatSeconds(bpm),power=clamp(strength,0,1),base=root+(side==='L'?-24:0)+octave*12;
  const notes=patterns[side][kind].map(([offset,degree,duration,accent])=>({
    t:t+offset*beat,midi:clamp(degreeToMidi(degree,base,MINOR_PENT),24,96),
    duration:duration*beat,velocity:clamp((.43+.52*power)*accent,.12,.95),energy:power,
    timbre:side==='L'?'grooveBass':'grooveLead',type:'note',side
  }));
  // Each one-shot includes a little rhythmic punctuation rather than a constant loop.
  const drums=side==='L'?[
    {offset:0,drum:'kick',level:.72},{offset:.75,drum:'hat',level:.42},
    {offset:1.5,drum:kind==='zigzag'?'snare':'kick',level:.55}
  ]:[{offset:0,drum:'hat',level:.27},{offset:1,drum:'hat',level:.18}];
  return [...notes,...drums.map(d=>({type:'drum',side,drum:d.drum,t:t+d.offset*beat,velocity:d.level*(.55+.45*power)}))].sort((a,b)=>a.t-b.t);
}
const norm=v=>Math.hypot(...v),dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
const blend=(a,b,k)=>a.map((v,i)=>v+(b[i]-v)*k);

const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const scale=(a,k)=>a.map(x=>x*k);
const unit=a=>scale(a,1/Math.max(norm(a),1e-9));
export function motionShape(samples,key,floor) {
  const peak=Math.max(0,...samples.map(s=>norm(s[key]))),threshold=Math.max(floor,peak*.23);
  if(peak<floor*1.5)return {circle:false,reversals:0,turn:0,coherence:0};
  const points=samples.filter(s=>norm(s[key])>=threshold).map(s=>({t:s.t,v:unit(s[key])}));
  if(points.length<5)return {circle:false,reversals:0,turn:0,coherence:0};
  let smooth=0,sharp=0,spin=[0,0,0],reversals=0,anchor=points[0].v,lastReversal=points[0].t;
  const minReverseTime=.10;
  for(let i=1;i<points.length;i++){
    const prev=points[i-1],curr=points[i],a=prev.v,b=curr.v;
    const angle=Math.acos(clamp(dot(a,b),-1,1)),n=cross(a,b);
    // A true circular motion has a consistently rotating direction. A sudden
    // turn or a jump across a quiet gap belongs to a discontinuous stroke.
    if(angle>.018){
      if(angle<.95&&curr.t-prev.t<.095&&norm(n)>1e-6){
        smooth+=angle;spin=spin.map((v,j)=>v+angle*n[j]/norm(n));
      }else sharp+=angle;
    }
    if(dot(anchor,b)<-.26&&curr.t-lastReversal>=minReverseTime){reversals++;anchor=b;lastReversal=curr.t;}
  }
  const coherence=norm(spin)/Math.max(smooth,1e-9),smoothRatio=smooth/Math.max(smooth+sharp,1e-9);
  const span=points.at(-1).t-points[0].t;
  const circle=points.length>=14&&span>=.27&&smooth>=4.65&&coherence>=.68&&smoothRatio>=.72;
  return {circle,reversals,turn:smooth,coherence};
}
export function classifyShape(samples,input='auto'){
  const candidates=[];
  if(input!=='accel')candidates.push(motionShape(samples,'g',.22));
  if(input!=='gyro')candidates.push(motionShape(samples,'a',.06));
  const circle=candidates.some(x=>x.circle);
  const reversals=Math.max(0,...candidates.map(x=>x.reversals));
  return {kind:circle?'circle':reversals>=2?'zigzag':'line',circle,reversals,turn:Math.max(0,...candidates.filter(x=>x.circle).map(x=>x.turn))};
}
// Whole-gesture recognition from rotational patterns in either 3D IMU signal.
// This intentionally does not claim to reconstruct the controller's 3D path.
export class StrokeDetector {
  constructor(){this.reset();}
  reset(calibration=null){
    this.calibration=calibration;this.g=null;this.a=null;this.gravity=null;this.last=null;
    this.power=0;this.pending=null;this.blocked=false;this.quiet=0;
  }
  get capturing(){return !!this.pending;}
  step(sample,{sensitivity=1,input='auto'}={}){
    if(!sample||!Number.isFinite(sample.t)||sample.gyro?.length!==3||sample.accel?.length!==3||
      ![...sample.gyro,...sample.accel].every(Number.isFinite))return null;
    const t=sample.t,elapsed=this.last===null?.02:t-this.last;
    if(elapsed<=0)return null;
    if(elapsed>.25)this.reset(this.calibration);
    this.last=t;
    const dt=clamp(elapsed,0,.05),bias=this.calibration?.gyro??[0,0,0];
    this.g=blend(this.g??[0,0,0],sample.gyro.map((v,i)=>v-bias[i]),1-Math.exp(-dt/.03));
    this.gravity=blend(this.gravity??this.calibration?.accel??sample.accel,sample.accel,1-Math.exp(-dt/.48));
    const linear=sample.accel.map((v,i)=>v-this.gravity[i]);
    this.a=blend(this.a??[0,0,0],linear,1-Math.exp(-dt/.03));
    const motor=(input==='accel'?0:.24*norm(this.g))+(input==='gyro'?0:.66*norm(this.a));
    const p=clamp(motor*sensitivity-.035,0,1);
    this.power+=(p-this.power)*(1-Math.exp(-dt/.03));
    this.quiet=this.power<.11?this.quiet+dt:0;
    if(this.blocked){if(this.quiet>=.11)this.blocked=false;else return null;}
    if(!this.pending&&this.power>.17){this.pending={start:t,peak:this.power,frames:[]};this.quiet=0;}
    if(!this.pending)return null;
    const q=this.pending;q.peak=Math.max(q.peak,this.power);
    q.frames.push({t,g:[...this.g],a:[...this.a]});
    const duration=t-q.start;
    // A circular vector rotation can be recognized before the hand is still.
    // For straight / zigzag strokes wait for the full gesture or timeout.
    const shape=duration>=.25?classifyShape(q.frames,input):null;
    const closed=shape?.circle&&shape.turn>=5.25,finished=this.quiet>=.11,timeout=duration>=2.0;
    if(!closed&&!finished&&!timeout)return null;
    this.pending=null;this.blocked=!finished;
    if(duration<.10||q.peak<.18)return null;
    return {t,kind:(shape??classifyShape(q.frames,input)).kind,strength:clamp(q.peak,0,1),duration};
  }
}
