'use strict';

// Versioned, deterministic catalogue. No personal data and no network dependency.
const AthletePrograms=(()=>{
  const VERSION=1;
  const goals={loss:'Vetverlies met spierbehoud',strength:'Kracht & spieropbouw',vertical:'Verticale sprong & explosiviteit'};
  const levels={beginner:'Beginner',intermediate:'Ervaren',advanced:'Gevorderd'};
  const dayNames=['Maandag','Dinsdag','Woensdag','Donderdag','Vrijdag','Zaterdag','Zondag'];
  const dateOK=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&!isNaN(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
  const add=(date,n)=>new Date(Date.parse(date+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
  const dow=date=>(new Date(date+'T00:00:00Z').getUTCDay()+6)%7;
  const finite=(v,min,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
  function clean(raw,{draft=false}={}){
    if(!raw||typeof raw!=='object')return null;
    const n=(v,min,max)=>finite(Number(v),min,max)&&v!==''&&v!==null?Number(v):null;
    const out={version:VERSION,goal:Object.hasOwn(goals,raw.goal)?raw.goal:'strength',level:Object.hasOwn(levels,raw.level)?raw.level:'beginner',
      frequency:Math.round(n(raw.frequency,1,4)??2),minutes:n(raw.minutes,30,120)??60,equipment:['gym','dumbbells','bodyweight'].includes(raw.equipment)?raw.equipment:'gym',
      start:dateOK(raw.start)?raw.start:'',measuredOn:dateOK(raw.measuredOn)?raw.measuredOn:'',age:n(raw.age,16,100),weight:n(raw.weight,35,250),height:n(raw.height,130,230),fat:n(raw.fat,5,60),
      method:raw.method==='cunningham'?'cunningham':'mifflin',sex:['male','female'].includes(raw.sex)?raw.sex:'',pal:[1.4,1.6,1.8].includes(Number(raw.pal))?Number(raw.pal):1.4,
      nutrition:['estimated','own','log'].includes(raw.nutrition)?raw.nutrition:'log',energyGoal:['loss','gain','maintain'].includes(raw.energyGoal)?raw.energyGoal:'maintain',
      own:{p:n(raw.own?.p,0,450),c:n(raw.own?.c,0,1000),f:n(raw.own?.f,0,350)},
      health:raw.health===true,contextOK:raw.contextOK===true,supervised:raw.supervised===true,cleanSkill:raw.cleanSkill===true,landingSkill:raw.landingSkill===true,
      nordicSkill:raw.nordicSkill===true,outdoor:raw.outdoor===true,notes:String(raw.notes??'').slice(0,400),
      available:Array.isArray(raw.available)?[...new Set(raw.available.filter(d=>Number.isInteger(d)&&d>=0&&d<=6))].sort():[],
      times:Array.from({length:7},(_,i)=>/^([01]\d|2[0-3]):[0-5]\d$/.test(raw.times?.[i])?raw.times[i]:'17:00'),sports:[]};
    for(const s of Array.isArray(raw.sports)?raw.sports.slice(0,21):[]){
      if(!s||!Number.isInteger(s.day)||s.day<0||s.day>6||!['volleyball','basketball','running','conditioning','match','recovery','other'].includes(s.kind))continue;
      out.sports.push({day:s.day,kind:s.kind,title:String(s.title||({volleyball:'Volleybaltraining',basketball:'Basketbaltraining',running:'Lopen',match:'Wedstrijd',recovery:'Rustige beweging',conditioning:'Conditie',other:'Sport'}[s.kind])).slice(0,90),
        time:/^([01]\d|2[0-3]):[0-5]\d$/.test(s.time)?s.time:'19:00',minutes:n(s.minutes,1,480),active:n(s.active,0,480),
        intensity:['easy','moderate','hard'].includes(s.intensity)?s.intensity:'moderate',priority:s.priority===true||s.kind==='match',met:n(s.met,1,12)});
    }
    return out;
  }
  const catalogue=Object.keys(goals).flatMap(goal=>Object.keys(levels).flatMap(level=>[1,2,3,4].map(frequency=>({
    id:[goal,level,frequency].join('-'),version:VERSION,goal,level,frequency,weeks:12,name:goals[goal],review:'Onderzoeksbasis; nog geen onafhankelijke inhoudelijke beoordeling',
    phases:goal==='vertical'?['Basis & landingen','Kracht','Power & afzet','Afbouwen & testen']:goal==='strength'?['Basis & volume','Krachtaccent','Kracht & spieropbouw','Evaluatie']:['Routine','Spierbehoud','Voortzetten','Evaluatie']
  }))));
  function phase(goal,week){
    const entry=catalogue.find(c=>c.goal===goal);
    if(week===4||week===8)return {name:'Herstelcontrole',review:true,deload:false};
    return {name:entry.phases[week<=3?0:week<=7?1:week<=10?2:3],review:false,deload:false};
  }
  const minOf=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
  function roles(p){
    if(p.goal==='vertical')return p.frequency===1?['full']:p.frequency===2?['lower','upper']:p.frequency===3?['lower','upper','light']:['lower','upper','light','upper'];
    return p.frequency===1?['full']:p.frequency===2?['full','full']:p.frequency===3?['full','full','full']:['lower','upper','lower','upper'];
  }
  const lower=r=>r==='lower'||r==='full';
  function schedule(p){
    const types=roles(p),days=p.available;
    const errors=[],warnings=[];
    if(days.length<types.length)return {slots:[],errors:['Je koos '+p.frequency+' gymsessies maar slechts '+days.length+' beschikbare dagen. Pas dit aan.'],warnings};
    let best=null;
    const eligible=(day,role)=>{
      const start=day*1440+minOf(p.times[day]),end=start+p.minutes;
      for(const s of p.sports){
        const ss=s.day*1440+minOf(s.time),se=ss+(s.minutes??90);
        for(const shift of [-10080,0,10080]){
          if(start<se+shift&&end>ss+shift)return false;
          const hours=(ss+shift-start)/60;
          if(lower(role)&&s.priority&&hours>=0&&hours<48)return false;
          if(lower(role)&&s.intensity==='hard'&&hours>=0&&hours<18)return false;
          if(lower(role)&&s.priority&&hours<0&&hours>-30)return false;
        }
      }
      return true;
    };
    function walk(chosen){
      if(chosen.length===types.length){
        let score=0;
        for(let i=0;i<chosen.length;i++){
          const d=chosen[i],start=d*1440+minOf(p.times[d]);
          for(let j=0;j<i;j++){
            const distance=Math.min(Math.abs(d-chosen[j]),7-Math.abs(d-chosen[j]));
            const previousStart=chosen[j]*1440+minOf(p.times[chosen[j]]),gap=Math.abs(start-previousStart);
            if(lower(types[i])&&lower(types[j])&&Math.min(gap,10080-gap)<2880)return;
            if(distance===1)score+=2;
          }
          for(const s of p.sports){
            const gap=Math.min(Math.abs(d-s.day),7-Math.abs(d-s.day));
            if(s.intensity==='hard')score+=(gap===0?10:gap===1?3:0)*(lower(types[i])?2:1);
          }
          score+=d*.01+i*.001*start;
        }
        if(!best||score<best.score)best={score,days:[...chosen]};return;
      }
      for(const d of days)if(!chosen.includes(d)&&eligible(d,types[chosen.length]))walk([...chosen,d]);
    }
    walk([]);
    if(!best)errors.push('Er past geen volledige verdeling met voldoende afstand tot je prioriteitswedstrijd en zware beenprikkels. Kies minder gymsessies, andere tijdstippen of meer vrije dagen.');
    if(p.minutes<45)warnings.push('Korte sessies: het plan bevat alleen de belangrijkste oefeningen. Extra spierwerk krijgt minder ruimte.');
    if(p.goal==='vertical'&&p.frequency>2&&p.sports.filter(s=>s.intensity==='hard').length>=2)warnings.push('Je extra sessies blijven licht of voor het bovenlichaam; teamsport telt mee in je sprongbelasting.');
    if(p.sports.some(s=>s.active===null||s.met===null))warnings.push('Voor sommige sporten ontbreken actieve minuten of intensiteit. Die dagen krijgen nog geen volledige voedingsschatting.');
    return {slots:best?best.days.map((day,i)=>({day,role:types[i],time:p.times[day]})):[],errors,warnings};
  }
  const move=(id,sets,reps,rir,rest,intent='Beheerst zakken, krachtig omhoog')=>({exercise:id,sets,reps,rir,rest,intent});
  function exercises(p,role,index,week){
    const novice=p.level==='beginner',heavy=!novice&&week>=5,sets=novice?2:3;
    let rows=[];
    const lowerRows=[move(index%2?'leg-press':'squat',sets,heavy?'4–6':'6–10',2,180),move('rdl',2,'6–10',3,150),move('curl',2,'10–15',2,90),move('calf',2,'10–15',2,90)];
    const upperRows=[move(index%2?'incline-db':'bench',sets,heavy?'5–8':'8–12',2,150),move('pulldown',3,'8–12',2,120),move('row',2,'8–12',2,120),move('lateral-raise',2,'12–20',2,75),move('biceps',2,'10–15',2,75),move('triceps',2,'10–15',2,75)];
    if(role==='full')rows=[lowerRows[0],upperRows[0],index%2?move('lunge',2,'8 per been',3,120):lowerRows[1],upperRows[index%2?2:1],index%2?lowerRows[2]:lowerRows[3],move('dead-bug',2,'8 per kant',3,60)];
    if(role==='lower')rows=[...lowerRows,move('pallof',2,'10 per kant',3,60)];
    if(role==='upper')rows=[...upperRows,move('rotation',2,'12 per arm',4,60),move('pallof',2,'10 per kant',3,60)];
    if(p.goal==='strength'&&role==='full')rows.splice(rows.length-1,0,upperRows[3],upperRows[index%2?5:4]);
    if(p.goal==='vertical'&&lower(role)){
      rows.unshift(move('approach',week>=11?2:week>=9?4:3,'2',null,150,'Elke afzet scherp; volledige controle bij landing'));
      if(p.cleanSkill&&!novice&&p.equipment==='gym'&&week>=5&&p.minutes>=75)rows.splice(1,0,move('clean-pull',3,'3',null,150,'Snel en technisch; geen trage herhalingen'));
      if(p.landingSkill&&!novice&&week>=9&&week<=10)rows[0]=move('drop',3,'2',null,150,'Lage, vertrouwde opstap; kort contact en stabiele landing');
      if(!novice&&week>=5&&week<=7&&p.nordicSkill)rows=rows.map(r=>r.exercise==='curl'?move('nordic',2,'4',3,150,'Geassisteerd en gecontroleerd; stop bij verlies van controle'):r);
    }
    if(role==='light')rows=[move(p.outdoor?'acceleration':'approach',3,p.outdoor?'10':'2',null,150,'Korte kwaliteitsprikkel, geen uitputting'),move('split-hold',2,'20',null,60,'Comfortabele hold per been, RPE 4–5'),move('calf',2,'12',4,90),move('dead-bug',2,'8 per kant',3,60)];
    if(p.equipment!=='gym'){
      const swaps=p.equipment==='dumbbells'?{squat:'goblet', 'leg-press':'goblet',bench:'floor-press','incline-db':'floor-press',pulldown:'db-row',row:'db-row',rdl:'db-rdl',curl:'bridge',pallof:'dead-bug',rotation:'wall-slide',calf:'db-calf',triceps:'db-triceps'}:
        {squat:'body-squat','leg-press':'body-squat',bench:'pushup','incline-db':'pushup',rdl:'bridge',curl:'bridge',pulldown:'prone-pull',row:'prone-pull',calf:'body-calf',lunge:'body-lunge',pallof:'dead-bug',rotation:'wall-slide'};
      rows=rows.filter(r=>p.equipment!=='bodyweight'||!['biceps','triceps','lateral-raise'].includes(r.exercise)).map(r=>({...r,exercise:swaps[r.exercise]??r.exercise}));
      if(p.equipment==='bodyweight')rows=rows.map(r=>({...r,reps:['approach','drop','acceleration','split-hold','dead-bug'].includes(r.exercise)?r.reps:'10–15',rir:r.rir===null?null:3}));
      rows=rows.filter((r,i,a)=>a.findIndex(x=>x.exercise===r.exercise)===i);
    }
    if(p.goal==='vertical'&&week>=11)rows=rows.map(r=>({...r,sets:Math.max(1,Math.ceil(r.sets*.6)),rir:r.rir===null?null:Math.max(3,r.rir)}));
    // Reserve time for warming up, changing equipment and full prescribed rest.
    const estimate=items=>12+items.reduce((n,r)=>n+r.sets*(.65+r.rest/60),0);
    while(rows.length>3&&estimate(rows)>p.minutes)rows.pop();
    while(estimate(rows)>p.minutes&&rows.some(r=>r.sets>1)){const r=[...rows].reverse().find(x=>x.sets>1);r.sets--;}
    return rows;
  }
  function validate(raw){
    const p=clean(raw),errors=[];
    if(!p)return {errors:['Ongeldige intake.'],warnings:[],profile:null,slots:[]};
    if(!dateOK(p.start))errors.push('Kies een geldige startdatum.');
    if(p.age===null)errors.push('Vul je leeftijd in (vanaf 16 jaar).');
    if(!p.health)errors.push('Bij klachten of beperkingen is een aangepast, professioneel beoordeeld plan nodig. Deze automatische route kan dan niet worden toegepast.');
    if(p.sports.some(s=>s.minutes===null))errors.push('Vul de totale duur van elke vaste activiteit in om overlap te kunnen controleren.');
    if(p.sports.some(s=>s.active!==null&&s.minutes!==null&&s.active>s.minutes))errors.push('Actieve minuten kunnen niet langer zijn dan de totale activiteit.');
    if(p.age!==null&&p.age<18&&!p.supervised)errors.push('Voor 16 en 17 jaar is passende begeleiding nodig. Bevestig dit of gebruik een eigen begeleid plan.');
    if(p.nutrition==='estimated'){
      if(!finite(p.age,19,59)||!p.weight||!p.height||!p.contextOK)errors.push('De voedingsschatting vraagt geldige lichaamsgegevens en passende context (19–59 jaar). Kies anders eigen doelen of alleen registreren.');
      if(p.method==='mifflin'&&!p.sex)errors.push('Kies de formuleconstante of een andere voedingsaanpak.');
      if(p.method==='cunningham'&&p.fat===null)errors.push('Cunningham heeft een bruikbare schatting van vetpercentage nodig.');
      if(p.weight>150||p.weight&&p.height&&p.weight/(p.height/100)**2>35)errors.push('Deze lichaamsgegevens vallen buiten de automatische macroverdeling. Kies eigen doelen of persoonlijk voedingsadvies. Dit is een toepassingsgrens, geen diagnose.');
      if(p.energyGoal==='loss'&&p.weight&&p.height&&p.weight/(p.height/100)**2<20)errors.push('Bij deze lichaamsbouw biedt de app geen automatische afvalschatting. Kies onderhoud of persoonlijk voedingsadvies. Dit is een toepassingsgrens, geen diagnose.');
    }
    if(p.nutrition==='own'&&(['p','c','f'].some(k=>p.own[k]===null)||4*p.own.p+4*p.own.c+9*p.own.f<=0))errors.push('Vul je eigen macrodoelen volledig in.');
    const s=schedule(p);
    return {profile:p,slots:s.slots,errors:[...errors,...s.errors],warnings:[...s.warnings,...(p.equipment==='bodyweight'?['Zonder externe weerstand is zware krachtopbouw beperkt. De app kiest een basis met lichaamsgewicht.']:[])]};
  }
  function build(raw){
    const v=validate(raw);if(v.errors.length)return {...v,sessions:[]};
    const p=v.profile,sessions=[];
    for(let i=0;i<84;i++){
      const date=add(p.start,i),week=Math.floor(i/7)+1,day=dow(date);
      for(const [index,s] of v.slots.entries())if(s.day===day){
        const rows=exercises(p,s.role,index,week),name=s.role==='upper'?'Bovenlichaam':s.role==='lower'?'Benen & kracht':s.role==='light'?'Lichte power & romp':'Full body';
        sessions.push({date,time:s.time,kind:'strength',minutes:p.minutes,role:s.role,title:name+' · '+goals[p.goal],week,phase:phase(p.goal,week).name,moves:rows,test:null});
      }
    }
    const testing=sessions.filter(s=>lower(s.role));
    if(p.goal==='vertical'&&testing.length){testing[0].test='baseline';testing.at(-1).test='final';}
    return {...v,sessions,template:p.goal+'-'+p.level+'-'+p.frequency,version:VERSION};
  }
  return {VERSION,goals,levels,dayNames,catalogue,clean,validate,schedule,build,phase,dateOK,add};
})();
if(typeof module!=='undefined')module.exports=AthletePrograms;
