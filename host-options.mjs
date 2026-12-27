// The owner's switches for this Mac, not for one project: whether it stays
// awake and whether new versions install themselves. Both start switched off.
import fs from 'node:fs';import path from 'node:path';import {randomUUID} from 'node:crypto';import {spawn} from 'node:child_process';
const names=['keepAwake','autoUpdate'];
export function hostOptions(home){
 const file=path.join(home,'host-options.json');
 const get=()=>{let saved={};try{saved=JSON.parse(fs.readFileSync(file,'utf8'))||{};}catch(error){if(error.code!=='ENOENT'&&!(error instanceof SyntaxError))throw error;}return Object.fromEntries(names.map(name=>[name,saved[name]===true]));};
 return{get,set(name,value){
  if(!names.includes(name)||typeof value!=='boolean')throw Object.assign(Error('不支援的設定。'),{status:400});
  const next={...get(),[name]:value},tmp=file+'.'+randomUUID()+'.tmp';
  fs.writeFileSync(tmp,JSON.stringify(next,null,2)+'\n',{mode:0o600});fs.renameSync(tmp,file);return next;
 }};
}
// macOS's own caffeinate holds off idle sleep. It watches this process, so it
// never outlives the service; closing the lid still puts a laptop to sleep.
export function keepAwake({options,platform=process.platform,start=()=>spawn('/usr/bin/caffeinate',['-i','-w',String(process.pid)],{stdio:'ignore'})}){
 let child=null;const supported=platform==='darwin';
 const apply=()=>{
  const on=options.get().keepAwake;
  if(on&&supported&&!child){const own=child=start(),gone=()=>{if(child===own)child=null;};own.on('error',gone);own.on('exit',gone);}
  else if(!on&&child){const own=child;child=null;own.kill();}
  return{supported,on:on&&supported};
 };
 return{status:apply,set(on){options.set('keepAwake',on);return apply();},stop(){const own=child;child=null;own?.kill();}};
}
