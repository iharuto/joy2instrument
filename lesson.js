// A simplified, monophonic reading of the historical French folk tune
// Ah vous dirai-je, Maman (Mozart K.265 theme, Breitkopf & Härtel 1878).
// Only the public-domain underlying melody is used, not a modern arrangement.
export const NOTES=['ド','レ','ミ','ファ','ソ','ラ','シ'];
export const MIDI=[60,62,64,65,67,69,71];
export const PHRASES=[
  [0,0,4,4,5,5,4],
  [3,3,2,2,1,1,0],
  [4,4,3,3,2,2,1],
  [4,4,3,3,2,2,1],
  [0,0,4,4,5,5,4],
  [3,3,2,2,1,1,0],
];
export const SCORE=PHRASES.flatMap((p,phrase)=>p.map((degree,i)=>({degree,beats:i===6?2:1,phrase})));
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const norm=v=>Math.hypot(...v);
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
function unit(v){
  if(!Array.isArray(v)||v.length!==3||!v.every(Number.isFinite)||norm(v)<0.2)throw new Error('有効な加速度データがありません。');
  const n=norm(v);return v.map(x=>x/n);
}

// Tilt is determined from gravity projected into a player-calibrated plane.
// The endpoints can be set in any comfortable vertical plane. Yaw about
// gravity is deliberately not interpreted as pitch (it cannot be observed).
export class PitchGuide{
  constructor(){this.low=null;this.high=null;this.tangent=null;this.arc=0;this.filtered=null;this.degree=0;this.position=0;}
  setLow(v){
    this.low=unit(v);this.high=null;this.tangent=null;this.arc=0;this.filtered=null;this.degree=0;this.position=0;
  }
  setHigh(v){
    if(!this.low)throw new Error('先にドの姿勢を登録してください。');
    const high=unit(v),d=clamp(dot(this.low,high),-1,1),arc=Math.acos(d);
    if(arc<Math.PI/7||arc>Math.PI*0.83)throw new Error('ドから約45〜100°上へ傾けてから、シを登録してください。');
    this.high=high;this.arc=arc;this.tangent=unit(high.map((x,i)=>x-d*this.low[i]));
    this.filtered=high;this.degree=6;this.position=6;
  }
  get calibrated(){return !!this.tangent;}
  get angleDegrees(){return this.arc*180/Math.PI;}
  update(v){
    if(!this.calibrated)return null;
    let u;try{u=unit(v);}catch{return this.degree;}
    try{
      this.filtered=unit(this.filtered?this.filtered.map((x,i)=>0.65*x+0.35*u[i]):u);
    }catch{this.filtered=u;}
    const angle=Math.atan2(dot(this.filtered,this.tangent),dot(this.filtered,this.low));
    // Stay on the calibrated arc; arbitrary rotation outside this plane is not a pitch gesture.
    this.position=clamp(angle/this.arc*6,0,6);
    while(this.degree<6&&this.position>this.degree+0.62)this.degree++;
    while(this.degree>0&&this.position<this.degree-0.62)this.degree--;
    return this.degree;
  }
}

// A swing produces exactly one attack; the hand must slow down before the
// next swing. A refractory interval blocks jitter and BLE duplicate reports.
export class StrokeDetector{
  constructor(){this.reset();}
  reset(){this.armed=false;this.last=-Infinity;}
  update(t,speed,threshold=1.3){
    if(!Number.isFinite(t)||!Number.isFinite(speed))return false;
    if(speed<threshold*0.48)this.armed=true;
    if(this.armed&&speed>=threshold&&t-this.last>=0.18){
      this.armed=false;this.last=t;return true;
    }
    return false;
  }
}
export class Practice{
  constructor(){this.reset();}
  reset(phrase=-1){
    this.start=phrase<0?0:phrase*7;this.end=phrase<0?SCORE.length:this.start+7;
    this.index=this.start;this.misses=0;
  }
  get complete(){return this.index>=this.end;}
  get expected(){return this.complete?null:SCORE[this.index];}
  attack(degree,{assist=false,bpm=80}={}){
    if(this.complete)return null;
    const target=this.expected,selected=assist?target.degree:degree;
    if(!Number.isInteger(selected)||selected<0||selected>6)return null;
    const correct=selected===target.degree,at=this.index;
    if(correct)this.index++;else this.misses++;
    return {correct,at,selected,expected:target.degree,
      note:{midi:MIDI[selected],duration:correct?60/clamp(bpm,40,160)*target.beats*0.84:0.16,velocity:0.7,energy:0.36}};
  }
}
