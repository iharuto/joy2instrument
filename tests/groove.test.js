import test from 'node:test';
import assert from 'node:assert/strict';
import {StrokeDetector,makeMotif,nearestStart,MOTIFS,beatSeconds} from '../groove.js';
const cal={gyro:[0,0,0],accel:[0,0,1]};
const run=fn=>{
 const d=new StrokeDetector();d.reset(cal);
 const gestures=[];
 for(let i=0;i<300;i++){const t=i/50,gyro=fn(t);const g=d.step({t,gyro,accel:[0,0,1]},{axis:'x'});if(g)gestures.push(g);}
 return gestures;
};
test('no repeated phrase during constant motion, no gesture at rest',()=>{
 assert.deepEqual(run(()=>[0,0,0]),[]);
 const gestures=run(t=>[t<.5?0:3,0,0]);
 assert.equal(gestures.length,1);assert.equal(gestures[0].kind,'rise');
});
test('a directional reversal chooses the opposite motif without requiring full rest',()=>{
 const gestures=run(t=>[t<1?0:t<2.2?3:t<3.6?-3:t<4?0:3,0,0]);
 assert.deepEqual(gestures.map(g=>g.kind),['rise','fall','rise']);
});
test('motion perpendicular to selected axis chooses bounce, not random motifs',()=>{
 const gestures=run(t=>[0,t<.5?0:2.8,0]);
 assert.deepEqual(gestures.map(g=>g.kind),['bounce']);
 assert.deepEqual(gestures,run(t=>[0,t<.5?0:2.8,0]));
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
 const a=makeMotif({side:'R',kind:'rise',strength:.2}),b=makeMotif({side:'R',kind:'rise',strength:.9});
 assert.deepEqual(a.map(e=>[e.t,e.midi,e.drum]),b.map(e=>[e.t,e.midi,e.drum]));
 assert.ok(a.every((e,i)=>e.velocity<b[i].velocity));
});
test('common rhythmic grid bounds timing delay and supports unsnapped play',()=>{
 const start=nearestStart(5.07,5,120,true);
 assert.equal(start,5.125);assert.ok(start-5.07<beatSeconds(120)/4);
 assert.equal(nearestStart(5.07,5,120,false),5.07);
 assert.equal(nearestStart(5,5,120,true),5);
});
