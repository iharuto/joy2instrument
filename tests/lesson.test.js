import test from 'node:test';
import assert from 'node:assert/strict';
import {SCORE,PHRASES,PitchGuide,StrokeDetector,Practice,MIDI} from '../lesson.js';
const pose=degrees=>[Math.sin(degrees*Math.PI/180),0,Math.cos(degrees*Math.PI/180)];
test('calibrated right-hand tilt gives 7 ordered reproducible pitches',()=>{
 const g=new PitchGuide();g.setLow(pose(0));g.setHigh(pose(60));
 for(let i=0;i<=6;i++){for(let j=0;j<20;j++)g.update(pose(i*10));assert.equal(g.degree,i);}
 for(let i=6;i>=0;i--){for(let j=0;j<20;j++)g.update(pose(i*10));assert.equal(g.degree,i);}
 assert.throws(()=>{g.setLow(pose(0));g.setHigh(pose(5));},/傾けて/);
});
test('swing produces one note and requires stillness to re-arm',()=>{
 const d=new StrokeDetector();
 assert.equal(d.update(0,0),false);
 assert.equal(d.update(.1,2),true);
 assert.equal(d.update(.2,2),false);
 assert.equal(d.update(.5,2),false);
 assert.equal(d.update(.6,0),false);
 assert.equal(d.update(.8,2),true);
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
