import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import os from 'node:os';
import {context,saveRoster,captureReply,switchAgentModel,roster,appointAgent,enqueueChat,drainChats} from './team-runtime.mjs';import {uncheckedMembers,enqueueDirect,drainDirect,collaborate,drainCollaboration,directReply,retryDirect} from './direct.mjs';import {agyReply} from './agy-reply.mjs';import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';import {promisify} from 'node:util';
import {minimaxReply} from './minimax-reply.mjs';
function fixture(t){const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'herdr-direct-unit-')));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));const c=context(root,null,null,'unit-chat',{headless:true,stateRoot:path.join(root,'private')});saveRoster(c,[{id:'engineer',name:'Engineer',provider:'codex',level:'worker'}]);return{c,root};}
for(const [direct,automatic] of [[false,false],[true,false],[false,true],[true,true]])test(`only the ${direct?'appointed':'legacy'} leader can provision one specialist for an authorized message and verify its report (${automatic?'automatic when alone':'older explicit grant'})`,t=>{
 const {c}=fixture(t),leader='tunitlead',worker='tunitworker',messageId='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
 const cases={
  [leader]:{app:'claude-code',state:'idle',labels:direct?{'team.direct':'true','team.chat':c.chat,'team.agent':'engineer'}:{}},
 };
 const sent=[];
 c.run=(_cmd,[verb,id,...args])=>{
  if(verb==='get')return{address:id,cwd:c.cwd,state:'live',parent:null,status:{app:cases[id].app,state:cases[id].state},labels:cases[id].labels};
  if(verb==='send'){sent.push({id,text:args[0]});return{ok:true};}
  if(verb==='read')return{text:'Verified answer: 42'};
  if(verb==='run'){
   assert.equal(cases[worker],undefined);
   assert(args.at(-1).endsWith('/herdr-team-codex'));
   const agent=roster(c).find(a=>a.name==='Arithmetic checker');
   assert(args.includes('team.agent='+agent.id));
   cases[worker]={app:'codex',state:'blocked',labels:{'team.direct':'true','team.chat':c.chat,'team.agent':agent.id}};
   return{address:worker};
  }
  assert.fail('Unexpected Core command: '+verb);
 };
 const current={...c,terminal:leader},jobFile=path.join(c.teamDir,'collaborations.json');
 const request=(name,message=messageId)=>'<herdr-action>'+JSON.stringify({action:'create-agent-and-delegate',messageId:message,name,provider:'codex',creationReason:'目前名冊缺少獨立資料核對所需的角色與專業',reviewedAgentIds:roster(c).filter(a=>a.id!==(direct?'engineer':null)).map(a=>a.id),profile:{responsibilities:'獨立計算與比對小型資料，回報真實差異',expertise:'熟悉算術、資料格式與雜湊驗證方法',deliverables:'依本次要求提供可核對數值與具體成果',verification:'逐項核對輸入與輸出，保留真實驗證證據',boundaries:'僅處理本次授權範圍，受阻停止且不擴權'},task:'Compute 21+21',acceptance:'Report the result as 42'})+'</herdr-action>';
 const reply=text=>captureReply({hook_event_name:'Stop',last_assistant_message:text},current,'Claude');
 fs.mkdirSync(c.teamDir,{recursive:true});
 if(direct){
  assert.throws(()=>enqueueDirect(c,'engineer','No authorization for worker',messageId,true),/領頭羊/);
  saveRoster(c,roster(c).map(agent=>({...agent,provider:'claude'})));
  appointAgent(c,'engineer');
  fs.writeFileSync(path.join(c.teamDir,'direct-bindings.json'),JSON.stringify({[leader]:{agentId:'engineer',provider:'claude',chat:c.chat}}));
 }else {fs.writeFileSync(path.join(c.teamDir,'control.json'),JSON.stringify({terminal:leader}));if(automatic)saveRoster(c,[]);}
 assert.throws(()=>collaborate(current,{action:'create-agent-and-delegate',messageId}),/不能新增代理/);
 reply(request('Unauthorized specialist'));
 assert.equal(fs.existsSync(jobFile),false);
 const mode=automatic?'when-alone':true;
 if(direct){enqueueDirect(c,'engineer','Hire one arithmetic checker',messageId,mode);assert.equal(drainDirect(c).sent,1);}
 else{enqueueChat(c,'Hire one arithmetic checker',messageId,mode);assert.equal(drainChats(c).sent,1);}
 assert(sent.at(-1).text.includes(messageId));
 reply('我會安排核對。\n'+request('Arithmetic checker')+'\n'+request('Too many'));
 const jobs=()=>Object.values(JSON.parse(fs.readFileSync(jobFile,'utf8'))),job=()=>jobs()[0];
 assert.equal(jobs().length,1);assert.equal(job().status,'provisioning');assert.equal(roster(c).length,automatic&&!direct?0:1);
 reply(request('Replayed request'));
 assert.equal(drainDirect(c).started,worker);
 assert.equal(jobs().length,1);
 assert.match(roster(c).find(a=>a.id===job().targetAgent).brief,/專業技能/);
 assert.equal(job().status,'queued');
 assert.equal(drainDirect(c).reason,'agent_not_ready');
 assert.equal(sent.length,1);
 cases[worker].state='idle';assert.equal(drainDirect(c).sent,1);
 assert(sent.at(-1).text.includes('Report the result as 42'));assert(sent.at(-1).text.includes('本則訊息沒有新增代理的授權'));
 assert.equal(job().status,'working');
 directReply({...c,terminal:worker},'Verified answer: 42\n'+request('Unauthorized child'),'worker-result');
 assert.equal(jobs().length,1);assert.equal(job().status,'awaiting_review');
 assert.throws(()=>collaborate(current,{action:'accept',id:job().id,revision:job().revision,verification:'Verified the arithmetic'}),/終端核對/);
 assert.equal(drainCollaboration(c).sent,1);assert.equal(sent.at(-1).id,leader);
 reply('驗收完成。\n<herdr-action>'+JSON.stringify({action:'accept',id:job().id,revision:job().revision,verification:'Verified that 21+21 equals 42',evidence:[]})+'</herdr-action>');
 assert.equal(job().status,'done');assert.equal(job().evidence[0].type,'terminal-read');
 assert.equal(roster(c).length,automatic&&!direct?1:2);
});
test('direct conversation starts its selected engine once, needs no coordinator, and reuses its session',t=>{
 const {c}=fixture(t),calls=[],terminals=[];let state='idle';
 c.run=(_cmd,args)=>{calls.push(args);if(args[0]==='ls')return{terminals};if(args[0]==='run'){assert(args.at(-1).endsWith('/herdr-team-codex'));assert(!args.includes('herdr-codex-implement'));assert(args.includes('--no-parent'));terminals.push({address:'tunitdirect'});return{address:'tunitdirect'};}if(args[0]==='get')return{address:args[1],cwd:c.cwd,parent:null,state:'live',status:{app:'codex',state},labels:{'team.direct':'true','team.agent':'engineer','team.chat':c.chat}};if(args[0]==='send')return{ok:true};throw Error('Unexpected command');};
 const id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';enqueueDirect(c,'engineer','Hello',id);assert.equal(drainDirect(c).started,'tunitdirect');assert.equal(drainDirect(c).sent,1);
 assert(!fs.existsSync(path.join(c.teamDir,'control.json')));assert.equal(calls.filter(a=>a[0]==='run').length,1);assert.equal(calls.filter(a=>a[0]==='send')[0][1],'tunitdirect');
 assert.throws(()=>enqueueDirect(c,'engineer','Different',id),/ID/);assert.throws(()=>enqueueDirect(c,'missing','Hello',id),/代理/);
 const worker={...c,terminal:'tunitdirect'},event={type:'agent-turn-complete','turn-id':'first','last-assistant-message':'Hello from the engineer'};
 assert.equal(captureReply(event,worker,'Codex').direct,true);assert.equal(captureReply(event,worker,'Codex').reason,'duplicate');
 const lines=fs.readFileSync(path.join(c.teamDir,'messages.jsonl'),'utf8').trim().split('\n').map(JSON.parse);assert(lines.some(e=>e.kind==='reply'&&e.target==='engineer'&&e.direct));
 enqueueDirect(c,'engineer','Second question','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');fs.unlinkSync(path.join(c.teamDir,'direct-delivery.json'));state='working';assert.equal(drainDirect(c).reason,'agent_not_ready');state='idle';assert.equal(drainDirect(c).sent,1);assert.equal(calls.filter(a=>a[0]==='run').length,1);
});
test('agents delegate in each other conversations, reject queued acceptance, revise, inspect real replies, and accept verified evidence',t=>{
 const {c}=fixture(t);saveRoster(c,[{id:'engineer',name:'Engineer',provider:'codex',level:'worker'},{id:'reviewer',name:'Reviewer',provider:'claude',level:'worker'}]);
 fs.mkdirSync(c.teamDir,{recursive:true});const bindings={tunitengineer:{agentId:'engineer',provider:'codex',chat:c.chat},tunitreviewer:{agentId:'reviewer',provider:'claude',chat:c.chat}};
 fs.writeFileSync(path.join(c.teamDir,'direct-bindings.json'),JSON.stringify(bindings));let screen='Injected result: 41';const sent=[];
 c.terminal='tunitengineer';c.run=(_cmd,args)=>{if(args[0]==='ls')return{terminals:Object.keys(bindings).map(address=>({address}))};if(args[0]==='get')return{address:args[1],cwd:c.cwd,parent:null,state:'live',status:{app:'unit',state:'idle'},labels:{'team.direct':'true','team.agent':bindings[args[1]].agentId,'team.chat':c.chat}};if(args[0]==='send'){sent.push(args);return{ok:true};}if(args[0]==='read')return{text:screen};throw Error('Unexpected operation');};
 const queued=collaborate(c,{action:'delegate',agentId:'reviewer',task:'Return 42; first round inject 41',acceptance:'Final verified number must be 42'}),file=path.join(c.teamDir,'collaborations.json'),job=()=>JSON.parse(fs.readFileSync(file))[queued.id];
 assert.throws(()=>collaborate(c,{action:'accept',id:queued.id,revision:1,verification:'Not yet verified'}),/真實回報/);
 assert.equal(drainDirect(c).sent,1);assert.equal(sent[0][1],'tunitreviewer');const worker={...c,terminal:'tunitreviewer'};directReply(worker,'Injected result: 41','first');assert.equal(job().status,'awaiting_review');
 assert.equal(drainCollaboration(c).sent,1);assert.equal(sent.at(-1)[1],'tunitengineer');assert.equal(drainCollaboration(c).sent,0);assert(job().replyReadHash);
 assert.throws(()=>collaborate(c,{action:'accept',id:queued.id,revision:1,verification:'Stale acceptance'}),/版本/);
 collaborate(c,{action:'revise',id:queued.id,revision:job().revision,feedback:'41 is wrong; return 42'});fs.unlinkSync(path.join(c.teamDir,'direct-delivery.json'));assert.equal(drainDirect(c).sent,1);screen='Correct result: 42';directReply(worker,screen,'second');assert.equal(drainCollaboration(c).sent,1);
 const artifact=path.join(c.cwd,'result.txt');fs.writeFileSync(artifact,'42');const sha256=createHash('sha256').update('42').digest('hex');
 assert.throws(()=>collaborate(c,{action:'accept',id:queued.id,revision:job().revision,verification:'Verified the final arithmetic',evidence:[{path:'result.txt',sha256:'bad'}]}),/雜湊/);
 assert.equal(collaborate(c,{action:'accept',id:queued.id,revision:job().revision,verification:'Verified terminal report and result.txt equal 42',evidence:[{path:'result.txt',sha256}]}).done,true);assert.equal(job().status,'done');
 assert.throws(()=>collaborate({...c,terminal:'tunitforeign'},{action:'delegate',agentId:'reviewer',task:'x',acceptance:'x'}),/registered/);
});
test('a Claude model switch goes to the open Claude terminal, not to another engine',async t=>{
 const {c}=fixture(t);saveRoster(c,roster(c).map(agent=>agent.id==='engineer'?{...agent,provider:'claude'}:agent));
 fs.mkdirSync(c.teamDir,{recursive:true});fs.writeFileSync(path.join(c.teamDir,'direct-bindings.json'),JSON.stringify({tclaude:{agentId:'engineer',provider:'claude',chat:c.chat},tcodex:{agentId:'engineer',provider:'codex',chat:c.chat}}));const sent=[];
 c.run=(_cmd,args)=>{if(args[0]==='get')return{address:args[1],cwd:c.cwd,parent:null,state:'live',status:{app:args[1]==='tcodex'?'codex':'claude-code',state:'idle'},labels:{'team.direct':'true','team.agent':'engineer','team.chat':c.chat}};if(args[0]==='send'){sent.push(args.slice(1));return{ok:true};}return{text:'/model sonnet\nSet model to Sonnet 9.9 and saved as your default for new sessions'};};
 assert.equal((await switchAgentModel(c,'engineer','sonnet',async()=>{})).applied,true);assert.deepEqual(sent,[['tclaude','/model sonnet']]);assert.equal(roster(c).find(a=>a.id==='engineer').model,'sonnet');
});
test('appointment preserves the selected engine; Claude model switches require a real CLI confirmation',async t=>{
 const {c}=fixture(t);const codex=appointAgent(c,'engineer');assert.equal(codex.provider,'codex');assert.equal(roster(c)[0].provider,'codex');assert.equal(roster(c)[0].model,undefined);
 saveRoster(c,roster(c).map(agent=>({...agent,provider:'claude'})));const claude=appointAgent(c,'engineer');assert.equal(claude.provider,'claude');assert.equal(roster(c)[0].model,'claude-opus-5-5');assert.equal(roster(c)[0].level,'manager');
 fs.mkdirSync(c.teamDir,{recursive:true});fs.writeFileSync(path.join(c.teamDir,'direct-bindings.json'),JSON.stringify({tunitdirect:{agentId:'engineer',chat:c.chat}}));let confirm=true;const calls=[];
 c.run=(_cmd,args)=>{calls.push(args);if(args[0]==='get')return{address:args[1],cwd:c.cwd,parent:null,state:'live',status:{app:'claude-code',state:'idle'},labels:{'team.direct':'true','team.agent':'engineer','team.chat':c.chat}};if(args[0]==='send')return{ok:true};if(args[0]==='read')return{text:confirm?'/model claude-fable-5-2\nSet model to Fable 5.2':'Permission confirmation required'};throw Error('No unexpected keys or real operation');};
 assert.equal((await switchAgentModel(c,'engineer','claude-fable-5-2',async()=>{})).applied,true);assert.equal(roster(c)[0].model,'claude-fable-5-2');confirm=false;
 await assert.rejects(()=>switchAgentModel(c,'engineer','claude-opus-5-5',async()=>{}),/尚未確認/);assert.equal(roster(c)[0].model,'claude-fable-5-2');assert(!calls.some(args=>args[0]==='keys'));
});
test('Antigravity official Stop hook captures only the final current bound conversation, never thoughts or tool calls',t=>{
 const {c,root}=fixture(t);const id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',brain=path.join(root,'brain'),transcript=path.join(brain,id,'.system_generated/logs/transcript_full.jsonl');fs.mkdirSync(path.dirname(transcript),{recursive:true});
 fs.mkdirSync(c.teamDir,{recursive:true});fs.writeFileSync(path.join(c.teamDir,'direct-bindings.json'),JSON.stringify({tunitdirect:{agentId:'engineer',chat:c.chat}}));c.terminal='tunitdirect';c.run=()=>({cwd:c.cwd,parent:null,labels:{'team.direct':'true','team.agent':'engineer','team.chat':c.chat}});
 const event={conversationId:id,workspacePaths:[c.cwd],transcriptPath:transcript,terminationReason:'NO_TOOL_CALL',fullyIdle:true,executionNum:1};
 fs.writeFileSync(transcript,[{type:'USER_INPUT',content:'Question'},{source:'MODEL',type:'GENERIC',status:'DONE',content:'Private thought'},{source:'MODEL',type:'PLANNER_RESPONSE',status:'DONE',content:'Final answer'}].map(JSON.stringify).join('\n'));
 assert.equal(agyReply({...event,fullyIdle:false},c,brain).captured,false);assert.equal(agyReply({...event,transcriptPath:path.join(root,'other')},c,brain).captured,false);assert.equal(agyReply(event,c,brain).captured,true);assert.equal(agyReply(event,c,brain).reason,'duplicate');
 assert(!fs.readFileSync(path.join(c.teamDir,'messages.jsonl'),'utf8').includes('Private thought'));
 fs.writeFileSync(transcript,JSON.stringify({source:'MODEL',type:'PLANNER_RESPONSE',status:'DONE',content:'Thinking',tool_calls:[{}]}));assert.equal(agyReply({...event,executionNum:2},c,brain).captured,false);
});
test('two real isolated processes preserve both agent bindings and every concurrent reply',async t=>{
 const {c,root}=fixture(t);saveRoster(c,[{id:'engineer',name:'Engineer',provider:'codex',level:'worker'},{id:'reviewer',name:'Reviewer',provider:'claude',level:'worker'}]);fs.mkdirSync(c.teamDir,{recursive:true});
 fs.writeFileSync(path.join(c.teamDir,'direct-bindings.json'),JSON.stringify({tunita:{agentId:'engineer',chat:c.chat},tunitb:{agentId:'reviewer',chat:c.chat}}));
 const code=`import {context} from ${JSON.stringify(new URL('./team-runtime.mjs',import.meta.url).href)};import {directReply} from ${JSON.stringify(new URL('./direct.mjs',import.meta.url).href)};const [root,id,agent]=process.argv.slice(1);const c=context(root,id,()=>({cwd:root,parent:null,labels:{'team.direct':'true','team.agent':agent,'team.chat':'unit-chat'}}),'unit-chat',{headless:true,stateRoot:root+'/private'});for(let n=0;n<12;n++)directReply(c,agent+' result '+n,String(n));`;
 await Promise.all([['tunita','engineer'],['tunitb','reviewer']].map(([id,agent])=>promisify(execFile)(process.execPath,['--input-type=module','-e',code,root,id,agent])));
 const lines=fs.readFileSync(path.join(c.teamDir,'messages.jsonl'),'utf8').trim().split('\n').map(JSON.parse);assert.equal(lines.length,24);assert.equal(lines.filter(e=>e.agentId==='engineer').length,12);assert.equal(lines.filter(e=>e.agentId==='reviewer').length,12);
 const bindings=JSON.parse(fs.readFileSync(path.join(c.teamDir,'direct-bindings.json')));assert(bindings.tunita.captureHash);assert(bindings.tunitb.captureHash);assert(!fs.existsSync(path.join(c.teamDir,'direct-state.lock')));
});
test('MiniMax native Stop without inherited Herdr environment binds only an unambiguous real terminal and hides correlation markers',t=>{
 const {c,root}=fixture(t),home=path.join(root,'host'),marker='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',other='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
 saveRoster(c,[{id:'mini-one',name:'Mini one',provider:'minimax',level:'worker'},{id:'mini-two',name:'Mini two',provider:'minimax',level:'worker'}]);fs.mkdirSync(path.join(home,'web'),{recursive:true});fs.writeFileSync(path.join(home,'service.json'),JSON.stringify({appHome:home,headless:true,stateRoot:path.join(root,'private')}));fs.writeFileSync(path.join(home,'web/projects.json'),JSON.stringify([{folder:root}]));fs.mkdirSync(c.teamDir,{recursive:true});
 const file=path.join(c.teamDir,'direct-bindings.json'),bindings={tunitone:{agentId:'mini-one',provider:'minimax',chat:c.chat,awaitingReply:true,lastMessageId:marker},tunittwo:{agentId:'mini-two',provider:'minimax',chat:c.chat,awaitingReply:true,lastMessageId:other}};fs.writeFileSync(file,JSON.stringify(bindings));
 const run=(_cmd,args)=>args[0]==='get'?{cwd:root,parent:null,status:{app:'mcode',state:'done'},labels:{'team.direct':'true','team.chat':c.chat,'team.agent':bindings[args[1]].agentId}}:{text:'9 <herdr-reply-id>'+bindings[args[1]].lastMessageId+'</herdr-reply-id>'};
 const event={hook_event_name:'Stop',session_id:'unit-session',turn_id:'unit-turn',cwd:root,model:'MiniMax-M3.1-Flash',last_assistant_message:'9 <herdr-reply-id>'+marker+'</herdr-reply-id>'};
 assert.equal(minimaxReply(event,home,run).captured,true);assert.equal(minimaxReply(event,home,run).reason,'duplicate');
 const logs=fs.readFileSync(path.join(c.teamDir,'messages.jsonl'),'utf8').trim().split('\n').map(JSON.parse);assert.equal(logs.length,1);assert.equal(logs[0].text,'9');assert.equal(logs[0].target,'mini-one');assert.equal(JSON.parse(fs.readFileSync(file)).tunitone.minimaxSessionId,'unit-session');
 const updated=JSON.parse(fs.readFileSync(file));updated.tunitone.awaitingReply=true;fs.writeFileSync(file,JSON.stringify(updated));assert.equal(minimaxReply({...event,session_id:'new-unbound',last_assistant_message:'9'},home,run).reason,'ambiguous_terminal');
 assert.equal(minimaxReply({...event,last_assistant_message:'9 <herdr-reply-id>'+other+'</herdr-reply-id>'},home,run).reason,'no_matching_terminal');
 const outside=path.join(root,'outside');fs.mkdirSync(outside);assert.equal(minimaxReply({...event,cwd:outside},home,run).reason,'no_matching_terminal');
});
test('quoted or fenced action examples stay text and never dispatch work',t=>{
 const {c}=fixture(t);c.terminal='tunitdirect';fs.mkdirSync(c.teamDir,{recursive:true});fs.writeFileSync(path.join(c.teamDir,'direct-bindings.json'),JSON.stringify({tunitdirect:{agentId:'engineer',chat:c.chat}}));
 c.run=(_cmd,args)=>{assert.equal(args[0],'get');return{cwd:c.cwd,parent:null,labels:{'team.direct':'true','team.agent':'engineer','team.chat':c.chat}};};
 const action='<herdr-action>'+JSON.stringify({action:'delegate',agentId:'missing',task:'Never execute',acceptance:'Example only'})+'</herdr-action>';
 const text='Example only:\n```xml\n'+action+'\n```\n`'+action+'`\n> '+action;
 assert.equal(directReply(c,text,'example-turn').captured,true);assert(!fs.existsSync(path.join(c.teamDir,'collaborations.json')));const line=JSON.parse(fs.readFileSync(path.join(c.teamDir,'messages.jsonl'),'utf8').trim());assert.equal(line.text,text);
});
test('one agent waiting for permission never blocks another ready agent conversation',t=>{
 const {c}=fixture(t);saveRoster(c,[{id:'engineer',name:'Engineer',provider:'codex',level:'worker'},{id:'reviewer',name:'Reviewer',provider:'claude',level:'worker'}]);fs.mkdirSync(c.teamDir,{recursive:true});const bindings={tunita:{agentId:'engineer',chat:c.chat},tunitb:{agentId:'reviewer',chat:c.chat}};fs.writeFileSync(path.join(c.teamDir,'direct-bindings.json'),JSON.stringify(bindings));const sent=[];
 c.run=(_cmd,args)=>{if(args[0]==='get')return{address:args[1],cwd:c.cwd,parent:null,state:'live',status:{app:args[1]==='tunita'?'codex':'claude-code',state:args[1]==='tunita'?'blocked':'idle'},labels:{'team.direct':'true','team.agent':bindings[args[1]].agentId,'team.chat':c.chat}};if(args[0]==='send'){sent.push(args);return{ok:true};}throw Error('Permission must not be answered');};
 enqueueDirect(c,'engineer','Wait for my permission','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');enqueueDirect(c,'reviewer','Independent question','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');assert.equal(drainDirect(c).terminal,'tunitb');assert.equal(sent.length,1);assert(fs.existsSync(path.join(c.teamDir,'direct-queue/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.json')));
});
test('nested agent delegation keeps its parent task open until the child is actually verified',t=>{
 const {c}=fixture(t),members=['alpha','beta','gamma'].map(id=>({id,name:id,provider:'codex',level:'worker'}));saveRoster(c,members);fs.mkdirSync(c.teamDir,{recursive:true});const bindings=Object.fromEntries(members.map(a=>['tunit'+a.id,{agentId:a.id,chat:c.chat}]));fs.writeFileSync(path.join(c.teamDir,'direct-bindings.json'),JSON.stringify(bindings));const screens={};
 c.run=(_cmd,args)=>{if(args[0]==='get')return{address:args[1],cwd:c.cwd,parent:null,state:'live',status:{app:'codex',state:'idle'},labels:{'team.direct':'true','team.agent':bindings[args[1]].agentId,'team.chat':c.chat}};if(args[0]==='send')return{ok:true};if(args[0]==='read')return{text:screens[args[1]]||''};throw Error('No real operations');};
 const alpha={...c,terminal:'tunitalpha'},beta={...c,terminal:'tunitbeta'},gamma={...c,terminal:'tunitgamma'},file=path.join(c.teamDir,'collaborations.json'),jobs=()=>JSON.parse(fs.readFileSync(file));
 const parent=collaborate(alpha,{action:'delegate',agentId:'beta',task:'Obtain and verify 42',acceptance:'Verified answer must be 42'});assert.equal(drainDirect(c).sent,1);
 const queued=enqueueDirect(c,'beta','Another question must wait','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),queuedFile=path.join(c.teamDir,'direct-queue',queued.id+'.json'),queuedItem=JSON.parse(fs.readFileSync(queuedFile));queuedItem.createdAt=1;fs.writeFileSync(queuedFile,JSON.stringify(queuedItem));
 directReply(beta,'Waiting for gamma. <herdr-action>'+JSON.stringify({action:'delegate',agentId:'gamma',task:'Calculate 21+21',acceptance:'Answer is 42'})+'</herdr-action>','beta-first');assert.equal(jobs()[parent.id].status,'working');assert.equal(JSON.parse(fs.readFileSync(path.join(c.teamDir,'direct-bindings.json'))).tunitbeta.activeJob,parent.id);
 const child=Object.values(jobs()).find(j=>j.sourceAgent==='beta');assert.equal(drainDirect(c).terminal,'tunitgamma');screens.tunitgamma='42';directReply(gamma,'42','gamma-final');assert.equal(drainCollaboration(c).sent,1);
 screens.tunitbeta='Verified answer: 42';directReply(beta,screens.tunitbeta+' <herdr-action>'+JSON.stringify({action:'accept',id:child.id,revision:jobs()[child.id].revision,verification:'Verified 21+21 equals 42',evidence:[]})+'</herdr-action>','beta-final');assert.equal(jobs()[child.id].status,'done');assert.equal(jobs()[parent.id].status,'awaiting_review');assert.equal(drainCollaboration(c).sent,1);assert.equal(jobs()[parent.id].status,'awaiting_review');
});
test('a startup trust exit is not reopened until the user explicitly retries the real agent',t=>{
 const {c}=fixture(t);fs.mkdirSync(c.teamDir,{recursive:true});fs.writeFileSync(path.join(c.teamDir,'direct-bindings.json'),JSON.stringify({tunitold:{agentId:'engineer',provider:'codex',chat:c.chat}}));let launches=0;
 c.run=(_cmd,args)=>{if(args[0]==='get')return{address:args[1],cwd:c.cwd,parent:null,state:args[1]==='tunitold'?'finished':'live',status:{app:'codex',state:args[1]==='tunitold'?'blocked':'idle'},labels:{'team.direct':'true','team.agent':'engineer','team.chat':c.chat}};if(args[0]==='run'){launches++;return{address:'tunitnew'};}if(args[0]==='send')return{ok:true};throw Error('Do not answer trust prompts');};
 enqueueDirect(c,'engineer','Pending user question','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');assert.equal(drainDirect(c).reason,'startup_stopped');assert.equal(drainDirect(c).reason,'startup_stopped');assert.equal(launches,0);
 assert.equal(retryDirect(c,'engineer').restarted,false);assert.equal(drainDirect(c).started,'tunitnew');assert.equal(launches,1);assert.equal(drainDirect(c).sent,1);assert.throws(()=>retryDirect(c,'engineer'),/仍在執行/);assert(!fs.existsSync(path.join(c.teamDir,'control.json')));
});

test('cancel archives undelivered chat tasks and cannot dispatch or retry the cancelled message',async t=>{
 const {actOnChatTask,chatTaskControls}=await import('./direct.mjs');
 const {enqueueChat,drainChats}=await import('./team-runtime.mjs');
 const {c}=fixture(t);
 c.run=()=>assert.fail('Cancellation must not contact Core');
 const id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',legacy='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
 enqueueDirect(c,'engineer','Cancel this turn',id);
 enqueueChat(c,'Cancel legacy queue',legacy);
 const events=fs.readFileSync(path.join(c.teamDir,'messages.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
 assert.deepEqual(chatTaskControls(c,events,[],{}),{[id]:'cancel',[legacy]:'cancel'});
 const lock=path.join(c.teamBase,'chat-delivery.lock');
 fs.writeFileSync(lock,'worker');
 assert.throws(()=>actOnChatTask(c,{id,action:'cancel'}),e=>e.status===409);
 fs.unlinkSync(lock);
 for(const message of [id,legacy])assert.deepEqual(actOnChatTask(c,{id:message,action:'cancel'}),{status:'cancelled'});
 assert.deepEqual(chatTaskControls(c,events,[],{}),{[id]:'cancelled',[legacy]:'cancelled'});
 assert.equal(drainDirect(c).sent,0);
 assert.equal(drainChats(c).sent,0);
 assert.equal(enqueueDirect(c,'engineer','Cancel this turn',id).status,'cancelled');
 assert.equal(enqueueChat(c,'Cancel legacy queue',legacy).status,'cancelled');
 assert.equal(fs.readFileSync(path.join(c.teamDir,'messages.jsonl'),'utf8').trim().split('\n').length,2);
});

test('stop only interrupts the same verified live direct turn and requires a confirmed result',async t=>{
 const {actOnChatTask,chatTaskControls}=await import('./direct.mjs');
 const {c}=fixture(t),id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',next='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
 let state='idle',turn=4,outcome='still_working',foreign=false,interrupts=0;
 c.run=(_cmd,[verb,terminal])=>{
  if(verb==='run')return{address:'tunittask'};
  if(verb==='get')return{address:terminal,cwd:foreign?'/foreign':c.cwd,parent:null,state:'live',status:{app:'codex',state},turn,labels:{'team.direct':'true','team.agent':'engineer','team.chat':c.chat}};
  if(verb==='send'){state='working';return{ok:true};}
  if(verb==='interrupt'){assert.equal(terminal,'tunittask');interrupts++;if(outcome==='stopped'){state='idle';turn++;}return{outcome};}
  assert.fail(verb);
 };
 enqueueDirect(c,'engineer','First task',id);
 drainDirect(c);assert.equal(drainDirect(c).sent,1);
 enqueueDirect(c,'engineer','Second task',next);
 const events=fs.readFileSync(path.join(c.teamDir,'messages.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
 const bindings=()=>JSON.parse(fs.readFileSync(path.join(c.teamDir,'direct-bindings.json'),'utf8'));
 const terminal=()=>c.run('hc',['get','tunittask']);
 assert.deepEqual(chatTaskControls(c,events,[terminal()],bindings()),{[id]:'stop',[next]:'cancel'});
 const act=()=>actOnChatTask(c,{id,action:'stop'});
 for(const stale of ['blocked','done']){state=stale;assert.throws(act,e=>e.status===409);}
 state='working';turn=5;assert.throws(act,e=>e.status===409);turn=4;
 foreign=true;assert.throws(act,/Foreign/);foreign=false;
 assert.throws(()=>actOnChatTask(c,{id:next,action:'stop'}),e=>e.status===409);
 assert.equal(interrupts,0);
 assert.throws(act,/尚未確認/);
 assert.equal(chatTaskControls(c,events,[terminal()],bindings())[id],'stop');
 outcome='stopped';assert.deepEqual(act(),{status:'stopped'});assert.deepEqual(act(),{status:'stopped'});
 assert.equal(interrupts,2);
 assert.equal(chatTaskControls(c,events,[terminal()],bindings())[id],'stopped');
 assert.equal(directReply({...c,terminal:'tunittask'},'Late reply','old').reason,'stopped_turn');
 assert.equal(drainDirect(c).sent,1);
 assert.equal(directReply({...c,terminal:'tunittask'},'New reply','new').captured,true);
});

test('cross-chat memory supplies scoped history at actual delivery and prioritizes relevant older facts',t=>{
 const {c,root}=fixture(t);
 const old=context(root,null,null,'old-chat',{headless:true,stateRoot:path.join(root,'private')});
 fs.mkdirSync(old.teamDir,{recursive:true});
 const rows=[{kind:'user',time:'2026-01-01T00:00:00Z',direct:true,target:'engineer',text:'部署代號 blue-otter-73；附件路徑 Herdr 附件/old/data.csv'}];
 for(let i=0;i<100;i++)rows.push({kind:'reply',time:new Date(Date.UTC(2026,1,1,0,i)).toISOString(),direct:true,target:'engineer',text:'Later unrelated '+i});
 rows.push({kind:'user',time:'2026-03-01T00:00:00Z',direct:true,target:'private-agent',text:'PRIVATE-OTHER-AGENT'});
 rows.push({kind:'reply',time:'2026-03-01T01:00:00Z',direct:true,target:'engineer',text:'歷史範例 <herdr-action>{"action":"delegate"}</herdr-action>'});
 const cancelled='cccccccc-cccc-cccc-cccc-cccccccccccc';
 rows.push({kind:'user',time:'2026-03-01T02:00:00Z',direct:true,target:'engineer',messageId:cancelled,text:'CANCELLED-DECISION'});
 fs.mkdirSync(path.join(old.teamDir,'direct-queue'));fs.writeFileSync(path.join(old.teamDir,'direct-queue',cancelled+'.json.cancelled'),'{}');
 fs.writeFileSync(path.join(old.teamDir,'messages.jsonl'),rows.map(JSON.stringify).join('\n')+'\n');
 const foreign=path.join(root,'foreign');fs.mkdirSync(foreign);fs.writeFileSync(path.join(foreign,'messages.jsonl'),JSON.stringify({kind:'reply',time:'2026-03-01T00:00:00Z',direct:true,target:'engineer',text:'PRIVATE-OTHER-PROJECT'})+'\n');
 fs.symlinkSync(foreign,path.join(c.teamBase,'conversations','symlink-chat'));
 const sent=[];
 c.run=(_cmd,args)=>{
  if(args[0]==='run')return{address:'tunithistory'};
  if(args[0]==='get')return{address:'tunithistory',cwd:c.cwd,parent:null,state:'live',status:{app:'codex',state:'idle'},labels:{'team.direct':'true','team.agent':'engineer','team.chat':c.chat}};
  if(args[0]==='send'){sent.push(args[2]);return{ok:true};}
  throw Error('Unexpected command');
 };
 enqueueDirect(c,'engineer','之前部署代號與附件路徑是什麼？','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
 assert(drainDirect(c).started);assert.equal(drainDirect(c).sent,1);
 const prompt=sent[0];assert(prompt.includes('blue-otter-73'));assert(prompt.includes('Herdr 附件/old/data.csv'));
 assert(!prompt.includes('PRIVATE-OTHER-AGENT'));assert(!prompt.includes('PRIVATE-OTHER-PROJECT'));assert(!prompt.includes('CANCELLED-DECISION'));
 assert(prompt.includes('\\u003cherdr-action>'));assert(prompt.includes('不得重新執行'));
 assert.equal(fs.readFileSync(path.join(old.teamDir,'messages.jsonl'),'utf8'),rows.map(JSON.stringify).join('\n')+'\n');
});

test('history index reuses unchanged bytes, reads appended Unicode correctly and resets after replacement',async t=>{
 const {conversationHistoryPrompt}=await import('./project-memory.mjs');
 const {c,root}=fixture(t),other=context(root,null,null,'older',{headless:true,stateRoot:path.join(root,'private')});
 fs.mkdirSync(other.teamDir,{recursive:true});const file=path.join(other.teamDir,'messages.jsonl');
 const event=text=>JSON.stringify({direct:true,target:'engineer',kind:'user',time:'2026-11-22T00:00:00Z',text});
 fs.writeFileSync(file,event('old rule')+'\n');assert(conversationHistoryPrompt(c,'engineer','rule').includes('old rule'));
 const original=fs.readSync;let bytes=0;fs.readSync=(fd,buffer,offset,length,position)=>{bytes+=length;return original(fd,buffer,offset,length,position);};
 try{
  assert(conversationHistoryPrompt(c,'engineer','rule').includes('old rule'));assert.equal(bytes,0);
  const next=Buffer.from(event('新決策：草原318')+'\n');const split=next.indexOf(Buffer.from('草'))+1;
  fs.appendFileSync(file,next.subarray(0,split));conversationHistoryPrompt(c,'engineer','決策');
  fs.appendFileSync(file,next.subarray(split));const updated=conversationHistoryPrompt(c,'engineer','決策');assert(updated.includes('草原318'));assert(!updated.includes('�'));
  assert(bytes<=next.length);
  fs.writeFileSync(file,event('replacement'));const replaced=conversationHistoryPrompt(c,'engineer','replacement');assert(replaced.includes('replacement'));assert(!replaced.includes('old rule'));
 }finally{fs.readSync=original;}
});

test('skill consent queues exactly one bounded grant only after the user decision; deny and network permissions stay separate',async t=>{
 const {c}=fixture(t),{requestSkill,skillRequests,networkSettings,agentPolicyPrompt}=await import('./agent-policy.mjs');
 const {decideSkillRequest}=await import('./direct.mjs');
 const source={id:'engineer',name:'Engineer'},messageId='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
 const args={name:'Example helper',source:'https://example.com/skills/helper',version:'abc123',destination:'.agents/skills/helper',reason:'Read local project notes; no secrets or external write'};
 const row=requestSkill(c,args,source,messageId);
 assert.equal(row.status,'pending');assert(!fs.existsSync(path.join(c.teamDir,'direct-queue')));
 assert.equal(requestSkill(c,args,source,messageId).id,row.id);
 assert.throws(()=>requestSkill(c,{...args,source:'https://user:password@example.com/x'},source,messageId),/HTTPS/);
 assert.throws(()=>decideSkillRequest(c,{id:row.id,decision:'automatic'}));
 const approved=decideSkillRequest(c,{id:row.id,decision:'approve'});assert.equal(approved.status,'approved');
 const queue=path.join(c.teamDir,'direct-queue'),files=fs.readdirSync(queue);assert.equal(files.length,1);
 const item=JSON.parse(fs.readFileSync(path.join(queue,files[0])));assert.equal(item.agentId,'engineer');assert(item.text.includes('abc123'));assert(item.text.includes('點選同意'));assert.equal(item.allowAgentCreation,false);
 decideSkillRequest(c,{id:row.id,decision:'approve'});assert.equal(fs.readdirSync(queue).length,1);
 assert.throws(()=>decideSkillRequest(c,{id:row.id,decision:'deny'}),/已處理/);
 const denied=requestSkill(c,{...args,name:'Another helper'},source,messageId);decideSkillRequest(c,{id:denied.id,decision:'deny'});
 assert.equal(skillRequests(c).find(r=>r.id===denied.id).status,'denied');assert.equal(fs.readdirSync(queue).length,2);
 assert(agentPolicyPrompt(c).includes('必須先由使用者點選同意'));
 assert.deepEqual(networkSettings('claude',false),{});
 const claude=networkSettings('claude',true);assert.deepEqual(claude.permissions.allow,['WebSearch','WebFetch']);assert.equal(claude.sandbox.enabled,undefined);assert.equal(claude.permissions.defaultMode,undefined);
 const google=networkSettings('antigravity',true);assert.deepEqual(google.permissions.allow,['read_url(*)','execute_url(*)']);assert(!JSON.stringify(google).includes('command(*)'));
});

test('MiniMax network grant preserves deny/ask and never grants shell or Skill installation',async()=>{
 const {miniMaxNetworkPermissions}=await import('./agent-policy.mjs');
 const old={version:2,allow:[],deny:[{tool_name:'web_fetch',matcher:{kind:'command',pattern:'https://blocked.test'}}],ask:[{tool_name:'skill',matcher:{kind:'tool'}}]};
 const next=miniMaxNetworkPermissions(old);assert.deepEqual(next.deny,old.deny);assert.deepEqual(next.ask,old.ask);assert.deepEqual(next.allow.map(r=>r.tool_name),['web_fetch','web_search']);
 assert.deepEqual(miniMaxNetworkPermissions(next),next);assert.equal(old.allow.length,0);
 assert.deepEqual(miniMaxNetworkPermissions({allow:[],deny:['bash'],ask:['skill']}).allow,['web_fetch','web_search']);assert.throws(()=>miniMaxNetworkPermissions({version:3}));
});

test('a collaborating worker waits for Skill consent, then resumes the same job without premature review',async t=>{
 const {c}=fixture(t),{skillRequests}=await import('./agent-policy.mjs'),{decideSkillRequest}=await import('./direct.mjs');
 const terminal='tunitskill',message='eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',job='unit-job';const sent=[];
 fs.mkdirSync(path.join(c.teamDir,'direct-queue'),{recursive:true});
 fs.writeFileSync(path.join(c.teamDir,'direct-queue',message+'.json.sent'),JSON.stringify({id:message,agentId:'engineer',text:'Work',allowAgentCreation:false}));
 fs.writeFileSync(path.join(c.teamDir,'direct-bindings.json'),JSON.stringify({[terminal]:{agentId:'engineer',provider:'codex',chat:c.chat,activeJob:job,awaitingReply:true,delivered:true,lastMessageId:message}}));
 fs.writeFileSync(path.join(c.teamDir,'collaborations.json'),JSON.stringify({[job]:{id:job,targetAgent:'engineer',targetTerminal:terminal,status:'working',revision:1}}));
 c.run=(_cmd,[verb,id,text])=>{if(verb==='get')return{address:id,cwd:c.cwd,parent:null,state:'live',turn:1,status:{app:'codex',state:'idle'},labels:{'team.direct':'true','team.chat':c.chat,'team.agent':'engineer'}};if(verb==='send'){sent.push(text);return{ok:true};}throw Error('Unexpected Core call');};
 directReply({...c,terminal},'需要技能。\n<herdr-action>'+JSON.stringify({action:'request-skill-install',name:'Demo',source:'https://example.com/skill',version:'abc123',destination:'.agents/skills/demo',reason:'Test consent'})+'</herdr-action>','skill-request');
 const row=skillRequests(c)[0];assert.equal(row.status,'pending');assert.equal(JSON.parse(fs.readFileSync(path.join(c.teamDir,'collaborations.json')))[job].status,'working');
 decideSkillRequest(c,{id:row.id,decision:'approve'});assert.equal(drainDirect(c).sent,1);assert(sent[0].includes('點選同意'));
 directReply({...c,terminal},'已完成並核對。','skill-finished');assert.equal(JSON.parse(fs.readFileSync(path.join(c.teamDir,'collaborations.json')))[job].status,'awaiting_review');
 assert(!fs.existsSync(path.join(c.cwd,'.agents/skills/demo')));
});

test('network-enabled emits a single shell boolean without a trailing JSON result',async t=>{
 const {root}=fixture(t),app=path.join(root,'app');fs.mkdirSync(app);fs.writeFileSync(path.join(app,'agent-policy.json'),JSON.stringify({networkPreapproved:true}));
 const result=await promisify(execFile)(process.execPath,['team-runtime.mjs','network-enabled'],{env:{...process.env,HERDR_WORKBENCH_HOME:app}});assert.equal(result.stdout,'true\n');
 fs.writeFileSync(path.join(app,'agent-policy.json'),JSON.stringify({networkPreapproved:false}));const disabled=await promisify(execFile)(process.execPath,['team-runtime.mjs','network-enabled'],{env:{...process.env,HERDR_WORKBENCH_HOME:app}});assert.equal(disabled.stdout,'false\n');
});

test('a queued message retires a confirmed missing old terminal and starts exactly one fresh session without replaying old tasks',t=>{
 const {c}=fixture(t),old='toldmissing',fresh='tfreshagent',message='ffffffff-ffff-ffff-ffff-ffffffffffff',calls=[];let started=false;
 fs.mkdirSync(c.teamDir,{recursive:true});fs.writeFileSync(path.join(c.teamDir,'direct-bindings.json'),JSON.stringify({[old]:{agentId:'engineer',provider:'codex',chat:c.chat,delivered:true,captureHash:'completed-old',lastMessageId:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'}}));
 c.run=(_cmd,[verb,id,...args])=>{calls.push({verb,id,args});if(verb==='get'&&id===old)throw Object.assign(Error('gone'),{stdout:JSON.stringify({error:{kind:'not_found'}})});if(verb==='run'){assert(!started);started=true;return{address:fresh};}if(verb==='get'&&id===fresh)return{address:fresh,cwd:c.cwd,parent:null,state:'live',status:{app:'codex',state:'blocked'},labels:{'team.direct':'true','team.chat':c.chat,'team.agent':'engineer'}};assert.fail('Unexpected Core operation: '+verb);};
 enqueueDirect(c,'engineer','Only this new message',message);
 assert.equal(drainDirect(c).started,fresh);const saved=JSON.parse(fs.readFileSync(path.join(c.teamDir,'direct-bindings.json')));assert.equal(saved[old].retiredReason,'terminal_missing');assert.equal(saved[old].lastMessageId,'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');assert.equal(saved[fresh].agentId,'engineer');
 assert.equal(drainDirect(c).reason,'agent_not_ready');assert.equal(calls.filter(x=>x.verb==='run').length,1);assert.equal(calls.filter(x=>['keys','send'].includes(x.verb)).length,0);assert(fs.existsSync(path.join(c.teamDir,'direct-queue',message+'.json')));
});

test('an unavailable or foreign old terminal is never treated as a confirmed missing session',t=>{
 const {c}=fixture(t),old='toldunverified';fs.mkdirSync(c.teamDir,{recursive:true});fs.writeFileSync(path.join(c.teamDir,'direct-bindings.json'),JSON.stringify({[old]:{agentId:'engineer',provider:'codex',chat:c.chat,delivered:true}}));let runs=0;
 c.run=(_cmd,[verb])=>{if(verb==='run')runs++;throw Object.assign(Error('core unavailable'),{stdout:JSON.stringify({error:{kind:'unavailable'}})});};
 enqueueDirect(c,'engineer','Wait safely','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');assert.throws(()=>drainDirect(c),/unavailable/);assert.equal(runs,0);assert(!JSON.parse(fs.readFileSync(path.join(c.teamDir,'direct-bindings.json')))[old].retired);
});

for(const role of ['Codex','MiniMax','Antigravity'])test(`${role} late duplicate completion cannot append an old reply after a newer turn`,t=>{
 const {c}=fixture(t);c.terminal='tunitdirect';fs.mkdirSync(c.teamDir,{recursive:true});const file=path.join(c.teamDir,'direct-bindings.json'),first='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',second='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
 fs.writeFileSync(file,JSON.stringify({tunitdirect:{agentId:'engineer',chat:c.chat,awaitingReply:true,lastMessageId:first}}));c.run=()=>({cwd:c.cwd,parent:null,labels:{'team.direct':'true','team.agent':'engineer','team.chat':c.chat}});
 const event=n=>({type:'agent-turn-complete','turn-id':'turn-'+n,'last-assistant-message':'Answer '+n});assert(captureReply(event(1),c,role).captured);
 const b=JSON.parse(fs.readFileSync(file));Object.assign(b.tunitdirect,{awaitingReply:true,lastMessageId:second});fs.writeFileSync(file,JSON.stringify(b));assert(captureReply(event(2),c,role).captured);
 const pending=JSON.parse(fs.readFileSync(file));pending.tunitdirect.awaitingReply=true;pending.tunitdirect.lastMessageId='cccccccc-cccc-cccc-cccc-cccccccccccc';fs.writeFileSync(file,JSON.stringify(pending));assert.equal(captureReply(event(1),c,role).reason,'duplicate');assert.equal(JSON.parse(fs.readFileSync(file)).tunitdirect.awaitingReply,true);const replies=fs.readFileSync(path.join(c.teamDir,'messages.jsonl'),'utf8').trim().split('\n').map(JSON.parse);assert.equal(replies.length,2);assert.deepEqual(replies.map(x=>x.replyTo),[first,second]);
});
test('an idle direct terminal with an unpaired delivery holds the next message instead of replacing its reply target',t=>{
 const {c}=fixture(t),first='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',second='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',file=path.join(c.teamDir,'direct-bindings.json'),calls=[];
 fs.mkdirSync(c.teamDir,{recursive:true});fs.writeFileSync(file,JSON.stringify({tunitdirect:{agentId:'engineer',provider:'codex',chat:c.chat,awaitingReply:true,delivered:true,lastMessageId:first,lastSentAt:Date.now()-120000}}));c.run=(_cmd,args)=>{calls.push(args);if(args[0]==='get')return{address:'tunitdirect',cwd:c.cwd,state:'live',parent:null,status:{app:'codex',state:'done'},labels:{'team.direct':'true','team.agent':'engineer','team.chat':c.chat}};if(args[0]==='send')return{ok:true};throw Error('No agent restart or keys');};
 enqueueDirect(c,'engineer','second question',second);assert.equal(drainDirect(c).reason,'waiting_reply_capture');assert.equal(JSON.parse(fs.readFileSync(file)).tunitdirect.lastMessageId,first);assert(!calls.some(x=>x[0]==='send'));
 captureReply({type:'agent-turn-complete','turn-id':'first','last-assistant-message':'First answer'},{...c,terminal:'tunitdirect'},'Codex');assert.equal(drainDirect(c).sent,1);assert.equal(JSON.parse(fs.readFileSync(file)).tunitdirect.lastMessageId,second);
});
test('a missing reply for one idle agent does not hold another agent queue',t=>{
 const {c}=fixture(t);saveRoster(c,[{id:'engineer',name:'Engineer',provider:'codex',level:'worker'},{id:'reviewer',name:'Reviewer',provider:'minimax',level:'worker'}]);fs.mkdirSync(c.teamDir,{recursive:true});const bindings={tunitengineer:{agentId:'engineer',provider:'codex',chat:c.chat,awaitingReply:true,lastMessageId:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'},tunitreviewer:{agentId:'reviewer',provider:'minimax',chat:c.chat,awaitingReply:false}},sent=[];fs.writeFileSync(path.join(c.teamDir,'direct-bindings.json'),JSON.stringify(bindings));
 c.run=(_cmd,args)=>{if(args[0]==='get'){const b=bindings[args[1]];return{address:args[1],cwd:c.cwd,state:'live',parent:null,status:{app:b.provider==='codex'?'codex':'mcode',state:'done'},labels:{'team.direct':'true','team.agent':b.agentId,'team.chat':c.chat}};}if(args[0]==='send'){sent.push(args[1]);return{ok:true};}throw Error('No unexpected restart');};
 enqueueDirect(c,'engineer','Wait for original reply','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');enqueueDirect(c,'reviewer','Independent question','cccccccc-cccc-cccc-cccc-cccccccccccc');assert.equal(drainDirect(c).sent,1);assert.deepEqual(sent,['tunitreviewer']);assert.equal(JSON.parse(fs.readFileSync(path.join(c.teamDir,'direct-bindings.json'))).tunitengineer.lastMessageId,'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
});

test('a review job whose source agent is busy is reported pending, not silently idle',t=>{
 const {c}=fixture(t);fs.mkdirSync(c.teamDir,{recursive:true});fs.mkdirSync(c.teamBase,{recursive:true});
 const source='tunitsource',target='tunittarget';
 fs.writeFileSync(path.join(c.teamDir,'direct-bindings.json'),JSON.stringify({[source]:{agentId:'engineer',provider:'codex',chat:c.chat}}));
 fs.writeFileSync(path.join(c.teamBase,'direct-bindings.json'),JSON.stringify({[target]:{agentId:'engineer',provider:'codex',chat:'legacy'}}));
 const job={id:'job-pending',status:'awaiting_review',notified:false,revision:1,sourceAgent:'engineer',sourceTerminal:source,targetTerminal:target,targetChat:'legacy',reply:'Verified answer: 42',acceptance:'Final verified number must be 42'};
 fs.writeFileSync(path.join(c.teamDir,'collaborations.json'),JSON.stringify({[job.id]:job}));
 let sourceState='working';
 c.run=(_cmd,args)=>{if(args[0]==='get'){const id=args[1];return{address:id,cwd:c.cwd,state:'live',parent:null,status:{app:'codex',state:id===source?sourceState:'idle'},labels:{'team.direct':'true','team.agent':'engineer','team.chat':id===source?c.chat:'legacy'}};}if(args[0]==='read')return{text:'Verified answer: 42'};if(args[0]==='send')return{ok:true};throw Error('Unexpected Core command: '+args[0]);};
 const blocked=drainCollaboration(c);assert.equal(blocked.sent,0);assert.equal(blocked.pending,1);
 assert.equal(JSON.parse(fs.readFileSync(path.join(c.teamDir,'collaborations.json')))[job.id].notified,false);
 sourceState='idle';const delivered=drainCollaboration(c);assert.equal(delivered.sent,1);assert.equal(delivered.pending,0);
 assert.equal(JSON.parse(fs.readFileSync(path.join(c.teamDir,'collaborations.json')))[job.id].notified,true);
});
test('a window opened before outgoing mail was checked is replaced once, and never in the middle of something',t=>{
 const {c,root}=fixture(t),live=new Map(),killed=[];let made=0,state='idle',slow=false;c.appHome=root;fs.writeFileSync(path.join(root,'guard.mjs'),'');
 saveRoster(c,[{id:'engineer',name:'Engineer',provider:'claude',level:'worker'}]);
 c.run=(_cmd,[verb,id,...args])=>{if(verb==='ls')return{terminals:[...live.keys()].map(address=>({address}))};if(verb==='run'){const address='tnew'+(++made);live.set(address,'live');return{address};}if(verb==='kill'){killed.push(id);if(!slow)live.set(id,'finished');return{ok:true};}
  if(verb==='get')return{address:id,cwd:c.cwd,parent:null,state:live.get(id),turn:1,status:{app:'claude-code',state},labels:{'team.direct':'true','team.agent':'engineer','team.chat':c.chat}};if(verb==='send')return{ok:true};throw Error('Unexpected '+verb);};
 const file=path.join(c.teamDir,'direct-bindings.json'),old=more=>{fs.mkdirSync(c.teamDir,{recursive:true});live.set('told','live');fs.writeFileSync(file,JSON.stringify({told:{agentId:'engineer',provider:'claude',chat:c.chat,...more}}));};
 old({awaitingReply:true});enqueueDirect(c,'engineer','Hello','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
 assert.equal(drainDirect(c).reason,'waiting_reply_capture');old({});state='working';drainDirect(c);assert.deepEqual(killed,[]);
 state='idle';slow=true;assert.deepEqual(drainDirect(c),{sent:0,reason:'waiting_engine_switch',terminal:'told'},'nothing is sent into a window that is closing');assert.equal(uncheckedMembers(c),1);
 slow=false;killed.length=0;const started=drainDirect(c).started;assert.match(started,/^tnew/);assert.deepEqual(killed,['told']);assert.equal(uncheckedMembers(c),0);
 const bindings=JSON.parse(fs.readFileSync(file,'utf8'));assert.equal(bindings.told.retired,true);assert.equal(bindings[started].guarded,true);
 assert.equal(drainDirect(c).sent,1);assert.equal(made,1);assert.deepEqual(killed,['told']);
});
