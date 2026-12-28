import {requestJSON,createClientUpgrade,confirmedSend,settledDraft} from './client.mjs';
import {bindViewport,layoutDiagnostics} from './viewport.mjs';
import {formatMessage} from './format.mjs';
import {attentionItems,taskCards,taskSummary,taskLabels,collaborationUpdates,isCollaborationReceipt} from './tasks.mjs';
import {createMessageList} from './message-list.mjs';
import {agentActivity,replyProgress} from './activity.mjs';
import {blobLooks,createBlob} from './blob.mjs';
import {createOutbox} from './outbox.mjs';
import {mountHostSettings,modelName,sameModel,shortModel} from './host-settings.mjs';
import {mountCards,workLine} from './cards.mjs';
import {mountHealth} from './health.mjs';
import {mountSearch} from './search.mjs';
'use strict';
const $=id=>document.getElementById(id);
const UI_BUILD='20261228-client70',versionLabel=build=>'v'+(String(build).match(/client(\d+)$/)?.[1]||'?');
const legacyAgent='__coordinator__';
const providers={claude:'Claude',codex:'Codex',minimax:'MiniMax',antigravity:'Google / Antigravity',local:'本地模型'};
const providerName=value=>providers[value]||value||'代理';

function modelLabel(agent,terminal,last){
 if(terminal?.modelObserved&&terminal.model)return modelName(terminal.model);
 if(agent.local)return '本地模型 · '+agent.local.model;
 const preferred=agent.provider==='claude'?(agent.model||'claude-opus-5-5'):agent.model;
 if(preferred&&!sameModel(preferred,last?.model))return '下次：'+modelName(preferred);
 if(last?.provider===agent.provider&&last.model)return '上次：'+modelName(last.model);
 return providerName(agent.provider);
}
// The same answer as above the chat, for any member of any project.
function memberModel(project,id){
 const current=project.id===state.project&&!state.provisional,agent=project.agents.find(a=>a.id===id);
 const terminal=!current?null:agent?terminalFor(agent):state.terminals.find(t=>t.address===state.control?.terminal);
 const profile=agent||{provider:terminal?.provider||project.coordinatorProvider||'claude',model:project.coordinatorPreferredModel};
 return shortModel(modelLabel(profile,terminal,project.lastModels?.[id]));
}
const activeProject=()=>state?.projects.find(p=>p.id===selection.project);
const compactMode=matchMedia('(max-width:767px), (max-width:1023px) and (max-height:520px)');
const initialQuery=new URLSearchParams(location.search);
let state=null,selection={project:initialQuery.get('project'),chat:initialQuery.get('chat')},selectedAgent=initialQuery.get('agent'),details=false,editing=null,editingRevision=null,editingProject=null,editingAgent=null,navigation=0,revision=0;
const uploading=new Set(),postingHere=()=>uploading.has(draftKey());
const el=(tag,className,text)=>{const n=document.createElement(tag);if(className)n.className=className;if(text!==undefined)n.textContent=text;return n;};
let navSnapshot='',messageSnapshot='',checklistSnapshot='',attentionSnapshot='';
let olderMessages=[],historyBefore=null,historyLoading=false;
let updates=null,updatesKey='',updatesReady=false,updateTimer=null,pendingUpdate=false,refreshedAt=0;
function requestUpdate(){
 pendingUpdate=true;clearTimeout(updateTimer);
 updateTimer=setTimeout(()=>{
  if(document.hidden)return;
  // New lines come from files at once; terminal states follow a moment later.
  pendingUpdate=false;loadTimeline();refresh().finally(scheduleRefresh);
 },80);
}
function connectUpdates(){
 if(!('EventSource' in window)||!selection.project||!selection.chat||document.hidden)return;
 const key=selection.project;
 if(updates&&updatesKey===key)return;
 updates?.close();updatesReady=false;updatesKey=key;
 const stream=new EventSource('./api/events?'+new URLSearchParams(selection));updates=stream;
 stream.addEventListener('ready',()=>{if(updates!==stream)return;updatesReady=true;if(Date.now()-refreshedAt<2000)loadTimeline();else requestUpdate();});
 stream.addEventListener('change',()=>{if(updates===stream)requestUpdate();});
 stream.onerror=()=>{if(updates===stream){updatesReady=false;scheduleRefresh();}};
}
const projectById=id=>state?.projects.find(p=>p.id===id);
const looksByProject=new Map();
function lookOf(id,projectId=selection.project){
 const ids=[legacyAgent,...(projectById(projectId)?.agents||[]).map(a=>a.id)],key=ids.join();let saved=looksByProject.get(projectId);
 if(saved?.key!==key){saved={key,looks:blobLooks(ids)};looksByProject.set(projectId,saved);}
 return saved.looks.get(id||legacyAgent)||blobLooks([id]).get(id);
}
function avatar(id,projectId){const wrap=el('span','avatar');wrap.setAttribute('aria-hidden','true');wrap.append(createBlob(document,lookOf(id,projectId)));return wrap;}
function groupAvatar(group,projectId){const wrap=el('span','avatar group-avatar');wrap.setAttribute('aria-hidden','true');for(const id of group.members.slice(0,2))wrap.append(createBlob(document,lookOf(id,projectId)));return wrap;}
const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
// Only the large portrait on an empty conversation follows the pointer.
document.addEventListener('pointermove',event=>{
 if(reducedMotion.matches||event.pointerType!=='mouse'||$('welcome').hidden)return;
 const eyes=$('hero-portrait').querySelector('.blob-eyes');if(!eyes)return;
 const box=$('hero-portrait').getBoundingClientRect(),near=n=>Math.max(-1,Math.min(1,n/220));
 eyes.setAttribute('transform',`translate(${near(event.clientX-box.left-box.width/2)*3} ${near(event.clientY-box.top-box.height/2)*2.4})`);
},{passive:true});

const currentAgent=()=>state?.agents.find(a=>a.id===selectedAgent);
const groupKey=id=>'group:'+id;
const currentGroup=()=>state?.groups?.find(g=>groupKey(g.id)===selectedAgent);
const memberName=id=>state?.agents.find(a=>a.id===id)?.name||(id&&id!==legacyAgent?'已離開的成員':state?.coordinatorName||'領頭羊');
const partnerName=()=>currentGroup()?.name||memberName(selectedAgent);
const terminalFor=a=>state?.terminals.findLast(t=>t.agentId===a.id&&t.direct&&(!t.provider||t.provider===a.provider))||state?.terminals.findLast(t=>t.agentId===a.id&&!t.direct&&(!t.provider||t.provider===a.provider));
const activityFor=(a,t)=>agentActivity(t,{pending:!!a&&state?.pendingAgents?.includes(a.id),starting:!a&&state?.control?.phase==='starting'});
let progressSnapshot='';
function currentProgress(){
 const group=currentGroup();
 if(group){
  if(!group.speaking)return group.pending.length?{phase:'queued',who:group.pending[0],text:'正在叫 '+group.pending.map(memberName).join('、'),animate:true,action:'stop-group',id:group.id}:null;
  const next=group.pending.map(memberName).join('、');
  return{phase:'working',who:group.speaking,text:memberName(group.speaking)+' 正在輸入'+(next?'，接著是 '+next:''),animate:true,action:'stop-group',id:group.id};
 }
 const agent=currentAgent(),terminal=agent?terminalFor(agent):state?.terminals.find(t=>t.address===state.control?.terminal),name=memberName(selectedAgent);
 const progress=state?.provisional?null:replyProgress({messages:state?.messages,agentId:agent?.id||null,terminal,name,posting:postingHere(),taskControls:state?.taskControls,stopped:agent?state?.stoppedAgents?.includes(agent.id):state?.startupStopped||state?.startupUncertain});
 if(!progress)return null;
 const last=(state.messages||[]).findLast(m=>m.kind==='user'&&(agent?m.direct&&m.target===agent.id:!m.direct)),action=state.taskControls?.[last?.messageId];
 return{...progress,who:agent?.id||legacyAgent,...(['cancel','stop'].includes(action)?{action,id:last.messageId}:{})};
}
function renderReplyProgress(){
 const progress=currentProgress(),seconds=progress?.elapsedSeconds||0,elapsed=seconds>=60?Math.floor(seconds/60)+' 分 '+seconds%60+' 秒':seconds+' 秒';
 // Short waits need no explanation; a long one says what it is waiting for.
 const waitingText=progress?.reason&&seconds>=20?progress.reason+' · '+elapsed:'';
 const box=$('reply-progress'),key=JSON.stringify([progress&&{...progress,elapsedSeconds:undefined,lastProgressAt:undefined},selection,selectedAgent]);
 if(key===progressSnapshot){const clock=box.querySelector('.reply-wait');if(clock)clock.textContent=waitingText;return;}
 progressSnapshot=key;box.hidden=!progress;box.replaceChildren();if(!progress)return;
 box.dataset.phase=progress.phase;box.append(avatar(progress.who));
 const copy=el('div','reply-copy'),line=el('div','reply-line');line.append(el('span','',progress.text));
 if(progress.animate){const dots=el('span','reply-dots');dots.setAttribute('aria-hidden','true');for(let i=0;i<3;i++)dots.append(el('i'));line.append(dots);}
 copy.append(line);
 const clock=el('small','reply-wait',waitingText);clock.setAttribute('aria-hidden','true');copy.append(clock);
 box.append(copy);
 if(progress.stalled||progress.phase==='stopped'){const task=el('button','quiet-button','查看任務');task.type='button';task.onclick=()=>openTasks();box.append(task);}
 if(progress.action){
  const stop=el('button','quiet-button',progress.action==='stop-group'?'停止討論':progress.action==='cancel'?'取消':'停止');stop.type='button';
  stop.onclick=()=>progress.action==='stop-group'?stopDiscussion(progress.id,stop):taskAction(progress.id,progress.action,partnerName(),stop);box.append(stop);
 }
}
async function taskAction(id,action,owner,button){
 if(action==='stop'&&!confirm('停止「'+owner+'」正在執行的這一回合？已寫入的檔案會保留。'))return;
 button.disabled=true;
 try{const result=await api('task-action',{id,action});notice(result.status==='cancelled'?'已取消。':'已停止這一回合。');}
 catch(error){notice(error.message);}
 finally{await refresh();button.disabled=false;}
}
async function stopDiscussion(id,button){
 button.disabled=true;
 try{await api('group',{action:'stop',id});notice('討論已停止。正在說話的成員說完這句就停。');}
 catch(error){notice(error.message);}
 finally{await refresh();button.disabled=false;}
}
setInterval(()=>{if(!document.hidden&&state)renderReplyProgress();},1000);
const draftKey=(chat=selection.chat)=>`herdr-draft:${selection.project}:${chat}:${selectedAgent||'team'}`;
const attachmentsByDraft=new Map(),attachmentRetries=new Set(),uncertainSends=new Map();
const attachmentUploads=new WeakMap(),previewUrls=new Map();
function releaseAttachment(file){const url=previewUrls.get(file);if(url)URL.revokeObjectURL(url);previewUrls.delete(file);attachmentUploads.delete(file);}
const currentAttachments=()=>attachmentsByDraft.get(draftKey())||[];
const fileSizeLimit=15*1024*1024;
const fileCountLimit=4;
let attachmentSnapshot='';
function renderAttachments(){
 const files=currentAttachments(),key=JSON.stringify([draftKey(),postingHere(),files.map(f=>[f.name,f.size,f.lastModified,attachmentUploads.get(f)])]);
 if(key===attachmentSnapshot)return;
 attachmentSnapshot=key;
 const list=$('attachment-list');
 list.replaceChildren();
 list.hidden=!files.length;
 files.forEach((file,index)=>{
  const row=el('div','attachment-chip'),name=el('span','',file.name),remove=el('button','','×');
  if(/^image\/(png|jpeg|webp|gif|avif)$/.test(file.type)){
   if(!previewUrls.has(file))previewUrls.set(file,URL.createObjectURL(file));
   const preview=el('button','attachment-preview');preview.type='button';preview.setAttribute('aria-label','預覽附件 '+file.name);
   const image=el('img');image.src=previewUrls.get(file);image.alt='';preview.append(image);
   preview.onclick=()=>{$('attachment-preview-title').textContent=file.name;$('attachment-preview-image').src=previewUrls.get(file);$('attachment-preview-dialog').showModal();};
   row.append(preview);
  }
  name.title=file.name;remove.type='button';remove.disabled=postingHere();
  remove.setAttribute('aria-label','移除附件 '+file.name);
  remove.onclick=()=>{
   const key=draftKey(),next=files.filter((_,i)=>i!==index);
   releaseAttachment(file);
   if(next.length)attachmentsByDraft.set(key,next);else{attachmentsByDraft.delete(key);attachmentRetries.delete(key);}
   try{localStorage.removeItem(key+':pending');}catch{}
   updateSend();$('add-attachment').focus();
  };
  const copy=el('div','attachment-copy');copy.append(name);
  const upload=attachmentUploads.get(file);
  if(upload){
   const label=upload.state==='failed'?upload.error:upload.state==='complete'?'已上傳，等待傳送訊息':'上傳中 '+upload.percent+'%';
   copy.append(el('small','attachment-state'+(upload.state==='failed'?' failed':''),label));
   if(upload.state==='uploading'){const bar=el('progress');bar.max=100;bar.value=upload.percent;bar.setAttribute('aria-label',file.name+' 上傳進度');copy.append(bar);}
  }
  row.append(copy,remove);list.append(row);
 });
}
$('add-attachment').onclick=()=>$('attachment-input').click();
function addAttachments(files){
 const current=currentAttachments();
 if(!files.length)return false;
 if(postingHere()){notice('附件正在上傳，完成後再加入其他檔案。');return false;}
 if(!state?.project||state.projectAvailable===false){notice('請先開啟可使用的專案對話。');return false;}
 if(current.length+files.length>fileCountLimit){notice('每則訊息最多附 4 個檔案。');return false;}
 if(files.some(file=>file.size<1||file.size>fileSizeLimit)){notice('請選擇 15 MB 以內的非空檔案。');return false;}
 attachmentsByDraft.set(draftKey(),[...current,...files]);
 notice('');updateSend();
 return true;
}
$('attachment-input').onchange=event=>{
 const input=event.currentTarget,files=[...input.files];input.value='';addAttachments(files);
};
const fileDropArea=document.querySelector('main');let fileDragDepth=0;
const hasDraggedFiles=event=>[...(event.dataTransfer?.types||[])].includes('Files')||!!event.dataTransfer?.files?.length;
function clearFileDrag(){fileDragDepth=0;$('file-drop-hint').hidden=true;}
fileDropArea.addEventListener('dragenter',event=>{
 if(!hasDraggedFiles(event))return;
 event.preventDefault();fileDragDepth++;$('file-drop-hint').hidden=false;
});
fileDropArea.addEventListener('dragover',event=>{if(hasDraggedFiles(event)){event.preventDefault();event.dataTransfer.dropEffect='copy';}});
fileDropArea.addEventListener('dragleave',()=>{if(fileDragDepth){fileDragDepth--;if(!fileDragDepth)clearFileDrag();}});
fileDropArea.addEventListener('drop',event=>{
 if(!hasDraggedFiles(event))return;
 event.preventDefault();clearFileDrag();
 if(addAttachments([...event.dataTransfer.files])&&!compactMode.matches)$('draft').focus();
});
document.addEventListener('dragover',event=>{if(hasDraggedFiles(event))event.preventDefault();});
document.addEventListener('drop',event=>{if(hasDraggedFiles(event)){event.preventDefault();clearFileDrag();}});
document.addEventListener('dragend',clearFileDrag);window.addEventListener('blur',clearFileDrag);
document.addEventListener('keydown',event=>{if(event.key==='Escape')clearFileDrag();});
async function uploadFiles(scope,id,files,csrf){
 const names=[];
 for(const [slot,file] of files.entries()){
  notice(`正在上傳附件 ${slot+1}/${files.length}`);
  const query=new URLSearchParams({...scope,id,slot});
  attachmentUploads.set(file,{state:'uploading',percent:0});renderAttachments();
  try{
   const result=await new Promise((resolve,reject)=>{
    const request=new XMLHttpRequest();request.open('POST','./api/attachment?'+query);request.responseType='json';request.timeout=120000;
    request.setRequestHeader('Content-Type','application/octet-stream');request.setRequestHeader('X-Herdr-CSRF',csrf);request.setRequestHeader('X-Herdr-Filename',encodeURIComponent(file.name));
    request.upload.onprogress=event=>{attachmentUploads.set(file,{state:'uploading',percent:Math.min(100,Math.round(event.loaded/(event.lengthComputable?event.total:file.size)*100))});renderAttachments();};
    request.onload=()=>request.status>=200&&request.status<300&&request.response?.name?resolve(request.response):reject(Error(request.response?.error||'附件上傳失敗，請重試。'));
    request.onerror=()=>reject(Error('上傳連線中斷，請確認網路後重試。'));request.ontimeout=()=>reject(Error('上傳逾時，請確認網路後重試。'));request.onabort=()=>reject(Error('上傳已中止，可重新傳送。'));
    request.send(file);
   });
   attachmentUploads.set(file,{state:'complete',percent:100});renderAttachments();names.push(result.name);
  }catch(error){attachmentUploads.set(file,{state:'failed',error:error.message});renderAttachments();throw error;}
 }
 return names;
}
$('attachment-preview-close').onclick=()=>$('attachment-preview-dialog').close();
$('attachment-preview-dialog').addEventListener('close',()=>$('attachment-preview-image').removeAttribute('src'));
$('retry-upload').onclick=()=>$('composer').requestSubmit();
window.addEventListener('beforeunload',()=>{for(const file of previewUrls.keys())releaseAttachment(file);});
const coordinatorRecipient=()=>state.coordinatorAgentId||state.agents.find(a=>a.id==='starter')?.id||null;
function persistDraft(){try{localStorage.setItem(draftKey(),$('draft').value);}catch{}}
function restoreDraft(){
 try{$('draft').value=localStorage.getItem(draftKey())||'';}
 catch{$('draft').value='';}
 updateSend();
}
function renderOtherDrafts(){
 const list=$('other-drafts-list');list.replaceChildren();
 for(const chat of activeProject()?.chats||[]){
  if(chat.id===selection.chat)continue;
  const key=draftKey(chat.id);
  let draft;
  try{draft=localStorage.getItem(key)?.trim();}catch{}
  const count=attachmentsByDraft.get(key)?.length||0;
  if(!draft&&!count)continue;
  const button=el('button','',draft?Array.from(draft.split('\n',1)[0]).slice(0,45).join(''):`${count} 個附件`);
  button.type='button';button.onclick=()=>{$('team-dialog').close();switchChat(selection.project,chat.id,selectedAgent);};
  list.append(button);
 }
 $('other-drafts').hidden=!list.childElementCount;
}
function updateSend(){
 const unavailable=postingHere()||!state?.project||state?.projectAvailable===false;
 $('send').disabled=unavailable||(!$('draft').value.trim()&&!currentAttachments().length);
 $('add-attachment').disabled=unavailable;
 $('draft').readOnly=postingHere();
 $('retry-upload').hidden=postingHere()||!currentAttachments().length||!attachmentRetries.has(draftKey());
 renderAttachments();
 fitDraft();
}
function notice(text){$('notice').textContent=text;}
const clientUpgrade=createClientUpgrade({build:UI_BUILD,
 status:()=>({ready:!!state,hidden:document.hidden,offline:navigator.onLine===false,posting:uploading.size>0||outbox.busy(),navigating:!!state?.provisional,
  attachments:[...attachmentsByDraft.values()].some(files=>files.length),dialog:!!document.querySelector('dialog[open]'),
  pending:hasPendingSend(),editing:!!document.activeElement?.matches('input,textarea')&&!!document.activeElement.value,
  readingHistory:$('feed').scrollTop+$('feed').clientHeight<$('feed').scrollHeight-120}),
 saveDraft:()=>{try{const text=$('draft').value;localStorage.setItem(draftKey(),text);return localStorage.getItem(draftKey())===text;}catch{return false;}},
 storage:{getItem:key=>sessionStorage.getItem(key),setItem:(key,value)=>sessionStorage.setItem(key,value)},
 reload:()=>location.reload()
});
function hasPendingSend(){try{return !!localStorage.getItem(draftKey()+':pending');}catch{return true;}}
function reconcileUncertainSends(){
 for(const [id,sent]of uncertainSends){
  const receipt=confirmedSend({...sent.scope,id,agentId:sent.agentId},state);if(!receipt)continue;
  uncertainSends.delete(id);
  let saved,currentText;
  const current=draftKey()===sent.key;
  try{saved=JSON.parse(localStorage.getItem(sent.key+':pending')||'null');currentText=current?$('draft').value:localStorage.getItem(sent.key);}catch{continue;}
  const settled=settledDraft({pendingId:saved?.id,messageId:id,currentText,sentText:sent.text,currentFiles:attachmentsByDraft.get(sent.key)||[],sentFiles:sent.files});
  if(saved?.id!==id)continue;
  try{localStorage.removeItem(sent.key+':pending');}catch{}
  if(settled.files.length)attachmentsByDraft.set(sent.key,settled.files);else attachmentsByDraft.delete(sent.key);
  attachmentRetries.delete(sent.key);
  for(const file of sent.files)if(![...attachmentsByDraft.values()].some(files=>files.includes(file)))releaseAttachment(file);
  if(settled.clearText){try{if(localStorage.getItem(sent.key)===sent.text)localStorage.removeItem(sent.key);}catch{}if(current)$('draft').value='';}
  if(current)notice('已確認送出，不會重複傳送。');

 }
}

