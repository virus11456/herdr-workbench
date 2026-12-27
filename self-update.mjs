#!/usr/bin/env node
// Runs on its own while the services restart: fetch the package, compare its
// checksum, and hand over to that package's installer. The installer backs up
// what it replaces and puts it back when the new version does not answer.
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {createHash} from 'node:crypto';import {spawnSync} from 'node:child_process';import {pathToFileURL} from 'node:url';
import {UPDATE_BASE,clientNumber,download,latestRelease,updateFile} from './app-update.mjs';
const last=text=>String(text||'').trim().split('\n').at(-1)?.slice(0,300);
export async function selfUpdate({home,client,base=UPDATE_BASE,options,install}){
 const save=data=>{const file=updateFile(home),tmp=file+'.tmp';fs.writeFileSync(tmp,JSON.stringify({client,pid:process.pid,at:Date.now(),...data}),{mode:0o600});fs.renameSync(tmp,file);};
 // Only a version that was really installed and failed is not tried again by itself.
 let tried=false;const work=fs.mkdtempSync(path.join(os.tmpdir(),'herdr-update-'));
 try{
  save({state:'running'});
  const release=await latestRelease(base,options);if(release.client!==client)throw Error('版本剛剛又更新了，請再按一次。');
  const zip=await download(base+release.file,50*1024*1024,{timeout:10*60_000,...options});
  if(createHash('sha256').update(zip).digest('hex')!==release.sha256)throw Error('下載的檔案和公布的不一致，已停止，沒有更動任何東西。');
  const archive=path.join(work,release.file),folder=path.join(work,path.basename(release.file,'.zip'));
  fs.writeFileSync(archive,zip);const unzip=spawnSync('unzip',['-q',archive,'-d',work],{encoding:'utf8'});
  if(unzip.status!==0)throw Error('安裝包解不開，已停止，沒有更動任何東西。');
  const build=fs.readFileSync(path.join(folder,'web/index.html'),'utf8').match(/app\.js\?v=([a-z0-9-]+)/)?.[1];
  if(clientNumber(build)!==client)throw Error('安裝包的版本不符，已停止，沒有更動任何東西。');
  fs.mkdirSync(path.join(home,'logs'),{recursive:true,mode:0o700});
  tried=true;save({state:'running',tried});
  const run=(install||(cwd=>spawnSync(process.execPath,['setup.mjs','--home',home],{cwd,encoding:'utf8',timeout:15*60_000,maxBuffer:16*1024*1024})))(folder);
  fs.writeFileSync(path.join(home,'logs/update.log'),(run.stdout||'')+(run.stderr||''),{mode:0o600});
  if(run.status!==0)throw Error(last(run.stderr)||'安裝沒有完成。');
  save({state:'done'});return true;
 }catch(error){save({state:'failed',tried,message:error.name==='TimeoutError'||error.cause?'下載沒有完成，請檢查網路後再試。':error.message});return false;}
 finally{fs.rmSync(work,{recursive:true,force:true});}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const home=process.env.HERDR_WORKBENCH_HOME,client=Number(process.argv[2]);if(!home||!client)throw Error('HERDR_WORKBENCH_HOME and a version are required.');
 let base;try{base=JSON.parse(fs.readFileSync(path.join(home,'service.json'),'utf8')).updateBase;}catch{}
 process.exitCode=await selfUpdate({home,client,base})?0:1;
}
