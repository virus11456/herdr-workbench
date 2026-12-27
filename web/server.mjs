import {archiveStatus} from '../project-archive.mjs';
import {verifiedLegacyWorker} from '../worker-chat.mjs';
import {workerCandidates,createWorkerObserver} from './legacy-workers.mjs';
import {skillRequests} from '../agent-policy.mjs';
import {conversationUsage} from './usage.mjs';
import {footerModel,mergeModel,terminalProvider,validModel} from './agent-models.mjs';
import {providerUsageRecords} from '../provider-usage.mjs';
import {codexQuotaRefresher,miniMaxQuotaRefresher,readQuotas} from '../provider-quota.mjs';
import {projectMemory,saveProjectMemory} from '../project-memory.mjs';
import {userMemory,remember,forget,setAutoMemory} from '../user-memory.mjs';
import {hostAccounts} from '../host-accounts.mjs';
import {localModels,cliModels} from '../ai-tools.mjs';
import {createPushStore} from './push.mjs';
import {hostOptions,keepAwake} from '../host-options.mjs';
import {appUpdater} from '../app-update.mjs';
import {artifactReferences,driveArtifactLink,readArtifact} from './artifacts.mjs';
import {messageWithAttachments,uploadAttachment} from './attachments.mjs';
import {checklist} from '../checklist.mjs';
import {tailLines} from '../jsonl.mjs';
import {sidebarState,updateSidebar,rosterRevision,manageAgent,managementActive} from './agent-management.mjs';
import {projectWork,projectCards,drafts as savedDrafts,removeMethod,methods,publicMethod} from '../workflow.mjs';
import {routines,changeRoutine,publicRoutine} from '../routines.mjs';
import {searchRows,searchTerms} from '../search.mjs';
import {accountItems,awakeItem,coreItem,guardItem,guardStops,guardedTools,notificationItem,routineItems,serviceItem,startQueue} from '../health.mjs';
import {wakeQueue} from '../queue-wake.mjs';
import {uncheckedMembers,answerDraft,enqueueDirect,adoptWorkerChat,pendingRegistrations,decideSkillRequest,retryDirect,chatTaskControls,actOnChatTask,withRosterState} from '../direct.mjs';
import {publicGroups,groupById,groupOwner,saveGroup,removeGroup,postToGroup,stopGroup} from '../teamwork.mjs';
import {validateDriveRoot,storageStatus,serviceAlive} from '../storage.mjs';
import qrcode from 'qrcode-generator';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {execFile,execFileSync} from 'node:child_process';
import {promisify} from 'node:util';
import {context,roster,canCreateAgent,saveRoster,enqueueChat,coordinatorProfile,setCoordinatorName,retryStartup,switchAgentModel,appointAgent,switchModel,selectedModel,missingTerminal} from '../team-runtime.mjs';
const exec=promisify(execFile);
const root=path.dirname(fileURLToPath(import.meta.url));
const validChat=id=>id==='legacy'||/^[a-z0-9][a-z0-9-]{0,63}$/.test(id);
const read=(file,fallback=null)=>{try{return JSON.parse(fs.readFileSync(file,'utf8'));}catch(e){if(e.code==='ENOENT')return fallback;throw e;}};
const write=(file,value)=>{fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});const tmp=file+'.'+randomUUID()+'.tmp';fs.writeFileSync(tmp,JSON.stringify(value,null,2)+'\n',{mode:0o600});fs.renameSync(tmp,file);};
const release={uiBuild:fs.readFileSync(path.join(root,'index.html'),'utf8').match(/app\.js\?v=([a-z0-9-]+)/)?.[1]??null,appVersion:read(new URL('../package.json',import.meta.url))?.version??null};
const projectId=folder=>createHash('sha256').update(folder).digest('hex').slice(0,20);
// The page address as text and as the dark squares of a QR code.
export function pageAddress(origin){
  const url=origin+'/herdr/',code=qrcode(0,'M');code.addData(url);code.make();
  const size=code.getModuleCount();let path='';
  for(let y=0;y<size;y++)for(let x=0;x<size;x++)if(code.isDark(y,x))path+=`M${x} ${y}h1v1h-1z`;
  return {url,size,path};
}
const failure=(message,status=400)=>Object.assign(new Error(message),{status});
// Small static assets used to be re-read from disk on every request. Cache
// their bytes keyed by each file's stat version, so an on-disk change (for
// example a redeploy) invalidates immediately; files above the cap are
// always served fresh from disk.
export function createStaticFileCache({maxBytes=1024*1024,maxEntries=32}={}) {
  const entries=new Map();
  return file=>{
    const stat=fs.statSync(file);
    const version=[stat.ino,stat.size,stat.mtimeMs,stat.ctimeMs].join(':');
    const cached=entries.get(file);
    if(cached?.version===version)return cached.data;
    const data=fs.readFileSync(file);
    if(stat.size<=maxBytes){
      entries.delete(file);entries.set(file,{version,data});
      if(entries.size>maxEntries)entries.delete(entries.keys().next().value);
    }
    return data;
  };
}
function categoryName(value){
  if(typeof value!=='string'||value.length>40||/[\p{Cc}]/u.test(value))throw failure('分類名稱最多 40 字。');
  const name=value.trim();
  return name==='未分類'?'':name;
}
// The queue worker holds the shared state lock while it talks to a terminal.
// Wait for it without blocking this process: every other request, including the
// chat the user is looking at, keeps being served meanwhile.
export async function whenUnlocked(c,action,{waitMs=8000,stepMs=60}={}){
  const until=Date.now()+waitMs;
  for(;;){
    try{return action({...c,lockAttempts:1});}
    catch(error){
      if(error.code!=='STATE_BUSY')throw error;
      if(Date.now()>=until)throw failure('主機正在處理另一則訊息，這次沒有送出，請再試一次。',503);
    }
    await new Promise(resolve=>setTimeout(resolve,stepMs));
  }
}
// One quiet line for the chat list: no Markdown marks, no attachment preamble.
export function previewText(text){
  const [body,files]=String(text??'').split('請先讀取以下專案附件。');
  const line=body.replace(/```[^\n]*/g,' ').replace(/^\s*(?:#{1,6}|[-*]|\d+\.)\s+/gm,'').replace(/\*\*|`/g,'').replace(/\s+/g,' ').trim();
  return Array.from(line||(files!==undefined?'附件':'')).slice(0,120).join('');
}
export function createServer(config) {
  if(!config.allowedLogin||!/^https:\/\/[a-z0-9.-]+(?::[0-9]+)?$/.test(config.origin))throw Error('An explicit Tailnet login and HTTPS origin are required.');
  const home=config.appHome || path.join(os.homedir(),'.config/herdr-app');
  const ctx=(folder,terminal=null,run,chat=null)=>context(folder,terminal,run,chat,config.headless?config:undefined);
  const extraFile=path.join(home,'web','chats.json');
  const projectFile=path.join(home,'web','projects.json');
  const activeFile=path.join(home,'web','selection.json');
  const categoriesFile=path.join(home,'web','project-categories.json');
  const rememberSelection=(p,chat)=>write(activeFile,{project:p.id||projectId(p.folder),chat});
  const csrf=randomBytes(32).toString('hex');let lastMessages=new Map();
  // projects() re-reads and re-parses four small JSON files on every call,
  // and state() calls it several times per request. Cache the computed list
  // keyed by the files' stat versions; any write (including the rename-based
  // write() helper, which changes ino) invalidates it immediately.
  let projectsCache=null;
  const projects=()=>{
    const files=[categoriesFile,path.join(home,'shared.json'),extraFile,projectFile];
    const version=files.map(file=>{try{const st=fs.statSync(file);return [st.ino,st.size,st.mtimeMs,st.ctimeMs].join(':');}catch(e){if(e.code==='ENOENT')return 'missing';throw e;}}).join('|');
    if(projectsCache?.version===version)return projectsCache.list;
    const categories=read(categoriesFile,{});
    const shared=read(path.join(home,'shared.json'),{}),extra=read(extraFile,[]);
    const all=[...(shared['team-chat.projects']||[])];
    for(const p of read(projectFile,[]))if(!all.some(x=>x.folder===p.folder))all.push(p);
    const list=all.filter(p=>typeof p.folder==='string'&&Array.isArray(p.chats)).map(p=>{
      const chats=[...p.chats];for(const c of extra.filter(c=>c.folder===p.folder))if(!chats.some(x=>x.id===c.id))chats.push(c);
      const id=/^[a-f0-9]{20}$/.test(p.stableId||'')?p.stableId:projectId(p.folder);
      return {...p,id,category:categories[id]??p.category??'',chats:chats.filter(c=>validChat(c.id))};
    });
    projectsCache={version,list};
    return list;
  };
  const activityCache=new Map(),summaries=new Map();
  const legacyAgent='__coordinator__';
  const transcriptOwner=row=>row.group?groupOwner(row.group):row.direct?(row.target||row.agentId):legacyAgent;
  const leadAgent=(p,members,profile)=>profile.agentId||(p.agentWorkspace&&(members.find(a=>a.id==='starter')?.id||members[0]?.id))||legacyAgent;
  const emptySummary={version:'empty',activity:new Map(),latest:new Map(),owners:new Set()};
  // The chat list needs only the last line of every conversation. That summary
  // is tiny, so it is kept for all of them even when the parsed rows are not.
  function transcriptSummary(scope){
    const file=path.join(scope.teamDir,'messages.jsonl');
    let version;
    try{const stat=fs.statSync(file);version=[stat.ino,stat.size,stat.mtimeMs,stat.ctimeMs].join(':');}
    catch(error){if(error.code!=='ENOENT')throw error;return emptySummary;}
    const known=summaries.get(file);
    if(known?.version===version)return known;
    transcript(scope);
    return summaries.get(file)||emptySummary;
  }
  function transcript(scope){
    const file=path.join(scope.teamDir,'messages.jsonl');
    try{
      const stat=fs.statSync(file),version=[stat.ino,stat.size,stat.mtimeMs,stat.ctimeMs].join(':'),previous=activityCache.get(file);
      if(previous?.version===version){activityCache.delete(file);activityCache.set(file,previous);return previous;}
      const activity=new Map(),latest=new Map(),owners=new Set(),rows=[],deliveries=new Map();
      const lines=fs.readFileSync(file,'utf8').split('\n');
      for(const [index,line] of lines.entries()){
        if(!line)continue;
        let row;
        try{row=JSON.parse(line);}catch{continue;}
        if(typeof row?.kind!=='string')continue;
        if(row.kind==='delivery'){
          if(row.messageId)deliveries.set(row.messageId,row.delivery);
          continue;
        }
        const owner=transcriptOwner(row),time=Date.parse(row.time);
        if(!owner)continue;
        rows.push({row,index,owner,time});owners.add(owner);
        if(!['user','reply','collaboration','peer'].includes(row.kind)||!Number.isFinite(time))continue;
        const entry=activity.get(owner)||{time,title:''};
        entry.time=Math.max(entry.time,time);
        if(!entry.title&&row.kind==='user'&&typeof row.text==='string'){
          const first=row.text.trim().split('\n',1)[0];
          entry.title=first.startsWith('請先讀取以下專案附件。')?'附件對話':Array.from(first).slice(0,36).join('');
        }
        activity.set(owner,entry);
        const shown=latest.get(owner)||{at:0,replyAt:0};
        if(row.kind!=='collaboration'&&!row.quiet&&time>=shown.at)Object.assign(shown,{at:time,kind:row.kind,text:previewText(row.text),agentId:row.agentId||null,from:row.from||null,to:row.to||null});
        // An answer to a colleague is not news for the user; its conclusion is.
        // Neither is scheduled work that found nothing worth mentioning.
        if(row.kind==='reply'&&row.peer!=='question'&&!row.quiet){shown.replyAt=Math.max(shown.replyAt,time);shown.routine=!!row.routine;}
        latest.set(owner,shown);
      }
      summaries.set(file,{version,activity,latest,owners});
      const parsed={version,rows,deliveries,activity,bytes:stat.size};
      activityCache.delete(file);
      activityCache.set(file,parsed);
      // Files over 2MB used to be excluded from this cache entirely, so
      // every call re-read and re-parsed the whole transcript — a cliff
      // that grew with the file. Cache regardless of size, but bound the
      // total source bytes held (parsed rows inflate memory well beyond
      // the source size); the newest entry is always kept. One timeline reads
      // every conversation of its project in order, so an entry cap below that
      // number would evict each file just before its next use.
      let totalBytes=0;for(const entry of activityCache.values())totalBytes+=entry.bytes;
      while(activityCache.size>1&&(activityCache.size>512||totalBytes>48*1024*1024)){
        const oldest=activityCache.keys().next().value;
        totalBytes-=activityCache.get(oldest).bytes;
        activityCache.delete(oldest);
      }
      return parsed;
    }catch(error){if(error.code!=='ENOENT')throw error;return {version:'empty',rows:[],deliveries:new Map(),activity:new Map()};}
  }
  const groupFor=(c,owner)=>typeof owner==='string'&&owner.startsWith('group:')?groupById(c,owner.slice(6)):null;
  function agentTimeline(p,c,chat,requestedAgent,before,known,until){
    const members=roster(c),lead=leadAgent(p,members,coordinatorProfile(c));
    if(requestedAgent&&requestedAgent!==legacyAgent&&!members.some(a=>a.id===requestedAgent)&&!groupFor(c,requestedAgent))throw failure('找不到這位專案代理。',404);
    const agent=requestedAgent||lead;
    const sources=p.chats.map((entry,order)=>{
      const scope=entry.id===chat?c:ctx(p.folder,null,undefined,entry.id==='legacy'?null:entry.id);
      return {entry,order,scope,log:transcriptSummary(scope)};
    }).filter(s=>s.log.owners.has(agent));
    const revision=createHash('sha256').update(JSON.stringify([agent,sources.map(s=>[s.entry.id,s.log.version])])).digest('hex');
    if(!before&&known===revision)return {agent,revision};
    const records=sources.flatMap(({entry,order,scope})=>{const log=transcript(scope);return log.rows.filter(r=>r.owner===agent).map(({row,index,time})=>({
      key:entry.id+':'+index,chat:entry.id,order,index,time:Number.isFinite(time)?time:Number(entry.createdAt)||0,
      row,delivery:log.deliveries.get(row.messageId)||row.delivery
    }));});
    records.sort((a,b)=>a.time-b.time||a.order-b.order||a.index-b.index);
    const end=before?records.findIndex(r=>r.key===before):records.length;
    if(end<0)throw failure('訊息清單已更新，請重新整理後再試。',409);
    // Going to a found message loads everything from there on, with some lines above it.
    const wanted=until?records.findIndex(r=>r.key===until):-1;if(until&&wanted<0)throw failure('這則訊息已經不在了。',404);
    const start=Math.max(0,until?Math.min(end-100,wanted-20):end-100),page=records.slice(start,end);
    return {agent,revision,before:start>0?page[0].key:null,messages:page.map(r=>({...r.row,delivery:r.delivery,
      sourceChat:r.chat,timelineId:r.key,timelineAt:r.time,timelineOrder:r.order,timelineIndex:r.index}))};
  }
  // Every line people and members said, and the letters waiting on cards.
  function search(query){
    const rows=[];let unread=0;if(searchTerms(query).join('').length<2)return{results:[],more:false,unread};
    for(const p of projects()){
      try{
        const base=ctx(p.folder,null),members=roster(base),letters=new Map(savedDrafts(base).map(d=>[d.id,[d.to,d.subject,d.body].join(' ')]));
        const known=owner=>owner===legacyAgent?!p.agentWorkspace:members.some(a=>a.id===owner)||!!groupFor(base,owner);
        for(const entry of p.chats){
          const scope=entry.id==='legacy'?base:ctx(p.folder,null,undefined,entry.id);
          for(const {row,index,owner,time} of transcript(scope).rows){
            const letter=row.kind==='card'&&letters.get(row.card?.id);if(!letter&&(!['user','reply','peer'].includes(row.kind)||row.quiet)||!known(owner))continue;
            rows.push({row:letter?{...row,text:letter}:row,project:p.id,agent:owner,key:entry.id+':'+index,time:Number.isFinite(time)?time:0});
          }
        }
      }catch(error){console.error('Herdr search:',error.message);unread++;}
    }
    const {results,more}=searchRows(rows,query);
    return{more,unread,results:results.map(({row,...found})=>({...found,kind:row.kind==='card'?'card':row.kind,speaker:row.kind==='user'?null:row.agentId||row.from||null}))};
  }
  // The conversation each member was last active in. Opening a member goes there.
  function conversationHomes(p){
    const base=ctx(p.folder,null),lead=leadAgent(p,roster(base),coordinatorProfile(base)),newest=new Map();let latestAny=null;
    for(const chat of p.chats){
      const scope=chat.id==='legacy'?base:ctx(p.folder,null,undefined,chat.id);
      for(const [owner,{time}] of transcriptSummary(scope).activity){
        if(!latestAny||time>=latestAny.time)latestAny={chat,time};
        if(!newest.has(owner)||time>=newest.get(owner).time)newest.set(owner,{chat,time});
      }
    }
    return owner=>{
      // A group lives in the conversation it was created in.
      const group=groupFor(base,owner);
      if(group)return p.chats.find(chat=>chat.id===group.chat)||p.chats.at(-1);
      return (newest.get(owner)||newest.get(lead)||latestAny)?.chat||p.chats.at(-1);
    };
  }
  function recentConversation(p,requestedAgent){
    try{return conversationHomes(p)(requestedAgent);}catch{return p.chats.at(-1);}
  }
  // What the user has already looked at. History from before this file existed
  // counts as read, so an update never lights up every conversation at once.
  const readFile=path.join(home,'web','read-state.json');
  function readState(){
    let saved=null;try{saved=read(readFile);}catch{}
    if(Number.isFinite(saved?.since)&&saved.seen&&typeof saved.seen==='object')return saved;
    const fresh={since:Date.now(),seen:{}};
    try{write(readFile,fresh);}catch{}
    return fresh;
  }
  function previews(p,owners,marks){
    const latest=new Map(),base=ctx(p.folder,null),seen=marks.seen[p.id]||{};
    for(const chat of p.chats){
      const scope=chat.id==='legacy'?base:ctx(p.folder,null,undefined,chat.id);
      for(const [owner,line] of transcriptSummary(scope).latest){
        const known=latest.get(owner);
        const replied=known?.replyAt>line.replyAt?known:line;
        latest.set(owner,{...(known&&known.at>line.at?known:line),replyAt:replied.replyAt,routine:replied.routine});
      }
    }
    return Object.fromEntries(owners.flatMap(owner=>{
      const line=latest.get(owner);if(!line)return[];
      const {replyAt,...shown}=line;
      return[[owner,{...shown,replyAt,unread:replyAt>Math.max(marks.since,seen[owner]||0)}]];
    }));
  }
  const choose=(project,chat,latest=false,agent=null)=>{
    const list=projects(),saved=read(activeFile),handoff=read(path.join(home,'team-chat.json'));
    const fallback=list.find(p=>p.id===saved?.project)||list.find(p=>p.folder===handoff?.folder)||list[0];
    const p=project?list.find(p=>p.id===project):fallback;
    if(!p)throw failure('請先建立工作專案。',404);
    const resumed=!project?(saved?.project===p.id?saved.chat:handoff?.folder===p.folder?handoff.chatId:null):null;
    const selected=chat?p.chats.find(c=>c.id===chat):
      latest?recentConversation(p,agent):p.chats.find(c=>c.id===resumed)||p.chats.at(-1);
    if(!selected)throw failure('找不到已登記的對話。',404);
    return {p,chat:selected.id};
  };
  const selection=(project,requestedChat)=>{
    const {p,chat}=choose(project,requestedChat);
    let folder;try{folder=fs.realpathSync(p.folder);}catch{throw failure('專案儲存位置未就緒，請檢查主機 Drive 登入或資料夾。',503);}
    return {p,chat,c:ctx(folder,null,undefined,chat==='legacy'?null:chat)};
  };
  const core=async args=>{
    if(config.core)return config.core(args);
    const {stdout}=await exec(path.join(os.homedir(),'.local/bin/hc'),args,{timeout:4000,maxBuffer:1024*1024});return JSON.parse(stdout);
  };
  const publicArtifacts=task=>artifactReferences(task).map(({index,name,kind})=>({index,name,kind}));
  const push=createPushStore({home,origin:config.origin,send:config.pushSend});
  const options=hostOptions(home),awake=config.awake||keepAwake({options,platform:config.headless?process.platform:'none'});
  const updates=config.updates||appUpdater({home,build:release.uiBuild,options,headless:!!config.headless,...(config.updateBase?{base:config.updateBase}:{})});
  const accounts=config.accounts||hostAccounts({home,headless:!!config.headless});
  const quotaClis=config.headless?{codex:config.codexQuotaCli,minimax:config.miniMaxQuotaCli}:{};
  const refreshCodex=codexQuotaRefresher(home,quotaClis.codex);
  const refreshMiniMax=miniMaxQuotaRefresher(home,quotaClis.minimax);
  const modelFile=p=>path.join(home,'agent-models',p.id+'.json');
  const modelCache=new Map(),historicModels=new Map();
  async function readFooter(t,provider){
    const key=t.address+':'+t.cwd+':'+provider;
    const previous=modelCache.get(key),now=Date.now();
    if(previous?.until>now)return previous.pending;
    const pending=core(['read',t.address,'--json','--lines','0'])
      .then(r=>footerModel(provider,r.text)).catch(()=>null);
    modelCache.set(key,{until:now+20_000,pending});
    if(modelCache.size>128)modelCache.delete(modelCache.keys().next().value);
    return pending;
  }
  function previousModels(p,agents,provider){
    const active=new Map(agents.map(a=>[a.id,a.provider]));
    let saved={};try{saved=read(modelFile(p),{});}catch{}
    active.set('__coordinator__',provider);
    let history=historicModels.get(p.id);
    if(!history){
      history={};
      for(const chat of p.chats){
        try{
          const scope=ctx(p.folder,null,undefined,chat.id==='legacy'?null:chat.id);
          const bindings=read(path.join(scope.teamDir,'direct-bindings.json'),{});
          for(const b of Object.values(bindings)){
            if(b.chat===chat.id&&active.get(b.agentId)===b.provider){
              mergeModel(history,b.agentId,b.provider,b.model,b.lastSentAt||b.createdAt);
            }
          }
        }catch{}
      }
      historicModels.set(p.id,history);
    }
    return Object.fromEntries([...active].flatMap(([id,engine])=>{
      const candidate=[history[id],saved[id]].filter(x=>x?.provider===engine&&validModel(x.model)).sort((a,b)=>b.at-a.at)[0];
      return candidate?[[id,candidate]]:[];
    }));
  }
  const observeWorkers=createWorkerObserver(core,scope=>transcript(scope).rows.map(r=>r.row));
  // What a phone should hear about, from every project at once. Replies come from
  // the saved transcripts; only terminals that are still running are asked.
  // Unreadable cards leave the project itself usable.
  const workOf=c=>{try{return projectWork(c);}catch{return{marks:{},needs:[]};}},cardsOf=c=>{try{return projectCards(c);}catch{return{plans:[],drafts:[],routines:[],methods:[]};}};
  async function notificationEvents(){
    const replies=[],waiting=[],drafts=[],marks=readState();
    let live;try{const result=await core(['ls','--json']);live=new Set((Array.isArray(result)?result:result.terminals||[]).map(t=>t.address));}catch{live=null;}
    for(const p of projects())try{
      const base=ctx(p.folder,null),owners=[...roster(base).map(a=>a.id),legacyAgent,...publicGroups(base).map(g=>groupOwner(g.id))],homeOf=conversationHomes(p);
      const asking=workOf(base).needs.filter(need=>need.type==='draft');
      for(const need of asking)drafts.push({id:'draft:'+need.id,project:p.id,chat:need.chat,agent:need.agentId});
      // Someone looking at the page marks a reply as read within seconds. A reply
      // that came with something to approve is covered by that notification.
      for(const [owner,line] of Object.entries(previews(p,owners,marks)))if(line.unread&&Date.now()-line.replyAt>=8000&&!asking.some(need=>need.agentId===owner&&Math.abs(need.at-line.replyAt)<10_000))
        replies.push({at:line.replyAt,project:p.id,chat:homeOf(owner)?.id,...(line.routine?{routine:true}:{}),...(owner===legacyAgent?{}:{agent:owner})});
      if(live)for(const entry of p.chats){
        const c=ctx(p.folder,null,undefined,entry.id==='legacy'?null:entry.id),control=read(path.join(c.teamDir,'control.json')),bindings=read(path.join(c.teamDir,'direct-bindings.json'),{});
        if(live.has(control?.terminal))waiting.push({id:control.terminal,project:p.id,chat:entry.id,mine:t=>t.cwd===c.cwd&&!t.parent});
        for(const [id,binding] of Object.entries(bindings))if(live.has(id)&&binding.chat===entry.id&&!binding.retired)
          waiting.push({id,project:p.id,chat:entry.id,agent:binding.agentId,mine:t=>binding.legacyOwner?!!verifiedLegacyWorker(c,id,t,binding.agentId):t.cwd===c.cwd&&!t.parent&&t.labels?.['team.direct']==='true'&&t.labels?.['team.agent']===binding.agentId&&t.labels?.['team.chat']===entry.id});
      }
    }catch{}
    const blocked=live&&(await Promise.all(waiting.map(async({mine,...item})=>{
      try{const t=await core(['get',item.id]);return t.state==='live'&&t.status?.state==='blocked'&&mine(t)?{...item,id:item.project+':'+item.chat+':'+item.id}:null;}catch{return null;}
    }))).filter(Boolean);
    return{replies,drafts,blocked:blocked||null};
  }
  // Members in any project that stopped at a sign-in or permission question.
  // Asking every terminal takes a moment, so the page gets the last known answer.
  let blockedNow={at:0,items:[]};
  function blockedElsewhere(){
    if(Date.now()-blockedNow.at>15_000){
      blockedNow.at=Date.now();
      notificationEvents().then(({blocked})=>{
        if(!blocked)return;
        const changed=JSON.stringify(blocked)!==JSON.stringify(blockedNow.items);blockedNow={at:Date.now(),items:blocked};
        if(changed)for(const stop of streams)stop.changed();
      }).catch(()=>{});
    }
    return blockedNow.items;
  }
  // A link to a removed member or group opens the project instead of failing.
  const knownOwner=(c,owner)=>owner===legacyAgent||roster(c).some(a=>a.id===owner)||groupFor(c,owner)?owner:null;
  const lostTerminals=new Set();
  const state=async url=>{
    const accountQuotas=config.headless?readQuotas(home).filter(q=>!Object.hasOwn(quotaClis,q.provider)||quotaClis[q.provider]):[];
    const list=projects(),marks=readState(),needs=[];const summary=list.map(p=>{
      let profile={name:'領頭羊'},agents=[],available=true,sidebar=null,lastModels={},preferredModel=null,groups=[],lines={},homes={},work={};
      try{
        const lastChat=p.chats.at(-1)?.id;
        const c=ctx(p.folder,null),last=lastChat&&lastChat!=='legacy'?ctx(p.folder,null,undefined,lastChat):c;
        profile=coordinatorProfile(c);agents=roster(c);sidebar=sidebarState(c,!!p.agentWorkspace);
        lastModels=previousModels(p,agents,profile.provider||'claude');
        preferredModel=selectedModel(last);groups=publicGroups(c);
        const owners=[...agents.map(a=>a.id),legacyAgent,...groups.map(g=>groupOwner(g.id))],homeOf=conversationHomes(p);
        lines=previews(p,owners,marks);homes=Object.fromEntries(owners.map(owner=>[owner,homeOf(owner)?.id||null]));
        const found=workOf(c);work=found.marks;
        for(const need of found.needs)needs.push({...need,project:p.id});
        for(const entry of p.chats)for(const ask of skillRequests({teamDir:entry.id==='legacy'?c.teamBase:path.join(c.teamBase,'conversations',entry.id)}))if(ask.status==='pending')needs.push({type:'skill',id:ask.id,project:p.id,chat:entry.id,agentId:ask.agentId,at:ask.createdAt||0,text:'想安裝 Skill：'+ask.spec.name});
      }catch{available=false;}
      return {id:p.id,name:p.name,category:p.category,coordinatorName:profile.name,coordinatorProvider:profile.provider||'claude',
        coordinatorPreferredModel:preferredModel,coordinatorAgentId:profile.agentId||null,
        agentWorkspace:!!p.agentWorkspace||!!profile.agentId,agents,sidebar,groups,previews:lines,homes,work,lastModels,available,
        chats:p.chats.map(c=>({id:c.id,title:c.title,createdAt:c.createdAt,topicFor:c.topicFor}))};
    });
    for(const item of blockedElsewhere())needs.push({type:'blocked',id:item.id,project:item.project,chat:item.chat,agentId:item.agent||legacyAgent,at:0,text:'停在登入或權限確認，請到 Mac 上處理'});
    needs.sort((a,b)=>b.at-a.at);
    const plans=list.flatMap(p=>{try{return[{id:p.id,candidates:workerCandidates(p,(folder,chat=null)=>ctx(folder,null,undefined,chat))}];}catch{return[];}});
    // Terminal lookups spawn a process each. Let these run beside the ones below.
    const observing=plans.some(p=>p.candidates.length)?observeWorkers(plans):Promise.resolve([]);observing.catch(()=>{});
    const addWorkers=async()=>{for(const observed of await observing){const project=summary.find(p=>p.id===observed.id);if(project)project.temporaryWorkers=observed.workers;}};
    if(!list.length)return {...release,accountQuotas,needs,projects:summary,agents:[],messages:[],terminals:[],csrfToken:csrf,host:os.hostname(),appOpen:config.headless?serviceAlive(home):false,backendMode:config.headless?'background':'desktop',drive:storageStatus(config)};
    const choice=choose(url.searchParams.get('project'),url.searchParams.get('chat'),
      url.searchParams.get('latest')==='1',url.searchParams.get('agent'));
    const picked=summary.find(p=>p.id===choice.p.id);
    if(picked&&!picked.available){await addWorkers();return{...release,accountQuotas,needs,projects:summary,project:picked.id,chat:choice.chat,agents:[],messages:[],terminals:[],projectAvailable:false,coreError:'專案儲存位置未就緒，請檢查主機 Drive 登入或資料夾。',appOpen:config.headless?serviceAlive(home):false,backendMode:config.headless?'background':'desktop',drive:storageStatus(config),csrfToken:csrf,host:os.hostname()};}
    const {p,chat,c}=selection(choice.p.id,choice.chat);
    const timeline=url.searchParams.get('timeline')==='1'?agentTimeline(p,c,chat,knownOwner(c,url.searchParams.get('agent')),null,url.searchParams.get('timelineRevision')):null;
    if(!timeline)for(const entry of picked.chats){
      const scope=entry.id===chat?c:ctx(p.folder,null,undefined,entry.id==='legacy'?null:entry.id);
      entry.topics=Object.fromEntries(transcriptSummary(scope).activity);
    }
    const control=read(path.join(c.teamDir,'control.json'));
    let messages=[],messagesRevision='empty';try{const messageFile=path.join(c.teamDir,'messages.jsonl');const st=fs.statSync(messageFile);messagesRevision=st.size+':'+st.mtimeMs;messages=tailLines(messageFile,300).flatMap(x=>{try{const row=JSON.parse(x);return row.group?[]:[row];}catch{return[];}});}catch(e){if(e.code!=='ENOENT')throw e;}
    let terminals=[],coreError=null,coordinatorMissing=false;
    if(control?.terminal && /^t[a-z0-9]+$/.test(control.terminal)){
      try{
        const own=await core(['get',control.terminal]);terminals.push(own);
        const result=await core(['ls','--json','--label',`team.owner=${control.terminal}`,'--label',`team.chat=${chat}`]);
        const workers=await Promise.all((result.terminals||[]).slice(0,24).map(t=>core(['get',t.address])));
        terminals.push(...workers.filter(t=>t.parent===control.terminal));
      }catch(error){if(missingTerminal(error))coordinatorMissing=!terminals.some(t=>t.address===control.terminal);else coreError='目前無法取得代理終端狀態。';}
    }
    const direct=read(path.join(c.teamDir,'direct-bindings.json'),{});
    const bound=await Promise.all(Object.entries(direct).filter(([id,b])=>b.chat===chat&&!(b.retired&&lostTerminals.has(id))).map(async([id,binding])=>{
      try{return[id,binding,await core(['get',id])];}
      catch(error){if(binding.retired&&missingTerminal(error))lostTerminals.add(id);return null;}
    }));
    await addWorkers();
    for(const entry of bound)if(entry)try{const [id,binding,t]=entry;if((binding.legacyOwner?verifiedLegacyWorker(c,id,t,binding.agentId):t.cwd===c.cwd&&!t.parent&&t.labels?.['team.direct']==='true'&&t.labels?.['team.agent']===binding.agentId&&t.labels?.['team.chat']===chat)&&!terminals.some(row=>row.address===id))terminals.push(t);}catch{}
    let appOpen=false;const service=read(path.join(home,'service-status.json'));if(config.headless){appOpen=serviceAlive(home);}else{try{await fs.promises.stat(path.join(home,'herdr-app.sock'));appOpen=true;}catch{}}
    const directQueue=path.join(c.teamDir,'direct-queue'),pendingAgents=fs.existsSync(directQueue)?[...new Set(fs.readdirSync(directQueue).filter(n=>/^[a-f0-9-]+\.json$/.test(n)).map(n=>read(path.join(directQueue,n))?.agentId).filter(Boolean))]:[];
    const owner=terminals.find(t=>t.address===control?.terminal),stoppedAgents=roster(c).filter(a=>{const t=terminals.filter(t=>t.labels?.['team.direct']==='true'&&t.labels?.['team.agent']===a.id).at(-1),b=t&&direct[t.address];return t?.state==='finished'&&b&&!b.retired&&!b.retryRequested&&!b.delivered&&!b.captureHash;}).map(a=>a.id);
    for(const r of pendingRegistrations(c))if(!stoppedAgents.includes(r.agentId))stoppedAgents.push(r.agentId);
    const taskList=checklist(c);taskList.items=taskList.items.map(item=>({...item,artifacts:publicArtifacts(item)}));
    const jobs=Object.values(read(path.join(c.teamDir,'collaborations.json'),{})),members=roster(c),profile=coordinatorProfile(c);
    const name=id=>members.find(a=>a.id===id)?.name||id||profile.name;
    taskList.items.push(...jobs.map(j=>({id:j.id,title:name(j.sourceAgent)+' → '+(j.newAgent?.name||name(j.targetAgent)),owner:name(j.sourceAgent),acceptance:j.acceptance,status:({done:'done',queued:'pending',provisioning:'pending',failed:'blocked'})[j.status]||'in_progress',verification:j.verification,evidence:j.evidence||[]})));
    const publicJob=(j,bindings,sourceChat)=>{const targetBindings=j.targetChat&&j.targetChat!==sourceChat?read(path.join(ctx(p.folder,null,undefined,j.targetChat==='legacy'?null:j.targetChat).teamDir,'direct-bindings.json'),{}):bindings;return{id:j.id,sourceChat,createdAt:j.createdAt,sourceAgent:j.sourceAgent,targetAgent:j.targetAgent,targetName:j.newAgent?.name,targetTerminal:j.targetTerminal,deliveryConfirmed:!!(targetBindings[j.targetTerminal]?.activeJob===j.id&&targetBindings[j.targetTerminal]?.delivered),task:j.task,acceptance:j.acceptance,status:j.status,verification:j.verification,feedback:j.feedback,parentId:j.parentId,artifacts:publicArtifacts(j)};};
    const projectJobs=p.chats.flatMap(entry=>{
      const scope=entry.id===chat?c:ctx(p.folder,null,undefined,entry.id==='legacy'?null:entry.id);
      const bindings=entry.id===chat?direct:read(path.join(scope.teamDir,'direct-bindings.json'),{});
      const scopedJobs=entry.id===chat?jobs:Object.values(read(path.join(scope.teamDir,'collaborations.json'),{}));
      return scopedJobs.map(j=>publicJob(j,bindings,entry.id));
    }).sort((a,b)=>(a.createdAt||0)-(b.createdAt||0));
    const recentDone=new Set(projectJobs.filter(j=>j.status==='done').slice(-20));
    const projectCollaborations=projectJobs.filter(j=>j.status!=='done'||recentDone.has(j));
    const ownerModel=read(path.join(c.teamDir,'model.json'));
    const ownerArgs=owner?.foreground?.argv||owner?.argv||[];
    const coordinatorParked=owner?.state==='live'&&!owner.status?.app&&control?.phase==='active'&&/(?:^|\/)(?:zsh|bash|sh|fish|nu)$/.test(ownerArgs[0]||'')&&!ownerArgs.includes('-c');
    const confirmedModels=read(path.join(c.teamDir,'agent-models.json'),{});
    const workerBindings=read(path.join(c.teamDir,'worker-bindings.json'),{});
    const memberProviders=new Map(members.map(a=>[a.id,a.provider]));
    const terminalViews=await Promise.all(terminals.map(async t=>{
      const binding=direct[t.address],adopted=!!binding?.legacyOwner&&!!verifiedLegacyWorker(c,t.address,t,binding.agentId),agentId=t.labels?.['team.agent']||(adopted?binding.agentId:null);
      const provider=terminalProvider(t)||binding?.provider||null;
      const observed=(t===owner?ownerModel:confirmedModels[agentId]);
      const args=t.foreground?.argv||t.argv||[],at=args.indexOf('--model');
      const directTerm=t.labels?.['team.direct']==='true'||adopted;
      const worker=workerBindings[t.address];
      const own=t===owner&&!t.parent&&!directTerm&&control.role===provider;
      const directAgent=directTerm&&(!t.parent||adopted)&&binding?.provider===provider;
      const scopedWorker=!directTerm&&t.parent&&t.parent===owner?.address&&worker?.owner===t.parent&&worker.chat===chat&&
        t.labels?.['team.owner']===t.parent&&t.labels?.['team.chat']===chat&&memberProviders.get(agentId)===provider;
      const verified=t.state==='live'&&t.cwd===c.cwd&&terminalProvider(t)&&(own||directAgent||scopedWorker);
      const ready=verified&&['idle','done'].includes(t.status?.state);
      const configured=at>=0?args[at+1]:null;
      const stored=observed?.terminal===t.address&&observed.confirmedAt?observed.model:binding?.model||configured;
      const footer=ready&&provider!=='claude'?await readFooter(t,provider):null;
      const model=validModel(footer)?footer:validModel(stored)?stored:null;
      return {address:t.address,parent:t.parent,name:t.name,state:t.state,status:t.status,observedAt:t.status_ms||null,parked:t.address===owner?.address&&coordinatorParked,
        agentId,waitingCollaboration:jobs.some(j=>j.sourceTerminal===t.address&&!['done','failed'].includes(j.status)),
        waitingReplyCapture:!!(ready&&directAgent&&binding.awaitingReply&&binding.delivered),
        awaitingReplyMessageId:ready&&directAgent&&binding.awaitingReply&&binding.delivered?binding.lastMessageId:null,
        direct:directTerm,provider,model,modelObserved:!!(verified&&model)};
    }));
    const known=picked.lastModels;
    let changed=false;
    for(const t of terminalViews){
      if(!t.modelObserved||!['idle','done','working'].includes(t.status?.state))continue;
      const id=t.address===owner?.address?'__coordinator__':t.agentId;
      if(id&&(known[id]?.provider!==t.provider||known[id]?.model!==t.model)){
        changed=mergeModel(known,id,t.provider,t.model,Date.now())||changed;
      }
    }
    if(changed)try{
      const current=read(modelFile(p),{});
      for(const [id,v] of Object.entries(known))mergeModel(current,id,v.provider,v.model,v.at);
      write(modelFile(p),current);
    }catch{}
    const coordinatorView=terminalViews.find(t=>t.address===owner?.address);
    return {...release,skillRequests:p.chats.flatMap(entry=>{const scope=entry.id===chat?c:ctx(p.folder,null,undefined,entry.id==='legacy'?null:entry.id);return skillRequests(scope).map(r=>({...r,chat:entry.id}));}),accountQuotas,needs,cards:cardsOf(c),projects:summary,project:p.id,chat,agents:roster(c),sidebar:sidebarState(c,!!p.agentWorkspace),groups:picked.groups,rosterRevision:rosterRevision(c),agentWorkspace:!!p.agentWorkspace||!!profile.agentId,coordinatorAgentId:profile.agentId||null,coordinatorName:profile.name,coordinatorProvider:profile.provider||(control?.role==='codex'?'codex':'claude'),agentCreationEnabled:c.privateState,registrationPendingAgents:pendingRegistrations(c).map(r=>r.agentId),coordinatorPreferredModel:selectedModel(c),coordinatorModel:coordinatorView?.model||null,pendingAgents,stoppedAgents,coordinatorReady:!!owner?.status?.app,coordinatorParked,startupUncertain:!!control?.launchPending||control?.phase==='startup_uncertain',startupStopped:coordinatorMissing||(owner?.state==='finished'&&!owner?.status?.app),checklist:taskList,collaborations:jobs.map(j=>publicJob(j,direct,chat)),projectCollaborations,messages,messagesRevision,usage:conversationUsage(messages,providerUsageRecords(c)),projectMemory:projectMemory(c),taskControls:chatTaskControls(c,messages,terminals,direct),control:control?{terminal:control.terminal,role:control.role,phase:control.phase}:null,
      terminals:terminalViews,coreError,appOpen,backendMode:config.headless?'background':'desktop',drive:{...storageStatus(config),archive:archiveStatus(c)},csrfToken:csrf,host:os.hostname(),...(timeline?{timeline}:{})};
  };
  const contentTypes={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.webmanifest':'application/manifest+json'};
  const readStatic=createStaticFileCache();
  const streams=new Set();
  // Share bounded metadata scans between SSE clients of the same project.
  // Native filesystem notifications can omit rapid directory/file creation on macOS,
  // so the poller below is a backup: fs.watch is the primary signal on both
  // platforms, but the backup stays at 1s on macOS where watch gaps are a
  // known issue, and relaxes to 5s on Linux where inotify is reliable.
  const updateStamps=new Map();
  const otherScopes=p=>projects().filter(other=>other.id!==p.id).flatMap(other=>{
    try{return[{entry:other,scope:ctx(fs.realpathSync(other.folder),null)}];}catch{return[];}
  });
  function updateStamp(c,p){
    const quiet=otherScopes(p).flatMap(({entry,scope})=>[...['groups.json','plans.json','drafts.json'].map(name=>path.join(scope.teamBase,name)),
      ...entry.chats.slice(-12).map(chat=>path.join(chat.id==='legacy'?scope.teamBase:path.join(scope.teamBase,'conversations',chat.id),'messages.jsonl'))]);
    const dirs=p.chats.map(entry=>entry.id==='legacy'?c.teamBase:path.join(c.teamBase,'conversations',entry.id));
    const files=[path.join(home,'web/projects.json'),path.join(home,'service-status.json'),path.join(home,'routines.json'),path.join(home,'methods.json'),c.teamBase,path.join(c.teamBase,'conversations'),
      ...['roster.json','coordinator.json','sidebar.json','checklist.json','project-memory.json','groups.json','plans.json','drafts.json'].map(n=>path.join(c.teamBase,n)),
      ...dirs.flatMap(dir=>[dir,...['messages.jsonl','collaborations.json','agent-registrations.json','direct-bindings.json','control.json','model.json','skill-requests.json','direct-queue'].map(n=>path.join(dir,n))]),...quiet];
    const key=JSON.stringify(files),now=Date.now(),cached=updateStamps.get(key);
    if(cached&&now-cached.at<800)return cached.value;
    const value=files.map(file=>{try{const st=fs.statSync(file,{bigint:true});return [st.ino,st.size,st.mtimeNs,st.ctimeNs].join(':');}catch(error){return error.code;}}).join('|');
    updateStamps.delete(key);updateStamps.set(key,{at:now,value});
    if(updateStamps.size>64)updateStamps.delete(updateStamps.keys().next().value);
    return value;
  }
  function watchUpdates(res,c,p){
    if(streams.size>=64)throw failure('連線數量已達上限，請稍後再試。',429);
    const watchers=[];let pending,heartbeat,poller,closed=false,lastService='';
    const send=event=>{if(!closed&&!res.writableNeedDrain)res.write('event: '+event+'\ndata: {}\n\n');};
    const changed=()=>{if(!pending)pending=setTimeout(()=>{pending=null;send('change');},100);};
    const stop=()=>{if(closed)return;closed=true;clearTimeout(pending);clearInterval(heartbeat);clearInterval(poller);for(const watcher of watchers)watcher.close();streams.delete(stop);res.end();};
    stop.changed=changed;
    const watch=(folder,options,callback)=>{
      try{const watcher=(typeof config.watchFile==='function'?config.watchFile:fs.watch)(folder,options,callback);watcher.on('error',stop);watchers.push(watcher);}catch(error){if(error.code!=='ENOENT'){for(const watcher of watchers)watcher.close();throw error;}}
    };
    let watchRoot=c.teamBase;
    while(!fs.existsSync(watchRoot))watchRoot=path.dirname(watchRoot);
    watch(watchRoot,{recursive:true},(_event,name)=>{
      if(!name)return;
      const file=path.resolve(watchRoot,String(name));
      // A newly created state directory can arrive before its recursive file events.
      if(file===c.teamBase||c.teamBase.startsWith(file+path.sep)||file.startsWith(c.teamBase+path.sep)&&/\.(jsonl?|sent|cancelled|stopped)$/.test(String(name)))changed();
    });
    // Other projects only matter here for their last line and unread mark.
    for(const {scope} of otherScopes(p).slice(0,24)){
      if(!fs.existsSync(scope.teamBase))continue;
      watch(scope.teamBase,{recursive:true},(_event,name)=>{if(/(?:^|[\\/])(?:messages\.jsonl|(?:groups|plans|drafts)\.json)$/.test(String(name)))changed();});
    }
    watch(path.join(home,'web'),{},(_event,name)=>{if(name&&String(name).endsWith('.json')&&name!=='selection.json')changed();});
    watch(home,{},(_event,name)=>{
      if(['routines.json','methods.json'].includes(String(name)))changed();
      if(String(name)!=='service-status.json')return;
      try{const service=read(path.join(home,'service-status.json'),{}),key=JSON.stringify([service.pid,service.stopped,service.results]);if(key!==lastService){lastService=key;changed();}}catch{}
    });
    res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-cache, no-transform','X-Accel-Buffering':'no'});
    res.flushHeaders();res.setTimeout(0);streams.add(stop);res.on('close',stop);
    let lastStamp=updateStamp(c,p);
    poller=setInterval(()=>{const stamp=updateStamp(c,p);if(stamp!==lastStamp){lastStamp=stamp;changed();}},process.platform==='darwin'?1000:5000);poller.unref();
    send('ready');heartbeat=setInterval(()=>{if(!closed)res.write(': heartbeat\n\n');},15000);heartbeat.unref();
  }
  // Signing in is asked separately: the tools take a few seconds to answer.
  async function health(part){
    const used=[...new Set(projects().flatMap(p=>{try{return roster(ctx(p.folder,null)).map(agent=>agent.provider);}catch{return[];}}))];
    if(part==='accounts')return accountItems((await accounts.list()).accounts,used);
    const older=projects().reduce((sum,p)=>{try{return sum+uncheckedMembers(ctx(p.folder,null));}catch{return sum;}},0);
    let answers=true;try{await core(['ls','--json']);}catch{answers=false;}
    return[...(config.headless?[serviceItem(serviceAlive(home),process.platform==='darwin'||!!config.startQueue)]:[]),coreItem(answers),notificationItem(push.devices()),awakeItem(awake.status()),
      guardItem(used,(config.guardedTools||guardedTools)(home),guardStops(home),Date.now(),older),...routineItems(routines(home))].filter(Boolean);
  }
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');
    res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
    const json=(status,value)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(value));if(req.method==='POST'&&status<300&&!req.url.endsWith('/api/select'))for(const stop of streams)stop.changed();};
    try {
      const url=new URL(req.url,'http://localhost'),route=url.pathname.replace(/^\/herdr(?=\/|$)/,'')||'/';
      if(route==='/health'&&req.method==='GET'){json(200,{ok:true});return;}
      // Only a localhost Tailscale Serve proxy can reach this listener. Serve strips client-supplied identity headers.
      if(req.headers['tailscale-user-login']!==config.allowedLogin)throw failure('請從你本人已登入 Tailscale 的裝置開啟此連結。',403);
      if(req.headers.origin && req.headers.origin!==config.origin)throw failure('不允許的來源。',403);
      if(release.uiBuild)res.setHeader('X-Herdr-UI-Build',release.uiBuild);
      if(req.method==='GET'&&route==='/api/events'){
        const {project,chat}=Object.fromEntries(url.searchParams);
        if(!project||!chat)throw failure('缺少即時更新的專案或對話。');
        const {c,p}=selection(project,chat);watchUpdates(res,c,p);return;
      }
      if(req.method==='GET'&&route==='/api/address'){json(200,pageAddress(config.origin));return;}
      if(req.method==='GET'&&route==='/api/awake'){json(200,awake.status());return;}
      if(req.method==='GET'&&route==='/api/update'){json(200,await updates.status({force:url.searchParams.get('check')==='1'}));return;}
      if(req.method==='GET'&&route==='/api/accounts'){json(200,await accounts.list());return;}
      if(req.method==='GET'&&route==='/api/connections'){json(200,await accounts.connections());return;}
      if(req.method==='GET'&&route==='/api/local-models'){json(200,{servers:await localModels(config.localServers)});return;}
      if(req.method==='GET'&&route==='/api/models'){json(200,await(config.cliModels||cliModels)(url.searchParams.get('provider')));return;}
      if(req.method==='GET'&&route==='/api/user-memory'){json(200,userMemory(home));return;}
      if(req.method==='GET'&&route==='/api/workflow'){
        const names=new Map(projects().flatMap(p=>{try{const c=ctx(p.folder,null);return[[c.cwd,{project:p.name,members:new Map(roster(c).map(agent=>[agent.id,agent.name]))}]];}catch{return[];}}));
        json(200,{routines:routines(home).filter(item=>['on','off'].includes(item.status)).map(item=>({...publicRoutine(item),project:names.get(item.folder)?.project||null,member:names.get(item.folder)?.members.get(item.agentId)||null})),methods:methods(home).map(publicMethod)});return;
      }
      if(req.method==='GET'&&route==='/api/notifications-key'){json(200,{publicKey:push.publicKey()});return;}
      if(req.method==='GET'&&route==='/api/state'){
        refreshCodex();refreshMiniMax();
        const current=await state(url);
        const known=url.searchParams.get('messagesRevision');
        if(known&&current.messagesRevision===known&&current.project===url.searchParams.get('project')&&
          current.chat===url.searchParams.get('chat'))delete current.messages;
        json(200,current);return;
      }
      if(req.method==='GET'&&route==='/api/timeline'){
        // Files only: opening a conversation never waits for a terminal.
        const {project,agent,chat:requested,timelineRevision}=Object.fromEntries(url.searchParams);
        if(!project)throw failure('缺少專案。');
        const choice=choose(project,requested,true,agent),{p,chat,c}=selection(choice.p.id,choice.chat);
        json(200,{project:p.id,chat,timeline:agentTimeline(p,c,chat,knownOwner(c,agent),null,timelineRevision)});return;
      }
      if(req.method==='GET'&&route==='/api/search'){json(200,search((url.searchParams.get('q')||'').slice(0,100)));return;}
      if(req.method==='GET'&&route==='/api/health'){json(200,{items:await health(url.searchParams.get('part'))});return;}
      if(req.method==='GET'&&route==='/api/history'){
        const {project,chat,agent,before,until}=Object.fromEntries(url.searchParams);
        if(!project||!chat||!/^([a-z0-9][a-z0-9-]{0,63}):\d{1,12}$/.test(before||'')||until&&!/^([a-z0-9][a-z0-9-]{0,63}):\d{1,12}$/.test(until))throw failure('缺少較早訊息的位置。');
        const {p,c}=selection(project,chat);
        json(200,agentTimeline(p,c,chat,agent,before,null,until));return;
      }
      if(req.method==='GET'&&route==='/api/artifact'){
        const {project,chat,kind,id,index,mode}=Object.fromEntries(url.searchParams);
        if(!project||!chat||!['checklist','collaboration'].includes(kind)||!/^[a-z0-9-]{1,64}$/.test(id||'')||!/^\d{1,3}$/.test(index||'')||!['preview','image','download','drive'].includes(mode))throw failure('成果檔案識別碼無效。');
        const {c}=selection(project,chat);
        const task=kind==='checklist'?checklist(c).items.find(item=>item.id===id):Object.values(read(path.join(c.teamDir,'collaborations.json'),{})).find(job=>job.id===id);
        const item=await readArtifact(c,task,Number(index));
        if(mode==='preview'||mode==='drive'){
          const driveLink=await driveArtifactLink(c,item,config.driveRoot);
          if(mode==='preview'){json(200,{kind:item.kind,name:item.name,text:item.text,truncated:item.truncated,canOpenInDrive:!!driveLink});return;}
          if(!driveLink)throw failure('尚未取得這份成果的 Google Drive 連結。',404);
          res.writeHead(302,{Location:driveLink});res.end();return;
        }
        if(mode==='image'&&item.kind!=='image')throw failure('這個檔案沒有圖片預覽。',404);
        res.setHeader('Cross-Origin-Resource-Policy','same-origin');
        if(mode==='download')res.setHeader('Content-Disposition',`attachment; filename*=UTF-8''${encodeURIComponent(item.name).replace(/['()*]/g,ch=>'%'+ch.charCodeAt(0).toString(16))}`);
        res.writeHead(200,{'Content-Type':mode==='image'?item.mime:'application/octet-stream','Content-Length':item.data.length});
        res.end(item.data);return;
      }
      if(req.method==='POST'&&route==='/api/attachment'){
        if(req.headers.origin!==config.origin||req.headers['x-herdr-csrf']!==csrf||
          req.headers['content-type']!=='application/octet-stream')throw failure('請重新整理頁面後再試。',403);
        const {project,chat,id,slot}=Object.fromEntries(url.searchParams);
        if(!project||!chat)throw failure('缺少附件的專案或對話。');
        const {c}=selection(project,chat);
        const name=decodeURIComponent(req.headers['x-herdr-filename']||'');
        if(!name)throw failure('缺少附件名稱。');
        json(201,await uploadAttachment(req,c,id,slot,name));return;
      }
      if(req.method==='POST'&&route.startsWith('/api/')) {
        if(req.headers.origin!==config.origin || req.headers['x-herdr-csrf']!==csrf || !String(req.headers['content-type']).startsWith('application/json'))throw failure('請重新整理頁面後再試。',403);
        let body='';for await(const chunk of req){body+=chunk;if(Buffer.byteLength(body)>32768)throw failure('內容過長。',413);}
        const data=JSON.parse(body);
        if(route==='/api/accounts'){
          if(data.action==='install')json(200,accounts.install(data.name));
          else if(data.action==='login')json(200,await accounts.login(data.name,data.option));
          else throw failure('不支援的帳號操作。');
          return;
        }
        if(route==='/api/awake'){json(200,awake.set(data.on));return;}
        if(route==='/api/health'){
          if(data.action!=='service'||!config.headless)throw failure('不支援的操作。');
          await(config.startQueue||startQueue)({home});json(200,{ok:true});return;
        }
        if(route==='/api/update'){
          if(data.action==='start')await updates.start();
          else if(data.action==='auto')options.set('autoUpdate',data.auto);
          else throw failure('不支援的更新操作。');
          json(200,await updates.status());return;
        }
        if(route==='/api/notifications'){
          if(data.action==='subscribe')json(200,push.add(data.subscription));
          else if(data.action==='unsubscribe')json(200,push.remove(data.endpoint));
          else if(data.action==='status')json(200,push.status(data.endpoint));
          else if(data.action==='test')json(200,await push.test(data.endpoint));
          else throw failure('不支援的通知操作。');
          return;
        }
        if(route==='/api/user-memory'){
          if(data.action==='save')remember(home,data);
          else if(data.action==='remove')forget(home,data.id);
          else if(data.action==='auto')setAutoMemory(home,data.auto);
          else throw failure('不支援的記憶操作。');
          json(200,userMemory(home));return;
        }
        if(route==='/api/method'){
          if(data.action!=='remove')throw failure('不支援的操作。');
          removeMethod(home,data.id);json(200,{methods:methods(home).map(publicMethod)});return;
        }
        if(route==='/api/routine'){
          const item=changeRoutine(home,data);if(data.action==='run')wakeQueue(home);
          json(200,{routine:publicRoutine(item)});return;
        }
        if(route==='/api/storage'){
          if(!config.headless)throw failure('請先完成背景版安裝，再設定主機儲存位置。');
          let folder;try{folder=validateDriveRoot(data.folder);}catch(e){throw failure(e.message);}
          const next={...config,driveRoot:folder,projectRoot:folder};
          write(path.join(home,'service.json'),next);write(path.join(home,'web/config.json'),next);Object.assign(config,next);
          json(200,{...storageStatus(config),verifiedCloudUpload:false});return;
        }
        if(route==='/api/project'){
          if(typeof data.name!=='string'||!data.name.trim()||data.name.length>80)throw failure('請填寫專案名稱（最多 80 字）。');
          const category=categoryName(data.category??'');
          if(!config.projectRoot)throw failure('主機尚未設定新專案工作資料夾。');
          const records=read(projectFile,[]);if(records.length>=100)throw failure('已達專案數量上限。');
          const parent=path.resolve(config.projectRoot);fs.mkdirSync(parent,{recursive:true,mode:0o700});
          const slug=data.name.trim().replace(/[^\p{L}\p{N}_ -]/gu,'').slice(0,45)||'project';
          const folder=path.join(fs.realpathSync(parent),slug+'-'+randomBytes(4).toString('hex'));
          fs.mkdirSync(folder,{mode:0o700});
          const chat='web-'+Date.now().toString(36)+'-'+randomBytes(4).toString('hex');
          const project={folder,name:data.name.trim(),category,agentWorkspace:true,chats:[{id:chat,title:'新對話',createdAt:Date.now()}]};
          saveRoster(ctx(folder,null),[{id:'starter',name:'領頭羊',provider:'claude',level:'worker',model:'claude-opus-5-5'}]);records.push(project);write(projectFile,records);
          write(path.join(home,'team-chat.json'),{folder,name:project.name,chatId:chat,requestId:randomUUID()});
          rememberSelection(project,chat);json(200,{project:projectId(folder),chat});return;
        }
        const {p,chat,c}=selection(data.project,data.chat);
        if(route==='/api/adopt-worker'){
          if(!data.project||!data.chat||!/^t[a-z0-9]+$/.test(data.terminal||''))throw failure('請指定工作代理的原專案與對話。');
          const t=await core(['get',data.terminal]);json(200,adoptWorkerChat(c,t));return;
        }
        if(route==='/api/skill-decision'){if(!data.project||!data.chat)throw failure('請指定 Skill 請求所在對話。');json(200,await whenUnlocked(c,c=>decideSkillRequest(c,data)));return;}
        if(route==='/api/draft'){if(!data.project||!data.chat)throw failure('請指定內容所在的對話。');json(200,await whenUnlocked(c,c=>answerDraft(c,data)));return;}
        if(route==='/api/project-memory'){json(200,saveProjectMemory(c,data));return;}
        if(route==='/api/task-action'){
          if(!data.project||!data.chat)throw failure('請指定任務所在的專案與對話。');
          const run=(_command,args)=>config.core?config.core(args):JSON.parse(execFileSync(path.join(os.homedir(),'.local/bin/hc'),args,{encoding:'utf8',timeout:4000,maxBuffer:1024*1024}));
          const result=await whenUnlocked({...c,run},c=>actOnChatTask(c,data));
          lastMessages.delete(p.id+':'+chat+':'+data.id);
          json(200,result);return;
        }
        if(route==='/api/project-category'){
          const category=categoryName(data.category);
          const categories=read(categoriesFile,{});
          if(data.action==='remove'){
            if(!category||category!==p.category)throw failure('分類已變更，請重新整理。',409);
            for(const project of projects())if(project.category===category)categories[project.id]='';
          }else if(data.action==='set'){
            categories[p.id]=category;
          }else throw failure('分類操作無效。');
          write(categoriesFile,categories);
          json(200,{category:data.action==='remove'?'':category});return;
        }
        if(route==='/api/sidebar'){json(200,updateSidebar(c,!!p.agentWorkspace,data));return;}
        if(route==='/api/agent-manage'){
          if(!['delete','move'].includes(data.action))throw failure('不支援的代理操作。');
          const destination=data.action==='move'?selection(data.targetProject,null):null;
          const result=await manageAgent({source:c,target:destination?.c,sourceWorkspace:!!p.agentWorkspace,targetWorkspace:!!destination?.p.agentWorkspace,agentId:data.agentId,expectedRevision:data.rosterRevision,core});json(200,{...result,targetProject:destination?.p.id});return;
        }
        if(route==='/api/model'){json(200,await switchModel(c,data.model));return;}
        if(route==='/api/agent-model'){json(200,await switchAgentModel({...c,run:(_cmd,args)=>JSON.parse(execFileSync(path.join(os.homedir(),'.local/bin/hc'),args,{encoding:'utf8',cwd:c.cwd,timeout:15000}))},data.agentId,data.model));return;}
        if(route==='/api/project-name'){
          if(typeof data.name!=='string'||!data.name.trim()||data.name.length>80||/[\x00-\x1f]/.test(data.name))throw failure('請填寫有效的專案名稱（最多 80 字）。');
          const records=read(projectFile,[]),index=records.findIndex(item=>item.folder===p.folder);if(index<0)throw failure('請先匯入此專案後再改名。');
          records[index]={...records[index],name:data.name.trim()};write(projectFile,records);json(200,{project:p.id,name:data.name.trim()});return;
        }
        if(route==='/api/retry-agent'){json(200,retryDirect(c,data.agentId));return;}
        if(route==='/api/retry-start'){json(200,await retryStartup({...c,run:(_cmd,args)=>core(args)}));return;}
        if(route==='/api/seen'){
          const owner=knownOwner(c,data.owner);
          if(!data.project||!owner||!Number.isFinite(data.at))throw failure('缺少已讀的對話。');
          const marks=readState(),own=marks.seen[p.id]||={},at=Math.min(data.at,Date.now());
          if(at>(own[owner]||0)){own[owner]=at;write(readFile,marks);}
          json(200,{owner,at:own[owner]||0});return;
        }
        if(route==='/api/group'){
          if(!data.project||!data.chat)throw failure('請指定群組所在的專案與對話。');
          if(data.action==='save')json(200,await whenUnlocked(c,c=>saveGroup(c,data)));
          else if(data.action==='remove')json(200,await whenUnlocked(c,c=>removeGroup(c,data.id)));
          else if(data.action==='stop')json(200,await whenUnlocked(c,c=>stopGroup(c,data.id)));
          else throw failure('不支援的群組操作。');
          return;
        }
        if(route==='/api/select'){rememberSelection(p,chat);json(200,{project:p.id,chat});return;}
        if(route==='/api/appoint'){json(200,appointAgent(c,data.agentId));return;}
        if(route==='/api/coordinator'){json(200,setCoordinatorName(c,data.name,data.provider));return;}
        if(route==='/api/message'){if(managementActive(c))throw failure('Agent routing is being updated; retry shortly.',409);
          if(typeof data.text!=='string'||(!data.text.trim()&&data.attachments===undefined)||data.text.length>12000)throw failure('請填寫任務（最多 12000 字），或加入附件。');
          if(typeof data.id!=='string'||!/^[a-f0-9-]{36}$/.test(data.id))throw failure('缺少訊息識別碼。');
          if(data.allowAgentCreation!==undefined&&typeof data.allowAgentCreation!=='boolean')throw failure('新增代理授權無效。');
          
          const key=p.id+':'+chat+':'+data.id;
          if(lastMessages.has(key)){json(200,lastMessages.get(key));return;}
          if(data.groupId!==undefined){
            const text=await messageWithAttachments(c,data.id,data.text,data.attachments);
            const result=await whenUnlocked(c,c=>postToGroup(c,{id:data.groupId,text,messageId:data.id}));
            rememberSelection(p,chat);json(200,{...result,status:'queued'});return;
          }
          // Queue through the existing runtime. This endpoint cannot invoke arbitrary CLI commands.
          const mentioned=roster(c).flatMap(a=>[a.id,a.name].map(alias=>({a,prefix:'@'+alias}))).sort((a,b)=>b.prefix.length-a.prefix.length).find(x=>data.text.startsWith(x.prefix)&&/^[\s：:，,]/.test(data.text.slice(x.prefix.length,x.prefix.length+1)));
          const recipient=mentioned?.a.id||data.agentId;
          const allowAgentCreation=data.allowAgentCreation??canCreateAgent(c,recipient||null);
          const body=mentioned?data.text.slice(mentioned.prefix.length).replace(/^[\s：:，,]+/,''):data.text;
          const text=await messageWithAttachments(c,data.id,body,data.attachments);
          const result=await whenUnlocked(c,c=>recipient?enqueueDirect(c,recipient,text,data.id,allowAgentCreation):enqueueChat(c,text,data.id,allowAgentCreation));rememberSelection(p,chat);lastMessages.set(key,result);
          if(lastMessages.size>1000)lastMessages.delete(lastMessages.keys().next().value);
          json(200,result);return;
        }
        if(route==='/api/roster'){
          const result=withRosterState(c,()=>{
            if(data.rosterRevision!==undefined&&data.rosterRevision!==rosterRevision(c))throw failure('代理設定已在其他畫面更新，請重新開啟設定後再保存。',409);
            if(roster(c).some(a=>!data.agents?.some(b=>b.id===a.id)))throw failure('請由代理的 ⋯ 選單移除設定，以核對執行中工作。');
            return saveRoster(c,data.agents);
          });
          json(200,result);return;
        }
        if(route==='/api/chat'){
          if(data.agentId!=null&&!roster(c).some(agent=>agent.id===data.agentId))throw failure('找不到本專案的代理。',404);
          const next={folder:p.folder,id:'web-'+Date.now().toString(36)+'-'+randomBytes(4).toString('hex'),
            title:'新對話',createdAt:Date.now(),topicFor:data.agentId||legacyAgent};
          const extra=read(extraFile,[]);if(extra.length>=1000)throw failure('對話數量已達上限。');extra.push(next);write(extraFile,extra);
          // The native mod consumes this documented handoff file and registers the new conversation itself.
          write(path.join(home,'team-chat.json'),{folder:p.folder,chatId:next.id,requestId:randomUUID()});
          rememberSelection(p,next.id);json(200,{chat:next.id,project:p.id});return;
        }
        throw failure('找不到操作。',404);
      }
      if(req.method==='GET'&&['/','/index.html','/style.css','/app.js','/client.mjs','/format.mjs','/viewport.mjs','/activity.mjs','/message-list.mjs','/tasks.mjs','/blob.mjs','/outbox.mjs','/host-settings.mjs','/cards.mjs','/health.mjs','/search.mjs','/sheep.svg','/shepherd.svg','/manifest.webmanifest','/sw.js','/app-icon.svg','/icon-192.png','/icon-512.png','/apple-touch-icon.png'].includes(route)){
        if(url.pathname==='/herdr'){res.writeHead(302,{Location:'/herdr/'});res.end();return;}
        const name=route==='/'?'index.html':route.slice(1);res.writeHead(200,{'Content-Type':contentTypes[path.extname(name)]});res.end(readStatic(path.join(root,name)));return;
      }
      throw failure('找不到頁面。',404);
    }catch(e){json(e.status||400,{error:e.status?e.message:'操作失敗，請重新整理或查看主機紀錄。'});}
  });
  const timer=setInterval(()=>push.tick(notificationEvents).catch(()=>{}),15000);timer.unref();
  // A new version waits until nobody has written or answered for ten minutes.
  const quiet=()=>projects().every(p=>{try{return p.chats.every(chat=>[...transcriptSummary(ctx(p.folder,null,undefined,chat.id==='legacy'?null:chat.id)).latest.values()].every(line=>Date.now()-line.at>600_000));}catch{return true;}});
  const upkeep=setInterval(()=>updates.auto(quiet).catch(()=>{}),15*60_000);upkeep.unref();
  server.on('listening',()=>awake.status());server.on('close',()=>{clearInterval(timer);clearInterval(upkeep);awake.stop();});
  server.notificationEvents=notificationEvents;
  const close=server.close.bind(server);
  server.close=(...args)=>{for(const stop of [...streams])stop();return close(...args);};
  return server;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const config=read(path.join(root,'config.json'));
  if(!config)throw Error('Missing local web/config.json');
  const server=createServer(config);
  server.listen(config.port||48723,'127.0.0.1',()=>console.log('Herdr web listening on loopback; Tailnet identity required.'));
}
