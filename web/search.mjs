// Finding something that was said. Names are filtered in the list itself, at
// once; what people and members wrote is looked up on the Mac a moment later.
export const wordsOf=text=>text.normalize('NFKC').replace(/\s+/g,'');
export function mountSearch({$,el,api,place,when,open}){
 let timer,asked='',request=0;
 const box=$('search-results'),side=box.parentElement;
 function hide(){clearTimeout(timer);request++;asked='';box.hidden=true;box.replaceChildren();side.classList.remove('searching','found-lines');}
 function show({results,more,unread}){
  const list=el('div','search-list');
  for(const found of results){
   const row=el('button','search-row'),{title,speaker}=place(found),head=el('span','search-head'),line=el('span','search-line');row.type='button';
   head.append(el('strong','',title),el('small','',when(found.time)));if(speaker)line.append(speaker+'：');
   for(const part of found.snippet)line.append(part.hit?el('mark','',part.text):part.text);
   row.append(head,line);row.onclick=()=>open(found);list.append(row);
  }
  const note=(results.length?more?'只列出最接近的 '+results.length+' 則，多打幾個字會更準。':'':'對話裡沒有找到。')+(unread?'有 '+unread+' 個專案現在讀不到。':'');
  box.replaceChildren(el('h2','','對話內容'),list,...(note?[el('p','',note)]:[]));box.hidden=false;side.classList.add('searching');side.classList.toggle('found-lines',results.length>0);
 }
 async function look(query){
  const mine=++request;
  try{const answer=await api('search?q='+encodeURIComponent(query));if(mine===request)show(answer);}
  catch(error){if(mine===request){box.replaceChildren(el('h2','','對話內容'),el('p','','這次找不了：'+error.message));box.hidden=false;asked='';}}
 }
 return{hide,input(value){
  const query=value.trim();if(query===asked)return;
  if(wordsOf(query).length<2){hide();return;}
  asked=query;clearTimeout(timer);timer=setTimeout(()=>look(query),250);
 }};
}
