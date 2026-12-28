// Headless DOM + BLE mock: exercises the actual web application's connection
// handlers, calibration state, shared clock and one-sided disconnection.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
class FakeInput extends EventTarget {
  async startNotifications(){}
  report(gyro=0,accel=[0,0,1]){
    this.value=new DataView(new ArrayBuffer(62));
    accel.forEach((v,i)=>this.value.setInt16(0x30+i*2,Math.round(v*4096),true));this.value.setInt16(0x36,gyro,true);
    this.dispatchEvent(new Event('characteristicvaluechanged'));
  }
}
class Device extends EventTarget {
  constructor(){
    super();this.input=new FakeInput();this.commands=[];
    const service={getCharacteristic:async uuid=>uuid.startsWith('649d')?{
      writeValueWithoutResponse:async command=>this.commands.push([...command])
    }:this.input};
    this.gatt={connected:false,connect:async()=>{this.gatt.connected=true;return {getPrimaryService:async()=>service};},
      disconnect:()=>{this.gatt.connected=false;this.dispatchEvent(new Event('gattserverdisconnected'));}};
  }
}
test('left then right connection, independent calibration and partial disconnect',async()=>{
  const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
  assert.ok(html.indexOf('id="connectL"')<html.indexOf('id="connectR"'));
  const elements=Object.fromEntries([...html.matchAll(/id="([^"]+)"/g)].map(m=>[m[1],{textContent:'',disabled:false,value:'',style:{},setAttribute(){}}]));
  for(const [key,value] of Object.entries({root:'60',scale:'pentatonic',axis:'mixed',sensitivity:'1',timbre:'glass',volume:'.55',lessonMode:'both',lessonPhrase:'-1',lessonBpm:'80',directionThresholdL:'.35',directionThresholdR:'.35'}))elements[key].value=value;
  const devices={L:new Device(),R:new Device()};
  let clock=2000,frame;
  const names=['document','navigator','requestAnimationFrame','setInterval','performance'];
  const old=Object.fromEntries(names.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
  try{
    for(const [key,value] of Object.entries({
      document:{getElementById:id=>elements[id]},
      navigator:{bluetooth:{requestDevice:async options=>devices[options.filters[0].manufacturerData[0].dataPrefix[5]===0x67?'L':'R']}},
      requestAnimationFrame:()=>0,setInterval:fn=>{frame=fn;return 0;},performance:{now:()=>clock},
    }))Object.defineProperty(globalThis,key,{value,writable:true,configurable:true});
    await import('../app.js');
    await elements.connectL.onclick();
    for(let i=0;i<56;i++){clock+=20;devices.L.input.report();frame();}
    assert.equal(elements.statusL.textContent,'演奏可能');
    assert.equal(elements.connectR.disabled,false);
    await elements.connectR.onclick();
    for(let i=0;i<56;i++){clock+=20;devices.L.input.report();devices.R.input.report();frame();}
    assert.equal(elements.status.textContent,'両手で演奏可能');
    assert.equal(devices.L.gatt.connected,true);assert.equal(devices.R.gatt.connected,true);
    assert.equal(devices.L.commands.length,3);assert.equal(devices.R.commands.length,3);
    elements.record.onclick();
    for(let i=0;i<80;i++){clock+=20;devices.L.input.report(2500);devices.R.input.report(2000);frame();}
    elements.record.onclick();
    assert.notEqual(elements.note.textContent,'—');assert.match(elements.recordStatus.textContent,/80 frames \/ [1-9][0-9]* notes/);
    // Practice tab preserves both physical BLE connections.
    elements.pagePractice.onclick();
    assert.equal(elements.practicePage.hidden,false);
    assert.equal(devices.L.gatt.connected,true);assert.equal(devices.R.gatt.connected,true);
    // Simulate physical impulses with different native axes for each hand.
    const motion=(side,angle,mag)=>{const x=mag*Math.cos(angle*Math.PI/180),y=mag*Math.sin(angle*Math.PI/180);return side==='L'?[x,y,1]:[-y,x,1];};
    const drive=(count,leftAngle=0,leftMag=0,rightAngle=0,rightMag=0)=>{
      for(let i=0;i<count;i++){clock+=20;devices.L.input.report(0,motion('L',leftAngle,leftMag));devices.R.input.report(0,motion('R',rightAngle,rightMag));frame();}
    };
    const still=()=>drive(12);
    still();elements.registerRightL.onclick();still();drive(7,0,.8);still();
    assert.equal(elements.registerUpL.disabled,false);
    elements.registerUpL.onclick();still();drive(7,90,.8);still();
    assert.match(elements.directionStateL.textContent,/登録済み/);
    elements.registerRightR.onclick();still();drive(7,0,0,0,.8);still();
    elements.registerUpR.onclick();still();drive(7,0,0,90,.8);still();
    assert.match(elements.directionStateR.textContent,/登録済み/);
    // Both hands can independently strike C, then G in the shared score.
    drive(7,-90,.8);still();assert.equal(elements.lessonProgress.textContent,'1 / 42');assert.equal(elements.directionNoteL.textContent,'ド');
    drive(7,0,0,-90,.8);still();assert.equal(elements.lessonProgress.textContent,'2 / 42');assert.equal(elements.directionNoteR.textContent,'ド');
    drive(7,180,.8);still();assert.equal(elements.lessonProgress.textContent,'2 / 42');assert.equal(elements.directionNoteL.textContent,'—');
    drive(7,30,.8);still();assert.equal(elements.lessonProgress.textContent,'3 / 42');assert.equal(elements.directionNoteL.textContent,'ソ');
    drive(7,0,0,30,.8);still();assert.equal(elements.lessonProgress.textContent,'4 / 42');assert.equal(elements.directionNoteR.textContent,'ソ');
    drive(7,0,0,60,.8);still();assert.equal(elements.lessonProgress.textContent,'5 / 42');assert.equal(elements.directionNoteR.textContent,'ラ');
    elements.pageFree.onclick();
    assert.equal(elements.freePage.hidden,false);
    elements.disconnectL.onclick();
    assert.equal(elements.statusL.textContent,'未接続');
    assert.equal(elements.statusR.textContent,'演奏可能');
    assert.equal(devices.R.gatt.connected,true);
    assert.equal(elements.connectL.disabled,false);
    devices.R.gatt.disconnect();
    assert.equal(elements.status.textContent,'未接続');
  }finally{
    for(const key of names){if(old[key])Object.defineProperty(globalThis,key,old[key]);else delete globalThis[key];}
  }
});
