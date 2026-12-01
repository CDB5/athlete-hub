"""Windows/Edge regression test for Athlete Hub. Uses synthetic browser data."""

import os
import shutil
import base64
import gzip
import json
import statistics
import subprocess
import tempfile
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

import websocket


ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / "site" if (ROOT / "site" / "app.js").is_file() else ROOT
EDGE = Path(os.environ.get("ATHLETE_BROWSER") or (r"C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" if os.name=="nt" else shutil.which("google-chrome") or shutil.which("chromium") or "chromium"))
MIME = {".json":"application/json; charset=utf-8", ".html":"text/html; charset=utf-8", ".js":"text/javascript", ".css":"text/css", ".woff2":"font/woff2",
        ".webmanifest":"application/manifest+json", ".png":"image/png"}


class SiteHandler(BaseHTTPRequestHandler):
    protocol_version='HTTP/1.1'
    def do_GET(self):
        parts = urlsplit(self.path).path.strip("/").split("/")
        if parts[0] not in ("athlete-hub", "previous") or any(part in ("..", ".", "") for part in parts):
            return self.send_error(404)
        folder = "site" if parts[0] == "athlete-hub" else "publicatie"
        base = SITE if folder=="site" or not (ROOT/folder).is_dir() else ROOT/folder
        file = base / (Path(*parts[1:]) if len(parts) > 1 else "index.html")
        if not file.is_file() or file.suffix not in MIME:
            return self.send_error(404)
        data = file.read_bytes()
        if folder == "publicatie" and file.name == "index.html":
            data = data.replace(b"\r\n",b"\n")
            data = data.replace(b"loadStateViews();\nconst showLinkedTab", b"performance.mark('old-render-start');\nloadStateViews();\nperformance.mark('old-render-end');\nconst showLinkedTab")
        compressed = file.suffix != ".png" and "gzip" in self.headers.get("Accept-Encoding", "")
        self.send_response(200)
        self.send_header("Content-Type",MIME[file.suffix])
        if compressed:
            data = gzip.compress(data)
            self.send_header("Content-Encoding", "gzip")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        try:
            self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def log_message(self, *_):
        pass


class LocalServer(ThreadingHTTPServer):
    request_queue_size=32
    def handle_error(self, request, address):
        import sys
        if not isinstance(sys.exc_info()[1], (BrokenPipeError, ConnectionResetError)):
            super().handle_error(request, address)


class Tab:
    def __init__(self, descriptor):
        self.socket = websocket.create_connection(descriptor["webSocketDebuggerUrl"], timeout=30, suppress_origin=True)
        self.sequence = 0
        self.errors = []
        self.network_errors = []
        self.send("Page.enable")
        self.send("Runtime.enable")
        self.send("Network.enable")

    def send(self, method, **params):
        self.sequence += 1
        self.socket.send(json.dumps({"id":self.sequence,"method":method,"params":params}))
        while True:
            answer = json.loads(self.socket.recv())
            if answer.get("method") == "Runtime.exceptionThrown":
                self.errors.append(answer["params"])
            if answer.get("method") == "Network.loadingFailed":
                self.network_errors.append(answer["params"])
            if answer.get("id") == self.sequence:
                if "error" in answer:
                    raise RuntimeError(answer["error"])
                return answer.get("result",{})

    def js(self, script):
        result = self.send("Runtime.evaluate",expression=script,awaitPromise=True,returnByValue=True)
        if "exceptionDetails" in result:
            raise RuntimeError(result["exceptionDetails"])
        return result.get("result",{}).get("value")

    def check(self, label, script):
        assert self.js(script), label
        print("PASS",label,flush=True)

    def wait(self, script):
        for _ in range(150):
            if self.js(script):
                return
            time.sleep(.07)
        raise AssertionError(script)

    def navigate(self, url):
        self.send("Page.navigate",url=url)

    def viewport(self,width=390,height=844):
        self.send("Emulation.setDeviceMetricsOverride",width=width,height=height,deviceScaleFactor=1,mobile=width<800)

    def screenshot(self, target, format="jpeg"):
        data = self.send("Page.captureScreenshot",format=format,quality=86)["data"]
        target.parent.mkdir(exist_ok=True)
        target.write_bytes(base64.b64decode(data))


