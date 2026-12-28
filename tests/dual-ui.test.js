// Headless DOM + BLE mock: exercises the actual web application's connection
// handlers, calibration state, shared clock and one-sided disconnection.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
class FakeInput extends EventTarget {
  async startNotifications(){}
  report(gyro=0,accel=[0,0,1]){
    this.value=new DataView(new ArrayBuffer(62));
    accel.forEach((v,i)=>this.value.setInt16(0x30+i*2,Math.round(v*4096),true));(Array.isArray(gyro)?gyro:[gyro,0,0]).forEach((v,i)=>this.value.setInt16(0x36+i*2,Math.round(v),true));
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
  assert.ok(!html.includes('practicePage'));
  assert.ok(html.indexOf('id="connectL"')<html.indexOf('id="connectR"'));
  const elements=Object.fromEntries([...html.matchAll(/id="([^"]+)"/g)].map(m=>[m[1],{textContent:'',disabled:false,value:'',style:{},setAttribute(){}}]));
  for(const [key,value] of Object.entries({root:'60',scale:'pentatonic',axis:'mixed',sensitivity:'1',timbre:'glass',volume:'.55',articulation:'pulse',minGap:'.46',grooveInput:'auto',grooveBpm:'120',grooveKey:'57',grooveSensitivity:'1'}))elements[key].value=value;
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
    elements.pageGroove.onclick();
    assert.equal(elements.groovePage.hidden,false);
    assert.equal(elements.performancePage.hidden,true);
    assert.equal(devices.L.gatt.connected,true);
    assert.equal(devices.R.gatt.connected,true);
    for(let i=0;i<12;i++){clock+=20;devices.L.input.report();devices.R.input.report();frame();}
    for(let i=0;i<55;i++){clock+=20;const angle=2*Math.PI*i/55;
      devices.L.input.report(Math.floor(i/12)%2===0?2500:-2500);
      devices.R.input.report([2700*Math.cos(angle),2700*Math.sin(angle),0]);frame();
    }
    for(let i=0;i<20;i++){clock+=20;devices.L.input.report();devices.R.input.report();frame();}
    assert.match(elements.groovePhraseL.textContent,/ジグザグ/);
    assert.match(elements.groovePhraseR.textContent,/まる/);
    elements.R_line.onclick();assert.match(elements.groovePhraseR.textContent,/直線/);
    elements.grooveBeat.onclick();assert.equal(elements.grooveBeat.textContent,'ビートを停止');
    elements.grooveBeat.onclick();assert.equal(elements.grooveBeat.textContent,'ビートを開始');
    elements.pageFree.onclick();assert.equal(elements.performancePage.hidden,false);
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
