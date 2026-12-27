// The door in front of everything that leaves this computer or cannot be taken
// back. The AI tools run this file before they use a connected service (mail,
// calendar, drive...). Sending, inviting, sharing, publishing and deleting pass
// only when the owner pressed the button for that card, and only once. It says
// no or stays silent; it never approves anything the tool itself would ask about.
import fs from 'node:fs';import path from 'node:path';import {createHash} from 'node:crypto';import {pathToFileURL} from 'node:url';
import {appStore} from './app-store.mjs';
import {context} from './team-runtime.mjs';
import {calls,mismatch,outgoing,targets} from './outgoing.mjs';
import {drafts} from './workflow.mjs';

const VALID=24*3600_000;
const store=appStore('guard.json',saved=>({uses:saved?.uses&&typeof saved.uses==='object'?saved.uses:{},blocked:Array.isArray(saved?.blocked)?saved.blocked:[]}),'送出前的確認');
export const guardHistory=home=>store.load(home).blocked;

const WHY={
 none:'使用者還沒有同意這件事。',
 later:'使用者的同意只在按下按鈕後的那一輪有效，也只限拿出確認卡的那位成員。',
 kind:'使用者同意的不是這種動作。寄信用 mail，邀請與分享給特定的人用 invite，公開或發布用 post，刪除用 delete。',
 people:'對象和使用者同意的不一樣，或確認卡的對象沒有寫完整的電子郵件地址；頻道或聊天室要寫名稱和 ID。',
 open:'這會讓任何人或不明的對象看得到。請用 post 確認卡寫清楚要公開什麼，或改成分享給特定的地址。',
 text:'內容或主旨和使用者同意的不一樣，請照確認卡的原文，不要增減。',
 links:'信裡的連結或圖片和確認卡不一樣，或有隱藏、刪除線的文字。請在確認卡的內容寫出完整網址，寄出時照原文。',
 unseen:'看不出實際會寄給誰、寄什麼。請直接填收件人地址和完整內容，不要用草稿編號、範本或「回覆所有人」；回覆信件時也要填收件人。',
 forward:'轉寄的原信看不到內容。請在確認卡寫出是哪一封（寄件人、日期、主旨）和它的 ID，或把要轉的內容寫成一般的信。',
 fileid:'要分享或附上的檔案沒有寫在確認卡上。請在確認卡的內容寫出檔名，加上檔案 ID 或完整連結，再請使用者確認。',
 role:'確認卡沒有寫對方可以編輯。請改成只能檢視，或在確認卡寫清楚「可編輯」再請使用者確認。',
 busy:'現在分不出是哪一位成員在做這件事。請等其他 MiniMax 成員回覆完再試一次。',
 files:'附件沒有寫在確認卡上。請在確認卡的內容寫出附件檔名，再請使用者確認。',
 event:'這個活動可能有別人參加，更改會寄通知給他們。如果確定只有使用者自己，請加上不要寄通知的選項（例如 notificationLevel 設為 NONE）再試；有別人就先請使用者確認。',
 used:'這次同意已經用過了。如果剛才沒有成功，先查清楚有沒有送出，再請使用者重新確認。',
};
const refusal=why=>`Herdr 已擋下這個動作：${WHY[why]}寄信、邀請、分享、發布、刪除之前，請在最後回覆附上確認卡（<herdr-action>{"action":"draft",...}</herdr-action>，對象要寫完整地址，內容要完整），然後停下來等使用者按同意。不要換別的工具、指令或成員來繞過。`;
const RANK=['none','later','kind','event','open','people','unseen','forward','files','fileid','role','links','text','used'];
// What one yes is worn out by. A letter reaches each person once; anything else
// happens once per tool, except deleting, where one job has many parts.
function marks(draft,{name,input,kind}){
 const goes=targets(input),mark=text=>createHash('sha256').update(draft.id+'\n'+text).digest('hex').slice(0,24);
 if(kind==='delete')return[mark(JSON.stringify([name,input]))];
 if(kind==='mail')return goes.map(item=>mark('mail:'+item));
 return(goes.length?goes:['']).map(item=>mark(name+':'+item));
}
// "turns" are the messages the calling member is answering now. The yes itself
// arrives as a message with the card's own number, so the two can be matched.
// A letter is compared word for word, so it may also go out one message later.
export function decide(home,cards,{name,input,agentId,turns=[],now=Date.now()}){
 const wanted=calls(name,input);if(!wanted.length)return null;
 return store.change(home,value=>{
  let why='none';const worse=problem=>{if(RANK.indexOf(problem)>RANK.indexOf(why))why=problem;};
  const approved=cards.filter(draft=>draft.status==='approved'&&draft.decidedAt>now-VALID&&(turns.includes(draft.id)||!!agentId&&draft.agentId===agentId)).sort((a,b)=>turns.includes(b.id)-turns.includes(a.id)||b.decidedAt-a.decidedAt);
  const taken=[],worn=(draft,key)=>value.uses[draft.id]?.keys?.includes(key)||taken.some(item=>item.draft===draft&&item.keys.includes(key));
  const passes=wanted.every(call=>{
   if(call.kind==='event')worse('event');
   return approved.some(draft=>{
    let problem=mismatch(draft,call);
    if(!problem&&call.kind!=='mail'&&!turns.includes(draft.id))problem='later';
    const keys=marks(draft,call);if(!problem&&(!keys.length||keys.some(key=>worn(draft,key))))problem='used';
    if(problem){worse(problem);return false;}
    taken.push({draft,keys});return true;
   });
  });
  if(passes){
   for(const {draft,keys}of taken)value.uses[draft.id]={at:now,keys:[...(value.uses[draft.id]?.keys||[]),...keys].slice(-2000)};
   value.uses=Object.fromEntries(Object.entries(value.uses).sort((a,b)=>a[1].at-b[1].at).slice(-200));
   return{allowed:true,draft:taken[0].draft.id};
  }
  value.blocked=[...value.blocked,{at:now,tool:String(name).slice(0,120),why}].slice(-50);
  return{allowed:false,why,message:refusal(why)};
 });
}

