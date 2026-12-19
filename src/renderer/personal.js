'use strict';
(()=>{
 if(!has('personal'))return;
 let data=null,epoch=0,loading=false,again=false,lastView='',lastHome='',lastVisits='',timer,libraryLoaded=false,confirmed;
 const routes=new Set(['home','listenHistory','downloads']),names={home:'Главная',listenHistory:'Недавно прослушанное',downloads:'Скачанное'},jobNodes=new Map();
 const nav=el('nav','personal-nav');nav.setAttribute('aria-label','Музыка');
 for(const [type,label] of Object.entries(names)){if(type==='home')continue;const button=el('button','personal-nav-button',label);button.id='nav-'+type;button.title=label;button.setAttribute('aria-label',label);const symbol=el('span','collapsed-nav-icon');symbol.innerHTML=window.WaveIcons.html(type==='downloads'?'download':'clock');button.prepend(symbol);button.onclick=()=>navigate({type}).catch(fail);nav.append(button);}
 document.querySelector('.library').insertBefore(nav,$('library-nav'));
 const cards=el('section','home-panels');cards.id='home-panels';cards.setAttribute('aria-label','Главная');document.querySelector('.track-section').before(cards);
 const visits=el('section','recent-visits hidden');visits.id='recent-visits';cards.after(visits);
 let historyKind='tracks';const historyTabs=el('div','history-categories hidden');historyTabs.id='history-categories';historyTabs.setAttribute('role','tablist');historyTabs.setAttribute('aria-label','Недавно прослушанное');visits.before(historyTabs);
 for(const [kind,label] of [['tracks','Треки'],['albums','Альбомы'],['playlists','Плейлисты']]){const button=el('button','history-category',label);button.id='history-tab-'+kind;button.type='button';button.setAttribute('role','tab');button.onclick=()=>{if(historyKind===kind)return;historyKind=kind;lastVisits='';paint();window.WaveTransitions?.fade(kind==='tracks'?document.querySelector('.track-section'):visits,Symbol(),{first:true,duration:120});};button.onkeydown=e=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();const all=[...historyTabs.children],at=all.indexOf(button),next=e.key==='Home'?0:e.key==='End'?2:(at+(e.key==='ArrowRight'?1:-1)+3)%3;all[next].click();all[next].focus();};historyTabs.append(button);}
 const jobsPanel=el('section','download-management hidden');jobsPanel.id='download-management';jobsPanel.innerHTML='<h2>Загрузки</h2><p id="download-summary" class="muted" role="status"></p><div class="download-queue-controls"><button id="downloads-resume" class="secondary">Продолжить все</button><button id="downloads-pause" class="secondary">Пауза всех</button><button id="downloads-cancel" class="secondary">Отменить все…</button></div><div id="download-jobs" role="region" aria-label="Загрузки"></div>';visits.after(jobsPanel);
 const pin=el('button','icon hero-action hidden');pin.id='personal-pin';pin.onclick=()=>command({action:'pin',id:state.route.id}).catch(fail);pin.type='button';pin.title='Закрепить';pin.setAttribute('aria-label','Закрепить');setIcon(pin,'pin');$('copy-list-link').after(pin);
 document.querySelector('.hero').after($('message'));
 const settingsCard=$('settings-dialog').querySelector('.modal-card');
 const historySettings=el('section','history-settings');historySettings.innerHTML='<h3>Недавно прослушанное</h3><label><input id="listening-enabled" type="checkbox" checked> Сохранять историю</label><p class="muted">Запись добавляется после 0,5 секунды воспроизведения. История хранится отдельно для каждого аккаунта.</p><button id="listening-clear" class="secondary danger-action">Очистить историю…</button>';settingsCard.insertBefore(historySettings,settingsCard.querySelector('.settings-about'));
 const downloadSettings=el('section','history-settings');downloadSettings.innerHTML='<h3>Скачивание</h3><p id="download-space" class="muted"></p><div class="download-settings"><button id="download-folder" class="secondary">Перенести скачанное…</button><label>Лимит, МиБ <input id="download-limit" type="number" min="100" max="102400" value="5120"></label><button id="download-limit-save" class="secondary">Сохранить лимит</button></div><p class="muted">Поддерживаются прямые MP3, M4A, WAV, AAC и совместимые HLS-записи. Очередь сохраняется; после перезапуска нажмите «Продолжить». Прямой файл продолжается с места паузы, если сервер подтверждает его неизменность.</p>';settingsCard.insertBefore(downloadSettings,settingsCard.querySelector('.settings-about'));
 const storageSettings=el('div','storage-maintenance');
 storageSettings.innerHTML=`
  <div class="download-settings">
   <button id="storage-check" class="secondary">Проверить файлы</button>
   <button id="storage-tags" class="secondary">Дополнить теги MP3…</button>
  </div>
  <div class="download-settings">
   <span id="artwork-space">Сетевой кэш обложек</span>
   <button id="artwork-clean" class="secondary">Очистить кэш</button>
  </div>
  <p id="storage-status" class="muted" role="status"></p>
  <progress id="storage-progress" aria-label="Операция с хранилищем" hidden></progress>
  <button id="storage-cancel" class="secondary" hidden>Отменить операцию</button>
  <ul id="storage-issues"></ul>`;
 downloadSettings.append(storageSettings);
 let storageBusy=false;
 const storageButtons=['download-folder','storage-check','storage-tags','artwork-clean'];
 const storageCall=action=>call('personal',{action});
 const statusText=text=>setText($('storage-status'),text);
 const refreshArtworkSize=async()=>{
  if(!state.ready)return;
  const result=await storageCall('artwork-size');
  if(Number.isFinite(result.bytes))setText($('artwork-space'),'Сетевой кэш обложек: '+mib(result.bytes));
 };
 document.addEventListener('toggle',event=>{
  if(event.target.id==='settings-group-library'&&event.target.open)refreshArtworkSize().catch(()=>{});
 },true);
 new MutationObserver(()=>{
  if($('settings-dialog').open&&$('settings-group-library')?.open)refreshArtworkSize().catch(()=>{});
 }).observe($('settings-dialog'),{attributes:true,attributeFilter:['open']});
 async function storageOperation(action,work){
  if(storageBusy)return;
  storageBusy=true;
  storageButtons.forEach(id=>$(id).disabled=true);
  const bar=$('storage-progress'),cancel=$('storage-cancel');
  let pending=false;
  const timer=setInterval(async()=>{
   if(pending)return;
   pending=true;
   try{
    const {progress}=await storageCall('storage-status');
    if(!storageBusy||!progress)return;
    const titles={preparing:'Подготовка…',checking:'Проверяем файлы…',copying:'Копируем скачанное…',saving:'Сохраняем медиатеку…',tagging:'Дополняем теги…'};
    statusText(titles[progress.phase]||'Выполняем операцию…');
    bar.hidden=false;
    if(progress.total){bar.max=progress.total;bar.value=progress.done;}
    else bar.removeAttribute('value');
    cancel.hidden=progress.phase==='saving';
   }catch{}finally{pending=false;}
  },350);
  statusText(action==='folder'?'Выберите папку.':'Выполняем операцию…');
  try{await work();}
  catch(error){statusText(error.message);}
  finally{
   clearInterval(timer);bar.hidden=cancel.hidden=true;storageBusy=false;
   storageButtons.forEach(id=>$(id).disabled=false);
  }
 }
 $('storage-cancel').onclick=()=>storageCall('storage-cancel').catch(fail);
 $('storage-check').onclick=()=>storageOperation('storage-check',async()=>{
  const result=await storageCall('storage-check'),list=$('storage-issues');
  if(result.cancelled){statusText('Проверка отменена.');return;}
  list.replaceChildren();
  for(const issue of result.issues||[]){
   const item=el('li','storage-issue');
   const retry=el('button','secondary','Восстановить');
   retry.setAttribute('aria-label','Восстановить '+issue.title);
   retry.onclick=async()=>{
    retry.disabled=true;
    try{
     const queued=await call('personal',{action:'repair-download',id:issue.id});
     item.remove();
     statusText(queued.added?'Песня добавлена в очередь восстановления.':'Песня уже стоит в очереди.');
    }catch(error){retry.disabled=false;statusText(error.message);}
   };
   item.append(el('span','',issue.artist+' — '+issue.title),retry);
   list.append(item);
  }
  statusText('Проверено: '+result.checked+'. Требуют восстановления: '+result.issues.length+'.');
 });
 $('storage-tags').onclick=()=>ask('Дополнить теги старых MP3?','Wave добавит название, исполнителя и имеющуюся обложку в сохранённые MP3.',()=>storageOperation('storage-tags',async()=>{
  const result=await storageCall('storage-tags');
  statusText(result.cancelled?'Операция остановлена. Уже записанные теги сохранены.':'Обновлено MP3: '+result.tagged+'. Пропущено: '+result.skipped+'.'+(result.retained?' Старых файлов осталось: '+result.retained+'.':''));
 }));
 $('artwork-clean').onclick=()=>storageOperation('artwork-clean',async()=>{
  const result=await storageCall('artwork-clean');
  await refreshArtworkSize().catch(()=>{});
  statusText('Освобождено: '+mib(result.freed)+'.');
 });

 const downloadPrefs=el('div','download-settings');downloadPrefs.innerHTML='<label>Одновременные загрузки <select id="download-concurrency" aria-label="Одновременные загрузки"><option value="1">1</option><option value="2">2</option><option value="3" selected>3</option></select></label><label><input id="auto-download-likes" type="checkbox"> Автоматически скачивать песню, добавленную в «Мне нравится»</label>';
 downloadSettings.append(downloadPrefs);$('download-concurrency').onchange=()=>command({action:'download-settings',concurrency:Number($('download-concurrency').value)}).catch(fail);$('auto-download-likes').onchange=()=>command({action:'download-settings',enabled:$('auto-download-likes').checked}).catch(fail);
 const likedSort=el('option','','Как в «Мне нравится»');likedSort.value='liked';$('list-sort').append(likedSort);
 if(has('onDownloadNotice'))api.onDownloadNotice(text=>message(text,true));

 const confirm=document.createElement('dialog');confirm.id='personal-confirm';confirm.className='modal-overlay hidden';confirm.setAttribute('aria-labelledby','personal-confirm-title');confirm.innerHTML='<section class="modal-card"><h2 id="personal-confirm-title"></h2><p id="personal-confirm-detail"></p><div class="modal-buttons"><button id="personal-confirm-cancel" class="secondary">Отмена</button><button id="personal-confirm-ok" class="secondary danger-action">Удалить</button></div></section>';document.body.append(confirm);
 function ask(title,detail,action){setText($('personal-confirm-title'),title);setText($('personal-confirm-detail'),detail);confirmed=action;confirm.classList.remove('hidden');}
 $('personal-confirm-cancel').onclick=()=>confirm.classList.add('hidden');$('personal-confirm-ok').onclick=async()=>{const action=confirmed;confirmed=null;try{$('personal-confirm-ok').disabled=true;await action?.();confirm.classList.add('hidden');}catch(e){setText($('personal-confirm-detail'),e.message);}finally{$('personal-confirm-ok').disabled=false;}};
 const mib=bytes=>(bytes/1024**2).toLocaleString('ru-RU',{maximumFractionDigits:1})+' МиБ';
 async function command(input){const ticket=epoch;const result=await call('personal',{...input,type:routes.has(state.route.type)?state.route.type:'home'});if(ticket===epoch){data=result;paint();}return result;}
 async function refresh(){if(!state.ready)return;if(!libraryLoaded){libraryLoaded=true;const ticket=epoch;call('library').then(result=>{if(ticket===epoch)applyPlaylists(result);}).catch(()=>{libraryLoaded=false;});}if(loading){again=true;return;}loading=true;const ticket=epoch;try{const next=await call('personal',{action:'view',type:routes.has(state.route.type)?state.route.type:'home'});if(ticket!==epoch)return;data=next;paint();if(routes.has(state.route.type)&&!state.loading){const signature=JSON.stringify([state.route.type,next.tracks.map(t=>[t.id,t.owned,t.local,t.listenedAt,t.likedRank])]);if(signature!==lastView){lastView=signature;state.allTracks=next.tracks;state.cacheTotal=next.total;trackList();}}}catch(e){if(ticket===epoch)fail(e);}finally{loading=false;if(again){again=false;refresh();}}}
 function listCard(item){const wrap=el('div','home-list-card'),open=el('button','home-list-open');open.type='button';open.append(coverNode(item.cover,'home-cover'),el('strong','',item.title),el('small','',item.owner||(item.type==='album'?'Альбом':'Плейлист')));open.title=item.title;open.onclick=()=>navigate({type:item.type,id:item.id,title:item.title,cover:item.cover,generated:item.generated===true}).catch(fail);wrap.append(open);return wrap;}

 function trackCard(item,section){const wrap=el('div','home-list-card'),button=el('button','home-list-open home-track-open');button.type='button';button.disabled=!playableNow(item);button.setAttribute('aria-label','Слушать '+item.title+' — '+item.artist);button.append(coverNode(item.cover,'home-cover'),el('strong','',item.title),el('small','',item.artist));button.onclick=()=>{const loop=section.items.map((track,index)=>({...track,contextOrder:index})),chosen=loop.find(t=>t.id===item.id);if(chosen)playTrack(chosen,{loop,playContext:{routeKey:routeKey(state.route),cacheState:'complete',source:'recommendations'}}).catch(fail);};wrap.append(button);return wrap;}
 function group(title,items,empty){const section=el('section','home-group');section.append(el('h2','',title));const grid=el('div','home-grid');if(items.length)for(const item of items)grid.append(listCard(item));else grid.append(el('p','muted',empty));section.append(grid);return section;}
 function paintJobs(){const pendingJobs=(data.jobs||[]).filter(j=>!['ready','cancelled'].includes(j.state)),visible=pendingJobs.slice(0,100),alive=new Set(visible.map(j=>j.id)),root=$('download-jobs');jobsPanel.classList.toggle('hidden',state.route.type!=='downloads'||!pendingJobs.length);setText($('download-summary'),'В очереди: '+pendingJobs.length+(pendingJobs.length>100?'. Показаны первые 100.':''));$('downloads-resume').disabled=!pendingJobs.some(j=>['paused','error'].includes(j.state))||!state.online;$('downloads-pause').disabled=!pendingJobs.some(j=>['waiting','queued','running'].includes(j.state));$('downloads-cancel').disabled=!pendingJobs.length;for(const [id,entry] of jobNodes)if(!alive.has(id)){entry.row.remove();jobNodes.delete(id);}visible.forEach((job,index)=>{let entry=jobNodes.get(job.id);if(!entry){entry={row:el('div','download-row'),title:el('strong'),status:el('span','muted'),progress:document.createElement('progress'),buttons:{}};entry.row.append(entry.title,entry.status,entry.progress);for(const [action,label] of [['pause','Пауза'],['resume','Повторить'],['cancel','Отменить']]){const button=el('button','secondary',label);button.onclick=()=>command({action,id:job.id}).catch(fail);entry.buttons[action]=button;entry.row.append(button);}jobNodes.set(job.id,entry);}setText(entry.title,job.title+' — '+job.artist);const labels={waiting:'Ожидает места в очереди',queued:'Ожидает',running:'Скачивается',paused:'Пауза',error:'Ошибка'};setText(entry.status,(labels[job.state]||job.state)+(job.error?' · '+job.error:''));entry.progress.classList.toggle('hidden',job.state!=='running');entry.progress.setAttribute('aria-label','Загрузка '+job.title);if(job.total){entry.progress.max=job.total;entry.progress.value=job.received;}else entry.progress.removeAttribute('value');entry.buttons.pause.classList.toggle('hidden',!['waiting','running','queued'].includes(job.state));entry.buttons.resume.classList.toggle('hidden',!['paused','error'].includes(job.state));setText(entry.buttons.resume,job.state==='paused'?'Продолжить':'Повторить');entry.buttons.cancel.classList.toggle('hidden',!['waiting','running','queued','paused','error'].includes(job.state));if(root.children[index]!==entry.row)root.insertBefore(entry.row,root.children[index]||null);});}
 function paint(){window.WaveRecaps?.sync();const type=state.route.type;setText($('list-sort').querySelector('option[value="reverse"]'),type==='downloads'?'Дата скачивания · старые сверху':'Обратный порядок');setText($('list-sort').querySelector('option[value="original"]'),type==='downloads'?'Дата скачивания · новые сверху':type==='listenHistory'?'Недавно прослушанные':'Порядок VK');likedSort.hidden=type!=='downloads';likedSort.disabled=!data?.likedOrderAvailable;if(type!=='downloads'&&state.sort==='liked'){state.sort='original';$('list-sort').value='original';}const home=type==='home',history=type==='listenHistory';if(home)$('home').setAttribute('aria-current','page');else $('home').removeAttribute('aria-current');document.body.classList.toggle('personal-home',home);document.body.classList.toggle('personal-history',history);document.body.classList.toggle('personal-page',routes.has(type));cards.classList.toggle('hidden',!home);historyTabs.classList.toggle('hidden',!history);if(history){visits.setAttribute('role','tabpanel');visits.setAttribute('aria-labelledby','history-tab-'+historyKind);if(historyKind==='tracks'){$('search-results').setAttribute('role','tabpanel');$('search-results').setAttribute('aria-labelledby','history-tab-tracks');}}else{visits.removeAttribute('role');visits.removeAttribute('aria-labelledby');}visits.classList.toggle('hidden',!history||historyKind==='tracks');document.body.classList.toggle('history-entities',history&&historyKind!=='tracks');document.querySelector('.track-section').classList.toggle('hidden',home||history&&historyKind!=='tracks');for(const button of historyTabs.children){const active=button.id==='history-tab-'+historyKind;button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1;button.setAttribute('aria-controls',button.id==='history-tab-tracks'?'search-results':'recent-visits');}for(const button of nav.children){const active=button.id==='nav-'+type;button.classList.toggle('active',active);if(active)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');}$('library-nav').classList.toggle('active',type==='library');pin.classList.toggle('hidden',!['playlist','album'].includes(type));pin.disabled=!state.ready;if(!data)return;if(JSON.stringify(state.pinnedLists)!==JSON.stringify(data.pins)){state.pinnedLists=data.pins||[];playlists();}window.WaveLibraryView?.receive(data);$('download-concurrency').value=String(data.downloadConcurrency||3);$('auto-download-likes').checked=data.autoDownloadLikes===true;likedSort.disabled=!data.likedOrderAvailable;if(type==='downloads'&&state.sort==='liked'&&!data.likedOrderAvailable){state.sort='original';$('list-sort').value='original';message('Порядок «Мне нравится» ещё не сохранён. Откройте коллекцию при подключении к VK.');}likedSort.title=data.likedOrderAvailable?'':'Сначала откройте «Мне нравится» при подключении к VK';const pinned=data.pins.some(p=>p.id===state.route.id);pin.title=pinned?'Открепить от медиатеки':'Закрепить в медиатеке';pin.setAttribute('aria-label',pin.title);pin.setAttribute('aria-pressed',String(pinned));
  const local=new Set(data.localIds||[]),copies=new Map((data.localCopies||[]).map(copy=>[copy.id,copy]));let availabilityChanged=false;for(const list of [state.allTracks,state.loop,state.current?[state.current]:[]])for(const track of list){const available=local.has(track.id),duration=available?Number(copies.get(track.id)?.duration)||0:0;if(track.local!==available||track.localDuration!==duration)availabilityChanged=true;track.local=available;track.localDuration=duration;}if(availabilityChanged){state.localRevision=(state.localRevision||0)+1;trackList();}
  $('listening-enabled').checked=data.historyEnabled;setText($('download-space'),mib(data.usedBytes)+' / '+mib(data.limitBytes)+' · '+data.directory);if(document.activeElement!==$('download-limit'))$('download-limit').value=String(data.limitBytes/1024**2);
  const signature=JSON.stringify([data.pins,data.recommendations,state.online]);if(home&&signature!==lastHome){lastHome=signature;window.WaveHomeFeed.paint(cards,data,{card:(item,section)=>section.type==='tracks'?trackCard(item,section):listCard(item),retry:()=>command({action:'refresh-recommendations'}).catch(fail)});}

  const recent=JSON.stringify([historyKind,data.visits]);if(history&&recent!==lastVisits){lastVisits=recent;visits.replaceChildren();const rows=data.visits.filter(item=>historyKind==='albums'?item.type==='album':item.type!=='album');if(historyKind!=='tracks'){if(rows.length){const grid=el('div','home-grid');grid.append(...rows.map(listCard));visits.append(grid);}else visits.append(el('p','history-empty',historyKind==='albums'?'Пока нет недавно открытых альбомов.':'Пока нет недавно открытых плейлистов.'));}}
  paintJobs();window.WaveRowActions?.update();
 }
 async function download(ids){if(!ids.length)return;const result=await command({action:'download',ids:[...new Set(ids)]});const r=result.downloadResult;message(r?'Добавлено в очередь: '+r.added+'. Пропущено: '+r.skipped+'.':'Выбор передан в очередь загрузки');}
 function downloadState(id){const copy=data?.localCopies?.find(d=>d.id===id);if(copy)return{state:'ready',downloadId:copy.downloadId};const key=state.allTracks.find(t=>t.id===id)?.key||state.current?.id===id&&state.current.key;const job=(data?.jobs||[]).findLast(j=>!['ready','cancelled'].includes(j.state)&&(j.trackIds?.includes(id)||key&&j.key===key));return job||{state:data?.localIds?.includes(id)?'ready':'none'};}
 function removeCopy(id){const copy=downloadState(id);if(!copy.downloadId)return;const title=state.allTracks.find(t=>t.id===id)?.title||'Песня';ask('Удалить локальную копию?',title+' останется в VK.',()=>command({action:'remove-download',id:copy.downloadId}));}
 $('downloads-resume').onclick=()=>command({action:'resume-all'}).catch(fail);$('downloads-pause').onclick=()=>command({action:'pause-all'}).catch(fail);$('downloads-cancel').onclick=()=>ask('Отменить все загрузки?','Все ожидающие загрузки и частичные файлы будут удалены. Готовые песни сохранятся.',()=>command({action:'cancel-all'}));
 $('download-folder').onclick=()=>storageOperation('folder',async()=>{
  const ticket=epoch;
  const result=await call('personal',{action:'folder',type:routes.has(state.route.type)?state.route.type:'home'});
  if(result.cancelled||result.storageResult?.cancelled){statusText('Перенос отменён.');return;}
  if(ticket!==epoch)return;
  data=result;paint();
  statusText('Перенесено песен: '+result.storageResult.moved+'.'+(result.storageResult.retained?' Старых файлов осталось: '+result.storageResult.retained+'.':''));
 });$('download-limit-save').onclick=()=>command({action:'limit',limitMiB:Number($('download-limit').value)}).catch(fail);$('listening-enabled').onchange=()=>command({action:'history-enabled',enabled:$('listening-enabled').checked}).catch(fail);$('listening-clear').onclick=()=>ask('Очистить недавно прослушанное?','Будет удалена история этого аккаунта на компьютере.',()=>command({action:'history-clear'}));
 $('home').onclick=()=>{$('search').value='';navigate({type:'home'}).catch(fail);};$('home').setAttribute('aria-label','Wave — Главная');$('home').title='Главная';
 window.WavePersonal={listCard,empty:()=>{if(!routes.has(state.route.type)||state.route.type==='home'||!state.ready||state.loading||state.allTracks.length)return false;$('empty-state').classList.remove('hidden');const downloaded=state.route.type==='downloads';setText($('empty-heading'),downloaded?'Пока ничего не скачано':'Пока нет прослушанных песен');setText($('empty-copy'),downloaded?'Нажмите кнопку скачивания в строке песни.':data?.historyEnabled===false?'Сохранение истории выключено.':'Песня появится после 0,5 секунды воспроизведения.');setText($('empty-action'),downloaded?'Открыть «Мне нравится»':'Открыть настройки');$('empty-action').onclick=()=>downloaded?navigate({type:'library'}).catch(fail):(()=>{$('settings-group-library')?.setAttribute('open','');$('settings').click();})();return true;},controls:()=>{},isRoute:type=>routes.has(type),view:async type=>{data=await call('personal',{action:'view',type});paint();return data;},header:()=>{paint();if(!routes.has(state.route.type))return false;heroCover();renderAlbums();setText($('heading'),names[state.route.type]);setText($('eyebrow'),'');setText($('subtitle'),'');setText($('list-heading'),'Песни');playlists();return true;},visit:route=>{if(['playlist','album'].includes(route.type))command({action:'visit',id:route.id}).catch(()=>{});else refresh();},download,downloadState,removeCopy,refresh,reset:()=>{window.WaveRecaps?.reset();epoch++;$('storage-issues').replaceChildren();statusText('');setText($('artwork-space'),'Сетевой кэш обложек');historyKind='tracks';jobNodes.clear();libraryLoaded=false;data=null;state.pinnedLists=[];lastView=lastHome=lastVisits='';cards.replaceChildren();visits.replaceChildren();$('download-jobs').replaceChildren();paint();}};
 api.onPersonalChange?.(()=>{clearTimeout(timer);timer=setTimeout(refresh,40);});routeHeader();if(state.ready)refresh();
})();
