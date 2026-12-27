#!/usr/bin/env node
// Read-only inventory of the agent CLIs the workbench depends on: for each of
// hc / claude / codex / mcode / agy report whether it is installed, its
// version, and whether it is logged in. Login state comes from the CLI's own
// read-only status command where one exists (claude auth status, codex login
// status, agy login --status). mcode and older agy have none, so their login is
// inferred from the presence of the CLI's own credential store — existence
// only; credential contents are never read, no token is ever printed, no
// login is started and no state is changed.
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';
import {execFileSync,spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {findTool,hasLoginCommand} from './ai-tools.mjs';

export const INSTALL_GUIDANCE={
 hc:{command:null,source:'https://github.com/herdrdev/herdr-core#install'},
 claude:{command:'npm install -g @anthropic-ai/claude-code',source:'https://code.claude.com/docs/en/setup'},
 codex:{command:'npm install -g @openai/codex',source:'https://github.com/openai/codex'},
 mcode:{command:'curl -fsSL https://filecdn.minimax.chat/public/install.sh | bash',source:'https://github.com/MiniMax-AI/minimax-code'},
 agy:{command:'curl -fsSL https://antigravity.google/cli/install.sh | bash',source:'https://antigravity.google/docs/getting-started?tab=cli'},
};
export const CLI_SPECS=[
 {name:'hc',versionArgs:['-V'],login:null},
 {name:'claude',versionArgs:['--version'],login:{method:'status-command',args:['auth','status'],parse:'claude'}},
 {name:'codex',versionArgs:['--version'],login:{method:'status-command',args:['login','status'],parse:'codex'}},
 {name:'mcode',versionArgs:['--version'],login:{method:'credential-presence',paths:[path.join(os.homedir(),'.minimax','auth','prod')],detail:'mcode has no read-only status command; login is inferred from the presence of its auth store. Existence only — the store is never read.'}},
 {name:'agy',versionArgs:['--version'],login:{method:'status-command',args:['login','--status'],parse:'agy',since:hasLoginCommand,paths:[path.join(os.homedir(),'.gemini','antigravity-cli','antigravity-oauth-token-unified')],detail:'This agy has no status command and keeps its sign-in in the macOS keychain, so a missing file says nothing.'}},
];
export function parseVersionOutput(text){
 const line=String(text??'').trim().split('\n')[0]?.trim();
 return line?line.slice(0,120):null;
}
// Only public identity fields the CLI itself reports are surfaced (account
// email, plan, auth method). Token material is never part of status output
// and is never copied into the inventory.
// `claude auth status` prints a single JSON object, but the status probe
// merges stdout and stderr, so warning noise may surround the object and a
// plain JSON.parse of the merged text fails. Extract the first balanced
// JSON object (string-aware, so braces inside string values do not end it
// early) and parse that; a candidate that does not parse is skipped in
// favour of the next '{'. Returns null when no candidate parses.
export function extractJsonObject(text){
 const source=String(text??'');
 for(let start=source.indexOf('{');start!==-1;start=source.indexOf('{',start+1)){
  let depth=0,inString=false,escaped=false;
  for(let i=start;i<source.length;i++){
   const ch=source[i];
   if(inString){
    if(escaped)escaped=false;
    else if(ch==='\\')escaped=true;
    else if(ch==='"')inString=false;
    continue;
   }
   if(ch==='"')inString=true;
   else if(ch==='{')depth++;
   else if(ch==='}'){
    depth--;
    if(depth===0){try{return JSON.parse(source.slice(start,i+1));}catch{break;}}
   }
  }
 }
 return null;
}
export function parseClaudeAuthStatus(text){
 const data=extractJsonObject(text);
 if(!data)return{loggedIn:null,detail:'claude auth status did not return JSON.'};
 if(typeof data?.loggedIn!=='boolean')return{loggedIn:null,detail:'claude auth status did not report loggedIn.'};
 const out={loggedIn:data.loggedIn};
 if(data.loggedIn){
  if(typeof data.email==='string')out.account=data.email;
  const plan=data.subscriptionType||data.planTier;if(typeof plan==='string')out.plan=plan;
  if(typeof data.authMethod==='string')out.authMethod=data.authMethod;
 }
 return out;
}
export function parseCodexLoginStatus(text){
 const line=String(text??'').trim().split('\n')[0]||'';
 if(/not logged in/i.test(line))return{loggedIn:false};
 const match=line.match(/logged in using (.+)$/i);
 if(match)return{loggedIn:true,authMethod:match[1].trim()};
 if(/logged in/i.test(line))return{loggedIn:true};
 return{loggedIn:null,detail:'Unrecognized codex login status output.'};
}
// `agy login --status` answers with its exit code, 0 when signed in.
export function parseAgyLoginStatus(text,code){
 if(code===0){const account=String(text??'').match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/)?.[0];return{loggedIn:true,...(account?{account}:{})};}
 return/not signed in/i.test(text)?{loggedIn:false}:{loggedIn:null,detail:'Unrecognized agy login status output.'};
}
const PARSERS={claude:parseClaudeAuthStatus,codex:parseCodexLoginStatus,agy:parseAgyLoginStatus};
// Pure assembly from probe results, so tests can feed fixtures:
// probe = {path, versionText, statusText, presence} (null when not probed).
export function buildCliEntry(spec,probe){
 const entry={name:spec.name,installed:!!probe.path};
 if(probe.path)entry.path=probe.path;
 if(entry.installed)entry.version=parseVersionOutput(probe.versionText);
 if(!spec.login){entry.loggedIn=null;entry.loginCheck={method:'not-applicable',detail:'hc has no account login.'};return entry;}
 if(spec.login.method==='credential-presence'){
  entry.loggedIn=entry.installed?(probe.presence===null?null:!!probe.presence):null;
  entry.loginCheck={method:'credential-presence',detail:spec.login.detail};
  return entry;
 }
 entry.loginCheck={method:'status-command'};
 if(!entry.installed){entry.loggedIn=null;return entry;}
 if(spec.login.since&&!spec.login.since(entry.version)){entry.loggedIn=probe.presence?true:null;entry.loginCheck={method:'credential-presence',detail:spec.login.detail};return entry;}
 if(probe.statusText===null){entry.loggedIn=null;entry.loginCheck.detail='Status command failed or timed out.';return entry;}
 const parsed=PARSERS[spec.login.parse](probe.statusText,probe.statusCode);
 entry.loggedIn=parsed.loggedIn;
 if(parsed.account)entry.account=parsed.account;
 if(parsed.plan)entry.plan=parsed.plan;
 if(parsed.authMethod)entry.authMethod=parsed.authMethod;
 if(parsed.detail)entry.loginCheck.detail=parsed.detail;
 return entry;
}
const run=(file,args)=>execFileSync(file,args,{encoding:'utf8',timeout:15000,stdio:['ignore','pipe','pipe']});
// `codex login status` prints its result to stderr, so status probes read
// both streams and accept output regardless of the exit code; null means the
// command produced nothing at all (spawn failure or timeout).
const runStatus=(file,args)=>{
 const result=spawnSync(file,args,{encoding:'utf8',timeout:15000,stdio:['ignore','pipe','pipe']});
 if(result.error||result.signal)return null;
 const text=((result.stdout||'')+'\n'+(result.stderr||'')).trim();
 return text?{text,code:result.status}:null;
};
export function collectAgentStatus(){
 return CLI_SPECS.map(spec=>{
  const probe={path:null,versionText:null,statusText:null,presence:null};
  try{probe.path=findTool(spec.name);}catch{}
  if(probe.path){
   try{probe.versionText=run(probe.path,spec.versionArgs);}catch{}
   if(spec.login?.method==='status-command'&&(!spec.login.since||spec.login.since(probe.versionText))){const answer=runStatus(probe.path,spec.login.args);probe.statusText=answer?.text??null;probe.statusCode=answer?.code??null;}
   if(spec.login?.paths)probe.presence=spec.login.paths.some(p=>fs.existsSync(p));
  }
  return buildCliEntry(spec,probe);
 });
}
function main(){
 console.log(JSON.stringify({checkedAt:new Date().toISOString(),tools:collectAgentStatus(),limits:'Read-only inventory: no login is started, no state is changed, and credential stores are checked for existence only — their contents are never read and no token is printed.'},null,2));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main();
