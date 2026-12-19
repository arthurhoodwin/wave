'use strict';
const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const scratch=path.resolve(__dirname,'../work');fs.mkdirSync(scratch,{recursive:true});
const root=fs.mkdtempSync(path.join(scratch,'discovery-ui-')),env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
try{
 const helper=require('./build-island-click.cjs').buildIslandClick();
 if(helper){
  for(const flag of ['--check','--probe']){
   const probe=spawnSync(helper,[flag],{windowsHide:true,timeout:4000});
   if(probe.status!==0)throw Error(probe.error?.message||'Mini-player outside click check failed: '+flag+' ('+probe.status+')');
  }
 }
 const result=spawnSync(require('electron'),[path.resolve(__dirname,'../tests/electron/discovery-ui.cjs'),root],{env,windowsHide:true,encoding:'utf8',timeout:45000});
 if(result.status!==0)throw Error(result.stderr||result.stdout||result.error?.message||'Discovery UI test failed');
 const report=JSON.parse(fs.readFileSync(path.join(root,'report.json'),'utf8'));
 fs.writeFileSync(path.join(scratch,'discovery-ui-report.json'),JSON.stringify(report,null,2));
 for(const name of ['home.png','friends.png','excluded.png','album.png','interface.png','liked.png','equalizer.png','mix.png','volume.png','readme-mix.png','readme-eq.png','readme-song.png','mini-open.png','mini-closed.png'])fs.copyFileSync(path.join(root,name),path.join(scratch,'discovery-'+name));
 console.log('Discovery UI integration passed:',JSON.stringify(report));
}catch(e){if(fs.existsSync(path.join(root,'error.json')))console.error(fs.readFileSync(path.join(root,'error.json'),'utf8'));console.error(e.message);process.exitCode=1;}
finally{if(path.dirname(root)!==scratch||!path.basename(root).startsWith('discovery-ui-'))throw Error('Unsafe fixture cleanup path');fs.rmSync(root,{recursive:true,force:true,maxRetries:3,retryDelay:150});}
