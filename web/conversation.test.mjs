import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {randomUUID} from 'node:crypto';
import {saveRoster,context} from '../team-runtime.mjs';
import {createServer,previewText,whenUnlocked} from './server.mjs';
import {createOutbox} from './outbox.mjs';
import {blobLooks,bodyPath} from './blob.mjs';

async function fixture(t,extra={}){
 const dir=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'herdr-conversation-'))),home=path.join(dir,'app'),folder=path.join(dir,'project'),other=path.join(dir,'other');
 for(const p of [home,path.join(home,'web'),folder,other])fs.mkdirSync(p);
 fs.writeFileSync(path.join(home,'shared.json'),JSON.stringify({'team-chat.projects':[{folder,name:'A',agentWorkspace:true,chats:[{id:'one'}]},{folder:other,name:'B',agentWorkspace:true,chats:[{id:'two'}]}]}));
 const team=[{id:'starter',name:'領頭羊',provider:'claude',level:'worker'},{id:'amy',name:'小美',provider:'codex',level:'worker'},{id:'bob',name:'阿明',provider:'claude',level:'worker'}];
 const settings={appHome:home,headless:true,stateRoot:path.join(home,'state')},scope=(where,chat)=>context(where,null,undefined,chat,settings);
 for(const p of [folder,other])saveRoster(scope(p,null),team);
 let coreCalls=0;
 const server=createServer({...settings,allowedLogin:'owner@example.test',origin:'https://talk.test',core:async()=>{coreCalls++;return{terminals:[]};},...extra});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(async()=>{server.closeAllConnections?.();await new Promise(resolve=>server.close(resolve));fs.rmSync(dir,{recursive:true,force:true});});
 const base='http://127.0.0.1:'+server.address().port+'/api/',headers={'Tailscale-User-Login':'owner@example.test'};
 const get=async route=>{const r=await fetch(base+route,{headers});return{status:r.status,body:await r.json()};};
 const state=async query=>(await get('state?timeline=1&'+query)).body,first=await state('chat=one'),ids=first.projects.map(p=>p.id);
 const post=async(route,data,token=first.csrfToken,extra={})=>{const r=await fetch(base+route,{method:'POST',headers:{...headers,Origin:'https://talk.test','Content-Type':'application/json','X-Herdr-CSRF':token,...extra},body:JSON.stringify(data)});return{status:r.status,body:await r.json()};};
 const write=(where,chat,rows)=>{const c=scope(where,chat);fs.mkdirSync(c.teamDir,{recursive:true});fs.appendFileSync(path.join(c.teamDir,'messages.jsonl'),rows.map(r=>JSON.stringify(r)).join('\n')+'\n');};
 return{home,scope,server,folder,other,get,post,state,write,A:ids[0],B:ids[1],calls:()=>coreCalls};
}
const reply=(target,text,ms=0)=>({kind:'reply',direct:true,target,agentId:target,role:target,text,time:new Date(Date.now()+ms).toISOString()});

test('opening a conversation reads files only and falls back to the lead when the member is gone',async t=>{
 const f=await fixture(t);f.write(f.folder,'one',[reply('amy','嗨'),reply('bob','不同人')]);const before=f.calls();
 const opened=await f.get('timeline?project='+f.A+'&agent=amy');
 assert.equal(opened.status,200);assert.deepEqual(opened.body.timeline.messages.map(m=>m.text),['嗨']);assert.equal(f.calls(),before);
 const again=await f.get('timeline?project='+f.A+'&agent=amy&timelineRevision='+opened.body.timeline.revision);assert(!Object.hasOwn(again.body.timeline,'messages'));
 const gone=await f.get('timeline?project='+f.A+'&agent=removed');assert.equal(gone.status,200);assert.equal(gone.body.timeline.agent,'starter');
 assert.equal((await f.get('timeline?project=foreign&agent=amy')).status,404);
});