FIXTURE = r"""(() => {
  if(!/^\/(athlete-hub|previous)\//.test(location.pathname))return;
  if(localStorage.getItem('athlete-hub-v1'))return;
  const today=new Date();today.setHours(12,0,0,0);
  const date=(n)=>new Date(today.getTime()+n*86400000).toISOString().slice(0,10);
  const data={version:1,done:{},meals:{},tests:{},logs:{},recipes:[],body:[],program:null,
    blocks:{},events:{},checkins:{},customExercises:{},freeTests:{},
    goals:{rest:{p:140,c:250,f:75},training:{p:151,c:310,f:75},match:{p:140,c:355,f:75}}};
  for(let day=1;day<=180;day++){
    data.logs[date(-day)]={note:'Historische dagnotitie',sets:Array.from({length:12},(_,n)=>({
      id:'old-set-'+day+'-'+n,exercise:n%2?'squat':'bench',amount:5,load:50+n,rpe:8,warmup:false
    }))};
    data.meals[date(-day)]=Array.from({length:4},(_,n)=>({id:'old-meal-'+day+'-'+n,name:'Voorbeeldmaaltijd',amount:200,basis:'portion',kcal:300,p:28,c:40,f:6}));
    data.body.push({id:'body-'+day,date:date(-day),height:180,weight:75.4,time:'08:00',note:'Synthetische meting'});
    data.checkins[date(-day)]={sleep:7.5,energy:4,legs:4,note:'Synthetische check-in'};
  }
  data.events[date(0)]=[{id:'gym',title:'Krachttraining',kind:'strength',time:'',minutes:60,note:'',done:false},
    {id:'volley',title:'Volleybaltraining',kind:'volleyball',time:'',minutes:90,note:'',done:false}];
  localStorage.setItem('athlete-hub-v1',JSON.stringify(data));
})()"""
DOM_OUTPUT = """['week-pick','agenda-list','food-entries','body-history','test-history','library-list','recovery-history']
  .reduce((sum,id)=>sum+document.getElementById(id).querySelectorAll('*').length,0)"""


