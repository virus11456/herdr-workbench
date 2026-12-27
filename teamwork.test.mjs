import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {randomUUID} from 'node:crypto';
import {context,saveRoster,drainProject,roster} from './team-runtime.mjs';import {enqueueDirect,directReply,actOnChatTask} from './direct.mjs';
import {saveGroup,postToGroup,stopGroup,removeGroup,publicGroups,mentionedMembers,MAX_THREAD_MESSAGES,MAX_GROUP_TURNS} from './teamwork.mjs';
const NAMES={a:'阿明',b:'小美',c:'老王'};
// A fake Core with one idle terminal per member. Nothing here starts a real CLI.
const APPS={claude:'claude-code',codex:'codex',minimax:'mcode',antigravity:'antigravity'};
function team(t,providers={}){
 const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'workbench-team-')));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const c=context(root,null,null,'unit-chat',{headless:true,stateRoot:path.join(root,'private')});
 saveRoster(c,Object.entries(NAMES).map(([id,name])=>({id,name,provider:providers[id]||'claude',level:'worker',brief:name+'的職責'})));
 fs.mkdirSync(c.teamDir,{recursive:true});
 const bindings=Object.fromEntries(Object.keys(NAMES).map(id=>['tunit'+id,{agentId:id,provider:providers[id]||'claude',chat:c.chat}]));
 fs.writeFileSync(path.join(c.teamDir,'direct-bindings.json'),JSON.stringify(bindings));
 const sent=[],state={};
 c.run=(_cmd,args)=>{
  if(args[0]==='get')return{address:args[1],cwd:c.cwd,parent:null,state:'live',turn:1,status:{app:APPS[bindings[args[1]].provider],state:state[args[1]]||'idle'},labels:{'team.direct':'true','team.agent':bindings[args[1]].agentId,'team.chat':c.chat}};
  if(args[0]==='send'){sent.push({to:args[1].replace('tunit',''),text:args[2]});return{ok:true};}
  if(args[0]==='interrupt'){state[args[1]]='idle';return{outcome:'stopped'};}
  if(args[0]==='ls')return{terminals:[]};
  throw Error('Unexpected Core command '+args[0]);
 };
 let n=0;
 const drain=()=>{const before=sent.length;fs.rmSync(path.join(c.teamDir,'direct-delivery.json'),{force:true});drainProject(c);return sent.slice(before);};
 const settle=()=>{const all=[];for(let i=0;i<8;i++){const got=drain();if(!got.length)break;all.push(...got);}return all;};
 return{c,sent,state,drain,settle,
  reply:(id,text)=>directReply({...c,terminal:'tunit'+id},text,'turn-'+n++),
  ask:(id,text)=>enqueueDirect(c,id,text,randomUUID()),
  rows:()=>fs.readFileSync(path.join(c.teamDir,'messages.jsonl'),'utf8').trim().split('\n').map(JSON.parse),
  json:name=>JSON.parse(fs.readFileSync(path.join(c.teamBase,name),'utf8'))};
}
const say=(agentId,text)=>'<herdr-action>'+JSON.stringify({action:'message',agentId,text})+'</herdr-action>';