async function api(route,data,scope=selection){
 return requestJSON(route,{data,scope,csrfToken:state?.csrfToken,onBuild:build=>clientUpgrade.observe(build)});
}

let stateConnectionError=false;
const connectionTrouble=trouble=>{stateConnectionError=trouble;renderStatus();};
async function refresh(){
 const n=++revision,scope=selection,agent=selectedAgent,q=new URLSearchParams();
 q.set('timeline','1');
 if(agent)q.set('agent',agent);
 if(scope.project)q.set('project',scope.project);
 if(scope.chat)q.set('chat',scope.chat);
 else q.set('latest','1');
 const previous=state;
 if(previous?.project===scope.project&&previous.chat===scope.chat&&previous.messagesRevision&&Array.isArray(previous.messages)){
  q.set('messagesRevision',previous.messagesRevision);
  if(previous.timeline?.agent===(agent||legacyAgent)&&previous.timeline.revision)q.set('timelineRevision',previous.timeline.revision);
 }
 try{
  const result=await api('state?'+q);if(n!==revision)return;
  const before=state;
  if(before&&!Object.hasOwn(result,'messages')&&result.project===before.project&&result.chat===before.chat)result.messages=before.messages||[];
  if(before?.project===result.project&&before.timeline?.agent===result.timeline?.agent)result.timeline=keepTimeline(before.timeline,result.timeline);
  else{olderMessages=[];historyBefore=null;}
  const first=!before;
  state=result;selection={project:result.project||null,chat:result.chat||null};refreshedAt=Date.now();
  if(selectedAgent&&!currentAgent()&&!currentGroup())selectedAgent=null;
  if(state.agentWorkspace&&!selectedAgent)selectedAgent=coordinatorRecipient()||state.agents[0]?.id||null;
  rememberLocation(false);connectionTrouble(false);
  reconcileUncertainSends();
  render();rememberView();markSeen();
  connectUpdates();
  clientUpgrade.observe(result.uiBuild);
  if(first){restoreDraft();$('feed').scrollTop=$('feed').scrollHeight;}
  clientUpgrade.attempt();
  return true;
 }catch(e){if(n===revision){connectionTrouble(true);if(!state)$('members').replaceChildren(el('p','project-summary','暫時無法載入專案；請恢復主機連線，不必重建代理。'));}}
}
// A page the server left out because nothing changed keeps the one on screen;
// a new page must not drop the older messages that were already loaded.
function keepTimeline(before,next){
 if(!next||!before)return next;
 if(!Object.hasOwn(next,'messages'))return next.revision===before.revision?before:{...before};
 if(olderMessages.length)olderMessages=mergeTimeline(olderMessages,before.messages||[],next.messages);
 return next;
}
// Reads only files on the host, so it answers long before terminal states do.
async function loadTimeline(){
 const token=navigation,scope=selection,agent=selectedAgent,current=state?.timeline;if(!scope.project)return;
 const q=new URLSearchParams({project:scope.project,...(scope.chat?{chat:scope.chat}:{}),...(agent?{agent}:{}),...(current?.revision?{timelineRevision:current.revision}:{})});
 try{
  const result=await api('timeline?'+q);
  if(token!==navigation||result.project!==selection.project||result.timeline.agent!==(selectedAgent||legacyAgent)||!Object.hasOwn(result.timeline,'messages')||state.timeline?.revision===result.timeline.revision)return;
  const opening=!state.timeline?.revision;
  state.timeline=keepTimeline(state.timeline,result.timeline);
  render();if(opening)$('feed').scrollTop=$('feed').scrollHeight;
 }catch{}
}
function rememberLocation(push){
 const link=new URL(location.href);
 for(const [key,value]of [['project',selection.project],['chat',selection.chat],['agent',selectedAgent]])if(value)link.searchParams.set(key,value);else link.searchParams.delete(key);
 if(push&&link.href!==location.href)history.pushState(null,'',link);else history.replaceState(null,'',link);
}
// Every conversation opened in this window can be shown again at once.
const recentViews=new Map(),viewKey=(project,agent)=>project+'|'+(agent||legacyAgent);
function rememberView(){
 if(!state?.project||state.provisional)return;
 const key=viewKey(state.project,selectedAgent);recentViews.delete(key);recentViews.set(key,state);
 if(recentViews.size>40)recentViews.delete(recentViews.keys().next().value);
}
// What is already known about a conversation before the host answers.
function openingState(project,chat,agent){
 const shared={projects:state.projects,csrfToken:state.csrfToken,accountQuotas:state.accountQuotas,appOpen:state.appOpen,backendMode:state.backendMode,appVersion:state.appVersion,uiBuild:state.uiBuild,drive:state.drive,host:state.host,needs:state.needs};
 const saved=recentViews.get(viewKey(project.id,agent));
 const roster={agents:project.agents,sidebar:project.sidebar||undefined,groups:project.groups||[],agentWorkspace:project.agentWorkspace,coordinatorAgentId:project.coordinatorAgentId,coordinatorName:project.coordinatorName,coordinatorProvider:project.coordinatorProvider,coordinatorPreferredModel:project.coordinatorPreferredModel};
 if(saved&&saved.chat===chat)return{...saved,...shared,...roster,provisional:true};
 if(state.project===project.id&&state.chat===chat)return{...state,timeline:saved?.timeline||null,provisional:true};
 return{...shared,...roster,project:project.id,chat,projectAvailable:project.available,terminals:[],messages:[],control:null,checklist:{items:[]},collaborations:[],
  projectCollaborations:state.project===project.id?state.projectCollaborations:[],skillRequests:state.project===project.id?state.skillRequests:[],cards:state.project===project.id?state.cards:undefined,taskControls:{},pendingAgents:[],stoppedAgents:[],registrationPendingAgents:[],usage:[],
  timeline:saved?.timeline||null,provisional:true};
}
function switchAgent(id,focusDraft=true){switchChat(selection.project,selection.chat,id);if(focusDraft)$('draft').focus();}
// The click itself changes the screen. The host is asked afterwards, and only
// the newest click may still change what is shown.
async function switchChat(projectId,chat=null,agent=null,recordHistory=true){
 const project=projectById(projectId);if(!project)return;
 if(!agent&&project.agentWorkspace)agent=project.coordinatorAgentId||project.agents.find(a=>a.id==='starter')?.id||project.agents[0]?.id||null;
 if(agent===legacyAgent)agent=null;
 const target=chat||project.homes?.[agent||legacyAgent]||project.chats.at(-1)?.id||null,same=projectId===selection.project&&(agent||null)===(selectedAgent||null)&&target===selection.chat;
 document.body.classList.remove('show-sidebar');
 if(same){$('feed').scrollTop=$('feed').scrollHeight;return refresh();}
 persistDraft();navigation++;revision++;
 const moved=projectId!==selection.project||target!==selection.chat;
 state=openingState(project,target,agent);selection={project:projectId,chat:target};selectedAgent=agent||null;
 olderMessages=[];historyBefore=null;details=false;tasksShown=false;notice('');
 rememberLocation(recordHistory);restoreDraft();render();$('feed').scrollTop=$('feed').scrollHeight;
 loadTimeline();
 const loaded=refresh().finally(scheduleRefresh);
 if(moved)api('select',{...selection}).catch(()=>{});
 return loaded;
}
const seenSent=new Map();
function markSeen(){
 const owner=selectedAgent||legacyAgent,line=activeProject()?.previews?.[owner];
 if(!line?.unread||document.hidden||!document.hasFocus())return;
 const key=selection.project+'|'+owner;if(seenSent.get(key)===line.at)return;
 seenSent.set(key,line.at);line.unread=false;renderNav();
 api('seen',{owner,at:Date.now()}).catch(()=>seenSent.delete(key));
}
window.addEventListener('focus',()=>{if(state)markSeen();});
function mergeTimeline(...pages){
 const byId=new Map(pages.flat().map(message=>[message.timelineId,message]));
 return [...byId.values()].sort((a,b)=>a.timelineAt-b.timelineAt||a.timelineOrder-b.timelineOrder||a.timelineIndex-b.timelineIndex);
}
async function loadEarlier(until=null){
 const timeline=state?.timeline,agent=selectedAgent||legacyAgent,before=olderMessages.length?historyBefore:timeline?.before;
 if(historyLoading||state?.provisional||!before||timeline?.agent!==agent)return;
 const scope={...selection},button=$('earlier-messages');
 historyLoading=button.disabled=true;
 try{
  const page=await api('history?'+new URLSearchParams({...scope,agent,before,...(until?{until}:{})}));
  if(scope.project!==selection.project||page.agent!==(selectedAgent||legacyAgent))return;
  const feed=$('feed'),height=feed.scrollHeight,top=feed.scrollTop;
  olderMessages=mergeTimeline(page.messages,olderMessages,state.timeline.messages);
  historyBefore=page.before;
  render();feed.scrollTop=top+feed.scrollHeight-height;
 }catch(error){notice(error.message);}
 finally{historyLoading=button.disabled=false;}
}
$('earlier-messages').onclick=()=>loadEarlier();
const messageNode=id=>$('messages').querySelector('[data-message-key="'+CSS.escape('message:'+id)+'"]');
let openingFound=null;
async function openFound(found){
 openingFound=found;
 await switchChat(found.project,null,found.agent);
 const here=()=>openingFound===found&&found.project===selection.project&&found.agent===(selectedAgent||legacyAgent);
 // The conversation may still be arriving, or an earlier page may be on its way.
 for(let tries=0;here()&&!messageNode(found.key)&&(historyLoading||state?.provisional||state?.timeline?.agent!==found.agent)&&tries<60;tries++)await new Promise(done=>setTimeout(done,100));
 if(!here())return;
 if(!messageNode(found.key))await loadEarlier(found.key);
 if(!here())return;
 const node=messageNode(found.key);if(!node){notice('這則訊息現在找不到，請再搜尋一次。');return;}
 if(node.tagName==='DETAILS')node.open=true;
 node.scrollIntoView({block:'center'});node.classList.remove('found');void node.offsetWidth;node.classList.add('found');setTimeout(()=>node.classList.remove('found'),2600);
}
const search=mountSearch({$,el,api,when:time=>time?momentText(time):'',open:found=>openFound(found).catch(error=>notice(error.message)),place:({project:id,agent,kind,speaker})=>{
 const project=projectById(id),group=project?.groups?.find(item=>groupKey(item.id)===agent),name=who=>who===legacyAgent?project?.coordinatorName||'領頭羊':project?.agents.find(item=>item.id===who)?.name||'已離開的成員';
 return{title:(group?.name||name(agent))+(state.projects.length>1&&project?' · '+project.name:''),speaker:kind==='user'?'你':kind==='card'?'確認卡':speaker&&(group||speaker!==agent)?name(speaker):''};
}});
window.addEventListener('popstate',()=>{
 const params=new URLSearchParams(location.search);
 switchChat(params.get('project')||selection.project,params.get('chat'),params.get('agent'),false);
});
let menuContext=null,dragAgent=null;
const protectedAgent=id=>id==='starter'||id==='__coordinator__';
const sidebarPrefs=()=>state?.sidebar||{revision:0,order:[...(!state?.agentWorkspace?['__coordinator__']:[]),...(state?.agents||[]).map(a=>a.id)],pinned:[]};
const visibleAgentIds=()=>{const s=sidebarPrefs();return[...s.order.filter(id=>s.pinned.includes(id)),...s.order.filter(id=>!s.pinned.includes(id))];};
async function saveSidebar(order,pinned,focusId){try{await api('sidebar',{revision:sidebarPrefs().revision,order,pinned});await refresh();if(focusId)document.querySelector('.member[data-project="'+CSS.escape(selection.project)+'"][data-agent="'+CSS.escape(focusId)+'"] .member-more')?.focus();}catch(e){notice(e.message);await refresh();}}
async function reorderAgent(id,beforeId,after=false){const s=sidebarPrefs();if(s.pinned.includes(id)!==s.pinned.includes(beforeId)){notice('置頂代理保留在上方；請先取消置頂，再跨區排序。');return;}const order=visibleAgentIds().filter(x=>x!==id),at=order.indexOf(beforeId);if(at<0)return;order.splice(at+(after?1:0),0,id);await saveSidebar(order,s.pinned,id);}
async function stepAgent(id,direction){const s=sidebarPrefs(),ids=visibleAgentIds().filter(x=>s.pinned.includes(x)===s.pinned.includes(id)),at=ids.indexOf(id),target=ids[at+direction];if(!target)return;const order=visibleAgentIds(),a=order.indexOf(id),b=order.indexOf(target);[order[a],order[b]]=[order[b],order[a]];await saveSidebar(order,s.pinned,id);}
function closeAgentMenu(focus=true){if(!menuContext)return;const button=menuContext.button;menuContext=null;$('agent-menu').hidden=true;button?.setAttribute('aria-expanded','false');if(focus&&button?.isConnected)button.focus();}
function openMenu(id,button,fill){
 closeAgentMenu(false);menuContext={id,button};const menu=$('agent-menu');menu.replaceChildren();
 fill((text,action,disabled=false,danger=false)=>{const b=el('button','agent-menu-item'+(danger?' danger':''),text);b.type='button';b.setAttribute('role','menuitem');b.disabled=disabled;b.onclick=()=>{closeAgentMenu(false);action();};menu.append(b);},()=>menu.append(el('div','menu-divider')));
 menu.hidden=false;button.setAttribute('aria-expanded','true');const r=button.getBoundingClientRect(),w=216;menu.style.left=Math.max(8,Math.min(r.right-w,innerWidth-w-8))+'px';menu.style.top=Math.max(8,Math.min(r.bottom+5,innerHeight-menu.offsetHeight-8))+'px';menu.querySelector('button:not(:disabled)')?.focus();
}
function openAgentMenu(id,button){
 const group=state.groups?.find(g=>groupKey(g.id)===id);
 if(group){openMenu(id,button,(item,divider)=>{item('編輯群組',()=>editGroup(group));item('停止討論',()=>stopDiscussion(group.id,button),!group.speaking);divider();item('刪除群組…',()=>removeGroup(group),false,true);});return;}
 const a=id===legacyAgent?{id,name:state.coordinatorName||'領頭羊'}:state.agents.find(a=>a.id===id);if(!a)return;
 openMenu(id,button,(item,divider)=>{
  const prefs=sidebarPrefs(),pinned=prefs.pinned.includes(id);item(pinned?'取消置頂':'置頂',()=>saveSidebar(prefs.order,pinned?prefs.pinned.filter(x=>x!==id):[...prefs.pinned,id],id));
  item('設定',()=>openAgentSettings(id).catch(error=>notice(error.message)));item('重新命名',()=>{$('rename-error').textContent='';$('rename-name').value=a.name;$('rename-form').dataset.agent=id;$('rename-form').dataset.revision=state.rosterRevision;$('rename-form').dataset.project=selection.project;$('rename-dialog').showModal();$('rename-name').focus();},!state.rosterRevision);
  item('移至其他專案…',()=>openAgentAction(id,'move'),protectedAgent(id)||state.coordinatorAgentId===id||state.projects.length<2);
  const group=visibleAgentIds().filter(x=>prefs.pinned.includes(x)===pinned),position=group.indexOf(id);divider();item('向上移動',()=>stepAgent(id,-1),position<=0);item('向下移動',()=>stepAgent(id,1),position>=group.length-1);
  divider();item(protectedAgent(id)?'領頭羊不能刪除':'刪除代理…',()=>openAgentAction(id,'delete'),protectedAgent(id)||state.coordinatorAgentId===id,true);
 });
}
function openAgentAction(id,action,targetProject){const a=state.agents.find(a=>a.id===id);if(!a)return;const form=$('agent-action-form');form.dataset.agent=id;form.dataset.action=action;$('agent-action-title').textContent=action==='move'?'轉移 '+a.name:'刪除 '+a.name;$('agent-action-copy').textContent=action==='move'?'將引擎、模型與職責設定移至目的專案。原對話與檔案保留，目標專案使用自己的會話；不會複製登入資料。':'移除這個專案中的角色設定，停止已核對的閒置會話；原對話與專案檔案保留。';$('move-target-label').hidden=action!=='move';$('move-target').required=action==='move';$('move-target').disabled=action!=='move';$('move-target').replaceChildren();for(const p of state.projects.filter(p=>p.id!==state.project&&p.available!==false)){const o=el('option','',p.name);o.value=p.id;$('move-target').append(o);}if(targetProject)$('move-target').value=targetProject;$('agent-action-submit').textContent=action==='move'?'移至專案':'刪除代理';$('agent-action-error').textContent='';$('agent-action-dialog').showModal();}
async function openWorkerChat(project,worker,button){
 if(!worker)return;button.disabled=true;
 try{const result=await api('adopt-worker',{project:project.id,chat:worker.chat,terminal:worker.terminal});await refresh();await switchChat(project.id,worker.chat,result.agentId);}
 catch(error){notice(error.message);}
 finally{button.disabled=false;}
}
// One quiet line per conversation: what is happening now, or what was last said.
function rowLine(project,owner,group){
 const current=project.id===state.project,name=id=>project.agents.find(a=>a.id===id)?.name||project.coordinatorName||'領頭羊';
 if(group?.speaking)return{text:name(group.speaking)+' 正在輸入…',tone:'busy'};
 if(current&&!group&&!state.provisional){
  const agent=project.agents.find(a=>a.id===owner),terminal=agent?terminalFor(agent):state.terminals.find(t=>t.address===state.control?.terminal);
  if(terminal?.status?.state==='blocked')return{text:'需要你確認',tone:'alert'};
  if(state.registrationPendingAgents?.includes(owner))return{text:'啟動結果待核對',tone:'alert'};
  const activity=activityFor(agent,terminal);
  if(activity)return{text:activity==='starting'?'啟動中…':'正在處理…',tone:'busy'};
 }
 const line=project.previews?.[owner],work=!group&&workLine(project.work?.[owner],line);
 if(work)return{...work,unread:!!line?.unread&&!(current&&owner===(selectedAgent||legacyAgent))};
 if(!line?.text)return{text:group?group.members.map(name).join('、'):'還沒開始聊',tone:''};
 const said=line.kind==='user'?'你：':line.kind==='peer'?(line.from===owner?'問 '+name(line.to):name(line.from))+'：':group&&line.agentId?name(line.agentId)+'：':'';
 return{text:said+line.text,tone:'',unread:!!line.unread&&!(current&&owner===(selectedAgent||legacyAgent))};
}
function navEntries(query){
 const entries=[],add=entry=>entries.push({...entry,signature:JSON.stringify(entry)}),match=text=>!query||text.toLocaleLowerCase().includes(query);
 for(const project of state?.projects||[]){
  const lead=project.agentWorkspace?[]:[{id:legacyAgent,name:project.coordinatorName||'領頭羊',provider:project.coordinatorProvider}],members=[...lead,...project.agents],whole=match(project.name),prefs=project.sidebar||{order:members.map(a=>a.id),pinned:[]};
  const order=[...prefs.order.filter(id=>prefs.pinned.includes(id)),...prefs.order.filter(id=>!prefs.pinned.includes(id))];
  const rows=[...order.map(id=>members.find(a=>a.id===id)).filter(a=>a&&(whole||match(a.name+' '+providerName(a.local?'local':a.provider)))).map(a=>({id:a.id,name:a.name,pinned:prefs.pinned.includes(a.id)})),
   ...(project.groups||[]).filter(g=>whole||match(g.name)).map(g=>({id:groupKey(g.id),name:g.name,group:g}))];
  const workers=(project.temporaryWorkers||[]).filter(w=>whole||match(w.name));
  if(query&&!rows.length&&!workers.length&&!whole)continue;
  const current=project.id===selection.project;
  add({key:'project:'+project.id,kind:'project',project:project.id,name:project.name,available:project.available!==false});
  for(const row of rows)add({key:'row:'+project.id+':'+row.id,kind:'row',project:project.id,current,active:current&&row.id===(selectedAgent||legacyAgent),look:row.group?row.group.members.slice(0,2):lookOf(row.id,project.id),...row,model:row.group?'':memberModel(project,row.id),line:rowLine(project,row.id,row.group)});
  for(const w of workers)add({key:'worker:'+w.terminal,kind:'worker',project:project.id,terminal:w.terminal,name:w.name,line:{text:({working:'正在處理…',blocked:'需要你確認'})[w.status?.state]||'臨時幫手，點一下直接對話',tone:({working:'busy',blocked:'alert'})[w.status?.state]||''}});
 }
 return entries;
}
const navRecords=new WeakMap();
function createNavNode(entry){
 if(entry.kind==='project'){
  const row=el('div','project-title-row'),caption=el('button','project-caption'),add=el('button','project-action','＋'),edit=el('button','project-action project-edit','✎');
  caption.type=add.type=edit.type='button';caption.append(el('span','project-name'));caption.dataset.project=edit.dataset.editProject=entry.project;
  caption.onclick=()=>switchChat(entry.project);edit.setAttribute('aria-haspopup','dialog');edit.title='編輯專案';edit.onclick=()=>openProjectEditor(entry.project);
  add.title='加入成員或建立群組';add.setAttribute('aria-haspopup','menu');add.onclick=()=>openAddMenu(add,entry.project);
  caption.ondragover=e=>{if(dragAgent&&entry.project!==selection.project&&!protectedAgent(dragAgent)){e.preventDefault();caption.classList.add('drag-over');}};caption.ondragleave=()=>caption.classList.remove('drag-over');
  caption.ondrop=e=>{e.preventDefault();caption.classList.remove('drag-over');if(dragAgent&&entry.project!==selection.project)openAgentAction(dragAgent,'move',entry.project);};
  row.append(caption,add,edit);updateNavNode(row,entry);return row;
 }
 const row=el('div','member'),main=el('button','member-main'),copy=el('span','member-copy');main.type='button';
 const head=el('span','member-head');head.append(el('span','member-name'),el('span','member-model'));copy.append(head,el('span','member-line'));main.append(el('span','member-portrait'),copy,el('span','unread-dot'));row.append(main);
 row.dataset.project=entry.project;const live=()=>navRecords.get(row);
 if(entry.kind==='worker'){
  row.classList.add('temporary-worker');row.dataset.worker=entry.terminal;
  main.onclick=()=>{const project=projectById(entry.project);openWorkerChat(project,project?.temporaryWorkers?.find(w=>w.terminal===entry.terminal),main);};
 }else{
  row.dataset.agent=entry.id;main.onclick=()=>switchChat(entry.project,null,entry.id);
  main.onkeydown=e=>{if(live().current&&!entry.group&&e.altKey&&['ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();stepAgent(entry.id,e.key==='ArrowUp'?-1:1);}};
  const more=el('button','member-more','⋯');more.type='button';more.setAttribute('aria-haspopup','menu');more.setAttribute('aria-expanded','false');
  more.onclick=()=>menuContext?.id===entry.id?closeAgentMenu():openAgentMenu(entry.id,more);row.append(more);
  const movable=()=>live().current&&!entry.group;
  row.ondragstart=e=>{if(!movable()){e.preventDefault();return;}dragAgent=entry.id;row.classList.add('dragging');e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('application/x-herdr-agent',entry.id);closeAgentMenu(false);};
  row.ondragend=()=>{dragAgent=null;row.classList.remove('dragging');document.querySelectorAll('.drag-over').forEach(n=>n.classList.remove('drag-over'));};
  row.ondragover=e=>{if(dragAgent&&dragAgent!==entry.id&&movable()){e.preventDefault();row.classList.add('drag-over');row.dataset.drop=e.clientY>row.getBoundingClientRect().top+row.offsetHeight/2?'after':'before';}};
  row.ondragleave=()=>row.classList.remove('drag-over');row.ondrop=e=>{e.preventDefault();row.classList.remove('drag-over');if(dragAgent&&dragAgent!==entry.id&&movable())reorderAgent(dragAgent,entry.id,row.dataset.drop==='after');};
 }
 updateNavNode(row,entry);return row;
}
// Rows are updated in place. Rebuilding them while members are busy would
// swallow a click that lands between mouse down and mouse up.
function updateNavNode(row,entry){
 const before=navRecords.get(row);navRecords.set(row,entry);
 if(entry.kind==='project'){
  row.querySelector('.project-name').textContent=entry.name;row.querySelector('.project-caption').setAttribute('aria-label','專案：'+entry.name);
  const [add,edit]=row.querySelectorAll('.project-action');add.disabled=edit.disabled=!entry.available;add.setAttribute('aria-label','在「'+entry.name+'」加入成員或建立群組');edit.setAttribute('aria-label','編輯專案：'+entry.name);return;
 }
 const main=row.querySelector('.member-main'),line=row.querySelector('.member-line');
 row.classList.toggle('active',!!entry.active);row.classList.toggle('pinned',!!entry.pinned);row.classList.toggle('unread',!!entry.line.unread);row.draggable=entry.kind==='row'&&entry.current&&!entry.group;
 if(!before||JSON.stringify(before.look)!==JSON.stringify(entry.look))row.querySelector('.member-portrait').replaceChildren(entry.group?groupAvatar(entry.group,entry.project):avatar(entry.id||entry.terminal,entry.project));
 row.querySelector('.member-name').textContent=entry.name;const model=row.querySelector('.member-model');model.textContent=model.title=entry.model||'';model.hidden=!entry.model;line.textContent=entry.line.text;line.dataset.tone=entry.line.tone;
 main.setAttribute('aria-pressed',String(!!entry.active));main.setAttribute('aria-label',entry.name+(entry.model?'，'+entry.model:'')+(entry.pinned?'，已置頂':'')+(entry.line.unread?'，有新訊息':''));main.setAttribute('aria-description',entry.line.text);
 const more=row.querySelector('.member-more');if(more){more.hidden=!entry.current;more.setAttribute('aria-label',entry.name+'的操作選單');}
}
const reconcileNav=createMessageList($('members'),{create:createNavNode,update:updateNavNode});
// Everything that waits for the owner, from every project, above the chat list.
let needsSnapshot='',needsOpen=false;
function renderNeeds(){
 const here=attentionItems(state).map(item=>({type:'blocked',id:item.id,project:state.project,agentId:item.agentId||legacyAgent,text:'停在登入或權限確認，請到 Mac 上處理'}));
 const items=[...(state.needs||[]).filter(item=>state.provisional||item.type!=='blocked'||item.project!==state.project),...(state.provisional?[]:here)],key=JSON.stringify([items,needsOpen,state.projects.map(p=>[p.id,p.name,p.agents.map(a=>a.name)])]);
 if(key===needsSnapshot)return;needsSnapshot=key;
 const box=$('needs');box.hidden=!items.length;box.replaceChildren();if(!items.length)return;
 box.append(el('h2','','需要你處理'));
 for(const item of needsOpen?items:items.slice(0,3)){
  const project=projectById(item.project),row=el('button','need');row.type='button';
  row.append(el('strong','',project?.agents.find(a=>a.id===item.agentId)?.name||project?.coordinatorName||'領頭羊'),el('small','',item.text+(item.project!==selection.project&&project?'（'+project.name+'）':'')));
  row.onclick=()=>openNeed(item);box.append(row);
 }
 if(items.length>3){const more=el('button','need-more',needsOpen?'收合':'還有 '+(items.length-3)+' 件');more.type='button';more.onclick=()=>{needsOpen=!needsOpen;renderNeeds();};box.append(more);}
}
async function openNeed(item){
 await switchChat(item.project,null,item.agentId);
 const card=$('messages').querySelector('[data-card="'+CSS.escape(item.id)+'"]');
 if(card)card.scrollIntoView({block:'center'});else $('feed').scrollTop=item.type==='blocked'||item.type==='skill'?0:$('feed').scrollHeight;
}
function renderNav(){
 if(!state)return;
 renderNeeds();
 const query=$('search').value.toLocaleLowerCase().trim(),entries=navEntries(query),key=JSON.stringify(entries.map(e=>e.signature));
 if(key===navSnapshot)return;navSnapshot=key;
 reconcileNav('nav',entries);
 const empty=$('nav-empty');empty.hidden=entries.length>0;empty.textContent=query?'沒有這個名字的專案或成員。':'按右上角 ＋ 建立第一個專案。';
}
function openAddMenu(button,projectId=selection.project){
 const project=projectById(projectId),run=async action=>{if(projectId!==selection.project)await switchChat(projectId);action();};
 openMenu('add:'+(projectId||''),button,(item,divider)=>{
  if(project){item('新增成員',()=>run(()=>editAgent()));item('建立群組',()=>run(()=>editGroup()),(project.agents||[]).length<2);}
  if(button.id==='add-menu'){if(project)divider();item('新增專案',openNewProject);}
 });
}
let editingGroup=null;
function editGroup(group=null){
 editingGroup={id:group?.id||null,project:selection.project};
 $('group-title').textContent=group?'編輯群組':'建立群組';$('group-name').value=group?.name||'';$('group-error').textContent='';$('group-delete').hidden=!group;$('group-save').textContent=group?'保存':'建立群組';
 const list=$('group-members');list.replaceChildren();
 for(const agent of state.agents){
  const label=el('label','group-member'),box=el('input');box.type='checkbox';box.value=agent.id;box.checked=!!group?.members.includes(agent.id);
  label.append(box,avatar(agent.id),el('span','',agent.name));list.append(label);
 }
 $('group-dialog').showModal();$('group-name').focus();
}
async function removeGroup(group){
 if(!confirm('刪除群組「'+group.name+'」？成員和各自的對話都會保留。'))return;
 try{await api('group',{action:'remove',id:group.id});if($('group-dialog').open)$('group-dialog').close();if(selectedAgent===groupKey(group.id))await switchChat(selection.project);else await refresh();}
 catch(error){if($('group-dialog').open)$('group-error').textContent=error.message;else notice(error.message);}
}
function renderAttention(){
 const items=attentionItems(state),key=JSON.stringify([selection,items]);$('attention-panel').hidden=!items.length;
 if(key===attentionSnapshot)return;attentionSnapshot=key;$('attention-items').replaceChildren();
 for(const a of items){const row=el('div','attention-item');row.append(el('strong','',a.name),el('p','',a.detail));const action=el('button','','查看處理方式');action.type='button';action.onclick=()=>{switchAgent(a.agentId,false);$('permission-agent').textContent=a.name;$('permission-terminal').textContent=a.id;$('permission-command').textContent='~/.local/bin/hc attach '+a.id;$('permission-dialog').showModal();};row.append(action);$('attention-items').append(row);}
}
function prepareTaskDraft(task){
 if(postingHere())return;
 const checklistTask=task.kind==='checklist';
 const recipient=checklistTask?coordinatorRecipient():task.agentId;
 if(recipient&&!state.agents.some(agent=>agent.id===recipient)){
  notice('原代理已不在此專案，請先選擇接手的代理。');
  return;
 }
 if(selectedAgent!==recipient)switchAgent(recipient,false);
 const input=$('draft');
 if(input.value.trim()){
  notice('這段對話已有草稿，請先處理草稿再載入任務。');
  input.focus();
  return;
 }
 const key=draftKey()+':pending';
 try{
  const pending=JSON.parse(localStorage.getItem(key)||'null');
  if(!checklistTask&&pending?.id===task.id.slice('message:'.length))localStorage.removeItem(key);
  else if(pending){
   notice('上一筆送出結果尚未確認，請先查看對話狀態。');
   return;
  }
 }catch{}
 const resume='請接續以下中斷的任務。先檢查目前已完成的內容和檔案，再繼續未完成的部分。\n\n';
 const decision=`關於「${task.title}」，我的回覆如下。請先核對我確認的範圍，再依已確認的內容安排下一步。\n\n`;
 input.value=checklistTask?decision:task.phase==='stopped'?resume+task.title:task.title;
 persistDraft();updateSend();input.focus();
 notice(input.value.length>12000?'已載入草稿。送出前請把內容縮短到 12000 字。':'已載入草稿，編輯好再送出。');
}
let artifactRequest=0;
async function openArtifact(task,artifact){
 const token=++artifactRequest;
 const query=new URLSearchParams({...selection,kind:task.kind,id:task.id.slice(task.id.indexOf(':')+1),index:artifact.index});
 const url=mode=>'./api/artifact?'+query+'&mode='+mode;
 const dialog=$('artifact-dialog'),image=$('artifact-image'),text=$('artifact-text'),download=$('artifact-download'),drive=$('artifact-drive');
 $('artifact-title').textContent=artifact.name;
 $('artifact-status').textContent='正在核對驗收檔案…';
 image.hidden=text.hidden=download.hidden=drive.hidden=true;
 drive.removeAttribute('href');
 image.removeAttribute('src');text.textContent='';
 dialog.showModal();
 try{
  const result=await api(url('preview').slice('./api/'.length));
  if(token!==artifactRequest||!dialog.open)return;
  if(result.kind==='image'){
   image.onerror=()=>{if(token===artifactRequest){image.hidden=true;$('artifact-status').textContent='無法顯示圖片，檔案可能已變更。';}};
   image.alt=result.name;image.src=url('image');image.hidden=false;
  }else if(result.kind==='text'){
   text.textContent=result.text;text.hidden=false;
  }
  download.href=url('download');download.hidden=false;
  if(result.canOpenInDrive){drive.href=url('drive');drive.hidden=false;}
  $('artifact-status').textContent=result.truncated?'顯示前 256 KB，完整內容請下載。':result.kind==='download'?'這個格式可下載查看。':'';
 }catch(error){if(token===artifactRequest&&dialog.open)$('artifact-status').textContent=error.message;}
}
$('artifact-close').onclick=()=>$('artifact-dialog').close();
$('artifact-dialog').addEventListener('close',()=>{artifactRequest++;$('artifact-image').removeAttribute('src');});
// Progress stays out of the conversation until the user asks for it.
let tasksShown=false;
function openTasks(id){
 const panel=$('task-checklist');
 tasksShown=true;renderTasks();
 if(panel.hidden){tasksShown=false;notice('目前沒有需要追蹤的任務。');return;}
 panel.open=true;
 const card=id&&[...$('task-items').children].find(node=>node.dataset.id===id);
 if(card)card.open=true;
 (card?.querySelector('summary')||$('task-summary')).focus({preventScroll:true});
 (card||panel).scrollIntoView({block:'start'});
}
$('show-tasks').onclick=()=>{$('team-dialog').close();openTasks();};
$('task-checklist').addEventListener('toggle',event=>{if(!event.currentTarget.open&&tasksShown){tasksShown=false;renderTasks();}});
function renderTasks(){
 const tasks=taskCards(state,selectedAgent),totals=taskSummary(tasks),key=JSON.stringify([selection,selectedAgent,tasks]);
 $('task-checklist').hidden=!tasks.length||!tasksShown;
 $('show-tasks').hidden=!tasks.length;
 const segments=[[totals.attention,'待處理'],[totals.review,'待驗收'],[totals.active,'執行或排隊'],[totals.verified,'已驗收'],[totals.replied,'已回覆'],[totals.unconfirmed,'回覆未核對']];
 $('task-summary').textContent=['任務進度',...segments.filter(([n])=>n).map(([n,label])=>n+' '+label)].join(' · ');
 if(key===checklistSnapshot)return;checklistSnapshot=key;const open=new Set([...$('task-items').querySelectorAll('details[open]')].map(n=>n.dataset.id));$('task-items').replaceChildren();
 const rank={blocked:0,pending:1,review:2,working:3,queued:4,dispatching:5,stopped:6,unconfirmed:7,replied:8,done:9,cancelled:10};
 for(const task of tasks.sort((a,b)=>rank[a.phase]-rank[b.phase])){const row=el('details','progress-card');row.dataset.id=task.id;row.dataset.phase=task.phase;row.open=open.has(task.id);const summary=el('summary'),title=el('span','task-title',task.title.slice(0,140)),badge=el('span','task-badge',taskLabels[task.phase]);summary.append(title,badge);row.append(summary,el('p','task-owner',(task.source?task.source+' → ':'')+task.owner));
  if(task.title.length>140)row.append(el('p','task-description','任務內容：'+task.title));
  if(task.acceptance)row.append(el('p','','驗收條件：'+task.acceptance));if(task.verification)row.append(el('p','','驗收結果：'+task.verification));if(task.detail)row.append(el('p','',task.detail));
  if(task.phase==='review')row.append(el('p','','代理已回報，等待交付者核對；尚未驗收完成。'));
  for(const artifact of task.artifacts||[]){
   const button=el('button','artifact-button',artifact.name);
   button.type='button';button.setAttribute('aria-label','查看成果 '+artifact.name);
   button.onclick=()=>openArtifact(task,artifact);row.append(button);
  }
  const canReply=task.kind==='checklist'&&['pending','blocked'].includes(task.phase);
  if(canReply||task.canPrepareDraft){
   const button=el('button','',canReply?'準備回覆給領頭羊':task.phase==='cancelled'?'重新編輯':'準備接續');
   button.type='button';button.onclick=()=>prepareTaskDraft(task);row.append(button);
  }else if(task.kind!=='checklist'){
   const button=el('button','','前往代理對話');
   button.type='button';button.onclick=()=>switchAgent(task.agentId||null,false);row.append(button);
  }
  if(task.action){
   const button=el('button','task-action',task.action==='cancel'?'取消排隊':'停止執行');
   button.type='button';button.onclick=()=>{
    taskAction(task.id.slice('message:'.length),task.action,task.owner,button);
   };row.append(button);
  }$('task-items').append(row);
 }
}
let collaborationSnapshot='',collaborationExpanded=false,collaborationScope='';
const reconcileCollaborations=createMessageList($('collaboration-items'),{
 create:entry=>{const row=el('article','collaboration-update');updateCollaborationNode(row,entry);return row;},
 update:updateCollaborationNode
});
function updateCollaborationNode(row,entry){
 const task=entry.task;row.dataset.job=task.id;row.dataset.phase=task.phase;
 let open=row.querySelector('button');
 if(!open){open=el('button','collaboration-line');open.type='button';open.append(el('strong'),el('span','collaboration-title'),el('span','task-badge'));row.append(open);}
 open.querySelector('strong').textContent=task.source+' → '+task.owner;
 open.querySelector('.collaboration-title').textContent=task.title||'協作任務';
 open.querySelector('.task-badge').textContent=taskLabels[task.phase];
 open.title=task.detail;
 open.onclick=async()=>{if(task.chat&&task.chat!==selection.chat)await switchChat(selection.project,task.chat,selectedAgent);openTasks('job:'+task.id);};
}
const runningCollaborations=()=>{const updates=collaborationUpdates(state,selectedAgent,{expanded:collaborationExpanded});return{...updates,rows:updates.rows.filter(t=>t.phase!=='done')};};
function renderCollaborationUpdates(){
 const scope=selection.project+':'+selectedAgent;
 if(scope!==collaborationScope){collaborationScope=scope;collaborationExpanded=false;}
 const updates=runningCollaborations(),key=JSON.stringify([selection,selectedAgent,collaborationExpanded,updates]);
 if(key===collaborationSnapshot)return false;collaborationSnapshot=key;
 $('collaboration-progress').hidden=!updates.rows.length;
 const labels=updates.rows.map(t=>t.owner+' '+taskLabels[t.phase]);
 $('collaboration-summary').textContent=labels.join(' · ');
 $('collaboration-more').hidden=!updates.remaining&&!collaborationExpanded;
 $('collaboration-more').textContent=collaborationExpanded?'收合協作':'顯示其餘 '+updates.remaining+' 項協作';
 $('collaboration-more').setAttribute('aria-expanded',String(collaborationExpanded));
 reconcileCollaborations(JSON.stringify([selection,selectedAgent]),updates.rows.map(task=>({key:task.key,task,signature:JSON.stringify(task)})));
 return true;
}
$('collaboration-more').onclick=()=>{collaborationExpanded=!collaborationExpanded;collaborationSnapshot='';renderCollaborationUpdates();};
const shownSkillRequests=new Set();let selectedSkillRequest=null;
function openSkillConsent(request){
 selectedSkillRequest=request;const list=$('skill-consent-details');list.replaceChildren();
 for(const [label,value]of [['代理',request.agentName],['名稱',request.spec.name],['來源',request.spec.source],['版本',request.spec.version],['安裝位置',request.spec.destination],['用途與權限',request.spec.reason]])list.append(el('dt','',label),el('dd','',value));
 $('skill-consent-error').textContent='';$('skill-approve').disabled=false;$('skill-deny').disabled=false;
 shownSkillRequests.add(request.id);if(!$('skill-consent').open)$('skill-consent').showModal();$('skill-deny').focus();
}
$('skill-consent-close').onclick=()=>$('skill-consent').close();
for(const [button,decision]of [['skill-approve','approve'],['skill-deny','deny']])$(button).onclick=async()=>{
 const request=selectedSkillRequest,scope={...selection};if(!request)return;
 $('skill-approve').disabled=true;$('skill-deny').disabled=true;
 try{await api('skill-decision',{...scope,chat:request.chat||scope.chat,id:request.id,decision});$('skill-consent').close();await refresh();}
 catch(error){$('skill-consent-error').textContent=error.message;$('skill-approve').disabled=false;$('skill-deny').disabled=false;}
};
function renderSkillRequests(agent){
 const pending=(state.skillRequests||[]).filter(r=>r.status==='pending'&&r.agentId===agent?.id);
 const node=$('skill-requests');node.replaceChildren();node.hidden=!pending.length;
 for(const request of pending){const card=el('div','skill-request');card.append(el('p','',request.agentName+' 想安裝 Skill：'+request.spec.name));const button=el('button','','檢視安裝請求');button.type='button';button.onclick=()=>openSkillConsent(request);card.append(button);node.append(card);}
 const next=pending.find(r=>!shownSkillRequests.has(r.id));
 if(next&&!document.querySelector('dialog[open]'))openSkillConsent(next);
}
function updateMessageNode(row,entry,previous){
 row.dataset.messageKey=entry.key;
 if(entry.kind!=='message'){if(entry.text!==previous?.text)row.textContent=entry.text;return;}
 if(entry.variant==='peer'){
  if(!previous){const summary=el('summary'),line=el('span','peer-line');summary.append(avatar(entry.m.from),el('strong','peer-route'),line);row.className='peer-exchange';row.append(summary);}
  row.querySelector('.peer-route').textContent=entry.role;row.querySelector('.peer-line').textContent=entry.text.replace(/\s+/g,' ');
  const body=formatMessage(document,entry.text),old=row.querySelector('.message-text');if(old)old.replaceWith(body);else row.append(body);return;
 }
 if(entry.variant==='card'){row.className='message card';row.replaceChildren(cards.content(entry.m.card));return;}
 if(!previous||entry.variant!==previous.variant||entry.speaker!==previous.speaker){
  row.className='message '+entry.variant;row.replaceChildren();
  if(entry.speaker)row.append(avatar(entry.speaker));
  const bubble=el('div','message-bubble');if(entry.role)bubble.append(el('div','message-role'));
  bubble.append(el('div','message-foot'));row.append(bubble);previous=null;
 }
 if(entry.m.messageId)row.dataset.messageId=entry.m.messageId;
 const bubble=row.querySelector('.message-bubble'),foot=bubble.querySelector('.message-foot');
 if(!previous||entry.meta!==previous.meta){
  const role=bubble.querySelector('.message-role');if(role)role.textContent=entry.role;
  foot.replaceChildren();
  if(entry.receiptLabel)foot.append(el('span','message-receipt',entry.receiptLabel));
  if(entry.m.time)foot.append(el('time','message-time',clockText(entry.m.time)));
  if(entry.original){
   const task=el('button','original-task','查看原任務');task.type='button';
   task.onclick=async()=>{
    const m=entry.m,id=m.collaborationId?'job:'+m.collaborationId:entry.user?'message:'+m.messageId:null;
    await switchChat(selection.project,m.sourceChat,selectedAgent);
    if(selection.chat===m.sourceChat)openTasks(id);
   };foot.append(task);
  }
  if(entry.retry){
   const again=el('button','quiet-button','再送一次'),drop=el('button','quiet-button','移除');again.type=drop.type='button';
   again.onclick=()=>deliver(entry.m.messageId);drop.onclick=()=>{outbox.remove(entry.m.messageId);render();};foot.append(again,drop);
  }
 }
 if(!previous||entry.text!==previous.text){
  const body=formatMessage(document,entry.text),old=bubble.querySelector('.message-text');
  if(old)old.replaceWith(body);else foot.before(body);
 }
}
function createMessageNode(entry){
 const node=entry.kind==='message'?el(entry.variant==='peer'?'details':'article'):el(entry.kind==='day'?'p':'div',entry.kind==='day'?'conversation-date':'details-note');
 updateMessageNode(node,entry,null);return node;
}
const clockText=time=>new Date(time).toLocaleTimeString('zh-TW',{hour:'2-digit',minute:'2-digit',hour12:false});
function momentText(time){
 const date=new Date(time),day=new Date(date).setHours(0,0,0,0),days=Math.round((new Date().setHours(0,0,0,0)-day)/86400000);
 return(days===0?'今天':days===1?'昨天':date.toLocaleDateString('zh-TW',date.getFullYear()===new Date().getFullYear()?{month:'numeric',day:'numeric'}:undefined))+' '+clockText(time);
}
const cards=mountCards({$,el,api,avatar,momentText,memberName,getState:()=>state,refresh,askChange:text=>{
 if(!$('draft').value.trim()){$('draft').value=text;persistDraft();}
 updateSend();$('draft').focus();
}});
const reconcileMessages=createMessageList($('messages'),{create:createMessageNode,update:updateMessageNode});
// Shown only when something needs attention; a healthy host stays quiet.
function renderStatus(){
 const agent=currentAgent(),live=agent?terminalFor(agent):state?.terminals.find(t=>t.address===state.control?.terminal);
 const text=stateConnectionError?'連線暫時中斷，正在重新連線':!state?'正在連線…':state.provisional?'':state.coreError||
  (!state.project?'':!state.appOpen?(state.backendMode==='background'?'背景服務沒有在運作，訊息會先排著等':'請在主機開啟 Herdr，面板才會處理訊息'):currentGroup()?'':
   agent?(state.registrationPendingAgents?.includes(agent.id)?'啟動結果待核對':state.stoppedAgents?.includes(agent.id)?agent.name+' 沒有成功啟動':''):
   state.startupUncertain?'啟動結果尚未確認，已暫停重試；請在主機核對原代理':state.startupStopped?'總控啟動已停止，等待你重新開啟':live&&state.coordinatorReady===false&&!state.coordinatorParked?'總控尚未就緒，請在主機查看登入或資料夾信任提示':'');
 $('status').textContent=text;
 const retry=$('retry-start');retry.hidden=!state||state.provisional||!!currentGroup()||(agent?!(state.stoppedAgents||[]).includes(agent.id):!state.startupStopped);
 retry.textContent=agent?(state.registrationPendingAgents?.includes(agent.id)?'核對啟動結果':'重新開啟'):'重新開啟總控';
 $('open-health').hidden=!state||!!state.provisional||!stateConnectionError&&!state.coreError&&!(state.project&&!state.appOpen&&state.backendMode==='background');
 $('statusbar').hidden=!text&&retry.hidden;
}
let headSnapshot='';
function renderHead(){
 const group=currentGroup(),agent=currentAgent(),project=activeProject(),name=state.project?partnerName():'Herdr';
 const live=agent?terminalFor(agent):state.terminals.find(t=>t.address===state.control?.terminal),profile=agent||{provider:live?.provider||state.coordinatorProvider||'claude',model:state.coordinatorPreferredModel};
 const subtitle=!state.project?'':group?group.members.map(memberName).join('、'):modelLabel(profile,live,project?.lastModels?.[agent?.id||legacyAgent]).replace(/^(?:下次|上次)：/,'');
 const key=JSON.stringify([name,subtitle,selection.project,selectedAgent,group?.members,project?.agents?.map(a=>a.id)]);if(key===headSnapshot)return;headSnapshot=key;
 $('title').textContent=name;$('subtitle').textContent=subtitle;$('chat-settings').disabled=!state.project;$('chat-settings').setAttribute('aria-label',name+'，開啟設定');
 $('head-portrait').replaceChildren(...(state.project?[group?groupAvatar(group):avatar(selectedAgent)]:[]));
 $('hero-portrait').replaceChildren(...(state.project?[group?groupAvatar(group):avatar(selectedAgent)]:[]));
 $('draft').placeholder=state.project?'傳訊息給 '+name:'先建立一個專案';
 document.title=name+' · Herdr';
}
$('chat-settings').onclick=()=>{const group=currentGroup();if(group)editGroup(group);else openAgentSettings(selectedAgent||legacyAgent).catch(error=>notice(error.message));};
function messageEntries(messages,timeline){
 const all=[...(state.messages||[]),...(timeline?.messages||[])],group=currentGroup(),partner=partnerName();
 const deliveries={},replied=new Set(all.filter(m=>m.kind==='reply'&&m.replyTo).map(m=>m.replyTo));for(const e of all)if(e.kind==='delivery')deliveries[e.messageId]=e.delivery;
 const entries=[];let last=0;
 if(details)entries.push({key:'details',kind:'details',text:'這個專案自行設定成員與職責，沒有固定部門或工作順序。每位代理都能直接對話，並在你授權後交付協作與驗收。角色設定不代表已啟動，queued 只代表排入等待。',signature:'details'});
 const stamp=(key,time)=>{const at=Date.parse(time);if(!Number.isFinite(at))return;if(at-last>=30*60_000||new Date(at).toDateString()!==new Date(last).toDateString()){const text=momentText(at);entries.push({key:'time:'+key,kind:'day',text,signature:text});}last=at;};
 messages.forEach((m,index)=>{
  const key=m.timelineId||`${m.sourceChat||selection.chat}:${index}`;stamp(key,m.time);
  if(m.kind==='peer'){const role=memberName(m.from)+' → '+memberName(m.to);entries.push({key:'message:'+key,kind:'message',variant:'peer',m,role,text:m.text||'',signature:JSON.stringify([role,m.text])});return;}
  if(m.kind==='card'&&cards.has(m.card)){entries.push({key:'message:'+key,kind:'message',variant:'card',m,signature:cards.signature(m.card)});return;}
  const user=m.role==='你',archive=m.sourceChat&&m.sourceChat!==selection.chat;
  const control=state.taskControls?.[m.messageId],delivery=deliveries[m.messageId]||m.delivery;
  const receiptLabel=user&&m.messageId&&!archive&&!group&&!state.provisional?(control==='cancelled'?'已取消':control==='stopped'?'已停止':delivery!=='sent'&&!replied.has(m.messageId)?'等待接收':null):null;
  const member=state.agents.find(a=>a.id===m.agentId)||state.agents.find(a=>a.name===m.role),named=m.role&&m.role!==partner&&!['Claude','Codex','總控','系統'].includes(m.role);
  const variant=user?'user':m.role==='系統'&&m.kind!=='reply'?'note':'theirs',role=variant==='theirs'&&(group||named)?member?.name||m.role:'';
  const original=!!(archive&&(user&&m.messageId||m.kind==='collaboration'||m.collaborationId));
  const meta=JSON.stringify([role,m.time,receiptLabel,original,m.sourceChat,m.collaborationId,m.messageId]);
  entries.push({key:'message:'+key,kind:'message',variant,speaker:role&&member?member.id:null,m,user,role,receiptLabel,original,meta,text:m.text||'',signature:JSON.stringify([meta,m.text,variant,member?.id])});
 });
 const shown=new Set(messages.map(m=>m.messageId).filter(Boolean));
 for(const item of outbox.pending(selection.project,selectedAgent||legacyAgent,shown)){
  const receiptLabel=({sending:'傳送中…',sent:'等待接收',failed:'沒有送出：'+(item.error||'請再試一次'),unsure:'還不確定有沒有送出'})[item.status],retry=['failed','unsure'].includes(item.status);
  const m={messageId:item.id,time:new Date(item.at).toISOString()},meta=JSON.stringify([receiptLabel,retry]);
  entries.push({key:'outbox:'+item.id,kind:'message',variant:'user'+(retry?' unsent':''),user:true,m,role:'',receiptLabel,retry,meta,text:item.text,signature:JSON.stringify([meta,item.text])});
 }
 return entries;
}
function render(){
 if($('team-dialog').open&&$('conversation-usage-section').open)renderUsage();
 $('workbench-version').textContent=state.appVersion?`版本 ${state.appVersion} · ${versionLabel(state.uiBuild||UI_BUILD)}`:'版本待確認';
 renderNav();renderHead();renderStatus();const agent=currentAgent();renderSkillRequests(agent);
 renderAttention();renderTasks();
 const owner=selectedAgent||legacyAgent,timeline=state.timeline?.agent===owner?state.timeline:null;
 const visible=timeline?mergeTimeline(olderMessages,timeline.messages||[]):currentGroup()||state.provisional?[]:(state.messages||[]).filter(m=>agent?m.direct&&(m.target||m.agentId)===agent.id:!m.direct);
 // Scheduled work that found nothing worth saying is one line on its card.
 const quiet=new Set(visible.filter(m=>m.quiet).map(m=>m.replyTo));
 const messages=visible.filter(m=>m.kind!=='delivery'&&(details||!m.quiet&&!(m.kind==='routine'&&quiet.has(m.messageId)))&&(details||m.kind!=='assignment'&&!isCollaborationReceipt(state,m)));
 $('earlier-messages').hidden=!(olderMessages.length?historyBefore:timeline?.before);
 const entries=messageEntries(messages,timeline),opening=state.provisional&&!timeline;
 $('welcome').hidden=entries.length>0||opening;
 $('welcome-title').textContent=currentGroup()?'大家都在，開始聊吧':state.project?'和 '+partnerName()+' 開始聊聊':'先建立一個專案';
 $('welcome-description').textContent=currentGroup()?'每則訊息會依序問過成員；用 @名字 只叫特定的人。成員每次發言都會用到你的訂閱額度。':agent?.brief||'說說你想完成什麼，需要時會找其他成員一起做。';
 const feed=$('feed'),wasBottom=feed.scrollHeight-feed.scrollTop-feed.clientHeight<100,signature=JSON.stringify([selection.project,owner,details,entries.map(e=>e.key+e.signature)]);
 let changed=false;
 if(signature!==messageSnapshot){
  messageSnapshot=signature;
  const top=feed.getBoundingClientRect().top;
  const anchor=!wasBottom?[...$('messages').children].find(node=>node.getBoundingClientRect().bottom>top):null;
  const anchorTop=anchor?.getBoundingClientRect().top;
  changed=reconcileMessages(JSON.stringify([selection.project,owner,details]),entries);
  if(!wasBottom&&anchor?.isConnected)feed.scrollTop+=anchor.getBoundingClientRect().top-anchorTop;
 }
 changed=renderCollaborationUpdates()||changed;
 const oldProgress=progressSnapshot;renderReplyProgress();
 if(wasBottom&&entries.length&&(changed||oldProgress!==progressSnapshot))feed.scrollTop=feed.scrollHeight;
 updateSend();
}
const suggestions=[['釐清目標','先一起想清楚要做什麼','請先協助我釐清這個專案的目標與限制：'],['開始協作','依任務安排適合的成員','請依這個專案已加入的代理與職責，協助以下目標：'],['核對成果','需要時再安排交叉檢查','請檢查以下成果，依需要安排已加入的代理交叉驗證：'],['整理資訊','把零散內容整理清楚','請協助整理以下內容，保留重點、待辦與需要確認的問題：']];
for(const [title,sub,prompt]of suggestions){const b=el('button','suggestion');b.type='button';b.textContent=title;b.title=sub;b.onclick=()=>{$('draft').value=prompt;persistDraft();updateSend();$('draft').focus();};$('suggestions').append(b);}
const mentionBox=$('mention-suggestions');
function renderMentionSuggestions(){
 mentionBox.replaceChildren();mentionBox.hidden=true;
 const group=currentGroup(),input=$('draft'),before=input.value.slice(0,input.selectionStart);
 // In a group anyone can be called anywhere; elsewhere @ picks the recipient.
 const match=before.match(group?/@([^\n\s：:，,@]*)$/:/^@([^\n\s：:，,]*)$/);
 if(!match||postingHere())return;
 const query=match[1].toLocaleLowerCase(),people=(state?.agents||[]).filter(a=>group?group.members.includes(a.id):a.id!==selectedAgent);
 for(const person of [...(group?[{id:null,name:'所有人'}]:[]),...people].filter(a=>a.name.toLocaleLowerCase().includes(query)).slice(0,8)){
  const button=el('button');button.type='button';if(person.id)button.append(avatar(person.id));button.append(el('span','',person.name));
  button.onclick=()=>{
   const start=before.length-match[0].length,rest=input.value.slice(before.length),head=input.value.slice(0,start)+'@'+person.name+' ';
   input.value=head+rest;mentionBox.hidden=true;persistDraft();updateSend();input.focus();input.setSelectionRange(head.length,head.length);
  };mentionBox.append(button);
 }
 mentionBox.hidden=!mentionBox.childElementCount;
}
$('draft').oninput=()=>{persistDraft();updateSend();renderMentionSuggestions();};
$('draft').onkeydown=e=>{
 if(e.key==='Escape'){mentionBox.hidden=true;return;}
 if(!mentionBox.hidden&&e.key==='ArrowDown'){e.preventDefault();mentionBox.querySelector('button')?.focus();return;}
 if(compactMode.matches)return;
 if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){
  e.preventDefault();
  if(!mentionBox.hidden)mentionBox.querySelector('button')?.focus();
  else $('composer').requestSubmit();
 }
};
mentionBox.onkeydown=event=>{
 if(event.key==='Escape'){mentionBox.hidden=true;$('draft').focus();}
};
document.addEventListener('focusin',event=>{if(event.target!==$('draft')&&!mentionBox.contains(event.target))mentionBox.hidden=true;});
const outbox=createOutbox({storage:localStorage}),sending=new Map();
// A text message is on screen the moment it is sent. Messages of one
// conversation still reach the host in the order they were written.
function sendText(text){
 const item=outbox.add({id:crypto.randomUUID(),project:selection.project,chat:selection.chat,owner:selectedAgent||legacyAgent,text});
 $('draft').value='';mentionBox.hidden=true;try{localStorage.removeItem(draftKey());localStorage.removeItem(draftKey()+':pending');}catch{}
 notice('');render();$('feed').scrollTop=$('feed').scrollHeight;deliver(item.id);
}
function deliver(id){
 const item=outbox.update(id,{status:'sending',error:''});if(!item)return;render();
 const line=item.project+'|'+item.owner,turn=(sending.get(line)||Promise.resolve()).then(()=>deliverNow(item));
 sending.set(line,turn);turn.finally(()=>{if(sending.get(line)===turn)sending.delete(line);});
}
const viewing=item=>item.project===selection.project&&item.owner===(selectedAgent||legacyAgent);
async function deliverNow(item){
 const recipient=item.owner.startsWith('group:')?{groupId:item.owner.slice(6)}:item.owner===legacyAgent?{}:{agentId:item.owner};
 try{
  const result=await api('message',{text:item.text,id:item.id,...recipient},{project:item.project,chat:item.chat}),here=viewing(item);
  outbox.update(item.id,{status:'sent',...(result.direct&&result.target?{owner:result.target}:{})});
  // "@name" at the start hands the message to that member; follow it there.
  if(here&&!viewing(item))await switchChat(item.project,item.chat,item.owner);
  else if(here){loadTimeline();refresh();}
 }catch(error){
  if(!error.uncertain&&viewing(item)&&!$('draft').value.trim()){outbox.remove(item.id);$('draft').value=item.text;persistDraft();notice(error.message);}
  else outbox.update(item.id,{status:error.uncertain?'unsure':'failed',error:error.message});
 }
 if(state)render();
}
$('composer').onsubmit=async e=>{
 e.preventDefault();
 const files=currentAttachments(),text=$('draft').value;
 if(postingHere()||!state?.project||state.projectAvailable===false||(!text.trim()&&!files.length))return;
 const key=draftKey(),pendingKey=key+':pending';
 let pending;
 try{pending=JSON.parse(localStorage.getItem(pendingKey)||'null');}catch{}
 if(!files.length){
  if(pending?.text===text&&pending.fileKey){notice('這則草稿原本有附件，請重新加入檔案後送出。');return;}
  if(text.length>12000){notice('訊息最多 12000 字，請縮短後再送出。');return;}
  sendText(text);return;
 }
 const scope={...selection},agent=currentAgent(),group=currentGroup(),name=partnerName(),csrf=state.csrfToken;
 const fileKey=JSON.stringify(files.map(f=>[f.name,f.size,f.lastModified]));
 if(!pending||pending.text!==text||(pending.fileKey||'')!==fileKey)pending={text,id:crypto.randomUUID(),fileKey};
 try{localStorage.setItem(pendingKey,JSON.stringify(pending));}catch{}
 uploading.add(key);$('retry-upload').hidden=true;updateSend();renderReplyProgress();
 try{
  const attachments=await uploadFiles(scope,pending.id,files,csrf);
  const delivered=await api('message',{text,id:pending.id,attachments,...(group?{groupId:group.id}:agent?{agentId:agent.id}:{})},scope);
  uncertainSends.delete(pending.id);
  try{localStorage.removeItem(pendingKey);localStorage.removeItem(key);}catch{}
  attachmentsByDraft.delete(key);attachmentRetries.delete(key);for(const file of files)releaseAttachment(file);
  uploading.delete(key);
  if(draftKey()===key){
   $('draft').value='';notice('');
   if(delivered.direct&&delivered.target!==selectedAgent)await switchChat(scope.project,scope.chat,delivered.target);
   else{loadTimeline();await refresh();}
  }
 }catch(error){attachmentRetries.add(key);if(error.uncertain)uncertainSends.set(pending.id,{key,scope,text,files:[...files],agentId:agent?.id||null,name});if(draftKey()===key)notice(error.message);}
 finally{uploading.delete(key);updateSend();renderReplyProgress();scheduleRefresh();clientUpgrade.attempt();}
};
$('search').oninput=()=>{renderNav();search.input($('search').value);};
$('sidebar-toggle').onclick=()=>{if(matchMedia('(max-width:760px)').matches)document.body.classList.toggle('show-sidebar');else document.body.classList.toggle('hide-sidebar');};
$('details-toggle').onclick=()=>{$('team-dialog').close();details=!details;$('details-toggle').textContent=details?'一般對話':'詳細紀錄';render();};
async function openAgentSettings(id){
 const project=selection.project;if(state.provisional||!state.rosterRevision)await refresh();if(selection.project!==project)return;
 const agent=id==='__coordinator__'?{id,name:state.coordinatorName||'領頭羊'}:state.agents.find(a=>a.id===id);
 if(!agent)throw Error('代理已移動或刪除，請核對目前名冊。');editAgent(agent);
}
function editAgent(agent=null){
 if(!state?.project){notice('請先建立工作專案。');return;}
 editing=agent?.id||null;editingRevision=state.rosterRevision;editingProject=selection.project;editingAgent=agent?{...agent}:null;
 const coordinator=editing==='__coordinator__';
 $('agent-dialog').querySelector('h2').textContent=coordinator?'領頭羊設定':agent?'代理設定':'新增代理';
 for(const label of $('agent-dialog').querySelectorAll('label')){
  label.hidden=coordinator&&!label.contains($('agent-name'))&&!label.contains($('agent-provider'))||!agent&&label.hasAttribute('data-agent-advanced');
 }
 $('agent-name').value=agent?.name||'';
 $('agent-group').value=agent?.group||'';
 $('agent-brief').value=agent?.brief||'';
 const provider=$('agent-provider');
 for(const option of provider.options)option.hidden=option.disabled=coordinator&&!['claude','codex'].includes(option.value);
 provider.value=coordinator?(state.coordinatorProvider||'claude'):agent?.local?'local':agent?.provider||'codex';
 showLocalPicker();
 $('agent-model-observed').hidden=!agent;
 $('agent-settings-help').hidden=!agent;
 $('agent-save').textContent=agent?'保存設定':'建立代理';
 const observed=coordinator?state.coordinatorModel:terminalFor(agent||{})?.model;
 $('agent-model-observed').textContent=provider.value==='local'?'':observed?'最近確認模型：'+modelName(observed):'最近使用的模型會在引擎回覆後顯示。';
 $('agent-save-error').textContent='';
 $('appoint-agent').hidden=!agent||coordinator;$('appoint-agent').disabled=state.coordinatorAgentId===agent?.id;$('remove-agent').hidden=true;$('remove-agent').disabled=!!agent&&!!terminalFor(agent);$('agent-dialog').showModal();
}
$('manage-team').onclick=openTeam;
$('close-dialog').onclick=$('cancel-dialog').onclick=()=>$('agent-dialog').close();
const hostSettings=mountHostSettings({$,el,api,version:versionLabel(UI_BUILD)});
const health=mountHealth({$,el,api,enableNotifications:()=>$('enable-notifications').onclick(),device:async()=>{
 if(!('Notification' in window&&'serviceWorker' in navigator&&'PushManager' in window))return'unsupported';
 if(Notification.permission==='denied')return'blocked';
 try{const sub=await(await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();return sub&&(await api('notifications',{action:'status',endpoint:sub.endpoint})).subscribed?'on':'off';}catch{return'off';}
}});
$('open-health').onclick=()=>{$('manage-team').click();health.open();};
function showLocalPicker(){
 const local=$('agent-provider').value==='local';$('agent-local-label').hidden=$('agent-local-help').hidden=!local;
 if(local)hostSettings.loadLocalPicker(editingAgent?.local);
 // The shared coordinator can only choose a model while it runs on Claude.
 const coordinator=editing==='__coordinator__',provider=$('agent-provider').value,shown=!local&&(!coordinator||provider==='claude');
 $('agent-model-label').hidden=$('agent-model-help').hidden=!shown;
 if(shown)hostSettings.loadModelPicker(provider,coordinator?state.coordinatorPreferredModel:!editingAgent?.local&&editingAgent?.provider===provider?editingAgent.model:'');
}
// A local model is a Codex member whose requests stay on this computer.
const engineChoice=()=>$('agent-provider').value==='local'?{provider:'codex',local:hostSettings.pickedLocal()}:{provider:$('agent-provider').value};
async function saveAgent(remove=false){
 if(editingProject!==selection.project||editingRevision!==state.rosterRevision)throw Error('代理設定已在其他畫面更新。請保留目前輸入，關閉後重新開啟設定再核對。');
 let expectedRevision=editingRevision;
 if(editing==='__coordinator__'){
  const provider=$('agent-provider').value,model=$('agent-model').value;
  let message='領頭羊設定已保存。';
  if(provider==='claude'&&model!==(state.coordinatorPreferredModel||'claude-opus-5-5'))message=(await api('model',{model})).message;
  const changed=provider!==(state.coordinatorProvider||'claude');
  if(changed)message='引擎已保存。領頭羊會在目前工作結束後使用 '+providerName(provider)+' 接收下一則訊息。';
  await api('coordinator',{name:$('agent-name').value.trim(),...(changed?{provider}:{})});
  $('agent-dialog').close();notice(message);await refresh();return;
 }
 const a={id:editing||'agent-'+crypto.randomUUID().slice(0,12),name:$('agent-name').value.trim(),group:$('agent-group').value.trim(),brief:$('agent-brief').value.trim(),...engineChoice(),level:state.agents.find(a=>a.id===editing)?.level||'worker'};
 let modelMessage='';if(!remove&&a.provider==='claude'){a.model=$('agent-model').value;const old=state.agents.find(x=>x.id===a.id);if(old?.provider==='claude'&&a.model!==(old.model||'claude-opus-5-5')){const result=await api('agent-model',{agentId:a.id,model:a.model});modelMessage=result.message;await refresh();const current=state.agents.find(x=>x.id===a.id);if(!current||['name','group','brief','provider','level'].some(key=>(current[key]||'')!==(editingAgent[key]||'')))throw Error('模型已更新，但其他代理設定同時變動。請關閉後重新核對；未覆寫其他設定。');expectedRevision=state.rosterRevision;}}
 if(!remove&&a.provider!=='claude'&&!a.local&&$('agent-model').value){
  a.model=$('agent-model').value;const old=state.agents.find(x=>x.id===a.id);
  if(old&&old.model!==a.model)modelMessage='已保存。下一則訊息開始使用 '+modelName(a.model)+'，會帶著之前的對話重點。';
 }
 const agents=remove?state.agents.filter(x=>x.id!==a.id):editing?state.agents.map(x=>x.id===a.id?a:x):[...state.agents,a];
 await api('roster',{agents,rosterRevision:expectedRevision});
 // A Claude terminal from before may still be open on its earlier model.
 if(!remove&&a.provider==='claude'&&editing&&editingAgent.provider!=='claude')try{modelMessage=(await api('agent-model',{agentId:a.id,model:a.model})).message;}catch(error){modelMessage='設定已保存，但原本的 Claude 還沒換模型：'+error.message;}
 persistDraft();selectedAgent=remove?null:a.id;$('agent-dialog').close();notice(modelMessage||'代理設定已保存。');await refresh();restoreDraft();
}
$('agent-form').onsubmit=async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;$('agent-save-error').textContent='';try{await saveAgent();}catch(error){$('agent-save-error').textContent=error.message;}finally{b.disabled=false;}};
$('remove-agent').onclick=async()=>{try{await saveAgent(true);}catch(e){notice(e.message);}};
window.addEventListener('beforeunload',persistDraft);
let refreshTimer;
function scheduleRefresh(){
 clearTimeout(refreshTimer);
 if(document.hidden)return;
 const active=state?.appOpen&&['sending','queued','working','collaboration'].includes($('reply-progress').dataset.phase)&&
  !$('reply-progress').hidden;
 refreshTimer=setTimeout(async()=>{pendingUpdate=false;await refresh();scheduleRefresh();},pendingUpdate?200:updatesReady?15000:active?1250:4000);
}
function refreshForeground(){
 clearTimeout(refreshTimer);
 if(document.hidden){updates?.close();updates=null;updatesKey='';updatesReady=false;return;}
 loadTimeline();refresh().finally(scheduleRefresh);
}
document.addEventListener('visibilitychange',refreshForeground);
window.addEventListener('online',refreshForeground);
window.addEventListener('pageshow',refreshForeground);
window.addEventListener('pagehide',()=>{updates?.close();updates=null;updatesKey='';updatesReady=false;});
refresh().finally(scheduleRefresh);

function openNewProject(){$('project-name').value='';$('project-create-error').textContent='';$('project-dialog').showModal();}
$('add-menu').onclick=()=>menuContext?.button===$('add-menu')?closeAgentMenu():openAddMenu($('add-menu'));
$('group-close').onclick=$('group-cancel').onclick=()=>$('group-dialog').close();
$('group-delete').onclick=()=>{const group=state.groups?.find(g=>g.id===editingGroup?.id);if(group)removeGroup(group);};
$('group-form').onsubmit=async e=>{
 e.preventDefault();const button=e.submitter,members=[...$('group-members').querySelectorAll('input:checked')].map(n=>n.value);
 if(members.length<2||members.length>6){$('group-error').textContent='請選 2 到 6 位成員。';return;}
 button.disabled=true;$('group-error').textContent='';
 try{
  if(editingGroup.project!==selection.project)throw Error('專案已切換，請重新開啟群組設定。');
  const result=await api('group',{action:'save',...(editingGroup.id?{id:editingGroup.id}:{}),name:$('group-name').value.trim(),members});
  $('group-dialog').close();await refresh();await switchChat(selection.project,null,groupKey(result.id));
 }catch(error){$('group-error').textContent=error.message;}
 finally{button.disabled=false;}
};
$('project-cancel').onclick=()=>$('project-dialog').close();
$('project-form').onsubmit=async e=>{e.preventDefault();const button=e.submitter;button.disabled=true;$('project-create-error').textContent='';try{const result=await api('project',{name:$('project-name').value.trim()});$('project-dialog').close();await refresh();await switchChat(result.project,result.chat);notice('');}catch(error){$('project-create-error').textContent=error.message;}finally{button.disabled=false;}};

$('search-toggle').onclick=()=>{const show=$('search-wrap').hidden;$('search-wrap').hidden=!show;if(show)$('search').focus();else{$('search').value='';search.hide();renderNav();}};
const projectEditor=$('project-edit-dialog');
function openProjectEditor(projectId){
 const project=state?.projects.find(p=>p.id===projectId);
 if(!project||project.available===false)return;
 projectEditor.dataset.project=projectId;
 $('project-rename').value=project.name;
 $('project-rename-result').textContent='';
 projectEditor.showModal();
}
$('project-edit-close').onclick=()=>projectEditor.close();
projectEditor.addEventListener('close',()=>{
 const project=$('members').querySelector('[data-edit-project="'+CSS.escape(projectEditor.dataset.project)+'"]');
 if(project?.getClientRects().length)project.focus();
});
async function saveProjectEdit(route,data,resultId){
 if(projectEditor.dataset.saving)return;
 const project=projectEditor.dataset.project;
 projectEditor.dataset.saving='true';
 const actions=projectEditor.querySelectorAll('form button');
 actions.forEach(button=>{button.disabled=true;});
 const result=$(resultId);
 result.textContent='';
 try{
  await api(route,{project,chat:null,...data});
  await refresh();
  if(!projectEditor.open||projectEditor.dataset.project!==project)return;
  result.textContent='專案名稱已保存。';
 }catch(error){
  if(projectEditor.open&&projectEditor.dataset.project===project)result.textContent=error.message;
 }finally{
  delete projectEditor.dataset.saving;
  actions.forEach(button=>{button.disabled=false;});
 }
}
$('project-rename-form').onsubmit=e=>{
 e.preventDefault();saveProjectEdit('project-name',{name:$('project-rename').value.trim()},'project-rename-result');
};
let memoryRevision=0;
const usageNumber=new Intl.NumberFormat('zh-TW',{maximumFractionDigits:2});
let usageSnapshot='';
const quotaDate=seconds=>new Date(seconds*1000).toLocaleString('zh-TW',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
const quotaPeriod=minutes=>minutes%1440===0?minutes/1440+' 天':minutes%60===0?minutes/60+' 小時':minutes+' 分鐘';
const quotaBucket={'gemini-weekly':'Gemini 每週','3p-weekly':'第三方模型每週'};
const miniMaxBucket={general:'通用',video:'影片'};
function renderUsage(){
 const list=$('conversation-usage'),quotaList=$('account-quotas'),usage=state?.usage||[];
 const codex=usage.find(row=>row.provider==='codex')?.quota;
 const quotas=[...(state?.accountQuotas||[]),...(codex?[{provider:'codex',...codex}]:[])];
 const snapshot=JSON.stringify([usage,quotas]);
 if(snapshot===usageSnapshot)return;
 usageSnapshot=snapshot;list.replaceChildren();quotaList.replaceChildren();
 if(!quotas.length)quotaList.append(el('p','','尚未收到可顯示的額度。'));
 for(const {provider,observedAt,windows} of quotas){
  const group=el('dl');
  group.append(el('dt','',providers[provider]));
  for(const w of windows){
   const labels=provider==='minimax'?miniMaxBucket:quotaBucket;
   const bucket=w.bucket&&(Object.hasOwn(labels,w.bucket)?labels[w.bucket]:w.bucket);
   const period=[bucket,w.windowMinutes&&quotaPeriod(w.windowMinutes)].filter(Boolean).join(' · ');
   group.append(el('dd','',period+' · 剩餘 '+usageNumber.format(w.remainingPercent)+'% · '+quotaDate(w.resetsAt)+' 重設'));
  }
  group.append(el('dd','','回報於 '+quotaDate(Date.parse(observedAt)/1000)));
  quotaList.append(group);
 }
 if(!usage.length){
  list.append(el('dt','','這段對話還沒有可統計的送達紀錄。'));return;
 }
 for(const {provider,delivered,replies,measuredTurns,tokens} of usage){
  list.append(el('dt','',providers[provider]||'未標記引擎'),el('dd','',delivered+' 次送達 · '+replies+' 次回覆'));
  if(tokens){
   const inputLabel=provider==='codex'?'輸入（含快取）':'輸入';
   const labels={input:inputLabel,output:'輸出',cacheRead:'讀取快取',cacheWrite:'寫入快取'};
   const fields=Object.entries(labels).flatMap(([key,label])=>typeof tokens[key]==='number'?[label+' '+usageNumber.format(tokens[key])]:[]);
   list.append(el('dd','usage-tokens',measuredTurns+' 個已記錄回合 · '+fields.join(' · ')+' tokens'));
  }
 }
}
$('conversation-usage-section').addEventListener('toggle',event=>{if(event.currentTarget.open)renderUsage();});
$('maintenance-draft').onclick=()=>{
 if(postingHere())return;
 const issue=$('maintenance-issue').value.trim();
 if(!issue){$('maintenance-result').textContent='請先填寫要修正的問題。';$('maintenance-issue').focus();return;}
 if($('draft').value.trim()){$('maintenance-result').textContent='這段對話已有草稿，請先處理草稿。';return;}
 $('draft').value='維護工作：'+issue+'\n\n請先說明重現方式和修改範圍。若此專案有可寫的 Git 工作區，請在獨立 worktree 做最小修正，並附上變更摘要、測試結果以及可供審閱的檔案或 diff。請停在等待我核准的階段，等我確認後才合併、部署或發布。';
 persistDraft();updateSend();$('team-dialog').close();$('draft').focus();
};
$('project-memory-form').onsubmit=async event=>{
 event.preventDefault();const button=event.submitter;button.disabled=true;
 try{
  const result=await api('project-memory',{revision:memoryRevision,text:$('project-memory').value});
  memoryRevision=result.revision;
  $('project-memory-result').textContent=result.text?'已保存，後續任務會讀取此記憶。':'已清空專案記憶。';
  await refresh();
 }catch(error){$('project-memory-result').textContent=error.message;}
 finally{button.disabled=false;}
};
async function openTeam(){
 const button=$('manage-team');if(button.disabled)return;button.disabled=true;
 try{
 await refresh();
 if($('team-dialog').open)return;
 renderUsage();
 $('maintenance-section').hidden=!state?.project;
 $('maintenance-issue').value='';$('maintenance-result').textContent='';
 $('project-memory-section').hidden=!state?.project;
 const memory=state?.projectMemory;
 memoryRevision=memory?.revision||0;
 $('project-memory').value=memory?.text||'';
 $('project-memory-result').textContent='';
 const drive=state?.drive;
 $('storage-status').textContent=drive?.status==='configured'?'Google Drive 資料夾已設定；雲端上傳狀態由 Drive 桌面版確認。'+(drive.archive?.writtenAt?' 專案紀錄快照已寫入（'+new Date(drive.archive.writtenAt).toLocaleString()+'），仍需核對雲端上傳。':''):drive?.status==='needs_login'?'Google Drive 需要重新登入，原檔已保留。':'Google Drive 未連線：請先在主機完成官方桌面版登入。';
 $('storage-folder').value=drive?.folder||'';$('storage-result').textContent='';
 $('storage-form').hidden=state?.backendMode!=='background';

 renderOtherDrafts();$('other-drafts').open=false;$('team-dialog').showModal();
 }finally{button.disabled=false;}
}
$('team-close').onclick=()=>$('team-dialog').close();


// A focused drawer on phones, a persistent rail on iPad and desktop.
function closeDrawer(restoreFocus=true){document.body.classList.remove('show-sidebar');if(restoreFocus)$('sidebar-toggle').focus();}
function openDrawer(){document.body.classList.remove('hide-sidebar');document.body.classList.add('show-sidebar');$('sidebar-close').focus();}
$('sidebar-toggle').onclick=()=>{if(compactMode.matches){if(document.body.classList.contains('show-sidebar'))closeDrawer();else openDrawer();}else document.body.classList.toggle('hide-sidebar');};
$('sidebar-close').onclick=()=>closeDrawer();$('sidebar-backdrop').onclick=()=>closeDrawer();
document.addEventListener('keydown',e=>{
 if(!compactMode.matches||!document.body.classList.contains('show-sidebar')||document.querySelector('dialog[open]'))return;
 if(e.key==='Escape'){e.preventDefault();closeDrawer();return;}
 if(e.key==='Tab'){
  const list=Array.from($('sidebar').querySelectorAll('button,input')).filter(n=>!n.disabled&&n.getClientRects().length);
  const first=list[0],last=list.at(-1);if(!first)return;
  if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}
 }
});
compactMode.addEventListener('change',()=>{document.body.classList.remove('show-sidebar','hide-sidebar');});
let draftMeasure='';
function fitDraft(){const input=$('draft'),measure=input.value+'\n'+input.clientWidth;if(measure===draftMeasure)return;draftMeasure=measure;input.style.height='auto';input.style.height=Math.min(input.scrollHeight,128)+'px';}
if('ResizeObserver' in window)new ResizeObserver(()=>fitDraft()).observe($('composer'));
bindViewport(window,document);
document.documentElement.dataset.layoutBuild=UI_BUILD;

// Install only the app shell. Conversations, credentials and task requests stay online.
if('serviceWorker' in navigator && location.protocol==='https:') {
 navigator.serviceWorker.addEventListener('message',event=>{
  try{const source=new URL(event.source?.scriptURL),expected=new URL('./sw.js',location.href);if(source.origin!==expected.origin||source.pathname!==expected.pathname||event.data?.type!=='HERDR_SHELL_READY')return;clientUpgrade.observe(event.data.build);clientUpgrade.attempt();}catch{}
 });
 navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'}).then(reg=>reg.update().catch(()=>{})).catch(()=>notice('暫時無法啟用主畫面 App；你仍可使用網頁。'));
}

fitDraft();

$('storage-form').onsubmit=async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;$('storage-result').textContent='';try{await api('storage',{folder:$('storage-folder').value.trim()});await refresh();notice('已設定新專案的 Drive 資料夾；雲端同步請查看 Drive 桌面版。');$('storage-status').textContent='Google Drive 資料夾已設定；雲端同步請查看 Drive 桌面版。';$('storage-result').textContent='儲存位置已保存。';}catch(error){$('storage-result').textContent=error.message;}finally{b.disabled=false;}};

$('copy-layout').onclick=async()=>{
 const text=JSON.stringify(layoutDiagnostics(window,document),null,2);
 $('layout-diagnostics').textContent=text;$('layout-diagnostics').hidden=false;
 try{await navigator.clipboard.writeText(text);notice('已複製版面診斷，內容只有視窗尺寸，不含對話。');}catch{notice('無法自動複製，可選取下方的版面診斷文字。');}
};

$('copy-chat-link').onclick=async()=>{try{await navigator.clipboard.writeText(location.href);notice('已複製目前專案與對話連結；在另一台同 Tailnet 裝置開啟即可。');}catch{notice('請複製目前網址，連結已包含專案與對話位置。');}};

$('retry-start').onclick=async()=>{const button=$('retry-start');button.disabled=true;try{await api(currentAgent()?'retry-agent':'retry-start',currentAgent()?{agentId:currentAgent().id}:{});notice('已請求核對啟動；登入、信任與權限仍需你親自確認。');await refresh();}catch(error){notice(error.message);}finally{button.disabled=false;}};

$('agent-provider').onchange=()=>{
 const provider=$('agent-provider').value;
 $('agent-model-observed').textContent=provider==='local'?'':'最近使用的模型會在引擎回覆後顯示。';
 showLocalPicker();
};

$('appoint-agent').onclick=async()=>{const button=$('appoint-agent');button.disabled=true;try{if(editingProject!==selection.project||editingRevision!==state.rosterRevision)throw Error('代理設定已在其他畫面更新，請重新開啟後再任命。');const result=await api('appoint',{agentId:editing});persistDraft();$('agent-dialog').close();selectedAgent=editing;restoreDraft();notice('已任命協調者，使用 '+providerName(result.provider)+'。');await refresh();}catch(error){$('agent-save-error').textContent=error.message;}finally{button.disabled=state.coordinatorAgentId===editing;}};

$('rename-cancel').onclick=()=>$('rename-dialog').close();
$('rename-form').onsubmit=async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;try{if(e.currentTarget.dataset.project!==selection.project)throw Error('專案已切換，請重新開啟名稱設定。');const id=e.currentTarget.dataset.agent,name=$('rename-name').value.trim();if(id==='__coordinator__')await api('coordinator',{name});else await api('roster',{rosterRevision:e.currentTarget.dataset.revision,agents:state.agents.map(a=>a.id===id?{...a,name}:a)});$('rename-dialog').close();await refresh();notice('名稱已保存。');}catch(error){$('rename-error').textContent=error.message;}finally{b.disabled=false;}};
$('agent-action-cancel').onclick=()=>$('agent-action-dialog').close();
$('agent-action-form').onsubmit=async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;try{const {agent:agentId,action}=e.currentTarget.dataset;await api('agent-manage',{agentId,action,targetProject:action==='move'?$('move-target').value:undefined,rosterRevision:state.rosterRevision});$('agent-action-dialog').close();if(selectedAgent===agentId){persistDraft();selectedAgent=null;restoreDraft();}await refresh();notice(action==='move'?'代理已轉移；原對話與檔案保留。':'代理設定已刪除；原對話與檔案保留。');}catch(error){$('agent-action-error').textContent=error.message;}finally{b.disabled=false;}};
document.addEventListener('pointerdown',e=>{if(menuContext&&!e.target.closest('#agent-menu')&&!menuContext.button.contains(e.target))closeAgentMenu(false);});
document.addEventListener('keydown',e=>{if(!menuContext)return;if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();closeAgentMenu();return;}if(e.key==='Tab'){closeAgentMenu();return;}const buttons=[...$('agent-menu').querySelectorAll('button:not(:disabled)')],at=buttons.indexOf(document.activeElement);if(['ArrowUp','ArrowDown','Home','End'].includes(e.key)){e.preventDefault();buttons[e.key==='Home'?0:e.key==='End'?buttons.length-1:(at+(e.key==='ArrowUp'?-1:1)+buttons.length)%buttons.length]?.focus();}},true);
$('members').addEventListener('scroll',()=>closeAgentMenu(false),{passive:true});window.addEventListener('resize',()=>closeAgentMenu(false),{passive:true});

