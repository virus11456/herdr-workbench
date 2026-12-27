// Cards inside a conversation, the "needs you" list, and the settings pages for
// scheduled work and saved methods. A card only shows what the host recorded;
// every button is a request the host checks again.
const stepText={waiting:'等待',working:'進行中',done:'✓ 完成',stopped:'沒有回覆',skipped:'不用做了'};
const draftWords={mail:['要寄出的信','送出','不要寄','送出'],invite:['要送出的邀請','送出','不要送','送出'],post:['要發布的內容','發布','不要發布','發布'],delete:['要刪除的東西','同意刪除','不要刪','刪除'],other:['要你確認的事','同意','不要','執行']};
const dayNames=['日','一','二','三','四','五','六'];
export const draftHint=kind=>({mail:'信寫好了，等你按送出',invite:'邀請寫好了，等你按送出',post:'內容寫好了，等你按發布',delete:'要刪東西，等你同意'})[kind]||'等你確認';
export function planSummary(steps){
 const counted=steps.filter(step=>step.state!=='skipped');
 return counted.filter(step=>step.state==='done').length+' / '+counted.length+' 完成';
}
export function runText({state,summary,quiet}){
 if(['queued','running'].includes(state))return{text:'正在做…',tone:'run'};
 if(quiet)return{text:summary,tone:'wait'};
 return state==='done'?{text:'✓ '+(summary||'做完了'),tone:'ok'}:state==='failed'?{text:'沒做成：'+summary,tone:'bad'}:{text:summary||'沒有做',tone:'wait'};
}
// How a saved schedule reads in the form: which of the four choices it is.
export function scheduleChoice({days,hours}){return hours?'hours':days.length===7?'day':days.join()==='1,2,3,4,5'?'weekdays':'week';}
// The second line of a member in the chat list, when their work says more than
// the last message does. Returns null when the last message is the best answer.
export function workLine(work,line,now=Date.now()){
 if(!work)return null;
 if(work.draft)return{text:draftHint(work.draft),tone:'alert'};
 if(work.step==='working')return{text:'進行中：'+work.task,tone:'busy'};
 if(line?.unread)return null;
 if(work.step==='done'&&(!line?.at||line.at<=work.stepAt+15_000))return{text:'✓ '+(line?.kind==='reply'&&line.text||work.task),tone:''};
 if(work.routine&&(!line?.text||now-line.at>3600_000))return{text:work.routine,tone:''};
 return null;
}
export function mountCards({$,el,api,avatar,momentText,memberName,getState,refresh,askChange,confirmText=text=>globalThis.confirm(text)}){
 const button=(text,run,className='')=>{const node=el('button',className,text);node.type='button';
  node.onclick=async()=>{const all=node.closest('.work-card,.host-row,form')?.querySelectorAll('button')||[node];for(const other of all)other.disabled=true;
   const note=node.closest('.work-card')?.querySelector('.card-note');if(note)note.textContent='';
   try{await run();await refresh();}catch(error){if(note)note.textContent=error.message;else $('workflow-result').textContent=error.message;}finally{for(const other of all)other.disabled=false;}};
  return node;};
 const toggle=(on,label,run)=>{const node=button('',run,'switch');node.setAttribute('role','switch');node.setAttribute('aria-checked',String(on));node.setAttribute('aria-label',label);return node;};
 const head=(title,...side)=>{const node=el('h3','',title);node.append(...side);return node;};
 const buttons=(...nodes)=>{const row=el('div','card-actions');row.append(...nodes.filter(Boolean));return row;};
 const find=({type,id})=>{const cards=getState()?.cards;return cards?.[{plan:'plans',draft:'drafts',routine:'routines',method:'methods'}[type]]?.find(item=>item.id===id)||null;};

 function planCard(plan){
  const parts=[head('分工',el('small','',planSummary(plan.steps)))];
  for(const step of plan.steps){
   const row=el('div','plan-step'),copy=el('span','');copy.append(el('strong','',memberName(step.agentId)),el('small','',step.task));
   row.append(avatar(step.agentId),copy,el('span','step-state '+({done:'ok',working:'run',stopped:'bad'}[step.state]||'wait'),stepText[step.state]));parts.push(row);
  }
  return parts;
 }
 function draftCard(draft){
  const [title,yes,no,done]=draftWords[draft.kind]||draftWords.other,waiting=draft.status==='pending';
  const status=waiting?draft.revising?'修改中':'等你確認':{approved:'你已同意'+done,discarded:'你選了'+no,replaced:'已換成新的版本'}[draft.status];
  const parts=[head(title,el('small',waiting?'wait-you':'',status))],list=el('dl','draft-fields');
  for(const [name,value]of [[draft.kind==='mail'||draft.kind==='invite'?'給':'對象',draft.to],[draft.kind==='mail'?'主旨':'標題',draft.subject]])if(value)list.append(el('dt','',name),el('dd','',value));
  parts.push(list);
  if(draft.status!=='replaced')parts.push(el('p','draft-body',draft.body));
  const decide=(decision)=>api('draft',{id:draft.id,decision,chat:draft.chat});
  if(waiting)parts.push(buttons(button(yes,()=>decide('send'),'primary'),button('我要改',async()=>{await decide('revise');askChange('修改「'+draft.subject+'」：');}),button(no,()=>decide('discard'))));
  return parts;
 }
 const act=(id,action,more)=>api('routine',{id,action,...more});
 const history=run=>{const row=el('div','run-row'),{text,tone}=runText(run);row.append(el('span','',momentText(run.at)),el('span',tone,text));return row;};
 function routineCard(item){
  if(['suggested','dismissed'].includes(item.status)){
   const parts=[head('建議你加一個',...(item.status==='dismissed'?[el('small','','你選了不用')]:[])),el('p','',item.reason),el('p','routine-title',item.when+'　'+item.title)];
   if(item.status==='suggested')parts.push(buttons(button('加入',()=>act(item.id,'accept'),'primary'),button('不用',()=>act(item.id,'dismiss'))));
   return parts;
  }
  const on=item.status==='on',runs=[...item.runs].reverse(),busy=runs.find(run=>['queued','running'].includes(run.state)),stop=busy&&getState()?.taskControls?.[busy.id];
  const parts=[head('定時工作',toggle(on,'定時工作：'+item.title,()=>act(item.id,on?'off':'on'))),el('p','routine-title',item.when+'　'+item.title)];
  if(item.scope)parts.push(el('p','quiet',item.scope));
  if(!on)parts.push(el('p',item.offReason?'bad':'quiet',item.offReason||'已暫停'));
  else if(!busy)parts.push(el('p','quiet','下一次：'+momentText(item.nextAt)));
  parts.push(...runs.slice(0,3).map(history));
  if(runs.length>3){const more=el('details','');more.append(el('summary','','更早的紀錄'),...runs.slice(3).map(history));parts.push(more);}
  parts.push(buttons(['cancel','stop'].includes(stop)?button('停止這一次',()=>api('task-action',{id:busy.id,action:stop})):busy?null:button('現在做一次',()=>act(item.id,'run')),editTime(item)));
  return parts;
 }
 function methodCard(item){
  const steps=el('details','');steps.append(el('summary','','看步驟'),el('p','draft-body',item.steps));
  return[head('記住的做法'),el('p','routine-title',item.title),el('p','quiet','以後任何成員都能照這個方法做，說「用'+item.title+(item.title.endsWith('方法')?'':'的方法')+'」就好。'),steps];
 }
 const kinds={plan:planCard,draft:draftCard,routine:routineCard,method:methodCard};
 function content(card){
  const node=el('section','work-card'),data=find(card);node.dataset.card=card.id;
  node.append(...kinds[card.type](data));const note=el('p','card-note bad');note.setAttribute('role','alert');node.append(note);return node;
 }

 // --- Changing the time ---
 const form=$('routine-form'),choice=$('routine-every');let editing=null;
 const showFields=()=>{$('routine-days').hidden=choice.value!=='week';$('routine-hours-label').hidden=choice.value!=='hours';$('routine-time-label').firstChild.textContent=choice.value==='hours'?'從幾點開始算':'幾點';};
 dayNames.forEach((name,day)=>{const label=el('label','day-choice'),input=el('input');input.type='checkbox';input.value=String(day);label.append(input,el('span','',name));$('routine-day-list').append(label);});
 choice.onchange=showFields;
 function editTime(item){
  const node=el('button','','改時間');node.type='button';
  node.onclick=()=>{
   editing=item;$('routine-name').textContent=item.title;$('routine-error').textContent='';choice.value=scheduleChoice(item.schedule);$('routine-time').value=item.schedule.time;$('routine-hours').value=String(item.schedule.hours||3);
   for(const input of $('routine-day-list').querySelectorAll('input'))input.checked=(item.schedule.days||[]).includes(Number(input.value));
   showFields();$('routine-dialog').showModal();
  };return node;
 }
 const finish=async run=>{const all=form.querySelectorAll('button');for(const node of all)node.disabled=true;
  try{await run();$('routine-dialog').close();await refresh();if($('routines-section').open)await load();}catch(error){$('routine-error').textContent=error.message;}finally{for(const node of all)node.disabled=false;}};
 form.onsubmit=event=>{event.preventDefault();finish(()=>act(editing.id,'schedule',{every:choice.value,time:$('routine-time').value,hours:Number($('routine-hours').value),days:[...$('routine-day-list').querySelectorAll('input:checked')].map(input=>Number(input.value))}));};
 $('routine-cancel').onclick=()=>$('routine-dialog').close();
 $('routine-remove').onclick=()=>{if(confirmText('刪除定時工作「'+editing.title+'」？之後不會再自動做，過去的對話會保留。'))finish(()=>act(editing.id,'remove'));};

 // --- Settings: everything in one place, for every project ---
 async function load(){
  try{
   const {routines,methods}=await api('workflow');$('workflow-result').textContent='';
   const change=run=>async()=>{await run();await load();};
   const row=(title,detail,...actions)=>{const item=el('div','host-row'),copy=el('div','host-copy'),side=el('div','host-actions');copy.append(el('strong','',title),el('span','host-state',detail));side.append(...actions);item.append(copy,side);return item;};
   $('routine-list').replaceChildren(...routines.map(item=>{const last=item.runs.at(-1),on=item.status==='on';
    return row(item.when+'　'+item.title,[item.member?item.member+(item.project?'（'+item.project+'）':''):'成員已離開',on?'下一次 '+momentText(item.nextAt):item.offReason||'已暫停',last&&(['queued','running'].includes(last.state)?'':'上次 ')+runText(last).text].filter(Boolean).join(' · '),editTime(item),toggle(on,item.title,change(()=>act(item.id,on?'off':'on'))));}));
   if(!routines.length)$('routine-list').append(el('p','','還沒有定時工作。直接跟成員說「每天早上九點幫我看信箱，重要的才跟我說」。'));
   $('method-list').replaceChildren(...methods.map(item=>row(item.title,item.steps,button('刪除',change(async()=>{if(confirmText('要忘記「'+item.title+'」這個做法嗎？'))await api('method',{action:'remove',id:item.id});})))));
   if(!methods.length)$('method-list').append(el('p','','還沒有。做完一件事後，跟成員說「把剛才的方法記下來」。'));
  }catch(error){$('workflow-result').textContent=error.message;}
 }
 for(const id of ['routines-section','methods-section'])$(id).addEventListener('toggle',()=>{if($(id).open)load();});
 return{content,has:card=>!!(Object.hasOwn(kinds,card?.type)&&find(card)),
  signature:card=>JSON.stringify([find(card),card.type==='plan'?find(card).steps.map(step=>memberName(step.agentId)):null,getState()?.taskControls?.[find(card).runs?.at(-1)?.id]])};
}
