#!/usr/bin/env node
// Linux deployment driver for Herdr Workbench.
// Reuses deploymentPlan/applyDeployment from setup.mjs (the file layout,
// config, hooks and wrappers are platform-neutral) and replaces the macOS
// LaunchAgents with systemd system services. The web service stays bound to
// loopback and keeps the same Tailscale identity checks as on macOS; on a
// Linux host with a real Tailscale client, expose it with:
//   tailscale serve --bg --set-path=/herdr http://127.0.0.1:48724
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {deploymentPlan,applyDeployment} from './setup.mjs';
import {findTool} from './ai-tools.mjs';

// Pure content builders, exported for tests. Importing this module must not
// run a deployment; main() below only runs when the file is executed directly.
export function systemdUnit(kind,program,{appHome,node,envPath,home}){
 return `[Unit]
Description=Herdr Workbench ${kind}
After=network.target
StartLimitIntervalSec=300
StartLimitBurst=5

[Service]
Type=simple
WorkingDirectory=${appHome}
Environment=HERDR_WORKBENCH_HOME=${appHome}
${home?`Environment=HOME=${home}\n`:''}Environment=PATH=${envPath}
ExecStart=${node} ${program}
Restart=always
RestartSec=10
MemoryMax=768M
CPUQuota=150%
StandardOutput=append:${path.join(appHome,'logs',kind+'.log')}
StandardError=append:${path.join(appHome,'logs',kind+'.error.log')}

[Install]
WantedBy=multi-user.target
`;
}
export function logrotateConfig(appHome){
 return `${path.join(appHome,'logs')}/*.log ${path.join(appHome,'logs')}/*.jsonl {
    size 5M
    rotate 4
    compress
    copytruncate
    missingok
    notifempty
}
`;
}
function main(){
if(process.platform!=='linux')throw Error('setup-linux.mjs 僅供 Linux；macOS 請用 setup.mjs。');
if(Number(process.versions.node.split('.')[0])<20)throw Error('需要 Node.js 20+；建議 Node.js 24 LTS。');

const args=process.argv.slice(2),input={},flags=new Set();
const names={'--origin':'origin','--login':'login','--project-root':'projectRoot','--drive-root':'driveRoot','--port':'port','--home':'home'};
for(let i=0;i<args.length;i++){const key=args[i];if(names[key]){if(!args[i+1]||args[i+1].startsWith('--'))throw Error('缺少參數：'+key);input[names[key]]=args[++i];}else if(['--dry-run','--no-start','--help'].includes(key))flags.add(key);else throw Error('未知參數：'+key);}
if(flags.has('--help')){console.log('node setup-linux.mjs [--dry-run] [--origin https://host.tailnet.ts.net --login owner@example.com] [--port 48724] [--no-start]');process.exit(0);}

const home=input.home||path.join(os.homedir(),'.config/herdr-workbench');
let previous;try{previous=JSON.parse(fs.readFileSync(path.join(home,'service.json'),'utf8'));}catch{}
if(previous){input.origin??=previous.origin;input.login??=previous.allowedLogin;input.port??=previous.port;input.projectRoot??=previous.projectRoot;input.driveRoot??=previous.driveRoot;input.legacyProjects=previous.legacyProjects;input.projectOrigins=previous.projectOrigins;}
try{input.networkPreapproved=JSON.parse(fs.readFileSync(path.join(home,'agent-policy.json'),'utf8')).networkPreapproved===true;}catch(e){if(e.code!=='ENOENT')throw e;}
if(!input.origin||!input.login)throw Error('首次設定需要 --origin（Tailscale HTTPS 網址，不含 /herdr）與 --login（本人 Tailscale LoginName）。本機模式可用佔位值，日後以正式值重跑即可更新。');

const tools={node:process.execPath};
for(const name of ['hc','claude','codex','mcode','agy','mmx']){try{tools[name]=findTool(name);}catch{if(name==='hc'||name==='codex')throw Error('缺少必要工具 '+name+'，請依 README 官方來源安裝。');}}

const plan=deploymentPlan(input,tools);
// Drop the macOS LaunchAgent plists; systemd units take their place.
plan.files=plan.files.filter(f=>!f.target.includes(path.join('Library','LaunchAgents')));

const binDir=input.bin||path.join(os.homedir(),'.local/bin');
const envPath=[binDir,path.dirname(tools.node),path.dirname(tools.codex),'/usr/local/bin','/usr/bin','/bin'].join(':');
const unitFor=(kind,program)=>systemdUnit(kind,program,{appHome:plan.config.appHome,node:tools.node,envPath,home:os.homedir()});
const units=[['web',path.join(plan.config.appHome,'web/server.mjs')],['queue',path.join(plan.config.appHome,'background.mjs')]].map(([kind,program])=>({name:'herdr-workbench-'+kind+'.service',target:'/etc/systemd/system/herdr-workbench-'+kind+'.service',content:unitFor(kind,program)}));
const logrotate={target:'/etc/logrotate.d/herdr-workbench',content:logrotateConfig(plan.config.appHome)};

console.log(JSON.stringify({mode:'linux-systemd',files:plan.files.map(f=>f.target),links:plan.links,systemdUnits:units.map(u=>u.target),systemdUnitContents:Object.fromEntries(units.map(u=>[u.name,u.content])),logrotate,port:plan.config.port,projectRoot:plan.config.projectRoot},null,2));
if(flags.has('--dry-run')){console.log('Dry run：未寫入檔案、未啟動服務。');process.exit(0);}

const backup=applyDeployment(plan);console.log('備份：'+backup);
const npm=findTool('npm');execFileSync(npm,['ci','--omit=dev','--ignore-scripts','--no-audit','--no-fund'],{cwd:plan.config.appHome,stdio:'inherit'});
for(const unit of units){let old;try{old=fs.readFileSync(unit.target,'utf8');}catch{}if(old!==unit.content){const tmp=unit.target+'.tmp';fs.writeFileSync(tmp,unit.content,{mode:0o644});fs.renameSync(tmp,unit.target);}}
{let old;try{old=fs.readFileSync(logrotate.target,'utf8');}catch{}if(old!==logrotate.content){const tmp=logrotate.target+'.tmp';fs.writeFileSync(tmp,logrotate.content,{mode:0o644});fs.renameSync(tmp,logrotate.target);}}
execFileSync('systemctl',['daemon-reload'],{stdio:'inherit'});
if(!flags.has('--no-start')){
 if(previous){for(const unit of units)execFileSync('systemctl',['restart',unit.name],{stdio:'inherit'});}
 else{for(const unit of units)execFileSync('systemctl',['enable','--now',unit.name],{stdio:'inherit'});}
}
console.log('Linux 背景服務已安裝（systemd）。Web 僅綁 loopback '+plan.config.port+'，需 Tailscale Serve 與身分標頭才可從其他裝置開啟。');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main();
