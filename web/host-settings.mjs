// Settings that belong to the host, not to one project: AI accounts, connected
// services and what the members remember about the owner.
const accountText={missing:'還沒安裝',installing:'安裝中…',signed_in:'已登入',signed_out:'未登入',unknown:'已安裝，登入狀態讀不到',ready:'已安裝'};
const serviceText={connected:'已連接',needs_login:'需要重新登入',failed:'連不上',none:'還沒連接'};
const memoryKinds={me:'關於你',company:'公司',customer:'客戶',preference:'偏好與習慣',other:'其他'};
const claudeChoices={opus:'Opus（最新版）',sonnet:'Sonnet（最新版，較省額度）',haiku:'Haiku（最新版，最快）',fable:'Fable（最新版）','claude-opus-5-5':'Opus 5.5','claude-fable-5-2':'Fable 5.2'};
// Full Claude names read "Opus 5.5"; MiniMax names drop their service prefix.
export function modelName(model){
 const parts=String(model).match(/^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/);
 return claudeChoices[model]||(parts?parts[1][0].toUpperCase()+parts[1].slice(1)+' '+parts[2]+(parts[3]?'.'+parts[3]:''):String(model).replace(/^minimax\//,'').replace(/^gpt-/,'GPT-'));
}
// Beside a name in the chat list there is room for the name of the model only.
export function shortModel(label){
 return label.replace(/^(?:下次|上次)：|^本地模型 · /,'').replace(/\s*[（(].*/,'').split(' / ')[0];
}
// A tool shows "Gemini 4 Neon" for what it is told to start as "gemini-4-neon-high".
export function sameModel(chosen,seen){
 const plain=value=>modelName(value||'').toLowerCase().replace(/（.*/,'').replace(/[^a-z0-9.]/g,''),a=plain(chosen),b=plain(seen);
 return!!a&&!!b&&(a.includes(b)||b.includes(a));
}
export function localChoices(servers){
 return servers.flatMap(({server,label,models})=>models.filter(item=>!item.cloud).map(({model,tools})=>({value:server+'|'+model,text:label+' · '+model+(tools===false?'（只能聊天，不會用工具）':'')})));
}
export function localServerText({label,running,locked,models}){
 if(locked)return label+'：需要密碼，請在它的設定關掉驗證';
 if(!running)return label+'：沒有開啟';
 const usable=models.filter(item=>!item.cloud).length;
 return label+'：'+(usable?'找到 '+usable+' 個模型':'已開啟，但還沒有下載模型');
}
export function updateText({supported,current,available,running,failed,error}){
 if(!supported)return'';
 if(running)return'正在更新，大約需要一兩分鐘。可以先關掉這一頁，對話都會保留。';
 if(failed)return'上次沒有更新成功：'+failed;
 if(available)return'有新版本 v'+available.client;
 return error||(current?'已經是最新版':'');
}
export function mountHostSettings({$,el,api,version='',confirmText=text=>globalThis.confirm(text)}){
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

 // A phone cannot scan its own screen, so it only gets the address.
 async function showAddress(){
  if(!$('address-card').hidden)return;
  let address;try{address=await api('address');}catch{return;}
  const {url,size,path}=address,phone=globalThis.matchMedia('(pointer:coarse)').matches;
  $('address-url').textContent=url;$('address-how').textContent=phone?'在那台裝置的瀏覽器貼上網址':'用手機相機掃 QR code，或貼上網址';
  if(!phone){
   const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),squares=document.createElementNS(svg.namespaceURI,'path');
   svg.setAttribute('viewBox',`-4 -4 ${size+8} ${size+8}`);svg.setAttribute('role','img');svg.setAttribute('aria-label','Herdr 網址的 QR code');svg.setAttribute('shape-rendering','crispEdges');squares.setAttribute('d',path);svg.append(squares);$('address-qr').replaceChildren(svg);
  }
  $('address-copy').onclick=async()=>{try{await navigator.clipboard.writeText(url);say('address-copy','已複製');}catch{say('address-copy','請長按上面的網址複製');}setTimeout(()=>say('address-copy','複製網址'),2500);};
  $('address-card').hidden=false;
 }
 // Keeping awake and updating belong to the Mac, whichever device asks.
 async function showAwake(saved){
  try{const {supported,on}=saved||await api('awake');$('awake-row').hidden=!supported;$('keep-awake').checked=on;}catch{}
 }
 $('keep-awake').onchange=async()=>{try{showAwake(await api('awake',{on:$('keep-awake').checked}));}catch(error){$('keep-awake').checked=!$('keep-awake').checked;say('awake-note',error.message);}};
 let updateTimer;
 function showUpdate(update){
  const {supported,available,running,auto}=update;clearTimeout(updateTimer);
  $('keeper-version').textContent=version+(available&&!running?' · 有新版本':'');$('keeper-version').classList.toggle('new',!!available&&!running);
  say('update-state',updateText(update));$('update-start').hidden=!available||running;$('update-check').hidden=!supported||!!available||running;
  $('update-auto-row').hidden=!supported;$('update-auto').checked=auto;
  $('update-notes').hidden=!available?.notes.length;$('update-notes').replaceChildren(...(available?.notes||[]).map(note=>el('li','',note)));
  updateTimer=setTimeout(loadUpdate,running?4000:60*60_000);
 }
 // The service restarts in the middle of an update, so a missed answer is normal.
 async function loadUpdate(){try{showUpdate(await api('update'));}catch{clearTimeout(updateTimer);updateTimer=setTimeout(loadUpdate,5000);}}
 const updateAction=(id,action)=>{$(id).onclick=async()=>{$(id).disabled=true;try{const update=await action();if(update)showUpdate(update);}catch(error){say('update-state',error.message);}finally{$(id).disabled=false;}};};
 updateAction('update-check',()=>{say('update-state','正在檢查…');return api('update?check=1');});
 updateAction('update-start',()=>confirmText('現在更新 Herdr？\n會重新啟動一兩分鐘，對話和設定都會保留。')?api('update',{action:'start'}):null);
 $('update-auto').onchange=async()=>{try{showUpdate(await api('update',{action:'auto',auto:$('update-auto').checked}));}catch(error){$('update-auto').checked=!$('update-auto').checked;say('update-state',error.message);}};
 $('keeper-version').textContent=version;loadUpdate();
 $('manage-team').addEventListener('click',()=>{showAddress();showAwake();loadUpdate();});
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

 // What each signed-in tool says it offers. The saved choice is there at once,
 // so saving before the list arrives never changes it.
 let modelRequest=0;
 async function loadModelPicker(provider,current){
  const select=$('agent-model'),request=++modelRequest;
  const show=choices=>{
   const picked=select.value;select.replaceChildren(...choices.map(({model,label})=>{const option=el('option','',label);option.value=model;return option;}));
   return picked;
  };
  if(provider==='claude'){show(Object.entries(claudeChoices).map(([model,label])=>({model,label})));select.value=current||'claude-opus-5-5';say('agent-model-help','「最新版」會自動跟著 Claude 更新。');return;}
  const base=[{model:'',label:'自動（跟著這個 AI 自己的設定）'},...(current?[{model:current,label:modelName(current)}]:[])];
  show(base);select.value=current||'';say('agent-model-help','正在查詢你可以用的模型…');
  let found={state:'failed',models:[]};try{found=await api('models?provider='+encodeURIComponent(provider));}catch{}
  if(request!==modelRequest)return;
  const picked=show([base[0],...(current&&!found.models.some(item=>item.model===current)?[base[1]]:[]),...found.models]);select.value=picked;
  say('agent-model-help',{ready:'能用哪些模型，看你的訂閱方案。換模型會開新的對話視窗，並帶上之前的重點。',missing:'這個 AI 還沒安裝，請到「設定 → AI 帳號」安裝。',login:'登入後才看得到模型，請到「設定 → AI 帳號」登入。',failed:'暫時查不到模型清單，先用自動即可。'}[found.state]);
 }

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
 return{loadLocalPicker,pickedLocal,loadModelPicker};
}
