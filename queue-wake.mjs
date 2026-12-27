import fs from 'node:fs';import path from 'node:path';import {randomUUID} from 'node:crypto';
// A tiny doorbell between the web page, the reply hooks and the queue worker.
// The file carries no message content; polling stays as the fallback.
const bell=home=>path.join(home,'queue-wake');
export function wakeQueue(home){
 if(!home)return false;
 try{fs.writeFileSync(bell(home),randomUUID(),{mode:0o600});return true;}catch{return false;}
}
export function wakeVersion(home){
 try{const st=fs.statSync(bell(home),{bigint:true});return st.ino+':'+st.mtimeNs+':'+st.size;}catch{return 'none';}
}
// Resolves true as soon as the bell rings after `since`, or false at the deadline.
export function waitForWake(home,ms,{since=wakeVersion(home),pollMs=250,signal}={}){
 return new Promise(resolve=>{
  let watcher,timer,poller;
  const done=woke=>{clearTimeout(timer);clearInterval(poller);watcher?.close();signal?.removeEventListener('abort',stop);resolve(woke);};
  const check=()=>{if(wakeVersion(home)!==since)done(true);};
  const stop=()=>done(false);
  timer=setTimeout(stop,ms);
  poller=setInterval(check,pollMs);
  try{watcher=fs.watch(home,(_event,name)=>{if(!name||String(name)==='queue-wake')check();});watcher.on('error',()=>{});}catch{}
  signal?.addEventListener('abort',stop,{once:true});
  if(signal?.aborted)stop();else check();
 });
}
