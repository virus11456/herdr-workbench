// Work a member does at a set time. The list lives in the private application
// folder; the queue worker starts what is due by putting an ordinary message in
// the member's queue, so delivery, sandbox and permission rules stay the same.
// Every run spends the owner's subscription, which is why everything is capped.
import fs from 'node:fs';import path from 'node:path';import {randomUUID} from 'node:crypto';
import {appStore,cardText,failure,refuseSecrets,sameText} from './app-store.mjs';
import {roster,log} from './team-runtime.mjs';
import {existingAgentScope,withWorkerState} from './direct.mjs';
import {wakeQueue} from './queue-wake.mjs';

export const MAX_ROUTINES=12,MAX_RUNS_PER_DAY=48,KEEP_RUNS=20,MAX_FAILURES=3;
const HOUR=3600_000,OPEN_LIMIT=3*HOUR,DAYS=['日','一','二','三','四','五','六'];
const store=appStore('routines.json',saved=>({items:Array.isArray(saved?.items)?saved.items:[]}),'定時工作');
export const routines=home=>home?store.load(home).items:[];

// --- When -----------------------------------------------------------------
export function readSchedule({every,time='09:00',days,hours}={}){
 if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))throw failure('時間請寫成 09:00 這種格式。');
 if(every==='hours'){
  if(![1,2,3,4,6,8,12].includes(hours))throw failure('間隔可以是 1、2、3、4、6、8 或 12 小時，最短一小時一次。');
  return{time,hours};
 }
 const chosen=every==='day'?[0,1,2,3,4,5,6]:every==='weekdays'?[1,2,3,4,5]:every==='week'&&Array.isArray(days)?[...new Set(days)].sort():[];
 if(!chosen.length||chosen.some(day=>!Number.isInteger(day)||day<0||day>6))throw failure('請選擇每天、平日、每週哪幾天，或每幾小時一次。');
 return{time,days:chosen};
}
export function scheduleText({time,days,hours}){
 if(hours)return hours===1?'每小時':`每 ${hours} 小時`;
 const which=days.join();
 return(which==='0,1,2,3,4,5,6'?'每天':which==='1,2,3,4,5'?'平日':'每週'+[...days].sort((a,b)=>(a||7)-(b||7)).map(day=>DAYS[day]).join('、'))+' '+time;
}
const runsPerDay=({days,hours})=>hours?24/hours:days.length/7;
// The next moment after `after`, in the time zone of this computer. Date does
// the calendar work, so a clock change moves the run with the clock.
export function nextRun({time,days,hours},after=Date.now()){
 const [hour,minute]=time.split(':').map(Number),from=new Date(after);
 for(let ahead=0;ahead<9;ahead++){
  const at=h=>new Date(from.getFullYear(),from.getMonth(),from.getDate()+ahead,h,minute).getTime();
  const slots=hours?Array.from({length:24/hours},(_,n)=>(hour+n*hours)%24).sort((a,b)=>a-b).map(at):days.includes(new Date(from.getFullYear(),from.getMonth(),from.getDate()+ahead).getDay())?[at(hour)]:[];
  const next=slots.find(slot=>slot>after);if(next)return next;
 }
 throw failure('算不出下一次時間。');
}

