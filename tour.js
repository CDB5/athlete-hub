'use strict';
let tourActive=false, tourStep=0, tourReturn='today', tourOwner=null, tourTimer=null;
const tourSteps=[
  {tab:'today',target:'.nav [data-tab="today"]',title:'Je sportdag begint hier',text:'Vandaag toont de sessies van vandaag, voeding en herstel. Na het afronden blijft je voltooiing hier zichtbaar. Met de snelle knoppen kun je meteen een training, maaltijd of check-in openen.'},
  {tab:'agenda',target:'#agenda-list',fallback:'.nav [data-tab="agenda"]',title:'Agenda: wat staat er op de planning?',text:'Plan hier je sportmomenten. Een gekozen programma zet zijn trainingen automatisch in je agenda. Open een sessie om te zien wat je moet doen of om ze te loggen.'},
  {tab:'logbook',target:'#log-heading',title:'My Gym: je echte fitnesssessie',text:'Open je geplande sessie en laad de oefeningen. Je krijgt alle oefeningen met hun sets onder elkaar. Vul kg en herhalingen in; vink een set af en de regel wordt groen. Rond de training af wanneer je klaar bent.'},
  {tab:'food',target:'.nav [data-tab="food"]',title:'Voeding: je dag in cijfers',text:'Voeg maaltijden en porties toe en vergelijk je dagtotaal met je eigen doelen. Je kunt producten en recepten bewaren om ze later snel opnieuw te gebruiken. Controleer je startdoelen via Doel aanpassen.'},
  {tab:'sport',target:'.sport-grid',title:'Alles voor je ontwikkeling',text:'Mijn sport bundelt Programma’s, Oefeningen, Over mij en Herstel. Kies je plan, volg je records, bewaar lichaamsmetingen en vul je herstelcheck-in of Polar-gegevens in.'},
  {tab:'account',target:'#account-sync',title:'Dezelfde gegevens op pc en gsm',text:'Gebruik op elk toestel hetzelfde account. Wijzigingen synchroniseren automatisch zolang de app open is en internet heeft. Controleer vóór je van toestel wisselt of er Gesynchroniseerd staat. Met Nu synchroniseren kun je dit zelf starten. Offline invoer wordt later verstuurd; los eventuele conflicten hier op.'},
  {tab:'sport',target:'#sport [data-tour-start]',title:'Je kunt deze uitleg altijd herhalen',text:'Je vindt de rondleiding terug in Mijn sport, Meer en Instellingen. Onder Account controleer je de synchronisatie; in Instellingen kun je ook een back-up downloaden. Je bent klaar om te beginnen.'},
];
function maybeStartTour(){
  clearTimeout(tourTimer);
  if(maybeStartIntake())return;
  if(!readyToRender||!canUseApp()||accountRecovery||tourActive||state.tutorial?.done)return;
  if(!accountInfo?.lastSuccess)return;
  if(accountInfo.busy||syncRunning||syncRequested||pendingWrites||document.querySelector('dialog[open]')){
    tourTimer=setTimeout(maybeStartTour,700);return;
  }
  tourTimer=setTimeout(()=>{
    if(canUseApp()&&!state.tutorial?.done&&!tourActive&&!document.querySelector('dialog[open]'))startTour(false);
  },250);
}
function startTour(manual=true){
  if(!canUseApp()||tourActive)return;
  tourActive=true;tourStep=0;tourOwner=accountUser.id;
  tourReturn=manual?(document.querySelector('section.view:not([hidden])')?.id??'today'):'today';
  showTourStep();
}
function stopTour(){
  clearTimeout(tourTimer);tourActive=false;tourOwner=null;
  const dialog=document.getElementById('tour-dialog');if(dialog?.open)dialog.close();
  const spot=document.getElementById('tour-spotlight');if(spot)spot.hidden=true;
}
function finishTour(skipped=false){
  if(tourOwner===accountUser?.id&&canUseApp()){
    state.tutorial={version:1,done:true,completedAt:new Date().toISOString(),skipped};
    void saveStatus(null,'',storeItem('meta','onboarding:v1',state.tutorial));
  }
  const returnTo=tourReturn;stopTour();showTab(returnTo);
}
function tourTarget(){
  const step=tourSteps[tourStep];
  const target=document.querySelector(step.target);
  return target&&target.getBoundingClientRect().height>0?target:document.querySelector(step.fallback??'.nav [data-tab="'+step.tab+'"]');
}
function positionTour(){
  if(!tourActive)return;
  const target=tourTarget();if(!target)return;
  const rect=target.getBoundingClientRect(), dialog=$('tour-dialog'), spot=$('tour-spotlight');
  const pad=6, width=innerWidth, height=innerHeight;
  const top=Math.max(6,rect.top-pad), bottom=Math.min(height-6,rect.bottom+pad);
  Object.assign(spot.style,{top:top+'px',left:Math.max(6,rect.left-pad)+'px',width:Math.min(width-12,rect.width+pad*2)+'px',height:Math.max(12,bottom-top)+'px'});
  const box=dialog.getBoundingClientRect(), margin=14;
  let left=Math.max(margin,Math.min(width-box.width-margin,rect.left+rect.width/2-box.width/2));
  let y=rect.bottom+18;
  if(y+box.height>height-margin)y=rect.top-box.height-18;
  if(y<margin)y=Math.max(margin,Math.min(height-box.height-margin,(height-box.height)/2));
  Object.assign(dialog.style,{left:left+'px',top:y+'px'});
  const pointer=$('tour-pointer'), targetBelow=rect.top>=y+box.height-10;
  pointer.hidden=!(targetBelow||rect.bottom<=y+10);
  pointer.classList.toggle('points-down',targetBelow);
  pointer.style.left=Math.min(box.width-25,Math.max(20,rect.left+rect.width/2-left))+'px';
}
function showTourStep(){
  if(!tourActive||tourOwner!==accountUser?.id){stopTour();return;}
  const step=tourSteps[tourStep];showTab(step.tab,false);
  $('tour-count').textContent='RONDLEIDING · '+(tourStep+1)+' / '+tourSteps.length;
  $('tour-title').textContent=step.title;$('tour-text').textContent=step.text;
  $('tour-back').disabled=tourStep===0;$('tour-next').textContent=tourStep===tourSteps.length-1?'Aan de slag':'Volgende';
  const dialog=$('tour-dialog');
  if(!dialog.open)dialog.showModal();
  $('tour-spotlight').hidden=false;
  tourTarget()?.scrollIntoView({block:'nearest',behavior:'instant'});
  positionTour();requestAnimationFrame(positionTour);
  $('tour-next').focus({preventScroll:true});
}
function initTour(){
  document.body.insertAdjacentHTML('beforeend',`<div id="tour-spotlight" hidden aria-hidden="true"></div><dialog id="tour-dialog" aria-labelledby="tour-title" aria-describedby="tour-text"><span id="tour-pointer" aria-hidden="true"></span><p class="eyebrow" id="tour-count"></p><h2 id="tour-title"></h2><p id="tour-text"></p><div class="tour-controls"><button class="tour-skip" type="button" id="tour-skip">Overslaan</button><div class="actions"><button class="btn small" type="button" id="tour-back">Vorige</button><button class="btn primary small" type="button" id="tour-next">Volgende</button></div></div></dialog>`);
  document.addEventListener('click',event=>{if(event.target.closest('[data-tour-start]'))startTour(true);});
  $('tour-next').addEventListener('click',()=>{if(tourStep===tourSteps.length-1)finishTour();else{tourStep++;showTourStep();}});
  $('tour-back').addEventListener('click',()=>{if(tourStep>0){tourStep--;showTourStep();}});
  $('tour-skip').addEventListener('click',()=>finishTour(true));
  $('tour-dialog').addEventListener('cancel',event=>{event.preventDefault();finishTour(true);});
  window.addEventListener('resize',positionTour);window.addEventListener('scroll',positionTour,{passive:true});
}
