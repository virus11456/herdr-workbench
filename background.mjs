import {fileURLToPath} from 'node:url';
import fs from 'node:fs';import path from 'node:path';
import {waitForWake,wakeVersion} from './queue-wake.mjs';
import {context,drainProject} from './team-runtime.mjs';
import {archiveProject} from './project-archive.mjs';
import {runRoutines} from './routines.mjs';
const read=(file,fallback)=>{try{return JSON.parse(fs.readFileSync(file,'utf8'));}catch(e){if(e.code==='ENOENT')return fallback;throw e;}};
export function serviceProjects(config){
 const all=read(path.join(config.appHome,'web/projects.json'),[]);
 const unique=new Map();for(const p of all){if(typeof p.folder!=='string'||!Array.isArray(p.chats))continue;let folder=path.resolve(p.folder);try{folder=fs.realpathSync(folder);}catch{}unique.set(folder,{...p,folder});}return [...unique.values()];
}
export function tick(config,run){
 const projects=serviceProjects(config),results=[];
 // Scheduled work must never stop ordinary message delivery.
 try{runRoutines(config.appHome,(folder,chat)=>{
  const p=projects.find(p=>p.folder===folder);if(!p)return null;
  const open=id=>context(folder,null,run,!id||id==='legacy'?null:id,config);
  // The saved conversation wins while it exists, even when only the page lists it.
  if(chat)try{const c=open(chat);if(fs.existsSync(c.teamDir))return c;}catch{}
  return open(p.chats.at(-1)?.id);
 });}catch{}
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
// A just-finished CLI turn needs a moment before its terminal reports idle, so
// a ring of the bell is followed by a few quick looks before normal pacing.
export const QUEUE_QUICK_MS=400,QUEUE_QUICK_LOOKS=5;
export async function serveQueue(config,{tickFn=tick,wait=waitForWake,now=()=>Date.now(),signal}={}){
 const writer=createStatusWriter(path.join(config.appHome,'service-status.json'),{now});let delayMs=QUEUE_BASE_MS,quick=0;
 const controller=new AbortController(),stop=()=>controller.abort();
 process.once('SIGTERM',stop);process.once('SIGINT',stop);signal?.addEventListener('abort',stop,{once:true});
 while(!controller.signal.aborted){
  // Read the bell first: a message that arrives during this pass must not wait.
  const since=wakeVersion(config.appHome);
  let results;try{results=tickFn(config);}catch(e){results=[{ok:false,error:String(e.message).slice(0,500)}];}
  writer.update(results);
  const idle=tickIdle(results);
  delayMs=nextQueueDelay(delayMs,idle);
  if(idle)quick=0;
  const pause=quick>0?QUEUE_QUICK_MS:delayMs;quick=Math.max(0,quick-1);
  if(await wait(config.appHome,pause,{since,signal:controller.signal}))quick=QUEUE_QUICK_LOOKS;
 }
 process.off('SIGTERM',stop);process.off('SIGINT',stop);
 writer.stop();
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
 const home=process.env.HERDR_WORKBENCH_HOME;if(!home)throw Error('HERDR_WORKBENCH_HOME is required.');
 await serveQueue(read(path.join(home,'service.json'),null));
}