// --- What each tool tells us ----------------------------------------------------
const json=file=>{try{return JSON.parse(fs.readFileSync(file,'utf8'));}catch(error){if(error.code==='ENOENT')return null;throw error;}};
export function readCall(provider,event){
 const call=provider==='antigravity'?{name:event.toolCall?.name,input:event.toolCall?.args}:{name:event.tool_name,input:event.tool_input};
 const input=call.input&&typeof call.input==='object'?call.input:{};
 if(call.name==='call_mcp_tool'){
  let args=input.Arguments??input.arguments??input.args??{};if(typeof args==='string')try{args=JSON.parse(args);}catch{args={text:args};}
  return{name:String(input.ToolName||''),input:args};
 }
 const name=String(call.name||'');
 return{name:name.startsWith('mcp__')?name.split('__').slice(2).join('__')||name:name.replace(/^mcp_/,''),input};
}
// The project a call belongs to. Only Herdr starts Claude with this check, so
// there it always applies. The other tools read one file for everything the
// owner does with them: Google passes our environment on, MiniMax does not and
// is told apart by its folder. Work outside Herdr is left alone.
function projectOf(home,provider,event){
 const own=()=>context(process.env.HERDR_TEAM_PROJECT_ROOT||process.env.CLAUDE_PROJECT_DIR||event.cwd||process.cwd(),undefined,undefined,undefined,json(path.join(home,'service.json'))||{});
 if(provider==='claude'||process.env.HC_TERMINAL_ID&&process.env.HERDR_WORKBENCH_HOME)return own();
 if(provider!=='minimax'||typeof event.cwd!=='string')return null;
 const cwd=fs.realpathSync(event.cwd),roots=(json(path.join(home,'web/projects.json'))||[]).flatMap(project=>{try{return[fs.realpathSync(project.folder)];}catch{return[];}});
 const root=roots.filter(root=>cwd===root||cwd.startsWith(root+path.sep)).sort((a,b)=>b.length-a.length)[0];
 return root?context(root,null,undefined,null,json(path.join(home,'service.json'))||{}):null;
}
export function guard(home,provider,event){
 const call=readCall(provider,event);if(!outgoing(call.name,call.input))return null;
 const c=projectOf(home,provider,event);if(!c)return null;
 const mine=bindingsOf(c,provider,event);if(!mine)return refusal('busy');
 const result=decide(home,drafts(c),{...call,agentId:new Set(mine.map(item=>item.agentId)).size===1?mine[0].agentId:null,turns:mine.map(item=>item.lastMessageId).filter(Boolean)});
 return result.allowed?null:result.message;
}
// Which member is asking. MiniMax does not say, so it is known by its session or,
// before its first answer, as the one MiniMax member that is working.
function bindingsOf(c,provider,event){
 const file='direct-bindings.json';
 if(c.terminal){const own=json(path.join(c.teamDir,file))?.[c.terminal];return own?[own]:[];}
 const dir=path.join(c.teamBase,'conversations'),folders=[c.teamBase,...(fs.existsSync(dir)?fs.readdirSync(dir,{withFileTypes:true}).filter(item=>item.isDirectory()).map(item=>path.join(dir,item.name)):[])];
 const all=folders.flatMap(folder=>Object.values(json(path.join(folder,file))||{})).filter(item=>item.provider===provider&&!item.retired);
 const known=all.filter(item=>event.session_id&&item.minimaxSessionId===event.session_id);
 if(known.length)return known;
 const working=all.filter(item=>item.awaitingReply&&!item.minimaxSessionId);return working.length>1?null:working;
}
export function answer(provider,message){
 if(provider==='antigravity')return JSON.stringify(message?{decision:'deny',reason:message}:{decision:'allow'});
 return message?JSON.stringify({hookSpecificOutput:{hookEventName:'PreToolUse',permissionDecision:'deny',permissionDecisionReason:message}}):'';
}

// --- How the tools are told to ask here -------------------------------------------
export function guardHook(home,node,provider){
 const quote=text=>"'"+String(text).replace(/'/g,"'\\''")+"'",command=[node,path.join(home,'guard.mjs'),provider].map(quote).join(' ');
 if(provider==='claude')return{matcher:'mcp__.*',hooks:[{type:'command',command,timeout:20,onFailure:'block'}]};
 if(provider==='antigravity')return{matcher:'call_mcp_tool|mcp_.*',hooks:[{type:'command',command,timeout:20}]};
 return{matcher:'*',hooks:[{type:'command',name:'Herdr guard',command,timeout:10}]};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const provider=process.argv[2],home=path.dirname(path.resolve(process.argv[1]));let message=null,event=null;
 try{event=JSON.parse(fs.readFileSync(0,'utf8'));message=guard(home,provider,event);}
 catch(error){
  // When the check itself breaks, reading still works and sending does not.
  let leaves=true;try{const call=readCall(provider,event);leaves=!!outgoing(call.name,call.input);}catch{}
  if(leaves)message='Herdr 暫時無法確認使用者有沒有同意，先不要送出、分享、發布或刪除。請告訴使用者到「設定 → 健康檢查」看一下。';
  process.stderr.write('Herdr guard: '+error.message+'\n');
 }
 process.stdout.write(answer(provider,message));
}