$('permission-close').onclick=()=>$('permission-dialog').close();
let notificationSub=null;
async function notificationStatus(){
 const supported='Notification' in window&&'serviceWorker' in navigator&&'PushManager' in window;
 $('notification-diagnostics').textContent='版本 '+UI_BUILD+' · 系統權限：'+(supported?Notification.permission:'不支援');$('enable-notifications').disabled=!supported;$('notification-status').textContent=supported?'通知尚未開啟':'此瀏覽器不支援通知；iPhone 請從主畫面開啟 Herdr。';
 if(!supported)return;try{const reg=await navigator.serviceWorker.getRegistration();notificationSub=await reg?.pushManager.getSubscription();const s=notificationSub?await api('notifications',{action:'status',endpoint:notificationSub.endpoint}):null;$('notification-diagnostics').textContent+=' · 裝置訂閱：'+(notificationSub?'有':'無');$('enable-notifications').hidden=!!s?.subscribed;$('disable-notifications').hidden=!notificationSub;$('test-notifications').hidden=!s?.subscribed;$('notification-status').textContent=s?.subscribed?(s.lastError||'這台裝置的通知已開啟；可傳送測試通知確認實際收到。'):Notification.permission==='denied'?'通知已被此裝置封鎖，可到系統／瀏覽器設定調整；頁內提醒仍可用。':'這台裝置還沒開啟通知。';}catch{$('notification-status').textContent='暫時無法讀取通知設定，請稍後再試。';}
}
$('enable-notifications').onclick=async()=>{
 const button=$('enable-notifications');button.disabled=true;let step='系統通知授權';
 try{const permission=Notification.permission==='granted'?Promise.resolve('granted'):Notification.requestPermission();if(await permission!=='granted'){await notificationStatus();return;}
 step='連線主機';$('notification-status').textContent='正在向主機登記通知…';const key=await api('notifications-key');
 step='啟用裝置推播';const reg=await navigator.serviceWorker.ready;const bytes=Uint8Array.from(atob(key.publicKey.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));notificationSub=await reg.pushManager.getSubscription()||await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes});
 step='保存通知訂閱';await api('notifications',{action:'subscribe',subscription:notificationSub.toJSON()});await notificationStatus();
 }catch(error){const reason=['NotAllowedError','InvalidStateError','NetworkError','AbortError','NotSupportedError'].includes(error.name)?'（'+error.name+'）':'';$('notification-status').textContent=step+'未完成'+reason+'。請重試；若仍失敗，回報這段文字即可。';$('notification-diagnostics').textContent='版本 '+UI_BUILD+' · 系統權限：'+Notification.permission+' · 裝置訂閱：'+(notificationSub?'有':'無');}finally{button.disabled=false;}
};
$('disable-notifications').onclick=async()=>{try{if(notificationSub){await api('notifications',{action:'unsubscribe',endpoint:notificationSub.endpoint});await notificationSub.unsubscribe();notificationSub=null;}await notificationStatus();}catch{$('notification-status').textContent='關閉通知失敗，請重試。';}};
$('test-notifications').onclick=async()=>{const b=$('test-notifications');b.disabled=true;try{await api('notifications',{action:'test',endpoint:notificationSub?.endpoint});$('notification-status').textContent='通知服務已接受測試；請確認裝置有實際收到，這還不代表送達。';}catch{$('notification-status').textContent='測試通知未送出，請檢查通知設定與主機連線。';}finally{b.disabled=false;}};
$('manage-team').addEventListener('click',()=>notificationStatus());

