// Deterministic, stateful gesture-to-note model. No sample songs or random generator.
export const SCALES = {
  pentatonic:[0,2,4,7,9],
  minor:[0,2,3,5,7,8,10],
  major:[0,2,4,5,7,9,11],
  dorian:[0,2,3,5,7,9,10],
  chromatic:[0,1,2,3,4,5,6,7,8,9,10,11],
};
export const clamp = (x,a,b) => Math.max(a,Math.min(b,x));
const norm = v => Math.hypot(...v);
const dot = (a,b) => a.reduce((sum,x,i)=>sum+x*b[i],0);
const lerp = (a,b,k) => a+(b-a)*k;
const smooth = (dt,tau) => 1-Math.exp(-dt/tau);
const neutral={gyro:[0,0,0],accel:[0,0,1]};
const validMotion=x=>x && Array.isArray(x.accel)&&Array.isArray(x.gyro)&&x.accel.length===3&&x.gyro.length===3&&[...x.accel,...x.gyro].every(Number.isFinite);
const axis = {x:[1,0,0],y:[0,1,0],z:[0,0,1],mixed:[0.82,0.48,0.31]};

export function degreeToMidi(degree,root,scale) {
  const n = scale.length;
  return root + Math.floor(degree/n)*12 + scale[((degree%n)+n)%n];
}
export class GestureEngine {
  constructor(config={}) {
    this.config = {root:60,scale:'pentatonic',sensitivity:1,axis:'mixed',articulation:'phrase',minGap:0.46,...config};
    this.reset();
  }
  reset(calibration=neutral) {
    this.calibration = calibration;
    this.filters = {};
    this.energy = 0; this.drive = 0; this.pitch = 0; this.velocity = 0;
    this.phase = 0; this.degree = 0; this.last = null;
    this.register = 0; this.previousButtons = {};
    this.active = false; this.lastMidi = null;
    this.attackAge=Infinity;this.stableMidi=null;this.stableAge=0;
    this.peakEnergy=0;this.accentTrough=null;
    this.strongDirection=0;this.pendingTurn=false;this.pendingStart=false;
  }
  setHandCalibration(side,calibration) {
    if(this.calibration.gyro) this.calibration={};
    this.calibration={...this.calibration,[side]:calibration};
    delete this.filters[side];
  }
  removeHand(side) {
    if(!this.calibration.gyro) {
      this.calibration={...this.calibration};delete this.calibration[side];
    }
    delete this.filters[side];
  }
  motionFeatures(side,sample,dt) {
    const c=this.calibration.gyro?this.calibration:(this.calibration[side]??neutral);
    const f=this.filters[side]??={gravity:[...c.accel],gyro:[0,0,0]};
    const corrected=sample.gyro.map((v,i)=>v-c.gyro[i]);
    f.gyro=f.gyro.map((v,i)=>lerp(v,corrected[i],smooth(dt,0.055)));
    f.gravity=f.gravity.map((v,i)=>lerp(v,sample.accel[i],smooth(dt,0.48)));
    const linear=sample.accel.map((v,i)=>v-f.gravity[i]);
    const a=axis[this.config.axis]??axis.mixed,s=this.config.sensitivity;
    return {
      power:clamp(s*(0.20*norm(f.gyro)+0.65*norm(linear))-0.055,0,1),
      direction:Math.tanh(s*(0.50*dot(f.gyro,a)+0.44*dot(linear,a)))
    };
  }
  step(sample) {
    if(!Number.isFinite(sample.t))return null;
    // v1 single-stream recordings are supported. v2 uses a keyed set of hands.
    if(!sample.hands&&!validMotion(sample))return null;
    const hands=Object.entries(sample.hands??{single:sample}).filter(([,x])=>validMotion(x));
    const elapsed=this.last===null?0.02:sample.t-this.last;
    if(elapsed<0) return null;
    this.last=sample.t;
    // Clamp long gaps: no burst of retroactive notes after connection interruptions.
    const dt=clamp(elapsed,0,0.08);
    const b=Object.fromEntries(['reset','mute','higher','lower'].map(k=>[k,!!sample.buttons?.[k]||hands.some(([,x])=>!!x.buttons?.[k])]));
    if(b.reset&&!this.previousButtons.reset) {
      const cal=this.calibration; this.reset(cal); this.last=sample.t;
    }
    if(b.higher&&!this.previousButtons.higher) this.register=clamp(this.register+12,-24,24);
    if(b.lower&&!this.previousButtons.lower) this.register=clamp(this.register-12,-24,24);
    this.previousButtons={...b};
    const features=hands.map(([side,x])=>this.motionFeatures(side,x,dt));
    // Non-cancelling energy, signed direction. A stationary second hand does
    // not dilute the first; opposed gestures retain energy but cancel direction.
    const power=1-features.reduce((v,f)=>v*(1-f.power),1);
    const directed=clamp(features.reduce((v,f)=>v+f.direction,0),-1,1);
    this.energy=lerp(this.energy,power,smooth(dt,0.12));
    this.drive=lerp(this.drive,directed,smooth(dt,0.08));
    // Damped, bounded continuous pitch state, driven by motion and energy.
    this.velocity+=dt*(18*this.drive*(0.35+this.energy)-4.8*this.velocity-0.55*this.pitch);
    this.pitch=clamp(this.pitch+dt*6*this.velocity,-13,13);
    const scale=SCALES[this.config.scale]??SCALES.pentatonic;
    // Hysteresis reduces boundary chatter; discretization is unavoidable for notes.
    while(this.pitch>this.degree+0.64) this.degree++;
    while(this.pitch<this.degree-0.64) this.degree--;
    const degree=this.degree;
    const midi=clamp(degreeToMidi(degree,this.config.root+this.register,scale),36,96);
    // Schmitt trigger for movement, shared by both articulation modes.
    const was=this.active;
    this.active=hands.length>0&&!b.mute&&(this.active?this.energy>0.045:this.energy>0.085);
    if(this.config.articulation!=='pulse')return this.phraseAttack(sample.t,dt,was,midi,degree);
    if(!this.active) {this.phase=0;return null;}
    const rate=1.4+8.5*this.energy;
    this.phase+=rate*dt;
    if(!was||this.phase>=1){
      this.phase=was?this.phase%1:0;
      this.lastMidi=midi;
      return {t:sample.t,midi,degree,velocity:clamp(0.22+0.62*this.energy+0.13*Math.abs(this.drive),0.1,0.97),
        duration:clamp((0.65+0.25*(1-this.energy))/rate,0.055,0.45),
        energy:this.energy,drive:this.drive};
    }
    return null;
  }
  phraseAttack(t,dt,was,midi,degree){
    const gap=clamp(this.config.minGap||0.46,0.25,1);
    this.attackAge+=dt;
    // This meter indicates readiness, not an oscillator that generates notes.
    this.phase=Math.min(1,this.attackAge/gap);
    if(!this.active){
      this.pendingStart=false;this.pendingTurn=false;this.strongDirection=0;
      this.peakEnergy=0;this.accentTrough=null;this.stableMidi=null;this.stableAge=0;
      return null;
    }
    if(!was)this.pendingStart=true;
    if(midi===this.stableMidi)this.stableAge+=dt;
    else{this.stableMidi=midi;this.stableAge=0;}
    // A direction change must cross a dead zone; small sensor noise cannot reattack.
    const direction=this.drive>0.24?1:this.drive< -0.24?-1:0;
    if(direction){
      if(this.strongDirection&&this.strongDirection!==direction)this.pendingTurn=true;
      this.strongDirection=direction;
    }
    // Accent: a noticeable dip followed by a rise, not just high steady energy.
    this.peakEnergy=Math.max(this.peakEnergy,this.energy);
    if(this.peakEnergy-this.energy>0.13||this.accentTrough!==null)
      this.accentTrough=Math.min(this.accentTrough??this.energy,this.energy);
    const accent=this.accentTrough!==null&&this.energy>=0.30&&this.energy-this.accentTrough>=0.18;
    // Let a new pitch settle before playing it: do not fire on every scale boundary.
    const settled=this.lastMidi!==null&&midi!==this.lastMidi&&this.stableAge>=0.14&&this.energy>0.12;
    if(this.attackAge+1e-9<gap)return null;
    const reason=this.pendingStart?'onset':this.pendingTurn?'turn':accent?'accent':settled?'settled':null;
    if(!reason)return null;
    this.lastMidi=midi;this.attackAge=0;this.phase=0;this.pendingStart=false;this.pendingTurn=false;
    if(reason!=='settled'){this.peakEnergy=this.energy;this.accentTrough=null;}
    return {t,midi,degree,reason,articulation:'phrase',
      velocity:clamp(0.22+0.62*this.energy+0.13*Math.abs(this.drive),0.1,0.97),
      duration:clamp(1.45-0.65*this.energy-0.20*Math.abs(this.drive),0.60,1.45),
      energy:this.energy,drive:this.drive};
  }
  get state(){return {pitch:this.pitch,energy:this.energy,drive:this.drive,phase:this.phase,
    degree:this.degree,register:this.register,active:this.active,lastMidi:this.lastMidi};}
}

export function meanCalibration(samples) {
  if(!samples.length) throw new Error('No calibration samples');
  return Object.fromEntries(['gyro','accel'].map(k=>[k,[0,1,2].map(i=>
    samples.reduce((sum,v)=>sum+v[k][i],0)/samples.length)]));
}
export function replay(recording){
  // Old recordings used the energy-driven clock; preserve their semantics.
  const config={...recording.config};
  if(!config.articulation&&recording.version!==undefined&&recording.version<3)config.articulation='pulse';
  const e=new GestureEngine(config);
  e.reset(recording.calibration);
  return recording.samples.map(x=>e.step(x)).filter(Boolean);
}
