'use strict';
const {randomUUID}=require('node:crypto');
const {audioRow,playlistRow,playlistKeyOf}=require('./vk-http.cjs');
const {cover}=require('./navigation-meta.cjs');
const {blockKind}=require('./artist-catalog.cjs');
const list=x=>Array.isArray(x)?x:[];
const error=()=>Error('Не удалось прочитать данные VK. Повторите загрузку.');
const unavailable=e=>e.kind==='access'?'closed':'error';
const actions=new Set(['friends','friend-tracks','friend-playlists','artist-news']);
const batch=5;
const friendsPageSize=20,accessBatch=3;
class SocialCatalog{
 constructor(service){this.service=service;}
 async request(input){
  if(!actions.has(input.action)||Object.keys(input).some(k=>!['action','id','offset'].includes(k)))throw error();
  const {action,id,offset=0}=input;
  if(!Number.isSafeInteger(offset)||offset<0||offset>100000)throw error();
  const p=this.service.provider,net=p.network,root=this.service.root();
  if(!p.online||!net)return{state:'offline',items:[]};
  const epoch=net.accountEpoch;
  if(this.session?.root!==root||this.session.net!==net||this.session.epoch!==epoch){
   this.session={root,net,epoch,people:new Map(),handles:new Map()};
  }
  const session=this.session;
  const check=()=>{
   if(this.session!==session||p.root!==root||p.authTransition||p.network!==net||net.accountEpoch!==epoch)throw Error('Аккаунт изменился. Откройте раздел снова.');
  };
  const call=async(method,params)=>{
   check();
   const data=await net.call(method,params,{priority:action==='artist-news'?'background':'interactive'});
   check();return data;
  };
  try{
   if(action==='artist-news')return await this.news(session,call,check,offset);
   const person=action==='friends'?null:session.people.get(id);
   if(action!=='friends'&&!person)return{state:'expired',items:[]};
   const method=action==='friends'?'friends.get':action==='friend-tracks'?'audio.get':'audio.getPlaylists';
   const count=action==='friends'?friendsPageSize:action==='friend-tracks'?100:50;
   const page=await call(method,{...(person?{owner_id:person.uid}:{fields:'photo_100',order:'hints'}),count,offset});
   if(!Array.isArray(page?.items)||!Number.isSafeInteger(page.count)||page.count<0||page.items.length>count||(!page.items.length&&offset<page.count))throw error();
   const next=offset+page.items.length,items=[];
   if(action==='friends')return await this.accessibleFriends(page,offset,session,call,check);
   if(action==='friend-tracks'){
    const entry={kind:'friend',scope:'body',playlistId:'friend:'+id,items:new Map()};
    const rows=page.items.map((a,i)=>audioRow(a,i+offset)).filter(Boolean);
    net.rememberAudio(page.items);
    p.absorbRows({rows,route:'https://vk.ru/audios'+person.uid},entry);
    items.push(...entry.items.values());
   }else{
    net.rememberPlaylist(page.items);
    for(const [i,raw] of page.items.entries()){
     const item=playlistRow(raw,i+offset);
     if(item)items.push(this.register(item));
    }
   }
   if(!items.length&&page.items.length)throw error();
   return {state:items.length?'ready':'empty',items,next:next<page.count?next:null,total:page.count};
  }catch(e){check();return {state:unavailable(e),items:[]};}
 }
 async accessibleFriends(page,offset,session,call,check){
  const items=[];
  let examined=0,partial=false;
  for(let i=0;i<page.items.length;i+=accessBatch){
   const group=page.items.slice(i,i+accessBatch);
   const verdicts=await Promise.all(group.map(async f=>{
    if(!Number.isSafeInteger(f?.id)||f.id<=0||f.deactivated)return 'closed';
    try{
     const audio=await call('audio.get',{owner_id:f.id,count:1,offset:0});
     if(!Array.isArray(audio?.items)||!Number.isSafeInteger(audio.count)||audio.count<0||
        audio.items.length!==Math.min(audio.count,1))throw error();
     return 'open';
    }catch(e){
     check();
     return e.kind==='access'?'closed':['network','auth','rate','closed'].includes(e.kind)?'interrupted':'unknown';
    }
   }));
   check();
   examined+=group.length;
   for(const [index,f] of group.entries()){
    const verdict=verdicts[index],old=session.handles.get(f?.id);
    if(verdict!=='open'){
     if(old){session.handles.delete(f.id);session.people.delete(old);}
     if(verdict!=='closed')partial=true;
     continue;
    }
    const id=old||randomUUID();
    const name=[f.first_name,f.last_name].filter(x=>typeof x==='string').join(' ').trim().slice(0,200);
    session.handles.set(f.id,id);
    session.people.set(id,{uid:f.id});
    items.push({id,title:name||'Профиль VK',cover:cover(f.photo_100)});
   }
   if(verdicts.includes('interrupted'))break;
  }
  const next=offset+examined;
  return {state:items.length?'ready':'empty',items,next:next<page.count?next:null,partial};
 }
 register(row){
  const p=this.service.provider,key=JSON.stringify(['vk',row.vkId]);
  let id=p.playlistHandles.get(key);
  if(!id){id=randomUUID();p.playlistHandles.set(key,id);}
  const old=p.playlists.get(id),kind=row.kind||old?.kind||'playlist';
  if(!old)p.playlists.set(id,{...row,kind,id,editable:false,route:'https://vk.ru/audio'});
  return {id,title:row.title,owner:row.owner,cover:row.cover,type:kind,generated:row.generated};
 }
 async news(session,call,check,offset){
  if(!session.feed||Date.now()>=session.feed.until){
   session.feed={until:Date.now()+3600000,artists:[],items:new Map(),checked:0,confirmed:0,failed:0};
  }
  const feed=session.feed;
  if(feed.job)return feed.job;
  if(feed.result&&offset!==feed.result.next)return feed.result;
  feed.job=this.readNews(feed,session,call,check).catch(e=>{
   if(session.feed===feed)session.feed=null;
   throw e;
  }).finally(()=>{feed.job=null;});
  return feed.job;
 }
 async readNews(feed,session,read,verify){
  const check=()=>{verify();if(session.feed!==feed)throw error();};
  const call=async(...args)=>{check();const result=await read(...args);check();return result;};
  if(!feed.result){
   const data=await call('catalog.getAudio',{url:'https://vk.ru/audio',need_blocks:1});
   let section=list(data.catalog?.sections).find(s=>/^(моя музыка|my music|my library)$/i.test(s.title));
   if(!section?.blocks?.length&&section?.id)section=(await call('catalog.getSection',{section_id:section.id}));
   else section={...data,section};
   let block=list(section.section?.blocks).find(b=>b.data_type==='links'&&/^(музыканты|исполнители|artists|musicians)$/i.test(b.title));
   if(!Array.isArray(block?.links_ids))return feed.result={state:'unavailable',items:[]};
   const seen=new Set();
   for(let page=0;page<3;page++){
    const links=new Map(list(section.links).map(l=>[l.id,l]));
    for(const key of block.links_ids){
     const link=links.get(key);
     const route=typeof link?.url==='string'&&link.url.match(/^https:\/\/vk\.(?:ru|com)\/artist\/([\w-]{1,128})\/?$/)?.[1];
     if(!route){feed.incomplete=true;continue;}
     if(!seen.has(route)){seen.add(route);feed.artists.push(route);}
    }
    if(!block.next_from)break;
    if(page===2||!block.id){feed.incomplete=true;break;}
    section=await call('catalog.getBlockItems',{block_id:block.id,start_from:block.next_from,count:50});
    block=section.block;
    if(!Array.isArray(block?.links_ids)){feed.incomplete=true;break;}
   }
  }
  // Inspect only the first release blocks. No timers or full discography reads.
  for(const route of feed.artists.slice(feed.checked,feed.checked+batch)){
   try{
    const page=await call('catalog.getAudioArtist',{artist_id:route,url:'https://vk.ru/artist/'+route,need_blocks:1});
    const artist=list(page.artists).find(a=>String(a.id)===route||a.domain===route);
    if(!artist||typeof artist.is_followed!=='boolean'||!artist.id)throw error();
    if(!artist.is_followed)continue;
    feed.confirmed++;
    const ids=new Set();
    for(const section of list(page.catalog?.sections)){
     let title='';
     for(const b of list(section.blocks)){
      title=b.title||b.layout?.title||title;
      if(['albums','singles','releases'].includes(blockKind(title,b.data_type,b)))for(const id of list(b.playlists_ids))ids.add(String(id));
     }
    }
    if(!ids.size)feed.incomplete=true;
    for(const raw of list(page.playlists)){
     if(!ids.has(playlistKeyOf(raw))||!list(raw.main_artists).some(a=>String(a.id)===String(artist.id)))continue;
     const item=playlistRow(raw,0);
     if(!item)continue;
     const created=Number(raw.create_time)*1000;
     const date=Number.isFinite(created)&&created>0&&created<=Date.now()?created:null;
     if(!date&&(!Number.isInteger(raw.year)||raw.year<1000||raw.year>9999))continue;
     session.net.rememberPlaylist([raw]);
     feed.items.set(item.vkId,{...this.register({...item,kind:'album'}),date,year:raw.year});
    }
   }catch(e){check();feed.failed++;}finally{feed.checked++;}
  }
  const next=feed.checked<feed.artists.length?feed.checked:null;
  const rank=item=>item.date||Date.UTC(item.year,0);
  const items=[...feed.items.values()].sort((a,b)=>rank(b)-rank(a)).slice(0,10);
  if(feed.failed)feed.until=Math.min(feed.until,Date.now()+60000);
  if(feed.failed&&!items.length&&!next)session.feed=null;
  return feed.result={state:items.length?'ready':feed.failed?'error':feed.incomplete?'unavailable':'empty',
   next,items,checked:feed.checked,confirmed:feed.confirmed,partial:!!(feed.failed||feed.incomplete||next)};
 }
}
module.exports={SocialCatalog,actions};
