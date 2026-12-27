// The health check at the top of the settings. It asks the Mac how things are,
// adds what only this device knows, and offers a button where that helps.
const order={bad:0,warn:1,good:2};
export const healthSummary=items=>{
 const bad=items.filter(item=>item.state==='bad').length,warn=items.filter(item=>item.state==='warn').length;
 return bad?`有 ${bad} 件事需要處理`+(warn?`，另外 ${warn} 件可以注意`:''):warn?`都能用，有 ${warn} 件可以注意`:'全部正常';
};
export const sortHealth=items=>items.map((item,index)=>({item,index})).sort((a,b)=>order[a.item.state]-order[b.item.state]||a.index-b.index).map(({item})=>item);
// Whether notifications reach this very phone or computer.
export function withThisDevice(items,device){
 return items.map(item=>{
  if(item.id!=='notifications')return item;
  if(device==='off')return{...item,state:item.state==='good'?'warn':item.state,text:item.text+(item.state==='good'?'但這台裝置沒有開。':''),fix:{action:'notifications',label:'在這台開啟'}};
  if(device==='blocked')return{...item,state:item.state==='good'?'warn':item.state,text:item.text+'這台裝置把 Herdr 的通知關掉了，要到系統設定打開。'};
  return item;
 });
}
export function mountHealth({$,el,api,device,enableNotifications}){
 let request=0,known=[];
 const say=text=>{$('health-result').textContent=text;};
 async function fix(item,action){
  try{
   if(action.action==='service')await api('health',{action:'service'});
   else if(action.action==='awake')await api('awake',{on:true});
   else if(action.action==='notifications')await enableNotifications();
   else if(action.action==='routine')await api('routine',{action:'on',id:action.id});
   else if(action.action==='run'){await api('routine',{action:'run',id:action.id});say('已經請它現在做一次，做完會在對話裡回覆。');return;}
   else if(action.action==='login'){await api('accounts',{action:'login',name:action.name,option:action.option});say('已在 Mac 上打開登入視窗，請到 Mac 完成，再按「重新檢查」。');return;}
   else if(action.action==='install'){await api('accounts',{action:'install',name:action.name});say('正在安裝，過幾分鐘再按「重新檢查」。');return;}
   await load();
  }catch(error){say(error.message);}
 }
 function show(){
  $('health-list').replaceChildren(...sortHealth(known).map(item=>{
   const row=el('div','health-row '+item.state),copy=el('div','host-copy'),mark=el('span','health-mark',{good:'✓',warn:'!',bad:'✕'}[item.state]);
   mark.setAttribute('role','img');mark.setAttribute('aria-label',{good:'正常',warn:'可以注意',bad:'需要處理'}[item.state]);
   copy.append(el('strong','',item.label),el('span','health-text',item.text));row.append(mark,copy);
   const fixes=item.fixes||(item.fix?[item.fix]:[]);
   if(fixes.length){const box=el('div','host-actions');for(const action of fixes){const button=el('button','',action.label);button.type='button';button.setAttribute('aria-label',item.label+'：'+action.label);button.onclick=async()=>{button.disabled=true;try{await fix(item,action);}finally{button.disabled=false;}};box.append(button);}row.append(box);}
   return row;
  }));
 }
 async function load(){
  const mine=++request;say('');$('health-summary').textContent='正在檢查…';$('health-refresh').disabled=true;
  try{
   const accounts=api('health?part=accounts').then(({items})=>items,error=>[{id:'accounts',label:'AI 帳號',state:'warn',text:'這次讀不到登入狀態：'+error.message}]);
   const [{items},own]=await Promise.all([api('health'),device()]);if(mine!==request)return;
   // This page came from the Mac just now, so the address works.
   known=[{id:'address',label:'手機網址',state:'good',text:'網址是通的。手機要裝 Tailscale、登入同一個帳號才打得開。'},...withThisDevice(items,own)];show();
   const signedIn=await accounts;if(mine!==request)return;
   known=[...known,...signedIn];show();$('health-summary').textContent=healthSummary(known);
  }catch{
   if(mine!==request)return;known=[{id:'address',label:'連不到你的 Mac',state:'bad',text:'請確認 Mac 有開機、沒有睡著，而且 Mac 和這台裝置的 Tailscale 都有開啟並登入同一個帳號。'}];show();$('health-summary').textContent=healthSummary(known);
  }finally{if(mine===request)$('health-refresh').disabled=false;}
 }
 $('health-refresh').onclick=load;
 $('health-section').addEventListener('toggle',()=>{if($('health-section').open)load();});
 $('team-dialog').addEventListener('close',()=>{request++;$('health-section').open=false;});
 return{open(){$('health-section').open=true;}};
}
