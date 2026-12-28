const CACHE='herdr-shell-v70';
const BUILD='20261228-client70';
const base=new URL('./',self.location.href);
const shell=['./','./client.mjs','./style.css','./app.js','./format.mjs','./viewport.mjs','./activity.mjs','./message-list.mjs','./tasks.mjs','./blob.mjs','./outbox.mjs','./host-settings.mjs','./cards.mjs','./health.mjs','./search.mjs','./style.css?v=20261228-client70','./app.js?v=20261228-client70','./shepherd.svg','./app-icon.svg','./icon-192.png','./icon-512.png','./apple-touch-icon.png','./manifest.webmanifest'];
const allowed=new Set(shell.map(p=>new URL(p,base).href));
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(CACHE);await cache.addAll(shell.map(p=>new Request(new URL(p,base),{cache:'reload'})));await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 for(const name of await caches.keys())if(name.startsWith('herdr-shell-')&&name!==CACHE)await caches.delete(name);
 await self.clients.claim();
 for(const client of await self.clients.matchAll({type:'window',includeUncontrolled:true})){const url=new URL(client.url);if(url.origin===base.origin&&url.pathname===base.pathname)client.postMessage({type:'HERDR_SHELL_READY',build:BUILD});}
})()));
self.addEventListener('fetch',event=>{
 const request=event.request,url=new URL(request.url);
 // In particular, never cache /api, authentication, other apps, or POSTs; never queue tasks offline.
 if(request.method!=='GET'||url.origin!==base.origin||!allowed.has(url.href))return;
 event.respondWith((async()=>{
  const cache=await caches.open(CACHE);
  try{const response=await fetch(request);if(response.ok)await cache.put(request,response.clone());return response;}
  catch(error){const saved=await cache.match(request);if(saved)return saved;throw error;}
 })());
});

// The text is chosen here from a fixed list; nothing a sender writes is shown.
const notices={test:()=>['Herdr · 測試通知','通知通道測試，沒有啟動代理或送出任務。'],blocked:()=>['Herdr · 需要你確認','有代理等待登入、信任或權限確認。請回工作台查看。'],draft:()=>['Herdr · 等你確認','有一份內容寫好了，你按送出才會寄。'],routine:()=>['Herdr · 定時工作','定時工作做完了，看一下結果。'],reply:data=>['Herdr · 有新回覆',Number.isInteger(data.count)&&data.count>1?data.count+' 段對話有新回覆。':'成員回覆你了。']};
self.addEventListener('push',event=>{event.waitUntil((async()=>{let data={};try{data=event.data?.json()||{};}catch{}const url=new URL(data.url||'./',base);const safe=url.origin===base.origin&&url.pathname===base.pathname?url.href:base.href;const kind=Object.hasOwn(notices,data.kind)?data.kind:'blocked',[title,body]=notices[kind](data);await self.registration.showNotification(title,{body,icon:new URL('./icon-192.png',base).href,tag:String(data.tag||'herdr-attention').slice(0,80),renotify:['reply','routine'].includes(kind),data:{url:safe}});})());});
self.addEventListener('notificationclick',event=>{event.notification.close();event.waitUntil((async()=>{const url=new URL(event.notification.data?.url||'./',base);if(url.origin!==base.origin||url.pathname!==base.pathname)return;const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});for(const client of windows){const current=new URL(client.url);if(current.origin===base.origin&&current.pathname===base.pathname){await client.navigate(url.href);await client.focus();return;}}await self.clients.openWindow(url.href);})());});
