import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createGrooveUI} from '../groove-ui.js';
test('mouse presets, scheduling, hand-specific cancellation, optional beat',()=>{
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 const els=Object.fromEntries([...html.matchAll(/id="([^"]+)"/g)].map(m=>[m[1],{value:'',checked:false,textContent:'',setAttribute(){}}]));
 Object.assign(els.grooveBpm,{value:'120'});Object.assign(els.grooveKey,{value:'57'});
 els.grooveSync.checked=true;
 let t=10,events=[],cancellations=[];
 const audio={play:(n,timbre,delay,group)=>events.push({type:'note',n,timbre,delay,group}),percussion:(kind,v,delay,group)=>events.push({type:'drum',kind,v,delay,group}),silence(){},silenceGroup:(g,p)=>cancellations.push([g,p])};
 const ui=createGrooveUI(id=>els[id],audio,()=>t);ui.activate(true);
 ui.frame(t,{});assert.equal(events.length,0);
 els.R_circle.onclick();assert.match(els.groovePhraseR.textContent,/まる/);
 assert.ok(events.some(e=>e.type==='note'&&e.group==='groove-R'));
 t+=.20;ui.frame(t,{});
 els.L_zigzag.onclick();assert.match(els.groovePhraseL.textContent,/ジグザグ/);
 for(let i=0;i<50;i++){t+=.02;ui.frame(t,{});}
 assert.ok(events.some(e=>e.group==='groove-L'));assert.ok(events.some(e=>e.group==='groove-R'));
 assert.ok(!events.some(e=>e.group==='groove-beat'));
 const old=events.length;els.grooveBeat.onclick();
 for(let i=0;i<40;i++){t+=.02;ui.frame(t,{});}
 assert.ok(events.slice(old).some(e=>e.group==='groove-beat'));
 els.grooveBeat.onclick();const stopped=events.length;
 for(let i=0;i<50;i++){t+=.02;ui.frame(t,{});}
 assert.equal(events.length,stopped);assert.ok(cancellations.some(c=>c[0]==='groove-beat'));
 els.R_line.onclick();els.R_circle.onclick();assert.ok(cancellations.some(c=>c[0]==='groove-R'&&c[1]));
 ui.activate(false);
 const count=events.length;els.L_circle.onclick();ui.frame(t+1,{});assert.equal(events.length,count);
});
