import test from 'node:test';
import assert from 'node:assert/strict';
import {GestureEngine,degreeToMidi,SCALES,replay,meanCalibration} from '../engine.js';
import {decodeReport} from '../joycon.js';
const cal={gyro:[0,0,0],accel:[0,0,1]};
const config={scale:'pentatonic',root:60,sensitivity:1,axis:'x',articulation:'pulse'};
const fixture=(sign=1,amp=1)=>Array.from({length:250},(_,i)=>({
  t:i/50,gyro:[sign*amp*2*Math.sin(i/50*2*Math.PI),0,0],
  accel:[sign*amp*0.5*Math.sin(i/50*2*Math.PI),0,1],buttons:{}}));
const run=(samples,override={})=>replay({config:{...config,...override},calibration:cal,samples});
test('rest is silent',()=>assert.equal(run(fixture(1,0)).length,0));
test('deterministic replay, notes stay within selected scale',()=>{
 const notes=run(fixture());assert.ok(notes.length>8);
 assert.deepEqual(notes,run(fixture()));assert.ok(notes.every(n=>SCALES.pentatonic.includes((n.midi%12+12)%12)));
});
test('reversed signed gesture reverses pitch trajectory',()=>{
 const positive=run(fixture(1)),negative=run(fixture(-1));
 assert.equal(positive.length,negative.length);
 assert.ok(positive.filter((n,i)=>n.degree===-negative[i].degree).length>=positive.length*0.95);
});
test('larger gesture generates more events and greater pitch excursion',()=>{
 const small=run(fixture(1,.5)),large=run(fixture(1,1.5));
 assert.ok(large.length>small.length);
 const range=ns=>Math.max(...ns.map(n=>n.degree))-Math.min(...ns.map(n=>n.degree));
 assert.ok(range(large)>range(small));
});
test('muting suppresses all events; held octave button only increments once',()=>{
 const samples=fixture().map(x=>({...x,buttons:{mute:true,higher:true}}));
 const e=new GestureEngine(config);e.reset(cal);
 assert.equal(samples.map(x=>e.step(x)).filter(Boolean).length,0);
 assert.equal(e.register,12);
});
test('scale degree conversion and signed little endian IMU packet',()=>{
 assert.equal(degreeToMidi(-1,60,SCALES.pentatonic),57);
 const v=new DataView(new ArrayBuffer(62));v.setInt16(0x34,4096,true);v.setInt16(0x38,-1000,true);
 v.setUint8(4,8|2);v.setUint8(6,1|4);
 const r=decodeReport(v,'R'),l=decodeReport(v,'L');
 assert.equal(r.accel[2],1);assert.ok(r.gyro[1]<-1);
 assert.deepEqual(r.buttons,{reset:true,mute:false,higher:true,lower:false});
 assert.deepEqual(l.buttons,{reset:false,mute:true,higher:false,lower:true});
 assert.equal(decodeReport(new DataView(new ArrayBuffer(20)),'L'),null);
});
test('calibration averages signed gyro and static acceleration',()=>{
 assert.deepEqual(meanCalibration([{gyro:[1,-2,0],accel:[0,0,1]},{gyro:[3,0,0],accel:[0,0,1]}]),{gyro:[2,-1,0],accel:[0,0,1]});
});
test('sensor interruption does not emit catch-up note bursts',()=>{
 const e=new GestureEngine(config);e.reset(cal);e.step({t:0,gyro:[4,0,0],accel:[1,0,1]});
 const n=e.step({t:10,gyro:[4,0,0],accel:[1,0,1]});assert.ok(n===null||Number.isInteger(n.midi));
 assert.ok(e.phase>=0&&e.phase<1);
});
const dual=(left,right)=>left.map((sample,i)=>({t:sample.t,hands:{L:sample,R:right[i]}}));
const dualRun=samples=>replay({config,calibration:{L:cal,R:cal},samples});
test('adding a resting hand leaves note events unchanged',()=>{
 const s=fixture(),r=fixture(1,0),a=run(s),b=dualRun(dual(s,r));
 assert.equal(a.length,b.length);
 for(let i=0;i<a.length;i++) {
   assert.equal(a[i].midi,b[i].midi);
   assert.ok(Math.abs(a[i].energy-b[i].energy)<1e-10);
 }
});
test('equal opposed hands retain rhythmic energy but cancel directional drive',()=>{
 const ns=dualRun(dual(fixture(1),fixture(-1)));
 assert.ok(ns.length>8);
 assert.ok(ns.every(n=>n.degree===0&&Math.abs(n.drive)<1e-10));
});
test('dual replay deterministic, stale or missing side does not prevent other hand',()=>{
 const frames=dual(fixture(),fixture(1,.5)).map((s,i)=>i>=100?{...s,hands:{R:s.hands.R}}:s);
 const ns=dualRun(frames);
 assert.deepEqual(dualRun(frames),ns);
 assert.ok(ns.some(n=>n.t>2.5));
});
test('dual mute and empty hand frame suppress events',()=>{
 const s=dual(fixture(),fixture()).map(x=>({...x,hands:{...x.hands,R:{...x.hands.R,buttons:{mute:true}}}}));
 assert.equal(dualRun(s).length,0);
 assert.equal(dualRun(fixture().map(x=>({t:x.t,hands:{}}))).length,0);
});

