// What a connected-service call would do outside this computer, and whether it
// says exactly what the owner read on the card. Pure functions, no files: the
// check that uses them is guard.mjs. When in doubt the answer is "not the same".
import path from 'node:path';

// --- What a tool does, from its name ----------------------------------------
const set=text=>new Set(text.split(' '));
const READS=set('get list search read fetch query find download view check describe preview suggest count lookup resolve');
const LOOKS=set('status analytics insights stats time trending list search query history permission');
const DELETES=set('delete trash remove purge destroy erase empty cancel revoke drop uninvite');
const LETTERS=set('send reply forward resend broadcast notify');
const ANSWERS=set('respond rsvp accept decline approve reject');
const PUBLISHES=set('publish unpublish post repost tweet retweet deploy redeploy promote rollback merge submit transfer pay buy purchase refund charge place boost activate launch pause unpause');
const SHARES=set('share unshare invite sharing');
const WRITES=set('create update add set edit write push start complete assign make manage patch replace put save insert upsert enable');
// Writing these is seen by other people, spends money or changes a public site.
const SEEN=set('permission permissions shared public deployment deployments release collaborator collaborators member members comment comments issue issues pull review gist alias aliases domain domains dns thread threads campaign campaigns ad order orders');
const LETTER=set('message messages mail email emails sms dm');
const EVENTS=set('event events meeting meetings');
// These can be put back with one click, or never leave.
const HARMLESS=set('label labels reaction reactions star starred undo paper');
const known=word=>[READS,DELETES,LETTERS,ANSWERS,PUBLISHES,SHARES,WRITES].some(list=>list.has(word))||word==='schedule';
export const words=name=>String(name).replace(/([a-z0-9])([A-Z])/g,'$1_$2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const RUNNER=/(?:^|_)(?:multi_)?(?:execute|invoke|call|run)(?:_(?:multi|actions?|tools?|operations?|api|request|read|write|destructive|apps?|method))*$/;
const NAME_KEYS=/^(?:action|tool|operation|method|function|app|name|slug|tool_?name|tool_?slug|tool_?id|action_?(?:name|id)|operation_?(?:name|id))$/i;
const INPUT_KEYS=/^(?:params|parameters|arguments|args|input|inputs|body|payload|data)$/i;
const isObject=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const parsed=value=>{if(typeof value==='string'&&/^\s*[[{]/.test(value))try{return JSON.parse(value);}catch{}return value;};

const address=/[\p{L}\p{N}._%+'-]{1,64}@[\p{L}\p{N}-]{1,63}(?:\.[\p{L}\p{N}-]{1,63})+/gu;
// On a card an address may touch the words around it: 「給wang@a.co和lin@a.co」.
const written=text=>[...addresses(text),...(String(text).match(/[a-z0-9._%+'-]{1,64}@[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63})+/gi)||[]).map(item=>item.toLowerCase())];
const addresses=text=>(String(text).includes('@')&&String(text).match(address)||[]).map(item=>item.toLowerCase());
const OWN=/from|sender|organi[sz]er|calendar|account|self|user_?(?:google_?)?email|in_?reply|references|message_?id|thread/i;
const isPeople=key=>!OWN.test(key)&&/(?:^|_)(?:to|cc|bcc|recipients?|attendees?|guests?|invitees?|emails?|people|participants?|members?|collaborators?|share_?with|reply_?to|email_?address(?:es)?)(?:_?(?:emails?|address(?:es)?|list))?$/i.test(key.replace(/([a-z0-9])([A-Z])/g,'$1_$2'));
const isPlace=key=>/^(?:channels?|channel_?(?:ids?|names?)|chat_?ids?|chat_?space_?id|space_?id|conversation_?ids?|room(?:_?id)?|phone(?:_?numbers?)?|user_?ids?|group_?ids?|mailing_?list_?ids?|audience_?ids?|segment_?ids?)$/i.test(key);
// Every value with the names that lead to it.
function leaves(value,keys=[],found=[]){
 if(Array.isArray(value))for(const item of value)leaves(item,keys,found);
 else if(isObject(value))for(const [key,item]of Object.entries(value))leaves(item,[...keys,key],found);
 else if(value!==null&&value!==undefined&&value!=='')found.push({keys,key:keys.at(-1)||'',value,text:String(value)});
 return found;
}
// {email:{to,subject,body}} is a letter, not a person.
const peopled=keys=>keys.some((key,at)=>isPeople(key)&&!(at<keys.length-1&&/^e?mail$/i.test(key)));
const ownPart=keys=>keys.some(key=>OWN.test(key));
export function recipients(input){
 return[...new Set(leaves(input).filter(({keys})=>peopled(keys)&&!ownPart(keys)).flatMap(({text})=>addresses(text)))].sort();
}
const quietEvent=input=>Object.entries(input||{}).some(([key,value])=>/^(?:notification_?level|send_?updates|send_?notifications)$/i.test(key)&&(value===false||/^none$/i.test(String(value))));

// null: nothing leaves. 'delete', 'mail' (somebody gets a text), 'share' (somebody
// gets in), 'answer' (yes or no to an invitation), 'event' (a change that may be
// mailed to guests) or 'publish' (others can see it, or it costs money).
function classify(name,input){
 let all=words(name);if(all[0]==='api'&&['post','patch','put'].includes(all[1]))all=['update',...all.slice(2)];
 const has=list=>all.some(word=>list.has(word)),verb=all.find(known),at=word=>all.indexOf(word);
 if(all.includes('request')&&all.includes('access'))return READS.has(verb)?null:'publish';
 if(!verb)return null;
 if(READS.has(verb)||has(HARMLESS))return null;
 if(has(DELETES)&&!all.some(word=>['background','noise','silence'].includes(word)))return'delete';
 if(all.includes('draft')||all.includes('drafts')){
  const spot=Math.max(at('draft'),at('drafts')),out=word=>['send','publish','submit','share'].includes(word);
  if(!out(all[spot-1])&&!all.slice(spot+1).some(out))return null;
  return all.includes('send')?'mail':'publish';
 }
 if(has(EVENTS)&&(has(ANSWERS)))return'answer';
 if(has(LETTERS))return all.some(word=>['comment','issue','pull','review','tweet','post','board','toolbar','discussion'].includes(word))?'publish':'mail';
 if(all.includes('schedule')&&has(LETTER))return'mail';
 if(has(SHARES))return'share';
 const acts=all.filter(word=>PUBLISHES.has(word)&&(word!=='merge'||all.some(other=>['pull','request','branch','pr','mr'].includes(other)))&&(word!=='post'||!has(LOOKS)&&!has(READS)));
 if(acts.length)return'publish';
 if(has(ANSWERS))return'publish';
 if(has(EVENTS)&&(has(WRITES)||all.includes('schedule'))){
  if(recipients(input).length)return'share';
  return['update','edit','patch','move','reschedule'].some(word=>all.includes(word))&&!quietEvent(input)?'event':null;
 }
 // Marking as read, and folders for letters, stay in the owner's own mailbox.
 if(has(LETTER)&&!has(SEEN)&&(all.some(word=>['folder','folders','template','signature'].includes(word))||all.some(word=>['update','patch','set'].includes(word))&&leaves(input).length&&!leaves(input).some(({keys,key})=>isText(key)||isSubject(key)||peopled(keys))))return null;
 if(has(WRITES)&&(has(SEEN)||has(LETTER)))return all.some(word=>['permission','permissions','collaborator','collaborators','member','members','shared'].includes(word))?'share':'publish';
 if(has(WRITES)&&all.some(word=>['rule','rules','filter','filters','forwarding'].includes(word))&&(has(LETTER)||all.includes('inbox')||recipients(input).length||leaves(input).some(({key})=>/forward/i.test(key))))return'publish';
 if(input?.owner&&input?.repo&&/create_or_update_file|push/.test(all.join('_')))return'publish';
 if(all.includes('upload')&&leaves(input).some(({key})=>isPlace(key)))return'publish';
 return null;
}
export const outgoing=(name,input={})=>calls(name,input)[0]?.kind||null;
// One call can carry others inside ("run this tool with that input").
export function calls(name,input={},depth=0){
 input=isObject(input)?input:{};
 const joined=words(name).join('_');
 const loose=/(?:^|_)(?:execute|invoke|call|run|proxy)(?:_|$)/.test(joined)&&Object.entries(input).some(([key,value])=>/^(?:action|tool|operation)(?:_?(?:name|slug|id))?$/i.test(key)&&typeof value==='string'&&words(value).some(known));
 if(!RUNNER.test(joined)&&!loose||depth>3){const kind=classify(name,input);return kind?[{name:String(name),input,kind}]:[];}
 const inner=[];let understood=false;
 const open=box=>{
  const names=Object.entries(box).filter(([key,value])=>NAME_KEYS.test(key)&&typeof value==='string'&&words(value).length);if(!names.length)return;
  const parts=Object.entries(box).filter(([key])=>INPUT_KEYS.test(key)).map(([,value])=>parsed(value)).filter(isObject);
  const rest=Object.fromEntries(Object.entries(box).filter(([key,value])=>!NAME_KEYS.test(key)&&!(INPUT_KEYS.test(key)&&isObject(parsed(value)))));
  const content=Object.assign({},rest,...parts),found=names.flatMap(([,value])=>calls(value,content,depth+1));
  if(found.length)inner.push(found[0]);
  if(found.length||names.some(([,value])=>words(value).some(known)))understood=true;
  else understood='no';
 };
 open(input);
 let strange=understood==='no';
 for(const value of Object.values(input).map(parsed))if(Array.isArray(value))for(const item of value)if(isObject(item)){understood=false;open(item);if(understood!==true)strange=true;}
 const seen=inner.length||understood===true;
 if(inner.length&&!strange)return inner;
 if(!inner.length&&READS.has(words(name).find(known)))return[];
 if(/destructive/.test(joined))return[...inner,...(inner.length?[]:[{name:String(name),input,kind:'delete'}])];
 return seen&&!strange?inner:[...inner,{name:String(name),input,kind:'publish'}];
}

// --- Reading text the way its reader will see it ---------------------------------
const ENTITIES={nbsp:' ',ensp:' ',emsp:' ',thinsp:' ',zwnj:'',zwj:'',shy:'',lt:'<',gt:'>',quot:'"',apos:"'",amp:'&',rsquo:'’',lsquo:'‘',sbquo:'‚',rdquo:'”',ldquo:'“',bdquo:'„',laquo:'«',raquo:'»',mdash:'—',ndash:'–',hellip:'…',bull:'•',middot:'·',copy:'©',reg:'®',trade:'™',times:'×',divide:'÷',plusmn:'±',deg:'°',euro:'€',pound:'£',yen:'¥',cent:'¢',sect:'§',rarr:'→',larr:'←'};
const decode=text=>text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]+));/gi,(whole,ten,hex,name)=>{
 if(name)return Object.hasOwn(ENTITIES,name)?ENTITIES[name]:whole;
 const code=parseInt(ten||hex,ten?10:16);return code>0&&code<=0x10ffff?String.fromCodePoint(code):whole;
});
const TAGS='a|abbr|address|article|b|blockquote|body|br|center|code|col|colgroup|dd|del|div|dl|dt|em|font|footer|h[1-6]|head|header|hr|html|i|img|ins|li|link|main|mark|meta|ol|p|pre|s|section|small|span|strike|strong|style|sub|sup|table|tbody|td|tfoot|th|thead|title|tr|u|ul';
const tag=new RegExp(`<\\/?(?:${TAGS})(?:\\s[^<>]*)?\\/?>|<!doctype[^>]*>`,'gi');
const looksHtml=text=>/<\/?(?:p|div|br|html|body|table|ul|ol|h[1-6]|span|a)(?:\s[^<>]*)?\/?>/i.test(text);
const visible=html=>decode(html.replace(/<!--[\s\S]*?-->/g,'').replace(/<(style|title)\b[^>]*>[\s\S]*?<\/\1>/gi,'').replace(/<\/?(?:p|div|br|li|tr|h[1-6]|ul|ol|table|blockquote|hr|td|th)\b[^<>]*>/gi,'\n').replace(tag,''));
// Wording only: spaces, line breaks, quotes and dashes may differ. What sits
// against a digit or inside a link (28,000 / 10.00 / a.com) may not.
export function wording(text){
 return String(text).normalize('NFKC').toLowerCase().replace(/\[([^[\]\n]{1,300})\]\(https?:[^\s)]+\)/g,'$1').replace(/\*\*|__|`/g,'').split('\n').map(line=>line.replace(/^\s*(?:\(\d{1,2}\)\s*|\d{1,2}[)、]\s*|\d{1,2}\.(?:\s+|(?!\d))|[•·]\s*|[-*](?:\s+|(?![\d\s])))/,'')).join('\n')
  .replace(/[^\p{L}\p{N}\p{Sc}]/gu,(char,at,all)=>{
   if(!'.,%:/-+@_?=&#~'.includes(char))return'';
   const before=all[at-1]||'',after=all[at+1]||'';
   return /[a-z0-9]/.test(before)&&/[a-z0-9]/.test(after)||/\d/.test(before)&&char==='%'||/\d/.test(after)&&'-+.~'.includes(char)?char:'';
  });
}
// The place is the same in capitals; what follows it is not (bit.ly/AbC).
const linkForm=url=>{url=url.normalize('NFKC').trim();try{url=decodeURI(url);}catch{}return url.replace(/^https?:\/\//i,'').replace(/[/.,;:!?]+$/,'').replace(/^[^/?#]+/,host=>host.toLowerCase());};
const FULL=/https?:\/\/[^\s<>"'（）)，。、；」]+/gi;
const linksIn=text=>new Set((String(text).match(/(?:https?:\/\/)?[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63}){1,10}(?::\d+)?(?:[/?#][^\s<>"'（）)，。、；」]*)?/gi)||[]).map(linkForm));
const attributes=html=>(html.match(/<[a-z][^<>]*>/gi)||[]).flatMap(part=>[...part.matchAll(/\b(?:href|src|srcset|background|action|poster)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi)]);
const local=number=>number.replace(/\D/g,'').replace(/^(?:00)?886/,'0');
// Links and pictures behind the words have to be on the card too.
function hidden(html,card){
 const allowed=linksIn(card),mails=new Set(written(card)),digits=card.replace(/\D/g,'');
 if(/<(?:script|iframe|form|input|button|object|embed|video|audio|svg|base)\b/i.test(html))return true;
 if([...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].some(([,css])=>/content\s*:|url\s*\(|@import/i.test(css))||/style\s*=\s*(?:"[^"]*url\s*\(|'[^']*url\s*\()/i.test(html))return true;
 // Words the reader cannot see, or sees crossed out, were not on the card that way.
 if(/<(?:s|strike|del)\b/i.test(html)||/style\s*=\s*(?:"[^"]*|'[^']*)(?:display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0(?![.\d])|line-through)/i.test(html))return true;
 return attributes(html).some(match=>{
  const url=decode(match[1]??match[2]??match[3]??'').trim();
  if(!url||url.startsWith('#')||/^cid:/i.test(url))return false;
  if(/^mailto:/i.test(url))return url.includes('?')||!addresses(url).every(item=>mails.has(item));
  if(/^tel:/i.test(url))return!digits.includes(url.replace(/\D/g,''))&&!digits.includes(local(url));
  return!/^https?:\/\//i.test(url)||!allowed.has(linkForm(url));
 });
}

// --- The same as the card? ----------------------------------------------------------
const isSubject=key=>/^(?:subject|title|summary)$/i.test(key);
const isText=key=>/^(?:body|text|message|content|html|markdown|caption|comment|note|description|response_?comment|email_?message|custom_?message|(?:html|text|plain|email|message|comment|post)_?(?:body|text|content|html|plain)|body_?(?:html|text|plain)|forward_?(?:text|body|message))$/i.test(key);
// A link written in words: 「網站：https://a.co」 sent as the word 網站 with that link.
function linkedWords(html,body){
 const seen=visible(html),bare=text=>wording(text.replace(FULL,'')),links=text=>(text.match(FULL)||[]).map(linkForm);
 const there=new Set([...links(seen),...attributes(html).map(match=>linkForm(decode(match[1]??match[2]??match[3]??'')))]);
 return links(body).length>0&&bare(seen)===bare(body)&&links(body).every(link=>there.has(link));
}
// The same link in other capitals leads somewhere else; so can a named one.
function otherLinks(text,card){
 const allowed=linksIn(card),low=new Set([...allowed].map(link=>link.toLowerCase()));
 return[...linksIn(text)].some(link=>!allowed.has(link)&&low.has(link.toLowerCase()))||[...text.matchAll(/\]\((https?:[^\s)]+)\)/gi)].some(([,url])=>!allowed.has(linkForm(url)));
}
const isFile=key=>/^(?:attachments?|files?|added_?attachments|file_?(?:ids?|urls?))$/i.test(key);
const plainSubject=text=>wording(String(text).replace(/^\s*(?:(?:re|fw|fwd|回覆|轉寄)\s*[:：]\s*)+/i,''));
function wholeLines(card,text){
 const lines=card.split('\n').map(wording).filter(Boolean),joined=lines.join(''),starts=new Set([0]),ends=new Set();let at=0;
 for(const line of lines)starts.add(at+=line.length);
 // 「主題：提案會議」 also offers what stands after its label.
 at=0;for(const line of card.split('\n')){const full=wording(line);at+=full.length;const label=line.search(/[:：]/);if(full&&label>=0){const rest=wording(line.slice(label+1));if(rest&&full.endsWith(rest))ends.add(at-rest.length);}}
 for(let from=joined.indexOf(text);from>=0;from=joined.indexOf(text,from+1))if((starts.has(from)||ends.has(from))&&starts.has(from+text.length))return true;
 return false;
}
const token=text=>String(text).normalize('NFKC').toLowerCase().trim().replace(/^[#@]/,'');
function onCard(to,place){
 const wanted=token(place),phone=/^\+?[\d\s()-]{7,}$/.test(wanted)?wanted.replace(/\D/g,''):null;
 return to.normalize('NFKC').split(/[,、;\n]+/).some(part=>token(part)===wanted||phone&&part.replace(/\D/g,'')===phone||part.split(/[\s()<>《》「」:[\]【】/`]+/).some(piece=>piece&&token(piece)===wanted));
}
// Who or where this goes to, for comparing and for "each one only once".
export function targets(input){
 const found=new Set();
 for(const {keys,key,text}of leaves(input)){
  if(ownPart(keys))continue;
  const people=peopled(keys),mails=people?addresses(text):[];
  if(people&&!/^(?:display_?name|name|id|role|type|response_?status|additional_?guests)$/i.test(key)){if(mails.length)for(const item of mails)found.add(item);else if(!/^(?:true|false)$/.test(text))for(const item of text.split(','))found.add(token(item));}
  else if(isPlace(key)&&token(text)!=='me')found.add(token(text));
 }
 found.delete('');return[...found].sort();
}
const KINDS={delete:['delete'],mail:['mail','invite','post','other'],share:['invite','post','other'],answer:['invite','post','other'],event:['invite','other'],publish:['post','other']};
export function mismatch(draft,{name,input,kind}){
 if(!KINDS[kind].includes(draft.kind))return'kind';
 if(kind==='delete')return null;
 const all=leaves(input),card=draft.subject+'\n'+draft.body,goes=targets(input);
 const agreed=new Set(written(draft.to));
 if(goes.some(item=>item.includes('@')?!agreed.has(item):!onCard(draft.to,item)))return'people';
 if(kind==='share'){
  const open=!goes.length||all.some(({text})=>/^any_?one|^public$|^domain$/i.test(text.trim()));
  if(open&&draft.kind!=='post')return'open';
  if(all.some(({key,text})=>/role|access|permission/i.test(key)&&/writer|editor|edit|organizer|owner|write|admin/i.test(text))&&!/編輯|修改|管理|擁有|edit|writ|admin|owner/i.test(card))return'role';
 }
 if(kind==='answer'){
  const no=/拒絕|婉拒|不參加|不出席|無法|不克|不能|不去|declin/i.test(card),says=[name,...all.filter(({key})=>/status|response$|answer/i.test(key)).map(({text})=>text)].join(' ');
  if(/declin|reject/i.test(says)!==no)return'text';
 }
 if(kind==='mail'){
  if(all.some(({key})=>/template/i.test(key)))return'unseen';
  const saved=all.some(({key})=>/^draft_?id$/i.test(key)),room=all.some(({key})=>isPlace(key));
  if(saved&&!room||all.some(({key,value})=>/^(?:raw|mime|eml)$/i.test(key)||/^reply_?(?:to_?)?all$/i.test(key)&&value===true))return'unseen';
  if(!goes.length)return'unseen';
  // An address hiding under a name this check does not know.
  if(all.some(({keys,key,text})=>!ownPart(keys)&&!keys.some(item=>isText(item)||isSubject(item)||isFile(item))&&!/user_?id/i.test(key)&&addresses(text).some(item=>!agreed.has(item))))return'people';
 }
 const fileNames=['mail','share','event'].includes(kind)?Object.entries(input).filter(([key])=>isFile(key)).flatMap(([,value])=>[value].flat()).map(file=>typeof file==='string'?path.basename(file):String(file?.filename||file?.name||file?.title||'\0')):[];
 if(fileNames.some(name=>name==='\0'||!wording(card).includes(wording(name))))return Object.keys(input).some(key=>/^file_?(?:ids?|urls?)$/i.test(key))?'fileid':'files';
 // A forwarded letter is on the card by its number: its text is not in the call.
 const forward=kind==='mail'&&words(name).includes('forward');
 if(forward){const source=all.filter(({key})=>/^(?:message|mail|email|thread|original\w*)_?id$/i.test(key));if(!source.length||source.some(({text})=>!card.includes(text)))return'forward';}
 let whole=forward;const isHtml=all.some(({key,text})=>/^(?:is_?html)$/i.test(key)&&text==='true'||/(?:content|body|mime)_?type$|^format$/i.test(key)&&/html/i.test(text));
 const forFiles=kind==='publish'&&(all.some(({key})=>/^(?:path|file_?path|file_?name)$/i.test(key))||words(name).some(word=>['file','files','version','deploy','deployment','website','site'].includes(word)));
 for(const {keys,key,value,text}of all){
  if(typeof value!=='string'||keys.some(isFile)||peopled(keys)||ownPart(keys)||isPlace(key)||!text.trim())continue;
  // What is inside a file does not fit on a card; the card says what it is for.
  if(forFiles&&/^(?:content|html|message|commit_?message)$/i.test(key))continue;
  if(text.length>100000)return'text';
  const html=/html/i.test(key)||isHtml||looksHtml(text),said=wording(html?visible(text):text);
  if(html&&hidden(text,draft.to+'\n'+card)||otherLinks(html?visible(text):text,draft.to+'\n'+card))return'links';
  if(!said)continue;
  if(isSubject(key)){if(plainSubject(html?visible(text):text)!==plainSubject(draft.subject)&&!(kind!=='mail'&&wording(card).includes(said)))return'text';}
  else if(isText(key)){if(said===wording(draft.body)||html&&linkedWords(text,draft.body))whole=true;else if(!wholeLines(card,said))return'text';}
  else if(kind!=='publish'&&/\s|[^\x00-\x7f]|:\/\/|www\./i.test(text.trim())&&!wording(card).includes(said))return'text';
 }
 return kind==='mail'&&!whole?'unseen':null;
}
