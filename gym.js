'use strict';

// Sets blijven afzonderlijke records; sessies en routines gebruiken bestaande
// meta-records. Daardoor werken accountisolatie, conflicten en back-ups mee.
const gymKey=(date,session)=>date+'|'+session;
const gymRows=()=> (state.logs[logDate]?.sets??[]).filter(row=>row.session===logSession);
let gymRenderedContext='';
function resetGym(){
  gymRenderedContext='';
  for(const id of ['gym-new-dialog','gym-exercise-dialog','gym-routine-dialog']){
    const dialog=document.getElementById(id);if(dialog?.open)dialog.close();dialog?.querySelector('form')?.reset();
  }
}
function resumeMyGym(){
  if(logSession!=='free'||gymRows().length)return;
  const active=Object.values(state.workouts).filter(item=>item.date===logDate&&!sessionFinished(item.date,item.session)).sort((a,b)=>b.startedAt.localeCompare(a.startedAt))[0];
  if(active)logSession=active.session;
  else {const planned=sortedEvents(logDate).find(e=>e.kind==='strength'&&!e.done);if(planned)logSession=eventLogId(planned);}
}
function cleanWorkout(item){
  if(!item||!isDate(item.date)||!sessionIdValid(item.session))return null;
  return {date:item.date,session:item.session,title:String(item.title??'Fitnesssessie').slice(0,90),
    status:item.status==='finished'?'finished':'active',startedAt:String(item.startedAt??'').slice(0,40),finishedAt:String(item.finishedAt??'').slice(0,40)};
}
function cleanGymRoutine(item,registry=exerciseById){
  if(!item||!/^[a-zA-Z0-9-]{1,80}$/.test(item.id)||!String(item.name??'').trim()||!Array.isArray(item.exercises))return null;
  const exercises=item.exercises.slice(0,40).filter(row=>row&&Object.hasOwn(registry,row.exercise)).map(row=>{
    const unit=units[registry[row.exercise].unit];
    const cleanValues=value=>({amount:bounded(value.amount,unit.min,1000)&&(unit.step!==1||Number.isInteger(value.amount))?value.amount:null,
      load:bounded(value.load,0,1000)?value.load:null,target:String(value.target??'').slice(0,400)});
    const presets=Array.isArray(row.presets)?row.presets.slice(0,12).map(value=>cleanValues(value??{})):[];
    return {exercise:row.exercise,sets:presets.length||Math.min(12,Math.max(1,Math.round(Number(row.sets)||3))),...cleanValues(row),presets};
  });
  const result={id:item.id,name:String(item.name).trim().slice(0,80),exercises};
  return exercises.length&&new TextEncoder().encode(JSON.stringify(result)).length<=60000?result:null;
}
function gymBlocks(rows=gymRows()){
  const blocks=new Map();
  for(const row of rows){
    const key=row.blockId??row.exercise;
    if(!blocks.has(key))blocks.set(key,{id:key,exercise:row.exercise,order:row.blockOrder??blocks.size,rows:[]});
    blocks.get(key).rows.push(row);
  }
  return [...blocks.values()].sort((a,b)=>a.order-b.order).map(block=>({...block,rows:block.rows.sort((a,b)=>(a.setIndex??a.order??0)-(b.setIndex??b.order??0))}));
}
function gymPrevious(exercise){
  const dates=Object.keys(state.logs).filter(date=>date<=logDate).sort().reverse();
  for(const date of dates){
    const rows=state.logs[date].sets.filter(row=>row.exercise===exercise&&row.completed!==false&&!(date===logDate&&row.session===logSession));
    if(rows.length){
      const last=rows.at(-1).session;
      return {date,rows:rows.filter(row=>row.session===last)};
    }
  }
  return null;
}
function gymNumber(value){
  const text=String(value).trim();
  return /^\d+(?:[.,]\d{1,2})?$/.test(text)?Number(text.replace(',','.')):null;
}
function gymValid(row){
  const exercise=exerciseById[row.exercise], unit=units[exercise.unit];
  return bounded(row.amount,unit.min,1000)&&(unit.step!==1||Number.isInteger(row.amount))&&(!exercise.load||bounded(row.load,0,1000));
}
function gymProgress(){
  const rows=gymRows(), done=rows.filter(row=>row.completed!==false), volume=done.reduce((total,row)=>total+(exerciseById[row.exercise]?.load&&row.load!=null?row.amount*row.load:0),0);
  $('gym-progress').max=rows.length||1;$('gym-progress').value=done.length;
  $('gym-progress-text').textContent=done.length+' van '+rows.length+' '+(rows.length===1?'set':'sets')+' afgevinkt'+(volume?' · '+num(volume,0)+' kg gelogd volume':'');
  if(rows.length&&done.length===rows.length&&!sessionFinished(logDate,logSession))$('gym-progress-text').textContent+=' · Alles afgevinkt? Rond je training af.';
  $('gym-finish').disabled=!rows.length&&!sessionFinished(logDate,logSession);
  $('gym-save-routine').disabled=!rows.length;
}
function renderMyGym(force=false){
  if($('logbook').hidden)return;
  const context=gymKey(logDate,logSession), rows=gymRows(), workout=state.workouts[context];
  const finished=sessionFinished(logDate,logSession);
  const exists=!!workout||rows.length>0||finished;
  $('gym-start').hidden=exists;$('gym-workout').hidden=!exists;
  const plannedEvent=(state.events[logDate]??[]).find(e=>eventLogId(e)===logSession);
  const canPlan=!!plannedEvent?.planMoves?.length||((logSession==='free'||logSession===programLogId(logDate))&&planOffset(logDate)!==null&&sessionForDate(logDate).moves.some(([name])=>exerciseByName[name]));
  if(!exists){
    $('gym-start').innerHTML='<p class="eyebrow">KLAAR VOOR JE TRAINING?</p><h3>'+(canPlan?'Je geplande training staat klaar':'Open je geplande sessie')+'</h3><p class="muted">Laad de oefeningen uit je programma en vink af wat je werkelijk uitvoert. Alleen afgevinkte werksets tellen voor je records.</p><div class="actions">'+
      (canPlan?'<button class="btn primary" type="button" id="gym-start-planned">Start geplande training</button>':'')+
      '<button class="btn" type="button" data-open="agenda">Open agenda</button><button class="btn" type="button" data-open="training">Mijn programma</button></div>'+
      '<details class="gym-routines"><summary>Mijn bewaarde routines</summary>'+routineMarkup()+'</details>';
  }
  $('gym-session-title').textContent=workout?.title??logSetup().title;
  $('gym-session-state').textContent=finished?'✓ Training voltooid':'ACTIEVE SESSIE';
  $('gym-summary').classList.toggle('is-finished',finished);
  $('gym-completion-detail').hidden=!finished;
  $('gym-completion-detail').textContent='Deze sessie is afgerond. '+(logDate===current?'Je voltooiing is ook zichtbaar op Vandaag.':'Je kunt je uitgevoerde sets hieronder terugkijken.');
  $('gym-view-today').hidden=!finished;
  $('gym-finish').textContent=finished?'Training heropenen':'Training afronden';
  $('gym-finish').classList.toggle('primary',!finished);
  gymProgress();
  // Een cloudverversing mag het veld waarin iemand typt niet vervangen.
  if(!force&&gymRenderedContext===context&&$('gym-exercises').contains(document.activeElement))return;
  gymRenderedContext=context;
  $('gym-exercises').innerHTML=gymBlocks(rows).map((block,index)=>{
    const exercise=exerciseById[block.exercise];if(!exercise)return '';
    const previous=gymPrevious(exercise.id), unit=units[exercise.unit];
    return '<article class="card gym-exercise" data-gym-block="'+escapeHTML(block.id)+'"><div class="row between"><div><p class="eyebrow">OEFENING '+(index+1)+'</p><h3>'+escapeHTML(exercise.name)+'</h3></div><button class="btn small" type="button" data-gym-remove-exercise="'+escapeHTML(block.id)+'">Verwijder</button></div>'+
      '<p class="muted small">'+escapeHTML(exercise.cue)+'</p>'+(exercise.load?'<p class="small gym-load-hint">'+escapeHTML(exercise.load)+'.</p>':'')+
      (block.rows[0]?.target?'<p class="gym-target small"><strong>Plan</strong> · '+escapeHTML(block.rows[0].target)+'</p>':'')+
      '<div class="gym-table'+(exercise.load?'':' gym-unloaded')+'"><div class="gym-table-head" aria-hidden="true"><span>Set</span><span>Vorige</span>'+(exercise.load?'<span>kg</span>':'')+'<span>'+escapeHTML(exercise.unit==='reps'?'Reps':exercise.unit)+'</span><span>Klaar</span><span></span></div>'+
      block.rows.map((row,i)=>{
        const prev=previous?.rows[Math.min(i,previous.rows.length-1)];
        const label=escapeHTML(exercise.name)+' · set '+(i+1);
        return '<div class="gym-set-row'+(row.completed!==false?' is-complete':'')+'" data-gym-row="'+escapeHTML(row.id)+'"><span class="gym-set-number">'+(i+1)+'</span><span class="gym-previous"'+(previous?' title="'+escapeHTML(fmtDate(previous.date))+'"':'')+'>'+(prev?escapeHTML((prev.load!=null?num(prev.load,2)+' × ':'')+num(prev.amount,2)+(exercise.unit==='reps'?'':unit.suffix)):'—')+'</span>'+
          (exercise.load?'<input type="text" maxlength="8" inputmode="decimal" data-gym-field="load" aria-label="'+label+' · gewicht in kg" value="'+(row.load??'')+'" placeholder="kg">':'')+
          '<input type="text" maxlength="8" inputmode="'+(exercise.unit==='reps'?'numeric':'decimal')+'" data-gym-field="amount" aria-label="'+label+' · '+escapeHTML(unit.name)+'" value="'+(row.amount??'')+'" placeholder="'+escapeHTML(exercise.unit)+'">'+
          '<label class="gym-check"><input type="checkbox" data-gym-complete aria-label="'+label+' voltooid"'+(row.completed!==false?' checked':'')+'><span aria-hidden="true">✓</span></label><button class="gym-delete-set" type="button" data-gym-delete-set="'+escapeHTML(row.id)+'" aria-label="Verwijder '+label+'">×</button>'+
          (exercise.estimate?'<label class="gym-rir">Herhalingen over<select data-gym-field="rpe" aria-label="'+label+' · herhalingen over"><option value="">Niet ingevuld</option>'+[[10,'0 over'],[9,'1 over'],[8,'2 over'],[7,'3 over'],[6,'4 of meer over']].map(([n,t])=>'<option value="'+n+'"'+(row.rpe===n?' selected':'')+'>'+t+'</option>').join('')+'</select></label>':'')+'</div>';
      }).join('')+'</div><div class="actions spaced"><button class="btn small" type="button" data-gym-add-set="'+escapeHTML(block.id)+'">Set toevoegen</button><button class="btn small" type="button" data-gym-copy-set="'+escapeHTML(block.id)+'">Vorige set kopiëren</button></div></article>';
  }).join('')||(finished?'<article class="card gym-empty"><h3>Geen sets gelogd</h3><p class="muted">Deze sessie is als voltooid gemarkeerd. Je kunt alsnog de werkelijk uitgevoerde sets toevoegen.</p></article>':'<article class="card gym-empty"><h3>Je sessie staat klaar</h3><p class="muted">Voeg je eerste oefening toe. Daarna vul je per set je gewicht en herhalingen in.</p>'+(canPlan?'<button class="btn primary" type="button" id="gym-start-planned">Laad geplande oefeningen</button>':'')+'</article>');
}
function routineMarkup(){
  const routines=Object.values(state.gymRoutines);
  return routines.length?'<div class="list">'+routines.map(item=>'<div class="entry"><div><strong>'+escapeHTML(item.name)+'</strong><small>'+item.exercises.length+' oefeningen · '+item.exercises.reduce((n,row)=>n+row.sets,0)+' sets</small></div><div class="actions"><button class="btn small" type="button" data-gym-routine="'+escapeHTML(item.id)+'">Start routine</button><button class="btn small danger" type="button" data-gym-delete-routine="'+escapeHTML(item.id)+'" aria-label="Wis routine '+escapeHTML(item.name)+'">Wis</button></div></div>').join('')+'</div>':'<p class="small muted">Nog geen routines. Bewaar een sessie als routine om ze later opnieuw te starten.</p>';
}
function gymDraft(exercise,blockId,index,order,defaults={}){
  return cleanSet({id:uid(),session:logSession,title:logSetup().title,exercise,completed:false,blockId,blockOrder:order,setIndex:index,...defaults});
}
function gymStoreRows(rows,message=''){
  if(message)$('gym-status').classList.remove('error');
  const entry=state.logs[logDate]??emptyLog();
  const changes=rows.map(row=>{
    const index=entry.sets.findIndex(item=>item.id===row.id);
    const record=storedListItem('set',row,logDate,index<0?undefined:entry.sets[index].order);
    if(index<0)entry.sets.push(row);else entry.sets[index]=row;
    return record;
  });
  saveDayLog(entry);
  void saveStatus(message?'gym-status':null,message,...changes);
}
function gymStoreWorkout(item){
  const key=gymKey(item.date,item.session);state.workouts[key]=item;
  return storeItem('meta','gym:'+key,item);
}
function gymEnsureWorkout(title=logSetup().title){
  const key=gymKey(logDate,logSession);
  if(!state.workouts[key])void saveStatus(null,'',gymStoreWorkout({date:logDate,session:logSession,title,status:'active',startedAt:new Date().toISOString(),finishedAt:''}));
}
function gymPlanned(){
  if(['hold','urgent'].includes(recoveryAssessment(logDate).level)){gymMessage('Je herstelcheck-in meldt klachten. Bekijk het hersteladvies vóór je deze programmasessie start.','error');return;}
  if(logSession==='free'&&planOffset(logDate)!==null)logSession=programLogId(logDate);
  if(gymRows().length)return;
  const plannedEvent=(state.events[logDate]??[]).find(e=>eventLogId(e)===logSession);
  if(!plannedEvent?.planMoves?.length&&(logSession!==programLogId(logDate)||planOffset(logDate)===null))return;
  const moves=plannedEvent?.planMoves?.length?eventPlannedMoves(plannedEvent,logDate):sessionForDate(logDate).moves;
  const rows=[];
  moves.forEach(([name,dose,pause,note],index)=>{
    const exercise=exerciseByName[name];if(!exercise)return;
    const match=dose.match(/^(\d+)\s*[×x]\s*(\d+(?:[.,]\d+)?)/), single=dose.match(/^(\d+)\s+reeksen/);
    const count=match?Math.min(12,+match[1]):single?+single[1]:1;
    // Het volledige voorschrift blijft zichtbaar; een meting is nooit vooraf ingevuld.
    const amount=match&&exercise.unit!=='cm'?Number(match[2].replace(',','.')):null;
    const blockId=uid();
    for(let i=0;i<count;i++)rows.push(gymDraft(exercise.id,blockId,i,index,{amount,target:dose+' · '+pause+' rust · '+note}));
  });
  if(!rows.length)return;
  gymEnsureWorkout();gymStoreRows(rows,'Geplande training geladen. Controleer je gewicht en vink elke uitgevoerde set af.');renderLog();
}
function gymOpenNew(routineId=''){
  gymMessage('');
  const form=$('gym-new-form');form.reset();
  field(form,'date').value=logDate;
  field(form,'routine').innerHTML='<option value="">Lege sessie</option>'+Object.values(state.gymRoutines).map(item=>'<option value="'+escapeHTML(item.id)+'">'+escapeHTML(item.name)+'</option>').join('');
  field(form,'routine').value=routineId;
  field(form,'title').value=state.gymRoutines[routineId]?.name??'Fitness';
  $('gym-new-dialog').showModal();
}
function gymStartNew(form){
  const date=value(form,'date'), title=value(form,'title').trim();if(!isDate(date)||!title)return;
  const event=cleanEvent({id:uid(),title,date,kind:'strength',time:'',duration:null,note:'',done:false});
  if(!event)return;
  (state.events[date]??=[]).push(event);
  logDate=date;logSession=eventLogId(event);
  const meta=gymStoreWorkout({date,session:logSession,title,status:'active',startedAt:new Date().toISOString(),finishedAt:''});
  void saveStatus('gym-status','Sessie gestart.',storedListItem('event',event,date),meta);
  const routine=state.gymRoutines[value(form,'routine')];
  if(routine){
    const rows=[];
    routine.exercises.forEach((item,order)=>{const blockId=uid();for(let i=0;i<item.sets;i++){
      const preset=item.presets?.[i]??item;rows.push(gymDraft(item.exercise,blockId,i,order,{amount:preset.amount,load:preset.load,target:preset.target}));
    }});
    gymStoreRows(rows);
  }
  $('gym-new-dialog').close();renderLog(true);resetSetForm();
  if(!routine)$('gym-add-exercise').click();
}
function gymOpenExercise(){
  gymMessage('');
  const form=$('gym-exercise-form');form.reset();
  field(form,'exercise').innerHTML=allExercises().map(item=>'<option value="'+escapeHTML(item.id)+'">'+escapeHTML(item.name)+'</option>').join('');
  field(form,'sets').value=3;$('gym-exercise-dialog').showModal();
}
function gymAddExercise(form){
  const id=value(form,'exercise'), count=Number(value(form,'sets'));if(!exerciseById[id]||!Number.isInteger(count)||count<1||count>12)return;
  if(gymBlocks().length>=40){gymMessage('Maximaal 40 oefeningen per sessie.','error');return;}
  gymEnsureWorkout();
  const order=Math.max(-1,...gymBlocks().map(block=>block.order))+1, blockId=uid();
  gymStoreRows(Array.from({length:count},(_,i)=>gymDraft(id,blockId,i,order)),'Oefening toegevoegd.');
  $('gym-exercise-dialog').close();renderLog();
  const card=Array.from($('gym-exercises').children).find(el=>el.dataset.gymBlock===blockId);
  if(card)focusInput(card.querySelector('input'));
}
function gymMessage(text,kind='info'){
  $('gym-status').textContent=text;$('gym-status').classList.toggle('error',kind==='error');
}
function gymEditRow(input,complete=false){
  const element=input.closest('[data-gym-row]'), original=gymRows().find(row=>row.id===element.dataset.gymRow);if(!original)return;
  const row={...original};
  for(const control of element.querySelectorAll('[data-gym-field]'))row[control.dataset.gymField]=gymNumber(control.value);
  const checkbox=element.querySelector('[data-gym-complete]');
  if(complete&&checkbox.checked&&!gymValid(row)){
    checkbox.checked=false;gymMessage('Vul een geldig gewicht en een geldige waarde in vóór je deze set afvinkt. Gebruik hele aantallen voor herhalingen.','error');
    const invalid=[...element.querySelectorAll('[data-gym-field]')].find(control=>row[control.dataset.gymField]==null||(control.dataset.gymField==='amount'&&(row.amount<units[exerciseById[row.exercise].unit].min||(exerciseById[row.exercise].unit==='reps'&&!Number.isInteger(row.amount))))||row[control.dataset.gymField]>1000);
    invalid?.setAttribute('aria-invalid','true');invalid?.focus();
  }else if(complete)gymMessage(checkbox.checked?'Set voltooid.':'Set opnieuw geopend.');
  row.completed=checkbox.checked&&gymValid(row);checkbox.checked=row.completed;
  for(const control of element.querySelectorAll('[data-gym-field]')){
    const key=control.dataset.gymField, n=row[key], unit=units[exerciseById[row.exercise].unit];
    if(bounded(n,key==='load'?0:unit.min,1000)&&(key==='load'||unit.step!==1||Number.isInteger(n)))control.removeAttribute('aria-invalid');
  }
  element.classList.toggle('is-complete',row.completed);
  gymStoreRows([row]);gymProgress();
}
function gymFinish(){
  gymMessage('');
  const key=gymKey(logDate,logSession), previous=state.workouts[key];
  if(sessionFinished(logDate,logSession)){
    const changes=[gymStoreWorkout({date:logDate,session:logSession,title:previous?.title??logSetup().title,startedAt:previous?.startedAt??'',status:'active',finishedAt:''})];
    const event=(state.events[logDate]??[]).find(item=>eventLogId(item)===logSession);
    if(event){event.done=false;changes.push(storedListItem('event',event,logDate));}
    if(state.program&&logSession===programLogId(logDate)&&planOffset(logDate)!==null){delete state.done[logDate];changes.push(removeItem('done',logDate,START));}
    void saveStatus('gym-status','Training heropend.',...changes);renderLog();focusInput($('gym-session-state'));return;
  }
  const rows=gymRows(), remaining=rows.filter(row=>row.completed===false).length;
  if(!rows.some(row=>row.completed!==false)){gymMessage('Vink eerst minstens één uitgevoerde set af.','error');return;}
  if(remaining&&!confirm(remaining+' sets zijn nog niet afgevinkt. Toch afronden? Alleen je afgevinkte sets tellen mee.'))return;
  const changes=[gymStoreWorkout({date:logDate,session:logSession,title:previous?.title??logSetup().title,status:'finished',startedAt:previous?.startedAt??'',finishedAt:new Date().toISOString()})];
  const event=(state.events[logDate]??[]).find(item=>eventLogId(item)===logSession);
  if(event){event.done=true;changes.push(storedListItem('event',event,logDate));}
  if(state.program&&logSession===programLogId(logDate)&&planOffset(logDate)!==null){state.done[logDate]=true;changes.push(storeItem('done',logDate,true,START));}
  void saveStatus('gym-status','Training afgerond. Je afgevinkte sets zijn bewaard.',...changes);renderLog();renderToday();focusInput($('gym-session-state'));
}
function initGym(){
  document.body.insertAdjacentHTML('beforeend',`<dialog id="gym-new-dialog" aria-labelledby="gym-new-title"><h2 id="gym-new-title">Nieuwe fitnesssessie</h2><form id="gym-new-form"><div class="fields"><label class="full">Naam<input name="title" required maxlength="90" value="Fitness"></label><label>Datum<input name="date" type="date" required></label><label>Begin met<select name="routine"></select></label></div><p class="small muted spaced">Elke nieuwe sessie krijgt eigen sets. Een routine blijft bewaard voor de volgende keer.</p><div class="actions"><button class="btn primary" type="submit">Sessie starten</button><button class="btn" type="button" data-gym-close>Annuleren</button></div></form></dialog>
  <dialog id="gym-exercise-dialog" aria-labelledby="gym-exercise-title"><h2 id="gym-exercise-title">Oefening toevoegen</h2><form id="gym-exercise-form"><div class="fields"><label class="full">Oefening<select name="exercise" required></select></label><label>Aantal sets<input name="sets" type="number" min="1" max="12" step="1" value="3" required></label></div><p class="small muted spaced">Mis je een oefening? Je kunt eigen oefeningen aanmaken in Mijn sport · Oefeningen.</p><div class="actions"><button class="btn primary" type="submit">Toevoegen</button><button class="btn" type="button" data-gym-close>Annuleren</button></div></form></dialog>
  <dialog id="gym-routine-dialog" aria-labelledby="gym-routine-title"><h2 id="gym-routine-title">Bewaar als routine</h2><p>Bewaar de oefeningen, set-aantallen en ingevulde waarden als startpunt. Een volgende sessie begint met alle sets open.</p><form id="gym-routine-form"><label>Naam van je routine<input name="name" required maxlength="80"></label><div class="actions spaced"><button class="btn primary" type="submit">Routine bewaren</button><button class="btn" type="button" data-gym-close>Annuleren</button></div></form></dialog>`);
  $('gym-new').addEventListener('click',()=>gymOpenNew());
  $('gym-add-exercise').addEventListener('click',gymOpenExercise);
  $('gym-finish').addEventListener('click',gymFinish);
  $('gym-save-routine').addEventListener('click',()=>{field($('gym-routine-form'),'name').value=logSetup().title;$('gym-routine-dialog').showModal();});
  $('gym-new-form').addEventListener('submit',event=>{event.preventDefault();if(canUseApp())gymStartNew(event.target);});
  $('gym-exercise-form').addEventListener('submit',event=>{event.preventDefault();if(canUseApp())gymAddExercise(event.target);});
  field($('gym-new-form'),'routine').addEventListener('change',event=>{if(state.gymRoutines[event.target.value])field($('gym-new-form'),'title').value=state.gymRoutines[event.target.value].name;});
  $('gym-routine-form').addEventListener('submit',event=>{
    event.preventDefault();if(!canUseApp())return;
    const item=cleanGymRoutine({id:uid(),name:value(event.target,'name'),exercises:gymBlocks().map(block=>({exercise:block.exercise,sets:block.rows.length,presets:block.rows.map(row=>({amount:row.amount,load:row.load,target:row.target}))}))});
    if(!item){$('gym-routine-dialog').close();gymMessage('Deze routine is te groot of bevat geen geldige oefeningen. Gebruik een kleinere sessie.','error');return;}
    gymMessage('');state.gymRoutines[item.id]=item;
    void saveStatus('gym-status','Routine bewaard. Je kunt ze starten bij een nieuwe fitnesssessie.',storeItem('meta','routine:'+item.id,item));$('gym-routine-dialog').close();
  });
  $('gym-exercises').addEventListener('input',event=>{if(event.target.matches('[data-gym-field]')&&canUseApp())gymEditRow(event.target);});
  $('gym-exercises').addEventListener('change',event=>{if(event.target.matches('[data-gym-complete]')&&canUseApp())gymEditRow(event.target,true);});
  $('gym-exercises').addEventListener('focusout',()=>setTimeout(()=>{if(!$('gym-exercises').contains(document.activeElement))renderMyGym();},0));
  document.addEventListener('click',event=>{
    const button=event.target.closest('button');if(!button)return;const d=button.dataset;
    if(Object.hasOwn(d,'gymClose'))button.closest('dialog').close();
    if(!canUseApp())return;
    if(Object.hasOwn(d,'gymNew'))gymOpenNew();
    if(button.id==='gym-start-planned')gymPlanned();
    if(d.gymRoutine)gymOpenNew(d.gymRoutine);
    if(d.gymDeleteRoutine&&confirm('Deze routine wissen? Je eerdere sessies blijven bewaard.')){
      delete state.gymRoutines[d.gymDeleteRoutine];void saveStatus('gym-status','Routine gewist.',removeItem('meta','routine:'+d.gymDeleteRoutine));renderMyGym(true);
    }
    const block=gymBlocks().find(item=>item.id===(d.gymAddSet??d.gymCopySet));
    if(block){
      if(block.rows.length>=12){gymMessage('Maximaal 12 sets per oefening.','error');return;}
      const copy=!!d.gymCopySet;
      const prev=copy?[...block.rows].reverse().find(row=>gymValid(row))??gymPrevious(block.exercise)?.rows.at(-1)??block.rows.at(-1):block.rows.at(-1);
      if(copy&&!gymValid(prev)){gymMessage('Vul eerst een set in om de waarden te kopiëren.','error');return;}
      const next=gymDraft(block.exercise,block.id,Math.max(...block.rows.map(row=>row.setIndex??0))+1,block.order,{amount:copy?prev.amount:null,load:copy?prev.load:null,target:prev.target});
      gymStoreRows([next]);renderMyGym(true);
    }
    const removing=d.gymDeleteSet?gymRows().filter(row=>row.id===d.gymDeleteSet):d.gymRemoveExercise?gymRows().filter(row=>(row.blockId??row.exercise)===d.gymRemoveExercise):[];
    if(removing.length&&(!d.gymRemoveExercise||confirm('Deze oefening en haar sets uit deze sessie verwijderen?'))){
      const ids=new Set(removing.map(row=>row.id)), entry=state.logs[logDate];entry.sets=entry.sets.filter(row=>!ids.has(row.id));saveDayLog(entry);
      void saveStatus('gym-status','Invoer verwijderd.',...removing.map(row=>removeItem('set',row.id,logDate)));renderLog();renderMyGym(true);
    }
  });
}
