import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {appFile} from './test_paths.mjs';
const root=path.dirname(fileURLToPath(appFile('program-engine.js')));
const engine=vm.runInNewContext(fs.readFileSync(path.join(root,'program-engine.js'),'utf8')+';AthletePrograms');
const base={start:'2026-12-07',age:25,health:true,available:[0,1,2,3,4,5,6],frequency:2,goal:'strength',level:'intermediate',minutes:75,equipment:'gym',nutrition:'log'};
assert.equal(engine.catalogue.length,36);
for(const entry of engine.catalogue){
  const plan=engine.build({...base,...entry});
  assert.equal(plan.errors.length,0,entry.id+': '+plan.errors.join('; '));
  assert.equal(plan.sessions.length,entry.frequency*12);
  assert(plan.sessions.every(s=>s.moves.length>=3&&s.moves.every(r=>r.sets>0&&r.rest>=0)));
  assert.equal(plan.sessions.filter(s=>s.test).length,entry.goal==='vertical'?2:0);
}
const sports=[{day:2,kind:'volleyball',time:'19:30',minutes:150,active:90,met:6,intensity:'hard'},
 {day:4,kind:'volleyball',time:'20:00',minutes:120,active:80,met:6,intensity:'hard'},
 {day:5,kind:'match',time:'18:30',minutes:180,active:90,met:6,intensity:'hard'}];
const jump=engine.build({...base,goal:'vertical',level:'advanced',available:[0,1],sports});
assert.equal(jump.errors.length,0);
assert.equal(jump.slots.find(s=>s.role==='lower').day,0);
assert.equal(jump.slots.find(s=>s.role==='upper').day,1);
assert(engine.build({...base,frequency:1,available:[4],sports}).errors.length>0,'No heavy full-body session before priority match');
assert(engine.build({...base,available:[0],frequency:3}).errors.length>0);
assert(engine.build({...base,available:[0,2],frequency:2,times:['23:00','17:00','01:00','17:00','17:00','17:00','17:00']}).errors.length>0,'Use clock hours rather than two weekday labels for heavy sessions');
assert(engine.build({...base,available:[0],frequency:1,times:['00:30','17:00','17:00','17:00','17:00','17:00','17:00'],sports:[{day:6,kind:'conditioning',time:'23:30',minutes:120,active:60,met:3,intensity:'easy'}]}).errors.length>0,'Check overlap across Sunday and Monday');
assert(engine.build({...base,sports:[{day:2,kind:'volleyball',time:'19:00',minutes:60,active:120,met:6}]}).errors.length>0,'Active time cannot exceed the session');
assert(engine.build({...base,health:false}).errors.length>0);
assert(engine.build({...base,age:17,supervised:false}).errors.length>0);
assert(engine.build({...base,age:17,supervised:true}).errors.length===0);
assert(engine.build({...base,age:17,supervised:true,nutrition:'estimated'}).errors.length>0);
assert(engine.build({...base,nutrition:'own',own:{p:200,c:null,f:70}}).errors.length>0);
assert(engine.build({...base,goal:'loss',nutrition:'estimated',contextOK:true,sex:'male',weight:60,height:190,energyGoal:'loss'}).errors.length>0);
const novice=engine.build({...base,goal:'vertical',level:'beginner',cleanSkill:true,landingSkill:true,nordicSkill:true});
assert(!novice.sessions.some(s=>s.moves.some(r=>['clean-pull','drop','nordic'].includes(r.exercise))));
const home=engine.build({...base,equipment:'bodyweight'});
assert(!home.sessions.some(s=>s.moves.some(r=>['squat','bench','pulldown','lateral-raise'].includes(r.exercise))));
const short=engine.build({...base,minutes:30});
assert(short.sessions.every(s=>12+s.moves.reduce((n,r)=>n+r.sets*(.65+r.rest/60),0)<=30));
assert(jump.sessions.filter(s=>s.week===12&&s.role==='lower')[0].moves.reduce((n,r)=>n+r.sets,0)<jump.sessions.filter(s=>s.week===6&&s.role==='lower')[0].moves.reduce((n,r)=>n+r.sets,0));
assert.equal(JSON.stringify(engine.build({...base,sports})),JSON.stringify(engine.build({...base,sports})));
const mirror=JSON.parse(fs.readFileSync(path.join(root,'assets/program-catalog.json'),'utf8'));
assert.equal(JSON.stringify(mirror.templates),JSON.stringify(engine.catalogue));
console.log('PASS 36 catalogue variants, phases, equipment, scheduling constraints, prerequisites and short-session budget');