def verify_recovery(tab, second):
    tab.check("Polar import validates fields and preserves an ANS charge of zero", """(() => {
      const valid=cleanWearable({device:POLAR_DEVICE,restingHR:48,nightHR:52,hrv:60,ansCharge:0,sleepStart:'23:45',wakeTime:'07:30'});
      const invalid=cleanWearable({device:POLAR_DEVICE,hrv:0,restingHR:999,nightly:'unknown',wakeTime:'25:01'});
      return valid.restingHR===48&&valid.nightHR===52&&valid.ansCharge===0&&valid.sleepStart==='23:45'&&
        invalid===null&&cleanWearable({device:'other',restingHR:48})===null;
    })()""")
    tab.check("personal baseline needs seven earlier readings within 28 days", """(() => {
      const data=emptyState();
      for(let i=1;i<=6;i++)data.wearables[plusDay(current,-i)]={device:POLAR_DEVICE,restingHR:50,hrv:60};
      if(wearableReference(current,'restingHR',data).usual!==null)return false;
      data.wearables[plusDay(current,-28)]={device:POLAR_DEVICE,restingHR:50,hrv:60};
      for(const offset of [-29,0,1])data.wearables[plusDay(current,offset)]={device:POLAR_DEVICE,restingHR:200,hrv:900};
      data.wearables[plusDay(current,-8)]={device:'other',restingHR:200,hrv:900};
      data.wearables[plusDay(current,-9)]={device:POLAR_DEVICE,restingHR:null,hrv:null};
      const ref=wearableReference(current,'restingHR',data);
      return ref.count===7&&ref.usual===50&&wearableReference(current,'hrv',data).usual===60;
    })()""")
    tab.check("advice combines fatigue and measurements without counting sleep twice", """(() => {
      const base=emptyState(), assess=(check,watch,data=base)=>{
        const d=structuredClone(data);if(check)d.checkins[current]=check;if(watch)d.wearables[current]=watch;
        return recoveryAssessment(current,d).level;
      };
      const poor={device:POLAR_DEVICE,nightly:'poor'};
      if(assess(null,null)!=='empty'||assess(null,{device:POLAR_DEVICE,sleepScore:70})!=='limited'||
        assess({sleep:8,energy:4,legs:4,pain:'none',illness:'none'},null)!=='normal'||assess(null,poor)!=='check'||
        assess({sleep:6.5},poor)!=='check'||assess({energy:2},null)!=='check'||
        assess({sleep:6.5,energy:2},poor)!=='light'||assess({sleep:5.9},null)!=='light'||
        assess({legs:1},null)!=='light')return false;
      for(let i=1;i<=7;i++)base.wearables[plusDay(current,-i)]={device:POLAR_DEVICE,restingHR:50,hrv:60};
      if(assess(null,{device:POLAR_DEVICE,restingHR:55})!=='check'||
        assess({energy:2},{device:POLAR_DEVICE,hrv:47})!=='light')return false;
      delete base.wearables[plusDay(current,-7)];
      return assess(null,{device:POLAR_DEVICE,restingHR:55,hrv:47})==='limited';
    })()""")
    tab.check("only Polar Pacer Pro is offered and device selection enables its fields", """(() => {
      showTab('recovery');
      const select=$('recovery-device');
      if(Array.from(select.options).filter(option=>option.value).map(option=>option.value).join()!==POLAR_DEVICE||
        !$('polar-fields').hidden||!field(recoveryForm,'hrv').disabled)return false;
      select.value=POLAR_DEVICE;select.dispatchEvent(new Event('change',{bubbles:true}));
      return !$('polar-fields').hidden&&!field(recoveryForm,'hrv').disabled;
    })()""")
    tab.js("""loadCheckin(current);
      for(const [key,value] of Object.entries({sleep:8,quality:4,energy:4,legs:4,restingHR:48,nightHR:52,hrv:60,breathing:13.5,sleepScore:82,ansCharge:0,nightly:'good',sleepStart:'23:30',wakeTime:'07:45'}))field(recoveryForm,key).value=value;
      recoveryForm.requestSubmit();""")
    tab.wait("$('recovery-status').textContent==='Check-in bewaard.'")
    tab.check("watch and subjective check-in persist as separate records", """database.read().then(rows=>{
      const saved=stateFromRecords(rows),watch=saved.wearables[current];
      return saved.recoveryDevice===POLAR_DEVICE&&saved.checkins[current].quality===4&&saved.checkins[current].sleep===8&&
        watch.restingHR===48&&watch.nightHR===52&&watch.ansCharge===0&&watch.hrv===60&&watch.wakeTime==='07:45';
    })""")
    second.wait("state.wearables[current]?.hrv===60")
    second.check("watch updates synchronize without overwriting an unsaved note", "field(noteForm,'note').value==='Onopgeslagen notitie'")
    tab.js("""loadCheckin(START);field(recoveryForm,'sleep').value=5.5;field(recoveryForm,'energy').value=2;
      field(recoveryForm,'nightly').value='poor';recoveryForm.requestSubmit();""")
    tab.wait("$('recovery-status').textContent==='Check-in bewaard.'")
    tab.check("a lighter session is offered but never selected automatically", """(() => {
      if(recoveryAssessment(START).level!=='light'||state.sessionAdjustments[START])return false;
      showTab('training');week=0;day=0;renderTraining();
      return !!$('training-session').querySelector('[data-recovery-mode=light]')&&sessionForDate(START).moves.some(move=>move[0]==='Reverse lunge');
    })()""")
    tab.check("applying a light session updates the plan, log suggestions and copied session", """(() => {
      const logs=JSON.stringify(state.logs),squat=sessionForDate(START).moves.find(move=>move[0]==='Diepe back squat');
      $('training-session').querySelector('[data-recovery-mode=light]').click();
      const moves=sessionForDate(START).moves;
      if(!moves.find(move=>move[0]==='Diepe back squat')[1].startsWith('2 ×')||!squat[1].startsWith('3 ×')||
        moves.some(move=>move[0]==='Reverse lunge')||plannedFor(START).exercises.includes('lunge')||
        sessionText(START).includes('Reverse lunge')||JSON.stringify(state.logs)!==logs)return false;
      selectLog(START,undefined,programLogId(START));
      if($('log-planned').textContent.includes('Reverse lunge'))return false;
      $('log-test').querySelector('[data-recovery-mode=original]').click();
      return !state.sessionAdjustments[START]&&plannedFor(START).exercises.includes('lunge')&&
        JSON.stringify(state.logs)===logs;
    })()""")
    tab.check("light variants retain deload loads and reduce high effort and jump volume", """(() => {
      const normal=session(2,0),light=lightGymSession(normal),deload=lightGymSession(session(9,0));
      return !light.moves.some(move=>move[0]==='Nordic curl (geassisteerd)')&&
        light.moves.find(move=>move[0]==='Aanloopsprong')[1]==='2 × 2 · 85–90%'&&
        light.moves.find(move=>move[0]==='Diepe back squat')[1]==='2 × 3 · RPE 6–7'&&
        deload.moves.find(move=>move[0]==='Power clean')[1]==='1 × 2 · RPE 5'&&
        lightGymSession(session(0,1)).moves.find(move=>move[0]==='Cable external rotation')[3].startsWith('RPE 6.');
    })()""")
    tab.check("wearable-only check-ins appear in history and can be deleted", """(() => {
      showTab('recovery');const date=plusDay(current,-200);loadCheckin(date);
      field(recoveryForm,'hrv').value=62;recoveryForm.requestSubmit();
      if(state.checkins[date]||!state.wearables[date]||$('recovery-delete').hidden)return false;
      window.confirm=()=>true;$('recovery-delete').click();
      return !state.wearables[date]&&$('recovery-delete').hidden;
    })()""")
    tab.js("""loadCheckin(START);$('recovery-session-link').querySelector('[data-jump]').click();
      $('training-session').querySelector('[data-recovery-mode=light]').click();""")
    tab.wait("pendingWrites===0")
    tab.check("chosen variants are stored and tied to their program start", """database.read().then(rows=>{
      const saved=stateFromRecords(rows);return saved.sessionAdjustments[START].programStart===START&&
        cleanAdjustment({mode:'light',programStart:plusDay(START,70)},START)===null;
    })""")
    tab.viewport(1280,950)
    tab.js("showTab('recovery');loadCheckin(current)")
    tab.screenshot(ROOT/"tests"/"recovery-desktop.png","png")
    tab.viewport()
    tab.screenshot(ROOT/"tests"/"recovery-mobile.png","png")


