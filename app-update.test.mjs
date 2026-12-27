import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {createHash} from 'node:crypto';import {spawnSync} from 'node:child_process';import {EventEmitter} from 'node:events';import {fileURLToPath} from 'node:url';
import {appUpdater,parseRelease,updateFile,updateProgress,clientNumber} from './app-update.mjs';import {selfUpdate} from './self-update.mjs';import {hostOptions,keepAwake} from './host-options.mjs';import {deploy,buildOf,applyDeployment,restoreDeployment} from './setup.mjs';
const temp=t=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'herdr-update-test-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir;};
const release={client:68,version:'0.9.0',file:'herdr-workbench-0.9.0-v68.zip',sha256:'a'.repeat(64),notes:['One']};
test('release data is accepted only for a plain package name that matches its version',()=>{
 assert.deepEqual(parseRelease(release),release);
 for(const bad of [{file:'../x.zip'},{file:'https://evil.test/x.zip'},{client:'68'},{client:69},{sha256:'x'},{version:'../0.9.0'},{notes:'x'}])assert.throws(()=>parseRelease({...release,...bad}));
 assert.equal(clientNumber('20261227-client67'),67);assert.equal(clientNumber(null),0);
});
test('keep awake runs one helper only while switched on, only on a Mac',t=>{
 const home=temp(t),options=hostOptions(home),started=[];const start=()=>{const child=new EventEmitter();child.kill=()=>{child.killed=true;child.emit('exit');};started.push(child);return child;};
 const mac=keepAwake({options,platform:'darwin',start});assert.deepEqual(mac.status(),{supported:true,on:false});assert.equal(started.length,0);
 assert.equal(mac.set(true).on,true);mac.status();assert.equal(started.length,1);
 started[0].emit('exit');mac.status();assert.equal(started.length,2,'comes back if macOS ended it');
 assert.equal(mac.set(false).on,false);assert.equal(started[1].killed,true);assert.throws(()=>mac.set('yes'));
 options.set('keepAwake',true);assert.deepEqual(keepAwake({options,platform:'linux',start}).status(),{supported:false,on:false});assert.equal(started.length,2);
});
test('an update starts on request, once, and automatic ones wait for the switch, a quiet moment and a version that has not failed',async t=>{
 const home=temp(t),options=hostOptions(home),started=[];let clock=1e9,found=release,looks=0,alive=true;
 const updater=appUpdater({home,build:'20261227-client67',options,platform:'darwin',now:()=>clock,alive:()=>alive,look:async()=>{looks++;return found;},start:(_,r)=>{started.push(r.client);return{};}});
 const status=await updater.status();assert.equal(status.available.client,68);assert.equal(status.current,67);await updater.status();assert.equal(looks,1);
 assert.equal(await updater.auto(()=>true),false);options.set('autoUpdate',true);assert.equal(await updater.auto(()=>false),false);assert.deepEqual(started,[]);
 assert.equal(await updater.auto(()=>true),true);assert.equal(await updater.auto(()=>true),false);await updater.start();assert.deepEqual(started,[68]);
 clock+=60_000;fs.writeFileSync(updateFile(home),JSON.stringify({state:'running',client:68,pid:1,tried:true}));assert.equal((await updater.status()).running,true);
 alive=false;assert.match((await updater.status()).failed,/中途停止/);assert.equal(await updater.auto(()=>true),false,'a failed version waits for the owner');
 await updater.start();assert.deepEqual(started,[68,68]);
 clock+=60_000;found={...release,client:67};await assert.rejects(updater.start(),/最新版/);
 const linux=appUpdater({home,build:'x-client67',options,platform:'linux',look:async()=>assert.fail('looked')});assert.equal((await linux.status()).supported,false);await assert.rejects(linux.start());
});
function site(t,client=68){
 const dir=temp(t),name='herdr-workbench-0.9.0-v'+client;fs.mkdirSync(path.join(dir,name,'web'),{recursive:true});fs.writeFileSync(path.join(dir,name,'web/index.html'),`<script src="./app.js?v=20270101-client${client}">`);
 assert.equal(spawnSync('zip',['-qr',name+'.zip',name],{cwd:dir}).status,0);const zip=fs.readFileSync(path.join(dir,name+'.zip'));
 const data={...release,client,file:name+'.zip',sha256:createHash('sha256').update(zip).digest('hex')};
 return{data,zip,fetcher:async url=>new Response(url.endsWith('latest.json')?JSON.stringify(data):url.endsWith(data.file)?zip:'',{status:200})};
}
test('the updater installs only a package that matches its published checksum and version',async t=>{
 const home=temp(t),own=site(t),ran=[],install=status=>folder=>{ran.push(path.basename(folder));return{status,stdout:'',stderr:'first\n已經換回原來的版本\n'};},options={fetcher:own.fetcher};
 assert.equal(await selfUpdate({home,client:68,base:'https://unit.test/',options,install:install(0)}),true);assert.deepEqual(ran,['herdr-workbench-0.9.0-v68']);assert.equal(updateProgress(home).state,'done');
 assert.equal(await selfUpdate({home,client:68,base:'https://unit.test/',options,install:install(1)}),false);assert.equal(updateProgress(home).message,'已經換回原來的版本');assert.equal(updateProgress(home).tried,true);ran.length=0;
 own.data.sha256='b'.repeat(64);assert.equal(await selfUpdate({home,client:68,base:'https://unit.test/',options,install:install(0)}),false);assert.match(updateProgress(home).message,/不一致/);
 assert.equal(await selfUpdate({home,client:69,base:'https://unit.test/',options,install:install(0)}),false);assert.deepEqual(ran,[]);
 const down=async()=>{throw new TypeError('fetch failed',{cause:Error('offline')});};assert.equal(await selfUpdate({home,client:68,base:'https://unit.test/',options:{fetcher:down},install:install(0)}),false);assert.match(updateProgress(home).message,/網路/);assert.equal(updateProgress(home).tried,false,'a lost connection may be tried again');
});
test('an install that does not answer puts the old version back, and a failed download changes nothing',async t=>{
 const home=temp(t),web=path.join(home,'web/index.html'),added=path.join(home,'added.mjs'),modules=path.join(home,'node_modules/dep');
 const page=n=>`app.js?v=x-client${n}`,plan={config:{appHome:home,projectRoot:path.join(home,'projects')},links:[],agents:['a'],files:[['package.json','{}'],['package-lock.json','{}'],['web/index.html',page(68)],['added.mjs','new']].map(([name,content])=>({target:path.join(home,name),content,mode:0o600}))};
 fs.mkdirSync(path.dirname(web));fs.writeFileSync(web,page(67));fs.mkdirSync(path.dirname(modules));fs.writeFileSync(modules,'old');
 const starts=[],start=async()=>{starts.push(buildOf(home));},fetchModules=dir=>{fs.mkdirSync(path.join(dir,'node_modules'));fs.writeFileSync(path.join(dir,'node_modules/dep'),'new');};
 const same=()=>{assert.equal(buildOf(home),'x-client67');assert.equal(fs.readFileSync(modules,'utf8'),'old');assert.equal(fs.existsSync(added),false);assert.deepEqual(fs.readdirSync(home).filter(n=>n.startsWith('staged-')),[]);};
 await assert.rejects(deploy(plan,{build:'x-client68',start,fetchModules:()=>{throw Error('offline');}}),/offline/);same();assert.deepEqual(starts,[]);
 await assert.rejects(deploy(plan,{build:'x-client68',start,fetchModules,ready:async()=>false}),/已經換回原來的版本/);same();assert.deepEqual(starts,['x-client68','x-client67']);
 await deploy(plan,{build:'x-client68',start,fetchModules,ready:async()=>true});assert.equal(buildOf(home),'x-client68');assert.equal(fs.readFileSync(modules,'utf8'),'new');
 const backup=applyDeployment({...plan,links:[]});fs.writeFileSync(added,'broken');restoreDeployment(backup);assert.equal(fs.readFileSync(added,'utf8'),'new');
});
test('the published version file names the package that README offers',t=>{
 const root=path.dirname(fileURLToPath(import.meta.url)),folder=path.join(root,'downloads');if(!fs.existsSync(folder)){t.skip('packages are not inside a package');return;}
 const latest=parseRelease(JSON.parse(fs.readFileSync(path.join(folder,'latest.json'),'utf8')));
 assert.equal(createHash('sha256').update(fs.readFileSync(path.join(folder,latest.file))).digest('hex'),latest.sha256);assert(fs.readFileSync(path.join(root,'README.md'),'utf8').includes('downloads/'+latest.file));
});
