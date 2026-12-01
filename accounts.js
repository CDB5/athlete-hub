'use strict';

let accountClient=null,accountUser=null,accountInfo=null,accountError='',accountSwitch=Promise.resolve();
let accountConfig=null,accountReady=false,accountStorageKey='',accountRecovery=false;
let storageGeneration=0;
const ATHLETE_PUBLIC_URL='https://cdb5.github.io/athlete-hub/';
let verificationEmail='',verificationResendAfter=0;

function verifiedUser(user){return !!user?.id&&!!user.email&&!!user.email_confirmed_at;}
function canUseApp(){return verifiedUser(accountUser)&&database?.accountId===accountUser.id;}
function updateAccountAccess(){
  const allowed=canUseApp();
  document.body.classList.toggle('auth-required',!allowed);
  document.querySelector('.nav').hidden=!allowed;
  for(const link of all('[data-public-login]'))link.hidden=allowed;
}
function discardAnonymousState(){
  if(accountUser)return;
  storageGeneration++;database?.close?.();database=undefined;state=emptyState();
  updateAccountAccess();
}

function closeAccountStart(){
  const dialog=$('account-start-dialog');
  if(dialog.open)dialog.close();
}
function showAccountStart(){
  if(verifiedUser(accountUser))return;
  $('account-start-file-note').hidden=location.protocol!=='file:';
  const dialog=$('account-start-dialog');
  if(!dialog.open)dialog.showModal();
}
function finishAccountStartup(){
  const intent=new URL(location.href).searchParams.get('account');
  updateAccountAccess();
  if(canUseApp()){closeAccountStart();return;}
  if(['register','login'].includes(intent)&&location.protocol!=='file:'){
    closeAccountStart();showTab('account');
    if(accountConfig)focusInput(field($(intent==='register'?'account-register-form':'account-login-form'),intent==='register'?'username':'identifier'));
    const cleanURL=new URL(location.href);cleanURL.searchParams.delete('account');
    history.replaceState(null,'',cleanURL.href);
  }else if(!['account','privacy','terms'].includes(location.hash.slice(1))){
    showTab('account',false);showAccountStart();
  }
}