test('every project shows its last line; only replies after the last visit are unread',async t=>{
 const f=await fixture(t);
 f.write(f.other,'two',[reply('amy','**完成**了，請看 `a.md`',1000)]);
 let line=(await f.state('chat=one')).projects.find(p=>p.id===f.B).previews.amy;assert.equal(line.text,'完成了，請看 a.md');assert.equal(line.unread,true);
 assert.equal((await f.post('seen',{project:f.B,chat:'two',owner:'amy',at:Date.now()},'wrong')).status,403);
 await new Promise(resolve=>setTimeout(resolve,1050));
 assert.equal((await f.post('seen',{project:f.B,chat:'two',owner:'amy',at:Date.now()+9e9})).status,200);
 line=(await f.state('chat=one')).projects.find(p=>p.id===f.B).previews.amy;assert.equal(line.unread,false);
 // A date in the future must not hide what arrives later.
 f.write(f.other,'two',[reply('amy','還有一件事',50)]);assert.equal((await f.state('chat=one')).projects.find(p=>p.id===f.B).previews.amy.unread,true);
 f.write(f.other,'two',[{kind:'user',direct:true,target:'bob',role:'你',text:'開始吧',messageId:randomUUID(),time:new Date(Date.now()+99).toISOString()}]);
 assert.equal((await f.state('chat=one')).projects.find(p=>p.id===f.B).previews.bob.unread,false);
});

test('the phone hears about unread replies and waiting members of every project, not about what was seen or is someone else\'s',async t=>{
 const terminals={},f=await fixture(t,{core:async([action,id])=>action==='ls'?{terminals:Object.keys(terminals).map(address=>({address}))}:terminals[id]});
 fs.writeFileSync(path.join(f.home,'web/read-state.json'),JSON.stringify({since:Date.now()-60_000,seen:{[f.A]:{bob:Date.now()}}}));
 f.write(f.folder,'one',[reply('bob','看過了',-20_000)]);f.write(f.other,'two',[reply('amy','機密內容',-20_000),reply('bob','剛剛才回',-1000)]);
 const c=f.scope(f.other,'two'),direct=(agent,chat,cwd=c.cwd)=>({state:'live',cwd,status:{app:'codex',state:'blocked'},labels:{'team.direct':'true','team.agent':agent,'team.chat':chat}});
 fs.writeFileSync(path.join(c.teamDir,'direct-bindings.json'),JSON.stringify({t1:{chat:'two',agentId:'amy'},t2:{chat:'two',agentId:'bob'},t3:{chat:'two',agentId:'bob'},t4:{chat:'two',agentId:'bob'}}));
 Object.assign(terminals,{t1:direct('amy','two'),t2:direct('bob','two','/elsewhere'),t3:{...direct('bob','two'),status:{app:'codex',state:'working'}}});
 const events=await f.server.notificationEvents();
 assert.deepEqual(events.replies.map(({at,...item})=>item),[{project:f.B,chat:'two',agent:'amy'}]);assert(!JSON.stringify(events).includes('機密'));
 assert.deepEqual(events.blocked,[{id:f.B+':two:t1',project:f.B,chat:'two',agent:'amy'}]);
});
test('host switches need the owner, the origin and the token, and answer plainly away from a Mac',async t=>{
 const f=await fixture(t,{awake:{status:()=>({supported:true,on:false}),set:on=>({supported:true,on}),stop(){}},updates:{status:async()=>({supported:true}),start:async()=>{throw Object.assign(Error('已經是最新版。'),{status:409});},auto:async()=>false}});
 assert.equal((await f.get('awake')).body.on,false);
 for(const route of ['awake','update']){assert.equal((await f.post(route,{on:true,action:'auto',auto:true},'wrong')).status,403);assert.equal((await f.post(route,{on:true,action:'auto',auto:true},undefined,{Origin:'https://evil.test'})).status,403);}
 assert.equal((await f.post('awake',{on:true})).body.on,true);
 assert.equal((await f.post('update',{action:'auto',auto:true})).status,200);assert.equal(JSON.parse(fs.readFileSync(path.join(f.home,'host-options.json'))).autoUpdate,true);
 assert.equal((await f.post('update',{action:'auto',auto:'yes'})).status,400);assert.equal((await f.post('update',{action:'start'})).status,409);assert.equal((await f.post('update',{action:'run'})).status,400);
});

