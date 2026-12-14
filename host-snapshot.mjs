#!/usr/bin/env node
// Host state snapshot & restore for the Linux (systemd) deployment.
//
// A snapshot captures everything a replacement host needs that does NOT live
// in the home directory or in this repository: the systemd units (plus any
// drop-ins), the logrotate rule, the service configuration, the deployed-file
// inventory, and the agent CLI inventory (name, version, install guidance,
// login state as reported by agent-status.mjs). Snapshots live under
// <appHome>/snapshots/<timestamp>/ with a manifest.json and the file copies
// restore needs.
//
// RED LINE: credential stores are recorded by existence only. Their contents
// are never read, copied, hashed or printed, and no token ever enters a
// snapshot. Login state in the manifest is the public identity information
// the CLIs report about themselves (see agent-status.mjs).
//
// Restore is idempotent and can be previewed with --dry-run. It writes back
// the units, drop-ins and logrotate rule (backing up whatever it overwrites),
// restores service config only when it is missing, then redeploys via
// setup-linux.mjs, restarts both services, and finishes by running
// verify-host.mjs and agent-status.mjs as the verification section.
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';
import {createHash,randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {collectAgentStatus,INSTALL_GUIDANCE} from './agent-status.mjs';

export const SNAPSHOT_FORMAT=1;
export const SERVICES=['herdr-workbench-web','herdr-workbench-queue'];
export const LOGROTATE_TARGET='/etc/logrotate.d/herdr-workbench';
export const DEPLOYMENT_EXCLUDED_DIRS=['runtime','logs','backups','snapshots','node_modules'];
// Existence markers only — these paths are never opened.
export const CREDENTIAL_MARKERS=[
 {cli:'claude',path:path.join(os.homedir(),'.claude','.credentials.json')},
 {cli:'codex',path:path.join(os.homedir(),'.codex','auth.json')},
 {cli:'mcode',path:path.join(os.homedir(),'.minimax','auth','prod')},
 {cli:'agy',path:path.join(os.homedir(),'.gemini','antigravity-cli','antigravity-oauth-token-unified')},
];
const sourceDir=path.dirname(fileURLToPath(import.meta.url));
const appHome=()=>process.env.HERDR_WORKBENCH_HOME||path.join(os.homedir(),'.config/herdr-workbench');
const sha256=data=>createHash('sha256').update(data).digest('hex');

// Pure manifest assembly from collected parts (tests feed fixtures). File
// entries carry hashes and snapshot-relative paths only — never contents.
export function buildManifest(parts){
 return {
  format:SNAPSHOT_FORMAT,
  createdAt:parts.createdAt,
  hostname:parts.hostname,
  platform:parts.platform,
  appHome:parts.appHome,
  systemd:{units:parts.units},
  logrotate:parts.logrotate,
  serviceConfig:parts.serviceConfig,
  clis:parts.clis,
  installGuidance:parts.installGuidance,
  deploymentFiles:parts.deploymentFiles,
  credentialsPresent:parts.credentialsPresent,
  limits:'Snapshot contains host configuration and unit files only. Credential stores are recorded by existence only — their contents are never read, copied or hashed.',
 };
}
// Pure restore planning. `current` maps each target path to its current
// sha256 (null when the file is missing). Steps are ordered: file writes,
// daemon-reload, redeploy, restart, verification. Unchanged files are listed
// with changed:false so a re-run is a visible no-op (idempotent). Service
// config is only written when missing; a differing current config is kept.
export function planRestore(manifest,current){
 const hashOf=target=>current[target]??null;
 const steps=[];
 for(const unit of manifest.systemd.units){
  if(unit.present)steps.push({action:'write-file',target:unit.target,source:unit.snapshotPath,sha256:unit.sha256,changed:hashOf(unit.target)!==unit.sha256});
  for(const dropIn of unit.dropIns||[])steps.push({action:'write-file',target:dropIn.target,source:dropIn.snapshotPath,sha256:dropIn.sha256,changed:hashOf(dropIn.target)!==dropIn.sha256});
 }
 if(manifest.logrotate.present)steps.push({action:'write-file',target:manifest.logrotate.target,source:manifest.logrotate.snapshotPath,sha256:manifest.logrotate.sha256,changed:hashOf(manifest.logrotate.target)!==manifest.logrotate.sha256});
 for(const config of manifest.serviceConfig){
  if(!config.present)continue;
  const currentHash=hashOf(config.target);
  if(currentHash===null)steps.push({action:'write-file',target:config.target,source:config.snapshotPath,sha256:config.sha256,changed:true,onlyIfMissing:true});
  else if(currentHash===config.sha256)steps.push({action:'skip',target:config.target,source:config.snapshotPath,changed:false,note:'Service config already matches the snapshot.'});
  else steps.push({action:'keep-current',target:config.target,source:config.snapshotPath,changed:false,note:'Current service config differs from the snapshot; kept — restore never overwrites service config.'});
 }
 steps.push({action:'daemon-reload'});
 steps.push({action:'redeploy',detail:'node setup-linux.mjs'});
 steps.push({action:'restart-services',services:SERVICES});
 steps.push({action:'verify',detail:'verify-host.mjs + agent-status.mjs'});
 return steps;
}

const readOrNull=file=>{try{return fs.readFileSync(file);}catch{return null;}};
function collectUnits(){
 return SERVICES.map(service=>{
  const target='/etc/systemd/system/'+service+'.service';
  const content=readOrNull(target);
  const dropDir=target+'.d';
  let dropIns=[];
  try{
   dropIns=fs.readdirSync(dropDir).sort().map(name=>{
    const dropTarget=path.join(dropDir,name),dropContent=readOrNull(dropTarget);
    return {name,target:dropTarget,snapshotPath:'systemd/'+service+'.service.d/'+name,sha256:dropContent?sha256(dropContent):null};
   }).filter(d=>d.sha256!==null);
  }catch{}
  return {service,target,snapshotPath:'systemd/'+service+'.service',present:content!==null,sha256:content?sha256(content):null,dropIns};
 });
}
function collectDeploymentFiles(home){
 const out=[];
 const walk=(dir,rel)=>{
  let entries;try{entries=fs.readdirSync(dir,{withFileTypes:true});}catch{return;}
  for(const entry of entries.sort((a,b)=>a.name.localeCompare(b.name))){
   if(!rel&&entry.isDirectory()&&DEPLOYMENT_EXCLUDED_DIRS.includes(entry.name))continue;
   const childRel=rel?rel+'/'+entry.name:entry.name;
   if(entry.isDirectory())walk(path.join(dir,entry.name),childRel);
   else if(entry.isFile()){try{out.push({path:childRel,size:fs.statSync(path.join(dir,entry.name)).size});}catch{}}
  }
 };
 walk(home,'');
 return out;
}
function collectHostState(home){
 const logrotateContent=readOrNull(LOGROTATE_TARGET);
 const serviceConfig=[
  {key:'service.json',target:path.join(home,'service.json'),snapshotPath:'config/service.json'},
  {key:'web/config.json',target:path.join(home,'web','config.json'),snapshotPath:'config/web-config.json'},
 ].map(entry=>{const content=readOrNull(entry.target);return {...entry,present:content!==null,sha256:content?sha256(content):null};});
 return {
  units:collectUnits(),
  logrotate:{target:LOGROTATE_TARGET,snapshotPath:'logrotate/herdr-workbench',present:logrotateContent!==null,sha256:logrotateContent?sha256(logrotateContent):null},
  serviceConfig,
  clis:collectAgentStatus(),
  installGuidance:INSTALL_GUIDANCE,
  deploymentFiles:collectDeploymentFiles(home),
  credentialsPresent:CREDENTIAL_MARKERS.map(marker=>({cli:marker.cli,path:marker.path,present:fs.existsSync(marker.path)})),
 };
}
const stamp=()=>new Date().toISOString().replaceAll(':','-')+'-'+randomUUID().slice(0,8);
function copyInto(from,to){fs.mkdirSync(path.dirname(to),{recursive:true,mode:0o700});fs.copyFileSync(from,to);}
function createSnapshot(){
 const home=appHome();
 const manifest=buildManifest({createdAt:new Date().toISOString(),hostname:os.hostname(),platform:process.platform,appHome:home,...collectHostState(home)});
 const dir=path.join(home,'snapshots',stamp());
 fs.mkdirSync(dir,{recursive:true,mode:0o700});
 for(const unit of manifest.systemd.units){
  if(unit.present)copyInto(unit.target,path.join(dir,unit.snapshotPath));
  for(const dropIn of unit.dropIns)copyInto(dropIn.target,path.join(dir,dropIn.snapshotPath));
 }
 if(manifest.logrotate.present)copyInto(manifest.logrotate.target,path.join(dir,manifest.logrotate.snapshotPath));
 for(const config of manifest.serviceConfig)if(config.present)copyInto(config.target,path.join(dir,config.snapshotPath));
 fs.writeFileSync(path.join(dir,'manifest.json'),JSON.stringify(manifest,null,2)+'\n',{mode:0o600});
 console.log(JSON.stringify({snapshotDir:dir,manifest},null,2));
}
function currentHashes(manifest){
 const hashes={};
 const targets=[...manifest.systemd.units.flatMap(u=>[u.target,...(u.dropIns||[]).map(d=>d.target)]),manifest.logrotate.target,...manifest.serviceConfig.map(c=>c.target)];
 for(const target of targets){const content=readOrNull(target);hashes[target]=content?sha256(content):null;}
 return hashes;
}
const runStep=(file,args,timeout=30000)=>spawnSync(file,args,{encoding:'utf8',timeout,stdio:['ignore','pipe','pipe']});
function restoreSnapshot(dir,{dryRun}){
 const manifest=JSON.parse(fs.readFileSync(path.join(dir,'manifest.json'),'utf8'));
 if(manifest.format!==SNAPSHOT_FORMAT)throw Error('不支援的快照格式：'+manifest.format);
 const steps=planRestore(manifest,currentHashes(manifest));
 if(dryRun){console.log(JSON.stringify({dryRun:true,snapshotDir:dir,steps},null,2));return;}
 const home=appHome();
 const backupDir=path.join(home,'backups','restore-'+stamp());
 const writes=[];let failed=false;
 for(const step of steps){
  if(step.action==='write-file'){
   const target=step.target,source=path.join(dir,step.source);
   if(!step.changed){writes.push({target,changed:false});continue;}
   let backup=null;
   if(fs.existsSync(target)){fs.mkdirSync(backupDir,{recursive:true,mode:0o700});backup=path.join(backupDir,target.replaceAll('/','_'));fs.copyFileSync(target,backup);}
   try{
    fs.mkdirSync(path.dirname(target),{recursive:true});
    const tmp=target+'.restore-tmp';fs.writeFileSync(tmp,fs.readFileSync(source),{mode:step.source.startsWith('config/')?0o600:0o644});fs.renameSync(tmp,target);
    writes.push({target,changed:true,backup});
   }catch(error){failed=true;writes.push({target,changed:true,error:error.message});}
  }else if(step.action==='daemon-reload'){
   if(runStep('systemctl',['daemon-reload']).status!==0)failed=true;
  }else if(step.action==='redeploy'){
   const result=runStep(process.execPath,[path.join(sourceDir,'setup-linux.mjs')],300000);
   var redeploy={ok:result.status===0,exitCode:result.status};
   if(!redeploy.ok)failed=true;
  }else if(step.action==='restart-services'){
   const result=runStep('systemctl',['restart',...SERVICES],60000);
   var restart={ok:result.status===0,exitCode:result.status};
   if(!restart.ok)failed=true;
  }
 }
 const verifyRun=runStep(process.execPath,[path.join(sourceDir,'verify-host.mjs')],60000);
 let verifyHost={passed:false,failedChecks:[]};
 try{const parsed=JSON.parse(verifyRun.stdout);verifyHost={passed:parsed.passed===true,failedChecks:(parsed.checks||[]).filter(c=>!c.passed).map(c=>c.name)};}catch{}
 const statusRun=runStep(process.execPath,[path.join(sourceDir,'agent-status.mjs')],120000);
 let agentStatus=[];
 try{agentStatus=JSON.parse(statusRun.stdout).tools.map(t=>({name:t.name,installed:t.installed,loggedIn:t.loggedIn}));}catch{}
 console.log(JSON.stringify({restoredFrom:dir,dryRun:false,backupDir,writes,redeploy,restart,verification:{verifyHost,agentStatus}},null,2));
 if(failed)process.exitCode=1;
}
function main(){
 const args=process.argv.slice(2);
 const command=args[0];
 if(command==='create'&&args.length===1){createSnapshot();return;}
 if(command==='restore'){
  const dir=args.find((a,i)=>i>0&&!a.startsWith('--'));
  if(!dir)throw Error('用法：node host-snapshot.mjs restore <快照目錄> [--dry-run]');
  restoreSnapshot(path.resolve(dir),{dryRun:args.includes('--dry-run')});
  return;
 }
 console.log('用法：\n  node host-snapshot.mjs create\n  node host-snapshot.mjs restore <快照目錄> [--dry-run]');
 if(command&&command!=='--help')process.exitCode=1;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){try{main();}catch(error){console.error(error.message);process.exitCode=1;}}
