"""Real browser + Supabase JS SDK against a synthetic local HTTP service.

The SQL security rules are exercised separately in database_checks.mjs.
No real accounts, passwords, emails or external Supabase project are used here.
"""
import base64
import json
import subprocess
import tempfile
import time
import uuid
from contextlib import ExitStack
from pathlib import Path
from threading import RLock, Thread
from urllib.parse import parse_qs, urlsplit
from urllib.request import urlopen

from browser_checks import EDGE, ROOT, LocalServer, SiteHandler, Tab


USERS = {
    "alice": {"id":"11111111-1111-4111-8111-111111111111","email":"alice@example.invalid","email_confirmed_at":"2026-11-27T08:00:00Z","user_metadata":{"username":"alice"}},
    "bob": {"id":"22222222-2222-4222-8222-222222222222","email":"bob@example.invalid","email_confirmed_at":"2026-11-27T08:00:00Z","user_metadata":{"username":"bob"}},
    "pending": {"id":"33333333-3333-4333-8333-333333333333","email":"pending@example.invalid","user_metadata":{"username":"pending"}},
}


def session(user):
    def encode(value):
        return base64.urlsafe_b64encode(json.dumps(value).encode()).decode().rstrip("=")
    token=encode({"alg":"HS256","typ":"JWT"})+"."+encode({"sub":user["id"],"exp":int(time.time())+3600,"iat":int(time.time()),"aud":"authenticated","role":"authenticated"})+"."+encode("test-signature")
    return {"access_token":token,"refresh_token":"test-refresh-"+user["id"],"token_type":"bearer","expires_in":3600,"expires_at":int(time.time())+3600,"user":user}


