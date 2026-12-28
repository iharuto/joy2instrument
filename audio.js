// Live procedural synthesis driven by the player's motion.
export class InstrumentAudio {
  async start() {
    if(!this.ctx) {
      this.ctx=new AudioContext();
      this.master=this.ctx.createGain();this.master.gain.value=0.55;
      const limiter=this.ctx.createDynamicsCompressor();
      this.master.connect(limiter);limiter.connect(this.ctx.destination);
      this.voices=new Set();
    }
    await this.ctx.resume();
  }
  volume(v){if(this.master)this.master.gain.setTargetAtTime(v,this.ctx.currentTime,0.02);}
  play(note,timbre='glass') {
    if(!this.ctx||this.ctx.state!=='running')return;
    if(note.articulation==='phrase')this.silence();
    const ctx=this.ctx,t=ctx.currentTime+0.003,f=440*2**((note.midi-69)/12);
    const duration=note.duration;
    const env=ctx.createGain();env.gain.setValueAtTime(0.0001,t);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0001,note.velocity*0.23),t+0.012);
    if(note.articulation==='phrase'){
      const sustain=Math.max(0.0001,note.velocity*0.14);
      env.gain.exponentialRampToValueAtTime(sustain,t+0.13);
      env.gain.setValueAtTime(sustain,t+duration-0.15);
      env.gain.exponentialRampToValueAtTime(0.0001,t+duration+0.065);
    }else env.gain.exponentialRampToValueAtTime(0.0001,t+duration+0.065);
    const filter=ctx.createBiquadFilter();filter.type='lowpass';
    filter.frequency.value=timbre==='warm'?1200+1800*note.energy:3000+4500*note.energy;
    const oscillators=[ctx.createOscillator(),ctx.createOscillator()];
    oscillators[0].type=timbre==='warm'?'triangle':'sine';
    oscillators[1].type='sine';
    oscillators[0].frequency.value=f;oscillators[1].frequency.value=f*(timbre==='glass'?2:1.002);
    for(let i=0;i<2;i++){
      const gain=ctx.createGain();gain.gain.value=i===0?1:(timbre==='glass'?0.27:0.18);
      oscillators[i].connect(gain);gain.connect(filter);
      oscillators[i].start(t);oscillators[i].stop(t+duration+0.075);
    }
    filter.connect(env);env.connect(this.master);
    const voice={env,oscillators};this.voices.add(voice);
    oscillators[0].onended=()=>{this.voices.delete(voice);env.disconnect();filter.disconnect();};
  }
  silence(){
    if(!this.ctx)return;
    for(const v of this.voices){
      v.env.gain.cancelScheduledValues(this.ctx.currentTime);
      v.env.gain.setTargetAtTime(0.0001,this.ctx.currentTime,0.008);
    }
  }
}
