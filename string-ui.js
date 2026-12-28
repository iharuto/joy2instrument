import {StringInstrument,RelativeIMU,stringLayout} from './strings.js';

export function createStringUI($,audio,now){
  const instrument=new StringInstrument(),position=new RelativeIMU();
  let point=null,flashes=[],hover=false,lastPointer=null,active=false,previousReset=false;
  const settings=()=>({mode:$('stringMode').value||'harp',spacing:+$('stringSpacing').value||.30});
  const imuMode=()=>$('stringInput').value==='imu';
  const status=text=>$('stringStatus').textContent=text;
  const name=m=>['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][(Math.round(m)%12+12)%12]+(Math.floor(Math.round(m)/12)-1);
  const reset=()=>{instrument.reset();position.clear();point=null;flashes=[];audio.silence();$('stringNote').textContent='—';$('stringDistance').textContent='距離 —';};
  function activate(value){
    active=value;reset();handsNow={};recent=[];previousReset=false;
    if(active)status(imuMode()?'左右を同じ向きに持ち、位置を校正してください。':'右手の位置をマウスでドラッグできます。');
  }
  function center(hands){
    if(!imuMode()){reset();point={x:2,y:0};return;}
    if(!hands?.L||!hands?.R){status('左右のJoy-Conを接続し、静止校正を完了してください。');return;}
    if(recent.length<5||recent.some(f=>['L','R'].some(s=>Math.hypot(...f.hands[s].gyro)>.7))){status('両手を約0.2秒静止してから校正してください。');return;}
    const mean=Object.fromEntries(['L','R'].map(s=>[s,Object.fromEntries(['gyro','accel'].map(k=>[k,[0,1,2].map(i=>recent.reduce((sum,f)=>sum+f.hands[s][k][i],0)/recent.length)]))]));
    reset();position.calibrate(mean);point={x:2,y:0};
    status('位置を校正しました。左手を基準に、右手を動かして弦を弾いてください。');
  }
  function playPoint(t,p,mute=false,bowSpeed=null){
    point=p;
    const result=instrument.step({t,...p,...settings(),mute,bowSpeed});
    for(const note of result.notes){audio.play(note,'harp');flashes.push({midi:note.midi,t});$('stringNote').textContent=name(note.midi);}
    if(result.bow){audio.bow(result.bow.midi,result.bow.velocity,result.bow.brightness);$('stringNote').textContent=name(result.bow.midi);}
    else audio.stopBow();
    if(mute)audio.silence();
    $('stringDistance').textContent=(imuMode()?'推定距離 ':'仮想距離 ')+(Math.hypot(p.x,p.y)*5.8).toFixed(0)+' cm';
  }
  let handsNow={},recent=[];
  function frame(t,hands){
    if(!active)return;
    handsNow=hands;
    if(hands.L&&hands.R){recent.push({t,hands});recent=recent.filter(f=>t-f.t<.24);}else recent=[];
    if(!imuMode()){
      if(!hover||lastPointer===null||t-lastPointer>.09)audio.stopBow();
      return;
    }
    const buttons=Object.values(hands).map(h=>h.buttons??{});
    const resetHeld=buttons.some(b=>b.reset);
    if(resetHeld&&!previousReset)center(hands);
    previousReset=resetHeld;
    if(!hands.L||!hands.R){if(position.hands){reset();status('左右の信号が必要です。再接続後に位置を校正してください。');}return;}
    const p=position.step(t,hands,!!$('stringFlipX').checked,!!$('stringFlipY').checked);
    if(p)playPoint(t,p,buttons.some(b=>b.mute));
  }
  $('stringCenter').onclick=()=>center(handsNow);
  $('stringInput').onchange=()=>{reset();$('stringHelp').textContent=imuMode()?'両手を同じ向きに持ち、右手を左手の約12cm右に置いて静止し、位置を校正してください。位置がずれたら再校正します。':'パッドを押しながらドラッグして弦を横切ってください。';status(imuMode()?'左右を接続し、位置を校正してください。':'パッドをドラッグして弦を弾いてください。');};
  $('stringMode').onchange=()=>{instrument.reset();audio.silence();$('stringNote').textContent='—';};
  $('stringSpacing').oninput=()=>{$('stringSpacingValue').value=(+$('stringSpacing').value).toFixed(2);instrument.reset();audio.stopBow();};
  const c=$('stringCanvas');
  function dimensions(w,h){
    const unit=Math.min((w-40)/7.1,(h-26)/3.0);
    return {unit,ox:unit*1.0+20,oy:h/2};
  }
  function pointer(e){
    const r=c.getBoundingClientRect(),d=dimensions(r.width,r.height);
    const p={x:(e.clientX-r.left-d.ox)/d.unit,y:(d.oy-e.clientY+r.top)/d.unit};
    const t=now();lastPointer=t;playPoint(t,p);
  }
  c.onpointerdown=e=>{if(!active||imuMode())return;hover=true;c.setPointerCapture?.(e.pointerId);instrument.reset();pointer(e);};
  c.onpointermove=e=>{if(hover&&active&&!imuMode())pointer(e);};
  const end=()=>{hover=false;instrument.reset();audio.stopBow();};
  c.onpointerup=end;c.onpointercancel=end;c.onlostpointercapture=end;
  function draw(t){
    if(!active)return;
    const w=c.clientWidth,h=c.clientHeight,dpr=window.devicePixelRatio||1;
    if(!w||!h)return;
    if(c.width!==Math.round(w*dpr)||c.height!==Math.round(h*dpr)){c.width=Math.round(w*dpr);c.height=Math.round(h*dpr);}
    const g=c.getContext('2d');g.setTransform(dpr,0,0,dpr,0,0);g.clearRect(0,0,w,h);
    const {unit:u,ox,oy}=dimensions(w,h),X=x=>ox+x*u,Y=y=>oy-y*u;
    const strings=stringLayout(settings().mode,settings().spacing);
    flashes=flashes.filter(f=>t-f.t<.45);
    // Left controller and its screen-attachment edge.
    g.fillStyle='#28465d';g.strokeStyle='#76c9ff';g.lineWidth=1.5;
    g.beginPath();g.roundRect(X(-.68),Y(1),.68*u,2*u,Math.min(9,u*.1));g.fill();g.stroke();
    g.fillStyle='#76c9ff';g.font='bold 14px system-ui';g.textAlign='center';g.fillText('L',X(-.34),Y(0)+5);
    g.strokeStyle='#76c9ff';g.lineWidth=3;g.beginPath();g.moveTo(X(0),Y(1));g.lineTo(X(0),Y(-1));g.stroke();
    for(const string of strings){
      const flash=Math.max(0,...flashes.filter(f=>f.midi===string.midi).map(f=>1-(t-f.t)/.45));
      g.strokeStyle=flash>0?'#e8f7d1':'#67d8c0';g.lineWidth=flash>0?2+3*flash:1.6;
      g.beginPath();g.moveTo(X(0),Y(string.y));g.lineTo(X(5.8),Y(string.y));g.stroke();
      g.textAlign='left';g.font='11px system-ui';g.fillStyle='#a2b3bd';g.fillText(name(string.midi),X(5.8)+4,Y(string.y)+4);
    }
    if(point){
      const x=X(point.x),y=Y(point.y);g.lineWidth=1;g.strokeStyle='#afa3fa';g.setLineDash([4,5]);g.beginPath();g.moveTo(X(0),y);g.lineTo(x,y);g.stroke();g.setLineDash([]);
      g.beginPath();g.arc(x,y,12,0,2*Math.PI);g.fillStyle='#afa3fa';g.fill();g.textAlign='center';g.font='bold 12px system-ui';g.fillStyle='#141b27';g.fillText('R',x,y+4);
    }
  }
  return {activate,frame,draw,center};
}
