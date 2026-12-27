// The AI command-line tools the workbench drives: where they live, how to get
// a missing one from its vendor, and which online and local models they offer.
// Anything already on this computer is left exactly as it is. Signing in is
// always the owner's own step in the vendor's window; no credential is read.
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {spawn,execFile,execFileSync} from 'node:child_process';

export const AI_TOOLS=[
 {name:'hc',label:'Herdr 核心',installer:'https://releases.herdr.dev/core/install.sh',shell:'/bin/sh',logins:[]},
 {name:'claude',label:'Claude',installer:'https://claude.ai/install.sh',shell:'/bin/bash',logins:[{id:'default',label:'登入',args:['auth','login']}]},
 {name:'codex',label:'ChatGPT（Codex）',installer:'https://chatgpt.com/codex/install.sh',shell:'/bin/sh',env:{CODEX_NON_INTERACTIVE:'true'},logins:[{id:'default',label:'登入',args:['login']}]},
 {name:'mcode',label:'MiniMax',installer:'https://filecdn.minimax.chat/public/install.sh',shell:'/bin/bash',logins:[{id:'global',label:'登入國際版',args:['login','--region','global']},{id:'cn',label:'登入中國版',args:['login']}]},
 {name:'agy',label:'Google（Antigravity）',installer:'https://antigravity.google/cli/install.sh',shell:'/bin/bash',logins:[{id:'default',label:'登入',args:['login']}]},
];
export const aiTool=name=>AI_TOOLS.find(tool=>tool.name===name)||null;
const usable=file=>{try{fs.accessSync(file,fs.constants.X_OK);return fs.statSync(file).isFile();}catch{return false;}};
export function toolPath(name,{home=os.homedir(),env=process.env.PATH||''}={}){
 const folders=[path.join(home,'.local/bin'),...env.split(path.delimiter).filter(Boolean),path.join(home,'.minimax-code/bin'),'/opt/homebrew/bin','/usr/local/bin'];
 return folders.map(folder=>path.join(folder,name)).find(usable)||null;
}
export function findTool(name){
 const found=toolPath(name);if(found)return found;
 throw Error(`缺少 ${name}，請依 README 官方來源安裝；登入與授權需由你親自完成。`);
}
function run(file,args,{env,stdio,timeout}){return new Promise((resolve,reject)=>{
 const child=spawn(file,args,{env,stdio:['ignore',...stdio]});let tail='';
 for(const stream of [child.stdout,child.stderr])stream?.on('data',chunk=>{tail=(tail+chunk).slice(-2000);});
 const timer=setTimeout(()=>child.kill(),timeout);
 child.on('error',error=>{clearTimeout(timer);reject(error);});
 child.on('close',code=>{clearTimeout(timer);code===0?resolve():reject(Error(tail.trim().split('\n').at(-1)?.slice(0,300)||'安裝程式沒有完成（代碼 '+code+'）。'));});
});}
const quote=value=>"'"+String(value).replaceAll("'","'\\''")+"'";
// MiniMax finds its files from the folder it was started in, so it does not
// run through a symlink. Give it a small launcher, and say where one is needed.
export function miniMaxLauncher(bin,found){
 const link=path.join(bin,'mcode');let linked=null;
 try{linked=fs.lstatSync(link).isSymbolicLink()?path.resolve(bin,fs.readlinkSync(link)):link;}catch(error){if(error.code!=='ENOENT')throw error;}
 const target=linked&&linked!==link&&linked.endsWith(path.join('.minimax-code','bin','mcode'))?linked:!linked&&found&&path.resolve(found)!==link?found:null;
 return target?{target:link,content:`#!/bin/sh\nexec ${quote(target)} "$@"\n`}:null;
}
// The launchers start every tool from ~/.local/bin, whichever folder its vendor chose.
function linkTool(name,target,home){
 const bin=path.join(home,'.local/bin'),link=path.join(bin,name);
 if(name==='mcode'){
  const launcher=miniMaxLauncher(bin,target);if(!launcher)return;
  fs.mkdirSync(bin,{recursive:true});fs.rmSync(link,{force:true});fs.writeFileSync(link,launcher.content,{mode:0o755});return;
 }
 if(target===link||usable(link))return;
 try{if(fs.lstatSync(link).isSymbolicLink())fs.unlinkSync(link);else return;}catch(error){if(error.code!=='ENOENT')throw error;}
 fs.mkdirSync(bin,{recursive:true});fs.symlinkSync(target,link);
}
export async function installTool(name,{home=os.homedir(),env=process.env,verbose=false,source}={}){
 const tool=aiTool(name);if(!tool)throw Error('不支援安裝這個工具。');
 const present=toolPath(name,{home,env:env.PATH||''});
 if(present){linkTool(name,present,home);return{name,skipped:true,path:present};}
 const folder=fs.mkdtempSync(path.join(os.tmpdir(),'herdr-install-')),script=path.join(folder,'install.sh');
 const stdio=verbose?['inherit','inherit']:['pipe','pipe'],childEnv={...env,HOME:home,...tool.env};
 try{
  if(source)fs.copyFileSync(source,script);
  else await run('curl',['-fsSL','--proto','=https','--proto-redir','=https','--max-time','60','-o',script,tool.installer],{env:childEnv,stdio:['pipe','pipe'],timeout:70_000});
  if(!fs.readFileSync(script,'utf8').startsWith('#!'))throw Error('官方網站沒有回傳安裝程式，請稍後再試。');
  await run(tool.shell,[script],{env:childEnv,stdio,timeout:15*60_000});
 }finally{fs.rmSync(folder,{recursive:true,force:true});}
 const installed=toolPath(name,{home,env:env.PATH||''});if(!installed)throw Error('安裝程式已結束，但找不到 '+tool.label+'。');
 linkTool(name,installed,home);return{name,skipped:false,path:installed};
}
// One question for everything that is missing; one failure never stops the rest.
export async function installMissing({ask,log=console.log,find=toolPath,install=name=>installTool(name,{verbose:true})}){
 const missing=[],failed=[];
 log('\n檢查這台電腦的 AI 工具：');
 for(const tool of AI_TOOLS){
  if(find(tool.name))log('  ✓ '+tool.label+'：已經有了，跳過');
  else{missing.push(tool);log('  － '+tool.label+'：還沒安裝');}
 }
 if(!missing.length)return{installed:[],failed};
 log('\n會從各家官方網站下載：');for(const tool of missing)log('  '+tool.label+'  '+tool.installer);
 if(!await ask('要現在安裝這 '+missing.length+' 個嗎？'))return{installed:[],failed,declined:missing.map(tool=>tool.name)};
 const installed=[];
 for(const tool of missing){
  log('\n正在安裝 '+tool.label+'…');
  try{await install(tool.name);installed.push(tool.name);log('✓ '+tool.label+' 安裝好了');}
  catch(error){failed.push(tool.name);log('✗ '+tool.label+' 沒有裝成功：'+error.message+'（先繼續，之後可以在「設定 → AI 帳號」再試）');}
 }
 return{installed,failed};
}
export function loginOption(name,id){const tool=aiTool(name),option=tool?.logins.find(login=>login.id===(id||tool.logins[0]?.id));if(!option)throw Error('這個工具不需要或不支援登入。');return option;}
// Google's own sign-in command arrived in 1.5.28. Before that the only way in is
// its chat screen, which stays open until the owner leaves it.
export function hasLoginCommand(version){
 const [,...parts]=String(version||'').match(/(\d+)\.(\d+)\.(\d+)/)||[],need=[1,5,28];if(!parts.length)return false;
 const at=need.findIndex((value,index)=>Number(parts[index])!==value);return at<0||Number(parts[at])>need[at];
}
export function loginSteps(name,id,file){
 const option=loginOption(name,id);if(name!=='agy')return option;
 let version='';try{version=execFileSync(file,['--version'],{encoding:'utf8',timeout:15000,stdio:['ignore','pipe','ignore']});}catch{}
 return hasLoginCommand(version)?option:{...option,args:[],note:'接下來會打開 Google 的聊天畫面。看到自己的帳號就是登入好了，請輸入 /exit 再按 Enter 離開。'};
}
export function loginScript(name,id,{home=os.homedir()}={}){
 const tool=aiTool(name),file=toolPath(name,{home});loginOption(name,id);
 if(!file)throw Error('請先安裝 '+tool.label+'。');
 const option=loginSteps(name,id,file);
 return ['#!/bin/sh','clear',`echo ${quote('登入 '+tool.label+'：請照畫面指示，在瀏覽器登入你自己的帳號。'+(option.note||''))}`,'echo',
  [file,...option.args].map(quote).join(' '),'echo',`echo ${quote('結束了，可以關掉這個視窗，回到 Herdr 按「重新檢查」。')}`,''].join('\n');
}