test('a group is created, talked to and removed without touching private conversations',async t=>{
 const f=await fixture(t),scope={project:f.A,chat:'one'};
 assert.equal((await f.post('group',{...scope,action:'save',name:'討論',members:['amy','bob']},'wrong')).status,403);
 assert.equal((await f.post('group',{action:'save',name:'討論',members:['amy','bob']})).status,400);
 assert.equal((await f.post('group',{...scope,action:'save',name:'討論',members:['amy']})).status,400);
 const made=await f.post('group',{...scope,action:'save',name:'討論',members:['amy','bob']});assert.equal(made.status,200);const id=made.body.id,message={...scope,groupId:id,id:randomUUID(),text:'大家好'};
 for(let i=0;i<2;i++)assert.equal((await f.post('message',message)).status,200);
 const s=await f.state('project='+f.A+'&chat=one&agent=group:'+id);
 assert.deepEqual(s.timeline.messages.map(m=>m.text),['大家好']);assert(!s.messages.some(m=>m.group));assert.deepEqual(s.groups[0].members,['amy','bob']);assert.equal(s.projects[0].previews['group:'+id].text,'大家好');
 assert.equal((await f.get('timeline?project='+f.A+'&agent=amy')).body.timeline.messages.length,0);
 assert.equal((await f.post('message',{...message,groupId:'gmissing',id:randomUUID()})).status,404);
 assert.equal((await f.post('group',{...scope,action:'stop',id})).status,200);assert.deepEqual((await f.state('project='+f.A+'&chat=one')).groups[0].pending,[]);
 assert.equal((await f.post('group',{...scope,action:'remove',id})).status,200);assert.deepEqual((await f.state('project='+f.A+'&chat=one')).groups,[]);
});

test('a busy host is retried quietly, but other failures and long waits are reported',async()=>{
 let tries=0;assert.equal(await whenUnlocked({},c=>{assert.equal(c.lockAttempts,1);if(++tries<3)throw Object.assign(Error('busy'),{code:'STATE_BUSY'});return 'ok';},{stepMs:1}),'ok');assert.equal(tries,3);
 await assert.rejects(whenUnlocked({},()=>{throw Error('real');},{stepMs:1}),/real/);
 await assert.rejects(whenUnlocked({},()=>{throw Object.assign(Error('busy'),{code:'STATE_BUSY'});},{waitMs:5,stepMs:1}),error=>error.status===503);
});

test('list lines drop formatting and name a message that only has files',()=>{
 assert.equal(previewText('## 標題\n- **一** `二`'),'標題 一 二');assert.equal(previewText('請先讀取以下專案附件。\n- a.png'),'附件');assert.equal(Array.from(previewText('字'.repeat(500))).length,120);
});

test('the outbox never resends by itself and forgets a message once the conversation has it',()=>{
 const data={},storage={getItem:k=>data[k]??null,setItem:(k,v)=>{data[k]=v;}};let time=0;const box=createOutbox({storage,now:()=>time});
 box.add({id:'1',project:'p',owner:'amy',text:'a'});assert(box.busy());assert.equal(box.pending('p','bob',new Set()).length,0);
 const reopened=createOutbox({storage,now:()=>time});assert.equal(reopened.get('1').status,'unsure');assert(!reopened.busy());
 box.update('1',{status:'sent'});assert.equal(box.pending('p','amy',new Set()).length,1);assert.equal(box.pending('p','amy',new Set(['1'])).length,0);assert.equal(box.get('1'),undefined);
 data['herdr-outbox']='broken';assert.equal(createOutbox({storage}).pending('p','amy',new Set()).length,0);
});