def verify(tab, second, url):
    tab.check("legacy data and nutrition preferences migrated",
        "state.body.length===180 && Object.values(state.logs).reduce((n,d)=>n+d.sets.length,0)===2160 && state.goalsDefined.training && !state.goalsDefined.rest")
    tab.check("startup only builds Today", f"({DOM_OUTPUT})===0 && !!$('today-next').firstElementChild")
    tab.check("features run inside a verified, signed-in account", "canUseApp()&&!$('account-start-dialog').open")
    tab.viewport()
    tab.check("mobile navigation exposes five main views",
        "all('[data-tab]').filter(el=>getComputedStyle(el).display!=='none').map(el=>el.textContent.trim()).join(',')==='Vandaag,Agenda,My Gym,Voeding,Mijn sport'")
    tab.check("Today quick buttons focus the intended fields", """(() => {
      $('today-actions').querySelector('[data-log-focus]').click();
      if((!document.activeElement.closest('#gym-exercises')&&document.activeElement!==field(setForm,'amount'))||logSession!=='event:gym')return false;
      showTab('today');$('today-actions').querySelector('[data-food-focus]').click();
      if(document.activeElement!==field(foodForm,'name'))return false;
      showTab('today');$('today-actions').querySelector('[data-recovery-focus]').click();
      return document.activeElement===field(recoveryForm,'sleep');
    })()""")

    second.navigate(url)
    second.wait("typeof readyToRender!=='undefined' && readyToRender")
    second.wait("accountInfo?.lastSuccess&&!accountInfo.busy&&!syncRunning&&!pendingWrites")
    second.js("showTab('logbook');logSession='free';renderLog(true);syncRunning=true;field(noteForm,'note').value='Dagnotitie uit ouder tabblad'")
    tab.js("loadCheckin(current); field(recoveryForm,'sleep').value=8.25; recoveryForm.requestSubmit()")
    tab.wait("$('recovery-status').textContent==='Check-in bewaard.'")
    second.check("second tab is deliberately still on the older snapshot", "!state.checkins[current]")
    second.js("noteForm.requestSubmit()")
    second.wait("$('log-note-status').textContent==='Notitie bewaard.'")
    tab.check("two independent edits both survive in IndexedDB",
        """database.read().then(rows=>{const d=stateFromRecords(rows);return d.checkins[current].sleep===8.25 && d.logs[current].note==='Dagnotitie uit ouder tabblad';})""")
    second.js("syncRunning=false; requestSync()")
    second.wait("state.checkins[current]?.sleep===8.25")
    second.js("field(noteForm,'note').value='Onopgeslagen notitie'")
    tab.js("field(recoveryForm,'sleep').value=8; recoveryForm.requestSubmit()")
    second.wait("state.checkins[current]?.sleep===8")
    second.check("tab synchronization preserves an unsaved note", "field(noteForm,'note').value==='Onopgeslagen notitie'")

    tab.check("two sessions on the same day store their sets separately", """(() => {
      showTab('agenda');
      document.querySelector('[data-log-session="event:gym"]').click();
      field(setForm,'exercise').value='squat';syncSetForm();field(setForm,'amount').value='5';
      field(setForm,'load').value=70;setForm.requestSubmit();
      $('copy-set').click();
      if(field(setForm,'amount').value!=='5'||field(setForm,'load').value!=='70'||currentSets().length!==1)return false;
      showTab('agenda');
      document.querySelector('[data-log-session="event:volley"]').click();
      if(currentSets().length||field(setForm,'exercise').value!=='volleyball')return false;
      field(setForm,'amount').value='62,5';setForm.requestSubmit();
      return currentSets().length===1&&currentSets()[0].amount===62.5&&state.logs[current].sets.length===2;
    })()""")
    tab.check("time records accept comma decimals and switch between directions", """(() => {
      selectLog(current,'copenhagen');
      field(setForm,'amount').value='4,37';setForm.requestSubmit();
      field(setForm,'amount').value='5.12';setForm.requestSubmit();
      showTab('library');$('library-search').value='copenhagen';renderLibrary();
      if(!$('library-detail').textContent.includes('5,12 s'))return false;
      $('time-mode').value='fastest';$('time-mode').dispatchEvent(new Event('change',{bubbles:true}));
      return $('library-detail').querySelector('.record strong').textContent==='4,37 s';
    })()""")
    tab.check("a body measurement can be edited then deleted", """(() => {
      showTab('about');window.confirm=()=>true;
      document.querySelector('[data-body-edit]').click();const id=editingBody;
      field(bodyForm,'weight').value=78.2;bodyForm.requestSubmit();
      if(state.body.find(item=>item.id===id)?.weight!==78.2)return false;
      document.querySelector('[data-body-delete="'+id+'"]').click();
      return !state.body.some(item=>item.id===id);
    })()""")
    tab.check("macro goals are labeled and directly adjustable", """(() => {
      showTab('today');
      $('today-food').querySelector('[data-adjust-goal]').click();
      const opened=$('intake-dialog').open; $('intake-later').click(); return opened;
    })()""")
    tab.check("body edits, log sessions and record preferences persist", """database.read().then(rows=>{
      const d=stateFromRecords(rows);
      return d.body.length===179&& d.logs[current].sets.length===4 &&
        d.logs[current].sets.some(set=>set.session==='event:volley')&&d.timeModes.copenhagen==='fastest';
    })""")
    tab.check("backup controls open through More and Settings", """(() => {
      showTab('more');
      $('more').querySelector('[data-open=settings]').click();
      return !$('settings').hidden&&!!$('settings').querySelector('#backup-in');
    })()""")
    tab.check("jump testing is integrated in the first and final test day", """(() => {
      showTab('training');
      field(programForm,'start').value=plusDay(weekMonday(current),7);
      field(programForm,'enabled').checked=true;programForm.requestSubmit();
      week=0;day=0;renderTraining();
      if($('tests')||!$('training-session').textContent.includes('Nulmeting sprongkracht'))return false;
      const info=$('training-session').querySelector('[data-test-info]');
      info.click();
      if(!$('test-info').open||!$('test-info').textContent.includes('3 pogingen'))return false;
      $('test-info').close();
      $('training-session').querySelector('[data-test-date]').click();
      if(!$('test-result').open||value(testForm,'date')!==START)return false;
      field(testForm,'standing').value=60;field(testForm,'running').value=75;testForm.requestSubmit();
      $('test-result').close();
      week=9;day=2;renderTraining();
      return $('training-session').textContent.includes('Eindtest sprongkracht')&&
        $('training-session').querySelector('[data-test-date]').dataset.testDate===plusDay(START,65);
    })()""")
    tab.wait("$('test-status').textContent==='Resultaat bewaard.'")
    tab.check("end test and history remain associated with their program", """(() => {
      $('training-session').querySelector('[data-test-date]').click();
      field(testForm,'running').value=79;testForm.requestSubmit();$('test-result').close();
      const old=START;
      field(programForm,'start').value=plusDay(old,70);programForm.requestSubmit();
      if(state.tests.baseline||state.tests.final)return false;
      showTab('about');
      const history=$('test-history');
      if(!history.textContent.includes('79'))return false;
      history.querySelector('[data-test-kind=baseline]').click();
      field(testForm,'standing').value=61;testForm.requestSubmit();$('test-result').close();
      return state.blocks[old].tests.baseline.standing===61&&state.blocks[old].tests.final.running===79;
    })()""")
    tab.check("Today, calendar and session log show scheduled tests", """(() => {
      const old=Object.keys(state.blocks)[0], original=current;
      showTab('training');field(programForm,'start').value=old;programForm.requestSubmit();
      current=START;showTab('today');
      if(!$('today-session').querySelector('[data-test-date]'))return false;
      agendaWeek=START;showTab('agenda');
      if(!$('agenda-list').querySelector('[data-test-date]'))return false;
      selectLog(START,undefined,programLogId(START));
      const visible=!!$('log-test').querySelector('[data-test-date]');
      current=original;
      return visible;
    })()""")
    tab.js("showTab('training');week=0;day=0;renderTraining();$('training-session').querySelector('[data-test-info]').click()")
    tab.screenshot(ROOT/"tests"/"test-protocol-mobile.png","png")
    tab.js("$('test-info').close();showTab('about')")
    tab.screenshot(ROOT/"tests"/"about-mobile.png","png")
    tab.check("recommended goals are explicitly applied and calorie arithmetic agrees", """(() => {
      showTab('food');$('apply-athlete-goals').click();
      return Object.entries(state.goals).every(([kind,g])=>energy(g)==={rest:2760,training:3000,match:3200}[kind])&&
        state.goals.training.p===160&&Object.values(state.goalsDefined).every(Boolean);
    })()""")
    tab.check("profile changes are kept as a dated history", """(() => {
      showTab('about');field(profileForm,'name').value='Testprofiel';field(profileForm,'sports').value='Basketbal en volleybal';
      profileForm.requestSubmit();field(profileForm,'goal').value='Hoger springen';profileForm.requestSubmit();
      return state.profiles.length===2&&$('profile-reading').textContent.includes('Hoger springen')&&
        $('personal-history').textContent.includes('Profiel');
    })()""")
    tab.check("a product can be saved from food entry without logging a meal", """(() => {
      showTab('food');
      setFoodFields({name:'Skyr naturel test',basis:100,kcal:60,p:10,c:4,f:0.2});
      const count=(state.meals[foodDay]??[]).length;
      $('food-save-product').click();
      field(productForm,'brand').value='Testmerk';field(productForm,'shop').value='Testwinkel';
      productForm.requestSubmit();
      const product=Object.values(state.products)[0];
      return product?.p===10 && product.unit==='g' && product.brand==='Testmerk' &&
        (state.meals[foodDay]??[]).length===count;
    })()""")
    tab.check("saved products support search, status and portion logging", """(() => {
      const product=Object.values(state.products)[0];
      $('product-search').value='testwinkel';$('product-search').dispatchEvent(new Event('input'));
      if(!$('product-list').textContent.includes('Skyr naturel test'))return false;
      $('product-filter').value='try';$('product-filter').dispatchEvent(new Event('change'));
      if(!$('product-list').textContent.includes('Geen producten'))return false;
      $('product-filter').value='';$('product-filter').dispatchEvent(new Event('change'));
      $('product-list').querySelector('[data-product-use]').click();
      if(document.activeElement!==field(foodForm,'amount'))return false;
      field(foodForm,'amount').value=250;foodForm.requestSubmit();
      const meal=state.meals[foodDay].at(-1);
      window.productMealId=meal.id;
      return calculate(meal).p===25 && calculate(meal).kcal===150;
    })()""")
    tab.check("editing a product preserves previous meal nutrition", """(() => {
      $('product-list').querySelector('[data-product-edit]').click();
      field(productForm,'p').value=11;
      field(productForm,'status').value='try';productForm.requestSubmit();
      const meal=state.meals[foodDay].find(item=>item.id===window.productMealId);
      return Object.values(state.products)[0].p===11 && meal.p===10 && calculate(meal).p===25;
    })()""")
    tab.check("portion nutrition is normalized to per 100 ml for a saved drink", """(() => {
      setFoodFields({name:'Drank test',amount:250,basis:'portion',kcal:125,p:8,c:15,f:3});
      $('food-save-product').click();field(productForm,'unit').value='ml';productForm.requestSubmit();
      const product=Object.values(state.products).find(item=>item.name==='Drank test');
      return product.kcal===50 && product.p===3.2 && product.unit==='ml';
    })()""")
    tab.check("barcode lookup can save brand and code without duplicates", """(async () => {
      const originalFetch=window.fetch;
      window.fetch=async ()=>({ok:true,status:200,json:async ()=>({status:1,product:{
        product_name_nl:'Barcodetest',brands:'Testmerk',nutriments:{'energy-kcal_100g':80,proteins_100g:8,carbohydrates_100g:10,fat_100g:0.9}
      }})});
      try{
        $('barcode-value').value='1234567890123';
        await findBarcode();
        $('food-save-product').click();
        if(value(productForm,'barcode')!=='1234567890123'||value(productForm,'brand')!=='Testmerk')return false;
        productForm.requestSubmit();
        const count=Object.keys(state.products).length;
        await findBarcode();$('food-save-product').click();productForm.requestSubmit();
        return count===3 && Object.keys(state.products).length===3;
      }finally{window.fetch=originalFetch;}
    })()""")
    tab.wait("pendingWrites===0")
    verify_recovery(tab,second)
    tab.check("install button offers iPhone instructions when the browser has no prompt", """(() => {
      installPrompt=null;
      document.querySelector('[data-install]').click();
      const dialog=$('install-dialog'), visible=dialog.open&&dialog.textContent.includes('Zet op beginscherm');
      dialog.close();
      return visible;
    })()""")
    for width in (320,390,850,1280):
        tab.viewport(width)
        tab.check(f"all views fit a {width}px viewport", """(() => {
          for(const section of all('section.view')){
            showTab(section.id,false);
            if(document.documentElement.scrollWidth>innerWidth+1)return false;
          }
          return true;
        })()""")
    tab.viewport(1280,950)
    tab.js("showTab('today',false)")
    tab.screenshot(SITE/"screenshots"/"athlete-hub.jpg")
    tab.viewport()
    tab.js("showTab('today',false)")
    tab.screenshot(ROOT/"tests"/"dashboard-mobile.png", "png")
    manifest=tab.send("Page.getAppManifest")
    assert manifest.get("data") and not any(x.get("critical") for x in manifest.get("errors",[])), manifest
    tab.wait("!!navigator.serviceWorker.controller")
    tab.check("service worker caches each split source file", """Promise.all(['app.js','storage.js','products.js','recovery.js','styles.css','accounts.js','cloud-store.js','cloud-config.js','gym.js','tour.js','vendor/supabase/supabase.js']
      .map(path=>caches.match(new URL(path,location.href)))).then(results=>results.every(Boolean))""")
    tab.send("Network.emulateNetworkConditions",offline=True,latency=0,downloadThroughput=0,uploadThroughput=0)
    tab.navigate(url+"?offline-check=1")
    tab.wait("typeof readyToRender!=='undefined'&&readyToRender&&location.search==='?offline-check=1'")
    tab.check("offline reload loads split code and saved data",
        "all('link').some(link=>link.getAttribute('href')==='./styles.css')&&state.logs[current].sets.some(x=>x.amount===4.37)&&state.checkins[current].sleep===8&&state.wearables[current].ansCharge===0&&state.recoveryDevice===POLAR_DEVICE")
    tab.send("Network.emulateNetworkConditions",offline=False,latency=0,downloadThroughput=-1,uploadThroughput=-1)
    tab.js("""showTab('settings');
      const create=URL.createObjectURL; URL.createObjectURL=blob=>{window.exportedBackup=blob;return create(blob);};
      const click=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){if(!this.download)click.call(this);};
      $('backup-out').click();""")
    tab.wait("!!window.exportedBackup")
    tab.check("JSON backup includes session links and time record settings", """exportedBackup.text().then(text=>{
      const parsed=JSON.parse(text);
      return parsed.logs[current].sets.some(set=>set.session==='event:gym')&&parsed.timeModes.copenhagen==='fastest'&&
        parsed.profiles.length===2&&parsed.tests.baseline.standing===61&&Object.keys(parsed.products).length===3&&
        parsed.wearables[current].hrv===60&&parsed.recoveryDevice===POLAR_DEVICE&&parsed.sessionAdjustments[START].programStart===START;
    })""")
    tab.js("window.confirm=()=>true; $('wipe-data').click()")
    tab.wait("$('backup-status').textContent==='Je accountgegevens zijn lokaal gewist. De verwijderingen worden gesynchroniseerd.'")
    tab.check("wipe removes saved data and the old localStorage source", "state.body.length===0 && !localStorage.getItem(LEGACY_KEY)")
    tab.js("""(() => {
      const transfer=new DataTransfer();
      transfer.items.add(new File([exportedBackup],'athlete-backup.json',{type:'application/json'}));
      $('backup-in').files=transfer.files;$('backup-in').dispatchEvent(new Event('change',{bubbles:true}));
    })()""")
    tab.wait("$('backup-status').textContent==='Back-up teruggezet.'")
    tab.check("backup restores records, measurements, agenda, and check-ins",
        "state.body.length===179 && state.timeModes.copenhagen==='fastest' && state.events[current].length===2 && state.checkins[current].sleep===8 && state.profiles.length===2 && state.tests.final.running===79 && Object.keys(state.products).length===3")
    tab.check("backup restores the device, watch metrics and chosen light session",
        "state.recoveryDevice===POLAR_DEVICE&&state.wearables[current].nightHR===52&&state.checkins[current].quality===4&&state.sessionAdjustments[START].mode==='light'&&sessionForDate(START).time==='Kortere sessie'")
    tab.js("""showTab('about');
      window.profileData={type:'athlete-hub-profile',version:1,profiles:[{id:'profile-import-test',date:current,name:'Geïmporteerd profiel'}],
        body:[{id:'import-body',date:current,time:'08:00',weight:76,height:180}]};
      window.importProfile=()=>{const transfer=new DataTransfer();transfer.items.add(new File([JSON.stringify(profileData)],'start.json',{type:'application/json'}));
        $('profile-import').files=transfer.files;$('profile-import').dispatchEvent(new Event('change',{bubbles:true}));};
      importProfile();
    """)
    tab.wait("$('profile-import-status').textContent==='Startgegevens aan je geschiedenis toegevoegd.'")
    tab.check("private start data can be imported without replacing existing logs",
        "state.body.length===180 && state.profiles.length===3 && state.tests.final.running===79 && state.logs[current].sets.length===4")
    tab.js("importProfile()")
    tab.wait("$('profile-import-status').textContent==='Deze startgegevens staan al in je geschiedenis.'")
    tab.check("repeated profile import preserves a single copy",
        "state.body.length===180 && state.profiles.length===3")
    tab.send("Page.reload")
    tab.wait("typeof readyToRender!=='undefined'&&readyToRender")
    tab.check("profile history and program tests survive reload", "state.body.length===180 && state.profiles.length===3 && state.tests.baseline.standing===61")
    tab.check("saved product database survives reload", "Object.keys(state.products).length===3 && Object.values(state.products).find(x=>x.unit==='ml').p===3.2")
    tab.viewport()
    tab.js("showTab('food');$('product-search').value='';$('product-filter').value='';renderProducts();$('products').scrollIntoView({block:'start'})")
    tab.screenshot(ROOT/"tests"/"products-mobile.png","png")
    tab.check("deleting a saved product retains previously logged portions", """(() => {
      window.confirm=()=>true;
      const id=Object.values(state.products).find(x=>x.name==='Skyr naturel test').id;
      const count=state.meals[foodDay].length;
      const meal=state.meals[foodDay].find(x=>x.name==='Skyr naturel test');
      $('product-list').querySelector('[data-product-delete="'+id+'"]').click();
      return !state.products[id]&&state.meals[foodDay].length===count&&
        calculate(meal).p===25;
    })()""")
    tab.wait("pendingWrites===0")


