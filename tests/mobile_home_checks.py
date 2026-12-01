"""Mobile layout, Today-first startup, and explicit session completion."""
from contextlib import ExitStack
from threading import Event, RLock, Thread

from accounts_checks import AccountHandler, LocalServer, ROOT, browser, login, sync


def verify(a,b,url,server):
    a.viewport(390,844)
    login(a,'alice')
    a.check('signing in opens Today',"!$('today').hidden&&location.hash==='#today'")
    a.js("showTab('sport')")
    a.send('Page.reload')
    a.wait("typeof readyToRender!=='undefined'&&readyToRender&&canUseApp()&&accountInfo?.lastSuccess&&!accountInfo.busy")
    a.check('reloading a saved My sport URL starts on Today',"!$('today').hidden&&location.hash==='#today'")
    a.check('the footer no longer offers a copy-link control',"!$('copy-link')&&!$('footer-status')&&!document.querySelector('footer').textContent.includes('Kopieer link')")
    a.check('an empty Today does not show a future workout',"$('today-next').textContent.includes('Geen sessie gepland vandaag')")
    a.js("showTab('logbook');$('gym-new').click();field($('gym-new-form'),'title').value='Sprongkracht & benen · Vertical Jump';$('gym-new-form').requestSubmit();field($('gym-exercise-form'),'exercise').value='bench';field($('gym-exercise-form'),'sets').value=1;$('gym-exercise-form').requestSubmit()")
    a.wait('gymRows().length===1&&pendingWrites===0')
    for width in (320,390,430,768):
        a.viewport(width,844)
        a.check(f'date and session have separate rows and fit at {width}px',"""(() => {
          const date=$('log-date').getBoundingClientRect(),session=$('log-session').getBoundingClientRect(),box=document.querySelector('.log-context').getBoundingClientRect();
          return date.bottom<session.top&&date.left>=box.left-1&&date.right<=box.right+1&&
            session.left>=box.left-1&&session.right<=box.right+1&&document.documentElement.scrollWidth<=innerWidth+1;
        })()""")
    a.viewport(390,844);a.js("window.scrollTo(0,0)");a.screenshot(ROOT/'tests'/'my-gym-mobile-fields.png','png')
    a.js("""(() => {window.homeSession=logSession;window.homeDate=logDate;
      const row=document.querySelector('[data-gym-row]');
      for(const [key,val] of Object.entries({load:'60',amount:'5'})){
        const input=row.querySelector('[data-gym-field='+key+']');input.value=val;input.dispatchEvent(new Event('input',{bubbles:true}));
      }
      row.querySelector('[data-gym-complete]').click();
      const day=plusDay(current,1),item=cleanEvent({id:uid(),title:'Future session must stay in Agenda',kind:'strength',done:false});
      (state.events[day]??=[]).push(item);saveStatus(null,'',storedListItem('event',item,day));
      showTab('today');})()""")
    a.check('checking the last set does not silently finish the session',"!sessionFinished(current,window.homeSession)&&!$('today-next').classList.contains('is-complete')")
    a.js("selectLog(window.homeDate,undefined,window.homeSession);$('gym-finish').click()")
    a.wait('pendingWrites===0')
    a.check('finishing shows a prominent green status and moves focus to it',"""$('gym-summary').classList.contains('is-finished')&&
      $('gym-session-state').textContent.includes('Training voltooid')&&document.activeElement===$('gym-session-state')&&
      !$('gym-view-today').hidden&&$('gym-finish').textContent==='Training heropenen'""")
    a.screenshot(ROOT/'tests'/'my-gym-mobile-complete.png','png')
    a.js("$('gym-view-today').click()")
    a.check('Today keeps the completed session rather than advancing to tomorrow',"""!$('today').hidden&&$('today-next').classList.contains('is-complete')&&
      $('today-next').textContent.includes('Sessie van vandaag voltooid')&&$('today-next').textContent.includes('Sprongkracht & benen')&&
      !$('today-next').textContent.includes('Future session must stay in Agenda')""")
    a.screenshot(ROOT/'tests'/'today-mobile-complete.png','png')
    sync(a);login(b,'alice')
    b.check('completion and Today start follow the same account to another device',"!$('today').hidden&&$('today-next').classList.contains('is-complete')&&$('today-next').textContent.includes('Sessie van vandaag voltooid')")
    a.js("""(() => {const item=cleanEvent({id:uid(),title:'Volleybal later vandaag',kind:'volleyball',time:'20:00',done:false});
      (state.events[current]??=[]).push(item);saveStatus(null,'',storedListItem('event',item,current));renderToday();})()""")
    a.check('a second session today keeps the first completion visible',"!$('today-next').classList.contains('is-complete')&&$('today-next').textContent.includes('1 van 2 sessies voltooid')&&$('today-next').textContent.includes('Volleybal later vandaag')")
    a.js("selectLog(window.homeDate,undefined,window.homeSession);$('gym-finish').click();showTab('today')")
    a.check('reopening clears the completion indication on Today',"!$('today-next').classList.contains('is-complete')&&!$('today-next').textContent.includes('1 van 2 sessies voltooid')")
    a.js("showTab('agenda');all('[data-agenda-done]').find(el=>'event:'+el.dataset.agendaDone===window.homeSession).click();selectLog(window.homeDate,undefined,window.homeSession)")
    a.check('completion marked in Agenda is also shown in My Gym',"$('gym-summary').classList.contains('is-finished')&&$('gym-finish').textContent==='Training heropenen'")
    a.js("$('gym-finish').click()")
    a.check('a session completed from Agenda can be reopened normally',"!sessionFinished(logDate,logSession)&&!$('gym-summary').classList.contains('is-finished')")
    a.check('program completion and rest days also stay specific to today',"""(() => {
      const previous={current,START,program:state.program,done:state.done,events:state.events,workouts:state.workouts};
      try{
        current=START='2026-11-30';state.program={start:START,enabled:true};state.done={[current]:true};state.events={};state.workouts={};showTab('today');
        if(!$('today-next').textContent.includes('Sessie van vandaag voltooid')||!$('today-next').classList.contains('is-complete'))return false;
        current='2026-12-01';renderToday();
        if($('today-next').classList.contains('is-complete')||!$('today-next').textContent.includes('Bovenlichaam'))return false;
        current='2026-12-03';renderToday();return $('today-next').textContent.includes('Rustdag');
      }finally{current=previous.current;START=previous.START;Object.assign(state,{program:previous.program,done:previous.done,events:previous.events,workouts:previous.workouts});renderToday();}
    })()""")
    a.wait('pendingWrites===0');sync(a)
    a.navigate(url+'?home-start=1#logbook');a.wait("typeof readyToRender!=='undefined'&&readyToRender&&canUseApp()&&accountInfo?.lastSuccess&&location.search==='?home-start=1'")
    a.check('even a saved My Gym URL opens Today on a fresh launch',"!$('today').hidden&&location.hash==='#today'")
    a.navigate(url+'?legal-check=1#privacy');a.wait("typeof readyToRender!=='undefined'&&readyToRender&&location.search==='?legal-check=1'")
    a.check('explicit privacy links remain usable',"!$('privacy').hidden")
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
                verify(browser(stack,url,seed=False),browser(stack,url,seed=False),url,server)
        finally:server.shutdown();worker.join()
