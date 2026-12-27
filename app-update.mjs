// New versions come from one fixed public folder. This half only looks, and
// starts self-update.mjs, which must outlive the service it replaces.
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';import {spawn} from 'node:child_process';
export const UPDATE_BASE='https://raw.githubusercontent.com/virus11456/herdr-workbench/main/downloads/';
const failure=(message,status=400)=>Object.assign(Error(message),{status});
export const clientNumber=build=>Number(String(build||'').match(/client(\d{1,5})$/)?.[1])||0;
export function parseRelease(value){
 const {client,version,file,sha256,notes=[]}=value||{};
 if(!Number.isInteger(client)||client<1||client>99999||typeof version!=='string'||!/^[0-9a-z.-]{1,30}$/.test(version)||!/^[0-9a-f]{64}$/.test(sha256||'')
  ||file!==`herdr-workbench-${version}-v${client}.zip`||!Array.isArray(notes)||notes.some(note=>typeof note!=='string'))throw Error('版本資料格式不正確。');
 return{client,version,file,sha256,notes:notes.slice(0,8).map(note=>note.slice(0,120))};
}
export async function download(url,limit,{fetcher=fetch,timeout=30_000}={}){
 const response=await fetcher(url,{redirect:'error',headers:{'User-Agent':'herdr-workbench'},signal:AbortSignal.timeout(timeout)});
 if(!response.ok)throw Error('下載失敗（'+response.status+'）。');
 const parts=[];let size=0;
 for await(const part of response.body){size+=part.length;if(size>limit)throw Error('下載的檔案太大，已停止。');parts.push(part);}
 return Buffer.concat(parts);
}
export const latestRelease=async(base=UPDATE_BASE,options)=>parseRelease(JSON.parse((await download(base+'latest.json',20_000,options)).toString('utf8')));
export const updateFile=home=>path.join(home,'update-status.json');
export function updateProgress(home,alive=pid=>{try{process.kill(pid,0);return true;}catch(error){return error.code==='EPERM';}}){
 let saved;try{saved=JSON.parse(fs.readFileSync(updateFile(home),'utf8'));}catch{return null;}
 return saved?.state==='running'&&!alive(saved.pid)?{...saved,state:'failed',message:'更新中途停止了，請再按一次。'}:saved;
}
const launch=(home,release)=>spawn(process.execPath,[path.join(path.dirname(fileURLToPath(import.meta.url)),'self-update.mjs'),String(release.client)],{cwd:home,detached:true,stdio:'ignore',env:{...process.env,HERDR_WORKBENCH_HOME:home}});
export function appUpdater({home,build,options,base=UPDATE_BASE,platform=process.platform,headless=true,start=launch,look=()=>latestRelease(base),now=Date.now,alive}){
 const current=clientNumber(build),supported=headless&&platform==='darwin'&&current>0;let release=null,lookedAt=0,looking=null,error=null,starting=0;
 const check=async force=>{
  if(!supported||!force&&now()-lookedAt<10*60_000)return;
  looking||=look().then(found=>{release=found;error=null;},()=>{error='現在查不到新版本，請稍後再試。';}).finally(()=>{lookedAt=now();looking=null;});
  await looking;
 };
 const running=()=>updateProgress(home,alive)?.state==='running'||now()-starting<15_000;
 const begin=()=>{
  if(running())return;
  const child=start(home,release);starting=now();child.on?.('error',()=>{starting=0;});child.unref?.();
 };
 return{
  async status({force=false}={}){
   await check(force);const progress=updateProgress(home,alive),available=supported&&release?.client>current?release:null;
   return{supported,current,auto:options.get().autoUpdate,available:available&&{client:available.client,version:available.version,notes:available.notes},error,running:running(),
    failed:progress?.state==='failed'&&progress.client>current?progress.message:null};
  },
  async start(){
   if(!supported)throw failure('只有安裝在 Mac 上的背景版可以從這裡更新。');
   await check(true);if(!(release?.client>current))throw failure(error||'已經是最新版。',409);
   begin();
  },
  // A version that was installed and failed waits for the owner; it is not tried every hour.
  async auto(quiet){
   if(!supported||!options.get().autoUpdate)return false;
   await check(false);const last=updateProgress(home,alive);
   if(!(release?.client>current)||running()||last?.state==='failed'&&last.tried&&last.client===release.client||!quiet())return false;
   begin();return true;
  }
 };
}
