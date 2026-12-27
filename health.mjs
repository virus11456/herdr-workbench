// The health check in the settings: is everything that has to work working, said
// in plain words, with a button where the workbench can put it right itself.
// It only reads. Each fix is a separate, fixed action the owner presses.
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {execFile} from 'node:child_process';import {promisify} from 'node:util';
import {guardHistory} from './guard.mjs';
import {serviceAlive} from './storage.mjs';
import {toolPath} from './ai-tools.mjs';
const exec=promisify(execFile),DAY=24*3600_000,LATE=20*60_000;
const QUEUE='dev.herdr.workbench-queue';
const item=(id,label,state,text,fix)=>({id,label,state,text,...(fix?{fix}:{})});
const NAMES={claude:'Claude',codex:'ChatGPT',minimax:'MiniMax',antigravity:'Google'},TOOLS={claude:'claude',codex:'codex',minimax:'mcode',antigravity:'agy'};
const clock=at=>new Date(at).toLocaleString('zh-TW',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});

export function serviceItem(alive,canStart){
 return alive?item('service','背景服務','good','正常運作，訊息會有人處理。')
  :item('service','背景服務','bad','沒有在運作，你傳的訊息會先排著等。',canStart?{action:'service',label:'修好它'}:undefined);
}
export function awakeItem({supported,on}){
 if(!supported)return null;
 return on?item('awake','Mac 不會自己睡著','good','保持喚醒已開啟。筆電蓋上蓋子還是會睡著。')
  :item('awake','Mac 可能會睡著','warn','睡著時手機連不上，定時工作也不會做。',{action:'awake',label:'保持喚醒'});
}
export function notificationItem(devices){
 if(!devices.length)return item('notifications','手機通知','warn','還沒有任何裝置開啟通知，有事要你決定時不會提醒你。');
 const failing=devices.filter(device=>device.lastError).length;
 if(failing)return item('notifications','手機通知','bad',`${devices.length} 台裝置有開，其中 ${failing} 台最近一次沒有送出去，會自動再試。`);
 const last=Math.max(0,...devices.map(device=>device.lastSentAt||0));
 return item('notifications','手機通知','good',`${devices.length} 台裝置有開`+(last?`，上一次通知是 ${clock(last)}。`:'，還沒有通知過。'));
}
export function routineItems(list,now=Date.now()){
 const on=list.filter(routine=>routine.status==='on'),stopped=list.filter(routine=>routine.status==='off'&&routine.offReason),items=[];
 for(const routine of stopped)items.push(item('routine:'+routine.id,'定時工作：'+routine.title,'warn','已暫停：'+routine.offReason+'。',{action:'routine',id:routine.id,label:'重新開啟'}));
 for(const routine of on){
  const last=routine.runs.filter(run=>['done','failed','skipped'].includes(run.state)).at(-1);
  if(routine.nextAt&&routine.nextAt<now-LATE)items.push(item('routine:'+routine.id,'定時工作：'+routine.title,'bad',`${clock(routine.nextAt)} 該做，但還沒開始。先確認上面的背景服務。`));
  else if(last?.state==='failed')items.push(item('routine:'+routine.id,'定時工作：'+routine.title,'warn',`${clock(last.at)} 那次沒有做成：${last.summary||'沒有說明'}。`,{action:'run',id:routine.id,label:'現在做一次'}));
  else if(last?.state==='skipped'&&/電腦沒開/.test(last.summary||''))items.push(item('routine:'+routine.id,'定時工作：'+routine.title,'warn',`${clock(last.at)} 那次因為電腦沒開，沒有做。`,{action:'run',id:routine.id,label:'現在做一次'}));
 }
 if(on.length&&!items.length)items.push(item('routines','定時工作','good',`${on.length} 個定時工作，都有準時做。`));
 return items;
}
const has=(file,text)=>{try{return fs.readFileSync(file,'utf8').includes(text);}catch{return false;}};
// Which tools really have the check in front of them on this computer.
export function guardedTools(home,userHome=os.homedir()){
 return{claude:has(path.join(home,'team-claude-settings.json'),'guard.mjs'),antigravity:has(path.join(userHome,'.gemini/config/hooks.json'),'herdr-workbench-guard'),minimax:has(path.join(userHome,'.minimax/hooks.json'),'guard.mjs')};
}
export function guardItem(used,guarded,history,now=Date.now(),older=0){
 const covered=['claude','antigravity','minimax'].filter(provider=>used.includes(provider)),open=covered.filter(provider=>!guarded[provider]);
 const names=list=>list.map(provider=>NAMES[provider]).join('、');
 if(open.length)return item('guard','寄出前先問你','bad',names(open)+' 還沒有裝上這道檢查，請重新更新一次 Herdr。');
 const stopped=history.filter(entry=>entry.at>now-7*DAY).length;
 const text=[covered.length?names(covered)+' 用連接的服務寄信、分享、發布或刪除前，會先核對你有沒有按同意。'+(stopped?`最近 7 天擋下 ${stopped} 次。`:''):'',used.includes('codex')?'ChatGPT 會自己停下來，在 Mac 上再問你一次。':''].filter(Boolean);
 if(older)return item('guard','寄出前先問你','warn',`有 ${older} 位成員的視窗是更新前開的，還沒有這道核對。下次傳訊息給他們時會自動換新，不用另外處理。`);
 return text.length?item('guard','寄出前先問你','good',text.join('')):null;
}
export function accountItems(accounts,used){
 const items=[];
 for(const account of accounts){
  const provider=Object.keys(TOOLS).find(key=>TOOLS[key]===account.name),needed=account.name==='hc'||used.includes(provider);
  const logins=account.logins.map(login=>({action:'login',name:account.name,option:login.id,label:login.label}));
  if(account.state==='signed_in'||account.state==='ready')items.push(item('account:'+account.name,account.label,'good','已登入'+(account.account?'：'+account.account:'')+'。'));
  else if(account.state==='signed_out')items.push({...item('account:'+account.name,account.label,needed?'bad':'warn','登入已失效或還沒登入'+(needed?'，它的成員現在不能工作。':'。')),fixes:logins});
  else if(account.state==='installing')items.push(item('account:'+account.name,account.label,'warn','正在安裝…'));
  else if(account.state==='unknown')items.push({...item('account:'+account.name,account.label,'warn','已安裝，但讀不到登入狀態。成員能正常回覆的話就不用理會。'),fixes:logins});
  else if(needed)items.push(item('account:'+account.name,account.label,'bad','還沒安裝'+(account.name==='hc'?'，沒有它什麼都不能動。':'，它的成員現在不能工作。'),{action:'install',name:account.name,label:'安裝'}));
 }
 return items;
}
export async function startQueue({home,platform=process.platform,run=(file,args)=>exec(file,args,{timeout:20_000}),alive=()=>serviceAlive(home),wait=ms=>new Promise(done=>setTimeout(done,ms))}){
 const problem=message=>Object.assign(Error(message),{status:502});
 if(platform!=='darwin')throw problem('這台主機請用系統的服務管理重新啟動背景服務。');
 const domain='gui/'+process.getuid(),file=path.join(os.homedir(),'Library/LaunchAgents',QUEUE+'.plist');
 try{await run('/bin/launchctl',['kickstart','-k',domain+'/'+QUEUE]);}
 catch{try{await run('/bin/launchctl',['bootstrap',domain,file]);}catch{throw problem('背景服務叫不起來，請把 Mac 重新開機一次；如果還是不行，重新安裝 Herdr。');}}
 for(let n=0;n<20;n++){if(alive())return true;await wait(500);}
 throw problem('已經重新啟動，但它還沒有回應，請等一分鐘再檢查一次。');
}
// Everything else stands on the core, so whether it replies is asked directly.
// When it is not installed, the list of tools says so and offers to install it.
export function coreItem(ok,installed=!!toolPath('hc')){
 return ok?item('core','Herdr 核心','good','成員的視窗都讀得到。'):installed?item('core','Herdr 核心','bad','沒有回應，成員暫時叫不動。請把 Mac 重新開機一次。'):null;
}
export const guardStops=home=>guardHistory(home);
