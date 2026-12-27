// Settings that belong to the host, not to one project: AI accounts, connected
// services and what the members remember about the owner.
const accountText={missing:'還沒安裝',installing:'安裝中…',signed_in:'已登入',signed_out:'未登入',unknown:'已安裝，登入狀態讀不到',ready:'已安裝'};
const serviceText={connected:'已連接',needs_login:'需要重新登入',failed:'連不上',none:'還沒連接'};
const memoryKinds={me:'關於你',company:'公司',customer:'客戶',preference:'偏好與習慣',other:'其他'};
export function localChoices(servers){
 return servers.flatMap(({server,label,models})=>models.filter(item=>!item.cloud).map(({model,tools})=>({value:server+'|'+model,text:label+' · '+model+(tools===false?'（只能聊天，不會用工具）':'')})));
}
export function localServerText({label,running,locked,models}){
 if(locked)return label+'：需要密碼，請在它的設定關掉驗證';
 if(!running)return label+'：沒有開啟';
 const usable=models.filter(item=>!item.cloud).length;
 return label+'：'+(usable?'找到 '+usable+' 個模型':'已開啟，但還沒有下載模型');
}
export function mountHostSettings({$,el,api,confirmText=text=>globalThis.confirm(text)}){
 let timer;
 const row=(title,state,tone,...actions)=>{
  const item=el('div','host-row'),copy=el('div','host-copy'),buttons=el('div','host-actions');
  copy.append(el('strong','',title),el('span','host-state '+tone,state));buttons.append(...actions);item.append(copy,buttons);return item;
 };
 const button=(text,run,label)=>{const node=el('button','',text);node.type='button';if(label)node.setAttribute('aria-label',label);
  node.onclick=async()=>{node.disabled=true;try{await run();}finally{node.disabled=false;}};return node;};
 const say=(id,text)=>{$(id).textContent=text;};

 async function loadAccounts(){
  clearTimeout(timer);
  try{
   const [{accounts,canOpenTerminal},{servers}]=await Promise.all([api('accounts'),api('local-models')]);
   $('account-list').replaceChildren(...accounts.map(account=>{
    const actions=[],act=(text,data,done)=>button(text,async()=>{try{await api('accounts',data);say('account-result',done);await loadAccounts();}catch(error){say('account-result',error.message);}},account.label+'：'+text);
    if(account.state==='missing')actions.push(act('安裝',{action:'install',name:account.name},'正在從 '+account.source+' 下載 '+account.label+'，可以先關掉這一頁。'));
    if(['signed_out','unknown'].includes(account.state)&&canOpenTerminal)for(const login of account.logins)actions.push(act(login.label,{action:'login',name:account.name,option:login.id},'已在 Mac 上打開登入視窗，請到 Mac 完成，再按「重新檢查」。'));
    const detail=accountText[account.state]+(account.account?'：'+account.account:'')+(account.error?'。上次沒裝成功：'+account.error:'');
    return row(account.label,detail,['signed_in','ready'].includes(account.state)?'good':'',...actions);
   }),...servers.map(server=>row('本地模型',localServerText(server),server.models.some(item=>!item.cloud)?'good':'')));
   if(accounts.some(account=>account.state==='installing')&&$('accounts-section').open&&$('team-dialog').open)timer=setTimeout(loadAccounts,4000);
  }catch(error){say('account-result',error.message);}
 }
 async function loadConnections(){
  say('connection-result','正在詢問 Claude，大約需要幾秒…');
  try{
   const {services,others}=await api('connections');
   $('connection-list').replaceChildren(...[...services.map(({label,state})=>[label,state]),...others.map(({name,state})=>[name,state])].map(([name,state])=>row(name,serviceText[state],state==='connected'?'good':'')));
   say('connection-result','這裡顯示的是 Claude 成員的連線。剛連好的服務，要等成員下次重新啟動才會出現。');
  }catch(error){say('connection-result',error.message);}
 }
 function showMemory({auto,items}){
  $('memory-auto').checked=auto;
  $('memory-list').replaceChildren(...Object.entries(memoryKinds).flatMap(([category,label])=>{
   const own=items.filter(item=>item.category===category);if(!own.length)return[];
   return[el('h3','',label),...own.map(item=>row(item.text,item.by?item.by+' 記下的':'你寫的','',
    button('修改',async()=>{$('memory-category').value=item.category;$('memory-text').value=item.text;$('memory-form').dataset.replaces=item.id;$('memory-save').textContent='保存修改';$('memory-text').focus();},'修改：'+item.text),
    button('刪除',async()=>{if(confirmText('要忘記這件事嗎？\n'+item.text))await saveMemory({action:'remove',id:item.id});},'刪除：'+item.text)))];
  }));
  if(!items.length)$('memory-list').append(el('p','','還沒有記憶。直接跟任何一位成員說「記住我的公司是…」，或在下面自己寫。'));
 }
 const resetMemory=()=>{delete $('memory-form').dataset.replaces;$('memory-text').value='';$('memory-save').textContent='記住';};
 async function saveMemory(data){
  try{showMemory(await api('user-memory',data));say('memory-result','');return true;}catch(error){say('memory-result',error.message);return false;}
 }
 async function loadMemory(){try{showMemory(await api('user-memory'));}catch(error){say('memory-result',error.message);}}

 for(const [id,load]of [['accounts-section',loadAccounts],['connections-section',loadConnections],['memory-section',loadMemory]])
  $(id).addEventListener('toggle',()=>{if($(id).open)load();else if(id==='accounts-section')clearTimeout(timer);});
 $('account-refresh').onclick=()=>{say('account-result','');loadAccounts();};
 $('connection-refresh').onclick=loadConnections;
 $('memory-auto').onchange=()=>saveMemory({action:'auto',auto:$('memory-auto').checked}).then(saved=>{if(!saved)loadMemory();});
 $('memory-form').onsubmit=async event=>{
  event.preventDefault();const replaces=$('memory-form').dataset.replaces;
  if(await saveMemory({action:'save',category:$('memory-category').value,text:$('memory-text').value,...(replaces?{replaces}:{})}))resetMemory();
 };
 $('team-dialog').addEventListener('close',()=>{clearTimeout(timer);for(const id of ['accounts-section','connections-section','memory-section'])$(id).open=false;resetMemory();});

 // The engine picker: a local model is chosen by name from what is running now.
 async function loadLocalPicker(current){
  const select=$('agent-local');say('agent-local-help','正在找這台電腦的模型…');
  let servers=[];try{({servers}=await api('local-models'));}catch(error){say('agent-local-help',error.message);}
  const choices=localChoices(servers),wanted=current?current.server+'|'+current.model:'';
  if(wanted&&!choices.some(choice=>choice.value===wanted))choices.unshift({value:wanted,text:current.model+'（目前沒有執行）'});
  select.replaceChildren(...choices.map(({value,text})=>{const option=el('option','',text);option.value=value;return option;}));
  if(wanted)select.value=wanted;
  if(servers.length)say('agent-local-help',choices.length?'在這台電腦上執行，不花訂閱額度。記憶長度請在 Ollama 或 LM Studio 調到 64k 以上，太小會答非所問。':servers.map(localServerText).join('；')+'。');
 }
 const pickedLocal=()=>{const value=$('agent-local').value,at=value.indexOf('|');if(at<1)throw Error('請先打開 Ollama 或 LM Studio，並下載一個模型。');return{server:value.slice(0,at),model:value.slice(at+1)};};
 return{loadLocalPicker,pickedLocal};
}
