'use strict';
(()=>{
 if(!has('personal'))return;
 const nav=el('button','personal-nav-button','Друзья'),symbol=el('span','collapsed-nav-icon');
 symbol.innerHTML=window.WaveIcons.html('friends');nav.prepend(symbol);
 nav.id='nav-friends';nav.title='Друзья';nav.setAttribute('aria-label','Друзья');
 nav.onclick=()=>{$('search').value='';navigate({type:'friends'}).catch(fail);};
 document.querySelector('.personal-nav').append(nav);
 const tracks=document.querySelector('.track-section');
 const panel=el('section','friend-panel hidden'),tabs=el('div','friend-tabs'),grid=el('div','friend-grid');
 const note=el('p','muted'),more=el('button','secondary hidden','Показать ещё');
 note.setAttribute('role','status');more.id='friend-more';
 tabs.setAttribute('role','group');tabs.setAttribute('aria-label','Музыка друга');
 for(const [kind,label] of [['tracks','Добавленная музыка'],['playlists','Плейлисты']]){
  const button=el('button','secondary',label);button.dataset.kind=kind;
  button.onclick=()=>{if(state.route.kind!==kind)navigate({...state.route,kind}).catch(fail);};
  tabs.append(button);
 }
 panel.append(tabs,note,grid);tracks.before(panel);tracks.after(more);
 let page=null,request=0,newsRevision=0;
 const action=route=>!route.id?'friends':route.kind==='playlists'?'friend-playlists':'friend-tracks';
 function header(){
  const route=state.route,active=route.type==='friends',songs=active&&action(route)==='friend-tracks';
  document.body.classList.toggle('friends-page',active);
  document.body.classList.toggle('friend-songs',songs);
  panel.classList.toggle('hidden',!active);
  more.classList.toggle('hidden',!active||!page?.next||page.key!==routeKey(route));
  if(!active)return false;
  tabs.classList.toggle('hidden',!route.id);
  for(const b of tabs.children)b.setAttribute('aria-pressed',String(route.kind===b.dataset.kind));
  heroCover();renderAlbums();playlists();
  setText($('heading'),route.title||'Друзья');
  setText($('subtitle'),route.id?'':'Выберите друга, чтобы открыть его музыку.');
  setText($('list-heading'),'Добавленная музыка');
  if(!page?.items.length||page.key!==routeKey(route))document.body.classList.remove('friend-songs');
  return true;
 }
 function person(item){
  const button=el('button','friend-item'),pic=coverNode(item.cover,'friend-photo');
  if(!item.cover)pic.textContent=item.title[0].toUpperCase();
  pic.setAttribute('aria-hidden','true');
  button.append(pic,el('span','',item.title));
  button.onclick=()=>navigate({type:'friends',kind:'tracks',id:item.id,title:item.title}).catch(fail);
  return button;
 }
 const hints={closed:'Доступ закрыт настройками VK.',error:'Не удалось загрузить данные VK.',expired:'Откройте список друзей заново.',offline:'Подключитесь к VK и повторите загрузку.'};
 const empty={friends:'Нет друзей с доступной музыкой.','friend-tracks':'У друга пока нет добавленных песен.','friend-playlists':'У друга пока нет плейлистов.'};
 async function view(route,append=false){
  const ticket=++request,key=routeKey(route),kind=action(route),offset=append?page.next:0;
  if(!append){
   page={key,items:[],next:null,partial:false};grid.replaceChildren();
   grid.className=kind==='friends'?'friend-grid':'home-grid';
   more.classList.add('hidden');
  }
  more.disabled=true;setText(note,'Загружаем…');panel.setAttribute('aria-busy','true');
  let result;
  try{result=await call('personal',{action:kind,id:route.id,offset});}catch{result={state:'error'};}
  if(ticket!==request||key!==routeKey(state.route))return {tracks:[]};
  panel.setAttribute('aria-busy','false');note.replaceChildren();more.disabled=false;
  if(hints[result.state]){
   note.textContent=hints[result.state];
   if(result.state!=='closed'){
    const retry=el('button','secondary',result.state==='expired'?'К друзьям':'Повторить');
    retry.onclick=()=>navigate(result.state==='expired'?{type:'friends'}:{...route},true).catch(fail);
    note.append(' ',retry);
   }
   if(result.state==='closed'||result.state==='expired'){page.items=[];grid.replaceChildren();page.next=null;}
  }else{
   const seen=new Set(page.items.map(item=>item.id)),added=[];
   for(const item of result.items||[]){
    if(seen.has(item.id))continue;
    seen.add(item.id);page.items.push(item);
    if(kind!=='friend-tracks')added.push(kind==='friends'?person(item):WavePersonal.listCard(item));
   }
   grid.append(...added);page.next=result.next;
   if(kind==='friends'){
    page.partial||=result.partial===true;
    if(page.partial){
     setText(note,'Не удалось проверить доступ к музыке некоторых друзей.');
     const retry=el('button','secondary','Повторить');
     retry.onclick=()=>navigate({...route},true).catch(fail);
     note.append(' ',retry);
    }else if(!page.items.length)setText(note,page.next?'На этой странице нет друзей с доступной музыкой.':empty[kind]);
   }else if(!page.items.length)setText(note,empty[kind]);
   if(append&&added.length)(added[0].querySelector('button')||added[0]).focus({preventScroll:true});
  }
  header();
  return {tracks:kind==='friend-tracks'?page.items.slice():[],total:result.total};
 }
 more.onclick=async()=>{
  const route=state.route;
  if(route.type!=='friends'||!page?.next)return;
  const result=await view(route,true);
  if(state.route!==route||action(route)!=='friend-tracks')return;
  state.allTracks=result.tracks;trackList();
  if(state.playContext?.routeKey===JSON.stringify(route))updatePlaybackCache({...result,cacheState:'complete'});
 };
 const news=el('section','home-group artist-news'),head=el('div','news-header');
 const info=el('p','muted'),releases=el('div','home-grid'),check=el('button','secondary hidden');
 news.id='artist-news';info.setAttribute('role','status');
 head.append(el('h2','','Новинки исполнителей'),check);news.append(head,info,releases);
 const date=new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'short',year:'numeric'});
 async function loadNews(offset=0){
  const ticket=++newsRevision;
  if(!news.isConnected&&state.route.type==='home'){
   if(window.WaveMix?.homeNode?.isConnected)WaveMix.homeNode.after(news);else $('home-panels').prepend(news);
  }
  check.disabled=true;news.setAttribute('aria-busy','true');
  setText(info,'Проверяем подписки VK…');
  let result;
  try{result=await call('personal',{action:'artist-news',offset});}catch{result={state:'error'};}
  if(ticket!==newsRevision)return;
  check.disabled=false;news.setAttribute('aria-busy','false');
  check.classList.toggle('hidden',!result.next&&result.state!=='error');
  setText(check,result.next?'Проверить ещё':'Повторить');
  check.onclick=()=>loadNews(result.next||0);
  const items=result.items||[];
  setText(info,hints[result.state]||(result.state==='unavailable'?'VK не показал список подписок или релизы.':
   result.partial?'Показана часть данных VK. Проверено исполнителей — '+result.checked+'.':
   items.length?'Последние релизы из доступных подписок VK.':'В доступных подписках пока нет релизов.'));
  releases.replaceChildren(...items.map(item=>{
   const card=WavePersonal.listCard(item);
   const label=item.date?'В VK с '+date.format(item.date):String(item.year);
   card.querySelector('button').append(el('small','release-date',label));
   return card;
  }));
 }
 window.WaveSocial={header,view,news,loadNews,reset(){
  page=null;request++;newsRevision++;grid.replaceChildren();releases.replaceChildren();note.replaceChildren();info.replaceChildren();
 }};
 if(state.ready&&state.route.type==='home'&&state.viewLoaded){$('home-panels').prepend(news);loadNews();}
})();
