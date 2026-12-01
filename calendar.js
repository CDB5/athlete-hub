'use strict';
let calendarMode='week',calendarDate='',calendarSelected='';
function calendarItems(date){
  const rows=sortedEvents(date).map(e=>({...e,session:eventLogId(e)}));
  const offset=planOffset(date);
  if(offset!==null&&workoutDay(date))rows.push({title:session(Math.floor(offset/7),weekday(date)).title,time:programTimes[weekday(date)]??'',kind:weekday(date)<2?'strength':weekday(date)===5?'match':'volleyball',done:!!state.done[date],session:programLogId(date),legacy:true});
  return rows.sort((a,b)=>(a.time||'99').localeCompare(b.time||'99'));
}
function shiftCalendar(direction){
  calendarDate=calendarDate||agendaWeek;
  if(calendarMode==='month'){
    const d=utc(calendarDate);d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+direction);calendarDate=d.toISOString().slice(0,10);
  }else calendarDate=plusDay(calendarDate,direction*(calendarMode==='week'?7:1));
  agendaWeek=weekMonday(calendarDate);calendarSelected=calendarMode==='day'?calendarDate:agendaWeek;renderAgenda();
}
function renderCalendar(){
  calendarDate=calendarDate||agendaWeek;calendarSelected=calendarSelected||current;
  if(weekMonday(calendarDate)!==agendaWeek&&calendarMode==='week')calendarDate=agendaWeek;
  const start=calendarMode==='month'?calendarDate.slice(0,8)+'01':calendarMode==='week'?weekMonday(calendarDate):calendarDate;
  if(calendarMode==='week'&&(calendarSelected<start||calendarSelected>plusDay(start,6)))calendarSelected=start;
  const monthTitle=new Intl.DateTimeFormat('nl-BE',{month:'long',year:'numeric',timeZone:'UTC'}).format(utc(start));
  $('agenda-heading').textContent=calendarMode==='month'?monthTitle:calendarMode==='week'?fmtDate(start)+' – '+fmtDate(plusDay(start,6)):DAYS[weekday(start)]+' '+fmtDate(start);
  for(const b of all('[data-calendar-mode]'))b.setAttribute('aria-pressed',String(b.dataset.calendarMode===calendarMode));
  $('agenda-prev').setAttribute('aria-label','Vorige '+({week:'week',month:'maand',day:'dag'}[calendarMode]));
  $('agenda-next').setAttribute('aria-label','Volgende '+({week:'week',month:'maand',day:'dag'}[calendarMode]));
  const gridStart=calendarMode==='month'?weekMonday(start):start,days=calendarMode==='month'?42:calendarMode==='week'?7:0;
  let html='';
  if(days){
    html='<div class="calendar-weekdays" aria-hidden="true">'+DAYS.map(d=>'<span>'+d.slice(0,2)+'</span>').join('')+'</div><div class="calendar-grid calendar-'+calendarMode+'" aria-label="'+escapeHTML($('agenda-heading').textContent)+'">';
    for(let i=0;i<days;i++){
      const date=plusDay(gridStart,i),items=calendarItems(date);
      html+='<div class="calendar-cell'+(date===current?' is-today':'')+(date===calendarSelected?' is-selected':'')+(date.slice(0,7)!==start.slice(0,7)&&calendarMode==='month'?' outside-month':'')+'">'+
        '<button type="button" class="calendar-date" data-calendar-date="'+date+'" aria-pressed="'+(date===calendarSelected)+'" aria-label="'+DAYS[weekday(date)]+' '+fmtDate(date)+', '+items.length+' activiteiten">'+utc(date).getUTCDate()+'<span class="calendar-dot-count">'+(items.length?'<span class="calendar-dot"></span><span class="sr-only">'+items.length+' activiteiten</span>':'')+'</span></button>'+
        '<div class="calendar-events">'+items.slice(0,calendarMode==='month'?2:4).map(e=>'<button type="button" class="calendar-event sport-'+e.kind+(e.done?' completed':'')+'" data-log-date="'+date+'" data-log-session="'+escapeHTML(e.session)+'"><span>'+(e.time?e.time+' · ':'')+(e.done?'✓ ':'')+'</span><strong>'+escapeHTML(e.title)+'</strong>'+(e.planTest?'<small>Sprongtest</small>':'')+'</button>').join('')+
        (items.length>(calendarMode==='month'?2:4)?'<button class="calendar-more" type="button" data-calendar-date="'+date+'">+'+(items.length-(calendarMode==='month'?2:4))+' meer</button>':'')+'</div></div>';
    }
    html+='</div>';
  }
  const date=calendarMode==='day'?start:calendarSelected,items=calendarItems(date);
  html+='<section class="calendar-day-detail" aria-labelledby="calendar-detail-title"><div class="row between"><h3 id="calendar-detail-title">'+DAYS[weekday(date)]+' '+fmtDate(date)+'</h3><button class="btn small" type="button" data-new-agenda="'+date+'">+ Activiteit</button></div>'+
    (items.length?items.map(e=>e.legacy?'<div class="entry"><strong>'+escapeHTML(e.title)+'</strong><button class="btn small" data-log-date="'+date+'" data-log-session="'+escapeHTML(e.session)+'">Open sessie</button></div>'+testMarkup(date):agendaRow(date,e,true)+plannerTestMarkup(date,e)).join(''):'<p class="muted">Geen activiteiten gepland.</p>')+'</section>';
  $('agenda-list').innerHTML=html;
}
function initCalendar(){
  document.addEventListener('click',event=>{
    const b=event.target.closest('button');if(!b)return;
    if(b.dataset.calendarMode){calendarMode=b.dataset.calendarMode;calendarDate=calendarSelected||current;agendaWeek=weekMonday(calendarDate);renderAgenda();}
    if(b.dataset.calendarDate){calendarSelected=b.dataset.calendarDate;if(calendarMode==='day')calendarDate=calendarSelected;renderAgenda();}
  });
  $('agenda-current').addEventListener('click',()=>{calendarDate=calendarSelected=current;agendaWeek=weekMonday(current);renderAgenda();});
  $('agenda-create').addEventListener('click',()=>openEventForm(calendarSelected||current,undefined,true));
  $('agenda-dialog').addEventListener('click',event=>{if(event.target.closest('[data-close-agenda]'))$('agenda-dialog').close();});
}
