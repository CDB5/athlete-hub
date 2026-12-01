"""Mandatory login, red errors, email verification, and private program restore."""
from contextlib import ExitStack
from threading import Event, RLock, Thread

from browser_checks import SITE
from accounts_checks import AccountHandler, LocalServer, ROOT, USERS, browser, login, sync


def verify(a,b,url,server):
    a.viewport(390,844)
    a.check("a visitor starts on the locked account screen", """!accountUser&&!database&&!canUseApp()&&
      !hasPersonalData()&&!$('account').hidden&&document.querySelector('.nav').hidden&&$('today').hidden""")
    a.check("the startup dialog offers only signup and login", """$('account-start-dialog').open&&
      $('account-start-dialog').querySelectorAll('[data-account-start]').length===2&&
      !$('account-start-dialog').textContent.includes('Verder op')&&!$('account-start-dialog').querySelector('form')""")
    a.send('Input.dispatchKeyEvent',type='keyDown',key='Escape',code='Escape')
    a.send('Input.dispatchKeyEvent',type='keyUp',key='Escape',code='Escape')
    a.check("Escape cannot dismiss the mandatory account choice", "$('account-start-dialog').open&&!canUseApp()")
    a.screenshot(ROOT/"tests"/"mandatory-account-mobile.png","png")
    a.check("privacy remains public but feature routes stay locked", """(() => {
      $('account-start-dialog').querySelector('[data-auth-public=privacy]').click();
      if($('privacy').hidden||!document.querySelector('.nav').hidden)return false;
      for(const view of ['today','agenda','food','training','logbook','settings']){
        showTab(view);if($('account').hidden)return false;
      }
      return !canUseApp()&&!database;
    })()""")
    a.check("hidden training forms cannot create a program before login", """(() => {
      field(programForm,'start').value='2026-11-30';programForm.requestSubmit();
      return !state.program&&!database&&$('account-message').classList.contains('error');
    })()""")
    a.js("""field($('account-login-form'),'identifier').value='alice@example.invalid';
      field($('account-login-form'),'password').value='incorrect-password';$('account-login-form').requestSubmit();""")
    a.wait("$('account-message').textContent.includes('Aanmelden mislukt')")
    a.check("wrong credentials produce a visible red alert and no app access", """$('account-message').classList.contains('error')&&
      $('account-message').getAttribute('role')==='alert'&&getComputedStyle($('account-message')).color==='rgb(146, 32, 32)'&&!canUseApp()""")
    a.screenshot(ROOT/"tests"/"login-error-mobile.png","png")
    a.js("""const form=$('account-register-form');
      for(const [key,value] of Object.entries({username:'pending',email:'pending@example.invalid',password:'synthetic-password',repeat:'different-password'}))field(form,key).value=value;
      form.requestSubmit();""")
    a.wait("$('account-message').textContent==='De wachtwoorden komen niet overeen.'")
    a.check("registration validation errors are red", "$('account-message').classList.contains('error')&&!canUseApp()")
    a.js("field($('account-register-form'),'repeat').value='synthetic-password';field($('account-register-form'),'password').value='synthetic-password';$('account-register-form').requestSubmit()")
    a.wait("$('email-verification-dialog').open")
    a.check("signup displays the verification steps and remains locked", """!canUseApp()&&!accountUser&&
      $('verification-email-label').textContent==='pending@example.invalid'&&
      $('email-verification-dialog').textContent.includes('Bevestig je e-mailadres')&&
      !$('account-message').classList.contains('error')""")
    a.screenshot(ROOT/"tests"/"email-verification-mobile.png","png")
    a.js("$('email-verification-dialog').querySelector('details').open=true;$('verification-email-form').requestSubmit()")
    a.wait("$('verification-status').textContent.startsWith('Wacht nog')")
    assert server.resends==[]
    a.check("confirmation resend cooldown is enforced and displayed in red", "$('verification-status').classList.contains('error')")
    a.js("verificationResendAfter=0;$('verification-email-form').requestSubmit()")
    a.wait("$('verification-status').textContent.startsWith('Aanvraag verwerkt')")
    assert server.resends==['pending@example.invalid']
    a.check("confirmation can be resent through the real SDK API", "!$('verification-status').classList.contains('error')&&!canUseApp()")
    server.resend_failure=True
    a.js("verificationResendAfter=0;$('verification-email-form').requestSubmit()")
    a.wait("$('verification-status').classList.contains('error')")
    server.resend_failure=False
    a.js("$('verification-login').click();field($('account-login-form'),'password').value='synthetic-password';$('account-login-form').requestSubmit()")
    a.wait("$('email-verification-dialog').open&&$('account-message').textContent.includes('nog niet bevestigd')")
    a.check("unconfirmed email login shows verification and a red error", "!canUseApp()&&!accountUser&&$('account-message').classList.contains('error')")
    a.js("queueAccount({user:{id:'33333333-3333-4333-8333-333333333333',email:'pending@example.invalid'}},'SIGNED_IN')")
    a.check("an unconfirmed session cannot unlock the app", "!accountUser&&!database&&!canUseApp()")
    # Model the Auth provider setting this field after a successful email link.
    USERS['pending']['email_confirmed_at']='2026-11-27T08:00:00Z'
    login(a,'pending','pending@example.invalid')
    a.check("a confirmed login unlocks private views and closes verification", "canUseApp()&&!document.querySelector('.nav').hidden&&!$('email-verification-dialog').open")
    a.check("a new account starts with an empty program", """(() => {
      showTab('training');return !state.program&&!$('program-empty').hidden&&$('program-content').hidden;
    })()""")
    a.js("""$('program-catalog').open=true;document.querySelector('[data-program-template]').click();
      field(programForm,'start').value='2026-11-30';programForm.requestSubmit();""")
    a.wait("pendingWrites===0");sync(a)
    a.send('Page.reload')
    a.wait("typeof readyToRender!=='undefined'&&readyToRender&&canUseApp()&&accountInfo?.lastSuccess")
    a.check("the verified account and chosen program survive reload", "state.program?.start==='2026-11-30'&&!$('account-start-dialog').open")
    b.check("a second visitor is still locked", "!canUseApp()&&!database&&document.querySelector('.nav').hidden")
    login(b,'bob')
    b.check("another verified user does not inherit the first user's plan", "canUseApp()&&!state.program")
    b.js("showTab('account');$('account-signout').click()")
    b.wait("!accountUser&&!database")
    login(b,'pending','pending@example.invalid')
    b.check("the same verified account restores its plan on another device", "canUseApp()&&state.program.start==='2026-11-30'")
    a.js("showTab('account');$('account-signout').click()")
    a.wait("!accountUser&&!database")
    a.check("logout removes all visible personal data and locks routes again", """(() => {
      showTab('food');return !canUseApp()&&!hasPersonalData()&&!$('account').hidden&&document.querySelector('.nav').hidden;
    })()""")
    for width in (320,390,1280):
        a.viewport(width)
        a.check(f"mandatory account screen fits {width}px", "document.documentElement.scrollWidth<=innerWidth+1")
    assert not a.errors and not b.errors,(a.errors,b.errors)


