import {JoyCon} from './joycon.js';
import {GestureEngine,meanCalibration,clamp,degreeToMidi,SCALES,replay} from './engine.js';
import {InstrumentAudio} from './audio.js';
import {PitchGuide,StrokeDetector,Practice,NOTES,SCORE} from './lesson.js';
const $=id=>document.getElementById(id);
const engine=new GestureEngine(), audio=new InstrumentAudio();
const configIds=['root','scale','sensitivity','axis'];
const readConfig=()=>({root:+$('root').value,scale:$('scale').value,sensitivity:+$('sensitivity').value,axis:$('axis').value});
const sides=['L','R'];
const newSlot=()=>({controller:null,state:'idle',latest:null,calibration:null,calibrating:null,packets:[],trace:[]});
const slots={L:newSlot(),R:newSlot()};
const now=()=>performance.now()/1000;
const sideName=side=>side==='L'?'左':'右';
const neutral={gyro:[0,0,0],accel:[0,0,1]};
let demo=false,drag=null,demoMotion=[0,0],notes=[],curve=[],recording=null,recordingNow=false,replaying=false,replayToken=0,recordStart=null,playhead=now(),replayTraces={L:[],R:[]};
let page='free';
const lesson=new Practice(),pitchGuide=new PitchGuide(),stroke=new StrokeDetector();
let chosenPitch=0,lastAttack=-Infinity,previousLessonButtons={},scoreKey='';
const say=t=>$('message').textContent=t;
const messageError=e=>say(e?.message??String(e));
const connected=()=>sides.filter(s=>slots[s].controller);
const ready=()=>sides.filter(s=>slots[s].state==='ready');
const busy=()=>sides.some(s=>slots[s].state==='connecting');
const canPlay=()=>demo||ready().length>0;
const calibrations=()=>demo?{D:neutral}:Object.fromEntries(ready().map(s=>[s,slots[s].calibration]));
const continuousMidi=e=>{const d=Math.floor(e.pitch),r=e.config.root+e.register,s=SCALES[e.config.scale];return degreeToMidi(d,r,s)+(e.pitch-d)*(degreeToMidi(d+1,r,s)-degreeToMidi(d,r,s));};
const noteLabel=n=>['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][n%12]+(Math.floor(n/12)-1);
function refresh(){
  const locked=recordingNow||replaying;
  $('pagePractice').disabled=locked;
  $('setDo').disabled=!slots.R.latest||slots.R.state!=='ready';
  $('setSi').disabled=!slots.R.latest||slots.R.state!=='ready'||!pitchGuide.low;
  for(const side of sides){
    const s=slots[side];const stateText={idle:'未接続',connecting:'接続中…',waiting:'IMU受信待ち',calibrating:'1秒静止',ready:'演奏可能'};
    $('status'+side).textContent=stateText[s.state]??s.state;
    $('connect'+side).disabled=!!s.controller||busy()||demo||locked;
    $('connect'+side).textContent=s.controller?(s.state==='connecting'?'接続中…':'接続済み'):sideName(side)+'を接続';
    $('disconnect'+side).disabled=!s.controller||s.state==='connecting'||replaying;
    $('calibrate'+side).disabled=!s.controller||!s.latest||s.state==='calibrating'||s.state==='connecting'||locked;
  }
  $('status').textContent=demo?'仮想モーション':ready().length===2?'両手で演奏可能':ready().length===1?sideName(ready()[0])+'手で演奏可能':connected().length?'準備中':'未接続';
  $('record').disabled=(!canPlay()||busy()||sides.some(s=>slots[s].state==='calibrating'||slots[s].state==='waiting')||replaying)&&!recordingNow;
  $('replay').disabled=!recording?.samples.length||recordingNow||busy()||sides.some(s=>slots[s].state==='calibrating');
  $('replay').textContent=replaying?'再演停止':'再演';
  $('export').disabled=!recording?.samples.length||recordingNow;
  $('demo').disabled=connected().length>0||locked;
  $('demo').textContent=demo?'デモ終了':'デモ開始';
  for(const id of [...configIds,'timbre','reset'])$(id).disabled=locked;
}
function resetDisplay(){notes=[];curve=[];$('note').textContent='—';}
function resetEngine(){engine.config=readConfig();engine.reset(calibrations());audio.silence();resetDisplay();}
function addNote(note,timbre=$('timbre').value){
  audio.play(note,timbre);notes.push(note);$('note').textContent=noteLabel(note.midi);
}
function consume(sample){
  if(recordingNow){
    if(recordStart===null)recordStart=sample.t;
    if(recording.samples.length>=48000){stopRecording();say('記録上限に到達しました。');}
    else recording.samples.push({...sample,t:sample.t-recordStart,hands:Object.fromEntries(Object.entries(sample.hands).map(([k,v])=>[k,{...v,t:v.t-recordStart}]))});
  }
  const note=engine.step(sample);
  curve.push({t:sample.t,midi:continuousMidi(engine)});
  curve=curve.filter(x=>sample.t-x.t<=8.2);
  if(note){addNote(note);if(recordingNow)recording.notes.push({...note,t:sample.t-recordStart});}
  if(Object.values(sample.hands).some(s=>s.buttons?.mute)||!Object.keys(sample.hands).length)audio.silence();
}
function beginCalibration(side){
  const s=slots[side];s.calibration=null;s.calibrating=[];s.state='calibrating';
  engine.removeHand(side);say(sideName(side)+'のJoy-Con 2を1秒間静止してください。');refresh();
}
function ingest(side,sample){
  const s=slots[side];s.latest=sample;s.packets.push(sample.t);s.packets=s.packets.filter(t=>sample.t-t<2);
  s.trace.push(sample);s.trace=s.trace.filter(x=>sample.t-x.t<3.2);
  if(s.state==='waiting')beginCalibration(side);
  if(s.state==='connecting')return;
  if(s.state==='calibrating'){
    s.calibrating.push(sample);
    if(s.calibrating.length>=5&&sample.t-s.calibrating[0].t>=1){
      const peak=Math.max(...s.calibrating.map(x=>Math.hypot(...x.gyro)));
      s.calibration=meanCalibration(s.calibrating);s.calibrating=null;s.state='ready';
      engine.setHandCalibration(side,s.calibration);
      say(peak>1.2?sideName(side)+'の校正時に動きが検出されました。「再校正」でやり直せます。':ready().length===2?'両手とも演奏できます。左右の動きが一つの旋律に反映されます。':sideName(side)+'の準備完了。もう片方も接続できます。');
      refresh();
    }
  }
}
function disconnect(side){
  if(recordingNow){stopRecording();say('接続変更により記録を停止しました。');}
  if(replaying)cancelReplay();
  const old=slots[side].controller;slots[side]=newSlot();engine.removeHand(side);
  old?.disconnect();
  if(side==='R'){pitchGuide.low=null;pitchGuide.high=null;pitchGuide.tangent=null;chosenPitch=0;renderLesson();}
  if(side==='L')stroke.reset();
  if(!canPlay()){audio.silence();engine.reset(calibrations());}
  say(sideName(side)+'を切断しました。'+(ready().length?'もう片方で演奏できます。':''));
  refresh();
}
async function connect(side){
  if(busy()||demo||slots[side].controller||recordingNow||replaying)return;
  const s=newSlot();slots[side]=s;s.state='connecting';
  const c=new JoyCon(side,sample=>{if(slots[side].controller===c)ingest(side,sample);},state=>{
    if(slots[side].controller!==c)return;
    if(state==='disconnected'){disconnect(side);return;}
    if(state.startsWith('short report'))say(sideName(side)+': '+state+'。IMU通知を確認してください。');
  });
  s.controller=c;refresh();
  try{
    await c.connect();
    if(slots[side]===s){s.state='waiting';say(sideName(side)+'のIMUデータを待っています…');refresh();}
  }catch(e){
    if(slots[side]===s)disconnect(side);
    messageError(e);
  }
}
for(const side of sides){
  $('connect'+side).onclick=()=>connect(side);
  $('disconnect'+side).onclick=()=>disconnect(side);
  $('calibrate'+side).onclick=()=>beginCalibration(side);
}
$('audio').onclick=async()=>{try{await audio.start();audio.volume(+$('volume').value);$('audio').textContent='音声 ON';$('audio').disabled=true;}catch(e){messageError(e);}};
$('reset').onclick=()=>{resetEngine();say('同じ初期状態から演奏できます。');};
for(const id of configIds)$(id).oninput=()=>{engine.config=readConfig();$('sensitivityValue').value=(+$('sensitivity').value).toFixed(1);};
$('volume').oninput=()=>audio.volume(+$('volume').value);
$('demo').onclick=()=>{
  if(connected().length||recordingNow||replaying)return;
  demo=!demo;drag=null;demoMotion=[0,0];resetEngine();
  say(demo?'ドラッグして動きを入力。音声ボタンを押してから試してください。':'Joy-Con 2を接続して演奏できます。');refresh();
};
$('pad').onpointerdown=e=>{if(!demo||replaying)return;$('pad').setPointerCapture(e.pointerId);drag={x:e.clientX,y:e.clientY,t:now()};$('cursor').style.display='block';};
$('pad').onpointermove=e=>{
  if(!drag||!demo||replaying)return;
  const t=now(),dt=clamp(t-drag.t,0.01,0.1),r=$('pad').getBoundingClientRect();
  demoMotion=[clamp(-(e.clientY-drag.y)/dt/125,-6,6),clamp((e.clientX-drag.x)/dt/125,-6,6)];
  drag={x:e.clientX,y:e.clientY,t};
  $('cursor').style.left=clamp((e.clientX-r.left)/r.width*100,0,100)+'%';
  $('cursor').style.top=clamp((e.clientY-r.top)/r.height*100,0,100)+'%';
};
const endDrag=()=>{drag=null;$('cursor').style.display='none';};
$('pad').onpointerup=endDrag;$('pad').onpointercancel=endDrag;$('pad').onlostpointercapture=endDrag;
// Read both independent BLE streams on one clock: no doubled integration rate.
// Drop a hand when its last report is over 250 ms old.
setInterval(()=>{
  if(replaying||!canPlay())return;
  const t=now(),hands={};
  if(demo){
    demoMotion=demoMotion.map(v=>v*0.78);const [x,y]=demoMotion;
    hands.D={t,gyro:[x,y,0.35*(x-y)],accel:[0.15*x,0.15*y,1],buttons:{}};
  }else{
    for(const side of ready()){
      const sample=slots[side].latest;
      if(sample&&t-sample.t<0.25)hands[side]=sample;
    }
  }
  if(page==='practice') lessonFrame({t,hands});
  else consume({t,hands});
},20);
function stopRecording(){recordingNow=false;$('record').textContent='記録開始';$('recordStatus').textContent=recording.samples.length+' frames / '+recording.notes.length+' notes';refresh();}
$('record').onclick=()=>{
  if(recordingNow){stopRecording();return;}
  if(!canPlay())return;
  resetEngine();recordStart=null;recording={version:2,config:{...engine.config},calibration:structuredClone(calibrations()),timbre:$('timbre').value,samples:[],notes:[]};
  recordingNow=true;$('record').textContent='記録停止';$('recordStatus').textContent='記録中…';refresh();
};
function cancelReplay(){replayToken++;replaying=false;audio.silence();resetEngine();refresh();}
$('replay').onclick=async()=>{
  if(replaying){cancelReplay();$('recordStatus').textContent='再演停止';return;}
  if(!recording?.samples.length||recordingNow)return;
  const rec=recording,expected=replay(rec),actual=rec.notes;
  const identical=actual.length===expected.length&&expected.every((n,i)=>n.midi===actual[i].midi&&Math.abs(n.t-actual[i].t)<1e-5&&Math.abs(n.velocity-actual[i].velocity)<1e-6);
  replaying=true;const token=++replayToken;resetDisplay();replayTraces={L:[],R:[]};audio.silence();refresh();
  const start=now(),e=new GestureEngine(rec.config);e.reset(rec.calibration);
  $('recordStatus').textContent='再演中: '+(identical?'同一の音符列を確認':'音符列に差があります');
  for(const sample of rec.samples){
    const delay=(start+sample.t-now())*1000;
    if(delay>0)await new Promise(r=>setTimeout(r,delay));
    if(token!==replayToken)return;
    const n=e.step(sample);playhead=start+sample.t;
    curve.push({t:playhead,midi:continuousMidi(e)});
    if(n)addNote({...n,t:playhead},rec.timbre);
    curve=curve.filter(x=>playhead-x.t<=8.2);
    for(const side of sides){
      const p=sample.hands?.[side];if(p)replayTraces[side].push({...p,t:playhead});
      replayTraces[side]=replayTraces[side].filter(x=>playhead-x.t<3.2);
    }
    updateMeters(e.state);
  }
  if(token!==replayToken)return;
  replaying=false;engine.reset(calibrations());
  $('recordStatus').textContent='再演完了: '+expected.length+' notes / '+(identical?'一致':'差あり');refresh();
};
$('export').onclick=()=>{
  if(!recording)return;
  const u=URL.createObjectURL(new Blob([JSON.stringify(recording,null,2)],{type:'application/json'}));
  const a=document.createElement('a');a.href=u;a.download='joy2-recording.json';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);
};
function fitCanvas(id){
  const c=$(id),w=c.clientWidth,h=c.clientHeight,dpr=devicePixelRatio||1;
  if(c.width!==Math.round(w*dpr)||c.height!==Math.round(h*dpr)){c.width=Math.round(w*dpr);c.height=Math.round(h*dpr);}
  const g=c.getContext('2d');g.setTransform(dpr,0,0,dpr,0,0);g.clearRect(0,0,w,h);return {g,w,h};
}
function drawRoll(t){
  const {g,w,h}=fitCanvas('roll'),left=44,ww=w-left-8,lo=36,hi=96,sy=(h-24)/(hi-lo);
  const y=n=>h-12-(n-lo)*sy,x=time=>left+(time-t+8)/8*ww;
  g.font='10px system-ui';g.fillStyle='#91a5b1';g.strokeStyle='#263843';g.lineWidth=1;
  for(let n=lo;n<=hi;n+=3){g.beginPath();g.moveTo(left,y(n));g.lineTo(w-4,y(n));g.stroke();if(n%12===0)g.fillText(noteLabel(n),8,y(n)+3);}
  for(let j=0;j<=8;j++){g.beginPath();g.moveTo(left+j*ww/8,6);g.lineTo(left+j*ww/8,h-6);g.stroke();}
  g.save();g.beginPath();g.rect(left,0,w-left,h);g.clip();
  g.strokeStyle='#afa3fa';g.beginPath();curve.filter(p=>t-p.t<=8).forEach((p,i)=>i?g.lineTo(x(p.t),y(p.midi)):g.moveTo(x(p.t),y(p.midi)));g.stroke();
  g.fillStyle='#67d8c0';notes=notes.filter(n=>t-n.t<=8.5);
  for(const n of notes)g.fillRect(x(n.t),y(n.midi)-2,Math.max(3,n.duration/8*ww),4);
  g.restore();
}
function drawTrace(side,t){
  const {g,w,h}=fitCanvas('trace'+side),colors=['#67d8c0','#afa3fa','#f6ac71'];
  const trace=replaying?replayTraces[side]:slots[side].trace;
  g.strokeStyle='#344650';g.beginPath();g.moveTo(0,h/2);g.lineTo(w,h/2);g.stroke();
  for(let i=0;i<3;i++){g.strokeStyle=colors[i];g.beginPath();trace.filter(p=>t-p.t<=3).forEach((p,j)=>{
    const x=(p.t-t+3)/3*w,y=h/2-clamp(p.gyro[i]/8,-1,1)*(h/2-6);j?g.lineTo(x,y):g.moveTo(x,y);
  });g.stroke();}
}
function updateMeters(s){$('energy').value=s.energy;$('drive').value=s.drive+1;$('phase').value=s.phase;}
function render(){
  const t=replaying?playhead:now();if(page==='free'){drawRoll(t);if(!replaying)updateMeters(engine.state);}
  for(const side of sides){
    const s=slots[side],latest=replaying?replayTraces[side].at(-1):s.latest;
    drawTrace(side,t);
    if(latest){
      $('axes'+side).textContent='GYRO  '+latest.gyro.map(x=>x.toFixed(2)).join('   ')+'\nACCEL '+latest.accel.map(x=>x.toFixed(2)).join('   ');
      const span=s.packets.at(-1)-s.packets[0];
      const hz=span>0&&now()-s.packets.at(-1)<0.4?((s.packets.length-1)/span).toFixed(0)+' Hz':'— Hz';
      $('raw'+side).textContent='IMU: '+(replaying?'再演':hz)+' · '+(latest.length??'—')+' bytes'+(!replaying&&s.state==='ready'&&now()-latest.t>=0.25?' · 信号なし':'');
    }else{$('axes'+side).textContent='—';$('raw'+side).textContent='IMU: —';}
  }
  requestAnimationFrame(render);
}