// --- The list -------------------------------------------------------------
const active=item=>item.status==='on',openRun=item=>item.runs.find(run=>['queued','running'].includes(run.state));
const find=(items,id)=>{const item=items.find(item=>item.id===id);if(!item)throw failure('這個定時工作已經不在了。',404);return item;};
function turnOn(items,item,now){
 const others=items.filter(other=>other!==item&&active(other));
 if(others.length>=MAX_ROUTINES)throw failure(`最多同時開 ${MAX_ROUTINES} 個定時工作，請先關掉用不到的。`);
 if(others.reduce((sum,other)=>sum+runsPerDay(other.schedule),runsPerDay(item.schedule))>MAX_RUNS_PER_DAY)throw failure(`全部加起來一天最多 ${MAX_RUNS_PER_DAY} 次，免得訂閱額度被用光。請拉長間隔。`);
 item.status='on';delete item.offReason;item.nextAt=nextRun(item.schedule,now);
}
function turnOff(item,reason){item.status='off';item.nextAt=null;if(reason)item.offReason=reason;else delete item.offReason;}
export function addRoutine(home,data,{suggested=false,now=Date.now()}={}){
 const next={title:cardText(data.title,40,'定時工作需要 1–40 字的名稱。'),instruction:refuseSecrets(cardText(data.instruction,2000,'請寫清楚每次要做什麼（最多 2000 字）。',{lines:true}),'定時工作'),
  scope:data.scope?cardText(data.scope,200,'範圍說明最多 200 字。'):'',schedule:readSchedule(data)};
 if(suggested)next.reason=cardText(data.reason,300,'請說明為什麼建議固定做（最多 300 字）。');
 return store.change(home,({items})=>{
  const twin=items.find(item=>item.folder===data.folder&&item.agentId===data.agentId&&sameText(item.title)===sameText(next.title));
  // Whatever the user answered once is not asked again.
  if(twin&&suggested)return{item:twin,saved:false};
  const item=twin||{id:randomUUID().replaceAll('-','').slice(0,12),folder:data.folder,agentId:data.agentId,chat:data.chat,createdAt:now,runs:[]};
  Object.assign(item,next,{chat:data.chat});
  if(suggested){item.status='suggested';item.nextAt=null;if(items.filter(other=>other.status==='suggested').length>=12)throw failure('還有很多建議等你決定，先不加新的。');}
  else turnOn(items,item,now);
  if(!twin)items.push(item);
  // Answered suggestions are only kept so they are not repeated.
  for(const old of items.filter(item=>item.status==='dismissed').slice(0,-40))items.splice(items.indexOf(old),1);
  return{item,saved:true,updated:!!twin};
 });
}
export function changeRoutine(home,{action,id,...data},now=Date.now()){
 return store.change(home,({items})=>{
  const item=find(items,id);
  if(action==='accept'||action==='on')turnOn(items,item,now);
  else if(action==='dismiss'){if(item.status!=='suggested')throw failure('這個建議已經處理過了。',409);item.status='dismissed';}
  else if(action==='off')turnOff(item);
  else if(action==='schedule'){const before=item.schedule;item.schedule=readSchedule(data);if(active(item))try{turnOn(items,item,now);}catch(error){item.schedule=before;throw error;}}
  else if(action==='remove')items.splice(items.indexOf(item),1);
  else if(action==='run'){
   if(['suggested','dismissed'].includes(item.status))throw failure('請先加入這個定時工作。');
   if(openRun(item))throw failure('這一次還沒做完，等它回覆後再試。',409);
   startRun(item,now,'user');
  }else throw failure('不支援的定時工作操作。');
  return{...item};
 });
}
// Keeps the prompt and the page away from fields they have no use for.
export const publicRoutine=item=>({id:item.id,agentId:item.agentId,title:item.title,scope:item.scope,reason:item.reason,status:item.status,offReason:item.offReason,when:scheduleText(item.schedule),schedule:item.schedule,nextAt:item.nextAt,
 runs:item.runs.slice(-KEEP_RUNS).map(({id,at,state,summary,quiet})=>({id,at,state,summary,quiet}))});

