'use strict';
let intakeStep=0,intakeOwner=null,intakeTimer=null,intakeOfferOwner=null,intakeApplying=false;
const INTAKE_STEPS=['Je doel','Ervaring & mogelijkheden','Lichaam & dagelijkse beweging','Je sportweek','Voeding','Jouw voorstel'];
function cleanPlannerEvent(item){
  if(!item)return {};
  const origin=typeof item.routinePlanId==='string'?{routinePlanId:item.routinePlanId.slice(0,80)}:{};
  if(!Array.isArray(item.planMoves))return origin;
  const moves=item.planMoves.slice(0,20).filter(r=>r&&Object.hasOwn(exerciseById,r.exercise)&&Number.isInteger(r.sets)&&bounded(r.sets,1,12)&&bounded(r.rest,0,600)).map(r=>({exercise:r.exercise,sets:r.sets,reps:String(r.reps??'').slice(0,40),rir:bounded(r.rir,0,5)?r.rir:null,rest:r.rest,intent:String(r.intent??'').slice(0,200)}));
  return {...origin,planId:String(item.planId??'').slice(0,80),planWeek:bounded(item.planWeek,1,12)?item.planWeek:1,phase:String(item.phase??'').slice(0,70),planMoves:moves,planTest:['baseline','final'].includes(item.planTest)?item.planTest:null};
}
function cleanAthletePlan(value,id){
  const profile=AthletePrograms.clean(value?.profile);
  if(!value||value.version!==AthletePrograms.VERSION||!profile||!isDate(value.start)||!Array.isArray(value.slots)||value.slots.length>4)return null;
  const slots=value.slots.filter(s=>s&&Number.isInteger(s.day)&&bounded(s.day,0,6)&&['full','lower','upper','light'].includes(s.role)&&/^([01]\d|2[0-3]):[0-5]\d$/.test(s.time));
  if(slots.length!==value.slots.length)return null;
  return {id:String(id).slice(0,80),version:AthletePrograms.VERSION,template:String(value.template??'').slice(0,80),name:AthletePrograms.goals[profile.goal],profile,start:value.start,slots,createdAt:String(value.createdAt??'').slice(0,40)};
}
function plannerTestMarkup(date,item){
  if(!item?.planTest)return '';
  const saved=state.freeTests[date];
  return '<div class="test-panel"><div class="row between"><strong>'+(item.planTest==='baseline'?'Nulmeting sprongkracht':'Eindtest sprongkracht')+'</strong><button class="btn small" type="button" data-test-info>Info</button></div><p class="small muted">Na je opwarming, vóór de training. Gebruik bij de eindtest dezelfde meetmethode.</p><button class="btn small primary" type="button" data-test-date="'+date+'" data-test-start="" data-test-kind="free">'+(saved?'Resultaat bekijken':'Resultaat invoeren')+'</button></div>';
}
function eventPlannedMoves(event,date=logDate){
  let rows=event?.planMoves??[];
  if(state.lightSessions[date+'|'+eventLogId(event)])rows=rows.filter(r=>!['nordic','lunge','drop','acceleration'].includes(r.exercise)).map(r=>({...r,sets:Math.max(1,r.sets-1),rir:r.rir===null?null:Math.max(3,r.rir),intent:r.intent+' · Lichte variant: maximaal RPE 6–7, sprongen submaximaal'}));
  return rows.map(r=>[exerciseById[r.exercise]?.name??r.exercise,r.sets+' × '+r.reps,r.rest+' s',(r.rir===null?'Scherp en explosief':'RIR '+r.rir)+' · '+r.intent]);
}
function plannerRecoveryMarkup(date,event){
  if(!event?.planMoves?.length)return '';
  const assessment=recoveryAssessment(date),active=state.lightSessions[date+'|'+eventLogId(event)];
  const started=(state.logs[date]?.sets??[]).some(s=>s.session===eventLogId(event));
  return '<div class="notice small">'+recoverySummary(date)+(active?'<p>Lichte variant gekozen: minder sets, geen Nordics, lunges, drop jumps of sprints. Kracht maximaal RPE 6–7 en sprongen submaximaal.</p>':'<p>Controleer je gevoel en techniek in de opwarming. Je kunt vóór het laden een lichtere sessie kiezen.</p>')+
    (!started&&!['hold','urgent'].includes(assessment.level)?'<button class="btn small" type="button" data-plan-light="'+escapeHTML(event.id)+'" data-plan-light-date="'+date+'">'+(active?'Oorspronkelijk plan gebruiken':'Kies lichte variant')+'</button>':'')+'</div>';
}
function plannerMetaFromRecords(data,id,value){
  if(id==='athlete:intake')data.athleteIntake=AthletePrograms.clean(value);
  if(id==='athlete:draft')data.intakeDraft=value&&typeof value==='object'?{...AthletePrograms.clean(value),step:Math.max(0,Math.min(5,Number(value.step)||0))}:null;
  if(id==='athlete:prompted')data.intakePrompted=value===true;
  if(id.startsWith('athlete:plan:')){const p=cleanAthletePlan(value,id.slice(13));if(p)data.athletePlans[p.id]=p;}
  if(id==='athlete:active')data.athletePlanId=typeof value==='string'?value:null;
  if(id.startsWith('athlete:light:')&&value===true)data.lightSessions[id.slice(14)]=true;
  if(id.startsWith('nutritionTarget:')&&isDate(id.slice(16))&&value&&['p','c','f','kcal'].every(k=>bounded(value[k],0,10000)))data.dailyTargets[id.slice(16)]=value;
}
function plannerRecords(data){
  const rows=[];
  for(const [id,value] of [['athlete:intake',data.athleteIntake],['athlete:draft',data.intakeDraft],['athlete:prompted',data.intakePrompted],['athlete:active',data.athletePlanId]])if(value)rows.push(storeItem('meta',id,value));
  for(const [id,value] of Object.entries(data.athletePlans??{}))rows.push(storeItem('meta','athlete:plan:'+id,value));
  for(const [date,value] of Object.entries(data.dailyTargets??{}))rows.push(storeItem('meta','nutritionTarget:'+date,value));
  for(const [key,value] of Object.entries(data.lightSessions??{}))if(value===true)rows.push(storeItem('meta','athlete:light:'+key,true));
  return rows;
}
function cleanPlannerState(data,safe){
  safe.athleteIntake=AthletePrograms.clean(data.athleteIntake);
  safe.intakeDraft=data.intakeDraft?{...AthletePrograms.clean(data.intakeDraft),step:Math.max(0,Math.min(5,Number(data.intakeDraft.step)||0))}:null;
  safe.intakePrompted=data.intakePrompted===true;
  safe.athletePlanId=typeof data.athletePlanId==='string'?data.athletePlanId:null;
  for(const [key,v] of Object.entries(data.lightSessions??{}))if(v===true&&isDate(key.slice(0,10))&&sessionIdValid(key.slice(11)))safe.lightSessions[key]=true;
  for(const [id,value] of Object.entries(data.athletePlans??{})){const p=cleanAthletePlan(value,id);if(p)safe.athletePlans[id]=p;}
  for(const [date,t] of Object.entries(data.dailyTargets??{}))if(isDate(date)&&t&&['kcal','p','c','f'].every(k=>bounded(t[k],0,10000)))safe.dailyTargets[date]=t;
}
function renderPlanner(){
  const host=$('planner-home');if(!host||$('training').hidden)return;
  const plan=state.athletePlans[state.athletePlanId];
  const events=Object.entries(state.events).flatMap(([date,items])=>items.filter(e=>e.planId===plan?.id).map(e=>({...e,date}))).sort((a,b)=>a.date.localeCompare(b.date));
  const completed=events.filter(e=>e.done).length;
  host.innerHTML='<div class="planner-heading"><div><p class="eyebrow">JOUW DOEL, JOUW SPORTWEEK</p><h1>Mijn programma</h1><p class="muted">Een plan dat aansluit op je ervaring, mogelijkheden en andere sporten.</p></div><button class="btn primary" type="button" data-open-intake>'+(plan?'Intake en plan aanpassen':'Maak mijn plan')+'</button></div>'+
    (plan?'<article class="card"><div class="row between"><div><span class="pill">12 weken</span><h2 class="spaced">'+escapeHTML(plan.name)+'</h2><p class="muted">'+fmtDate(plan.start)+' – '+fmtDate(plusDay(plan.start,83))+' · '+plan.slots.length+' gymsessies per week · '+AthletePrograms.levels[plan.profile.level]+'</p></div><span class="pill ok">'+completed+' / '+events.length+' gymsessies voltooid</span></div><div class="plan-phases">'+[1,5,9,11].map(w=>'<div><strong>Week '+w+(w===1?'–3':w===5?'–7':w===9?'–10':'–12')+'</strong><span>'+escapeHTML(AthletePrograms.phase(plan.profile.goal,w).name)+'</span></div>').join('')+'</div><p class="small muted">Week 4 en 8: herstel en voortgang beoordelen. Je plan wordt niet ongemerkt gewijzigd.</p></article><article class="card"><div class="row between"><h3>Je trainingsweken</h3><select id="planner-week" aria-label="Trainingsweek">'+Array.from({length:12},(_,i)=>'<option value="'+(i+1)+'"'+(Number(host.dataset.week||1)===i+1?' selected':'')+'>Week '+(i+1)+'</option>').join('')+'</select></div><div id="planner-week-sessions" class="list spaced">'+plannerWeekMarkup(events,Number(host.dataset.week||1))+'</div></article>':
    '<article class="card planner-welcome"><h2>Begin met een korte kennismaking</h2><p>Vertel wat je wilt bereiken en wanneer je al sport. Bekijk daarna je voorstel voor training en voeding, voordat je het toepast.</p><div class="goal-preview">'+Object.values(AthletePrograms.goals).map(name=>'<span>'+name+'</span>').join('')+'</div><p class="small muted">36 basisvarianten met oefenalternatieven. De inhoud is gebaseerd op onderzoek en nog niet onafhankelijk beoordeeld.</p></article>')+
    '<details class="card"><summary>Je training uitvoeren en opbouwen</summary><p>Begin met ongeveer 8–15 minuten opwarming: rustig bewegen, dynamische bewegingen en afzonderlijke opbouwsets voor zware oefeningen. Doe sprongen en ander explosief werk voordat je vermoeid raakt.</p><p>Kies bij krachtwerk een gewicht waarmee je de voorgeschreven herhalingen met de aangegeven reserve haalt. RIR 2 betekent ongeveer twee goede herhalingen over. Haal je alle sets aan de bovenkant van het bereik met dezelfde reserve, verhoog dan met de kleinste passende stap. Bij powerwerk gaan snelheid en controle voor meer gewicht.</p><p>Weken 4 en 8 zijn herstelcontroles. Bij aanhoudende vermoeidheid kun je in My Gym vóór het laden een lichte variant kiezen. Gemiste sessies worden niet automatisch naast een wedstrijd gepropt. Noteer pijn of ziekte bij Herstel.</p><p>Het systeem volgt een vastgelegd plan. Het verhoogt je gewichten niet stilzwijgend op basis van een horlogescore.</p></details>'+
    '<details class="card"><summary>Hoe worden je programma en voedingsdoelen gekozen?</summary><p>Het systeem kiest een sjabloon op basis van je doel, ervaring en aantal gymsessies. Het houdt rekening met beschikbare tijd, materiaal, zware sportmomenten en wedstrijden. Onhaalbare combinaties worden uitgelegd.</p><p>De voedingsschatting gebruikt je lichaamsgegevens en werkelijk actieve sportminuten. Je kiest zelf berekende doelen, eigen doelen of alleen registreren. Het zijn vertrekpunten die je later kunt bijstellen.</p><p class="small"><a href="https://pubmed.ncbi.nlm.nih.gov/41843416/">ACSM 2026</a> · <a href="https://pubmed.ncbi.nlm.nih.gov/32874101/">Sprongtraining bij volleybal</a> · <a href="https://bjsm.bmj.com/content/57/17/1073">Energiebeschikbaarheid in sport</a></p></details>';
  const legacy=$('legacy-program');if(legacy)legacy.hidden=!state.program;
  $('planner-week')?.addEventListener('change',e=>{host.dataset.week=e.target.value;$('planner-week-sessions').innerHTML=plannerWeekMarkup(events,Number(e.target.value));});
}
function plannerWeekMarkup(events,week){
  return events.filter(e=>e.planWeek===week).map(e=>'<details class="plan-session"><summary><span>'+DAYS[weekday(e.date)]+' '+fmtDate(e.date)+' · '+e.time+'</span><strong>'+(e.done?'✓ ':'')+escapeHTML(e.title.split(' · ')[0])+'</strong></summary><p class="small muted">'+escapeHTML(e.phase)+' · '+e.minutes+' minuten inclusief opwarming</p>'+plannerTestMarkup(e.date,e)+'<div class="list">'+eventPlannedMoves(e,e.date).map(moveMarkup).join('')+'</div><div class="actions spaced"><button class="btn primary small" data-log-date="'+e.date+'" data-log-session="'+escapeHTML(eventLogId(e))+'">Open in My Gym</button><button class="btn small" data-open-agenda="'+e.date+'">Bekijk in agenda</button></div></details>').join('')||'<p class="muted">Geen sessies voor deze week.</p>';
}
function readIntake(){
  const form=$('intake-form'),raw={};
  for(const name of ['goal','level','frequency','minutes','equipment','start','measuredOn','age','weight','height','fat','method','sex','pal','nutrition','energyGoal','notes'])raw[name]=value(form,name);
  for(const name of ['health','contextOK','supervised','cleanSkill','landingSkill','nordicSkill','outdoor'])raw[name]=field(form,name).checked;
  raw.own=Object.fromEntries(['p','c','f'].map(k=>[k,value(form,'own-'+k)]));
  raw.available=all('#intake-form [name=available]:checked').map(i=>Number(i.value));
  raw.times=all('#intake-form [data-available-time]').map(i=>i.value);
  raw.sports=all('#intake-form .intake-sport').map(row=>{
    const get=key=>row.querySelector('[data-sport-field="'+key+'"]').value;
    return {day:Number(row.dataset.day),kind:get('kind'),title:get('title'),time:get('time'),minutes:get('minutes'),active:get('active'),intensity:get('intensity'),met:get('met'),priority:row.querySelector('[data-sport-field=priority]').checked};
  }).filter(s=>s.kind);
  if(Number(raw.age)<18)raw.fat=null;
  if(raw.goal!=='loss'&&raw.energyGoal==='loss')raw.energyGoal='maintain';
  return {...AthletePrograms.clean(raw),step:intakeStep};
}
function sportRow(day,s={}){
  return '<div class="intake-sport" data-day="'+day+'"><div class="fields"><label>Activiteit<select data-sport-field="kind"><option value="">Geen activiteit in deze regel</option>'+Object.entries(SPORTS).filter(([k])=>k!=='strength').map(([k,label])=>'<option value="'+k+'"'+(s.kind===k?' selected':'')+'>'+label+'</option>').join('')+'</select></label><label>Naam (optioneel)<input data-sport-field="title" maxlength="90" value="'+escapeHTML(s.title??'')+'"></label><label>Startuur<input type="time" data-sport-field="time" value="'+(s.time??'19:00')+'"></label><label>Totale duur (min)<input type="number" min="1" max="480" data-sport-field="minutes" value="'+(s.minutes??'')+'"></label><label>Werkelijk actief (min)<input type="number" min="0" max="480" data-sport-field="active" value="'+(s.active??'')+'"><small>Zonder wachten, reizen of op de bank zitten.</small></label><label>Belasting<select data-sport-field="intensity">'+[['easy','Rustig'],['moderate','Matig'],['hard','Zwaar']].map(([k,v])=>'<option value="'+k+'"'+((s.intensity??'moderate')===k?' selected':'')+'>'+v+'</option>').join('')+'</select></label><label>Intensiteit voor energie<select data-sport-field="met"><option value="">Nog onbekend</option>'+MET_OPTIONS.map(([k,label])=>'<option value="'+k+'"'+(s.met===k?' selected':'')+'>'+label+'</option>').join('')+'</select></label></div><div class="row between spaced"><label class="row"><input type="checkbox" data-sport-field="priority"'+(s.priority?' checked':'')+'>Prioriteitswedstrijd of belangrijk sportmoment</label><button class="btn small" type="button" data-remove-sport>Regel verwijderen</button></div></div>';
}
function fillIntake(p){
  const form=$('intake-form');form.reset();
  for(const name of ['goal','level','frequency','minutes','equipment','start','measuredOn','age','weight','height','fat','method','sex','pal','nutrition','energyGoal','notes'])field(form,name).value=p[name]??'';
  if(!value(form,'measuredOn'))field(form,'measuredOn').value=current;
  for(const name of ['health','contextOK','supervised','cleanSkill','landingSkill','nordicSkill','outdoor'])field(form,name).checked=p[name]===true;
  for(const k of ['p','c','f'])field(form,'own-'+k).value=p.own?.[k]??'';
  for(const input of all('#intake-form [name=available]'))input.checked=p.available.includes(Number(input.value));
  all('#intake-form [data-available-time]').forEach((input,i)=>input.value=p.times[i]);
  $('intake-sports').innerHTML=DAYS.map((day,i)=>'<details class="intake-sport-day"'+(p.sports.some(s=>s.day===i)?' open':'')+'><summary>'+day+' <span class="muted">'+(p.sports.filter(s=>s.day===i).length||'Geen vaste sport')+'</span></summary><div data-sport-day="'+i+'">'+p.sports.filter(s=>s.day===i).map(s=>sportRow(i,s)).join('')+'</div><button class="btn small spaced" type="button" data-add-sport="'+i+'">+ Activiteit op '+day.toLowerCase()+'</button></details>').join('');
}
function openIntake(){
  if(!canUseApp())return;
  stopTour();clearTimeout(intakeTimer);intakeOwner=accountUser.id;
  const previous=state.intakeDraft??state.athleteIntake;
  const p=previous??AthletePrograms.clean({start:weekday(current)===0?current:plusDay(weekMonday(current),7),goal:'strength',level:'beginner',frequency:2,minutes:60,equipment:'gym',nutrition:'log'});
  fillIntake(p);intakeStep=Math.max(0,Math.min(5,previous?.step??0));
  $('intake-dialog').showModal();showIntakeStep();
}
function showIntakeStep(){
  for(const step of all('.intake-step'))step.hidden=Number(step.dataset.step)!==intakeStep;
  $('intake-step-title').textContent=INTAKE_STEPS[intakeStep];$('intake-count').textContent='KENNISMAKING · '+(intakeStep+1)+' VAN '+INTAKE_STEPS.length;
  $('intake-progress').value=intakeStep+1;$('intake-back').disabled=intakeStep===0;$('intake-next').hidden=intakeStep===5;$('intake-apply').hidden=intakeStep!==5;
  $('intake-status').textContent='';syncIntakeFields();
  if(intakeStep===5)renderIntakePreview();
  $('intake-dialog').scrollTop=0;focusInput($('intake-step-title'));
}
function syncIntakeFields(){
  const form=$('intake-form'),mode=value(form,'nutrition'),age=number(form,'age');
  $('intake-estimated').hidden=mode!=='estimated';$('intake-own').hidden=mode!=='own';$('intake-youth').hidden=!(age!==null&&age<18);
  $('intake-fat-label').hidden=age!==null&&age<18;
  field(form,'energyGoal').querySelector('[value=loss]').hidden=value(form,'goal')!=='loss';
  if(value(form,'goal')!=='loss'&&value(form,'energyGoal')==='loss')field(form,'energyGoal').value='maintain';
}
function persistIntake(){
  clearTimeout(intakeTimer);if(!canUseApp()||intakeOwner!==accountUser.id||intakeApplying)return;
  const draft=readIntake();state.intakeDraft=draft;
  void saveStatus(null,'',storeItem('meta','athlete:draft',draft));
}
function intakeNutritionProfile(p){
  return cleanNutritionProfile({...p,date:p.measuredOn||current,proteinFactor:p.energyGoal==='loss'?2:1.8,goal:p.energyGoal,contextOK:p.contextOK,version:2});
}
function previewIntakeData(result){
  const p=result.profile,events={};
  for(const [date,items] of Object.entries(state.events))if(date>=p.start&&date<=plusDay(p.start,83))events[date]=items.filter(e=>!(e.planId||e.routinePlanId)||date<current||e.done||plannerEventStarted(date,e));
  for(const s of result.sessions)(events[s.date]??=[]).push({...s,id:'preview-'+s.date,done:false});
  for(let i=0;i<84;i++){
    const date=plusDay(p.start,i);
    for(const s of p.sports.filter(s=>s.day===weekday(date)))if(!(events[date]??[]).some(e=>e.kind===s.kind&&e.time===s.time))(events[date]??=[]).push({...s,id:'sport-'+s.day+'-'+p.sports.indexOf(s),done:false});
  }
  const data={...state,program:null,nutritionProfile:intakeNutritionProfile(p),events,nutritionActivities:{...state.nutritionActivities}};
  for(const [date,items] of Object.entries(events))for(const e of items){
    const pattern=p.sports.find(s=>s.day===weekday(date)&&s.kind===e.kind&&s.time===e.time),session='event:'+e.id,isNewGym=e.id.startsWith('preview-');
    const minutes=isNewGym?Math.round(e.minutes*.65):pattern?.active,met=isNewGym?3.5:pattern?.met;
    if(minutes!=null&&met!=null)data.nutritionActivities[nutritionActivityKey(date,session)]={date,session,minutes,met};
  }
  return data;
}
function plannerEventStarted(date,event){return !!state.workouts[gymKey(date,eventLogId(event))]||(state.logs[date]?.sets??[]).some(row=>row.session===eventLogId(event));}
function buildUserPlan(raw){
  const result=AthletePrograms.build(raw);if(result.errors.length)return result;
  const p=result.profile,existing=Object.entries(state.events).flatMap(([date,items])=>items.map(e=>({...e,date}))),kept=[];
  result.sessions=result.sessions.filter(s=>{
    const prior=existing.find(e=>e.planId&&e.date===s.date&&e.time===s.time&&(e.done||plannerEventStarted(e.date,e)));
    if(prior)kept.push(prior);return !prior;
  });
  if(kept.length)result.warnings.push(kept.length+' al gestarte of afgeronde programmasessie(s) blijven op hun eigen tijdstip staan. Daar wordt geen tweede gymsessie toegevoegd.');
  for(const s of result.sessions){
    const start=Date.parse(s.date+'T'+s.time+':00Z'),end=start+s.minutes*60000,heavy=['full','lower'].includes(s.role);
    for(const e of existing){
      if(e.planId||e.routinePlanId)continue;
      if(!e.time){
        if(e.date===s.date)result.errors.push('Vul eerst het startuur in van '+e.title+' op '+fmtDate(e.date)+', zodat overlap kan worden gecontroleerd.');
        else if(heavy&&e.kind==='match'&&Math.abs(delta(e.date,s.date))<=2)result.errors.push('De wedstrijd op '+fmtDate(e.date)+' heeft nog geen startuur. Vul dat eerst aan.');
        continue;
      }
      const eventStart=Date.parse(e.date+'T'+e.time+':00Z'),eventEnd=eventStart+(e.minutes??90)*60000,hours=(eventStart-start)/3600000;
      if(start<eventEnd&&end>eventStart)result.errors.push('De gymsessie op '+fmtDate(s.date)+' overlapt met '+e.title+'. Pas je tijdstip of agenda aan.');
      if(heavy&&e.kind==='match'&&((hours>=0&&hours<48)||(hours<0&&hours>-30)))result.errors.push('De beensessie op '+fmtDate(s.date)+' staat te dicht bij '+e.title+' op '+fmtDate(e.date)+'. Kies een andere gymdag of pas je planning aan.');
      if(heavy&&e.kind==='strength'&&Math.abs(hours)<48)result.warnings.push('Er staat ook een eigen gymsessie dicht bij '+fmtDate(s.date)+'. Controleer zelf de totale beenbelasting.');
    }
  }
  result.errors=[...new Set(result.errors)];result.warnings=[...new Set(result.warnings)];
  if(p.goal==='vertical'){
    result.sessions.forEach(s=>s.test=null);
    const lower=result.sessions.filter(s=>['full','lower'].includes(s.role));if(lower.length){lower[0].test='baseline';lower.at(-1).test='final';}
  }
  return result;
}
function renderIntakePreview(){
  const raw=readIntake(),result=buildUserPlan(raw),p=result.profile,box=$('intake-preview');
  if(result.errors.length){box.innerHTML='<div class="notice error"><strong>Dit vraagt nog een aanpassing</strong><ul>'+result.errors.map(e=>'<li>'+escapeHTML(e)+'</li>').join('')+'</ul></div>';$('intake-apply').disabled=true;return;}
  $('intake-apply').disabled=false;
  const data=previewIntakeData(result);
  box.innerHTML='<h3>'+AthletePrograms.goals[p.goal]+'</h3><p>'+AthletePrograms.levels[p.level]+' · 12 weken · '+p.frequency+' sessies van maximaal '+p.minutes+' minuten</p><div class="proposal-slots">'+result.slots.map(s=>'<div><strong>'+DAYS[s.day]+'</strong><span>'+s.time+' · '+({full:'Full body',lower:'Benen & kracht',upper:'Bovenlichaam',light:'Lichte power & romp'}[s.role])+'</span></div>').join('')+'</div>'+
    (result.warnings.length?'<div class="notice"><ul>'+result.warnings.map(w=>'<li>'+escapeHTML(w)+'</li>').join('')+'</ul></div>':'')+
    '<p class="small muted">Opwarming inbegrepen. RIR betekent hoeveel technisch goede herhalingen je ongeveer overhoudt. Weken 4 en 8 zijn herstelcontroles; de laatste twee weken van een sprongplan bouwen het volume af.</p>'+
    '<h3>Voeding voor je eerste week</h3>'+(p.nutrition==='estimated'?'<p class="small muted">Persoonlijke startschatting: '+(p.energyGoal==='loss'?'10% onder geschat onderhoud':p.energyGoal==='gain'?'5% boven geschat onderhoud':'geschat onderhoud')+'. Gym: actieve tijd voorlopig 65% van de sessieduur bij 3,5 MET. Controleer en verfijn dit later; pauzes tellen niet als onafgebroken inspanning.</p><div class="scroll"><table><thead><tr><th>Dag</th><th>Energie</th><th>Eiwit</th><th>Koolh.</th><th>Vet</th></tr></thead><tbody>'+Array.from({length:7},(_,i)=>{const date=plusDay(p.start,i),g=nutritionEstimate(date,data);return '<tr><th>'+DAYS[weekday(date)]+'</th>'+(g.ready?'<td>'+num(g.kcal,0)+' kcal</td><td>'+g.p+' g</td><td>'+g.c+' g</td><td>'+g.f+' g</td>':'<td colspan="4">'+escapeHTML(g.reason)+'</td>')+'</tr>';}).join('')+'</tbody></table></div><p class="small muted">De formule en sportminuten geven een schatting. Bekijk de trend in herstel, functioneren en eventueel gewicht over meerdere weken. Geen automatische calorieverlaging bij één afwijkende dag.</p>':p.nutrition==='own'?'<p>Je eigen dagdoelen: '+p.own.p+' g eiwit, '+p.own.c+' g koolhydraten, '+p.own.f+' g vet. Zelfgekozen doelen zijn geen berekende behoefte.</p>':'<p>Je registreert voeding zonder calorie- of gewichtsdoelen. Je kunt later een andere aanpak kiezen.</p>')+
    '<details class="spaced"><summary>Voorbeeld van je eerste nieuwe gymsessie</summary>'+(result.sessions[0]?.moves??[]).map(r=>'<div class="proposal-move"><strong>'+escapeHTML(exerciseById[r.exercise]?.name??r.exercise)+'</strong><span>'+r.sets+' × '+r.reps+' · '+(r.rir===null?'Explosief':'RIR '+r.rir)+' · '+r.rest+' s rust</span></div>').join('')+'</details><p class="small muted spaced">Onderzoeksbasis, nog geen onafhankelijke inhoudelijke beoordeling. Deze automatische route behandelt geen blessures. Bestaande logs blijven behouden; toekomstige ongebruikte sessies van je vorige gegenereerde plan worden vervangen.</p>';
}
async function applyIntake(){
  if(intakeApplying||!canUseApp()||intakeOwner!==accountUser.id)return;
  const owner=accountUser.id,raw=readIntake(),result=buildUserPlan(raw);
  if(result.errors.length){renderIntakePreview();return;}
  const p=result.profile;
  if(delta(p.start,current)<-7){typedAccountStatus('intake-status','Kies een startdatum vanaf maximaal zeven dagen geleden. Oudere geschiedenis wordt niet opnieuw ingepland.','error');return;}
  intakeApplying=true;clearTimeout(intakeTimer);$('intake-apply').disabled=true;
  try{
    const id=uid(),changes=[],events={...state.events};
    for(const [date,items] of Object.entries(events)){
      events[date]=items.filter(e=>{
        const replace=(e.planId||e.routinePlanId)&&date>=current&&date>=p.start&&!e.done&&!plannerEventStarted(date,e);
        if(replace)changes.push(removeItem('event',e.id,date));return !replace;
      });
    }
    const generated=[];
    for(const s of result.sessions)generated.push({date:s.date,event:cleanEvent({...s,id:uid(),planId:id,planWeek:s.week,planMoves:s.moves,planTest:s.test,note:s.phase,done:false})});
    // Keep recurring activities separate from generated workouts. Reuse an identical
    // existing sport rather than duplicating the user's manually planned session.
    for(let i=0;i<84;i++){
      const date=plusDay(p.start,i);
      for(const s of p.sports.filter(s=>s.day===weekday(date))){
        const existing=(events[date]??[]).find(e=>e.kind===s.kind&&e.time===s.time);
        if(!existing)generated.push({date,event:cleanEvent({...s,id:uid(),routinePlanId:id,note:'Vaste activiteit uit je intake',done:false})});
      }
    }
    for(const {date,event} of generated){(events[date]??=[]).push(event);changes.push(storedListItem('event',event,date));}
    const plan={id,version:AthletePrograms.VERSION,template:result.template,name:AthletePrograms.goals[p.goal],start:p.start,createdAt:new Date().toISOString(),slots:result.slots,profile:p};
    const preview={...state,program:state.program?{...state.program,stopBefore:p.start}:null,events,nutritionProfile:p.nutrition==='estimated'?intakeNutritionProfile(p):state.nutritionProfile,nutritionActivities:{...state.nutritionActivities}};
    for(const {date,event:e} of generated){
      const pattern=p.sports.find(s=>s.day===weekday(date)&&s.kind===e.kind&&s.time===e.time),session=eventLogId(e);
      const minutes=e.kind==='strength'?Math.round(p.minutes*.65):pattern?.active,met=e.kind==='strength'?3.5:pattern?.met;
      if(minutes!=null&&met!=null){const key=nutritionActivityKey(date,session),row={date,session,minutes,met};preview.nutritionActivities[key]=row;changes.push(storeItem('meta','nutritionActivity:'+key,row));}
    }
    // Existing matching sport events need the user's confirmed intake minutes too.
    for(const [date,items] of Object.entries(events))if(date>=p.start&&date<=plusDay(p.start,83))for(const e of items){
      const pattern=p.sports.find(s=>s.day===weekday(date)&&s.kind===e.kind&&s.time===e.time);
      if(pattern&&pattern.active!==null&&pattern.met!==null){const key=nutritionActivityKey(date,eventLogId(e)),row={date,session:eventLogId(e),minutes:pattern.active,met:pattern.met};preview.nutritionActivities[key]=row;changes.push(storeItem('meta','nutritionActivity:'+key,row));}
    }
    if(preview.program)changes.push(storeItem('meta','program',preview.program));
    changes.push(storeItem('meta','athlete:intake',p),storeItem('meta','athlete:plan:'+id,plan),storeItem('meta','athlete:active',id),storeItem('meta','athlete:prompted',true),removeItem('meta','athlete:draft'),storeItem('meta','nutritionMode',p.nutrition));
    if(p.nutrition==='estimated')changes.push(storeItem('meta','nutritionProfile',preview.nutritionProfile));
    if(p.nutrition==='own')for(const kind of ['rest','training','match'])changes.push(storeItem('goal',kind,p.own));
    let measurement=null;
    if(p.weight&&p.height&&!state.body.some(b=>b.date===(p.measuredOn||current)&&b.weight===p.weight&&b.height===p.height&&b.fat===p.fat)){
      measurement={id:uid(),date:p.measuredOn||current,time:'',weight:p.weight,height:p.height,fat:p.fat,muscle:null,bone:null,water:null,note:'Door jou ingevuld tijdens de programma-intake; geen apparaatmeting door de app.'};
      changes.push(storedListItem('body',measurement));
    }
    const profile=cleanProfile({id:uid(),date:current,name:accountUser.username||accountUser.user_metadata?.username||'',goal:AthletePrograms.goals[p.goal],sports:[...new Set(p.sports.map(s=>SPORTS[s.kind]))].join(', '),note:p.notes});
    changes.push(storedListItem('profile',profile));
    const targets={...state.dailyTargets};
    for(const date of Object.keys(state.meals))if(date<current&&!targets[date]){
      const prior=activeGoalFor(date);if(prior){const target={date,version:2,source:nutritionMode(),p:prior.p,c:prior.c,f:prior.f,kcal:prior.kcal,acceptedAt:new Date().toISOString()};targets[date]=target;changes.push(storeItem('meta','nutritionTarget:'+date,target));}
    }
    for(let i=0;i<84;i++){
      const date=plusDay(p.start,i);if(date<current&&targets[date])continue;
      if(p.nutrition==='estimated'){const g=nutritionEstimate(date,preview);if(g.ready){const target=nutritionTargetSnapshot(date,g,preview);targets[date]=target;changes.push(storeItem('meta','nutritionTarget:'+date,target));}else if(date>=current&&targets[date]){delete targets[date];changes.push(removeItem('meta','nutritionTarget:'+date));}}
    }
    // One existing storage transaction/outbox batch, tied to this identity.
    if(!canUseApp()||accountUser.id!==owner)throw Error('Je aanmelding is gewijzigd. Open de intake opnieuw.');
    const ownerDatabase=database;await ownerDatabase.write(changes);
    if(accountUser?.id!==owner||database!==ownerDatabase)return;
    state.events=events;state.program=preview.program;state.athleteIntake=p;state.intakeDraft=null;state.intakePrompted=true;state.athletePlanId=id;state.athletePlans[id]=plan;
    if(measurement)state.body.push(measurement);state.profiles.push(profile);
    state.nutritionActivities=preview.nutritionActivities;state.nutritionMode=p.nutrition;state.dailyTargets=targets;
    if(p.nutrition==='estimated')state.nutritionProfile=preview.nutritionProfile;
    if(p.nutrition==='own')for(const kind of ['rest','training','match']){state.goals[kind]={...p.own};state.goalsDefined[kind]=true;}
    $('intake-dialog').close();intakeOwner=null;setProgramDate();showTab('today');renderToday();void database.sync?.();
    maybeStartTour();
  }catch(error){typedAccountStatus('intake-status',error.message||'Je plan kon niet worden bewaard. Je invoer blijft staan.','error');}
  finally{intakeApplying=false;$('intake-apply').disabled=false;}
}
function maybeStartIntake(){
  if(!readyToRender||!canUseApp()||!accountInfo?.lastSuccess||accountRecovery||accountInfo.busy||intakeApplying||state.athleteIntake||state.intakePrompted||intakeOfferOwner===accountUser.id)return false;
  if(document.querySelector('dialog[open]'))return false;
  intakeOfferOwner=accountUser.id;openIntake();return true;
}
function initPlanner(){
  const option=(items)=>Object.entries(items).map(([v,label])=>'<option value="'+v+'">'+label+'</option>').join('');
  document.body.insertAdjacentHTML('beforeend',`<dialog id="intake-dialog" aria-labelledby="intake-title"><div class="row between"><div><p class="eyebrow" id="intake-count"></p><h2 id="intake-title">Kennismaken met Athlete Hub</h2></div><button class="btn small" type="button" id="intake-later">Bewaar en sluit</button></div><progress id="intake-progress" max="6" value="1" aria-label="Voortgang kennismaking"></progress><h3 id="intake-step-title" tabindex="-1"></h3><form id="intake-form" novalidate>
  <div class="intake-step" data-step="0"><p>Wat wil je vooral bereiken? Je programma en voedingsaanpak volgen dit primaire doel.</p><label>Mijn doel<select name="goal">${option(AthletePrograms.goals)}</select></label><div class="goal-explanations"><p><strong>Vetverlies met spierbehoud</strong><br>Geleidelijk vet verliezen en je kracht en spiermassa zo goed mogelijk behouden.</p><p><strong>Kracht & spieropbouw</strong><br>Zware basisoefeningen combineren met gerichte training voor meer spiermassa.</p><p><strong>Verticale sprong & explosiviteit</strong><br>Kracht en snelle afzet ontwikkelen, met aandacht voor je teamsport en wedstrijden.</p></div><label>Startdatum<input name="start" type="date" required></label></div>
  <div class="intake-step" data-step="1" hidden><div class="fields"><label>Leeftijd<input name="age" type="number" min="16" max="100" required></label><label>Trainingservaring<select name="level">${option(AthletePrograms.levels)}</select></label><label>Gymsessies per week<select name="frequency">${[1,2,3,4].map(n=>'<option>'+n+'</option>').join('')}</select></label><label>Tijd per sessie<select name="minutes">${[30,45,60,75,90,120].map(n=>'<option value="'+n+'">'+n+' minuten</option>').join('')}</select></label><label class="full">Beschikbaar materiaal<select name="equipment"><option value="gym">Volledige gym</option><option value="dumbbells">Dumbbells en thuisruimte</option><option value="bodyweight">Alleen lichaamsgewicht</option></select></label></div><div class="intake-checks"><label><input type="checkbox" name="health">Ik heb geen pijn, ziekte of beperking die deelname aan dit automatische trainingsplan belemmert.</label><div id="intake-youth" hidden><p>De route voor 16 en 17 jaar vraagt passende begeleiding. Je krijgt geen automatische volwassen voedingsschatting.</p><label><input type="checkbox" name="supervised">Ik train met passende deskundige begeleiding.</label></div><details><summary>Ervaring met technisch of explosief werk</summary><label><input type="checkbox" name="cleanSkill">Ik beheers clean pulls met goede techniek.</label><label><input type="checkbox" name="landingSkill">Ik heb ervaring met lage drop jumps en gecontroleerde landingen.</label><label><input type="checkbox" name="nordicSkill">Ik heb recente ervaring met geassisteerde Nordics.</label><label><input type="checkbox" name="outdoor">Ik heb een veilige sprintplek met uitloopruimte.</label></details></div><label class="spaced">Recente training en aandachtspunten<textarea name="notes" maxlength="400" placeholder="Bijvoorbeeld je recente werksets en gewenste extra aandacht"></textarea></label></div>
  <div class="intake-step" data-step="2" hidden><p>Deze gegevens helpen bij een voedingsschatting. Gewicht en vetpercentage zijn niet verplicht als je alleen wilt registreren.</p><div class="fields"><label>Datum lichaamsgegevens<input name="measuredOn" type="date"></label><label>Lengte (cm)<input name="height" type="number" min="130" max="230" step="0.1"></label><label>Gewicht (kg)<input name="weight" type="number" min="35" max="250" step="0.1"></label><label id="intake-fat-label">Vetpercentage · optioneel<input name="fat" type="number" min="5" max="60" step="0.1"><small>Een BIA-meting is een schatting. Bot- en spierpercentage zijn niet nodig voor deze berekening.</small></label><label>Gewone dag zonder sport<select name="pal"><option value="1.4">Veel zitten · factor 1,4</option><option value="1.6">Veel staan en wandelen · factor 1,6</option><option value="1.8">Lichamelijk werk · factor 1,8</option></select><small>Geplande sport wordt apart meegeteld.</small></label></div></div>
  <div class="intake-step" data-step="3" hidden><p>Kies je mogelijke gymdagen en het startuur. Voeg daaronder je vaste sportmomenten toe, ook wedstrijden. Een dag zonder sport hoeft geen activiteit te bevatten.</p><div class="intake-availability">${DAYS.map((d,i)=>'<div><label><input type="checkbox" name="available" value="'+i+'">'+d+'</label><label class="time-label">Gym vanaf<input type="time" data-available-time="'+i+'" value="17:00"></label></div>').join('')}</div><h4 class="spaced">Vaste sport per dag</h4><div id="intake-sports"></div></div>
  <div class="intake-step" data-step="4" hidden><label>Mijn voedingsaanpak<select name="nutrition"><option value="estimated">Persoonlijke startschatting per dag</option><option value="own">Mijn eigen macrodoelen</option><option value="log">Alleen registreren · zonder doelen</option></select></label><div id="intake-estimated" class="spaced"><p>Rekenhulp voor 19–59 jaar. Je krijgt afgeronde startdoelen met zichtbare aannames. Bij medische voedingsbehandeling, zwangerschap, borstvoeding of een eetprobleem past persoonlijk advies.</p><div class="fields"><label>Formule<select name="method"><option value="mifflin">Mifflin · gewicht, lengte, leeftijd</option><option value="cunningham">Cunningham · geschatte vetvrije massa</option></select></label><label>Formuleconstante bij Mifflin<select name="sex"><option value="">Kies indien gebruikt</option><option value="male">Mannelijke formuleconstante</option><option value="female">Vrouwelijke formuleconstante</option></select></label><label class="full">Energiedoel<select name="energyGoal"><option value="maintain">Onderhoud · prestaties en herstel ondersteunen</option><option value="loss">Bescheiden tekort · 10% onder geschat onderhoud</option><option value="gain">Klein overschot · 5% boven geschat onderhoud</option></select></label></div><label class="row spaced"><input type="checkbox" name="contextOK">Deze algemene rekenhulp past bij mijn situatie. Ik begrijp dat het een schatting is en gebruik bij medische of eetproblemen passend advies.</label><p class="small muted">Eiwit: 1,8 g/kg, bij het gekozen tekort 2 g/kg. Vet: ongeveer 25% van energie. Koolhydraten: resterende energie. Bij een zeer hoog lichaamsgewicht is persoonlijk advies nodig voor passende macrodoelen.</p></div><div id="intake-own" class="fields spaced" hidden>${[['p','Eiwit'],['c','Koolhydraten'],['f','Vet']].map(([k,v])=>'<label>'+v+' (g/dag)<input name="own-'+k+'" type="number" min="0" max="'+({p:450,c:1000,f:350}[k])+'" step="0.1"></label>').join('')}</div></div>
  <div class="intake-step" data-step="5" id="intake-preview" hidden></div></form><p id="intake-status" class="status" role="status"></p><div class="intake-controls"><button class="btn" type="button" id="intake-back">Vorige</button><button class="btn primary" type="button" id="intake-next">Volgende</button><button class="btn primary" type="button" id="intake-apply" hidden>Bevestig en pas mijn plan toe</button></div></dialog>`);
  document.addEventListener('click',event=>{if(event.target.closest('[data-open-intake]'))openIntake();});
  $('intake-next').addEventListener('click',()=>{
    const panel=document.querySelector('.intake-step[data-step="'+intakeStep+'"]');
    for(const input of panel.querySelectorAll('input,select,textarea'))if(!input.checkValidity()){input.reportValidity();return;}
    if(intakeStep===1&&!field($('intake-form'),'health').checked){typedAccountStatus('intake-status','Bij klachten of beperkingen is een aangepast plan nodig. Deze automatische route vraagt dat je zonder belemmerende klachten kunt trainen.','error');return;}
    persistIntake();intakeStep=Math.min(5,intakeStep+1);showIntakeStep();persistIntake();
  });
  $('intake-back').addEventListener('click',()=>{persistIntake();intakeStep=Math.max(0,intakeStep-1);showIntakeStep();persistIntake();});
  const close=()=>{if(intakeApplying)return;persistIntake();state.intakePrompted=true;void saveStatus(null,'',storeItem('meta','athlete:prompted',true));$('intake-dialog').close();intakeOwner=null;renderToday();maybeStartTour();};
  $('intake-later').addEventListener('click',close);$('intake-dialog').addEventListener('cancel',e=>{e.preventDefault();close();});
  $('intake-form').addEventListener('submit',e=>e.preventDefault());
  $('intake-form').addEventListener('input',()=>{syncIntakeFields();clearTimeout(intakeTimer);intakeTimer=setTimeout(persistIntake,500);});
  $('intake-form').addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.dataset.addSport!==undefined){const host=$('intake-sports').querySelector('[data-sport-day="'+b.dataset.addSport+'"]');if(host.children.length<3)host.insertAdjacentHTML('beforeend',sportRow(Number(b.dataset.addSport)));persistIntake();}
    if(b.hasAttribute('data-remove-sport')){b.closest('.intake-sport').remove();persistIntake();}
  });
  $('intake-apply').addEventListener('click',()=>void applyIntake());
}
