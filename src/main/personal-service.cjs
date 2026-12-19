'use strict';
const {randomUUID}=require('node:crypto'),path=require('node:path');const {trackData,playlistData}=require('./personal-library.cjs');
const {SocialCatalog,actions:socialActions}=require('./social-catalog.cjs');
class PersonalService{
 constructor({library,downloads,provider,chooseFolder,artworkCache,playlistCovers,recaps,moments,canInvite,playingLocal}){Object.assign(this,{library,downloads,provider,chooseFolder,artworkCache,playlistCovers,recaps,moments,canInvite});this.storage=new (require('./downloads/storage-maintenance.cjs').StorageMaintenance)(downloads,{playingLocal});this.serial=Promise.resolve();
 this.social=new SocialCatalog(this);
 provider.clearSocial=()=>{this.social.session=null;};
 provider.invalidateArtistNews=()=>{if(this.social.session)this.social.session.feed=null;};
 provider.excludedArtists=async root=>new Set(((await library.account(root)).data.artistExclusions||[]).map(item=>item.id));
 }
 root(){const root=this.provider.root;if(!root||this.provider.authTransition)throw Error('Войдите в свой аккаунт VK');return root;}
 track(track,root,index){const clean=trackData(track);if(!clean)return null;let known=index?index.get(clean.key):[...this.provider.tracks.values()].find(t=>t.key===clean.key);if(!known){known={...clean,id:randomUUID(),route:'https://vk.ru'+root+'?section=all',scope:'body',index:0,time:String(Math.floor(clean.duration/60))+':'+String(Math.floor(clean.duration%60)).padStart(2,'0')};this.provider.tracks.set(known.id,known);index?.set(clean.key,known);}if(clean.albumTitleConfirmed&&!known.albumTitleConfirmed){known.albumTitle=clean.albumTitle;known.albumId=clean.albumId;known.albumTitleConfirmed=true;}const copy=this.currentCopies?.get(clean.key),offlineCover=copy?.artwork&&this.downloads.artwork?.url(root,copy);const remoteCover=require('./navigation-meta.cjs').cover(known.cover)||clean.cover,selectedCover=this.provider.online?remoteCover||offlineCover:offlineCover||remoteCover;if(selectedCover)known.cover=selectedCover;return{id:known.id,...clean,...(known.albumTitleConfirmed?{albumId:known.albumId,albumTitle:known.albumTitle,albumTitleConfirmed:true}:{}),...(selectedCover?{cover:selectedCover}:{}),...(typeof known.owned==='boolean'?{owned:known.owned}:{})};}
 playlist(item,root){let known=[...this.provider.playlists.values()].find(p=>p.vkId===item.vkId);if(!known){const id=randomUUID();known={...item,id,index:0,route:'https://vk.ru'+root+'?section=all'};this.provider.playlists.set(id,known);this.provider.playlistHandles.set(JSON.stringify(['vk',item.vkId]),id);}if(known.title&&(Number.isFinite(item.at)||known.albumTitleConfirmed&&require('./album-metadata.cjs').provisional(item.title)))item={...item,title:known.title,cover:known.cover||item.cover};Object.assign(known,item);return{id:known.id,title:known.title,owner:known.owner,cover:known.cover,type:known.kind,generated:known.generated===true};}
 async recommendations(root,load){
  const key=root+':'+this.provider.network?.accountEpoch;
  if(!this.feed||this.feed.key!==key)this.feed={key,until:0,result:{state:'unavailable',sections:[]}};
  const entry=this.feed,valid=()=>this.feed===entry&&this.provider.root===root;
  if(load&&this.provider.online&&this.provider.network?.homeFeed&&Date.now()>=entry.until&&!entry.pending){
   const before=entry.result;if(!before.sections.length)entry.result={state:'loading',sections:[]};const fresh=entry.fresh===true;entry.fresh=false;entry.activeFresh=fresh;
   entry.pending=Promise.resolve().then(()=>this.provider.network.homeFeed({fresh})).then(result=>{
    if(!valid())return;
    const sections=result.sections.map(section=>({...section,items:section.items.map(item=>section.type==='tracks'?{...this.track(item,root),local:this.currentCopies?.has(item.key)===true}:this.playlist({...item,kind:item.kind||'playlist'},root))}));
    const failed=new Set(result.failedSectionIds||[]);
    if(result.partial)for(const old of before.sections){const current=sections.find(s=>s.id===old.id);if(!failed.size||failed.has(old.id)){if(!current)sections.push(old);else{const seen=new Set(current.items.map(i=>i.id));current.items.push(...old.items.filter(i=>!seen.has(i.id)));}}}
    entry.result={...result,state:sections.length?'ready':result.state,sections};entry.until=Date.now()+(sections.length?300000:15000);
   }).catch(error=>{
    if(!valid())return;entry.result=before.sections.length?{...before,state:'ready',partial:true,stale:true}:{state:'unavailable',reason:error.kind==='auth'?'auth':error.kind==='protocol'?'schema':'network',sections:[]};entry.until=Date.now()+15000;
   }).finally(()=>{entry.pending=null;if(valid())this.library.changed(root);});
  }
  return{...entry.result,refreshing:!!entry.pending};
 }
 async view(root,type){await this.downloads.restore?.(root);const account=await this.library.account(root);if(root!==this.root())throw Error('Аккаунт изменился');await this.downloads.artwork?.start();const data=account.data,likedRanks=new Map((account.data.likedOrder?.keys||[]).map((key,index)=>[key,index]));this.currentCopies=new Map(data.downloads.map(d=>[d.track.key,d]));if(this.provider.ownershipAliases?.root===root)for(const [source,target] of this.provider.ownershipAliases.keys){const copy=this.currentCopies.get(source);if(copy)this.currentCopies.set(target,copy);}for(const [alias,key] of Object.entries(data.downloadAliases||{})){const copy=this.currentCopies.get(key);if(copy)this.currentCopies.set(alias,copy);}const index=new Map([...this.provider.tracks.values()].map(t=>[t.key,t])),local=new Set(this.currentCopies.keys()),tracks=(type==='downloads'?data.downloads.slice().sort((a,b)=>b.at-a.at).map(d=>({track:d.track,at:d.at,downloadId:d.id,bytes:d.bytes})):data.history).map(item=>({...this.track(item.track,root,index),listenedAt:item.at,local:local.has(item.track.key),downloadId:item.downloadId,bytes:item.bytes,likedRank:likedRanks.get(item.track.key)??-1}));for(const d of data.downloads)this.track(d.track,root,index);const copies=new Map([...this.currentCopies].map(([key,d])=>[key,d.id])),known=[...this.provider.tracks.values()],localIds=known.filter(t=>local.has(t.key)).map(t=>t.id),localCopies=known.filter(t=>local.has(t.key)).map(t=>({id:t.id,downloadId:copies.get(t.key),duration:this.currentCopies.get(t.key)?.track.duration}));const idsByKey=new Map();for(const t of known){if(!idsByKey.has(t.key))idsByKey.set(t.key,[]);idsByKey.get(t.key).push(t.id);}const cards=items=>items.map(item=>this.playlist(item,root));const result={localIds,localCopies,downloadConcurrency:data.downloadConcurrency,autoDownloadLikes:data.autoDownloadLikes,likedOrderAvailable:!!data.likedOrder,libraryView:data.libraryView,recommendations:await this.recommendations(root,type==='home'),tracks:type==='home'?[]:tracks,total:type==='home'?0:tracks.length,partial:false,cacheState:'complete',historyEnabled:data.historyEnabled,pins:cards(data.pins),visits:cards(data.visits),jobs:this.downloads.public(root).map(job=>({...job,trackIds:[...new Set([...(idsByKey.get(job.key)||[]),...Object.entries(data.downloadAliases||{}).filter(([,key])=>key===job.key).flatMap(([alias])=>idsByKey.get(alias)||[])])]})),downloadCount:data.downloads.length,usedBytes:data.downloads.reduce((sum,d)=>sum+((d.storageBytes||d.bytes)+(d.lyrics?.bytes||0)),0)+(await this.downloads.partialBytes?.(root)||0),limitBytes:data.limitBytes,directory:data.directory||this.downloads.defaultDirectory,revision:this.library.revision};if(root!==this.root())throw Error('Аккаунт изменился');return result;}
 async request(command){if(!command||typeof command!=='object'||Array.isArray(command)||Object.keys(command).some(k=>!['action','type','id','ids','enabled','limitMiB','sort','density','concurrency','image','month','time','label','momentId'].includes(k)))throw Error('Некорректная команда личной медиатеки');const root=this.root();switch(command.action){
 case'artist-exclusions':case'artist-exclusion':return require('./artist-exclusions.cjs').request(this,root,command);
 case'moments':case'moment-save':case'moment-rename':case'moment-remove':{
  if(typeof command.id!=='string'||command.id.length>512)throw Error('Откройте песню снова.');
  const track=this.provider.tracks.get(command.id);
  const checkAccount=()=>{if(root!==this.root())throw Error('Аккаунт изменился');};
  return this.moments.request(root,track?.key,command,checkAccount);
 }
 case'recap-archive':return this.recaps.archive(root);
 case'recap-report':return this.recaps.view(root,command.month);
 case'recap-invitation':return this.canInvite()?this.recaps.invitation(root):{month:null};
 case'recap-clear':await this.recaps.clear(root);return {cleared:true};
 case'playlist-cover-thumbnails':return this.playlistCovers.thumbnails(root);
 case'playlist-cover':return this.playlistCovers.read(root,command.id);
 case'save-playlist-cover':return this.playlistCovers.save(root,command.id,command.image);
 case'view':if(!['home','listenHistory','downloads'].includes(command.type))throw Error('Некорректный раздел');return this.view(root,command.type);case'visit':{const item=this.provider.playlists.get(command.id);if(item)await this.library.visit(root,{...item,kind:item.kind==='album'?'album':'playlist'});break;}case'pin':{const item=this.provider.playlists.get(command.id);if(this.provider.removedPlaylists?.root===root&&this.provider.removedPlaylists.keys.has(item?.vkId))throw Error('Список уже убран из медиатеки. Обновите её.');await this.library.pin(root,{...item,kind:item?.kind==='album'?'album':'playlist'});break;}case'history-enabled':case'history-clear':await this.library.history(root,command);if(command.action==='history-enabled')await this.recaps?.trackingChanged(root,command.enabled);break;
 case'refresh-recommendations':{if(!this.provider.online)throw Error('Подключитесь к сети, чтобы загрузить подборки VK');if(!this.provider.network?.homeFeed)throw Error('Подборки VK недоступны в этом режиме');if(this.feed&&!(this.feed.pending&&this.feed.activeFresh))this.feed={key:this.feed.key,until:0,result:this.feed.result,fresh:true};return this.view(root,'home');}
 case'download':{if(!Array.isArray(command.ids)||command.ids.length>5000||command.ids.some(id=>typeof id!=='string'))throw Error('Выберите до 5000 песен');if(!this.provider.online)throw Error('Подключитесь к VK для скачивания');const tracks=command.ids.map(id=>this.provider.tracks.get(id));if(tracks.some(t=>!t))throw Error('Откройте список песен снова');const report=await this.downloads.add(root,tracks);return{...await this.view(root,['home','listenHistory','downloads'].includes(command.type)?command.type:'home'),downloadResult:{requested:tracks.length,added:report.added,skipped:report.skipped}};}
 case'pause-all':case'resume-all':case'cancel-all':if(command.action==='resume-all'&&!this.provider.online)throw Error('Подключитесь к VK, чтобы продолжить загрузки');await this.downloads.controlAll(root,command.action.split('-')[0]);break;
 case'pause':case'resume':case'cancel':if(command.action==='resume'&&!this.provider.online)throw Error('Подключитесь к VK, чтобы продолжить загрузку');await this.downloads.control(root,command.id,command.action);break;
 case'remove-download':await this.downloads.remove(root,command.id);break;
 case'folder':{
  const folder=await this.chooseFolder();
  if(root!==this.root())throw Error('Аккаунт изменился');
  if(!folder)return {cancelled:true};
  if(!path.isAbsolute(folder))throw Error('Выберите папку');
  const result=await this.storage.move(root,folder);
  return {...await this.view(root,command.type||'home'),storageResult:result};
 }
 case'storage-check':return this.storage.inspect(root);
 case'storage-tags':return this.storage.tag(root);
 case'artwork-size':return this.artworkCache.diskUsage(root);
 case'artwork-clean':return this.artworkCache.diskUsage(root,{clean:true});
 case'repair-download':{
  if(!this.provider.online)throw Error('Подключитесь к VK для восстановления песни');
  const account=await this.library.account(root);
  const record=account.data.downloads.find(item=>item.id===command.id);
  if(!record)throw Error('Локальная копия не найдена');
  return this.downloads.add(root,[record.track],{replaceId:record.id});
 }
 case'library-view':{if(!['original','title','owner','reverse'].includes(command.sort)||!['comfortable','compact'].includes(command.density))throw Error('Некорректный вид медиатеки');const account=await this.library.account(root);account.data.libraryView={sort:command.sort,density:command.density};await this.library.save(account);break;}
 case'download-settings':{const account=await this.library.account(root),previous={downloadConcurrency:account.data.downloadConcurrency,autoDownloadLikes:account.data.autoDownloadLikes};if(command.concurrency!==undefined){if(![1,2,3].includes(command.concurrency))throw Error('Выберите от1 до3 загрузок');account.data.downloadConcurrency=command.concurrency;}if(command.enabled!==undefined){if(typeof command.enabled!=='boolean')throw Error('Некорректная настройка');account.data.autoDownloadLikes=command.enabled;}try{await this.library.save(account);}catch(e){Object.assign(account.data,previous);throw e;}this.downloads.pump();break;}
 case'limit':{if(!Number.isInteger(command.limitMiB)||command.limitMiB<100||command.limitMiB>102400)throw Error('Лимит должен быть от 100 до 102400 МиБ');const account=await this.library.account(root);account.data.limitBytes=command.limitMiB*1024**2;await this.library.save(account);break;}
 default:throw Error('Недопустимое действие');}if(root!==this.root())throw Error('Аккаунт изменился');return this.view(root,['home','listenHistory','downloads'].includes(command.type)?command.type:'home');}
 handle(command){
 if(socialActions.has(command?.action))return this.social.request(command);
 if(command && Object.keys(command).every(key=>key==='action')){
  if(command.action==='storage-status'){this.root();return {progress:this.storage.status||null};}
  if(command.action==='storage-cancel'){this.root();this.storage.cancel();return {cancelRequested:true};}
 }
 const task=this.serial.then(()=>this.request(command));this.serial=task.catch(()=>{});return task;}
}
module.exports={PersonalService};
