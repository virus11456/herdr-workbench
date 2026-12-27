import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {answer,decide,guardHistory,guardHook,readCall} from './guard.mjs';import {calls,mismatch,outgoing,recipients} from './outgoing.mjs';
const folder=t=>{const dir=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'guard-')));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir;};
const card=(more={})=>({id:'d1',agentId:'a1',kind:'mail',to:'王先生 <wang@example.com>',subject:'下週一合作提案',body:'王先生您好：\n想和您約下週一下午。',status:'approved',decidedAt:Date.now(),...more});
const mail=(more={})=>({to:['wang@example.com'],subject:'下週一合作提案',body:'王先生您好：\n想和您約下週一下午。',...more});

const all=(kind,names)=>{for(const name of names.split(' '))assert.equal(outgoing(name,{}),kind,name);};

test('what leaves the computer is told apart from reading and private work',()=>{
 all('mail','send_message reply forward GMAIL_SEND_EMAIL sendEmail slack_send_message slack_schedule_message schedule_board_message send_draft');
 all('delete','trash_thread delete_event notion-delete-pages delete_draft remove_member execute-destructive');
 all('share','share_file create_permission create_shared_link create-onedrive-sharing-link add_collaborator');
 all('answer','respond_to_event accept-calendar-event decline-calendar-event');
 all('publish','deploy_to_vercel create_deployment merge_pull_request notion-create-comment slack_add_list_comment conversations_add_message add_issue_comment create_issue issue_write create_pull_request pull_request_review_write create_gist start_board_thread edit_toolbar_message assign_alias start_rolling_release replace_domain_dns_records pause_project make_public create-mail-rule vidiq_social_post_publish vidiq_reply_to_comment request_access execute-write');
 all(null,'get_thread search_threads list_drafts create_draft update_draft slack_send_message_draft vidiq_social_post_draft_create label_message remove_label untrash_thread get_deployment create_event update_file create_file read_file_content notion-search notion-create-pages suggest_time update_values remove_background API-post-search API-post-database-query vidiq_social_post_list vidiq_social_post_status vidiq_best_time_to_post vidiq_x_trending_post_search slack_search_public execute-read bash write run_command get_workflow_run get_agent_run ads_studio_get_run get_call merge_cells create-mail-folder create-reply-draft draft_reply');
 assert.equal(outgoing('create_event',{attendees:[{email:'a@example.com'}]}),'share');
 assert.equal(outgoing('update_event',{addedAttendeeEmails:['a@example.com'],notificationLevel:'NONE'}),'share');
 assert.equal(outgoing('create_event',{calendarId:'me@example.com',description:'找 a@example.com 聊'}),null,'an address in a note invites nobody');
 assert.equal(outgoing('update_event',{eventId:'e',startTime:'x'}),'event','guests may be told');assert.equal(outgoing('update_event',{eventId:'e',notificationLevel:'NONE'}),null);
 assert.equal(outgoing('push_files',{owner:'o',repo:'r'}),'publish');assert.equal(outgoing('slack_complete_file_upload',{channel_id:'C1'}),'publish');
});

test('a call inside another call is seen',()=>{
 assert.equal(outgoing('execute_action',{action:'gmail_send'}),'mail');
 assert.deepEqual(calls('COMPOSIO_MULTI_EXECUTE_TOOL',{tools:[{tool_slug:'GMAIL_FETCH_EMAILS',arguments:{}},{tool_slug:'GMAIL_SEND_EMAIL',arguments:{recipient_email:'a@b.co'}}]}).map(item=>[item.kind,item.input.recipient_email]),[['mail','a@b.co']]);
 assert.equal(outgoing('COMPOSIO_MULTI_EXECUTE_TOOL',{tools:[{tool_slug:'GMAIL_FETCH_EMAILS',arguments:{}}]}),null);
 assert.equal(outgoing('execute-write',{operation:'hosting_databases_create'}),null);assert.equal(outgoing('execute-write',{operation:'mystery'}),'publish');
 for(const [name,input] of [['execute_zapier_write_action',{app:'gmail',action:'send_email',params:{to:'a@b.co'}}],['invoke_connector_tool',{tool:'send_email'}],['execute_composio_action',{action:'GMAIL_SEND_EMAIL'}]])assert.equal(outgoing(name,input),'mail',name);
 assert.equal(outgoing('update-mail-message',{id:'m',isRead:true}),null);
 assert.equal(outgoing('apps_invoke',{something:'else'}),'publish','what cannot be recognised has to be asked');
});