function configuredCloud(){
  const config=window.ATHLETE_CLOUD_CONFIG;
  if(!config?.url&&!config?.publishableKey)return null;
  try{
    const url=new URL(config.url);
    if(url.protocol!=='https:'||url.pathname!=='/'||url.username||url.password||url.search||url.hash||
      !/^sb_publishable_[A-Za-z0-9_-]+$/.test(config.publishableKey))throw Error();
    return {url:url.origin,key:config.publishableKey,project:url.hostname};
  }catch{throw Error('Controleer de publieke Supabase-project-URL en publishable key in cloud-config.js.');}
}
function accountSummaryText(){
  if(!accountUser)return 'Aanmelden vereist';
  if(!navigator.onLine)return 'Offline · wijzigingen blijven op dit toestel';
  if(accountInfo?.conflicts.length)return accountInfo.conflicts.length+' verschil(len) bekijken';
  if(accountInfo?.pending)return accountInfo.pending+' wijziging(en) wachten op synchronisatie';
  if(accountInfo?.busy)return 'Synchroniseren…';
  if(accountInfo?.error||accountError)return 'Synchronisatie vraagt aandacht';
  return accountInfo?.lastSuccess?'Gesynchroniseerd':'Account laden…';
}
function accountBadge(){
  return '<button type="button" class="btn small account-badge" data-open="account">Account</button>';
}
function hasPersonalData(){
  return !!state.program||!!state.recoveryDevice||
    ['body','profiles','recipes'].some(key=>state[key].length>0)||
    ['done','meals','tests','logs','products','blocks','events','checkins','wearables',
      'sessionAdjustments','customExercises','freeTests','timeModes'].some(key=>Object.keys(state[key]).length>0)||
    Object.values(state.goalsDefined).some(Boolean);
}
function renderAccount(){
  if(!$('account'))return;
  $('account-short-status').textContent=accountUser?(accountUser.username||accountUser.user_metadata?.username||'Aangemeld')+' · '+accountSummaryText():
    'Meld je aan om Athlete Hub te gebruiken.';
  if($('account').hidden)return;
  $('account-setup').hidden=!!accountConfig;
  $('account-local-file').hidden=location.protocol!=='file:'||!!accountUser;
  $('account-signin').hidden=!!accountUser||!accountConfig||location.protocol==='file:';
  $('account-signed-in').hidden=!accountUser;
  $('account-reset').hidden=!accountUser||!accountRecovery;
  $('account-name').textContent=accountUser?.username||accountUser?.user_metadata?.username||'Mijn account';
  $('account-sync-state').textContent=accountSummaryText();
  $('account-sync-detail').textContent=accountInfo?.error||accountError||
    (accountInfo?.lastSuccess?'Laatste synchronisatie: '+new Date(accountInfo.lastSuccess).toLocaleString('nl-BE'):'');
  const names={product:'Product',meal:'Maaltijd',set:'Trainingsset',event:'Agendasessie',meta:'Instelling',wearable:'Polar-meting',checkin:'Herstelcheck-in',note:'Notitie',profile:'Profiel',body:'Lichaamsmeting'};
  $('account-conflicts').innerHTML=(accountInfo?.conflicts||[]).map((conflict,index)=>
    '<article class="notice"><strong>'+escapeHTML(names[conflict.collection]||conflict.collection)+' · '+escapeHTML(conflict.scope||conflict.id)+'</strong>'+
    '<p class="small">Dit item is ook op een ander toestel gewijzigd. Beide versies blijven beschikbaar totdat je kiest.</p>'+
    '<div class="conflict-versions"><div><b>Dit toestel</b><pre id="local-conflict-'+index+'"></pre></div><div><b>Online</b><pre>'+escapeHTML(JSON.stringify(conflict.remote?.deleted?'Verwijderd':conflict.remote?.value??'Geen online item',null,2))+'</pre></div></div>'+
    '<div class="actions"><button class="btn small" type="button" data-resolve="'+index+'" data-version="local">Versie van dit toestel bewaren</button>'+
    '<button class="btn small" type="button" data-resolve="'+index+'" data-version="cloud">Online versie gebruiken</button></div></article>').join('');
  if(accountUser&&database?.accountId){
    const owner=database;
    void owner.read().then(rows=>{
      if(owner!==database)return;
      const records=new Map(rows.map(row=>[JSON.stringify([row.collection,row.scope,row.id]),row]));
      for(const [i,item] of (accountInfo?.conflicts||[]).entries()){
        const target=$('local-conflict-'+i);
        if(target)target.textContent=JSON.stringify(records.get(JSON.stringify([item.collection,item.scope,item.id]))?.value??'Verwijderd',null,2);
      }
    }).catch(()=>{});
  }
}
function cloudStatus(info){
  accountInfo=info;renderAccount();renderToday();
  maybeStartTour();
}
function clearPrivateScreenData(){
  for(const form of all('form'))form.reset();
  for(const id of ['today-date','today-next','today-actions','today-session','today-food','today-progress','today-recovery',
    'agenda-list','week-pick','day-pick','week-heading','week-progress','training-session','food-entries','food-totals',
    'nutrition-week','nutrition-estimate-week','nutrition-weight-context','goal-table','product-list','personal-product','recipe-builder','saved-recipes','ticket-result',
    'body-history','body-reading','personal-history','profile-reading','test-history','test-summary','library-detail','library-list','library-select',
    'recovery-history','recovery-advice','recovery-baseline','recovery-advice-date','recovery-session-link','set-list','gym-exercises','gym-progress-text','gym-session-title','log-heading','log-session','log-test','log-planned']){
    const element=$(id);if(element)element.replaceChildren();
  }
  for(const input of all('input[type=file]'))input.value='';
  for(const control of all('#main input,#main textarea,#main select,dialog textarea')){
    if(control.form)continue;
    if(control.tagName==='SELECT')control.selectedIndex=0;
    else if(['checkbox','radio'].includes(control.type))control.checked=false;
    else control.value='';
  }
  for(const status of all('.status'))status.textContent='';
  if($('copy-dialog').open)$('copy-dialog').close();
  const preview=$('food-preview');if(preview){preview.removeAttribute('src');preview.hidden=true;}
  if(typeof photoURL!=='undefined'){if(photoURL)URL.revokeObjectURL(photoURL);photoURL=null;}
  verificationEmail='';$('verification-email-label').textContent='';
}
async function accountCredentials(userId){
  if(!accountClient||accountUser?.id!==userId)return null;
  const {data,error}=await accountClient.auth.getSession();
  if(error||data.session?.user.id!==userId||accountUser?.id!==userId)return null;
  return {...accountConfig,token:data.session.access_token};
}
async function switchAccount(session,event){
  const supplied=session?.user??null;
  const user=verifiedUser(supplied)?supplied:null;
  if(supplied&&!user)accountMessage('Bevestig eerst je e-mailadres om Athlete Hub te gebruiken.','error');
  if(user){closeAccountStart();if($('email-verification-dialog').open)$('email-verification-dialog').close();}
  if(event==='PASSWORD_RECOVERY')accountRecovery=true;
  if(user?.id===accountUser?.id){
    if(user)accountUser={...accountUser,...user};updateAccountAccess();renderAccount();
    if(readyToRender&&event==='PASSWORD_RECOVERY')showTab('account');
    return;
  }
  const previous=database;
  if(readyToRender)$('main').inert=true;
  while(pendingWrites)await new Promise(resolve=>setTimeout(resolve,25));
  storageGeneration++;
  stopTour();
  resetGym();
  resetPlannerUI();
  if($('account-delete-dialog')?.open){$('account-delete-dialog').close();$('account-delete-form').reset();}
  accountUser=user;accountInfo=null;accountError='';
  if(readyToRender){state=emptyState();clearPrivateScreenData();}
  let next;
  try{
    if(user){
      next=await AthleteCloudStore.open({userId:user.id,project:accountConfig.project,credentials:accountCredentials,
        onChanged:requestSync,onStatus:info=>{if(accountUser?.id===user.id)cloudStatus(info);}});
    }else accountRecovery=false;
    previous?.close?.();database=next;storageFailed=false;
    state=next?stateFromRecords(next.initial):emptyState();if(next)delete next.initial;
    updateAccountAccess();
    if(readyToRender){loadStateViews();$('main').inert=false;showTab(user&&!accountRecovery?'today':'account');}
    if(user){
      void next.sync();
      void accountClient.from('profiles').select('username').eq('id',user.id).single().then(({data})=>{
        if(data&&accountUser?.id===user.id){accountUser.username=data.username;renderAccount();renderToday();}
      }).catch(()=>{});
    }
  }catch(error){
    accountError='Accountopslag kon niet worden geopend. Herlaad de app.';
    // Toon bij een mislukte wissel geen gegevens van het vorige account.
    database=undefined;state=emptyState();previous?.close?.();
    updateAccountAccess();
    if(readyToRender){loadStateViews();$('main').inert=false;}
  }
  renderAccount();renderToday();
  if(readyToRender&&event==='PASSWORD_RECOVERY')showTab('account');
}
function queueAccount(session,event){
  accountSwitch=accountSwitch.then(()=>switchAccount(session,event)).catch(()=>{
    accountError='Account wisselen mislukt. Herlaad de app.';renderAccount();
  });
  return accountSwitch;
}
function typedAccountStatus(id,text,kind='info'){
  const target=$(id);target.textContent=text;target.dataset.kind=kind;
  target.classList.toggle('error',kind==='error');
  target.setAttribute('role',kind==='error'?'alert':'status');
  target.setAttribute('aria-live',kind==='error'?'assertive':'polite');
  if(kind==='error'&&!target.closest('[hidden]'))target.scrollIntoView({block:'nearest'});
}
function accountMessage(text,kind='info'){typedAccountStatus('account-message',text,kind);}
function authFailure(error,fallback){
  if(error?.code==='email_address_not_authorized')return 'Naar dit e-mailadres kan nog geen bevestigingsmail worden gestuurd. Neem contact op met de beheerder.';
  if(['over_email_send_rate_limit','over_request_rate_limit','too_many_requests'].includes(error?.code)||error?.status===429)
    return 'Te veel aanvragen. Wacht even voordat je opnieuw probeert.';
  return fallback;
}
function showEmailVerification(email=''){
  closeAccountStart();verificationEmail=email;
  field($('verification-email-form'),'email').value=email;
  $('verification-email-label').textContent=email||'het e-mailadres van je account';
  typedAccountStatus('verification-status','');
  const dialog=$('email-verification-dialog');if(!dialog.open)dialog.showModal();
}
async function initAccounts(){
  try{accountConfig=configuredCloud();}catch(error){accountError=error.message;accountMessage(error.message,'error');}
  if(!accountConfig){accountReady=true;renderAccount();return;}
  accountStorageKey='athlete-hub:auth:'+accountConfig.project;
  accountClient=supabase.createClient(accountConfig.url,accountConfig.key,{
    auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,storageKey:accountStorageKey},
  });
  let cached=null;
  try{cached=JSON.parse(localStorage.getItem(accountStorageKey)||'null');}catch{}
  if(!navigator.onLine&&cached?.user?.id)await queueAccount(cached,'INITIAL_SESSION');
  accountClient.auth.onAuthStateChange((event,session)=>{
    // Buiten de Auth-callback draaien, zodat getSession de SDK-lock kan gebruiken.
    if(!navigator.onLine&&!session&&accountUser&&['INITIAL_SESSION','SIGNED_OUT'].includes(event))return;
    setTimeout(()=>void queueAccount(session,event),0);
  });
  if(navigator.onLine){
    try{
      const {data,error}=await Promise.race([accountClient.auth.getSession(),new Promise((_,reject)=>setTimeout(()=>reject(Error('timeout')),8000))]);
      if(error)throw error;
      await queueAccount(data.session,'INITIAL_SESSION');
    }catch{
      accountError='Je account kon nog niet worden gecontroleerd. Controleer je verbinding.';
      accountMessage(accountError,'error');
      if(cached?.user?.id)await queueAccount(cached,'INITIAL_SESSION');
    }
  }
  accountReady=true;renderAccount();
}
async function runAccountAction(form,action){
  const button=form.querySelector('button[type=submit]');button.disabled=true;accountMessage('Even wachten…');
  try{await action();}catch(error){accountMessage(error.message||'Dit lukte niet. Probeer opnieuw.','error');}
  finally{button.disabled=false;for(const input of form.querySelectorAll('input[type=password]'))input.value='';}
}
async function registrationReady(){
  const response=await fetch(accountConfig.url+'/rest/v1/profiles?select=id&limit=0',{
    headers:{apikey:accountConfig.key},signal:AbortSignal.timeout(10000),
  });
  const data=await response.json();
  // Een anonieme gebruiker hoort geen toegang tot profielen te hebben. Deze
  // controle voorkomt registratie vóór het aanmaken van de signup-trigger.
  if(!response.ok&&!([401,403].includes(response.status)&&data.code==='42501'))
    throw Error('Accounts worden nog ingesteld. Probeer het later opnieuw.');
}
function initAccountControls(){
  const login=$('account-login-form'),register=$('account-register-form'),reset=$('account-password-form');
  login.addEventListener('submit',event=>{
    event.preventDefault();if(!accountClient)return;
    void runAccountAction(login,async()=>{
      const identifier=value(login,'identifier').trim(),password=value(login,'password');
      let result;
      if(identifier.includes('@'))result=await accountClient.auth.signInWithPassword({email:identifier,password});
      else{
        const response=await fetch(accountConfig.url+'/functions/v1/username-login',{
          method:'POST',signal:AbortSignal.timeout(20000),headers:{apikey:accountConfig.key,'Content-Type':'application/json'},
          body:JSON.stringify({username:identifier.toLowerCase(),password}),
        });
        const data=await response.json();
        if(!response.ok)throw Error(response.status===404?'Aanmelden met gebruikersnaam is nog niet beschikbaar. Gebruik je e-mail.':data.error||'Aanmelden mislukt.');
        result=await accountClient.auth.setSession(data);
      }
      if(result.error){
        if(result.error.code==='email_not_confirmed'){
          showEmailVerification(identifier.includes('@')?identifier:verificationEmail);
          throw Error('Je e-mailadres is nog niet bevestigd. Open de bevestigingsmail.');
        }
        throw Error('Aanmelden mislukt. Controleer je gebruikersnaam of e-mail en je wachtwoord.');
      }
      if(!verifiedUser(result.data.session?.user)){
        showEmailVerification(result.data.session?.user?.email||'');
        throw Error('Bevestig eerst je e-mailadres om aan te melden.');
      }
      accountClient.auth.startAutoRefresh();
      await queueAccount(result.data.session,'SIGNED_IN');accountMessage('Aangemeld. Je gegevens worden gesynchroniseerd.');
    });
  });
  register.addEventListener('submit',event=>{
    event.preventDefault();if(!accountClient)return;
    void runAccountAction(register,async()=>{
      const password=value(register,'password');
      if(password!==value(register,'repeat'))throw Error('De wachtwoorden komen niet overeen.');
      await registrationReady();
      const result=await accountClient.auth.signUp({email:value(register,'email').trim(),password,
        options:{data:{username:value(register,'username').trim().toLowerCase()},emailRedirectTo:new URL('./',location.href).href}});
      if(result.error)throw Error(authFailure(result.error,'Registreren mislukt. Probeer een andere gebruikersnaam en controleer je e-mail en wachtwoord.'));
      if(result.data.session&&verifiedUser(result.data.session.user)){
        await queueAccount(result.data.session,'SIGNED_IN');accountMessage('Je account is aangemaakt en bevestigd.','success');
      }else{
        verificationResendAfter=Date.now()+60000;
        accountMessage('Registratie verwerkt. Controleer je e-mail om je account te bevestigen en meld je daarna aan.','success');
        showEmailVerification(value(register,'email').trim());
      }
    });
  });
  $('account-forgot-form').addEventListener('submit',event=>{
    event.preventDefault();const form=event.target;if(!accountClient)return;
    void runAccountAction(form,async()=>{
      const {error}=await accountClient.auth.resetPasswordForEmail(value(form,'email').trim(),{redirectTo:new URL('./',location.href).href});
      if(error)throw Error(authFailure(error,'Herstel aanvragen mislukt. Probeer later opnieuw.'));
      accountMessage('Als dit e-mailadres een account heeft, ontvang je een herstellink.');
    });
  });
  reset.addEventListener('submit',event=>{
    event.preventDefault();if(!accountClient)return;
    void runAccountAction(reset,async()=>{
      if(value(reset,'password')!==value(reset,'repeat'))throw Error('De wachtwoorden komen niet overeen.');
      const {error}=await accountClient.auth.updateUser({password:value(reset,'password')});
      if(error)throw Error('Wachtwoord wijzigen mislukt. Open eventueel een nieuwe herstellink.');
      accountRecovery=false;renderAccount();accountMessage('Je wachtwoord is gewijzigd.');
    });
  });
  $('account-signout').addEventListener('click',async()=>{
    if(!accountClient)return;
    const {error}=await accountClient.auth.signOut({scope:'local'});
    if(error){accountClient.auth.stopAutoRefresh();localStorage.removeItem(accountStorageKey);}
    await queueAccount(null,'SIGNED_OUT');
    accountMessage('Je bent afgemeld. Meld je opnieuw aan om Athlete Hub te gebruiken.');
  });
  $('account-signout-clear').addEventListener('click',async()=>{
    if(!canUseApp())return;
    const owner=database,userId=accountUser.id,project=accountConfig.project;
    const button=$('account-signout-clear');setLoading(button,true);$('main').inert=true;
    let syncTimeout;
    try{
      while(pendingWrites)await new Promise(resolve=>setTimeout(resolve,25));
      await Promise.race([owner.sync(),new Promise((_,reject)=>{syncTimeout=setTimeout(()=>reject(Error('Synchroniseren duurt langer. Er is niets gewist; probeer het opnieuw zodra de synchronisatie klaar is.')),20000);})]);
      if(accountUser?.id!==userId||database!==owner)throw Error('De aanmelding is gewijzigd. Er is geen accountcache gewist.');
      const info=await owner.status();
      if(info.pending||info.conflicts.length)throw Error('Synchroniseer eerst je wachtende wijzigingen en los conflicten op. Je bent nog aangemeld; er is niets gewist. Je kunt een back-up downloaden in Instellingen.');
      if(!confirm('Afmelden en de lokale cache van dit account op dit toestel wissen? Online gegevens blijven bewaard. Zelf gedownloade back-ups en oude invoer van vóór accounts worden niet gewist.'))return;
      const {error}=await accountClient.auth.signOut({scope:'local'});
      if(error){accountClient.auth.stopAutoRefresh();localStorage.removeItem(accountStorageKey);}
      await queueAccount(null,'SIGNED_OUT');await AthleteCloudStore.purge(userId,project);
      accountMessage('Afgemeld. De lokale accountgegevens op dit toestel zijn gewist. Je online account blijft bestaan.','success');
    }catch(error){accountMessage(error.message||'Wissen niet voltooid; je cache is behouden.','error');}
    finally{clearTimeout(syncTimeout);$('main').inert=false;setLoading(button,false);}
  });
  $('account-sync').addEventListener('click',()=>void database?.sync?.());
  $('account-delete-open').addEventListener('click',()=>{
    $('account-delete-form').reset();setStatus('account-delete-status','');$('account-delete-dialog').showModal();
  });
  $('account-delete-cancel').addEventListener('click',()=>$('account-delete-dialog').close());
  $('account-delete-form').addEventListener('submit',async event=>{
    event.preventDefault();if(!canUseApp())return;
    const form=event.target,button=$('account-delete-submit'),userId=accountUser.id,project=accountConfig.project;
    let deletedOnline=false;
    if(value(form,'confirmation')!=='VERWIJDER'||!field(form,'understand').checked)return;
    if(!await askFinalDeletion()){field(form,'password').value='';return;}
    if(!canUseApp()||accountUser.id!==userId){field(form,'password').value='';return;}
    setLoading(button,true);setStatus('account-delete-status','Identiteit opnieuw bevestigen…');
    try{
      const credentials=await accountCredentials(userId);if(!credentials)throw Error('Meld je opnieuw aan.');
      const response=await fetch(accountConfig.url+'/functions/v1/delete-account',{method:'POST',headers:{'Content-Type':'application/json',apikey:accountConfig.key,Authorization:'Bearer '+credentials.token},
        body:JSON.stringify({password:value(form,'password'),confirmation:'VERWIJDER'})});
      const result=await response.json().catch(()=>({}));
      if(!response.ok||result.deleted!==true)throw Error(response.status===404?'De verwijderfunctie is nog niet geïnstalleerd. Neem privé contact op; er is geen verwijdering bevestigd.':result.error||'Geen bevestiging van verwijdering ontvangen. Probeer opnieuw of neem privé contact op.');
      deletedOnline=true;
      field(form,'password').value='';
      const sameAccount=accountUser?.id===userId;
      if(sameAccount){
        await accountClient.auth.signOut({scope:'local'}).catch(()=>{});localStorage.removeItem(accountStorageKey);
        await queueAccount(null,'SIGNED_OUT');
      }
      await AthleteCloudStore.purge(userId,project,true);
      $('account-delete-dialog').close();accountMessage(sameAccount?'Je account en online appgegevens zijn verwijderd. De accountcache op dit toestel is gewist. Wis ook je eigen back-upbestanden en de cache op andere toestellen.':'Het eerder bevestigde account en zijn lokale cache zijn verwijderd. Een andere aanmelding is niet gewijzigd.','success');
    }catch(error){
      if(deletedOnline){$('account-delete-dialog').close();accountMessage('Je online account is verwijderd. Lokaal wissen kon niet worden afgerond; wis de browsergegevens op dit toestel en je andere toestellen.','error');}
      else typedAccountStatus('account-delete-status',error.message||'Verwijderen niet bevestigd.','error');
    }
    finally{field(form,'password').value='';setLoading(button,false);}
  });
  $('account-import-local').addEventListener('click',async()=>{
    if(!canUseApp()||!$('account-confirm-local').checked){accountMessage('Bevestig eerst dat de lokale gegevens van jou zijn.','error');return;}
    const owner=database;let guest;
    try{
      guest=await AthleteStorage.open(()=>recordsFromState(readLegacy()),()=>{});
      const existing=new Set((await owner.read()).map(row=>JSON.stringify([row.collection,row.scope,row.id])));
      const additions=guest.initial.filter(row=>!existing.has(JSON.stringify([row.collection,row.scope,row.id])));
      if(owner!==database)throw Error('Het account is ondertussen gewijzigd.');
      await owner.write(additions);accountMessage(additions.length+' lokale items toegevoegd. Bestaande accountitems zijn behouden.');
      $('account-confirm-local').checked=false;
    }catch(error){accountMessage(error.message||'Overnemen mislukt.','error');}finally{guest?.close?.();}
  });
  document.addEventListener('click',event=>{
    const start=event.target.closest('[data-account-start]');
    if(start){
      closeAccountStart();
      if(location.protocol==='file:'){
        if(start.tagName!=='A')window.open(ATHLETE_PUBLIC_URL+'?account='+start.dataset.accountStart+'#account','_blank','noopener');
        return;
      }
      event.preventDefault();
      showTab('account');
      const register=start.dataset.accountStart==='register';
      const form=$(register?'account-register-form':'account-login-form');
      if(accountConfig&&!accountUser)focusInput(field(form,register?'username':'identifier'));
      return;
    }
    const publicView=event.target.closest('[data-auth-public]');
    if(publicView){closeAccountStart();showTab(publicView.dataset.authPublic);return;}
    const button=event.target.closest('[data-resolve]');if(!button||!database?.accountId)return;
    const conflict=accountInfo?.conflicts[Number(button.dataset.resolve)];if(!conflict)return;
    void database.resolveConflict([conflict.collection,conflict.scope,conflict.id],button.dataset.version);
  });
  $('account-start-dialog').addEventListener('cancel',event=>{if(!canUseApp())event.preventDefault();});
  $('account-email-help').addEventListener('click',()=>{
    const identifier=value(login,'identifier').trim();showEmailVerification(identifier.includes('@')?identifier:verificationEmail);
  });
  $('verification-email-form').addEventListener('submit',async event=>{
    event.preventDefault();if(!accountClient)return;
    const form=event.target,button=form.querySelector('button[type=submit]');
    const wait=Math.ceil((verificationResendAfter-Date.now())/1000);
    if(wait>0){typedAccountStatus('verification-status','Wacht nog '+wait+' seconden voordat je opnieuw een mail aanvraagt.','error');return;}
    button.disabled=true;typedAccountStatus('verification-status','Mail aanvragen…');
    try{
      const email=value(form,'email').trim();
      const {error}=await accountClient.auth.resend({type:'signup',email,options:{emailRedirectTo:new URL('./',location.href).href}});
      if(error)throw Error(authFailure(error,'De bevestigingsmail kon niet worden verstuurd. Probeer later opnieuw en controleer je e-mailadres.'));
      verificationEmail=email;$('verification-email-label').textContent=email;
      verificationResendAfter=Date.now()+60000;
      typedAccountStatus('verification-status','Aanvraag verwerkt. Controleer je inbox en spamfolder.','success');
    }catch(error){typedAccountStatus('verification-status',error.message,'error');}
    finally{button.disabled=false;}
  });
  $('verification-login').addEventListener('click',()=>{
    const email=value($('verification-email-form'),'email').trim();
    $('email-verification-dialog').close();showTab('account');
    if(email)field(login,'identifier').value=email;focusInput(field(login,'password'));
  });
  // Een verborgen formulier of een handmatige hashwijziging biedt geen gastmodus.
  document.addEventListener('submit',event=>{
    if(canUseApp()||event.target.closest('dialog')||event.target.id.startsWith('account-'))return;
    event.preventDefault();event.stopImmediatePropagation();showTab('account');
    accountMessage('Meld je eerst aan om Athlete Hub te gebruiken.','error');
  },true);
  const synchronize=()=>{if(!document.hidden)void database?.sync?.();};
  setInterval(synchronize,30000);window.addEventListener('focus',synchronize);
  window.addEventListener('online',synchronize);document.addEventListener('visibilitychange',synchronize);
  if(location.protocol==='file:')showAccountStart();
}
