import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {serviceAlive} from './storage.mjs';
import {homeFromSystemdEnvironment} from './systemd-env.mjs';

// Read-only checks for installation and post-reboot recovery. Never print the
// private configuration, API responses, credentials or conversation contents.
const home=process.env.HERDR_WORKBENCH_HOME||path.join(os.homedir(),'.config/herdr-workbench');
const checks=[];
const check=(name,passed,detail)=>checks.push({name,passed,...(detail?{detail}: {})});
const run=(file,args)=>execFileSync(file,args,{encoding:'utf8',timeout:15000,stdio:['ignore','pipe','pipe']});
let bootTime=null;
if(process.platform==='linux'){
 check('Linux host',true);
 check('Node.js 20+',Number(process.versions.node.split('.')[0])>=20,process.version);
 let config;
 try{config=JSON.parse(fs.readFileSync(path.join(home,'service.json'),'utf8'));check('Private host configuration',!!config.headless);}
 catch{check('Private host configuration',false,'Run the installer for this user.');}
 try{const version=run(path.join(os.homedir(),'.local/bin','hc'),['-V']).trim().split('\n')[0].slice(0,120);check('hc CLI',true,version);}catch{check('hc CLI',false,'Check the official installation and PATH.');}
 for(const name of ['herdr-workbench-web','herdr-workbench-queue']){
  try{check(name,run('systemctl',['is-active',name]).trim()==='active');}catch{check(name,false,'Inspect the systemd unit and its logs.');}
  // The services resolve launcher paths from os.homedir(); systemd's default
  // HOME for root is /root, which broke dispatch (startup_uncertain) until the
  // units pinned HOME to the install home. `systemctl show` reports the
  // effective environment of the running service (unit + drop-ins merged),
  // which is what the service process actually receives, so it decides the
  // check; the merged unit text from `systemctl cat` only refines the failure
  // detail (unit not fixed yet vs fixed but service not restarted). HOME is
  // extracted with the token-aware parser in systemd-env.mjs, so a HOME=
  // appearing inside another variable's quoted value cannot false-positive.
  try{
   const shown=run('systemctl',['show',name,'-p','Environment']);
   const serviceHome=homeFromSystemdEnvironment(shown.replace(/^Environment=/,''));
   if(serviceHome===os.homedir())check(name+' HOME environment',true);
   else{
    let detail='systemd reports no HOME='+os.homedir()+' for the service; rerun the installer.';
    try{
     let configured;
     for(const line of run('systemctl',['cat',name]).split('\n')){
      const assignment=line.match(/^Environment=(.*)$/)?.[1];
      if(assignment!==undefined)configured=assignment===''?undefined:(homeFromSystemdEnvironment(assignment)??configured);
     }
     if(configured===os.homedir())detail='The unit configures HOME='+os.homedir()+' but the running service does not have it; restart the service.';
    }catch{}
    check(name+' HOME environment',false,detail);
   }
  }catch{check(name+' HOME environment',false,'Inspect the systemd unit and its logs.');}
 }
 if(config){
  check('Background queue heartbeat',serviceAlive(home));
  const port=Number(config.port)||48724;
  try{const response=await fetch(`http://127.0.0.1:${port}/health`,{signal:AbortSignal.timeout(15000),cache:'no-store'});const data=response.ok?await response.json():null;check('Local Web health endpoint',response.ok&&data?.ok===true,response.ok?'Loopback /health responded without identity headers.':'HTTP '+response.status);}
  catch{check('Local Web health endpoint',false,'Check the herdr-workbench-web service.');}
 }
 try{bootTime=Number(fs.readFileSync('/proc/stat','utf8').match(/^btime (\d+)$/m)?.[1])||null;}catch{}
}else{
 check('macOS host',process.platform==='darwin');
 check('Node.js 20+',Number(process.versions.node.split('.')[0])>=20,process.version);
 let config;
 try{config=JSON.parse(fs.readFileSync(path.join(home,'service.json'),'utf8'));check('Private host configuration',!!config.headless&&/^https:\/\/[a-z0-9.-]+(?::[0-9]+)?$/.test(config.origin));}
 catch{check('Private host configuration',false,'Run the installer for this user.');}
 for(const [name,args]of [['hc',['-V']],['claude',['--version']],['codex',['--version']],['mcode',['--version']],['agy',['--version']]]){
  try{const version=run(path.join(os.homedir(),'.local/bin',name),args).trim().split('\n')[0].slice(0,120);check(name+' CLI',true,version);}catch{check(name+' CLI',false,'Check the official installation and PATH.');}
 }
 if(config){
  check('Background queue heartbeat',serviceAlive(home));
  for(const name of ['dev.herdr.workbench-web','dev.herdr.workbench-queue']){
   try{check(name,/state = running/.test(run('/bin/launchctl',['print',`gui/${process.getuid()}/${name}`])));}catch{check(name,false,'Log in to macOS and inspect the LaunchAgent.');}
  }
  try{const templates=run(path.join(os.homedir(),'.local/bin/hc'),['templates']);check('Worker templates',['herdr-claude-task','herdr-codex-implement','herdr-minimax-cn','herdr-antigravity-task'].every(name=>templates.includes(name)));}catch{check('Worker templates',false);}
  try{const response=await fetch(config.origin+'/herdr/api/state',{signal:AbortSignal.timeout(15000),cache:'no-store'});const data=response.ok?await response.json():null;check('Real Tailnet HTTPS entry',response.ok&&data?.backendMode==='background'&&data?.appOpen===true,response.ok?'Identity-checked background API responded.':'HTTP '+response.status);}
  catch{check('Real Tailnet HTTPS entry',false,'Check Tailscale, Serve and the background Web service.');}
  if(config.driveRoot)check('Configured Drive folder',fs.existsSync(config.driveRoot),'Folder availability is not cloud upload verification.');
 }
 try{bootTime=Number(run('/usr/sbin/sysctl',['-n','kern.boottime']).match(/sec = (\d+)/)?.[1])||null;}catch{}
}
console.log(JSON.stringify({checkedAt:new Date().toISOString(),bootTime,passed:checks.every(c=>c.passed),checks,limits:'CLI presence is not login verification. This does not run agents, accept permissions, or prove fresh-machine/physical-device behavior.'},null,2));
if(checks.some(c=>!c.passed))process.exitCode=1;