export const LOCAL_SERVERS={ollama:{label:'Ollama',url:'http://127.0.0.1:11434'},lmstudio:{label:'LM Studio',url:'http://127.0.0.1:1234'}};
export const validLocalModel=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:@/+-]{0,119}$/.test(value);
export function localModel(value){
 if(!value||!Object.hasOwn(LOCAL_SERVERS,value.server)||!validLocalModel(value.model))throw Error('請選擇這台電腦上的本地模型。');
 return{server:value.server,model:value.model};
}
export const localKey=agent=>agent?.local?agent.local.server+'/'+agent.local.model:null;

// Claude switches models inside a running conversation. The other tools take
// theirs at start, so a member's terminal belongs to the model it began with.
const MODEL_FLAG={codex:'-m',minimax:'--model',antigravity:'--model'};
export function cliModel(provider,value){
 if(!Object.hasOwn(MODEL_FLAG,provider)||typeof value!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,119}$/.test(value))throw Error('此代理模型選擇無效。');
 return value;
}
export const startModel=agent=>agent?.local?localKey(agent):Object.hasOwn(MODEL_FLAG,agent?.provider)&&agent.model||null;
export const modelArgs=agent=>agent?.local?['--oss','--local-provider',agent.local.server,'-m',agent.local.model]:startModel(agent)?[MODEL_FLAG[agent.provider],agent.model]:[];
// Shown only until MiniMax reports the list for the owner's own plan.
const MINIMAX_MODELS=['MiniMax-M4','MiniMax-M3.1-Flash','MiniMax-M3','MiniMax-M2.7'];
const modelReaders={
 codex:{tool:'codex',args:['debug','models'],read:text=>JSON.parse(text).models.filter(item=>item.visibility==='list').sort((a,b)=>a.priority-b.priority).map(item=>({model:item.slug,label:item.display_name||item.slug}))},
 minimax:{tool:'mcode',args:['provider','list','--json'],read:text=>{
  const models=JSON.parse(text).providers.filter(item=>item.enabled&&(item.active||item.kind==='custom')).flatMap(item=>item.models.map(({modelId,displayName})=>({model:(item.kind==='custom'?item.providerId:'minimax')+'/'+modelId,label:displayName||modelId})));
  return models.some(item=>item.model.startsWith('minimax/'))?models:[...MINIMAX_MODELS.map(name=>({model:'minimax/'+name,label:name})),...models];
 }},
 antigravity:{tool:'agy',args:['models'],read:text=>text.split('\n').flatMap(line=>{
  const model=line.match(/^[\s*•>-]*([a-z][a-z0-9.]*(?:-[a-z0-9.]+)+)(?=\s|$)/)?.[1];return model?[{model,label:model}]:[];
 })},
};
const output=(file,args)=>new Promise((resolve,reject)=>execFile(file,args,{encoding:'utf8',timeout:20_000,maxBuffer:8*1024*1024},(error,stdout,stderr)=>error?reject(Object.assign(error,{output:stdout+stderr})):resolve(stdout)));
export async function cliModels(provider,{find=toolPath,read=output}={}){
 if(!Object.hasOwn(modelReaders,provider))throw Error('不支援查詢這個引擎的模型。');
 const {tool,args,read:parse}=modelReaders[provider],file=find(tool);
 if(!file)return{state:'missing',models:[]};
 try{
  const seen=new Set(),models=parse(await read(file,args)).filter(item=>{try{cliModel(provider,item.model);}catch{return false;}return!seen.has(item.model)&&seen.add(item.model);}).slice(0,60);
  return{state:models.length?'ready':'failed',models};
 }catch(error){return{state:/sign in|log ?in/i.test(error.output||'')?'login':'failed',models:[]};}
}
async function ask(url,body){
 const response=await fetch(url,{signal:AbortSignal.timeout(2000),...(body?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{})});
 if(!response.ok)throw Object.assign(Error('HTTP '+response.status),{status:response.status});
 return response.json();
}
async function ollamaModels(url){
 const {models=[]}=await ask(url+'/api/tags');
 return Promise.all(models.slice(0,40).map(async item=>{
  const model=item.model||item.name;let tools=null;
  try{const {capabilities}=await ask(url+'/api/show',{model});if(Array.isArray(capabilities))tools=capabilities.includes('tools');}catch{}
  return{model,tools,cloud:!!item.remote_host||/[:-]cloud$/.test(model)};
 }));
}
async function lmStudioModels(url){
 try{
  const {models=[]}=await ask(url+'/api/v1/models');
  return models.filter(item=>item.type==='llm').slice(0,40).map(item=>({model:item.key,tools:item.capabilities?.trained_for_tool_use??null,cloud:false}));
 }catch(error){
  if(error.status!==404)throw error;
  const {data=[]}=await ask(url+'/v1/models');
  return data.filter(item=>!/embed/i.test(item.id)).slice(0,40).map(item=>({model:item.id,tools:null,cloud:false}));
 }
}
export async function localModels(urls={}){
 const readers={ollama:ollamaModels,lmstudio:lmStudioModels};
 return Promise.all(Object.entries(LOCAL_SERVERS).map(async([server,{label,url}])=>{
  try{return{server,label,running:true,models:(await readers[server](urls[server]||url)).filter(item=>validLocalModel(item.model))};}
  catch(error){return{server,label,running:!!error.status,models:[],...(error.status===401?{locked:true}:{})};}
 }));
}
