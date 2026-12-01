"""New intake to planned session, compact screens and multi-device persistence.

All accounts and online requests are synthetic, handled by the local fixture.
"""
from contextlib import ExitStack
from threading import Event,RLock,Thread
from pathlib import Path
from accounts_checks import AccountHandler,LocalServer,ROOT,browser,login,sync

SHOTS=(ROOT if (ROOT/'onderzoek').exists() else ROOT.parent)/'onderzoek'/'trainingsdoelen'
if not SHOTS.exists():SHOTS=ROOT/'tests'

def verify(a,b,url):
    login(a,'alice',intake=False)
    a.check('a new account starts with a blank personal intake',"$('intake-dialog').open&&!state.athleteIntake&&!state.athletePlanId&&!field($('intake-form'),'weight').value&&Object.keys(state.meals).length===0")
    a.viewport(390,844)
    a.check('intake fits a phone',"document.documentElement.scrollWidth<=innerWidth+1&&$('intake-dialog').getBoundingClientRect().right<=innerWidth")
    a.js("""fillIntake(AthletePrograms.clean({goal:'vertical',level:'advanced',frequency:2,minutes:75,start:plusDay(weekMonday(current),7),age:21,weight:84,height:190,sex:'male',health:true,nutrition:'estimated',contextOK:true,available:[0,1],
      sports:[{day:2,kind:'volleyball',time:'19:30',minutes:150,active:90,met:6,intensity:'hard'},
      {day:4,kind:'volleyball',time:'20:00',minutes:120,active:80,met:6,intensity:'hard'},
      {day:5,kind:'match',time:'18:30',minutes:180,active:90,met:6,intensity:'hard'}]}));intakeStep=3;showIntakeStep();persistIntake();""")
    a.wait('pendingWrites===0');sync(a)
    a.send('Page.reload');a.wait("typeof readyToRender!=='undefined'&&readyToRender&&canUseApp()&&accountInfo?.lastSuccess")
    a.js("if(tourActive)stopTour();openIntake()")
    a.check('draft and intake step survive reopening',"intakeStep===3&&number($('intake-form'),'weight')===84&&readIntake().sports.length===3&&readIntake().available.length===2")
    a.js('intakeStep=5;showIntakeStep()')
    a.check('proposal includes all seven daily nutrition estimates',"!$('intake-apply').disabled&&$('intake-preview').querySelectorAll('tbody tr').length===7&&$('intake-preview').textContent.includes('65%')")
    a.check('an existing one-off match is included in the scheduling checks',"""(()=>{const original=state.events,p=readIntake(),date=plusDay(p.start,1);try{state.events={[date]:[cleanEvent({id:'extra-match',kind:'match',title:'Extra wedstrijd',time:'19:00',minutes:90})]};return buildUserPlan(p).errors.some(e=>e.includes('Extra wedstrijd'));}finally{state.events=original;}})()""")
    a.screenshot(SHOTS/'intake-mobile.png','png')
    a.js("$('intake-apply').click()")
    a.wait("!intakeApplying&&!$('intake-dialog').open&&!!state.athletePlanId")
    a.js('if(tourActive)finishTour(true)')
    a.check('applying creates 24 gym sessions and preserves daily targets',"Object.values(state.events).flat().filter(e=>e.planId===state.athletePlanId).length===24&&Object.keys(state.dailyTargets).length===84&&nutritionMode()==='estimated'")
    a.check('jump tests are inside the first and last relevant sessions',"Object.values(state.events).flat().filter(e=>e.planTest==='baseline').length===1&&Object.values(state.events).flat().filter(e=>e.planTest==='final').length===1&&!document.querySelector('.nav [data-tab=tests]')")
    a.js("window.planStart=state.athleteIntake.start;window.plannedEvent=state.events[window.planStart].find(e=>e.planId);showTab('agenda');calendarDate=calendarSelected=window.planStart;agendaWeek=weekMonday(window.planStart);renderAgenda()")
    for width in [320,390,430,1280]:
        a.viewport(width,844)
        a.check(f'calendar fits {width}px',"document.documentElement.scrollWidth<=innerWidth+1")
    a.viewport(390,844)
    a.check('mobile week has seven compact cells',"document.querySelectorAll('.calendar-week .calendar-cell').length===7&&document.querySelector('.calendar-week').getBoundingClientRect().height<120")
    a.screenshot(SHOTS/'agenda-mobile-week.png','png')
    a.js("document.querySelector('[data-calendar-mode=month]').click()")
    a.check('month mode renders a complete calendar grid',"document.querySelectorAll('.calendar-month .calendar-cell').length===42")
    a.js("document.querySelector('[data-calendar-mode=day]').click();$('agenda-create').click()")
    a.check('planning opens a modal rather than a permanent form',"$('agenda-dialog').open&&$('agenda-form').closest('dialog')!==null")
    a.js("$('agenda-cancel').click();selectLog(window.planStart,undefined,eventLogId(window.plannedEvent));gymPlanned()")
    a.check('programme events load real editable sets into My Gym',"gymRows().length>0&&gymBlocks().length>=5&&gymRows().every(s=>s.completed===false)&&$('log-test').textContent.includes('Nulmeting')&&$('gym-new').hidden")
    a.js("""(()=>{const row=[...document.querySelectorAll('[data-gym-row]')].find(el=>el.querySelector('[data-gym-field=load]'));
      window.recordExercise=gymRows().find(s=>s.id===row.dataset.gymRow).exercise;
      for(const [key,val] of Object.entries({load:'80',amount:'5',rpe:'9'})){const c=row.querySelector('[data-gym-field='+key+']');c.value=val;c.dispatchEvent(new Event('input',{bubbles:true}));}
      row.querySelector('[data-gym-complete]').click();})()""")
    a.check('completed sets turn green and produce eligible strength records',"document.querySelector('.gym-set-row.is-complete')&&exerciseRecords(exerciseById[window.recordExercise],exerciseHistory(exerciseById[window.recordExercise])).est>80")
    a.js("showTab('food');selectFoodDate(window.planStart)")
    a.check('nutrition has four filling meters and starts with compact input',"document.querySelectorAll('#food-totals progress').length===4&&foodForm.hidden&&!$('food-eaten').open&&document.querySelectorAll('[data-mode]').length===5")
    a.js("foodMode('manual');setFoodFields({name:'Testmaaltijd',amount:100,basis:100,kcal:400,p:30,c:50,f:9});foodForm.requestSubmit()")
    a.wait('pendingWrites===0')
    a.check('adding food fills the bars without expanding the whole food list',"$('food-totals').querySelector('progress').value===400&&!$('food-eaten').open&&$('food-eaten-label').textContent.includes('1 item')")
    a.screenshot(SHOTS/'voeding-mobile.png','png')
    a.js("$('open-products').click()")
    a.check('product management is behind a button and modal',"$('products-dialog').open&&$('products').closest('dialog')!==null")
    a.js("showTab('today')")
    a.check('changing page closes product management',"!$('products-dialog').open")
    a.check('Today no longer contains Training progress',"!$('today').textContent.includes('TRAININGSVOORTGANG')")
    for page in ['training','library','about','recovery']:
        a.js(f"showTab('{page}')")
        a.check(f'{page} has a back button',f"$('{page}').querySelector('.back-link[data-open=sport]')!==null")
    a.wait('pendingWrites===0');sync(a);login(b,'alice')
    b.check('a second device gets the plan, intake, sessions, targets and food',"!!state.athleteIntake&&!!state.athletePlans[state.athletePlanId]&&Object.keys(state.dailyTargets).length===84&&Object.values(state.meals).flat().some(m=>m.name==='Testmaaltijd')")
    b.check('backup validation and record conversion preserve the new data',"(()=>{const data=validateState(stateFromRecords(recordsFromState(state)));return data.athletePlanId===state.athletePlanId&&Object.keys(data.dailyTargets).length===84&&Object.values(data.events).flat().some(e=>e.planTest);})()")
    a.js("""window.oldLogCount=Object.values(state.logs).flatMap(l=>l.sets).length;window.oldPlan=state.athletePlanId;openIntake();field($('intake-form'),'weight').value='86';intakeStep=5;showIntakeStep();window.previewKcal=nutritionEstimate(readIntake().start,previewIntakeData(buildUserPlan(readIntake()))).kcal;$('intake-apply').click()""")
    a.wait("!intakeApplying&&!$('intake-dialog').open")
    a.check('replanning preserves performed sets, archives old plan and avoids duplicate sport',"Object.values(state.logs).flatMap(l=>l.sets).length===window.oldLogCount&&!!state.athletePlans[window.oldPlan]&&state.events[plusDay(window.planStart,2)].filter(e=>e.kind==='volleyball').length===1")
    a.check('a started programme session is not duplicated on replanning',"state.events[window.planStart].filter(e=>e.kind==='strength').length===1")
    a.check('confirmed nutrition matches the reviewed proposal including a kept session',"state.dailyTargets[window.planStart].kcal===window.previewKcal")
    a.js("showTab('account');$('account-delete-open').click();window.deleteCalls=0;window.originalFetch=fetch;window.fetch=(input,options)=>{if(String(input).endsWith('/functions/v1/delete-account'))window.deleteCalls++;return window.originalFetch(input,options);};field($('account-delete-form'),'password').value='synthetic-password';field($('account-delete-form'),'confirmation').value='VERWIJDER';field($('account-delete-form'),'understand').checked=true;$('account-delete-form').requestSubmit()")
    a.check('deletion asks a distinct final question before any server request',"$('account-delete-final').open&&window.deleteCalls===0")
    a.js("$('account-delete-final-cancel').click()")
    a.wait("!$('account-delete-final').open")
    a.check('cancelling the final question keeps account and data',"canUseApp()&&!!state.athletePlanId&&window.deleteCalls===0")
    assert not a.errors,a.errors
    assert not b.errors,b.errors

if __name__=='__main__':
    with LocalServer(('127.0.0.1',0),AccountHandler) as server:
        server.records={};server.data_lock=RLock();server.signups=[];server.recoveries=[];server.resends=[];server.schema_ready=True
        server.pause_next=False;server.upload_started=Event();server.release_upload=Event();server.release_upload.set()
        worker=Thread(target=server.serve_forever,daemon=True);worker.start()
        try:
            with ExitStack() as stack:
                url=f'http://127.0.0.1:{server.server_port}/athlete-hub/'
                verify(browser(stack,url,seed=False),browser(stack,url,seed=False),url)
        finally:server.shutdown();worker.join()
