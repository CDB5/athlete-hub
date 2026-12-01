"""Real Edge + synthetic accounts: guided tour and per-set workout workflow."""
from contextlib import ExitStack
from threading import Event, RLock, Thread

from accounts_checks import AccountHandler, LocalServer, ROOT, browser, login, sync


def verify(a,b,url,server):
    a.viewport(390,844)
    login(a,'alice')
    a.wait("$('tour-dialog').open")
    a.check('first verified login opens the tour without creating workouts',
            "tourStep===0&&Object.keys(state.logs).length===0&&Object.keys(state.events).length===0&&!state.program")
    a.screenshot(ROOT/'tests'/'tour-mobile.png','png')
    for step,tab in enumerate(['today','agenda','logbook','food','sport','account','sport']):
        a.check(f'tour step {step+1} highlights a real visible target',
                f"tourStep==={step}&&!$('{tab}').hidden&&tourTarget().getBoundingClientRect().height>0&&$('tour-dialog').getBoundingClientRect().bottom<=innerHeight")
        if step==5:
            a.check('tour explains automatic synchronization and switching devices',
                    "$('tour-text').textContent.includes('Gesynchroniseerd')&&$('tour-text').textContent.includes('automatisch')&&tourTarget().id==='account-sync'")
        a.js("$('tour-next').click()")
    a.wait('state.tutorial?.done&&pendingWrites===0')
    a.check('completed tour is an account record and returns to Today',
            "!tourActive&&!$('tour-dialog').open&&!$('today').hidden&&state.tutorial.skipped===false")
    sync(a)
    login(b,'alice')
    b.check('tour completion follows the account to a second device',"state.tutorial.done&&!tourActive")
    a.check('five mobile tabs and one sport hub replace the old navigation',"""(() => {
      const tabs=all('.nav [data-tab]').filter(el=>getComputedStyle(el).display!=='none').map(el=>el.textContent.trim()).join(',');
      showTab('sport');
      return tabs==='Vandaag,Agenda,My Gym,Voeding,Mijn sport'&&$('sport').querySelectorAll('.sport-card').length===4&&
        !document.querySelector('.nav [data-tab=training]')&&!document.querySelector('.nav [data-tab=recovery]');
    })()""")
    a.js("showTab('logbook');$('gym-new').click();field($('gym-new-form'),'title').value='Upper A';$('gym-new-form').requestSubmit()")
    a.wait("$('gym-exercise-dialog').open")
    a.check('a new workout has its own agenda event and session',
            "logSession.startsWith('event:')&&state.workouts[gymKey(logDate,logSession)].title==='Upper A'&&gymRows().length===0")
    a.js("field($('gym-exercise-form'),'exercise').value='bench';field($('gym-exercise-form'),'sets').value=3;$('gym-exercise-form').requestSubmit()")
    a.wait('gymRows().length===3&&pendingWrites===0')
    a.check('three unchecked rows do not count as exercise records',
            "gymRows().every(row=>row.completed===false)&&exerciseHistory(exerciseById.bench).length===0&&$('gym-exercises').querySelectorAll('.gym-set-row').length===3")
    a.js("document.querySelector('[data-gym-complete]').click()")
    a.check('checking an empty set gives a red error and leaves it unchecked',
            "$('gym-status').classList.contains('error')&&!gymRows()[0].completed&&!document.querySelector('[data-gym-complete]').checked")
    a.js("""const row=$('gym-exercises').querySelector('.gym-set-row');
      for(const [key,value] of Object.entries({load:'60,5',amount:'8'})){
        const input=row.querySelector('[data-gym-field='+key+']');input.value=value;input.dispatchEvent(new Event('input',{bubbles:true}));
      }
      row.querySelector('[data-gym-complete]').click();""")
    a.wait('pendingWrites===0')
    a.check('comma weights persist and ticking a set turns its whole row green',
            "gymRows()[0].load===60.5&&gymRows()[0].amount===8&&gymRows()[0].completed&&document.querySelector('.gym-set-row').classList.contains('is-complete')&&exerciseHistory(exerciseById.bench).length===1&&$('gym-progress').value===1")
    a.js("document.querySelector('[data-gym-copy-set]').click()")
    a.check('copying a set adds an unchecked row with the previous values',
            "gymRows().length===4&&gymRows().at(-1).completed===false&&gymRows().at(-1).load===60.5&&gymRows().at(-1).amount===8")
    a.js("$('gym-add-exercise').click();field($('gym-exercise-form'),'exercise').value='pulldown';field($('gym-exercise-form'),'sets').value=2;$('gym-exercise-form').requestSubmit()")
    a.wait('gymBlocks().length===2&&pendingWrites===0')
    a.check('all exercises and sets are on one scrollable workout page',
            "$('gym-exercises').querySelectorAll('.gym-exercise').length===2&&gymRows().length===6")
    for width in (320,390,850,1280):
        a.viewport(width,950 if width>800 else 844)
        a.check(f'workout rows fit {width}px without horizontal scrolling',
                "document.documentElement.scrollWidth<=innerWidth+1&&all('.gym-set-row').every(el=>el.scrollWidth<=el.clientWidth+1)")
    a.viewport(390,844)
    a.js("document.querySelector('.gym-exercise').scrollIntoView({block:'start'})")
    a.screenshot(ROOT/'tests'/'my-gym-mobile.png','png')
    a.viewport(1280,950);a.js("window.scrollTo(0,0)");a.screenshot(ROOT/'tests'/'my-gym-desktop.png','png');a.viewport(390,844)
    a.js("const input=document.querySelector('[data-gym-field=load]');input.focus();input.value='62,5';input.dispatchEvent(new Event('input',{bubbles:true}));window.typingField=input;requestSync()")
    a.wait('pendingWrites===0&&!syncRunning')
    a.check('synchronization preserves the focused field and typed decimal',
            "document.activeElement===window.typingField&&window.typingField.value==='62,5'&&gymRows()[0].load===62.5")
    sync(a);sync(b)
    b.check('second device receives checked and draft rows plus the session',
            "Object.values(state.workouts).length===1&&Object.values(state.logs).flatMap(day=>day.sets).length===6&&exerciseHistory(exerciseById.bench).length===1")
    a.js("$('gym-save-routine').click();field($('gym-routine-form'),'name').value='Upper routine';$('gym-routine-form').requestSubmit()")
    a.wait('Object.keys(state.gymRoutines).length===1&&pendingWrites===0')
    a.check('routines and workout metadata survive backup validation and serialization',"""(() => {
      const restored=validateState(JSON.parse(JSON.stringify(state))), roundtrip=stateFromRecords(recordsFromState(restored));
      return Object.keys(roundtrip.gymRoutines).length===1&&Object.keys(roundtrip.workouts).length===1&&
        Object.values(roundtrip.logs).flatMap(day=>day.sets).filter(row=>row.completed===false).length===5&&roundtrip.tutorial.done;
    })()""")
    a.js("window.confirm=()=>true;$('gym-finish').click()")
    a.check('finishing marks only that session complete and leaves draft rows out of records',
            "state.workouts[gymKey(logDate,logSession)].status==='finished'&&state.events[logDate][0].done&&exerciseHistory(exerciseById.bench).length===1")
    a.js("window.firstGymSession=logSession;$('gym-new').click();field($('gym-new-form'),'routine').value=Object.keys(state.gymRoutines)[0];field($('gym-new-form'),'title').value='Upper B';$('gym-new-form').requestSubmit()")
    a.wait('gymRows().length===6&&pendingWrites===0')
    a.check('reusing a routine creates separate unchecked sets and shows prior performance',
            "logSession!==window.firstGymSession&&gymRows().every(row=>row.completed===false)&&exerciseHistory(exerciseById.bench).length===1&&$('gym-exercises').querySelector('.gym-previous').textContent.includes('62,5')")
    a.js("showTab('training');$('program-catalog').open=true;document.querySelector('[data-program-template]').click();field(programForm,'start').value='2026-11-30';programForm.requestSubmit();selectLog('2026-12-01',undefined,programLogId('2026-12-01'));$('gym-start-planned').click()")
    a.wait('gymRows().length>0&&pendingWrites===0')
    a.check('planned workout loads prescribed rows without inventing completed sets',
            "gymBlocks().length===6&&gymRows().every(row=>row.completed===false)&&gymRows().filter(row=>row.exercise==='bench').length===3&&gymRows().find(row=>row.exercise==='bench').amount===6&&!state.done[logDate]")
    a.js("selectLog(current,undefined,window.firstGymSession);$('gym-finish').click()")
    a.check('reopening a workout also reopens its agenda event',
            "state.workouts[gymKey(logDate,logSession)].status==='active'&&!state.events[logDate][0].done")
    sync(a)
    a.navigate(url+'#logbook');a.wait('typeof readyToRender!=="undefined"&&readyToRender&&canUseApp()&&accountInfo?.lastSuccess&&!accountInfo.busy')
    a.check('reload restores session metadata and does not repeat the tour',
            "state.tutorial.done&&!tourActive&&Object.keys(state.workouts).length===3&&Object.keys(state.gymRoutines).length===1")
    a.js("showTab('sport');$('sport').querySelector('[data-tour-start]').click()")
    a.check('the tour can be replayed and skipped from My sport',"tourActive&&$('tour-dialog').open")
    a.js("$('tour-skip').click()")
    a.wait('pendingWrites===0')
    assert not a.errors,a.errors
    assert not b.errors,b.errors


if __name__=='__main__':
    with LocalServer(('127.0.0.1',0),AccountHandler) as server:
        server.records={};server.data_lock=RLock();server.signups=[];server.recoveries=[];server.resends=[];server.schema_ready=True
        server.pause_next=False;server.upload_started=Event();server.release_upload=Event();server.release_upload.set();server.auto_tutorial_done=False
        worker=Thread(target=server.serve_forever,daemon=True);worker.start()
        try:
            with ExitStack() as stack:
                url=f'http://127.0.0.1:{server.server_port}/athlete-hub/'
                verify(browser(stack,url,seed=False),browser(stack,url,seed=False),url,server)
        finally:server.shutdown();worker.join()