test('portraits are stable and differ within one project',()=>{
 const ids=['a','b','c','d','e','f'],looks=blobLooks(ids);assert.equal(new Set([...looks.values()].map(l=>l.color)).size,6);assert.deepEqual(blobLooks(ids).get('c'),looks.get('c'));assert.match(bodyPath(8),/^M[\d. ]+(Q[\d. ]+){8}Z$/);
});

test('searching finds what was said in every project, letters included, and leads to the exact line',async t=>{
 const f=await fixture(t),row=(kind,target,text,more={})=>({kind,direct:true,target,agentId:target,text,time:new Date(Date.now()-5000).toISOString(),...more});
 f.write(f.folder,'one',[row('user','amy','幫我整理王先生的報價'),{...reply('amy','只是例行檢查，報價沒有變'),quiet:true},row('reply','removed','王先生報價'),{kind:'delivery',messageId:'x',delivery:'sent',text:'王先生報價'},
  ...Array.from({length:260},(_,i)=>reply('amy','閒聊 '+i,i)),row('card','amy','寫好一封信',{card:{type:'draft',id:'d1'}})]);
 f.write(f.other,'two',[reply('bob','王先生報價已經寄出')]);
 const c=f.scope(f.folder,null);fs.writeFileSync(path.join(c.teamBase,'drafts.json'),JSON.stringify([{id:'d1',to:'wang@example.test',subject:'合作提案',body:'附上新的價目表'}]));
 const found=(await f.get('search?q='+encodeURIComponent('王先生報價'))).body;
 assert.deepEqual(found.results.map(item=>[item.project,item.agent,item.key,item.kind]),[[f.B,'bob','two:0','reply'],[f.A,'amy','one:0','user']]);
 assert(found.results[0].snippet.some(part=>part.hit));assert(!('row' in found.results[0]));
 assert.deepEqual((await f.get('search?q='+encodeURIComponent('價目表'))).body.results.map(item=>item.kind),['card']);
 assert.deepEqual((await f.get('search?q='+encodeURIComponent('王'))).body.results,[]);
 const opened=(await f.get('timeline?project='+f.A+'&agent=amy')).body.timeline;assert(!opened.messages.some(m=>m.timelineId==='one:0'));
 const until=key=>f.get('history?project='+f.A+'&chat=one&agent=amy&before='+opened.before+'&until='+key),page=await until('one:0');
 assert.equal(page.body.messages[0].timelineId,'one:0');assert.equal(page.body.before,null);assert.equal(page.body.messages.length+opened.messages.length,263,'nothing is left out between the two');
 assert.equal((await until('one:9999')).status,404);assert.equal((await until('../x')).status,400);
});

test('the health check reports the host and only repairs what it names',async t=>{
 let started=0;const f=await fixture(t,{accounts:{list:async()=>({accounts:[{name:'claude',label:'Claude',state:'signed_out',account:null,logins:[{id:'default',label:'登入'}]}]})},startQueue:async()=>{started++;},guardedTools:()=>({claude:true}),awake:{status:()=>({supported:true,on:false}),stop(){}}});
 const items=Object.fromEntries((await f.get('health')).body.items.map(item=>[item.id,item]));
 assert.equal(items.service.state,'bad');assert.equal(items.core.state,'good');assert.equal(items.awake.state,'warn');assert.equal(items.guard.state,'good');assert.equal(items.notifications.state,'warn');
 assert.equal((await f.get('health?part=accounts')).body.items[0].state,'bad');
 assert.equal((await f.post('health',{action:'service'},'wrong')).status,403);assert.equal((await f.post('health',{action:'other'})).status,400);assert.equal(started,0);
 assert.equal((await f.post('health',{action:'service'})).status,200);assert.equal(started,1);
});
