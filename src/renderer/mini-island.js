'use strict';
(()=>{
 const body=document.body,shell=document.querySelector('.island-shell');
 const compact=document.getElementById('island-compact'),panel=document.getElementById('island-panel');
 const button=document.getElementById('island-shortcut'),hide=document.getElementById('hide');
 const track=document.getElementById('island-track'),art=document.getElementById('island-art');
 const hint=document.getElementById('island-key-hint'),hideHint=document.getElementById('island-hide-hint');
 const source=document.getElementById('art'),logo=art.firstElementChild;
 let cover,coverUrl,armed,desired=false,revision=0,settling=null,anchorKey,moveFocus=false,compactViewport,compactReveal;
 const canvas=document.createElement('canvas');
 canvas.width=canvas.height=32;
 const pixels=canvas.getContext('2d',{willReadFrequently:true});

 function tint(image){
  if(!pixels||!image?.naturalWidth)return;
  try{
   canvas.width=32;
   pixels.drawImage(image,0,0,32,32);
   const color=window.WaveCoverColor.dominant(pixels.getImageData(0,0,32,32).data);
   if(color)shell.style.setProperty('--island-tint',color.map(channel=>Math.round(channel*.43+8)).join(' '));
  }catch{
   // A remote fallback may not allow canvas reads. The neutral background remains available.
  }
 }

 function syncCover(){
  const image=source.querySelector('img');
  if(image===cover&&image?.src===coverUrl)return;
  cover=image;coverUrl=image?.src;
  shell.style.removeProperty('--island-tint');
  if(image){
   const imageUrl=coverUrl;
   if(image.complete)tint(image);
   else image.addEventListener('load',()=>{if(cover===image&&coverUrl===imageUrl)tint(image);},{once:true});
  }
  const thumbnail=image?.cloneNode();
  if(thumbnail){
   thumbnail.alt='';
   thumbnail.onerror=()=>{if(cover===image)art.replaceChildren(logo);};
  }
  art.replaceChildren(thumbnail||logo);
 }

 function anchor(fold){
  if(!fold)return;
  const x=fold.left/(fold.left+fold.right)||0;
  const y=fold.top/(fold.top+fold.bottom)||0;
  const key=x+','+y;
  if(key===anchorKey)return;
  anchorKey=key;
  shell.style.setProperty('--anchor-x',String(x));
  shell.style.setProperty('--anchor-y',String(y));
 }

 function showContent(content){
  if(body.dataset.content===content)return;
  body.dataset.content=content;
  panel.inert=content!=='expanded';
  compact.inert=content!=='compact';
  if(content!=='none'&&moveFocus){
   moveFocus=false;
   (content==='expanded'?hide:button).focus({preventScroll:true});
  }
 }

 function shapeFinished(){
  return Promise.allSettled(shell.getAnimations()
   .filter(animation=>animation.transitionProperty==='clip-path')
   .map(animation=>animation.finished));
 }

 function reflect(expanded,animate,motion){
  const focus=document.activeElement;
  moveFocus ||= focus===button||panel.contains(focus);
  body.dataset.motion=String(animate);
  body.dataset.expanded=String(expanded);
  button.setAttribute('aria-expanded',String(expanded));
  if(!animate){
   showContent(expanded?'expanded':'compact');
   return;
  }

  // The two layouts never overlap inside the changing outline.
  showContent('none');
  if(expanded){
   const version=revision;
   shapeFinished().then(()=>{
    if(version!==revision||!desired)return;
    showContent('expanded');
    if(Number.isSafeInteger(motion))window.desktop.settleMotion?.(motion);
   });
  }
 }

 function reset(){
  revision++;
  desired=false;
  settling=null;
  armed=null;
  reflect(false,false);
  shell.getBoundingClientRect();
 }

 window.WaveIslandMotion={reset,prepare(fold){
  reset();
  armed=compactViewport={width:innerWidth,height:innerHeight};
  shell.style.setProperty('--compact-width',armed.width+'px');
  shell.style.setProperty('--compact-height',armed.height+'px');
  anchor(fold);
  shell.getBoundingClientRect();
 }};

 function move(expanded,motion){
  if(desired===expanded)return;
  desired=expanded;
  const version=++revision;
  if(!expanded||!armed){
   armed=null;
   reflect(expanded,true,motion);
   return;
  }
  const {width,height}=armed,start=performance.now();
  armed=null;
  const afterResize=()=>{
   if(version!==revision)return;
   if(innerWidth===width&&innerHeight===height&&performance.now()-start<120){
    requestAnimationFrame(afterResize);
    return;
   }
   // Commit the still-folded shape with the new viewport before starting the morph.
   shell.getBoundingClientRect();
   requestAnimationFrame(()=>{if(version===revision)reflect(true,true,motion);});
  };
  requestAnimationFrame(afterResize);
 }

 function acknowledge(motion){
  if(!Number.isSafeInteger(motion)||motion===settling)return;
  settling=motion;
  shapeFinished().then(()=>{
   if(settling!==motion||desired)return;
   // The viewport-dependent inset changes again when Windows shrinks the canvas.
   // Apply that size change without starting a second clip-path transition.
   body.dataset.motion='false';
   shell.getBoundingClientRect();
   window.desktop.settleMotion?.(motion);
  });
 }

 function revealCompact(){
  if(body.dataset.content==='compact'||compactReveal===revision)return;
  const version=compactReveal=revision,start=performance.now();
  const reveal=()=>{
   if(version!==revision||desired)return;
   const awaitingResize=compactViewport&&
    (innerWidth>compactViewport.width+8||innerHeight>compactViewport.height+8);
   if(awaitingResize&&performance.now()-start<120){
    requestAnimationFrame(reveal);
    return;
   }
   showContent('compact');
  };
  reveal();
 }

 let latestMotion=-1;
 function update(state){
  if(!state?.island)return;
  const {expanded,shortcut,shortcutActive,fold,settling,motion}=state.island;
  if(Number.isSafeInteger(motion)){
   if(motion<latestMotion)return;
   latestMotion=motion;
  }
  anchor(fold);
  move(expanded===true,motion);
  if(!expanded){
   acknowledge(settling);
   // While the native window is still wide, keep the compact layout out of the morph.
   if(!fold&&!armed)revealCompact();
  }
  body.dataset.playing=String(state.playing===true);
  const key=shortcutActive?shortcut:'';
  if(hint.textContent!==key){hint.textContent=key;hideHint.textContent=key;}
  button.title=key?'Раскрыть мини-плеер · '+key:'Раскрыть мини-плеер';
  hide.title=key?'Свернуть мини-плеер · '+key:'Свернуть мини-плеер';
  for(const control of [button,hide]){
   if(key)control.setAttribute('aria-keyshortcuts',key.replace('Ctrl+','Control+'));
   else control.removeAttribute('aria-keyshortcuts');
  }
  const name=state.current?.title||'Wave';
  if(track.textContent!==name){track.textContent=name;track.title=name;}
  syncCover();
 }
 button.onclick=()=>window.desktop.action('toggleIsland').catch(()=>{});
 document.addEventListener('keydown',event=>{
  if(event.repeat&&(event.target===button||event.target===hide)&&(event.key==='Enter'||event.key===' '))event.preventDefault();
  if(event.key==='Escape'&&desired){
   event.preventDefault();window.desktop.action('hideMini').catch(()=>{});
  }
 });
 new MutationObserver(syncCover).observe(source,{childList:true,subtree:true,attributes:true,attributeFilter:['src']});
 let receivedState=false;
 window.desktop.onState(state=>{receivedState=true;update(state);});
 window.desktop.status().then(state=>{if(!receivedState)update(state);}).catch(()=>{});
})();