// --- Running --------------------------------------------------------------
function note(item,run){item.runs.push(run);item.runs=item.runs.slice(-KEEP_RUNS);return run;}
const startRun=(item,now,by)=>note(item,{id:randomUUID(),at:now,by,state:'queued'});
function endRun(item,run,state,summary,now){
 Object.assign(run,{state,summary,endedAt:now});
 const last=item.runs.filter(run=>['done','failed'].includes(run.state)).slice(-MAX_FAILURES);
 if(active(item)&&last.length===MAX_FAILURES&&last.every(run=>run.state==='failed'))turnOff(item,`連續 ${MAX_FAILURES} 次沒做成，已先暫停`);
}
export const runOpen=(home,{id,run})=>!!home&&routines(home).some(item=>item.id===id&&item.runs.some(other=>other.id===run&&['queued','running','failed'].includes(other.state)));
// A reply came back for this run. A late answer still counts.
export function finishRun(home,{id,run:runId},{ok=true,stopped,quiet,summary},now=Date.now()){
 return store.change(home,({items})=>{
  const item=items.find(item=>item.id===id),run=item?.runs.find(run=>run.id===runId);if(!run||run.state==='done')return null;
  endRun(item,run,stopped?'skipped':ok?'done':'failed',summary,now);if(quiet)run.quiet=true;return item.title;
 });
}
// Decide under the lock what starts now. A computer that was asleep catches up
// once if it is not too late, and never works through a pile of missed runs.
function claimDue(home,now){
 if(!routines(home).some(item=>active(item)&&item.nextAt<=now))return;
 store.change(home,({items})=>{
  for(const item of items){
   if(!active(item)||item.nextAt>now)continue;
   const due=item.nextAt,following=nextRun(item.schedule,due),late=now-due;item.nextAt=nextRun(item.schedule,now);
   if(openRun(item))note(item,{id:randomUUID(),at:due,state:'skipped',summary:'上一次還沒做完，這次先跳過'});
   else if(late>Math.min(12*HOUR,(following-due)/2))note(item,{id:randomUUID(),at:due,state:'skipped',summary:'當時電腦沒開，沒有做'});
   else startRun(item,now,'schedule');
  }
 });
}
const queued=(c,id)=>path.join(c.teamDir,'direct-queue',id+'.json');
const itemState=(c,id)=>['stopped','cancelled','sent'].find(state=>fs.existsSync(queued(c,id)+'.'+state))||(fs.existsSync(queued(c,id))?'queued':null);
function place(c,item,run){
 return withWorkerState(c,()=>{
  const member=roster(c).find(agent=>agent.id===item.agentId);if(!member)throw failure('負責的成員已經不在這個專案');
  const scope=existingAgentScope(c,item.agentId),file=queued(scope,run.id);
  if(itemState(scope,run.id))return scope.chat||'legacy';
  log(scope,'系統',(run.by==='user'?'現在做一次：':'定時工作開始：')+item.title,'routine',{agentId:item.agentId,target:item.agentId,direct:true,messageId:run.id,delivery:'queued'});
  fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});const tmp=file+'.'+randomUUID()+'.tmp';
  fs.writeFileSync(tmp,JSON.stringify({id:run.id,agentId:item.agentId,text:item.instruction,allowAgentCreation:false,routine:{id:item.id,run:run.id,by:run.by},createdAt:Date.now()}),{mode:0o600});fs.renameSync(tmp,file);
  return scope.chat||'legacy';
 });
}
// Called by the queue worker on every pass. contextOf(folder, chat) returns the
// project's context, or null when the project is no longer registered.
export function runRoutines(home,contextOf,now=Date.now()){
 claimDue(home,now);let placed=0;
 for(const item of routines(home)){
  const run=openRun(item);if(!run)continue;
  const update=action=>store.change(home,({items})=>{const live=items.find(other=>other.id===item.id),same=live?.runs.find(other=>other.id===run.id);if(same)action(live,same);});
  try{
   const c=contextOf(item.folder,run.chat||item.chat);
   if(!c){update((live,same)=>{endRun(live,same,'failed','找不到原本的專案',now);turnOff(live,'原本的專案已經不在了');});continue;}
   if(run.state==='queued'){const chat=place(c,item,run);update((_live,same)=>{same.chat=chat;if(same.state==='queued')same.state='running';});placed++;continue;}
   const state=itemState(c,run.id);
   if(['stopped','cancelled',null].includes(state))update((live,same)=>endRun(live,same,'skipped','已停止',now));
   else if(now-run.at>OPEN_LIMIT){
    // Not picked up yet: withdraw it, so a stuck member finds one job, not ten.
    if(state==='queued')fs.renameSync(queued(c,run.id),queued(c,run.id)+'.cancelled');
    update((live,same)=>endRun(live,same,'failed','等了很久都沒有結果',now));
   }
  }catch(error){
   // A busy lock or a terminal that cannot be read right now is worth another look.
   if(!error.status&&now-run.at<=OPEN_LIMIT)continue;
   if(!error.status){update((live,same)=>endRun(live,same,'failed','成員一直叫不起來',now));continue;}
   update((live,same)=>{endRun(live,same,'failed',error.message,now);turnOff(live,error.message);});
  }
 }
 if(placed)wakeQueue(home);
 return placed;
}

// --- What the member reads --------------------------------------------------
export function routinePrompt(home,{id,run}){
 const item=routines(home).find(item=>item.id===id);if(!item)return'';
 const last=item.runs.filter(other=>other.id!==run&&other.state==='done').at(-1);
 return `這是使用者設定的定時工作「${item.title}」（${scheduleText(item.schedule)}），現在是 ${new Date().toLocaleString('zh-TW',{hour12:false})}。使用者可能不在電腦前。\n每次要做的事：${item.instruction}${item.scope?'\n範圍：'+item.scope:''}${last?`\n上一次（${new Date(last.at).toLocaleString('zh-TW',{hour12:false})}）的結果：${last.summary}`:''}\n這不是新的授權：寄信、刪除、對外分享、發布或付款，仍要先附 draft 等使用者按下同意。自己做完，不要反問；連不到需要的服務就直接說明哪裡失敗。\n最後用兩三句話告訴使用者結果，並另起一行附上 <herdr-action>{"action":"routine-result","ok":true,"summary":"20 字以內的結果，例如：2 封重要","notify":true}</herdr-action>。沒做成就把 ok 填 false；沒有使用者需要知道的事就把 notify 填 false。`;
}
// The last action of a run says how it went. Without one, the reply itself does.
// Pressing "do it now" always shows the answer, whatever the member thinks of it.
export function routineOutcome(actions,visible,by){
 let said={};for(const action of actions)try{const args=JSON.parse(action[1]);if(args.action==='routine-result')said=args;}catch{}
 const text=typeof said.summary==='string'&&said.summary.trim()||visible.replace(/[#*`>]/g,'')||'做完了';
 return{ok:said.ok!==false,quiet:said.notify===false&&said.ok!==false&&by!=='user',summary:Array.from(text.replace(/\s+/g,' ').trim()).slice(0,40).join('')};
}
