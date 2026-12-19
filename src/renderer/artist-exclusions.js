'use strict';
(()=>{
 if(!has('personal'))return;
 const button=el('button','secondary hidden'),section=el('section','artist-exclusion-settings');
 button.id='artist-exclude';button.type='button';
 document.querySelector('.hero-bottom').append(button);
 const list=el('div','artist-exclusion-list'),status=el('p','muted');
 status.setAttribute('role','status');
 section.append(el('h3','','Исключённые исполнители'),
  el('p','muted','Wave пропускает их песни в очереди и Миксе, если VK указал исполнителя. Песню можно включить вручную. Подписки и лайки в VK сохраняются.'),list,status);
 $('settings-dialog').querySelector('.modal-card').append(section);
 let ids=new Set(),revision=0,loaded=false,busy=false;
 function render(){
  const id=state.artistRuleId,active=ids.has(id);
  button.classList.toggle('hidden',state.route.type!=='artist'||!id||state.loading);
  button.disabled=busy||!loaded;
  button.setAttribute('aria-pressed',String(active));
  setText(button,active?'Вернуть в автовыбор':'Не включать автоматически');
  button.title=active?'Снова включать песни автоматически в Wave':'Не включать автоматически в Wave. Подписка в VK сохранится.';
 }
 function receive(items){
  ids=new Set(items.map(item=>item.id));loaded=true;
  list.replaceChildren();
  for(const item of items){
   const row=el('div','artist-exclusion-row'),remove=el('button','secondary','Вернуть');
   remove.type='button';remove.setAttribute('aria-label','Вернуть в автовыбор — '+item.title);
   remove.onclick=()=>change(item.id,false,remove);
   row.append(el('span','',item.title),remove);list.append(row);
  }
  setText(status,items.length?'':'В исключениях пока никого нет.');
  window.WaveTransitionsPlayback?.reset();render();controls();
 }
 async function load(){
  if(!state.ready||loaded||busy)return;
  const ticket=++revision;busy=true;
  try{const data=await call('personal',{action:'artist-exclusions'});if(ticket===revision)receive(data.items||[]);}
  catch{if(ticket===revision)setText(status,'Не удалось загрузить исключения. Откройте настройки снова.');}
  finally{if(ticket===revision){busy=false;render();}}
 }
 async function change(id,enabled,origin){
  if(busy||!loaded)return;
  const ticket=++revision;busy=true;render();
  const next=origin&&[...list.children].indexOf(origin.parentElement);
  try{
   const data=await call('personal',{action:'artist-exclusion',id,enabled});
   if(ticket!==revision)return;
   receive(data.items);
   if(origin){
    const target=list.children[Math.min(next,list.children.length-1)]?.querySelector('button')||$('settings-group-playback')?.querySelector('summary');
    target?.focus();
   }else message(enabled?'Wave пропустит песни исполнителя при автовыборе':'Исполнитель возвращён в автовыбор');
  }catch(e){if(ticket===revision){if(origin)setText(status,e.message);else fail(e);}}
  finally{if(ticket===revision){busy=false;render();}}
 }
 button.onclick=()=>change(state.artistRuleId,!ids.has(state.artistRuleId));
 window.WaveExclusions={load,render,blocked:track=>window.WaveArtistRules.excludes(track,ids),
  reset(){revision++;loaded=busy=false;ids.clear();list.replaceChildren();setText(status,'');render();}};
 $('settings').addEventListener('click',load);
 load();
})();