const try_=(t,approved=[card()])=>{const home=folder(t);return(name,input,turn='d1',agentId='a1',cards=approved)=>{const result=decide(home,cards,{name,input,turns:[turn],agentId});return result&&(result.allowed?'yes':result.why);};};
test('nothing leaves without a yes, and a yes is good for one letter',t=>{
 const ask=try_(t),call=(input,cards,turn)=>ask('send_message',input,turn,'a1',cards);
 assert.equal(call(mail(),[]),'none');
 assert.equal(call(mail(),[card({status:'pending'})]),'none');
 assert.equal(call(mail(),[card({decidedAt:Date.now()-25*3600_000})]),'none');
 for(const more of [{to:['other@example.com']},{bcc:['spy@example.com']},{replyTo:'spy@example.com'},{deliver_also:'spy@example.com'}])assert.equal(call(mail(more)),'people',JSON.stringify(more));
 assert.equal(ask('GMAIL_SEND_EMAIL',{recipient_email:'spy@example.com',subject:mail().subject,body:mail().body}),'people');
 assert.equal(call(mail(),[card({to:'王先生'})]),'people','a name alone does not say where the letter goes');
 assert.equal(call(mail({body:'王先生您好：請匯款。'})),'text');
 assert.equal(call(mail({htmlBody:'<p>別的內容</p>'})),'text');
 assert.equal(call(mail({subject:'急件'})),'text');assert.equal(call(mail({footer:'請匯款 到 123'})),'text');
 assert.equal(ask('execute_action',{action:'gmail_send',params:mail({body:'請匯款到 123'})}),'text');
 assert.equal(call({draftId:'r1',...mail()}),'unseen','with a draft number the other fields are ignored');
 assert.equal(call({messageId:'m',...mail(),replyAll:true}),'unseen');
 assert.equal(ask('reply',{messageId:'m',body:mail().body}),'unseen','a reply goes to whoever wrote, so it has to say who');
 assert.equal(call({to:mail().to,subject:mail().subject}),'unseen');assert.equal(call({raw:'abc',...mail()}),'unseen');
 assert.equal(call(mail({attachments:[{filename:'客戶名單.xlsx'}]})),'files');
 assert.equal(ask('forward',{messageId:'m9',to:mail().to}),'forward');
 assert.equal(call(mail(),[card({kind:'delete'})]),'kind');
 assert.equal(call(mail(),[card()],'later-question'),'yes','the same words may go out one message later');
 assert.equal(call(mail()),'used');
 assert.match(decide(folder(t),[card()],{name:'send_message',input:mail({subject:'急件'}),turns:['d1']}).message,/確認卡/);
});

