import {fileURLToPath} from 'node:url';
import fs from 'node:fs';import path from 'node:path';import {setTimeout as delay} from 'node:timers/promises';
import {context,drainProject} from './team-runtime.mjs';
import {archiveProject} from './project-archive.mjs';
const read=(file,fallback)=>{try{return JSON.parse(fs.readFileSync(file,'utf8'));}catch(e){if(e.code==='ENOENT')return fallback;throw e;}};
export function serviceProjects(config){
 const all=read(path.join(config.appHome,'web/projects.json'),[]);
 const unique=new Map();for(const p of all){if(typeof p.folder!=='string'||!Array.isArray(p.chats))continue;let folder=path.resolve(p.folder);try{folder=fs.realpathSync(folder);}catch{}unique.set(folder,{...p,folder});}return [...unique.values()];
}
export function tick(config,run){
 const projects=serviceProjects(config),results=[];
 for(const p of projects){try{const c=context(p.folder,null,run,null,config);let archive;try{archive=archiveProject(c,p,config);}catch(error){archive={status:'error',message:String(error.message).slice(0,200)};}const conversations=drainProject(c);results.push({folder:p.folder,ok:true,conversations,archive});}catch(e){results.push({folder:p.folder,ok:false,error:String(e.message).slice(0,500)});}}
 return results;
}
export const QUEUE_BASE_MS=1500,QUEUE_MAX_MS=15000,STATUS_HEARTBEAT_MS=60000;
const count=v=>typeof v==='number'?v:0;
function conversationIdle(conversation){
 if(!conversation||typeof conversation!=='object')return false;
 if(Array.isArray(conversation.errors)&&conversation.errors.length)return false;
 if(Array.isArray(conversation.registrations)&&conversation.registrations.length)return false;
 // Work the sent counters cannot see is still work: a reply recovery that
 // stopped early (reason), a blocked direct delivery (reason), a direct
 // session still starting (started), review jobs not yet notified
 // (collaboration pending), and a chat drain stopped by the delivery lock
 // (reason, with no pending count) must keep the loop at the base delay.
 // The collaboration reason check below is only a defensive guard: today
 // sendCollaboration takes no delivery lock and returns just
 // {sent, pending}, so it never sets a reason.
 if(conversation.recovery?.reason)return false;
 if(conversation.directQueue?.reason||conversation.directQueue?.started)return false;
 if(conversation.chatQueue?.reason||conversation.collaborationQueue?.reason)return false;
 return count(conversation.recovery?.recovered)+count(conversation.delivered)+count(conversation.requestsProcessed)
  +count(conversation.directQueue?.sent)+count(conversation.collaborationQueue?.sent)+count(conversation.collaborationQueue?.pending)
  +count(conversation.chatQueue?.sent)+count(conversation.chatQueue?.pending)===0;
}
export function tickIdle(results){
 return Array.isArray(results)&&results.every(result=>result&&result.ok===true&&result.archive?.status!=='error'&&Array.isArray(result.conversations)&&result.conversations.every(conversationIdle));
}
export function nextQueueDelay(current,idle){
 if(!idle)return QUEUE_BASE_MS;
 const base=typeof current==='number'&&current>=QUEUE_BASE_MS?current:QUEUE_BASE_MS;
 return Math.min(base*2,QUEUE_MAX_MS);
}
export function createStatusWriter(file,{now=()=>Date.now(),pid=process.pid}={}){
 let lastWrittenAt=-Infinity,lastResultsJson=null;
 const write=payload=>{const tmp=file+'.tmp';fs.writeFileSync(tmp,JSON.stringify(payload),{mode:0o600});fs.renameSync(tmp,file);};
 return {
  update(results){
   const time=now(),json=JSON.stringify(results);
   if(json===lastResultsJson&&time-lastWrittenAt<STATUS_HEARTBEAT_MS)return false;
   write({pid,time,results});lastWrittenAt=time;lastResultsJson=json;return true;
  },
  stop(){write({pid,time:now(),stopped:true});}
 };
}
export async function serveQueue(config,{tickFn=tick,sleep=delay,now=()=>Date.now()}={}){
 const writer=createStatusWriter(path.join(config.appHome,'service-status.json'),{now});let stopped=false,delayMs=QUEUE_BASE_MS;
 process.once('SIGTERM',()=>{stopped=true;});process.once('SIGINT',()=>{stopped=true;});
 while(!stopped){
  let results;try{results=tickFn(config);}catch(e){results=[{ok:false,error:String(e.message).slice(0,500)}];}
  writer.update(results);
  await sleep(delayMs);
  delayMs=nextQueueDelay(delayMs,tickIdle(results));
 }
 writer.stop();
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
 const home=process.env.HERDR_WORKBENCH_HOME;if(!home)throw Error('HERDR_WORKBENCH_HOME is required.');
 await serveQueue(read(path.join(home,'service.json'),null));
}