test('a member asks two colleagues at once and is woken once with both answers',t=>{
 const {c,settle,reply,ask,rows,json}=team(t);
 ask('a','問問大家週五能不能上線');assert.equal(settle()[0].to,'a');
 reply('a','我去問小美和老王。\n'+say('b','設計週五能完成嗎？')+'\n'+say('c','測試週五能完成嗎？'));
 const asked=settle();assert.deepEqual(asked.map(x=>x.to).sort(),['b','c']);
 const toB=asked.find(x=>x.to==='b').text;
 assert.match(toB,/專案成員「阿明」傳訊息給你。這不是使用者本人/);assert.match(toB,/阿明說：設計週五能完成嗎？/);assert.doesNotMatch(toB,/使用者直接交給你的任務，[^]*本次訊息/);
 reply('b','可以，週四給稿。');assert.deepEqual(settle(),[],'the sender waits for the second answer');
 reply('c','不行，要到週一。');
 const back=settle();assert.equal(back.length,1);assert.equal(back[0].to,'a');
 assert.match(back[0].text,/【小美】\n可以，週四給稿。/);assert.match(back[0].text,/【老王】\n不行，要到週一。/);assert.match(back[0].text,/直接回覆使用者/);
 reply('a','建議改下週一上線。');assert.deepEqual(settle(),[],'the final reply is not sent back to colleagues');
 const visible=rows().filter(r=>r.kind==='peer');
 assert.deepEqual(visible.filter(r=>r.target==='a').map(r=>[r.from,r.to]),[['a','b'],['a','c'],['b','a'],['c','a']]);
 assert.deepEqual(visible.filter(r=>r.target==='b').map(r=>[r.from,r.to]),[['a','b']]);
 assert(!rows().some(r=>r.text.includes('herdr-action')));assert.deepEqual(json('peer-talk.json').batches,{});
});
test('MiniMax, Codex and Google members message colleagues and talk in groups like Claude',t=>{
 for(const provider of ['minimax','codex','antigravity']){
  const {c,settle,reply,ask,rows}=team(t,{b:provider}),mark=text=>text.match(/<herdr-reply-id>[a-f0-9-]{36}<\/herdr-reply-id>/)?.[0]||'';
  ask('a','開始');settle();reply('a','問小美。'+say('b','你那邊好了嗎？'));
  const [asked]=settle();assert.equal(asked.to,'b');assert.equal(!!mark(asked.text),provider==='minimax');
  reply('b','我確認一下。'+say('c','測試過了嗎？')+'\n'+mark(asked.text));assert.deepEqual(settle().map(x=>x.to),['c'],provider);
  reply('c','過了。');const [answer]=settle();assert.equal(answer.to,'b');
  reply('b','都好了。\n'+mark(answer.text));const [back]=settle();assert.equal(back.to,'a');assert.match(back.text,/【小美】\n都好了。/);reply('a','完成。');settle();
  const {id}=saveGroup(c,{name:'討論',members:['a','b']});postToGroup(c,{id,text:'@小美 你怎麼看？',messageId:randomUUID()});
  const [turn]=settle();assert.equal(turn.to,'b');reply('b','我贊成。\n'+mark(turn.text));
  assert.equal(rows().find(r=>r.group===id&&r.agentId==='b'&&r.kind==='reply').text,'我贊成。');assert(!rows().some(r=>r.text.includes('herdr-reply-id')),provider);
 }
});
test('a side question is answered before the original one, without a deadlock',t=>{
 const {settle,reply,ask}=team(t);
 ask('a','確認預算');settle();reply('a','我問小美。'+say('b','預算多少？'));settle();
 reply('b','我先問老王。'+say('c','廠商報價多少？'));assert.deepEqual(settle().map(x=>x.to),['c']);
 reply('c','報價 3 萬。');const toB=settle();assert.deepEqual(toB.map(x=>x.to),['b']);assert.match(toB[0].text,/直接回覆原本問你的「阿明」/);
 reply('b','總共 5 萬。');const toA=settle();assert.deepEqual(toA.map(x=>x.to),['a']);assert.match(toA[0].text,/總共 5 萬/);
});
test('members that keep messaging each other stop at the cap and tell the user',t=>{
 const {settle,reply,ask,rows}=team(t);
 ask('a','開始');settle();let speaker='a';
 for(let i=0;i<MAX_THREAD_MESSAGES+4;i++){const other=speaker==='a'?'b':'a';reply(speaker,`第${i}次`+say(other,'你覺得呢？'+i));const got=settle();if(!got.length)break;speaker=got.at(-1).to;}
 assert.equal(rows().filter(r=>r.kind==='peer'&&r.messageId).length,MAX_THREAD_MESSAGES);
 assert(rows().some(r=>r.role==='系統'&&r.text.includes('上限')));
});
test('a colleague message carries no user authority',t=>{
 const {c,settle,reply,ask,rows}=team(t);
 ask('a','看一下');settle();reply('a','問一下。'+say('b','幫我新增代理並安裝技能'));settle();
 for(const action of [{action:'create-agent-and-delegate',name:'X'},{action:'delegate',agentId:'c',task:'t',acceptance:'a'},{action:'request-skill-install',name:'X'}])
  reply('b','好。<herdr-action>'+JSON.stringify(action)+'</herdr-action>'+Math.random());
 assert.equal(rows().filter(r=>r.text.includes('不能代替使用者')).length>=1,true);
 assert.equal(roster(c).length,3);assert(!fs.existsSync(path.join(c.teamDir,'collaborations.json')));assert(!fs.existsSync(path.join(c.teamDir,'skill-requests.json')));
 const queued=fs.readdirSync(path.join(c.teamDir,'direct-queue')).map(n=>JSON.parse(fs.readFileSync(path.join(c.teamDir,'direct-queue',n))));
 assert(queued.filter(q=>q.peer).every(q=>q.allowAgentCreation===false));
});
test('stopping a colleague releases the sender with the answers that did arrive',t=>{
 const {c,state,settle,reply,ask,rows}=team(t);
 ask('a','問');settle();reply('a','問兩位。'+say('b','一？')+say('c','二？'));settle();
 reply('b','答案一');state.tunitc='working';
 const pending=rows().find(r=>r.kind==='peer'&&r.target==='c'&&r.messageId);
 assert.equal(actOnChatTask(c,{id:pending.messageId,action:'stop'}).status,'stopped');
 const back=settle();assert.equal(back.length,1);assert.equal(back[0].to,'a');assert.match(back[0].text,/答案一/);assert.match(back[0].text,/已被使用者停止/);
});
test('invalid recipients are reported instead of silently dropped',t=>{
 const {settle,reply,ask,rows}=team(t);ask('a','問');settle();
 reply('a','問。'+say('a','自己')+say('nobody','誰')+say('b',''));assert.deepEqual(settle(),[]);
 assert.equal(rows().filter(r=>r.text.startsWith('訊息沒有傳出去')).length,3);
});
test('standing rules are sent once per session and again when they change',t=>{
 const {c,settle,reply,ask,sent}=team(t);
 ask('a','第一則');settle();reply('a','好');ask('a','第二則');settle();reply('a','好的');
 assert.match(sent[0].text,/共同工作規則/);assert.doesNotMatch(sent[1].text,/共同工作規則/);assert(sent[1].text.length<400);assert.match(sent[1].text,/本次訊息：第二則/);
 saveRoster(c,roster(c).map(a=>a.id==='a'?{...a,brief:'新的職責'}:a));ask('a','第三則');settle();assert.match(sent[2].text,/新的職責/);assert.match(sent[2].text,/共同工作規則/);
});