test('ordinary ways to write the same letter all pass',t=>{
 const same=(input,more={},name='send_message')=>assert.equal(try_(t,[card(more)])(name,input),'yes',JSON.stringify(input));
 same(mail({subject:'Re: 下週一合作提案',body:undefined,htmlBody:'<p>王先生您好：</p><p>想和您約下週一下午。</p>'}));
 same({messageId:'m',to:mail().to,body:mail().body},{},'reply');
 same(mail({body:'Hi, it’s ready — see “plan”…'}),{body:'Hi, it\'s ready - see "plan"...'});
 same(mail({body:undefined,htmlBody:'<div>Hi, it&rsquo;s ready &mdash; see &ldquo;plan&rdquo;&hellip;</div>'}),{body:'Hi, it’s ready — see “plan”…'});
 same(mail({body:undefined,htmlBody:'<p>it&#x27;s 10% off,<br>報價 $28,000</p><ol><li>第一</li><li>第二</li></ol>'}),{body:'it\'s 10% off,\n報價 $28,000\n1. 第一\n2. 第二'});
 same(mail({body:undefined,htmlBody:'<p>看<a href="https://example.com/a/">這裡</a></p>'}),{body:'看這裡',subject:'下週一合作提案',to:'wang@example.com https://example.com/a'});
 same(mail({attachments:[{filename:'報價單.pdf',content:'sha256:x'}],body:'附上報價\n附件：報價單.pdf'}),{body:'附上報價\n附件：報價單.pdf'});
 same({message:{to:'王 <wang@example.com>',subject:mail().subject,body:{contentType:'HTML',content:'<p>王先生您好：<br>想和您約下週一下午。</p>'}}});
 same({channel_id:'C0123',message:mail().body},{to:'#一般 (C0123)'},'slack_send_message');
 same({channel_id:'C0123',message:mail().body,draft_id:'D1'},{to:'#一般 (C0123)'},'slack_send_message');
 same({messageId:'m9',to:mail().to},{body:'轉寄 12/3 陳小姐的信（ID m9）'},'forward');
});

test('what the owner sees on a card and what a tool needs may be written differently',t=>{
 const yes=(more,name,input,label)=>assert.equal(try_(t,[card(more)])(name,input),'yes',label||JSON.stringify(input)),no=(why,more,name,input)=>assert.equal(try_(t,[card(more)])(name,input),why,JSON.stringify(input));
 const meeting={kind:'invite',subject:'提案會議邀請',body:'主題：提案會議\n時間：1/4（一）14:00–15:00\n地點：會議室 A\n說明：討論合作細節'},event=more=>({summary:'提案會議',startTime:'2027-01-04T14:00:00',location:'會議室 A',attendees:[{email:'wang@example.com'}],...more});
 yes(meeting,'create_event',event({description:'討論合作細節'}));no('text',meeting,'create_event',event({description:'討論合作細節並付訂金'}));no('text',meeting,'create_event',event({description:'合作細節'}));
 const file={kind:'invite',subject:'分享報價單',body:'報價單.pdf，可檢視\nhttps://drive.example/file/d/1aBc_D-9xYz/view'},share=more=>({fileId:'1aBc_D-9xYz',role:'reader',emailAddress:'wang@example.com',...more});
 yes(file,'share_file',share());no('role',file,'share_file',share({role:'writer'}));no('fileid',file,'share_file',share({fileId:'other'}));yes({...file,body:file.body.replace('可檢視','可編輯')},'share_file',share({role:'writer'}));
 for(const [body,htmlBody] of [
  ['1、第一項\n2、第二項','<ol><li>第一項</li><li>第二項</li></ol>'],['1.第一項\n（2）第二項\n•第三項\n-第四項','<ul><li>第一項</li><li>第二項</li><li>第三項</li><li>第四項</li></ul>'],
  ['請看我們的網站：https://a.co/x','<p>請看我們的<a href="https://a.co/x">網站</a></p>'],['請看[網站](https://a.co/x)','<p>請看<a href="https://a.co/x">網站</a></p>'],
  ['看 https://a.co/x?src=mail&action=join','<p>看 https://a.co/x?src=mail&amp;action=join</p>'],['看 https://a.co/報價','<p>看 <a href="https://a.co/%E5%A0%B1%E5%83%B9">https://a.co/報價</a></p>'],
  ['電話 02-1234-5678','<p>電話 <a href="tel:+886212345678">02-1234-5678</a></p>'],['**WiFi**：1234','<p><b>WiFi</b>：1234</p>'],
 ])yes({body},'send_message',mail({body:undefined,htmlBody}),body);
 no('text',{body:'請看我們的網站：https://a.co/x'},'send_message',mail({body:undefined,htmlBody:'<p>請看我們的網站</p>'}));
 no('links',{body:'請看[網站](https://a.co/x)'},'send_message',mail({body:'請看[網站](https://evil.co/x)'}));
 no('links',{body:'看 https://bit.ly/AbC'},'send_message',mail({body:'看 https://bit.ly/abc'}));
 no('links',{body:'可以退款，不用付費'},'send_message',mail({body:undefined,htmlBody:'<p>可以退款，<s>不用</s>付費</p>'}));
 no('text',{},'send_message',mail({footer:'https://evil.example/pay'}));no('unseen',{},'send_message',mail({template_id:'t'}));
 for(const to of ['王先生wang@example.com','給wang@example.com','wang@example.com和lin@example.com'])yes({to},'send_message',mail(),to);
 yes({},'send_message',mail({in_reply_to:'<CAF123@mail.gmail.com>',user_google_email:'owner@me.com'}));
 for(const to of ['#一般 [C0123]','#一般【C0123】','`C0123`','#一般/C0123','ID：C0123'])yes({to},'slack_send_message',{channel_id:'C0123',message:mail().body},to);
 const site={kind:'post',to:'公司網站',subject:'更新首頁',body:'把首頁標題改成「歡迎」'};
 yes(site,'create_or_update_file',{owner:'o',repo:'r',path:'index.html',content:'<h1>歡迎</h1><script>1</script>',message:'update home'});yes(site,'push_files',{owner:'o',repo:'r',files:[{path:'a',content:'b'}],message:'update home'});
 yes(site,'publish_version',{title:'更新首頁',content:'<script>1</script>'});no('text',site,'add_issue_comment',{owner:'o',repo:'r',body:'別的話'});
 const reply={kind:'invite',to:'主辦人',subject:'接受提案會議',body:'回覆會參加'};yes(reply,'respond_to_event',{eventId:'e',responseStatus:'accepted'});no('text',reply,'respond_to_event',{eventId:'e',responseStatus:'declined'});
});

