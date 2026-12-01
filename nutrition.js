'use strict';

const PREPARATIONS={unknown:'Niet opgegeven',raw:'Rauw',dry:'Droog',prepared:'Bereid',as_sold:'Zoals verkocht'};
const NUTRITION_MET={strength:3.5,volleyball:6,match:6,basketball:8,running:7.5,conditioning:6,recovery:3};
const MET_OPTIONS=[[3,'Rustig wandelen · 3 MET'],[3.5,'Kracht, meerdere oefeningen · 3,5 MET'],[4,'Volleybal algemeen · 4 MET'],[6,'Volleybal wedstrijd / intensieve kracht · 6 MET'],[7.5,'Joggen algemeen · 7,5 MET'],[8,'Basketbalwedstrijd · 8 MET']];
function nutritionMode(data=state){return data.nutritionMode??(Object.values(data.goalsDefined).some(Boolean)?'own':'log');}
function cleanNutritionProfile(value){
  if(!value||!bounded(value.age,19,59)||!bounded(value.weight,35,250)||!bounded(value.height,130,230)||![1.4,1.6,1.8].includes(value.pal)||value.contextOK!==true||!isDate(value.date))return null;
  if(!['mifflin','cunningham'].includes(value.method))return null;
  if(value.method==='mifflin'&&!['male','female'].includes(value.sex))return null;
  if(value.method==='cunningham'&&!bounded(value.fat,5,60))return null;
  return {version:value.version===2?2:1,date:value.date,age:value.age,weight:value.weight,height:value.height,pal:value.pal,method:value.method,
    sex:['male','female'].includes(value.sex)?value.sex:'',fat:bounded(value.fat,5,60)?value.fat:null,contextOK:true,
    goal:['loss','gain'].includes(value.goal)?value.goal:'maintain',proteinFactor:bounded(value.proteinFactor,1.6,2.2)?value.proteinFactor:1.6};
}
function cleanNutritionActivity(value){
  return value&&isDate(value.date)&&sessionIdValid(value.session)&&bounded(value.minutes,0,480)&&MET_OPTIONS.some(([met])=>met===value.met)?
    {date:value.date,session:value.session,minutes:value.minutes,met:value.met}:null;
}
const nutritionActivityKey=(date,session)=>date+'|'+session;
function nutritionActivitiesFor(date,data=state){
  const rows=(data.events[date]??[]).map(item=>({session:'event:'+item.id,title:item.title,kind:item.kind,minutes:item.minutes??null}));
  const offset=data.program?.enabled?delta(date,data.program.start):-1;
  if(offset>=0&&offset<70&&workoutDay(date)&&(!data.program.stopBefore||date<data.program.stopBefore)){
    const day=weekday(date),kind=day<2?'strength':day===5?'match':'volleyball';
    rows.push({session:'program:'+data.program.start+':'+date,title:'Vertical Jump · '+DAYS[day],kind,minutes:null});
  }
  for(const workout of Object.values(data.workouts??{}))if(workout.date===date&&!rows.some(row=>row.session===workout.session))rows.push({session:workout.session,title:workout.title,kind:'strength',minutes:null});
  return rows.map(row=>{
    const saved=data.nutritionActivities?.[nutritionActivityKey(date,row.session)];
    return {...row,minutes:saved?.minutes??row.minutes,met:saved?.met??NUTRITION_MET[row.kind]??null,confirmed:!!saved};
  });
}
function nutritionEstimate(date,data=state){
  const profile=cleanNutritionProfile(data.nutritionProfile);
  if(!profile)return {ready:false,reason:'Vul eerst je persoonlijke rekenprofiel in.'};
  if(profile.weight>150||profile.weight/(profile.height/100)**2>35)return {ready:false,reason:'Deze lichaamsgegevens vallen buiten de automatische macroverdeling. Kies eigen doelen of persoonlijk voedingsadvies.'};
  const rows=nutritionActivitiesFor(date,data);
  const missing=rows.filter(row=>!row.confirmed||row.minutes===null||row.met===null);
  if(missing.length)return {ready:false,reason:'Bevestig de actieve minuten en intensiteit voor '+missing.length+' sessie(s).',activities:rows};
  const minutes=rows.reduce((total,row)=>total+row.minutes,0);
  if(minutes>480)return {ready:false,reason:'Meer dan acht actieve sporturen valt buiten deze rekenhulp. Gebruik individueel voedingsadvies.',activities:rows};
  const ffm=profile.fat===null?null:profile.weight*(1-profile.fat/100);
  const rmr=profile.method==='cunningham'?500+22*ffm:10*profile.weight+6.25*profile.height-5*profile.age+(profile.sex==='male'?5:-161);
  const base=rmr*profile.pal;
  // De sport vervangt de al in de basis getelde tijd. Dus geen sport boven op
  // een PAL waarin diezelfde sport al zit, en geen extra rustverbruik erbovenop.
  const sports=rows.reduce((total,row)=>total+Math.max(0,row.met*3.5*profile.weight/200*row.minutes-base/1440*row.minutes),0);
  const maintenance=base+sports;
  if(profile.goal==='loss'&&profile.weight/(profile.height/100)**2<20)return {ready:false,reason:'Deze lichaamsbouw valt buiten de automatische afvalschatting. Kies onderhoud of persoonlijk advies.',activities:rows};
  const correction=profile.goal==='loss'?.9:profile.goal==='gain'?1.05:1;
  const estimate=Math.round(maintenance*correction/25)*25;
  const p=Math.round(profile.weight*profile.proteinFactor),f=Math.round(estimate*.25/9),c=Math.round((estimate-4*p-9*f)/4);
  if(c<0||estimate>7500)return {ready:false,reason:'Deze combinatie valt buiten de ondersteunde schatting. Vraag persoonlijk voedingsadvies.',activities:rows};
  return {ready:true,p,c,f,kcal:4*p+4*c+9*f,base,rmr,sports,ffm,minutes,maintenance,activities:rows,
    low:Math.round((base*.85+sports*.7)*correction/50)*50,high:Math.round((base*1.15+sports*1.3)*correction/50)*50};
}
function activeGoalFor(date){
  const mode=nutritionMode();
  if(mode!=='log'&&date<current&&state.dailyTargets?.[date])return state.dailyTargets[date];
  if(mode==='estimated'){if(state.dailyTargets?.[date])return state.dailyTargets[date];const goal=nutritionEstimate(date);return goal.ready?goal:null;}
  return mode==='own'&&state.goalsDefined[typeFor(date)]?{...state.goals[typeFor(date)],kcal:energy(state.goals[typeFor(date)])}:null;
}
function nutritionFingerprint(date,data=state){
  return JSON.stringify([cleanNutritionProfile(data.nutritionProfile),nutritionActivitiesFor(date,data).map(r=>[r.session,r.minutes,r.met,r.confirmed]).sort((a,b)=>a[0].localeCompare(b[0]))]);
}
function nutritionTargetSnapshot(date,g,data=state){
  return {version:2,date,p:g.p,c:g.c,f:g.f,kcal:g.kcal,low:g.low,high:g.high,source:'estimated',acceptedAt:new Date().toISOString(),fingerprint:nutritionFingerprint(date,data)};
}
async function reviewDayTarget(date){
  if(!canUseApp()||date<current)return;
  const g=nutritionEstimate(date);
  if(!g.ready){setStatus('food-status',g.reason);$('food-status').classList.add('error');return;}
  if(!confirm('Het doel voor '+fmtDate(date)+' bijwerken naar '+num(g.kcal,0)+' kcal, '+g.p+' g eiwit, '+g.c+' g koolhydraten en '+g.f+' g vet? Eerdere dagen blijven behouden.'))return;
  const target=nutritionTargetSnapshot(date,g);state.dailyTargets[date]=target;
  await saveStatus('food-status','Dagdoel opnieuw berekend en bevestigd.',storeItem('meta','nutritionTarget:'+date,target));renderFood();renderToday();
}
function nutritionCheck(item){
  const errors=[],warnings=[],scale=item.basis==='portion'?item.amount/100:1,unit=item.unit==='ml'?'ml':'g';
  if(!Number.isFinite(scale)||scale<=0)return {errors:['Vul een geldige portie in gram of ml in.'],warnings};
  if(!['kcal','p','c','f'].every(key=>bounded(item[key],0,key==='kcal'?30000:10000)))return {errors:['Vul geldige, niet-negatieve voedingswaarden in.'],warnings};
  const n=Object.fromEntries(['kcal','p','c','f'].map(key=>[key,item[key]/scale])),mass=n.p+n.c+n.f;
  if(unit==='g'&&([n.p,n.c,n.f].some(v=>v>100.5)||mass>102))errors.push('Eiwit, koolhydraten en vet samen kunnen niet meer dan circa 100 g per 100 g zijn. Controleer basis en eenheid.');
  if(unit==='g'&&n.kcal>950)errors.push('Meer dan 950 kcal per 100 g is niet plausibel. Heb je kJ of een portiewaarde ingevuld?');
  if(unit==='ml'&&(mass>200||n.kcal>1900))errors.push('Controleer deze uitzonderlijk hoge waarden per 100 ml. Ze vallen buiten de ondersteunde invoer.');
  else if(unit==='ml'&&mass>102)warnings.push('Controleer de dichtheid en het etiket: 100 ml is niet altijd 100 g.');
  const estimated=4*n.p+4*n.c+9*n.f;
  if(Math.abs(n.kcal-estimated)>Math.max(40,estimated*.2))warnings.push('Energie wijkt af van de macroberekening. Controleer het etiket; vezels, polyolen, alcohol en afronding kunnen verschillen verklaren.');
  return {errors,warnings};
}
function nutritionFeedback(id,item){
  const result=nutritionCheck(item),element=$(id);
  element.textContent=[...result.errors,...result.warnings].join(' ');element.classList.toggle('error',result.errors.length>0);
  element.classList.toggle('warning',!result.errors.length&&result.warnings.length>0);return result;
}
function renderNutritionCalculator(updateForm=false){
  if($('food').hidden&&$('training').hidden)return;
  $('nutrition-mode').value=nutritionMode();
  if(updateForm&&!$('nutrition-profile-form').contains(document.activeElement)){
    const profile=state.nutritionProfile??{};
    for(const key of ['date','age','weight','height','pal','method','sex','fat','goal','proteinFactor'])field($('nutrition-profile-form'),key).value=profile[key]??({date:current,pal:1.4,method:'mifflin',sex:'',goal:'maintain',proteinFactor:1.6}[key]??'');
    field($('nutrition-profile-form'),'contextOK').checked=profile.contextOK===true;
  }
  if($('nutrition-estimate-week').contains(document.activeElement))return;
  $('nutrition-week-anchor').value=foodWeek;
  $('nutrition-estimate-week').innerHTML='<p class="small muted">'+fmtDate(foodWeek)+' – '+fmtDate(plusDay(foodWeek,6))+' · Je agenda en programmasessies worden samen meegenomen.</p>'+DAYS.map((day,index)=>{
    const date=plusDay(foodWeek,index),estimate=nutritionEstimate(date),activities=nutritionActivitiesFor(date);
    return '<details class="nutrition-day"><summary>'+day+' '+fmtDate(date)+' · '+(estimate.ready?num(estimate.kcal,0)+' kcal':'Nog geen volledige schatting')+'</summary>'+
      (estimate.ready?'<p><strong>'+num(estimate.kcal,0)+' kcal</strong> · '+estimate.p+' g eiwit · '+estimate.c+' g koolhydraten · '+estimate.f+' g vet</p><p class="small muted">Scenario '+estimate.low+'–'+estimate.high+' kcal. Basis '+num(estimate.base,0)+' + sport '+num(estimate.sports,0)+' kcal. Dit is een gevoeligheidsband, geen betrouwbaarheidsinterval.</p>':'<p class="small muted">'+escapeHTML(estimate.reason)+'</p>')+
      (activities.length?activities.map(row=>'<form class="nutrition-activity-form" data-date="'+date+'" data-session="'+escapeHTML(row.session)+'"><h4>'+escapeHTML(row.title)+'</h4><div class="fields"><label>Actieve minuten<input name="minutes" type="number" min="0" max="480" step="1" required value="'+(row.minutes??'')+'"><small>Geen reizen of tijd op de bank. Vul 0 in als de sessie vervalt.</small></label><label>Activiteit / intensiteit<select name="met" required><option value="">Kies</option>'+MET_OPTIONS.map(([met,label])=>'<option value="'+met+'"'+(row.met===met?' selected':'')+'>'+label+'</option>').join('')+'</select></label></div><button class="btn small spaced" type="submit">'+(row.confirmed?'Aanpassen en bevestigen':'Minuten en intensiteit bevestigen')+'</button></form>').join(''):'<p class="small">Geen geplande sport; de schatting bevat alleen je gewone dagactiviteit. Voeg ontbrekende sessies toe in Agenda.</p>')+'</details>';
  }).join('');
}
function initNutrition(){
  $('nutrition-week-anchor').addEventListener('change',e=>{if(isDate(e.target.value)){foodWeek=weekMonday(e.target.value);renderNutritionCalculator();}});
  for(const [form,id] of [[foodForm,'food-plausibility'],[productForm,'product-plausibility']]){
    form.addEventListener('input',()=>{
      const item={...Object.fromEntries(['kcal','p','c','f'].map(key=>[key,number(form,key)])),unit:value(form,'unit'),basis:form===foodForm?value(form,'basis')==='portion'?'portion':100:100,amount:form===foodForm?number(form,'amount'):100};
      if(['kcal','p','c','f'].every(key=>item[key]!==null))nutritionFeedback(id,item);else setStatus(id,'');
    });
    form.addEventListener('reset',()=>{setStatus(id,'');$(id).classList.remove('error','warning');});
  }
  $('nutrition-mode').addEventListener('change',event=>{
    if(!canUseApp())return;
    state.nutritionMode=['own','estimated'].includes(event.target.value)?event.target.value:'log';
    void saveStatus('nutrition-mode-status','Voedingsmodus bewaard.',storeItem('meta','nutritionMode',state.nutritionMode));renderTargets();renderFood();renderToday();
    if(state.nutritionMode==='estimated'){$('nutrition-calculator').open=true;focusInput(field($('nutrition-profile-form'),'age'));}
  });
  $('nutrition-profile-form').addEventListener('submit',event=>{
    event.preventDefault();if(!canUseApp())return;const form=event.target;
    const profile=cleanNutritionProfile({...Object.fromEntries(['age','weight','height','pal','fat','proteinFactor'].map(key=>[key,number(form,key)])),
      ...Object.fromEntries(['date','method','sex','goal'].map(key=>[key,value(form,key)])),version:2,contextOK:field(form,'contextOK').checked});
    if(!profile){setStatus('nutrition-profile-status','Controleer de gegevens: 19–59 jaar, geldige lichaamsgegevens, formuleprofiel of vetpercentage en bevestiging van de toepassingsvoorwaarden.');$('nutrition-profile-status').classList.add('error');return;}
    $('nutrition-profile-status').classList.remove('error');state.nutritionProfile=profile;state.nutritionMode='estimated';
    void saveStatus('nutrition-profile-status','Persoonlijk rekenprofiel bewaard. Bevestig hieronder de sportminuten per sessie.',storeItem('meta','nutritionProfile',profile),storeItem('meta','nutritionMode','estimated'));
    renderTargets();renderFood();renderToday();
  });
  $('nutrition-use-body').addEventListener('click',()=>{
    const body=[...state.body].sort((a,b)=>(b.date+(b.time??'')).localeCompare(a.date+(a.time??'')))[0];
    if(!body){setStatus('nutrition-profile-status','Voeg eerst een lichaamsmeting toe bij Mijn sport · Over mij.');return;}
    for(const key of ['weight','height','fat','date'])field($('nutrition-profile-form'),key).value=body[key]??'';
    setStatus('nutrition-profile-status','Meting overgenomen als invoer. Controleer de actualiteit en meetomstandigheden vóór je bewaart.');
  });
  $('nutrition-estimate-week').addEventListener('submit',event=>{
    const form=event.target.closest('.nutrition-activity-form');if(!form)return;event.preventDefault();if(!canUseApp())return;
    const item=cleanNutritionActivity({date:form.dataset.date,session:form.dataset.session,minutes:number(form,'minutes'),met:number(form,'met')});
    if(!item)return;const key=nutritionActivityKey(item.date,item.session);state.nutritionActivities[key]=item;
    const changes=[storeItem('meta','nutritionActivity:'+key,item)],estimate=nutritionEstimate(item.date);
    if(item.date>=current&&estimate.ready){const target=nutritionTargetSnapshot(item.date,estimate);state.dailyTargets[item.date]=target;changes.push(storeItem('meta','nutritionTarget:'+item.date,target));}
    void saveStatus('nutrition-mode-status','Activiteit bevestigd; de dagdoelen zijn opnieuw berekend.',...changes);
    document.activeElement?.blur();renderFood();renderToday();
  });
}
