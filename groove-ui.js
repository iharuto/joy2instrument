import {StrokeDetector,MOTIFS,LABELS,beatSeconds,nearestStart,makeMotif} from './groove.js';
import {clamp} from './engine.js';
const sides=['L','R'];
const noteName=m=>['C','C♯','D','E♭','E','F','F♯','G','A♭','A','B♭','B'][m%12]+(Math.floor(m/12)-1);
export function createGrooveUI($,audio,now){
  let active=false,origin=null,queue=[],history=[],beatOn=false,nextBeat=null,beatStep=0;
  const newHand=()=>({detector:new StrokeDetector(),calibration:null,octave:0,buttons:{},last:null,power:0});
  let hands={L:newHand(),R:newHand()};
  const cfg=()=>({bpm:+$('grooveBpm').value||120,root:+$('grooveKey').value||57,sensitivity:+$('grooveSensitivity').value||1,input:$('grooveInput').value||'auto',snap:!!$('grooveSync').checked});
  const group=side=>'groove-'+side;
  function clearSide(side,stopSound=true){
    queue=queue.filter(e=>e.side!==side);if(stopSound)audio.silenceGroup(group(side));
    hands[side]=newHand();$('groovePhrase'+side).textContent='—';$('groovePower'+side).value=0;$('grooveCapture'+side).textContent='準備';MOTIFS.forEach(kind=>$(side+'_'+kind).setAttribute('data-active','false'));
  }
  function reset(){
    queue=[];history=[];origin=null;nextBeat=null;beatStep=0;audio.silence();
    sides.forEach(side=>clearSide(side,false));
  }
  function activate(value){
    active=value;beatOn=false;reset();
    $('grooveBeat').textContent='ビートを開始';$('grooveBeat').setAttribute('aria-pressed','false');
    $('grooveStatus').textContent=active?'丸・直線・ジグザグを描いて、形ごとのフレーズを演奏。':'';
  }
  function trigger(side,kind,strength=.65,t=now()){
    if(!active||!MOTIFS.includes(kind))return;
    const config=cfg(),h=hands[side];
    if(origin===null)origin=t;
    const start=nearestStart(t,origin,config.bpm,config.snap);
    // A deliberate new stroke replaces this hand's unheard tail. The other
    // hand's phrase remains independent, so alternating strokes can interlock.
    queue=queue.filter(e=>e.side!==side);audio.silenceGroup(group(side),true);
    const events=makeMotif({side,kind,strength,root:config.root,bpm:config.bpm,octave:h.octave,t:start});
    queue.push(...events);queue.sort((a,b)=>a.t-b.t);
    h.last={t:start,kind,strength,notes:events.filter(e=>e.type==='note')};
    $('groovePhrase'+side).textContent=LABELS[kind]+' · '+h.last.notes.map(e=>noteName(e.midi)).join('  ');
    $('groovePower'+side).value=strength;MOTIFS.forEach(k=>$(side+'_'+k).setAttribute('data-active',String(k===kind)));
    $('grooveStatus').textContent=(side==='L'?'左 / Bass':'右 / Lead')+' — '+LABELS[kind];
    flush(t);
  }
  function setBeat(on){
    beatOn=on;queue=queue.filter(e=>e.side!=='beat');audio.silenceGroup(group('beat'));
    nextBeat=null;beatStep=0;
    $('grooveBeat').textContent=on?'ビートを停止':'ビートを開始';
    $('grooveBeat').setAttribute('aria-pressed',String(on));
  }
  function flush(t){
    if(!active)return;
    const config=cfg(),ahead=.055;
    if(beatOn){
      if(origin===null)origin=t;
      if(nextBeat===null){const beat=beatSeconds(config.bpm);nextBeat=origin+Math.ceil((t-origin-1e-7)/beat)*beat;beatStep=0;}
      const step=beatSeconds(config.bpm)/2;
      // Do not catch up a long browser suspension with a burst.
      if(t-nextBeat>step*2){const beat=beatSeconds(config.bpm);nextBeat=origin+Math.ceil((t-origin-1e-7)/beat)*beat;beatStep=0;}
      while(nextBeat<=t+ahead){
        const j=beatStep%8;
        queue.push({type:'drum',drum:j===0||j===4?'kick':j===2||j===6?'snare':'hat',
          side:'beat',t:nextBeat,velocity:j%2?.30:.64});
        nextBeat+=step;beatStep++;
      }
    }
    queue.sort((a,b)=>a.t-b.t);
    while(queue.length&&queue[0].t<=t+ahead){
      const event=queue.shift();if(event.t<t-.18)continue;
      const delay=Math.max(0,event.t-t);
      if(event.type==='note')audio.play(event,event.timbre,delay,group(event.side));
      else audio.percussion(event.drum,event.velocity,delay,group(event.side));
      history.push(event);
    }
    history=history.filter(e=>t-e.t<5);
  }
  function frame(t,samples,calibrations={}){
    if(!active)return;
    const config=cfg();
    for(const side of sides){
      const sample=samples[side],cal=calibrations[side],h=hands[side];
      if(!sample){if(h.calibration)clearSide(side);continue;}
      if(h.calibration!==cal){h.detector.reset(cal);h.calibration=cal;}
      const b=sample.buttons??{};
      if(b.higher&&!h.buttons.higher)h.octave=clamp(h.octave+1,-1,1);
      if(b.lower&&!h.buttons.lower)h.octave=clamp(h.octave-1,-1,1);
      if(b.reset&&!h.buttons.reset){clearSide(side);hands[side].calibration=cal;hands[side].detector.reset(cal);hands[side].buttons={...b};continue;}
      if(b.mute){$('grooveCapture'+side).textContent='ミュート';queue=queue.filter(e=>e.side!==side);if(!h.buttons.mute)audio.silenceGroup(group(side));h.detector.reset(cal);h.buttons={...b};continue;}
      h.buttons={...b};
      const gesture=h.detector.step({...sample,t},config);
      h.power=h.detector.power;$('groovePower'+side).value=h.power;$('grooveCapture'+side).textContent=h.detector.capturing?'動きを認識中…':h.detector.blocked?'一度静止':'準備';
      if(gesture)trigger(side,gesture.kind,gesture.strength,t);
    }
    flush(t);
  }
  for(const side of sides)for(const kind of MOTIFS)$(side+'_'+kind).onclick=()=>trigger(side,kind,.72);
  $('grooveBeat').onclick=()=>{if(active)setBeat(!beatOn);};
  $('grooveReset').onclick=()=>{setBeat(false);reset();$('grooveStatus').textContent='リセットしました。';};
  $('grooveBpm').oninput=()=>{$('grooveBpmValue').value=cfg().bpm+' BPM';origin=null;nextBeat=null;queue=[];audio.silence();};
  $('grooveSensitivity').oninput=()=>{$('grooveSensitivityValue').value=cfg().sensitivity.toFixed(1);};
  $('grooveKey').onchange=()=>{queue=[];audio.silence();};
  $('grooveInput').onchange=()=>sides.forEach(side=>clearSide(side));
  function draw(t){
    if(!active)return;
    const c=$('grooveCanvas'),w=c.clientWidth,h=c.clientHeight,dpr=window.devicePixelRatio||1;
    if(!w||!h)return;
    if(c.width!==Math.round(w*dpr)||c.height!==Math.round(h*dpr)){c.width=Math.round(w*dpr);c.height=Math.round(h*dpr);}
    const g=c.getContext('2d');g.setTransform(dpr,0,0,dpr,0,0);g.clearRect(0,0,w,h);
    const left=48,end=w-13,width=end-left,x=ts=>end+(ts-t)*width/4,beat=beatSeconds(cfg().bpm);
    g.fillStyle='#111b25';g.fillRect(0,0,w,h);
    g.strokeStyle='#344451';g.lineWidth=1;g.font='10px system-ui';g.textAlign='left';g.fillStyle='#a2b3bd';
    const anchor=origin??t;
    for(let k=Math.floor((t-4-anchor)/beat);k<=(t-anchor)/beat;k++){
      const px=x(anchor+k*beat);g.globalAlpha=k%4===0?1:.48;g.beginPath();g.moveTo(px,9);g.lineTo(px,h-10);g.stroke();
    }
    g.globalAlpha=1;
    const lanes={R:{top:8,bottom:h*.42,color:'#b6a3fe',label:'Lead',low:46,high:92},L:{top:h*.43,bottom:h*.83,color:'#64d9bd',label:'Bass',low:24,high:62},beat:{top:h*.85,bottom:h-9,color:'#ffad81',label:'Beat'}};
    for(const lane of Object.values(lanes)){g.fillStyle=lane.color;g.fillText(lane.label,8,lane.top+13);g.strokeStyle='#344451';g.beginPath();g.moveTo(left,lane.bottom);g.lineTo(end,lane.bottom);g.stroke();}
    g.save();g.beginPath();g.rect(left,0,width,h);g.clip();
    for(const e of [...history,...queue]){
      const lane=lanes[e.side];if(!lane||e.t<t-4||e.t>t+.04)continue;
      g.fillStyle=lane.color;g.globalAlpha=e.t>t?.24:.90;
      if(e.type==='note'){
        const y=lane.bottom-8-clamp((e.midi-lane.low)/(lane.high-lane.low),0,1)*(lane.bottom-lane.top-14);
        g.fillRect(x(e.t),y,Math.max(4,e.duration*width/4),5+e.velocity*4);
        const age=t-e.t;
        if(age>=0&&age<.4){
          g.strokeStyle=lane.color;g.globalAlpha=(1-age/.4)*.68;g.lineWidth=1.5;
          g.beginPath();g.arc(x(e.t),y+4,4+age*45+e.velocity*5,0,Math.PI*2);g.stroke();
        }
      }else{
        const yy=lane.bottom-9;g.beginPath();g.arc(x(e.t),yy,3+e.velocity*3,0,Math.PI*2);g.fill();
      }
    }
    g.restore();g.globalAlpha=1;
    g.strokeStyle='#f3f1ed';g.lineWidth=1.5;g.beginPath();g.moveTo(end,6);g.lineTo(end,h-6);g.stroke();
  }
  return {activate,frame,draw,trigger,clearSide};
}
