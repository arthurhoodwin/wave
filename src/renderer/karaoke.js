'use strict';
(()=>{
 if(!has('desktop'))return;
 const settings=$('settings-dialog');
 const section=el('section','karaoke-settings');
 section.innerHTML='<h3>Проба караоке</h3><p class="muted">Стерео WAV, PCM 16 бит, до 24 МиБ. Wave ослабляет голос в центре записи.</p><div><button type="button" data-action="start">Выбрать WAV…</button> <button type="button" data-action="cancel" hidden>Отменить</button> <button type="button" data-action="preview" hidden>Послушать</button> <button type="button" data-action="save" hidden>Сохранить WAV…</button></div><p role="status" class="muted"></p><progress aria-label="Подготовка инструментала" max="100" hidden></progress>';
 settings.querySelector('.modal-card').append(section);
 const button=name=>section.querySelector('[data-action="'+name+'"]');
 const start=button('start'),cancel=button('cancel'),preview=button('preview'),save=button('save');
 const status=section.querySelector('[role=status]'),progress=section.querySelector('progress');
 const stage=el('div','karaoke-stage'),mode=el('button','secondary','Включить оригинал');
 const line=el('strong','karaoke-line'),upcoming=el('p','muted'),position=el('input'),time=el('output');
 const lyrics=el('input'),choose=el('button','secondary','Открыть текст LRC…');
 position.type='range';position.min=0;position.max=1;position.step=.05;position.value=0;
 position.setAttribute('aria-label','Позиция в караоке');
 lyrics.type='file';lyrics.accept='.lrc';lyrics.hidden=true;
 mode.type=choose.type='button';mode.disabled=position.disabled=true;
 const bar=el('div','karaoke-controls');bar.append(mode,choose,lyrics,time);
 stage.append(line,upcoming,position,bar);stage.hidden=true;section.append(stage);
 let lines=[],fileRevision=0;
 function sync(){
  const audio=previewing?.active?.audio,at=audio?.currentTime||0;
  position.max=audio?.duration||1;position.value=at;
  setText(time,format(at)+' / '+format(audio?.duration||0));
  const index=WaveLyricsTiming.current(lines,at);
  setText(line,index<0?'':lines[index].text);
  setText(upcoming,lines.length?(index>=0?lines[index+1]?.text:lines.find(row=>row.time>at)?.text)||'':'Для подсветки строк выберите файл LRC с временными метками.');
 }
 position.oninput=()=>{if(previewing?.active){previewing.active.audio.currentTime=Number(position.value);sync();}};
 choose.onclick=()=>lyrics.click();
 lyrics.onchange=async()=>{
  const file=lyrics.files?.[0],ticket=++fileRevision;lyrics.value='';
  if(!file)return;
  try{
   if(file.size>512000||!file.name.toLowerCase().endsWith('.lrc'))throw Error();
   const parsed=WaveLyricsTiming.parse(await file.text());
   if(ticket!==fileRevision)return;
   if(!parsed.length)throw Error();
   lines=parsed;sync();
  }catch{if(ticket===fileRevision){lines=[];sync();setText(upcoming,'Выберите LRC с временными метками до 500 КБ.');}}
 };
 const request=method=>call('desktop','karaoke-'+method);
 const error=e=>setText(status,e?.message||'Не удалось подготовить запись');
 let timer,previewing;
 function stop(){
  const old=previewing;previewing=null;preview.textContent='Послушать';
  if(!old)return;
  for(const track of old.tracks){
   track.audio.pause();track.disconnect?.();URL.revokeObjectURL(track.url);
  }
  mode.disabled=position.disabled=true;setText(mode,'Включить оригинал');sync();
 }
 function render(job){
  clearTimeout(timer);
  const running=job.phase==='running',ready=job.phase==='ready';
  start.disabled=running||job.phase==='choosing';cancel.hidden=!running;
  stage.hidden=preview.hidden=save.hidden=!ready;progress.hidden=!running;progress.value=job.progress||0;
  const titles={running:'Готовим инструментал…',ready:job.name+' · Готово',cancelled:'Подготовка отменена',error:job.error};
  setText(status,titles[job.phase]||'');
  if(running)timer=setTimeout(()=>request('status').then(render).catch(error),180);
 }
 start.onclick=async()=>{stop();fileRevision++;lines=[];stage.hidden=true;sync();start.disabled=true;try{render(await request('start'));}catch(e){start.disabled=false;error(e);}};
 cancel.onclick=()=>request('cancel').then(render).catch(error);
 save.onclick=()=>request('save').then(result=>{if(result.saved)setText(status,'Инструментал сохранён');}).catch(error);
 async function startVersion(playing,index){
  const next=playing.tracks[index],old=playing.active;
  mode.disabled=true;
  if(!next.disconnect){
   const disconnect=await waveAudio.attach(next.audio);
   if(previewing!==playing){disconnect();return;}
   next.disconnect=disconnect;
  }
  old?.audio.pause();
  next.audio.currentTime=old?.audio.currentTime||0;
  playing.active=next;next.audio.volume=state.volume;
  await next.audio.play();
  if(previewing!==playing)return;
  mode.disabled=position.disabled=false;
  setText(mode,index?'Включить инструментал':'Включить оригинал');sync();
 }
 mode.onclick=async()=>{
  const playing=previewing;
  if(!playing?.active||mode.disabled)return;
  try{await startVersion(playing,playing.active===playing.tracks[0]?1:0);}
  catch(e){if(previewing===playing){stop();error(e);}}
 };
 preview.onclick=async()=>{
  if(previewing){stop();return;}
  if(state.playing){try{await call('pause');}catch(e){error(e);return;}}
  if(previewing||!settings.open)return;
  const playing={tracks:[]};previewing=playing;preview.textContent='Остановить';
  try{
   const {bytes,original}=await request('preview');
   if(previewing!==playing)return;
   await Promise.all([bytes,original].map(data=>new Promise((resolve,reject)=>{
    const url=URL.createObjectURL(new Blob([data],{type:'audio/wav'}));
    const audio=new Audio();playing.tracks.push({audio,url});
    audio.onloadedmetadata=resolve;audio.onerror=()=>reject(Error('Не удалось открыть WAV. Выберите другую запись.'));
    audio.onended=()=>{if(previewing===playing&&playing.active?.audio===audio)stop();};
    audio.ontimeupdate=()=>{if(playing.active?.audio===audio&&previewing===playing)sync();};
    audio.preload='auto';audio.src=url;
   })));
   if(previewing===playing)await startVersion(playing,0);
  }catch(e){if(previewing===playing){stop();error(e);}}
 };
 api.onPlayerState?.(player=>{if(player.playing)stop();});
 settings.addEventListener('close',stop);
})();