// Phrase mode: motion events rather than a clock.
const phrase=(samples,override={})=>run(samples,{articulation:'phrase',...override});
const steps=(seconds,fn)=>Array.from({length:Math.round(seconds*50)},(_,i)=>{
 const t=i/50;return {t,gyro:[fn(t),0,0],accel:[0,0,1],buttons:{}};
});
test('steady motion does not repeatedly attack a stable pitch',()=>{
 const samples=steps(9,()=>3.0);
 const notes=phrase(samples),pulse=run(samples);
 assert.ok(notes.length>=1);
 assert.ok(!notes.some(n=>n.t>6));
 assert.ok(pulse.filter(n=>n.t>6).length>8);
 assert.ok(notes.every(n=>n.articulation==='phrase'&&n.duration>=.60));
});
test('phrases recover after a pause and respond to direction changes',()=>{
 const samples=steps(8,t=>t<1.0?3:t<2.4?0:t<3.6?-3:t<5?3:0);
 const notes=phrase(samples);
 assert.ok(notes.filter(n=>n.reason==='onset').length>=2);
 assert.ok(notes.some(n=>n.reason==='turn'));
 assert.ok(!notes.some(n=>n.t>6));
 assert.deepEqual(notes,phrase(samples));
 assert.ok(notes.every((n,i)=>i===0||n.t-notes[i-1].t>=0.46-1e-8));
});
test('accent is possible without directional change; no sustained clock',()=>{
 const samples=steps(6,t=>t<1.5?4:t<2.8?1:t<4.5?4:0);
 const notes=phrase(samples);
 assert.ok(notes.some(n=>n.reason==='accent'));
 assert.ok(notes.filter(n=>n.t>4.8).length===0);
});
test('sparse articulation respects user spacing and rest, mute remain silent',()=>{
 const notes=phrase(fixture(),{minGap:0.85});
 assert.ok(notes.length>=2);
 assert.ok(notes.every((n,i)=>i===0||n.t-notes[i-1].t>=0.85-1e-8));
 assert.deepEqual(phrase(fixture(1,0)),[]);
 assert.deepEqual(phrase(fixture().map(s=>({...s,buttons:{mute:true}}))),[]);
});
test('version 2 recordings still use the old pulse mapping',()=>{
 const {articulation,...oldConfig}=config;
 assert.deepEqual(replay({version:2,config:oldConfig,calibration:cal,samples:fixture()}),run(fixture()));
});
