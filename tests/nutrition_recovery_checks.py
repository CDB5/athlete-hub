"""Per-user nutrition estimates, plausibility, health flags and cache erasure."""
from contextlib import ExitStack
from threading import Event, RLock, Thread
from accounts_checks import AccountHandler, LocalServer, ROOT, browser, login, sync

def verify(a,b,url,server):
    login(a,'alice');a.viewport(390,844)
    a.check('a new user gets no assumed calorie or protein target',"nutritionMode()==='log'&&!activeGoalFor(current)&&!$('today-food').textContent.includes('2760')&&!$('today-food').textContent.includes('160')")
    a.js("""showTab('food');$('nutrition-calculator').open=true;const form=$('nutrition-profile-form');
      for(const [key,val] of Object.entries({date:current,age:28,weight:78,height:178,pal:1.4,method:'mifflin',sex:'male',fat:18}))field(form,key).value=val;
      field(form,'contextOK').checked=true;form.requestSubmit();""")
    a.wait('state.nutritionProfile?.weight===78&&pendingWrites===0')
    a.check('Mifflin uses this user’s data and macros agree with calories',"""(() => {const e=nutritionEstimate(current);return e.ready&&Math.abs(e.rmr-1757.5)<.01&&e.kcal===4*e.p+4*e.c+9*e.f&&e.low<e.kcal&&e.high>e.kcal&&e.p===125;})()""")
    a.js("""(() => {window.beforeSport=nutritionEstimate(current).kcal;const item=cleanEvent({id:uid(),title:'Gym voor voedingsberekening',kind:'strength',minutes:60});
      window.nutritionSession=eventLogId(item);(state.events[current]??=[]).push(item);saveStatus(null,'',storedListItem('event',item,current));renderFood();})()""")
    a.check('unconfirmed training duration never silently becomes a complete target',"!nutritionEstimate(current).ready&&!activeGoalFor(current)")
    a.js("""(() => {const form=Array.from(document.querySelectorAll('.nutrition-activity-form')).find(el=>el.dataset.date===current&&el.dataset.session===window.nutritionSession);form.closest('details').open=true;field(form,'minutes').value=60;field(form,'met').value=3.5;form.requestSubmit();})()""")
    a.wait('nutritionEstimate(current).ready&&pendingWrites===0')
    a.check('daily sports are added after subtracting energy already counted in the base',"""(() => {const e=nutritionEstimate(current);return Math.abs(e.sports-(3.5*3.5*78/200*60-e.base/1440*60))<.01&&e.kcal>window.beforeSport&&e.activities.length===1;})()""")
    a.check('the body-composition method is optional and uses fat-free mass',"""(() => {const d=structuredClone(state);d.nutritionProfile.method='cunningham';const e=nutritionEstimate(current,d);return e.ready&&Math.abs(e.ffm-78*.82)<.001&&Math.abs(e.rmr-(500+22*78*.82))<.001;})()""")
    a.check('unsupported ages and missing formula inputs do not produce targets',"""(() => {for(const patch of [{age:16},{age:70},{sex:''},{method:'cunningham',fat:null},{contextOK:false}]){const d=structuredClone(state);Object.assign(d.nutritionProfile,patch);if(nutritionEstimate(current,d).ready)return false;}return true;})()""")
    a.check('different user weights really change the computed targets',"""(() => {const d=structuredClone(state);d.nutritionProfile.weight=100;return nutritionEstimate(current,d).kcal!==nutritionEstimate(current).kcal&&nutritionEstimate(current,d).p===160;})()""")
    a.check('nutrition profiles, confirmed minutes and mode survive backup roundtrip',"""(() => {const d=stateFromRecords(recordsFromState(validateState(JSON.parse(JSON.stringify(state)))));return d.nutritionProfile.weight===78&&d.nutritionMode==='estimated'&&nutritionEstimate(current,d).ready;})()""")
    a.check('200 g protein per 100 g and impossible macro sums are rejected',"""(() => {const item={id:'bad',name:'Onmogelijk',unit:'g',status:'regular',kcal:800,p:200,c:0,f:0};return cleanProduct(item)===null&&nutritionCheck({...item,p:60,c:60}).errors.length>0&&nutritionCheck({...item,p:20,basis:'portion',amount:10}).errors.length>0;})()""")
    a.check('ml density and energy mismatches are warnings with separate treatment',"nutritionCheck({unit:'ml',basis:100,kcal:480,p:0,c:120,f:0}).errors.length===0&&nutritionCheck({unit:'ml',basis:100,kcal:480,p:0,c:120,f:0}).warnings.length>0&&nutritionCheck({unit:'g',basis:100,kcal:500,p:10,c:10,f:0}).warnings.length>0")
    a.js("showTab('food');setFoodFields({name:'Onmogelijke voeding',amount:100,basis:100,kcal:800,p:200,c:0,f:0});foodForm.requestSubmit()")
    a.check('invalid meal input shows an error without being saved',"$('food-plausibility').classList.contains('error')&&!(state.meals[current]??[]).some(item=>item.name==='Onmogelijke voeding')")
    a.js("setFoodFields({name:'Pasta droog',preparation:'dry',unit:'g',amount:100,basis:100,kcal:355,p:13,c:72,f:1.6});foodForm.requestSubmit()")
    a.wait('pendingWrites===0')
    a.check('food snapshots retain units and dry/raw/prepared state',"state.meals[current].some(item=>item.name==='Pasta droog'&&item.preparation==='dry'&&item.unit==='g')")
    a.check('pain and illness take precedence over good sleep or readiness',"""(() => {for(const [pain,illness,level] of [['pain','none','hold'],['none','fever','hold'],['none','mild','hold'],['urgent','none','urgent']]){const d=emptyState();d.checkins[current]={sleep:8,quality:5,energy:5,legs:5,pain,illness};if(recoveryAssessment(current,d).level!==level)return false;}const d=emptyState();d.checkins[current]={sleep:8,energy:5,legs:5,note:'pijn aan mijn knie'};return recoveryAssessment(current,d).level==='limited';})()""")
    a.js("showTab('recovery');loadCheckin(current);field(recoveryForm,'pain').value='pain';field(recoveryForm,'illness').value='none';field(recoveryForm,'sleep').value=8;field(recoveryForm,'energy').value=5;recoveryForm.requestSubmit()")
    a.wait("state.checkins[current]?.pain==='pain'&&pendingWrites===0")
    a.check('structured health answers persist and stop the normal advice',"$('recovery-advice').textContent.includes('Standaardadvies onderbroken')&&!$('recovery-advice').textContent.includes('Volgens plan')")
    for width in (320,390,1280):
        a.viewport(width);a.js("showTab('food');$('nutrition-calculator').open=true")
        a.check(f'calculator fits {width}px',"document.documentElement.scrollWidth<=innerWidth+1")
    a.viewport(390,844);a.js("$('nutrition-calculator').scrollIntoView({block:'start'})");a.screenshot(ROOT/'tests'/'nutrition-calculator-mobile.png','png')
    sync(a);login(b,'bob')
    b.check('a different account has no inherited nutritional profile or goals',"!state.nutritionProfile&&!activeGoalFor(current)&&nutritionMode()==='log'")
    b.js("$('account-signout').click()");b.wait('!accountUser');login(b,'alice')
    b.check('the same account receives its personal profile on another device',"state.nutritionProfile.weight===78&&nutritionEstimate(current).ready&&state.checkins[current].pain==='pain'")
    a.check('CSP is present and does not permit inline JavaScript',"document.querySelector('meta[http-equiv=\"Content-Security-Policy\"]').content.includes(\"default-src 'none'\")&&!document.querySelector('meta[http-equiv=\"Content-Security-Policy\"]').content.split('script-src')[1].split(';')[0].includes(\"'unsafe-inline'\")")
    a.js("showTab('account');window.confirm=()=>true;$('account-signout-clear').click()")
    a.wait("!accountUser&&$('account-message').textContent.includes('toestel zijn gewist')")
    a.check('signout plus erasure removes only this account’s local records',"!canUseApp()&&!state.nutritionProfile&&Object.keys(state.meals).length===0")
    a.check('erasure also clears old private content from hidden screens and forms',"!document.body.textContent.includes('Pasta droog')&&!$('food-entries').children.length&&field($('nutrition-profile-form'),'weight').value===''&&field(recoveryForm,'note').value===''")
    a.check('the actual IndexedDB account cache is empty after erasure',"""(async()=>{const cache=await AthleteCloudStore.open({userId:'11111111-1111-4111-8111-111111111111',project:accountConfig.project,credentials:async()=>null,onChanged:()=>{},onStatus:()=>{}});const empty=cache.initial.length===0;cache.close();return empty;})()""")
    login(a,'alice')
    a.check('local erasure preserves the online account and its data',"state.nutritionProfile.weight===78&&state.meals[current].some(item=>item.name==='Pasta droog')")
    a.send('Network.emulateNetworkConditions',offline=True,latency=0,downloadThroughput=0,uploadThroughput=0)
    a.js("showTab('food');setFoodFields({name:'Nog niet verzonden',amount:100,basis:100,kcal:60,p:10,c:4,f:.2});foodForm.requestSubmit()")
    a.wait('pendingWrites===0&&accountInfo.pending>0')
    a.js("showTab('account');$('account-signout-clear').click()")
    a.wait("$('account-message').textContent.includes('Synchroniseer eerst')")
    a.check('offline unsent records prevent erasure and remain accessible',"canUseApp()&&state.meals[current].some(item=>item.name==='Nog niet verzonden')&&$('account-message').classList.contains('error')")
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
