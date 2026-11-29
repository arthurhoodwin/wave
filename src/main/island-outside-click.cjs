'use strict';
const path=require('node:path'),{spawn}=require('node:child_process'),{createInterface}=require('node:readline');

function executable(app){
 return app.isPackaged?path.join(process.resourcesPath,'app.asar.unpacked','build','windows','island-click.exe'):
  path.join(__dirname,'../../build/windows/island-click.exe');
}

function observeOutsideClick(app,window,onOutside){
 if(process.platform!=='win32')return ()=>{};
 const hwnd=window.getNativeWindowHandle().readBigUInt64LE(0);
 const worker=spawn(executable(app),[String(hwnd)],{windowsHide:true,stdio:['pipe','pipe','ignore']});
 worker.on('error',()=>{});
 worker.stdin.on('error',()=>{});
 const lines=createInterface({input:worker.stdout});
 let active=true;
 lines.on('line',message=>{if(active&&message==='outside')onOutside();});
 return ()=>{
  active=false;
  lines.close();
  worker.stdin.end();
 };
}

function waitForShortcutRelease(app,shortcut,onRelease){
 if(process.platform!=='win32')return null;
 const key=shortcut.split('+').at(-1);
 const code=key.length===1?key.charCodeAt(0):0x70+Number(key.slice(1))-1;
 const worker=spawn(executable(app),['--wait-release',String(code)],
  {windowsHide:true,stdio:['pipe','ignore','ignore']});
 worker.on('error',()=>{});
 worker.stdin.on('error',()=>{});
 worker.once('close',onRelease);
 return ()=>worker.stdin.end();
}

module.exports={observeOutsideClick,waitForShortcutRelease};
