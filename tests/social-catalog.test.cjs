'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {VkProvider}=require('../src/main/provider.cjs');
const {VkHttpClient}=require('../src/main/vk-http.cjs');
const {SocialCatalog}=require('../src/main/social-catalog.cjs');
const song={id:1,owner_id:23,title:'Песня',artist:'Автор',duration:120,url:'private',access_key:'private'};
const album={id:3,owner_id:-2,title:'Альбом',type:1,year:2026,main_artists:[{name:'Автор',id:'777'}],access_key:'private'};
function fixture(t,call){
 const network=new VkHttpClient({fetch:()=>assert.fail()});
 network.call=call;
 const p=new VkProvider({}, {},{network});p.root='/audios123';p.online=true;
 const catalog=new SocialCatalog({provider:p,root:()=>p.root});
 t.after(async()=>{network.close();await p.cache.close();});
 return {p,request:input=>catalog.request(input)};
}
test('friends use session handles, page offsets, regular player and playlist references without exposing VK keys',async t=>{
 const calls=[];
 const {p,request}=fixture(t,async(m,params,o)=>{
  calls.push(m);assert(!o.write);
  if(m==='friends.get')return {count:5,items:[{id:23,first_name:'Аня',last_name:'А'}]};
  assert.equal(params.owner_id,23);
  if(m==='audio.get'){
   if(params.count===1){assert.equal(params.offset,0);return {count:101,items:[song]};}
   assert.equal(params.offset,100);return {count:101,items:[song]};
  }
  if(m==='audio.getPlaylists')return {count:1,items:[album]};
  assert.fail(m);
 });
 const friends=await request({action:'friends'});
 assert.equal(friends.next,1);const id=friends.items[0].id;
 assert.equal((await request({action:'friend-tracks',id:'23'})).state,'expired');
 const tracks=await request({action:'friend-tracks',id,offset:100});
 const playlists=await request({action:'friend-playlists',id});
 assert.deepEqual(calls,['friends.get','audio.get','audio.get','audio.getPlaylists']);
 assert.equal(tracks.next,null);
 assert.equal(p.tracks.get(tracks.items[0].id).key,'23_1');
 assert.equal(p.playlists.get(playlists.items[0].id).vkId,'-2_3');
 assert(!JSON.stringify([tracks,playlists,friends]).includes('private'));
 p.root='/audios456';
 assert.equal((await request({action:'friend-playlists',id})).state,'expired');
});
test('friends distinguish privacy, empty, unavailable, malformed and stale account responses',async t=>{
 let run=()=>({count:0,items:[]});
 const {request,p}=fixture(t,async m=>m==='friends.get'?{items:[{id:17}],count:1}:run());
 const {id}=(await request({action:'friends'})).items[0],input={action:'friend-tracks',id};
 for(const [state,fn] of [['closed',()=>{throw Object.assign(Error(),{kind:'access'});}],['empty',()=>({count:0,items:[]})],['error',()=>({count:2,items:[]})],['error',()=>{throw Error('timeout');}]]){
  run=fn;assert.equal((await request(input)).state,state);
 }
 await assert.rejects(request({...input,owner_id:123}));
 await assert.rejects(request({...input,offset:-1}));
 run=()=>{p.network.accountEpoch++;return {items:[song],count:1};};
 await assert.rejects(request(input),/Аккаунт/);assert.equal(p.tracks.size,0);
});
test('friends are shown only after a successful access check and pagination follows the raw VK list',async t=>{
 const read=[];
 const {p,request}=fixture(t,async(m,params)=>{
  if(m==='friends.get')return params.offset===0?{count:7,items:[
   {id:11,first_name:'Закрытый'},{id:12,first_name:'Удалённый',deactivated:'deleted'},
   {id:13,first_name:'Открытый'},{id:14,first_name:'Пустой'},
   {id:15,first_name:'Ошибка'},{id:16,first_name:'Неполный'}
  ]}:{count:7,items:[{id:17,first_name:'Дальше'}]};
  assert.equal(m,'audio.get');assert.equal(params.count,1);read.push(params.owner_id);
  if(params.owner_id===11)throw Object.assign(Error(),{kind:'access'});
  if(params.owner_id===15)throw Error('timeout');
  if(params.owner_id===16)return {count:3,items:[]};
  if(params.owner_id===14)return {count:0,items:[]};
  return {count:1,items:[song]};
 });
 const first=await request({action:'friends'});
 assert.deepEqual(first.items.map(f=>f.title),['Открытый','Пустой']);
 assert.equal(first.next,6);assert.equal(first.partial,true);
 assert(!read.includes(12));assert.equal(p.tracks.size,0);
 const last=await request({action:'friends',offset:first.next});
 assert.deepEqual(last.items.map(f=>f.title),['Дальше']);assert.equal(last.next,null);
});
test('pages of closed friends are empty rather than errors and prior access is revoked on refresh',async t=>{
 let locked=false;
 const {request}=fixture(t,async(m,params)=>{
  if(m==='friends.get')return {count:2,items:[{id:1}]};
  if(locked)throw Object.assign(Error(),{kind:'access'});
  return {count:0,items:[]};
 });
 const {id}=(await request({action:'friends'})).items[0];
 locked=true;
 const result=await request({action:'friends'});
 assert.equal(result.state,'empty');assert.deepEqual(result.items,[]);assert.equal(result.next,1);
 assert.equal(result.partial,false);
 assert.equal((await request({action:'friend-tracks',id})).state,'expired');
});
test('artist news verifies subscriptions, omits guests, deduplicates albums, caches and bounds artist reads',async t=>{
 const links=Array.from({length:7},(_,i)=>({id:String(i),url:'https://vk.ru/artist/a'+i}));
 let reads=0;
 const {request}=fixture(t,async(m,params)=>{
  if(m==='catalog.getAudio')return {catalog:{sections:[{title:'Моя музыка',id:'mine'}]}};
  if(m==='catalog.getSection')return {links,section:{blocks:[{title:'Музыканты',data_type:'links',links_ids:links.map(l=>l.id)}]}};
  assert.equal(m,'catalog.getAudioArtist');reads++;
  const followed=params.artist_id!=='a0';
  return {artists:[{id:'777',domain:params.artist_id,is_followed:followed}],playlists:[{...album,id:followed?3:2},{...album,id:4,main_artists:[{id:'8'}]}],
   catalog:{sections:[{blocks:[{title:'Релизы',data_type:'music_playlists',playlists_ids:['-2_3','-2_4','-2_2']}]}]}};
 });
 const query={action:'artist-news'},[first,again]=await Promise.all([request(query),request(query)]);
 assert.deepEqual(first,again);assert.equal(first.next,5);assert.equal(first.items.length,1);assert.equal(first.confirmed,4);
 assert.equal((await request(query)).items.length,1);assert.equal(reads,5);
 const last=await request({...query,offset:first.next});
 assert.equal(reads,7);assert.equal(last.next,null);assert.equal(last.items.length,1);assert.equal(last.confirmed,6);
 assert.equal(last.items[0].id,first.items[0].id);
});
test('missing subscription source is distinct from an empty collection',async t=>{
 const {request}=fixture(t,async()=>({catalog:{sections:[]}}));
 assert.equal((await request({action:'artist-news'})).state,'unavailable');
});
