'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {request}=require('../src/main/artist-exclusions.cjs');
const {PersonalLibrary}=require('../src/main/personal-library.cjs');
const {excludes}=require('../src/renderer/artist-rules.js');
const {rendererFixture}=require('./helpers/renderer.cjs');
const {MixSession}=require('../src/main/mix-session.cjs');
const {VkProvider}=require('../src/main/provider.cjs');
const {audioRow}=require('../src/main/vk-http.cjs');
const song=audioRow({id:1,owner_id:5,duration:20,title:'A',main_artists:[{id:'12',name:'A'}],featured_artists:[{id:'777',name:'B'}]},0);
test('artist exclusion needs a canonical ID including for a guest',()=>{
 const ids=new Set(['777']);
 assert(excludes(song,ids));
 for(const route of [undefined,'https://vk.ru/artist/B','https://vk.ru/artist/7777','https://vk.ru/audio?performer=1&q=777']){
  assert(!excludes({artists:[{name:'B',route}]},ids));
 }
});
test('local rules persist per account, reject unknown artists, roll back on save error and support undo',async t=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'wave-artist-'));
 t.after(()=>fs.rm(directory,{force:true,recursive:true}));
 const library=()=>new PersonalLibrary({directory,encrypt:x=>Buffer.from(x),decrypt:x=>x.toString()});
 let root='/audios1';
 const service={root:()=>root,library:library(),provider:{confirmedArtists:new Map([['777',{root,title:'B'}]])}};
 const change={action:'artist-exclusion',enabled:true,id:'777'},get=()=>request(service,root,{action:'artist-exclusions'});
 await assert.rejects(request(service,root,{...change,id:'78'}));
 await request(service,root,change);service.library=library();
 assert.deepEqual((await get()).items,[{id:'777',title:'B'}]);
 root='/audios2';assert.deepEqual((await get()).items,[]);await assert.rejects(request(service,root,change));
 root='/audios1';service.library.save=async()=>{throw Error('disk');};
 await assert.rejects(request(service,root,{...change,enabled:false}));assert.equal((await get()).items.length,1);
 service.library=library();await request(service,root,{...change,enabled:false});assert.deepEqual((await get()).items,[]);
});
test('Mix stops after three blocked batches without writing feedback',async t=>{
 let reads=0;
 const p=new VkProvider({}, {},{network:{mixAudios:async()=>{reads++;return{rows:[song]};}}});
 p.root='/audios1';p.online=true;p.excludedArtists=async()=>new Set(['777']);
 const mix=new MixSession(p);t.after(()=>p.cache.close());
 const result=await mix.command({action:'open'});
 assert.equal(reads,3);assert.equal(result.partial,false);assert.equal(result.filtered,true);assert.equal(result.tracks.length,0);
});
test('next, shuffle, repeat and list start skip exclusions, explicit selections still play',async()=>{
 const {run,context,calls}=rendererFixture();
 context.window.WaveExclusions={render(){},blocked:t=>t?.id==='b'};
 run("state.ready=state.online=true;state.shuffle=true;state.tracks=state.allTracks=['a','b','c'].map((id,contextOrder)=>({id,contextOrder,title:id,duration:15,available:true}));state.loop=state.allTracks;state.current=state.loop[0]");
 await run('next(true)');assert.equal(calls.at(-1)[1],'c');
 await run('playSelection(1)');assert.equal(calls.at(-1)[1],'b');
 await run("state.repeat='one';state.loop=[state.current];next(true)");
 assert.equal(calls.length,2);
 await run("state.tracks=state.allTracks=state.allTracks.slice(1);playListStart()");
 assert.equal(calls.at(-1)[1],'c');
});

test('64-bit artist IDs stay distinct across the VK response, routes and rule lookup',async()=>{
 const api=new (require('../src/main/vk-http.cjs').VkHttpClient)({fetch:async()=>new Response('{"main_artists":[{"id":3564240823786012643,"name":"A"}],"id":1,"owner_id":2,"title":"Test","duration":12}')});
 const row=audioRow(await api.json('https://vk.ru/',{}),0);
 assert(excludes(row,new Set(['3564240823786012643'])));
 assert(!excludes(row,new Set(['3564240823786012644'])));
 api.close();
});
