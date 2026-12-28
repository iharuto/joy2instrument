import test from 'node:test';
import assert from 'node:assert/strict';
import {SCORE,PHRASES,DirectionMap,SwingDetector,Practice,MIDI} from '../lesson.js';
const direction=angle=>[Math.cos(angle*Math.PI/180),Math.sin(angle*Math.PI/180),0,0,0,0];
test('all seven 30-degree rays resolve to distinct pitches, leftward strokes are silent',()=>{
 const m=new DirectionMap();assert.equal(m.classify(direction(0)).degree,null);
 m.setRight(direction(0));m.setUp(direction(90));
 for(let i=0;i<=6;i++){const a=-90+i*30,r=m.classify(direction(a));assert.equal(r.degree,i);assert.ok(Math.abs(r.angle-a)<1e-8);}
 for(const a of [-90.1,90.1,-120,120,180])assert.equal(m.classify(direction(a)).degree,null);
 assert.equal(m.classify([0,0,1,0,0,0]).degree,null);
});
test('each hand learns its own sensor plane, including reversed/native axes',()=>{
 const l=new DirectionMap(),r=new DirectionMap();
 l.setRight([0,-1,0,0,0,0]);l.setUp([0,0,1,0,0,0]);
 r.setRight([1,0,0,0,0,0]);r.setUp([0,1,0,0,0,0]);
 assert.equal(l.classify([0,-1,0,0,0,0]).degree,3);
 assert.equal(r.classify([1,0,0,0,0,0]).degree,3);
 assert.equal(l.classify([0,0,-1,0,0,0]).degree,0);
 assert.equal(r.classify([0,-1,0,0,0,0]).degree,0);
 assert.throws(()=>r.setUp([1,0.1,0,0,0,0]),/区別/);
});
test('oblique basis correctly classifies intermediate directions',()=>{
 const m=new DirectionMap();m.setRight([1,0,0,0,0,0]);m.setUp([.3,Math.sqrt(.91),0,0,0,0]);
 const a=Math.PI/6;assert.equal(m.classify([Math.cos(a)+.3*Math.sin(a),Math.sqrt(.91)*Math.sin(a),0,0,0,0]).degree,4);
});
test('swing detection emits one signed impulse, then re-arms and detects return',()=>{
 const d=new SwingDetector(),cal={accel:[0,0,1],gyro:[0,0,0]};d.reset(cal);
 let t=0;
 const feed=(n,x,y)=>Array.from({length:n},()=>d.update({t:t+=.02,accel:[x,y,1],gyro:[0,0,0]},.35)).filter(Boolean);
 assert.equal(feed(10,0,0).length,0);
 const events=feed(15,.7,0);assert.equal(events.length,1);assert.ok(events[0].vector[0]>.9);
 assert.equal(feed(10,0,0).length,0);
 const reversed=feed(10,-.7,0);assert.equal(reversed.length,1);assert.ok(reversed[0].vector[0]<-.9);
});
test('stationary after a changed gravity direction re-arms instead of staying stuck',()=>{
 const d=new SwingDetector();d.reset({accel:[0,0,1],gyro:[0,0,0]});
 let t=0;const feed=(n,accel,gyro)=>{for(let i=0;i<n;i++)d.update({t:t+=.02,accel,gyro},.35);};
 feed(10,[0,0,1],[0,0,0]);feed(8,[.5,0,.866],[3,0,0]);
 feed(30,[.5,0,.866],[0,0,0]);assert.equal(d.armed,true);
});
test('practice full song: exactly 42 player-triggered events, 48 beats, no automatic playback',()=>{
 assert.equal(SCORE.length,42);assert.equal(SCORE.reduce((a,b)=>a+b.beats,0),48);
 const p=new Practice();const wrong=p.attack(6);assert.equal(wrong.correct,false);assert.equal(p.index,0);
 const sounds=[];
 for(const n of SCORE){const next=p.attack(n.degree);assert.equal(next.correct,true);sounds.push(next.note.midi);}
 assert.deepEqual(sounds,PHRASES.flat().map(d=>MIDI[d]));assert.equal(p.complete,true);
 assert.equal(p.attack(0),null);assert.equal(p.misses,1);
});
test('phrase mode and rhythm assistance work without right-hand input',()=>{
 const p=new Practice();p.reset(3);
 assert.equal(p.index,21);
 for(let i=0;i<7;i++){const e=p.attack(null,{assist:true,bpm:80});assert.equal(e.correct,true);assert.equal(e.note.midi,MIDI[PHRASES[3][i]]);if(i===6)assert.ok(e.note.duration>1);}
 assert.ok(p.complete);
});
