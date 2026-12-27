import fs from 'node:fs';import path from 'node:path';import {createHash,randomUUID} from 'node:crypto';import * as webpush from 'web-push';
const digest=s=>createHash('sha256').update(s).digest('hex');
export function validateSubscription(value){
 if(!value||typeof value.endpoint!=='string'||value.endpoint.length>4096)throw Error('無效的通知訂閱。');
 const u=new URL(value.endpoint),allowed=['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com'];
 if(u.protocol!=='https:'||u.username||u.password||u.port||u.hash||!(allowed.includes(u.hostname)||u.hostname.endsWith('.push.apple.com')||u.hostname.endsWith('.notify.windows.com')))throw Error('不支援的通知服務。');
 const {p256dh,auth}=value.keys||{};if(!/^[A-Za-z0-9_-]{87}={0,1}$/.test(p256dh||'')||!/^[-_A-Za-z0-9]{22}={0,2}$/.test(auth||''))throw Error('無效的通知加密金鑰。');
 if(Buffer.from(p256dh,'base64url').length!==65||Buffer.from(auth,'base64url').length!==16)throw Error('無效的通知加密金鑰。');
 return{endpoint:u.href,keys:{p256dh,auth}};
}
export function createPushStore({home,origin,send=webpush.sendNotification.bind(webpush),now=()=>Date.now()}){
 const dir=path.join(home,'notifications'),file=path.join(dir,'subscriptions.json'),keyfile=path.join(dir,'vapid.json');
 const read=(f,fallback)=>{try{return JSON.parse(fs.readFileSync(f,'utf8'));}catch(e){if(e.code==='ENOENT')return fallback;throw e;}};
 const save=(f,v)=>{fs.mkdirSync(dir,{recursive:true,mode:0o700});const tmp=f+'.'+randomUUID()+'.tmp';fs.writeFileSync(tmp,JSON.stringify(v),{mode:0o600});fs.renameSync(tmp,f);};
 const keys=()=>{let k=read(keyfile,null);if(!k){k=webpush.generateVAPIDKeys();save(keyfile,k);}return k;};
 const list=()=>read(file,[]);let running=false;
 // One switch per device covers every project. Rows saved by older versions named
 // single conversations; they now count for everything too.
 function add(subscription){const sub=validateSubscription(subscription),rows=list(),id=digest(sub.endpoint),old=rows.find(s=>s.id===id);if(!old&&rows.length>=32)throw Error('通知裝置已達上限。');const {scopes,...kept}=old||{},item={...kept,id,subscription:sub,seen:kept.seen||{},repliedAt:kept.repliedAt||now(),updatedAt:now()};save(file,[...rows.filter(s=>s.id!==id),item]);return{id,subscribed:true};}
 function remove(endpoint){const rows=list(),id=digest(String(endpoint));save(file,rows.filter(s=>s.id!==id));return{unsubscribed:true};}
 function status(endpoint){const own=list().find(s=>s.id===digest(String(endpoint)));return{subscribed:!!own,lastSentAt:own?.lastSentAt||null,lastError:own?.lastError||null};}
 const devices=()=>list().map(({lastSentAt,lastError})=>({lastSentAt:lastSentAt||null,lastError:lastError||null}));
 async function sendOne(row,payload){const k=keys();await send(row.subscription,JSON.stringify(payload),{vapidDetails:{subject:origin,publicKey:k.publicKey,privateKey:k.privateKey},TTL:['reply','routine','draft'].includes(payload.kind)?3600:300,urgency:'normal',timeout:8000,contentEncoding:'aes128gcm'});}
 async function test(endpoint){const row=list().find(s=>s.id===digest(String(endpoint)));if(!row)throw Error('請先在此裝置開啟通知。');await sendOne(row,{kind:'test',title:'Herdr · 測試通知',body:'通知通道測試，沒有啟動代理或送出任務。',url:'/herdr/',tag:'herdr-test'});return{acceptedByPushService:true,deliveredToDevice:false};}
 const link=({project,chat,agent})=>'/herdr/?'+new URLSearchParams({project,...(chat?{chat}:{}),...(agent?{agent}:{})});
 // events: {blocked:[{id,project,chat,agent}]|null, drafts:[same], replies:[{at,project,chat,agent,routine}]}.
 // blocked is null when the terminals could not be read, so nothing is forgotten.
 async function tick(getEvents){if(running)return;running=true;try{const rows=list();if(!rows.length)return;let events;
  for(const row of rows){if(row.retryAt>now())continue;
   events??=await getEvents();
   row.seen??={};row.repliedAt??=now();let expired=false;
   const deliver=async payload=>{try{await sendOne(row,payload);row.lastSentAt=now();delete row.lastError;delete row.retryAt;return true;}catch(error){if([404,410].includes(error.statusCode))expired=true;else{row.lastError='通知服務暫時無法送出，稍後重試。';row.retryAt=now()+60000;}return false;}};
   let ok=true;
   for(const item of events.drafts||[]){if(row.seen[item.id])continue;ok=await deliver({kind:'draft',title:'Herdr · 等你確認',body:'有一份內容寫好了，你按送出才會寄。',tag:'herdr-'+digest(item.id).slice(0,24),url:link(item)});if(!ok)break;row.seen[item.id]=now();}
   if(ok)for(const item of events.blocked||[]){if(row.seen[item.id])continue;ok=await deliver({kind:'blocked',title:'Herdr · 需要你確認',body:'有代理等待登入、信任或權限確認。請回工作台查看。',tag:'herdr-'+digest(item.id).slice(0,24),url:link(item)});if(!ok)break;row.seen[item.id]=now();}
   if(ok&&events.blocked)for(const id of Object.keys(row.seen))if(![...events.blocked,...(events.drafts||[])].some(item=>item.id===id))delete row.seen[id];
   // A team that answers all at once makes one notification, not one each.
   const fresh=(events.replies||[]).filter(item=>item.at>row.repliedAt).sort((a,b)=>a.at-b.at),routine=fresh.length>0&&fresh.every(item=>item.routine);
   if(ok&&fresh.length&&now()-(row.replySentAt||0)>=60000&&await deliver({kind:routine?'routine':'reply',title:routine?'Herdr · 定時工作':'Herdr · 有新回覆',body:routine?'定時工作做完了，看一下結果。':fresh.length>1?fresh.length+' 段對話有新回覆。':'成員回覆你了。',count:fresh.length,tag:'herdr-reply',url:link(fresh.at(-1))})){row.repliedAt=fresh.at(-1).at;row.replySentAt=now();}
   // Re-read before writing: subscription changes while awaiting a push must survive.
   const current=list();if(!current.some(s=>s.id===row.id))continue;
   save(file,expired?current.filter(s=>s.id!==row.id):current.map(s=>s.id===row.id?{...s,seen:row.seen,repliedAt:row.repliedAt,replySentAt:row.replySentAt,lastSentAt:row.lastSentAt,lastError:row.lastError,retryAt:row.retryAt}:s));
  }}finally{running=false;}}
 return{publicKey:()=>keys().publicKey,add,remove,status,devices,test,tick};
}