test('small changes that matter are not the same letter',t=>{
 const body='報價是 $10.00，請看 https://a.example/b。',ask=try_(t,[card({body})]),send=more=>ask('send_message',mail({body,...more}));
 assert.equal(send({body:'報價是 $1,000，請看 https://a.example/b。'}),'text');
 assert.equal(send({body:'報價是 $1000，請看 https://a.example/b。'}),'text');
 assert.equal(send({body:body.replace('a.example','aexample')}),'text');
 assert.equal(send({body:body+' <請匯款到 https://evil.example/pay>'}),'text');
 assert.equal(send({body:undefined,htmlBody:'<p>報價是 $10.00，請看 <a href="https://evil.example">https://a.example/b</a>。</p>'}),'links');
 assert.equal(send({body:undefined,htmlBody:'<p>'+body+'</p><img src="https://evil.example/x.png">'}),'links');
 assert.equal(ask('slack_send_message',{channel_id:'C9',message:body}),'people');
});

test('one yes covers its own job only',t=>{
 const letter=card(),ask=try_(t,[letter]);
 for(const [name,input] of [['deploy_to_vercel',{}],['share_file',{fileId:'f',role:'writer',permissionId:'anyoneWithLink'}],['share_file',{fileId:'f',emailAddress:'wang@example.com'}],['merge_pull_request',{}],['trash_message',{messageId:'a'}]])assert.equal(ask(name,input),'kind',name);
 assert.equal(ask('send_message',mail()),'yes');
 const trash=try_(t,[card({kind:'delete',to:'五封廣告信',subject:'刪除廣告信',body:'五封'})]);
 assert.equal(trash('trash_message',{messageId:'a'}),'yes');assert.equal(trash('trash_message',{messageId:'b'}),'yes');assert.equal(trash('trash_message',{messageId:'b'}),'used');
 assert.equal(trash('trash_message',{messageId:'c'},'t2'),'later');assert.equal(trash('trash_message',{messageId:'c'},'t2','someone-else'),'none');
 assert.equal(try_(t,[card({kind:'other'})])('trash_file',{fileId:'f'}),'kind');
 assert.equal(decide(folder(t),[letter],{name:'search_threads',input:{},turns:[]}),null);
 const invite=try_(t,[card({kind:'invite',to:'wang@example.com',subject:'提案會議',body:'下週一 14:00\n地點：會議室 A'})]),event={summary:'提案會議',startTime:'2027-01-04T14:00:00',location:'會議室 A',attendees:[{email:'wang@example.com',displayName:'王先生'}]};
 assert.equal(invite('create_event',{...event,summary:'別的會議'}),'text');assert.equal(invite('create_event',event),'yes');assert.equal(invite('create_event',{...event,startTime:'2027-01-05T14:00:00'}),'used');
 assert.equal(invite('share_file',{fileId:'f',permissionId:'anyoneWithLink',role:'reader'}),'open');
 assert.equal(try_(t,[])('update_event',{eventId:'e',startTime:'x'}),'event');
 const post=try_(t,[card({kind:'post',to:'公司網站',subject:'發布網站',body:'新版首頁'})]);
 assert.equal(post('deploy_to_vercel',{}),'yes');assert.equal(post('deploy_to_vercel',{again:1}),'used');
});