class AccountHandler(SiteHandler):
    def output(self,data,status=200):
        raw=json.dumps(data).encode()
        self.send_response(status)
        self.send_header("Content-Type","application/json")
        self.send_header("X-Supabase-Api-Version","2024-01-01")
        self.send_header("Content-Length",str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def account_api(self):
        if not self.path.startswith("/qa-api/"):return False
        path=urlsplit(self.path)
        route=path.path.removeprefix("/qa-api/")
        data=json.loads(self.rfile.read(int(self.headers.get("Content-Length",0))) or "{}") if self.command!="GET" else {}
        if route=="rest/v1/profiles" and not self.headers.get("Authorization"):
            self.output({"code":"42501" if self.server.schema_ready else "PGRST205"},401 if self.server.schema_ready else 404);return True
        if route=="auth/v1/signup":
            self.server.signups.append({"email":data.get("email"),"username":data.get("data",{}).get("username")})
            self.output({"id":str(uuid.uuid4()),"email":data.get("email"),"user_metadata":data.get("data",{}),"identities":[]});return True
        if route=="auth/v1/recover":self.server.recoveries.append(data.get("email"));self.output({});return True
        if route=="auth/v1/resend":
            if getattr(self.server,'resend_failure',False):self.output({"code":"over_email_send_rate_limit","msg":"Rate limited"},429);return True
            self.server.resends.append(data.get('email'));self.output({});return True
        if route=="auth/v1/token" or route=="functions/v1/username-login":
            person=next((u for name,u in USERS.items() if data.get("username")==name or data.get("email")==u["email"] or data.get("refresh_token")=="test-refresh-"+u["id"]),None)
            if not person or ("password" in data and data["password"]!="synthetic-password"):
                self.output({"error":"Aanmelden mislukt."},401);return True
            if not person.get('email_confirmed_at'):
                self.output({"code":"email_not_confirmed","msg":"Email not confirmed"},400);return True
            response=session(person)
            self.output({k:response[k] for k in ("access_token","refresh_token")} if route.startswith("functions") else response)
            return True
        token=self.headers.get("Authorization","").removeprefix("Bearer ")
        try:
            raw=token.split(".")[1];identity=json.loads(base64.urlsafe_b64decode(raw+"="*(-len(raw)%4)))["sub"]
            person=next(u for u in USERS.values() if u["id"]==identity)
        except (IndexError,KeyError,ValueError,StopIteration):
            self.output({"message":"Authentication required"},401);return True
        if route=="auth/v1/user":self.output(person);return True
        if route=="auth/v1/logout":self.output({});return True
        if route=="rest/v1/profiles":self.output({"username":person["user_metadata"]["username"]});return True
        with self.server.data_lock:
            records=self.server.records.setdefault(identity,{})
            if route=="rest/v1/rpc/apply_athlete_changes":
                if self.server.pause_next:
                    self.server.pause_next=False;self.server.upload_started.set();self.server.release_upload.wait(10)
                result=[]
                for change in data["changes"]:
                    key=(change["collection"],change.get("scope",""),change["id"])
                    previous=records.get(key)
                    if previous and previous["mutation_id"]==change["mutationId"]:
                        result.append({"status":"saved","record":previous});continue
                    if (previous or {}).get("version")!=change.get("baseVersion"):
                        result.append({"status":"conflict","record":previous,"key":key});continue
                    row={"collection":key[0],"scope":key[1],"id":key[2],"value":change.get("value"),"item_order":change.get("order"),
                         "deleted":change.get("deleted",False),"version":str(uuid.uuid4()),"mutation_id":change["mutationId"],"updated_at":"2026-11-27T12:00:00Z"}
                    records[key]=row;result.append({"status":"saved","record":row})
                self.output(result);return True
            if route=="rest/v1/athlete_records":
                # Most regressions use returning users; the dedicated tour test
                # disables this seed to exercise a genuinely first-time account.
                key=('meta','','onboarding:v1')
                if getattr(self.server,'auto_tutorial_done',True) and key not in records:
                    records[key]={"collection":"meta","scope":"","id":"onboarding:v1","value":{"version":1,"done":True},"item_order":None,"deleted":False,"version":str(uuid.uuid4()),"mutation_id":str(uuid.uuid4()),"updated_at":"2026-11-30T12:00:00Z"}
                args=parse_qs(path.query)
                rows=sorted(records.values(),key=lambda r:(r["collection"],r["scope"],r["id"]))
                if args.get("user_id",[""])[0]!="eq."+identity:rows=[]
                start=int(args.get("offset",[0])[0]);limit=int(args.get("limit",[1000])[0])
                self.output(rows[start:start+limit]);return True
        self.output({"message":"Unknown synthetic API route: "+route},404)
        return True

    def do_GET(self):
        if not self.account_api():super().do_GET()

    def do_POST(self):
        if not self.account_api():self.send_error(404)

    do_PUT=do_POST


INJECT = r"""(() => {
  const config={url:'https://athlete-qa.supabase.co',publishableKey:'sb_publishable_synthetic_qa'};
  Object.defineProperty(window,'ATHLETE_CLOUD_CONFIG',{get:()=>config,set:()=>{}});
  const original=window.fetch.bind(window);
  window.fetch=async(input,options)=>{
    const request=new Request(input,options),url=new URL(request.url);
    if(url.origin!==config.url)return original(input,options);
    return original(location.origin+'/qa-api'+url.pathname+url.search,{
      method:request.method,headers:request.headers,signal:request.signal,
      ...(request.method==='GET'||request.method==='HEAD'?{}:{body:await request.text()}),
    });
  };
  if(!localStorage.getItem('athlete-hub-v1'))localStorage.setItem('athlete-hub-v1',JSON.stringify({
    version:1,body:[],done:{},tests:{},meals:{},goals:{},products:{'guest-product':{
      id:'guest-product',name:'Lokale skyr',brand:'Test',shop:'',barcode:'',unit:'g',status:'regular',kcal:60,p:10,c:4,f:0.2,note:''
    }}
  }));
})()"""
MOCK_CONFIG=INJECT[:INJECT.index("  if(!localStorage.getItem('athlete-hub-v1'))")]+"})();"


def browser(stack,url,seed=True,dismiss_start=True,script_after=''):
    profile=stack.enter_context(tempfile.TemporaryDirectory(prefix="athlete-account-qa-",ignore_cleanup_errors=True))
    process=subprocess.Popen([str(EDGE),"--headless=new","--disable-gpu","--remote-debugging-port=0","--remote-allow-origins=*","--user-data-dir="+profile,"--no-first-run","about:blank"],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    def close():
        process.terminate()
        try:process.wait(timeout=7)
        except subprocess.TimeoutExpired:process.kill()
    stack.callback(close)
    target=Path(profile)/"DevToolsActivePort"
    for _ in range(100):
        try:
            lines=target.read_text().splitlines()
            if lines:break
        except OSError:pass
        time.sleep(.1)
    else:raise RuntimeError('Edge did not expose its debugging endpoint')
    with urlopen("http://127.0.0.1:"+lines[0]+"/json/list",timeout=5) as response:
        tab=Tab(next(x for x in json.load(response) if x["type"]=="page"))
    tab.send("Page.addScriptToEvaluateOnNewDocument",source=INJECT+";"+("" if seed else "localStorage.removeItem('athlete-hub-v1');")+script_after)
    tab.navigate(url)
    tab.wait("typeof readyToRender!=='undefined'&&readyToRender&&accountReady")
    assert tab.js("accountConfig?.url==='https://athlete-qa.supabase.co'"),"Synthetic API override failed; stop before any account action"
    if dismiss_start:
        tab.js("if($('account-start-dialog').open)$('account-start-dialog').querySelector('[data-account-start=login]').click()")
    return tab


def login(tab,name,identifier=None,intake=True):
    tab.js("if($('email-verification-dialog').open)$('verification-login').click();if($('account-start-dialog').open)$('account-start-dialog').querySelector('[data-account-start=login]').click();showTab('account');field($('account-login-form'),'identifier').value="+json.dumps(identifier or name)+";field($('account-login-form'),'password').value='synthetic-password';$('account-login-form').requestSubmit()")
    identity=USERS[name]["id"]
    tab.wait("accountUser?.id==="+json.dumps(identity)+"&&database?.accountId==="+json.dumps(identity)+"&&!$('main').inert")
    tab.wait("accountInfo?.lastSuccess&&!accountInfo.busy")
    if intake:
        tab.js("if($('intake-dialog')?.open)$('intake-later').click()")


def sync(tab):
    tab.js("database.sync()")
    tab.wait("!accountInfo.busy")
    tab.wait("!syncRunning&&!syncRequested")


def verify(a,b,url,server):
    a.check("login is mandatory and prior local records are not exposed", "!canUseApp()&&!database&&!accountUser&&Object.keys(state.products).length===0&&!$('account').hidden&&document.querySelector('.nav').hidden")
    server.schema_ready=False
    a.js("""showTab('account');const register=$('account-register-form');
      for(const [key,value] of Object.entries({username:'TestUser',email:'registration@example.invalid',password:'synthetic-password',repeat:'synthetic-password'}))field(register,key).value=value;
      register.requestSubmit();""")
    a.wait("$('account-message').textContent==='Accounts worden nog ingesteld. Probeer het later opnieuw.'")
    assert not server.signups
    print('PASS signup is blocked until the database has been installed',flush=True)
    server.schema_ready=True
    a.js("field($('account-register-form'),'password').value='synthetic-password';field($('account-register-form'),'repeat').value='synthetic-password';$('account-register-form').requestSubmit()")
    a.wait("$('account-message').textContent.includes('Controleer je e-mail')")
    assert server.signups==[{"email":"registration@example.invalid","username":"testuser"}]
    a.check("signup submits a normalized username and waits for email confirmation", "!accountUser&&field($('account-register-form'),'password').value===''")
    a.check("signup opens an email verification popup", "$('email-verification-dialog').open&&!canUseApp()")
    a.js("$('verification-login').click()")
    a.js("field($('account-forgot-form'),'email').value='alice@example.invalid';$('account-forgot-form').requestSubmit()")
    a.wait("$('account-message').textContent.includes('ontvang je een herstellink')")
    assert server.recoveries==['alice@example.invalid']
    print('PASS password-reset request goes through Auth',flush=True)
    login(a,"alice")
    a.check("username login opens an isolated account without copying guest data", "Object.keys(state.products).length===0&&accountUser.user_metadata.username==='alice'")
    a.js("$('account-confirm-local').checked=true;$('account-import-local').click()")
    a.wait("state.products['guest-product']?.p===10")
    sync(a)
    a.check("explicit import adds local data to the account", "state.products['guest-product'].name==='Lokale skyr'&&accountInfo.pending===0")
    login(b,"alice","alice@example.invalid")
    b.check("a second device using email login receives the same saved products", "state.products['guest-product']?.name==='Lokale skyr'")
    a.js("""showTab('training');field(programForm,'start').value='2026-11-30';field(programForm,'enabled').checked=true;programForm.requestSubmit();
      showTab('food');setFoodFields({name:'Eerste maaltijd',amount:250,basis:100,kcal:60,p:10,c:4,f:0.2});foodForm.requestSubmit();""")
    a.wait("pendingWrites===0");sync(a);sync(b)
    b.check("nutrition and the active program sync between independent browsers", "state.program.start==='2026-11-30'&&state.program.enabled&&state.meals[current]?.some(item=>item.name==='Eerste maaltijd')")
    b.send("Network.emulateNetworkConditions",offline=True,latency=0,downloadThroughput=0,uploadThroughput=0)
    b.js("showTab('food');setFoodFields({name:'Offline maaltijd',amount:100,basis:100,kcal:90,p:4,c:15,f:1});foodForm.requestSubmit()")
    b.wait("pendingWrites===0&&accountInfo.pending>0")
    b.send("Page.reload")
    b.wait("typeof readyToRender!=='undefined'&&readyToRender&&accountReady&&!!accountUser")
    b.check("offline reload preserves the account cache and unsent meals", "state.meals[current].some(item=>item.name==='Offline maaltijd')")
    a.js("""const item={...state.products['guest-product'],name:'Online gewijzigd',p:11};state.products[item.id]=item;saveStatus(null,'',storeItem('product',item.id,item));""")
    a.wait("pendingWrites===0");sync(a)
    b.send("Network.emulateNetworkConditions",offline=False,latency=0,downloadThroughput=-1,uploadThroughput=-1)
    sync(b);sync(a)
    b.check("reconnecting merges unrelated edits from both devices", "state.products['guest-product'].name==='Online gewijzigd'&&state.meals[current].some(item=>item.name==='Offline maaltijd')")
    a.check("the original device receives the meal written offline elsewhere", "state.meals[current].some(item=>item.name==='Offline maaltijd')")
    b.send("Network.emulateNetworkConditions",offline=True,latency=0,downloadThroughput=0,uploadThroughput=0)
    b.js("""const item={...state.products['guest-product'],name:'Lokale botsing'};state.products[item.id]=item;saveStatus(null,'',storeItem('product',item.id,item));""")
    b.wait("pendingWrites===0")
    a.js("""{const item={...state.products['guest-product'],name:'Nieuwste online versie'};state.products[item.id]=item;saveStatus(null,'',storeItem('product',item.id,item));}""")
    a.wait("pendingWrites===0");sync(a)
    b.send("Network.emulateNetworkConditions",offline=False,latency=0,downloadThroughput=-1,uploadThroughput=-1)
    sync(b)
    b.check("simultaneous changes produce a visible conflict and retain the local edit", "accountInfo.conflicts.length===1&&state.products['guest-product'].name==='Lokale botsing'")
    b.js("showTab('account');$('account-conflicts').querySelector('[data-version=cloud]').click()")
    b.wait("accountInfo.conflicts.length===0&&state.products['guest-product'].name==='Nieuwste online versie'")
    sync(b)
    b.check("choosing the online version resolves a conflict without another overwrite", "accountInfo.pending===0")
    server.pause_next=True;server.upload_started.clear();server.release_upload.clear()
    a.js("""{const item={...state.products['guest-product'],name:'Upload onderweg'};state.products[item.id]=item;saveStatus(null,'',storeItem('product',item.id,item));}""")
    a.wait("pendingWrites===0")
    a.js("window.activeUpload=database.sync();true")
    assert server.upload_started.wait(5)
    a.js("""{const item={...state.products['guest-product'],name:'Bewerkt tijdens upload'};state.products[item.id]=item;saveStatus(null,'',storeItem('product',item.id,item));}""")
    a.wait("pendingWrites===0")
    server.release_upload.set();a.js("window.activeUpload")
    a.wait("accountInfo.pending===0&&!accountInfo.busy")
    sync(b)
    b.check("an edit made during upload remains queued and reaches the other device", "state.products['guest-product'].name==='Bewerkt tijdens upload'&&accountInfo.conflicts.length===0")
    b.send("Network.emulateNetworkConditions",offline=True,latency=0,downloadThroughput=0,uploadThroughput=0)
    b.js("""{const item={...state.products['guest-product'],name:'Bewust lokaal bewaren'};state.products[item.id]=item;saveStatus(null,'',storeItem('product',item.id,item));}""")
    b.wait("pendingWrites===0")
    a.js("""{const item={...state.products['guest-product'],name:'Online alternatief'};state.products[item.id]=item;saveStatus(null,'',storeItem('product',item.id,item));}""")
    a.wait("pendingWrites===0");sync(a)
    b.send("Network.emulateNetworkConditions",offline=False,latency=0,downloadThroughput=-1,uploadThroughput=-1);sync(b)
    b.wait("accountInfo.conflicts.length===1")
    b.js("showTab('account');$('account-conflicts').querySelector('[data-version=local]').click()")
    b.wait("accountInfo.conflicts.length===0");sync(b);sync(a)
    a.check("choosing the local version rebases it on the latest cloud version", "state.products['guest-product'].name==='Bewust lokaal bewaren'&&accountInfo.conflicts.length===0")
    a.js("""{const item={...state.products['guest-product'],name:'Nieuwste online versie'};state.products[item.id]=item;saveStatus(null,'',storeItem('product',item.id,item));}""")
    a.wait("pendingWrites===0");sync(a);sync(b)
    a.js("queueAccount({user:accountUser},'PASSWORD_RECOVERY')")
    a.check("a recovery link opens the reset form even for an already signed-in account", "!$('account').hidden&&!$('account-reset').hidden")
    a.js("field($('account-password-form'),'password').value='new-synthetic-password';field($('account-password-form'),'repeat').value='new-synthetic-password';$('account-password-form').requestSubmit()")
    a.wait("$('account-message').textContent==='Je wachtwoord is gewijzigd.'")
    a.js("showTab('account');$('account-signout').click()")
    a.wait("!accountUser&&!database")
    a.check("signout locks the app and hides all account and guest data", "!database&&!canUseApp()&&Object.keys(state.products).length===0&&!state.program&&!$('account').hidden&&document.querySelector('.nav').hidden")
    login(a,"bob")
    a.check("a different login cannot see the previous user's products or program", "Object.keys(state.products).length===0&&Object.keys(state.meals).length===0&&!state.program")
    a.js("$('account-signout').click()")
    a.wait("!accountUser&&!database")
    login(a,"alice")
    a.check("returning to the first account restores its cloud data", "state.products['guest-product'].name==='Nieuwste online versie'&&state.program.enabled")
    a.viewport(390,844);a.js("showTab('account')")
    a.screenshot(ROOT/"tests"/"account-mobile.png","png")
    for width in (320,390,1280):
        a.viewport(width)
        a.check(f"account page fits {width}px", "document.documentElement.scrollWidth<=innerWidth+1")
    a.check("account cache does not contain passwords", "database.read().then(rows=>!JSON.stringify(rows).includes('synthetic-password'))")
    a.send("Network.emulateNetworkConditions",offline=True,latency=0,downloadThroughput=0,uploadThroughput=0)
    a.js("$('account-signout').click()")
    a.wait("!accountUser&&!database")
    a.check("offline signout clears stored session credentials", "!localStorage.getItem(accountStorageKey)")
    assert not a.errors and not b.errors,(a.errors,b.errors)


if __name__=="__main__":
    with LocalServer(("127.0.0.1",0),AccountHandler) as server:
        from threading import Event
        server.records={};server.data_lock=RLock();server.signups=[];server.recoveries=[];server.resends=[];server.schema_ready=True
        server.pause_next=False;server.upload_started=Event();server.release_upload=Event();server.release_upload.set()
        worker=Thread(target=server.serve_forever,daemon=True);worker.start()
        try:
            with ExitStack() as stack:
                url=f"http://127.0.0.1:{server.server_port}/athlete-hub/"
                verify(browser(stack,url),browser(stack,url),url,server)
        finally:server.shutdown();worker.join()
