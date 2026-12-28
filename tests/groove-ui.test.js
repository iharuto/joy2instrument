import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createGrooveUI} from '../groove-ui.js';
import {makeMotif} from '../groove.js';
test('mouse presets, overlapping complete riffs, pattern highlighting and optional beat',()=>{
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 const els=Object.fromEntries([...html.matchAll(/id="([^"]+)"/g)].map(m=>[m[1],{value:'',checked:false,textContent:'',attributes:{},setAttribute(k,v){this.attributes[k]=v;}}]));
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
 const beforeOverlap=events.length,cancelCount=cancellations.length;
 els.R_line.onclick();els.bank_50.onclick();assert.match(els.groovePhraseR.textContent,/#50/);
 assert.equal(els.bank_50.attributes['data-r'],'true');
 assert.equal(els.bank_23.attributes['data-r'],'false');
 assert.match(els.grooveLayersR.textContent,/2/);
 for(let i=0;i<65;i++){t+=.02;ui.frame(t,{});}
 const scheduled=events.slice(beforeOverlap).filter(e=>e.type==='note');
 const countA=makeMotif({side:'R',kind:'line',variant:2}).filter(e=>e.type==='note').length;
 const countB=makeMotif({side:'R',kind:'tap',variant:9}).filter(e=>e.type==='note').length;
 assert.equal(scheduled.filter(e=>e.n.patternId===23).length,countA);
 assert.equal(scheduled.filter(e=>e.n.patternId===50).length,countB);
 assert.equal(cancellations.length,cancelCount);
 assert.match(els.grooveRecent.textContent,/#50/);
 ui.activate(false);
 const count=events.length;els.L_circle.onclick();ui.frame(t+1,{});assert.equal(events.length,count);
});
test('keyboard taps audition multiple complete numbered riffs without cancelling them',()=>{
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 const els=Object.fromEntries([...html.matchAll(/id="([^"]+)"/g)].map(m=>[m[1],{value:'',checked:false,textContent:'',setAttribute(){}}]));
 els.grooveBankSide.value='R';els.grooveBankFamily.value='arc';els.grooveBpm.value='120';
 const previous=Object.getOwnPropertyDescriptor(globalThis,'document');let keydown;
 Object.defineProperty(globalThis,'document',{value:{addEventListener:(kind,fn)=>{if(kind==='keydown')keydown=fn;}},configurable:true});
 const notes=[];let t=1,cancellations=0;
 try{
   const audio={play:n=>notes.push(n),percussion(){},silence(){},silenceGroup(){cancellations++;}};
   const ui=createGrooveUI(id=>els[id],audio,()=>t);ui.activate(true);
   keydown({code:'Digit1',preventDefault(){}});t+=.10;
   keydown({code:'Digit2',preventDefault(){}});t+=.10;
   keydown({code:'Digit0',shiftKey:true,preventDefault(){}});
   for(let i=0;i<70;i++){t+=.02;ui.frame(t,{});}
   assert.equal(notes.filter(n=>n.patternId===11).length,makeMotif({kind:'arc',variant:0}).filter(n=>n.type==='note').length);
   assert.equal(notes.filter(n=>n.patternId===12).length,makeMotif({kind:'arc',variant:1}).filter(n=>n.type==='note').length);
   assert.equal(notes.filter(n=>n.patternId===20&&n.side==='L').length,makeMotif({side:'L',kind:'arc',variant:9}).filter(n=>n.type==='note').length);
   assert.equal(cancellations,0);ui.activate(false);
 }finally{if(previous)Object.defineProperty(globalThis,'document',previous);else delete globalThis.document;}
});
