import {StrokeDetector,MOTIFS,LABELS,SYMBOLS,PATTERN_BANK,patternFor,trajectoryView,beatSeconds,nearestStart,makeMotif} from './groove.js';
import {clamp} from './engine.js';
const sides=['L','R'];
const noteName=m=>['C','C♯','D','E♭','E','F','F♯','G','A♭','A','B♭','B'][m%12]+(Math.floor(m/12)-1);
export function createGrooveUI($,audio,now){
  let active=false,origin=null,queue=[],history=[],beatOn=false,nextBeat=null,beatStep=0,riffSerial=0,recent=[];
  const newHand=()=>({detector:new StrokeDetector(),calibration:null,octave:0,buttons:{},last:null,power:0,riffs:[]});
  let hands={L:newHand(),R:newHand()};
  const cfg=()=>({bpm:+$('grooveBpm').value||120,root:+$('grooveKey').value||57,sensitivity:+$('grooveSensitivity').value||1,input:$('grooveInput').value||'auto',snap:!!$('grooveSync').checked});
  const group=side=>'groove-'+side;
  const bankId=id=>'bank_'+String(id).padStart(2,'0');
  const idLabel=id=>'#'+String(id).padStart(2,'0');
  function clearSide(side,stopSound=true){
    queue=queue.filter(e=>e.side!==side);if(stopSound)audio.silenceGroup(group(side));
    const last=hands[side].last;
    if(last)$(bankId(last.pattern.id)).setAttribute('data-'+side.toLowerCase(),'false');
    hands[side]=newHand();$('groovePhrase'+side).textContent='—';$('groovePower'+side).value=0;
    $('grooveCapture'+side).textContent='準備';$('grooveFeatures'+side).textContent='—';$('grooveLayers'+side).textContent='重なり 0';$('grooveTraceLabel'+side).textContent='IMU特徴軌跡';
    MOTIFS.forEach(kind=>$(side+'_'+kind).setAttribute('data-active','false'));
  }
  function reset(){
    queue=[];history=[];recent=[];origin=null;nextBeat=null;beatStep=0;audio.silence();$('grooveRecent').textContent='—';
    sides.forEach(side=>clearSide(side,false));
  }
  function activate(value){
    active=value;beatOn=false;reset();
    $('grooveBeat').textContent='ビートを開始';$('grooveBeat').setAttribute('aria-pressed','false');
    $('grooveStatus').textContent=active?'5つの形から50のリフ。連続して振るとフレーズが重なります。':'';
  }
  function trigger(side,kind,strength=.65,t=now(),variant=2,gesture=null){
    if(!active||!MOTIFS.includes(kind))return;
    const config=cfg(),h=hands[side],pattern=patternFor(kind,variant);
    if(origin===null)origin=t;
    const start=nearestStart(t,origin,config.bpm,config.snap);
    // Let full riffs overlap. Only extreme input bursts hit the ten-riff safety cap.
    h.riffs=h.riffs.filter(r=>r.end>start);
    if(h.riffs.length>=10){
      const oldest=h.riffs.shift();
      queue=queue.filter(e=>e.riff!==oldest.id);
    }
    const riff=++riffSerial,attenuation=1/Math.sqrt(1+h.riffs.length*.32);
    const events=makeMotif({side,kind,variant,strength,root:config.root,bpm:config.bpm,octave:h.octave,t:start})
      .map(e=>({...e,riff,velocity:e.velocity*attenuation}));
    h.riffs.push({id:riff,end:Math.max(...events.map(e=>e.t+(e.duration??.1)))+.10});
    queue.push(...events);queue.sort((a,b)=>a.t-b.t);
    if(h.last)$(bankId(h.last.pattern.id)).setAttribute('data-'+side.toLowerCase(),'false');
    h.last={t:start,kind,strength,pattern,notes:events.filter(e=>e.type==='note'&&!e.harmony)};
    $(bankId(pattern.id)).setAttribute('data-'+side.toLowerCase(),'true');
    $('groovePhrase'+side).textContent=idLabel(pattern.id)+' '+pattern.label+' · '+h.last.notes.map(e=>noteName(e.midi)).join('  ');
    $('grooveFeatures'+side).textContent=gesture?
      '認識 '+gesture.duration.toFixed(2)+'秒 / 回転 '+Math.round(gesture.turn*180/Math.PI)+'° / 反転 '+gesture.reversals+'回':
      'パッド試聴 · '+pattern.label;
    $('grooveLayers'+side).textContent='重なり '+h.riffs.length;
    $('groovePower'+side).value=strength;MOTIFS.forEach(k=>$(side+'_'+k).setAttribute('data-active',String(k===kind)));
    $('grooveStatus').textContent=(side==='L'?'左 / Bass':'右 / Lead')+' — '+idLabel(pattern.id)+' '+pattern.label;
    recent.push(side+' '+idLabel(pattern.id)+' '+SYMBOLS[kind]);recent=recent.slice(-8);
    $('grooveRecent').textContent=recent.join('  ·  ');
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
      h.riffs=h.riffs.filter(r=>r.end>t);$('grooveLayers'+side).textContent='重なり '+h.riffs.length;
      if(!sample){if(h.calibration)clearSide(side);continue;}
      if(h.calibration!==cal){h.detector.reset(cal);h.calibration=cal;}
      const b=sample.buttons??{};
      if(b.higher&&!h.buttons.higher)h.octave=clamp(h.octave+1,-1,1);
      if(b.lower&&!h.buttons.lower)h.octave=clamp(h.octave-1,-1,1);
      if(b.reset&&!h.buttons.reset){clearSide(side);hands[side].calibration=cal;hands[side].detector.reset(cal);hands[side].buttons={...b};continue;}
      if(b.mute){$('grooveCapture'+side).textContent='ミュート';h.riffs=[];queue=queue.filter(e=>e.side!==side);if(!h.buttons.mute)audio.silenceGroup(group(side));h.detector.reset(cal);h.buttons={...b};continue;}
      h.buttons={...b};
      const gesture=h.detector.step({...sample,t},config);
      h.power=h.detector.power;$('groovePower'+side).value=h.power;$('grooveCapture'+side).textContent=h.detector.capturing?'動きを認識中…':'準備';
      if(gesture)trigger(side,gesture.kind,gesture.strength,t,gesture.variant,gesture);
    }
    flush(t);
  }
  for(const side of sides)for(const kind of MOTIFS)$(side+'_'+kind).onclick=()=>{
    $('grooveBankFamily').value=kind;trigger(side,kind,.66,now(),2);
  };
  for(const p of PATTERN_BANK)$(bankId(p.id)).onclick=()=>{
    $('grooveBankFamily').value=p.kind;
    trigger($('grooveBankSide').value==='L'?'L':'R',p.kind,.24+.16*p.level,now(),p.variant);
  };
  globalThis.document?.addEventListener?.('keydown',e=>{
    if(!active||e.repeat||e.ctrlKey||e.metaKey||e.altKey||['INPUT','SELECT','TEXTAREA'].includes(e.target?.tagName))return;
    if(!/^Digit[0-9]$/.test(e.code))return;
    const n=Number(e.code.slice(-1)),variant=n===0?9:n-1,side=$('grooveBankSide').value==='L'?'L':'R';
    const kind=$('grooveBankFamily').value||'circle',p=patternFor(kind,variant);
    e.preventDefault();trigger(e.shiftKey?(side==='L'?'R':'L'):side,kind,.24+.16*p.level,now(),variant);
  });
  $('grooveBeat').onclick=()=>{if(active)setBeat(!beatOn);};
  $('grooveReset').onclick=()=>{setBeat(false);reset();$('grooveStatus').textContent='リセットしました。';};
  $('grooveBpm').oninput=()=>{$('grooveBpmValue').value=cfg().bpm+' BPM';origin=null;nextBeat=null;queue=[];sides.forEach(s=>hands[s].riffs=[]);audio.silence();};
  $('grooveSensitivity').oninput=()=>{$('grooveSensitivityValue').value=cfg().sensitivity.toFixed(1);};
  $('grooveKey').onchange=()=>{queue=[];sides.forEach(s=>hands[s].riffs=[]);audio.silence();};
  $('grooveInput').onchange=()=>sides.forEach(side=>clearSide(side));
  function drawGesture(side,t){
    const h=hands[side],c=$('grooveTrace'+side),w=c.clientWidth,height=c.clientHeight,dpr=window.devicePixelRatio||1;
    if(!w||!height)return;
    if(c.width!==Math.round(w*dpr)||c.height!==Math.round(height*dpr)){c.width=Math.round(w*dpr);c.height=Math.round(height*dpr);}
    const g=c.getContext('2d');g.setTransform(dpr,0,0,dpr,0,0);g.clearRect(0,0,w,height);
    const color=side==='L'?'#64d9bd':'#b6a3fe',cx=w/2,cy=height/2,r=Math.min(w,height)*.39;
    const detector=h.detector,view=trajectoryView(detector.frames,detector.capturing?undefined:detector.lastGesture?.source);
    $('grooveTraceLabel'+side).textContent=view.points.length?(view.source==='g'?'ジャイロ ':'加速度 ')+view.axes+' · 特徴軌跡':'IMU特徴軌跡';
    g.strokeStyle='#344451';g.lineWidth=1;g.beginPath();g.moveTo(cx-r,cy);g.lineTo(cx+r,cy);g.moveTo(cx,cy-r);g.lineTo(cx,cy+r);g.stroke();
    g.beginPath();g.arc(cx,cy,r,0,2*Math.PI);g.stroke();
    if(view.points.length<2)return;
    for(let i=1;i<view.points.length;i++){
      const a=view.points[i-1],b=view.points[i];g.globalAlpha=.25+.75*i/view.points.length;g.strokeStyle=color;g.lineWidth=2.3;
      g.beginPath();g.moveTo(cx+a[0]*r,cy+a[1]*r);g.lineTo(cx+b[0]*r,cy+b[1]*r);g.stroke();
    }
    g.globalAlpha=1;g.fillStyle=color;
    const end=view.points.at(-1),begin=view.points[0];
    g.beginPath();g.arc(cx+begin[0]*r,cy+begin[1]*r,3,0,2*Math.PI);g.fill();
    g.beginPath();g.arc(cx+end[0]*r,cy+end[1]*r,5,0,2*Math.PI);g.fill();
  }
  function draw(t){
    if(!active)return;
    sides.forEach(side=>drawGesture(side,t));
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
