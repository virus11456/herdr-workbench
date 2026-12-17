#!/usr/bin/env node
// Automatic recovery for a replaced host (F5).
//
// The cloud host's system layer can be swapped out from under the workbench:
// the systemd units vanish, both services stop, and the globally installed
// Claude CLI is wiped, while everything under the home directory survives.
// This script closes the loop that F3 monitoring opens: it probes the host
// with the same verdicts verify-host.mjs and agent-status.mjs produce, and
// only when the failure carries the replacement signature (a unit file
// missing, a service not active, or the claude CLI not installed) does it
// act — restore the newest local snapshot, reinstall claude if it is gone,
// then probe again and report the outcome as one JSON object. The reinstall
// tries the npm registry first and falls back to the newest sha-verified
// tarball pair in the local claude-cache (see claude-cache.mjs) when the
// registry is unreachable, so a network outage during a replacement cannot
// stall recovery at the install step.
//
// Anything else (for example a CLI that is merely logged out) is reported
// as alert-only and never touched: login state is the owner's to fix, and
// no OAuth flow is ever started here. Malformed probe data is treated the
// same way — an indeterminate verdict that can only alert, never act. Credential contents are never read;
// the probes only reuse the read-only inventories above. Restore uses only
// snapshot directories already on this host. The run is idempotent: on a
// healthy host it is a read-only no-op, and --dry-run never changes state.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {collectAgentStatus} from './agent-status.mjs';
import {SERVICES} from './host-snapshot.mjs';
import {findCachedTarball,cacheDir as claudeCacheDir} from './claude-cache.mjs';

export const UNIT_DIR='/etc/systemd/system';
export const AGENT_CLIS=['claude','codex','mcode','agy'];
export const CLAUDE_PACKAGE='@anthropic-ai/claude-code';
const sourceDir=path.dirname(fileURLToPath(import.meta.url));
const appHome=()=>process.env.HERDR_WORKBENCH_HOME||path.join(os.homedir(),'.config/herdr-workbench');
export const snapshotsDir=()=>path.join(appHome(),'snapshots');

// Pure decision logic, fed with probe data so tests never touch the real
// host: verify is the parsed verify-host report (null when the probe itself
// failed), tools the agent-status entries, units a {service: exists} map.
//
// The function is total: malformed probe data (wrong types, an empty or
// incomplete tools list, missing unit keys, a non-array checks list, ...)
// never throws and never counts as a replacement signature. It yields a
// distinct indeterminate verdict — decision 'alert-only' with
// indeterminate: true — so a garbled probe can only ever raise a human
// alert, never trigger a restore or a reinstall. Well-formed data keeps
// the exact verdicts it has always produced (indeterminate: false).
const isRecord=v=>typeof v==='object'&&v!==null&&!Array.isArray(v);
// A verify report is usable when it is absent (the probe itself failed) or
// a report object whose checks, when present, are an array of entries.
const verifyUsable=verify=>verify===null||verify===undefined||
 (isRecord(verify)&&(verify.checks===undefined||
  (Array.isArray(verify.checks)&&verify.checks.every(isRecord))));
function probeWellFormed({verify,tools,units}){
 if(!verifyUsable(verify))return false;
 if(!Array.isArray(tools)||tools.length===0||!tools.every(isRecord))return false;
 const names=new Set(tools.map(t=>t.name));
 if(!AGENT_CLIS.every(name=>names.has(name)))return false;
 if(!isRecord(units))return false;
 return SERVICES.every(name=>typeof units[name]==='boolean');
}
export function evaluateState(input){
 if(!isRecord(input)||!probeWellFormed(input)){
  const rawVerify=isRecord(input)?input.verify:undefined;
  return {
   healthy:false,
   verifyAvailable:rawVerify!==null&&rawVerify!==undefined&&verifyUsable(rawVerify),
   decision:'alert-only',
   indeterminate:true,
   signature:{unitMissing:false,serviceInactive:false,claudeMissing:false},
   failedChecks:[],
   loggedOut:[],
  };
 }
 const {verify,tools,units}=input;
 const failedChecks=(verify?.checks||[]).filter(c=>!c.passed).map(c=>c.name);
 const byName=new Map((tools||[]).map(t=>[t.name,t]));
 const signature={
  unitMissing:SERVICES.some(name=>units?.[name]!==true),
  serviceInactive:SERVICES.some(name=>failedChecks.includes(name)),
  claudeMissing:byName.get('claude')?.installed!==true,
 };
 const agentsOk=AGENT_CLIS.every(name=>{const t=byName.get(name);return t?.installed===true&&t?.loggedIn===true;});
 const matched=signature.unitMissing||signature.serviceInactive||signature.claudeMissing;
 // A replacement signal disqualifies "healthy" even when every probe still
 // passes: a service can be running from a unit file that no longer exists
 // on disk, which only surfaces at the next reboot.
 const healthy=verify?.passed===true&&agentsOk&&!matched;
 return {
  healthy,
  verifyAvailable:!!verify,
  decision:healthy?'none':(matched?'recover':'alert-only'),
  indeterminate:false,
  signature,
  failedChecks,
  loggedOut:AGENT_CLIS.filter(name=>{const t=byName.get(name);return t?.installed===true&&t?.loggedIn!==true;}),
 };
}

