// The "AI accounts" and "connected services" settings on the host. The web page
// can only pick from the fixed tools and sign-in commands in ai-tools.mjs. It
// starts an installer or opens the vendor's sign-in in Terminal; passwords,
// tokens and service data never pass through the workbench.
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';import {promisify} from 'node:util';
import {AI_TOOLS,aiTool,toolPath,installTool,loginOption,loginScript} from './ai-tools.mjs';
const exec=promisify(execFile),here=path.dirname(fileURLToPath(import.meta.url));
const failure=(message,status=400)=>Object.assign(Error(message),{status});
export const SERVICES=[
 {id:'gmail',label:'Gmail',match:/gmail/i},
 {id:'drive',label:'Google Drive',match:/google[ _-]?drive/i},
 {id:'calendar',label:'Google 行事曆',match:/google[ _-]?calendar/i},
 {id:'github',label:'GitHub',match:/github/i},
 {id:'vercel',label:'Vercel',match:/vercel/i},
];
// One line per server: "claude.ai Gmail: https://… - ✔ Connected". Only the
// name and the status are kept, because an address can carry a secret.
export function parseConnections(text){
 const servers=[];
 for(const line of String(text).split('\n')){
  const match=line.match(/^(\S.*?): .* - (✔|✓|!|✘|✗)\s*(.+)$/u);if(!match)continue;
  const state=/[✔✓]/u.test(match[2])?'connected':/auth/i.test(match[3])?'needs_login':'failed';
  servers.push({name:match[1].replace(/^claude\.ai /,'').slice(0,80),state});
 }
 const rank=['connected','needs_login','failed'];
 const services=SERVICES.map(({id,label,match})=>({id,label,state:rank.find(state=>servers.some(server=>server.state===state&&match.test(server.name)))||'none'}));
 return{services,others:servers.filter(server=>!SERVICES.some(({match})=>match.test(server.name)))};
}
async function readStatus(){
 const {stdout}=await exec(process.execPath,[path.join(here,'agent-status.mjs')],{encoding:'utf8',timeout:90_000,maxBuffer:1024*1024});
 return JSON.parse(stdout).tools;
}
async function openTerminal(name,option,home){
 const folder=path.join(home,'logins'),file=path.join(folder,name+'.command');
 fs.mkdirSync(folder,{recursive:true,mode:0o700});
 fs.writeFileSync(file,loginScript(name,option),{mode:0o700});fs.chmodSync(file,0o700);
 await exec('/usr/bin/open',['-a','Terminal',file],{timeout:15_000});
}
export function hostAccounts({home,headless=true,platform=process.platform,status=readStatus,find=toolPath,install=installTool,open=openTerminal,servers}={}){
 const jobs=new Map();let reading,checking;
 const listServers=servers||(async()=>{
  const claude=find('claude');if(!claude)throw failure('請先在「AI 帳號」安裝並登入 Claude。');
  try{return(await exec(claude,['mcp','list'],{cwd:home,encoding:'utf8',timeout:60_000,maxBuffer:1024*1024})).stdout;}
  catch{throw failure('Claude 沒有回報連線狀態，請確認已登入後再試。',502);}
 });
 const supported=()=>{if(!headless)throw failure('請先完成背景版安裝。');};
 return{
  async list(){
   reading||=status().finally(()=>{reading=null;});const tools=await reading;
   return{canOpenTerminal:platform==='darwin',accounts:AI_TOOLS.filter(tool=>tool.logins.length||!find(tool.name)).map(tool=>{
    const found=tools.find(item=>item.name===tool.name)||{},job=jobs.get(tool.name);
    const state=job?.state==='installing'?'installing':!found.installed?'missing':!tool.logins.length?'ready':found.loggedIn===true?'signed_in':found.loggedIn===false?'signed_out':'unknown';
    return{name:tool.name,label:tool.label,state,account:found.account||null,plan:found.plan||null,
     logins:tool.logins.map(({id,label})=>({id,label})),source:new URL(tool.installer).host,...(state==='missing'&&job?.error?{error:job.error}:{})};
   })};
  },
  install(name){
   supported();const tool=aiTool(name);if(!tool)throw failure('不支援安裝這個工具。');
   if(jobs.get(name)?.state==='installing')return{state:'installing'};
   jobs.set(name,{state:'installing'});
   install(name).then(()=>jobs.delete(name),error=>jobs.set(name,{state:'failed',error:String(error.message).slice(0,300)}));
   return{state:'installing'};
  },
  async login(name,option){
   supported();
   try{loginOption(name,option);}catch(error){throw failure(error.message);}
   if(!find(name))throw failure('請先安裝 '+aiTool(name).label+'。');
   if(platform!=='darwin')throw failure('只有 Mac 能從這裡打開登入視窗，請在主機的終端機登入。');
   try{await open(name,option,home);}catch{throw failure('無法打開主機的「終端機」，請確認 Mac 已登入桌面。',502);}
   return{opened:true};
  },
  async connections(){checking||=listServers().finally(()=>{checking=null;});return parseConnections(await checking);},
 };
}
