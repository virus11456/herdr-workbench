#!/usr/bin/env node
import {networkSettings,miniMaxNetworkPermissions} from './agent-policy.mjs';
import {guardHook} from './guard.mjs';
// Workbench deployment is independent from the upstream Herdr desktop installer.
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';
import {fileURLToPath,pathToFileURL} from 'node:url';import {randomUUID} from 'node:crypto';import {execFileSync,spawnSync} from 'node:child_process';import {createInterface} from 'node:readline/promises';
import {validateDriveRoot} from './storage.mjs';
import {setTimeout as delay} from 'node:timers/promises';
import {hooksSettings} from './team-runtime.mjs';
import {quotaStatusSettings} from './provider-quota.mjs';
import {AI_TOOLS,findTool,toolPath,installMissing,loginSteps,miniMaxLauncher} from './ai-tools.mjs';
import {clientNumber} from './app-update.mjs';
import {collectAgentStatus} from './agent-status.mjs';
const source=path.dirname(fileURLToPath(import.meta.url));
const quote=s=>"'"+String(s).replaceAll("'","'\\''")+"'";
const xml=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
export {findTool};
export function mergeProjects(groups){
 const map=new Map();
 for(const group of groups)for(const item of group||[]){
  const folder=fs.realpathSync(item.folder),old=map.get(folder),chats=new Map((old?.chats||[]).map(c=>[c.id,c]));
  for(const chat of item.chats||[])if(!chats.has(chat.id))chats.set(chat.id,chat);
  map.set(folder,{...item,...old,folder,chats:[...chats.values()].sort((a,b)=>(a.createdAt||0)-(b.createdAt||0))});
 }
 return [...map.values()];
}
export function deploymentPlan(input,tools){
 const home=input.home||path.join(os.homedir(),'.config/herdr-workbench'),bin=input.bin||path.join(os.homedir(),'.local/bin'),core=input.core||path.join(os.homedir(),'.config/herdr-core');
 if(!/^https:\/\/[a-z0-9.-]+(?::[0-9]+)?$/.test(input.origin||'')||!input.login||/[\r\n\0]/.test(input.login))throw Error('需要有效的 HTTPS origin 與本人 Tailscale LoginName。');
 const port=Number(input.port||48724);if(!Number.isInteger(port)||port<1024||port>65535)throw Error('port 必須為 1024–65535。');
 const cloud=path.join(os.homedir(),'Library/CloudStorage');if(path.resolve(home).startsWith(cloud+path.sep))throw Error('執行控制資料不得存進雲端同步資料夾。');
 let driveRoot=input.driveRoot?validateDriveRoot(input.driveRoot):null;
 const config={appHome:home,headless:true,stateRoot:path.join(home,'runtime/projects'),origin:input.origin,allowedLogin:input.login,port,projectRoot:driveRoot||input.projectRoot||path.join(os.homedir(),'HerdrProjects'),driveRoot,legacyProjects:input.legacyProjects||[],projectOrigins:input.projectOrigins||{}};
 config.codexQuotaCli=tools.codex||path.join(bin,'codex');
 if(tools.mmx)config.miniMaxQuotaCli=tools.mmx;
 const files=[];const add=(target,content,mode=0o600)=>files.push({target,content,mode});
 for(const name of ['package.json','package-lock.json','reply-recovery.mjs','jsonl.mjs','team-runtime.mjs','provider-usage.mjs','provider-quota.mjs','project-memory.mjs','project-archive.mjs','process-lock.mjs','process-tree.mjs','background.mjs','storage.mjs','checklist.mjs','direct.mjs','teamwork.mjs','queue-wake.mjs','agy-reply.mjs','minimax-reply.mjs','agent-policy.mjs','worker-chat.mjs','ai-tools.mjs','agent-status.mjs','host-accounts.mjs','user-memory.mjs','app-store.mjs','guard.mjs','outgoing.mjs','health.mjs','search.mjs','routines.mjs','workflow.mjs','host-options.mjs','app-update.mjs','self-update.mjs'])add(path.join(home,name),fs.readFileSync(path.join(source,name)));
 const agyHooks=input.antigravityHooks||path.join(os.homedir(),'.gemini/config/hooks.json');let existingHooks={};
 try{existingHooks=JSON.parse(fs.readFileSync(agyHooks,'utf8'));if(!existingHooks||typeof existingHooks!=='object'||Array.isArray(existingHooks))throw Error('Invalid hooks file');}catch(e){if(e.code!=='ENOENT')throw e;}
 add(agyHooks,JSON.stringify({...existingHooks,'herdr-workbench-reply':{Stop:[{type:'command',command:quote(tools.node)+' '+quote(path.join(home,'agy-reply.mjs')),timeout:10}]},'herdr-workbench-guard':{PreToolUse:[guardHook(home,tools.node,'antigravity')]}},null,2)+'\n');
 if(input.networkPreapproved){const file=input.minimaxPermissions||path.join(os.homedir(),'.minimax/permission.json');let previous;try{previous=JSON.parse(fs.readFileSync(file,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}add(file,JSON.stringify(miniMaxNetworkPermissions(previous),null,2)+'\n');}
 const minimaxHooks=input.minimaxHooks||path.join(os.homedir(),'.minimax/hooks.json');let previousMinimax={enabled:true,hooks:{}};
 try{previousMinimax=JSON.parse(fs.readFileSync(minimaxHooks,'utf8'));if(!previousMinimax||typeof previousMinimax!=='object'||Array.isArray(previousMinimax))throw Error('Invalid MiniMax hooks file');}catch(e){if(e.code!=='ENOENT')throw e;}
 const stop=(previousMinimax.hooks?.Stop||[]).map(group=>({...group,hooks:(group.hooks||[]).filter(hook=>hook.name!=='Herdr reply')})).filter(group=>group.hooks.length);
 stop.push({hooks:[{type:'command',name:'Herdr reply',command:quote(tools.node)+' '+quote(path.join(home,'minimax-reply.mjs')),timeout:10}]});
 const before=(previousMinimax.hooks?.PreToolUse||[]).map(group=>({...group,hooks:(group.hooks||[]).filter(hook=>hook.name!=='Herdr guard')})).filter(group=>group.hooks.length);
 add(minimaxHooks,JSON.stringify({...previousMinimax,hooks:{...previousMinimax.hooks,Stop:stop,PreToolUse:[...before,guardHook(home,tools.node,'minimax')]}},null,2)+'\n');
 const replacements={'@NODE_SHELL@':quote(tools.node),'@NOTIFY_CONFIG@':quote('notify='+JSON.stringify([tools.node,path.join(home,'team-runtime.mjs'),'codex-notify']))};
 for(const name of ['runtime','lead','backup','claude','codex','minimax','antigravity']){
  let text=fs.readFileSync(path.join(source,'bin/herdr-team-'+name),'utf8');
  for(const [key,value]of Object.entries(replacements))text=text.replaceAll(key,value);
  // The original paths occur inside double quoted shell strings.
  const escaped=home.replaceAll('\\','\\\\').replaceAll('"','\\"').replaceAll('$','\\$').replaceAll('`','\\`');
  text=text.replaceAll('$HOME/.config/herdr-app',escaped).replace('set -eu','set -eu\nexport HERDR_WORKBENCH_HOME='+quote(home));
  add(path.join(bin,'herdr-team-'+name),text,0o755);
 }
 for(const [name,marker,command]of [['herdr-claude-task','@CLAUDE_COMMAND@','herdr-team-claude'],['herdr-codex-implement','@CODEX_COMMAND@','herdr-team-codex'],['herdr-minimax-cn','@MINIMAX_COMMAND@','herdr-team-minimax'],['herdr-antigravity-task','@ANTIGRAVITY_COMMAND@','herdr-team-antigravity']]){
  add(path.join(core,'templates',name+'.md'),fs.readFileSync(path.join(source,'templates',name+'.md'),'utf8').replaceAll(marker,quote(path.join(bin,command))));
 }
 for(const name of ['server.mjs','legacy-workers.mjs','agent-models.mjs','artifacts.mjs','attachments.mjs','usage.mjs','push.mjs','tasks.mjs','agent-management.mjs','index.html','app.js','client.mjs','style.css','format.mjs','viewport.mjs','activity.mjs','message-list.mjs','blob.mjs','outbox.mjs','host-settings.mjs','cards.mjs','health.mjs','search.mjs','manifest.webmanifest','sw.js','app-icon.svg','icon-192.png','icon-512.png','apple-touch-icon.png','sheep.svg','shepherd.svg'])add(path.join(home,'web',name),fs.readFileSync(path.join(source,'web',name)));
 add(path.join(home,'team-claude-settings.json'),JSON.stringify({hooks:{...hooksSettings(path.join(home,'team-runtime.mjs'),tools.node).hooks,PreToolUse:[guardHook(home,tools.node,'claude')]},...quotaStatusSettings('claude',home,tools.node),...networkSettings('claude',input.networkPreapproved)},null,2)+'\n');
 add(path.join(home,'team-antigravity-settings.json'),JSON.stringify({...quotaStatusSettings('antigravity',home,tools.node),...networkSettings('antigravity',input.networkPreapproved)},null,2)+'\n');
 add(path.join(home,'agent-policy.json'),JSON.stringify({networkPreapproved:input.networkPreapproved===true,skillInstall:'ask'},null,2)+'\n');
 add(path.join(home,'service.json'),JSON.stringify(config,null,2)+'\n');add(path.join(home,'web/config.json'),JSON.stringify(config,null,2)+'\n');
 if(input.projects)add(path.join(home,'web/projects.json'),JSON.stringify(input.projects,null,2)+'\n');
 const agents=[];
 for(const [kind,program]of [['web',path.join(home,'web/server.mjs')],['queue',path.join(home,'background.mjs')]]){
  const label='dev.herdr.workbench-'+kind,target=path.join(input.launchAgents||path.join(os.homedir(),'Library/LaunchAgents'),label+'.plist');
  const envPath=[bin,path.dirname(tools.node),'/opt/homebrew/bin','/usr/local/bin','/usr/bin','/bin'].join(':');
  const plist=`<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict><key>Label</key><string>${xml(label)}</string><key>ProgramArguments</key><array><string>${xml(tools.node)}</string><string>${xml(program)}</string></array><key>WorkingDirectory</key><string>${xml(home)}</string><key>EnvironmentVariables</key><dict><key>PATH</key><string>${xml(envPath)}</string><key>HERDR_WORKBENCH_HOME</key><string>${xml(home)}</string></dict><key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>ThrottleInterval</key><integer>10</integer><key>StandardOutPath</key><string>${xml(path.join(home,'logs',kind+'.log'))}</string><key>StandardErrorPath</key><string>${xml(path.join(home,'logs',kind+'.error.log'))}</string></dict></plist>`;
  add(target,plist);agents.push({label,target});
 }
 const miniMax=miniMaxLauncher(bin,tools.mcode);if(miniMax)add(miniMax.target,miniMax.content,0o755);
 const links=Object.entries(tools).filter(([name])=>name!=='mcode').flatMap(([name,target])=>{const dest=path.join(bin,name);if(path.resolve(target)===dest)return[];try{fs.lstatSync(dest);return[];}catch(e){if(e.code!=='ENOENT')throw e;}return[{target:dest,source:target}];});
 return {config,files,links,agents};
}
export function applyDeployment(plan){
 const backup=path.join(plan.config.appHome,'backups',new Date().toISOString().replaceAll(':','-')+'-'+randomUUID().slice(0,8));
 fs.mkdirSync(backup,{recursive:true,mode:0o700});const manifest=[];
 for(const [i,file]of plan.files.entries()){
  let old;try{old=fs.lstatSync(file.target);}catch(e){if(e.code!=='ENOENT')throw e;}
  if(old&&!old.isFile()&&!old.isSymbolicLink())throw Error('目的地不是一般檔案：'+file.target);
  const saved=old?path.join(backup,String(i)):null;
  if(old){if(old.isSymbolicLink())fs.symlinkSync(fs.readlinkSync(file.target),saved);else fs.copyFileSync(file.target,saved);}
  manifest.push({target:file.target,backup:saved});
 }
 fs.writeFileSync(path.join(backup,'manifest.json'),JSON.stringify({files:manifest,links:plan.links},null,2),{mode:0o600});
 for(const file of plan.files){fs.mkdirSync(path.dirname(file.target),{recursive:true,mode:0o700});const tmp=file.target+'.'+randomUUID()+'.tmp';fs.writeFileSync(tmp,file.content,{mode:file.mode});fs.renameSync(tmp,file.target);}
 for(const link of plan.links){fs.mkdirSync(path.dirname(link.target),{recursive:true});fs.symlinkSync(link.source,link.target);}
 fs.mkdirSync(path.join(plan.config.appHome,'logs'),{recursive:true,mode:0o700});fs.mkdirSync(plan.config.projectRoot,{recursive:true,mode:0o700});
 return backup;
}
// Puts back every file one applyDeployment call replaced or added.
export function restoreDeployment(backup){
 const {files,links}=JSON.parse(fs.readFileSync(path.join(backup,'manifest.json'),'utf8'));
 for(const {target,backup:saved}of files){
  fs.rmSync(target,{force:true});if(!saved)continue;
  if(fs.lstatSync(saved).isSymbolicLink())fs.symlinkSync(fs.readlinkSync(saved),target);else fs.copyFileSync(saved,target);
 }
 for(const {target}of links)fs.rmSync(target,{force:true});
}
export function buildOf(folder){try{return fs.readFileSync(path.join(folder,'web/index.html'),'utf8').match(/app\.js\?v=([a-z0-9-]+)/)?.[1]||null;}catch{return null;}}
// Both services must come back as the new build: the page by naming it, the
// queue by writing its status again.
const queueStatus=home=>{try{return JSON.parse(fs.readFileSync(path.join(home,'service-status.json'),'utf8'));}catch{return{};}};
export async function serviceReady({config,build,since,oldQueue,tries=30,wait=2000}){
 for(let n=0;n<tries;n++){
  try{
   const response=await fetch('http://127.0.0.1:'+config.port+'/api/address',{headers:{'Tailscale-User-Login':config.allowedLogin},signal:AbortSignal.timeout(5000)});
   const queue=queueStatus(config.appHome);
   if(response.ok&&response.headers.get('x-herdr-ui-build')===build&&queue.time>=since&&!queue.stopped&&queue.pid!==oldQueue)return true;
  }catch{}
  await delay(wait);
 }
 return false;
}
async function startServices(agents){
 for(const a of agents){
  const domain='gui/'+process.getuid();let loaded=false;try{execFileSync('launchctl',['print',domain+'/'+a.label],{stdio:'ignore'});loaded=true;}catch{}
  if(loaded){execFileSync('launchctl',['kickstart','-k',domain+'/'+a.label],{stdio:'inherit'});continue;}
  let error;for(let n=0;n<8;n++){try{execFileSync('launchctl',['bootstrap',domain,a.target],{stdio:'pipe'});error=null;break;}catch(e){error=e;await delay(250);}}
  if(error)throw Error('無法載入背景服務 '+a.label+'；請檢查使用者 LaunchAgent 與本機 logs，不需要 root。');
 }
}
// Dependencies are fetched next to the running copy first, so a failed download
// changes nothing. If the new version does not answer, the old one comes back.
export async function deploy(plan,{build,fetchModules,start,ready=serviceReady}){
 const home=plan.config.appHome,modules=path.join(home,'node_modules'),had=!!buildOf(home);fs.mkdirSync(home,{recursive:true,mode:0o700});
 const staged=fs.mkdtempSync(path.join(home,'staged-'));let backup,old=null;
 try{
  for(const name of ['package.json','package-lock.json'])fs.writeFileSync(path.join(staged,name),plan.files.find(file=>file.target===path.join(home,name)).content);
  fetchModules(staged);if(!fs.existsSync(path.join(staged,'node_modules')))throw Error('需要的元件沒有下載完成，沒有更動任何東西。');
  backup=applyDeployment(plan);console.log('備份：'+backup);
  try{
   if(fs.existsSync(modules)){fs.renameSync(modules,path.join(staged,'previous'));old=path.join(staged,'previous');}
   fs.renameSync(path.join(staged,'node_modules'),modules);
   if(start){const since=Date.now(),oldQueue=queueStatus(home).pid;await start(plan.agents);if(!await ready({config:plan.config,build,since,oldQueue}))throw Error('背景服務沒有在一分鐘內回應。');}
  }catch(error){
   if(!had)throw error;
   restoreDeployment(backup);fs.rmSync(modules,{recursive:true,force:true});if(old)fs.renameSync(old,modules);
   if(start)await start(plan.agents);
   throw Error(error.message+'已經換回原來的版本，資料都還在。');
  }
 }finally{fs.rmSync(staged,{recursive:true,force:true});}
 return backup;
}
async function question(text){const ui=createInterface({input:process.stdin,output:process.stdout});try{return(await ui.question(text)).trim();}finally{ui.close();}}
const yes=async text=>/^[yY]$/.test(await question(text+' [y/N] '));
// Read-only: the address and account this Mac already uses on its own tailnet.
export function parseTailscale(text){
 const data=JSON.parse(text),host=String(data.Self?.DNSName||'').replace(/\.$/,''),login=data.User?.[data.Self?.UserID]?.LoginName;
 return host&&login?{origin:'https://'+host,login}:null;
}
function tailscaleIdentity(){
 for(const file of [toolPath('tailscale'),'/Applications/Tailscale.app/Contents/MacOS/Tailscale']){
  if(file)try{const found=parseTailscale(execFileSync(file,['status','--json'],{encoding:'utf8',timeout:10000,stdio:['ignore','pipe','ignore']}));if(found)return{...found,cli:file};}catch{}
 }
 return null;
}
// What this Mac's private address already does with /herdr. Funnel makes the
// whole address public, so nothing is added while it is on.
export function serveState(text,origin,port){
 const data=JSON.parse(text||'{}')||{},host=new URL(origin).hostname+':443',configs=[data,...Object.values(data.Foreground||{})];
 if(configs.some(config=>config?.AllowFunnel?.[host]))return'public';
 const handlers=configs.map(config=>config?.Web?.[host]?.Handlers||{}),found=handlers.map(items=>items['/herdr']||items['/herdr/']).find(Boolean);
 return!found?'free':String(found.Proxy||'').replace(/\/$/,'')==='http://127.0.0.1:'+port?'connected':'taken';
}
async function answers(url){
 for(let n=0;n<12;n++){
  try{const response=await fetch(url+'health',{signal:AbortSignal.timeout(10000)});if((await response.json()).ok===true)return true;}catch{}
  await delay(2000);
 }
 return false;
}
// Points https://<this Mac>/herdr at the local service, for the owner's own
// devices only. Returns null when the address works, else what is in the way.
export async function connectAddress({tailscale,origin,port,ask,reachable=answers}){
 if(!tailscale)return'讀不到 Tailscale。請打開 Tailscale 並登入，再執行一次安裝。';
 if(tailscale.origin!==origin)return'這台 Mac 現在的 Tailscale 網址是 '+tailscale.origin+'，和之前安裝時的不同。';
 let state;try{state=serveState(execFileSync(tailscale.cli,['serve','status','--json'],{encoding:'utf8',timeout:10000,stdio:['ignore','pipe','ignore']}),origin,port);}catch{return'讀不到 Tailscale 的網址設定。請更新 Tailscale，再執行一次安裝。';}
 if(state==='public')return'這台 Mac 的 Tailscale 開了 Funnel，網址會公開到網路上，所以沒有接通。請先關閉 Funnel，再執行一次安裝。';
 if(state==='taken')return'這個網址的 /herdr 已經給別的服務使用，所以沒有更動。';
 if(state==='free'){
  if(!await ask('要接通網址，讓你自己的手機和其他電腦也能打開 Herdr 嗎？不會公開到網路上。'))return'你選擇先不接通。想接通時，再執行一次安裝。';
  console.log('正在接通。如果下面出現一個網址，請打開它按同意，再回來這裡等一下。');
  if(spawnSync(tailscale.cli,['serve','--bg','--set-path=/herdr','http://127.0.0.1:'+port],{stdio:'inherit',timeout:300000}).status!==0)return'Tailscale 沒有完成設定。請看上面的說明，處理好後再執行一次安裝。';
 }
 console.log('正在確認網址能不能打開，第一次可能要一分鐘…');
 return await reachable(origin+'/herdr/')?null:'已經設定好，但網址還沒有回應。請等幾分鐘再打開看看。';
}
// Each vendor's own sign-in runs here in the owner's terminal; nothing is typed for them.
async function signIn(){
 for(const {name,loggedIn,path:file}of collectAgentStatus()){
  const tool=AI_TOOLS.find(tool=>tool.name===name);if(!file||loggedIn!==false||!tool.logins.length)continue;
  console.log('\n'+tool.label+' 還沒登入。');
  for(const {id,label}of tool.logins){
   if(!await yes('現在'+label+'嗎？'))continue;
   const option=loginSteps(name,id,file);if(option.note){console.log(option.note);await question('按 Enter 打開。');}
   if(spawnSync(file,option.args,{stdio:'inherit'}).status!==0)console.log('沒有完成登入，之後可以在「設定 → AI 帳號」再試。');
   break;
  }
 }
}
async function main(){
 if(process.platform!=='darwin')throw Error('背景安裝器目前僅支援 macOS；Windows 不支援這套 POSIX 啟動器，Linux 尚未實機驗證。');
 if(Number(process.versions.node.split('.')[0])<20)throw Error('需要 Node.js 20+；建議 Node.js 24 LTS。');
 const args=process.argv.slice(2),input={},flags=new Set();
 const names={'--origin':'origin','--login':'login','--project-root':'projectRoot','--drive-root':'driveRoot','--port':'port','--home':'home'};
 for(let i=0;i<args.length;i++){const key=args[i];if(names[key]){if(!args[i+1]||args[i+1].startsWith('--'))throw Error('缺少參數：'+key);input[names[key]]=args[++i];}else if(['--dry-run','--no-start','--help','--import-desktop','--confirm'].includes(key))flags.add(key);else throw Error('未知參數：'+key);}
 if(flags.has('--help')){console.log('node setup.mjs [--dry-run] [--origin https://host.tailnet.ts.net --login owner@example.com] [--drive-root PATH] [--import-desktop] [--no-start]');return;}
 const existingHome=input.home||path.join(os.homedir(),'.config/herdr-workbench');let previous;try{previous=JSON.parse(fs.readFileSync(path.join(existingHome,'service.json')));}catch{}
 const version=JSON.parse(fs.readFileSync(path.join(source,'package.json'),'utf8')).version+' · v'+clientNumber(buildOf(source)),installed=clientNumber(buildOf(existingHome));
 console.log('Herdr 安裝程式 '+version+(installed?'（這台電腦目前是 v'+installed+'）':''));
 try{input.networkPreapproved=JSON.parse(fs.readFileSync(path.join(existingHome,'agent-policy.json'))).networkPreapproved===true;}catch(e){if(e.code!=='ENOENT')throw e;}
 if(previous){input.origin??=previous.origin;input.login??=previous.allowedLogin;input.port??=previous.port;input.projectRoot??=previous.projectRoot;input.driveRoot??=previous.driveRoot;input.legacyProjects=previous.legacyProjects;input.projectOrigins=previous.projectOrigins;}
 if(!input.origin||!input.login){
  const found=tailscaleIdentity();
  if(found){input.origin||=found.origin;input.login||=found.login;console.log('已從這台電腦的 Tailscale 讀到：'+input.origin+'（'+input.login+'）');}
 }
 if(!input.origin||!input.login){
  if(!process.stdin.isTTY)throw Error('首次設定需提供 --origin 與 --login，或在互動式終端執行 Install.command。');
  console.log('讀不到 Tailscale。請先安裝並登入 https://tailscale.com/download ，再重新開啟；或自行填寫：');
  input.origin||=await question('Tailscale HTTPS 網址（不含 /herdr）：');input.login||=await question('Tailscale LoginName：');
 }
 if(flags.has('--import-desktop')){
  const old=path.join(os.homedir(),'.config/herdr-app'),groups=[];
  for(const [file,key]of [[path.join(existingHome,'web/projects.json'),null],[path.join(old,'shared.json'),'team-chat.projects'],[path.join(old,'web/projects.json'),null]]){try{const data=JSON.parse(fs.readFileSync(file));groups.push(key?data[key]||[]:data);}catch(e){if(e.code!=='ENOENT')throw e;}}
  input.projects=mergeProjects(groups);input.legacyProjects=[...new Set([...(previous?.legacyProjects||[]),...groups.slice(1).flatMap(list=>list.map(p=>fs.realpathSync(p.folder)))])];
 }
 const interactive=flags.has('--confirm')&&!flags.has('--dry-run')&&process.stdin.isTTY;
 if(interactive)await installMissing({ask:yes});
 const tools={node:process.execPath};
 for(const {name}of AI_TOOLS){const file=toolPath(name);if(file)tools[name]=file;}
 if(!tools.hc)findTool('hc');
 if(!tools.claude&&!tools.codex)throw Error('Claude 和 ChatGPT（Codex）至少要裝好一個，才能開始使用。');
 try{tools.mmx=findTool('mmx');}catch{}
 const plan=deploymentPlan(input,tools);console.log(JSON.stringify({mode:'background',dependencies:{command:'npm ci --omit=dev --ignore-scripts --no-audit --no-fund',lockfile:'package-lock.json',installScripts:false},files:plan.files.map(f=>f.target),links:plan.links,projects:input.projects?.length||0,drive:plan.config.driveRoot?'configured':'needs_login',miniMaxQuota:!!plan.config.miniMaxQuotaCli,launchAgents:plan.agents.map(a=>a.label)},null,2));
 if(flags.has('--dry-run')){console.log('Dry run：未寫入檔案、未啟動代理、未修改 Tailscale。');return;}
 if(flags.has('--confirm')){if(!process.stdin.isTTY)throw Error('請在主機互動式終端確認安裝。');if(!await yes('依上列範圍備份並安裝？')){console.log('已取消，未安裝。');return;}}
 const npm=findTool('npm'),build=buildOf(source);
 await deploy(plan,{build,start:flags.has('--no-start')?null:startServices,fetchModules:cwd=>execFileSync(npm,['ci','--omit=dev','--ignore-scripts','--no-audit','--no-fund'],{cwd,stdio:'inherit',env:{...process.env,PATH:path.dirname(process.execPath)+path.delimiter+process.env.PATH}})});
 if(interactive)await signIn();
 if(!plan.config.driveRoot)console.log('Google Drive 尚未連線：完成官方桌面版登入，再以 --drive-root 指定串流資料夾。');
 if(!interactive||flags.has('--no-start')){console.log('背景服務已安裝。請依 README 將 Tailscale Serve /herdr 指向 http://127.0.0.1:'+plan.config.port+'。這不會啟用 Funnel。');return;}
 const address=plan.config.origin+'/herdr/',problem=await connectAddress({tailscale:tailscaleIdentity(),origin:plan.config.origin,port:plan.config.port,ask:yes}),line='='.repeat(60);
 console.log('\n'+line+'\n'+(problem?'Herdr '+version+' 裝好了，但網址還沒接通：\n\n':'Herdr '+version+' 裝好了，你的網址是：\n\n')+'   '+address+'\n\n'+(problem||'手機或其他電腦：先安裝 Tailscale 並登入同一個帳號，再打開這個網址。\n之後也能在 Herdr 的「設定」最上面找到，還有 QR code 可以掃。')+'\n'+line);
 if(!problem)try{execFileSync('open',[address],{stdio:'ignore'});}catch{}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(error=>{console.error(error.message);process.exitCode=1;});