// Snapshot directories are timestamp-named (host-snapshot's stamp:
// 2026-12-15T08-16-31.729Z-d4322123), so among the directories that match
// that shape the lexicographically last one is the newest. Anything else
// that lands in the store is ignored, never selected. Returns null when no
// snapshot-shaped directory exists.
const SNAPSHOT_NAME=/^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z-.+$/;
export function latestSnapshotDir(dir,fsImpl=fs){
 let entries;
 try{entries=fsImpl.readdirSync(dir,{withFileTypes:true});}catch{return null;}
 const names=entries.filter(e=>e.isDirectory()&&SNAPSHOT_NAME.test(e.name)).map(e=>e.name).sort();
 return names.length?path.join(dir,names[names.length-1]):null;
}

const runStep=(file,args,timeout)=>{
 const result=spawnSync(file,args,{encoding:'utf8',timeout,stdio:['ignore','pipe','pipe']});
 return {ok:result.status===0,status:result.status,stdout:result.stdout||'',stderr:result.stderr||''};
};
function defaultProbe(){
 const verifyRun=runStep(process.execPath,[path.join(sourceDir,'verify-host.mjs')],120000);
 let verify=null;
 try{verify=JSON.parse(verifyRun.stdout);}catch{}
 const units={};
 for(const name of SERVICES)units[name]=fs.existsSync(path.join(UNIT_DIR,name+'.service'));
 return {verify,tools:collectAgentStatus(),units};
}
const defaultRestore=dir=>runStep(process.execPath,[path.join(sourceDir,'host-snapshot.mjs'),'restore',dir],300000);
const defaultInstallClaude=()=>runStep('npm',['install','-g',CLAUDE_PACKAGE],300000);
// Offline pair install (batch 12): the cache holds the main tarball and
// the platform tarball side by side, and both are installed together
// with --offline, so npm never consults the registry or its own cache
// (measured: a flagless install retries for minutes against a dead
// registry, and --prefer-offline / --offline with only the main tarball
// still lands a claude missing its platform binary whenever ~/.npm
// cannot supply the platform package).
export const cacheInstallArgs=(mainTarball,platformTarball)=>['install','-g','--offline',mainTarball,platformTarball];
const defaultInstallClaudeFromCache=(mainTarball,platformTarball)=>runStep('npm',cacheInstallArgs(mainTarball,platformTarball),300000);
const defaultCachedTarball=()=>findCachedTarball(claudeCacheDir());

// Orchestration with injectable side effects (deps.probe / latestSnapshot /
// restore / installClaude / cachedTarball / installClaudeFromCache), so the
// decision branches are unit-testable without touching systemd, npm or the
// real snapshot store.
export function runAutoRecover(deps={}){
 const dryRun=deps.dryRun===true;
 const probe=deps.probe||defaultProbe;
 const evaluation=evaluateState(probe());
 const base={checkedAt:new Date().toISOString(),dryRun,evaluation};
 if(evaluation.decision==='none')return {...base,action:'none'};
 if(evaluation.decision==='alert-only')return {...base,action:'alert-only'};
 if(dryRun)return {...base,action:'recover',executed:false};
 const snapshotDir=(deps.latestSnapshot||(()=>latestSnapshotDir(snapshotsDir())))();
 if(!snapshotDir)return {...base,action:'failed',stage:'snapshot',detail:'No snapshot found under '+snapshotsDir()+'.'};
 const restore=deps.restore||defaultRestore;
 const restored=restore(snapshotDir);
 if(!restored.ok)return {...base,action:'failed',stage:'restore',snapshotDir,detail:'host-snapshot restore exited with status '+restored.status+'.'};
 let claudeReinstalled=false;
 let installSource=null;
 if(evaluation.signature.claudeMissing){
  const install=deps.installClaude||defaultInstallClaude;
  const installed=install();
  if(installed.ok){
   claudeReinstalled=true;
   installSource='registry';
  }else{
   // Offline fallback (batch 10): install from the newest cached tarball
   // pair whose sha256 values still match their recorded metadata (the
   // pair requirement itself is batch 12). The finder and the
   // cache installer are wired in by main() (or injected by tests), so a
   // bare runAutoRecover call — as in the unit tests — never touches the
   // real cache directory or a global install.
   const cached=deps.cachedTarball?deps.cachedTarball():null;
   const cacheInstalled=cached&&deps.installClaudeFromCache?deps.installClaudeFromCache(cached.path,cached.platformPath):null;
   if(cacheInstalled?.ok){
    claudeReinstalled=true;
    installSource='cache';
   }else{
    return {...base,action:'failed',stage:'install-claude',snapshotDir,installSource,detail:'npm install -g '+CLAUDE_PACKAGE+' exited with status '+installed.status+(cached?' and the cached-tarball install also failed.':' and no usable cached tarball is available.')};
   }
  }
 }
 const after=evaluateState(probe());
 if(after.healthy)return {...base,action:'recovered',snapshotDir,claudeReinstalled,installSource,verification:{failedChecks:after.failedChecks,loggedOut:after.loggedOut}};
 return {...base,action:'failed',stage:'verify',snapshotDir,claudeReinstalled,installSource,detail:'Host still unhealthy after restore'+(claudeReinstalled?' and claude reinstall':'')+'.',verification:{failedChecks:after.failedChecks,loggedOut:after.loggedOut}};
}
function main(){
 const args=process.argv.slice(2);
 const result=runAutoRecover({dryRun:args.includes('--dry-run'),cachedTarball:defaultCachedTarball,installClaudeFromCache:defaultInstallClaudeFromCache});
 console.log(JSON.stringify(result,null,2));
 if(result.action==='failed')process.exitCode=1;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){try{main();}catch(error){console.error(error.message);process.exitCode=1;}}