// Page 2 shares the same BLE connection slots and audio context.
function feedback(text){
  $('lessonFeedback').textContent=text;
}
function renderLesson(){
  const e=lesson.expected;
  $('lessonProgress').textContent=(lesson.index-lesson.start)+' / '+(lesson.end-lesson.start);
  $('scoreTarget').textContent=e?NOTES[e.degree]+' · '+e.beats+'拍':'クリア！';
  $('currentPitch').textContent=NOTES[chosenPitch];
  $('pitchCalibration').textContent=pitchGuide.calibrated?'登録済み ('+Math.round(pitchGuide.angleDegrees)+'°)':pitchGuide.low?'シを登録してください':'未登録';
  const pos=pitchGuide.calibrated?pitchGuide.position:chosenPitch;
  $('pitchMarker').style.left=clamp(pos/6*100,0,100)+'%';
  for(let i=0;i<7;i++)$('pitch'+i).setAttribute('aria-pressed',String(i===chosenPitch));
  const key=[lesson.index,lesson.start,lesson.end,pitchGuide.calibrated?Math.round(pitchGuide.angleDegrees):60].join(':');
  if(key!==scoreKey){
    scoreKey=key;let html='';
    const range=pitchGuide.calibrated?pitchGuide.angleDegrees:60;
    for(let j=0;j<SCORE.length;j+=7){
      html+='<div class="scorePhrase">';
      for(let i=j;i<j+7;i++){
        const n=SCORE[i],outside=i<lesson.start||i>=lesson.end,current=i===lesson.index&&!lesson.complete;
        const done=i>=lesson.start&&i<lesson.index&&i<lesson.end;
        html+='<div class="scoreCell'+(outside?' outside':'')+(current?' current':'')+(done?' played':'')+'"'+(current?' aria-current="step"':'')+'><div class="pitchIcon" aria-hidden="true" style="--angle:'+(-n.degree*range/6)+'deg"></div><strong>'+NOTES[n.degree]+'</strong><span class="beat">+'+Math.round(n.degree*range/6)+'°</span><span class="pulse">'+n.beats+'拍'+(done?' ✓':'')+'</span></div>';
      }
      html+='</div>';
    }
    $('gestureScore').innerHTML=html;
  }
}
function showPage(next){
  if(recordingNow||replaying||page===next)return;
  page=next;audio.silence();stroke.reset();previousLessonButtons={};lastAttack=-Infinity;
  if(page==='free')resetEngine();
  document.querySelector?.('main')?.classList.toggle('practiceActive',page==='practice');
  $('freePage').hidden=page!=='free';$('practicePage').hidden=page!=='practice';
  $('pageFree').setAttribute('aria-current',page==='free'?'page':'false');
  $('pagePractice').setAttribute('aria-current',page==='practice'?'page':'false');
  renderLesson();refresh();
}
$('pageFree').onclick=()=>showPage('free');$('pagePractice').onclick=()=>showPage('practice');
function poseVector(){
  const s=slots.R,latest=s.latest;
  if(!latest||s.state!=='ready'||now()-latest.t>=0.25)throw new Error('右Joy-Con 2を接続し、静止してください。');
  const stable=s.trace.filter(p=>latest.t-p.t<0.22);
  const bias=s.calibration?.gyro??[0,0,0];
  if(!stable.length||stable.some(p=>Math.hypot(...p.gyro.map((x,i)=>x-bias[i]))>1.0))throw new Error('右手を少し静止してから姿勢を登録してください。');
  return meanCalibration(stable).accel;
}
function capturePose(which){
  try{
    const vector=poseVector();
    if(which==='low'){pitchGuide.setLow(vector);chosenPitch=0;feedback('ドを登録しました。右Joy-Conを縦方向に傾け、シの姿勢を登録してください。');}
    else{pitchGuide.setHigh(vector);chosenPitch=6;feedback('登録完了！右手をドまで戻し、左手を振ってみましょう。');}
  }catch(e){feedback(e.message);}
  refresh();renderLesson();
}
$('setDo').onclick=()=>capturePose('low');$('setSi').onclick=()=>capturePose('high');
function attackLesson(){
  if(page!=='practice'||lesson.complete)return;
  const t=now();if(t-lastAttack<0.12)return;
  const assist=$('lessonMode').value==='rhythm';
  const result=lesson.attack(chosenPitch,{assist,bpm:+$('lessonBpm').value||80});
  if(!result)return;
  lastAttack=t;audio.silence();audio.play(result.note,$('timbre').value);
  feedback(result.correct?(lesson.complete?'クリア！ 間違えた音: '+lesson.misses+'回。':'正解：'+NOTES[result.selected]+'。次は '+NOTES[lesson.expected.degree]+'。'):'今の音は '+NOTES[result.selected]+'。右手を '+NOTES[result.expected]+' に合わせてもう一度。');
  renderLesson();
}
$('lessonStrike').onclick=attackLesson;
for(let i=0;i<7;i++)$('pitch'+i).onclick=()=>{chosenPitch=i;renderLesson();};
function resetLesson(){
  const phrase=Number($('lessonPhrase').value);lesson.reset(Number.isInteger(phrase)&&phrase>=0&&phrase<6?phrase:-1);lastAttack=-Infinity;stroke.reset();audio.silence();feedback('最初の音 '+NOTES[lesson.expected.degree]+' から始めましょう。');renderLesson();
}
$('lessonReset').onclick=resetLesson;$('lessonPhrase').onchange=resetLesson;
$('lessonMode').onchange=()=>feedback($('lessonMode').value==='rhythm'?'音高補助中：左手の振りだけで譜面通りに進みます。':'両手で演奏：右手で狙った音高を選び、左手を振りましょう。');
$('lessonBpm').oninput=()=>$('lessonBpmLabel').value=$('lessonBpm').value+' BPM';
$('strikeThreshold').oninput=()=>$('strikeValue').value=(+$('strikeThreshold').value).toFixed(1)+' rad/s';
document.addEventListener?.('keydown',e=>{
  if(page!=='practice'||e.repeat||['INPUT','SELECT','TEXTAREA','BUTTON'].includes(e.target?.tagName))return;
  if(/^[1-7]$/.test(e.key)){chosenPitch=+e.key-1;renderLesson();}
  if(e.code==='Space'){e.preventDefault();attackLesson();}
});
function lessonFrame({t,hands}){
  const r=hands.R,l=hands.L,rb=r?.buttons??{},lb=l?.buttons??{};
  const prev=previousLessonButtons;
  previousLessonButtons={r:{...rb},l:{...lb}};
  if(rb.reset&&!prev.r?.reset)capturePose('low');
  if(rb.higher&&!prev.r?.higher)capturePose('high');
  if(r&&pitchGuide.calibrated){const selected=pitchGuide.update(r.accel);if(selected!==null)chosenPitch=selected;}
  const bias=slots.L.calibration?.gyro??[0,0,0];
  const speed=l?Math.hypot(...l.gyro.map((x,i)=>x-bias[i])):0;
  const threshold=+$('strikeThreshold').value||1.3;
  $('strokePower').value=Math.min(speed,3);
  let fired=false;
  if(l){fired=stroke.update(t,speed,threshold);$('strokeState').textContent=stroke.armed?'振ってください':'静止して再準備';}
  else {stroke.reset();$('strokeState').textContent='左手未接続 / 手動';}
  if(fired||(lb.reset&&!prev.l?.reset)||(rb.mute&&!prev.r?.mute))attackLesson();
  renderLesson();
}
renderLesson();
if(!navigator.bluetooth)say('Web Bluetooth非対応です。Chrome / EdgeでHTTPSまたはlocalhostを開くか、仮想モーションを試してください。');
refresh();requestAnimationFrame(render);