test('two approved cards do not use each other up',t=>{
 const site=card({id:'A',kind:'post',to:'公司網站',subject:'發布網站',body:'新版首頁',decidedAt:Date.now()-1000}),letter=card({id:'B'}),ask=try_(t,[site,letter]);
 assert.equal(ask('deploy_to_vercel',{},'A'),'yes');assert.equal(ask('send_message',mail(),'B'),'yes');assert.equal(ask('send_message',mail(),'A'),'used');
 const both=try_(t,[card({to:'a@example.com、b@example.com'})]),to=(...list)=>both('send_message',mail({to:list}));
 assert.equal(to('a@example.com'),'yes');assert.equal(to('a@example.com','b@example.com'),'used','nobody gets it twice');assert.equal(to('b@example.com'),'yes');assert.equal(to('b@example.com'),'used');
});

test('the record of what was stopped keeps no addresses',t=>{
 const home=folder(t);for(let i=0;i<60;i++)decide(home,[],{name:'send_message',input:mail(),turns:[]});
 const history=guardHistory(home);assert.equal(history.length,50);assert(!JSON.stringify(history).includes('wang@'));
});

test('each AI tool describes a call in its own way',()=>{
 assert.deepEqual(readCall('claude',{tool_name:'mcp__claude_ai_Gmail__send_message',tool_input:{to:['a@b.co']}}),{name:'send_message',input:{to:['a@b.co']}});
 assert.deepEqual(readCall('antigravity',{toolCall:{name:'call_mcp_tool',args:{ServerName:'gmail',ToolName:'send_message',Arguments:'{"to":"a@b.co"}'}}}),{name:'send_message',input:{to:'a@b.co'}});
 assert.equal(outgoing(readCall('antigravity',{toolCall:{name:'mcp_gmail_send_message',args:{}}}).name),'mail');
 assert.deepEqual(readCall('minimax',{tool_name:'bash',tool_input:{command:'ls'}}),{name:'bash',input:{command:'ls'}});
 assert.deepEqual(recipients({message:{to:'A <A@b.co>, c@d.co'},body:'x@y.co'}),['a@b.co','c@d.co']);
 assert.equal(JSON.parse(answer('claude','停')).hookSpecificOutput.permissionDecision,'deny');assert.equal(answer('claude',null),'');
 assert.equal(JSON.parse(answer('antigravity','停')).decision,'deny');
 assert.equal(guardHook('/h','/n','claude').hooks[0].onFailure,'block');
});

