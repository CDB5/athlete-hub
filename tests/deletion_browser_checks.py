"""Browser handling of denied/confirmed deletion; no real user is deleted."""
from contextlib import ExitStack
from threading import Event,RLock,Thread
from accounts_checks import AccountHandler,LocalServer,ROOT,browser,login

def verify(tab,url):
    login(tab,'alice')
    tab.js("""showTab('account');$('account-delete-open').click();
      window.deleteOriginalFetch=window.fetch;window.deleteResponses=404;window.deleteBodies=[];
      window.fetch=async(input,options)=>{
        if(String(typeof input==='string'?input:input.url).endsWith('/functions/v1/delete-account')){
          window.deleteBodies.push(JSON.parse(options.body));return new Response(JSON.stringify(window.deleteResponses===200?{deleted:true}:{error:'Test denied'}),{status:window.deleteResponses,headers:{'Content-Type':'application/json'}});
        }return window.deleteOriginalFetch(input,options);
      };
      field($('account-delete-form'),'password').value='synthetic-password';field($('account-delete-form'),'confirmation').value='VERWIJDER';field($('account-delete-form'),'understand').checked=true;$('account-delete-form').requestSubmit();$('account-delete-final-yes').click();""")
    tab.wait("$('account-delete-status').textContent.includes('nog niet geïnstalleerd')")
    tab.check('an unavailable delete function preserves login and gives a red error',"canUseApp()&&$('account-delete-dialog').open&&$('account-delete-status').classList.contains('error')&&field($('account-delete-form'),'password').value===''")
    tab.js("window.deleteResponses=200;field($('account-delete-form'),'password').value='synthetic-password';$('account-delete-form').requestSubmit();$('account-delete-final-yes').click()")
    tab.wait("!accountUser&&$('account-message').textContent.includes('account en online appgegevens zijn verwijderd')")
    tab.check('confirmed server deletion signs out and closes the deletion form',"!canUseApp()&&!$('account-delete-dialog').open&&!document.querySelector('.nav:not([hidden])')&&window.deleteBodies.length===2")
    tab.check('the browser never supplies another user ID for deletion',"window.deleteBodies.every(body=>Object.keys(body).sort().join(',')==='confirmation,password')")
    tab.check('confirmed deletion clears the local account stores',"""(async()=>{const cache=await AthleteCloudStore.open({userId:'11111111-1111-4111-8111-111111111111',project:accountConfig.project,credentials:async()=>null,onChanged:()=>{},onStatus:()=>{}});const empty=cache.initial.length===0;cache.close();return empty;})()""")
    login(tab,'alice')
    tab.js("""showTab('account');$('account-delete-open').click();
      window.fetch=async(input,options)=>String(typeof input==='string'?input:input.url).endsWith('/functions/v1/delete-account')?
        new Promise(resolve=>{window.finishDelayedDeletion=()=>resolve(new Response(JSON.stringify({deleted:true}),{status:200,headers:{'Content-Type':'application/json'}}));}):window.deleteOriginalFetch(input,options);
      field($('account-delete-form'),'password').value='synthetic-password';field($('account-delete-form'),'confirmation').value='VERWIJDER';field($('account-delete-form'),'understand').checked=true;$('account-delete-form').requestSubmit();$('account-delete-final-yes').click();""")
    tab.wait('typeof window.finishDelayedDeletion===\"function\"')
    tab.js("accountClient.auth.signInWithPassword({email:'bob@example.invalid',password:'synthetic-password'})")
    tab.wait("accountUser?.id==='22222222-2222-4222-8222-222222222222'&&canUseApp()")
    tab.check('switching identity closes and clears the previous deletion form',"!$('account-delete-dialog').open&&field($('account-delete-form'),'password').value===''")
    tab.js('window.finishDelayedDeletion()')
    tab.wait("$('account-message').textContent.includes('andere aanmelding is niet gewijzigd')")
    tab.check('a late deletion reply does not sign out a newly selected account',"accountClient.auth.getSession().then(result=>canUseApp()&&accountUser.id==='22222222-2222-4222-8222-222222222222'&&result.data.session.user.id===accountUser.id)")
    assert not tab.errors,tab.errors

if __name__=='__main__':
    with LocalServer(('127.0.0.1',0),AccountHandler) as server:
        server.records={};server.data_lock=RLock();server.signups=[];server.recoveries=[];server.resends=[];server.schema_ready=True
        server.pause_next=False;server.upload_started=Event();server.release_upload=Event();server.release_upload.set()
        worker=Thread(target=server.serve_forever,daemon=True);worker.start()
        try:
            with ExitStack() as stack:
                url=f'http://127.0.0.1:{server.server_port}/athlete-hub/'
                verify(browser(stack,url,seed=False),url)
        finally:server.shutdown();worker.join()
