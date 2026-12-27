// One small JSON file in the private application folder, shared by the web page,
// the reply hooks and the queue worker. Each of them runs in its own process.
import fs from 'node:fs';import path from 'node:path';import {randomUUID} from 'node:crypto';import {processLock} from './process-lock.mjs';

export const failure=(message,status=400)=>Object.assign(Error(message),{status});
export function appStore(name,shape,label){
 const file=home=>path.join(home,name);
 const load=home=>{
  // A file damaged by a power cut must not stop every message of every project.
  let saved=null;try{saved=JSON.parse(fs.readFileSync(file(home),'utf8'));}catch(error){if(error.code!=='ENOENT'&&!(error instanceof SyntaxError))throw error;}
  return shape(saved);
 };
 const change=(home,action)=>{
  fs.mkdirSync(home,{recursive:true,mode:0o700});
  let release;for(let n=0;n<100&&!(release=processLock(file(home)+'.lock'));n++)Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,20);
  if(!release)throw failure(label+'正在更新，請稍後再試。',409);
  try{
   const value=load(home),result=action(value);
   try{JSON.parse(fs.readFileSync(file(home),'utf8'));}catch(error){if(error instanceof SyntaxError)fs.copyFileSync(file(home),file(home)+'.damaged');}
   const tmp=file(home)+'.'+randomUUID()+'.tmp';
   fs.writeFileSync(tmp,JSON.stringify(value),{mode:0o600,flush:true});fs.renameSync(tmp,file(home));return result;
  }finally{release();}
 };
 return{load,change};
}
// Text a member writes into a card: one line, or several when `lines` is set.
export function cardText(value,max,error,{lines=false}={}){
 const text=typeof value==='string'?(lines?value.replace(/\r\n?/g,'\n').replace(/[\x00-\x08\x0b-\x1f\x7f]/g,''):value.replace(/\s+/g,' ')).trim():'';
 if(!text||text.length>max)throw failure(error);
 return text;
}
const secret=/(?:密碼|驗證碼|password|passwd|api[ _-]?key|secret|token)\s*(?:是|為|[:：=])\s*\S+|-----BEGIN|\b(?:sk|ghp|gho|xox[abp])[-_][A-Za-z0-9_-]{12,}|\b(?:\d[ -]?){13,19}\b|\b[A-Z][12]\d{8}\b/i;
export function refuseSecrets(text,where){if(secret.test(text))throw failure(`看起來含有密碼、金鑰或證件卡號，為了安全不會存進${where}。`);return text;}
export const sameText=text=>text.normalize('NFKC').toLowerCase().replace(/[\s。.，,！!]/g,'');