def measure(tab,url,previous=False):
    tab.viewport()
    tab.send("Emulation.setCPUThrottlingRate", rate=4)
    ready = "performance.getEntriesByName('old-render-end').length" if previous else "performance.getEntriesByName('athlete-hub-ready').length"
    rows=[]
    for index in range(5):
        tab.navigate(url+"?measure="+str(index))
        tab.wait(f"location.search==='?measure={index}' && ({ready})")
        rows.append(tab.js(f"""(() => {{
          const perf=performance.getEntriesByName('{ 'old-render-end' if previous else 'athlete-hub-ready' }')[0].startTime;
          const oldStart=performance.getEntriesByName('old-render-start')[0]?.startTime;
          const render=oldStart===undefined?performance.getEntriesByName('athlete-hub-first-render')[0].duration:perf-oldStart;
          return {{ready:perf,render,hidden:{DOM_OUTPUT}}};
        }})()"""))
    print("BENCH", "previous" if previous else "updated",
          {"ready_ms_median":round(statistics.median(row["ready"] for row in rows),1),
           "render_ms_median":round(statistics.median(row["render"] for row in rows),1),
           "hidden_nodes":rows[0]["hidden"]},flush=True)
    tab.send("Emulation.setCPUThrottlingRate", rate=1)


def run(port):
    with tempfile.TemporaryDirectory(prefix="athlete-hub-qa-",ignore_cleanup_errors=True) as profile:
        process = subprocess.Popen([str(EDGE),"--headless=new","--disable-gpu","--remote-debugging-port=0",
            "--remote-allow-origins=*","--user-data-dir="+profile,"--no-first-run","about:blank"],
            stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        try:
            target = Path(profile)/"DevToolsActivePort"
            for _ in range(100):
                try:
                    lines=target.read_text().splitlines()
                    if lines:break
                except OSError:pass
                time.sleep(.1)
            else:raise RuntimeError('Edge did not expose its debugging endpoint')
            endpoint = "http://127.0.0.1:"+lines[0]
            with urlopen(endpoint+"/json/list",timeout=5) as response:
                tab = Tab(next(x for x in json.load(response) if x["type"]=="page"))
            with urlopen(Request(endpoint+"/json/new?about:blank",method="PUT"),timeout=5) as response:
                second=Tab(json.load(response))
            origin=f"http://127.0.0.1:{port}"
            previous=ROOT/"publicatie"/"index.html"
            from accounts_checks import MOCK_CONFIG,login,sync
            tab.send("Page.addScriptToEvaluateOnNewDocument",source=MOCK_CONFIG+FIXTURE)
            second.send("Page.addScriptToEvaluateOnNewDocument",source=MOCK_CONFIG)
            if previous.is_file() and b"function persist()" in previous.read_bytes():
                measure(tab,origin+"/previous/",previous=True)
            url=origin+"/athlete-hub/"
            tab.navigate(url)
            tab.wait("typeof readyToRender!=='undefined' && readyToRender")
            assert tab.js("accountConfig?.url==='https://athlete-qa.supabase.co'"),"Stop before any account action outside the synthetic API"
            login(tab,'alice')
            tab.js("showTab('account');$('account-confirm-local').checked=true;$('account-import-local').click()")
            tab.wait("state.body.length===180&&pendingWrites===0")
            for attempt in range(3):
                sync(tab)
                if tab.js("accountInfo?.error!=='Failed to fetch'"):break
            try:tab.wait("accountInfo.pending===0&&!accountInfo.busy")
            except AssertionError:
                print('BOOTSTRAP SYNC',tab.js("({info:accountInfo,user:accountUser?.id,usable:canUseApp()})"),tab.network_errors,flush=True)
                raise
            # Exclude the one-time import from subsequent startup comparisons.
            measure(tab,url)
            verify(tab,second,url)
            assert not tab.errors and not second.errors, (tab.errors,second.errors)
        finally:
            process.terminate()
            try:
                process.wait(timeout=7)
            except subprocess.TimeoutExpired:
                process.kill()


if __name__=="__main__":
    from accounts_checks import AccountHandler
    from threading import RLock,Event
    with LocalServer(("127.0.0.1",0),AccountHandler) as server:
        server.records={};server.data_lock=RLock();server.signups=[];server.recoveries=[];server.resends=[];server.schema_ready=True
        server.pause_next=False;server.upload_started=Event();server.release_upload=Event();server.release_upload.set()
        worker=Thread(target=server.serve_forever,daemon=True)
        worker.start()
        try:
            run(server.server_port)
        finally:
            server.shutdown()
            worker.join()
