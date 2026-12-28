// A simplified, monophonic reading of the historical French folk tune
// Ah vous dirai-je, Maman (Mozart K.265 theme, Breitkopf & Härtel 1878).
// Only the public-domain underlying melody is used, not a modern arrangement.
export const NOTES=['ド','レ','ミ','ファ','ソ','ラ','シ'];
export const MIDI=[60,62,64,65,67,69,71];
export const DIRECTION_ANGLES=[-90,-60,-30,0,30,60,90];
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
// Direction is expressed in a plane learned from two actual swings.
// The acceleration residual and signed angular velocity are combined, not
// orientation angles. Calibration absorbs the native local sensor axes.
function unit(v){
  const n=norm(v);
  if(!Array.isArray(v)||!v.every(Number.isFinite)||n<1e-6)throw new Error('動きが小さすぎます。');
  return v.map(x=>x/n);
}
export class DirectionMap{
  constructor(){this.right=null;this.up=null;}
  get calibrated(){return !!(this.right&&this.up);}
  setRight(v){this.right=unit(v);this.up=null;}
  setUp(v){
    if(!this.right)throw new Error('先に真右への振りを登録してください。');
    const u=unit(v);
    if(Math.abs(dot(u,this.right))>0.78)throw new Error('真右と区別できません。静止した状態から真上へ振り直してください。');
    this.up=u;
  }
  classify(v){
    if(!this.calibrated)return {degree:null,reason:'未登録',angle:null};
    let u;try{u=unit(v);}catch{return {degree:null,reason:'動きが小さい',angle:null};}
    // Solve in an oblique basis so calibration rays are exactly 0 and 90°.
    const c=dot(this.right,this.up),a=dot(u,this.right),b=dot(u,this.up);
    const x=(a-c*b)/(1-c*c),y=(b-c*a)/(1-c*c);
    const explained=Math.sqrt(Math.max(0,x*a+y*b));
    const angle=Math.atan2(y,x)*180/Math.PI;
    if(explained<0.50)return {degree:null,reason:'登録した平面から外れています',angle};
    // Only the right half-plane is playable. The endpoints are inclusive;
    // allow numerical roundoff, not leftward physical directions.
    if(x< -1e-9)return {degree:null,reason:'左向き · 無音',angle};
    return {degree:clamp(Math.round((angle+90)/30),0,6),angle,reason:null};
  }
}

// Detect the first coherent impulse of a swing, then require stillness before
// re-arming. A return stroke is measured separately and rejected by the map
// if it points left of the calibrated vertical axis.
export class SwingDetector{
  constructor(){this.reset();}
  reset(calibration=null){
    this.gravity=calibration?.accel?[...calibration.accel]:null;
    this.bias=calibration?.gyro?[...calibration.gyro]:[0,0,0];
    this.last=null;this.quiet=null;this.armed=false;this.capture=null;this.power=0;this.previousAccel=null;this.stableSince=null;
  }
  update(sample,threshold=0.36){
    if(!sample||!Number.isFinite(sample.t)||!sample.accel?.every(Number.isFinite)||!sample.gyro?.every(Number.isFinite))return null;
    const t=sample.t;
    if(this.last!==null&&t<=this.last)return null;
    const elapsed=this.last===null?0.02:t-this.last;
    if(elapsed>0.30){this.capture=null;this.armed=false;this.quiet=null;this.gravity=[...sample.accel];}
    const dt=clamp(elapsed,0.001,0.12);this.last=t;
    if(!this.gravity)this.gravity=[...sample.accel];
    const gyro=sample.gyro.map((x,i)=>x-this.bias[i]);
    const stable=this.previousAccel&&norm(sample.accel.map((x,i)=>x-this.previousAccel[i]))<0.05&&norm(gyro)<0.20&&Math.abs(norm(sample.accel)-1)<0.18;
    this.previousAccel=[...sample.accel];
    if(stable){if(this.stableSince===null)this.stableSince=t;}else this.stableSince=null;
    // A new stationary orientation should not look like constant acceleration.
    if(!this.capture&&this.stableSince!==null&&t-this.stableSince>=0.12)
      this.gravity=[...sample.accel];
    const acc=sample.accel.map((x,i)=>x-this.gravity[i]);
    const vector=[...acc,...gyro.map(x=>0.18*x)];
    this.power=norm(vector);
    if(this.capture){
      const p=this.capture;
      // Ignore braking/reversal within the brief capture window.
      if(this.power>=threshold*0.30&&dot(p.seed,vector)>0){
        for(let i=0;i<6;i++)p.sum[i]+=vector[i];
        p.peak=Math.max(p.peak,this.power);
      }
      if(t-p.start>=0.065){
        this.capture=null;this.armed=false;this.quiet=null;
        return {vector:unit(p.sum),power:p.peak,t};
      }
      return null;
    }
    if(this.power<threshold*0.48){
      // Update the gravity estimate only while not in an active stroke.
      const k=1-Math.exp(-dt/0.24);this.gravity=this.gravity.map((x,i)=>x+(sample.accel[i]-x)*k);
      if(this.quiet===null)this.quiet=t;
      if(t-this.quiet>=0.075)this.armed=true;
    }else{
      if(this.armed&&this.power>=threshold){
        this.capture={start:t,seed:vector,sum:[...vector],peak:this.power};
        this.armed=false;
      }
      this.quiet=null;
    }
    return null;
  }
  get phase(){return this.capture?'検出中':this.armed?'振ってください':'一度静止';}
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
