// Messages the user has sent but the host has not confirmed yet. They show in
// the conversation at once and survive a reload. Nothing here resends by
// itself: a retry is always the user's click and reuses the same message ID,
// which the host accepts only once.
export function createOutbox({storage,key='herdr-outbox',now=()=>Date.now()}={}){
 let items=[];
 try{items=(JSON.parse(storage.getItem(key)||'[]')||[]).filter(i=>i?.id&&i.project&&typeof i.text==='string').map(i=>i.status==='sending'?{...i,status:'unsure'}:i);}catch{}
 const save=()=>{try{storage.setItem(key,JSON.stringify(items.filter(i=>i.status!=='sent')));}catch{}};
 const find=id=>items.find(i=>i.id===id);
 return{
  add(item){items.push({...item,at:now(),status:'sending'});save();return find(item.id);},
  update(id,patch){const item=find(id);if(!item)return null;Object.assign(item,patch,patch.status==='sent'?{sentAt:now()}:{});save();return item;},
  remove(id){items=items.filter(i=>i.id!==id);save();},
  get:find,
  busy:()=>items.some(i=>i.status==='sending'),
  // A message leaves the outbox once the conversation itself contains it.
  pending(project,owner,shown){
   const before=items.length;
   items=items.filter(i=>!(i.project===project&&i.owner===owner&&shown.has(i.id))&&!(i.status==='sent'&&now()-i.sentAt>60000));
   if(items.length!==before)save();
   return items.filter(i=>i.project===project&&i.owner===owner);
  }
 };
}
