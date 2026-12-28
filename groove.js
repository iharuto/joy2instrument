// Original deterministic gesture-to-riff instrument, with a 5 x 10 bank.
import {clamp,degreeToMidi} from './engine.js';
export const MOTIFS=['circle','arc','line','zigzag','tap'];
export const LABELS={circle:'まる',arc:'弧',line:'直線',zigzag:'ジグザグ',tap:'タップ'};
export const SYMBOLS={circle:'○',arc:'⌒',line:'／',zigzag:'〰',tap:'✦'};
const MINOR_PENT=[0,3,5,7,10];
// Each row contains 5 intensity levels; the two rhythm tables supply
// relaxed and quick variations. All notes are authored in scale degrees.
const leadContours={
 circle:[[0,1,3,4,3,5,4],[0,2,3,5,4,5,7],[0,1,3,4,5,3,5],[1,3,4,5,7,5,8],[0,3,5,6,8,7,10]],
 arc:[[4,3,2,3,4,2,1],[0,3,4,3,1,2,0],[1,2,4,5,3,2,1],[0,2,5,7,5,3,1],[2,4,6,8,6,4,2]],
 line:[[4,3,1,0,2,0,1],[5,3,2,0,1,0,3],[4,3,1,0,1,3,0],[7,5,4,2,1,0,3],[8,6,5,3,1,0,5]],
 zigzag:[[2,0,2,1,3,1,2],[0,3,1,4,2,5,3],[2,2,4,1,3,1,2],[1,5,2,7,3,5,2],[0,5,2,7,5,8,3]],
 tap:[[0,0,2,0,1,0,3],[3,3,1,3,4,3,0],[2,4,2,2,5,3,2],[5,3,5,4,7,5,3],[5,5,8,5,7,5,10]]
};
const bassContours={
 circle:[[0,3,5,3,0,3,5],[0,2,3,5,3,0,5],[0,3,5,0,3,5,0],[0,3,4,5,3,0,5],[0,5,3,5,0,3,5]],
 arc:[[0,3,2,0,3,0,2],[0,2,3,2,0,3,0],[0,3,4,3,1,0,3],[0,3,5,3,2,0,3],[0,4,5,3,1,0,3]],
 line:[[5,3,0,0,3,0,1],[5,4,3,0,2,0,3],[5,3,0,0,3,0,5],[5,4,2,0,3,0,5],[5,3,2,1,0,3,5]],
 zigzag:[[0,0,3,0,2,0,3],[0,3,0,4,0,3,0],[0,0,3,0,1,3,0],[0,5,0,3,0,5,3],[0,5,2,5,0,4,5]],
 tap:[[0,0,2,0,0,3,0],[3,3,0,3,5,3,0],[0,3,0,0,5,3,0],[5,0,5,3,0,3,0],[0,5,0,5,3,5,0]]
};
const rhythms=[
 [0,.75,1.25,1.75],[0,.5,1.25,1.5],[0,.5,.75,1.5],[0,.75,1,1.5,1.75],[0,.5,.75,1.25,1.75],
 [0,.25,.75,1.25,1.5],[0,.25,.5,1,1.5],[0,.5,.75,1,1.5,1.75],[0,.25,.75,1,1.25,1.75],[0,.25,.5,.75,1.25,1.5,1.75]
];
const legacy={
 R:{circle:[[0,0,.28,1],[.50,1,.18,.72],[.75,3,.32,.92],[1.50,4,.30,.80]],line:[[0,4,.22,1],[.25,3,.30,.73],[1.00,1,.18,.95],[1.50,0,.34,.80]],zigzag:[[0,2,.22,.96],[.75,2,.18,.72],[1.00,4,.30,1],[1.75,1,.20,.82]]},
 L:{circle:[[0,0,.38,1],[.75,3,.20,.78],[1.25,5,.32,.93]],line:[[0,5,.30,.95],[.50,3,.20,.72],[1.50,0,.36,1]],zigzag:[[0,0,.24,1],[.50,0,.18,.75],[1.25,3,.20,.94],[1.75,0,.18,.82]]}
};
export const PATTERN_BANK=MOTIFS.flatMap((kind,i)=>Array.from({length:10},(_,variant)=>({
 id:i*10+variant+1,kind,variant,level:variant%5+1,fast:variant>=5,
 label:LABELS[kind]+' · '+(variant>=5?'速い':'ゆっくり')+' · 強さ'+(variant%5+1)
})));
export function patternFor(kind,variant=2){
 const k=MOTIFS.includes(kind)?kind:'line',v=clamp(Math.floor(Number(variant)||0),0,9);
 return PATTERN_BANK[MOTIFS.indexOf(k)*10+v];
}
export function choosePattern(kind,strength,duration){
 const cut={circle:.85,arc:.50,line:.42,zigzag:.65,tap:.17}[kind]??.42;
 const level=Math.floor(clamp((strength-.16)/.84,0,.9999)*5);
 return patternFor(kind,level+(duration<cut?5:0));
}
export function motifNotes(side,kind,variant){
 const p=patternFor(kind,variant),v=p.variant,level=p.level-1;
 if(v===2&&legacy[side]?.[kind])return legacy[side][kind];
 const contour=(side==='L'?bassContours:leadContours)[p.kind][level],offsets=rhythms[v];
 return offsets.map((offset,i)=>{
   // Quick variants make small turnarounds in the same contour family.
   const j=p.fast&&i>2&&i%3===0?i-1:i;
   const degree=contour[j];
   const next=offsets[i+1]??2.05;
   const duration=clamp((next-offset)*(side==='L'?.72:.67),.11,.44);
   const accent=i===0?1:i===offsets.length-1?.90:[.68,.86,.75,.96][(i+v)%4];
   return [offset,degree,duration,accent];
 });
}
export const beatSeconds=bpm=>60/clamp(Number(bpm)||120,65,180);
export const nearestStart=(t,origin,bpm,snap)=>{
 if(!snap||!Number.isFinite(origin))return t;
 const grid=beatSeconds(bpm)/4;
 return origin+Math.ceil((t-origin-1e-7)/grid)*grid;
};
export function makeMotif({side='R',kind='line',variant=2,strength=.6,root=57,bpm=120,octave=0,t=0}={}){
 side=side==='L'?'L':'R';
 const p=patternFor(kind,variant),beat=beatSeconds(bpm),power=clamp(strength,0,1),base=root+(side==='L'?-24:0)+octave*12;
 const timbre=side==='L'?'grooveBass':p.kind==='arc'||p.kind==='tap'?'grooveBell':'grooveLead';
 const notes=motifNotes(side,p.kind,p.variant).map(([offset,degree,duration,accent])=>({
   t:t+offset*beat,midi:clamp(degreeToMidi(degree,base,MINOR_PENT),24,96),
   duration:duration*beat,velocity:clamp((.38+.50*power)*accent,.12,.90),energy:power,
   timbre,type:'note',side,patternId:p.id,echo:side==='R'?beat*.75:0
 }));
 // Accented high-intensity lead variations gain one harmonizing stab.
 if(side==='R'&&p.level>=4){
   const at=notes.at(-1),degree=motifNotes(side,p.kind,p.variant).at(-1)[1]+2;
   notes.push({...at,midi:clamp(degreeToMidi(degree,base,MINOR_PENT),24,96),velocity:at.velocity*.42,duration:at.duration*.8,timbre:'grooveBell',harmony:true});
 }
 const drums=side==='L'?[
  {offset:0,drum:'kick',level:.60},{offset:.75,drum:'hat',level:.30},{offset:1.5,drum:p.kind==='zigzag'||p.kind==='tap'?'snare':'kick',level:.43}
 ]:[{offset:0,drum:'hat',level:.20},{offset:1,drum:'hat',level:.12}];
 return [...notes,...drums.map(d=>({type:'drum',side,drum:d.drum,t:t+d.offset*beat,velocity:d.level*(.55+.45*power),patternId:p.id}))].sort((a,b)=>a.t-b.t);
}
const norm=v=>Math.hypot(...v),dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
const blend=(a,b,k)=>a.map((v,i)=>v+(b[i]-v)*k);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const scale=(a,k)=>a.map(x=>x*k);
const unit=a=>scale(a,1/Math.max(norm(a),1e-9));
export function motionShape(samples,key,floor){
 const zero={key,circle:false,reversals:0,turn:0,coherence:0,sharp:0,smoothRatio:0,span:0,peak:0};
 const peak=Math.max(0,...samples.map(s=>norm(s[key]))),threshold=Math.max(floor,peak*.23);
 if(peak<floor*1.5)return zero;
 const points=samples.filter(s=>norm(s[key])>=threshold).map(s=>({t:s.t,v:unit(s[key])}));
 if(points.length<5)return zero;
 let smooth=0,sharp=0,spin=[0,0,0],reversals=0,anchor=points[0].v,lastReversal=points[0].t;
 for(let i=1;i<points.length;i++){
  const prev=points[i-1],curr=points[i],a=prev.v,b=curr.v,angle=Math.acos(clamp(dot(a,b),-1,1)),n=cross(a,b);
  if(angle>.018){
   if(angle<.95&&curr.t-prev.t<.095&&norm(n)>1e-6){
    smooth+=angle;spin=spin.map((v,j)=>v+angle*n[j]/norm(n));
   }else sharp+=angle;
  }
  if(dot(anchor,b)<-.26&&curr.t-lastReversal>=.085){reversals++;anchor=b;lastReversal=curr.t;}
 }
 const coherence=norm(spin)/Math.max(smooth,1e-9),smoothRatio=smooth/Math.max(smooth+sharp,1e-9),span=points.at(-1).t-points[0].t;
 const circle=points.length>=13&&span>=.25&&smooth>=4.65&&coherence>=.68&&smoothRatio>=.72;
 return {key,circle,reversals,turn:smooth,coherence,sharp,smoothRatio,span,peak};
}
export function classifyShape(samples,input='auto',duration=Infinity){
 const candidates=[];
 if(input!=='accel')candidates.push(motionShape(samples,'g',.22));
 if(input!=='gyro')candidates.push(motionShape(samples,'a',.06));
 const circ=candidates.filter(x=>x.circle).sort((a,b)=>b.turn-a.turn)[0];
 const sharp=candidates.filter(x=>x.reversals>=2&&x.sharp>=1.35&&x.span>=.18).sort((a,b)=>b.reversals-a.reversals)[0];
 const arc=candidates.filter(x=>x.turn>=1.25&&x.coherence>=.60&&x.smoothRatio>=.65).sort((a,b)=>b.turn-a.turn)[0];
 const strongest=candidates.sort((a,b)=>b.peak*(b.key==='g'?.24:.66)-a.peak*(a.key==='g'?.24:.66))[0];
 const chosen=circ??sharp??arc??strongest;
 return {kind:circ?'circle':sharp?'zigzag':arc?'arc':duration<.24?'tap':'line',circle:!!circ,zigzag:!!sharp,
  reversals:chosen?.reversals??0,turn:chosen?.turn??0,coherence:chosen?.coherence??0,source:chosen?.key??'g'};
}
// Streaming segmentation. There is no multi-second post-gesture lockout.
// A new full rotation or zigzag can be recognized while motion continues;
// a trailing fragment after early recognition cannot invent another riff.
export class StrokeDetector {
 constructor(){this.reset();}
 reset(calibration=null){
  this.calibration=calibration;this.g=null;this.a=null;this.gravity=null;this.last=null;
  this.power=0;this.pending=null;this.continuation=false;this.quiet=0;this.lastTrigger=-Infinity;this.lastGesture=null;
 }
 get capturing(){return !!this.pending;}
 get blocked(){return false;}
 get frames(){return this.pending?.frames??this.lastGesture?.frames??[];}
 step(sample,{sensitivity=1,input='auto'}={}){
  if(!sample||!Number.isFinite(sample.t)||sample.gyro?.length!==3||sample.accel?.length!==3||![...sample.gyro,...sample.accel].every(Number.isFinite))return null;
  const t=sample.t,elapsed=this.last===null?.02:t-this.last;
  if(elapsed<=0)return null;
  if(elapsed>.25)this.reset(this.calibration);
  this.last=t;
  const dt=clamp(elapsed,0,.05),bias=this.calibration?.gyro??[0,0,0];
  this.g=blend(this.g??[0,0,0],sample.gyro.map((v,i)=>v-bias[i]),1-Math.exp(-dt/.025));
  this.gravity=blend(this.gravity??this.calibration?.accel??sample.accel,sample.accel,1-Math.exp(-dt/.48));
  this.a=blend(this.a??[0,0,0],sample.accel.map((v,i)=>v-this.gravity[i]),1-Math.exp(-dt/.025));
  const motor=(input==='accel'?0:.24*norm(this.g))+(input==='gyro'?0:.66*norm(this.a));
  const p=clamp(motor*sensitivity-.035,0,1);
  this.power+=(p-this.power)*(1-Math.exp(-dt/.025));
  this.quiet=this.power<.115?this.quiet+dt:0;
  if(this.quiet>=.045&&!this.pending)this.continuation=false;
  if(!this.pending&&this.power>.17){
   this.pending={start:t,lastActive:t,peak:this.power,low:this.power,continuation:this.continuation,frames:[]};this.quiet=0;
  }
  if(!this.pending)return null;
  const q=this.pending;q.peak=Math.max(q.peak,this.power);q.low=Math.min(q.low,this.power);
  if(this.power>.145)q.lastActive=t;
  if(q.continuation&&q.low<.15&&this.power-q.low>.15){q.continuation=false;q.start=t;q.frames=[];q.peak=this.power;q.low=this.power;}
  q.frames.push({t,g:[...this.g],a:[...this.a]});
  const duration=t-q.start,activeDuration=Math.max(.04,q.lastActive-q.start+.02);
  const shape=duration>=.12?classifyShape(q.frames,input,activeDuration):null;
  const circle=shape?.circle&&shape.turn>=(q.continuation?5.65:5.25);
  const zigzag=shape?.zigzag&&duration>=.24;
  const finished=this.quiet>=.055,timeout=duration>=1.9;
  if(!circle&&!zigzag&&!finished&&!timeout)return null;
  this.pending=null;this.continuation=!finished;
  // An uncompleted tail is ignored, but sustained turns keep triggering whole shapes.
  if(t-this.lastTrigger<.10||duration<.07||q.peak<.18||(q.continuation&&!circle&&!zigzag))return null;
  const result=shape??classifyShape(q.frames,input,activeDuration);
  const pattern=choosePattern(result.kind,q.peak,activeDuration);
  this.lastTrigger=t;
  const gesture={t,kind:result.kind,variant:pattern.variant,patternId:pattern.id,strength:clamp(q.peak,0,1),duration:activeDuration,
   turn:result.turn,reversals:result.reversals,source:result.source,frames:q.frames};
  this.lastGesture=gesture;return gesture;
 }
}
// 2D feature trajectory rather than physical position: display the two most
// energetic axes of the same gyro/acceleration signal the classifier uses.
export function trajectoryView(frames,source){
 if(!frames?.length)return {points:[],axes:'—',source:source??'g'};
 const key=source??(Math.max(...frames.map(f=>norm(f.g)))*.24>=Math.max(...frames.map(f=>norm(f.a)))*.66?'g':'a');
 const energy=[0,1,2].map(i=>frames.reduce((s,f)=>s+f[key][i]**2,0));
 const axes=[0,1,2].sort((a,b)=>energy[b]-energy[a]).slice(0,2).sort((a,b)=>a-b);
 const max=Math.max(.001,...frames.map(f=>Math.hypot(f[key][axes[0]],f[key][axes[1]])));
 return {source:key,axes:axes.map(i=>'XYZ'[i]).join('–'),points:frames.map(f=>[f[key][axes[0]]/max,-f[key][axes[1]]/max])};
}
