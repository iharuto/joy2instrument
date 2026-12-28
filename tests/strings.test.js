import test from 'node:test';
import assert from 'node:assert/strict';
import {StringInstrument,RelativeIMU,stringLayout} from '../strings.js';
const h=(x=0,y=0)=>({gyro:[0,0,0],accel:[x,0,1+y],buttons:{}});
const frame=(instrument,t,x,y,extra={})=>instrument.step({t,x,y,...extra});
test('harp crosses each string once, in spatial order',()=>{
 const s=new StringInstrument();frame(s,0,2,-1.2);
 assert.deepEqual(frame(s,.1,2,1.2).notes.map(n=>n.midi),[60,62,64,65,67,69,71]);
 assert.deepEqual(frame(s,.2,2,1.2).notes,[]);
 assert.deepEqual(frame(s,.4,2,-1.2).notes.map(n=>n.midi),[71,69,67,65,64,62,60]);
});
test('no harp attack off rail, muted, or after a gap',()=>{
 const s=new StringInstrument();frame(s,0,-.5,-1.2);
 assert.deepEqual(frame(s,.1,-.5,1.2).notes,[]);
 assert.deepEqual(frame(s,.2,2,-1.2,{mute:true}).notes,[]);
 assert.deepEqual(frame(s,.3,2,1.2).notes,[]);
 assert.deepEqual(frame(s,1,2,-1.2).notes,[]);
});
test('violin responds to motion and distance, not a note clock',()=>{
 const s=new StringInstrument(),y=stringLayout('violin')[1].y;
 frame(s,0,3,y,{mode:'violin'});
 const a=frame(s,.1,2,y,{mode:'violin'}).bow;
 const b=frame(s,.2,1,y,{mode:'violin'}).bow;
 assert.ok(a&&b&&b.midi>a.midi);
 assert.equal(frame(s,.3,1,y,{mode:'violin'}).bow,null);
 assert.equal(frame(s,.4,1,2,{mode:'violin'}).bow,null);
});
test('IMU position holds under rest and common movement, resets to origin',()=>{
 const r=new RelativeIMU(),hands={L:h(),R:h()};assert.ok(r.calibrate(hands));
 for(let i=0;i<40;i++){const q=h(i<20?.25:0,.1);r.step(i/50,{L:q,R:q});}
 assert.deepEqual({x:r.x,y:r.y},{x:2,y:0});
 for(let i=40;i<50;i++)r.step(i/50,{L:h(),R:h(.25,.15)});
 assert.ok(r.x>2&&r.y>0);
 r.calibrate(hands);assert.deepEqual({x:r.x,y:r.y},{x:2,y:0});
 assert.equal(r.step(2,{L:h()}),null);
});
test('relative vertical swing can pluck multiple strings',()=>{
 const r=new RelativeIMU(),s=new StringInstrument();r.calibrate({L:h(),R:h()});
 const notes=[];
 for(let i=0;i<50;i++){const t=i/50,p=r.step(t,{L:h(),R:h(0,t<.20?.35:t<.4?-.35:0)});notes.push(...frame(s,t,p.x,p.y).notes);}
 assert.ok(notes.length>=2);assert.ok(notes.some(n=>n.midi===67));
});
