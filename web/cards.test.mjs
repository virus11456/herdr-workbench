import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {randomUUID} from 'node:crypto';
import {createServer} from './server.mjs';import {createHash} from 'node:crypto';import {context,saveRoster} from '../team-runtime.mjs';import {addRoutine,routines} from '../routines.mjs';import {createDraft,drafts,saveMethod} from '../workflow.mjs';
import {planSummary,runText,scheduleChoice,workLine} from './cards.mjs';import {createPushStore} from './push.mjs';
const projectId=folder=>createHash('sha256').update(folder).digest('hex').slice(0,20);
const lead={id:'a',name:'阿明'},mail={kind:'mail',to:'王先生',subject:'提案',body:'內文'},daily={title:'整理信箱',instruction:'看信',every:'day',time:'09:00'};
function place(t){
 const dir=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'workbench-card-route-')));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const appHome=path.join(dir,'app'),stateRoot=path.join(dir,'private');fs.mkdirSync(path.join(appHome,'web'),{recursive:true});
 const config={appHome,stateRoot,headless:true,backendMode:'background',allowedLogin:'owner@example.test',origin:'https://unit.test',core:async args=>{if(args[0]==='ls')return{terminals:[]};throw Object.assign(Error('none'),{error:{kind:'not_found'}});}};
 const made=['one','two'].map(id=>{const folder=path.join(dir,id);fs.mkdirSync(folder);const c=context(folder,null,null,'chat-'+id,config);saveRoster(c,[{id:'a',name:'阿明',provider:'claude',level:'worker',brief:'整理'}]);fs.mkdirSync(c.teamDir,{recursive:true});return{id,folder,c};});
 fs.writeFileSync(path.join(appHome,'web','projects.json'),JSON.stringify(made.map(({id,folder})=>({id,name:id,folder,chats:[{id:'chat-'+id,title:'對話'}],agentWorkspace:true}))));
 return{config,appHome,one:made[0].c,two:made[1].c};
}
async function open(t,config){
 const server=createServer(config);await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const base='http://127.0.0.1:'+server.address().port+'/api/',who={'Tailscale-User-Login':'owner@example.test'};
 const get=async route=>(await fetch(base+route,{headers:who})).json(),{csrfToken}=await get('state');
 return{base,who,get,post:(route,body,extra)=>fetch(base+route,{method:'POST',headers:{...who,Origin:'https://unit.test','Content-Type':'application/json','X-Herdr-CSRF':csrfToken,...extra},body:JSON.stringify(body)})};
}
test('the page sees what waits in every project, and only the signed-in owner can answer it',async t=>{
 const {config,appHome,one,two}=place(t),draft=createDraft(one,mail,lead,randomUUID());createDraft(two,{...mail,subject:'別的專案'},lead,randomUUID());
 const {item}=addRoutine(appHome,{...daily,folder:one.cwd,agentId:'a',chat:'chat-one'});saveMethod(appHome,{title:'整理法',steps:'一步'},'阿明');
 const {base,who,get,post}=await open(t,config),ids=Object.fromEntries((await get('state?project='+projectId(one.cwd)+'&chat=chat-one')).projects.map(p=>[p.name,p.id])),state=await get('state?project='+ids.one+'&chat=chat-one&timeline=1&agent=a');
 assert.deepEqual(state.needs.map(n=>[n.project,n.type]).sort(),[[ids.one,'draft'],[ids.two,'draft']].sort());
 assert.deepEqual(state.cards.drafts.map(d=>[d.subject,d.body]),[['提案','內文']]);assert.equal(state.cards.routines[0].when,'每天 09:00');assert.equal(state.cards.methods[0].title,'整理法');
 assert.equal(state.timeline.messages.filter(m=>m.kind==='card').length,1);assert.deepEqual(state.projects.find(p=>p.id===ids.one).work.a,{routine:'每天 09:00 整理信箱',draft:'mail'});
 const yes={project:ids.one,chat:'chat-one',id:draft.id,decision:'send'};
 assert.equal((await post('draft',yes,{'X-Herdr-CSRF':'wrong'})).status,403);assert.equal((await post('draft',yes,{Origin:'https://evil.test'})).status,403);
 assert.equal((await fetch(base+'draft',{method:'POST',body:'{}'})).status,403);assert.equal(drafts(one)[0].status,'pending');
 assert.equal((await post('draft',yes)).status,200);assert.equal(drafts(one)[0].status,'approved');assert.equal((await post('draft',yes)).status,200,'a repeated press is harmless');
 assert.equal(fs.readdirSync(path.join(one.teamDir,'direct-queue')).length,1);assert.equal((await post('draft',{...yes,decision:'discard'})).status,409);
 assert.deepEqual((await get('state?project='+ids.one+'&chat=chat-one')).needs.map(n=>n.project),[ids.two]);
 assert.equal((await(await post('routine',{id:item.id,action:'schedule',every:'week',days:[1],time:'10:30'})).json()).routine.when,'每週一 10:30');
 assert.equal((await post('routine',{id:item.id,action:'schedule',every:'hours',hours:.1})).status,400);assert.equal((await post('routine',{id:'nope',action:'on'})).status,404);
 assert.equal((await post('routine',{id:item.id,action:'off'})).status,200);assert.equal(routines(appHome)[0].status,'off');
 const all=await get('workflow');assert.equal(all.routines[0].member,'阿明');assert.equal(all.routines[0].project,'one');assert.equal(JSON.stringify(all).includes(one.cwd),false);
 assert.deepEqual((await(await post('method',{action:'remove',id:all.methods[0].id})).json()).methods,[]);
 assert.equal((await fetch(base+'workflow')).status,403);
});
test('a letter in an older conversation can be answered, and unreadable cards leave the project usable',async t=>{
 const {config,one}=place(t),old=context(one.cwd,null,null,null,config),file=path.join(config.appHome,'web','projects.json'),list=JSON.parse(fs.readFileSync(file));list[0].chats.unshift({id:'legacy',title:'舊對話'});fs.writeFileSync(file,JSON.stringify(list));
 const draft=createDraft(old,mail,lead,randomUUID()),{get,post}=await open(t,config),project=projectId(one.cwd),need=(await get('state?project='+project)).needs[0];
 assert.equal(need.chat,'legacy');assert.equal((await post('draft',{project,chat:need.chat,id:draft.id,decision:'send'})).status,200);assert.equal(fs.readdirSync(path.join(old.teamDir,'direct-queue')).length,1);
 fs.writeFileSync(path.join(one.teamBase,'drafts.json'),'{');assert.equal((await get('state?project='+project)).projects.find(p=>p.id===project).available,true);
});
test('the member line says what matters most',()=>{
 const now=Date.now(),line=(more={})=>({text:'查到 6 則最近消息',kind:'reply',at:now,...more});
 assert.equal(workLine({draft:'mail',step:'working',task:'x'},line(),now).text,'信寫好了，等你按送出');
 assert.deepEqual(workLine({step:'done',task:'查消息',stepAt:now},line(),now),{text:'✓ 查到 6 則最近消息',tone:''});
 assert.equal(workLine({step:'done',task:'查消息',stepAt:now-HOUR},line(),now),null,'a newer message wins');
 assert.equal(workLine({routine:'每天 09:00 整理信箱'},line({at:now-2*HOUR}),now).text,'每天 09:00 整理信箱');assert.equal(workLine({routine:'x'},line({unread:true,at:0}),now),null);assert.equal(workLine({},line(),now),null);
 assert.equal(planSummary([{state:'done'},{state:'working'},{state:'skipped'}]),'1 / 2 完成');assert.equal(runText({state:'done',summary:'2 封重要'}).text,'✓ 2 封重要');
 assert.deepEqual([{hours:3},{days:[0,1,2,3,4,5,6]},{days:[1,2,3,4,5]},{days:[5]}].map(scheduleChoice),['hours','day','weekdays','week']);
});
const HOUR=3600_000;
test('a draft and a finished routine each notify once, with fixed words',async t=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'workbench-card-push-')),sent=[];t.after(()=>fs.rmSync(home,{recursive:true,force:true}));let clock=1e6;
 const store=createPushStore({home,origin:'https://host.test',now:()=>clock,send:async(_s,payload)=>sent.push(JSON.parse(payload))});
 store.add({endpoint:'https://web.push.apple.com/unit',keys:{p256dh:Buffer.alloc(65,4).toString('base64url'),auth:Buffer.alloc(16,1).toString('base64url')}});
 const draft={id:'draft:1',project:'p',chat:'c',agent:'a'},none={blocked:[],drafts:[],replies:[]};await store.tick(async()=>none);
 await store.tick(async()=>({...none,drafts:[draft]}));await store.tick(async()=>({...none,drafts:[draft]}));await store.tick(async()=>({...none,blocked:null,drafts:[draft]}));
 assert.deepEqual(sent.map(p=>[p.kind,p.title]),[['draft','Herdr · 等你確認']]);clock=2e6;
 const done={at:1.5e6,project:'p',chat:'c',agent:'a',routine:true};await store.tick(async()=>({...none,replies:[done]}));await store.tick(async()=>({...none,replies:[done]}));
 assert.deepEqual(sent.map(p=>p.kind),['draft','routine']);assert(!JSON.stringify(sent).includes('提案'));
});
