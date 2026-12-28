import test from 'node:test';
import assert from 'node:assert/strict';
import {StrokeDetector,makeMotif,nearestStart,MOTIFS,beatSeconds} from '../groove.js';
const cal={gyro:[0,0,0],accel:[0,0,1]};
const run=(fn,input='auto')=>{
 const d=new StrokeDetector();d.reset(cal);
 const gestures=[];
 for(let i=0;i<300;i++){const t=i/50,[gyro,accel]=fn(t);const g=d.step({t,gyro,accel},{input});if(g)gestures.push(g);}
 return gestures;
};
const h=(gyro=[0,0,0],accel=[0,0,1])=>[gyro,accel];
test('no repeated phrase during constant motion, no gesture at rest',()=>{
 assert.deepEqual(run(()=>h()),[]);
 const gestures=run(t=>h([t<.5?0:3,0,0]));
 assert.equal(gestures.length,1);assert.equal(gestures[0].kind,'line');
});
test('one circular rotational gesture, either direction or plane, gives the same motif',()=>{
 for(const direction of [-1,1])for(const plane of [0,1,2]){
   const gens=run(t=>{
     if(t<.3||t>1.4)return h();
     const angle=direction*(t-.3)/1.1*2*Math.PI,v=[0,0,0];
     v[plane]=2.7*Math.cos(angle);v[(plane+1)%3]=2.7*Math.sin(angle);return h(v);
   });
   assert.equal(gens.length,1);assert.equal(gens[0].kind,'circle');
 }
});
test('a translation-like rotating acceleration vector also detects a circle',()=>{
 const g=run(t=>{
   if(t<.3||t>1.4)return h();
   const angle=(t-.3)/1.1*2*Math.PI;
   return h([0,0,0],[.7*Math.cos(angle),.7*Math.sin(angle),1]);
 },'accel');
 assert.deepEqual(g.map(e=>e.kind),['circle']);
});
test('straight and zigzag gestures use entire strokes, without a direction-sign mapping',()=>{
 for(const sign of [-1,1]){
  const line=run(t=>h([t<.3||t>.65?0:sign*2.7,0,0]));
  assert.deepEqual(line.map(g=>g.kind),['line']);
 }
 const zig=run(t=>h([t<.3||t>1.25?0:(Math.floor((t-.3)/.25)%2===0?1:-1)*2.7,0,0]));
 assert.deepEqual(zig.map(g=>g.kind),['zigzag']);
});
test('a half-circle does not falsely trigger the circle motif',()=>{
 const g=run(t=>t<.3||t>1.1?h():h([2.7*Math.cos((t-.3)/.8*Math.PI),2.7*Math.sin((t-.3)/.8*Math.PI),0]));
 assert.equal(g.length,1);assert.notEqual(g[0].kind,'circle');
});
test('motifs are short, syncopated, harmonic and deterministic',()=>{
 for(const side of ['L','R'])for(const kind of MOTIFS){
  const event=makeMotif({side,kind,t:2});
  assert.deepEqual(event,makeMotif({side,kind,t:2}));
  const notes=event.filter(e=>e.type==='note');
  assert.ok(notes.length>=3&&notes.length<=4);
  assert.ok(notes.every(e=>e.t>=2&&e.t+e.duration<3.1));
  assert.ok(notes.every(e=>[0,3,5,7,10].includes((e.midi-57+120)%12)));
  assert.ok(event.some(e=>e.type==='drum'));
  const spacings=notes.slice(1).map((n,i)=>n.t-notes[i].t);
  assert.ok(new Set(spacings).size>1);
 }
});
test('strength changes accent, not motif pitch or rhythm',()=>{
 const a=makeMotif({side:'R',kind:'circle',strength:.2}),b=makeMotif({side:'R',kind:'circle',strength:.9});
 assert.deepEqual(a.map(e=>[e.t,e.midi,e.drum]),b.map(e=>[e.t,e.midi,e.drum]));
 assert.ok(a.every((e,i)=>e.velocity<b[i].velocity));
});
test('common rhythmic grid bounds timing delay and supports unsnapped play',()=>{
 const start=nearestStart(5.07,5,120,true);
 assert.equal(start,5.125);assert.ok(start-5.07<beatSeconds(120)/4);
 assert.equal(nearestStart(5.07,5,120,false),5.07);
 assert.equal(nearestStart(5,5,120,true),5);
});
