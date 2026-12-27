import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {wakeQueue,wakeVersion,waitForWake} from './queue-wake.mjs';import {serveQueue,QUEUE_QUICK_MS} from './background.mjs';
const home=t=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'workbench-wake-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir;};
const busy=[{folder:'/p',ok:true,conversations:[{directQueue:{sent:0,reason:'agent_not_ready'}}]}],quiet=[];

test('a ring ends the wait early, silence runs to the deadline, and a missing home is harmless',async t=>{
 const dir=home(t);
 const waiting=waitForWake(dir,5000,{pollMs:20});setTimeout(()=>wakeQueue(dir),30);
 const started=Date.now();assert.equal(await waiting,true);assert(Date.now()-started<2000);
 assert.equal(await waitForWake(dir,40,{pollMs:10}),false);
 assert.equal(wakeQueue(undefined),false);assert.equal(wakeQueue(path.join(dir,'missing')),false);
});
test('a ring that arrived before the wait began is not lost',async t=>{
 const dir=home(t),since=wakeVersion(dir);wakeQueue(dir);
 assert.equal(await waitForWake(dir,5000,{since}),true);
});
test('the queue sleeps by the latest result, wakes for new work and looks quickly afterwards',async t=>{
 const dir=home(t),stop=new AbortController(),pauses=[];let turn=0;
 // idle, idle, then a message rings while a CLI is still finishing its turn.
 const results=[quiet,quiet,busy,busy,quiet];
 await serveQueue({appHome:dir},{signal:stop.signal,tickFn:()=>results[Math.min(turn++,results.length-1)],
  wait:async(_home,ms)=>{pauses.push(ms);if(pauses.length===5)stop.abort();return pauses.length===2;}});
 assert.deepEqual(pauses,[3000,6000,QUEUE_QUICK_MS,QUEUE_QUICK_MS,3000]);
 assert.equal(JSON.parse(fs.readFileSync(path.join(dir,'service-status.json'))).stopped,true);
});
