import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {accountItems,awakeItem,guardItem,guardedTools,notificationItem,routineItems,serviceItem,startQueue} from './health.mjs';
import {healthSummary,sortHealth,withThisDevice} from './web/health.mjs';
const now=Date.UTC(2026,11,27,8),routine=(more={})=>({id:'r1',title:'早上整理信箱',status:'on',nextAt:now+3600_000,runs:[],...more});

test('each part of the host is reported in plain words with a fix where there is one',()=>{
 assert.equal(serviceItem(true,true).fix,undefined);assert.deepEqual(serviceItem(false,true).fix,{action:'service',label:'修好它'});assert.equal(serviceItem(false,false).fix,undefined);
 assert.equal(awakeItem({supported:false}),null);assert.equal(awakeItem({supported:true,on:false}).fix.action,'awake');assert.equal(awakeItem({supported:true,on:true}).state,'good');
 assert.equal(notificationItem([]).state,'warn');assert.equal(notificationItem([{lastSentAt:now,lastError:null}]).state,'good');assert.match(notificationItem([{lastError:'x'},{lastSentAt:now}]).text,/其中 1 台/);
});
test('scheduled work that was late, failed or missed is named; the rest is one line',()=>{
 assert.deepEqual(routineItems([],now),[]);
 assert.deepEqual(routineItems([routine(),routine({id:'r2'})],now).map(item=>item.text),['2 個定時工作，都有準時做。']);
 assert.equal(routineItems([routine({nextAt:now-3600_000})],now)[0].state,'bad');
 const run=(state,summary)=>routineItems([routine({runs:[{id:'x',at:now-1000,state,summary}]})],now)[0];
 assert.deepEqual(run('failed','信箱連不上').fix,{action:'run',id:'r1',label:'現在做一次'});assert.match(run('skipped','當時電腦沒開，沒有做').text,/電腦沒開/);assert.equal(run('skipped','上一次還沒做完，這次先跳過').state,'good');
 assert.deepEqual(routineItems([routine({status:'off',offReason:'連續 3 次沒做成，已先暫停'})],now)[0].fix,{action:'routine',id:'r1',label:'重新開啟'});
 assert.deepEqual(routineItems([routine({status:'off'})],now),[],'switched off by the owner is not a problem');
});
test('only tools the members use are urgent',()=>{
 const tool=(name,state,more={})=>({name,label:name,state,account:null,logins:[{id:'default',label:'登入'}],...more});
 const items=accountItems([tool('claude','signed_in',{account:'a@example.com'}),tool('codex','signed_out'),tool('mcode','missing'),tool('agy','signed_out')],['claude','codex']);
 assert.deepEqual(items.map(item=>[item.id,item.state]),[['account:claude','good'],['account:codex','bad'],['account:agy','warn']]);
 assert.deepEqual(items[1].fixes,[{action:'login',name:'codex',option:'default',label:'登入'}]);
 assert.equal(accountItems([tool('mcode','missing')],['minimax'])[0].fix.action,'install');
});
test('the check on outgoing mail is only claimed for tools that have it',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'health-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 assert.deepEqual(guardedTools(dir,dir),{claude:false,antigravity:false,minimax:false});
 fs.writeFileSync(path.join(dir,'team-claude-settings.json'),'{"hooks":{"PreToolUse":[{"hooks":[{"command":"node guard.mjs claude"}]}]}}');assert.equal(guardedTools(dir,dir).claude,true);
 assert.equal(guardItem(['claude'],{claude:false},[],now).state,'bad');
 const fine=guardItem(['claude','codex'],{claude:true},[{at:now-1000},{at:now-8*24*3600_000}],now);assert.equal(fine.state,'good');assert.match(fine.text,/擋下 1 次/);assert.match(fine.text,/ChatGPT 會自己停下來/);
 const older=guardItem(['claude'],{claude:true},[],now,2);assert.equal(older.state,'warn');assert.match(older.text,/2 位成員/);
 assert.equal(guardItem([],{},[],now),null);
});
test('the queue is started the way it was installed, and only reported once it answers',async()=>{
 const calls=[];let up=false;
 await startQueue({home:'/h',platform:'darwin',run:async(file,args)=>{calls.push(args[0]);if(args[0]==='kickstart')throw Error('not loaded');up=true;},alive:()=>up,wait:async()=>{}});
 assert.deepEqual(calls,['kickstart','bootstrap']);
 await assert.rejects(startQueue({home:'/h',platform:'darwin',run:async()=>{},alive:()=>false,wait:async()=>{}}),/還沒有回應/);
 await assert.rejects(startQueue({home:'/h',platform:'linux'}),/系統的服務管理/);
});
test('problems come first, and this device is told apart from the others',()=>{
 const items=[{id:'a',state:'good'},{id:'notifications',state:'good',text:'1 台裝置有開。'},{id:'c',state:'bad'}];
 assert.deepEqual(sortHealth(items).map(item=>item.id),['c','a','notifications']);
 assert.equal(healthSummary(items),'有 1 件事需要處理');assert.equal(healthSummary([items[0]]),'全部正常');
 const own=withThisDevice(items,'off')[1];assert.equal(own.state,'warn');assert.equal(own.fix.action,'notifications');assert.equal(withThisDevice(items,'on')[1],items[1]);
});
