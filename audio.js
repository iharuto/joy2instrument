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
  play(note,timbre='glass',delay=0,group=null) {
    if(!this.ctx||this.ctx.state!=='running')return;
    if(note.articulation==='phrase')this.silence();
    const ctx=this.ctx,t=ctx.currentTime+0.003+Math.max(0,delay),f=440*2**((note.midi-69)/12);
    const duration=note.duration,bell=timbre==='grooveBell',lead=timbre==='grooveLead'||bell,bass=timbre==='grooveBass';
    const env=ctx.createGain();env.gain.setValueAtTime(0.0001,t);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0001,note.velocity*0.23),t+0.012);
    if(lead||bass){
      env.gain.exponentialRampToValueAtTime(Math.max(.0001,note.velocity*(bass?.20:.13)),t+.03);
      env.gain.setValueAtTime(Math.max(.0001,note.velocity*(bass?.20:.13)),t+Math.max(.032,duration*.68));
      env.gain.exponentialRampToValueAtTime(.0001,t+duration+.045);
    }else if(note.articulation==='phrase'){
      const sustain=Math.max(0.0001,note.velocity*0.14);
      env.gain.exponentialRampToValueAtTime(sustain,t+0.13);
      env.gain.setValueAtTime(sustain,t+duration-0.15);
      env.gain.exponentialRampToValueAtTime(0.0001,t+duration+0.065);
    }else env.gain.exponentialRampToValueAtTime(0.0001,t+duration+0.065);
    const filter=ctx.createBiquadFilter();filter.type='lowpass';
    filter.frequency.value=bass?310+850*note.energy:bell?3500+2800*note.energy:lead?1600+4300*note.energy:timbre==='warm'?1200+1800*note.energy:3000+4500*note.energy;
    const oscillators=[ctx.createOscillator(),ctx.createOscillator()];
    oscillators[0].type=bell?'sine':lead?'triangle':bass?'sine':timbre==='warm'?'triangle':'sine';
    oscillators[1].type=bell?'triangle':lead?'sawtooth':bass?'triangle':'sine';
    oscillators[0].frequency.value=f;oscillators[1].frequency.value=f*(bell?2.01:lead?1.003:bass?2:timbre==='glass'?2:1.002);
    for(let i=0;i<2;i++){
      const gain=ctx.createGain();gain.gain.value=i===0?1:(bell?.24:lead?.24:bass?.19:timbre==='glass'?.27:.18);
      oscillators[i].connect(gain);gain.connect(filter);
      oscillators[i].start(t);oscillators[i].stop(t+duration+0.075);
    }
    filter.connect(env);env.connect(this.master);
    // Gentle dotted-eighth filtered echo only for the Groove lead. The
    // original free-play voice and bass are not routed through this effect.
    let send=null;
    if(lead&&note.echo>0){
      if(!this.grooveEcho){
        const delay=ctx.createDelay(1),tone=ctx.createBiquadFilter(),feedback=ctx.createGain(),wet=ctx.createGain();
        tone.type='lowpass';tone.frequency.value=2400;feedback.gain.value=.21;wet.gain.value=.42;
        delay.delayTime.value=note.echo;delay.connect(tone);tone.connect(feedback);feedback.connect(delay);
        tone.connect(wet);wet.connect(this.master);
        this.grooveEcho={delay,wet};
      }
      const {delay,wet}=this.grooveEcho;delay.delayTime.setTargetAtTime(note.echo,t,.03);wet.gain.setTargetAtTime(.42,t,.02);
      send=ctx.createGain();send.gain.value=bell?.22:.16;env.connect(send);send.connect(delay);
    }
    const voice={env,oscillators,group,start:t};this.voices.add(voice);
    oscillators[0].onended=()=>{this.voices.delete(voice);env.disconnect();filter.disconnect();send?.disconnect();};
  }
  // Original procedural percussion; no recorded samples.
  percussion(kind,velocity=.6,delay=0,group=null){
    if(!this.ctx||this.ctx.state!=='running')return;
    const ctx=this.ctx,t=ctx.currentTime+.003+Math.max(0,delay),env=ctx.createGain();
    const gain=Math.max(.0001,velocity*(kind==='kick'?.43:kind==='snare'?.25:.14));
    env.gain.setValueAtTime(.0001,t);env.gain.exponentialRampToValueAtTime(gain,t+.004);
    let source,filter=null,duration;
    if(kind==='kick'){
      duration=.19;source=ctx.createOscillator();source.type='sine';
      source.frequency.setValueAtTime(124,t);source.frequency.exponentialRampToValueAtTime(48,t+.075);
    }else{
      duration=kind==='snare'?.15:.065;
      // Deterministic noise buffer, generated locally.
      if(!this.noise){
        this.noise=ctx.createBuffer(1,Math.ceil(ctx.sampleRate*.22),ctx.sampleRate);
        const data=this.noise.getChannelData(0);let seed=21937;
        for(let i=0;i<data.length;i++){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;data[i]=(seed>>>0)/2147483648-1;}
      }
      source=ctx.createBufferSource();source.buffer=this.noise;
      filter=ctx.createBiquadFilter();filter.type=kind==='snare'?'bandpass':'highpass';
      filter.frequency.value=kind==='snare'?1850:5700;filter.Q.value=.7;
    }
    env.gain.exponentialRampToValueAtTime(.0001,t+duration);
    if(filter){source.connect(filter);filter.connect(env);}else source.connect(env);
    env.connect(this.master);source.start(t);source.stop(t+duration+.015);
    const voice={env,oscillators:[source],group,start:t};this.voices.add(voice);
    source.onended=()=>{this.voices.delete(voice);source.disconnect();filter?.disconnect();env.disconnect();};
  }
  silenceGroup(group,pendingOnly=false){
    if(!this.ctx)return;
    const t=this.ctx.currentTime;
    if(group==='groove-R'&&!pendingOnly&&this.grooveEcho){this.grooveEcho.wet.gain.cancelScheduledValues(t);this.grooveEcho.wet.gain.setTargetAtTime(0,t,.02);}
    for(const v of this.voices){
      if(v.group!==group||(pendingOnly&&v.start<=t))continue;
      v.env.gain.cancelScheduledValues(t);v.env.gain.setTargetAtTime(.0001,t,.008);
      if(v.start>t)for(const source of v.oscillators)try{source.stop(t+.005);}catch{}
    }
  }
  silence(){
    if(!this.ctx)return;
    if(this.grooveEcho){const t=this.ctx.currentTime;this.grooveEcho.wet.gain.cancelScheduledValues(t);this.grooveEcho.wet.gain.setTargetAtTime(0,t,.02);}
    for(const v of this.voices){
      v.env.gain.cancelScheduledValues(this.ctx.currentTime);
      v.env.gain.setTargetAtTime(0.0001,this.ctx.currentTime,0.008);
      if(v.start>this.ctx.currentTime)for(const source of v.oscillators)try{source.stop(this.ctx.currentTime+.005);}catch{}
    }
  }
}
