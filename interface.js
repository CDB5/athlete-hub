'use strict';
let deletionConfirmation=null;
function renderTodayTasks(){
  const rows=[];
  if(!state.athleteIntake)rows.push('<button class="btn small" type="button" data-open-intake>Maak je persoonlijke plan</button>');
  if(accountInfo?.conflicts?.length)rows.push('<button class="btn small" type="button" data-open="account">Los synchronisatieconflicten op</button>');
  else if(accountInfo?.error)rows.push('<button class="btn small" type="button" data-open="account">Controleer je synchronisatie</button>');
  const draft=Object.values(state.workouts).find(w=>w.date===current&&w.status==='active'&&!sessionFinished(current,w.session));
  if(draft)rows.push('<button class="btn small" type="button" data-log-date="'+current+'" data-log-session="'+escapeHTML(draft.session)+'">Hervat '+escapeHTML(draft.title)+'</button>');
  $('today-progress').hidden=!rows.length;
  $('today-progress').innerHTML=rows.length?'<p class="eyebrow">VANDAAG NOG TE REGELEN</p><div class="actions">'+rows.join('')+'</div>':'';
}
function openProducts(){
  if(!canUseApp())return;
  if($('food').hidden)showTab('food');renderProducts();
  if(!$('products-dialog').open)$('products-dialog').showModal();
}
function askFinalDeletion(){
  if(deletionConfirmation)return Promise.resolve(false);
  const dialog=$('account-delete-final');
  $('delete-pending-note').hidden=!(accountInfo?.pending||pendingWrites);
  $('delete-pending-note').textContent='Er is mogelijk nog niet-verzonden invoer. Annuleer en download eerst een back-up als je die wilt bewaren.';
  return new Promise(resolve=>{deletionConfirmation=resolve;dialog.showModal();$('account-delete-final-cancel').focus();});
}
function resolveDeletion(answer){
  const resolve=deletionConfirmation;deletionConfirmation=null;
  if($('account-delete-final').open)$('account-delete-final').close();resolve?.(answer);
}
function resetPlannerUI(){
  clearTimeout(intakeTimer);intakeOwner=null;intakeOfferOwner=null;intakeStep=0;
  resolveDeletion(false);
  for(const id of ['intake-dialog','products-dialog','agenda-dialog'])if($(id)?.open)$(id).close();
  for(const id of ['planner-home','intake-preview','intake-sports','intake-status'])$(id)?.replaceChildren();
  if($('planner-home'))delete $('planner-home').dataset.week;
  calendarMode='week';calendarDate='';calendarSelected='';
}
function initInterface(){
  $('products-close').addEventListener('click',()=>$('products-dialog').close());
  $('account-delete-final-yes').addEventListener('click',()=>resolveDeletion(true));
  $('account-delete-final-cancel').addEventListener('click',()=>resolveDeletion(false));
  $('account-delete-final').addEventListener('cancel',e=>{e.preventDefault();resolveDeletion(false);});
  $('nutrition-settings').addEventListener('toggle',()=>{if($('nutrition-settings').open){renderTargets();renderNutritionCalculator(true);}});
  document.addEventListener('click',e=>{
    if(e.target.closest('[data-review-day-target]'))void reviewDayTarget(foodDay);
    const light=e.target.closest('[data-plan-light]');
    if(light&&canUseApp()){
      const date=light.dataset.planLightDate,session='event:'+light.dataset.planLight,key=date+'|'+session;
      if((state.logs[date]?.sets??[]).some(row=>row.session===session))return;
      if(state.lightSessions[key]){delete state.lightSessions[key];void saveStatus('gym-status','Oorspronkelijk plan gekozen.',removeItem('meta','athlete:light:'+key));}
      else{state.lightSessions[key]=true;void saveStatus('gym-status','Lichte variant gekozen.',storeItem('meta','athlete:light:'+key,true));}
      renderLog();
    }
  });
}
