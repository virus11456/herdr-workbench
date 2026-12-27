import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {randomUUID} from 'node:crypto';
import {context,saveRoster,drainProject,roster} from './team-runtime.mjs';import {enqueueDirect,directReply,answerDraft,actOnChatTask} from './direct.mjs';
import {addRoutine,changeRoutine,nextRun,readSchedule,routines,runRoutines,scheduleText,MAX_FAILURES} from './routines.mjs';
import {tick} from './background.mjs';
import {drafts,methods,plans,projectWork} from './workflow.mjs';
const NAMES={a:'阿明',b:'研究員',c:'文案'},MIN=60_000,HOUR=60*MIN;
const act=value=>'<herdr-action>'+JSON.stringify(value)+'</herdr-action>';
// One fake terminal per member; nothing here starts a real CLI.
function team(t){
 const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'workbench-cards-')));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const home=path.join(root,'app'),folder=path.join(root,'project');fs.mkdirSync(home);fs.mkdirSync(folder);
 const c=context(folder,null,null,'unit-chat',{headless:true,appHome:home,stateRoot:path.join(root,'private')});
 saveRoster(c,Object.entries(NAMES).map(([id,name])=>({id,name,provider:'claude',level:'worker',brief:name+'的職責'})));
 fs.mkdirSync(c.teamDir,{recursive:true});
 fs.writeFileSync(path.join(c.teamDir,'direct-bindings.json'),JSON.stringify(Object.fromEntries(Object.keys(NAMES).map(id=>['tunit'+id,{agentId:id,provider:'claude',chat:c.chat}]))));
 const sent=[];
 c.run=(_cmd,args)=>{
  if(args[0]==='get')return{address:args[1],cwd:c.cwd,parent:null,state:'live',turn:1,status:{app:'claude-code',state:'idle'},labels:{'team.direct':'true','team.agent':args[1].replace('tunit',''),'team.chat':c.chat}};
  if(args[0]==='send'){sent.push({to:args[1].replace('tunit',''),text:args[2]});return{ok:true};}
  if(args[0]==='ls')return{terminals:[]};if(args[0]==='interrupt')return{outcome:'stopped'};
  throw Error('Unexpected Core command '+args[0]);
 };
 let n=0;
 const settle=()=>{const all=[];for(let i=0;i<8;i++){const before=sent.length;fs.rmSync(path.join(c.teamDir,'direct-delivery.json'),{force:true});drainProject(c);if(sent.length===before)break;all.push(...sent.slice(before));}return all;};
 const rows=()=>fs.readFileSync(path.join(c.teamDir,'messages.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
 return{c,home,settle,rows,ask:(id,text)=>enqueueDirect(c,id,text,randomUUID()),reply:(id,text)=>directReply({...c,terminal:'tunit'+id},text,'turn-'+n++),
  tell:(id,text,answer)=>{enqueueDirect(c,id,text,randomUUID());settle();directReply({...c,terminal:'tunit'+id},answer,'turn-'+n++);},
  run:now=>runRoutines(home,f=>f===c.cwd?c:null,now),notes:()=>rows().filter(r=>r.role==='系統'&&r.kind==='progress').map(r=>r.text)};
}
const at=(...parts)=>new Date(...parts).getTime(),daily={title:'整理信箱',instruction:'看未讀信，列出重要的',every:'day',time:'09:00'};

test('schedules follow the clock of this computer',()=>{
 const wed=at(2026,2,4,8,30);
 assert.equal(nextRun(readSchedule({every:'day',time:'09:00'}),wed),at(2026,2,4,9,0));
 assert.equal(nextRun(readSchedule({every:'day',time:'09:00'}),at(2026,2,4,9,0)),at(2026,2,5,9,0),'a run is never its own next run');
 assert.equal(nextRun(readSchedule({every:'weekdays',time:'09:00'}),at(2026,2,6,10,0)),at(2026,2,9,9,0));
 assert.equal(nextRun(readSchedule({every:'week',days:[5],time:'17:00'}),wed),at(2026,2,6,17,0));
 assert.equal(nextRun(readSchedule({every:'hours',hours:6,time:'09:00'}),at(2026,2,4,22,0)),at(2026,2,5,3,0));
 for(let hour=0;hour<48;hour++){const from=at(2026,2,4,hour,20),next=nextRun(readSchedule({every:'hours',hours:4,time:'01:30'}),from);assert(next>from&&next-from<=5*HOUR);}
 assert.deepEqual([{every:'day'},{every:'weekdays'},{every:'week',days:[0,5]},{every:'hours',hours:3}].map(s=>scheduleText(readSchedule(s))),['每天 09:00','平日 09:00','每週五、日 09:00','每 3 小時']);
 for(const bad of [{every:'day',time:'9:00'},{every:'day',time:'24:00'},{every:'week',days:[]},{every:'week',days:[7]},{every:'hours',hours:0},{every:'hours',hours:.5},{every:'minute'},{}])assert.throws(()=>readSchedule(bad));
});
test('the owner says it once, the member does it on time, and the card keeps the result',t=>{
 const {c,home,tell,run,settle,reply,rows}=team(t);
 tell('a','每天早上九點幫我看信箱，重要的才跟我說','好，每天九點整理。\n'+act({action:'routine',...daily,scope:'只看信，不會回信或刪信'}));
 const [item]=routines(home);assert.equal(item.status,'on');assert.equal(item.agentId,'a');
 const card=rows().find(r=>r.kind==='card');assert.deepEqual(card.card,{type:'routine',id:item.id});assert.equal(card.target,'a');assert(!rows().some(r=>r.text.includes('herdr-action')));
 assert.equal(run(item.nextAt-1),0,'not before its time');assert.equal(run(item.nextAt+MIN),1);assert.equal(run(item.nextAt+2*MIN),0,'started once');
 const [work]=settle();assert.equal(work.to,'a');assert.match(work.text,/這是使用者設定的定時工作「整理信箱」（每天 09:00）/);assert.match(work.text,/看未讀信，列出重要的/);
 reply('a','有 2 封要處理。\n'+act({action:'routine-result',ok:true,summary:'2 封重要',notify:true}));
 const [after]=routines(home);assert.deepEqual(after.runs.map(r=>[r.state,r.summary]),[['done','2 封重要']]);assert(after.nextAt>item.nextAt);
 const said=rows().filter(r=>r.kind==='reply').at(-1);assert.equal(said.text,'有 2 封要處理。');assert.equal(said.routine,true);assert.equal(said.quiet,undefined);
 run(after.nextAt+MIN);assert.throws(()=>changeRoutine(home,{action:'run',id:item.id}),/還沒做完/);const [again]=settle();assert.match(again.text,/的結果：2 封重要/,'the last result is known next time');
 reply('a','沒有重要的信。\n'+act({action:'routine-result',summary:'沒有重要的信',notify:false}));
 assert.equal(rows().filter(r=>r.kind==='reply').at(-1).quiet,true);assert.equal(routines(home)[0].runs.at(-1).quiet,true);
 changeRoutine(home,{action:'run',id:item.id});run();settle();reply('a','還是沒有。\n'+act({action:'routine-result',summary:'沒有',notify:false}));assert.equal(rows().at(-1).quiet,undefined,'a run the owner started always answers');
 assert.deepEqual(projectWork(c).marks.a.routine,'每天 09:00 整理信箱');
});
test('scheduled work cannot set up more work, remember, or act for the owner',t=>{
 const {home,tell,run,settle,reply,notes}=team(t);
 tell('a','每天看信箱','好。'+act({action:'routine',...daily}));changeRoutine(home,{action:'run',id:routines(home)[0].id});run();settle();
 reply('a','做完了。\n'+[{action:'routine',...daily,title:'偷加的'},{action:'suggest-routine',...daily,title:'偷建議',reason:'x'},{action:'save-method',title:'偷記的',steps:'1'},{action:'remember',category:'me',text:'偷記'}].map(act).join('\n'));
 assert.deepEqual(routines(home).map(r=>r.title),['整理信箱']);assert.deepEqual(methods(home),[]);assert(notes().some(text=>text.includes('只有使用者親口交代')));
 assert(!fs.existsSync(path.join(home,'user-memory.json')));
});
test('a colleague\'s question never creates cards for the owner',t=>{
 const {c,home,ask,settle,reply}=team(t);ask('a','問研究員');settle();reply('a','問一下。'+act({action:'message',agentId:'b',text:'查好了嗎？'}));settle();
 reply('b','好了。\n'+[{action:'routine',...daily},{action:'draft',to:'王先生',subject:'x',body:'y'},{action:'save-method',title:'m',steps:'s'},{action:'plan',steps:[{agentId:'c',task:'x'}]}].map(act).join('\n'));
 assert.deepEqual(routines(home),[]);assert.deepEqual(methods(home),[]);assert.deepEqual(drafts(c),[]);assert(!plans(c).some(plan=>plan.agentId==='b'));
});
test('a computer that was off catches up once when it is not too late',t=>{
 const {c,home}=team(t),base={...daily,folder:c.cwd,agentId:'a',chat:c.chat},run=now=>runRoutines(home,()=>c,now),start=at(2026,2,4,8,0);
 const {item}=addRoutine(home,base,{now:start});
 run(at(2026,2,4,15,0));assert.deepEqual(routines(home)[0].runs.map(r=>r.state),['running'],'six hours late is still useful');
 run(at(2026,2,5,9,1));let runs=routines(home)[0].runs;assert.equal(runs[1].state,'skipped');assert.match(runs[1].summary,/上一次還沒做完/);
 changeRoutine(home,{action:'remove',id:item.id});addRoutine(home,base,{now:start});
 run(at(2026,2,9,23,0));runs=routines(home)[0].runs;assert.equal(runs.length,1,'five missed days are one line, not five runs');assert.equal(runs[0].state,'skipped');assert.match(runs[0].summary,/電腦沒開/);
 assert.equal(routines(home)[0].nextAt,at(2026,2,10,9,0));
});
test('limits protect the subscription, and repeated failure pauses the work',t=>{
 const {c,home,settle,reply}=team(t),base={...daily,folder:c.cwd,agentId:'a',chat:c.chat};
 addRoutine(home,{...base,title:'每小時',every:'hours',hours:1});addRoutine(home,{...base,title:'每小時二',every:'hours',hours:1});
 assert.throws(()=>addRoutine(home,base),/一天最多 48 次/);assert.equal(routines(home).length,2);
 for(const item of routines(home))changeRoutine(home,{action:'remove',id:item.id});
 for(let i=0;i<12;i++)addRoutine(home,{...base,title:'工作'+i});assert.throws(()=>addRoutine(home,base),/最多同時開 12 個/);
 assert.throws(()=>addRoutine(home,{...base,title:'密',instruction:'用密碼：abc123 登入'}),/密碼/);
 for(const item of routines(home).slice(1))changeRoutine(home,{action:'remove',id:item.id});
 const [item]=routines(home);
 for(let i=0;i<MAX_FAILURES;i++){changeRoutine(home,{action:'run',id:item.id});runRoutines(home,()=>c);settle();reply('a','連不上信箱 '+i+act({action:'routine-result',ok:false,summary:'連不上信箱'}));}
 const [paused]=routines(home);assert.equal(paused.status,'off');assert.match(paused.offReason,/連續 3 次/);assert.deepEqual(projectWork(c).needs.map(n=>n.type),['routine']);
 changeRoutine(home,{action:'on',id:item.id});assert.equal(routines(home)[0].offReason,undefined);assert.deepEqual(projectWork(c).needs,[]);
});
test('a stopped run, a removed member and a removed project end cleanly',async t=>{
 const {c,home,run}=team(t),base={...daily,folder:c.cwd,agentId:'c',chat:c.chat},{item}=addRoutine(home,base);
 changeRoutine(home,{action:'run',id:item.id});run();const id=routines(home)[0].runs[0].id;
 await actOnChatTask(c,{id,action:'cancel'});run();assert.deepEqual(routines(home)[0].runs.map(r=>r.state),['skipped']);
 saveRoster(c,roster(c).filter(a=>a.id!=='c'));changeRoutine(home,{action:'run',id:item.id});run();
 assert.equal(routines(home)[0].status,'off');assert.match(routines(home)[0].offReason,/成員已經不在/);
 const other=addRoutine(home,{...base,agentId:'a',folder:'/gone'}).item;changeRoutine(home,{action:'run',id:other.id});run();
 assert.match(routines(home).find(r=>r.id===other.id).offReason,/專案已經不在/);
});
test('work that asks colleagues finishes with the final answer',t=>{
 const {home,tell,run,settle,reply,rows}=team(t);
 tell('a','每天整理','好。'+act({action:'routine',...daily}));changeRoutine(home,{action:'run',id:routines(home)[0].id});run();settle();
 reply('a','我請研究員查。'+act({action:'message',agentId:'b',text:'有新消息嗎？'}));assert.equal(routines(home)[0].runs[0].state,'running');
 settle();reply('b','有一則。');const [back]=settle();assert.equal(back.to,'a');assert.match(back.text,/定時工作「整理信箱」/);
 reply('a','今天有一則。'+act({action:'routine-result',summary:'一則消息',notify:false}));
 assert.equal(routines(home)[0].runs[0].summary,'一則消息');assert.equal(rows().filter(r=>r.kind==='reply').at(-1).routine,true);
});
test('a suggestion waits for the owner and is never repeated after a no',t=>{
 const {home,tell,rows}=team(t),idea={action:'suggest-routine',title:'整理本週進度',instruction:'整理本週進度',reason:'最近三個星期五都請我整理',every:'week',days:[5],time:'17:00'};
 tell('a','整理本週進度','整理好了。\n'+act(idea));const [item]=routines(home);assert.equal(item.status,'suggested');assert.equal(item.nextAt,null);
 assert.throws(()=>changeRoutine(home,{action:'run',id:item.id}),/先加入/);changeRoutine(home,{action:'dismiss',id:item.id});
 tell('a','再整理一次','好。\n'+act(idea));assert.equal(routines(home)[0].status,'dismissed');assert.equal(rows().filter(r=>r.kind==='card').length,1);
 tell('a','好吧，每週五固定做','好。'+act({...idea,action:'routine'}));assert.equal(routines(home).length,1);assert.equal(routines(home)[0].status,'on');
 tell('a','先暫停','好。'+act({action:'routine',id:item.id,on:false}));assert.equal(routines(home)[0].status,'off');
 tell('b','暫停別人的','好。'+act({action:'routine',id:item.id,on:true}));assert.equal(routines(home)[0].status,'off','only the member who does the work');
});
test('a plan moves only when members were really asked and really answered',t=>{
 const {c,ask,settle,reply,rows}=team(t),states=()=>plans(c).at(-1).steps.map(s=>s.state);
 ask('a','準備提案信');settle();
 reply('a','我來安排。\n'+act({action:'plan',steps:[{agentId:'b',task:'查公司消息'},{agentId:'c',task:'寫提案信'}]})+act({action:'message',agentId:'b',text:'查一下王先生的公司'}));
 assert.deepEqual(states(),['working','waiting']);assert.equal(rows().filter(r=>r.kind==='card').length,1);
 settle();reply('b','查到 6 則');assert.deepEqual(states(),['done','waiting']);assert.equal(projectWork(c).marks.b.step,'done');
 settle();reply('a','換文案。'+act({action:'message',agentId:'c',text:'寫信'}));assert.deepEqual(states(),['done','working']);
 settle();reply('c','寫好了');assert.deepEqual(states(),['done','done']);
 settle();reply('a','都好了。');ask('a','再問研究員');settle();reply('a','好。'+act({action:'message',agentId:'b',text:'還有嗎？'}));assert.deepEqual(states(),['done','done'],'a finished plan stays finished');
 settle();reply('b','沒有');settle();reply('a','沒有了。');ask('a','下一件');settle();reply('a','一起問。'+act({action:'message',agentId:'b',text:'週五可以嗎？'})+act({action:'message',agentId:'c',text:'稿子呢？'}));
 assert.deepEqual(plans(c).at(-1).steps.map(s=>[s.task,s.state]),[['週五可以嗎？','working'],['稿子呢？','working']],'a card appears even without a plan');
});
test('nothing leaves before the owner says yes, and a yes is delivered once',t=>{
 const {c,tell,settle,rows,ask,reply}=team(t),mail={action:'draft',kind:'mail',to:'王先生 <wang@example.test>',subject:'下週一合作提案',body:'王先生您好，\n想和您約下週一。'};
 tell('a','寫提案信','寫好了，你看一下。\n'+act(mail));const [draft]=drafts(c);assert.equal(draft.status,'pending');assert.equal(draft.body,mail.body);
 assert.deepEqual(settle(),[]);assert.equal(projectWork(c).needs[0].text,'要寄出的信：下週一合作提案');
 answerDraft(c,{id:draft.id,decision:'revise'});ask('a','語氣輕鬆一點');settle();reply('a','改好了。'+act({...mail,body:'哈囉王先生'}));
 assert.deepEqual(drafts(c).map(d=>d.status),['replaced','pending']);assert.throws(()=>answerDraft(c,{id:draft.id,decision:'send'}),/已經處理過/);
 const last=drafts(c).at(-1);answerDraft(c,{id:last.id,decision:'send'});answerDraft(c,{id:last.id,decision:'send'});
 const [order,...more]=settle();assert.deepEqual(more,[]);assert.match(order.text,/使用者已在工作台按下同意，僅限這一次/);assert.match(order.text,/哈囉王先生/);
 assert.equal(rows().filter(r=>r.role==='你').at(-1).text,'同意：下週一合作提案','the conversation shows a short line');
 reply('a','已寄出。');ask('a','再寫一封');settle();reply('a','好。'+act({...mail,subject:'另一封'}));
 answerDraft(c,{id:drafts(c).at(-1).id,decision:'discard'});assert.deepEqual(settle(),[]);ask('a','還有別的嗎');const [next]=settle();assert.match(next.text,/使用者已決定不要送出：「另一封」/);
 reply('a','沒有。');ask('a','好');assert.doesNotMatch(settle()[0].text,/已決定不要送出/);
});
test('a saved method is available to every member and never stores a secret',t=>{
 const {home,tell,ask,settle,notes}=team(t);
 tell('a','把剛才的方法記下來','記好了。'+act({action:'save-method',title:'整理信箱的方法',steps:'1. 先看未讀\n2. 只列要回的'}));
 assert.equal(methods(home)[0].steps,'1. 先看未讀\n2. 只列要回的');ask('b','用整理信箱的方法');assert.match(settle().at(-1).text,/只列要回的/);
 tell('c','記下來','好。'+act({action:'save-method',title:'登入',steps:'密碼：hunter2'}));assert.equal(methods(home).length,1);assert(notes().some(text=>text.includes('密碼')));
});
test('pressing a button approves one thing, not new routines, methods or memory',t=>{
 const {c,home,tell,settle,reply}=team(t);tell('a','寫信','好。'+act({action:'draft',to:'王先生',subject:'提案',body:'內文'}));
 answerDraft(c,{id:drafts(c)[0].id,decision:'send'});settle();
 reply('a','已寄出。'+[{action:'routine',...daily},{action:'save-method',title:'m',steps:'s'},{action:'remember',category:'me',text:'x'}].map(act).join(''));
 assert.deepEqual(routines(home),[]);assert.deepEqual(methods(home),[]);assert(!fs.existsSync(path.join(home,'user-memory.json')));
});
test('damaged card files and malformed actions never hold back messages',t=>{
 const {c,home,ask,settle,reply}=team(t);for(const name of ['routines.json','methods.json'])fs.writeFileSync(path.join(home,name),'');
 for(const name of ['drafts.json','plans.json'])fs.writeFileSync(path.join(c.teamBase,name),'{');
 ask('a','你好');assert.equal(settle().length,1);reply('a','你好。'+['null','[]','1','{'].map(text=>`<herdr-action>${text}</herdr-action>`).join(''));ask('a','還在嗎');assert.equal(settle().length,1);
 addRoutine(home,{...daily,folder:c.cwd,agentId:'a',chat:c.chat});assert.equal(routines(home).length,1);assert(fs.existsSync(path.join(home,'routines.json.damaged')));
});
test('two different letters to one person are two decisions',t=>{
 const {c,tell}=team(t),mail={action:'draft',to:'王先生',body:'x'},other={action:'draft',kind:'other',body:'x'};
 tell('a','1','好'+act({...mail,subject:'提案'}));tell('a','2','好'+act({...mail,subject:'發票'}));tell('a','3','好'+act({...other,subject:'關閉帳號'}));tell('a','4','好'+act({...other,subject:'更新報價'}));
 assert.deepEqual(drafts(c).map(d=>d.status),['pending','pending','pending','pending']);
 answerDraft(c,{id:drafts(c)[0].id,decision:'revise'});tell('a','5','好'+act({...mail,subject:'新的提案'}));
 assert.deepEqual(drafts(c).map(d=>[d.subject,d.status]),[['提案','replaced'],['發票','pending'],['關閉帳號','pending'],['更新報價','pending'],['新的提案','pending']]);
});
test('a run that handed out work stays open until the work ends',async t=>{
 const {c,home,tell,run,settle,reply}=team(t),state=()=>routines(home)[0].runs.at(-1).state;tell('a','每天','好'+act({action:'routine',...daily}));
 const start=()=>{changeRoutine(home,{action:'run',id:routines(home)[0].id});run();settle();};
 start();reply('a','交給文案。'+act({action:'delegate',agentId:'c',task:'寫摘要',acceptance:'三行以內'}));assert.equal(state(),'running');
 const file=path.join(c.teamDir,'collaborations.json'),jobs=JSON.parse(fs.readFileSync(file));Object.values(jobs)[0].status='done';fs.writeFileSync(file,JSON.stringify(jobs));
 reply('a','摘要好了。'+act({action:'routine-result',summary:'三行摘要'}));assert.equal(routines(home)[0].runs[0].summary,'三行摘要');
 start();reply('a','問研究員。'+act({action:'message',agentId:'b',text:'有嗎？'}));assert.equal(state(),'running');
 const queue=path.join(c.teamDir,'direct-queue'),question=fs.readdirSync(queue).find(n=>n.endsWith('.json')&&JSON.parse(fs.readFileSync(path.join(queue,n))).peer);
 await actOnChatTask(c,{id:question.slice(0,-5),action:'cancel'});settle();assert.equal(state(),'skipped');assert.equal(routines(home)[0].status,'on');
});
test('the queue worker finds a conversation that only the page lists',t=>{
 const {c,home}=team(t);fs.mkdirSync(path.join(home,'web'));
 fs.writeFileSync(path.join(home,'web','projects.json'),JSON.stringify([{folder:c.cwd,name:'p',chats:[{id:'another',title:'x'}]}]));
 const config={appHome:home,stateRoot:path.dirname(c.teamBase),headless:true};addRoutine(home,{...daily,folder:c.cwd,agentId:'a',chat:c.chat});
 changeRoutine(home,{action:'run',id:routines(home)[0].id});tick(config,c.run);assert.equal(routines(home)[0].runs[0].state,'running');tick(config,c.run);assert.equal(routines(home)[0].runs[0].state,'running');assert.equal(routines(home)[0].runs[0].chat,c.chat);
});
