import {JoyCon} from './joycon.js';
import {GestureEngine,meanCalibration,clamp,degreeToMidi,SCALES,replay} from './engine.js';
import {InstrumentAudio} from './audio.js';
import {createGrooveUI} from './groove-ui.js';
const $=id=>document.getElementById(id);
const engine=new GestureEngine(), audio=new InstrumentAudio();
let page='free';
const configIds=['root','scale','sensitivity','axis','articulation','minGap'];
const readConfig=()=>({root:+$('root').value,scale:$('scale').value,sensitivity:+$('sensitivity').value,axis:$('axis').value,articulation:$('articulation').value,minGap:+$('minGap').value});
const sides=['L','R'];
const newSlot=()=>({controller:null,state:'idle',latest:null,calibration:null,calibrating:null,packets:[],trace:[]});
const slots={L:newSlot(),R:newSlot()};
const now=()=>performance.now()/1000;
const sideName=side=>side==='L'?'左':'右';
const neutral={gyro:[0,0,0],accel:[0,0,1]};
let demo=false,drag=null,demoMotion=[0,0],notes=[],curve=[],recording=null,recordingNow=false,replaying=false,replayToken=0,recordStart=null,playhead=now(),replayTraces={L:[],R:[]};
const say=t=>$('message').textContent=t;
const messageError=e=>say(e?.message??String(e));
const grooveUI=createGrooveUI($,audio,now);
function showPage(next){
  if(recordingNow||replaying||page===next)return;
  page=next;if(next==='groove'){demo=false;drag=null;demoMotion=[0,0];$('cursor').style.display='none';}
  audio.silence();resetEngine();
  $('performancePage').hidden=next!=='free';$('groovePage').hidden=next!=='groove';
  $('pageFree').setAttribute('aria-current',next==='free'?'page':'false');$('pageGroove').setAttribute('aria-current',next==='groove'?'page':'false');
  grooveUI.activate(next==='groove');refresh();
}
$('pageFree').onclick=()=>showPage('free');$('pageGroove').onclick=()=>showPage('groove');
const connected=()=>sides.filter(s=>slots[s].controller);
const ready=()=>sides.filter(s=>slots[s].state==='ready');
const busy=()=>sides.some(s=>slots[s].state==='connecting');
const canPlay=()=>demo||ready().length>0;
const calibrations=()=>demo?{D:neutral}:Object.fromEntries(ready().map(s=>[s,slots[s].calibration]));
const continuousMidi=e=>{const d=Math.floor(e.pitch),r=e.config.root+e.register,s=SCALES[e.config.scale];return degreeToMidi(d,r,s)+(e.pitch-d)*(degreeToMidi(d+1,r,s)-degreeToMidi(d,r,s));};
const noteLabel=n=>['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][n%12]+(Math.floor(n/12)-1);
function refresh(){
  const locked=recordingNow||replaying;
  $('pageGroove').disabled=locked;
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
  configReadout();
}
function resetDisplay(){notes=[];curve=[];$('note').textContent='—';}
function resetEngine(){engine.config=readConfig();engine.reset(calibrations());audio.silence();resetDisplay();}
function addNote(note,timbre=$('timbre').value){
  if(note.articulation==='phrase'&&notes.length){
    const previous=notes.at(-1);
    previous.duration=Math.min(previous.duration,Math.max(0.02,note.t-previous.t));
  }
  audio.play(note,timbre);notes.push({...note});$('note').textContent=noteLabel(note.midi);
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
  if(page==='groove')grooveUI.clearSide(side);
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
function configReadout(){
  $('sensitivityValue').value=(+$('sensitivity').value).toFixed(1);
  $('minGapValue').value=(+$('minGap').value).toFixed(2)+' 秒';
  $('phaseLabel').textContent=$('articulation').value==='pulse'?'発音位相':'発音準備';
  $('minGap').disabled=$('articulation').value==='pulse'||recordingNow||replaying;
}
for(const id of configIds)$(id).oninput=()=>{
  if(id==='articulation')resetEngine();
  else engine.config=readConfig();
  configReadout();
};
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
  if(replaying||(!canPlay()&&page==='free'))return;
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
  if(page==='groove')grooveUI.frame(t,hands,calibrations());else consume({t,hands});
},20);
function stopRecording(){recordingNow=false;$('record').textContent='記録開始';$('recordStatus').textContent=recording.samples.length+' frames / '+recording.notes.length+' notes';refresh();}
$('record').onclick=()=>{
  if(recordingNow){stopRecording();return;}
  if(!canPlay())return;
  resetEngine();recordStart=null;recording={version:3,config:{...engine.config},calibration:structuredClone(calibrations()),timbre:$('timbre').value,samples:[],notes:[]};
  recordingNow=true;$('record').textContent='記録停止';$('recordStatus').textContent='記録中…';refresh();
};
function cancelReplay(){replayToken++;replaying=false;audio.silence();resetEngine();refresh();}
$('replay').onclick=async()=>{
  if(replaying){cancelReplay();$('recordStatus').textContent='再演停止';return;}
  if(!recording?.samples.length||recordingNow)return;
  const rec=recording,expected=replay(rec),actual=rec.notes;
  const identical=actual.length===expected.length&&expected.every((n,i)=>n.midi===actual[i].midi&&Math.abs(n.t-actual[i].t)<1e-5&&Math.abs(n.velocity-actual[i].velocity)<1e-6&&Math.abs(n.duration-actual[i].duration)<1e-6&&n.reason===actual[i].reason);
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
    if(Object.values(sample.hands??{}).some(s=>s.buttons?.mute)||!Object.keys(sample.hands??{}).length)audio.silence();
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
  const t=replaying?playhead:now();if(page==='free'){drawRoll(t);if(!replaying)updateMeters(engine.state);}else grooveUI.draw(t);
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

if(!navigator.bluetooth)say('Web Bluetooth非対応です。Chrome / EdgeでHTTPSまたはlocalhostを開くか、仮想モーションを試してください。');
refresh();requestAnimationFrame(render);