if __name__=="__main__":
    with LocalServer(("127.0.0.1",0),AccountHandler) as server:
        server.records={};server.data_lock=RLock();server.signups=[];server.recoveries=[];server.resends=[];server.schema_ready=True
        server.pause_next=False;server.upload_started=Event();server.release_upload=Event();server.release_upload.set()
        worker=Thread(target=server.serve_forever,daemon=True);worker.start()
        try:
            with ExitStack() as stack:
                url=f"http://127.0.0.1:{server.server_port}/athlete-hub/"
                verify(browser(stack,url,seed=False,dismiss_start=False),browser(stack,url,seed=False,dismiss_start=False),url,server)
                direct=browser(stack,url+'?account=register#account',seed=False,dismiss_start=False)
                direct.check("online account links open registration without another popup", "!$('account-start-dialog').open&&!$('account').hidden&&document.activeElement===field($('account-register-form'),'username')&&!canUseApp()")
                local=browser(stack,(SITE/'index.html').as_uri(),dismiss_start=False)
                local.viewport(390,844)
                local.check("a local file also requires online login", "location.protocol==='file:'&&$('account-start-dialog').open&&!canUseApp()&&!database&&$('account-signin').hidden")
                local.check("prior local data remains preserved for explicit import after login", """(async()=>{
                  const guest=await AthleteStorage.open(()=>recordsFromState(readLegacy()),()=>{});
                  const preserved=guest.initial.some(row=>row.collection==='product'&&row.id==='guest-product');guest.close();return preserved;
                })()""")
                local.check("the local popup offers online accounts and no guest mode", """!$('account-start-dialog').textContent.includes('Verder op')&&Array.from($('account-start-dialog').querySelectorAll('[data-account-start]')).every(link=>link.href.startsWith('https://cdb5.github.io/athlete-hub/?account='))""")
                local.screenshot(ROOT/'tests'/'mandatory-account-file-mobile.png','png')
                assert not direct.errors and not local.errors,(direct.errors,local.errors)
        finally:server.shutdown();worker.join()