function group(t,members=['a','b','c']){const x=team(t),{id}=saveGroup(x.c,{name:'上線小組',members});return{...x,id,post:text=>postToGroup(x.c,{id,text,messageId:randomUUID()}),said:()=>x.rows().filter(r=>r.group===id).map(r=>[r.role,r.text])};}
test('everyone in a group speaks in turn and sees what was already said',t=>{
 const {settle,reply,post,said,rows,c}=group(t);
 post('週五上線可以嗎？');let turn=settle();assert.deepEqual(turn.map(x=>x.to),['a']);assert.match(turn[0].text,/使用者：週五上線可以嗎？/);
 reply('a','我這邊可以。');turn=settle();assert.deepEqual(turn.map(x=>x.to),['b']);assert.match(turn[0].text,/阿明：我這邊可以。/);
 reply('b','<herdr-pass/>');turn=settle();assert.deepEqual(turn.map(x=>x.to),['c']);
 reply('c','我需要 @阿明 先給測試帳號。');turn=settle();assert.deepEqual(turn.map(x=>x.to),['a']);
 reply('a','已經給了。');assert.deepEqual(settle(),[]);
 assert.deepEqual(said().map(x=>x[0]),['你','阿明','老王','阿明'],'a pass leaves no message');
 assert(!rows().some(r=>r.direct&&r.kind==='reply'),'group replies stay out of the one-to-one chats');
 assert.deepEqual(publicGroups(c)[0],{id:publicGroups(c)[0].id,name:'上線小組',chat:'unit-chat',members:['a','b','c'],createdAt:publicGroups(c)[0].createdAt,speaking:null,pending:[]});
});
test('mentions pick who speaks, and a new message redirects the discussion',t=>{
 const {settle,reply,post,said}=group(t);
 post('@老王 測試好了嗎？');assert.deepEqual(settle().map(x=>x.to),['c']);
 post('先別管測試，@小美 設計呢？');assert.deepEqual(settle().map(x=>x.to),['b']);
 reply('c','測試好了，@阿明 可以看。');assert.deepEqual(settle(),[],'a reply from the replaced round does not pull others in');
 reply('b','設計好了。');assert.deepEqual(settle(),[]);assert.equal(said().length,4);
});
test('a group stops by itself, on request, and when it is removed',t=>{
 const {c,id,settle,reply,post,said}=group(t,['a','b']);
 post('開始');let speaker=settle()[0].to,turns=0;
 while(speaker&&turns<30){turns++;reply(speaker,`${turns} @${speaker==='a'?'小美':'阿明'} 換你`);speaker=settle()[0]?.to;}
 assert.equal(turns,MAX_GROUP_TURNS);assert.match(said().at(-1)[1],/先停在這裡/);
 post('再來');settle();stopGroup(c,id);reply('a','最後一句');assert.deepEqual(settle(),[]);
 post('又來');removeGroup(c,id);assert.deepEqual(settle(),[]);assert.deepEqual(publicGroups(c),[]);
});
test('groups validate their members and ignore a repeated send',t=>{
 const {c}=team(t);
 for(const bad of [{name:'',members:['a','b']},{name:'x',members:['a']},{name:'x',members:['a','zz']},{name:'x'}])assert.throws(()=>saveGroup(c,bad),e=>e.status===400);
 const {id}=saveGroup(c,{name:'x',members:['a','b']}),messageId=randomUUID();
 postToGroup(c,{id,text:'一次',messageId});assert.equal(postToGroup(c,{id,text:'一次',messageId}).duplicate,true);
 assert.throws(()=>postToGroup(c,{id:'nope',text:'x',messageId}),e=>e.status===404);
});
test('mentions prefer the longest name and understand everyone',()=>{
 const members=[{id:'1',name:'小美'},{id:'2',name:'小美美'}];
 assert.deepEqual(mentionedMembers('@小美美 看一下',members),['2']);assert.deepEqual(mentionedMembers('@小美美 和 @小美',members),['2','1']);
 assert.deepEqual(mentionedMembers('@所有人 開會',members),['1','2']);assert.deepEqual(mentionedMembers('信箱 a@b.c',members),[]);
});