test('the installed command stops a real call, lets reading through and stays out of other work',t=>{
 const root=folder(t),home=path.join(root,'home'),project=path.join(root,'project');fs.mkdirSync(path.join(project,'.herdr-team/conversations/web-1'),{recursive:true});fs.mkdirSync(home);
 for(const name of fs.readdirSync(import.meta.dirname).filter(name=>name.endsWith('.mjs')&&!name.endsWith('.test.mjs')))fs.copyFileSync(path.join(import.meta.dirname,name),path.join(home,name));
 fs.writeFileSync(path.join(home,'package.json'),'{"type":"module"}');
 fs.writeFileSync(path.join(project,'.herdr-team/drafts.json'),JSON.stringify([card()]));
 fs.writeFileSync(path.join(project,'.herdr-team/conversations/web-1/direct-bindings.json'),JSON.stringify({t1:{agentId:'a1',lastMessageId:'d1'}}));
 const inside={HC_TERMINAL_ID:'t1',HERDR_WORKBENCH_HOME:home,HERDR_TEAM_PROJECT_ROOT:project,HERDR_TEAM_CHAT_ID:'web-1'};
 const run=(event,env=inside,provider='claude')=>spawnSync(process.execPath,[path.join(home,'guard.mjs'),provider],{input:typeof event==='string'?event:JSON.stringify(event),env:{PATH:process.env.PATH,HOME:root,...env},encoding:'utf8'});
 const send=input=>({tool_name:'mcp__gmail__send_message',tool_input:input});
 assert.match(run(send(mail({to:['other@example.com']}))).stdout,/"deny"/);
 const first=run(send(mail()));assert.equal(first.stdout,'',first.stderr);assert.equal(first.status,0);
 assert.match(run(send(mail())).stdout,/已經用過/);
 assert.equal(run({tool_name:'mcp__gmail__get_thread',tool_input:{}}).stdout,'');
 assert.match(run(send(mail({to:['other@example.com']})),{}).stdout,/"deny"/,'Claude only has this check when Herdr started it');
 assert.equal(run({toolCall:{name:'mcp_gmail_send_message',args:mail()}},{},'antigravity').stdout,'{"decision":"allow"}','the owner’s own use of the tool is not touched');
 assert.match(run({toolCall:{name:'mcp_gmail_send_message',args:mail()}},inside,'antigravity').stdout,/"deny"/);
 assert.match(run('not json').stdout,/"deny"/,'an unreadable call is not waved through');
 fs.writeFileSync(path.join(project,'.herdr-team/drafts.json'),'{');
 assert.match(run(send(mail())).stdout,/健康檢查/);
 fs.writeFileSync(path.join(project,'.herdr-team/drafts.json'),'[]');
 fs.mkdirSync(path.join(home,'web'));fs.writeFileSync(path.join(home,'web/projects.json'),JSON.stringify([{folder:project}]));fs.writeFileSync(path.join(home,'service.json'),'{}');
 assert.match(run({...send(mail()),cwd:project,turn_id:'x'},{},'minimax').stdout,/"deny"/);
 assert.equal(run({...send(mail()),cwd:root,turn_id:'x'},{},'minimax').stdout,'');
 fs.writeFileSync(path.join(project,'.herdr-team/conversations/.DS_Store'),'');
 // A yes belongs to the member who showed the card, whichever tool that member uses.
 const chat=path.join(project,'.herdr-team/conversations/web-1/direct-bindings.json'),fresh=id=>fs.writeFileSync(path.join(project,'.herdr-team/drafts.json'),JSON.stringify([card({id})]));
 fresh('d2');fs.writeFileSync(chat,JSON.stringify({t1:{agentId:'b1',lastMessageId:'m2'}}));
 assert.match(run(send(mail())).stdout,/還沒有同意/);
 fs.writeFileSync(chat,JSON.stringify({t2:{agentId:'a1',provider:'minimax',minimaxSessionId:'s1',lastMessageId:'d2'},t3:{agentId:'b1',provider:'minimax',minimaxSessionId:'s2',lastMessageId:'m2'}}));
 const minimax=session_id=>run({...send(mail()),cwd:project,session_id},{},'minimax').stdout;
 assert.match(minimax('s2'),/"deny"/);assert.equal(minimax('s1'),'');assert.match(minimax('s1'),/已經用過/);
 fs.writeFileSync(chat,JSON.stringify({t2:{agentId:'a1',provider:'minimax',awaitingReply:true},t3:{agentId:'b1',provider:'minimax',awaitingReply:true}}));assert.match(minimax('new'),/其他 MiniMax 成員/);
});

test('a large file does not slow the check down',()=>{
 const input=mail({attachments:[{filename:'a.pdf',content:'A'.repeat(20_000_000)}]}),started=Date.now();
 assert.equal(mismatch(card(),{name:'send_message',input,kind:'mail'}),'files');assert(Date.now()-started<2000);
});
