import {JoyCon} from './joycon.js';
import {GestureEngine,meanCalibration,clamp,degreeToMidi,SCALES,replay} from './engine.js';
import {InstrumentAudio} from './audio.js';
const $=id=>document.getElementById(id);
const engine=new GestureEngine(), audio=new InstrumentAudio();
const configIds=['root','scale','sensitivity','axis'];
const readConfig=()=>({root:+$('root').value,scale:$('scale').value,sensitivity:+$('sensitivity').value,axis:$('axis').value});
let controller=null,source=null,connecting=false,calibration=null,calibrating=null,latest=null,lastPacket=0,packets=[],notes=[],trace=[],curve=[],recording=null,recordingNow=false,replaying=false,replayToken=0,recordStart=null;
let demoTimer=null,drag=null,demoMotion=[0,0],playhead=performance.now()/1000;
const say=t=>$('message').textContent=t;
const status=t=>$('status').textContent=t;
const now=()=>performance.now()/1000;
const messageError=e=>say(e?.message??String(e));
const continuousMidi=e=>{const d=Math.floor(e.pitch),r=e.config.root+e.register,s=SCALES[e.config.scale];return degreeToMidi(d,r,s)+(e.pitch-d)*(degreeToMidi(d+1,r,s)-degreeToMidi(d,r,s));};
const noteLabel=n=>['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][n%12]+(Math.floor(n/12)-1);
function refresh(){
  $('connectR').disabled=$('connectL').disabled=connecting||!!source||replaying;
  $('disconnect').disabled=connecting||!source;
  $('calibrate').disabled=source!=='joy'||!latest||!!calibrating||recordingNow||replaying;
  $('record').disabled=(!source||!calibration||!!calibrating||replaying)&&!recordingNow;
  $('replay').disabled=!recording?.samples.length||recordingNow||connecting;
  $('replay').textContent=replaying?'再演停止':'再演';
  $('export').disabled=!recording?.samples.length||recordingNow;
  $('demo').disabled=connecting||source==='joy'||replaying||recordingNow;
  $('demo').textContent=source==='demo'?'デモ終了':'デモ開始';
  for(const id of [...configIds,'timbre','reset'])$(id).disabled=recordingNow||replaying;
}
function resetDisplay(){notes=[];curve=[];trace=[];$('note').textContent='—';}
function resetEngine(){engine.config=readConfig();engine.reset(calibration??undefined);audio.silence();resetDisplay();}
function addNote(note,timbre=$('timbre').value){
  audio.play(note,timbre);
  notes.push(note);$('note').textContent=noteLabel(note.midi);
}
function consume(sample){
  latest=sample;lastPacket=now();playhead=sample.t;
  packets.push(sample.t);packets=packets.filter(t=>sample.t-t<2);
  trace.push(sample);trace=trace.filter(x=>sample.t-x.t<3.2);
  if(calibrating){
    calibrating.push(sample);
    if(sample.t-calibrating[0].t>=1){
      const span=Math.max(...calibrating.map(x=>Math.hypot(...x.gyro)));
      calibration=meanCalibration(calibrating);calibrating=null;engine.reset(calibration);
      say(span>1.2?'キャリブレーション中に動きが検出されました。静止して再実行できます。':'準備完了。ゆっくり振って、音の変化を確かめてください。');
      refresh();
    }return;
  }
  if(!calibration)return;
  if(recordingNow){
    if(recordStart===null) recordStart=sample.t;
    if(recording.samples.length>=48000){stopRecording();say('記録上限に到達しました。');}
    else recording.samples.push({...sample,t:sample.t-recordStart});
  }
  const note=engine.step(sample);
  curve.push({t:sample.t,degree:engine.pitch,midi:continuousMidi(engine)});
  curve=curve.filter(x=>sample.t-x.t<=8.2);
  if(note){addNote(note);if(recordingNow)recording.notes.push({...note,t:sample.t-recordStart});}
  if(sample.buttons?.mute)audio.silence();
}
function beginCalibration(){calibration=null;calibrating=[];audio.silence();resetDisplay();say('1秒間、Joy-Con 2を静止してください。');refresh();}
function disconnect(){
  if(replaying)cancelReplay();
  if(recordingNow)stopRecording();
  const old=controller;controller=null;source=null;connecting=false;
  old?.disconnect();clearInterval(demoTimer);demoTimer=null;drag=null;
  calibration=null;calibrating=null;latest=null;packets=[];lastPacket=0;audio.silence();engine.reset();
  status('未接続');say('接続するか、デモを開始してください。');refresh();
}
async function connect(side){
  if(connecting||source)return;
  connecting=true;source='joy';status('接続中');refresh();
  const c=new JoyCon(side,s=>{if(controller===c&&!replaying){if(!calibration&&!calibrating)beginCalibration();consume(s);}},state=>{
    if(controller!==c)return;
    if(state==='disconnected'){disconnect();return;}
    status(state==='connected'?'Joy-Con 2 ('+side+')':state);
    if(state.startsWith('short report'))say('IMUレポートが短すぎます: '+state+'. デモページを閉じて再接続してください。');
  });controller=c;
  try{await c.connect();if(controller===c){say('IMUストリームを待っています…');if(calibration)say('準備完了。振ってみてください。');}}
  catch(e){if(controller===c)disconnect();messageError(e);}
  finally{connecting=false;refresh();}
}
$('connectR').onclick=()=>connect('R');$('connectL').onclick=()=>connect('L');
$('disconnect').onclick=disconnect;
$('audio').onclick=async()=>{try{await audio.start();audio.volume(+$('volume').value);$('audio').textContent='音声 ON';$('audio').disabled=true;}catch(e){messageError(e);}};
$('calibrate').onclick=beginCalibration;
$('reset').onclick=()=>{resetEngine();say('同じ初期状態から演奏できます。');};
for(const id of configIds)$(id).oninput=()=>{engine.config=readConfig();$('sensitivityValue').value=(+$('sensitivity').value).toFixed(1);};
$('volume').oninput=()=>audio.volume(+$('volume').value);
$('demo').onclick=()=>{
  if(source==='demo'){disconnect();return;}
  if(source)return;
  source='demo';calibration={gyro:[0,0,0],accel:[0,0,1]};resetEngine();status('仮想モーション');
  say('ドラッグして動きを入力。音声ボタンを押してから試してください。');
  demoTimer=setInterval(()=>{
    if(replaying)return;
    demoMotion=demoMotion.map(v=>v*0.78);
    const [x,y]=demoMotion;
    consume({t:now(),gyro:[x,y,0.35*(x-y)],accel:[0.15*x,0.15*y,1],buttons:{}});
  },20);refresh();
};
$('pad').onpointerdown=e=>{if(source!=='demo'||replaying)return;$('pad').setPointerCapture(e.pointerId);drag={x:e.clientX,y:e.clientY,t:now()};$('cursor').style.display='block';};
$('pad').onpointermove=e=>{
  if(!drag||source!=='demo'||replaying)return;
  const t=now(),dt=clamp(t-drag.t,0.01,0.1),r=$('pad').getBoundingClientRect();
  demoMotion=[clamp(-(e.clientY-drag.y)/dt/125,-6,6),clamp((e.clientX-drag.x)/dt/125,-6,6)];
  drag={x:e.clientX,y:e.clientY,t};
  $('cursor').style.left=clamp((e.clientX-r.left)/r.width*100,0,100)+'%';
  $('cursor').style.top=clamp((e.clientY-r.top)/r.height*100,0,100)+'%';
};
const endDrag=()=>{drag=null;$('cursor').style.display='none';};
$('pad').onpointerup=endDrag;$('pad').onpointercancel=endDrag;$('pad').onlostpointercapture=endDrag;
function stopRecording(){recordingNow=false;$('record').textContent='記録開始';$('recordStatus').textContent=recording.samples.length+' samples / '+recording.notes.length+' notes';refresh();}
$('record').onclick=()=>{
  if(recordingNow){stopRecording();return;}
  if(!calibration||!source)return;
  resetEngine();recordStart=null;recording={version:1,config:{...engine.config},calibration:structuredClone(calibration),timbre:$('timbre').value,samples:[],notes:[]};
  recordingNow=true;$('record').textContent='記録停止';$('recordStatus').textContent='記録中…';refresh();
};
function cancelReplay(){replayToken++;replaying=false;audio.silence();resetEngine();refresh();}
$('replay').onclick=async()=>{
  if(replaying){cancelReplay();$('recordStatus').textContent='再演停止';return;}
  if(!recording?.samples.length||recordingNow)return;
  const rec=recording,expected=replay(rec);
  const actual=rec.notes;
  const identical=actual.length===expected.length&&expected.every((n,i)=>n.midi===actual[i].midi&&Math.abs(n.t-actual[i].t)<1e-5&&Math.abs(n.velocity-actual[i].velocity)<1e-6);
  replaying=true;const token=++replayToken;resetDisplay();audio.silence();refresh();
  const start=now(),e=new GestureEngine(rec.config);e.reset(rec.calibration);
  $('recordStatus').textContent='再演中: '+(identical?'同一の音符列を確認':'音符列に差があります');
  for(const sample of rec.samples){
    const delay=(start+sample.t-now())*1000;
    if(delay>0)await new Promise(r=>setTimeout(r,delay));
    if(token!==replayToken) return;
    const n=e.step(sample);playhead=start+sample.t;
    curve.push({t:playhead,midi:continuousMidi(e)});
    if(n)addNote({...n,t:playhead},rec.timbre);
    curve=curve.filter(x=>playhead-x.t<=8.2);
    trace.push({...sample,t:playhead});trace=trace.filter(x=>playhead-x.t<3.2);
    updateMeters(e.state);
  }
  if(token!==replayToken)return;
  replaying=false;engine.reset(calibration??undefined);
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
function drawTrace(t){
  const {g,w,h}=fitCanvas('trace'),colors=['#67d8c0','#afa3fa','#f6ac71'];
  g.strokeStyle='#344650';g.beginPath();g.moveTo(0,h/2);g.lineTo(w,h/2);g.stroke();
  for(let i=0;i<3;i++){g.strokeStyle=colors[i];g.beginPath();trace.filter(p=>t-p.t<=3).forEach((p,j)=>{
    const x=(p.t-t+3)/3*w,y=h/2-clamp(p.gyro[i]/8,-1,1)*(h/2-6);j?g.lineTo(x,y):g.moveTo(x,y);
  });g.stroke();}
}
function updateMeters(s){$('energy').value=s.energy;$('drive').value=s.drive+1;$('phase').value=s.phase;}
function render(){
  const t=replaying?playhead:now();
  drawRoll(t);drawTrace(t);
  if(!replaying)updateMeters(engine.state);
  if(latest){$('axes').textContent='GYRO  '+latest.gyro.map(x=>x.toFixed(2)).join('   ')+'\nACCEL '+latest.accel.map(x=>x.toFixed(2)).join('   ');$('raw').textContent='IMU packet: '+(latest.length??'virtual')+(latest.length?' bytes':'');}
  else {$('axes').textContent='—';$('raw').textContent='IMU packet: —';}
  $('rate').textContent=packets.length>1&&now()-lastPacket<0.4?((packets.length-1)/(packets.at(-1)-packets[0])).toFixed(0)+' Hz':'— Hz';
  if(source==='joy'&&!replaying&&lastPacket&&now()-lastPacket>0.45){audio.silence();engine.active=false;}
  requestAnimationFrame(render);
}
if(!navigator.bluetooth)say('Web Bluetooth非対応です。Chrome / EdgeでHTTPSまたはlocalhostを開くか、仮想モーションを試してください。');
refresh();requestAnimationFrame(render);
